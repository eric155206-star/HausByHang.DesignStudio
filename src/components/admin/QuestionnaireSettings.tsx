"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  resetQuestionOptions,
  saveQuestionnaireTexts,
  saveQuestionOptions,
} from "@/app/admin/(dashboard)/questionnaire/actions";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { adminInput } from "./styles";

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
};

export type QuestionGroup = {
  title: string;
  questions: {
    key: string;
    label: string;
    type: string;
    canAdd: boolean;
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
      { value: "", label: "", note: "", watch: "", visible: true, locked: false, custom: true },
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
