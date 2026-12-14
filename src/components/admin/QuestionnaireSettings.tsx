"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  resetQuestionOptions,
  saveQuestionnaireTexts,
  saveQuestionOptions,
  setQuestionOptionImage,
} from "@/app/admin/(dashboard)/questionnaire/actions";
import { Button } from "@/components/ui/Button";
import { cropImage, loadImage, ORIGINAL_MAX_EDGE, resizeImage, type PixelArea } from "@/lib/admin/resize";
import { cn } from "@/lib/cn";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { PROJECT_IMAGES_BUCKET, publicImageUrl } from "@/lib/supabase/config";
import { CropDialog } from "./CropDialog";
import { adminInput } from "./styles";

/** 問卷卡片上的照片很小，長邊 1200 px 就夠清楚 */
const OPTION_PHOTO_EDGE = 1200;

/**
 * 後台「問卷設定」的編輯介面。每一題一張卡片，各自儲存；
 * 送出後頁面的文字另外一張表單。題目本身不在這裡改。
 */

export type OptionDraft = {
  /** 新增、還沒儲存的選項沒有 value */
  value: string;
  label: string;
  note: string;
  watch: string;
  visible: boolean;
  locked: boolean;
  custom: boolean;
  /** 示意照片在 Storage 的路徑（只有看圖選的題目有） */
  image: string | null;
};

export type QuestionGroup = {
  title: string;
  questions: {
    key: string;
    label: string;
    type: string;
    canAdd: boolean;
    /** 看圖選：每個選項可以放一張示意照片 */
    photo: boolean;
    options: OptionDraft[];
  }[];
};

type Message = { error?: boolean; text: string } | null;

function Status({ message }: { message: Message }) {
  if (!message) return null;
  return (
    <p role="status" className={message.error ? "text-sm text-error" : "text-sm text-ink-2"}>
      {message.text}
    </p>
  );
}

export function QuestionSettings({ questions }: { questions: QuestionGroup["questions"] }) {
  return (
    <div className="flex flex-col gap-4">
      {questions.map((q) => (
        <QuestionCard key={q.key} question={q} />
      ))}
    </div>
  );
}

function QuestionCard({ question }: { question: QuestionGroup["questions"][number] }) {
  const router = useRouter();
  const [options, setOptions] = useState(question.options);
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [pending, start] = useTransition();

  function update(i: number, patch: Partial<OptionDraft>) {
    setOptions((list) => list.map((o, j) => (j === i ? { ...o, ...patch } : o)));
    setDirty(true);
    setMessage(null);
  }
  function move(i: number, d: -1 | 1) {
    setOptions((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  }
  function remove(i: number) {
    setOptions((list) => list.filter((_, j) => j !== i));
    setDirty(true);
  }
  function add() {
    setOptions((list) => [
      ...list,
      { value: "", label: "", note: "", watch: "", visible: true, locked: false, custom: true, image: null },
    ]);
    setDirty(true);
    setOpen(true);
  }

  const withNotes = options.filter((o) => o.note || o.watch).length;

  return (
    <article className="border border-line-strong bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left hover:bg-surface-hover"
      >
        <span className="flex flex-col gap-1">
          <span className="text-[15px] text-black">{question.label}</span>
          <span className="text-xs text-ink-3">
            {question.type}・{options.length} 個選項{withNotes ? `・${withNotes} 個有備註` : ""}
            {dirty ? "・尚未儲存" : ""}
          </span>
        </span>
        <span className="text-sm text-ink-3">{open ? "收起" : "編輯"}</span>
      </button>

      {open && (
        <div className="flex flex-col gap-4 border-t border-line-strong px-5 py-4">
          <ol className="flex flex-col gap-3">
            {options.map((o, i) => (
              <li
                key={o.value || `new-${i}`}
                className={cn("flex flex-col gap-2 border border-line-strong p-3", !o.visible && "bg-surface")}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={o.label}
                    onChange={(e) => update(i, { label: e.target.value })}
                    placeholder="選項文字"
                    aria-label="選項文字"
                    maxLength={60}
                    className={cn(adminInput, "min-w-0 flex-1")}
                  />
                  <label className="flex items-center gap-1 text-sm text-ink-2">
                    <input
                      type="checkbox"
                      checked={o.visible}
                      disabled={o.locked}
                      onChange={(e) => update(i, { visible: e.target.checked })}
                    />
                    顯示
                  </label>
                  <button
                    type="button"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label="往上移"
                    className="px-2 text-ink-2 hover:text-black disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 1)}
                    disabled={i === options.length - 1}
                    aria-label="往下移"
                    className="px-2 text-ink-2 hover:text-black disabled:opacity-30"
                  >
                    ↓
                  </button>
                  {o.custom && (
                    <button
                      type="button"
                      onClick={() => remove(i)}
                      className="px-2 text-sm text-error hover:underline"
                    >
                      刪除
                    </button>
                  )}
                </div>
                {question.photo && (
                  <OptionPhoto
                    questionKey={question.key}
                    value={o.value}
                    label={o.label}
                    image={o.image}
                    onChange={(image) =>
                      setOptions((list) => list.map((x) => (x.value && x.value === o.value ? { ...x, image } : x)))
                    }
                  />
                )}
                {o.locked && (
                  <p className="text-xs text-ink-3">這個選項會帶出後面的題目，只能改文字，不能隱藏。</p>
                )}
                <label className="flex flex-col gap-1 text-xs text-ink-3">
                  設計師備註（客人選了會出現在題目下方）
                  <textarea
                    value={o.note}
                    onChange={(e) => update(i, { note: e.target.value })}
                    rows={2}
                    maxLength={300}
                    className={adminInput}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-ink-3">
                  丈量留意清單（列在送出後的摘要與通知信，留空就不列）
                  <input
                    value={o.watch}
                    onChange={(e) => update(i, { watch: e.target.value })}
                    maxLength={60}
                    className={adminInput}
                  />
                </label>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center gap-3">
            {question.canAdd && (
              <Button variant="secondary" size="sm" onClick={add} disabled={pending}>
                ＋ 新增選項
              </Button>
            )}
            <Button
              size="sm"
              disabled={pending || !dirty}
              onClick={() => {
                setMessage(null);
                start(async () => {
                  const result = await saveQuestionOptions(
                    question.key,
                    options.map((o) => ({
                      value: o.value || undefined,
                      label: o.label,
                      note: o.note,
                      watch: o.watch,
                      visible: o.visible,
                    })),
                  );
                  if (result.ok) {
                    setDirty(false);
                    setMessage({ text: "已儲存，前台問卷已更新" });
                    // 新增的選項存檔後才有 value，重新整理拿最新資料
                    setOptions((list) => list.map((o) => (o.value ? o : { ...o, value: o.label.trim() })));
                    router.refresh();
                  } else {
                    setMessage({ error: true, text: result.error });
                  }
                });
              }}
            >
              {pending ? "儲存中…" : "儲存"}
            </Button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!confirm(`「${question.label}」恢復成預設選項？後台改過的文字、備註和新增的選項都會移除。`)) return;
                start(async () => {
                  const result = await resetQuestionOptions(question.key);
                  if (result.ok) {
                    // 卡片的 state 不會隨 refresh 更新，重新載入頁面拿預設值
                    window.location.reload();
                  } else {
                    setMessage({ error: true, text: result.error });
                  }
                });
              }}
              className="text-sm text-ink-3 hover:text-black hover:underline disabled:opacity-40"
            >
              恢復預設
            </button>
            <Status message={message} />
          </div>
        </div>
      )}
    </article>
  );
}

export function TextSettings({
  fields,
  texts,
}: {
  fields: { key: string; label: string; hint: string; rows: number }[];
  texts: Record<string, string>;
}) {
  const router = useRouter();
  const [values, setValues] = useState(texts);
  const [message, setMessage] = useState<Message>(null);
  const [pending, start] = useTransition();

  return (
    <section className="flex flex-col gap-5 border border-line-strong bg-white p-6">
      {fields.map((f) => (
        <label key={f.key} className="flex flex-col gap-2 text-sm">
          {f.label}
          <textarea
            value={values[f.key] ?? ""}
            onChange={(e) => {
              setValues((v) => ({ ...v, [f.key]: e.target.value }));
              setMessage(null);
            }}
            rows={f.rows}
            maxLength={1000}
            className={adminInput}
          />
          {f.hint && <span className="text-xs text-ink-3">{f.hint}</span>}
        </label>
      ))}
      <p className="text-xs text-ink-3">清空某一欄後儲存，會回到預設文字。</p>
      <div className="flex flex-wrap items-center gap-4">
        <Button
          disabled={pending}
          onClick={() => {
            setMessage(null);
            start(async () => {
              const result = await saveQuestionnaireTexts(values);
              setMessage(result.ok ? { text: "已儲存，前台問卷已更新" } : { error: true, text: result.error });
              if (result.ok) router.refresh();
            });
          }}
        >
          {pending ? "儲存中…" : "儲存"}
        </Button>
        <Status message={message} />
      </div>
    </section>
  );
}

/** 看圖選的選項照片：上傳（先裁成 4:3）、更換、移除。動作立即生效，不用再按儲存。 */
function OptionPhoto({
  questionKey,
  value,
  label,
  image,
  onChange,
}: {
  questionKey: string;
  value: string;
  label: string;
  image: string | null;
  onChange: (image: string | null) => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<{ url: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  function reset() {
    if (source) URL.revokeObjectURL(source.url);
    setSource(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function pick(file: File) {
    setMessage(null);
    setBusy(true);
    try {
      const { blob } = await resizeImage(file, { maxEdge: ORIGINAL_MAX_EDGE, quality: 0.95 });
      setSource({ url: URL.createObjectURL(blob), blob });
    } catch (e) {
      setMessage({ error: true, text: e instanceof Error ? e.message : "照片讀取失敗" });
      if (inputRef.current) inputRef.current.value = "";
    } finally {
      setBusy(false);
    }
  }

  async function save(area: PixelArea | undefined) {
    if (!source || !area) return;
    const current = source;
    setSource(null);
    setBusy(true);
    try {
      const img = await loadImage(current.url);
      const { blob } = await cropImage(img, area, OPTION_PHOTO_EDGE);
      const path = `questionnaire/${questionKey}/${crypto.randomUUID()}.jpg`;
      const { error } = await createSupabaseBrowserClient()
        .storage.from(PROJECT_IMAGES_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
      if (error) throw new Error(`上傳失敗：${error.message}`);
      const result = await setQuestionOptionImage(questionKey, value, path);
      if (!result.ok) throw new Error(result.error);
      onChange(path);
      setMessage({ text: "照片已更新，前台問卷已更新" });
      router.refresh();
    } catch (e) {
      setMessage({ error: true, text: e instanceof Error ? e.message : "上傳失敗" });
    } finally {
      URL.revokeObjectURL(current.url);
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function remove() {
    if (!confirm(`移除「${label}」的照片？前台會改回色塊。`)) return;
    setMessage(null);
    setBusy(true);
    const result = await setQuestionOptionImage(questionKey, value, null);
    setBusy(false);
    if (result.ok) {
      onChange(null);
      setMessage({ text: "已移除照片" });
      router.refresh();
    } else {
      setMessage({ error: true, text: result.error });
    }
  }

  if (!value) return <p className="text-xs text-ink-3">先按「儲存」把這個新選項存起來，才能放照片。</p>;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative aspect-[4/3] w-28 shrink-0 overflow-hidden bg-surface">
        {image ? (
          <Image src={publicImageUrl(image)} alt={label} fill sizes="112px" className="object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-xs text-ink-4">色塊</span>
        )}
      </div>
      <div className="flex flex-col items-start gap-1">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void pick(file);
          }}
        />
        <div className="flex gap-3 text-sm">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="text-black underline disabled:opacity-40"
          >
            {busy ? "處理中…" : image ? "更換照片" : "上傳照片"}
          </button>
          {image && (
            <button type="button" disabled={busy} onClick={remove} className="text-error hover:underline disabled:opacity-40">
              移除
            </button>
          )}
        </div>
        <span className="text-xs text-ink-3">會裁成 4:3，上傳後立即生效</span>
        <Status message={message} />
      </div>
      {source && (
        <CropDialog
          src={source.url}
          title={`「${label}」的照片`}
          crops={[{ key: "desktop", label: "4:3", ratio: 4 / 3 }]}
          minWidth={600}
          onCancel={reset}
          onConfirm={(areas) => void save(areas.desktop)}
        />
      )}
    </div>
  );
}
