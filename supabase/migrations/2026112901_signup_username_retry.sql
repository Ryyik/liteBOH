-- 2026112901_signup_username_retry.sql
-- 2026112505 为修复 signup bonus 重定义 sync_profile_from_auth_user_insert 时，
-- 覆盖并丢掉了 2026112504 的有限重试。此迁移按实际链顺序恢复最终定义，
-- 同时保留 2505 的唯一流水仲裁，避免重试分支再次把注册礼变成死代码。

create or replace function public.sync_profile_from_auth_user_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path = public
as $function$
declare
  v_username text;
  v_join_date date := current_date;
  v_join_date_text text;
  v_birth_month text;
  v_birth_day text;
  v_terms_at timestamptz;
  v_terms_ver text;
  v_insert_attempt integer := 0;
  v_inserted boolean := false;
begin
  v_username := public.resolve_signup_username(
    new.raw_user_meta_data ->> 'username',
    new.email,
    new.id
  );

  -- 强制 role/points 初值，忽略 metadata 注入；邮箱只存 auth.users。
  v_join_date_text := nullif(trim(coalesce(new.raw_user_meta_data ->> 'join_date', '')), '');
  if v_join_date_text is not null and v_join_date_text ~ '^\d{4}-\d{2}-\d{2}$' then
    v_join_date := v_join_date_text::date;
  end if;

  v_birth_month := nullif(trim(coalesce(new.raw_user_meta_data ->> 'birth_month', '')), '');
  v_birth_day := nullif(trim(coalesce(new.raw_user_meta_data ->> 'birth_day', '')), '');

  begin
    v_terms_at := nullif(trim(coalesce(new.raw_user_meta_data ->> 'terms_accepted_at', '')), '')::timestamptz;
  exception when others then
    v_terms_at := null;
  end;
  v_terms_ver := nullif(trim(coalesce(new.raw_user_meta_data ->> 'terms_version', '')), '');

  -- 查重与 INSERT 之间的并发窗口由唯一冲突异常兜住；耗尽返回可重试 40001。
  while v_insert_attempt < 6 and not v_inserted loop
    begin
      insert into public.profiles (
        id,
        username,
        role,
        points,
        join_date,
        birth_month,
        birth_day,
        terms_accepted_at,
        terms_version
      ) values (
        new.id,
        v_username,
        'user',
        0,
        v_join_date,
        v_birth_month,
        v_birth_day,
        v_terms_at,
        v_terms_ver
      )
      on conflict (id) do update
        set username = coalesce(nullif(trim(public.profiles.username), ''), excluded.username),
            join_date = coalesce(public.profiles.join_date, excluded.join_date),
            role = public.profiles.role,
            birth_month = coalesce(public.profiles.birth_month, excluded.birth_month),
            birth_day = coalesce(public.profiles.birth_day, excluded.birth_day),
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

  -- 保留 2026112505 的 signup-bonus 修复：唯一索引仲裁，不用 profile 存在性预判。
  insert into public.points_transactions (user_id, amount, balance_after, reason, remark)
  values (new.id, 5, 5, 'signup_bonus', '新用户注册礼（AI Token 体验金，不过期）')
  on conflict do nothing;

  if found then
    update public.profiles
       set points = coalesce(points, 0) + 5
     where id = new.id;
  end if;

  return new;
end;
$function$;

notify pgrst, 'reload schema';
