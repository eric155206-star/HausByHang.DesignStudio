-- 新版需求問卷（2026-12-14）：問卷改成進站第一步，填完最後一步才留聯絡方式，一次送出。
-- 1. inquiries 追加欄位：
--    questionnaire_version  問卷版本；2 = 新版（住家 5 段、商空 4 段），舊資料是空的
--    age_range              客人年齡區間，累積客群資料用
--    contact_times          方便聯絡的時段（可複選）
--    source                 怎麼認識沆設計
--    site_photos            現況照片或平面圖在 Storage 的路徑（參考圖仍放 reference_images）
--    watch_list             送出當下整理好的「丈量時特別留意」清單，通知信與後台直接用
-- 2. questionnaire_options：問卷選項的文字、排序、顯示與否、設計師備註、丈量留意清單。
--    沒有資料時前台用程式裡的預設值；後台改過的選項才會存成一列，蓋過預設值。
-- 3. questionnaire_texts：送出後頁面的下一步時程、丈量前準備清單等文字。
-- 兩張設定表：所有人可讀（前台問卷要用），只有管理者可新增、修改、刪除。
-- 執行方式：Supabase Dashboard → SQL Editor → 貼上整份 → Run。可重複執行，不動既有資料。

alter table public.inquiries add column if not exists questionnaire_version smallint;
alter table public.inquiries add column if not exists age_range text;
alter table public.inquiries add column if not exists contact_times text[] not null default '{}';
alter table public.inquiries add column if not exists source text;
alter table public.inquiries add column if not exists site_photos text[] not null default '{}';
alter table public.inquiries add column if not exists watch_list text[] not null default '{}';

create table if not exists public.questionnaire_options (
  id uuid primary key default gen_random_uuid(),
  -- 題目代碼，例如 home.pets；題目本身定義在程式 src/lib/questionnaire.ts
  question_key text not null,
  -- 存進答案的值，建立後不再改；畫面顯示的文字是 label
  value text not null,
  label text not null,
  note text,
  watch text,
  sort integer not null default 0,
  visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (question_key, value)
);

drop trigger if exists questionnaire_options_set_updated_at on public.questionnaire_options;
create trigger questionnaire_options_set_updated_at
  before update on public.questionnaire_options
  for each row execute function public.set_updated_at();

create table if not exists public.questionnaire_texts (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

drop trigger if exists questionnaire_texts_set_updated_at on public.questionnaire_texts;
create trigger questionnaire_texts_set_updated_at
  before update on public.questionnaire_texts
  for each row execute function public.set_updated_at();

alter table public.questionnaire_options enable row level security;
alter table public.questionnaire_texts enable row level security;

drop policy if exists "questionnaire_options: 所有人可讀" on public.questionnaire_options;
create policy "questionnaire_options: 所有人可讀" on public.questionnaire_options
  for select to anon, authenticated
  using (true);

drop policy if exists "questionnaire_options: 管理者新增" on public.questionnaire_options;
create policy "questionnaire_options: 管理者新增" on public.questionnaire_options
  for insert to authenticated
  with check ((select public.is_admin()));

drop policy if exists "questionnaire_options: 管理者修改" on public.questionnaire_options;
create policy "questionnaire_options: 管理者修改" on public.questionnaire_options
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "questionnaire_options: 管理者刪除" on public.questionnaire_options;
create policy "questionnaire_options: 管理者刪除" on public.questionnaire_options
  for delete to authenticated
  using ((select public.is_admin()));

drop policy if exists "questionnaire_texts: 所有人可讀" on public.questionnaire_texts;
create policy "questionnaire_texts: 所有人可讀" on public.questionnaire_texts
  for select to anon, authenticated
  using (true);

drop policy if exists "questionnaire_texts: 管理者新增" on public.questionnaire_texts;
create policy "questionnaire_texts: 管理者新增" on public.questionnaire_texts
  for insert to authenticated
  with check ((select public.is_admin()));

drop policy if exists "questionnaire_texts: 管理者修改" on public.questionnaire_texts;
create policy "questionnaire_texts: 管理者修改" on public.questionnaire_texts
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "questionnaire_texts: 管理者刪除" on public.questionnaire_texts;
create policy "questionnaire_texts: 管理者刪除" on public.questionnaire_texts
  for delete to authenticated
  using ((select public.is_admin()));

-- 參考圖與現況照片共用不公開的 inquiry-uploads bucket，檔案上限放寬到 8 MB（瀏覽器會先縮成 JPEG）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inquiry-uploads', 'inquiry-uploads', false, 8388608, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
