-- 账号注销加固：云端资产清理、邮箱冷却期、管理员保护（2026-12-13）
--
-- 本迁移是 2026121302_account_deletion_grace_period 的补强，解决三个缺口：
--   ① 云资产：注销只删 DB 行，Cloudinary 资产会变成孤儿。这里新增
--      account_deletion_assets 队列（刻意不挂 profiles 外键，profile 删掉后仍存活），
--      由 purge-cloud-image-trash 的每日巡检顺带销毁。
--      Storage 的导出 ZIP 已由 user-data-export-cleanup 的「孤儿文件」巡检覆盖，
--      不在这里重复处理。
--   ② 邮箱冷却：注销后邮箱默认 90 天内禁止重新注册，复用 banned_emails，
--      用 expires_at 区分「永久封禁（NULL）」与「冷却到期自动失效（非空）」。
--   ③ 管理员/版主：禁止自助注销（申请与执行两处都拦），避免平台失去唯一管理员。
--
-- 资产队列只从 cloudinary_pending_uploads（上传归属台账）取 public_id：
--   那是「这张图是谁传的」在服务端的唯一证据。profiles 等表里的 public_id
--   列是用户可写的，直接采信会让攻击者借注销删掉别人的图。

begin;

-- ════════════════════════════════════════════════════════════════════
-- 1. 邮箱冷却期（banned_emails.expires_at）
-- ════════════════════════════════════════════════════════════════════
alter table public.banned_emails
  add column if not exists expires_at timestamptz;

comment on column public.banned_emails.expires_at is
  'NULL = 永久封禁；非空 = 到期自动失效（账号注销后的 90 天注册冷却期用这个）。';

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
       and (b.expires_at is null or b.expires_at > now())
  );
$$;

comment on function public.is_email_banned(text) is
  '邮箱是否在封禁/冷却名单（永久封禁或未到期的注册冷却均返回 true）';

revoke all on function public.is_email_banned(text) from public, anon, authenticated;
grant execute on function public.is_email_banned(text) to service_role;

-- 建号触发器：文案不再一律说「永久封禁」（冷却期也会走到这里）
create or replace function public.block_banned_email_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null and public.is_email_banned(new.email) then
    raise exception '该邮箱暂不可注册（可能处于账号注销冷却期或已被封禁）' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.block_banned_email_signup() from public, anon, authenticated;
grant execute on function public.block_banned_email_signup() to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 2. 注销云资产队列
-- ════════════════════════════════════════════════════════════════════
create table if not exists public.account_deletion_assets (
  id uuid primary key default gen_random_uuid(),
  -- 刻意不挂 profiles 外键：账号删除后队列行必须继续存活，等待巡检销毁资产。
  user_id uuid not null,
  public_id text not null,
  resource_type text not null default 'image',
  source text not null default 'cloudinary_ledger',
  attempts integer not null default 0,
  last_error text not null default '',
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint account_deletion_assets_public_id_len
    check (char_length(public_id) between 1 and 255),
  constraint account_deletion_assets_unique unique (user_id, public_id)
);

comment on table public.account_deletion_assets is
  '账号注销时需要销毁的 Cloudinary 资产队列。由 delete_my_account / process_due_account_deletions 写入，purge-cloud-image-trash 每日巡检销毁。';

create index if not exists idx_account_deletion_assets_pending
  on public.account_deletion_assets (created_at)
  where processed_at is null;

alter table public.account_deletion_assets enable row level security;
revoke all on table public.account_deletion_assets from anon, authenticated;
grant all on table public.account_deletion_assets to service_role;

-- 显式声明「只给 service_role 用」：不给策略会被 check:db-advisors 记成
-- rlsNoPolicy（新增即红）；这里用一条只对 service_role 的 all 策略表达意图
-- （service_role 本来也绕过 RLS，策略只是把「谁能碰」写进 catalog）。
drop policy if exists account_deletion_assets_service_role_all on public.account_deletion_assets;
create policy account_deletion_assets_service_role_all on public.account_deletion_assets
  for all to service_role
  using (true)
  with check (true);

-- 把某用户的 Cloudinary 归属台账搬进删除队列；返回新入队条数（失败返回 -1）。
-- 只读 cloudinary_pending_uploads：它在上传成功时由服务端写入，是归属的唯一证据。
create or replace function public.enqueue_account_deletion_assets(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer := 0;
begin
  insert into public.account_deletion_assets (user_id, public_id, resource_type)
  select p.user_id,
         p.public_id,
         coalesce(nullif(p.resource_type, ''), 'image')
    from public.cloudinary_pending_uploads p
   where p.user_id = p_user_id
     and p.public_id <> ''
  on conflict (user_id, public_id) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
exception
  when others then
    -- 资产入队失败绝不能阻断注销本体；返回值让调用方把 -1 记录下来
    return -1;
end;
$$;

comment on function public.enqueue_account_deletion_assets(uuid) is
  '把用户的上传归属台账写入注销资产队列（只信 cloudinary_pending_uploads）';

revoke all on function public.enqueue_account_deletion_assets(uuid) from public, anon, authenticated;
grant execute on function public.enqueue_account_deletion_assets(uuid) to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 3. 提交注销申请：加管理员/版主保护
-- ════════════════════════════════════════════════════════════════════
create or replace function public.request_my_account_deletion(p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_requested_at timestamptz := now();
  v_scheduled_at timestamptz := now() + interval '14 days';
begin
  if v_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_AUTHENTICATED', 'message', '未登录，无法申请注销账号');
  end if;

  select * into v_profile from public.profiles p where p.id = v_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'PROFILE_NOT_FOUND', 'message', '未找到当前账号资料，申请注销失败');
  end if;

  if coalesce(v_profile.role, 'user') in ('admin', 'moderator', 'super_admin') then
    return jsonb_build_object(
      'ok', false,
      'code', 'PRIVILEGED_ACCOUNT',
      'message', '管理员/版主账号不能自助注销，请先移交权限或联系平台'
    );
  end if;

  insert into public.account_deletion_requests (user_id, reason, requested_at, scheduled_at)
  values (v_user_id, v_reason, v_requested_at, v_scheduled_at)
  on conflict (user_id) do update
    set reason = excluded.reason,
        requested_at = excluded.requested_at,
        scheduled_at = excluded.scheduled_at;

  return jsonb_build_object(
    'ok', true,
    'code', 'DELETION_REQUESTED',
    'message', '注销申请已提交',
    'user_id', v_user_id,
    'requested_at', v_requested_at,
    'scheduled_at', v_scheduled_at,
    'grace_days', 14,
    'email_cooldown_days', 90,
    'reason', v_reason
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(sqlstate, 'DELETION_REQUEST_FAILED'),
      'message', coalesce(sqlerrm, '提交注销申请失败，请稍后重试')
    );
end;
$$;

revoke all on function public.request_my_account_deletion(text) from public, anon, authenticated;
grant execute on function public.request_my_account_deletion(text) to authenticated;

-- ════════════════════════════════════════════════════════════════════
-- 4. 立即注销：管理员保护 + 资产入队 + 邮箱冷却
-- ════════════════════════════════════════════════════════════════════
create or replace function public.delete_my_account(p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_role text;
  v_email text;
  v_profile_rows integer := 0;
  v_auth_rows integer := 0;
  v_asset_count integer := 0;
begin
  if v_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_AUTHENTICATED', 'message', '未登录，无法注销账号');
  end if;

  select coalesce(p.role, 'user'), nullif(lower(btrim(u.email)), '')
    into v_role, v_email
    from auth.users u
    left join public.profiles p on p.id = u.id
   where u.id = v_user_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'AUTH_USER_NOT_FOUND', 'message', '未找到当前认证用户，注销失败');
  end if;

  if coalesce(v_role, 'user') in ('admin', 'moderator', 'super_admin') then
    return jsonb_build_object(
      'ok', false,
      'code', 'PRIVILEGED_ACCOUNT',
      'message', '管理员/版主账号不能自助注销，请先移交权限或联系平台'
    );
  end if;

  -- 注销后 90 天内禁止用同一邮箱重新注册（永久封禁的 expires_at 为 NULL，不会被覆盖）
  if v_email is not null then
    insert into public.banned_emails (email, reason, expires_at)
    values (v_email, '账号注销冷却期：90 天内不可重新注册', now() + interval '90 days')
    on conflict (email) do update
      set reason = excluded.reason,
          expires_at = excluded.expires_at
      where banned_emails.expires_at is not null;
  end if;

  v_asset_count := public.enqueue_account_deletion_assets(v_user_id);

  -- 先删除 profiles，便于依赖 profiles 的业务表通过 on delete cascade 自动清理。
  delete from public.profiles
  where id = v_user_id;
  get diagnostics v_profile_rows = row_count;

  delete from auth.users
  where id = v_user_id;
  get diagnostics v_auth_rows = row_count;

  if v_auth_rows = 0 then
    return jsonb_build_object('ok', false, 'code', 'AUTH_USER_NOT_FOUND', 'message', '未找到当前认证用户，注销失败');
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', 'ACCOUNT_DELETED',
    'message', '账号已注销',
    'user_id', v_user_id,
    'profile_deleted', v_profile_rows > 0,
    'assets_queued', v_asset_count,
    'email_cooldown_days', 90,
    'reason', v_reason
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(sqlstate, 'ACCOUNT_DELETE_FAILED'),
      'message', coalesce(sqlerrm, '注销失败，请稍后重试')
    );
end;
$$;

revoke all on function public.delete_my_account(text) from public, anon, authenticated;
grant execute on function public.delete_my_account(text) to authenticated;
grant execute on function public.delete_my_account(text) to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 5. 到期执行：管理员保护 + 资产入队 + 邮箱冷却
-- ════════════════════════════════════════════════════════════════════
create or replace function public.process_due_account_deletions(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 500));
  v_user_id uuid;
  v_role text;
  v_email text;
  v_deleted integer := 0;
  v_failed jsonb := '[]'::jsonb;
  v_auth_rows integer;
  v_asset_count integer;
begin
  for v_user_id in
    select r.user_id
      from public.account_deletion_requests r
     where r.scheduled_at <= now()
     order by r.scheduled_at asc
     limit v_limit
  loop
    begin
      select coalesce(p.role, 'user'), nullif(lower(btrim(u.email)), '')
        into v_role, v_email
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.id = v_user_id;

      -- 冷静期内被提升为管理员/版主：撤销申请，绝不删除
      if coalesce(v_role, 'user') in ('admin', 'moderator', 'super_admin') then
        delete from public.account_deletion_requests where user_id = v_user_id;
        v_failed := v_failed || jsonb_build_object(
          'user_id', v_user_id,
          'sqlstate', 'PRIVILEGED_ACCOUNT',
          'error', '管理员/版主账号已跳过删除，注销申请已撤销'
        );
        continue;
      end if;

      if v_email is not null then
        insert into public.banned_emails (email, reason, expires_at)
        values (v_email, '账号注销冷却期：90 天内不可重新注册', now() + interval '90 days')
        on conflict (email) do update
          set reason = excluded.reason,
              expires_at = excluded.expires_at
          where banned_emails.expires_at is not null;
      end if;

      v_asset_count := public.enqueue_account_deletion_assets(v_user_id);

      -- 与 delete_my_account 保持同一顺序：先删 profiles 触发业务表级联清理，
      -- 再删 auth.users；请求行随 profiles 级联消失，残留的脏行在下面兜底清掉。
      delete from public.profiles where id = v_user_id;
      delete from auth.users where id = v_user_id;
      get diagnostics v_auth_rows = row_count;

      delete from public.account_deletion_requests where user_id = v_user_id;

      if v_auth_rows = 0 then
        v_failed := v_failed || jsonb_build_object(
          'user_id', v_user_id,
          'sqlstate', 'AUTH_USER_NOT_FOUND',
          'error', '认证用户不存在，已清理申请行'
        );
      else
        v_deleted := v_deleted + 1;
      end if;
    exception
      when others then
        -- 单个账号失败不阻断整批；sqlstate 落进返回值，便于 cron 排查
        v_failed := v_failed || jsonb_build_object(
          'user_id', v_user_id,
          'sqlstate', sqlstate,
          'error', coalesce(sqlerrm, 'UNKNOWN_ERROR')
        );
    end;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'code', 'DUE_DELETIONS_PROCESSED',
    'deleted', v_deleted,
    'failed_count', jsonb_array_length(v_failed),
    'failed', v_failed
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(sqlstate, 'DUE_DELETION_FAILED'),
      'message', coalesce(sqlerrm, '到期注销执行失败')
    );
end;
$$;

revoke all on function public.process_due_account_deletions(integer) from public, anon, authenticated;
grant execute on function public.process_due_account_deletions(integer) to service_role;

notify pgrst, 'reload schema';

commit;
