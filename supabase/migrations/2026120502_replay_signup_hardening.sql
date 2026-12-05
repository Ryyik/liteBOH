-- 2026120502_replay_signup_hardening.sql
-- 把「注册链路加固」重放到线上（前推仓库定义，不新增语义）。
--
-- ── 为什么会有这条迁移 ──────────────────────────────────────────────
-- 2026-11-30 那次周审查（commit 8e619f8d）把 2026112504 / 2026112507 两个
-- **已登记**的迁移文件原地改写了。`supabase_migrations.schema_migrations` 里
-- 版本号还在 ⇒ `supabase db push` 永久跳过这两条，新函数体一次也没上过线。
-- 后果不是风格问题，是「仓库以为有的防线线上没有」：
--
--   ① cron 任务 50（`cleanup_abandoned_signups_daily`，`31 4 * * *`，active）
--      线上跑的是 ed599ee6 那版：只查 posts / comments / moderation_logs /
--      banned 四张表就删用户。**没有** guard 触发器，也没有「扫全部指向
--      profiles 的表」那道内容闸。一个只有通知、积分或礼物记录的用户会被判成
--      半成品并在 30 天后连内容一起级联删掉。
--   ② `handle_new_user` / `resolve_signup_username` 的健壮化（重名退避、
--      条款版本落库、并发插入重试）线上同样缺。
--
--   实测判据（只读）：
--     node scripts/check-db-drift.mjs --filter=cleanup_abandoned_signups
--     select prosrc like '%v_locked_ids%' as has_new_version,
--            (select count(*) from pg_trigger where tgname='cleanup_abandoned_signups_guard') as guard_trigger
--       from pg_proc where proname='cleanup_abandoned_signups';
--     select jobid, schedule, active from cron.job where jobid = 50;
--   实测日期：2026-12-05（runs_50=8、全部 succeeded、abandoned_now=0、
--   users_7d=0 —— 还没有活人受害，但新注册页一上线就会开始产生半成品账号，
--   所以这条必须赶在流量之前）。
--
-- ── 本文件做了什么 ──────────────────────────────────────────────────
-- 函数体全部**逐字取自**上面两个源迁移（脚本抽取，非手抄），因此对线上是
-- 「前推仓库里已经审过的版本」，不是新写一套逻辑。`create or replace` 保留
-- 既有 ACL：线上 `cleanup_abandoned_signups` 现在就是
-- {postgres, service_role}，重放后不变。
-- 跳过源文件里的 `$peek$` dry-run 块与 `$cron$` 块：前者刚在 2026-12-05 手工
-- 跑过（候选 0），后者的任务 50 线上已存在且在跑，重复 unschedule/schedule
-- 只会给同一个 delete 任务换一个 jobid。
create or replace function public.resolve_signup_username(
  p_meta_username text,
  p_email text,
  p_id uuid
)
 returns text
 language plpgsql
 security definer
 set search_path = public, pg_temp
as $function$
declare
  v_base text;
  v_candidate text;
  v_try integer := 0;
begin
  -- ① metadata（前端 signUp 时传的 username）
  v_candidate := nullif(trim(coalesce(p_meta_username, '')), '');
  if v_candidate is not null and not exists (
    select 1 from public.profiles
     where lower(trim(username)) = lower(trim(v_candidate))
  ) then
    return v_candidate;
  end if;

  -- ② 邮箱前缀每次都带随机后缀：先查后插无法排除并发同名，不能让两次调用
  --    在首个 INSERT 前解析出完全相同的值。随机只用于降低碰撞，真正冲突由触发器重试。
  v_base := nullif(trim(split_part(lower(coalesce(p_email, '')), '@', 1)), '');
  if v_base is not null then
    v_base := left(v_base, 15);
    while v_try < 6 loop
      v_candidate := v_base || '_' || left(replace(gen_random_uuid()::text, '-', ''), 4);
      if not exists (
        select 1 from public.profiles where lower(trim(username)) = lower(v_candidate)
      ) then
        return v_candidate;
      end if;
      v_try := v_try + 1;
    end loop;
  end if;

  -- ③ 最终兜底：uuid 前缀 + 有界数字后缀；耗尽时返回可重试错误，不能返回已占用值。
  v_base := 'user_' || left(replace(p_id::text, '-', ''), 8);
  v_candidate := v_base;
  v_try := 0;
  while exists (
    select 1 from public.profiles where lower(trim(username)) = lower(v_candidate)
  ) and v_try < 20 loop
    v_try := v_try + 1;
    v_candidate := v_base || v_try::text;
  end loop;

  if exists (
    select 1 from public.profiles where lower(trim(username)) = lower(v_candidate)
  ) then
    raise exception using errcode = '40001', message = 'USERNAME_GENERATION_EXHAUSTED';
  end if;

  return v_candidate;
end;
$function$;

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path = public, pg_temp
as $function$
declare
  v_username text;
  v_terms_at timestamptz;
  v_terms_ver text;
  v_insert_attempt integer := 0;
  v_inserted boolean := false;
begin
  -- ⚠️ 这里原来是 `new.raw_user_meta_data->>'username'` 裸取。
  --    signInWithOtp（只带邮箱）时该 key 不存在 ⇒ NULL ⇒ NOT NULL 违反 ⇒
  --    GoTrue 500「Database error saving new user」，第 ① 屏直接失败。
  v_username := public.resolve_signup_username(
    new.raw_user_meta_data ->> 'username',
    new.email,
    new.id
  );

  -- 协议同意：只接受合法的 ISO 时间串，非法值一律当没同意（不阻断注册）
  begin
    v_terms_at := nullif(trim(coalesce(new.raw_user_meta_data ->> 'terms_accepted_at', '')), '')::timestamptz;
  exception when others then
    v_terms_at := null;
  end;
  v_terms_ver := nullif(trim(coalesce(new.raw_user_meta_data ->> 'terms_version', '')), '');

  -- 查重与 INSERT 之间仍有并发窗口；唯一冲突时换随机后缀有限重试。
  while v_insert_attempt < 6 and not v_inserted loop
    begin
      insert into public.profiles (id, username, points, tags, terms_accepted_at, terms_version)
      values (new.id, v_username, 0, '{}', v_terms_at, v_terms_ver)
      on conflict (id) do update
        set username = coalesce(nullif(trim(public.profiles.username), ''), excluded.username),
            -- 协议同意一旦记录就保留最早的那一次，不被后续覆盖
            terms_accepted_at = coalesce(public.profiles.terms_accepted_at, excluded.terms_accepted_at),
            terms_version = coalesce(public.profiles.terms_version, excluded.terms_version);
      v_inserted := found;
    exception when unique_violation then
      if v_insert_attempt >= 5 then
        raise exception using errcode = '40001', message = 'USERNAME_INSERT_RETRY_EXHAUSTED';
      end if;
      v_insert_attempt := v_insert_attempt + 1;
      v_username := public.resolve_signup_username(null, new.email, new.id);
    end;
  end loop;

  if not v_inserted then
    raise exception using errcode = '40001', message = 'USERNAME_INSERT_RETRY_EXHAUSTED';
  end if;

  return new;
end;
$function$;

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

-- guard 是线上缺失的那道闸：没有它，任何一条删 auth.users 的路径（含 cascade）
-- 都直接生效。触发器在 `before delete` 上，函数返回 old 才放行删除。
revoke all on function public.guard_abandoned_signup_delete() from public, anon, authenticated;

drop trigger if exists cleanup_abandoned_signups_guard on auth.users;
create trigger cleanup_abandoned_signups_guard
before delete on auth.users
for each row execute function public.guard_abandoned_signup_delete();

comment on function public.cleanup_abandoned_signups(interval, integer, boolean) is
  '删除「半成品账号」（signup_completed_at 为 NULL、无密码、无第三方身份、无内容），'
  '默认保留 30 天。p_dry_run=true 只返回候选名单不删除。返回 jsonb 统计。';

revoke all on function public.cleanup_abandoned_signups(interval, integer, boolean)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
