# UserSpace「设置」子 tab 屎山扫描（只读审计）

- 审计对象：`src/views/user-center/UserSpace/` 设置子 tab 及其三级子页
- 仓库：`/Users/ryyik/Documents/BOHLITEForMacLatest/BOHLITEBeta2.5`（Vue3 + Vite SPA）
- 方式：只读（Read / grep / wc），**未修改任何仓库文件，未跑 npm / 构建**
- 实测日期：2026-12-08

## 实测口径（可复现）

| 结论 | 判据命令 |
| --- | --- |
| 文件行数 | `wc -l src/views/user-center/UserSpace/components/{ProfileSettingsPanel,AccountSecurityPanel,EditProfilePanel,ThemePanel,VersionPanel,DataExportPanel,DataPrivacyPanel,ShippingAddressPanel,PhotoAlbumsPanel,CloudPlusPanel,SettingsSubpageHeader}.vue src/composables/useSettingsChrome.js src/views/user-center/UserSpace/UserSpaceMain.vue src/views/user-center/UserSpace/styles/settings-glass.css` |
| settings-glass.css 被 14 处 scoped `@import` | `grep -rln "styles/settings-glass.css" src/`（14 个文件，全部 `<style scoped>`） |
| 无 TODO/FIXME/HACK | `grep -n -E "TODO\|FIXME\|HACK\|XXX" <上述文件>` → 0 命中 |
| 无 console.* | `grep -n -E "console\.(warn\|error\|log)" <上述文件>` → 0 命中（统一走 `logger`） |
| 无 eslint-disable / @ts-ignore | `grep -rn "eslint-disable\|@ts-ignore" <上述文件>` → 0 命中 |
| prop drilling 47 触点 | `UserSpaceMain.vue:282-331`：`:xxx` 21 个 + `@xxx` 26 个 |

## 实测数字

| 文件 | 行数 | 结构 |
| --- | --- | --- |
| UserSpaceMain.vue | 4307 | 宿主：tab / 滚动 / 预载 / 设置三层 URL / 资产 / 论坛会话 / 主题 / 头像裁剪 |
| ProfileSettingsPanel.vue | 2169 | template 1-312 / script 314-1513（1200 行）/ style 1515-2169（655 行） |
| AccountSecurityPanel.vue | 1393 | template 1-469 / script 471-1195 / style 1197-1393 |
| settings-glass.css | 901 | 24,232 字节，被 14 个 SFC 各自 scoped `@import` |
| EditProfilePanel.vue | 591 | |
| DataExportPanel.vue | 347 | |
| ThemePanel / VersionPanel | 251 / 225 | |
| ShippingAddressPanel / CloudPlusPanel / SettingsSubpageHeader | 135 / 129 / 117 | |
| DataPrivacyPanel / PhotoAlbumsPanel | 94 / 55 | |
| useSettingsChrome.js | 49 | 模块级单例（断点 + 沉浸态） |

---

## 维度 1 · 超大文件 / 职责过多

**结论**：三个文件是屎山主体 —— 一个 4307 行宿主、一个 2169 行「万能」面板、一个 1393 行「五合一」安全面板。
判据：上表 `wc -l`；职责清点见下。

- **ProfileSettingsPanel 一个组件承担 9 件事**：设置搜索（`1437-1464`）、目录数据源 catalog（`875-1259`，约 380 行内联数据）、行渲染 + 脚注规则（`1277-1284`）、桌面左栏导航（`76-117`）、身份卡双形态（`143-234`）、导航岛高度实测（`750-809`）、沉浸态广播（`1317-1329`）、邮箱复制（`822-854`）、重播首屏开场画（`363-384`）。
- **AccountSecurityPanel 五个屏挤一个文件**：更换邮箱 / 修改密码 / 通行密钥 / 登录设备 / 注销账号，各自独立表单状态 + 错误态 + 二次确认计时器（`584`、`630`），其中约 1/3 是不可达分支（见维度 2）。
- **UserSpaceMain 是「上帝宿主」**：设置段只是其中四块（`250-429` 模板、`856-1270` 三层 URL、`2100-2506` 资料表单、`2844-3010` 两栏断点 + 邮件偏好），另含论坛会话、滚动记忆、预载、主题、头像裁剪、赞助弹层。
- **settings-glass.css 的 14 份 scoped 副本**：24,232 字节 × 14 ≈ **340 KB（估计，构建压缩前）**；更麻烦的是每条 `.gs-*` 规则被注入各自的 `data-v-*`，于是**新增一个设置子页就必须记得再 `@import` 一次**，否则样式静默失效（`SettingsSubpageHeader.vue:46-51` 已用实测事故记过这个坑）。这是「改一处要动十四处」的典型。

---

## 维度 2 · 死代码

**结论**：设置域的死代码量可观，且有两处**用户可见**的功能缺口藏在死分支后面。

已确认不可达 / 从未使用：

- `ProfileSettingsPanel.vue:538` `'open-theme'` 声明在 `defineEmits` 里但全文件**从未 emit**；宿主 `UserSpaceMain.vue:313` 的 `@open-theme` 是死监听（注释自称「不是死代码」，但实际 emit 点已不存在）。
- `ProfileSettingsPanel.vue:557` `'open-data'` 同理：从未 emit，宿主 `:322` 死监听（真正用的是 `'open-data-management'`）。
- `ProfileSettingsPanel.vue:409-412` `subscriptionSummaryText`：声明了但模板 / 逻辑均未消费，宿主也已停止传入（`UserSpaceMain.vue:1903` 注释确认「已删除」）——两端只删了一端。
- `ProfileSettingsPanel.vue:476-479` `followMailCanRealtime`：宿主 `:295` 传入、`2962/2974/2989` 三处维护，但面板**一次都没读** ⇒ 「Max+ Only」徽标（`1050`）与真实权益无关，整条权益缓存链路白跑。
- `ProfileSettingsPanel.vue:1506-1512` `handleBack` 的 `if (activeEntryId.value)` 分支不可达：该页头只在 `isHome` 渲染（`v-if="isHome"`），而 `isHome` 蕴含 `!activeEntry`。
- `AccountSecurityPanel.vue` 非 inline 分支整块死：`12-15` 内联样式、`18-23` 页头、`539` `isFromUserSpace`、`825-832` `goBack`、`838` `headerTitle`、`844` `entryPanel`、`865-871` `handleHeaderBack`、`1187-1194` `?panel=` watch。依据：`src/router/routes/compat.ts:169-171` 已把 `/user-space/account-security` 改成 redirect，唯一消费方 `UserSpaceMain.vue:381-386` 恒传 `inline`。
- `AccountSecurityPanel.vue:28-30` + `940-994` + `996-1005` + `848-851`：菜单态（`securityGroups` + `GroupedSettingList` + `onSecurityRow` + `backToMenu`）在生产**不可达** —— `activePanel` 初值 `'menu'` 会在 `onMounted`（`1166`）被 `applyEntryPanel('email')` 覆盖。
- **功能缺口 1**：`AccountSecurityPanel.vue:293-347`「登录设备」屏只有手改 URL `?panel=sessions` 才可进 —— `ProfileSettingsPanel` 的 catalog（`875-1259`）里**没有**对应入口行。
- **功能缺口 2**：`ProfileSettingsPanel.vue:1335-1346` `INLINE_PANEL_RAIL_GROUP` 漏了 `cloud-plus` ⇒ 打开 Cloud+ 子页时 `railActiveId` 回落空串，左栏高亮跳到「账户行」（`1347-1351`）。
- `EditProfilePanel.vue:4-24` 非 inline 分支死（`UserSpaceMain.vue:335` 恒传 `inline`）；`DataExportPanel.vue:4-10`、`DataPrivacyPanel.vue:4-10` 同理。
- `UserSpaceMain.vue:1771` + `2405` `editProfileForm.joinDate` 只写不读。
- `VersionPanel.vue:58-72` `versionGroups` 是**无响应式依赖的 computed**；`66-67` `desc: '构建版本 '` 丢了插值，行内永远显示空值（构建号只在 `41` 的脚注里出现）。
- `SettingsSubpageHeader.vue:36-39` `backLabel` prop：全部 4 个消费方（`ProfileSettingsPanel:128/135`、`EditProfilePanel:34`、`NotificationSettingsPage:14`）都没传。
- `UserSpaceMain.vue:1107-1113` + `4013-4019` `?setting=theme` 与 `?view=theme` 两条等价机制并存（前者仅服务首页 hero 的深链 `BuiltinHeroRenderer.vue:72`）。
- `ProfileSettingsPanel.vue:654` + `1460`：`GROUP_LABEL` 由 6 个正式组构成，而 catalog 里 `logout` 归 `group:'danger'` ⇒ 搜索 haystack 拼进字面量 `undefined`（搜 "undefin" 会命中「退出登录」）。

---

## 维度 3 · 重复逻辑

**结论**：最该抽的是「资料表单的日期域」与「昵称/简介校验」——两者都已有现成真源却没被复用。

- **日期助手 ≈ 150 行压在 4307 行宿主里**：`UserSpaceMain.vue:2320-2385`（`months`、`joinDateYears`、`daysForEditProfile`、`daysForEditJoinDate`、`composeDateValue`、`splitDateValue`、`hasAnyDatePart`、`hasCompleteDateParts`、`normalizeEditProfileBirthdayDay`、`normalizeEditJoinDay`）+ `2444-2472` 校验 + `3813-3817` 联动 watch。EditProfilePanel 只是纯展示，却要为它接收 5 个派生 props。
- **编辑资料表单存在第二份实现**：`src/views/Profile/components/ProfileEditModal.vue`（仍挂在 `ProfileMain.vue:805`），字段模型不同（单 `join_date` / 只有 `birth_month`，无生日日），与 `EditProfilePanel` 长期并存。
- **昵称/简介上限 20/160 硬编码 3 份**：`EditProfilePanel.vue:89/106`、`UserSpaceMain.vue:2433/2481`、`ProfileEditModal.vue:51/63`；而 `src/utils/auth-validation.js:1-4` 已有 `USERNAME_MAX_LENGTH` / `USERNAME_ALLOWED_PATTERN` / `validateUsername()`，设置页却自写正则（`2438`，且**缺最小长度与保留字校验**）。
- **安全四项文案逐字重复**：`ProfileSettingsPanel.vue:917/927/937/977` ↔ `AccountSecurityPanel.vue:950/964/973/989`（已用 grep 逐句核对）。
- **导航岛高度实测两份**：`ProfileSettingsPanel.vue:750-809`（MutationObserver + 双 rAF）与 `UserSpaceMain.vue:3831-3845`（ResizeObserver）都读 `#unified-nav-container`、都按 `minHeight` 钳制、都写 `--userspace-nav-h`。
- **「回到设置首页」四份**：`UserSpaceMain.vue:1212-1214`、`2219-2223`、`2418-2421`、`2782-2786`。
- **子页入场动画 7 份 keyframes**：`ThemePanel:172 tp-in`、`VersionPanel:92 vp-in`、`ShippingAddressPanel:72 sap-in`、`PhotoAlbumsPanel:38 pap-in`、`CloudPlusPanel:47 cpp-in`、`EditProfilePanel:280 ep-in`（全是 240ms + `translateX(12px)`）+ `AccountSecurityPanel:1213` 复用 `profile-base.css:684 userspace-subpage-in`（260ms + 16px）⇒ 同一语义两档时长两档位移。
- **版本号字面量 10 处**：`ProfileSettingsPanel.vue:1202/1206`、`VersionPanel.vue:21/66`、`BetaPreviewMain.vue:15/24/30/37`；真源其实是 `meta[boh-version]`（`VersionPanel.vue:54-56`、`BetaPreviewMain.vue:89-90`）。
- **伪类双写抢特异性 2 处**：`ProfileSettingsPanel.vue:1924`、`2058`（`::focus-visible:focus-visible`，注释称全局 `.bolek-page` 打平后靠后）。
- **面板分派两套**：`AccountSecurityPanel.vue:856-863 openPanelById` 与 `996-1005 onSecurityRow` 维护同一张映射。

---

## 维度 4 · 隐式 / 全局状态

**结论**：设置页把「我在第几层」这件事同时写进了 4 个地方（URL / 内存 ref / body class / 模块单例），任何一处漏复位就是跨页污染。

- **`document.body.classList('is-rail-compact')`**：`UserSpaceMain.vue:2869`（watch）、`2888`（onDeactivated 摘）、`2892`（onActivated 重挂）、`4035`（onUnmounted 摘）。改的是全局 `--userspace-rail-w`，靠 KeepAlive 生命周期兜底（注释 `2883-2886` 自认风险）。
- **`useSettingsChrome.js` 模块级单例**：`22` `settingsImmersive`、`41` `settingsWideViewport`；`43-48` 的 `matchMedia` 监听**永不摘除**（Module scope，HMR 下会叠加）。断点字符串在 `UserSpaceMain.vue:2854-2857` 又写一份（只为在 `3861` 重播一次初值）。
- **`window.__bohUserSpaceTabReplayed`**：`UserSpaceMain.vue:979-989`，会话级开关挂 window（注释解释是为了跨模块实例一致）。
- **`--userspace-nav-h` 的多写者 + 多默认值**：写者 3 处（`ProfileSettingsPanel:1318-1321` shellStyle、`UserSpaceMain:3843`、`Home/index.vue:416`）；默认值散落 60 / 74 / 78 / 84（`GateSceneHero:168/270/298`、`shell-community.css:8/178/188`、`Cloud+/style.scoped.css:1401`）。
- **onDeactivated 三处复位责任**：`ProfileSettingsPanel.vue:806-809`（沉浸态）、`UserSpaceMain.vue:2887-2896`（rail-compact + 邮件偏好重读）、`4035`（兜底）。三者互不知道对方复位了什么。

---

## 维度 5 · 命名 / 结构不一致

**结论**：同一个「层」有四个变量名、三个 URL 参数名，其中 `panel` 一参两义。

- **层级概念四名并存**：`settingsSection`（`UserSpaceMain:862`）/ `settingsGroupId`（`897`）/ `settingsSecurityPanel`（`895`）/ `settingsInlinePanel`（`899`）+ 面板侧 `activeGroup` / `inlinePanel` / `editOpen`。而 `?view=` 既承载一级分区也承载「inline 子页」（`SETTINGS_SECTIONS` 把 `data-export` 与 `home` 放在同一枚举里，`865-888`）。
- **`?panel=` 一参两义**：设置页指「账户安全开哪一屏」，资产页指「hub 内视图」，代码注释自己承认（`UserSpaceMain.vue:1167-1168`）。
- **组 id 前缀二义**：`GROUPS` 里 id 是 `security`，组行 id 是 `g-security`，catalog 叶子用 `group: 'security'`，URL `?group=` 存 `g-security`（`ProfileSettingsPanel:610-654`、`1247-1257`）。
- **子页 id 集合在 4 处平行维护**：`SETTINGS_SECTIONS`（`865-888`）/ `settingsInlinePanel` 内联数组（`899-915`）/ `SETTINGS_INLINE_TITLES`（`916-927`）/ `INLINE_PANEL_RAIL_GROUP`（`ProfileSettingsPanel:1335-1346`）—— 第 4 份已经漏项（cloud-plus）。
- **目录 UI 三套**：ProfileSettingsPanel 自己的 `.gs-row` 渲染、`GroupedSettingList`（AccountSecurity / Theme / Version / Export / Shipping 用）、DataPrivacyPanel 手写 `<section class="gs-rows">`（`15-43`）。
- **SFC 结构不一致**：`DataPrivacyPanel.vue` 的 `<style scoped>`（`55-81`）写在 `<script setup>`（`83-94`）**之前**，全tab唯一。

---

## 维度 6 · console.warn / error 来源

**结论**：这些文件**零 `console.*`**，统一 `logger`（合规）；但有 1 处静默吞错会导致**界面显示旧值且无提示**。

- `AccountSecurityPanel.vue` 7 × `logger.warn` + 1 × `logger.error`：`567/606/657/707/728/757/794/1135`（统一 scope `'account-security'`）。
- `UserSpaceMain.vue` 32 处 `logger.*`，设置域相关：`2501`（编辑资料失败）。
- **静默吞错**：`UserSpaceMain.vue:2976-2978` `loadFollowMailPrefs` 的 `catch (_error) {}` —— 读失败保留默认值，用户看到「关注邮件：关 / 1 小时」，与账号真实设置可能相反且无任何提示。
- `ProfileSettingsPanel.vue:851-853` `copyEmail` 静默失败（注释说明是刻意：邮箱仍在值区可见）。

---

## 维度 7 · 硬编码

- **尺寸**：`ProfileSettingsPanel.vue:1653-1654`（244px 左栏 / 30px gap）、`1704`（26px 组间）、`1678/1691/1695/1532`（78px 默认留白）、`356-378`（96/26px）、`2155-2166`（84px 竖屏）；`AccountSecurityPanel.vue:13-14`（72px）、`21`（680px）；`SettingsSubpageHeader.vue:60`（52px/1fr/52px 网格）。
- **版本号**：`Beta 7.0.1` × 10（见维度 3）。
- **业务策略文案**：`DataExportPanel.vue:42-43`「每 7 天可申请一次」、`87`「10 分钟内有效」、`179`「7 天后」—— 三条都是服务端策略的复制品。
- **邮件窗口 15/60**：`ProfileSettingsPanel.vue:694-697`（`MAIL_WINDOW_OPTIONS`）+ `698` 文案 + 宿主 `2983-2998` 判定，值为 RPC 契约。
- **二次确认超时不一致**：`AccountSecurityPanel.vue:683`（4000ms 下线）vs `773`（3000ms 删除）。
- **裸色值**：`AccountSecurityPanel.vue:1251/1348/1352/1356/1360/1364/1368/1383`（暗块 8 条，`#a7afba` 重复 3 次）；`VersionPanel.vue:112/146/161/201`（`#2563eb` × 3）；`ProfileSettingsPanel.vue:1982`（`#fff`）。均属 `check:dark-tokens:strict` 棘轮已登记的存量。
- **自引用 fallback**：`ShippingAddressPanel.vue:115-116` `var(--boh-accent, var(--boh-accent))`。
- **动效常量**：`ProfileSettingsPanel.vue:1734/1738` 直接写字面量 `cubic-bezier(0.32, 0.72, 0, 1)`，绕开 `tokens.css` 的 `--ease-*` 单一真源。

---

## 维度 8 · prop drilling

**结论**：本 tab 触点 47 + 25，是全仓最重的 prop 通道之一；根因是「宿主持有全部状态、面板只转发」。

- `ProfileSettingsPanel`：**21 props + 26 listeners = 47**（`UserSpaceMain.vue:282-331`）。其中 8 个纯展示文案（`cloud-plus-usage-text` / `data-privacy-status-text` / `theme-display-text` / `is-home-cat-active` …）只是把宿主 computed 转手。
- `EditProfilePanel`：**14 props + 11 listeners**（`:335-363`），其中 `join-date-years` / `months` / `days-for-edit-join-date` / `days-for-edit-profile` 四个派生数组纯粹为表单服务。
- 面板内部再向下转手：`emit` 名单 26 个（`ProfileSettingsPanel:533-574`），宿主全部一一对应接住，等于把「目录每一项的动作」逐个枚举成事件名 —— 新增一条设置要同时改 catalog、emit 声明、宿主监听三处。

---

## 维度 9 · TODO / FIXME

**结论**：**0 处** `TODO/FIXME/HACK/XXX`（grep 实测）。存在两处「口头欠账」注释，非标记但同类：

- `PhotoAlbumsPanel.vue:14`：老摄影集编辑器（6 版式 / 章节 / 离线导出）暂未接入，等以后挂回来。
- `ProfileSettingsPanel.vue:571-572`：`open-theme` 事件「保留（不是死代码）」——结论已失效（见 D1）。

---

## 问题总表

| 序号 | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | ProfileSettingsPanel.vue:1-2169 | 高 | 单组件承担 9 件事（搜索/catalog/行渲染/左栏/身份卡/导航实测/沉浸广播/复制/开场重播） | catalog 抽 `settings-catalog.js`，搜索抽 composable，身份卡与行渲染拆子组件 |
| 2 | AccountSecurityPanel.vue:1-1393 | 高 | 五个表单屏挤一文件，1/3 是不可达分支 | 每屏一个组件，壳只负责路由屏 id |
| 3 | UserSpaceMain.vue:1-4307 | 高 | 上帝宿主，设置段仅其中四块 | 先抽 `useSettingsLayers`（三层 URL）+ `useProfileDateFields` |
| 4 | ProfileSettingsPanel.vue:1335-1346 | 高 | `INLINE_PANEL_RAIL_GROUP` 漏 `cloud-plus`，左栏高亮错误 | 补 key，并把集合改为从单一 config 派生 |
| 5 | settings-glass.css（14 处 scoped `@import`） | 中 | 24KB × 14 ≈ 340KB 重复，且新增子页必须记得再 import | 改全局非 scoped 引入（或 `:where()` 降特异性），组件只保留覆写 |
| 6 | AccountSecurityPanel.vue:4-23,12-15,539,825-871,1187-1194 | 高 | 非 inline 独立页分支整块死（路由已 redirect） | 删除独立分支与 `route/headerTitle/entryPanel` 相关逻辑 |
| 7 | AccountSecurityPanel.vue:28-30,940-1005,848-851 | 中 | 菜单态不可达，且与 settings catalog 文案逐字重复 | 删菜单，或把 catalog 抽成共享数据源给两边用 |
| 8 | AccountSecurityPanel.vue:293-347,613-733 | 中 | 「登录设备」只有 `?panel=sessions` 可达，UI 无入口 | 在 catalog 补一行 `open-security('sessions')` |
| 9 | ProfileSettingsPanel.vue:476-479 + UserSpaceMain:295,2962-2989 | 中 | `followMailCanRealtime` 全链路无用，Max+ 徽标不判权益 | 用它门控 `1050` 的徽标，或删整条 |
| 10 | ProfileSettingsPanel.vue:409-412 | 中 | `subscriptionSummaryText` 死 prop（宿主已停传） | 删除声明 |
| 11 | ProfileSettingsPanel.vue:538 + UserSpaceMain:313 | 低 | `open-theme` 死 emit + 死监听 | 删除两侧（真路径走宿主 `openThemeModal`） |
| 12 | ProfileSettingsPanel.vue:557 + UserSpaceMain:322 | 低 | `open-data` 死 emit + 死监听 | 删除 |
| 13 | ProfileSettingsPanel.vue:1506-1512 | 低 | `handleBack` 首分支不可达 | 简化为 `emit('back')` |
| 14 | ProfileSettingsPanel.vue:875-1259 | 中 | catalog 是全量重建 computed（实测 25 条目 + 6 组行 = 31 个对象），任一开关/主题/头像框变化都重刷整表并触发列表重渲染 | 按 group 切分 + `shallowRef`，或把静态部分提为模块常量 |
| 15 | ProfileSettingsPanel.vue:654,1460 | 低 | `GROUP_LABEL['danger']` 为 undefined，混入搜索 haystack | 补 `danger: '危险'` 或过滤空值 |
| 16 | EditProfilePanel.vue:4-24 | 中 | 非 inline 页头分支死（唯一消费方恒 inline） | 删除分支与 `ep-in` 之外的整页样式 |
| 17 | DataExportPanel.vue:4-10 / DataPrivacyPanel.vue:4-10 | 低 | `!inline` 分支死 | 删除，并把 `inline` prop 一并去掉 |
| 18 | VersionPanel.vue:58-72,66-67 | 中 | `versionGroups` 无响应式依赖却是 computed；`desc:'构建版本 '` 丢插值 | 改 const，`desc` 补 `buildVersion` |
| 19 | SettingsSubpageHeader.vue:36-39 | 低 | `backLabel` 无消费者 | 删除 prop |
| 20 | UserSpaceMain.vue:1107-1113,4013-4019 | 低 | `?setting=theme` 与 `?view=theme` 等价双机制 | 只留 `?view=theme`，改 hero 深链 |
| 21 | UserSpaceMain.vue:1771,2405 | 低 | `editProfileForm.joinDate` 只写不读 | 删除字段 |
| 22 | UserSpaceMain.vue:2320-2385,2444-2472,3813-3817 | 中 | 日期域 ≈150 行压在宿主，未抽 composable | 抽 `useProfileDateFields`，表单组件自持 |
| 23 | src/views/Profile/components/ProfileEditModal.vue（ProfileMain:805） | 中 | 编辑资料表单第二份实现，字段模型不一致 | 统一到 EditProfilePanel，删旧弹层 |
| 24 | EditProfilePanel.vue:89,106 + UserSpaceMain:2433,2481 + ProfileEditModal:51,63 | 中 | 昵称/简介 20/160 三份硬编码；设置页正则缺最小长度/保留字 | 复用 `utils/auth-validation.js` 的 `validateUsername` 与常量 |
| 25 | ProfileSettingsPanel.vue:917/927/937/977 ↔ AccountSecurityPanel.vue:950/964/973/989 | 中 | 安全四项文案两处真源 | 文案随菜单一起收敛到 config |
| 26 | ProfileSettingsPanel.vue:750-809 ↔ UserSpaceMain.vue:3831-3845 | 中 | 导航岛高度实测两份实现 | 保留宿主一份，面板只读变量 |
| 27 | UserSpaceMain.vue:1212-1214,2219-2223,2418-2421,2782-2786 | 低 | 「回设置首页」四份 | 抽 `resetSettingsToHome()` |
| 28 | ThemePanel:172 / VersionPanel:92 / Shipping:72 / PhotoAlbums:38 / CloudPlus:47 / EditProfile:280 / AccountSecurity:1213 | 低 | 子页入场动画 7 份，240ms·12px 与 260ms·16px 两档并存 | 统一到一个 `userspace-subpage-in` 工具类 |
| 29 | ProfileSettingsPanel.vue:1202/1206；VersionPanel:21/66；BetaPreviewMain:15/24/30/37 | 中 | 版本号 10 处字面量，真源是 `meta[boh-version]` | 统一读 meta 或注入常量 |
| 30 | ProfileSettingsPanel.vue:1924,2058 | 低 | 伪类双写抢特异性，换来静默耦合 | 用 token 化的 `:focus-visible` 全局规则替代 |
| 31 | AccountSecurityPanel.vue:856-863 vs 996-1005 | 低 | 面板分派两套映射 | 只留一张 map |
| 32 | UserSpaceMain.vue:2869,2888,2892,4035 | 中 | 全局 `body.is-rail-compact` 靠生命周期维持 | 改为页面根 class + `:deep` 变量覆写 |
| 33 | useSettingsChrome.js:43-48 + UserSpaceMain:2854-2857,3861 | 中 | 同一断点字符串两份，监听永不摘除 | 断点提为常量；`useAdminViewport` 一并复用 |
| 34 | UserSpaceMain.vue:979-989 | 低 | `window.__bohUserSpaceTabReplayed` 隐式全局 | 收敛进 `useUserSpaceTabs` 的会话态 |
| 35 | 多写者：ProfileSettingsPanel:1318-1321 / UserSpaceMain:3843 / Home:416 | 中 | `--userspace-nav-h` 三写者、默认值 60/74/78/84 混用 | 定义单一测量 composable + 单一默认 token |
| 36 | UserSpaceMain.vue:862,895,897,899（+ 面板 activeGroup/inlinePanel/editOpen） | 中 | 层级概念四名并存，`?view/group/panel` 语义重叠 | 收敛为一个 `settingsRoute` 状态机模块 |
| 37 | UserSpaceMain.vue:865-888,899-927 + ProfileSettingsPanel:1335-1346 | 高 | 子页 id 集合 4 处平行维护（已漏项） | 抽 `settingsSections.js`（id/标题/归属组一份） |
| 38 | DataPrivacyPanel.vue:15-43 | 低 | 手写 gs-rows，未用 `GroupedSettingList` | 与其它子页统一 |
| 39 | DataPrivacyPanel.vue:55-83 | 低 | `<style>` 写在 `<script setup>` 之前，全 tab 唯一 | 统一顺序 |
| 40 | UserSpaceMain.vue:2976-2978 | 中 | 邮件偏好读取静默吞错，UI 显示可能相反的状态 | 失败置错误标记并在行尾显示「读取失败」 |
| 41 | AccountSecurityPanel.vue:13-14,21 | 低 | 72px / 680px 与全局 78px 口径不一致 | 统一走 `--userspace-nav-h` 与容器宽度 token |
| 42 | DataExportPanel.vue:42-43,87,179 | 中 | 导出周期/有效期/过期文案三份策略复制 | 由后端返回的文字驱动 |
| 43 | AccountSecurityPanel.vue:683 vs 773 | 低 | 二次确认超时 4000 vs 3000ms | 抽常量统一 |
| 44 | AccountSecurityPanel.vue:1251,1348-1383；VersionPanel:112,146,161,201；ProfileSettingsPanel:1982 | 低 | 裸色值（暗块 12 条，`#a7afba`×3、`#2563eb`×3） | 走 `dark-mode.css` token，棘轮只降 |
| 45 | ShippingAddressPanel.vue:115-116 | 低 | `var(--boh-accent, var(--boh-accent))` 自引用 | 去掉 fallback |
| 46 | ProfileSettingsPanel.vue:1734,1738 | 中 | 动效曲线字面量，绕开 `tokens.css` 单一真源 | 改 `var(--ease-*)` |
| 47 | UserSpaceMain.vue:282-331（21 props + 26 listeners） | 高 | 47 触点 prop drilling | catalog 动作改 command 表，宿主按 id 单点分派 |
| 48 | UserSpaceMain.vue:335-363（14 props + 11 listeners） | 中 | 表单把 4 个派生数组也走 prop 下发 | 日期域内聚到表单 composable |
| 49 | 全 tab | 低 | TODO/FIXME/HACK = 0（实测）；`console.*` = 0 | 保持；改为关注静默 catch（#40） |
