-- 2026122301_lottery_max_weight_b.sql
-- 2026 年度特刊 · 新年抽奖概率调整为 B 档（2026-12-23 产品确认）
--
-- 概率变化：Max 订阅（1 个月）60% → 75%，瑞幸咖啡券 30% → 15%，神秘随机礼物保持 10%。
-- 只调整 draw_new_year_lottery 的随机权重阈值；发奖、幂等、顺延、权限口径与 2026122202 完全一致。

begin;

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

  -- 服务端加权：Max 75% / 瑞幸咖啡券 15% / 神秘随机礼物 10%（2026-12-23 B 档）
  v_roll := random();
  if v_roll < 0.75 then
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
