-- 2026122202_new_year_lottery.sql
-- 2026 年度特刊 · 结算页新年抽奖（真实发奖）
--
-- 规则（产品确认）：
--   · 必须登录；每个账号只能抽一次（user_id UNIQUE + 服务端幂等返回已有结果）
--   · 概率在服务端决定：Max 订阅（1 个月）60% / 瑞幸咖啡券 30% / 神秘随机礼物 10%
--   · Max 订阅抽中即自动到账 1 个月（若已有生效 Max，则从其到期日顺延）
--   · 瑞幸咖啡券 / 神秘随机礼物写入中奖台账（fulfillment_status='pending'）并发站内通知，
--     管理员在数据管理「年度抽奖台账」人工发放并标记状态
--   · card_index 记录用户点开的牌位（0..2），刷新/重进时保持同一亮牌位置
--
-- 前端调用：src/utils/api/new-year-lottery-api.js；渲染：SceneSettlement.vue。

begin;

create table if not exists public.new_year_lottery_draws (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  username text not null default '',
  prize_code text not null check (prize_code in ('max_subscription', 'luckin_coffee', 'mystery_gift')),
  prize_name text not null,
  card_index smallint not null default 0 check (card_index between 0 and 2),
  fulfillment_status text not null default 'pending'
    check (fulfillment_status in ('pending', 'fulfilled', 'cancelled')),
  subscription_id uuid null references public.user_subscriptions (id) on delete set null,
  granted_expires_at timestamptz null,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fulfilled_at timestamptz null,
  fulfilled_by uuid null references public.profiles (id) on delete set null
);

comment on table public.new_year_lottery_draws is
  '2026 年度特刊抽奖中奖台账：每人一行（user_id 唯一），RPC draw_new_year_lottery 写入；Max 自动到账，其余管理员人工履约。';
comment on column public.new_year_lottery_draws.card_index is
  '用户点开的牌位（0..2），结算页刷新后按此位置高亮中奖牌。';
comment on column public.new_year_lottery_draws.granted_expires_at is
  '仅 Max 订阅：自动发放后的到期时间（Asia/Shanghai 展示）。';

create index if not exists idx_new_year_lottery_draws_created
  on public.new_year_lottery_draws (created_at desc);
create index if not exists idx_new_year_lottery_draws_status
  on public.new_year_lottery_draws (fulfillment_status, created_at desc);

drop trigger if exists update_new_year_lottery_draws_updated_at on public.new_year_lottery_draws;
create trigger update_new_year_lottery_draws_updated_at
  before update on public.new_year_lottery_draws
  for each row
  execute function public.update_updated_at_column();

-- 管理员把 fulfillment_status 改为 fulfilled 时自动记履约时间/操作人；改回其他状态时清掉。
create or replace function public.sync_new_year_lottery_fulfillment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.fulfillment_status = 'fulfilled' then
    if old.fulfillment_status is distinct from 'fulfilled' then
      new.fulfilled_at := coalesce(new.fulfilled_at, now());
      if public.current_user_is_admin() then
        new.fulfilled_by := coalesce(new.fulfilled_by, auth.uid());
      end if;
    end if;
  else
    new.fulfilled_at := null;
    new.fulfilled_by := null;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_new_year_lottery_fulfillment() from public, anon, authenticated;

drop trigger if exists sync_new_year_lottery_fulfillment on public.new_year_lottery_draws;
create trigger sync_new_year_lottery_fulfillment
  before update on public.new_year_lottery_draws
  for each row
  execute function public.sync_new_year_lottery_fulfillment();

alter table public.new_year_lottery_draws enable row level security;
revoke all on table public.new_year_lottery_draws from public, anon, authenticated;
grant select, update on table public.new_year_lottery_draws to authenticated;
grant all on table public.new_year_lottery_draws to service_role;

drop policy if exists new_year_lottery_draws_select_own on public.new_year_lottery_draws;
create policy new_year_lottery_draws_select_own
  on public.new_year_lottery_draws
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists new_year_lottery_draws_admin_select on public.new_year_lottery_draws;
create policy new_year_lottery_draws_admin_select
  on public.new_year_lottery_draws
  for select
  to authenticated
  using ((select public.current_user_is_admin()));

drop policy if exists new_year_lottery_draws_admin_update on public.new_year_lottery_draws;
create policy new_year_lottery_draws_admin_update
  on public.new_year_lottery_draws
  for update
  to authenticated
  using ((select public.current_user_is_admin()))
  with check ((select public.current_user_is_admin()));

-- --------------------------------------------------------------------------
-- 抽奖 RPC：服务端定权重、幂等一次、Max 自动发放
-- --------------------------------------------------------------------------
create or replace function public.draw_new_year_lottery(p_card_index integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_username text := '';
  v_card integer := coalesce(p_card_index, 0);
  v_roll double precision;
  v_prize_code text;
  v_prize_name text;
  v_draw public.new_year_lottery_draws%rowtype;
  v_start timestamptz := now();
  v_latest_expire timestamptz;
  v_expires timestamptz;
  v_sub_id uuid;
  v_batch_id uuid := gen_random_uuid();
  v_msg text;
begin
  if v_user is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_AUTHENTICATED', 'message', '请先登录后再抽奖');
  end if;
  if v_card < 0 or v_card > 2 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_CARD_INDEX', 'message', '牌位无效');
  end if;

  select nullif(btrim(coalesce(p.username, '')), '')
    into v_username
    from public.profiles p
   where p.id = v_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'PROFILE_NOT_FOUND', 'message', '用户资料不存在');
  end if;
  v_username := coalesce(v_username, '');

  -- 服务端加权：Max 60% / 瑞幸咖啡券 30% / 神秘随机礼物 10%
  v_roll := random();
  if v_roll < 0.60 then
    v_prize_code := 'max_subscription';
    v_prize_name := 'Max 订阅（1 个月）';
  elsif v_roll < 0.90 then
    v_prize_code := 'luckin_coffee';
    v_prize_name := '瑞幸咖啡券';
  else
    v_prize_code := 'mystery_gift';
    v_prize_name := '神秘随机礼物（新年公布）';
  end if;

  -- 每账号一次：唯一约束兜底并发；冲突时直接返回已有结果，绝不重复发奖
  insert into public.new_year_lottery_draws (user_id, username, prize_code, prize_name, card_index)
  values (v_user, v_username, v_prize_code, v_prize_name, v_card)
  on conflict (user_id) do nothing
  returning * into v_draw;

  if v_draw.id is null then
    select * into v_draw
      from public.new_year_lottery_draws
     where user_id = v_user;
    if v_draw.id is null then
      raise exception 'NEW_YEAR_LOTTERY:CONFLICT_UNREADABLE';
    end if;
    return jsonb_build_object('ok', true, 'already_drawn', true, 'draw', to_jsonb(v_draw));
  end if;

  if v_prize_code = 'max_subscription' then
    -- 先收口已过期订阅（与 subscribe_with_points 同口径）
    update public.user_subscriptions
       set status = 'expired', updated_at = now()
     where user_id = v_user
       and status = 'active'
       and expires_at <= now();

    -- 已有生效 Max：从最晚到期日顺延 1 个月，不覆盖剩余时长
    select max(expires_at)
      into v_latest_expire
      from public.user_subscriptions
     where user_id = v_user
       and public.boh_tier_alias(plan_code) = 'max'
       and status = 'active'
       and expires_at > now();
    if v_latest_expire is not null and v_latest_expire > v_start then
      v_start := v_latest_expire;
    end if;
    v_expires := v_start + interval '1 month';

    insert into public.user_subscriptions (
      user_id,
      plan_code,
      plan_name,
      billing_cycle,
      points_cost,
      duration_months,
      started_at,
      expires_at,
      status,
      metadata,
      batch_id
    )
    values (
      v_user,
      'max',
      'Max',
      'monthly',
      0,
      1,
      v_start,
      v_expires,
      'active',
      jsonb_build_object('source', 'new_year_lottery', 'draw_id', v_draw.id),
      v_batch_id
    )
    returning id into v_sub_id;

    update public.new_year_lottery_draws
       set subscription_id = v_sub_id,
           granted_expires_at = v_expires,
           fulfillment_status = 'fulfilled',
           fulfilled_at = now(),
           note = 'Max 订阅 1 个月已自动到账',
           updated_at = now()
     where id = v_draw.id
     returning * into v_draw;

    v_msg := '你在 2026 年度特刊抽奖中抽中 Max 订阅（1 个月），已自动到账，有效期至 '
             || to_char(v_expires at time zone 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI') || '。';
  elsif v_prize_code = 'luckin_coffee' then
    v_msg := '你在 2026 年度特刊抽奖中抽中瑞幸咖啡券，中奖记录已保存，请留意站内通知并等待管理员联系发放。';
  else
    v_msg := '你在 2026 年度特刊抽奖中抽中神秘随机礼物，礼物内容将在新年公布，请留意站内通知。';
  end if;

  -- 通知失败不阻断发奖（有推送/邮件触发器）；奖已落台账
  begin
    insert into public.notifications (recipient_id, sender_id, type, status, content)
    values (v_user, null, 'lottery_win', 'unread', v_msg);
  exception
    when others then null;
  end;

  return jsonb_build_object('ok', true, 'already_drawn', false, 'draw', to_jsonb(v_draw));
end;
$$;

revoke all on function public.draw_new_year_lottery(integer) from public, anon;
grant execute on function public.draw_new_year_lottery(integer) to authenticated;

notify pgrst, 'reload schema';

commit;
