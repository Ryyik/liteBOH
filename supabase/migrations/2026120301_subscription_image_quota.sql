-- 2026-12-03 · plans/047
-- 1) 发帖图片配额按订阅档位：单帖 6/8/12/18、每日 6/16/32/64
-- 2) 平台绝对上限 10 → 18（Ultra 的单帖上限）
-- 3) AI 日额度 Max 2.5M→3M、Ultra 5M→6M（1×/3×/6× 阶梯）
-- 4) 生日礼发放台账（人工履约，但必须有账）
-- 5) 摄影集退场：删掉那唯一一行空册（图片/页面/导出本来都是 0）
--
-- ⚠️ 计数口径（用户 2026-12-03 定稿）：
--   · 只算「发到帖子里的图」，**私密 Cloud+ 上传不计**；
--   · 计数点在**发布成功**那一刻，不是在「上传」时 —— 否则先传图库再选图就绕过了；
--   · 删帖不返还额度（返还等于开「发→删→发」的刷图口子）。
--   实现：deferrable 约束触发器在事务提交时按**最终状态**校验，
--   这样多图一次性 INSERT 也能被正确计数（普通 BEFORE ROW 触发器看不到同语句内的前几行）。

-- ── 1. 平台绝对上限 ────────────────────────────────────────────────────────
alter table public.posts
  drop constraint if exists posts_album_entries_shape;

alter table public.posts
  add constraint posts_album_entries_shape
  check (
    jsonb_typeof(album_entries) = 'array'
    and jsonb_array_length(album_entries) <= 18
  );

comment on constraint posts_album_entries_shape on public.posts is
  '2026-12-03（plans/047）：上限 10→18，与 Ultra 的单帖上限一致；按档的业务上限在 RPC/触发器里校验。';

-- ── 2. 配额真源 ────────────────────────────────────────────────────────────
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
    else 6
  end;
$$;

create or replace function public.image_daily_limit(p_tier text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case lower(coalesce(nullif(trim(p_tier), ''), 'free'))
    when 'ultra' then 64
    when 'max'   then 32
    when 'pro'   then 16
    when 'plus'  then 16
    when 'boh-pro' then 16
    when 'boh-ai-plus' then 16
    else 6
  end;
$$;

comment on function public.image_post_limit(text) is
  'plans/047：单帖图片上限。前端 utils/subscription-benefits.js 的 PLAN_IMAGE_POST_LIMITS 同值，由单测锁。';
comment on function public.image_daily_limit(text) is
  'plans/047：每日发帖图片上限（私密 Cloud+ 不计）。前端 PLAN_IMAGE_DAILY_LIMITS 同值。';

-- ── 3. 提交时校验（deferrable：看得见同一语句插入的全部行）────────────────
create or replace function public.check_forum_image_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author uuid;
  v_tier text;
  v_post_limit integer;
  v_daily_limit integer;
  v_in_post integer;
  v_today integer;
begin
  select p.author_id into v_author
    from public.posts p
   where p.id = new.post_id;
  if v_author is null then
    return new;
  end if;

  v_tier := public.get_user_subscription_tier(v_author);
  v_post_limit := public.image_post_limit(v_tier);
  v_daily_limit := public.image_daily_limit(v_tier);

  select count(*) into v_in_post
    from public.forum_post_images
   where post_id = new.post_id;

  if v_in_post > v_post_limit then
    raise exception using
      errcode = 'P0001',
      message = format('FORUM_IMAGE:POST_LIMIT:本帖最多 %s 张图片（当前 %s 张）', v_post_limit, v_in_post);
  end if;

  -- 北京时间自然日；只数「已进帖子」的图，Cloud+ 私有库不在此表
  select count(*) into v_today
    from public.forum_post_images i
   where i.user_id = v_author
     and i.created_at >= ((now() at time zone 'Asia/Shanghai')::date::timestamp at time zone 'Asia/Shanghai');

  if v_today > v_daily_limit then
    raise exception using
      errcode = 'P0001',
      message = format('FORUM_IMAGE:DAILY_LIMIT:今日最多上传 %s 张图片（当前 %s 张）', v_daily_limit, v_today);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_forum_image_quota on public.forum_post_images;
create constraint trigger trg_forum_image_quota
  after insert on public.forum_post_images
  deferrable initially deferred
  for each row
  execute function public.check_forum_image_quota();

-- ── 4. AI 日额度：Max 3M / Ultra 6M ────────────────────────────────────────
update public.ai_quota_config set daily_token_limit = 3000000, updated_at = now()
 where lower(trim(tier)) = 'max';
update public.ai_quota_config set daily_token_limit = 6000000, updated_at = now()
 where lower(trim(tier)) = 'ultra';

-- ── 5. 生日礼台账 ─────────────────────────────────────────────────────────
create table if not exists public.user_birthday_gifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  gift_year integer not null,
  tier text not null,
  gift_name text not null,
  status text not null default 'pending' check (status in ('pending', 'fulfilled', 'cancelled')),
  fulfilled_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, gift_year)
);

alter table public.user_birthday_gifts enable row level security;
revoke all on public.user_birthday_gifts from anon, authenticated;

comment on table public.user_birthday_gifts is
  'plans/047：生日礼发放台账。礼品为人工履约，但「谁/哪一年/哪一档/什么礼/是否已发」必须留痕；unique(user_id, gift_year) 防重复领。';

-- ── 6. 摄影集：删空册 ─────────────────────────────────────────────────────
-- 实测 2026-12-03：photo_albums 1 行、photos/pages/exports 各 0 行、is_album 帖子 0 条。
-- 只删这一行；三张表等代码侧路由/页面全部摘除后的下一个迁移再 drop。
delete from public.photo_albums
 where id in (
   select id from public.photo_albums
    where not exists (select 1 from public.photo_album_photos p where p.album_id = photo_albums.id)
 );

notify pgrst, 'reload schema';
