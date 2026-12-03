-- 2026-12-03 · plans/047（第二轮）
-- 1) 生日一年只能改一次（DB 强制，前端只做提示）
-- 2) 生日当天扫描 → 生成待发放的生日礼台账行（pg_cron 每日跑）
--
-- 背景：user_birthday_gifts 只有账本，没有记账员 —— 用户过生日不会自动生成 pending，
-- 而且 birth_month/birth_day 可随意改，等于「改成明天就能领星巴克」。

-- ── 1. 改生日的时间戳 ──────────────────────────────────────────────────────
alter table public.profiles
  add column if not exists birthday_updated_at timestamptz;

comment on column public.profiles.birthday_updated_at is
  'plans/047：生日最后一次变更时间。写入由 enforce_birthday_change_limit 触发器接管，客户端改不动它。';

-- ⚠️ profiles 是**列级授权**（表级 select 为 false），新增列不会自动继承 ——
-- 不补这条，任何 `select ... birthday_updated_at` 都会 403，连带把整个资料查询打挂。
-- 只给 authenticated 的 SELECT，不给 UPDATE：时间戳只能由触发器写。
grant select (birthday_updated_at) on public.profiles to authenticated;

create or replace function public.enforce_birthday_change_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next timestamptz;
  v_old_set boolean;
begin
  -- 只关心「生日真的变了」。没变时必须把时间戳还原成旧值 ——
  -- 否则任何一次别的字段更新都能把锁重置。
  if new.birth_month is distinct from old.birth_month
     or new.birth_day is distinct from old.birth_day then
    -- 「第一次填」不算修改：注册时留空、之后补填不该立刻锁一年。
    v_old_set := nullif(btrim(coalesce(old.birth_month, '')), '') is not null
                 and nullif(btrim(coalesce(old.birth_day, '')), '') is not null;
    -- 只锁「本人改自己的生日」：管理员 / service_role 的纠错通道要留着
    -- （`auth.uid()` 为空或不是这行资料的主人 ⇒ 放行）。
    if v_old_set
       and auth.uid() = old.id
       and old.birthday_updated_at is not null
       and old.birthday_updated_at > now() - interval '1 year' then
      v_next := old.birthday_updated_at + interval '1 year';
      raise exception using
        errcode = 'P0001',
        message = format(
          'BIRTHDAY:CHANGE_LIMIT:生日一年只能修改一次，下次可改：%s',
          to_char(v_next at time zone 'Asia/Shanghai', 'YYYY-MM-DD')
        );
    end if;
    -- 「第一次填」只落值、不落时间戳：否则注册时填错就锁死在错值上，
    -- 第一次**修改**才是占用「一年一次」额度的那个动作。
    if v_old_set then
      new.birthday_updated_at := now();
    else
      new.birthday_updated_at := old.birthday_updated_at;
    end if;
  else
    new.birthday_updated_at := old.birthday_updated_at;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_birthday_change_limit on public.profiles;
create trigger trg_birthday_change_limit
  before update on public.profiles
  for each row
  execute function public.enforce_birthday_change_limit();

-- ── 2. 生日当天生成台账 ────────────────────────────────────────────────────
-- 幂等：unique(user_id, gift_year) + on conflict do nothing，一天跑多次也只生成一行。
-- 只在**当天确实有效订阅**的付费档生成（get_user_subscription_tier 已内含
-- status in ('active','trial') 与 expires_at > now()，且把 plus 折成 pro）。
-- 2/29 生在平年顺延到 2/28，否则这批人四年才收到一次礼。
create or replace function public.generate_birthday_gifts(p_day date default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := coalesce(p_day, (now() at time zone 'Asia/Shanghai')::date);
  v_year integer := extract(year from coalesce(p_day, (now() at time zone 'Asia/Shanghai')::date))::integer;
  v_month integer := extract(month from coalesce(p_day, (now() at time zone 'Asia/Shanghai')::date))::integer;
  v_dom integer := extract(day from coalesce(p_day, (now() at time zone 'Asia/Shanghai')::date))::integer;
  v_leap boolean := (v_year % 4 = 0 and (v_year % 100 <> 0 or v_year % 400 = 0));
  v_count integer := 0;
begin
  insert into public.user_birthday_gifts (user_id, gift_year, tier, gift_name)
  select e.user_id, v_year, e.tier,
         case e.tier
           when 'pro' then '吉祥物'
           when 'max' then 'BOH 礼品券'
           when 'ultra' then '星巴克咖啡券'
         end as gift_name
    from (
      select p.id as user_id,
             public.get_user_subscription_tier(p.id) as tier,
             case when p.birth_month ~ '^[0-9]{1,2}$' then p.birth_month::integer end as bm,
             case when p.birth_day ~ '^[0-9]{1,2}$' then p.birth_day::integer end as bd
        from public.profiles p
    ) e
   where e.tier in ('pro', 'max', 'ultra')
     and e.bm = v_month
     and (
       e.bd = v_dom
       -- 2/29 生在平年：2/28 补发
       or (v_month = 2 and v_dom = 28 and e.bm = 2 and e.bd = 29 and not v_leap)
     )
  on conflict (user_id, gift_year) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.generate_birthday_gifts(date) from public, anon, authenticated;
comment on function public.generate_birthday_gifts(date) is
  'plans/047：按北京时间当天（或显式 p_day）扫描生日，为有效订阅的付费档写 pending 台账行，返回新生成行数。幂等。';

-- 每日 09:00 北京时间（= 01:00 UTC）跑一次；补跑可手动 select public.generate_birthday_gifts('2026-12-03');
do $$
begin
  if exists (select 1 from cron.job where jobname = 'birthday-gift-daily') then
    perform cron.unschedule('birthday-gift-daily');
  end if;
end;
$$;

select cron.schedule(
  'birthday-gift-daily',
  '0 1 * * *',
  $$select public.generate_birthday_gifts();$$
);

notify pgrst, 'reload schema';
