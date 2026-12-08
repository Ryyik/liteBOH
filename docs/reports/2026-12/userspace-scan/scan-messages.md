# UserSpace「消息」子 tab 屎山扫描（只读审计）

- 审计对象：`src/views/user-center/Messages/index.vue`（3569 行，含 template 1183 行 / script 2382 行 + `style.scoped.css` 3336 行）、`src/views/user-center/UserSpace/UserSpaceMain.vue` 的 messages 段、`src/stores/notification-loader.ts`、`src/utils/notification-digest.js`、`src/utils/api/notifications-api.js`
- 方法：全文件通读 + `grep` 引用计数（判据均可重跑）；未执行 npm/构建/探针
- 实测日期：2026-12-08
- 重要事实：`Messages/index.vue` 全仓只有一个挂载点 —— `UserSpace/async-loaders.js:284` → `UserSpaceMain.vue:242`，且**恒传 `:minimal="true"`**；无独立路由（`/user-space/messages` 等旧链已在 `router/routes/compat.ts:113/144/153` 重定向到 usertab）。

判据速查（可重跑）：
```
grep -rn "AsyncMessages" src            # 只有 async-loaders + UserSpaceMain 两处
grep -rn "auth.pay_ui|:minimal" src/views/user-center/UserSpace/UserSpaceMain.vue
wc -l src/views/user-center/Messages/{index.vue,style.scoped.css}
```

---

## 维度 1：超大文件 / 职责

| 问题 | 证据 |
| --- | --- |
| 单文件承担 12 类职责：列表分页、无限滚动、虚拟滚动、日期分组、同帖点赞聚合、详情面板、连续浏览、多选、左滑手势、长按/右键、回复输入框、审核重试、Realtime 订阅、未读总线、body 滚锁、焦点陷阱、路由 query 同步、LRU 缓存 | `index.vue:1183-3565`；模板出现 3 套列表分支（虚拟 / 普通 / 选择态）、2 套页头 |
| 样式另有一个 3336 行 scoped partial + 一个 413 行全局暗色文件，暗色规则被拆成两处 | `style.scoped.css` 内 79 条 `[data-theme='dark']` vs `src/styles/themes/messages-dark.css` 56 条选择器（由 `utils/theme-css-loader.js:32` 懒加载） |
| 宿主 `UserSpaceMain.vue` 4307 行，其中消息建议岛 + 未读同步约 150 行（4073-4200 + 686-708 + 3890-3905）附在同一个巨型 shell 里 | `UserSpaceMain.vue` |

---

## 维度 2：死代码

| file:line | 内容 | 判定 |
| --- | --- | --- |
| `Messages/index.vue:15-17`、`19-193` | 整个非 minimal 页头（`UserCenterPageHeader` + 桌面筛选/选择/操作下拉 ~175 行模板） | 唯一挂载点恒 `:minimal="true"` ⇒ **整块不可达**；连带 `goBack:2997`、`resolveSettingsBackLocation` 导入 `:1216`、`UserCenterPageHeader` 导入 `:1218`、`actionsDropdownOpen:1432`/`toggleActionsDropdown:2809`、`isFromUserSpace:1259`（其 `route.query.from` / `path==='/user-space'` 探测同样恒走 true 分支） |
| `:1274` | `const notificationStoreRef = ref(null)` + 手动赋值（1268/1279） | 7 个宿主里**唯一**不用共享 `getNotificationStoreRef()` 的一份；loader 头注（`notification-loader.ts:9-15`）写的就是"收敛到此处" |
| `:1354-1377` | `messageState.inbox` / `messageState.archived`（每份 5 字段） | 全文件只读写 `messageState.realtime.*`（1911-1941）；inbox/archived 分支零引用，真状态在 10 个独立 ref（loading/hasMore/cursor/archivedLoading…）里 |
| `:1333-1352` | `abortControllers` + `abortAllRequests` | 头注 1338-1343 已自陈"永远为空、实际是空操作"；`onUnmounted:2159` 调它属安慰剂 |
| `:3375-3418` + `:3518` | `getNotificationPreview()` + `enrichMessage` 里算出的 `_preview` | 模板零引用（`_preview` 只出现 1 次=赋值处）；同样 `_title:3516` 只出现 1 次 |
| `:1413-1415` | `handleVirtualScroll` 空函数，绑在 `@scroll`（模板 :460） | 自陈"保留以备将来扩展" |
| `:1435` | `selectFilterOpen` —— 注释"预留：筛选下拉面板状态" | 只被置 false（2152、2967），从不置 true、模板不读 |
| `UserSpaceMain.vue:864` | `MESSAGES_SECTIONS = ['inbox']`（单元素、且等于默认值） | 二级分区系统已随 AI 段下线（模板 235 注释），`messagesSection` 恒为 `'inbox'` ⇒ `isMessagesInboxActive:4165` 的该条恒真 |
| `UserSpaceMain.vue:4165+4168-4170` | `if (messagesSection.value === 'inbox' && route.name==='UserSpace')` 的守卫 + "setup 期 null 快照"注释 | section 条件恒真；注释已过期（:703 取的是模块级响应式共享 ref，不是快照） |
| `notification-loader.ts:47-53,55-57,59-77` | `getNotificationStoreError` / `clearNotificationStoreError` / `loadNotificationStore`（对外） | 产品代码零消费（`loadNotificationStore` 仅单测用）；错误态因此**无处可展示**，加载失败对所有宿主静默 |
| `notifications-api.js:388-431` | `subscribeToNotifications()` | `grep -rn` 产品代码零消费（仅 `tests/unit/notifications-api.test.js`） |
| `notifications-api.js:223-247` | `archiveAllNotifications()` | 只经 `utils/auth.js:60` 聚合桶再导出（AGENTS 禁止从该入口 import）+ 单测 ⇒ 实际死代码 |
| `notifications-api.js:332/352/360/376` | `mailCount` 字段恒 0 | 私信已下架（`Messages:2229` 还留着"私信功能已下架"分支），契约字段剩空壳 |

---

## 维度 3：重复逻辑

| file:line | 重复体 | 规模 |
| --- | --- | --- |
| `Messages:2375-2860` | 批量操作 7 份同构骨架：`Promise.allSettled` → 拆 succeeded/failed → 逐条 `logger.error` → 部分成功/全失败回滚 → toast；各写一遍 | `restoreArchivedMessages:2375`、`archiveMessage:2432`、`unarchiveMessage:2459`、`archiveSelectedMessages:2540`、`unarchiveSelectedMessages:2615`、`restoreUnarchivedMessages:2687`、`markSelectedMessagesAsRead:2734` ≈ 450 行 |
| `Messages:2284/2346/2484/2513/1711` | 4 个 loader + 实时刷新：同一 `{data,hasMore,nextCursor}` 解构 + `mergeById` + cursor 赋值 + `setupObserver()` | 每份 30-50 行；归档版与收件箱版仅差 `getArchivedNotifications` 与 ref 名 |
| `Messages:3302 / 3321` | 两张类型标签表（`getTypeLabel` 动词式 vs `getNotificationTypeLabel` 名词式），13 个 key 几乎全同 | 后者仅多"举报处理"一条 |
| `Messages:3375 / 3419 / 3438` | 三套同类型 fallback 文案链（preview/summary/content），同一 `if (type===...) return content \|\| 默认文案` 写三遍 | ≈ 120 行；其中 preview 整段是死码（见维度 2） |
| `Messages` 模板 `456-560` vs `552-760` | 虚拟滚动分支与普通分支各写一遍完整行 DOM（头像/选择框/身份行/日期/未读点） | ≈ 110 行 ×2；头像 markup 在文件里出现 **5 次**（483、519、690、726、927） |
| `Messages:19-193` vs `195-291` | 两套页头的 BohDropdown 筛选区块（trigger+菜单+未读计数）逐字重复 | ≈ 55 行 ×2 |
| `Messages:3492` | `formatDate` 自研 | 与共享真源 `src/utils/time.js:12 formatSmartTime` 语义近似但**不同**（共享版"昨天 HH:mm"、本版"1天前"）；全仓 `const formatDate =` 已有 17 处 |
| `Messages:1266-1272` vs `UserSpaceMain:706-709` | 同名 `refreshUnreadCount` 两个定义（同一个三行 helper 各写一份） | 同操作两个名字两个落点 |
| `Messages:1419/1715` vs `stores/notifications.ts:58/172` | `UNREAD_REFRESH_MIN_INTERVAL_MS = 1200` 与 `lastUnreadRefreshAt` 节流逻辑整体复制一份 | 常量与语义双真源，两边各自计时互不知情 |
| `Messages:1606` vs `notification-digest.js:45-52` | `isSystemNotificationType` 白名单 vs `SYSTEM_GROUP_TYPES` Set —— 两份必须手工同步的"系统类"定义（digest 头注自陈要对齐） | 8 个 type 各写一遍，digest 里 `'order'` 是裸字面量 |

---

## 维度 4：隐式 / 全局状态

| file:line | 问题 | 风险 |
| --- | --- | --- |
| `Messages:1274` | 局部 `notificationStoreRef`（+ `ensureNotificationStore().then(...)` 竞态赋值） | 与 loader 声称的"单一共享 ref"不一致；`tests/unit/notification-store-single-source.test.js:54` 只正则拦 `ref(getNotificationStoreSync())` 一种形态 ⇒ **该守卫对这份变体失明** |
| `Messages:2981-2995` | `triggerUnreadRefresh` 一次动作同时走三条通道：直接 `refreshUnreadCount({force:true})`（RPC#1）→ `window.dispatchEvent('boh_unread_refresh')`（store 监听再 force 刷一次 RPC#2）→ `localStorage.setItem('boh_unread_refresh')`（跨标签页，100ms 后删） | 单条「标记已读」实测链路 ≥2 次未读数 RPC + 1 次 24 行三联 join 列表重拉；`inflight` 守卫救不了（第一次已 await 完才 dispatch） |
| `Messages:2271`、`UserSpaceMain:3903`、`stores/notifications.ts:111`、`UnifiedNavbar:2139`、`UnifiedNavbar:2138(storage)` | `boh_unread_refresh` 一个字符串事件被 4 个常驻监听器 + 1 个 storage 监听器共享，payload 只有 `{source}` | 无类型、无 owner、无去重；新增消费者只能靠 grep 发现；navbar 另配 60s 轮询兜底 |
| `Messages:2013-2066`（watch selectedMessage） | 手写 body/html 滚锁：直写 `documentElement.style.overflow` + `body.position='fixed'/top/width` + 给 `.tab-page.messages-tab` 写内联 overflow | 与全站真源 `src/composables/useBodyScrollLock.js`（BohModal/Shop/ForumMain 等 10+ 消费方）并存 ⇒ 引用计数失效、先离场者把他人锁清空；`onUnmounted:2163-2177` 还**无条件清零** |
| `Messages:2041/2054/2169` | `document.querySelector('.tab-page.messages-tab')` 反向操作宿主 DOM（class 定义在 `UserSpace/styles/shell-community.css:197`） | 独立挂载时静默 no-op；宿主改 class 名即静默失效 |
| `Messages:2853` + `UserSpace/components/bottom-nav.css:1176/1319` | 子组件切 `document.body.classList.toggle('boh-messages-selecting')`，消费方是另一页的 CSS | 跨组件全局契约，无注册表 |
| `UserSpaceMain:4075/4119/4151` | `sessionStorage['boh_notif_suggest_dismissed']` 存**未读数**做批次去重 | 不按用户、不跨标签页；未读 10→3→10 永不再弹；`onDismiss` 连超时也写入 |
| `UserSpaceMain:4106/4146` | 岛节奏 12000ms linger / 1400ms done 停留散落字面量 | 与 `Messages:1508` 的 5200/3600/3000 同属"提示时长各写一份" |
| `Messages:2295/2489` | 用 `getCurrentUser()`（内部 `supabase.auth.getUser()`）而非 `authStore.userInfo`，还带 400ms 重试分支 | 违反 AGENTS「用户状态一律从 authStore 取」；多一次鉴权网络请求 + 竞态兜底代码 25 行 |
| `Messages:2026` 附近 `bodyScrollPosition` | 模块级滚动位置缓存与 DOM 内联样式双份记账 | 详情连开时靠"position 是否已 fixed"猜锁状态 |

---

## 维度 5：命名 / 结构不一致

| file:line | 不一致 |
| --- | --- |
| `Messages:1309 currentTab` / `UserSpaceMain:861 messagesSection` / `route.query.tab='messages'` / `route.query.section` | 同一个「二级分区」有 4 个名字；且 `Messages` 自己还往 URL 写 `section:'notifications'`（2260、2281），与宿主词汇 `'inbox'` 不同名同义 |
| `Messages:1317 NOTIFICATION_TABS` | 把类型筛（all/comment/like/follow/impression/system）和归档视图（archived）塞进同一个"tab"数组；`filteredMessages:1618` 里再 if/else 分叉 |
| `Messages:1517 _originShowFeedback` | 下划线前缀命名"原实现"，与新 `showFeedback` 并列；后者用 `text.length > 24` 的字符串截断猜标题/副标题（1519-1534），文案依赖不变量 |
| `Messages` 模板 | 同类元素两套类名体系并存：`x-item`/`x-filter-chip`（组件私有）与 `boh-dropdown__item`/`content-swap-in-fade`（全局），同一按钮上还可能同时挂 |
| `UserSpaceMain:222` vs `:150/:257` | messages tab 只有 `v-show`（无 `mountedTabs` 闩锁），assets/settings 是 `v-if=闩锁+v-show` ⇒ 三套挂载策略并存，注释 2751 才解释为何 |
| `Messages:1294` | `isMobile = windowWidth < 1024`（≤1023）与 CSS `@media (max-width:1024px)`（≤1024）**在 1024 恰好反义**；同文件另有两处直接写 `window.innerWidth >= 1024`（2266）与 CSS `min-width:1024`（1660、2840） |
| `src/components/UnifiedNavbar/NotificationSuggestIsland.vue` | "消息中心智能建议岛"放在 `UnifiedNavbar/` 目录，唯一消费者却是 `UserSpaceMain:610`，与 navbar 无任何关系 |
| `UserSpaceMain:4170` 注释 | "notificationStoreRef 是 setup 期的 null 快照"已与 :703 事实矛盾（共享模块 ref，非快照） |

---

## 维度 6：console.warn / error 来源

- 三个审计文件（Messages / notification-loader / notification-digest / notifications-api）**零 `console.*`**，全部走 `logger`（`logger.debug 7 / logger.warn 1 / logger.error 23`，`grep -o "logger\.[a-z]"`）。这条是干净的。
- 但 23 条 `logger.error` 里有 **6 条位于逐条循环内**（2411、2432、2459、2570、2640、2715 附近的 `[id=…]` 打法）⇒ 一次全失败批量操作会打 N 行 error，属噪声放大（建议批内聚合为一条带 id 列表）。
- 真正绕过 logger 的 `console.warn/error` 在**外围**：`UnifiedNavbar/index.vue:2073` `console.error('Error checking unread messages:', …)` 与 :2126 `console.warn('Auth initialization timeout…')` —— 这两条属于消息未读链路的兜底分支，与审计文件风格不一致。

---

## 维度 7：硬编码

| file:line | 值 / 说明 |
| --- | --- |
| `Messages:10-11` | 非 minimal 态 `--user-center-nav-offset` / `paddingTop` 写死 `72px`（死分支，但仍是第二份导航高度常量） |
| `Messages:1316-1318` | `MESSAGE_PAGE_SIZE=24`、`MAX_CACHE_SIZE=200`、`VIRTUAL_SCROLL_THRESHOLD=100`（页面尺寸/阈值无配置出口） |
| `Messages:1409-1410` | `itemHeight: 88`、`overscan: 10` —— 与异构行（分组头/聚合行）互斥的隐式契约（`notification-list-view.js` 头注解释了为何不能混用） |
| `Messages:1419`、`1484`、`1508` | `1200ms`（与 store 重名重值重复）、`TASK_TIMEOUT_MS=12000`、`5200/3600/3000ms` 提示时长 |
| `Messages:1919-1931` | 重连退避 `1000 * 2^n`、上限 `30000`、次数 `5`，四处字面量内联在回调里 |
| `Messages:2860`、`2877`、`2899`、`2920` | `LONG_PRESS_MS=450`、点击抑制 `700/400ms` 三处魔法数 |
| `Messages:1012` | 模板里内联 `new Date(...).toLocaleString('zh-CN', {year/month/day/hour/minute})` —— 格式化逻辑进模板，且与 `formatDate:3492` 并存 |
| `UserSpaceMain:4128` | 建议岛 digest 用 `limit: 30` 拉通知（与 `MESSAGE_PAGE_SIZE=24` 两套页尺寸，且与列表请求重复） |
| `Messages:1311-1315` + `notification-digest.js:29-31` + `moderation-retry-cache.js` + `src/types/index.ts:111` | 通知类型字符串 `lottery_win` / `subscription` / `order` / 审查四类分散在 **4 处**定义（digest 明写"那里没有独立真源模块"） |
| `Message:2249` 等 | 路由词 `'notifications'` / `'mail'` / `'messages'` 硬编码散落（`switchInboxSection`） |

---

## 维度 8：耦合

| file:line | 耦合点 |
| --- | --- |
| `Messages:1847-1945` | 组件内自建 Supabase Realtime 通道（`supabase.channel(...)` + 手写退避重连 + 归档列表联动 6 个分支）——与 `notifications-api.js:388 subscribeToNotifications` 形成第二套订阅方案（后者无人用） |
| `Messages:1209/3207` | 消息面板直接发起论坛写操作：`retryPostModeration` + `createComment`（回复通知）⇒ 展示层耦合 forum-api 与审核重试缓存（`moderation-retry-cache` 三函数 + 6 个提示常量） |
| `Messages:1219` | `getCurrentUser`（auth-api）与 `authStore` 并存 |
| `UserSpaceMain:4099` | 宿主经 `messagesHostRef.value?.markAllAsRead?.()` 调子组件内部闭环，`defineExpose` 只暴露 1 个方法、全部可选链 ⇒ 契约断裂时静默失败；岛的成功判定靠"未读数是否为 0"反推 |
| `Messages:2220-2265` | 三处 `router.replace` 各拼一份 query（`{...route.query, tab:'messages', section:'notifications', delete to}`）——与宿主 `setSectionRoute/syncUserSpaceTabRoute` 的 URL 契约并行，无共享 helper |
| `UserSpaceMain:3903-3905` + `Messages:2271` | 同一事件两端都注册，谁在页面上都能触发对方的列表重拉；生命周期靠 `KeepAlive`（`onUnmounted` 才是唯一解绑点） |
| `Messages:2853`、`:2041` | 子组件直接改宿主 DOM/全局 body class（见维度 4） |
| `notifications-api.js:51-82` | `insertNotificationWithCompatibility` 用 `extractMissingColumnName` 正则嗅探 + 最多 6 次删列重试 —— 把"库表与前端不同步"变成运行期静默自愈；同款 `isMissingRpcFunctionError` 在 4 个写接口各挂一次（253/268/288/315） |
| `notifications-api.js:197 vs 253` | 写路径不一致：归档/取消归档走 `from('notifications').update()`，已读走 `rpc('mark_single_as_read')` 并带降级 —— 同一张表三种写法 |

---

## 维度 9：TODO / FIXME

- `Messages/index.vue`、`UserSpaceMain.vue`、三个 notif 文件：`TODO|FIXME|HACK|XXX` **均 0 条**。
- 但存在**等价物**（自陈未接线 / 预留 / 以备扩展），比 TODO 更隐蔽：
  - `Messages:1338-1343`（请求取消"未接线"）
  - `Messages:1413-1415`（"保留函数以备将来扩展"）
  - `Messages:1435`（"预留：筛选下拉面板状态"）
  - `Messages:4076`（"actions 数组即插槽…后续动作往数组追加"——目前只 1 个动作）

---

## 问题总表

| 序号 | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | `Messages/index.vue:15-193` | 高 | 非 minimal 整套页头/选择栏不可达（唯一挂载恒 minimal） | 删非 minimal 分支及 `goBack`/`UserCenterPageHeader`/`actionsDropdownOpen`/`isFromUserSpace` 路由探测，保留 minimal 单页头 |
| 2 | `Messages:2013-2066`、`2163-2177` | 高 | 手写 body/html 滚锁并**无条件清零**，绕过真源 `composables/useBodyScrollLock.js`（10+ 消费方） | 改用 `useBodyScrollLock(isOverlayOpenRef)` + 删 `document.querySelector('.tab-page.messages-tab')` 内联改写 |
| 3 | `Messages:1274` + `tests/.../notification-store-single-source.test.js:54` | 高 | 7 宿主中唯一自建 `notificationStoreRef`；既有源码守卫正则只认 `ref(getNotificationStoreSync())`（假绿） | 改 `getNotificationStoreRef()` 共享 ref；把守卫改为「白名单内不得出现 `const notificationStoreRef = ref(`」，并跑反证 |
| 4 | `Messages:2981-2995` + 4 监听器 | 高 | 一次动作 ≥2 次未读 RPC + 1 次列表重拉；事件通道（window CustomEvent + localStorage + 60s 轮询）四路并存无 owner | 收敛为 store 单一 `refreshUnreadCount(force)`；事件只对外广播、内部调用不再监听自己 |
| 5 | `Messages:2375-2860` | 高 | 7 份 allSettled/回滚/toast 同构批量骨架（≈450 行），部分失败/回滚语义靠人肉保持 | 抽 `useBatchNotificationAction({ ids, apply, revert, successText, undo })`，7 处改调用 |
| 6 | `Messages:2284/2346/2484/2513` | 中 | 4 个 loader + refresh 同构复制（cursor/hasMore/mergeById/setupObserver） | 抽 `createNotificationPager({ api, listRef, cursorRef })` |
| 7 | `Messages:3375-3418` + `:3516/3518` | 中 | `getNotificationPreview`/`_preview`/`_title` 每行计算但模板零消费（热路径死计算） | 删 `getNotificationPreview` 与 `_preview`/`_title` 字段（`getNotificationTitle` 保留给详情） |
| 8 | `Messages:1354-1377` | 中 | `messageState.inbox/archived` 死状态，与 10 个散 ref 双份记账 | 删空壳分支，或反向把散 ref 收进 `messageState` 单一对象 |
| 9 | `Messages:1333-1352` + `:2159` | 中 | 请求取消通路是空操作（自陈） | 直接删，或按注释改用 `createKeyedAbortController` 并在 4 个 loader 接上 signal |
| 10 | `Messages:456-760` + `483/519/690/726/927` | 中 | 虚拟/普通两个列表分支各写一遍行 DOM；头像 markup 5 份 | 抽 `<MessageRow>`（含 avatar 子组件），两分支共用；虚拟分支只包 `<VirtualList>` |
| 11 | `Messages:3302/3321`、`3375/3419/3438` | 中 | 2 张类型标签表 + 3 套文案 fallback 链同类型键重复 | 合并为 `notification-presenter.js`：`{label, verb, title, content, fallback}` 单表 |
| 12 | `Messages:1419/1715` vs `stores/notifications.ts:58/172` | 中 | 同名常量 + 同语义节流各写一份，互相不知道对方刚刷过 | 节流只在 store；Messages 删自己的 `lastUnreadRefreshAt` |
| 13 | `Messages:1606` vs `notification-digest.js:45-52` | 中 | 「系统类」白名单两份手工同步；digest 里 `'order'` 是裸串 | 建 `utils/notification-types.js` 导出常量 + `isSystemType()`，两处同引 |
| 14 | `Messages:1311-1315` vs `digest:29-31` vs `moderation-retry-cache` vs `types/index.ts:111` | 中 | 通知类型字符串 **4 处定义**，无真源模块 | 同上，统一到 `utils/notification-types.js`；`types/index.ts` 只做类型引用 |
| 15 | `Messages:3492` | 中 | 第 17 份 `formatDate`，且与共享 `utils/time.js formatSmartTime` 语义**不同** | 复用 `formatSmartTime`，若确需"N天前"口径则给共享 util 加参数（写判据，勿另起一份） |
| 16 | `Messages:1847-1945` vs `notifications-api.js:388` | 中 | 两套 Realtime 订阅实现（组件内自建 vs 无人调的 api 函数） | 保留 api 层 `subscribeToNotifications`（补重连），组件只消费；或删 api 版并写明 |
| 17 | `notifications-api.js:388/223`、`notification-loader.ts:47/55/59` | 中 | 5 个死导出（产品代码零消费）；loader 错误态无处展示 ⇒ 加载失败全站静默 | 删或接上错误 UI；`getNotificationStoreError` 至少给宿主一个降级提示点 |
| 18 | `Messages:2295/2489` | 中 | 用 `getCurrentUser()` 而非 `authStore.userInfo`，还带 400ms 重试分支 | 直接用 `userInfo.value`；只有缺失时才兜底一次 |
| 19 | `Messages:1024` 断点体系 | 中 | JS `<1024` 与 CSS `max-width:1024` 在 1024px **反义**；`>=1024` 又散 2 处 | 用容器查询或单一 `--bp-desktop` 变量；或把 JS 判据改成 `<=1024` 与 CSS 对齐 |
| 20 | `Messages:1309`/`UserSpaceMain:861`/`route.section` | 中 | 二级分区 4 个名字、`'inbox'` vs `'notifications'` 同义不同名 | 统一词表（建议 `section=inbox` 只用一种）；删 `MESSAGES_SECTIONS` 单元素数组 |
| 21 | `UserSpaceMain:4165` | 中 | `isMessagesInboxActive` 的 section 条件恒真（单值分区），注释已过期 | 删该条件与过期注释，只留 `currentTab/route.name` |
| 22 | `UserSpaceMain:4075` | 中 | sessionStorage 去重按"未读数"、不按用户、不跨标签 | 键加 userId + 用最高已忽略未读数的对象；或改 localStorage |
| 23 | `UserSpaceMain:4106/4146`、`Messages:1508` | 低 | 提示/岛停留时长 12000/1400/5200/3600/3000 各写一份 | 动效常量进 tokens 或 island 默认参数 |
| 24 | `Messages:1519-1534` | 低 | `showFeedback` 用 `length > 24` 猜标题/副标题 | 调用点显式传 `{title, desc}`，删字符串切分 |
| 25 | `Messages:2411-2730` 循环内 | 低 | 逐条 `logger.error [id=…]`，全失败时 N 行噪声 | 循环内收集，结束后一条聚合日志带 id 列表 |
| 26 | `UnifiedNavbar:2073`、`:2126` | 低 | 消息未读链路外围仍有 `console.error/warn`（本文件已全量 logger 化） | 改 `logger.error('navbar', …)` |
| 27 | `Messages:1309-1352` 命名 | 低 | `_originShowFeedback`、`selectFilterOpen`（预留）、`handleVirtualScroll`（空）三处"占了位"的符号 | 删或标注 `@deprecated` 并进 lint 死代码清单 |
| 28 | `Messages:2220-2265` | 低 | 3 处 `router.replace` 各拼一份 query，与宿主 URL 契约并行 | 抽 `buildMessagesRouteQuery()` 单一 helper |
| 29 | `Messages:1409-1410` | 低 | `itemHeight:88` 与异构行互斥，只靠注释守卫 | 在 `useVirtualList` 包装里断言"进入虚拟分支时列表必为同构流" |
| 30 | `Messages` scoped CSS vs `styles/themes/messages-dark.css` | 低 | 暗色规则拆两处（79 vs 56 条选择器），新增控件要同时想起两边 | 把 scoped 里的 `[data-theme='dark']` 全部并入 messages-dark.css（该文件已懒加载），scoped 只留亮色 |
| 31 | `Messages/index.vue` 整体（3569 行） | 高 | 单文件 12 类职责，任何一处改动都要通读 3.5k 行 | 按维度 5-11 的抽离（Row/PageHeader/Batch/Detail）拆成 5 个子组件 + 2 composable（`useNotificationPager` / `useNotificationActions`） |
| 32 | `UserSpaceMain.vue:4073-4200` | 中 | 消息建议岛（128 行）嵌在 4307 行宿主里，且持有全局 island handle/timer | 抽 `composables/useNotificationSuggestIsland.js`，宿主只 `useSuggestIsland()` |
| 33 | `Messages:2222` 等 | 低 | `'mail'` 已下架仍保留分支（`switchInboxSection` 弹"私信功能已下架"） | 若 compat 路由已全覆盖重定向则删该分支；否则保留但移入 `compat` 层 |

---

## 未被本次覆盖（明账）

- 未跑 `probe-messages-select.mjs`(102) / `probe-messages-list-ux` / `probe-messages-metrics` / `probe-notification-suggest-island(--extra)`：本次为只读代码审计，所有视觉/交互结论**均未实测**。
- `style.scoped.css` 3336 行只做了抽查（`!important` 5 处、亮色裸色 1 处 `#eef4ff:1418`、暗色拆两文件），未做逐条选择器审计。
- 未验证 `KeepAlive` + `v-if` 下 `messagesHostRef` 在切页瞬间的 null 窗口对建议岛动作的真实影响（需探针）。
