-- 2026120504_replay_probe_cloud_card_tier.sql
-- 重放余下 6 个「仓库已审、线上未落」的函数，并补回一个被手工删掉的校验触发器。
--
-- 同一成因（原地改写已登记的迁移 ⇒ db push 永久跳过），逐条给出为什么值得前推：
--
-- ① `record_edge_probe`（2026112301）—— **优先级最高的一条**。
--    这是 anon 可写的入口（活动页落点采样），线上版本只按 client_key 去重，
--    没有服务端全局日配额与突发频控：换 1000 个 client_key 就能无界写
--    `edge_probe_events`（与 2026110309 对 _rate_limits 的判断同一口径）。
--    仓库版把配额算在服务端，客户端传什么 key 都限得住。
-- ② `admin_cloudinary_usage_estimate`（2026063006）—— 线上是
--    `exception when others`，把真实错误一起吞成 0；仓库版收窄到
--    `when undefined_table`。AGENTS.md §3 把 `when others` 列为
--    「线上静默失败数周」的头号成因，这条就是它。
-- ③ `guard_boh_cloud_entry_upload`（2026050704）、④ `sync_official_forum_card`
--    （2026090702）、⑤ `get_user_subscription_tier`（2026112401）—— 仓库版含
--    尺寸解析、封面列同步、版本化档位选择；⑤ 与线上行为等价（只重命名内部变量），
--    一并前推是为了让漂移门禁归零，而不是为了改行为。
-- ⑥ `validate_lottery_pity_winner_configuration`（2026081904）—— **类型不同**：
--    不是漂移，是线上被删。实测 `pg_trigger` 里只有 `trg_lotteries_audit` 与
--    `trg_lotteries_updated_at`，`lotteries` 上的保底校验触发器不存在；
--    `alter table` 的 3 个 pity CHECK 约束都还在（所以只是校验降级，不是约束丢失）。
--    恢复前先验证存量：`select pity_mode, coalesce(winner_count,0), count(*)
--    from lotteries group by 1,2` → count_only/1 ×3、none/1 ×6，9/9 全部满足
--    「eligible⇒2、否则⇒1」，加回触发器不会卡住任何现有活动。实测日期 2026-12-05。
--
-- `image_post_limit` 方向相反：线上多一句 `when 'boh-free' then 6`（手工补丁，
-- 与 `else 6` 同值、行为等价）。这里把它写回仓库口径而非从线上抹掉——
-- 手改线上正是这次审计要根除的习惯，但**语义一个字节都不动**，
-- 顺带让下一次有人改 `else` 时不会再静默改掉 free/boh-free 的配额。
create or replace function public.record_edge_probe(
  p_client_key text,
  p_colo text,
  p_loc text default null,
  p_http_version text default null,
  p_tls_version text default null,
  p_ip text default null,
  p_ttfb_ms integer default null,
  p_load_ms integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_ip24 inet := null;
  v_inserted boolean := false;
  v_probe_day date := ((now() at time zone 'utc'))::date;
  v_daily_count integer;
  v_minute_count integer;
  -- 客户端 key 可以任意轮换，因此配额必须是服务端全局计数。
  v_daily_limit constant integer := 1000;
  v_minute_limit constant integer := 60;
begin
  -- client_key：随机 UUID，长度卡死后连脏数据都进不来
  if p_client_key is null or p_client_key !~ '^[A-Za-z0-9-]{8,64}$' then
    return false;
  end if;

  -- colo：三个大写字母（Cloudflare 的 IATA 码，如 LHR / LAX / HKG）
  if p_colo is null or p_colo !~ '^[A-Z]{3}$' then
    return false;
  end if;

  if p_loc is not null and p_loc !~ '^[A-Z]{2}$' then
    return false;
  end if;

  -- 只留 /24：network() 会把主机位清零，set_masklen 只改掩码（地址仍完整）——
  -- 两者顺序不能反，否则存进去的还是完整 IP。
  if p_ip is not null and p_ip ~ '^[0-9a-fA-F:.]{7,45}$' then
    begin
      v_ip24 := network(set_masklen(p_ip::inet, 24))::inet;
    exception
      when others then
        v_ip24 := null;
    end;
  end if;

  -- 同一天的所有写入在同一把事务锁下检查并插入，避免并发请求穿透配额。
  perform pg_advisory_xact_lock(hashtext('public.record_edge_probe:' || v_probe_day::text));

  select count(*) into v_daily_count
    from public.edge_probe_events
   where probe_day = v_probe_day;
  if v_daily_count >= v_daily_limit then
    return false;
  end if;

  select count(*) into v_minute_count
    from public.edge_probe_events
   where created_at > now() - interval '1 minute';
  if v_minute_count >= v_minute_limit then
    return false;
  end if;

  insert into public.edge_probe_events (
    client_key, colo, loc, http_version, tls_version, ip24, ttfb_ms, load_ms
  )
  values (
    p_client_key,
    p_colo,
    nullif(p_loc, ''),
    nullif(left(p_http_version, 16), ''),
    nullif(left(p_tls_version, 16), ''),
    v_ip24,
    case when p_ttfb_ms between 0 and 600000 then p_ttfb_ms else null end,
    case when p_load_ms between 0 and 600000 then p_load_ms else null end
  )
  on conflict (client_key, probe_day) do nothing;

  v_inserted := found;
  return v_inserted;
end;
$function$;

CREATE OR REPLACE FUNCTION admin_cloudinary_usage_estimate()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result JSONB;
  pending_count INT;
  pending_size_estimate BIGINT;
BEGIN
  -- 检查是否为管理员
  IF NOT EXISTS (
    SELECT 1 FROM profiles 
    WHERE id = auth.uid() 
    AND role IN ('admin', 'superadmin')
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', '需要管理员权限'
    );
  END IF;

  -- 获取待处理上传数
  BEGIN
    SELECT count(*) INTO pending_count
    FROM cloudinary_pending_uploads
    WHERE deleted_at IS NULL;
    
    -- 估算平均每张图片 500KB
    pending_size_estimate := pending_count * 500 * 1024;
  EXCEPTION WHEN undefined_table THEN
    -- 表不存在时返回默认值
    pending_count := 0;
    pending_size_estimate := 0;
  END;

  result := jsonb_build_object(
    'ok', true,
    'cloud_name', 'dkqae7j1m',
    'pending_uploads_count', pending_count,
    'pending_uploads_estimate_bytes', pending_size_estimate,
    'message', CASE 
      WHEN pending_count = 0 THEN '无待处理上传'
      ELSE '有 ' || pending_count || ' 个待处理上传记录'
    END,
    'note', '完整使用情况需部署 cloudinary-usage Edge Function',
    'last_updated', NOW()
  );

  RETURN result;
END;
$$;

create or replace function public.guard_boh_cloud_entry_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_block jsonb;
  v_block_type text;
  v_url text;
  v_public_id text;
  v_width_text text;
  v_height_text text;
  v_width integer;
  v_height integer;
  v_block_count integer := 0;
  v_image_count integer := 0;
  v_text_count integer := 0;
  v_existing_image_count integer := 0;
  v_image_limit integer := 100;
  v_recent_entry_count integer := 0;
  v_recent_image_count integer := 0;
begin
  new.content_blocks := coalesce(new.content_blocks, '[]'::jsonb);
  new.title := left(coalesce(new.title, ''), 120);
  new.content_text := left(coalesce(new.content_text, ''), 40000);
  new.cover_image_url := left(coalesce(new.cover_image_url, ''), 2048);
  new.mood := left(coalesce(new.mood, ''), 24);

  if jsonb_typeof(new.content_blocks) <> 'array' then
    raise exception 'INVALID_CLOUD_BLOCKS';
  end if;

  v_block_count := jsonb_array_length(new.content_blocks);
  if v_block_count <= 0 then
    raise exception 'EMPTY_CLOUD_ENTRY';
  end if;
  if v_block_count > 30 then
    raise exception 'CLOUD_BLOCKS_TOO_MANY';
  end if;

  for v_block in
    select value from jsonb_array_elements(new.content_blocks)
  loop
    if jsonb_typeof(v_block) <> 'object' then
      raise exception 'INVALID_CLOUD_BLOCK';
    end if;

    v_block_type := lower(trim(coalesce(v_block ->> 'type', '')));
    if v_block_type = 'text' then
      v_text_count := v_text_count + 1;
      if char_length(coalesce(v_block ->> 'text', '')) > 12000 then
        raise exception 'CLOUD_TEXT_BLOCK_TOO_LONG';
      end if;
    elsif v_block_type = 'image' then
      v_image_count := v_image_count + 1;
      v_url := trim(coalesce(v_block ->> 'url', ''));
      v_public_id := trim(coalesce(v_block ->> 'publicId', v_block ->> 'public_id', ''));
      v_width_text := trim(coalesce(v_block ->> 'width', ''));
      v_height_text := trim(coalesce(v_block ->> 'height', ''));

      if char_length(v_url) > 2048
         or v_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
         or v_url !~* '[.](png|jpe?g|webp|gif)([?#].*)?$' then
        raise exception 'INVALID_CLOUD_IMAGE_URL';
      end if;

      if v_public_id = ''
         or char_length(v_public_id) > 255
         or v_public_id like '/%'
         or v_public_id like '%..%'
         or position(chr(92) in v_public_id) > 0 then
        raise exception 'INVALID_CLOUD_IMAGE_PUBLIC_ID';
      end if;

      if char_length(coalesce(v_block ->> 'alt', '')) > 120 then
        raise exception 'CLOUD_IMAGE_ALT_TOO_LONG';
      end if;

      if v_width_text !~ '^[0-9]+$' or v_height_text !~ '^[0-9]+$' then
        raise exception 'INVALID_CLOUD_IMAGE_DIMENSIONS';
      end if;

      v_width := v_width_text::integer;
      v_height := v_height_text::integer;

      if v_width <= 0
         or v_height <= 0
         or v_width > 8192
         or v_height > 8192
         or (v_width::bigint * v_height::bigint) > 25000000 then
        raise exception 'INVALID_CLOUD_IMAGE_DIMENSIONS';
      end if;
    else
      raise exception 'INVALID_CLOUD_BLOCK_TYPE';
    end if;
  end loop;

  if v_image_count > 9 then
    raise exception 'CLOUD_ENTRY_IMAGE_LIMIT_EXCEEDED';
  end if;
  if v_text_count > 10 then
    raise exception 'CLOUD_TEXT_BLOCKS_TOO_MANY';
  end if;
  if trim(new.content_text) = '' and v_image_count = 0 then
    raise exception 'EMPTY_CLOUD_ENTRY';
  end if;

  if trim(new.cover_image_url) <> ''
     and (
       new.cover_image_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
       or new.cover_image_url !~* '[.](png|jpe?g|webp|gif)([?#].*)?$'
     ) then
    raise exception 'INVALID_CLOUD_COVER_IMAGE_URL';
  end if;

  if v_image_count > 0 and v_text_count > 0 then
    new.entry_type := 'mixed';
  elsif v_image_count > 0 then
    new.entry_type := 'image';
  else
    new.entry_type := 'text';
  end if;

  v_image_limit := public.boh_cloud_image_limit_for_user(new.user_id);
  select coalesce(sum(public.boh_cloud_count_entry_images(content_blocks)), 0)
       + coalesce(public.boh_cloud_count_forum_images(new.user_id), 0)
    into v_existing_image_count
    from public.boh_cloud_entries
   where user_id = new.user_id
     and coalesce(source, 'manual') <> 'forum'
     and (tg_op = 'INSERT' or id <> new.id);

  if v_existing_image_count + v_image_count > v_image_limit then
    raise exception 'CLOUD_IMAGE_LIMIT_EXCEEDED';
  end if;

  if tg_op = 'INSERT' then
    select count(*)
      into v_recent_entry_count
      from public.boh_cloud_entries
     where user_id = new.user_id
       and coalesce(source, 'manual') <> 'forum'
       and created_at > now() - interval '10 minutes';

    if v_recent_entry_count >= 30 then
      raise exception 'CLOUD_ENTRY_RATE_LIMITED';
    end if;

    select coalesce(sum(public.boh_cloud_count_entry_images(content_blocks)), 0)
         + coalesce(public.boh_cloud_count_forum_images(new.user_id, now() - interval '1 hour'), 0)
      into v_recent_image_count
      from public.boh_cloud_entries
     where user_id = new.user_id
       and coalesce(source, 'manual') <> 'forum'
       and created_at > now() - interval '1 hour';

    if v_recent_image_count + v_image_count > 60 then
      raise exception 'CLOUD_IMAGE_RATE_LIMITED';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.sync_official_forum_card()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := tg_argv[0];
  v_title text;
  v_body text;
  v_content text;
  v_date timestamptz;
begin
  if v_type = 'news' then
    v_title := new.title;
    v_body := coalesce(new.excerpt, new.content, '');
    v_content := format('【新闻】%s%s%s', v_title, chr(10), v_body);
    v_date := coalesce(new.created_at, now());
  else
    v_title := new.title;
    v_body := coalesce(new.description, '');
    v_content := format('【活动】%s%s%s', v_title, chr(10), v_body);
    v_date := coalesce(new.created_at, now());
  end if;

  insert into public.posts (
    content, title, body, author_id, author_username, status, tag, cover_image_url,
    post_kind, source_type, source_id, created_at, updated_at
  ) values (
    v_content, v_title, v_body, null, '方块之家', 'approved', 'daily',
    coalesce(new.image, ''), v_type, v_type, new.id::text, v_date, now()
  )
  on conflict (source_type, source_id) where source_type in ('news', 'activity') and source_id is not null
  do update set
    content = excluded.content,
    title = excluded.title,
    body = excluded.body,
    tag = excluded.tag,
    updated_at = now();

  return new;
end;
$$;

create or replace function public.get_user_subscription_tier(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tier text := '';
  v_idx int;
  v_code text;
  v_versioned record;
  v_best_idx int := -1;
begin
  if p_user_id is null then
    return '';
  end if;

  for v_versioned in
    select distinct lower(trim(s.plan_code)) as code
    from public.user_subscriptions s
    where s.user_id = p_user_id
      and s.status in ('active', 'trial')
      and s.expires_at > now()
  loop
    v_idx := public.boh_tier_rank(v_versioned.code);
    if v_idx > v_best_idx then
      v_best_idx := v_idx;
      -- 返回归一后的规范码（plus → pro），调用方不必再过一遍别名表
      v_tier := public.boh_tier_alias(v_versioned.code);
    end if;
  end loop;

  return v_tier;
end;
$$;

create or replace function public.validate_lottery_pity_winner_configuration()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.pity_mode = 'eligible' and coalesce(new.winner_count, 0) <> 2 then
    raise exception '兑现保底时中奖人数必须为 2：一位普通中奖人和一位保底中奖人';
  end if;
  if new.pity_mode <> 'eligible' and coalesce(new.winner_count, 0) <> 1 then
    raise exception '不兑现保底时中奖人数必须为 1：一位普通中奖人';
  end if;
  return new;
end;
$$;

comment on function public.record_edge_probe(text, text, text, text, text, text, integer, integer) is
  '落点采样的唯一写入口。参数非法返回 false；client_key 仅去重，服务端全局日配额与突发频控生效。';

-- 配额助手：被 SECURITY DEFINER 的 image_quota_status / check_forum_image_quota
-- 内部调用，档位→数字的纯映射，公开读没有风险，不动授权。
create or replace function public.image_post_limit(p_tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case lower(coalesce(nullif(trim(p_tier), ''), 'free'))
    when 'ultra' then 18
    when 'max'   then 12
    when 'pro'   then 8
    -- 历史别名（046：plus 已并入 pro）也要按 pro 发配额，别让手工 SQL 拿到 6
    when 'plus'  then 8
    when 'boh-pro' then 8
    when 'boh-ai-plus' then 8
    when 'boh-free' then 6
    else 6
  end;
$$;

-- 补回线上被删的保底校验触发器。触发函数是 trigger 用的，任何前端角色都不该
-- 直接 select —— 新建时 PG 会默认授 PUBLIC，这里必须显式收掉，否则等于给
-- anon 面加一条（security:anon-check 会红）。
revoke all on function public.validate_lottery_pity_winner_configuration()
  from public, anon, authenticated;

drop trigger if exists trg_lotteries_validate_pity_winner_configuration on public.lotteries;
create trigger trg_lotteries_validate_pity_winner_configuration
before insert or update of pity_mode, winner_count on public.lotteries
for each row execute function public.validate_lottery_pity_winner_configuration();

notify pgrst, 'reload schema';
