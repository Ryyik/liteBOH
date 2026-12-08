# UserSpace「社群 / 内容」子 tab 屎山扫描（只读审计）

- 审计对象：`ForumSectionShell`（分区壳）、`CommunityTab`（成员面板）、`ForumMain`（4515+ 行的论坛主体）、`forum-sections.ts`、`useWeeklyCheckin.js`、`useForumTopCards.js`、`UserSpaceMain.vue` 的 community 段
- 仓库：`/Users/ryyik/Documents/BOHLITEForMacLatest/BOHLITEBeta2.5`
- 方式：只读静态阅读 + `grep` 交叉验证；**未跑任何 npm / 构建 / 探针**，凡需要运行期确认的结论都标了「待探针」
- 行号均为当前工作树实测（`sed -n` / `grep -n` 复核）

规模实测（`wc -l` / `wc -c`）：

| 文件 | 行数 | 备注 |
| --- | --- | --- |
| `src/views/Forum/ForumMain.vue` | 4476 | 271 个顶层 `const/let`，68 个 `ref()` |
| `src/views/user-center/UserSpace/UserSpaceMain.vue` | 4307 | community 段约 120 行 |
| `src/views/user-center/UserSpace/styles/shell-community.css` | 2907 | CommunityTab 的**全部**样式都在这 |
| `src/views/user-center/UserSpace/components/CommunityTab.vue` | 752 | 无 `<style>`、无 `defineEmits` |
| `src/views/user-center/UserSpace/components/CommunityTab.vue` 的 CSS 归属 | — | 唯一消费者是页面级 CSS（见 §8.5） |
| `src/views/Forum/styles/*.css` | 7 个文件 | 合计 163,830 B；ForumMain 直接 `@import` 其中 6 个 = 150,934 B ≈ 147KB 源 CSS |

---

## 1. 超大文件 / 单组件职责过多

**1.1 ForumMain.vue 是「一个组件一个应用」（高）**
`src/views/Forum/ForumMain.vue:1-3616`（script）+ `:3618-4312`（template）。同一个 `<script setup>` 里同时承担：

- 数据层：`fetchForumData`（2325-2481，含 code 里自述的「预发参数必须逐字一致」契约）、`hydrateOfficialPostKinds`（2131-2182）、快照读写（2184-2205）
- 虚拟滚动接线（429-454）、无限滚动哨兵、下拉刷新（1551-1580）
- 草稿三态：local / 实时暂存 / 云端（800-1255，约 450 行）+ 跨实例广播（831-908）
- 图片管线接线（3556-3581）、发布队列接线（3585-3615）
- 限流冷却（1257-1342）、弹窗体系（自建 confirm 2514-2573 + CommonAlertModal + island）
- 分享岛（3447-3484）、举报（3382-3423）、引用转发（3486-3508）、影集阅读层（1456-1466）
- 搜索层接线（3245-3275）、问博莱克（3285-3336）、广告插流（456-513）、主题/周年皮肤（248-267）
- body 滚动锁（1734-1745）、8 条全局 window 监听（1665-1676）

建议：把「草稿」「弹窗/确认」「分享·举报·转发」「广告插流」四块按现有 `composables/` 约定继续外搬，模板拆成 `FeedList` / `ComposerHost` / `Dialogs`；先做「草稿」这块（边界最清晰、已有 450 行注释护栏）。

**1.2 ForumMain 独占论坛全部 CSS（中）**
`src/views/Forum/ForumMain.vue:4314-4324` 三个 `<style scoped>` 块 `@import` 了 `base/composer/feed/replies-responsive/drawers-skeletons/anniversary` 六个文件（150,934 B ≈ 147KB）。`base.css` 头注释自己承认这些是「多组件共享的 scoped @import」。也就是说任何改论坛样式的改动都表现为「改 ForumMain 里一行 import」。建议按域拆：`feed.css` 跟帖子流、`composer.css` 跟 `PostComposer`，让样式跟着组件行李走（本次审计最典型的「归属错位」）。

**1.3 CommunityTab.vue 承担 11 件事（中）**
`CommunityTab.vue:302-752`：成员列表 + 搜索防抖 + 四档筛选 + 桌面分页 + 移动无限滚动 + 最近生日 + 在线态 + 等级/头像框 + 主题彩蛋 + 30s 轮询 + TTL 缓存。建议拆 `MemberList` / `MemberToolbar` / `BirthdayAside`，缓存与轮询外搬成 `useCommunityMembers`。

**1.4 UserSpaceMain.vue 自身 4307 行（中）**
community 相关部分：壳挂载（39-57）、发布会话闸门（768-772）、分区↔URL 映射（1065-1105、1243-1288）、tab 滚动恢复（1015-1037）、follow 弹窗（2591-2660，实际是死代码，见 2.8）。建议随 S1a 的壳抽离把 community 段整块搬到 `useCommunityShellHost()`。

---

## 2. 死代码 / 未被引用的导出与状态

**2.1 `?view=album` 深链已失效，注释在撒谎（高）**
`src/config/forum-sections.ts:38-41` 注释断言「id 'album' 仍留在 FORUM_SECTION_IDS 里」；但 `:55-58` 的 `FORUM_SECTION_IDS` 是 `FORUM_SECTION_ITEMS.map(id)` + `'activity'`，而 `FORUM_SECTION_ITEMS`（35-51）**没有 album**。后果：`resolveForumSection('album')` 返回 `'latest'`（`:79-80`）；`ForumSectionShell.vue:162-164` 的 `section` 永远不可能是 album ⇒ `externalFeed` 永远不可能是 album ⇒ `ForumMain.vue:292/1928/2379` 的 `albumOnlyFeed` 整条分支不可达（首页 `Home/index.vue:210` 与 UserSpace 同源，一样失效）。
建议：要么把 `'album'` 加回 `FORUM_SECTION_IDS`（并补 `FORUM_SECTION_ITEMS` 注释说明是隐藏席），要么删掉 album 的 feed 分支与注释二选一——现在是「注释说能用、代码说不能用」。

**2.2 `feedMode` 是恒定值，7 处守卫恒真/恒假（中）**
`ForumMain.vue:289` 定义，全文 10 处赋值**全部写 `'posts'`**（589/1412/1877/1940 + `composables/useForumFeedQuery.js:47,57,69,77,199,224,254`）。于是 `ForumMain.vue:1406、2196、4081、4088、4095` 与 `composables/useForumVirtualFeed.js:90` 的 `feedMode === 'posts' / !== 'posts'` 全是死条件。建议整体删除该 ref（连带 `buildForumReturnState` 里的字段与 watch 依赖）。

**2.3 `isMobile` ref 只写不读（中）**
`ForumMain.vue:1345-1357`：`MOBILE_BREAKPOINT`/`isMobile` 只被 `updateMobileStatus` 写入，模板与脚本零读取（`isMobileComposerOpen`/`isLandscapeViewport` 才是真在用的）。`updateMobileStatus` 真正的价值是刷新 `isLandscapeViewport`。建议删 `isMobile`，函数改名 `refreshViewportFlags`。

**2.4 空的 Teleport（低）** `ForumMain.vue:4126` `<Teleport to="body"> </Teleport>`。

**2.5 重复且孤立的注释块（低）** `ForumMain.vue:184-190` 与 `:192-194` 是同一段「BohForumAnswerCard 必须懒加载」的近逐字副本，第二份没有对应声明。

**2.6 注释掉的旧实现（低）** `ForumMain.vue:811-812、1197-1199、1242-1243、1663-1664、1781-1782、1897-1903`——已删定时器的五段墓碑，共约 30 行。

**2.7 `section-change` 事件无消费者（低）**
`ForumSectionShell.vue:159` 声明、`:248` 每次切分区 emit；`grep` 全仓 `@section-change` 零命中。建议删除（`update:section` 已足够）。

**2.8 成员面板的「关注/粉丝」弹窗整块是死功能（高）**
`ForumSectionShell.vue:105-107` 监听 `AsyncCommunity` 的 `@switch-tab` / `@open-follow-modal` 并向上转发；但 `CommunityTab.vue` 全文件**没有 `defineEmits`、没有一处 `emit(`**（grep 零命中）。因此 UserSpaceMain 的接线 `UserSpaceMain.vue:50-51` → `openUserFollowModal`（2591-2660）→ 模板 `FollowListModal`（473-482）整条链永不触发。
建议：确认产品是否还需要这条入口——需要就在 CommunityTab 行内补「粉丝/关注」按钮并补 emit；不需要就删 `openUserFollowModal` + `followListModal` + `FollowListModal` 引用 + shell 的两条转发。

**2.9 `useForumTopCards.load` 从未被调用（低）** `composables/useForumTopCards.js:115` 导出 `load`，`ForumSectionShell.vue:204` 只解构 `cards/dismiss`。

**2.10 `badge-loading` 分支恒不可达（低）**
`CommunityTab.vue:45-47` 位于 `v-else`（骨架分支是 `:9` 的 `isLoadingCommunity && !hasLoadedCommunity`），因此 `isLoadingCommunity && !hasLoadedCommunity` 在 v-else 内必为 false，`badge-loading` class 与那个三元永远走另一支。

**2.11 三条带 `!important` 的孤儿选择器（低）**
`styles/shell-community.css:577（.forum-content-area）、:581（.forum-feed）`：这两个 class 在全仓库模板中不存在（ForumMain 用的是 `.forum-container`/`.posts-feed`），`grep` 只在 CSS 里命中。

**2.12 与实际 DOM 不符的选择器（低）** `shell-community.css:2137` `.community-main-col .community-users-list > .community-filter-tabs`——筛选 tab 实际在 `.community-tools` 里（`CommunityTab.vue:75-120`）。

**2.13 与基础态重复的媒体查询（低）** `Forum/styles/base.css:196-219`：基础已是 `grid-template-columns: minmax(0,1fr)`，`@media (max-width:1023px)` 再写一遍 `1fr` 是周报侧栏退场后的残留。

---

## 3. 重复逻辑与重复 CSS

**3.1 封禁/禁言拦截复制了 5 份，文案各不相同（中）**
`ForumMain.vue:2664-2690`（发帖）与 `:3069-3100`（回复）是同一段 if/else 的近逐字副本（仅「发帖/回复」两字不同）；另外 `PostDetailMain.vue:1976`、`router/index.ts:178`、`stores/auth.ts:418-445/806` 各有一份。建议抽 `utils/moderation/assertCanPost(userInfo, action)` 单源返回 `{blocked, title, message}`。

**3.2 三个「编辑器是否脏」判据并存（中）**
`ForumMain.vue:1202-1207 hasUnsavedChanges()`（只看有没有字）、`:871-872 isEditorDirty()`（对比草稿+暂存）、`:856-865 draftMatchesEditor()`（适配层）。`closeMobileComposer`（1486）用第一个、`handleBeforeUnload`（1226）用第二个——两条离开路径语义不同，这正是 2026-10-18「无故弹保存草稿」事故的同源病灶。建议只保留 `isEditorDirty` 一个对外判据。

**3.3 草稿三层存储互相交错（中）**
`ForumMain.vue:800-1255`：localStorage 正式草稿 + 实时暂存（`autosave`）+ 云端 `forum_post_drafts`，三条读写路径与「墓碑」「待同步标记」在同一个 450 行区块里互相判优先级（1079-1151）。建议收敛成 `useForumDraftStore`（单一状态机：local|autosave|cloud → 当前权威值），宿主只读结果。

**3.4 `boh_profile_sync` 事件 payload 在 3 处各拼一遍（中）**
`ForumMain.vue:2581-2592 emitProfileSync`、`ForumSectionShell.vue:192-198`（内联 `new CustomEvent`）、`PostDetailMain.vue:837`。三处都要记得带 `reason`/`at`，`ProfileMain.vue:2531` 是唯一监听方。建议 `utils/profile-sync.js` 导出 `emitProfileSync(payload)`。

**3.5 CommunityTab 的「取数三分支」里 append 逻辑写三遍（中）**
`CommunityTab.vue:523-530`（缓存命中）、`:539-548`（force+缓存）、`:576-583`（网络）三段的 `shouldAppend ? [...旧, ...新去重] : next` + 写 total 逻辑近逐字重复。建议抽 `mergeUsers(nextUsers)`。

**3.6 暗色样式两套策略并存（中）**
`.user-item` 同时定义在 `shell-community.css`（页面内 `.user-space-page[data-theme='dark']` 写法，例如 :1586、:1362-1398）与 `styles/themes/user-space-dark.css`、`user-center-dark.css`，加上 `CommunityBirthdayList.vue:79+` 的 scoped 一份——同一组件的暗色规则散在 4 个文件。建议统一走 theme 文件（与 `check:dark-tokens` 同口径）。

**3.7 图片条 CSS 散在 5 处（低）**
`.image-post-thumb-shell`：`styles/feed.css:461`、`replies-responsive.css:1102/1237/1307`、`themes/forum-dark.css:638-649`、`ForumMain.vue:4471`（`.is-failed-mark`）。

**3.8 `.boh-avatar-wrap` 定义 4 份（低）** `styles/common/avatar-frame.css`、`components/forum/ReplyIdentityRow.vue`、`views/PostDetail/style.scoped.css`、`UserSpace/styles/profile-base.css`。

**3.9 断点 768 各写一次（中）**
`CommunityTab.vue:355`（初始化）与 `:669`（resize）写 `window.innerWidth <= 768`，`ForumMain.vue:1345` 再写一份 `MOBILE_BREAKPOINT = 768`；而仓库已有单源 `utils/forum-viewport.js`。建议社区侧改用同一单源（至少用同一个常量）。

**3.10 签到入口两颗，横屏同屏并存（中）**
`ForumSectionShell.vue:12-25` 的 `.section-checkin`（`v-if="isLoggedIn"`，无视口条件）+ `ForumToolbar.vue:99-111` 的 `.toolbar-checkin-inline`；而 `ForumMain.vue:3670-3671` 的 toolbar 条件是 `!embedded || isLandscapeViewport`。ForumSectionShell 恒渲染 SegmentTabs（`SegmentTabs.vue:2`），`shell-community.css` 也没有任何 landscape 隐藏规则 ⇒ 横屏（≥1024，两宿主都是 embedded=true）会出现两颗「签到」。这与搜索入口的处置口径相反（放大镜在横屏被隐藏，见 `ForumSectionShell.vue:36-38`）。建议给 `.section-checkin` 加与放大镜同源的 `v-if="!isLandscapeView"`。

**3.11 `SECTION_DEFAULTS.community` 手写 `'latest'`（低）**
`UserSpaceMain.vue:941-945` 复刻了 `FORUM_DEFAULT_SECTION`（`forum-sections.ts:61`）的值，改默认落点要动两处。建议 `community: FORUM_DEFAULT_SECTION`。

---

## 4. 隐式 / 全局状态与副作用

**4.1 `data-boh-nav-returning` 只设不摘，注释说法不成立（中）**
`ForumMain.vue:203-205` 在 setup 同步给 `<html>` 打 `dataset.bohNavReturning='1'`；`styles/feed.css:1375` 的注释与 `ForumMain.vue:1800` 的注释都声称「卸载时摘掉」，但 `onUnmounted`（1764-1816）里没有任何 `delete dataset.bohNavReturning`，`grep -rn bohNavReturning src/` 只有一处写入、零处删除。后果：**只要本次会话内做过一次应用内导航，此后所有论坛挂载都永久跳过入场动画**（属性跟着 documentElement 活到刷新）。建议在 `onUnmounted` 补 `delete document.documentElement.dataset.bohNavReturning`，或改成每次 setup 先删再按需设。

**4.2 8 条全局 window 监听 + 3 个裸字符串自定义事件，无注册表（中）**
`ForumMain.vue:1665-1676` 注册、`:1785-1793` 逐一注销：`boh_forum_refresh_request`（生产者 `components/UnifiedNavbar/index.vue:938`）、`boh:forum-post-deleted`、`boh:forum-post-updated`、`beforeunload`、`pagehide`、`FORUM_POST_DRAFT_CHANGE_EVENT`、`resize`、`orientationchange`。事件名分散在生产/消费两侧，改名靠全局搜索。建议集中到 `utils/forum-events.js` 导出常量 + `emit/handle` 对。

**4.3 `sessionStorage` 一次性交接 key 硬编码两处（中）**
写：`views/user-center/Cloud+/CloudPlusMain.vue:4020`（`'boh-cloud-convert-draft'`）；读+删：`ForumMain.vue:736-738`。任一侧改名就静默失效（表现为「从 Cloud+ 转帖子没反应」）。建议抽常量到 `utils/forum-draft-handoff.js`。

**4.4 localStorage 直写绕过 storage 模块（低）**
`composables/useForumTopCards.js:16/25/43/98` 直接 `localStorage.getItem/setItem`（key 来自 `forum-top-card-model.js`），而同页另一套草稿走 `useForumPostDraftStorage`（带 try/catch、版本、UID 前缀的封装）。建议统一走 storage 封装。

**4.5 主题变更不响应（中）**
`CommunityTab.vue:327-331` 在 setup 读一次 `themeManager.getTheme()` / `getPreference()` 存成 ref，**没有** `themeManager.addListener`；对比 `ForumMain.vue:1635` 注册、`:1778` 注销。后果：停在成员面板时切亮/暗或切主题，`isHomeCatActive`（决定 `HomeCatMascot` 是否出现）不更新，直到重挂载。建议补 listener 或改用 `themeManager` 的响应式出口。

**4.6 30s 轮询无视 keepAlive 失活（中）**
`CommunityTab.vue:385-405` 起 `setInterval(30s)`，只在 `onUnmounted`（682-691）清；UserSpace 是 keepAlive 路由，切到底栏其它 tab 走的是 `onDeactivated`（本文件没有该钩子）⇒ 成员面板已不可见仍每 30s 打一次 `getProfilesPage`。建议 `onDeactivated` 停表、`onActivated` 重启（与 ForumMain `onActivated/onDeactivated` 同款）。

**4.7 setup 期间同步发网络请求（低）**
`ForumSectionShell.vue:221` 在 setup 顶层 `if (section.value === FORUM_DEFAULT_SECTION) prefetchForumFirstPage()`；`composables/useForumTopCards.js:111-113` 的 `onMounted` 里 `load()` 还会发 `listForumCardItems()`——**且与当前分区无关**（section 是 members/official 时照样拉卡片清单）。建议 `load` 仅在 feed 分区触发。

**4.8 全局闩锁（低，已有注释）** `UserSpaceMain.vue:980-988` `window.__bohUserSpaceTabReplayed`；`components/UserSpaceBottomNav.vue:129-132` `window.__bohBottomNavHasEntered`。属已知折衷（模块级变量会被双 import 路径复制），建议至少集中到 `utils/session-latches.js` 命名空间。

---

## 5. 命名 / 结构不一致

**5.1 三处注释、三种「席位数」（中，会误导下一个人）**
- `config/forum-sections.ts:35-51` 实际 5 席（official/latest/following/news/members）
- `ForumSectionShell.vue:116` 写「七席 = 官方 / 最新 / 关注 / 新闻 / **活动** / 成员 / **印象**」
- `UserSpaceMain.vue:858-859` 写「六席（官方/最新/关注/新闻/**活动**/成员）」
活动席已撤、印象席已移出（`ForumSectionShell.vue:99-102` 自己写着）。三处注释与真源全部对不上。

**5.2 组件名与职责不符（低）** `CommunityTab.vue` 实为「成员面板」（成员列表 + 生日），不承载任何 tab 语义；`ForumSectionShell` 的「Shell」在中文语境里也读不出「分区壳」。建议 `MemberDirectoryPanel` / `ForumSectionHost`。

**5.3 视口判据四套写法（中）**
`ForumMain.vue:1346 isMobile`、`CommunityTab.vue:355 isMobileLayout`、`ForumSectionShell.vue:169 isLandscapeView`、`ForumMain.vue:427 isLandscapeViewport`。后两者同源（`forum-viewport.js`）但命名不同；前两者各算各的。

**5.4 `props.` 前缀混用（低）** `ForumMain.vue:3671` 用 `props.embedded`，同模板 `:3623` 用 `embedded`；`:3674` 又用 `hasSignedThisWeek`。同一模板三种写法。

**5.5 分区变更双通道（低）** `ForumSectionShell.vue:152-160` 同时 `update:section`（v-model）与 `section-change`（无消费者，见 2.7）；`selectSection`（237-241）只 emit 前者，watch（243-251）只 emit 后者——两个通道的触发时机不同（点击 vs 状态变化）。

**5.6 状态来源写法不一（低）** `ForumSectionShell.vue:175` 用 `computed(() => authStore.userInfo)`；`CommunityTab.vue:325` 用 `storeToRefs`；`ForumMain.vue:211` 用 `const { userInfo } = authStore`（直接解构）。`AGENTS.md` 的硬规则要求走 `storeToRefs()`，ForumMain 是例外（因 `userInfo` 是 `reactive` 对象、就地 mutate 才不会失效，`stores/auth.ts:149` 实测如此）——建议在 ForumMain 就近写一行注释说明「这里是有意直取，因为 store 改造用 reactive 就地赋值」，否则下次有人「按规范」改成 storeToRefs 反而要重验一遍。

**5.7 提炼层命名不成组（低）** `useWeeklyCheckin`（业务状态机）与 `useForumTopCards`（视图数据装配 + `onMounted` 副作用）放在同一个 `composables/` 目录，命名无法区分「纯逻辑」还是「带生命周期」。

---

## 6. `console.warn / error` 的运行时来源

**结论：本次审计的 5 个源文件里 `console.*` 出现 0 次**（`grep -c "console\."` 全 0），全部经 `utils/logger.js` 收口；`logger.js:33/37` 直接转发 `console.warn/console.error`。因此线上所有噪音都来自下面这些 `logger.warn/error` 调用点：

| 来源 | 条数 | 触发条件 |
| --- | --- | --- |
| `ForumMain.vue:2451, 2468` | 2 | feed 取数失败/异常（含**非**用户取消的 4xx/5xx） |
| `ForumMain.vue:3160, 3176, 3208, 3231, 3362` | 5 | 回复/点赞/删评论失败（`3208` 与 `3231` 是同一失败的两条分支：RPC 返回 error vs 抛异常） |
| `ForumMain.vue:760, 946, 1154, 1190, 1252` | 5 | 草稿：预填/云端同步/恢复/保存/清理。**隐私模式下 localStorage 不可写，这 5 条会成串刷屏**（`useForumTopCards.js` 对同一风险做了 try/catch，草稿这块没有） |
| `ForumMain.vue:2979, 3331` | 2 | 回复预览、问博莱克检索失败 |
| `CommunityTab.vue:594, 598, 635, 640` | 4 | 成员列表/生日取数失败。**叠加 4.6 的 30s 轮询 → 断网时每 30s 固定 2 条 error** |
| `useWeeklyCheckin.js:82, 89, 177` | 3 | 签到状态拉取/提交失败（纪律②③要求保留旧值，所以只打日志不弹窗） |

其他运行时告警来源（无 `console` 但仍会进 devtools）：

- **Vue「模板绑定不存在」类哑失败**：`ForumMain.vue:3277-3284` 的注释记录了 `@ask-bolek` 指向已删除函数的事故（点击完全无反应、不报错）。当前 `askBolek` 已补回（`:3297`），但**没有任何静态门禁**防再犯——建议加一条单测断言「模板里每个 `@xxx` 都能在 setup 作用域里找到」或至少把这条写进 `tests/unit/forum-bolek-inline-card.test.js` 的同款守卫。
- **`ForumSectionShell.vue:278-282`**：`defineExpose` 返回 `view.closeComposer()` 的 Promise；调用方 `composables/useForumComposerSession.js:39` 已 `await`，无风险，但这是「暴露异步方法」的唯一一处，别处（`refreshEmbeddedScroll/openComposer/focusSearch`）都是 void。
- **`SegmentTabs.vue:59-62`**：`setItemRef` 只 push 不清理（`onUnmounted` 才清空），v-for 重渲染时 `itemRefs` 会累积、下标错位——不会报错，只会让指示器停在一个已脱离文档的节点上（偶发「下划线不动」）。建议改成按下标赋值 `itemRefs.value[idx] = el`。

---

## 7. 硬编码值 / 魔法数字

**7.1 ForumMain 的裸数字（中）**
已具名的只有 `FEED_SWAP_ARM_MS=3000`（:312）、`REPLY_PREFETCH_MAX_PER_PASS=6`（:2999）、`FORUM_IMAGE_LAZY_*`（:2027-2028）、`FEED_COLUMN_COUNT=3`（:496）。未具名且语义各异的：

| 值 | 位置 | 语义 |
| --- | --- | --- |
| `1200` | `:349`、`:3057` | 入场动画窗口 / idle 兜底延时（两处同值不同义） |
| `900` | `:968` | 云端草稿防抖 |
| `400` | `:1024` | 实时暂存防抖 |
| `1800 / 1400 / 1600` | `:3151 / :3191 / :3476` | 三种 UI 心跳时长（同族却各写一个值） |
| `2500` | `:3056` | `requestIdleCallback` 超时 |
| `6000` | `:1693` | 广告兜底定时器 |
| `12` | `:656` | 返回态最大回放页数 |
| `40` | `:693` | `MAX_USERS` 提及候选上限 |
| `0.72`、`80` | `:616` | 滚动锚点可见判定（`rect.top >= 80 && <= innerHeight*0.72`） |
| `120 / 80` | `:745 / `:3452` | Cloud+ 预填标题截断 / 分享标题截断 |
| `2000` | `:4283` | 引用转发的 `maxlength`（与正文上限不同源） |
| `8` | `:2831` | 发帖冷却秒（与 `applyRateLimitCooldown` 的 fallback 30/60 不同源） |

建议：按「UI 心跳 / 网络防抖 / 布局阈值」三组进 `forum-config.js`，与已有的 `POSTS_PER_PAGE` 同处。

**7.2 CommunityTab 的裸数字（中）** `:362 COMMUNITY_PAGE_SIZE=10`（唯一具名的）、`:515` 与 `:124` 各写一个 `100`（filter pool 上限，两处必须同步）、`:363 COMMUNITY_BIRTHDAY_LIMIT=8`、`:340-343` TTL `2*60*1000 / 10*60*1000`、`:389` 30 秒轮询、`:704` 300ms 搜索防抖、`:414` `30*24*60*60*1000`（新加入 30 天）、`:436` 文案「最近 3 天」（服务端口径，客户端只镜像）、`:668` 768 断点。

**7.3 ForumSectionShell 的裸数字（低）** `:231` 360ms 脉冲（与 `:418` 的 CSS `360ms` 两处必须同步）、`:316-317` 32px 圆钮、`:381/:397` 480/360 断点。

**7.4 ForumMain 乐观卡的裸色值（中）**
`:4354-4474` 的 scoped 样式整段绕过 token：`rgba(22,119,255,…)`、`#1677ff`、`#f59e0b`、`#ff3b30`、`#00b578`、`#e8f0ff`、`#c0392b`、`#fff7ed`、`#b45309`、`#d8f4e9`、`#057857`、`#fff1f0`、`#7f1d1d`、`#fff`、`#1d1d1f`。暗色完全靠 `themes/forum-dark.css` 另行覆盖——`check:dark-tokens` 之所以没红，是因为这些值在基线里；新增一个状态色就会红。建议先把 `.optimistic-*` 收进 token 块再谈加状态。

**7.5 唯一的新增 `!important` 风险点（低）** `ForumMain.vue:4474` `opacity: 0.55 !important;`（`improve` 优先级其实可以直接改用 `outline` + 兄弟选择器绕开）。

---

## 8. 过度 prop drilling / 深层耦合

**8.1 PostCard 一次绑定 20 props + 20 事件（高）**
`ForumMain.vue:4021-4066`。`PostCard.vue` 因此拿到 20 个 props、上抛 20 个 emit（`toggle-like / toggle-replies / toggle-reply-input / share / copy-link / report-post / delete-post / need-login / quote-repost / submit-reply / delete-comment / open-image-viewer / update:reply-content / clear-reply-target / cancel-reply / image-loaded / lazy-image-observe / load-more-images / go-to-profile / click / pointerdown`）。其中 `is-liked-pulsing / is-share-copied / is-highlighted / is-reply-success` 四个都是由 `addUiMarker` 驱动的一次性动画标记（`:2594-2628`），完全可以用一个 `ui-markers` 对象或 `provide/inject` 收成一个。建议至少把这四个合成 `:ui-state` 一个 prop。

**8.2 签到状态三次跳转（中）**
`useWeeklyCheckin`（在 `ForumSectionShell.vue:184-202` 实例化）→ `:77` props `hasSignedThisWeek` → `ForumMain.vue:160` → `:3674` props → `ForumToolbar.vue:11`；点击方向再 `ForumToolbar.vue:90 emit('openWeeklyCheckin')` → `ForumMain.vue:3689 emit('open-weekly-checkin')` → `ForumSectionShell.vue:80 @open-weekly-checkin="handleCheckinClick"`。**注意这里是有意为之**（`:156-160` 与 `Thread 2026-11-26` 都写了「不要两层各持一份状态」），但代价是 3 跳 + 5 处 props；如果将来把 ForumToolbar 也迁进 shell，就是 2 跳。建议在迁移时一并收敛。

**8.3 页面级 CSS 反向覆盖子组件内部（中）**
`styles/shell-community.css:571-597`：`.user-space-page .forum-page.embedded-mode .forum-content-area { padding-top: 8px !important }`、`.forum-feed { max-width:none !important }`、`.forum-header { display:none !important }`、`.post-card { animation: forum-card-in 280ms … both }`。这是「UserSpace 的页面样式表改写 Forum 的内部结构与动画」——两个组件之间没有 props 契约，靠选择器耦合；且首页 `/` 宿主**没有**这份覆盖（Home 只 import `landscape-rail.css`，`Home/index.vue:130`），于是同一份 ForumMain 在两个宿主的卡片入场动画不同源。建议：这份「embedded 形态」规则应回到 `Forum/styles/base.css`（它已有 `embedded-mode` 段落 570 行注释自述「顶部避让已由 Forum base.css 统一复位」），页面只保留尺寸约束。

**8.4 隐式共享对象（低）** `ForumMain.vue:3552-3581`：`draftImagePipelines` 必须**只取一次**再分别给模板与发布链（注释自述「两处各建一份会让发布时看不到预热结果」）。这类「不能复制、复制了不报错只是行为变慢」的约束只能靠注释守。建议把它做成 composable 内部单例并 `Object.freeze` 暴露。

**8.5 ⭐ CommunityTab 的样式归属在**另一个页面**（高）**
`CommunityTab.vue` 无 `<style>`；`.community-*` 全部 2907 行在 `UserSpace/styles/shell-community.css`，该文件只有两个消费者：`UserSpaceMain.vue:4196` 的 `<style src>` 与 `views/Profile/index.vue:41` 的 `@import`。而 **Home `/` 通过 `ForumSectionShell` 渲染同一个 CommunityTab**（`Home/index.vue:29-38`，`Home/style.global.css` 只有 52 行、零 `community` 规则；`grep -rln "\.community-users-list" src/` 只有 shell-community.css 一个文件）。
⇒ 在首页点「成员」席（或访问 `/?view=members`，`Home/index.vue:210` 用 `resolveForumSection` 解析，members 是合法 view）时，`CommunityTab` 以**零样式**渲染。
这是 `AGENTS.md` 里 `landscape-rail.css`「按页引入 ⇒ 组件样式不生效」那条事故的第二个落点，且它比那次更隐蔽（那次是「页面规则没生效」，这次是「整页组件没样式」）。建议：把 `.community-*` 从页面 CSS 抽出成 `CommunityTab.vue` 自己的 `<style scoped src='./community.css'>`（或 `Community` 目录下独立 partial），页面 CSS 只留 `.page-content` 级容器规则。

**8.6 ForumMain 直连数据层（低，存量基线）**
`ForumMain.vue:2143-2147` 直接 `supabase.from('posts').select(...)`，绕过 `utils/api/*` 收口（`check:layering` 基线 133 处/27 文件之一）。建议顺手迁到 `utils/api/forum/post-api.js` 的 `fetchPostKindMeta(ids)`。

---

## 9. TODO / FIXME / 可疑注释

- **无 `TODO`/`FIXME`/`XXX`/`HACK`**（5 个文件 grep 全 0）。
- 8 处 `✨ 新增 / ✨ 移除` 历史注释：`ForumMain.vue:1201, 1209, 1242, 1473, 1671, 1781, 1790`。它们标记的都是已删除的定时器（见 2.6），建议连同注释块一起删。
- 注释陈述与实现不符（比 TODO 更危险，共 4 处）：
  | 位置 | 注释说什么 | 实际 |
  | --- | --- | --- |
  | `config/forum-sections.ts:40` | album 仍在 `FORUM_SECTION_IDS` 里 | 不在（2.1） |
  | `Forum/styles/feed.css:1375` + `ForumMain.vue:1800` | `data-boh-nav-returning` 卸载时摘掉 | 从不摘（4.1） |
  | `ForumSectionShell.vue:116` / `:119` | 七席含「活动 / 印象」，承载分流含活动 | 5 席，活动/印象均已撤（5.1） |
  | `UserSpaceMain.vue:858` | 六席含活动 | 5 席（5.1） |
- 有价值的近场事故注释（建议保留并纳入评审清单）：`ForumMain.vue:1473-1483`（`closeMobileComposer` 必须判 `isMobileComposerOpen`，否则每次导航都弹保存草稿）、`:1941-1946`（`externalFeed` watch immediate 直接 `fetchForumData` 会 TDZ 崩整页）、`:1541-1545`（刷新前必须 `invalidateByTags(['posts'])`）、`:305-311`（入场动画「一次性许可」三种撤销路径）、`ForumSectionShell.vue:177-183`（不要在 ForumMain 再 `useWeeklyCheckin()` 一次）。这五条是**活规则**，建议迁进 `docs/guides/gate-matrix.md` 的 C-n 编号，别只活在注释里。

---

## 问题总表

| 序号 | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | `src/config/forum-sections.ts:55-58` | 高 | `album` 不在 `FORUM_SECTION_IDS`，`?view=album` 回落 latest，album feed 整条死（注释还说在） | 加回 id 或删分支配注释，二选一 |
| 2 | `src/views/user-center/UserSpace/components/CommunityTab.vue:1`（样式归属） | 高 | CommunityTab 无样式，2907 行 CSS 只在 UserSpace 页面 CSS；首页 `/` 的成员席零样式 | 抽 `community.css` 随组件走 |
| 3 | `src/views/user-center/UserSpace/components/ForumSectionShell.vue:105-107` | 高 | 监听 `switch-tab`/`open-follow-modal`，但 CommunityTab 无 `defineEmits` ⇒ 关注/粉丝弹窗整链死 | 补 emit 或删整链（含 UserSpaceMain:2591-2660） |
| 4 | `src/views/Forum/ForumMain.vue:1-3616` | 高 | 4476 行 / 271 顶层 const，16 类职责堆在一个组件 | 按域继续外搬（草稿→弹窗→分享） |
| 5 | `src/views/Forum/ForumMain.vue:4021-4066` | 高 | PostCard 一次绑 20 props + 20 事件，其中 4 个是 UI 心跳标记 | 四个标记合成 `:ui-state` |
| 6 | `src/views/Forum/ForumMain.vue:4314-4324` | 中 | 6 个共享 CSS（≈147KB）由 ForumMain 独占 import | 样式跟组件走 |
| 7 | `src/views/Forum/ForumMain.vue:289` | 中 | `feedMode` 恒 `'posts'`，7 处守卫恒真/恒假 | 删 ref 与守卫 |
| 8 | `src/views/Forum/ForumMain.vue:1346-1357` | 中 | `isMobile` 只写不读 | 删 ref，函数改名 |
| 9 | `src/views/Forum/ForumMain.vue:203-205` | 中 | `data-boh-nav-returning` 只设不摘，会话级泄漏 | onUnmounted 补 delete |
| 10 | `src/views/Forum/ForumMain.vue:2664-2690` + `:3069-3100` | 中 | 封禁/禁言拦截复制两份（仓内共 5 份，文案不一） | 抽 `assertCanPost()` |
| 11 | `src/views/Forum/ForumMain.vue:1202/871/856` | 中 | 三个「脏」判据并存，两条离开路径各用一个 | 统一到 `isEditorDirty` |
| 12 | `src/views/Forum/ForumMain.vue:800-1255` | 中 | 草稿三层存储（local/autosave/cloud）+ 墓碑交错 450 行 | 收敛成 `useForumDraftStore` |
| 13 | `src/views/Forum/ForumMain.vue:1665-1676` | 中 | 8 条全局 window 监听，事件名裸字符串分散生产/消费两侧 | 抽 `utils/forum-events.js` |
| 14 | `src/views/Forum/ForumMain.vue:736-738` vs `Cloud+/CloudPlusMain.vue:4020` | 中 | 一次性交接 sessionStorage key 硬编码两处 | 抽常量 |
| 15 | `src/views/Forum/ForumMain.vue:2581-2592` | 中 | `boh_profile_sync` payload 三处各拼一遍 | 抽 `emitProfileSync` |
| 16 | `src/views/Forum/ForumMain.vue:4354-4474` | 中 | 乐观卡整段裸 hex（15+ 个），暗色靠另一文件覆盖 | 先收 token 再加状态 |
| 17 | `src/views/Forum/ForumMain.vue:349/968/1024/3151/3191/3476…` | 中 | 12+ 个未具名魔法数字，同族值各写一份 | 按三组分进 `forum-config.js` |
| 18 | `src/views/Forum/ForumMain.vue:2143-2147` | 低 | 直连 `supabase.from('posts')`，绕开 api 收口 | 迁 `post-api.js` |
| 19 | `src/views/Forum/ForumMain.vue:4126` | 低 | 空 `<Teleport to="body"> </Teleport>` | 删 |
| 20 | `src/views/Forum/ForumMain.vue:184-194` | 低 | BohForumAnswerCard 注释块重复一份 | 删第二份 |
| 21 | `src/views/Forum/ForumMain.vue:811/1197/1663/1781/1897` | 低 | 5 段注释掉的旧定时器实现 | 删 |
| 22 | `src/views/Forum/ForumMain.vue:4474` | 低 | `opacity … !important` | 换非 important 写法 |
| 23 | `src/views/user-center/UserSpace/components/CommunityTab.vue:385-405` | 中 | 30s 轮询只在 onUnmounted 停，keepAlive 失活仍打请求 | 加 onDeactivated/onActivated |
| 24 | `src/views/user-center/UserSpace/components/CommunityTab.vue:327-331` | 中 | 主题只读一次不订阅，切主题后猫不更新 | 补 `themeManager.addListener` |
| 25 | `src/views/user-center/UserSpace/components/CommunityTab.vue:523-583` | 中 | 三分支的 append/去重/total 写三遍 | 抽 `mergeUsers` |
| 26 | `src/views/user-center/UserSpace/components/CommunityTab.vue:355/669` | 中 | 断点 768 手写两处，与 ForumMain 各写一份 | 用 `forum-viewport` 单源 |
| 27 | `src/views/user-center/UserSpace/components/CommunityTab.vue:45-47` | 低 | v-else 内 `isLoading && !hasLoaded` 恒假，`badge-loading` 死 | 删 class 与三元 |
| 28 | `src/views/user-center/UserSpace/components/CommunityTab.vue:124/515` | 低 | filter pool 上限 `100` 写两处 | 提常量 |
| 29 | `src/views/user-center/UserSpace/components/CommunityTab.vue:362-363/340-343` | 低 | 分页/TTL/轮询/防抖等 8 个裸数字 | 提常量块 |
| 30 | `src/views/user-center/UserSpace/components/ForumSectionShell.vue:16-25` + `ForumToolbar.vue:99-111` | 中 | 横屏同屏两颗签到按钮（搜索入口已按同判据隐藏） | 加 `v-if="!isLandscapeView"` |
| 31 | `src/views/user-center/UserSpace/components/ForumSectionShell.vue:159/248` | 低 | `section-change` 无消费者 | 删 |
| 32 | `src/views/user-center/UserSpace/components/ForumSectionShell.vue:116-122` | 中 | 注释「七席含活动/印象」，实际 5 席 | 更正注释 |
| 33 | `src/views/user-center/UserSpace/components/ForumSectionShell.vue:221` | 低 | setup 顶层同步发预发请求 | 移至 mounted 或加注释门禁 |
| 34 | `src/views/Forum/composables/useForumTopCards.js:111-115` | 低 | 与分区无关地拉卡片清单；`load` 导出无人用 | 仅 feed 分区触发；删导出 |
| 35 | `src/views/Forum/composables/useForumTopCards.js:16-29` | 低 | 直写 localStorage（另一套草稿有封装） | 走 storage 封装 |
| 36 | `src/views/Forum/composables/useWeeklyCheckin.js:205-214` | 低 | watch 返回新数组（`() => [a,b]`）而非 getter 列表 | 改数组式 getter |
| 37 | `src/views/user-center/UserSpace/components/SegmentTabs.vue:59-62` | 低 | `setItemRef` 只 push 不清，重渲染下标错位 | 按下标赋值 |
| 38 | `src/views/user-center/UserSpace/styles/shell-community.css:571-597` | 中 | 页面 CSS 用 `!important` 改 Forum 内部（含两个不存在的 class） | 规则回 `Forum/base.css` |
| 39 | `src/views/user-center/UserSpace/styles/shell-community.css:1362-1586` vs `themes/user-space-dark.css` | 中 | `.user-item` 等暗色规则散在 4 文件、两套策略 | 统一走 theme 文件 |
| 40 | `src/views/user-center/UserSpace/UserSpaceMain.vue:941-945` | 低 | `SECTION_DEFAULTS.community` 手写 `'latest'` | 用 `FORUM_DEFAULT_SECTION` |
| 41 | `src/views/user-center/UserSpace/UserSpaceMain.vue:858` | 中 | 注释「六席含活动」与实际 5 席不符 | 更正 |
| 42 | `src/views/user-center/UserSpace/UserSpaceMain.vue:2591-2660` | 中 | 随 2.8 一并成为死代码 | 随 #3 处置 |
| 43 | `src/views/Forum/ForumMain.vue:2451/3160/3208…` | 中 | 12 条 error/warn 会在断网/隐私模式成串刷屏（含 30s 轮询叠加） | 限频（同一 code 只打一次） |
| 44 | `src/views/Forum/ForumMain.vue:3277-3284` | 中 | 「模板绑定不存在函数」哑失败无静态门禁 | 加模板绑定守卫单测 |
| 45 | `src/views/Forum/styles/feed.css:1375` | 低 | 注释声称的属性摘除并不存在 | 与 #9 一并修 |

### 建议处置顺序（按「一次改动覆盖最多问题」排）

1. **#2 + #38 + #39**：把社区样式从页面 CSS 抽回组件 + 顺手清孤儿/`!important`/暗色双策略 —— 同一批文件，改动可一次验收（探针：`probe-cloud-portrait` 同族 + 首屏；推荐先做，因为首页成员席现在是裸的）。
2. **#1 + #32 + #41 + #45**：四处「注释与真源不符」，纯文本改动但决定后面所有判断的可信度。
3. **#3 + #42**：删/补死功能，涉及 3 个文件 100 行，先跟人确认产品意图。
4. **#7 + #8 + #19 + #20 + #21 + #27 + #31 + #34**：一批纯死代码，无行为变化，适合一次 `verify:fast` 收掉（预计 lint 警告也能降几条）。
5. **#9 + #10 + #11**：三处「隐式约定靠注释守」的地方，属于后续重构的地基。
