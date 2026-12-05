begin;

/* ============================================================
   把「邮箱预检不再暴露存在性」这件事真的落到线上
   ——— 并顺手撤掉它的客户端可执行授权

   起因（2026-12-05 注册链路审计，实测证据链）：
     1. `2026112602_email_registered_check.sql` 在 git 里被**原地改写**过：
        `ed599ee6` 建的是「真查 auth.users 返回 exists(...)」版；
        `8e619f8d`(2026-11-29 11:37) 把**同一个文件**改成「恒 return false」版。
     2. 线上 `pg_get_functiondef(is_email_registered)` 实测**仍是 ed599ee6 那一版**
        （函数体逐行吻合旧版，含旧版注释），即仓库声明的最终定义从未上线。
     3. 原因：`supabase_migrations.schema_migrations` 已登记 version `2026112602`，
        `supabase db push` 视其为已应用、永不重放。
     4. 后果：`has_function_privilege('anon','public.is_email_registered(text)','EXECUTE')`
        实测 = true，且函数是 SECURITY DEFINER + `search_path=public,auth`。
        也就是说 2026112602 注释里想关掉的那个「匿名可批量探测邮箱是否注册」的
        枚举 oracle，**在生产上一直开着**，而仓库、文档、单测都以为它已经关了。

   为什么新写一条而不是改 2026112602：改已应用的迁移文件正是本次事故的成因。
   已应用的迁移是不可变的历史事实，要修正线上状态只有一条路 —— 追加新迁移。

   本次动作（两件，都是收窄方向）：
     A. 函数体改成「恒 false、不查库、不分支」—— 与 2026112602 声明的最终定义一致，
        并显式把 search_path 收成 public（不再让它能碰到 auth schema）。
     B. 撤掉 anon / authenticated / public 的 EXECUTE：它从 PostgREST 的对外函数
        清单里消失，枚举面彻底关闭。

   ⚠️ 与旧前端包共存是安全的（不是「会炸」）：撤权后旧 bundle 调它会拿到
   42501，而 `isEmailRegistered()` 的既有口径就是「查询失败 ⇒ { ok:false, registered:null }」，
   调用方据此**不显示徽标**（见 src/utils/api/auth-api.js 原注释）。
   旧包只是失去第 ① 屏的提前提示，不会出现红色报错或流程中断。

   ⚠️ 部署顺序依赖（必须与本仓库前端改动同批，见 Join 页第 ② 屏的会话桥接）：
   预检一旦失效，「这个邮箱已有主」就只能在**验证码/链接之后**由 checkSignupState 判定。
   而已注册邮箱走的是 `signInWithOtp` 的登录语义，GoTrue 发的是 `magic_link` 那封信
   （实测线上 `mailer_templates_magic_link_content` 仍是默认英文版、含 `{{ .ConfirmationURL }}`，
   而 `mailer_templates_confirmation_content` 已改成纯 `{{ .Token }}`）。
   所以配套要把 magic_link 模板也改成验证码口径，或让第 ② 屏能接住「用户点了链接」这条路径
   —— 后者已由前端实现，前者属线上配置变更，需单独确认。
   ============================================================ */

create or replace function public.is_email_registered(p_email text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  -- p_email 保留在签名里兼容历史调用；故意不读取、不查询、不分支。
  -- 老账号判定放在 OTP/链接之后，由本人会话读自己的 profiles.signup_completed_at
  -- （见 checkSignupState），那时已持有本人身份，不存在枚举面。
  return false;
end;
$$;

revoke all on function public.is_email_registered(text) from public;
revoke all on function public.is_email_registered(text) from anon, authenticated;

comment on function public.is_email_registered(text) is
  '已下线（2026120501）：恒 false 且无客户端授权，仅为兼容历史调用点保留定义。'
  '枚举面曾由 2026112602 声明关闭但实际未上线，本迁移才是真收口。'
  '新代码不要调用它 —— 前端预检已随本次收口一并删除。';

notify pgrst, 'reload schema';

commit;
