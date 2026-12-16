-- 2026121606_user_birthday_gifts_rls.sql
-- 2026-12-16 · 修复 user_birthday_gifts 启用 RLS 但零策略（check:db-advisors rlsNoPolicy）
--
-- 背景：2026120301 建表时只做了 enable row level security + revoke all from anon, authenticated，
-- 但没有任何 policy ⇒ 表对前端完全不可读，生日礼「人工履约」台账没有读出口，
-- check:db-advisors 报 rlsNoPolicy。写入仍由 generate_birthday_gifts()（SECURITY DEFINER）
-- 与 user-data-export（service_role）负责，本次只开放只读。
--
-- 口径与 user_gifts / user_subscriptions / anniversary_subscription_claims 保持一致：
--   · 登录用户可读自己的记录（user_id = auth.uid()）
--   · 管理员可读全部记录（current_user_is_admin()）
--   · 不授予 INSERT / UPDATE / DELETE，履约状态由服务端/管理端受控通道修改。

grant select on public.user_birthday_gifts to authenticated;

drop policy if exists user_birthday_gifts_select_own on public.user_birthday_gifts;
create policy user_birthday_gifts_select_own
  on public.user_birthday_gifts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_birthday_gifts_admin_select on public.user_birthday_gifts;
create policy user_birthday_gifts_admin_select
  on public.user_birthday_gifts
  for select
  to authenticated
  using ((select public.current_user_is_admin()));

notify pgrst, 'reload schema';
