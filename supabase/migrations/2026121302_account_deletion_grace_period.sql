-- 账号注销冷静期（2026-12-13）
--
-- 产品口径：用户提交注销申请后不再立即删除，而是进入 14 天冷静期；
--   冷静期内只要登录一次就自动取消申请（登录入口见前端 auth store 的
--   `maybeCancelPendingAccountDeletion`），到期未登录则由每日 cron 永久删除。
--
-- 为什么用独立表而不是给 profiles 加列：
--   profiles 是列级授权（2026110308 已 revoke 整表 SELECT 后按列 grant），
--   每加一列都要同步改授权清单与前端 PROFILE_SELECT_COLUMNS；
--   注销申请是低频独立状态，独立表 + RLS（只能读自己的）更省事。
--
-- 顺带修复三个会阻断删除的 NO ACTION 外键（实测 2026-12-13）：
--   ① profiles.banned_by / muted_by → auth.users：管理员封禁过别人后，
--      删自己的 auth.users 会被这两条外键挡住（23503）；
--   ② moderation_logs.moderator_id → profiles：有审核日志的账号删 profiles 失败；
--   ③ archive.addresses.user_username → profiles(username)：地址归档行留档，
--      会让删除 profiles 失败（当前该表 0 行，属提前排雷）。
--   三者都改成 ON DELETE SET NULL：日志与归档保留事实，只断开关联。

begin;

-- ════════════════════════════════════════════════════════════════════
-- 1. 修复阻断注销的外键
-- ════════════════════════════════════════════════════════════════════
alter table public.moderation_logs
  drop constraint if exists moderation_logs_moderator_id_fkey;
alter table public.moderation_logs
  add constraint moderation_logs_moderator_id_fkey
  foreign key (moderator_id) references public.profiles (id) on delete set null;

alter table public.profiles
  drop constraint if exists profiles_banned_by_fkey;
alter table public.profiles
  add constraint profiles_banned_by_fkey
  foreign key (banned_by) references auth.users (id) on delete set null;

alter table public.profiles
  drop constraint if exists profiles_muted_by_fkey;
alter table public.profiles
  add constraint profiles_muted_by_fkey
  foreign key (muted_by) references auth.users (id) on delete set null;

alter table archive.addresses
  drop constraint if exists addresses_user_username_fkey;
alter table archive.addresses
  add constraint addresses_user_username_fkey
  foreign key (user_username) references public.profiles (username) on delete set null;

-- ════════════════════════════════════════════════════════════════════
-- 2. 注销申请表（一人最多一条，重新申请即顺延）
-- ════════════════════════════════════════════════════════════════════
create table if not exists public.account_deletion_requests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  reason text,
  requested_at timestamptz not null default now(),
  scheduled_at timestamptz not null,
  constraint account_deletion_requests_reason_len
    check (reason is null or char_length(reason) <= 200),
  constraint account_deletion_requests_schedule_after_request
    check (scheduled_at > requested_at)
);

comment on table public.account_deletion_requests is
  '账号注销申请（14 天冷静期）。冷静期内登录会由前端调用 cancel_my_account_deletion 取消；到期由 cron 调 process_due_account_deletions 永久删除。';

create index if not exists idx_account_deletion_requests_scheduled_at
  on public.account_deletion_requests (scheduled_at);

alter table public.account_deletion_requests enable row level security;

-- 客户端只读自己的申请（用来看「已申请注销」状态），写入一律走 RPC。
revoke all on table public.account_deletion_requests from anon, authenticated;
grant select on table public.account_deletion_requests to authenticated;
grant all on table public.account_deletion_requests to service_role;

drop policy if exists account_deletion_requests_select_own on public.account_deletion_requests;
create policy account_deletion_requests_select_own on public.account_deletion_requests
  for select to authenticated
  using (auth.uid() = user_id);

-- ════════════════════════════════════════════════════════════════════
-- 3. 提交注销申请
-- ════════════════════════════════════════════════════════════════════
create or replace function public.request_my_account_deletion(p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_requested_at timestamptz := now();
  v_scheduled_at timestamptz := now() + interval '14 days';
begin
  if v_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_AUTHENTICATED', 'message', '未登录，无法申请注销账号');
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_user_id) then
    return jsonb_build_object('ok', false, 'code', 'PROFILE_NOT_FOUND', 'message', '未找到当前账号资料，申请注销失败');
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

comment on function public.request_my_account_deletion(text) is
  '提交账号注销申请：写入 account_deletion_requests，14 天后由 cron 删除。';

revoke all on function public.request_my_account_deletion(text) from public, anon, authenticated;
grant execute on function public.request_my_account_deletion(text) to authenticated;

-- ════════════════════════════════════════════════════════════════════
-- 4. 冷静期内登录 → 取消注销申请
-- ════════════════════════════════════════════════════════════════════
create or replace function public.cancel_my_account_deletion()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_request public.account_deletion_requests;
begin
  if v_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_AUTHENTICATED', 'message', '未登录，无法取消注销');
  end if;

  select * into v_request
    from public.account_deletion_requests
   where user_id = v_user_id;

  if not found then
    return jsonb_build_object('ok', true, 'cancelled', false, 'code', 'NO_PENDING_DELETION');
  end if;

  -- 已过冷静期：不改数据，交给 cron 真正删除（登录不能把到期申请续期）
  if v_request.scheduled_at <= now() then
    return jsonb_build_object(
      'ok', true,
      'cancelled', false,
      'expired', true,
      'code', 'DELETION_EXPIRED',
      'requested_at', v_request.requested_at,
      'scheduled_at', v_request.scheduled_at,
      'message', '注销申请已到期，账号将被删除'
    );
  end if;

  delete from public.account_deletion_requests where user_id = v_user_id;

  return jsonb_build_object(
    'ok', true,
    'cancelled', true,
    'code', 'DELETION_CANCELLED',
    'requested_at', v_request.requested_at,
    'scheduled_at', v_request.scheduled_at,
    'message', '注销申请已取消'
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(sqlstate, 'DELETION_CANCEL_FAILED'),
      'message', coalesce(sqlerrm, '取消注销失败，请稍后重试')
    );
end;
$$;

comment on function public.cancel_my_account_deletion() is
  '冷静期内登录时调用：取消未到期的注销申请；已到期则原样返回 expired=true。';

revoke all on function public.cancel_my_account_deletion() from public, anon, authenticated;
grant execute on function public.cancel_my_account_deletion() to authenticated;

-- ════════════════════════════════════════════════════════════════════
-- 5. 查询当前申请（面板展示用）
-- ════════════════════════════════════════════════════════════════════
create or replace function public.get_my_account_deletion()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_request public.account_deletion_requests;
begin
  if v_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_AUTHENTICATED', 'message', '未登录');
  end if;

  select * into v_request
    from public.account_deletion_requests
   where user_id = v_user_id;

  if not found then
    return jsonb_build_object('ok', true, 'request', null);
  end if;

  return jsonb_build_object(
    'ok', true,
    'request', jsonb_build_object(
      'requested_at', v_request.requested_at,
      'scheduled_at', v_request.scheduled_at,
      'reason', v_request.reason,
      'expired', v_request.scheduled_at <= now()
    )
  );
end;
$$;

revoke all on function public.get_my_account_deletion() from public, anon, authenticated;
grant execute on function public.get_my_account_deletion() to authenticated;

-- ════════════════════════════════════════════════════════════════════
-- 6. 到期执行删除（仅 cron / service_role 可调）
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
  v_deleted integer := 0;
  v_failed jsonb := '[]'::jsonb;
  v_auth_rows integer;
begin
  for v_user_id in
    select r.user_id
      from public.account_deletion_requests r
     where r.scheduled_at <= now()
     order by r.scheduled_at asc
     limit v_limit
  loop
    begin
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

comment on function public.process_due_account_deletions(integer) is
  '删除已过 14 天冷静期的账号（profiles + auth.users）。仅 service_role / cron 可调用。';

revoke all on function public.process_due_account_deletions(integer) from public, anon, authenticated;
grant execute on function public.process_due_account_deletions(integer) to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 7. 每日 cron（沿用 2026112507 的 pg_cron 缺失降级写法）
-- ════════════════════════════════════════════════════════════════════
do $cron$
declare
  v_has_pg_cron boolean := false;
begin
  select exists (select 1 from pg_extension where extname = 'pg_cron')
    into v_has_pg_cron;

  if not v_has_pg_cron then
    raise notice 'pg_cron 未启用，已跳过期注销执行任务。';
    return;
  end if;

  begin
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'process_due_account_deletions_daily';
  exception when undefined_table or undefined_function or invalid_schema_name then
    null;
  end;

  -- 每天 05:00（既有清理任务集中在 03~04 点档，5 点避开）
  perform cron.schedule(
    'process_due_account_deletions_daily',
    '0 5 * * *',
    $cmd$select public.process_due_account_deletions(50);$cmd$
  );
exception when others then
  raise notice '创建到期注销任务失败：%', coalesce(sqlerrm, 'UNKNOWN_ERROR');
end;
$cron$;

notify pgrst, 'reload schema';

commit;
