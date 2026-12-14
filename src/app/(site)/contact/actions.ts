"use server";

import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { getQuestionnaireConfig } from "@/lib/data/questionnaire";
import { contactSchema, type ContactField, type SubmitPayload, type SubmitResult } from "@/lib/inquiry";
import { sendCustomerConfirmation, sendInquiryNotification } from "@/lib/inquiry-notify";
import { inquiryToken, verifyInquiryToken } from "@/lib/inquiry-token";
import {
  INQUIRY_UPLOADS_BUCKET,
  MAX_REF_PHOTOS,
  MAX_SITE_PHOTOS,
  answerText,
  branchLabel,
  checkAll,
  checkSection,
  watchList,
  type Answers,
  type PhotoKind,
} from "@/lib/questionnaire";
import { site } from "@/lib/site";
import { adminKeyConfigured, createSupabaseAdminClient } from "@/lib/supabase/admin";

/** 同一個來源一小時內最多送幾筆 */
const HOURLY_LIMIT = 5;
const FALLBACK = `系統暫時無法送出，請直接來信 ${site.email}，我們會盡快與你聯繫。`;
const TOO_MANY = `短時間內送出太多次了，請稍後再試，或直接來信 ${site.email}。`;

/** 來源 IP 加鹽雜湊成指紋，只用來做頻率限制，資料庫裡不存原始 IP。 */
async function ipFingerprint() {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const salt = process.env.IP_HASH_SALT || process.env.SUPABASE_SECRET_KEY || "";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

type Admin = ReturnType<typeof createSupabaseAdminClient>;

/** 回傳 true 代表已經超過頻率上限；查詢失敗回傳 null */
async function overLimit(supabase: Admin, ipHash: string): Promise<boolean | null> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await supabase
    .from("inquiries")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", since);
  if (error) {
    console.error("[inquiry] 頻率檢查失敗", error.message);
    return null;
  }
  return (count ?? 0) >= HOURLY_LIMIT;
}

const photoPath = (id: string, kind: PhotoKind, n: number) => `${id}/${kind}-${n}.jpg`;

type Upload = { path: string; token: string };
export type PrepareResult =
  | { ok: true; id: string; token: string; uploads: Record<PhotoKind, Upload[]> }
  | { ok: false; error: string };

/**
 * 有照片時，送出前先呼叫：先決定這筆詢問單的編號，發給每張照片一個只能用一次的上傳網址，
 * 瀏覽器拿著它直接把照片傳到不公開的儲存空間（不經過網站伺服器，大檔也不會卡住）。
 * 通行碼是伺服器蓋的印章，送出時要帶回來，證明這些照片是這次上傳的。
 */
export async function prepareUploads(siteCount: number, refCount: number): Promise<PrepareResult> {
  const valid = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  if (!valid(siteCount, MAX_SITE_PHOTOS) || !valid(refCount, MAX_REF_PHOTOS) || siteCount + refCount === 0) {
    return { ok: false, error: "照片張數不正確" };
  }
  if (!adminKeyConfigured) return { ok: false, error: FALLBACK };

  const supabase = createSupabaseAdminClient();
  const limited = await overLimit(supabase, await ipFingerprint());
  if (limited === null) return { ok: false, error: FALLBACK };
  if (limited) return { ok: false, error: TOO_MANY };

  const id = randomUUID();
  const uploads: Record<PhotoKind, Upload[]> = { site: [], ref: [] };
  for (const [kind, count] of [
    ["site", siteCount],
    ["ref", refCount],
  ] as const) {
    for (let n = 0; n < count; n++) {
      const { data, error } = await supabase.storage
        .from(INQUIRY_UPLOADS_BUCKET)
        .createSignedUploadUrl(photoPath(id, kind, n), { upsert: true });
      if (error || !data) {
        console.error("[inquiry] 照片上傳許可建立失敗", error?.message);
        return { ok: false, error: "照片暫時無法上傳，可以先移除照片送出，之後再用 Email 傳給我們。" };
      }
      uploads[kind].push({ path: data.path, token: data.token });
    }
  }
  return { ok: true, id, token: inquiryToken(id), uploads };
}

/**
 * 送出需求問卷：在伺服器端整份驗證後一次寫入資料庫，再寄通知信給公司、確認信給客人。
 * 瀏覽器不直接碰資料庫；inquiries 表沒有對外的新增權限，只有這裡（secret key）能寫入。
 * 順序是「先存、後寄信」：就算信沒寄成功，後台還是看得到這筆詢問。
 */
export async function submitQuestionnaire(payload: SubmitPayload): Promise<SubmitResult> {
  // Honeypot：填了就假裝成功，直接丟掉
  if (String(payload?.company ?? "").trim()) return { ok: true };

  const branch = payload?.branch;
  if (branch !== "home" && branch !== "biz") return { ok: false, error: "請先選擇住家或商業空間。" };
  const answers: Answers = payload.answers && typeof payload.answers === "object" ? payload.answers : {};

  const config = await getQuestionnaireConfig();
  const sections = config.sections[branch];
  const checked = checkAll(sections, answers);
  const contactChecked = checkSection({ key: "contact", title: "", intro: "", questions: config.contact }, answers);
  const parsed = contactSchema.safeParse(payload.contact ?? {});

  const answerErrors = { ...checked.errors, ...contactChecked.errors };
  const contactErrors: Partial<Record<ContactField, string>> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) contactErrors[issue.path[0] as ContactField] ??= issue.message;
  }
  if (Object.keys(answerErrors).length || !parsed.success) {
    return { ok: false, error: "有幾題需要修正，請再確認一次。", answerErrors, contactErrors };
  }
  const contact = parsed.data;
  const clean = checked.clean;
  const extra = contactChecked.clean;

  if (!adminKeyConfigured) {
    console.error("[inquiry] SUPABASE_SECRET_KEY 尚未設定，無法儲存詢問單");
    return { ok: false, error: FALLBACK };
  }
  const supabase = createSupabaseAdminClient();
  const ipHash = await ipFingerprint();

  // 照片以儲存空間裡實際有的檔案為準，不直接相信瀏覽器
  let id: string | undefined;
  let sitePhotos: string[] = [];
  let refPhotos: string[] = [];
  if (payload.draft) {
    const { id: draftId, token } = payload.draft;
    if (!/^[0-9a-f-]{36}$/.test(draftId) || !verifyInquiryToken(draftId, token)) {
      return { ok: false, error: "照片上傳的憑證已失效，請重新整理後再送出一次。" };
    }
    id = draftId;
    const { data: files } = await supabase.storage.from(INQUIRY_UPLOADS_BUCKET).list(draftId);
    const names = (files ?? []).map((f) => f.name).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    sitePhotos = names.filter((n) => n.startsWith("site-")).map((n) => `${draftId}/${n}`);
    refPhotos = names.filter((n) => n.startsWith("ref-")).map((n) => `${draftId}/${n}`);
  } else {
    const limited = await overLimit(supabase, ipHash);
    if (limited === null) return { ok: false, error: FALLBACK };
    if (limited) return { ok: false, error: TOO_MANY };
  }

  const find = (key: string) => sections.flatMap((s) => s.questions).find((q) => q.key === key);
  const text = (key: string) => {
    const q = find(key);
    return q ? answerText(q, clean) : null;
  };
  const p = branch === "home" ? "home" : "biz";
  const sourceQ = config.contact.find((q) => q.key === "contact.source")!;
  const ageQ = config.contact.find((q) => q.key === "contact.age")!;
  const timesQ = config.contact.find((q) => q.key === "contact.times")!;
  const watch = watchList(sections, clean);

  const { data, error } = await supabase
    .from("inquiries")
    .insert({
      ...(id ? { id } : {}),
      name: contact.name,
      phone: contact.phone,
      line_id: contact.lineId,
      email: contact.email,
      space_type: branchLabel[branch],
      business_type: branch === "biz" ? text("biz.type") : null,
      house_condition: text(`${p}.cond`) ?? "",
      house_type: branch === "home" ? text("home.htype") : null,
      region: text(`${p}.region`) ?? "",
      area_ping: clean[`${p}.area`] ? Number(clean[`${p}.area`]) : null,
      budget: text(`${p}.budget`) ?? "",
      message: (clean[`${p}.more`] as string | undefined) ?? null,
      questionnaire: { ...clean, ...extra },
      questionnaire_version: 2,
      questionnaire_at: new Date().toISOString(),
      age_range: answerText(ageQ, extra),
      contact_times: answerText(timesQ, extra)?.split("、") ?? [],
      source: answerText(sourceQ, extra),
      site_photos: sitePhotos,
      reference_images: refPhotos,
      watch_list: watch,
      ip_hash: ipHash,
    })
    .select("id")
    .single();
  if (error) {
    console.error("[inquiry] 儲存失敗", error.message);
    return { ok: false, error: FALLBACK };
  }

  const inquiryId = data.id as string;
  after(async () => {
    const notified = await sendInquiryNotification(inquiryId, {
      branch,
      contact,
      sections,
      answers: clean,
      extra,
      contactQuestions: config.contact,
      watch,
      photoCounts: { site: sitePhotos.length, ref: refPhotos.length },
    });
    if (notified) {
      await supabase.from("inquiries").update({ notified_at: new Date().toISOString() }).eq("id", inquiryId);
    }
    if (contact.email) {
      await sendCustomerConfirmation(contact.email, { branch, name: contact.name, sections, answers: clean, texts: config.texts });
    }
  });

  return { ok: true };
}

