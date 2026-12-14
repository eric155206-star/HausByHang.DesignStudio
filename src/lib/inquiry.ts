import { z } from "zod";
import type { Answers, Branch, SectionErrors } from "@/lib/questionnaire";

/**
 * 需求問卷最後一步「預約丈量」的聯絡資料：驗證規則。
 * 瀏覽器端與伺服器端共用；真正把關的是伺服器端（Server Action）。
 */

/** 去掉空白、橫線、括號後，接受台灣手機（09 開頭 10 碼）與市話（區碼＋7–8 碼），可用 +886 開頭。 */
const TW_PHONE = /^(?:\+?886|0)(?:9\d{8}|[2-8]\d{7,8})$/;

export const contactSchema = z.object({
  name: z.string().trim().min(1, "請填寫怎麼稱呼你").max(50, "最多 50 個字"),
  phone: z
    .string()
    .trim()
    .min(1, "請填寫手機")
    .transform((v) => v.replace(/[\s\-()]/g, ""))
    .refine((v) => TW_PHONE.test(v), "電話格式不正確，例如 0912345678"),
  lineId: z
    .string()
    .trim()
    .max(50, "最多 50 個字")
    .transform((v) => v || null),
  email: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !v || z.email().safeParse(v).success, "Email 格式不正確")
    .transform((v) => v || null),
  consent: z.literal(true, { error: "請勾選同意個人資料告知事項" }),
});

export type ContactInput = z.input<typeof contactSchema>;
export type Contact = z.output<typeof contactSchema>;
export type ContactField = keyof ContactInput;

export type SubmitPayload = {
  /** 照片上傳前先拿到的詢問單編號與通行碼；沒有照片時為空 */
  draft: { id: string; token: string } | null;
  branch: Branch;
  answers: Answers;
  contact: ContactInput;
  /** honeypot：人看不到的欄位，機器人會填 */
  company: string;
};

export type SubmitResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      /** 問卷題目的錯誤（題目代碼 → 訊息） */
      answerErrors?: SectionErrors;
      contactErrors?: Partial<Record<ContactField, string>>;
    };
