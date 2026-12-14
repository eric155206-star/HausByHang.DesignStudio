"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { prepareUploads, submitQuestionnaire } from "@/app/(site)/contact/actions";
import { Button } from "@/components/ui/Button";
import { resizeImage } from "@/lib/admin/resize";
import { cn } from "@/lib/cn";
import type { ContactField, ContactInput } from "@/lib/inquiry";
import {
  INQUIRY_UPLOADS_BUCKET,
  OTHER,
  applyOptionRows,
  checkSection,
  countKey,
  counterValue,
  isShown,
  notesFor,
  otherKey,
  parseTimeline,
  selectedOptions,
  summaryRows,
  visibleOptions,
  watchList,
  type Answers,
  type Branch,
  type OptionQuestion,
  type OptionRow,
  type PhotoKind,
  type Question,
  type QuestionnaireTexts,
  type Section,
  type SectionErrors,
} from "@/lib/questionnaire";
import { site } from "@/lib/site";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { publicImageUrl } from "@/lib/supabase/config";

type Photo = { file: File; url: string };
type Screen = "intro" | number | "contact" | "done";
type Draft = { branch: Branch; answers: Answers; contact: Omit<ContactInput, "consent">; step: number | "contact"; savedAt: number };

const DRAFT_KEY = "hbh-questionnaire-draft";
/** 草稿保留 30 天，太舊的就不再提示 */
const DRAFT_DAYS = 30;
/** 每一段大約要花幾分鐘，用來估「約剩幾分鐘」 */
const MINUTES_PER_SECTION = 1.6;

const inputClass =
  "w-full rounded-[4px] border border-line-strong bg-white px-3.5 py-3 text-[15px] text-black placeholder:text-ink-4 transition-colors focus:border-black focus:outline-none aria-[invalid=true]:border-error";

const emptyContact = { name: "", phone: "", lineId: "", email: "" };

function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (!d || (d.branch !== "home" && d.branch !== "biz")) return null;
    if (Date.now() - d.savedAt > DRAFT_DAYS * 24 * 60 * 60 * 1000) return null;
    return d;
  } catch {
    return null;
  }
}

/**
 * 需求問卷：開場選住家或商空 → 分段填寫 → 最後一步留聯絡方式預約丈量 → 送出後看到初步輪廓。
 * 每一段按「下一段」時先在瀏覽器檢查，送出時伺服器整份再檢查一次。
 * 填到哪裡會存在這台手機或電腦的瀏覽器（localStorage），離開再回來可以接著填；照片不存。
 */
export function QuestionnaireFlow({ rows, texts }: { rows: OptionRow[]; texts: QuestionnaireTexts }) {
  const config = useMemo(() => applyOptionRows(rows), [rows]);
  const [screen, setScreen] = useState<Screen>("intro");
  const [branch, setBranch] = useState<Branch>("home");
  const [answers, setAnswers] = useState<Answers>({});
  const [contact, setContact] = useState(emptyContact);
  const [consent, setConsent] = useState(false);
  const [company, setCompany] = useState("");
  const [photos, setPhotos] = useState<Record<PhotoKind, Photo[]>>({ site: [], ref: [] });
  const [errors, setErrors] = useState<SectionErrors>({});
  const [contactErrors, setContactErrors] = useState<Partial<Record<ContactField, string>>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [submitted, setSubmitted] = useState<{ branch: Branch; answers: Answers } | null>(null);
  const [pending, startTransition] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);

  const sections = config.sections[branch];
  const total = sections.length;
  const step = typeof screen === "number" ? screen : screen === "contact" ? total : -1;

  // 第一次打開時看看有沒有上次沒填完的草稿
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage 只能在瀏覽器讀，必須等掛載後
    setDraft(readDraft());
  }, []);

  // 填寫中自動存草稿
  useEffect(() => {
    if (screen === "intro" || screen === "done") return;
    const d: Draft = { branch, answers, contact, step: screen, savedAt: Date.now() };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      // 無痕模式或空間不足時存不了，不影響填寫
    }
  }, [screen, branch, answers, contact]);

  // 換頁時捲回問卷開頭，手機上才不會停在頁面中間
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [screen]);

  // 離開畫面時釋放照片預覽佔用的記憶體
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => [...photosRef.current.site, ...photosRef.current.ref].forEach((p) => URL.revokeObjectURL(p.url)), []);

  function start(b: Branch) {
    if (b !== branch) setAnswers({});
    setBranch(b);
    setErrors({});
    setMessage(null);
    setScreen(0);
  }

  function resume(d: Draft) {
    setBranch(d.branch);
    setAnswers(d.answers ?? {});
    setContact({ ...emptyContact, ...d.contact });
    setScreen(d.step === "contact" ? "contact" : Math.min(Math.max(0, d.step), config.sections[d.branch].length - 1));
    setDraft(null);
  }

  function discardDraft() {
    localStorage.removeItem(DRAFT_KEY);
    setDraft(null);
    setAnswers({});
    setContact(emptyContact);
  }

  function set(key: string, value: unknown) {
    setAnswers((a) => ({ ...a, [key]: value }));
    setErrors((e) => {
      if (!e[key] && !e[otherKey(key)]) return e;
      const next = { ...e };
      delete next[key];
      delete next[otherKey(key)];
      return next;
    });
  }

  function fail(msg: string, found?: SectionErrors) {
    if (found) setErrors(found);
    setMessage(msg);
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function next() {
    if (typeof screen !== "number") return;
    const { errors: found } = checkSection(sections[screen], answers);
    if (Object.keys(found).length) return fail("有幾題需要補上，請再確認一次。", found);
    setErrors({});
    setMessage(null);
    setScreen(screen + 1 < total ? screen + 1 : "contact");
  }

  function back() {
    setMessage(null);
    setErrors({});
    if (screen === "contact") setScreen(total - 1);
    else if (typeof screen === "number") setScreen(screen > 0 ? screen - 1 : "intro");
  }

  /** 照片先在瀏覽器縮小，再用伺服器發的一次性網址直接傳到儲存空間 */
  async function uploadPhotos(): Promise<{ id: string; token: string } | null | false> {
    const count = photos.site.length + photos.ref.length;
    if (!count) return null;
    setProgress("準備上傳照片…");
    const grant = await prepareUploads(photos.site.length, photos.ref.length);
    if (!grant.ok) {
      setMessage(grant.error);
      return false;
    }
    const supabase = createSupabaseBrowserClient();
    let done = 0;
    for (const kind of ["site", "ref"] as PhotoKind[]) {
      for (const [n, photo] of photos[kind].entries()) {
        setProgress(`上傳照片 ${++done} / ${count}…`);
        try {
          const { blob } = await resizeImage(photo.file, { maxEdge: 2400, quality: 0.85 });
          const u = grant.uploads[kind][n];
          const { error } = await supabase.storage
            .from(INQUIRY_UPLOADS_BUCKET)
            .uploadToSignedUrl(u.path, u.token, blob, { contentType: "image/jpeg" });
          if (error) throw error;
        } catch {
          setMessage(`第 ${done} 張照片上傳失敗。可以回到前面移除這張再送出，之後用 Email 傳給我們。`);
          return false;
        }
      }
    }
    return { id: grant.id, token: grant.token };
  }

  function submit() {
    const { errors: found } = checkSection({ key: "contact", title: "", intro: "", questions: config.contact }, answers);
    const ce: Partial<Record<ContactField, string>> = {};
    if (!contact.name.trim()) ce.name = "請填寫怎麼稱呼你";
    if (!contact.phone.trim()) ce.phone = "請填寫手機";
    if (!consent) ce.consent = "請勾選同意個人資料告知事項";
    if (Object.keys(found).length || Object.keys(ce).length) {
      setContactErrors(ce);
      return fail("有幾題需要補上，請再確認一次。", found);
    }
    setMessage(null);
    setContactErrors({});
    startTransition(async () => {
      const draftId = await uploadPhotos();
      if (draftId === false) return setProgress(null);
      setProgress("送出中…");
      const result = await submitQuestionnaire({
        draft: draftId,
        branch,
        answers,
        contact: { ...contact, consent: true },
        company,
      });
      setProgress(null);
      if (result.ok) {
        localStorage.removeItem(DRAFT_KEY);
        setSubmitted({ branch, answers });
        setScreen("done");
        return;
      }
      setContactErrors(result.contactErrors ?? {});
      const bad = result.answerErrors ?? {};
      setErrors(bad);
      // 問卷題目有錯就跳回那一段
      const badSection = sections.findIndex((s) => s.questions.some((q) => bad[q.key] || bad[otherKey(q.key)]));
      if (badSection >= 0) setScreen(badSection);
      fail(result.error);
    });
  }

  function addPhotos(kind: PhotoKind, max: number, files: FileList | null) {
    if (!files) return;
    const picked = [...files].filter((f) => f.type.startsWith("image/"));
    setPhotos((p) => ({
      ...p,
      [kind]: [...p[kind], ...picked.slice(0, max - p[kind].length).map((file) => ({ file, url: URL.createObjectURL(file) }))],
    }));
  }

  function removePhoto(kind: PhotoKind, photo: Photo) {
    URL.revokeObjectURL(photo.url);
    setPhotos((p) => ({ ...p, [kind]: p[kind].filter((x) => x !== photo) }));
  }

  const remaining = step >= 0 && step < total ? Math.max(1, Math.round((total - step) * MINUTES_PER_SECTION)) : 0;
  const headerNote =
    screen === "contact" ? "最後一步・預約丈量" : typeof screen === "number" ? `第 ${screen + 1} / ${total} 段・約剩 ${remaining} 分鐘` : null;

  return (
    <div ref={topRef} className="flex scroll-mt-28 flex-col gap-7">
      {headerNote && (
        <div className="flex flex-col gap-3">
          <p className="text-right text-[13px] text-ink-3 tabular-nums">{headerNote}</p>
          <div className="flex gap-1" aria-hidden>
            {sections.map((s, i) => (
              <span key={s.key} className={cn("h-[3px] flex-1", i <= step ? "bg-black" : "bg-warm-gray")} />
            ))}
            <span className={cn("h-[3px] w-7", screen === "contact" ? "bg-black" : "bg-warm-gray")} />
          </div>
        </div>
      )}

      {message && (
        <p role="alert" className="rounded-[4px] border border-error px-4 py-3 text-sm text-error">
          {message}
        </p>
      )}

      {screen === "intro" && <Intro draft={draft} onStart={start} onResume={resume} onDiscard={discardDraft} config={config} />}

      {typeof screen === "number" && sections[screen] && (
        <SectionView
          section={sections[screen]}
          answers={answers}
          errors={errors}
          set={set}
          photos={photos}
          addPhotos={addPhotos}
          removePhoto={removePhoto}
          disabled={pending}
        />
      )}

      {screen === "contact" && (
        <ContactView
          questions={config.contact}
          answers={answers}
          errors={errors}
          set={set}
          contact={contact}
          setContact={(k, v) => {
            setContact((c) => ({ ...c, [k]: v }));
            setContactErrors((e) => ({ ...e, [k]: undefined }));
          }}
          contactErrors={contactErrors}
          consent={consent}
          setConsent={(v) => {
            setConsent(v);
            setContactErrors((e) => ({ ...e, consent: undefined }));
          }}
          company={company}
          setCompany={setCompany}
        />
      )}

      {screen === "done" && submitted && (
        <Done branch={submitted.branch} sections={config.sections[submitted.branch]} answers={submitted.answers} texts={texts} />
      )}

      {(typeof screen === "number" || screen === "contact") && (
        <div className="grid grid-cols-3 gap-2.5 border-t border-warm-gray pt-5">
          <Button variant="secondary" size="lg" disabled={pending} onClick={back}>
            上一步
          </Button>
          {screen === "contact" ? (
            <Button size="lg" arrow disabled={pending} onClick={submit} className="col-span-2">
              {progress ?? "送出並預約丈量"}
            </Button>
          ) : (
            <Button size="lg" arrow onClick={next} className="col-span-2">
              {screen === total - 1 ? "下一步：預約丈量" : "下一段"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/* ───────── 開場 ───────── */

function Intro({
  draft,
  onStart,
  onResume,
  onDiscard,
  config,
}: {
  draft: Draft | null;
  onStart: (b: Branch) => void;
  onResume: (d: Draft) => void;
  onDiscard: () => void;
  config: ReturnType<typeof applyOptionRows>;
}) {
  const where =
    draft && (draft.step === "contact" ? "最後一步「預約丈量」" : `「${config.sections[draft.branch][draft.step]?.title ?? ""}」`);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <h2 className="text-[clamp(22px,3vw,28px)] leading-[1.45]">先讓我們認識你的空間</h2>
        <p className="text-[15px] leading-[1.9] text-ink-2">
          這份問卷就是設計師丈量前的功課。你的回答會變成丈量時的檢查清單，也是空間提案的起點。填完最後一步留下聯絡方式，設計師會跟你約丈量時間。
        </p>
      </div>
      <ul className="flex flex-col gap-2 bg-surface px-5 py-4 text-sm leading-[1.8] text-ink">
        <li>約 8 分鐘，大部分題目用點的就好</li>
        <li>會自動存草稿，離開再回來可以接著填</li>
        <li>不確定的題目可以略過，丈量那天再一起聊</li>
      </ul>

      {draft && (
        <div className="flex flex-col gap-3 border border-black px-5 py-4">
          <p className="text-sm text-ink">你上次填到{where}，要接著填嗎？</p>
          <div className="flex flex-wrap gap-2">
            <Button size="md" arrow onClick={() => onResume(draft)}>
              接著填
            </Button>
            <Button size="md" variant="ghost" onClick={onDiscard}>
              重新開始
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <p className="text-[15px] font-medium text-black">這次要裝修的是</p>
        <button
          type="button"
          onClick={() => onStart("home")}
          className="flex min-h-16 items-center justify-between gap-4 rounded-[4px] border-[1.5px] border-black bg-black px-5 py-3 text-left text-white transition-colors hover:bg-ink"
        >
          <span className="text-base font-medium">住家</span>
          <span className="text-[13px] text-warm-gray">老屋翻修、新成屋、預售屋</span>
        </button>
        <button
          type="button"
          onClick={() => onStart("biz")}
          className="flex min-h-16 items-center justify-between gap-4 rounded-[4px] border-[1.5px] border-black bg-white px-5 py-3 text-left text-black transition-colors hover:bg-surface-hover"
        >
          <span className="text-base font-medium">商業空間</span>
          <span className="text-[13px] text-ink-3">餐廳、店面、辦公室</span>
        </button>
      </div>
    </div>
  );
}

/* ───────── 一段問卷 ───────── */

type FieldProps = {
  answers: Answers;
  errors: SectionErrors;
  set: (key: string, value: unknown) => void;
};

function SectionView({
  section,
  photos,
  addPhotos,
  removePhoto,
  disabled,
  ...field
}: FieldProps & {
  section: Section;
  photos: Record<PhotoKind, Photo[]>;
  addPhotos: (kind: PhotoKind, max: number, files: FileList | null) => void;
  removePhoto: (kind: PhotoKind, photo: Photo) => void;
  disabled: boolean;
}) {
  const shown = section.questions.filter((q) => isShown(q, field.answers));
  const firstTagged = shown.findIndex((q) => q.tag);
  const taggedCount = shown.filter((q) => q.tag).length;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h2 className="text-[clamp(22px,3vw,26px)]">{section.title}</h2>
        <p className="text-[15px] leading-[1.9] text-ink-2">{section.intro}</p>
      </div>
      {shown.map((q, i) => (
        <div key={q.key} className="flex flex-col gap-8">
          {i === firstTagged && (
            <p className="border-t border-warm-gray pt-6 text-[13px] text-ink-3">
              因為你選了「{shown[i].tag}」，多問 {taggedCount} 題
            </p>
          )}
          {q.type === "photos" ? (
            <PhotoField
              q={q}
              photos={photos[q.kind]}
              onAdd={(files) => addPhotos(q.kind, q.max, files)}
              onRemove={(p) => removePhoto(q.kind, p)}
              disabled={disabled}
            />
          ) : (
            <QuestionField q={q} {...field} />
          )}
        </div>
      ))}
    </div>
  );
}

function Label({ q, htmlFor }: { q: Question; htmlFor?: string }) {
  const Tag = htmlFor ? "label" : "p";
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Tag {...(htmlFor ? { htmlFor } : {})} className="text-base font-medium text-black">
          {q.label}
          {q.required && <span className="text-error"> *</span>}
        </Tag>
        {q.tag && <span className="bg-warm-gray px-2 py-0.5 text-xs text-ink">{q.tag}</span>}
      </div>
      {q.hint && <p className="text-[13px] leading-[1.7] text-ink-3">{q.hint}</p>}
    </div>
  );
}

function ErrorText({ children }: { children: string | undefined }) {
  return children ? <p className="text-[13px] text-error">{children}</p> : null;
}

function Notes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return (
    <div className="flex flex-col gap-1 bg-surface px-4 py-3" aria-live="polite">
      <p className="text-xs text-ink-3">設計師備註</p>
      {notes.map((n) => (
        <p key={n} className="text-sm leading-[1.8] text-ink">
          {n}
        </p>
      ))}
    </div>
  );
}

const chip = (on: boolean) =>
  cn(
    "min-h-11 rounded-full border px-4 py-2 text-[15px] leading-tight transition-colors",
    on ? "border-black bg-black text-white" : "border-line-strong bg-white text-ink hover:border-ink-3",
  );
const block = (on: boolean) =>
  cn(
    "min-h-12 rounded-[4px] border px-4 py-2.5 text-left text-[15px] leading-snug transition-colors",
    on ? "border-black bg-black text-white" : "border-line-strong bg-white text-ink hover:border-ink-3",
  );

function Stepper({ label, value, min, onChange }: { label: string; value: number; min: number; onChange: (n: number) => void }) {
  const btn = "flex size-11 items-center justify-center rounded-[4px] border border-line-strong bg-white text-xl text-ink disabled:opacity-40";
  return (
    <div className="flex items-center justify-between border-b border-warm-gray py-1.5">
      <span className="text-[15px] text-ink">{label}</span>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`${label}減少`} className={btn} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <span className="w-6 text-center text-[17px] font-medium tabular-nums" aria-live="polite">
          {value}
        </span>
        <button type="button" aria-label={`${label}增加`} className={btn} disabled={value >= 20} onClick={() => onChange(value + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

function QuestionField({ q, answers, errors, set }: FieldProps & { q: Question }) {
  const error = errors[q.key];
  const id = `q-${q.key}`;

  if (q.type === "number") {
    return (
      <div className="flex flex-col gap-3">
        <Label q={q} htmlFor={id} />
        <div className="flex items-center gap-2">
          <input
            id={id}
            inputMode="decimal"
            value={String(answers[q.key] ?? "")}
            placeholder={q.placeholder}
            aria-invalid={error ? true : undefined}
            onChange={(e) => set(q.key, e.target.value)}
            className={cn(inputClass, "max-w-40")}
          />
          <span className="text-[15px] text-ink-2">{q.unit}</span>
        </div>
        <ErrorText>{error}</ErrorText>
      </div>
    );
  }

  if (q.type === "textarea") {
    return (
      <div className="flex flex-col gap-3">
        <Label q={q} htmlFor={id} />
        <textarea
          id={id}
          rows={4}
          value={String(answers[q.key] ?? "")}
          placeholder={q.placeholder}
          aria-invalid={error ? true : undefined}
          onChange={(e) => set(q.key, e.target.value)}
          className={cn(inputClass, "resize-y leading-[1.8]")}
        />
        <ErrorText>{error}</ErrorText>
      </div>
    );
  }

  if (q.type === "photos") return null;
  return <OptionField q={q} answers={answers} errors={errors} set={set} />;
}

function OptionField({ q, answers, errors, set }: FieldProps & { q: OptionQuestion }) {
  const options = visibleOptions(q);
  const notes = notesFor(q, answers);
  const error = errors[q.key];
  const picked = selectedOptions(q, answers).map((x) => x.value);

  let body: ReactNode;
  if (q.type === "counter") {
    const c = counterValue(q, answers);
    body = (
      <div className="flex flex-col">
        {options.map((opt) => (
          <Stepper
            key={opt.value}
            label={opt.label}
            value={c[opt.value]}
            min={q.min[opt.value] ?? 0}
            onChange={(n) => set(q.key, { ...c, [opt.value]: n })}
          />
        ))}
      </div>
    );
  } else if (q.type === "scale") {
    body = (
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={q.label}>
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={picked.includes(opt.value)}
              onClick={() => set(q.key, Number(opt.value))}
              className={cn(
                "h-12 rounded-[4px] border text-base tabular-nums transition-colors",
                picked.includes(opt.value) ? "border-black bg-black text-white" : "border-line-strong bg-white text-ink",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="flex justify-between gap-4 text-xs text-ink-3">
          <span>{q.minLabel}</span>
          <span className="text-right">{q.maxLabel}</span>
        </div>
      </div>
    );
  } else if (q.type === "cards") {
    const photos = options.some((opt) => opt.image);
    body = (
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((opt) => {
          const on = picked.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const list = on ? picked.filter((x) => x !== opt.value) : [...picked, opt.value].slice(-q.max);
                set(q.key, list);
              }}
              className={cn("rounded-[4px] border-2 bg-white p-1.5 text-left transition-colors", on ? "border-black" : "border-surface")}
            >
              {opt.image ? (
                <span className="relative block aspect-[4/3] overflow-hidden">
                  <Image src={publicImageUrl(opt.image)} alt="" fill sizes="(min-width: 640px) 240px, 45vw" className="object-cover" />
                </span>
              ) : (
                <span className={cn("block", photos ? "aspect-[4/3]" : "h-[72px]", opt.swatch ?? "bg-surface")} aria-hidden />
              )}
              <span className="block px-1 pb-0.5 pt-2.5 text-sm text-ink">{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  } else {
    const multi = q.type === "multi";
    const layout = q.type === "single" ? (q.layout ?? "chips") : "chips";
    const toggle = (value: string) => {
      if (!multi) return set(q.key, picked.includes(value) ? "" : value);
      let list = picked.includes(value) ? picked.filter((x) => x !== value) : [...picked, value];
      if (!picked.includes(value) && q.exclusive) list = value === q.exclusive ? [value] : list.filter((x) => x !== q.exclusive);
      if (q.max && list.length > q.max) list = list.slice(-q.max);
      set(q.key, list);
    };
    body = (
      <div
        className={cn(
          layout === "chips" && "flex flex-wrap gap-2",
          layout === "list" && "flex flex-col gap-2",
          layout === "grid" && "grid grid-cols-2 gap-2",
        )}
        role={multi ? "group" : "radiogroup"}
        aria-label={q.label}
      >
        {options.map((opt) => {
          const on = picked.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              {...(multi ? { "aria-pressed": on } : { role: "radio", "aria-checked": on })}
              onClick={() => toggle(opt.value)}
              className={layout === "chips" ? chip(on) : block(on)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  const otherOn = picked.includes(OTHER) && "otherInput" in q && q.otherInput;
  const counts = q.type === "multi" && q.counts ? (answers[countKey(q.key)] as Record<string, number> | undefined) ?? {} : null;

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="contents">
        <Label q={q} />
      </legend>
      {body}
      {otherOn && (
        <input
          aria-label={`${q.label}：其他`}
          value={String(answers[otherKey(q.key)] ?? "")}
          placeholder={"otherInput" in q ? q.otherInput : ""}
          aria-invalid={errors[otherKey(q.key)] ? true : undefined}
          onChange={(e) => set(otherKey(q.key), e.target.value)}
          className={inputClass}
        />
      )}
      {counts && q.type === "multi" && (
        <div className="flex flex-col">
          {options
            .filter((opt) => picked.includes(opt.value) && opt.value !== q.exclusive)
            .map((opt) => (
              <Stepper
                key={opt.value}
                label={`${opt.value === OTHER ? "其他毛孩" : opt.label}的數量`}
                value={Number(counts[opt.value]) || 1}
                min={1}
                onChange={(n) => set(countKey(q.key), { ...counts, [opt.value]: n })}
              />
            ))}
        </div>
      )}
      <Notes notes={notes} />
      <ErrorText>{error ?? errors[otherKey(q.key)]}</ErrorText>
    </fieldset>
  );
}

function PhotoField({
  q,
  photos,
  onAdd,
  onRemove,
  disabled,
}: {
  q: Extract<Question, { type: "photos" }>;
  photos: Photo[];
  onAdd: (files: FileList | null) => void;
  onRemove: (p: Photo) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3">
      <Label q={q} />
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {photos.map((p, n) => (
            <li key={p.url} className="relative aspect-square overflow-hidden bg-warm-gray">
              {/* 本機預覽圖，不經過 next/image */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`${q.label} ${n + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => onRemove(p)}
                disabled={disabled}
                className="absolute right-1 top-1 rounded-[4px] bg-black px-1.5 py-0.5 text-[11px] text-white"
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      )}
      {photos.length < q.max && (
        <label className="flex cursor-pointer flex-col items-center gap-1.5 border border-dashed border-taupe px-4 py-5 text-center hover:bg-surface">
          <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-ink-3">
            <path d="M4 7h3l2-2h6l2 2h3v12H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          <span className="text-sm text-ink">選擇照片</span>
          <span className="text-xs text-ink-3">
            已選 {photos.length} / {q.max} 張
          </span>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              onAdd(e.target.files);
              if (inputRef.current) inputRef.current.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

/* ───────── 最後一步：預約丈量 ───────── */

function ContactView({
  questions,
  answers,
  errors,
  set,
  contact,
  setContact,
  contactErrors,
  consent,
  setConsent,
  company,
  setCompany,
}: FieldProps & {
  questions: OptionQuestion[];
  contact: typeof emptyContact;
  setContact: (k: keyof typeof emptyContact, v: string) => void;
  contactErrors: Partial<Record<ContactField, string>>;
  consent: boolean;
  setConsent: (v: boolean) => void;
  company: string;
  setCompany: (v: string) => void;
}) {
  const fields: { k: keyof typeof emptyContact; label: string; required?: boolean; hint?: string; type?: string; inputMode?: "tel" | "email"; placeholder?: string; autoComplete: string }[] = [
    { k: "name", label: "怎麼稱呼你", required: true, placeholder: "例如 王小姐", autoComplete: "name" },
    { k: "phone", label: "手機", required: true, inputMode: "tel", type: "tel", placeholder: "0912 345 678", autoComplete: "tel" },
    { k: "lineId", label: "LINE ID", hint: "選填", autoComplete: "off" },
    { k: "email", label: "Email", hint: "選填，用來寄問卷摘要給你", inputMode: "email", type: "email", autoComplete: "email" },
  ];
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-3">
        <h2 className="text-[clamp(22px,3vw,26px)]">預約丈量</h2>
        <p className="text-[15px] leading-[1.9] text-ink-2">問卷已經填好了。留下聯絡方式，設計師看過你的回答後，會親自跟你約丈量時間。</p>
      </div>
      {fields.map((f) => (
        <div key={f.k} className="flex flex-col gap-2">
          <label htmlFor={`c-${f.k}`} className="text-base font-medium text-black">
            {f.label}
            {f.required && <span className="text-error"> *</span>}
            {f.hint && <span className="ml-2 text-[13px] font-normal text-ink-3">{f.hint}</span>}
          </label>
          <input
            id={`c-${f.k}`}
            type={f.type ?? "text"}
            inputMode={f.inputMode}
            autoComplete={f.autoComplete}
            value={contact[f.k]}
            placeholder={f.placeholder}
            aria-invalid={contactErrors[f.k] ? true : undefined}
            onChange={(e) => setContact(f.k, e.target.value)}
            className={inputClass}
          />
          <ErrorText>{contactErrors[f.k]}</ErrorText>
        </div>
      ))}
      {questions.map((q) => (
        <OptionField key={q.key} q={q} answers={answers} errors={errors} set={set} />
      ))}

      {/* Honeypot：人看不到，機器人會填 */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          公司名稱
          <input tabIndex={-1} autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
      </div>

      <PrivacyNotice />
      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2.5 text-sm leading-[1.7] text-ink">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-invalid={contactErrors.consent ? true : undefined}
            className="mt-[5px] size-4 shrink-0 accent-black"
          />
          <span>
            我已閱讀並同意上述個人資料告知事項<span className="text-error"> *</span>
          </span>
        </label>
        <ErrorText>{contactErrors.consent}</ErrorText>
      </div>
    </div>
  );
}

/** 個資法第 8 條告知事項。正式上線前建議請律師確認文字。 */
function PrivacyNotice() {
  return (
    <details className="rounded-[4px] bg-surface px-4 py-3 text-[13px] leading-[1.8] text-ink-2">
      <summary className="cursor-pointer text-ink">個人資料蒐集告知事項</summary>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5">
        <li>蒐集者：{site.nameZh}（{site.name}）。</li>
        <li>蒐集目的：回覆您的室內設計諮詢、安排丈量與提供設計服務（客戶管理與服務），以及以不具名方式統計客群。</li>
        <li>個人資料類別：稱呼、電話、LINE ID、Email、年齡區間，以及您在問卷中填寫的房屋、家庭成員、生活習慣與上傳的照片。</li>
        <li>利用期間：自蒐集日起至蒐集目的完成，或您要求刪除為止。</li>
        <li>利用地區與對象：僅限臺灣地區，由本公司人員用於聯繫與服務，不提供給第三方。</li>
        <li>您的權利：可依個人資料保護法第 3 條，來信 {site.email} 請求查詢、閱覽、製給複本、補充或更正、停止蒐集處理利用或刪除。</li>
        <li>若您選擇不提供必填資料，我們將無法與您聯繫或提供服務。</li>
      </ol>
    </details>
  );
}

/* ───────── 送出後 ───────── */

const FALLBACK_WATCH = ["各區的採光與通風", "既有格局與結構限制"];

function Done({ branch, sections, answers, texts }: { branch: Branch; sections: Section[]; answers: Answers; texts: QuestionnaireTexts }) {
  const summary = summaryRows(branch, sections, answers);
  const watch = watchList(sections, answers);
  const shownWatch = (watch.length >= 3 ? watch : [...watch, ...FALLBACK_WATCH.slice(0, 3 - watch.length)]).slice(0, 5);
  const timeline = parseTimeline(texts["done.timeline"]);
  const prep = texts[branch === "home" ? "done.prep.home" : "done.prep.biz"];
  const home = branch === "home";
  return (
    <div className="flex flex-col gap-7" role="status">
      <div className="flex flex-col gap-3">
        <p className="text-[13px] tracking-[0.08em] text-ink-3">已送出</p>
        <h2 className="text-[clamp(22px,3vw,28px)] leading-[1.45]">
          {home ? "謝謝你，我們已經開始認識你的家了" : "謝謝你，我們已經開始認識你的品牌了"}
        </h2>
      </div>
      <div className="flex flex-col gap-3 border border-black p-5">
        <p className="text-[15px] font-semibold text-black">{home ? "我們目前理解的你家" : "我們目前理解的你的空間"}</p>
        <dl className="flex flex-col gap-1.5">
          {summary.map((r) => (
            <div key={r.k} className="grid grid-cols-[4.5em_minmax(0,1fr)] gap-2 text-sm leading-[1.75]">
              <dt className="text-ink-3">{r.k}</dt>
              <dd className="text-ink">{r.v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex flex-col gap-2.5 bg-surface p-5">
        <p className="text-[15px] font-semibold text-black">丈量時我們會特別留意</p>
        <ul className="flex flex-col gap-1 text-sm leading-[1.75] text-ink">
          {shownWatch.map((w) => (
            <li key={w}>・{w}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-[15px] font-semibold text-black">接下來會發生的事</p>
        <dl className="grid grid-cols-[minmax(0,7em)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm leading-[1.75]">
          {timeline.map((t) => (
            <div key={`${t.when}${t.what}`} className="contents">
              <dt className="text-ink-3">{t.when}</dt>
              <dd className="text-ink">{t.what}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-[15px] font-semibold text-black">丈量前可以先準備</p>
        <p className="text-sm leading-[1.8] text-ink-2">{prep}</p>
      </div>
      <div className="flex flex-col gap-2.5">
        <Link
          href="/projects"
          className="flex min-h-13 items-center justify-center rounded-[4px] bg-black px-5 text-[15px] font-medium text-white hover:bg-ink"
        >
          先看看其他作品
        </Link>
        <a
          href={site.instagram}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 items-center justify-center rounded-[4px] border-[1.5px] border-black px-5 text-[15px] font-medium text-black hover:bg-surface-hover"
        >
          追蹤 Instagram
        </a>
      </div>
    </div>
  );
}
