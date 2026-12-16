-- ============================================================================
-- 2026121601_cloud_storage_bytes_phase1.sql
--
-- Cloud+ 配额单位「张数 → 图片字节大小」（一期：用户无感兼容层）。
--
-- 背景（2026-12-16 用户确认口径）：
--   · 论坛图片 + 私密/公开 Cloud+ 图片共享同一个额度池：
--       非 forum Cloud+ 条目图片 bytes + forum_post_images（moderation_status <> 'rejected'）图片 bytes
--     source='forum' 的备份条目只用于展示/恢复，不在额度里重复计入。
--   · 档位字节上限（与前端 src/utils/subscription-benefits.js 的 cloudStorageLimitBytes 同值）：
--       free 500MB = 524288000 / pro 1.5GB = 1610612736
--       max 3GB = 3221225472 / ultra 6GB = 6442450944
--     （secret/ultra 档位上限按用户拍板从 4GB 提到 6GB。）
--   · 旧块缺失/非法 bytes 的保守兜底：2097152（2MB/张），与前端
--     CLOUD_LEGACY_IMAGE_BYTES_FALLBACK = 2 * 1024 * 1024 对齐。
--   · 单张上传硬上限 10MB = 10485760（与 src/utils/cloud-upload-guard.js 的
--     CLOUD_UPLOAD_MAX_IMAGE_SIZE_BYTES 一致）；valid bytes 范围 0..10485760。
--     0 用于已删资源 / 旧客户端缺省；额度计算里 0 或缺失都按 2MB 兜底（防绕过）。
--
-- 本迁移（一期）保持旧行为不变：guard_boh_cloud_entry_upload 仍按张数校验，
-- 前端无感。只做：
--   1) 加列 + 回填现有条目 image_bytes；
--   2) 新字节 helper（revoke public/anon/authenticated，不暴露给客户端）；
--   3) 重算触发器同时维护 image_count / image_bytes；
--   4) get_my_user_space_summary 追加 cloud_storage_used_bytes / cloud_storage_limit_bytes；
--   5) 论坛/图文/回收站 RPC 透传 bytes 到 forum_post_images 与 cloud content_blocks；
--   6) 顺手补齐两条原本绕过 guard 的论坛写路径（编辑帖子加图 / 发影集帖）的共享池
--      字节上限校验（新块缺失/0 bytes 与 helper 同口径按 2MB 兜底）。普通发帖仍由
--      boh_cloud_entries 上的 guard 校验；旧张数上限在 helper 兜底 2MB 下不会误伤存量
--      （各档旧张数上限 × 2MB 均低于新字节上限）。
--
-- 执行顺序：本迁移 → 前端 capture 上线 → scripts/one-off/backfill-cloud-image-bytes.mjs
--   （先 --dry-run 再 --apply）→ 2026121602_cloud_storage_bytes_switch.sql。
-- ============================================================================

begin;

-- ── 1) 加列 ────────────────────────────────────────────────────────────────
alter table public.boh_cloud_entries
  add column if not exists image_bytes bigint not null default 0;

alter table public.boh_cloud_entries
  drop constraint if exists boh_cloud_entries_image_bytes_nonnegative;

alter table public.boh_cloud_entries
  add constraint boh_cloud_entries_image_bytes_nonnegative check (image_bytes >= 0);

comment on column public.boh_cloud_entries.image_bytes is
  'content_blocks 中 image 块的字节数合计（触发器维护；旧块缺 bytes 时单张按 2097152 兜底）。';

-- 防伪造：客户端只能经 content_blocks 触发重算，不能直接写 image_bytes（同 2026081513 对 image_count 的处理）。
revoke update (image_bytes), insert (image_bytes) on table public.boh_cloud_entries from authenticated;

alter table public.forum_post_images
  add column if not exists bytes bigint not null default 0;

alter table public.forum_post_images
  drop constraint if exists forum_post_images_bytes_range;

alter table public.forum_post_images
  add constraint forum_post_images_bytes_range check (bytes >= 0 and bytes <= 10485760);

comment on column public.forum_post_images.bytes is
  '论坛图片字节数（0 = 旧数据/已删资源缺省，额度计算按 2097152 兜底；上限 10485760 = 10MB）。';

-- ── 2) 字节 helper（内部函数，不给客户端 execute）────────────────────────────
-- 图片块的字节数：非 image / bytes 非 1..10485760 的纯数字 => 2MB 保守兜底。
-- 旧块缺 bytes、raw 0、负数、非数字都走兜底，避免「清零 bytes 绕过额度」。
create or replace function public.boh_cloud_image_block_bytes(p_block jsonb)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(jsonb_typeof(p_block), '') <> 'object' then 2097152::bigint
    when coalesce(p_block ->> 'type', '') <> 'image' then 2097152::bigint
    when coalesce(p_block ->> 'bytes', '') !~ '^[0-9]+$' then 2097152::bigint
    when length(ltrim(p_block ->> 'bytes', '0')) > 8 then 2097152::bigint
    when coalesce(nullif(ltrim(p_block ->> 'bytes', '0'), '')::bigint, 0) between 1 and 10485760
      then coalesce(nullif(ltrim(p_block ->> 'bytes', '0'), '')::bigint, 0)
    else 2097152::bigint
  end;
$$;

comment on function public.boh_cloud_image_block_bytes(jsonb) is
  '单个 content_blocks 图片块的字节数；缺失/0/非法/超 10MB 一律按 2MB（2097152）保守兜底。';

-- content_blocks 数组里所有 image 块的字节数和；非数组返回 0。
create or replace function public.boh_cloud_count_entry_bytes(p_blocks jsonb)
returns bigint
language sql
immutable
set search_path = public
as $$
  select coalesce(sum(public.boh_cloud_image_block_bytes(block)), 0)::bigint
    from jsonb_array_elements(
      case
        when jsonb_typeof(coalesce(p_blocks, '[]'::jsonb)) = 'array' then coalesce(p_blocks, '[]'::jsonb)
        else '[]'::jsonb
      end
    ) as block
   where coalesce(block ->> 'type', '') = 'image';
$$;

comment on function public.boh_cloud_count_entry_bytes(jsonb) is
  'content_blocks 中 image 块字节数合计（旧块按 2MB/张兜底）。';

-- 论坛图片已用字节：forum_post_images 中非 rejected 的图片（按 1..10485760 取实值，否则 2MB 兜底）。
create or replace function public.boh_cloud_count_forum_image_bytes(
  p_user_id uuid,
  p_since timestamptz default null
)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(
    case
      when i.bytes between 1 and 10485760 then i.bytes
      else 2097152::bigint
    end
  ), 0)::bigint
    from public.forum_post_images i
   where i.user_id = p_user_id
     and i.moderation_status <> 'rejected'
     and (p_since is null or i.created_at > p_since);
$$;

comment on function public.boh_cloud_count_forum_image_bytes(uuid, timestamptz) is
  '用户论坛图片已用字节（forum_post_images 非 rejected 行；bytes 缺失/0 按 2MB 兜底）。';

-- 档位字节上限（与 boh_cloud_image_limit_for_user 同结构：取用户最大有效订阅档位）。
create or replace function public.boh_cloud_storage_limit_for_user(p_user_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan_limit bigint := 0;
begin
  select coalesce(max(
    case public.boh_tier_alias(plan_code)
      when 'pro' then 1610612736::bigint
      when 'max' then 3221225472::bigint
      when 'ultra' then 6442450944::bigint
      else 0::bigint
    end
  ), 0)
    into v_plan_limit
    from public.user_subscriptions
   where user_id = p_user_id
     and status in ('active', 'trial')
     and expires_at > now();

  return greatest(524288000::bigint, v_plan_limit);
end;
$$;

comment on function public.boh_cloud_storage_limit_for_user(uuid) is
  'Cloud+ 存储配额上限（字节）：free 500MB / pro 1.5GB / max 3GB / ultra 6GB；与前端 cloudStorageLimitBytes 同值。';

-- 共享池已用字节：非 forum Cloud+ 条目 image_bytes + 论坛图片字节（source='forum' 备份条目不重复计）。
create or replace function public.boh_cloud_storage_used_bytes(p_user_id uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select sum(coalesce(e.image_bytes, 0))
      from public.boh_cloud_entries e
     where e.user_id = p_user_id
       and coalesce(e.source, 'manual') <> 'forum'
  ), 0)::bigint
  + public.boh_cloud_count_forum_image_bytes(p_user_id);
$$;

comment on function public.boh_cloud_storage_used_bytes(uuid) is
  'Cloud+ 共享池已用字节：非 forum 条目 image_bytes + 论坛图片字节（source=forum 备份条目不计）。';

revoke all on function public.boh_cloud_image_block_bytes(jsonb) from public, anon, authenticated;
revoke all on function public.boh_cloud_count_entry_bytes(jsonb) from public, anon, authenticated;
revoke all on function public.boh_cloud_count_forum_image_bytes(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.boh_cloud_storage_limit_for_user(uuid) from public, anon, authenticated;
revoke all on function public.boh_cloud_storage_used_bytes(uuid) from public, anon, authenticated;

grant execute on function public.boh_cloud_image_block_bytes(jsonb) to service_role;
grant execute on function public.boh_cloud_count_entry_bytes(jsonb) to service_role;
grant execute on function public.boh_cloud_count_forum_image_bytes(uuid, timestamptz) to service_role;
grant execute on function public.boh_cloud_storage_limit_for_user(uuid) to service_role;
grant execute on function public.boh_cloud_storage_used_bytes(uuid) to service_role;

-- ── 3) 回填存量 image_bytes（旧块按 2MB/张兜底）──────────────────────────────
update public.boh_cloud_entries
   set image_bytes = public.boh_cloud_count_entry_bytes(content_blocks)
 where image_bytes is distinct from public.boh_cloud_count_entry_bytes(content_blocks);

-- ── 4) 重算触发器同时维护 image_count / image_bytes ──────────────────────────
-- 注意：改为 security definer —— 上面两个新 helper 已收回 authenticated 的
-- execute，而直接 INSERT/UPDATE boh_cloud_entries（RLS 允许本人）会以调用者
-- 身份触发本函数；不留 definer 的话新 helper 调不到（42501）。
create or replace function public.boh_cloud_entries_set_image_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.image_count := public.boh_cloud_count_entry_images(new.content_blocks);
  new.image_bytes := public.boh_cloud_count_entry_bytes(new.content_blocks);
  return new;
end;
$$;

drop trigger if exists trg_00_boh_cloud_entries_set_image_count on public.boh_cloud_entries;
create trigger trg_00_boh_cloud_entries_set_image_count
before insert or update of content_blocks on public.boh_cloud_entries
for each row execute function public.boh_cloud_entries_set_image_count();

revoke all on function public.boh_cloud_entries_set_image_count() from public, anon, authenticated;
grant execute on function public.boh_cloud_entries_set_image_count() to service_role;

-- ── 5) get_my_user_space_summary：保留张数字段，追加字节字段 ──────────────────
create or replace function public.get_my_user_space_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_username text := '';
  v_points integer := 0;
  v_posts integer := 0;
  v_followers integer := 0;
  v_following integer := 0;
  v_rank integer := 0;
  v_cloud_images integer := 0;
  v_cloud_limit integer := 150;
  v_cloud_storage_used_bytes bigint := 0;
  v_cloud_storage_limit_bytes bigint := 0;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select coalesce(p.username, ''), coalesce(p.points, 0)
    into v_username, v_points
    from public.profiles p
   where p.id = v_user_id;

  select count(*)::integer into v_posts
    from public.posts p
   where p.author_id = v_user_id
      or (v_username <> '' and p.author_username = v_username);

  select count(*)::integer into v_followers
    from public.user_follows f
   where f.following_id = v_user_id;

  select count(*)::integer into v_following
    from public.user_follows f
   where f.follower_id = v_user_id;

  select count(*)::integer + 1 into v_rank
    from public.profiles p
   where p.points > v_points;

  select coalesce(sum(e.image_count), 0)::integer into v_cloud_images
    from public.boh_cloud_entries e
   where e.user_id = v_user_id;

  v_cloud_limit := public.boh_cloud_image_limit_for_user(v_user_id);
  v_cloud_storage_used_bytes := public.boh_cloud_storage_used_bytes(v_user_id);
  v_cloud_storage_limit_bytes := public.boh_cloud_storage_limit_for_user(v_user_id);

  return jsonb_build_object(
    'posts', v_posts,
    'points', v_points,
    'rank', v_rank,
    'followers', v_followers,
    'following', v_following,
    'cloud_image_used', v_cloud_images,
    'cloud_image_limit', v_cloud_limit,
    'cloud_storage_used_bytes', v_cloud_storage_used_bytes,
    'cloud_storage_limit_bytes', v_cloud_storage_limit_bytes
  );
end;
$$;

revoke all on function public.get_my_user_space_summary() from public;
grant execute on function public.get_my_user_space_summary() to authenticated;
grant execute on function public.get_my_user_space_summary() to service_role;

-- ── 6) create_forum_post_with_images：bytes 透传到 cloud blocks + forum_post_images ──
-- 来源基线：2026102005_forum_image_moderation_source.sql（最新完整定义，签名不变）。
CREATE OR REPLACE FUNCTION public.create_forum_post_with_images(p_title text, p_body text, p_author_username text DEFAULT ''::text, p_images jsonb DEFAULT '[]'::jsonb, p_tag text DEFAULT NULL::text, p_location_name text DEFAULT NULL::text, p_location_lat double precision DEFAULT NULL::double precision, p_location_lng double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_title text := left(trim(coalesce(p_title, '')), 120);
  v_body text := trim(coalesce(p_body, ''));
  v_author_username text := left(trim(coalesce(p_author_username, '')), 80);
  v_tag text := lower(trim(coalesce(p_tag, 'daily')));
  v_images jsonb := coalesce(p_images, '[]'::jsonb);
  v_image jsonb;
  v_image_count integer := 0;
  v_recent_image_count integer := 0;
  v_daily_image_post_count integer := 0;
  v_oldest_recent_image_at timestamptz;
  v_today_start timestamptz := ((timezone('Asia/Shanghai', now())::date)::timestamp at time zone 'Asia/Shanghai');
  v_tomorrow_start timestamptz := (((timezone('Asia/Shanghai', now())::date + 1)::timestamp) at time zone 'Asia/Shanghai');
  v_retry_after_seconds integer := 60;
  v_post_id uuid;
  v_cloud_entry_id uuid;
  v_content text;
  v_first_image_url text := '';
  v_manual_cover_url text := '';
  v_cover_url text := '';
  v_cloud_blocks jsonb := '[]'::jsonb;
  v_cloud_image_blocks jsonb := '[]'::jsonb;
  v_url text;
  v_public_id text;
  v_width_text text;
  v_height_text text;
  v_score_text text;
  v_width integer;
  v_height integer;
  v_format text;
  v_bytes_text text;
  v_bytes bigint;
  v_score numeric;
  v_reason text;
  v_source text;
  v_is_cover boolean;
  v_order integer := 0;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:NOT_AUTHENTICATED:请先登录后再发布';
  end if;

  if v_title = '' then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:EMPTY_TITLE:请填写标题';
  end if;

  -- 带图帖允许正文为空：仅当正文与图片都为空时才拒绝
  if v_body = '' and not (jsonb_typeof(v_images) = 'array' and jsonb_array_length(v_images) > 0) then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:EMPTY_BODY:请填写正文内容或添加图片';
  end if;

  if v_tag not in ('server', 'activity', 'daily', 'question') then
    v_tag := 'daily';
  end if;

  if jsonb_typeof(v_images) <> 'array' then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:INVALID_IMAGES:图片数据格式无效';
  end if;

  v_image_count := jsonb_array_length(v_images);
  if v_image_count > 6 then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:POST_IMAGE_LIMIT:每个帖子最多发布 6 张图片';
  end if;

  if v_image_count > 0 and not public.current_user_is_admin() then
    select count(*)
      into v_daily_image_post_count
      from public.posts p
     where p.author_id = v_user_id
       and coalesce(p.image_count, 0) > 0
       and coalesce(p.status, 'approved') <> 'rejected'
       and p.created_at >= v_today_start
       and p.created_at < v_tomorrow_start;

    if v_daily_image_post_count >= 5 then
      v_retry_after_seconds := greatest(1, ceil(extract(epoch from (v_tomorrow_start - now())))::integer);
      perform public.log_forum_rate_limit_event(v_user_id, 'post', 'DAILY_IMAGE_POST_LIMIT', null);
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_RATE_LIMIT:DAILY_IMAGE_POST_LIMIT:今天带图帖子发布额度已满，每天最多 5 条',
        hint = v_retry_after_seconds::text;
    end if;

    select min(p.created_at)
      into v_oldest_recent_image_at
      from public.posts p
     where p.author_id = v_user_id
       and coalesce(p.image_count, 0) > 0
       and coalesce(p.status, 'approved') <> 'rejected'
       and p.created_at >= now() - interval '3 minutes';

    if v_oldest_recent_image_at is not null then
      v_retry_after_seconds := greatest(1, ceil(extract(epoch from (v_oldest_recent_image_at + interval '3 minutes' - now())))::integer);
      perform public.log_forum_rate_limit_event(v_user_id, 'post', 'IMAGE_POST_COOLDOWN', null);
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_RATE_LIMIT:IMAGE_POST_COOLDOWN:图片帖发布太频繁了，请 3 分钟后再试',
        hint = v_retry_after_seconds::text;
    end if;

    select coalesce(sum(coalesce(p.image_count, 0)), 0), min(p.created_at)
      into v_recent_image_count, v_oldest_recent_image_at
      from public.posts p
     where p.author_id = v_user_id
       and coalesce(p.status, 'approved') <> 'rejected'
       and p.created_at >= now() - interval '10 minutes';

    if v_recent_image_count + v_image_count > 9 then
      v_retry_after_seconds := greatest(1, ceil(extract(epoch from (v_oldest_recent_image_at + interval '10 minutes' - now())))::integer);
      perform public.log_forum_rate_limit_event(v_user_id, 'post', 'IMAGE_10M_LIMIT', null);
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_RATE_LIMIT:IMAGE_10M_LIMIT:短时间内发布图片较多，请稍后再试',
        hint = v_retry_after_seconds::text;
    end if;
  end if;

  v_content := '【' || v_title || '】' || chr(10) || v_body;

  if v_image_count > 0 then
    for v_image in select value from jsonb_array_elements(v_images)
    loop
      if jsonb_typeof(v_image) <> 'object' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_IMAGE:图片数据无效';
      end if;

      v_url := trim(coalesce(v_image ->> 'url', ''));
      v_public_id := trim(coalesce(v_image ->> 'publicId', v_image ->> 'public_id', ''));
      v_width_text := trim(coalesce(v_image ->> 'width', ''));
      v_height_text := trim(coalesce(v_image ->> 'height', ''));
      v_score_text := trim(coalesce(v_image ->> 'moderationScore', ''));
      v_format := left(lower(trim(coalesce(v_image ->> 'format', ''))), 16);
      v_reason := left(trim(coalesce(v_image ->> 'moderationReason', '')), 160);
      v_is_cover := lower(trim(coalesce(v_image ->> 'isCover', v_image ->> 'is_cover', 'false'))) in ('true', '1', 'yes');

      if trim(coalesce(v_image ->> 'moderationStatus', '')) <> 'approved' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:IMAGE_NOT_APPROVED:图片未通过发布前安全检测';
      end if;

      if char_length(v_url) > 2048
         or v_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
         or v_url !~* '[.](png|jpe?g|webp)([?#].*)?$' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_IMAGE_URL:图片来源异常，已阻止发布';
      end if;

      if v_public_id = ''
         or char_length(v_public_id) > 255
         or v_public_id like '/%'
         or v_public_id like '%..%'
         or position(chr(92) in v_public_id) > 0 then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_PUBLIC_ID:图片资源标识异常，已阻止发布';
      end if;

      if v_width_text !~ '^[0-9]+$' or v_height_text !~ '^[0-9]+$' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_DIMENSIONS:图片尺寸异常，请换一张图片';
      end if;

      v_width := v_width_text::integer;
      v_height := v_height_text::integer;

      if v_width <= 0
         or v_height <= 0
         or v_width > 8192
         or v_height > 8192
         or (v_width::bigint * v_height::bigint) > 25000000 then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_DIMENSIONS:图片尺寸异常，请换一张图片';
      end if;

      v_bytes_text := trim(coalesce(v_image ->> 'bytes', ''));
      v_bytes := case
        when v_bytes_text = '' then 0
        when v_bytes_text !~ '^[0-9]+$' then null
        when length(ltrim(v_bytes_text, '0')) > 8 then null
        when coalesce(nullif(ltrim(v_bytes_text, '0'), '')::bigint, 0) > 10485760 then null
        else v_bytes_text::bigint
      end;
      if v_bytes is null then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_BYTES:图片大小数据无效';
      end if;
      if v_score_text <> '' and v_score_text !~ '^[0-9]+([.][0-9]+)?$' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_IMAGE:图片数据无效';
      end if;
      v_score := nullif(v_score_text, '')::numeric;

      if v_first_image_url = '' then
        v_first_image_url := v_url;
      end if;

      if v_is_cover and v_manual_cover_url = '' then
        v_manual_cover_url := v_url;
      end if;

      v_cloud_image_blocks := v_cloud_image_blocks || jsonb_build_array(jsonb_build_object(
        'type', 'image',
        'url', v_url,
        'publicId', v_public_id,
        'width', v_width,
        'height', v_height,
        'alt', '论坛图片',
        'bytes', v_bytes
      ));
    end loop;
  end if;

  v_cover_url := coalesce(nullif(v_manual_cover_url, ''), v_first_image_url);

  insert into public.posts (
    content,
    title,
    body,
    tag,
    author_id,
    author_username,
    status,
    image_count,
    cover_image_url,
    location_name,
    location_lat,
    location_lng
  )
  values (
    v_content,
    v_title,
    v_body,
    v_tag,
    v_user_id,
    v_author_username,
    'approved',
    v_image_count,
    v_cover_url,
    trim(coalesce(p_location_name, '')),
    case when p_location_lat is not null and p_location_lat between -90 and 90 then p_location_lat else null end,
    case when p_location_lng is not null and p_location_lng between -180 and 180 then p_location_lng else null end
  )
  returning id into v_post_id;

  if v_image_count > 0 then
    v_cloud_blocks := jsonb_build_array(jsonb_build_object(
      'type', 'text',
      'text', v_content
    )) || v_cloud_image_blocks;

    insert into public.boh_cloud_entries (
      user_id,
      entry_date,
      title,
      entry_type,
      visibility,
      content_text,
      content_blocks,
      cover_image_url,
      mood,
      source
    )
    values (
      v_user_id,
      timezone('Asia/Shanghai', now())::date,
      left('论坛：' || v_title, 120),
      case when v_body = '' then 'image' else 'mixed' end,
      'private',
      v_content,
      v_cloud_blocks,
      v_cover_url,
      '',
      'forum'
    )
    returning id into v_cloud_entry_id;

    update public.posts
       set forum_cloud_entry_id = v_cloud_entry_id
     where id = v_post_id;

    v_order := 0;
    for v_image in select value from jsonb_array_elements(v_images)
    loop
      v_url := trim(coalesce(v_image ->> 'url', ''));
      v_public_id := trim(coalesce(v_image ->> 'publicId', v_image ->> 'public_id', ''));
      v_width := trim(coalesce(v_image ->> 'width', ''))::integer;
      v_height := trim(coalesce(v_image ->> 'height', ''))::integer;
      v_format := left(lower(trim(coalesce(v_image ->> 'format', ''))), 16);
      v_score := nullif(trim(coalesce(v_image ->> 'moderationScore', '')), '')::numeric;
      v_reason := left(trim(coalesce(v_image ->> 'moderationReason', '')), 160);
      v_bytes_text := trim(coalesce(v_image ->> 'bytes', ''));
      v_bytes := case
        when v_bytes_text = '' then 0
        when v_bytes_text !~ '^[0-9]+$' then null
        when length(ltrim(v_bytes_text, '0')) > 8 then null
        when coalesce(nullif(ltrim(v_bytes_text, '0'), '')::bigint, 0) > 10485760 then null
        else v_bytes_text::bigint
      end;
      if v_bytes is null then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_BYTES:图片大小数据无效';
      end if;
      -- 审核来源：接受客户端裁决来源，白名单外一律回落 client_nsfwjs（安全默认）。
      -- 为什么要载入：云端（gemini）与本地兜底（local_fallback*）必须可区分，
      -- 否则「云端成功率」在 SQL 层无从统计（2026-10-20 实测 128 行只有一个值）。
      v_source := lower(btrim(coalesce(v_image ->> 'moderationSource', v_image ->> 'moderation_source', '')));
      if v_source not in ('gemini','local_fallback','local_fallback_borderline','local_fallback_error','client_nsfwjs','manual','none') then
        v_source := 'client_nsfwjs';
      end if;

      insert into public.forum_post_images (
        post_id,
        user_id,
        cloud_entry_id,
        url,
        public_id,
        width,
        height,
        format,
        moderation_status,
        moderation_source,
        moderation_score,
        moderation_reason,
        sort_order,
        bytes
      )
      values (
        v_post_id,
        v_user_id,
        v_cloud_entry_id,
        v_url,
        v_public_id,
        v_width,
        v_height,
        v_format,
        'approved',
        v_source,
        v_score,
        v_reason,
        v_order,
        v_bytes
      );

      if to_regclass('public.cloudinary_pending_uploads') is not null then
        update public.cloudinary_pending_uploads
           set claimed_at = coalesce(claimed_at, now()),
               updated_at = now()
         where user_id = v_user_id
           and public_id = v_public_id
           and deleted_at is null;
      end if;

      v_order := v_order + 1;
    end loop;
  end if;

  return (
    select to_jsonb(result_row)
      from (
        select
          p.*,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', i.id,
              'url', i.url,
              'publicId', i.public_id,
              'width', i.width,
              'height', i.height,
              'format', i.format,
              'sortOrder', i.sort_order,
              'isCover', i.url = p.cover_image_url
            ) order by i.sort_order, i.created_at)
              from public.forum_post_images i
             where i.post_id = p.id
               and i.moderation_status = 'approved'
          ), '[]'::jsonb) as images
        from public.posts p
        where p.id = v_post_id
      ) result_row
  );
end;
$function$;

revoke all on function public.create_forum_post_with_images(text, text, text, jsonb, text, text, double precision, double precision) from public;
grant execute on function public.create_forum_post_with_images(text, text, text, jsonb, text, text, double precision, double precision) to authenticated;
grant execute on function public.create_forum_post_with_images(text, text, text, jsonb, text, text, double precision, double precision) to service_role;

-- ── 7) update_forum_post_images：新图分支 bytes 透传（保留旧图不动，保留旧 bytes）──
-- 来源基线：2026102005_forum_image_moderation_source.sql（最新完整定义，签名不变）。
CREATE OR REPLACE FUNCTION public.update_forum_post_images(p_post_id uuid, p_images jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_post public.posts%rowtype;
  v_is_admin boolean;
  v_item jsonb;
  v_kept_ids uuid[] := '{}'::uuid[];
  v_url text;
  v_public_id text;
  v_width integer;
  v_height integer;
  v_format text;
  v_bytes_text text;
  v_bytes bigint;
  v_new_image_bytes bigint := 0;
  v_base_used_bytes bigint := 0;
  v_storage_limit bigint := 0;
  v_score numeric;
  v_reason text;
  v_source text;
  v_order integer := 0;
  v_image_count integer := 0;
  v_cover_url text := '';
  v_kept_id uuid;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'NOT_AUTHENTICATED:登录状态已失效，请重新登录后再编辑';
  end if;

  select * into v_post from public.posts where id = p_post_id;
  if v_post.id is null then
    raise exception using
      errcode = 'P0001',
      message = 'POST_NOT_FOUND:帖子不存在或已被删除';
  end if;

  select public.current_user_is_admin() into v_is_admin;
  if v_post.author_id <> v_user_id and not coalesce(v_is_admin, false) then
    raise exception using
      errcode = 'P0001',
      message = 'FORBIDDEN:没有权限编辑此帖子的图片';
  end if;

  if jsonb_typeof(coalesce(p_images, '[]'::jsonb)) <> 'array' then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:INVALID_PAYLOAD:图片数据无效';
  end if;

  if (select jsonb_array_length(coalesce(p_images, '[]'::jsonb))) > 6 then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_IMAGE:IMAGE_LIMIT:每个帖子最多发布 6 张图片';
  end if;

  -- 1) 收集保留的旧图 id
  for v_item in select value from jsonb_array_elements(coalesce(p_images, '[]'::jsonb)) loop
    continue when jsonb_typeof(v_item) <> 'object';
    if v_item ? 'id' and jsonb_typeof(v_item -> 'id') = 'string' then
      begin
        v_kept_id := (v_item ->> 'id')::uuid;
        v_kept_ids := v_kept_ids || v_kept_id;
      exception when others then
        null; -- 忽略非法 id，避免伪造 id 干扰
      end;
    end if;
  end loop;

  -- 2) 删除被移除的旧图记录
  delete from public.forum_post_images
   where post_id = p_post_id
     and not (id = any(v_kept_ids));

  -- 共享池已用字节（删除旧图后快照；新图字节在循环里累加，避免把新行重复计入）
  v_base_used_bytes := public.boh_cloud_storage_used_bytes(v_user_id);
  v_storage_limit := public.boh_cloud_storage_limit_for_user(v_user_id);

  -- 3) 逐条处理：保留图更新顺序；新图校验后插入
  for v_item in select value from jsonb_array_elements(coalesce(p_images, '[]'::jsonb)) loop
    continue when jsonb_typeof(v_item) <> 'object';

    if v_item ? 'id' and jsonb_typeof(v_item -> 'id') = 'string' then
      -- 保留的旧图：仅重排 sort_order
      update public.forum_post_images
         set sort_order = v_order
       where id = ((v_item ->> 'id')::uuid)
         and post_id = p_post_id;
      if found then
        if v_order = 0 then
          select url into v_cover_url
            from public.forum_post_images
           where id = ((v_item ->> 'id')::uuid)
             and post_id = p_post_id;
        end if;
        v_image_count := v_image_count + 1;
      end if;
    else
      -- 新图：与 create_forum_post_with_images 一致的安全校验
      v_url := trim(coalesce(v_item ->> 'url', ''));
      v_public_id := trim(coalesce(v_item ->> 'publicId', v_item ->> 'public_id', ''));
      v_format := left(lower(trim(coalesce(v_item ->> 'format', ''))), 16);
      v_score := nullif(trim(coalesce(v_item ->> 'moderationScore', v_item ->> 'moderation_score', '')), '')::numeric;
      v_reason := left(trim(coalesce(v_item ->> 'moderationReason', v_item ->> 'moderation_reason', '')), 160);
      v_bytes_text := trim(coalesce(v_item ->> 'bytes', ''));
      v_bytes := case
        when v_bytes_text = '' then 0
        when v_bytes_text !~ '^[0-9]+$' then null
        when length(ltrim(v_bytes_text, '0')) > 8 then null
        when coalesce(nullif(ltrim(v_bytes_text, '0'), '')::bigint, 0) > 10485760 then null
        else v_bytes_text::bigint
      end;
      if v_bytes is null then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_BYTES:图片大小数据无效';
      end if;
      v_new_image_bytes := v_new_image_bytes
        + case when v_bytes between 1 and 10485760 then v_bytes else 2097152::bigint end;
      -- 与 create_forum_post_with_images 同口径：接受客户端来源，白名单外回落安全默认。
      v_source := lower(btrim(coalesce(v_item ->> 'moderationSource', v_item ->> 'moderation_source', '')));
      if v_source not in ('gemini','local_fallback','local_fallback_borderline','local_fallback_error','client_nsfwjs','manual','none') then
        v_source := 'client_nsfwjs';
      end if;

      if char_length(v_url) > 2048
         or v_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
         or v_url !~* '[.](png|jpe?g|webp)([?#].*)?$' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_IMAGE_URL:图片来源异常，已阻止保存';
      end if;

      if v_public_id = ''
         or char_length(v_public_id) > 255
         or v_public_id like '/%'
         or v_public_id like '%..%'
         or position(chr(92) in v_public_id) > 0 then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_PUBLIC_ID:图片资源标识异常，已阻止保存';
      end if;

      if trim(coalesce(v_item ->> 'width', '')) !~ '^[0-9]+$'
         or trim(coalesce(v_item ->> 'height', '')) !~ '^[0-9]+$' then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_DIMENSIONS:图片尺寸异常，请换一张图片';
      end if;

      v_width := trim(coalesce(v_item ->> 'width', ''))::integer;
      v_height := trim(coalesce(v_item ->> 'height', ''))::integer;

      if v_width <= 0 or v_height <= 0
         or v_width > 8192 or v_height > 8192
         or (v_width::bigint * v_height::bigint) > 25000000 then
        raise exception using
          errcode = 'P0001',
          message = 'FORUM_IMAGE:INVALID_DIMENSIONS:图片尺寸异常，请换一张图片';
      end if;

      insert into public.forum_post_images (
        post_id,
        user_id,
        url,
        public_id,
        width,
        height,
        format,
        moderation_status,
        moderation_source,
        moderation_score,
        moderation_reason,
        sort_order,
        bytes
      )
      values (
        p_post_id,
        v_user_id,
        v_url,
        v_public_id,
        v_width,
        v_height,
        v_format,
        'approved',
        v_source,
        v_score,
        v_reason,
        v_order,
        v_bytes
      );

      if v_order = 0 then
        v_cover_url := v_url;
      end if;
      v_image_count := v_image_count + 1;
    end if;

    v_order := v_order + 1;
  end loop;

  if v_base_used_bytes + v_new_image_bytes > v_storage_limit then
    raise exception using
      errcode = 'P0001',
      message = 'CLOUD_IMAGE_LIMIT_EXCEEDED';
  end if;

  -- 4) 同步帖子的封面与图片数
  update public.posts
     set image_count = v_image_count,
         cover_image_url = nullif(v_cover_url, '')
   where id = p_post_id;

  return jsonb_build_object(
    'ok', true,
    'postId', p_post_id,
    'imageCount', v_image_count
  );
end;
$function$;

revoke all on function public.update_forum_post_images(uuid, jsonb) from public;
grant execute on function public.update_forum_post_images(uuid, jsonb) to authenticated;
grant execute on function public.update_forum_post_images(uuid, jsonb) to service_role;

-- ── 8) create_album_post_with_images：bytes 透传到 forum_post_images ──────────
-- 来源基线：2026112004_album_post_no_book.sql（最新完整定义；该版本不写 cloud 备份条目，
-- 仅写 forum_post_images（cloud_entry_id 为 null），故该 insert 带 bytes，并补共享池字节上限校验）。
create or replace function public.create_album_post_with_images(
  p_title text,
  p_body text,
  p_author_username text default '',
  p_images jsonb default '[]'::jsonb,
  p_tag text default null,
  p_location_name text default null,
  p_location_lat double precision default null,
  p_location_lng double precision default null,
  p_album_entries jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := left(trim(coalesce(p_title, '')), 120);
  v_body text := trim(coalesce(p_body, ''));
  v_author_username text := left(trim(coalesce(p_author_username, '')), 80);
  v_tag text := lower(trim(coalesce(p_tag, 'daily')));
  v_images jsonb := coalesce(p_images, '[]'::jsonb);
  v_entries_in jsonb := coalesce(p_album_entries, '[]'::jsonb);
  v_entries jsonb := '[]'::jsonb;
  v_image jsonb;
  v_image_count integer := 0;
  v_entry_count integer := 0;
  v_filled_entry_count integer := 0;
  v_recent_image_count integer := 0;
  v_oldest_recent_image_at timestamptz;
  v_retry_after_seconds integer := 60;
  v_post_id uuid;
  v_content text;
  v_cover_url text := '';
  v_url text;
  v_public_id text;
  v_width_text text;
  v_height_text text;
  v_score_text text;
  v_width integer;
  v_height integer;
  v_format text;
  v_bytes_text text;
  v_bytes bigint;
  v_new_image_bytes bigint := 0;
  v_base_used_bytes bigint := 0;
  v_storage_limit bigint := 0;
  v_score numeric;
  v_reason text;
  v_source text;
  v_is_cover boolean;
  v_order integer := 0;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:NOT_AUTHENTICATED:请先登录后再发布';
  end if;

  -- 2026-11-16 影集降级为发帖格式（图文）后不再有「本」：标题就是这一篇的标题，
  -- 由客户端必填（发帖器先拦空标题）；这里与 create_forum_post_with_images 同口径兜底。
  if v_title = '' then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:EMPTY_TITLE:请填写标题';
  end if;

  if v_tag not in ('server', 'activity', 'daily', 'question') then
    v_tag := 'daily';
  end if;

  if jsonb_typeof(v_images) <> 'array' then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:INVALID_IMAGES:图片数据格式无效';
  end if;

  v_image_count := jsonb_array_length(v_images);
  if v_image_count < 1 then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:NO_IMAGE:影集至少需要一张照片';
  end if;

  if v_image_count > 10 then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:POST_IMAGE_LIMIT:一本影集最多 10 张照片';
  end if;

  -- 篇与图必须一一对齐：前端删图时会同步压缩 entries，数量不一致说明客户端状态坏了，
  -- 静默截断会造成「图和字错位」，比报错更难查。
  if jsonb_typeof(v_entries_in) <> 'array' then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:INVALID_ENTRIES:影集内容格式无效';
  end if;

  v_entry_count := jsonb_array_length(v_entries_in);

  -- 允许「只传图 + 一句配文」的轻量发布：entries 为空时按图片数量生成占位篇，
  -- 保证 image_index 与 sort_order 始终对齐（阅读层按 index 取图注）。
  if v_entry_count = 0 then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'image_index', (t.ord - 1)::integer,
          'title', '',
          'date', '',
          'place', '',
          'body', ''
        )
        order by t.ord
      ),
      '[]'::jsonb
    )
    into v_entries
    from jsonb_array_elements(v_images) with ordinality as t(value, ord);
  elsif v_entry_count <> v_image_count then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_ALBUM:ENTRY_MISMATCH:照片与文字数量不一致，请重新编辑后再发';
  end if;

  -- 只在客户端真的传了 entries 时才归一化（否则会把上一步生成的占位篇冲成空数组）
  if v_entry_count > 0 then
    select
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'image_index', (t.ord - 1)::integer,
            'title', left(btrim(coalesce(t.value ->> 'title', '')), 16),
            'date', left(btrim(coalesce(t.value ->> 'date', '')), 12),
            'place', left(btrim(coalesce(t.value ->> 'place', '')), 16),
            'body', left(btrim(coalesce(t.value ->> 'body', '')), 2000)
          )
          order by t.ord
        ),
        '[]'::jsonb
      ),
      count(*) filter (
        where btrim(coalesce(t.value ->> 'title', '')) <> ''
           or btrim(coalesce(t.value ->> 'body', '')) <> ''
      )
    into v_entries, v_filled_entry_count
    from jsonb_array_elements(v_entries_in) with ordinality as t(value, ord)
    where jsonb_typeof(t.value) = 'object';
  end if;

  -- 配文可空（「每次发布可以写配文」= 允许只传图），图片是硬要求（上面已校验 ≥1 张）。

  -- 限额（管理员不受限，与普通图帖口径一致）
  -- 每日发图额度由 posts 上的 guard_forum_daily_image_quota 触发器统一执行
  -- （普通帖 + 影集共用一个池）。
  if not public.current_user_is_admin() then

    -- 与普通带图内容共享 3 分钟冷却（防「连点发布」把队列打爆）
    select min(p.created_at)
      into v_oldest_recent_image_at
      from public.posts p
     where p.author_id = v_user_id
       and coalesce(p.image_count, 0) > 0
       and coalesce(p.status, 'approved') <> 'rejected'
       and p.created_at >= now() - interval '3 minutes';

    if v_oldest_recent_image_at is not null then
      v_retry_after_seconds := greatest(1, ceil(extract(epoch from (v_oldest_recent_image_at + interval '3 minutes' - now())))::integer);
      perform public.log_forum_rate_limit_event(v_user_id, 'post', 'IMAGE_POST_COOLDOWN', null);
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_RATE_LIMIT:IMAGE_POST_COOLDOWN:图片帖发布太频繁了，请 3 分钟后再试',
        hint = v_retry_after_seconds::text;
    end if;

    -- 单帖 10 张 > 普通帖 10 分钟窗口的 9 张，所以单给图文帖一条更宽的窗口
    select coalesce(sum(coalesce(p.image_count, 0)), 0), min(p.created_at)
      into v_recent_image_count, v_oldest_recent_image_at
      from public.posts p
     where p.author_id = v_user_id
       and coalesce(p.status, 'approved') <> 'rejected'
       and p.created_at >= now() - interval '10 minutes';

    if v_recent_image_count + v_image_count > 20 then
      v_retry_after_seconds := greatest(1, ceil(extract(epoch from (v_oldest_recent_image_at + interval '10 minutes' - now())))::integer);
      perform public.log_forum_rate_limit_event(v_user_id, 'post', 'ALBUM_10M_LIMIT', null);
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_RATE_LIMIT:ALBUM_10M_LIMIT:短时间内发布图片较多，请稍后再试',
        hint = v_retry_after_seconds::text;
    end if;
  end if;

  v_content := '【' || v_title || '】' || chr(10) || v_body;

  -- 图片校验（与 create_forum_post_with_images 同口径：来源域名、审核状态、尺寸）
  for v_image in select value from jsonb_array_elements(v_images)
  loop
    if jsonb_typeof(v_image) <> 'object' then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_ALBUM:INVALID_IMAGE:图片数据无效';
    end if;

    if trim(coalesce(v_image ->> 'moderationStatus', '')) <> 'approved' then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_ALBUM:IMAGE_NOT_APPROVED:图片未通过发布前安全检测';
    end if;

    v_url := trim(coalesce(v_image ->> 'url', ''));
    if char_length(v_url) > 2048
       or v_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
       or v_url !~* '[.](png|jpe?g|webp)([?#].*)?$' then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_ALBUM:INVALID_IMAGE_URL:图片来源异常，已阻止发布';
    end if;

    v_public_id := trim(coalesce(v_image ->> 'publicId', v_image ->> 'public_id', ''));
    if char_length(v_public_id) > 255 or position(chr(92) in v_public_id) > 0 then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_ALBUM:INVALID_PUBLIC_ID:图片标识异常，已阻止发布';
    end if;

    v_width_text := trim(coalesce(v_image ->> 'width', ''));
    v_height_text := trim(coalesce(v_image ->> 'height', ''));
    if v_width_text !~ '^[0-9]+$' or v_height_text !~ '^[0-9]+$' then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_ALBUM:INVALID_IMAGE_SIZE:图片尺寸无效';
    end if;

    v_bytes_text := trim(coalesce(v_image ->> 'bytes', ''));
    v_bytes := case
      when v_bytes_text = '' then 0
      when v_bytes_text !~ '^[0-9]+$' then null
      when length(ltrim(v_bytes_text, '0')) > 8 then null
      when coalesce(nullif(ltrim(v_bytes_text, '0'), '')::bigint, 0) > 10485760 then null
      else v_bytes_text::bigint
    end;
    if v_bytes is null then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_IMAGE:INVALID_BYTES:图片大小数据无效';
    end if;
    v_new_image_bytes := v_new_image_bytes
      + case when v_bytes between 1 and 10485760 then v_bytes else 2097152::bigint end;

    if trim(coalesce(v_image ->> 'isCover', v_image ->> 'is_cover', 'false')) in ('true', 't', '1') then
      v_cover_url := v_url;
    end if;

    if v_order = 0 and v_cover_url = '' then
      v_cover_url := v_url;
    end if;

    v_order := v_order + 1;
  end loop;

  -- 影集帖不写 boh_cloud_entries 备份条目 ⇒ 不会触发 guard；共享池字节上限在这里校验。
  v_base_used_bytes := public.boh_cloud_storage_used_bytes(v_user_id);
  v_storage_limit := public.boh_cloud_storage_limit_for_user(v_user_id);
  if v_base_used_bytes + v_new_image_bytes > v_storage_limit then
    raise exception using
      errcode = 'P0001',
      message = 'CLOUD_IMAGE_LIMIT_EXCEEDED';
  end if;

  insert into public.posts (
    content,
    title,
    body,
    tag,
    author_id,
    author_username,
    status,
    image_count,
    cover_image_url,
    location_name,
    location_lat,
    location_lng,
    album_entries
  )
  values (
    v_content,
    v_title,
    v_body,
    v_tag,
    v_user_id,
    v_author_username,
    'approved',
    v_image_count,
    v_cover_url,
    trim(coalesce(p_location_name, '')),
    case when p_location_lat is not null and p_location_lat between -90 and 90 then p_location_lat else null end,
    case when p_location_lng is not null and p_location_lng between -180 and 180 then p_location_lng else null end,
    v_entries
  )
  returning id into v_post_id;

  v_order := 0;
  for v_image in select value from jsonb_array_elements(v_images)
  loop
    v_url := trim(coalesce(v_image ->> 'url', ''));
    v_public_id := trim(coalesce(v_image ->> 'publicId', v_image ->> 'public_id', ''));
    v_width := trim(coalesce(v_image ->> 'width', '0'))::integer;
    v_height := trim(coalesce(v_image ->> 'height', '0'))::integer;
    v_format := left(lower(trim(coalesce(v_image ->> 'format', ''))), 16);
    v_score_text := trim(coalesce(v_image ->> 'moderationScore', ''));
    v_score := nullif(v_score_text, '')::numeric;
    v_reason := left(trim(coalesce(v_image ->> 'moderationReason', '')), 160);
    v_bytes_text := trim(coalesce(v_image ->> 'bytes', ''));
    v_bytes := case
      when v_bytes_text = '' then 0
      when v_bytes_text !~ '^[0-9]+$' then null
      when length(ltrim(v_bytes_text, '0')) > 8 then null
      when coalesce(nullif(ltrim(v_bytes_text, '0'), '')::bigint, 0) > 10485760 then null
      else v_bytes_text::bigint
    end;
    if v_bytes is null then
      raise exception using
        errcode = 'P0001',
        message = 'FORUM_IMAGE:INVALID_BYTES:图片大小数据无效';
    end if;
    v_source := lower(btrim(coalesce(v_image ->> 'moderationSource', v_image ->> 'moderation_source', '')));
    if v_source not in ('gemini', 'local_fallback', 'local_fallback_borderline', 'local_fallback_error', 'client_nsfwjs', 'manual', 'none') then
      v_source := 'client_nsfwjs';
    end if;

    insert into public.forum_post_images (
      post_id,
      user_id,
      cloud_entry_id,
      url,
      public_id,
      width,
      height,
      format,
      moderation_status,
      moderation_source,
      moderation_score,
      moderation_reason,
      sort_order,
      bytes
    )
    values (
      v_post_id,
      v_user_id,
      null,
      v_url,
      v_public_id,
      v_width,
      v_height,
      v_format,
      'approved',
      v_source,
      v_score,
      v_reason,
      v_order,
      v_bytes
    );

    if to_regclass('public.cloudinary_pending_uploads') is not null then
      update public.cloudinary_pending_uploads
         set claimed_at = coalesce(claimed_at, now()),
             updated_at = now()
       where user_id = v_user_id
         and public_id = v_public_id
         and deleted_at is null;
    end if;

    v_order := v_order + 1;
  end loop;

  select to_jsonb(p) into v_result from public.posts p where p.id = v_post_id;
  return v_result;
end;
$$;

revoke all on function public.create_album_post_with_images(text, text, text, jsonb, text, text, double precision, double precision, jsonb) from public;
grant execute on function public.create_album_post_with_images(text, text, text, jsonb, text, text, double precision, double precision, jsonb) to authenticated;
grant execute on function public.create_album_post_with_images(text, text, text, jsonb, text, text, double precision, double precision, jsonb) to service_role;

-- ── 9) restore_cloud_image_trash：恢复 forum_post_images 时带上 trash block 的 bytes ──
-- 来源基线：2026110413_cloud_image_trash.sql（最新定义；cloud content_blocks 原样写回，
-- bytes 自动保留）。
create or replace function public.restore_cloud_image_trash(p_trash_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_ids uuid[] := '{}'::uuid[];
  v_total integer := 0;
  v_restored integer := 0;
  v_entry_id uuid;
  v_entry public.boh_cloud_entries%rowtype;
  v_blocks jsonb := '[]'::jsonb;
  v_added integer := 0;
  v_images integer := 0;
  v_post_images integer := 0;
  v_next_order integer := 0;
  v_snapshot jsonb := '{}'::jsonb;
  v_snapshot_post_id uuid;
  v_restore_source text := 'migrated';
  v_restore_post_id uuid;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'NOT_AUTHENTICATED:登录状态已失效，请重新登录后再试';
  end if;

  select coalesce(array_agg(distinct value), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_trash_ids, '{}'::uuid[])) as value;

  select count(*)
    into v_total
    from public.boh_cloud_image_trash
   where id = any(v_ids)
     and user_id = v_user_id
     and state = 'pending';

  if v_total = 0 or v_total < coalesce(array_length(v_ids, 1), 0) then
    raise exception using
      errcode = 'P0001',
      message = 'TRASH_NOT_FOUND:回收站里没有这些图片，或已被恢复/清理';
  end if;

  if exists (
    select 1
      from public.boh_cloud_image_trash
     where id = any(v_ids)
       and purge_after <= now()
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'TRASH_EXPIRED:超过 30 天保留期，图片已被清理';
  end if;

  for v_entry_id in
    select distinct entry_id
      from public.boh_cloud_image_trash
     where id = any(v_ids)
       and user_id = v_user_id
       and state = 'pending'
  loop
    select * into v_entry
      from public.boh_cloud_entries
     where id = v_entry_id
     for update;

    select coalesce(jsonb_agg(block order by block_index), '[]'::jsonb), count(*)
      into v_blocks, v_added
      from public.boh_cloud_image_trash
     where id = any(v_ids)
       and entry_id = v_entry_id
       and user_id = v_user_id
       and state = 'pending';

    if v_entry.id is null then
      -- 条目随「删光」一起消失了（纯图片帖删光 / 纯图片手记删光）⇒ 按快照重建。
      -- 帖子若还在（且是本人的），重建后继续挂回原帖；帖子没了就降级成 migrated，
      -- 不能保留 source='forum' + 空 source_post_id —— 那会被「整条删除」守卫误锁。
      select coalesce(entry_snapshot, '{}'::jsonb), source_post_id
        into v_snapshot, v_snapshot_post_id
        from public.boh_cloud_image_trash
       where id = any(v_ids)
         and entry_id = v_entry_id
         and user_id = v_user_id
       order by block_index
       limit 1;

      if coalesce(v_snapshot, '{}'::jsonb) = '{}'::jsonb then
        raise exception using
          errcode = 'P0001',
          message = 'ENTRY_NOT_FOUND:原内容已被删除，且没有可用的恢复快照';
      end if;

      v_restore_post_id := null;
      v_restore_source := 'migrated';
      if coalesce(v_snapshot ->> 'source', '') = 'forum'
         and v_snapshot_post_id is not null
         and exists (
           select 1
             from public.posts
            where id = v_snapshot_post_id
              and author_id = v_user_id
         ) then
        v_restore_source := 'forum';
        v_restore_post_id := v_snapshot_post_id;
      end if;

      begin
        insert into public.boh_cloud_entries (
          user_id, entry_date, title, entry_type, visibility, content_text,
          content_blocks, cover_image_url, mood, source, source_post_id
        ) values (
          v_user_id,
          coalesce((v_snapshot ->> 'entryDate')::date, timezone('Asia/Shanghai', now())::date),
          left(coalesce(v_snapshot ->> 'title', ''), 120),
          'image',
          'private',
          coalesce(v_snapshot ->> 'contentText', ''),
          v_blocks,
          coalesce(v_blocks -> 0 ->> 'url', ''),
          coalesce(v_snapshot ->> 'mood', ''),
          v_restore_source,
          v_restore_post_id
        )
        returning * into v_entry;
      exception
        when others then
          if sqlerrm ilike '%CLOUD_IMAGE_LIMIT_EXCEEDED%' then
            raise exception using
              errcode = 'P0001',
              message = 'QUOTA_EXCEEDED:Cloud+ 图片额度不足，请先清理其他图片再恢复';
          end if;
          raise;
      end;

      update public.boh_cloud_image_trash
         set entry_id = v_entry.id
       where id = any(v_ids)
         and entry_id = v_entry_id
         and user_id = v_user_id
         and state = 'pending';
    else
      select count(*)
        into v_images
        from jsonb_array_elements(coalesce(v_entry.content_blocks, '[]'::jsonb)) b
       where b ->> 'type' = 'image';

      if v_images + v_added > 9 then
        raise exception using
          errcode = 'P0001',
          message = 'ENTRY_IMAGE_LIMIT:这条内容最多 9 张图片，请先删掉一些再恢复';
      end if;

      begin
        update public.boh_cloud_entries
           set content_blocks = coalesce(v_entry.content_blocks, '[]'::jsonb) || v_blocks,
               cover_image_url = case
                 when coalesce(v_entry.cover_image_url, '') = ''
                   then coalesce(v_blocks -> 0 ->> 'url', '')
                 else v_entry.cover_image_url
               end,
               updated_at = now()
         where id = v_entry.id;
      exception
        when others then
          if sqlerrm ilike '%CLOUD_IMAGE_LIMIT_EXCEEDED%' then
            raise exception using
              errcode = 'P0001',
              message = 'QUOTA_EXCEEDED:Cloud+ 图片额度不足，请先清理其他图片再恢复';
          end if;
          raise;
      end;
    end if;

    -- 原帖仍在 → 图片追加回帖子末尾（不还原原始位次：帖子编辑本身也不保留中间插入位次）
    if v_entry.source_post_id is not null
       and exists (select 1 from public.posts where id = v_entry.source_post_id) then
      -- 与删除侧同一条归属校验：source_post_id 是客户端可写的，不校验就能把图塞进别人的帖子。
      if not exists (
        select 1
          from public.posts
         where id = v_entry.source_post_id
           and author_id = v_user_id
      ) then
        raise exception using
          errcode = 'P0001',
          message = 'FORBIDDEN:没有权限把这张图片恢复到论坛原帖';
      end if;

      select count(*)
        into v_post_images
        from public.forum_post_images
       where post_id = v_entry.source_post_id
         and moderation_status = 'approved';

      if v_post_images + v_added > 6 then
        raise exception using
          errcode = 'P0001',
          message = 'POST_IMAGE_LIMIT:原帖已有 6 张图片，无法恢复更多';
      end if;

      select coalesce(max(sort_order), -1) + 1
        into v_next_order
        from public.forum_post_images
       where post_id = v_entry.source_post_id;

      insert into public.forum_post_images (
        post_id, user_id, cloud_entry_id, url, public_id, width, height,
        format, moderation_status, moderation_source, moderation_score,
        moderation_reason, sort_order, bytes
      )
      select
        v_entry.source_post_id,
        v_user_id,
        v_entry.id,
        coalesce(t.block ->> 'url', ''),
        coalesce(t.block ->> 'publicId', t.block ->> 'public_id', ''),
        greatest(coalesce(nullif(t.block ->> 'width', '')::integer, 1), 1),
        greatest(coalesce(nullif(t.block ->> 'height', '')::integer, 1), 1),
        '',
        'approved',
        'manual',
        null,
        '',
        v_next_order + row_number() over (order by t.block_index),
        case
          when coalesce(t.block ->> 'bytes', '') ~ '^[0-9]+$'
           and length(ltrim(t.block ->> 'bytes', '0')) <= 8
          then case
                 when coalesce(nullif(ltrim(t.block ->> 'bytes', '0'), '')::bigint, 0) between 1 and 10485760
                   then coalesce(nullif(ltrim(t.block ->> 'bytes', '0'), '')::bigint, 0)
                 else 0
               end
          else 0
        end
      from public.boh_cloud_image_trash t
       where t.id = any(v_ids)
         and t.entry_id = v_entry_id
         and t.user_id = v_user_id
         and t.state = 'pending';

      update public.posts p
         set image_count = (
               select count(*)
                 from public.forum_post_images i
                where i.post_id = p.id
                  and i.moderation_status = 'approved'
             ),
             cover_image_url = coalesce((
               select i.url
                 from public.forum_post_images i
                where i.post_id = p.id
                  and i.moderation_status = 'approved'
                order by i.sort_order, i.created_at
                limit 1
             ), ''),
             updated_at = now(),
             edited_at = now()
       where p.id = v_entry.source_post_id;
    end if;

    update public.boh_cloud_image_trash
       set state = 'restored',
           restored_at = now()
     where id = any(v_ids)
       and entry_id = v_entry_id
       and user_id = v_user_id
       and state = 'pending';

    v_restored := v_restored + v_added;
  end loop;

  return jsonb_build_object('ok', true, 'restored', v_restored);
end;
$fn$;

revoke all on function public.restore_cloud_image_trash(uuid[]) from public;
revoke all on function public.restore_cloud_image_trash(uuid[]) from anon;
grant execute on function public.restore_cloud_image_trash(uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
