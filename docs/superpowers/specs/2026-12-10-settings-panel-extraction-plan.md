# 设置面板抽离蓝图（SettingsPanel.vue）

> **状态（2026-12-10）**：P1–P5 已全部落地（commit `2d62f900`…`c0bb528e`）。本文档保留作背景与
> 决策依据；**文中行号基于 `b3e081e5`，现已整体失效**，续做/复查请按锚点文字搜索。
>
> 只读分析产物。基线 commit `b3e081e5`，所有行号均指该 commit 的现行文件。
> 目标文件：`/Users/ryyik/Documents/BOHLITEForMacLatest/BOHLITEBeta2.5/src/views/user-center/UserSpace/UserSpaceMain.vue`（实测 **3141 行**，非 4100）
> 宿主面板：`.../UserSpace/components/ProfileSettingsPanel.vue`（**2169 行**）

---

## 0. 现状盘点（行号级）

### 0.1 模板：settings 段（250–428）

| 行 | 内容 | 备注 |
| --- | --- | --- |
| 250–254 | 注释：mountedTabs 闩锁 + v-show；内层 v-if 保 polling 卸载 | 契约注释，迁移时必须原样带走 |
| 255–261 | 外层 `div.tab-page.profile-tab.settings-shell`，`:ref="setTabPageRef('settings', el)"` | **滚容器/闩锁/CSS 锚点**，见 §2.3 |
| 262–267 | `login-prompt`（`showLoginModal = true`，页根 modal） | 登录入口在页根 |
| 269 | `div.profile-page-content.content-swap-in-fade` | `profile-base.css:24/57` 以 `.settings-shell .profile-page-content` 命中 |
| 270–426 | `<transition name="profile-panel-fade" mode="out-in">` | 面板 `key="settings-shell"` 固定 |
| 281–330 | `<ProfileSettingsPanel>` 21 props + 26 events | 触点 47 全在这一段 |
| 333–362 | `#inline-edit` → `EditProfilePanel`（13 props / 8 events） | 表单状态在父层（1336–1346） |
| 367–424 | `#inline-panel` → 12 分支 v-if/v-else-if | 见 §3 的 id 多处维护 |

### 0.2 脚本：设置相关区段

| 行 | 内容 | 归属建议 |
| --- | --- | --- |
| 535–589 | 13 个 `createPanelAsync`（ProfileSettingsPanel / Edit / AvatarFrame / Notification / DataPrivacy / DataExport / AccountSecurity / AssetsHub / Theme / Version / ShippingAddress / PhotoAlbums / CloudPlus） | 12 个随面板迁；`AssetsHubPanel` 与 assets tab 共用（565–567 + 178–196） |
| 623–624 | `normalizeAccountSecurityPanel` / `resolveAccountSecurityPanelTitle` import | 随面板迁 |
| 632–638 | `mail-notify-api` 4 函数 import | 随 follow-mail 迁 |
| 800 | `settingsSection = ref('home')` | **留**（?view 真源，§4） |
| 803–826 | `SETTINGS_SECTIONS`（13 个 id 白名单） | → registry（§3） |
| 833 | `settingsSecurityPanel = ref('email')` | **留**（?panel 真源） |
| 835 | `settingsGroupId = ref('')` | **留**（?group 真源） |
| 837–853 | `settingsInlinePanel`（computed，11 个 id 第二份白名单） | → 由 `page` 派生，删 |
| 854–865 | `SETTINGS_INLINE_TITLES`（10 条，account-security 例外） | → registry |
| 866–872 | `settingsInlinePanelTitle`（computed） | → 面板内派生 |
| 879–883 | `SECTION_DEFAULTS.settings = 'home'` | 留（通用 section 模型） |
| 1003–1043 | `resolveSectionFromRoute`（settings 分支 1025–1042） | 留（URL 读端）；1025–1042 内的副作用（fetchCloudPlusUsage 1032 / prepareEditProfileForm 1034–1036）迁进面板 watch(page) |
| 1045–1051 | `openSettingsPanelFromRoute`（`?setting=theme` 深链） | 留（URL） |
| 1072–1094 | `applyAssetsViewToQuery` / `syncAssetsViewFromRoute` / `handleAssetsViewChange` | 留（与 `?panel` 互清） |
| 1096–1170 | 设置三层 URL：`applySettingsLayersToQuery`(1109–1128) / `syncSettingsLayersFromRoute`(1132–1144) / `openSettingsGroup`(1147–1162) / `closeSettingsGroup`(1164–1170) | 留（§4） |
| 1172–1207 | `withSectionQuery` / `setSectionRoute` / `jumpWithSection` | 留（community/messages 共用） |
| 1359–1362 | `openAvatarFramePanel` | 内化 |
| 1363–1367 | `currentTheme` / `currentThemePreference` / `isHomeCatActive` | 前两者**留**（页根 data-theme），`isHomeCatActive` 面板内派生 |
| 1375–1386 | `themeDisplayText` | 面板内派生 |
| 1387–1389 | `dataPrivacyStatusText` | 面板内派生 |
| 1402–1406 | `cloudPlusUsageText`（依赖 `dataState.cloud.loading` + `cloudPlusUsage`） | **留**（stats 域共用） |
| 1513–1525 | `setThemePreference`（写 themeManager + 页根 data-theme） | 留，面板 emit `theme-change` |
| 1527–1530 | `openProfileSettings`（ProfileHomePanel `@settings`，行 112） | 留 |
| 1544–1592 | `openAssetsPanel` / `openThemePanel` / `openVersionPanel` / `openShippingAddressPanel` / `openPhotoAlbumsPanel` / `openCloudPlusPanel` | 内化（`assets` 除外，见 §2.3） |
| 1601–1640 | `openProfileDataManagement`(1601) / `openAccountSecurityPanel`(1619–1622) / `openProfileDataExport`(1624) / `handleDataPrivacyNavigate`(1628–1634) / `backToProfileSettings`(1636–1640) | 前两者**留一份**（ProfileHomePanel 也调：行 111/117）；其余内化 |
| 1336–1346 / 1737–1810 / 1848–1953 | `editProfileForm`、日期工具、`prepareEditProfileForm` / `open` / `close` / `submitEditProfile` | 迁面板（依赖 showAlert，见 §2.4） |
| 2062–2072 / 2192–2194 | `scheduleIdleTask('tab:settings')`、`ensureTabMounted('settings')` + `preloadSettingsSubPanels()` | 留 |
| 2243–2295 | `settingsWideMq`(2253–2256) / `isSettingsWideViewport`(2260) / `isSettingsTwoPane`(2261–2263) / watch→`body.is-rail-compact`+清 `?group`(2265–2280) / `onDeactivated`(2286–2288) / `onActivated`→`loadFollowMailPrefs`(2290–2295) | **全部留父层**（§5 风险） |
| 2333–2349 | `toggleHideOnlineStatus` / `toggleHideFollowData` | 可内化（需 `notifyStatus`，§2.4） |
| 2359–2423 | follow-mail 4 refs + `loadFollowMailPrefs` / `chooseFollowMailWindow` / `chooseFollowMailDigest` / `toggleFollowMailSetting` | → `useFollowMailPrefs` composable，面板内实例化 |
| 2555–2557 | `handleAvatarClick`（→ `avatarInputRef`） | **留**（上传/裁剪在页根：模板 12–27、`AvatarCropModal` 459–470） |
| 2729–2731 / 2845–2847 | 换账号 / 首屏时 `fetchCloudPlusUsage` | 留 |
| 2827–2828 / 2858–2977 | `resolveSectionFromRoute`、`route.query.{tab,view,panel,group,setting}` 各一条 watch | 留（URL 层） |
| 2985 | `onUnmounted` 摘 `body.is-rail-compact` | 留 |

### 0.3 已查实的死触点（47 里有 2 个是死的 + 1 个死 prop）

- `emit('open-theme')`（533–580 声明、模板 312 绑定）：面板内**零调用点**（1186 行用的是 `choose-theme`）。真源说法见 panel 注释（`open-theme` 保留给左栏/深链），但那两条走的是父层 `openThemeModal`（1505、1576），**不经过这个 emit**。
- `emit('open-data')`（父层 321 绑定）：面板只发 `open-data-management` / `open-data-export`，`open-data` 零调用点。
- prop `subscriptionSummaryText`（409–416 声明）：面板内零引用、宿主也未传 → 死 prop。

> 结论：真实触点 = 21 props 绑定（+2 死声明）+ 26 events 绑定（−2 死绑定）。迁移期可先删死件，契约面自然缩小。

---

## 1. 目标 `SettingsPanel.vue` 契约

**位置**：`src/views/user-center/UserSpace/SettingsPanel.vue`（与 `UserSpaceMain.vue` 同级；不是 `components/`——它不是可复用 UI，而是「设置这一页」的容器）。
**职责**：settings 屏的内容侧（登录提示 / 名牌 / 设置面板 / 12 个三级子页）。**不持有** URL、断点、上传、页根 data-theme。

### 1.1 最终 props（7）

| prop | 类型 | 说明 |
| --- | --- | --- |
| `page` | String, 默认 `'home'` | `?view=` 的镜像（registry 白名单外一律回 `'home'`，归一在宿主做，组件只信） |
| `group` | String, 默认 `''` | `?group=` 镜像（`''` = 一级首页） |
| `securityPanel` | String, 默认 `'email'` | `?panel=` 镜像（仅 `page==='account-security'` 有意义） |
| `twoPane` | Boolean | 宿主 `isSettingsTwoPane` 结果；组件内**不得**再写第二份 `matchMedia` |
| `currentTheme` | String | 解析后的实际主题（供主题行图标/文案） |
| `currentThemePreference` | String | 偏好（`light｜dark｜system｜home-cat｜anniversary-mc`） |
| `cloudPlusUsageText` | String | 宿主 stats 域产出（`ProfileSettingsPanel` 第 3 个取值源，见 1402–1406） |

**不传入、组件内自取**（`storeToRefs(authStore)`，符合 AGENTS.md §3「用户状态一律从 authStore 取」）：
`isLoggedIn` / `userInfo.email` / `userInfo.username` / `userInfo.bio` / `userInfo.avatarUrl` / `userInfo.hideOnlineStatus` / `userInfo.hideFollowData` / `userInfo.role==='admin'`。
派生：`dataPrivacyStatusText`（`joinDate && birthday`）、`themeDisplayText`、`isHomeCatActive`、`editOpen = page==='edit-profile'`、`inlinePanel = page ∈ 子页集`、`inlinePanelTitle = registry(page, securityPanel)`。

### 1.2 最终 emits（8）

| emit | 载荷 | 宿主承接 |
| --- | --- | --- |
| `open-page` | `(pageId, opts?)`，`opts.securityPanel` 用于 `account-security` | `jumpWithSection('settings', pageId)`，并先写 `settingsSecurityPanel`（保持 1619–1622 的「先内存后跳」顺序） |
| `close-page` | — | `backToProfileSettings()`(1636) |
| `open-group` | `(groupId)` | `openSettingsGroup`(1147) 落 `?group=` |
| `close-group` | — | `closeSettingsGroup`(1164) |
| `back` | — | `switchTab('posts')`（跨 tab） |
| `change-avatar` | — | `handleAvatarClick`(2555)（上传/裁剪在页根） |
| `theme-change` | `(preference)` | `setThemePreference`(1513)（写 themeManager + 页根 `data-theme`） |
| `logout` | — | `handleLogout`(2216) |

### 1.3 slots / expose

| 接口 | 用途 |
| --- | --- |
| `slot="assets"` | `AssetsHubPanel` 留在宿主渲染（它和 assets tab 共享 6 个 points-card props + 8 个 events，见 178–196 vs 405–423）；`page==='assets'` 时渲染此槽 |
| `expose: getScrollEl()` | 可选。仅当外层 `.tab-page` 也搬进组件时才需要；**默认方案不搬**（§2.3），故本项可省 |
| `expose: reloadFollowMail()` | 仅当 follow-mail 采用「父层 onActivated 驱动」时用；默认方案由组件自己的 `onActivated` 驱动（§5.4），故可省 |

### 1.4 迁移期的中间契约（每步都能独立跑绿）

| 阶段 | props | emits |
| --- | --- | --- |
| P1 机械镜像 | 21（原样）+ `isLoggedIn` | 26（原样）+ `login` |
| P2 派生内化 | 13（去 userEmail/username/bio/avatarUrl/isHomeCatActive/themeDisplayText/dataPrivacyStatusText/showBack + inlinePanel/inlinePanelTitle/editOpen 三合一为 `page`） | 26 |
| P3 副作用内化 | 10（去 hide*/follow-mail 四个） | 21（去 5 个 toggle/choose） |
| P4 事件收敛 | 9 | 8 |
| P5 registry | 7 | 8 |

---

## 2. 47 触点逐条归属

### 2.1 21 props

| # | prop（模板行） | 判定 | 依据 |
| --- | --- | --- | --- |
| 1 | `show-back` 283 | 内化（恒 true） | 唯一宿主，`showBack` 只透传给 `UserCenterPageHeader`（panel 33） |
| 2 | `user-email` 284 | 内化 | `authStore.userInfo.email`；panel 只用于身份卡/复制 |
| 3 | `cloud-plus-usage-text` 285 | **留父** | 依赖 `dataState.cloud.loading` + `cloudPlusUsage`（1391–1405），与 Cloud+ 页共用 stats 域 |
| 4 | `data-privacy-status-text` 286 | 内化 | `isProfileBasicsComplete`(1243) = `joinDate && birthday`，纯派生 |
| 5 | `theme-display-text` 287 | 内化 | 1375–1386 只读 `currentThemePreference`/`currentTheme` |
| 6 | `is-home-cat-active` 288 | 内化 | `isHomeCatTheme()` 双判定（1365–1367），面板内同样可达 |
| 7 | `current-theme` 289 | **留父** | 页根 `:data-theme`（模板 11）与全部 tab 共用，移动会造成第二份状态 |
| 8 | `hide-online-status` 290 | 内化 | 真源 `profiles.hide_online_status`（authStore） |
| 9 | `hide-follow-data` 291 | 内化 | 同上（`hide_follow_data`） |
| 10–13 | `follow-mail-*` 292–295 | 内化 | 2359–2423 全部可封装成 `useFollowMailPrefs`（RPC 只在 `mail-notify-api` 内） |
| 14 | `two-pane` 296 | **留父** | 断点唯一真源 `settingsWideViewport` + `body.is-rail-compact`（2243–2295）；panel 1305 明确禁止二次 `matchMedia` |
| 15 | `avatar-url` 297 | 内化 | `userInfo.avatarUrl`(1238)；上传成功经 authStore 回流 |
| 16 | `username` 298 | 内化 | 同上 |
| 17 | `bio` 299 | 内化 | 同上 |
| 18 | `edit-open` 300 | 内化 | 等价于 `page==='edit-profile'`（`settingsSection`） |
| 19 | `inline-panel` 301 | 内化 | 等价于 `page ∈ 子页集`（837–853 的 computed） |
| 20 | `inline-panel-title` 302 | 内化 | 等价于 `registry(page, securityPanel).title` |
| 21 | `active-group` 303 | **留父** | `?group=` 真源，`open-group` 契约锁定（`tests/unit/settings-layer-url.test.js` 断言 `props.activeGroup`） |

小计：**内化 17 / 留父 4**（3、7、14、21）。P2 一次性替换 18/19/20 → 单一 `page`。

### 2.2 26 events

| # | event（模板行） | 判定 | 依据 |
| --- | --- | --- | --- |
| 1 | `back` 304 | **留父** | `switchTab('posts')` 跨 tab |
| 2 | `close-panel` 305 | 内化 | `page='home'` |
| 3 | `open-group` 306 | **留父** | 落 `?group=` |
| 4 | `close-group` 307 | **留父** | 清 `?group=` |
| 5 | `change-avatar` 308 | **留父** | 上传管线在页根（12–27 隐藏 input、459–470 裁剪层、2559–2585 读文件） |
| 6 | `open-avatar-frames` 309/352 | 内化 | `page='avatar-frame'`（`AvatarFramePanel` 只有 `avatar-url`/`close`） |
| 7 | `open-edit-profile` 310 | **混合**：面板内改 `open-page('edit-profile')`；父层函数留一份 | `ProfileHomePanel @edit-profile`（111）也走该函数 |
| 8 | `close-edit` 311 | 内化 | 面板内 1444/1472/1482 |
| 9 | `open-theme` 312 | **删（死）** | 面板零调用点，见 §0.3 |
| 10 | `choose-theme` 313 | **留父**（改名 `theme-change`） | 写 themeManager + 页根 `data-theme`（1513–1525） |
| 11 | `open-assets` 314 | **留父（改 slot）** | 与 assets tab 共用 6 props/8 events（178–196 vs 405–423） |
| 12 | `open-address` 315 | 内化 | 1582 只做 `jumpWithSection` |
| 13 | `open-photo-albums` 316 | 内化 | 1585 |
| 14 | `open-cloud` 317 | 内化 | 1590；`CloudPlusPanel` 无 props |
| 15 | `open-notification-settings` 318 | 内化 | 318 是内联 `jumpWithSection`；组件无 props |
| 16 | `open-security` 319 | 内化 | `open-page('account-security', { securityPanel })`，等价 1619–1622 |
| 17 | `open-version-settings` 320 | 内化 | 1579 |
| 18 | `open-data` 321 | **删（死）** | 面板零调用点 |
| 19 | `open-data-management` 322 | **混合**：面板内改 `open-page`；父层函数留一份 | `ProfileHomePanel @data-management`（117） |
| 20 | `open-data-export` 323 | 内化 | 1624 |
| 21 | `logout` 324 | **留父** | `logoutAndReload`（2216–2220），左栏「退出登录」共用（2325） |
| 22 | `toggle-hide-online` 325 | 内化 | `authStore.updateUserProfile` + 失败提示（2333–2340） |
| 23 | `toggle-hide-follow-data` 326 | 内化 | 2342–2349 |
| 24 | `toggle-follow-mail` 327 | 内化 | 2410–2423 |
| 25 | `choose-mail-window` 328 | 内化 | 2382–2397（含跳 `/user-space/subscriptions`） |
| 26 | `choose-mail-digest` 329 | 内化 | 2400–2408 |

小计：**内化 14 / 留父 5（back/open-group/close-group/change-avatar/choose-theme→theme-change/logout 中 6 项，其中 open-assets 走 slot）+ 混合 2 + 删除 2**。

### 2.3 必须留父层的三件事（判断依据）

1. **导航**：`switchTab`（2171–2214）、`jumpWithSection`（1196–1207）、`setSectionRoute`（1181–1194）住在 `currentTab`/`SECTION_REFS` 上，community/messages 共用同一套；搬走等于把通用 section 模型私有化。
2. **`isSettingsTwoPane` + `body.is-rail-compact`**：class 挂在 `body`，消费方 `.tab-page`/`.unified-nav-surface` 在页面根之外（2243–2252 已写明）；且离场清理有三处（watch 2265–2280、`onDeactivated` 2286、`onUnmounted` 2985）。
3. **上传**：`avatarInputRef`/`profileBackgroundInputRef`/`pointsCardInputRef`（12–27）与唯一 `AvatarCropModal`（459–470）在页根；`handleCropConfirm` 一份分发三种用途（头像/背景/积分卡面）。**另**：`AssetsHubPanel` 的 points-card 状态（1261–1266、2529–2534）与 assets tab 共享 → 用 `slot="assets"` 留在宿主。

### 2.4 内化时带出的两个函数型依赖（不得复制实现）

- `showTopNavStatus`（1440–1446）：`showIsland.notify` + `actionTab → switchTab` 映射。内化 toggle/follow-mail 会产生 5 处失败提示 → 用 `props.notifyStatus`（Function，默认 no-op）注入，实现仍只有父层那一份。
- `showAlert`（1804–1808）：`CommonAlertModal`（452–458）在页根。若把 `submitEditProfile` 搬进组件，需 `props.notifyAlert`（Function）；**更省的方案**：P3 只搬表单状态与校验，`submit` 仍留父层（父层已有 `openEditProfileModal` 的 prepare 入口），见 §5 P3 两选项。

---

## 3. 层级四名收敛 + 子页 id 单源化

### 3.1 四个名字实际是三层半

| 现名 | 真源 | 真实层级 |
| --- | --- | --- |
| `settingsSection` / `?view=` | 800 | **第 2 层：page**（`home` 是第 1 层；`edit-profile`、11 个子页都在这一层） |
| `settingsGroupId` / `?group=` | 835 | **第 1.5 层：group**（左目录组页；只从 `home` 进入） |
| `settingsSecurityPanel` / `?panel=` | 833 | **第 3 层：securityPanel**（仅 `page==='account-security'`） |
| `settingsInlinePanel`（computed） | 837–853 | **不是一层**，是 `page` 的投影（`page ∈ 11 个 id`）。正是「四名并存」的根源 |

**收敛口径（目标状态机）**：`(group, page, securityPanel)` + 4 条不变量

1. `group !== '' ⇒ page === 'home'`（`openSettingsGroup` 1150–1151 已强制）
2. `securityPanel !== ''` 只在 `page === 'account-security'` 时落 URL（`applySettingsLayersToQuery` 1120–1126 已强制）
3. `page ∉ 白名单 ⇒ 'home'`（1026–1030 已强制，保留）
4. 非 `tab=settings` ⇒ `group=''` 且 `panel` 被清（1111–1115 / 1133–1136 已强制）

> 现状其实已经是这三层，只差**把它命名成三层**：删 `settingsInlinePanel`（投影）、把 `SETTINGS_INLINE_TITLES` 与 `INLINE_PANEL_RAIL_GROUP` 收进同一张表。

### 3.2 当前子页 id 的 7 处维护点

| # | 位置 | 内容 | 处置 |
| --- | --- | --- | --- |
| 1 | `UserSpaceMain.vue:803–826` | `SETTINGS_SECTIONS`（13） | → registry `SETTINGS_PAGE_IDS` |
| 2 | `UserSpaceMain.vue:837–853` | `settingsInlinePanel` 白名单（11） | 删（`page !== 'home' && page !== 'edit-profile'`） |
| 3 | `UserSpaceMain.vue:854–865` | `SETTINGS_INLINE_TITLES`（10，缺 account-security） | → registry `title` |
| 4 | `UserSpaceMain.vue:367–424` | 模板 12 分支 v-if 链 | → 组件内 `SETTINGS_PAGE_COMPONENTS` 映射（§3.4） |
| 5 | `ProfileSettingsPanel.vue:1335–1346` | `INLINE_PANEL_RAIL_GROUP`（10） | → registry `railGroup`，面板直接 import |
| 6 | `async-loaders.js:60–65` | `settingsSubPanelLoaders`（3） | 与 `createPanelAsync` 的说明符必须逐字一致（文件注释已警告） |
| 7 | `ProfileSettingsPanel.vue:875–1232` | catalog 的 `run: () => emit('open-xxx')` | → `run: () => openPage('xxx')`（P4） |

### 3.3 目标真源文件 `src/config/settings-pages.js`（纯数据，不 import .vue）

```js
// 设置三级页登记表 —— 唯一真源。宿主 / 面板 / 探针说明都从这里取。
// 层级：home(第1层) → group(?group，第1.5层) → page(?view，第2层) → securityPanel(?panel，第3层)
export const SETTINGS_PAGES = {
  home:            { title: null,           railGroup: '',           kind: 'home' },
  'edit-profile':  { title: null,           railGroup: 'g-profile',  kind: 'edit' },
  'account-security': { titleFrom: 'securityPanel', railGroup: 'g-security', kind: 'page' },
  'data-privacy':  { title: '数据与隐私',    railGroup: 'g-data',     kind: 'page' },
  'data-management': { title: '数据与隐私',  railGroup: 'g-data',     kind: 'page' }, // 见注①
  'data-export':   { title: '导出我的数据',  railGroup: 'g-data',     kind: 'page' },
  'avatar-frame':  { title: '头像框',        railGroup: 'g-profile',  kind: 'page' },
  'notification-settings': { title: '通知设置', railGroup: 'g-notify', kind: 'page' },
  assets:          { title: '资产',          railGroup: 'g-storage',  kind: 'page' },
  theme:           { title: '主题设置',      railGroup: 'g-general',  kind: 'page' },
  version:         { title: '版本',          railGroup: 'g-general',  kind: 'page' },
  'shipping-address': { title: '收货地址',   railGroup: 'g-storage',  kind: 'page' },
  'photo-albums':  { title: '图文',          railGroup: 'g-storage',  kind: 'page' },
  'cloud-plus':    { title: 'Cloud+',        railGroup: 'g-storage',  kind: 'page' },
};
export const SETTINGS_PAGE_IDS = Object.keys(SETTINGS_PAGES);
export const isSettingsPage = (id) => Object.hasOwn(SETTINGS_PAGES, String(id || ''));
export const settingsPageTitle = (id, securityPanel = '') =>
  id === 'account-security'
    ? resolveAccountSecurityPanelTitle(securityPanel)      // 唯一例外，仍走 account-security-panels.js
    : SETTINGS_PAGES[id]?.title || '';
export const settingsRailGroup = (id) => SETTINGS_PAGES[id]?.railGroup || '';
```

注①：catalog 里这一条的 id 是 `data-privacy`（987），而 `page` 用的是 `data-management`（374/806）。**这是现存的一处名字分裂**：`catalog.id='data-privacy'` 只用于行 id，`run` 发的是 `open-data-management`。收敛时建议**保留 `data-management` 作为 page id**（URL 里已存在，改名会破深链），在 registry 注明「行 id ≠ page id」。

### 3.4 id → 组件映射放在 UI 层（`SettingsPanel.vue`），并由单测锁齐

```js
const SETTINGS_PAGE_COMPONENTS = {
  'edit-profile': EditProfilePanel,
  'account-security': AccountSecurityPanel,
  'data-management': DataPrivacyPanel,
  'data-export': DataExportPanel,
  'avatar-frame': AvatarFramePanel,
  'notification-settings': NotificationSettingsInline,
  theme: ThemePanel,
  version: VersionPanel,
  'shipping-address': ShippingAddressPanel,
  'photo-albums': PhotoAlbumsPanel,
  'cloud-plus': CloudPlusPanel,
  // assets 走 <slot name="assets">，不在此表（与 assets tab 共享状态）
};
const pageProps = computed(() => ({
  inline: true,
  isAdmin,                       // data-management
  initialPanel: props.securityPanel,   // account-security
  avatarUrl,                     // avatar-frame
  currentThemePreference,        // theme
}));
```
模板：`<component :is="SETTINGS_PAGE_COMPONENTS[page]" v-if="..." v-bind="pageProps" @back="closePage" @close="closePage" />`
⚠️ **不要**包 `KeepAlive`/`v-show`：`DataExportPanel`（149–163 `pollTimer`）靠 `v-if` 卸载停轮询（模板 364–366 注释）。

**新增单测**（建议 `tests/unit/settings-pages-registry.test.js`）三条：
1. `Object.keys(SETTINGS_PAGE_COMPONENTS) ∪ {'home','assets'} === SETTINGS_PAGE_IDS`；
2. `SETTINGS_PAGES[id].railGroup` 都能在 `ProfileSettingsPanel` 的 `GROUPS`（610–652）里找到对应 `g-<id>`；
3. `async-loaders.js` 的 3 个 loaders 说明符 ⊆ 组件映射的 import 说明符（防重复 chunk）。

### 3.5 其它「名字分裂」顺带登记

- `assets` 一 id 两义：assets **tab**（`switchTab('assets')`，1015–1018）与设置**子页**（`jumpWithSection('settings','assets')`，1571）。registry 里只能有一个，建议在 `SETTINGS_PAGES.assets` 上加注释并保持现有行为（不改名，避免破深链）。
- `?setting=theme`（1045–1051）是第 4 个参数名，属历史深链，**不并入** `page`（并入会与 `?view=theme` 冲突）；保持现状但在 registry 注释里点明。

---

## 4. 三层 query 归属：全部留父层（CTRL）

**结论：`?view` / `?group` / `?panel` 三个参数的读写都留在 `UserSpaceMain.vue`；`SettingsPanel.vue` 是纯受控（props 进、意图 emit 出）。**

四条依据（都是可复查的硬依赖，不是偏好）：

1. **`?view` 是通用 section 模型的一部分**：`SECTION_REFS`(1058–1062) / `SECTION_DEFAULTS`(879–883) / `withSectionQuery`(1172–1179) / `setSectionRoute`(1181–1194) / `jumpWithSection`(1196–1207) 同时服务 community / messages / settings。把 settings 的 view 搬进组件 = 把一张表拆成两处真源。
2. **`?panel` 与资产页共用**（1105–1106、1072–1094、2104–2113）：两侧互相清理，`syncUserSpaceTabRoute`(2079–2118) 还把 `group/panel/view` 三者的「是否变化」合并成一个短路判据。分开持有必然出现「一边清、一边留」的悬挂参数。
3. **`?group` 的写入者必须是持有 `?group` 的人**：两栏断点 watch 在横↔竖时要清 `?group`（2265–2280），而断点归父层（§2.3）。若 group 归组件，父层就得反向调用组件方法，控制流倒置。
4. **源码守卫已经锁了这条**：`tests/unit/settings-layer-url.test.js:44–52` 断言 `MAIN_SRC` 含 `applySettingsLayersToQuery` / `syncSettingsLayersFromRoute` / `route.query.group` / `normalizeAccountSecurityPanel(route.query.panel)`；同时断言 `PANEL_SRC` 含 `props.activeGroup` 且**不含** `const activeEntryId = ref(`。搬家必然改测试 —— 而这条测试记录的是一次真实报障（通行密钥页刷新回落「更换邮箱」）。

**可选（P6，收益小、成本中）**：把上述 5 个函数整体抽成 `composables/useSettingsLayers.js`，父层 `const {...} = useSettingsLayers({ route, router, currentTab, refs })`。此时必须把 `settings-layer-url.test.js` 的 `MAIN_SRC` 改成「MAIN_SRC + 该 composable 源码」拼接读，并在 commit message 里说明「真源未变，只是落点变了」。**不做也不影响本蓝图其余部分。**

---

## 5. 分步迁移顺序（每步独立可绿）

> 统一约定：每步结束跑 `npm run verify`（纯搬运可先 `verify:fast`，但 P1/P5 必跑全量）+ `node scripts/probes/probe-settings-glass.mjs`、`probe-settings-panels.mjs`、`probe-user-space-ia.mjs`；P1/P5 另跑 `npm run compare:builds -- /tmp/dist-before dist-check`（重构验证协议 L3）。

### P0 基线（不改代码）
```bash
mv dist-check /tmp/dist-before 2>/dev/null; npx vite build --outDir dist-check
node scripts/probes/probe-settings-glass.mjs   # 记录 PASS/FAIL 基线
node scripts/probes/probe-settings-panels.mjs
npm run verify                                 # 记录 lint 警告数 / 棘轮余量
```

### P1 骨架搬运（零行为变化）
1. 新建 `SettingsPanel.vue`，把模板 **262–427**（login-prompt → `</transition>`）整块搬入；父层 250–261 的外层 `div.tab-page.settings-shell` **保留**（`:ref="setTabPageRef('settings', el)"` 是滚动容器，见 §5 风险 6）。
2. props 机械镜像 21 个 + `isLoggedIn`；emits 机械镜像 26 个 + `login`（login-prompt 里 `showLoginModal = true` → `emit('login')`，父层 `@login="showLoginModal = true"`）。
3. 13 个 `createPanelAsync`（535–589）**随组件迁 12 个**（`AssetsHubPanel` 留 565–567，因为 assets tab 也用）。
4. 组件内 import `EditProfilePanel` 等改用相对路径 `./components/...`；`async-loaders.js` 的 3 个 loader 说明符**逐字核对**。
5. 绿判据：`compare:builds` 的「变化 CSS 声明级比对」为空；两个探针全 PASS；DOM 结构不变。

### P2 派生内化（去 9 个 props）
- 组件内 `storeToRefs(authStore)` 取 `isLoggedIn/userInfo`，替掉 #1/2/4/5/6/8→13/15/16/17（9 项）。
- 新增 `page` prop（= 父层 `settingsSection`），替掉 `editOpen`/`inlinePanel`/`inlinePanelTitle` 三项。
- 删死 prop `subscriptionSummaryText`（409–416）。
- 父层 `resolveSectionFromRoute` 里的 `prepareEditProfileForm()`（1034–1036）不动（P3 再议）。
- 绿判据：`probe-settings-panels` 的「右栏子页 / 返回条左缘」断言全绿；`settings-search-field.test.js` 不受影响。

### P3 副作用内化（follow-mail + 两个隐私开关）
- 新建 `composables/useFollowMailPrefs.js`：搬 2359–2423（4 refs + 4 函数），保留 `mail-notify-api` 4 个 import、`/user-space/subscriptions` 跳转、`MAX_ONLY_REQUIRED` 分支。
- 组件 `onActivated(() => reload())` 替代父层 2290–2295 的 `loadFollowMailPrefs()`（子组件**确实会收到 activated/deactivated**，证据：`ProfileSettingsPanel.vue:808–809` 已在用）。
- 两个开关改组件内直写 `authStore.updateUserProfile`，失败提示走 `props.notifyStatus`（父层唯一实现，1440–1446）。
- 删除父层 2333–2423 与 632–638 import。
- 绿判据：手动验「切走再切回设置 → 邮件偏好被重读」（探针不覆盖，必须在验收记录里写成「人眼确认」）。

### P4 事件收敛（26 → 8）
- catalog（875–1232）里 14 处 `emit('open-xxx')` → `openPage('xxx')`；`open-security` 带第二参 → `openPage('account-security', { securityPanel })`。
- 删死绑定 `open-theme`(312) / `open-data`(321) 及面板对应声明。
- `open-assets` 改 `<slot name="assets">`：父层在组件内放 `<AssetsHubPanel ...原 405–423 全量绑定... />`。
- `choose-theme` → `theme-change`。
- 绿判据：`settings-layer-url.test.js` 仍绿（`props.activeGroup` 未改名）。

### P5 registry 单源
- 新增 `src/config/settings-pages.js`（§3.3）；父层删 803–826 / 854–865；`settingsInlinePanel`(837–853) 删除，改 `inlinePanel = page !== 'home' && page !== 'edit-profile'`。
- `ProfileSettingsPanel` 的 `INLINE_PANEL_RAIL_GROUP`(1335–1346) 改 `import { settingsRailGroup } from '@/config/settings-pages.js'`；`inlinePanelTitle` 改为组件内派生（或继续由 SettingsPanel 传，二选一，**不要两处都算**）。
- 模板 v-if 链 → `SETTINGS_PAGE_COMPONENTS`（§3.4）+ 新单测（§3.4 三断言）。
- 绿判据：新单测绿 + `probe-settings-panels` 的「左栏高亮组」断言（264 行）绿。

### P6 收尾
- 文档数字：`AGENTS.md` §0 的「src/ 773 个源文件」由 `npm run check:doc-truth` 对账（**新增 1 个 .vue 会让它红**，提交后必须同步；`--update` 只改字节预算基线，不改数字锚点）。
- `npm run check:layering`：新文件**不得**直接 `supabase.from/rpc`（全部走 composable/api 层）。
- `npm run check:dark-tokens:strict` / `check:important-budget`：搬样式时不许新增裸色值与 `!important`。
- 可选 §4 的 composable 化 + 测试拼接。

---

## 6. 风险清单（按「会不会静默坏」排序）

### 6.1 `body.is-rail-compact` 泄漏（高，已出过事）
- 现状：watch 2265–2280 挂、`onDeactivated` 2286 摘、`onUnmounted` 2985 摘。三处缺一都会把首页/他人空间的 240px 左栏压成 88px。
- 抽离后极易犯的错：让 `SettingsPanel` 自己去 toggle，但它是 KeepAlive 内的子组件 —— 离开「我」页时它拿到的是 `deactivated`（会触发），而**若 P1 把它包进 `v-if` 的自造外壳**，deactivated 语义就变了。
- 纪律：**class 只由父层写**；任何「组件内 onDeactivated 顺手摘 class」的写法都不许加。

### 6.2 内层 `v-if` 与轮询（高）
- `DataExportPanel` 有 `pollTimer`（149–163）。模板 364–366 的注释是契约：离开档位必须卸载。
- 抽离时若为了「切页更快」改成 `v-show` 或包 `<KeepAlive>`，症状是「后台持续轮询导出进度」——无报错、无测试红。
- 纪律：子页切换保持 `v-if`；`SETTINGS_PAGE_COMPONENTS` 方案里也必须 `v-if`（§3.4 已写）。
- 相关先例：assets 的 `AssetsHubPanel ↔ SponsorPanel` 明确「不要再包 out-in」（模板 145–147，会导致 `isLeaving` 不复位、整块空白）。

### 6.3 两栏断点漂移（高）
- 唯一真源 `settingsWideViewport`（`composables/useSettingsChrome.js`，模块单例，同时被 `isGlobalNavbarVisible` 读）。
- 已踩过的坑：各建一个 ref、各听一次 `change` → 断点瞬间「一边两栏一边单栏」（2260 注释）。
- 抽离后：`SettingsPanel` 只吃 `twoPane` prop；**不许**出现第二个 `matchMedia('(orientation: landscape) and (min-width: 1024px) and (min-height: 600px)')`。`ProfileSettingsPanel.vue:1305` 与 `useSettingsChrome` 的注释都要保留。

### 6.4 KeepAlive `onActivated/onDeactivated`（中）
- 子组件**会**收到 activated/deactivated（证据：`ProfileSettingsPanel.vue:808–809` 已依赖）。
- 因此 follow-mail 的「每次激活重读」（2290–2295）可以随组件迁；但 P3 之后要**人眼验一次**「从内容页切回设置 → 偏好是新值」，探针不覆盖这条。
- `setSettingsImmersive(false)` 仍必须留在 `ProfileSettingsPanel` 的 `onBeforeUnmount` + `onDeactivated`（805–809）：本页被缓存时 onBeforeUnmount 不跑。

### 6.5 顶部留白 `--userspace-nav-h` 的三段耦合（中）
- 三个写者：宿主 `syncUserspaceNavHeight`(2781–2795) 写页根变量；`ProfileSettingsPanel` 的 `navTopOffset`(749–800) 在子页时把本地覆盖成 0；`shellStyle`(1318–1322) 把它写成 `padding-top`。
- 抽离只动 DOM 层级、不动这三段；若 `SettingsPanel` 自己又包一层有 `padding` 的壳，会出现「78px 白留 + 再叠一层」。
- 探针兜底：`probe-settings-panels` 的「返回按钮与内容左缘对齐」与 `probe-settings-glass` 的导航岛留白断言。

### 6.6 外层 `.tab-page` 的 `:ref` 是滚动容器（中）
- `saveTabScrollPosition`/`restoreTabScrollPosition`(953–975) 用 `setTabPageRef('settings', el)` 的 DOM 节点 `scrollTop`；`ProfileSettingsPanel.resetPaneScroll`(674–688) 也 `root.closest('.tab-page')`。
- 若把外层 div 一起搬进组件，父层拿不到节点 → 切 tab 回来滚动位置丢失（静默）。
- 纪律：外侧 `div.tab-page.profile-tab.settings-shell`（255–261）**留在父层**；`.settings-shell` 背景规则（`styles/profile-base.css:24`）与 `.settings-shell .profile-page-content` 内衬（57–60）都以它为锚。

### 6.7 其它已登记的小坑
- `transition name="profile-panel-fade" mode="out-in"`（270）与面板 `key="settings-shell"` 固定：换 key 会重建面板，丢左栏选中态与搜索词（275 注释）。
- 深链 `?setting=theme`（1045–1051）依赖「已切到 settings 且 page==='home'」才开主题页；P4 改事件后必须回归这条。
- `?view=assets` 在 posts 下会 `switchTab('assets')`（1015–1018）——与设置子页 `assets` 同 id 不同义，registry 里必须注释。
- 新组件若直接 `supabase.*` 会破 `check:layering`（棘轮 133 处 / 27 文件，新文件违规即红）。
- 新增 1 个 `src/**/*.vue` 会让 `check:doc-truth` 的 src 计数对不上（AGENTS.md §0 的 773）。

---

## 7. 待人工确认（本蓝图不能替用户定的）

1. **`open-page` 的粒度**：建议 `(pageId, { securityPanel })`。若坚持「一个设置项一个事件」，就保留 14 个 `open-*`，P4 可跳过（代价：触点 47 → 30 左右）。
2. **`assets` 走 slot 还是留在父层模板**：slot 更省 props 通道；若不想让宿主模板再出现 `<AssetsHubPanel>` 两份（178–196 与 405–423），可把「设置内的 assets」改成「切 assets tab」（改变现有行为，需产品确认）。
3. **`edit-profile` 表单归属**：搬进组件（表单状态 + 校验，`submit` 留父层走 `notifyAlert`）vs 全留父层。前者减约 150 行，后者零风险但父层仍背着 `editProfileForm`/日期工具（1737–1810）。
4. **是否做 §4 的 `useSettingsLayers` 抽取**：会动 `settings-layer-url.test.js`。

---

## 8. 一句话总账

搬 **~180 行模板 + ~450–500 行脚本**（预计父文件 3141 → **约 2480–2500**，新组件 **约 520–560 行**）；触点 **47 → 最终 7 props + 8 emits**；子页 id 从 **7 处维护点 → 1 张 registry + 1 张组件映射（+1 条单测锁齐）**；`?view/?group/?panel` 三参数 **全部留在父层**，组件永远只做受控呈现。



