import type { Metadata } from "next";
import { QuestionnaireFlow } from "@/components/contact/QuestionnaireFlow";
import { getQuestionnaireRows } from "@/lib/data/questionnaire";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "預約諮詢",
  description: "花 8 分鐘填寫需求問卷，讓設計師在丈量前先認識你的空間。填完留下聯絡方式，我們會在兩個工作天內與你聯繫。",
};

const contactInfo = [
  { k: "Email", v: site.email, href: `mailto:${site.email}` },
  { k: "Instagram", v: "沆設計 Haus By Hang DesignStudio", href: site.instagram },
];

export default async function ContactPage() {
  const { rows, texts } = await getQuestionnaireRows();
  return (
    <section className="container-page grid items-start gap-[clamp(36px,6vw,96px)] pb-[clamp(56px,8vw,112px)] pt-[clamp(40px,6vw,80px)] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex flex-col gap-6 lg:sticky lg:top-28">
        <div className="eyebrow">Contact</div>
        <h1 className="text-[clamp(36px,5vw,64px)] tracking-[0.02em]">預約諮詢</h1>
        <p className="max-w-[30em] text-base leading-[1.9] text-ink-2">
          先花幾分鐘讓我們認識你的空間。這份問卷就是設計師丈量前的功課，填完最後一步留下聯絡方式，我們會在兩個工作天內與你聯繫。
        </p>
        <dl className="mt-2 border-t border-warm-gray">
          {contactInfo.map((c) => (
            <div key={c.k} className="flex justify-between gap-6 border-b border-surface-hover py-[13px] text-sm">
              <dt className="text-ink-3">{c.k}</dt>
              <dd>
                <a href={c.href} className="text-black hover:text-link hover:underline" target={c.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                  {c.v}
                </a>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border border-warm-gray bg-white p-[clamp(24px,3vw,40px)]">
        <QuestionnaireFlow rows={rows} texts={texts} />
      </div>
    </section>
  );
}
