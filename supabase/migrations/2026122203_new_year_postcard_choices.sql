-- 2026122203_new_year_postcard_choices.sql
-- 2026 年度特刊 · 结算明信片的用户选择（为「管理员按用户的选择重出图」做数据准备）
--
-- 内容：每个登录用户一行（user_id UNIQUE），记录
--   · word      选的 2027 关键词（未选为空串）
--   · bg_key    明信片背景标识：活动图 activity:<activities.id>；内置兜底 builtin:<slug>
--   · bg_title  背景对应的活动名 / 兜底名（展示用）
-- 用户在明信片弹窗点「保存图片」时 upsert（保存动作即「确认」）；换背景再保存会覆盖。
-- 其余出图素材（称号 / 年度数据 / 活动列表 / 引句）都可由现有数据重算，不在此表存。
--
-- 前端调用：src/utils/api/new-year-postcard-api.js（SettlementPostcardModal 保存时触发）。

begin;

create table if not exists public.new_year_postcard_choices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  word text not null default '',
  bg_key text not null default '',
  bg_title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.new_year_postcard_choices is
  '2026 结算明信片的用户选择：每人一行，点「保存图片」时 upsert；管理员按这份选择重出图。';
comment on column public.new_year_postcard_choices.bg_key is
  '背景标识：activity:<activities.id>（活动封面）或 builtin:<slug>（内置兜底地标图）。';

drop trigger if exists update_new_year_postcard_choices_updated_at
  on public.new_year_postcard_choices;
create trigger update_new_year_postcard_choices_updated_at
  before update on public.new_year_postcard_choices
  for each row
  execute function public.update_updated_at_column();

alter table public.new_year_postcard_choices enable row level security;
revoke all on table public.new_year_postcard_choices from public, anon, authenticated;
grant select, insert, update on table public.new_year_postcard_choices to authenticated;
grant all on table public.new_year_postcard_choices to service_role;

drop policy if exists new_year_postcard_choices_select_own on public.new_year_postcard_choices;
create policy new_year_postcard_choices_select_own
  on public.new_year_postcard_choices
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists new_year_postcard_choices_insert_own on public.new_year_postcard_choices;
create policy new_year_postcard_choices_insert_own
  on public.new_year_postcard_choices
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists new_year_postcard_choices_update_own on public.new_year_postcard_choices;
create policy new_year_postcard_choices_update_own
  on public.new_year_postcard_choices
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists new_year_postcard_choices_admin_select on public.new_year_postcard_choices;
create policy new_year_postcard_choices_admin_select
  on public.new_year_postcard_choices
  for select
  to authenticated
  using ((select public.current_user_is_admin()));

notify pgrst, 'reload schema';

commit;
