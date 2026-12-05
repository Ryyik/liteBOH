-- 2026120505_revoke_anon_on_db_internal_helpers.sql
-- 关掉 5 个「anon 可达但前端一个调用点都没有」的函数入口。
--
-- `npm run security:anon-check` 现在是红的，新增面正是这 5 个（实测日期 2026-12-05）：
--   birthday_wishes_force_author_name / check_forum_image_quota /
--   enforce_birthday_change_limit / image_daily_limit / image_post_limit
-- 判据：`node scripts/check-anon-execute.mjs` → exit 1，列出上述 5 条 `+ 函数`。
--
-- 它们的 anon 权限**不是谁显式 grant 的**，是 PG 对新建函数默认授 PUBLIC EXECUTE、
-- 而这几条迁移忘了收权。ACL 实测形如
-- `{=X/postgres, postgres=X, authenticated=X, service_role=X}`，
-- 第一项空 grantee = PUBLIC，anon 作为其成员继承 —— 所以 `revoke ... from public`
-- 就把 anon 关掉了（再点名 anon 是防御性的，两种来源都能盖住）。
--
-- ── 为什么不是全部撤成 {postgres, service_role} ─────────────────────
-- 前 3 个是触发器函数（函数体引用 `new` / `old`、无参数）。PostgreSQL 只在
-- `create trigger` 时检查触发函数的 EXECUTE，触发时按表权限走，因此撤掉
-- authenticated 理论上无影响 —— 但**这块库上没有任何一个先例可以自证**：
-- `select ... from pg_trigger where proacl not like '%=X/postgres%' and not like '%anon%'`
-- 返回 0 行（实测日期 2026-12-05），意味着线上从没撤过任何一个触发器函数。
-- 收益（关掉一个游客调用会立刻报「new is not defined」的入口）对风险
-- （生日一年一次的限制静默失效、论坛图片配额闸静默放行、祝福作者名不再同步）
-- 完全不对称，故这 3 个只撤 public + anon，保留 authenticated。
--
-- 后 2 个撤干净，依据是实测而非推断：
--   · `image_post_limit` / `image_daily_limit` 的 `prosecdef = false`（SECURITY INVOKER）；
--   · 它们的两个调用方 `image_quota_status`、`check_forum_image_quota` 的
--     `prosecdef = true` 且 owner = postgres ⇒ 内部调用按 owner 的权限求值，
--     与发起请求的角色无关；
--   · `src/` 全文检索这两个函数名：0 个 RPC 调用点（只有注释提到触发器）。
-- 判据：`select proname, prosecdef from pg_proc where proname in
--   ('image_quota_status','check_forum_image_quota','image_post_limit','image_daily_limit')`
--   → true, true, false, false。实测日期 2026-12-05。
--
-- 撤销后必须冒烟的三条路径（都在 `authenticated` 侧，见文件末尾说明）：
--   改生日、论坛发图、订阅页配额面板。

revoke execute on function public.birthday_wishes_force_author_name() from public, anon;
revoke execute on function public.check_forum_image_quota() from public, anon;
revoke execute on function public.enforce_birthday_change_limit() from public, anon;

revoke all on function public.image_daily_limit(p_tier text) from public, anon, authenticated;
revoke all on function public.image_post_limit(p_tier text) from public, anon, authenticated;

notify pgrst, 'reload schema';
