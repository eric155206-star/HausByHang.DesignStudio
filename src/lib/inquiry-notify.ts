import "server-only";
import type { Contact } from "@/lib/inquiry";
import {
  answerGroups,
  answerText,
  parseTimeline,
  summaryRows,
  type Answers,
  type Branch,
  type OptionQuestion,
  type QuestionnaireTexts,
  type Section,
} from "@/lib/questionnaire";
import { site } from "@/lib/site";

/**
 * 詢問的通知信（寄公司）與確認信（寄客人），透過 Resend 寄出。
 * 直接呼叫 Resend 的 API，不另外裝套件。金鑰放在環境變數 RESEND_API_KEY，只在伺服器端使用。
 */
export const mailConfigured = Boolean(process.env.RESEND_API_KEY);

const FROM = `沆設計 haus by hang. <no-reply@hausbyhang.com>`;
const INK = "#291d11";
const MUTED = "#7e6e60";
const SURFACE = "#f4f1ee";

/** 訪客填的內容會放進信件 HTML，先把 < > & " 換掉，避免被當成 HTML 標籤執行。 */
function esc(v: string) {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type Block = { title: string; rows?: [string, string][]; list?: string[]; highlight?: boolean };

function renderHtml(intro: string, blocks: Block[], footer: string) {
  const table = (rows: [string, string][]) =>
    `<table style="border-collapse:collapse;width:100%">${rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:6px 16px 6px 0;color:${MUTED};vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;white-space:pre-wrap">${esc(v)}</td></tr>`,
      )
      .join("")}</table>`;
  const list = (items: string[]) => `<ul style="margin:0;padding-left:20px">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  return `<div style="font-family:sans-serif;font-size:15px;line-height:1.7;color:${INK};max-width:640px">
<p>${esc(intro)}</p>
${blocks
  .map(
    (b) => `<div style="margin:20px 0;${b.highlight ? `background:${SURFACE};padding:14px 18px` : ""}">
<p style="margin:0 0 6px;font-weight:600">${esc(b.title)}</p>
${b.rows ? table(b.rows) : ""}${b.list ? list(b.list) : ""}
</div>`,
  )
  .join("")}
${footer}
</div>`;
}

function renderText(intro: string, blocks: Block[], footer: string) {
  return [
    intro,
    ...blocks.map((b) =>
      [`【${b.title}】`, ...(b.rows ?? []).map(([k, v]) => `${k}：${v}`), ...(b.list ?? []).map((i) => `・${i}`)].join("\n"),
    ),
    footer,
  ].join("\n\n");
}

type Mail = { to: string; subject: string; html: string; text: string; replyTo?: string | null };

/** 實際寄信。成功回傳 true；失敗只記錄、回傳 false，不讓訪客的送出跟著失敗。 */
async function send({ to, subject, html, text, replyTo }: Mail): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: replyTo ?? undefined, subject, html, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("[inquiry] 信件寄送失敗", res.status, (await res.text()).slice(0, 300));
      return false;
    }
    return true;
  } catch (e) {
    console.error("[inquiry] 信件寄送失敗", e instanceof Error ? e.message : e);
    return false;
  }
}

const companyEmail = () => process.env.INQUIRY_NOTIFY_EMAIL || site.email;

/** 新詢問的通知信：最上面是丈量留意清單與時程，接著聯絡方式，最後依段落列出所有答案。 */
export function sendInquiryNotification(
  id: string,
  q: {
    branch: Branch;
    contact: Contact;
    sections: Section[];
    answers: Answers;
    /** 最後一步的年齡、聯絡時段、來源 */
    extra: Answers;
    contactQuestions: OptionQuestion[];
    watch: string[];
    photoCounts: { site: number; ref: number };
  },
): Promise<boolean> {
  const p = q.branch;
  const find = (key: string) => q.sections.flatMap((s) => s.questions).find((x) => x.key === key);
  const text = (key: string) => {
    const x = find(key);
    return x ? answerText(x, q.answers) : null;
  };
  const when = p === "home" ? text("home.moveIn") : text("biz.openDate");
  const headline = [p === "home" ? "住宅" : `商空・${text("biz.type") ?? ""}`, text(`${p}.cond`), text(`${p}.region`)]
    .filter(Boolean)
    .join("・");

  const contactRows: [string, string][] = (
    [
      ["稱呼", q.contact.name],
      ["手機", q.contact.phone],
      ["LINE ID", q.contact.lineId],
      ["Email", q.contact.email],
      ...q.contactQuestions.map((cq) => [cq.label, answerText(cq, q.extra)] as [string, string | null]),
    ] as [string, string | null][]
  ).filter((r): r is [string, string] => !!r[1]);

  const blocks: Block[] = [
    {
      title: "丈量時特別留意",
      list: q.watch.length ? q.watch : ["（沒有特別勾選的項目）"],
      highlight: true,
    },
    { title: "時程與預算", rows: [[p === "home" ? "入住" : "開幕", when ?? "未填"], ["預算", text(`${p}.budget`) ?? "未填"]] },
    { title: "聯絡方式", rows: contactRows },
    ...answerGroups(q.sections, q.answers).map((g) => ({ title: g.title, rows: g.rows })),
  ];
  const photos = [q.photoCounts.site && `現況照片 ${q.photoCounts.site} 張`, q.photoCounts.ref && `參考圖 ${q.photoCounts.ref} 張`].filter(Boolean);
  if (photos.length) blocks.push({ title: "照片", list: [`${photos.join("、")}，請到後台查看`] });

  const link = `${site.url}/admin/inquiries/${id}`;
  const intro = `官網收到一份新的需求問卷：${q.contact.name}（${headline}）`;
  const footerHtml = `<p><a href="${link}" style="color:#354966">在後台查看這筆詢問</a></p>${
    q.contact.email ? `<p style="color:${MUTED};font-size:13px">直接回覆這封信，就會寄給客人。</p>` : ""
  }`;
  return send({
    to: companyEmail(),
    subject: `新詢問：${q.contact.name}（${headline}）`,
    html: renderHtml(intro, blocks, footerHtml),
    text: renderText(intro, blocks, `後台：${link}`),
    replyTo: q.contact.email,
  });
}

/** 給客人的確認信：問卷摘要、接下來會發生的事、丈量前準備。客人有留 Email 才寄。 */
export function sendCustomerConfirmation(
  to: string,
  q: { branch: Branch; name: string; sections: Section[]; answers: Answers; texts: QuestionnaireTexts },
): Promise<boolean> {
  const summary = summaryRows(q.branch, q.sections, q.answers).map((r): [string, string] => [r.k, r.v]);
  const timeline = parseTimeline(q.texts["done.timeline"]).map((t): [string, string] => [t.when, t.what]);
  const prep = q.texts[q.branch === "home" ? "done.prep.home" : "done.prep.biz"];
  const intro = `${q.name} 你好，謝謝你花時間填寫沆設計的需求問卷。設計師會先看過你的回答，再跟你聯繫約丈量時間。以下是這次問卷的摘要：`;
  const blocks: Block[] = [
    { title: q.branch === "home" ? "我們目前理解的你家" : "我們目前理解的你的空間", rows: summary, highlight: true },
    { title: "接下來會發生的事", rows: timeline },
    { title: "丈量前可以先準備", list: [prep] },
  ];
  const footer = `有任何想補充的，直接回覆這封信就可以。\n\n沆設計 haus by hang.\n${site.url}`;
  return send({
    to,
    subject: "沆設計已收到你的需求問卷",
    html: renderHtml(intro, blocks, `<p style="white-space:pre-line">${esc(footer)}</p>`),
    text: renderText(intro, blocks, footer),
    replyTo: companyEmail(),
  });
}
