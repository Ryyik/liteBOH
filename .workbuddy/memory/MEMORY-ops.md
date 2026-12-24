# BOHLITE 分册规则：运维 / 云 / 页游
> 主文件是 `MEMORY.md`（常驻注入）。本册按需读取 —— 动 Supabase/EF/CI/Cloud+/图片列/游戏 时先读这里。

## Supabase / 网络
- ref `nplnlefdwfgtyimfkyih`；SMTP 走 Brevo（smtp-relay.brevo.com:587；key 90 天不活跃回收，探活 `POST /auth/v1/recover` 期待 200+`{}`；保活＝mail-keepalive EF + 每日巡检/每月兜底两条 pg_cron，运维单点 `scripts/mail-keepalive-ops.mjs`）。
- ⚠️ EF 部署：① **CLI（2026-10-16 实证）**：`supabase functions deploy <slug> --use-api` 本机可用（无 config.toml 也行，靠 `supabase/.temp/project-ref`）；部署前先 `functions download <slug>` + diff 校验部署面（plans/024 纪律）。② admin-API 路线见下条。`/secrets` GET 读回值 ≠ EF env。
- 🔵 **CLI 能力边界（2026-11-12 实测，别再笼统说「CLI 操作不了 Supabase」）**：
  · ✅ 走 `api.supabase.com` 的命令**全部可用**，且沙箱内直跑即可（`functions list/deploy/delete`、`projects list`、`secrets list` 均已实证）；
  · ❌ 走**数据库直连**的命令失败（`migration list/push`、`gen types` 报 `tls error (EOF)`）：`db.<ref>.supabase.co:5432` TCP 通但 TLS `unexpected eof`。
    🔴 **真因（2026-11-16 定论）：该域名根本没有公网 A 记录，不是代理/GFW/分流规则。**
    DoH 双查（AliDNS + Cloudflare）：`db.<ref>.supabase.co` = **NOERROR 但 Answer 为空**（只有 SOA）；
    随机 ref 的 `db.<rand>.supabase.co` = **NXDOMAIN** ⇒ 名字在 zone 内、只是没配地址（Supabase 已不再给直连库域名）。
    本机 fake-ip 把「无地址」答成 `198.18.0.x`，代理接住 TCP 后无处转发 → 才伪装成 `unexpected eof`。
    ⚠️ **开 VPN / 调分流规则一律无效**（2026-11-16 实测：VPN 下 HTTP 401 正常、pooler 5432 回 `S`，直连仍 12s 无回包）。
    ✅ 正确判据：`nc -z` 通 **不等于**可用；要发 PostgreSQL SSLRequest（8 字节：len=8 + code=80877103）看有无回包。
    ❌ **`openssl s_client -connect host:5432` 是无效测法**（Postgres 要先收 SSLRequest 才进 TLS），它对正常库也回 `unexpected eof`。
  · ✅ **迁移根本不需要 DB 连接**：`POST https://api.supabase.com/v1/projects/<ref>/database/query` + `Authorization: Bearer <sbp_ token>`
    可直接执行任意 SQL（2026-11-12 实测 `select 1` → `[{"ok":1}]` HTTP 201）。配合**手写 `schema_migrations` 记号**即为完整迁移通道，
    比 pooler/`--db-url` 少一步密码。（pooler 方案仍有效，但需 DB 密码；`supabase/.temp/pooler-url` 只存无密码串。）
- ⚠️ 本机→`*.supabase.co` **直连不通**（沙箱代理 TLS reset + 直连 reset；浏览器 / `api.supabase.com` / `api.siliconflow.cn` 均通）⇒ 触发 EF 与端到端冒烟走 **Management API + pg_net**：`select net.http_post(url:=…, body:=…::jsonb, headers:=…::jsonb, timeout_milliseconds:=120000)` → 轮询 `net._http_response where id=<request_id>`（status_code 非空即回）。**`x-` 头经 headers JSONB 实测可过**（`x-retrieval-sync-secret`，sync+search 双验证）—— 旧注记「x- 头过不了 pg_net→EF」不成立；若丢头先查 `net._http_response.error_msg`。
- 检索链路密钥（2026-10-16 已设）：`SILICON_CLOUD_API_KEY` + `BOH_AI_RETRIEVAL_SYNC_SECRET`（`boh-ai-forum-memory` 读同一把）；`boh-ai-retrieval` v33 = 提交树（重排默认 `BAAI/bge-reranker-v2-m3`）。
- ⚠️ **cron 通道函数必须 `verify_jwt=false`**（push-send / generate-forum-weekly-report / mail-keepalive / boh-ai-forum-memory v4 起均是）：cron 的 dispatch key 非 JWT，网关校验开会全量 401（`UNAUTHORIZED_INVALID_JWT_FORMAT`）。本仓库无 config.toml ⇒ **重部署这些函数必须显式 `--no-verify-jwt`**（2026-10-16 boh-ai-forum-memory 首部署漏带 ⇒ jobid 28 每晚 401，v4 已修）。论坛摄取冒烟实录：limit=12 → 11 扫 / 4 卡 / 1 超时；检索端到端 ✓（来源 `forum_memory`）。
- 部署脚本 `scripts/lib/supabase-admin-api.mjs` → `POST /functions/deploy?slug=<name>`（`slug` 是 **query 参数**，不传＝UUID slug→404；multipart 字段 `file`（单数）+`metadata`；`_shared/*` 依赖必须一起传；`verify_jwt` 沿用线上现值）。`api-key-vault` 依赖 `_shared/{cors,rate-limiter,supabase}.ts`。
- 迁移走 Management API + 手写 `schema_migrations`；凭据在钥匙串（剥 `go-keyring-base64:`）。撤 EXECUTE 用 `from anon,authenticated,public`；撤权优先于 drop；新表 grant anon+authenticated；RPC 静默失败＝审计表取 code。
- 🔴 **`profiles` 新增列 ⇒ 同一迁移里 `grant select` 与 `grant update` 都要写**（列级白名单见 2026110308）。漏 select 的表现不是「字段空」，而是「前端开关永久置灰 + 显示关闭」（2026-11-10 生日邮件事故：`birthday_mail_enabled` 只授了 UPDATE）。排查第一步查 `has_column_privilege('authenticated',…,'SELECT')`，别从组件状态反推。注意「表级权限在时，列级 `revoke select (列)` 静默无效」。

## 线上库性能 / 存储（2026-12-24 实测）
- 管理 API `read_only:false` 的写会话角色 = `postgres`；PG17 有 MAINTAIN，可对 owner=supabase_admin 的
  `net._http_response` 跑 `vacuum (full, analyze)`（146MB→536kB）；但**非 owner 的 `cron.job_run_details` 建索引报 42501**
  （只能 DML/vacuum）。迁移 `2026122401_db_perf_optimization`：删 12 冗余索引 + cron 守卫 + RLS 函数化 + 触发器收窄。
- RLS 管理员两把钥匙：`current_user_is_admin()` **只认 `role='admin'`**；历史策略里的 `role in ('admin','superadmin')`
  用 `current_user_is_admin_or_superadmin()`（2026122401 新增，只授 authenticated/service_role，不扩 anon 可执行面）。

## GitHub CI
- ⚠️ Dependabot 触发的 workflow 读不到 repository secrets（须 `gh secret list --app dependabot` 另配一套）；改 secrets 后要 `gh run rerun` 才验得到。
- ⚠️ `git push` SIGTERM(137) ≠ 失败 → 先 `git ls-remote origin main`。
- ⚠️ **`Connection closed by <fake-ip> port 443` = `IPQoS=lowdelay` 被中间设备丢包**（2026-10-28 定案，
  别再当「网络抖动」靠重试）：症状是 `ssh -T` 认证能过、443 TCP 也可连，一传数据就断，重试 6 次全败。
  修法是 `~/.ssh/config` 的 `Host github.com` 段加 `IPQoS none` ⇒ 一次就通。
  HTTPS 走 `github.com:443` 在本机**被 TLS 阻断**（`SSL_ERROR_SYSCALL`），只有 `ssh.github.com:443` 可用。
- ⚠️ **Actions 的 `run:` 默认是 `bash -e {0}`**：脚本里写 `set -uo pipefail` **不会**关掉 `-e`
  ⇒ 任何被判红的命令一失败就整段退出，`code=$?` / 日志输出 / 开 issue 全都不执行，
  表现是「只收到 exit code 1，零诊断信息」。要读子命令退出码必须**先 `set +e`**（2026-10-28 实证）。
- ⚠️ **schedule 的通知时间不能按 cron 反推**：`7 1 * * *` 实测 started_at 是 `06:48Z`（延迟 5h41m），
  查「为什么现在才通知」要看 `gh run view <id>` 的 started_at，别去改 cron。

## Cloud+（plans/023）
- 私密备份库：对外只有 token 分享/转帖子；底账(source='forum')禁单独删/公开；发帖→`backupPostImagesToCloud` 建底账（best-effort）；删帖删备份＝DB cascade。
- 相册排序：API 层 `entry_date desc, nullsFirst:false`（别按 updated_at 主排、别视图层补 sort）；多图贴 key＝`${entry.id}::${index}`（否则串图）。

## DB 图片（裂图重灾区）
- 图片列混存 `@/assets` 别名与 cloudinary 绝对地址（大陆不可达；`cdn.blockofhome.cn` 200）⇒ **统一走 `utils/db-image-url.js`**（resolveDb* 系列，顺序固定：先 getImageUrl 再改写）；只调 getImageUrl＝裂图。
- 已修：活动页/积分卡面/预设缩略图；**未修**：CommunityLotteries、Shop、头像框 9 处直绑。积分卡面 `c_limit` 不 `c_fill`。

## 页游 / 小游戏（src/games/）
- **不引 Phaser**（345KB gzip 与路由/无障碍冲突；「不好玩」是设计问题）；要渲染层用 **PixiJS v8**（~50KB，只做粒子/精灵，DOM 管 HUD）。
- ⚠️ 最易塌陷＝「所有玩法退化成同一条规则」：`new Set(kinds).size` 要等于机制数；断言写「达标⇒高档 / 不达标⇒fail」，不能调评分函数蒙。
- 四铁律：① 设计可达性先算（窗口穿越时间 ≥ 停留要求×1.6；互斥时间窗不重叠），单测看不出须显式断言区间关系；② 采样型机制（拖画轨迹）必须正方形归一化；③ absolute 元素显式确认定位祖先（`.machine-deck` 无 position ⇒ 捕获层落左上角盖订单条）；④ SVG 里不能放 HTML 按钮（恒 0 尺寸）。
- 布局禁 `transform: scale()` 响应式（改 Grid + clamp()）；「占屏比」会骗人 ⇒ 拆 UI chrome vs 玩法画面（后者主判据），断言直接测装置内部（SVG 实高）。
- ⚠️ **并行实体的状态容器必须以实体 id 为第一层 key**：`{[stepId]:state}` 被多单共用 ⇒ A 单 failed 污染 B 单，`canInteract()` 见 failed 直接 return ⇒ 切单完全无反应。
- ⚠️ **失败态必须能重置回可交互**（否则偶发失败＝永久卡死）；失败反馈**绝不能出现「下一步」**。两条都要写断言。
- ⚠️ **只在终态出现的空指针单测抓不到**（`createStepState(null)`）⇒ 靠 E2E 探针 +「撤掉修复确认重现」。
- ⚠️ E2E 判据：`doneCount` 在订单移除时重置为 0（`2→0` 假失败）⇒ 用 `activeStepIndex`；场景互相污染 ⇒ 每场景独立开页 + 调试钩子 `window.__cafeDebug.forceDrink(id)`（DEV 门控）。
- 护栏：probe:cafe-layout(21)、probe:cafe-mechanics(30+)、cafe-steps(23)、cafe-cat(13)、cafe-round(9)。

## 邮件链路保活（Brevo SMTP key 90 天不活跃会回收）
- 真源：`supabase/functions/mail-keepalive` + **两条** pg_cron（2026-10-27 改）：
  · `boh_mail_keepalive_watchdog`（`0 1 * * *` 每日，**主通道**）：命令里带
    `where coalesce(max(triggered_at) where ok, epoch) < now() - interval '21 days'`
    ⇒ 健康时不发信、失败次日自愈重试；90 天窗口 ≈ 90 次机会。
  · `boh_mail_keepalive_monthly`（`0 1 8 * *`，**jobid 24**，兜底）：巡检命令被写坏时日历仍响一次。
  口径常量 + SQL 生成器单源 `scripts/lib/mail-keepalive-policy.mjs`（`KEEPALIVE_STALE_DAYS=21`）。
- 运维：`npm run mail:verify`（12 项只读）/ `npm run mail:health`（异常 exit 1）/ `npm run mail:watchdog`（只重注册巡检，不轮换）。
- ⚠️ **cron 不在迁移里注册**（`2026100801_mail_keepalive.sql` 只建表），靠 `--cron` 把 token 烘焙进命令文本
  ⇒ token 轮换后**必须重跑 `--cron`**（它现在会**同时**重写两条 job）；只换一边 ⇒ 巡检天天 401。
- ⚠️ **固定日历不够**（2026-10-27 事故）：月度 job 上线 19 天 `cron.job_run_details` **0 条**（首排期 11-08），
  底账 9 行只 1 行真成功（手工打的）。「有没有生效」无从验证 = 比坏更危险。
- ⚠️ **告警不依赖邮件**：连败 2 次「真实尝试」⇒ 写 `profiles.role='admin'` 的 `type='system'` 站内信，
  `notifications` 的 `trg_notifications_enqueue_web_push` 自动排浏览器推送（去重 20h）。
  「真实尝试」用 `recipient <> ''` 区分 —— 鉴权失败留痕的 recipient 是空串（外部扫描器打的，别算成失败）。
- ✅ 已实测：pg_cron 的 `SPI_execute` **确实执行多语句命令**（`status=succeeded` / `return_message=INSERT 0 0`），
  不需要包 `DO $$`；阈值压 0 天真跑一次 → 底账 ok=true/200。
- ⚠️ **本机 DNS 解析不到 `*.supabase.co`**（HTTP 000 / ECONNRESET，`api.supabase.com` 正常）⇒ 不能本地直调 EF；
  端到端验证的做法：建**一次性 pg_cron 任务**（`to_char(now()+interval '2 minutes','MI HH24 DD MM')||' *'`，
  复用 job 命令原文，具体日期而非 `* * * * *` 兜底），跑完 `cron.unschedule`。
- WorkBuddy 侧的「邮件链路保活体检」自动化**已不存在**（记录停在 2026-10-01，automation list 为空），别再指望它兜底。

## 线上库「写」的可用通道（2026-11-02 实测，花了一轮才摸清）
- ❌ **MCP supabase 是只读角色**：任何 UPDATE 直接 `25006 cannot execute UPDATE in a read-only transaction`。
  它只能查（`has_table_privilege` 那套假阴性坑另见 MEMORY.md）。
- ❌ **`supabase db push` 在本机连不上库**：`db.<ref>.supabase.co` 被 fake-ip 解析到 `198.18.0.x`
  ⇒ `i/o timeout` / `TLS EOF`；**沙箱内外一样**，别以为是沙箱拦的。**换 VPN 也没用**（2026-11-16 定论：该域名
  公网**无 A 记录**，详见上方 Supabase/网络 条的 DoH 证据）。
  `supabase/.temp/pooler-url` 只有用户名没有密码，`~/.pgpass` 不存在，`SUPABASE_DB_PASSWORD` 未设。
  ⚠️ 因此 `check:db-lint`（`db lint --linked`）在本机**结构性不可用**，它只是「告警 + exit 0」降级成"跳过"；
  且线上 `plpgsql_check` 扩展**可装未装**（`pg_available_extensions` 有、`pg_extension` 无）⇒ 就算连接修好也会再撞一堵墙。
- ✅ **Management API `/v1/projects/{ref}/database/query` 可用（2026-11-02 复测翻案）**：
  keychain 里 `security find-generic-password -s "Supabase CLI" -a supabase -w` 现在是**真 PAT**
  （`go-keyring-base64:` 解出来 44 字符 `sbp_` 开头）⇒ 直接复用 `scripts/lib/supabase-admin-api.mjs`
  的 `runQuery()` 就能跑任意只读 SQL。**审计线上库一律走这条路，别再走「一次性 EF」那套重活。**
  （旧注记说它给的是 78 字符非 PAT、401，已过期；写/DDL 仍受 `read_only` 与角色限制，
  `set role authenticated` 会被 42501 拒，`list_forum_posts` 这类函数 mgmt-api 角色也 execute 不了 ⇒
  **跑不了带 RLS 的执行计划**，只能按策略文本静态推断。）
- ✅ **DDL 也能走同一条通道（2026-11-14 实测）**：`POST /v1/projects/{ref}/database/query`
  **不传 `read_only`（或传 false）就是可写会话** —— 整个迁移文件含 `begin;…commit;` 一次跑完，
  HTTP 201 + 空数组 `[]` 即成功。所以「线上推迁移」不需要 EF 那套重活。
  ⚠️ 但 `db push` 仍连不上库（同上 TLS EOF）⇒ **手工落库后必须自己补登记**
  `supabase_migrations.schema_migrations (version, name, statements)`，
  否则下次 `db push` 会认为它没跑过而重复执行。查「线上已应用到哪一版」=
  `select version, name from supabase_migrations.schema_migrations order by version desc`，
  再和 `ls supabase/migrations/*.sql` 对差集。
  （搬 DDL 时建议直接用 `scripts/lib/supabase-admin-api.mjs` 的 `runQuery({readOnly:false})`，
  别手搓 curl + 解 keychain。）
- ✅ **可用：一次性 Edge Function**。`supabase secrets set X=<值>` → 写个只认 `x-xxx-token` 头的小函数 →
  `supabase functions deploy <名> --no-verify-jwt` → `curl https://<ref>.supabase.co/functions/v1/<名>`（本次 HTTP 200，
  说明 EF 域名可达，旧笔记里「解析不到 *.supabase.co」只对 DB 主机成立）→ 跑完 `supabase functions delete <名> --yes`。
- ⚠️ **`supabase secrets unset` 会挂住被 SIGTERM**（本次连续三次都 137，沙箱外也一样）⇒ 一次性令牌的 secret
  会变成惰性残留（函数已删、令牌值已销毁，无实际风险）。要么建 EF 前就别用 secret，
  把令牌写死在函数体里（随函数一起删）。
