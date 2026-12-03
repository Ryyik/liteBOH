-- 生日祝福：落款强制 = 作者账号昵称（2026-12-03，随生日会信箱上线）
-- 背景：信箱 UI 已把落款改成只读昵称，但直接调 API 仍可伪造 author_name 冒名投递。
--       这里用 BEFORE 触发器兜底：author_id 非空时，author_name 一律改写为
--       profiles.username，写什么都会被覆盖。
-- 说明：author_id 为空的行（历史手工数据）不动；管理后台代录时也必须用作者自己的昵称。
create or replace function public.birthday_wishes_force_author_name()
returns trigger
language plpgsql
security definer
set
  search_path = public
as $$
declare
  uname text;
begin
  if new.author_id is null then
    return new;
  end if;
  select
    username into uname
  from
    public.profiles
  where
    id = new.author_id;
  if uname is not null then
    new.author_name := uname;
  end if;
  return new;
end;
$$;

drop trigger if exists birthday_wishes_force_author_name on public.birthday_wishes;

create trigger birthday_wishes_force_author_name
  before insert
  or update on public.birthday_wishes
  for each row
  execute function public.birthday_wishes_force_author_name();
