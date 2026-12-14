"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { QUESTIONNAIRE_TAG } from "@/lib/data/questionnaire";
import { allOptionQuestions, canAddOptions, textFields } from "@/lib/questionnaire";
import { PROJECT_IMAGES_BUCKET } from "@/lib/supabase/config";
import type { ActionResult } from "../projects/actions";

/**
 * 後台「問卷設定」的寫入動作。只改選項的文字、排序、顯示、設計師備註與丈量留意清單，
 * 以及送出後頁面的文字；題目本身寫在程式裡，不在這裡改。
 * 寫入後呼叫 updateTag("questionnaire")，前台問卷下一次讀取就會拿到新設定。
 */

const optionSchema = z.object({
  /** 新增的選項沒有 value，用選項文字當 value */
  value: z.string().trim().max(60).optional(),
  label: z.string().trim().min(1, "選項文字不能空白").max(60, "選項文字最多 60 個字"),
  note: z.string().trim().max(300, "設計師備註最多 300 個字"),
  watch: z.string().trim().max(60, "丈量留意清單最多 60 個字"),
  visible: z.boolean(),
});

export type OptionInput = z.input<typeof optionSchema>;

export async function saveQuestionOptions(questionKey: string, input: OptionInput[]): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const found = allOptionQuestions().find((x) => x.q.key === questionKey);
  if (!found) return { ok: false, error: "找不到這一題" };
  const q = found.q;

  const parsed = z.array(optionSchema).max(40, "選項最多 40 個").safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const defaults = new Set(q.options.map((o) => o.value));
  const locked = new Set(q.options.filter((o) => o.locked).map((o) => o.value));
  const rows = parsed.data.map((o, i) => ({
    question_key: q.key,
    value: o.value || o.label,
    label: o.label,
    note: o.note || null,
    watch: o.watch || null,
    sort: (i + 1) * 10,
    visible: locked.has(o.value || o.label) ? true : o.visible,
  }));

  const values = rows.map((r) => r.value);
  if (new Set(values).size !== values.length) return { ok: false, error: "有兩個選項的文字一樣，請改成不同的文字" };
  if ([...defaults].some((v) => !values.includes(v))) return { ok: false, error: "預設選項不能刪除，不想顯示請取消勾選「顯示」" };
  if (!canAddOptions(q) && values.some((v) => !defaults.has(v))) return { ok: false, error: "這一題不能新增選項" };

  const { data: existing, error: readError } = await supabase
    .from("questionnaire_options")
    .select("value, image_path")
    .eq("question_key", q.key);
  if (readError) return { ok: false, error: `讀取失敗：${readError.message}（請確認問卷設定的 SQL 已執行）` };

  const removedRows = (existing ?? []).filter((r) => !values.includes(r.value));
  const removed = removedRows.map((r) => r.value);
  if (removed.length) {
    const { error } = await supabase.from("questionnaire_options").delete().eq("question_key", q.key).in("value", removed);
    if (error) return { ok: false, error: `儲存失敗：${error.message}` };
    const photos = removedRows.map((r) => r.image_path).filter((p): p is string => !!p);
    if (photos.length) await supabase.storage.from(PROJECT_IMAGES_BUCKET).remove(photos);
  }
  const { error } = await supabase.from("questionnaire_options").upsert(rows, { onConflict: "question_key,value" });
  if (error) return { ok: false, error: `儲存失敗：${error.message}` };

  updateTag(QUESTIONNAIRE_TAG);
  return { ok: true };
}

/** 這一題恢復成程式裡的預設選項（刪掉後台改過的紀錄，新增的選項也會一起移除） */
export async function resetQuestionOptions(questionKey: string): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  if (!allOptionQuestions().some((x) => x.q.key === questionKey)) return { ok: false, error: "找不到這一題" };
  const { data: existing } = await supabase.from("questionnaire_options").select("image_path").eq("question_key", questionKey);
  const { error } = await supabase.from("questionnaire_options").delete().eq("question_key", questionKey);
  if (error) return { ok: false, error: `還原失敗：${error.message}` };
  const photos = (existing ?? []).map((r) => r.image_path).filter((p): p is string => !!p);
  if (photos.length) await supabase.storage.from(PROJECT_IMAGES_BUCKET).remove(photos);
  updateTag(QUESTIONNAIRE_TAG);
  return { ok: true };
}

const textsSchema = z.record(z.string(), z.string().trim().max(1000, "每一欄最多 1000 個字"));

export async function saveQuestionnaireTexts(input: Record<string, string>): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const parsed = textsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const rows = textFields.filter((f) => parsed.data[f.key]).map((f) => ({ key: f.key, value: parsed.data[f.key] }));
  const emptied = textFields.filter((f) => !parsed.data[f.key]).map((f) => f.key);
  if (rows.length) {
    const { error } = await supabase.from("questionnaire_texts").upsert(rows, { onConflict: "key" });
    if (error) return { ok: false, error: `儲存失敗：${error.message}（請確認問卷設定的 SQL 已執行）` };
  }
  // 清空的欄位回到預設文字
  if (emptied.length) await supabase.from("questionnaire_texts").delete().in("key", emptied);
  updateTag(QUESTIONNAIRE_TAG);
  return { ok: true };
}

/**
 * 設定或移除「看圖選」選項的示意照片。照片已由瀏覽器傳到 project-images 的 questionnaire/<題目代碼>/ 底下，
 * 這裡只記路徑；換掉或移除的舊檔一併從 Storage 刪除。這個選項還沒有後台紀錄時，用預設值建一筆。
 */
export async function setQuestionOptionImage(
  questionKey: string,
  value: string,
  path: string | null,
): Promise<ActionResult> {
  const { supabase } = await requireAdmin();
  const found = allOptionQuestions().find((x) => x.q.key === questionKey);
  if (!found || found.q.type !== "cards") return { ok: false, error: "這一題不能放照片" };
  const q = found.q;
  if (path !== null && !path.startsWith(`questionnaire/${q.key}/`)) return { ok: false, error: "照片路徑不正確" };

  const { data: row, error: readError } = await supabase
    .from("questionnaire_options")
    .select("value, image_path")
    .eq("question_key", q.key)
    .eq("value", value)
    .maybeSingle();
  if (readError) return { ok: false, error: `讀取失敗：${readError.message}（請確認照片欄位的 SQL 已執行）` };

  let error;
  if (row) {
    ({ error } = await supabase
      .from("questionnaire_options")
      .update({ image_path: path })
      .eq("question_key", q.key)
      .eq("value", value));
  } else {
    const i = q.options.findIndex((o) => o.value === value);
    if (i < 0) return { ok: false, error: "請先儲存這個新選項，再上傳照片" };
    const opt = q.options[i];
    ({ error } = await supabase.from("questionnaire_options").insert({
      question_key: q.key,
      value,
      label: opt.label,
      note: opt.note ?? null,
      watch: opt.watch ?? null,
      sort: (i + 1) * 10,
      visible: true,
      image_path: path,
    }));
  }
  if (error) {
    if (path) await supabase.storage.from(PROJECT_IMAGES_BUCKET).remove([path]);
    return { ok: false, error: `照片存檔失敗：${error.message}` };
  }
  if (row?.image_path && row.image_path !== path) await supabase.storage.from(PROJECT_IMAGES_BUCKET).remove([row.image_path]);
  updateTag(QUESTIONNAIRE_TAG);
  return { ok: true };
}
