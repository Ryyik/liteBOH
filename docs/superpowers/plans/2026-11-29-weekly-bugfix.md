# 本周 46 个已验证 Bug 修复计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复 2026-11-29 复核仍全部存在的 46 个 Bug，并保留可复现的测试/探针证据。

**Architecture:** 按数据安全、共享组件、业务页面、全局壳和探针五个边界分批修复。每个任务先补失败测试或复用现有复现，再改最小根因；数据库/权限/Edge Function 只改本地 migration，不部署。

**Tech Stack:** Vue 3、Vite、Vitest、Playwright、PostgreSQL/Supabase migration、PGlite（仅本地复现，不新增依赖）。

**Spec:** `/tmp/boh-weekly-review-2026-11-29.md` 与 `/tmp/boh-bugfix-reverify.md`。

## Global Constraints

- 当前 HEAD `cc82531e`；46 项已在 2026-11-29 复核仍存在。BohField attrs 问题只修“id/class 重复绑定”，不再声称 paste 双触发。
- 不部署 Supabase migration、Edge Function、权限或 cron；只提交本地 SQL/源码。
- 不触碰并行会话未提交的 lite/APUS、hero、cors、auth-store 等文件；提交只 `git add <明确路径>`。
- 每个生产修复先有 RED：聚焦单测、真实浏览器复现或 PGlite 重放；无法持久化的复现脚本留在 `/tmp`，报告记录命令与输出。
- Playwright 使用 `channel:'chrome'` 与 direct-proxy 参数；单测禁止固定 tick，使用 `waitUntil`/`vi.waitFor`。
- 不新增 `!important`、不抬棘轮基线、不引入第二份 token/真源。
- 每任务一个明确提交，message 带 `fix(weekly-review)` 与对应域；提交后复跑该任务覆盖测试。

---

### Task 1: 认证邮箱、半成品清理与边缘采样安全

**Files:**
- Modify: `supabase/migrations/2026112602_email_registered_check.sql`
- Modify: `supabase/migrations/2026112507_cleanup_abandoned_signups.sql`
- Modify: `supabase/migrations/2026112504_signup_email_first_flow.sql`
- Modify: `supabase/migrations/2026112301_edge_probe_events.sql`
- Create: `supabase/migrations/2026112901_signup_username_retry.sql`（在 2026112505 之后恢复最终函数的重试，不重写已可能应用的历史迁移）
- Modify: `src/views/Join/index.vue`（管理员预览退出恢复真实表单）
- Modify: `AGENTS.md`（新增测试文件计数同步）
- Test: `tests/unit/db-review-regressions.test.js`（同时覆盖 2026112504→2026112505→2026112901 顺序链）
- Test: `tests/unit/auth-weekly-regressions.test.js`（新建，覆盖邮箱预检与预览退出）

**Interfaces:**
- Produces: `is_email_registered` 对 anon 不再返回存在性 oracle；未完成账号可继续 OTP；清理函数删除前重新校验且不级联删除用户内容；用户名并发冲突可重试；edge probe 不能靠轮换 client_key 绕过日上限。

- [ ] **Step 1: 写失败守卫**
  - 断言 anon 预检函数不返回 `auth.users.exists` 布尔。
  - 断言 cleanup 在 DELETE 前重新检查 `signup_completed_at`/密码/内容，且候选查询覆盖 `boh_cloud_entries` 等用户内容表。
  - 断言 `resolve_signup_username` 对唯一冲突有有限重试或返回可重试错误。
  - 断言 `record_edge_probe` 有服务端日上限/限流，不信任客户端 key 轮换。
  - 断言按顺序应用 2026112504→2026112505→2026112901 后，最终 `sync_profile_from_auth_user_insert` 仍有唯一冲突重试且保留 signup-bonus 修复。
  - 断言 cleanup 只排除 `signup_bonus` 等明确系统行，不整表排除 `points_transactions/notifications/forum_experience_awards/ai_token_reservations`。
  - 断言内容eligibility过滤发生在 `LIMIT` 之前，受保护候选不会饿死后续可清理候选。
  - 断言预览退出恢复真实表单，不再把旧污染行为写成期望。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/db-review-regressions.test.js tests/unit/auth-weekly-regressions.test.js`
  - 期望新增断言失败。
- [ ] **Step 3: 改 migration/auth API**
  - `is_email_registered` 对 anon 返回非 oracle 的稳定结果；老账号在 OTP 后由 `checkSignupState` 拦截。
  - cleanup 采用保守策略：DELETE 前在同一受控路径重筛；任何用户内容表有记录即跳过。不得依赖“只查 posts/comments”。
  - 用户名生成冲突时追加随机/数字后缀并重试有限次数。
  - `record_edge_probe` 增加服务端每日写入上限与频控；client_key 仅作为去重键，不能作为信任边界。
  - 新增 2026112901 migration，在 2026112505 之后重新定义最终 username retry 函数，保留 bonus 修复。
  - cleanup 改为只排除明确系统行；内容检查移到候选 LIMIT 之前，受保护账号不得阻断后续候选。
  - `adminPreviewJump` 前快照真实 `formData/currentStep/isDone`，`adminPreviewExit` 完整恢复；同步 `AGENTS.md` 测试数 428→429。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/boh-backend-review-pg/replay.mjs`：`cloud_entries` 不再为 0；TOCTOU 触发后用户仍存在；用户名第二次 INSERT 不再 23505；100 key 轮换不能产生 100 行。
  - 重跑 `/tmp/boh-backend-review-pg/email-oracle.mjs`：不存在与存在响应不可区分。
  - 重跑 auth repro：半成品账号不再第①屏锁死，预览退出恢复表单。
  - 按顺序重放 2026112504→2026112505→2026112901，断言最终函数无 23505 且 signup bonus 不回归。
  - `npm run check:doc-truth` 通过（429/429）。
  - passkey mock 项移交并行认证会话：其未提交 `tests/unit/auth-store.test.js` 已让当前工作区 44/44 通过，本线不提交该文件。
- [ ] **Step 5: 提交**
  - 只提交上述 migration、Join/auth/ordered-chain 测试与 `AGENTS.md`。

### Task 2: Xmas 后端生命周期与可见性

**Files:**
- Modify: `supabase/migrations/2026112302_xmas_exchange.sql`
- Modify: `AGENTS.md`（新增测试文件计数同步）
- Test: `tests/unit/xmas-exchange-contract.test.js`（新建）

**Interfaces:**
- Produces: 隐藏活动不返回参与者；重开/移除参与者清旧配对；单人揭晓写官方兜底并置 revealed。

- [ ] **Step 1: 写失败守卫**
  - roster 非管理员必须同时校验 `is_visible=true`。
  - admin save 重开活动或 remove participant 后，matches 必须清空/重抽。
  - `joined_count=1` 时生成 `b_user_id=null` 的官方兜底并置 `status='revealed'`。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/xmas-exchange-contract.test.js`
- [ ] **Step 3: 改 SQL**
  - 在 `xmas_roster` 的公开分支加可见性条件。
  - 在重开与移除路径同事务清理 matches，并让结果查询忽略已 left 参与者。
  - 将 `v_count < 2` 分支改为 0 人不足、1 人官方兜底。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/commerce-sql-repro/repro.mjs`：隐藏 roster 不泄露；重开新用户可参与；移除后不再匹配 left 用户；单人事件 revealed。
  - `npm run check:doc-truth` 通过（430/430）。
- [ ] **Step 5: 提交**
  - 只提交 migration、测试与 `AGENTS.md`。

### Task 3: 门禁注释假红

**Files:**
- Modify: `scripts/check-overlay-ratchet.mjs`
- Modify: `scripts/check-loader-ratchet.mjs`
- Modify: `AGENTS.md`（新增测试文件计数同步）
- Test: `tests/unit/overlay-ratchet.test.js`、`tests/unit/loader-ratchet.test.js`

**Interfaces:**
- Produces: 注释示例不计入真实违规。APUS/Lite 悬空命令移交并行 lite 会话，本线不移除其 `package.json` 命令或提交其未跟踪文件。

- [ ] **Step 1: 写失败测试**
  - 注释-only Vue/CSS fixture 不得计数。
  - `<style>` 内 CSS CDO/CDC 写法 `<!-- @keyframes real-spin {} -->` 不得被当 HTML 注释删除。
  - `<script>` 字符串中的 `<!--` / `-->` 不得吞掉后续模板真实违规。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/overlay-ratchet.test.js tests/unit/loader-ratchet.test.js`
- [ ] **Step 3: 修复**
  - 用 `@vue/compiler-sfc` 或等价上下文解析：overlay 只扫 template，loader 只扫 Vue `<style>` 块与独立 `.css`；HTML 注释只在 template 剥离，CSS 注释只在 style/css 剥离。
  - 保留真实 fixture 与新增假阴性 fixture 都会红/绿正确。
- [ ] **Step 4: 验证**
  - 两个 ratchet 的原 fixture 与注释 fixture 均符合预期。
  - `npm run check:doc-truth` 通过（432/432）。
  - APUS 干净构建项移交并行 lite 会话；本线不把其未跟踪文件纳入提交。
- [ ] **Step 5: 提交**
  - 只提交五个文件。

### Task 4: UI Kit 共享组件根因

**Files:**
- Modify: `src/components/ui/BohField.vue`
- Modify: `src/components/ui/BohToastHost.vue`
- Modify: `src/styles/common/tokens.css`
- Modify: `src/components/forum/ReportPostModal.vue`
- Modify: `src/components/forum/ReplyComposer.vue`
- Modify: `src/components/ui/BohImageLightbox.vue`
- Modify: `src/views/Forum/ForumMain.vue`
- Modify: `scripts/probes/probe-forum-image-viewer.mjs`
- Modify: `src/views/Shop/CheckoutSheet.vue`
- Test: `tests/unit/boh-ui-kit.test.js`
- Test: `tests/unit/shop-checkout-sheet.test.js`
- Test: `tests/unit/postdetail-modal-morph-guard.test.js`

**Interfaces:**
- Produces: BohField attrs 只落正确节点且 host input 看到新 model；Toast/Report 有独立高层 token；灯箱重置缩放并同步索引。

- [ ] **Step 1: 写失败守卫**
  - preserve/default 两种形态下 id 只出现 1 次、host class 只落根、paste 只落 control。
  - host `onInput` 调用时 `modelValue` 已更新。
  - Toast/Report z-index 高于父 modal；冷却按钮 disabled；open 时 zoom=1；翻页 emit `update:current-index`。
  - ForumMain 必须消费 `update:current-index`，否则从第 1 张翻到第 2 张后关闭，再点第 1 张会错误重开第 2 张。
  - 灯箱层级也使用单一 token，层级守卫读取真实 token 而非字面量。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/boh-ui-kit.test.js tests/unit/shop-checkout-sheet.test.js tests/unit/postdetail-modal-morph-guard.test.js`
- [ ] **Step 3: 修复**
  - BohField 拆分 rootAttrs/controlAttrs；默认档 class/style 留根，id/placeholder/onPaste 等留 control；preserve 档全部落原生根。
  - `onInput` 先 `emit('update:modelValue')` 再调用 host listener。
  - 新增 `--boh-z-toast` / `--boh-z-report` token 并消费。
  - ReplyComposer disabled 加入冷却态。
  - Lightbox `watch(open)` 重置 transform，并在 `showPrev/showNext` 后 emit 索引。
  - ForumMain 用 `@update:current-index="forumImageViewerIndex = $event"` 回写宿主索引。
  - 新增 `--boh-z-lightbox` token 并让灯箱与层级守卫共同消费。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/review-ui-kit-5173.mjs`：地址末字不再丢、id/class 不重复、Toast/Report 命中自身、冷却禁用、缩放回 1%。
  - `node scripts/probes/probe-shop-checkout.mjs`、`node scripts/probes/probe-forum-image-viewer.mjs`；Forum 探针新增“翻页→关闭→重开第 1 张仍为 1/3”断言。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 5: 数据管理对象页

**Files:**
- Modify: `src/views/DataManagement/DataAdmin.vue`
- Modify: `src/views/DataManagement/config/fields.js`
- Modify: `src/views/DataManagement/composables/useDataAdminValidation.js`
- Modify: `src/views/DataManagement/components/detail/DetailFields.vue`
- Modify: `AGENTS.md`（新增测试文件计数同步）
- Test: `tests/unit/data-admin-edit-wiring.test.js`
- Test: `tests/unit/data-admin-density.test.js`
- Test: `tests/unit/data-admin-validation.test.js`

**Interfaces:**
- Produces: 新增路由初始化默认值；礼物详情富化；历史 Plus 可保存；生日按真实日期校验。

- [ ] **Step 1: 写失败测试**
  - `products/new` 初次 watch 必须执行默认值初始化。
  - gifts detail 必须走列表同一富化链或补 username/address。
  - 未修改的历史 `plus` 值不因选项删除被拒。
  - `02-30` 禁止保存，空值清空月/日。
  - 非空但格式非法的生日草稿（如 `02-`）必须阻止保存，不得静默保存旧生日。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/data-admin-edit-wiring.test.js tests/unit/data-admin-density.test.js tests/unit/data-admin-validation.test.js`
- [ ] **Step 3: 修复**
  - 初始化 watch 加 `{ immediate:true }` 或路由进入时显式 `initCreateForm`。
  - detail 查询路径复用列表查询的 profile join 与地址富化逻辑，不新增第二份映射。
  - select 校验允许未修改的历史值，或保留 hidden legacy option。
  - 生日解析用 `new Date(year, month, 0).getDate()` 校验。
  - 详情组件跟踪生日草稿有效性；非空非法草稿置 invalid 并阻止保存，空草稿才清空模型。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/review-admin-runtime.mjs`：ID/分类有默认值、礼物用户名/地址可复制、Plus 可保存、`02-30` 不 PATCH。
  - `npm run check:doc-truth` 通过（433/433）。
- [ ] **Step 5: 提交**
  - 只提交上述文件与 `AGENTS.md`。

### Task 6: 论坛与消息关键链路

**Files:**
- Modify: `src/views/Forum/ForumMain.vue`
- Modify: `src/views/user-center/Messages/index.vue`
- Modify: `src/components/ui/BohDropdown.vue`
- Modify: `scripts/probes/probe-messages-select.mjs`
- Modify: `AGENTS.md`（新增测试文件计数同步）
- Test: `tests/unit/forum-review-regressions.test.js`
- Test: `tests/unit/messages-detail-ux.test.js`

**Interfaces:**
- Produces: 零评论保留展开态与 Composer；查看原文先守草稿；详情焦点陷阱覆盖 Teleport 下拉。

- [ ] **Step 1: 写失败测试**
  - 空评论数组不得删除 `expandedPostIds`。
  - `viewOriginalPost` 有草稿时必须先确认，取消不关闭。
  - 下拉打开时 Tab 不得落到 body/背景页。
  - 焦点陷阱只能纳入详情“更多”下拉自己的面板，不得吸入页面其他 `.boh-dropdown__panel`。
  - 增加真实浏览器探针：同时打开另一个无关下拉，Tab/Shift+Tab 仍只在详情与其更多菜单内循环。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/forum-review-regressions.test.js tests/unit/messages-detail-ux.test.js`
- [ ] **Step 3: 修复**
  - 空结果与失败都保留 expanded，Composer 常驻。
  - `viewOriginalPost` 改 async，先 `await confirmDiscardReply()`。
  - 焦点陷阱监听 detail overlay/document，并把 `.boh-dropdown__panel` 纳入可焦点集合。
  - BohDropdown 暴露 `panelRef`；Messages 给详情更多下拉绑定 ref，只把该实例面板纳入陷阱。
  - 扩展现有 `probe-messages-select.mjs`，用无关下拉作对照验证焦点不会逃逸。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/forum-repro.mjs` 与 `/tmp/forum-messages-repro.mjs`：零评论 composer=true；草稿确认出现；Tab 仍在 detail/dropdown。
  - `node scripts/probes/probe-messages-select.mjs` 覆盖无关下拉对照。
  - `npm run check:doc-truth` 通过（434/434）。
- [ ] **Step 5: 提交**
  - 只提交上述文件与 `AGENTS.md`。

### Task 7: Xmas 前端与商城探针

**Files:**
- Modify: `src/views/ChristmasGiftTree/composables/useXmasExchange.js`
- Modify: `src/views/ChristmasGiftTree/components/JoinSheet.vue`
- Modify: `src/views/ChristmasGiftTree/components/AdminDock.vue`
- Modify: `src/views/DataManagement/composables/useDialogFocusTrap.js`
- Modify: `src/views/AlertStyleEditor/index.vue`
- Modify: `src/views/Shop/ShopPaymentSuccessModal.vue`
- Modify: `scripts/probes/probe-shop-order-detail.mjs`
- Modify: `scripts/probes/probe-hero-lottery-picker.mjs`
- Test: `tests/unit/xmas-exchange.test.js`
- Test: `tests/unit/shop-payment-success-layer.test.js`

**Interfaces:**
- Produces: 网络失败不假报名；隐藏恢复重算；揭晓失败可重试；弹层滚锁/焦点；color input 用具体 hex；mask 作用域受限。

- [ ] **Step 1: 写失败测试**
  - `notReady=false` 的普通失败不得进入 local demo。
  - 隐藏→可见按服务端状态重算 phase。
  - reveal 失败保留错误态并提供重试。
  - 普通报名失败后的确认必须真正 refresh 并重试服务端。
  - 揭晓失败必须在页面显示 resultError 与重试按钮。
  - JoinSheet/AdminDock 使用共享 focus directive，closed details/空名单不得 Tab 逃逸。
  - color input 值不是 `var(...)`；payment mask 选择器包含自身 body。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/xmas-exchange.test.js tests/unit/shop-payment-success-layer.test.js`
- [ ] **Step 3: 修复**
  - 仅 `notReady===true` 允许演示；普通失败显示重试。
  - 成功可见 roster 后重算 phase；revealDue 增加结果重试。
  - unavailable 分支先 refresh 再按结果走 remote/demo；页面展示 resultError + retryResult 按钮。
  - 两个弹层改用共享 focus directive；`FOCUSABLE_SELECTOR` 增加 summary，隐藏控件过滤与焦点归还复用单源。
  - 两个弹层复用 `useBodyScrollLock` + `useDialogFocusTrap` 或 BohModal。
  - color input 绑定解析后的 hex；CSS 变量只用于预览输出。
  - `:global(.boh-modal__body)` 限定到 `.payment-success-body` 所属弹层。
  - 订单 G4 改判 token 合同；Hero 关闭等待改为条件等待。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/repro-xmas-review.mjs`、`/tmp/commerce-review-repro.mjs`、`/tmp/repro-alert-color.mjs`。
  - 增加 fail→refresh→remote retry、resultError 重试按钮、closed details/空名单 Tab 不逃逸与焦点归还的行为探针。
  - `PROBE_CHANNEL=chrome node scripts/probes/probe-shop-order-detail.mjs` 全绿；`node scripts/probes/probe-hero-lottery-picker.mjs` 全绿。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 8: 资料、搜索与内容页

**Files:**
- Modify: `src/views/Profile/ProfileMain.vue`
- Modify: `src/views/Profile/components/ProfileEditModal.vue`
- Modify: `src/views/Search/SearchPage.vue`
- Modify: `src/utils/api/site-search-api.ts`
- Test: `tests/unit/search-review-regressions.test.js`
- Test: `tests/unit/profile-ui-kit-hosts.test.js`

**Interfaces:**
- Produces: 裁切前关闭编辑弹窗；搜索优先片段与高亮；官方作者禁跳；成员失败可见。

- [ ] **Step 1: 写失败测试**
  - 编辑弹窗内选图必须先关编辑层。
  - `search_excerpt` 优先渲染并走 `splitMarks`。
  - 官方 post 作者 `profileClickable=false`。
  - profiles 500 时 `site-search-api` 不返回空数组，页面显示错误态。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/search-review-regressions.test.js tests/unit/profile-ui-kit-hosts.test.js`
- [ ] **Step 3: 修复**
  - 选图入口关闭 ProfileEditModal，裁切完成后按原状态恢复。
  - SearchPage 使用 `search_excerpt`，无片段时回退正文并高亮。
  - 复用 `isOfficialForumPost` 关闭官方作者跳转。
  - `site-search-api` 增加 strict 错误出口；SearchPage 渲染重试。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/review-content-proof.mjs`、`/tmp/review-search-actions-proof.mjs`。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 9: 全局壳、更新连续性与共享状态

**Files:**
- Modify: `src/main.js`
- Modify: `src/utils/update-continuity.js`
- Modify: `src/utils/version-checker.js`
- Modify: `src/composables/useSearchHistory.js`
- Modify: `src/App.vue`
- Modify: `src/components/BohIsland.vue`
- Modify: `scripts/island-smoke.mjs`
- Test: `tests/unit/update-continuity.test.js`
- Test: `tests/unit/search-history.test.js`
- Test: `tests/unit/boh-island-lifecycle.test.js`

**Interfaces:**
- Produces: 已 consume 的滚动现场在 hard reset 后仍可恢复；搜索历史模块级单例；hideAmbient 快捷键不复用泄漏状态。

- [ ] **Step 1: 写失败测试**
  - `resumeUpdateContinuity()` 后 hard reset 保留原 `scrollY`。
  - 两个 `useSearchHistory()` 实例共享同一响应式状态。
  - hideAmbient 时 Mod+K 不打开，或返回后立即渲染 open 卡片。
  - 增加完整 consume→hard-reset capture→resume 的滚动恢复行为测试，并在终端路径清理 consumed fallback。
  - `island-smoke.mjs` 覆盖初始 open 与 hideAmbient→快捷键→返回路径。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/update-continuity.test.js tests/unit/search-history.test.js tests/unit/boh-island-lifecycle.test.js`
- [ ] **Step 3: 修复**
  - hard reset 前把已 consume 现场存入内存恢复快照，失败时回写。
  - `useSearchHistory` 改为模块级 ref/state，所有消费者同步。
  - hideAmbient 分支禁止打开并复位单例，或 BohIsland watcher 加 `immediate:true` 并处理初始 open。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/weekly-review-shell-repro.mjs` 与 AI 岛诊断脚本。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 10: 导航、设置搜索与宠物/左栏探针

**Files:**
- Modify: `src/components/UnifiedNavbar/index.vue`
- Modify: `src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue`
- Modify: `scripts/probes/probe-boh-pet-portrait.mjs`
- Modify: `scripts/probes/probe-rail-landing.mjs`
- Test: `tests/unit/unified-nav-lifecycle.test.js`
- Test: `tests/unit/settings-search-field.test.js`

**Interfaces:**
- Produces: matchMedia listener 卸载；设置搜索保留 40px 原生输入契约；探针偏好在所有 context 初始化。

- [ ] **Step 1: 写失败测试**
  - 五次挂载/卸载后 active landscape listener=0。
  - `.gs-search-input` 仍是原生 input，高度≤40px。
  - 宠物横屏 context 启用 petEnabled；左栏探针读取 token 或当前 `#f0f0f0`。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/unified-nav-lifecycle.test.js tests/unit/settings-search-field.test.js`
- [ ] **Step 3: 修复**
  - 命名 `onLandscapeChange`，`onUnmounted` removeEventListener。
  - ProfileSettingsPanel BohField 加 `preserve` 与 `aria-label`。
  - 两个探针补 context initScript / 更新色值判据。
- [ ] **Step 4: 验证**
  - 重跑 `/tmp/live-review-nav-listener.mjs`、`/tmp/live-review-settings-search.mjs`。
  - `BASE=http://[::1]:5173 node scripts/probes/probe-boh-pet-portrait.mjs`、`BASE=http://[::1]:5173 node scripts/probes/probe-rail-landing.mjs` 全绿。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 12: 42501 与明确处罚业务码归一化

**Files:**
- Modify: `src/utils/request-core.js`
- Test: `tests/unit/request-core.test.js`

**Interfaces:**
- Produces: 普通 RLS 42501 → `FORBIDDEN`；明确 `USER_BANNED` / `USER_MUTED` 业务码才映射处罚；`AUTH_EXPIRED` 优先级不变。

- [ ] **Step 1: 写失败测试**
  - 普通 42501 断言 `FORBIDDEN` 与“当前账号无权执行此操作”。
  - 明确 `USER_BANNED` / `USER_MUTED` 断言保留对应业务码。
  - 增加直接结构化 `code='USER_BANNED'/'USER_MUTED'` 用例。
  - 增加 `NOT_USER_BANNED` 等反例，禁止子串误判。
  - 42501+401/JWT expired 仍断言 `AUTH_EXPIRED`。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/request-core.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - 拆分普通权限拒绝与处罚业务码映射；全仓搜索 `USER_BANNED_OR_MUTED` 消费点并移除失效分支。
- [ ] **Step 4: 验证**
  - 重跑聚焦测试与 `/tmp/boh-attachment-repro.mjs` 的 T1 输出。
- [ ] **Step 5: 提交**
  - 只提交两个文件。

### Task 13: 会话失效清理受保护页面

**Files:**
- Modify: `src/stores/auth.ts`
- Modify: `src/views/PhotoAlbums/index.vue`
- Modify: `src/views/PhotoAlbumEditor/index.vue`
- Modify: `src/views/Camera/index.vue`
- Modify: `src/components/NotificationSettings/index.vue`
- Modify: `scripts/probes/probe-auth-expiry-feedback.mjs`（新建）
- Test: `tests/unit/auth-session-expiry.test.js`（新建）
- Test: `tests/unit/auth-signout-pii-cleanup.test.js`

**Interfaces:**
- Produces: 登录态失效后私密数组、编辑器、相机与通知开关清零，并显示“会话已过期，请重新登录”，不渲染空态。

- [ ] **Step 1: 写失败测试**
  - 模拟 `SIGNED_OUT` / session missing，断言 albums、editor、camera、notification 私密状态清空。
  - 断言过期态可见且空态不可见。
  - 已过期时挂载不得加载私密数据/启动相机；重登后必须重新初始化。
  - 过期前发出的迟到请求不得回写私密状态。
  - 显式 SIGNED_OUT 即使本地 auth 已清空也必须发布过期信号；reset 在同步信号后 await 完成。
  - 增加摄影集列表/编辑器/相机关闭/通知禁用的真实浏览器流程。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/auth-session-expiry.test.js tests/unit/auth-signout-pii-cleanup.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - auth store 提供会话失效序号/事件；受保护页面监听并清理本地数据、关闭编辑器、停止相机。
  - watcher 使用 immediate 或挂载 guard； authenticated 恢复时重新 load/setup。
  - 请求 generation 在 expiry 时递增，迟到响应丢弃；显式登出独立发布 expiry，再 await resetState。
  - 通知设置读取失败/失效时开关未知且禁用，与 Task 19 的错误态实现共用状态。
- [ ] **Step 4: 验证**
  - 重跑附件浏览器脚本 T2；真实 DOM 不再显示私密影集操作。
  - 新增 `probe-auth-expiry-feedback.mjs` 覆盖已过期挂载、迟到请求、重登恢复、相机停止与通知禁用。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 14: 点赞失败反馈与登录后续动作

**Files:**
- Create: `src/utils/login-intent.js`
- Modify: `src/views/PostDetail/PostDetailMain.vue`
- Modify: `src/views/Login/index.vue`
- Modify: `src/composables/useCampaigns.js`
- Modify: `scripts/probes/probe-login-intent.mjs`（新建）
- Test: `tests/unit/login-intent.test.js`（新建）
- Test: `tests/unit/login-redirect.test.js`
- Test: `tests/unit/forum-toggle-like-23505.test.js`

**Interfaces:**
- Produces: 白名单登录意图可记忆/消费/清除；游客动作登录后回到确认或安全重试；`AUTH_EXPIRED` 提示重登，普通失败显示具体错误。

- [ ] **Step 1: 写失败测试**
  - 点赞 `AUTH_EXPIRED` 必须打开登录/重登反馈；网络错误必须 toast 且可重试。
  - 游客点赞登录后只恢复一次安全动作；关闭登录框清除意图。
  - 危险动作不自动执行。
  - 活动报名意图只能消费一次；多个同帖实例不得重复执行 like/follow。
  - 先完成目标路由导航，再派发意图；无消费者时明确清理，不得静默丢失。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/login-intent.test.js tests/unit/login-redirect.test.js tests/unit/forum-toggle-like-23505.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - 新增白名单意图工具，接入点赞、关注、回复、活动报名、订阅选择。
  - 意图事件携带唯一 id，消费者用 `claimLoginIntent(id)` 做一次性认领；Login 只负责导航与派发，不再由 campaign 二次 consume。
  - `router.replace(target)` 后等待目标视图挂载再派发；无消费者时清理意图并记录可诊断状态。
- [ ] **Step 4: 验证**
  - 重跑附件 T3 输出与相关聚焦测试。
  - 新增 `probe-login-intent.mjs`：验证活动报名只执行一次、两个同帖监听器只执行一次、关闭登录清理、跳转后消费者收到意图。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 15: 积分卡写入提交边界

**Files:**
- Modify: `src/views/user-center/UserSpace/UserSpaceMain.vue`
- Modify: `src/stores/auth.ts`
- Modify: `scripts/probes/probe-points-card-image.mjs`
- Test: `tests/unit/points-card-preset-regression.test.js`

**Interfaces:**
- Produces: RPC 成功后 refresh 失败只提示“已保存，刷新失败”，不得删除云端图/预设或误报上传/兑换失败。

- [ ] **Step 1: 写失败测试**
  - 故障注入 create/use RPC 成功 + refresh 抛错，断言不调用 cloud cleanup / delete preset。
  - redeem RPC 成功 + refresh 抛错，断言不进入兑换失败分支。
  - 真实 `refreshCurrentUserProfile()` 吞错/无会话时必须返回可判别结果，宿主据此显示“已保存，刷新失败”，不得误报成功。
  - `probe-points-card-image.mjs` 必须修复 fake-login/数据播种，使自定义卡面路径真实可达并通过。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/points-card-preset-regression.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - 上传、应用预设、兑换三处在 RPC 成功即标记 committed；外层 catch 只在未提交时回滚。
  - refresh 失败用直接 RPC 结果更新本地并显示可重试状态。
  - `refreshCurrentUserProfile` 返回 `{ok:boolean, reason?}`；upload/apply/redeem 检查失败结果，session 缺失不显示成功。
  - 修复积分卡探针的登录/资料/卡面数据播种，建立可通过基线。
- [ ] **Step 4: 验证**
  - 重跑附件 T4；`node scripts/probes/probe-points-card-image.mjs`。
- [ ] **Step 5: 提交**
  - 只提交两个文件。

### Task 16: 默认地址切换一致性（仅前端，不新增远端 RPC）

**Files:**
- Modify: `src/components/AddressManager.vue`
- Modify: `src/views/Shop/ShopAccountPanel.vue`
- Test: `tests/unit/address-default-consistency.test.js`（新建）
- Test: `tests/unit/shop-address-parse.test.js`

**Interfaces:**
- Produces: clear 失败不继续 set；set 失败显式恢复旧默认或准确报告当前无默认；不得忽略 clear error 后提示成功。

- [ ] **Step 1: 写失败测试**
  - clear 失败：不得写 set-new，不得提示成功。
  - set 失败：尝试恢复旧默认，状态与提示一致。
  - 默认快照必须来自当前数据库状态，包含目标自身；已默认地址应安全 no-op。
  - clear/rollback 抛错都要归一为结构化结果；保存为默认失败也要补偿。
  - reload 失败不得显示与 UI 不一致的成功/恢复提示。
  - 测试覆盖无旧默认、当前默认、stale snapshot、clear/restore reject、reload failure。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/address-default-consistency.test.js tests/unit/shop-address-parse.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - `clearDefaultOthers` 检查 error 并抛出；`setDefaultAddress` 保存旧默认快照，失败补偿。
  - 快照从数据库当前状态获取；clear/rollback 异常归一；save-as-default 走同一补偿状态机。
  - reload 失败显式报告并用已验证本地状态 reconciliation，不静默成功。
- [ ] **Step 4: 验证**
  - 重跑附件 T5；`node scripts/probes/probe-shop-checkout.mjs`。
- [ ] **Step 5: 提交**
  - 只提交上述文件；不执行数据库部署。

### Task 17: 破坏性操作确认与恢复

**Files:**
- Modify: `src/views/user-center/UserSpace/UserSpaceMain.vue`
- Modify: `src/views/Shop/ShopAccountPanel.vue`
- Modify: `src/views/Forum/components/PostComposer.vue`
- Modify: `src/views/Shop/OrderDetailSheet.vue`
- Test: `tests/unit/destructive-action-confirm.test.js`（新建）
- Test: `tests/unit/shop-order-cancel.test.js`

**Interfaces:**
- Produces: 删除预设/地址/清图前有对象与后果确认；取消订单确认说明积分/现金/关闭后果；已有 AddressManager 确认不重复造轮子。

- [ ] **Step 1: 写失败测试**
  - delete preset / ShopAccount delete address / clear-images 在确认前不得调用删除。
  - 清图确认必须准确说明逐图配文会随图片清除，不得承诺保留。
  - 预设确认包含可区分序号/预览/当前使用状态。
  - 取消订单武装后确认文案包含退款/现金/关闭后果，且积分退款只在实际支付积分时出现。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/destructive-action-confirm.test.js tests/unit/shop-order-cancel.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - 缺失入口接 `useConfirmDialog`；清图显示数量与配文保留策略；订单确认补说明。
  - 清图文案改为“标题/正文保留，逐图配文清除”；预设确认带序号或预览；订单积分退款按 paymentMode/points 实付派生。
  - 增加 confirm/cancel 执行行为与 points-only/combined/rmb-only/lottery 文案测试。
- [ ] **Step 4: 验证**
  - 重跑附件 T6；`node scripts/probes/probe-composer-image-strip.mjs`、`PROBE_CHANNEL=chrome node scripts/probes/probe-shop-order-detail.mjs`。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 18: 社区与内容异步错误态

**Files:**
- Modify: `src/views/Profile/ProfileMain.vue`
- Modify: `src/views/PostDetail/PostDetailMain.vue`
- Modify: `src/views/PostDetail/components/CommentThread.vue`
- Modify: `src/composables/useCampaigns.js`
- Modify: `src/composables/useActivities.js`
- Modify: `src/composables/useNews.js`
- Modify: `src/views/Search/SearchPage.vue`
- Modify: `src/config/site-search-sources.ts`
- Modify: `src/utils/api/site-search-api.ts`
- Modify: `src/views/Newsroom/NewsDetailPage.vue`
- Modify: `src/views/activities/ActivitiesList.vue`
- Modify: `scripts/probes/probe-forum-search.mjs`
- Modify: `scripts/probes/probe-profile-ui-kit-hosts.mjs`
- Test: `tests/unit/search-review-regressions.test.js`
- Test: `tests/unit/community-error-states.test.js`（新建）

**Interfaces:**
- Produces: 请求失败显示 error+retry，不再伪装 empty；评论有真实总数时失败不显示“暂无评论”；新闻 action 使用 `action-text`；活动筛选空态语义清晰。

- [ ] **Step 1: 写失败测试**
  - Profile 三 tab、comments、campaigns、news 500 时不渲染空态。
  - Search members 500 保留 error；NewsDetail EmptyState 渲染动作按钮。
  - 无 `search_excerpt` 的正文回退必须按查询词高亮。
  - 头像 FileReader 失败/中止必须恢复编辑弹窗并给出错误反馈。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/search-review-regressions.test.js tests/unit/community-error-states.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - 消费端读取现有 error ref；失败保留上次成功数据并显示重试。
  - CommentThread 区分 loading/error/empty；SearchPage 接 strict error。
  - `action-label` 改 `action-text`；活动空态明确“往期活动无匹配”。
  - 导出并复用 `markMatches`，正文回退先标记查询词再 `splitMarks`。
  - FileReader 增加 `onerror/onabort`，恢复 `showEditModal` 并显示可读错误。
- [ ] **Step 4: 验证**
  - 重跑附件 T8/T10；`node scripts/probes/probe-forum-search.mjs`、`node scripts/probes/probe-activities-images.mjs`、`node scripts/probes/probe-campaign-ui.mjs`。
  - `probe-forum-search.mjs` 增加无 excerpt 的正文高亮断言；`probe-profile-ui-kit-hosts.mjs` 增加 FileReader 失败恢复断言。
- [ ] **Step 5: 提交**
  - 只提交上述文件；成员搜索部分与 Task 8 合并，不重复实现。

### Task 19: 商城、设置与后台异步错误态

**Files:**
- Modify: `src/views/Shop/OrderPanel.vue`
- Modify: `src/utils/api/shop-orders-api.js`
- Modify: `src/utils/api/push-api.js`
- Modify: `src/components/NotificationSettings/index.vue`
- Modify: `src/views/ShopConsole/index.vue`
- Modify: `src/views/DataManagement/components/FulfillmentWorkbench.vue`
- Test: `tests/unit/commerce-error-states.test.js`（新建）
- Test: `tests/unit/notification-settings-state.test.js`（新建）

**Interfaces:**
- Produces: 订单/商品读取失败不显示空态；通知设置失败时未知且禁用；批量保存汇总成功/失败；履约错误脱敏分类。

- [ ] **Step 1: 写失败测试**
  - orders 500 → error+retry；notification 500 → switches disabled/unknown；ShopConsole load 500 → error。
  - batch save 部分成功 → “成功 N / 失败 M”与失败项。
  - OrderPanel 必须消费 `fetchMyOrders()` 返回的 `error`，失败不得显示空态。
  - Push 配置/订阅查询失败必须返回可识别错误，通知开关保持未知且禁用。
  - 履约动作 API 保留 status/code，401/403/5xx/离线分类不得默认全为 OFFLINE。
  - 通知重试期间保持 unknown/disabled；批量部分成功必须刷新成功项并失效缓存；`saveAll` 用 finally 复位。
  - 商品加载失败时不显示“选择一个商品开始编辑”。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/commerce-error-states.test.js tests/unit/notification-settings-state.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - 列表保留 error ref；通知设置加载失败不写默认值。
  - OrderPanel 检查返回 error；Push API 传播失败；履约 API 保留错误元数据。
  - ShopConsole 部分保存后统一 reload/invalidate，`saveAll` finally 复位；加载失败隐藏选择空态。
  - ShopConsole 批量保存逐项收集结果；Fulfillment 展示脱敏 code/message 与 401/403/offline/5xx。
- [ ] **Step 4: 验证**
  - 重跑附件 T9；`node scripts/probes/probe-shop-checkout.mjs`、`node scripts/probes/probe-shop-admin-orders.mjs`、`node scripts/probes/probe-admin-sidebar-settings-style.mjs`。
  - 扩展现有探针/行为测试覆盖订单 500、Push 500、履约 401/403/5xx、通知重试禁用、部分保存刷新与 finally 复位。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 20: 全局反馈、对话框与表单可访问性

**Files:**
- Modify: `src/components/ui/BohToastHost.vue`
- Modify: `src/components/ui/boh-toast-controller.js`
- Modify: `src/components/AdminConfirmModal.vue`
- Modify: `src/components/CommonAlertModal.vue`
- Modify: `src/components/AddressManager.vue`
- Modify: `src/views/Forum/components/PostComposer.vue`
- Test: `tests/unit/confirm-dialog-focus.test.js`（新建）
- Test: `tests/unit/common-alert-modal.test.js`（新建）
- Test: `tests/unit/global-feedback.test.js`（新建）
- Test: `tests/unit/address-form-a11y.test.js`（新建）

**Interfaces:**
- Produces: Toast 长消息换行、全语义可关闭、错误常驻/≥6s；CommonAlert/AdminConfirm 有焦点圈定与归还；地址 dirty 关闭与字段错误可访问。

- [ ] **Step 1: 写失败测试**
  - toast info/warn 有 dismiss，错误默认 sticky/≥6s，长消息不 nowrap 截断。
  - CommonAlert role/aria/Esc/scroll lock/focus trap；AdminConfirm 默认取消、关闭归还。
  - Address dirty close 确认；错误字段 `aria-invalid/aria-describedby` 且首错聚焦。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/confirm-dialog-focus.test.js tests/unit/common-alert-modal.test.js tests/unit/global-feedback.test.js tests/unit/address-form-a11y.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - Toast 层级沿用 Task 4 的 `--boh-z-toast`，不重复新增 token。
  - 两个对话框复用 `createDialogFocusTrapDirective/useDialogFocusTrap` 与 `useBodyScrollLock`。
  - 地址表单加 dirty snapshot、字段错误与聚焦；图片 UI 展示 `uploadError` 具体原因。
- [ ] **Step 4: 验证**
  - 重跑附件 T11/T12/T13；`node scripts/probes/probe-composer-image-stall.mjs`、`node scripts/probes/probe-shop-checkout.mjs`。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 21: 游客流程与权益文案

**Files:**
- Modify: `src/views/Gift/index.vue`
- Modify: `src/views/activities/components/ActivitySignupSection.vue`
- Modify: `src/composables/useCampaigns.js`
- Modify: `src/views/Bolek/Bolek/components/BolekSettingsPanel.vue`
- Test: `tests/unit/guest-flow.test.js`（新建）
- Test: `tests/unit/bolek-settings-panel.test.js`

**Interfaces:**
- Produces: `/gift` 明确历史展示且游客不能启动假抽奖；活动游客有“去登录”并接 Task 14 意图；unlimited 不显示每日重置。

- [ ] **Step 1: 写失败测试**
  - Gift 历史标签存在，游客点击不进入开奖动画。
  - 活动游客按钮“去登录”打开登录，登录后回确认步骤。
  - `quotaIsUnlimited` 为真时 tier note 不含“明日 0:00 自动重置”。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/guest-flow.test.js tests/unit/bolek-settings-panel.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - Gift 文案/动作改历史展示；ActivitySignup 复用登录意图。
  - Bolek tier note 按 `quotaIsUnlimited` 分支并复用 `quotaDisplay`。
- [ ] **Step 4: 验证**
  - 重跑附件 T14/T15；`npm run probe:ai-panels`、`node scripts/probes/probe-bolek-quota-percent.mjs`。
- [ ] **Step 5: 提交**
  - 只提交上述文件。

### Task 22: BohTag 交互/关闭嵌套按钮修复

**Files:**
- Modify: `src/components/ui/BohTag.vue`
- Test: `tests/unit/boh-ui-kit.test.js`

**Interfaces:**
- Produces: `interactive + closable` 不再出现 `<button>` 嵌套 `<button>`；主操作与关闭操作分别可聚焦、可键盘访问，事件不串。

- [ ] **Step 1: 写失败测试**
  - 挂载 `interactive + closable`，断言 `button button` 数量为 0。
  - 点击主区域只 emit click；点击关闭只 emit close 且不 emit click。
- [ ] **Step 2: 运行 RED**
  - `./node_modules/.bin/vitest run tests/unit/boh-ui-kit.test.js --pool=forks`
- [ ] **Step 3: 修复**
  - closable 档改用非交互根容器，主操作与关闭钮作为兄弟按钮；保留静态/仅交互形态。
- [ ] **Step 4: 验证**
  - 重跑 BohTag runtime proof 与聚焦测试。
- [ ] **Step 5: 提交**
  - 只提交两个文件。

### Task 23: 更新两个过时后台探针

**Files:**
- Modify: `scripts/probes/probe-data-admin-detail.mjs`
- Modify: `scripts/probes/probe-data-admin-density.mjs`

**Interfaces:**
- Produces: 探针匹配当前 BohButton 与 users/gifts 紧凑行 DOM，不再因旧选择器/旧表格假红。

- [ ] **Step 1: 复现 RED**
  - `BASE=http://localhost:5173 node scripts/probes/probe-data-admin-detail.mjs`：旧 `.btn-primary` 超时。
  - `BASE=http://localhost:5173 node scripts/probes/probe-data-admin-density.mjs --strict`：旧 `thead/tbody tr` 断言失败。
- [ ] **Step 2: 更新探针**
  - detail 保存按钮选择器改为 `.boh-btn--primary`，其余流程保持。
  - density 改测当前 `.mobile-row-card` / `.mobile-row`：容器 top ≤240、首屏完整可见行 ≥10、标准行高 74±1px、至少一个 `.collection-chip` 的 display/visibility/opacity 正常且矩形与视口相交、无横向溢出；删除不存在的 thead/tab 旧断言。
- [ ] **Step 3: 验证**
  - 两个探针均 exit 0；反证：把保存选择器改回 `.btn-primary` 或把行高断言改成 42，探针必须红。
- [ ] **Step 4: 提交**
  - 只提交两个探针。

### Task 24: 全量回归与收口

**Files:**
- Modify: `docs/superpowers/plans/2026-11-29-weekly-bugfix.md`
- Modify: `docs/未完成任务清单.md`（如本轮状态需要交接）

- [ ] **Step 1: 跑全量**
  - `npm run verify`
  - `npm run build:ci`
  - 本计划所有专项探针与 `/tmp` 复现脚本。
- [ ] **Step 2: 检查棘轮**
  - `npm run check:ratchets`
  - 任何新增 warning/基线上升先归因，禁止抬基线掩盖。
- [ ] **Step 3: 更新计划状态**
  - 每任务记录 commit、RED/GREEN、探针计数、日期 2026-11-29。
- [ ] **Step 4: 最终审查**
  - 派一次 whole-branch reviewer 检查 46 项是否逐项闭环；Important 未闭环不得宣称完成。
- [ ] **Step 5: 提交收口文档**
  - 只提交明确文档路径；不部署远端。
