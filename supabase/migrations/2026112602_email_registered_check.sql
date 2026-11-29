begin;

/* ============================================================
   邮箱预检兼容口 —— 对客户端恒定返回 false，不再暴露存在性
   ============================================================

   匿名可执行的 SECURITY DEFINER 函数即使只返回 boolean，也会成为邮箱
   枚举 oracle；响应时延同样可能暴露索引命中差异。因此这里不能查
   auth.users，也不能按「存在 / 不存在」走不同分支。

   注册页第①屏只需要一个稳定结果继续发 OTP。真正的老账号判定必须放到
   OTP 验证成功、已经持有本人会话之后，由 checkSignupState 读取自己的
   profiles.signup_completed_at 完成。这样半成品账号可以续注册，老账号也
   不会在验证码前收到存在性提示。
   ============================================================ */

create or replace function public.is_email_registered(p_email text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  -- p_email 保留在签名里兼容已部署客户端；故意不读取、不查询、不分支。
  return false;
end;
$$;

revoke all on function public.is_email_registered(text) from public;
grant execute on function public.is_email_registered(text) to anon, authenticated;

comment on function public.is_email_registered(text) is
  '注册页兼容预检：对客户端恒定返回 false，不暴露邮箱存在性；老账号由 OTP 后的本人会话状态判定。';

notify pgrst, 'reload schema';

commit;