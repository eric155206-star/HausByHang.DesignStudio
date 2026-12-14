import { cacheLife, cacheTag } from "next/cache";
import {
  applyOptionRows,
  defaultTexts,
  textFields,
  type OptionRow,
  type QuestionnaireConfig,
  type QuestionnaireTexts,
} from "@/lib/questionnaire";
import { supabaseConfigured } from "@/lib/supabase/config";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * 前台讀「問卷設定」（後台改過的選項與送出後文字）。結果快取起來，後台儲存時用 updateTag("questionnaire") 讓快取失效。
 * 讀不到（尚未設定 Supabase、資料表還沒建立）時用程式裡的預設值，問卷照樣能填。
 */
export const QUESTIONNAIRE_TAG = "questionnaire";

export async function getQuestionnaireRows(): Promise<{ rows: OptionRow[]; texts: QuestionnaireTexts }> {
  "use cache";
  cacheTag(QUESTIONNAIRE_TAG);
  cacheLife("days");

  const texts = { ...defaultTexts };
  if (!supabaseConfigured) return { rows: [], texts };
  const supabase = createPublicClient();
  const [opts, txt] = await Promise.all([
    supabase.from("questionnaire_options").select("question_key, value, label, note, watch, sort, visible, image_path"),
    supabase.from("questionnaire_texts").select("key, value"),
  ]);
  if (opts.error) console.error(`讀取問卷選項失敗：${opts.error.message}`);
  if (txt.error) console.error(`讀取問卷文字失敗：${txt.error.message}`);
  for (const r of txt.data ?? []) {
    if (textFields.some((f) => f.key === r.key) && r.value.trim()) texts[r.key as keyof QuestionnaireTexts] = r.value;
  }
  return { rows: (opts.data ?? []) as OptionRow[], texts };
}

export async function getQuestionnaireConfig(): Promise<QuestionnaireConfig> {
  const { rows, texts } = await getQuestionnaireRows();
  return { ...applyOptionRows(rows), texts };
}
