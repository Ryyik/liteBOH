-- 2026112507_cleanup_abandoned_signups.sql
-- 清理「半成品账号」（邮箱验证过了 / 没验证就走人，但 BOH ID 与密码从未设置）
--
-- ── 为什么要清 ────────────────────────────────────────────────────────
-- 「邮箱优先」流程（2026112504~2506）第 ① 屏就用 signInWithOtp 把 auth.users
-- 建出来，密码要到第 ③ 屏才设。用户在收信、被打断、嫌麻烦时离开，库里就留下
-- 一个 **没有密码、没有头像、没有内容** 的账号。
--
-- 这类账号本身不会锁死邮箱（signup_completed_at 为 NULL ⇒ 允许同邮箱继续注册，
-- 见 2026112506），所以清理**不是为了救用户**，是为了两件事：
--
--   ① 释放被幽灵账号占掉的 username。
--      `resolve_signup_username` 的第二档是「邮箱前缀」，`bolek@x.com` 注册后
--      即使从没建完，`bolek` 这个名字也已经被 profiles 占住。后来真正想用
--      `bolek` 的人只能拿到 `bolek_4821` —— 而占住它的账号永远不会有任何人登录。
--
--   ② 别让 auth.users 无界增长。
--      每一个误触「注册」的人都会留下一条记录（含 GoTrue 的一次性 token 与
--      identity 行）。这是**匿名可触发**的写入路径 —— 不设保留期就等于给外部
--      一个零成本的表增长通道（与 2026110309 对 _rate_limits 的判断同一口径）。
--
-- ── 删除条件的每一道闸都是为了「绝不误删活人」────────────────────────
-- 五条同时成立才删，缺一条都不动：
--
--   a) profiles.signup_completed_at is null
--      唯一写入点是 completeSignupIdentity（写完 ID 才置）。为 NULL ⇒ 这个人
--      从来没有过可用的账号。这是主判据。
--
--   b) coalesce(auth.users.encrypted_password, '') = ''
--      密码物理上就是空的。与 (a) 互为交叉验证：万一将来有别的路径把
--      signup_completed_at 写早了，(b) 仍然拦住。
--
--   c) identities 里**没有任何非 email 的 provider**
--      ⚠️ 这条是最关键的一道。OAuth（Google/GitHub…）建出来的账号同样
--      「没有密码」——如果只看 (a)+(b)，一个用 Google 登录过、但没走完我们
--      注册流程的真实用户会被判成半成品，30 天后**连账号带内容一起删掉**。
--      只要它有任何一条第三方 identity，就永不进入候选。
--
--   d) 所有用户内容/资产/权益表均为空：显式清单覆盖 Cloud+、相册、礼物、
--      论坛、AI 与商城等表，并由 pg_catalog 自动补充所有指向 profiles/auth.users
--      的外键。管理痕迹 profiles.banned_by / profiles.muted_by 也必须为空。
--      候选阶段与 DELETE 前各重查一次；宁可留下垃圾，也不能级联删掉用户内容。
--
--   e) role <> 'admin'
--      管理员账号永远不进清理，哪怕它是半成品。
--
-- ── 保留期取 30 天（不是 48 小时）────────────────────────────────────
-- 清理不承担「救用户」的职责（(a) 已经保证了可续注册），所以窗口可以放得很宽。
-- 宽窗口换来的是「用户隔了三周回来说要接着填」时账号还在、名字还在。
-- 48 小时那种激进口径只适合清理日志，不适合清理**用户的身份**。
--
-- ── 幂等 / 可回滚 ────────────────────────────────────────────────────
-- 幂等 + cron，重复执行安全。p_dry_run=true 只列名单不删，
-- 上线前后都用它核对（这是唯一该先跑的东西）。
-- 回滚：drop 清理/守卫函数与守卫 trigger + unschedule；已删的行无法恢复。
--
-- ── 分批 ─────────────────────────────────────────────────────────────
-- p_max_batch 默认 500：单次事务不因积压（比如首次清理上万条）而长时间持锁。
-- 剩饭由第二天的任务接着吃，不需要一次吃完。

begin;

-- ════════════════════════════════════════════════════════════════════
-- 1. 清理函数
-- ════════════════════════════════════════════════════════════════════
create or replace function public.cleanup_abandoned_signups(
  p_min_age interval default '30 days',
  p_max_batch integer default 500,
  p_dry_run boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_base_ids uuid[];
  v_ids uuid[];
  v_locked_ids uuid[];
  v_content_ids uuid[];
  v_content_sql text;
  v_content_guard_sql text;
  v_content_queries jsonb;
  v_candidates integer := 0;
  v_deleted integer := 0;
  -- 显式覆盖已知内容/资产/权益表；后面的 pg_catalog 查询再补上所有直接引用
  -- profiles/auth.users 的外键，避免「只查 posts/comments」把 Cloud+ 等内容级联删掉。
  v_content_refs constant text[] := array[
    'activity_campaigns.created_by', 'activity_entries.user_id', 'activity_rewards.user_id',
    'anniversary_subscription_claims.user_id', 'api_key_vault.created_by',
    'birthday_wishes.author_id',
    'birthday_wishes.target_user_id', 'ai_token_reservations.user_id',
    'boh_ai_knowledge_bases.owner_user_id',
    'boh_ai_knowledge_chunks.owner_user_id', 'boh_ai_shared_memories.owner_user_id',
    'boh_cloud_entries.user_id', 'boh_cloud_image_trash.user_id',
    'boh_cloud_share_channels.user_id', 'boh_cloud_share_viewers.owner_user_id',
    'boh_cloud_share_viewers.viewer_user_id', 'boh_creator_shows.author_id',
    'boh_note_entries.user_id', 'boh_treehole_memories.user_id',
    'boh_treehole_memory_candidates.user_id', 'boh_treehole_spaces.user_id',
    'bolek_model_configs.created_by', 'comment_likes.user_id', 'comments.author_id',
    'forum_async_jobs.user_id', 'forum_experience_awards.user_id',
    'forum_post_drafts.user_id', 'forum_post_images.user_id',
    'forum_post_submissions.user_id', 'forum_weekly_checkins.user_id',
    'home_heroes.created_by', 'likes.user_id', 'lotteries.created_by',
    'lottery_admin_audit_logs.actor_id', 'lottery_draw_logs.user_id',
    'lottery_eligibility_exclusions.user_id', 'lottery_eligibility_exclusions.created_by',
    'lottery_entries.user_id', 'lottery_pity_events.user_id', 'lottery_pity_progress.user_id',
    'lottery_pity_progress_admin.user_id', 'lottery_winner_fulfillments.user_id',
    'lottery_winner_fulfillments.created_by', 'moderation_logs.moderator_id',
    'photo_album_exports.user_id', 'photo_album_photos.user_id', 'photo_albums.user_id',
    'notifications.recipient_id', 'notifications.sender_id',
    'points_card_cats_unlocks.user_id', 'points_card_presets.user_id',
    'points_transactions.user_id',
    'post_reward_claims.user_id', 'poster_requests.user_id', 'posts.author_id',
    'push_subscriptions.user_id', 'shop_points_orders.user_id', 'user_addresses.user_id',
    'user_ai_endpoints.user_id', 'user_ai_models.user_id', 'user_avatar_frames.user_id',
    'user_data_export_jobs.user_id', 'user_gifts.user_id', 'user_impressions.author_id',
    'user_subscriptions.user_id', 'xmas_exchange_participants.user_id'
  ];
  -- 仅排除纯系统日志表。用户流水、通知、经验与 AI 配额不是可整表忽略的内容；
  -- 唯一显式豁免是开户自动写入的 signup_bonus 积分流水。
  v_system_tables constant text[] := array[
    'admin_audit_logs', 'admin_issued_login_tokens', 'ai_quota_log',
    'ai_web_search_log', 'api_key_vault_audit_logs', 'cloudinary_pending_uploads',
    'forum_rate_limit_events', 'lab_usage_records', 'lottery_failure_stats',
    'lottery_join_attempts', 'lottery_notification_jobs', 'mail_outbox', 'push_outbox'
  ];
begin
  if p_max_batch is null or p_max_batch < 1 then
    p_max_batch := 500;
  end if;
  if p_min_age is null or p_min_age < interval '1 day' then
    -- 下限保护：任何调用方都不能把窗口压到 1 天以内。
    -- 验证码有效期是 10 分钟、用户可能在收件箱里躺一晚上，
    -- 更短的窗口会把「今晚就去注册」的人顺手删掉。
    p_min_age := interval '1 day';
  end if;

  -- 表名/列名只来自上面的常量或 pg_catalog，不接收调用方输入。
  -- 同一份 refs 同时生成「锁行后内容快照」与「候选期相关性检查」；后者必须
  -- 位于 LIMIT 之前，避免前 500 个受保护账号让后面的空账号永远排不上。
  with refs as (
    select split_part(ref, '.', 1) as ref_table,
           split_part(ref, '.', 2) as ref_column
      from unnest(v_content_refs) as ref
    union
    select child.relname as ref_table, att.attname as ref_column
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class child on child.oid = c.conrelid
      join pg_catalog.pg_namespace ns on ns.oid = child.relnamespace
      join pg_catalog.pg_attribute att on att.attrelid = child.oid
                                    and att.attnum = any(c.conkey)
     where c.contype = 'f'
       and ns.nspname = 'public'
       and child.relname <> 'profiles'
       and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
  ), eligible_refs as (
    select *
      from refs
     where to_regclass(format('public.%I', ref_table)) is not null
       and ref_table <> all(v_system_tables)
  )
  select jsonb_build_object(
    'content', coalesce((
      select string_agg(
        format('SELECT %I AS user_id FROM public.%I WHERE %I = ANY($1)%s',
               ref_column, ref_table, ref_column,
               case when ref_table = 'points_transactions'
                    then ' AND reason is distinct from ''signup_bonus''' else '' end),
        ' UNION ALL '
      ) from eligible_refs
    ), 'SELECT NULL::uuid WHERE false'),
    'guard', coalesce((
      select string_agg(
        format('NOT EXISTS (SELECT 1 FROM public.%I WHERE %I = au.id%s)',
               ref_table, ref_column,
               case when ref_table = 'points_transactions'
                    then ' AND reason is distinct from ''signup_bonus''' else '' end),
        ' AND '
      ) from eligible_refs
    ), 'true')
  ) into v_content_queries;
  v_content_sql := v_content_queries ->> 'content';
  v_content_guard_sql := v_content_queries ->> 'guard';

  execute format($candidate$
    with candidates as (
      select au.id
        from auth.users au
        join public.profiles p on p.id = au.id
       where p.signup_completed_at is null
         and coalesce(au.encrypted_password, '') = ''
         and coalesce(p.role, 'user') <> 'admin'
         and au.created_at < now() - %L::interval
         and not exists (
           select 1 from auth.identities i
            where i.user_id = au.id and i.provider <> 'email'
         )
         and not exists (
           select 1 from public.profiles b
            where b.banned_by = au.id or b.muted_by = au.id
         )
         and (%s)
       order by au.created_at
       limit %s
    )
    select coalesce(array_agg(id), '{}'::uuid[]) from candidates
  $candidate$, p_min_age::text, v_content_guard_sql, p_max_batch) into v_base_ids;

  execute format(
    'SELECT coalesce(array_agg(DISTINCT user_id), ''{}''::uuid[]) FROM (%s) content',
    v_content_sql
  ) into v_content_ids using v_base_ids;
  select coalesce(array_agg(id), '{}'::uuid[])
    into v_ids
    from unnest(v_base_ids) as candidate(id)
   where not (candidate.id = any(v_content_ids));
  v_candidates := coalesce(array_length(v_ids, 1), 0);

  if v_candidates = 0 then
    return jsonb_build_object(
      'ok', true,
      'dry_run', p_dry_run,
      'deleted', 0,
      'min_age', p_min_age::text
    );
  end if;

  if p_dry_run then
    return jsonb_build_object(
      'ok', true,
      'dry_run', true,
      'deleted', 0,
      'candidates', v_candidates,
      'min_age', p_min_age::text,
      'ids', to_jsonb(v_ids)
    );
  end if;

  -- 先锁 auth.users 与 profiles，再重读完成态/密码。并发完成注册要么先提交并被
  -- READ COMMITTED 的加锁重查排除，要么等待本事务；不能靠候选快照直接 DELETE。
  perform au.id
    from auth.users au
    join public.profiles p on p.id = au.id
   where au.id = any(v_ids)
     and p.signup_completed_at is null
     and coalesce(au.encrypted_password, '') = ''
     and coalesce(p.role, 'user') <> 'admin'
     and not exists (
       select 1 from auth.identities i
        where i.user_id = au.id and i.provider <> 'email'
     )
     and not exists (
       select 1 from public.profiles b
        where b.banned_by = au.id or b.muted_by = au.id
     )
   order by au.id
   for update of au, p;

  select coalesce(array_agg(au.id), '{}'::uuid[])
    into v_locked_ids
    from auth.users au
    join public.profiles p on p.id = au.id
   where au.id = any(v_ids)
     and p.signup_completed_at is null
     and coalesce(au.encrypted_password, '') = ''
     and coalesce(p.role, 'user') <> 'admin'
     and not exists (
       select 1 from auth.identities i
        where i.user_id = au.id and i.provider <> 'email'
     )
     and not exists (
       select 1 from public.profiles b
        where b.banned_by = au.id or b.muted_by = au.id
     );

  -- 内容也必须在持锁后重查；有外键的内容写入会被 profiles 行锁串行化。
  execute format(
    'SELECT coalesce(array_agg(DISTINCT user_id), ''{}''::uuid[]) FROM (%s) content',
    v_content_sql
  ) into v_content_ids using v_locked_ids;
  perform set_config('boh.cleanup_abandoned_signups', 'on', true);
  perform set_config('boh.cleanup_abandoned_content_sql', v_content_sql, true);
  delete from auth.users au
   where au.id = any(v_locked_ids)
     and not (au.id = any(v_content_ids));
  get diagnostics v_deleted = row_count;
  perform set_config('boh.cleanup_abandoned_signups', 'off', true);
  perform set_config('boh.cleanup_abandoned_content_sql', '', true);

  -- 留痕：这是「删除用户身份」的动作，必须可审计。
  -- actor_id 留空表示系统调度（不是某个管理员点的）。
  insert into public.admin_audit_logs (
    actor_id, actor_label, action, resource_table, resource_id, diff, meta
  ) values (
    null,
    'pg_cron:cleanup_abandoned_signups',
    'delete_abandoned_signups',
    'auth.users',
    null,
    jsonb_build_object('count', v_deleted, 'min_age', p_min_age::text),
    jsonb_build_object('ids', to_jsonb(v_ids), 'dry_run', false)
  );

  return jsonb_build_object(
    'ok', true,
    'dry_run', false,
    'deleted', v_deleted,
    'candidates', v_candidates,
    'min_age', p_min_age::text
  );
exception
  when others then
    perform set_config('boh.cleanup_abandoned_signups', 'off', true);
    perform set_config('boh.cleanup_abandoned_content_sql', '', true);
    -- cron 任务不该因为一条异常就让整批静默消失：把失败原因也记进审计，
    -- 否则「今天怎么一条都没清」只能靠猜。
    insert into public.admin_audit_logs (
      actor_id, actor_label, action, resource_table, resource_id, diff, meta
    ) values (
      null,
      'pg_cron:cleanup_abandoned_signups',
      'delete_abandoned_signups_failed',
      'auth.users',
      null,
      jsonb_build_object('sqlstate', sqlstate, 'message', sqlerrm),
      jsonb_build_object('min_age', p_min_age::text)
    );
    return jsonb_build_object(
      'ok', false,
      'deleted', 0,
      'error', coalesce(sqlerrm, 'UNKNOWN_ERROR'),
      'sqlstate', sqlstate
    );
end;
$fn$;

-- DELETE 的 BEFORE 触发器可能在同一语句里补写完成态；普通 WHERE 重查发生在它
-- 之前，挡不住这种最后一刻变化。仅在清理函数显式开启的局部开关内生效，正常
-- 管理员删号不受影响；发现账号已不再是半成品就跳过该行（RETURN NULL）。
create or replace function public.guard_abandoned_signup_delete()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $guard$
declare
  v_completed_at timestamptz;
  v_password text;
  v_role text;
  v_has_oauth boolean;
  v_content_sql text;
  v_content_ids uuid[];
begin
  if current_setting('boh.cleanup_abandoned_signups', true) is distinct from 'on' then
    return old;
  end if;

  select p.signup_completed_at, au.encrypted_password, coalesce(p.role, 'user'),
         exists (
           select 1 from auth.identities i
            where i.user_id = au.id and i.provider <> 'email'
         )
    into v_completed_at, v_password, v_role, v_has_oauth
    from auth.users au
    left join public.profiles p on p.id = au.id
   where au.id = old.id;

  if v_completed_at is not null
     or coalesce(v_password, '') <> ''
     or v_role <> 'user'
     or coalesce(v_has_oauth, true) then
    return null;
  end if;

  -- 复用清理函数刚生成的内容检查 SQL，覆盖 BEFORE DELETE 前一刻写入的内容。
  v_content_sql := current_setting('boh.cleanup_abandoned_content_sql', true);
  if coalesce(v_content_sql, '') <> '' then
    execute format(
      'SELECT coalesce(array_agg(DISTINCT user_id), ''{}''::uuid[]) FROM (%s) content',
      v_content_sql
    ) into v_content_ids using array[old.id];
    if old.id = any(v_content_ids) then
      return null;
    end if;
  end if;

  return old;
end;
$guard$;

revoke all on function public.guard_abandoned_signup_delete() from public, anon, authenticated;

drop trigger if exists cleanup_abandoned_signups_guard on auth.users;
create trigger cleanup_abandoned_signups_guard
before delete on auth.users
for each row execute function public.guard_abandoned_signup_delete();

comment on function public.cleanup_abandoned_signups(interval, integer, boolean) is
  '删除「半成品账号」（signup_completed_at 为 NULL、无密码、无第三方身份、无内容），'
  '默认保留 30 天。p_dry_run=true 只返回候选名单不删除。返回 jsonb 统计。';

-- 只允许 service_role / postgres（cron）调用：这是删用户的函数，
-- 任何前端角色都不该能触发。
revoke all on function public.cleanup_abandoned_signups(interval, integer, boolean)
  from public, anon, authenticated;

-- ════════════════════════════════════════════════════════════════════
-- 2. 上线前先做一次 dry-run（只打名单，不删）
-- ════════════════════════════════════════════════════════════════════
do $peek$
declare
  v_res jsonb;
begin
  begin
    v_res := public.cleanup_abandoned_signups(interval '30 days', 500, true);
    raise notice '半成品账号 dry-run：候选 % 个（%）。',
      coalesce(v_res ->> 'candidates', '0'), coalesce(v_res ->> 'min_age', '30 days');
  exception when others then
    raise notice '半成品账号 dry-run 失败：%', coalesce(sqlerrm, 'UNKNOWN_ERROR');
  end;
end
$peek$;

-- ════════════════════════════════════════════════════════════════════
-- 3. 每天一次的 cron（沿用 2026110309 的 do 块 + pg_cron 缺失降级写法）
-- ════════════════════════════════════════════════════════════════════
do $cron$
declare
  v_has_pg_cron boolean := false;
begin
  select exists (select 1 from pg_extension where extname = 'pg_cron')
    into v_has_pg_cron;

  if not v_has_pg_cron then
    raise notice 'pg_cron 未启用，已跳过半成品账号清理任务。';
    return;
  end if;

  begin
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'cleanup_abandoned_signups_daily';
  exception when undefined_table or undefined_function or invalid_schema_name then
    null;
  end;

  -- 每天 04:31 —— 04 点这一档已有 04:10 / 04:17 / 04:23 / 04:35 / 04:50，
  -- 取 31 分避开它们（首次清理可能是几千行，别和别的重活挤在一起）
  perform cron.schedule(
    'cleanup_abandoned_signups_daily',
    '31 4 * * *',
    $cmd$select public.cleanup_abandoned_signups(interval '30 days', 500, false);$cmd$
  );
exception when others then
  raise notice '创建半成品账号清理任务失败：%', coalesce(sqlerrm, 'UNKNOWN_ERROR');
end;
$cron$;

commit;
