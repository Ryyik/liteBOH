-- ============================================================================
-- 邮箱黑名单：永久封禁的邮箱不允许再次注册
--
-- 起因：2026-12-03 站长要求注销「锂铁分子」（2074484238@qq.com）并永久封禁该邮箱。
-- 当时没有黑名单机制，只能用「墓碑账号」（GoTrue banned_until + profiles 三重封禁）。
-- 墓碑确实能挡注册，但代价是前台留一个空档案，且「封禁」这件事只挂在一个假用户身上。
-- 这里补一张真表 + 建号闸门，墓碑随之退场。
--
-- 挂载点选 auth.users 的 BEFORE INSERT，而不是只改 auth-register EF：
--   注册有两条路径 —— 前端走 auth-register EF（service_role + admin.createUser），
--   也可以拿 anon key 直连 /auth/v1/signup。只在 EF 里拦会被第二条绕过；
--   两条路径最终都是 INSERT auth.users，所以触发器是唯一共同收口。
--
-- 权限（照 2026110314 的惯例）：触发器函数与 is_email_banned 都不给客户端角色
--   EXECUTE —— 匿名可查 is_email_banned 等于白送一个「邮箱是否被封」枚举接口。
--   触发器以表 owner 身份运行，Postgres 不检查调用者权限，收掉零影响。
-- ============================================================================

begin;

create table if not exists public.banned_emails (
  email text primary key,
  reason text,
  banned_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint banned_emails_email_normalized check (email = lower(btrim(email))),
  constraint banned_emails_email_len check (char_length(email) between 3 and 320),
  constraint banned_emails_reason_len check (reason is null or char_length(reason) <= 500)
);

comment on table public.banned_emails is
  '永久封禁的邮箱。注册在 auth.users BEFORE INSERT 触发器等处拦截，覆盖注册 EF 与直连 /auth/v1/signup 两条路径。';

alter table public.banned_emails enable row level security;

drop policy if exists banned_emails_admin_all on public.banned_emails;
create policy banned_emails_admin_all on public.banned_emails
  for all to authenticated
  using (public.current_user_is_admin())
  with check (public.current_user_is_admin());

revoke all on table public.banned_emails from anon;
grant select, insert, update, delete on table public.banned_emails to authenticated;
grant all on table public.banned_emails to service_role;

create or replace function public.is_email_banned(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.banned_emails b
     where b.email = lower(btrim(coalesce(p_email, '')))
  );
$$;

comment on function public.is_email_banned(text) is
  '邮箱是否在永久封禁名单（建号触发器与注册 EF 共用同一判据）';

revoke all on function public.is_email_banned(text) from public;
revoke all on function public.is_email_banned(text) from anon, authenticated;
grant execute on function public.is_email_banned(text) to service_role;

create or replace function public.block_banned_email_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null and public.is_email_banned(new.email) then
    raise exception '该邮箱已被永久封禁，无法注册' using errcode = '42501';
  end if;
  return new;
end;
$$;

comment on function public.block_banned_email_signup() is
  'auth.users BEFORE INSERT：封禁邮箱直接拒绝建号（EF 与直连 signup 都经过这里）';

revoke all on function public.block_banned_email_signup() from public;
revoke all on function public.block_banned_email_signup() from anon, authenticated;
grant execute on function public.block_banned_email_signup() to service_role;

drop trigger if exists trg_block_banned_email_signup on auth.users;
create trigger trg_block_banned_email_signup
  before insert on auth.users
  for each row
  execute function public.block_banned_email_signup();

-- ⚠️ 表里不预置任何封禁行：初始封禁对象（2074484238@qq.com，原账号「锂铁分子」
-- 1bc67c0e-812f-4a8d-84d6-eddf75894d5d）当天下午已被站长解除封禁，
-- 这类数据是运营动作、不该进迁移 —— 加黑名单一律走后台 INSERT，别写死在这里。

commit;
