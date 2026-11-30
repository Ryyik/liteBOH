-- 允许给自己的帖子点赞；保留本人写入校验，自赞仍不发论坛 XP。

begin;

drop policy if exists likes_insert_own on public.likes;
create policy likes_insert_own
  on public.likes
  for insert
  to anon, authenticated
  with check (
    (select auth.uid()) = user_id
  );

create or replace function public.toggle_forum_like(p_post_id uuid)
returns table(action text, like_count bigint, is_liked boolean)
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_user_id uuid := auth.uid();
  v_existing_like uuid;
  v_like_inserted uuid;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_LIKE:NOT_AUTHENTICATED:请先登录后再点赞';
  end if;

  if not exists (
    select 1
      from public.posts p
     where p.id = p_post_id
       and (p.status = 'approved' or p.status is null)
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'FORUM_LIKE:POST_NOT_FOUND:帖子不存在或不可操作';
  end if;

  select l.id
    into v_existing_like
    from public.likes l
   where l.post_id = p_post_id
     and l.user_id = v_user_id
   limit 1;

  if v_existing_like is not null then
    delete from public.likes where id = v_existing_like;
    action := 'unliked';
    is_liked := false;
  else
    insert into public.likes (post_id, user_id)
    values (p_post_id, v_user_id)
    on conflict (post_id, user_id) do nothing
    returning id into v_like_inserted;

    action := 'liked';
    is_liked := true;

    if v_like_inserted is null then
      select l.id
        into v_existing_like
        from public.likes l
       where l.post_id = p_post_id
         and l.user_id = v_user_id
       limit 1;

      if v_existing_like is null then
        action := 'unliked';
        is_liked := false;
      end if;
    end if;
  end if;

  select p.like_count
    into like_count
    from public.posts p
   where p.id = p_post_id;

  like_count := coalesce(like_count, 0);
  return next;
end;
$function$;

notify pgrst, 'reload schema';

commit;
