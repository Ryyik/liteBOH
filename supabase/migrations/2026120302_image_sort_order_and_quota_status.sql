-- 2026-12-03 · plans/047（补充迁移）
--
-- 2026120301 只把 `posts.album_entries` 的上限提到 18，但图片行本身还有一条
--   forum_post_images_order_chk: sort_order >= 0 and sort_order < 6
-- 于是第 7 张图 INSERT 就会被拒 —— Pro(8)/Max(12)/Ultra(18) 的单帖上限
-- 在真实写入时全部失效（2026-12-03 用 deferrable 触发器实测发现，见 plans/047 §反证）。
-- 平台绝对上限统一到 18，业务上限（按档）仍由 trg_forum_image_quota 校验。

alter table public.forum_post_images
  drop constraint if exists forum_post_images_order_chk;

alter table public.forum_post_images
  add constraint forum_post_images_order_chk
  check (sort_order >= 0 and sort_order < 18);

comment on constraint forum_post_images_order_chk on public.forum_post_images is
  'plans/047：平台上限 6→18（= Ultra 单帖上限）。按档上限由 trg_forum_image_quota 在提交时校验。';

-- ── 今日配额查询：给发帖器做「今日还剩 N 张」的实时提示 ──────────────────────
-- 计数口径与 trg_forum_image_quota 完全一致：只数已进帖子的图（私密 Cloud+ 不在本表），
-- 北京时间自然日，删帖不返还。security definer 是为了跳过 RLS 直接算自己的用量，
-- 但仍然只返回 auth.uid() 自己的数据。
create or replace function public.image_quota_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tier text;
  v_post_limit integer;
  v_daily_limit integer;
  v_used integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false);
  end if;

  v_tier := public.get_user_subscription_tier(v_uid);
  v_post_limit := public.image_post_limit(v_tier);
  v_daily_limit := public.image_daily_limit(v_tier);

  select count(*) into v_used
    from public.forum_post_images i
   where i.user_id = v_uid
     and i.created_at >= ((now() at time zone 'Asia/Shanghai')::date::timestamp at time zone 'Asia/Shanghai');

  return jsonb_build_object(
    'ok', true,
    'tier', v_tier,
    'postLimit', v_post_limit,
    'dailyLimit', v_daily_limit,
    'usedToday', v_used,
    'remainingToday', greatest(v_daily_limit - v_used, 0),
    -- 次日 0 点（北京时间），给前端写「明天恢复」
    'resetsAt', (((now() at time zone 'Asia/Shanghai')::date + 1)::timestamp at time zone 'Asia/Shanghai')
  );
end;
$$;

revoke all on function public.image_quota_status() from public, anon;
grant execute on function public.image_quota_status() to authenticated;

comment on function public.image_quota_status() is
  'plans/047：返回当前用户的单帖/每日图片上限与今日已用。与 trg_forum_image_quota 同口径。';

notify pgrst, 'reload schema';
