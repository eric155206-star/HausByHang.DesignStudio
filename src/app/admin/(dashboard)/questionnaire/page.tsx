import type { Metadata } from "next";
import Link from "next/link";
import { QuestionSettings, TextSettings, type QuestionGroup } from "@/components/admin/QuestionnaireSettings";
import { requireAdmin } from "@/lib/admin/auth";
import { cn } from "@/lib/cn";
import {
  applyOptionRows,
  canAddOptions,
  defaultTexts,
  isOptionQuestion,
  textFields,
  type OptionQuestion,
  type OptionRow,
  type QuestionnaireTexts,
} from "@/lib/questionnaire";

export const metadata: Metadata = { title: "問卷設定" };

const tabs = [
  { key: "home", label: "住宅" },
  { key: "biz", label: "商業空間" },
  { key: "contact", label: "預約丈量" },
  { key: "texts", label: "送出後文字" },
] as const;
type Tab = (typeof tabs)[number]["key"];

const typeLabel: Record<OptionQuestion["type"], string> = {
  single: "單選",
  multi: "複選",
  cards: "看圖選",
  scale: "1–5 量表",
  counter: "人數",
};

function toGroup(title: string, questions: OptionQuestion[]): QuestionGroup {
  return {
    title,
    questions: questions.map((q) => ({
      key: q.key,
      label: q.label,
      type: typeLabel[q.type],
      canAdd: canAddOptions(q),
      photo: q.type === "cards",
      options: q.options.map((o) => ({
        value: o.value,
        label: o.label,
        note: o.note ?? "",
        watch: o.watch ?? "",
        visible: o.visible !== false,
        locked: !!o.locked,
        custom: !!o.custom,
        image: o.image ?? null,
      })),
    })),
  };
}

export default async function QuestionnaireSettingsPage({ searchParams }: PageProps<"/admin/questionnaire">) {
  const { tab: rawTab } = await searchParams;
  const tab: Tab = tabs.some((t) => t.key === rawTab) ? (rawTab as Tab) : "home";

  const { supabase } = await requireAdmin();
  // 後台讀即時資料，不走前台的快取
  const [opts, txt] = await Promise.all([
    supabase.from("questionnaire_options").select("question_key, value, label, note, watch, sort, visible, image_path"),
    supabase.from("questionnaire_texts").select("key, value"),
  ]);
  const error = opts.error ?? txt.error;
  const merged = applyOptionRows((opts.data ?? []) as OptionRow[]);
  const texts: QuestionnaireTexts = { ...defaultTexts };
  for (const r of txt.data ?? []) if (r.key in texts) texts[r.key as keyof QuestionnaireTexts] = r.value;

  let groups: QuestionGroup[] = [];
  if (tab === "home" || tab === "biz") {
    groups = merged.sections[tab].map((s, i) =>
      toGroup(`第 ${i + 1} 段　${s.title}`, s.questions.filter(isOptionQuestion)),
    );
  } else if (tab === "contact") {
    groups = [toGroup("最後一步　預約丈量", merged.contact.filter(isOptionQuestion))];
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl">問卷設定</h1>
        <p className="max-w-[52em] text-sm leading-[1.8] text-ink-3">
          可以改選項文字、排序、顯示或隱藏、新增選項，以及「設計師備註」（客人選了才出現在題目下方）和「丈量留意清單」（列在送出後的摘要與通知信）。
          每一題按「儲存」後，前台問卷立刻更新。題目本身、題型、必填與出現條件寫在程式裡，要調整請找工程。
        </p>
      </div>

      <nav className="flex gap-1 overflow-x-auto border-b border-line-strong" aria-label="問卷">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/admin/questionnaire?tab=${t.key}`}
            aria-current={t.key === tab ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-4 py-2 text-sm",
              t.key === tab ? "border-black text-black" : "border-transparent text-ink-3 hover:text-black",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {error && <p className="text-sm text-error">讀取失敗：{error.message}（請確認問卷設定的 SQL 已執行）。下面顯示的是預設值。</p>}

      {tab === "texts" ? (
        <TextSettings fields={textFields} texts={texts} />
      ) : (
        groups.map((g) => (
          <section key={g.title} className="flex flex-col gap-3">
            <h2 className="text-base">{g.title}</h2>
            {g.questions.length ? (
              <QuestionSettings questions={g.questions} />
            ) : (
              <p className="text-sm text-ink-3">這一段沒有選項題。</p>
            )}
          </section>
        ))
      )}
    </div>
  );
}
