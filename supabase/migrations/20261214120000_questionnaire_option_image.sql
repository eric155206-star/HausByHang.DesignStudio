-- 問卷「看圖選」選項的示意照片（2026-12-14）：後台上傳後存 project-images bucket 的 questionnaire/ 底下，
-- 這裡只記路徑。沒有照片的選項前台顯示 CIS 色塊。
-- 執行方式：Supabase Dashboard → SQL Editor → 貼上整份 → Run。可重複執行，不動既有資料。

alter table public.questionnaire_options add column if not exists image_path text;

notify pgrst, 'reload schema';
