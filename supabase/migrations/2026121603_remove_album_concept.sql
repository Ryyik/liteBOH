-- 2026-12-16 · 彻底移除论坛「影集 / 图文帖」与旧摄影集概念
--
-- 应用前只读核查（2026-12-16）：
--   · posts.is_album = true：0 行
--   · profiles.album_title/album_intro 非空：0 行
--   · photo_albums / photo_album_photos / photo_album_pages / photo_album_exports：全 0 行
-- 因此本迁移无数据丢失风险。请先发布移除影集入口的前端，再应用本迁移；
-- 并先部署已移除摄影集导出的 user-data-export Edge Function（原函数会查询 photo_album_* 表）。
--
-- 内容：
--   1. 重建 cleanup_abandoned_signups / admin_batch_delete，去掉对旧 photo_album_* 表的引用
--   2. 删除影集发帖 RPC：create_album_post_with_images / *_idempotent / set_forum_album_book
--   3. 删除 posts.album_entries / posts.is_album 与 profiles.album_title / album_intro
--   4. 删除旧摄影集四张表
--   5. 让 PostgREST 重载 schema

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

create or replace function public.admin_batch_delete(
  p_table text,
  p_filters jsonb default '[]'::jsonb,
  p_expected_count integer default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed text[] := array[
    'activities',
    'activity_campaigns',
    'activity_entries',
    'activity_rewards',
    'advertisements',
    'ai_web_search_log',
    'anniversary_subscription_claims',
    'api_key_vault_audit_logs',
    'birthday_events',
    'birthday_wishes',
    'block_wall_items',
    'boh_ai_core_memories',
    'boh_creator_shows',
    'bolek_model_configs',
    'comments',
    'forum_post_images',
    'forum_post_reports',
    'forum_weekly_checkins',
    'lab_usage_records',
    'lotteries',
    'lottery_admin_audit_logs',
    'lottery_draw_logs',
    'lottery_entries',
    'lottery_failure_stats',
    'lottery_join_attempts',
    'lottery_notification_jobs',
    'lottery_scheduler_logs',
    'lottery_winner_fulfillments',
    'moderation_logs',
    'news',
    'notifications',
    'points_transactions',
    'post_reward_campaigns',
    'poster_requests',
    'posts',
    'products',
    'shop_points_orders',
    'user_addresses',
    'user_data_export_jobs',
    'user_follows',
    'user_gifts',
    'user_impressions',
    'user_subscriptions'
  ];
  v_cond text;
  v_item jsonb;
  v_col text;
  v_op text;
  v_where text := '';
  v_count integer;
  v_deleted integer;
begin
  if auth.uid() is null then
    raise exception 'forbidden: auth required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ) then
    raise exception 'forbidden: admin only' using errcode = '42501';
  end if;
  if p_table is null or not (p_table = any(v_allowed)) then
    raise exception 'table % not allowed for batch delete', p_table using errcode = '42501';
  end if;

  for v_item in select * from jsonb_array_elements(p_filters)
  loop
    v_op := lower(v_item->>'op');
    if v_op is null or v_op not in ('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'not_like', 'or_ilike') then
      raise exception 'unsupported filter op: %', v_op;
    end if;

    if v_op = 'or_ilike' then
      -- 多列 OR 模糊（对应前端搜索框语义）：列逐一校验存在性，值统一 %L 绑定。
      -- ⚠️ 这个分支**不能**依赖 v_item->>'column'（or_ilike 没有该字段），
      -- 所以必须排在下方「列存在性校验」之前（2026-10-17 审查 P0）。
      -- columns 兼容两种形状：前端发的字符串数组 ["title"]，以及对象数组
      -- [{"column":"title"}]（c->>'column' 为空时用 c #>> '{}' 取字符串值）。
      if jsonb_typeof(v_item->'columns') is distinct from 'array' then
        raise exception 'or_ilike: columns must be an array';
      end if;
      select '(' || string_agg(
               quote_ident(coalesce(c->>'column', c #>> '{}')) || ' ilike ' || quote_literal(v_item->>'value'),
               ' OR '
             ) || ')'
        into v_cond
        from jsonb_array_elements(v_item->'columns') c
        where exists (
          select 1 from information_schema.columns ic
          where ic.table_schema = 'public'
            and ic.table_name = p_table
            and ic.column_name = coalesce(c->>'column', c #>> '{}')
        );
      if v_cond is null or v_cond = '()' then
        raise exception 'or_ilike: no valid columns';
      end if;
    else
      v_col := v_item->>'column';
      if v_col is null or not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = p_table and column_name = v_col
      ) then
        raise exception 'unknown filter column: %', v_col;
      end if;
      v_cond := case v_op
      when 'eq' then quote_ident(v_col) || ' = ' || quote_literal(v_item->>'value')
      when 'neq' then quote_ident(v_col) || ' <> ' || quote_literal(v_item->>'value')
      when 'gt' then quote_ident(v_col) || ' > ' || quote_literal(v_item->>'value')
      when 'gte' then quote_ident(v_col) || ' >= ' || quote_literal(v_item->>'value')
      when 'lt' then quote_ident(v_col) || ' < ' || quote_literal(v_item->>'value')
      when 'lte' then quote_ident(v_col) || ' <= ' || quote_literal(v_item->>'value')
      when 'like' then quote_ident(v_col) || ' like ' || quote_literal(v_item->>'value')
      when 'ilike' then quote_ident(v_col) || ' ilike ' || quote_literal(v_item->>'value')
      when 'not_like' then quote_ident(v_col) || ' not like ' || quote_literal(v_item->>'value')
      end;
    end if;
    v_where := case when v_where = '' then v_cond else v_where || ' AND ' || v_cond end;
  end loop;
  if v_where = '' then
    raise exception 'refusing to batch delete without any filter';
  end if;

  execute 'select count(*) from public.' || quote_ident(p_table) || ' where ' || v_where into v_count;
  if p_expected_count is not null and v_count <> p_expected_count then
    raise exception 'count mismatch: server % vs expected %', v_count, p_expected_count;
  end if;
  if v_count > 5000 then
    raise exception 'batch too large: % rows (cap 5000)', v_count;
  end if;

  execute 'delete from public.' || quote_ident(p_table) || ' where ' || v_where;
  -- 返回/审计用实际删除行数，不用预检 count（并发下两者可能不一致）。
  get diagnostics v_deleted = row_count;

  insert into public.admin_audit_logs
    (actor_id, actor_label, action, resource_table, resource_id, meta)
  values (
    auth.uid(),
    (select coalesce(username, '') from public.profiles where id = auth.uid()),
    'batch_delete',
    p_table,
    null,
    jsonb_build_object('filters', p_filters, 'deleted', v_deleted)
  );

  return v_deleted;
end;
$$;

-- ── 删除影集发帖 RPC ───────────────────────────────────────────────────────
drop function if exists public.create_album_post_with_images_idempotent(
  text, text, text, jsonb, text, text, double precision, double precision, jsonb, uuid
);
drop function if exists public.create_album_post_with_images(
  text, text, text, jsonb, text, text, double precision, double precision, jsonb
);
drop function if exists public.set_forum_album_book(text, text);

-- ── 删除影集帖字段 ─────────────────────────────────────────────────────────
alter table public.posts drop constraint if exists posts_album_entries_shape;
drop index if exists public.idx_posts_album_author;
drop index if exists public.idx_posts_album_recent;
alter table public.posts drop column if exists is_album;
alter table public.posts drop column if exists album_entries;

alter table public.profiles drop constraint if exists profiles_album_meta_shape;
alter table public.profiles drop column if exists album_title;
alter table public.profiles drop column if exists album_intro;

-- ── 删除旧摄影集四张表 ─────────────────────────────────────────────────────
drop table if exists public.photo_album_exports cascade;
drop table if exists public.photo_album_pages cascade;
drop table if exists public.photo_album_photos cascade;
drop table if exists public.photo_albums cascade;

notify pgrst, 'reload schema';
