-- 2026122401_db_perf_optimization.sql
-- 线上库审查后的性能 / 存储优化（2026-12-24）
--
-- 依据：Management API 现时点目录快照 + extensions.pg_stat_statements
--       （统计窗口 2026-03-11 03:27 ~ 2026-12-24 00:05，287.9 天）。
--
-- 1) 索引去冗余（12 条）：每条都是「键列前缀被同表更长索引覆盖」或「与主键/唯一约束重复」，
--    或「非唯一索引的键前缀已被 UNIQUE 索引完整覆盖」。
--    明确保留 posts 的 trgm / search_vector GIN：list_forum_posts 搜索明确走
--    title/content ILIKE + search_vector @@ websearch_to_tsquery；169 行时规划器选顺序扫描导致
--    0~2 次命中，属小表正常现象，不是死索引。
-- 2) RLS 策略：10 条内联 `EXISTS (SELECT 1 FROM profiles ...)` 的纯管理员门禁改为
--    STABLE SECURITY DEFINER 函数调用（语句级求值）：
--      · 6 条 role='admin' → 既有 public.current_user_is_admin()
--      · 4 条 role in ('admin','superadmin') → 新增 current_user_is_admin_or_superadmin()
--        （superadmin 是真实角色域，不能直接换成只认 admin 的 current_user_is_admin；
--         新函数只授 authenticated / service_role，不扩大 anon 可执行面）
--    另 3 条被同表更完整的策略完全覆盖，直接删除：
--      · user_gifts "Admins can manage gifts"（admin_insert/update/delete + 下方 view all 已覆盖）
--      · products products_admin_all（products_admin_insert/update/delete + 公开读已覆盖）
--      · profiles "Admins can manage ban/mute fields"（profiles_admin_update 同角色同命令已覆盖）
--    其余 7 条内联子查询策略属逐行语义（封禁/禁言 now()、创作者平台映射、目标用户存在、
--    关注隐私、积分不可改），不能替换为无参管理员函数，保持原样。
-- 3) profiles 两个无列限定触发器收窄为列限定：heartbeat 更新 last_active_at 不再触发。
-- 4) cron 空转守卫：push/mail outbox 重试、forum-async-worker 仅在确有可处理行时才 net.http_post
--    （谓词逐字镜像各 EF 的查询条件）；cron.job_run_details 保留期 7 天 → 3 天（顺带立即清理一次存量）。
--
-- 运维项（不在本迁移内——VACUUM 不能执行在事务块中）：
--   vacuum (full, analyze) net._http_response;   -- 回收 146 MB 历史死元组，预计降到 ~1 MB
--   vacuum (full, analyze) cron.job_run_details; -- 清理旧行后收缩（可选；postgres 具 MAINTAIN 权限）
-- cron.job_run_details 加 start_time 索引不可行：属主 supabase_admin，postgres 非 owner（2026-12-24 实测 42501）。

begin;

-- ════════════════════════════════════════════════════════════════════
-- 1. 索引去冗余
-- ════════════════════════════════════════════════════════════════════
drop index if exists public.idx_notifications_active;
drop index if exists public.idx_notifications_unread;
drop index if exists public.idx_forum_post_images_user_active_created;
drop index if exists public.idx_forum_post_images_post_order_moderation;
drop index if exists public.idx_boh_cloud_entries_public_user_updated;
drop index if exists public.idx_boh_ai_knowledge_chunks_source;
drop index if exists public.idx_user_gifts_user_id;
drop index if exists public.idx_profiles_signup_incomplete;
drop index if exists public.idx_lotteries_community_visible_status_created;
drop index if exists public.idx_boh_ai_forum_memories_post;
drop index if exists public.user_ai_models_endpoint_idx;
drop index if exists public.idx_boh_note_entries_user_date_desc;

-- ════════════════════════════════════════════════════════════════════
-- 2. RLS：管理员门禁统一走 STABLE SECURITY DEFINER 函数
-- ════════════════════════════════════════════════════════════════════
create or replace function public.current_user_is_admin_or_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and p.role in ('admin', 'superadmin')
  );
$$;

revoke all on function public.current_user_is_admin_or_superadmin() from public;
revoke all on function public.current_user_is_admin_or_superadmin() from anon;
grant execute on function public.current_user_is_admin_or_superadmin() to authenticated, service_role;

-- role = 'admin' → 既有函数
alter policy "admin can read audit logs" on public.admin_audit_logs
  using (public.current_user_is_admin());

alter policy "home_gate_config admin write" on public.home_gate_config
  using (public.current_user_is_admin())
  with check (public.current_user_is_admin());

alter policy "Admins can view all gifts" on public.user_gifts
  using (public.current_user_is_admin());

-- role in ('admin','superadmin') → 新函数（保留 superadmin 语义）
alter policy "Admins manage birthday wishes" on public.birthday_wishes
  using (public.current_user_is_admin_or_superadmin())
  with check (public.current_user_is_admin_or_superadmin());

alter policy "Admins can manage forum weekly reports" on public.forum_weekly_reports
  using (public.current_user_is_admin_or_superadmin())
  with check (public.current_user_is_admin_or_superadmin());

alter policy "Admins can manage Freemodels" on public.freemodels
  using (public.current_user_is_admin_or_superadmin())
  with check (public.current_user_is_admin_or_superadmin());

alter policy "Admins can manage lab ai model configs" on public.lab_ai_model_configs
  using (public.current_user_is_admin_or_superadmin())
  with check (public.current_user_is_admin_or_superadmin());

-- 被同表更完整策略完全覆盖的冗余管理员策略
drop policy if exists "Admins can manage gifts" on public.user_gifts;
drop policy if exists products_admin_all on public.products;
drop policy if exists "Admins can manage ban/mute fields" on public.profiles;

-- ════════════════════════════════════════════════════════════════════
-- 3. profiles 触发器收窄为列限定
-- ════════════════════════════════════════════════════════════════════
drop trigger if exists on_username_updated on public.profiles;
create trigger on_username_updated
  after update of username on public.profiles
  for each row execute function public.sync_username_change();

-- 带上 birthday_updated_at：即便它当前对 authenticated 无 UPDATE 列权限，
-- 也保持「改动任一生日字段会被限频逻辑裁决」的原始语义。
drop trigger if exists trg_birthday_change_limit on public.profiles;
create trigger trg_birthday_change_limit
  before update of birth_month, birth_day, birthday_updated_at on public.profiles
  for each row execute function public.enforce_birthday_change_limit();

-- ════════════════════════════════════════════════════════════════════
-- 4. cron：立即清理存量 + 保留期 3 天 + 三支 EF 调用加非空守卫
-- ════════════════════════════════════════════════════════════════════
do $prune$
begin
  begin
    delete from cron.job_run_details
     where start_time < now() - interval '3 days';
  exception when undefined_table or insufficient_privilege then
    null;
  end;
end
$prune$;

do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron 未启用，跳过 cron 守卫更新。';
    return;
  end if;

  perform cron.schedule(
    'cleanup_cron_job_run_details_daily',
    '10 4 * * *',
    $cmd$delete from cron.job_run_details where start_time < now() - interval '3 days';$cmd$
  );

  -- 守卫镜像 push-send action=retry：status in (pending, failed) / attempts < 3 / created_at < now-60s
  perform cron.schedule(
    'boh_push_outbox_retry',
    '*/2 * * * *',
    $cmd$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'supabase_url'), '/')
               || '/functions/v1/push-send',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'push_dispatch_key'),
          'Content-Type', 'application/json'
        ),
        body := jsonb_build_object('action', 'retry', 'limit', 20)
      )
      where exists (
        select 1
          from public.push_outbox
         where status in ('pending', 'failed')
           and attempts < 3
           and created_at < now() - interval '60 seconds'
      );
    $cmd$
  );

  -- 守卫镜像 follow-mail-send action=retry：status in (pending, failed) / attempts < 3 / due_at <= now()
  perform cron.schedule(
    'boh_mail_outbox_retry',
    '*/5 * * * *',
    $cmd$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'supabase_url'), '/')
               || '/functions/v1/follow-mail-send',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'push_dispatch_key'),
          'Content-Type', 'application/json'
        ),
        body := jsonb_build_object('action', 'retry', 'limit', 20)
      )
      where exists (
        select 1
          from public.mail_outbox
         where status in ('pending', 'failed')
           and attempts < 3
           and due_at <= now()
      );
    $cmd$
  );

  -- 守卫镜像 claim_forum_async_jobs 的候选条件（cron 通道只做认领，无其它副作用）
  perform cron.schedule(
    'forum_async_worker_cron',
    '*/5 * * * *',
    $cmd$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'supabase_url'), '/')
               || '/functions/v1/forum-async-worker',
        headers := jsonb_build_object(
          'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'forum_worker_anon_key'),
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'forum_worker_anon_key'),
          'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'forum_worker_secret'),
          'Content-Type', 'application/json'
        ),
        body := jsonb_build_object('trigger', 'pg_cron')
      )
      where exists (
        select 1
          from public.forum_async_jobs j
         where j.status in ('pending', 'running')
           and j.attempt_count < j.max_attempts
           and j.run_after <= now()
           and (j.locked_until is null or j.locked_until < now())
      );
    $cmd$
  );
end
$cron$;

notify pgrst, 'reload schema';

commit;
