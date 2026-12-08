# UserSpace 完整壳抽离 · 设计与迁移计划

> 状态：执行中（渐进 Strangler）
> 提出：2026-12-08
> 决策来源：用户选定「丙 完整壳抽离」+「面板自持数据 + store 共享」+「先壳后岛」+「暴力大重写但增量可回退按块提交」
> 研究依据：只读分解蓝图（4316 行逐段归类，见下「附录速查」）

## 0. 目标

把 `UserSpaceMain.vue`（4316 行 God 组件）重构为：

- **`UserSpaceShell`**：持久外框 = 导航（竖屏底栏 ⇄ 横屏左栏，单一公共组件）+ 全局浮层（alert / 裁剪 / 关注）+ 3 个隐藏文件 input。
- **`useUserSpaceController`**：tab 注册表 + `currentTab` + `?tab=` 路由同步 + **统一**转场/滚动/KeepAlive 策略。
- **各 tab 独立 panel（自持数据）**：Community / Posts / Assets / Messages / Settings。
- **跨 tab 共享进 store**：`userStats` / `cloudUsage`（复用 authStore / notification / themeManager）。

终极体验目标：**导航常驻不抖、内容切换零重建、规则全一致**。

## 1. 关键决策

- 数据归属：**panel 自持本 tab 数据与取数；跨 tab 共享（userInfo/主题/未读/stats/cloud）进 store**。
- 路由：**保留现有 `?tab=` query 深链契约，不改成 RouterView 子路由**（ia 探针 + 一堆 compat redirect 依赖它）。`?view/?panel/?group/?section/?setting` 等各 tab 内部深链随 panel 下沉。
- `points-card` 数据**收回 `AssetsHubPanel` 自持**（assets 与 settings 复用同一组件，当前因复用被 lift 到父层 → 删 7 props + 7 event + ~350 行）。

## 2. 目标组件树

```
UserSpaceMain.vue            → 薄装配：挂 Shell + 转发 $attrs，保留 defineOptions name=UserSpacePage
└─ UserSpaceShell.vue        ← SHELL：持久导航 + 全局浮层 + 3 file input
   ├─ UserSpaceNav.vue       ← 单一公共导航（内部渲染 SideRail / BottomNav）
   ├─ 内容出口（注册表选中 panel，单一 <Transition>）
   │   ├─ CommunityPanel / PostsPanel / AssetsPanel / MessagesPanel / SettingsPanel
   ├─ CommonAlertModal / AvatarCropModal / FollowListModal
   └─ slot#official
composables/useUserSpaceController.js   ← 注册表 + currentTab + 转场/滚动 + ?tab= 同步
composables/useUserSpaceUploads.js      ← 裁剪 + 头像/背景/卡面上传链（跨 tab 唯一一份）
stores/  useUserSpaceStatsStore / useCloudUsageStore
```

## 3. 迁移顺序（每步独立可提交、可回退；每步后跑 verify + 对应探针）

| 步 | 内容 | 风险要点 |
|---|---|---|
| **S0a** | 抽 `UserSpaceNav`（SideRail + BottomNav 合一个公共件，DOM 同级） | 两套选中指示器不可合并（底栏 CSS 变量 / 左栏 JS translateY）；CSS 选择器不要依赖父子组合器 |
| **S0b** | 抽 `UserSpaceShell`（导航 + 全局浮层 + 3 input）+ `useUserSpaceUploads` | 根 `.user-space-page` 的 `data-theme`/`tab-transition-*`/`tab-no-replay`/`community-tab-active` 与 `pageRootRef` 别丢；`syncUserspaceNavHeight` 依赖 `#unified-nav-container` |
| **S1** | 抽 `useUserSpaceController`（转场/滚动/路由统一，**最险**） | 见 §4 风险 2/3/4/5 |
| S2 | 抽 `CommunityPanel`（触点 4，最易） | 发布会话闸门 `await dismissComposerSession` 先收再导航 |
| S3 | 抽 `AssetsPanel`（触点 15×2，收回 points-card 自持） | `?panel=` 挂载前归位顺序；hub↔sponsor 禁用 `mode=out-in` |
| S4 | 抽 `MessagesPanel` | `isMessagesInboxActive` 含 `route.name==='UserSpace'`；直达需 `ensureNotificationStore` |
| S5 | 抽 `SettingsPanel`（触点 47，**最难**） | 两栏断点 + `body.is-rail-compact` 的 activated/deactivated；内层 `mode=out-in` 保 v-if 卸载停轮询 |
| S6 | 收敛 stats/cloud store，删除 UserSpaceMain 残余 | points 三处展示的刷新时机 |

## 4. 必须逐条守护的坑（迁移 checklist）

1. **KeepAlive 三条逐字对齐**：路由 `meta.keepAlive/keepAliveName:'UserSpacePage'` = `index.vue` `defineOptions({name})`；所有 `route.*` watch 须 `if (route.name!=='UserSpace') return`（否则后台被别的 query 改写 → 返回重播动画/滚动复位）。
2. **转场时长不一致**：`switchTab` 用 340ms 且清 `tabTransitionDirection`；`watch(route.query.tab)` 硬编码 170ms 且**不清**方向 → 统一为单值。
3. **tabNoReplay 永久挂类**（命中后直到卸载），禁止 `.tab-no-replay * { animation:none }`。
4. **多层 query**（tab/view/panel/group/section/setting/assistant）真源分散 4 个函数；收敛 6 条 watch 一条都别丢；`panel` 被 assets 与 settings 共用，切 tab 互清。
5. **切页双触发取数**：`switchTab` 直调 + route watch 各一次，靠 5s 合并窗 / inflight 闸兜底，拆分后各 store 自带 dedupe。
6. **composer 会话闸门**：`dismissComposerSession()` 必须 `await` 后再导航。
7. **通知未读**：`notificationStoreRef` 是 setup 快照，直达 messages 需 `ensureNotificationStore()`。
8. **登录守卫是「假」的**：`resolveAccessibleTab` 第二参 `{promptLogin}` 被忽略 → 真正拦截靠各 panel 模板 `v-if="!isLoggedIn"` + 路由 `meta.requiresLogin`。
9. **preload 预取**：`preloadUserSpaceTab` 各 tab choreography；`profileStylesReady` 就绪门冷启动不能白屏。
10. **全局副作用**：`themeManager.addListener` / `body.is-rail-compact` / `--userspace-nav-h` 岛高实测，搬壳别丢注册注销；`isSettingsWideViewport` 是 useSettingsChrome 单例，别新建第二个 ref。
11. **两套选中指示器不可合并**（底栏 CSS 变量 / 左栏 JS translateY）。
12. **上传/裁剪浮层跨 tab 唯一一份**（头像/背景/卡面共用），勿在 panel 内复制。
13. **`assetsSection` vs settings 内嵌 assets 语义不同**（`openAssetsHub` vs `jumpWithSection('settings','assets')`），不合并入口。
14. **`profileContentTab` 双通道**（受控 prop `requestedContentTab` + `content-tab-change`）。

## 5. 验收

- 每步 `npm run verify`；改 UI/布局加 `probe-user-space-ia`（91 断言）、`probe-userspace-switch`（节点重建应趋零）、`probe-userspace-pages`（逐页）、`probe-rail-more-menu` / `probe-bottom-nav-collapse`（导航）。
- 先 `npm run format` 再 verify（钩子会改写被提交的文件）。

## 附录 · 蓝图速查（顶层声明归类摘要）

- 顶层计数：`ref` 45 / `computed` 32 / `watch` 17 / `reactive` 6 / `shallowRef` 3 / `shallowReactive` 2 / `markRaw` 1；函数 136。
- SHELL≈30 项（主题/浮层/上传链/岛高/alert）、CTRL≈35 项（切换/路由/滚动/转场）、CROSS-SHARED≈15 项（stats/cloud/user 派生/hide*）。
- 取数归属：posts=`fetchProfileContent/loadMoreProfilePosts/fetchActivityHeatmap/deleteProfilePost`+`useProfileImpressions`；assets=`loadLedger/loadTier/loadSubscription`+积分卡五连；settings=`loadFollowMailPrefs`+子页自取；messages=AsyncMessages+建议岛；community=ForumSectionShell+CommunityTab；跨 tab store=`fetchUserStats/fetchAggregatedUserSpaceSummary`→statsStore、`fetchCloudPlusUsage/fetchCloudEntriesForWorks`→cloudStore。
- 完整蓝图原文见研究会话产出（4316 行逐段行号归类），本文件为其仓内沉淀版。

## 6. 运行期验证方法（fake-login，2026-12-08 打通）

UserSpace 各页需登录才渲染，无头浏览器默认进不去。已封装可复用注入：
`scripts/probes/lib/fake-login.mjs`（`injectLogin / ensureLogin / gotoLoggedIn / isLoggedIn`）——
拿 `#app.__vue_app__.config.globalProperties.$pinia`，把 `auth.isLoggedIn/isInitialized=true` + `userInfo`
注入（AGENTS 口径：**注入 pinia，勿种 `sb-*-auth-token`**）。
⚠️ auth store 有 ~2 分钟会话心跳，无真实 session 会把 isLoggedIn 打回 false ⇒ 每次测量前 `ensureLogin` 幂等补打。
局限：无真实 token ⇒ 后端请求 401/42501。可验证**壳 / 导航 / 切换 / 前端 Vue warn**；**不能**验证真实数据内容。
S0a 已用它实测：左栏 6 项、逐 tab 切换 `.user-space-page` 存活、**0 条 Vue warn**。

## 7. 收尾阶段（用户 2026-12-08 追加）：逐 tab 屎山扫描 + 规范化

S0–S6 抽取完成后，对**每个子 tab**（社群 / 空间(作品·回复·印象) / 资产 / 消息 / 设置各三级页）逐页做「屎山扫描」：
拆过长逻辑与超大文件（`check:structure` 已示警 `AssetsHubPanel.css` 2308 行、`ProfileMain.vue` 2557 行等）、
收敛隐式状态、统一命名/结构/注释、清死代码。每 tab 独立扫描 → 独立提交 → `npm run verify` + 对应探针（fake-login 可运行时核验渲染/交互/无 Vue warn）。目标：逻辑清晰、规则一致、内容规范。
