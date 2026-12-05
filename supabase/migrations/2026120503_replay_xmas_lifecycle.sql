-- 2026120503_replay_xmas_lifecycle.sql
-- 重放圣诞交换礼物的 5 个函数到线上（前推 2026112302 的 HEAD 定义）。
--
-- 同一类成因：2026112302 在**登记之后**被原地改写过（生命周期收尾：报名截止、
-- 换绑、开奖前置校验、参与者退场的审计与可见性），线上留的是第一版。
-- `supabase_migrations` 已登记 2026112302 ⇒ `db push` 跳过 ⇒ 永不生效。
--
--   实测判据（只读）：
--     node scripts/check-db-drift.mjs --filter=xmas
--     select p.proname, md5(p.prosrc) from pg_proc p
--       join pg_namespace n on n.oid=p.pronamespace
--      where n.nspname='public' and p.proname like 'xmas_%' order by 1;
--   实测日期：2026-12-05。5 处 body-mismatch，线上体与 ed599ee6（11-26 初版）
--   逐字相同；仓库 HEAD 里 `log_admin_action` 四处都在（先前那句「线上有、
--   仓库没有」是漂移门禁 60 字符 diff 预览造成的误读，已作废）。
--
-- 时间上的硬约束：**必须在 12-20 开奖之前落地**。开奖链
-- （`xmas_draw_internal`）线上跑的是没有「截止/重复开奖」闸门的第一版。
--
-- 函数体逐字取自 2026112302，不改语义；`create or replace` 保留既有授权，
-- 其中 `xmas_roster` / `xmas_my_result` 是**有意**给 anon 的（公开活动页要能看），
-- 不在本次收权范围内。
create or replace function public.xmas_roster(p_slug text default 'christmas-2026')
returns jsonb
language plpgsql
security definer
set search_path to public
stable
as $$
declare
  v_event public.xmas_exchange_events%rowtype;
  v_people jsonb := '[]'::jsonb;
  v_joined integer := 0;
  v_me jsonb := null;
begin
  select * into v_event from public.xmas_exchange_events where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '活动还没创建');
  end if;

  -- SECURITY DEFINER 绕过 RLS，隐藏判断必须落在函数体内；管理端仍可预览。
  if not v_event.is_visible and not public.current_user_is_admin() then
    return jsonb_build_object('ok', false, 'code', 'NOT_VISIBLE', 'message', '活动还没上线');
  end if;

  select coalesce(jsonb_agg(item order by slot), '[]'::jsonb)
    into v_people
    from (
      select
        p.slot_index as slot,
        jsonb_build_object(
          'user_id', p.user_id,
          'slot', p.slot_index,
          'name', coalesce(nullif(p.display_name, ''), '朋友'),
          'avatar_url', p.avatar_url,
          'frame_url', p.avatar_frame_url
        ) as item
        from public.xmas_exchange_participants p
       where p.event_id = v_event.id
         and p.status = 'joined'
    ) t;

  select count(*) into v_joined
    from public.xmas_exchange_participants
   where event_id = v_event.id and status = 'joined';

  if auth.uid() is not null then
    select jsonb_build_object('joined', true, 'slot', p.slot_index)
      into v_me
      from public.xmas_exchange_participants p
     where p.event_id = v_event.id
       and p.user_id = auth.uid()
       and p.status = 'joined';
  end if;

  return jsonb_build_object(
    'ok', true,
    'event', jsonb_build_object(
      'slug', v_event.slug,
      'title', v_event.title,
      'reveal_at', v_event.reveal_at,
      'signup_deadline', v_event.signup_deadline,
      'capacity', v_event.capacity,
      'status', v_event.status,
      'is_visible', v_event.is_visible,
      'revealed_at', v_event.revealed_at
    ),
    'participants', v_people,
    'joined_count', v_joined,
    -- 已退役的挂位数（退出的人占着号不回填），前端据此把空位留出来
    'slot_count', coalesce((select max(slot_index) + 1 from public.xmas_exchange_participants where event_id = v_event.id), 0),
    'me', v_me
  );
end;
$$;

create or replace function public.xmas_draw_internal(p_event_id uuid, p_force boolean default false)
returns integer
language plpgsql
security definer
set search_path to public
as $$
declare
  v_ids uuid[];
  v_count integer := 0;
  v_i integer;
  v_pairs integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('xmas-draw:' || p_event_id::text));

  if p_force then
    delete from public.xmas_exchange_matches where event_id = p_event_id;
  elsif exists (select 1 from public.xmas_exchange_matches where event_id = p_event_id) then
    select count(*) into v_pairs from public.xmas_exchange_matches where event_id = p_event_id;
    return v_pairs;
  end if;

  -- 洗牌交给 order by random()：一次扫描完成，比在 plpgsql 里手写 Fisher-Yates 可靠
  select array_agg(user_id) into v_ids
    from (
      select user_id
        from public.xmas_exchange_participants
       where event_id = p_event_id and status = 'joined'
       order by random()
    ) shuffled;

  v_count := coalesce(array_length(v_ids, 1), 0);
  if v_count = 0 then
    return 0;
  end if;

  for v_i in 0 .. (v_count / 2) - 1 loop
    insert into public.xmas_exchange_matches (event_id, a_user_id, b_user_id)
    values (p_event_id, v_ids[v_i * 2 + 1], v_ids[v_i * 2 + 2]),
           (p_event_id, v_ids[v_i * 2 + 2], v_ids[v_i * 2 + 1]);
    v_pairs := v_pairs + 2;
  end loop;

  if v_count % 2 = 1 then
    -- 奇数落单：配官方礼物（b_user_id 为空），不让任何一个人空手
    insert into public.xmas_exchange_matches (event_id, a_user_id, b_user_id)
    values (p_event_id, v_ids[v_count], null);
    v_pairs := v_pairs + 1;
  end if;

  update public.xmas_exchange_events
     set status = 'revealed',
         revealed_at = coalesce(revealed_at, now()),
         updated_at = now()
   where id = p_event_id
     and status <> 'revealed';

  return v_pairs;
end;
$$;

create or replace function public.xmas_my_result(p_slug text default 'christmas-2026')
returns jsonb
language plpgsql
security definer
set search_path to public
as $$
declare
  v_event public.xmas_exchange_events%rowtype;
  v_user uuid := auth.uid();
  v_row public.xmas_exchange_matches%rowtype;
  v_partner jsonb := null;
begin
  select * into v_event from public.xmas_exchange_events where slug = p_slug;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  if now() < v_event.reveal_at then
    return jsonb_build_object(
      'ok', true,
      'revealed', false,
      'reveal_at', v_event.reveal_at,
      'message', '还没到揭晓时刻'
    );
  end if;

  if v_user is null then
    return jsonb_build_object('ok', true, 'revealed', true, 'code', 'NOT_AUTHED', 'partner', null);
  end if;

  -- 到点了才开始配对。只有真正读结果的人会触发，避免空跑。
  perform public.xmas_draw_internal(v_event.id, false);

  select m.* into v_row
    from public.xmas_exchange_matches m
    join public.xmas_exchange_participants pa
      on pa.event_id = m.event_id
     and pa.user_id = m.a_user_id
     and pa.status = 'joined'
    left join public.xmas_exchange_participants pb
      on pb.event_id = m.event_id
     and pb.user_id = m.b_user_id
   where m.event_id = v_event.id
     and m.a_user_id = v_user
     and (m.b_user_id is null or pb.status = 'joined');

  if not found then
    return jsonb_build_object(
      'ok', true,
      'revealed', true,
      'code', 'NOT_PARTICIPATING',
      'partner', null,
      'message', '这一轮你没有参与'
    );
  end if;

  if v_row.b_user_id is null then
    return jsonb_build_object(
      'ok', true,
      'revealed', true,
      'code', 'SANTA',
      'partner', null,
      'message', '这一轮你是落单的那位，官方礼物会送到你手上'
    );
  end if;

  select jsonb_build_object(
      'user_id', p.id,
      'username', coalesce(nullif(btrim(p.username), ''), '朋友'),
      'avatar_url', p.avatar_url,
      'frame_url', p.avatar_frame_url
    )
    into v_partner
    from public.profiles p
   where p.id = v_row.b_user_id
     and exists (
       select 1
         from public.xmas_exchange_participants partner
        where partner.event_id = v_event.id
          and partner.user_id = v_row.b_user_id
          and partner.status = 'joined'
     );

  return jsonb_build_object(
    'ok', true,
    'revealed', true,
    'code', 'MATCHED',
    'partner', coalesce(v_partner, jsonb_build_object('username', '朋友')),
    'message', '你的礼物对象已经揭晓'
  );
end;
$$;

create or replace function public.xmas_admin_save_event(
  p_slug text,
  p_title text,
  p_reveal_at timestamptz,
  p_signup_deadline timestamptz,
  p_capacity integer,
  p_status text,
  p_is_visible boolean,
  p_santa_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to public
as $$
declare
  v_before public.xmas_exchange_events%rowtype;
  v_after public.xmas_exchange_events%rowtype;
  v_slug text := coalesce(nullif(btrim(p_slug), ''), 'christmas-2026');
begin
  if not public.current_user_is_admin() then
    return jsonb_build_object('ok', false, 'code', 'NOT_ADMIN', 'message', '仅管理员可修改');
  end if;

  if p_reveal_at is null or p_signup_deadline is null then
    return jsonb_build_object('ok', false, 'code', 'INVALID_TIME', 'message', '揭晓时间与报名截止都必须填写');
  end if;

  if p_signup_deadline > p_reveal_at then
    return jsonb_build_object('ok', false, 'code', 'INVALID_WINDOW', 'message', '报名截止不能晚于揭晓时间');
  end if;

  if p_capacity is null or p_capacity < 2 or p_capacity > 60 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_CAPACITY', 'message', '容量需在 2 到 60 之间');
  end if;

  if p_status is null or p_status not in ('draft', 'open', 'closed', 'revealed') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'message', '状态取值不合法');
  end if;

  select * into v_before from public.xmas_exchange_events where slug = v_slug for update;

  insert into public.xmas_exchange_events
    (slug, title, reveal_at, signup_deadline, capacity, status, is_visible, santa_user_id)
  values
    (v_slug,
     coalesce(nullif(btrim(p_title), ''), '圣诞交换礼物'),
     p_reveal_at, p_signup_deadline, p_capacity, p_status, coalesce(p_is_visible, false), p_santa_user_id)
  on conflict (slug) do update
    set title = excluded.title,
        reveal_at = excluded.reveal_at,
        signup_deadline = excluded.signup_deadline,
        capacity = excluded.capacity,
        status = excluded.status,
        is_visible = excluded.is_visible,
        santa_user_id = excluded.santa_user_id,
        updated_at = now()
  returning * into v_after;

  -- 已揭晓结果绑定旧名单；重开时必须作废，后续结果查询按新名单惰性重抽。
  if v_before.status = 'revealed' and v_after.status <> 'revealed' then
    delete from public.xmas_exchange_matches where event_id = v_after.id;

    update public.xmas_exchange_events
       set revealed_at = null,
           updated_at = now()
     where id = v_after.id;
  end if;

  perform public.log_admin_action(
    'update',
    'xmas_exchange_events',
    v_after.id::text,
    jsonb_build_object(
      'before', jsonb_build_object(
        'reveal_at', v_before.reveal_at,
        'signup_deadline', v_before.signup_deadline,
        'capacity', v_before.capacity,
        'status', v_before.status,
        'is_visible', v_before.is_visible
      ),
      'after', jsonb_build_object(
        'reveal_at', v_after.reveal_at,
        'signup_deadline', v_after.signup_deadline,
        'capacity', v_after.capacity,
        'status', v_after.status,
        'is_visible', v_after.is_visible
      )
    ),
    jsonb_build_object('source', 'xmas_admin_save_event')
  );

  return jsonb_build_object('ok', true, 'code', 'SAVED', 'message', '活动配置已保存');
end;
$$;

create or replace function public.xmas_admin_remove_participant(
  p_slug text,
  p_user_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to public
as $$
declare
  v_event public.xmas_exchange_events%rowtype;
begin
  if not public.current_user_is_admin() then
    return jsonb_build_object('ok', false, 'code', 'NOT_ADMIN', 'message', '仅管理员可操作');
  end if;

  select * into v_event from public.xmas_exchange_events where slug = p_slug for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '活动还没创建');
  end if;

  update public.xmas_exchange_participants
     set status = 'left', left_at = now()
   where event_id = v_event.id and user_id = p_user_id and status = 'joined';

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_JOINED', 'message', '该用户当前不在名单里');
  end if;

  -- 旧配对可能仍指向被移除者；同事务作废，已揭晓轮次回到 closed 等待重抽。
  delete from public.xmas_exchange_matches where event_id = v_event.id;

  update public.xmas_exchange_events
     set status = case when status = 'revealed' then 'closed' else status end,
         revealed_at = null,
         updated_at = now()
   where id = v_event.id;

  perform public.log_admin_action(
    'delete',
    'xmas_exchange_participants',
    p_user_id::text,
    jsonb_build_object('event_id', v_event.id, 'reason', p_reason),
    jsonb_build_object('source', 'xmas_admin_remove_participant')
  );

  return jsonb_build_object('ok', true, 'code', 'REMOVED', 'message', '已从名单中移除');
end;
$$;

notify pgrst, 'reload schema';
