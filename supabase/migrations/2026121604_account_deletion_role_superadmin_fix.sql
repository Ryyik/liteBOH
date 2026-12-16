-- 2026121604_account_deletion_role_superadmin_fix.sql
-- 修正账号注销加固迁移（2026121303）里的角色名拼写：'super_admin' -> 'superadmin'
--
-- 背景（2026-12-16）：
--   profiles.role 的角色域是 'admin' / 'moderator' / 'superadmin'（大量既有策略与
--   forum/_shared.js 都写 `role in ('admin', 'superadmin')`），仓库里不存在
--   'super_admin'。2026121303 的 request_my_account_deletion / delete_my_account /
--   process_due_account_deletions 三处写成 `('admin','moderator','super_admin')`，
--   导致 superadmin 账号可以被自助注销、冷静期内被提升为 superadmin 也不会撤销申请。
--
-- 为什么追加新迁移而不是改 2026121303：
--   2026121303 已在线上 schema_migrations 登记，supabase db push 视其已应用、
--   永不重放；原地改写只会造成「仓库以为已修、线上仍是旧函数体」的漂移
--   （check:db-drift 也会立刻红）。
--
-- 内容：仅前推三处角色判定，三个函数体逐字重放自 2026121303，其余语义零改动。
--   1. request_my_account_deletion(text)  —— 申请入口拦截
--   2. delete_my_account(text)            —— 立即注销拦截
--   3. process_due_account_deletions(int) —— 冷静期内被提升为管理员时撤销申请
--   ACL 与 2026121303 保持一致（revoke/grant 重述，create or replace 本身保留既有 ACL）。

begin;

-- ════════════════════════════════════════════════════════════════════
-- 1. 提交注销申请：管理员/版主保护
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

  if coalesce(v_profile.role, 'user') in ('admin', 'moderator', 'superadmin') then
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
-- 2. 立即注销：管理员保护 + 资产入队 + 邮箱冷却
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

  if coalesce(v_role, 'user') in ('admin', 'moderator', 'superadmin') then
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
-- 3. 到期执行：管理员保护 + 资产入队 + 邮箱冷却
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

      -- 冷静期内被提升为管理员/版主/超管：撤销申请，绝不删除
      if coalesce(v_role, 'user') in ('admin', 'moderator', 'superadmin') then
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
