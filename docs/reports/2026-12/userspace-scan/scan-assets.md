# UserSpace「资产」子 tab 屎山扫描（只读）

审计日期：2026-12-08　范围：AssetsHubPanel(+CSS)、SponsorPanel、PointsCard、subscription-api、avatar-frames-api、subscription-benefits、tween-number、UserSpaceMain 的 assets/sponsor/pointsCard 段。
未改动仓库任何文件；未跑 npm / 构建 / 探针。

## 0. 口径

| 文件 | 行数 |
| --- | --- |
| `src/views/user-center/UserSpace/components/AssetsHubPanel.vue` | 1046 |
| `src/views/user-center/UserSpace/components/AssetsHubPanel.css` | 2307 |
| `src/views/user-center/UserSpace/components/SponsorPanel.vue` | 184 |
| `src/views/user-center/UserSpace/components/PointsCard.vue` | 395 |
| `src/views/user-center/UserSpace/UserSpaceMain.vue` | 4307（全文件） |

判据（可重跑）：

```bash
grep -oE '\.ah-[a-z0-9-]+' src/views/user-center/UserSpace/components/AssetsHubPanel.css | sort -u  # 122 个类
while read c; do grep -q "$c" src/views/user-center/UserSpace/components/AssetsHubPanel.vue || echo "$c"; done < <(上述输出)
grep -n "console\.\(warn\|error\|log\)" <审计文件>   # 0 命中
grep -n "TODO\|FIXME\|XXX\|HACK"        <审计文件>   # 0 命中
```

- CSS 122 个 `ah-*` 类中，**40 个在模板里零引用**（含 4 个 Vue 过渡类与 2 个只出现在注释里的类名）⇒ 约 **34 个真死类**。
- 本文件在 `scripts/dark-token-budget.json` 登记 **91** 处裸色值（棘轮只许降）；实测 `#[0-9a-f]{3,8}` 出现 **155** 行。
- `scripts/important-budget.json` 登记 **3** 处 `!important`，实测正好 3 处（1330/1334/1335）。
- 分层基线 `scripts/layering-baseline.json`：`UserSpaceMain.vue` **15** 处直连、`AssetsHubPanel.vue` **3** 处直连。

---

## 1. 超大文件 / 职责过多

**1.1 `AssetsHubPanel.vue` 一文件四职责（高）**
视图机（home/decor/points）+ 数据层（直查 3 张表）+ 业务重算（周签到积分）+ 数字补间，全部在 1046 行里。判断依据：`loadLedger`（756-870）自己拼三路查询并**在前端重算签到奖励**（730-754），而 `pointsDisplay`（608-617）自己再补间一次。
建议：拆 `useAssetsLedger()`（取数+分桶）/ `useAssetsSubscription()`（会员+保底）/ `AssetsHomeView` / `AssetsDecorView` / `AssetsPointsView`。

**1.2 `AssetsHubPanel.css` 2307 行含约 490 行死样式（高）**
判据：类名 diff（见 §0）+ 行区间。死块：`.ah-gift-*`（363-587，225 行）、`.ah-fulfillment-*`（55-99、1130-1256，约 175 行）、`.ah-shop-btn*`（304-339）、`.ah-icon-command`（155-179）、`.ah-record-filter`、`.ah-current-gift-card`、`.ah-skeleton-line/icon`、`@keyframes ah-materialize`、`.ah-ledger-item:nth-child(2..5)` 延迟（589-600，而 `.ah-ledger-item` 已 `animation: none`）。
建议：`npm run audit:css:orphans` 复核后整段删除（这些类在 2026-10-26/11-02 两次迁出后已无消费者）。

**1.3 `UserSpaceMain.vue` 承载整个赞助域状态（中）**
`sponsorMethod/QrVisible/QrLoading/QrLoadFailed/CatBurstKey` + 4 个函数（1041-1063、2115-2125、2267-2311）挤在 4307 行的页面壳里，SponsorPanel 只是纯展示。
建议：抽 `useSponsorPanel()`，或把状态下沉到 SponsorPanel（它只服务一个宿主）。

**1.4 同一组件被两个宿主同时挂载（高，见 §4.1/§4.5）**
assets tab 用 `v-if="mountedTabs.assets" + v-show`（`UserSpaceMain.vue:150-152`）**常驻**；设置右栏再挂一份（406-424）。两者共享 `assetsInitialView`，于是存在两个活实例互相改状态。
建议：只保留一个实例（设置里改成 `openAssetsHub()` 跳 tab），或把「视图」改成组件内部瞬态、仅由 URL 驱动。

**1.5 「页」与「内嵌面板」双形态靠宿主补丁（中）**
`AssetsHubPanel.css:1366` 给 `.ah-page` 写死顶部避让，宿主必须在 `UserSpaceMain.vue:4201-4203` 反向覆盖 `.assets-inline { padding-top: 0 }`。组件无法自证它在哪种外壳里。
建议：避让由外壳类（`.profile-subpage-shell` 变体）决定，组件不自带视口偏移。

---

## 2. 死代码

| # | 位置 | 内容 |
| --- | --- | --- |
| 2.1 | `AssetsHubPanel.css:652-655` | `.user-space-page[data-theme='dark'] .user-space-page[data-theme='dark'] .ah-shop-btn-ghost` —— **双前缀**永不匹配，且目标类本身已死 |
| 2.2 | `AssetsHubPanel.css:739-751` | 三段只剩标题的注释（竖屏端 / 抽奖 / 赞助）+ **空规则** `@media (prefers-reduced-transparency: reduce) {}` |
| 2.3 | `AssetsHubPanel.css:589-600` | `.ah-ledger-item:nth-child(2..5){animation-delay}`，而该类 `animation: none`（231） |
| 2.4 | `AssetsHubPanel.css:1264-1267` | `.ah-skin-option, .ah-card-preset { background: rgba(255,255,255,.58) }` 与 957/1057 完全同值 → no-op 重复声明 |
| 2.5 | `UserSpaceMain.vue:1047-1062, 2267-2272, 2274-2280` | 支付宝档位永久 `disabled:true`，但选择分支、`sponsorStatusText` 的「暂不支持」、`startSponsorFlow` 的守卫全部保留 ⇒ 死功能（点它会进「方法=支付宝、主按钮 disabled」的半死状态） |
| 2.6 | `scripts/probes/probe-assets-glass.mjs:44-114` | 全量锁 2026-10-26 之前的 DOM（`.ah-hub-card` / `.ah-tab` / `.ah-overview-heading` / `.ah-lottery-hero`），全部已删；且未在 `package.json` 注册 ⇒ 死探针（最危险：下次有人拿它当「资产页探针」会拿到假绿/假红） |
| 2.7 | `scripts/probes/probe-user-space-ia.mjs:494` | `if (document.querySelector('.ah-fulfillment-section')) return 'orders'` —— 该类 2026-11-02 已删，分支恒假 |
| 2.8 | `SponsorPanel.vue:164` | `const props = defineProps(...)` 的 `props` 变量从未使用（模板直取名字） |
| 2.9 | `AssetsHubPanel.vue:1011` | `todoItems` 只有 2 个 push 点，`sort + slice(0,3)` 的截断永不生效 |

---

## 3. 重复逻辑 / 重复 CSS

**3.1 「还能不能再加一张卡面」两套判据（高）**
- 子层：`AssetsHubPanel.vue:508-512` `length < Math.max(3, capacity)`
- 父层：`UserSpaceMain.vue:3132` 用服务端 `quota.canAdd`
两者在「服务端计数含清理中的行」等情形会分歧 ⇒ 按钮可点但点击被拒（或反之）。
建议：删除子层推导，只吃 `canAdd`（服务端 `get_points_card_preset_quota` 是唯一真源）。

**3.2 周签到积分在前端重算（高，见 §4.4 数据完整性）**
`AssetsHubPanel.vue:730-754` 复刻「每周 +5 / 旧逻辑连续 4 周才 +5 / 2026-06-30 分界 / streak 回溯」。这是**第二份业务规则**，且输入只有 `limit(50)` 的一页数据，老记录的 streak 会算错。
建议：只渲染 `points_transactions` 真值，不在前端推导金额。

**3.3 数字补间两份实现（中）**
`tween-number.js:14-32`（320ms，单源，注释明确「从 SubscriptionPlans 抽出」）vs `PointsCard.vue:103-129`（自建 rAF，600ms）。同一屏（装扮页摘要条 + 卡面）同一个积分会以 **两个不同速度** 滚。
建议：PointsCard 改调 `tweenNumber`。

**3.4 顶部避让公式复制（中）**
`AssetsHubPanel.css:1366` 与 `SponsorPanel.vue:156` 是**逐字相同**的 `calc(var(--userspace-nav-h,78px) + env(safe-area-inset-top,0px) + 10px)`；`ProfileHomePanel.vue:1075` 是第三份变体（+12px）。
建议：收成一个 `--userspace-content-top` token 或 shell 类。

**3.5 `.ah-ledger` / `.ah-ledger-item` 两套冲突定义（中）**
`AssetsHubPanel.css:181-207`（gap 20px / padding 13px / 有 hover 上浮）与 `209-232`（gap 0 / padding 12px / `animation:none`）同时存在，前者被后者整体覆盖。181 段属纯债务。
建议：删 181-207，保留一份。

**3.6 猫素材转数组 ×2（低）**
`AssetsHubPanel.vue:513` `catSkinPreviewAssets` 与 `PointsCard.vue:132` `catSkinAssets` 是同一句 `Object.entries(HOME_CAT_ASSETS).map(...)`。

**3.7 二维码图片 3 处 import（低）**
`AssetsHubPanel.vue:459`、`UserSpaceMain.vue:684`、`SubscriptionPlans.vue:347`。组件各自持有资源，而不是从一个常量模块取。

**3.8 同一订阅列表两次取，参数还不同（中）**
`AssetsHubPanel.vue:905` `getMySubscriptions(userId,{includeExpired:false})` vs `SubscriptionPlans.vue:630` `{includeExpired:true}`。`executeRead` 的缓存键含参数 ⇒ 同屏两请求两缓存；且「首页会员卡」与「展开的方案表」可能对同一用户给出不同结论。
建议：统一取 `includeExpired:true` 后在前端过滤，或把会员态提到宿主层单次分发。

**3.9 「3 积分」写死两处（低）**
`AssetsHubPanel.vue:248`、`UserSpaceMain.vue:3415/3466`；真实价格在 RPC。

**3.10 赞助守卫两处（低）**
`UserSpaceMain.vue:2275`（startSponsorFlow）与 `2285`（showSponsorQr）都判 `!== 'wechat'`，且 `startSponsorFlow` 只是「守卫 + 调 showSponsorQr」。

---

## 4. 隐式状态

**4.1 视图状态由 5 个载体表示（高）**
`URL ?panel=` → `assetsInitialView`（716）→ `pendingAssetsView`（720）→ 组件 `view`（555）→ `assetsSection`（863，hub/sponsor）。任一环不同步的表现都很隐蔽（仓库注释里已记了两次「冷加载落首页」事故）。
建议：只留 URL + 一个组件内 ref；`pendingAssetsView` 用「先写 URL 后切 tab」替代。

**4.2 设置右栏实例会改写隐藏的 assets tab（高）**
`UserSpaceMain.vue:1149-1156`：`handleAssetsViewChange` **先**写 `assetsInitialView`（1150），**再**判 `currentTab !== 'assets'` 早退。于是「在设置→资产里点『积分明细』」会把隐藏（仅 v-show）的 assets tab 的记忆改成 points，并触发其实例的 `watch(props.initialView)`（`AssetsHubPanel.vue:937-943`）→ 静默跳到 points。若该实例挂载时 emit 的是 `home`，则反向把 assets tab 重置回首页。
建议：非 assets tab 时直接 return，不要写镜像。

**4.3 `subscriptionLoading` 初值 true 且只由 home 复位（中）**
`AssetsHubPanel.vue:602` 初值 `true`；`loadSubscription` 只被 `loadHome`（1034-1036）调用，而 `loadHome` 只在 `openView('home')` 时触发。深链 `?panel=decor|points` 下摘要条永久显示「正在读取会员状态」（954-956）。
建议：`onMounted` 无条件加载会员态，或把初值设 `false` 并在视图内 lazy。

**4.4 账本三路 allSettled 各自吞错（高）**
`AssetsHubPanel.vue:793-859`：任一表失败只让结果变少，`ledgerError`（864）只在最外层 catch 时置位 ⇒ 用户看到「缺了一半的账本」且没有任何提示，`walletNote`（676-681）与 `recentPointsNet`（667-671）也跟着算错。
建议：合并后判断「是否有一路失败」，写入部分失败提示。

**4.5 `points_transactions` 白名单静默丢记录（高）**
`AssetsHubPanel.vue:821` 只收 `['admin_grant','points_card_cats','ai_usage']`。其它 reason（例如订阅扣分、签到流水）**既不显示也不提示**，账本与余额对不上。
建议：改黑名单，或建 `reason → {title,icon,tone}` 映射表对未知 reason 兜底显示。

**4.6 `ledgerLoaded` 是永久闩锁（中）**
`AssetsHubPanel.vue:757` `if (ledgerLoading || ledgerLoaded) return`，全文件无失效路径 ⇒ 挂载后账本**永不刷新**，除非整页重挂。同屏兑换卡面扣 3 积分后，明细里看不到这笔。
建议：扣分动作后 `ledgerLoaded=false` 强制重取，或改用 `cache-strategy` 的 TTL。

**4.7 `sponsorQrTimer` 无卸载清理（中）**
`UserSpaceMain.vue:2282-2301`；全文件 **0 个 `onBeforeUnmount`**，8s 定时器在切页后仍会写状态。
建议：`onBeforeUnmount`/`onDeactivated` 里 `clearTimeout`。

**4.8 小猫解锁状态无 loading 闩锁（低）**
`UserSpaceMain.vue:3236-3250`：`loadPointsCardPresets`/`loadPointsCardPresetQuota` 都有 loading 早退，只有 `loadPointsCardCatsUnlock` 没有 ⇒ 每次进装扮页都多打一次 `points_card_cats_unlocks`。

**4.9 CSS 隐式契约（低，勿误删）**
`--ah-ease` 必须挂在 `.ah-page`（`AssetsHubPanel.css:1347-1351`），删根节点会让**全文件过渡静默失效**；充值弹窗必须 Teleport（404-432）且暗色只能用 `html[data-theme='dark']`。这些是「看起来能简化、实则会静默坏」的位置，建议在各处保留现有注释。

---

## 5. 命名 / 结构不一致

| # | 位置 | 问题 |
| --- | --- | --- |
| 5.1 | `AssetsHubPanel.vue:629` | 兜底返回 **`'Free'`**，而 `subscription-benefits.js:18` 的 `PLAN_DISPLAY_NAMES.free` 是 **`'Standard'`** ⇒ 同一档两处两种叫法（中） |
| 5.2 | `AssetsHubPanel.vue:158, 374` + CSS 1782-1801/233-258 | 同一个 `tone-*` 前缀承载两套语汇：todo 用 `warn/info`，ledger 用 `green/blue/orange/gray`（低） |
| 5.3 | `AssetsHubPanel.vue` 全文 | 模板 `$emit(...)`（184/220/227/255/294/304）与脚本 `emit(...)`（522/525/929/931）混用（低） |
| 5.4 | `PointsCard.vue:75-87` vs `AssetsHubPanel.vue:213-221` | 同一个概念三套命名：`skin`/`pointsCardSkin`、`imageUrl`/`pointsCardImageUrl`、`tierLabel`/`tierDisplayName`（低） |
| 5.5 | `AssetsHubPanel.css:2, 10-11` | 头注释仍写「三个二级页」「订单与地址」，实际只剩 decor/points（2026-11-02 已迁出）（低） |
| 5.6 | `AssetsHubPanel.css:103-107` | 注释断言「模板里也没有 `ah-skeleton` 类」，但模板 276-277 明确用了它（低，误导后来者） |
| 5.7 | `AssetsHubPanel.css:1338-1339` | 注释「无需 !important」紧贴在 3 条 `!important` 上方（低，读到会以为可从宽） |
| 5.8 | `AssetsHubPanel.vue:292-296` | 所有预设按钮 `aria-label` 是同一句常量，还用 `v-bind` 绑常量字符串；多张预设对读屏不可区分（中） |
| 5.9 | `SponsorPanel.vue:123` | 错误文案把 `src/assets/images/qrcode.webp` 内部路径印给用户（中） |
| 5.10 | `SponsorPanel.vue:146-157` | 在组件 scoped 里整体覆写共享类 `.profile-subpage-shell`（其余 3 个兄弟组件是 `padding-top:0`），共享壳没有单一归属（中） |
| 5.11 | `UserSpaceMain.vue:1047-1053` | 图标位写字符串 `'VX'`/`'AL'`，且 `label:'VX'` 与 `icon:'VX'` 重复（低） |

---

## 6. console.warn / console.error 来源

- 审计范围内 **0 处 `console.*`**，全部走 `@/utils/logger.js`：
  - `AssetsHubPanel.vue:866`（加载积分明细失败）、`914`（加载会员状态失败）
  - `UserSpaceMain.vue:3207`（卡面容量）、`3229`（预设列表）、`3247`（小猫解锁）、`3421`（确认弹窗）、`3454`/`3472`（兑换后刷新）
- **静默面**：`SponsorPanel.vue` 全文件无任何日志，二维码加载失败只翻 `sponsorQrLoadFailed` 标志（104-124 占位图），排查时拿不到 error 对象；`UserSpaceMain.vue:2308-2311` 也只置 flag。建议至少 `logger.warn('sponsor', ...)`。

---

## 7. 硬编码 / 魔法数字

| # | 位置 | 值 | 说明 |
| --- | --- | --- | --- |
| 7.1 | `AssetsHubPanel.vue:495` + `UserSpaceMain.vue:3187` | `3` | 卡面容量兜底写 3 次（props 默认 / normalize / 子层 `Math.max(3,…)`） |
| 7.2 | `AssetsHubPanel.vue:248`、`:312` | `3 积分`、`90 天` | 业务数字写进文案；与 RPC 价格/清理策略双轨 |
| 7.3 | `AssetsHubPanel.vue:730,732` | `5`、`2026-06-30` | 签到规则与历史分界 |
| 7.4 | `AssetsHubPanel.vue:774,781,791` | `limit(50)` ×3 | 账本上限；超过 50 条的签到 streak 判定会失真 |
| 7.5 | `AssetsHubPanel.vue:635,698,727,748,751` | `86400000` ×5 | 无 `MS_PER_DAY` 常量，且 698 用 `6 *` 表示「近 7 天」 |
| 7.6 | `AssetsHubPanel.css:20,50,1920` | `620px` ×3 | 装扮页内容宽，散在 3 处 |
| 7.7 | `AssetsHubPanel.css:786` | `z-index: 10000` | 为压导航岛 9999 的凭据只写在注释里 |
| 7.8 | `AssetsHubPanel.css:813,881,2304` | `348px / 204px / 148px` | 弹窗与二维码尺寸（矮视口专档再写一份） |
| 7.9 | `UserSpaceMain.vue:2300` | `8000` | 二维码加载超时 |
| 7.10 | `tween-number.js:24` vs `PointsCard.vue:118` | `320` vs `600` | 同一语义两个时长（见 3.3） |
| 7.11 | `AssetsHubPanel.vue:277,347` | `v-for="n in 3"` / `in 4` | 骨架条数 |
| 7.12 | `avatar-frames-api.js:26,74` vs `useAvatarFrame.js` 清单 | `1.24` | scale 默认值在 API 归一与内置清单各写一份 |

---

## 8. prop drilling

**8.1 `AssetsHubPanel`：7 props + 8 emits，且**绑两遍**（高）**
`UserSpaceMain.vue:182-196` 与 `409-423` 是**逐字重复的 15 行**（7 props + 8 事件）。新增任何字段必须改两处，漏一处就是「一个入口静默失效」（仓库已因此吃过一次：2026-10-26 `open-assets` 漏监听变死键，见 2139-2140 注释）。
建议：把绑定聚成对象（`v-bind="assetsHubBindings"` / `v-on="assetsHubListeners"`），或干脆合成一个 `useAssetsHub()` 让两个宿主都只传一个 scope。

**8.2 `SponsorPanel`：9 props + 6 emits，纯转发（中）**
`SponsorPanel.vue:164-176` 全部状态都在父层（`UserSpaceMain.vue:1041-1063`），组件内只有两个 handler 转发 `qr-load`/`qr-error`；父层对应 handler（2303-2311）只做两个 ref 赋值。
建议：状态与定时器下沉到 SponsorPanel；父层只留 `@sponsor` 入口。

**8.3 中间层重复守卫（中）**
`AssetsHubPanel.vue:519-526` `handleCatsSkinClick` 已判 `isRedeeming / unlocked`，父层 `setPointsCardSkin`（3384-3389）与 `redeemPointsCardCats`（3404-3409）各再判一遍同一条件 ⇒ 三分支三处维护。

---

## 9. TODO / FIXME

- 审计范围内 **0 个** `TODO/FIXME/XXX/HACK`（判据见 §0）。
- 但存在 **3 处与代码相反的定型注释**（比 TODO 更容易误导）：§5.5、§5.6、§5.7。
- 另有 1 处「注释声称的机制已不存在」：`UserSpaceMain.vue:1117-1119` 与 `1127` 仍写「四视图 / home·decor·orders·points」，实际 `VIEW_IDS` 已是三值（`AssetsHubPanel.vue:537`）。

---
## 10. 问题总表

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | UserSpaceMain.vue:182-196 / 409-423 | 高 | AssetsHubPanel 的 7 props + 8 事件逐字绑两遍（30 行），新增字段必改两处 | 聚成 `v-bind`/`v-on` 对象或 `useAssetsHub()` |
| 2 | UserSpaceMain.vue:1149-1156 | 高 | 设置右栏实例切视图时先写 `assetsInitialView` 再早退，会静默改动隐藏的 assets tab | 非 assets tab 直接 return，不写镜像 |
| 3 | AssetsHubPanel.vue:730-754 | 高 | 周签到积分（+5 / 连续 4 周 / 06-30 分界）在前端重算，DB 之外第二份业务规则 | 只渲染 points_transactions 真值 |
| 4 | AssetsHubPanel.vue:821 | 高 | reason 白名单只有 3 个，其它流水静默丢弃 ⇒ 账本与余额对不上 | 改黑名单 + 未知 reason 兜底映射 |
| 5 | AssetsHubPanel.vue:508-512 vs UserSpaceMain.vue:3132 | 高 | 「能否再加一张卡面」前后端两套判据，可点但被拒 | 只信服务端 `quota.canAdd` |
| 6 | AssetsHubPanel.css 全文 | 高 | 2307 行中约 490 行死样式（gift/fulfillment/shop-btn/icon-command…） | audit:css:orphans 复核后整段删 |
| 7 | AssetsHubPanel.vue:1046 行 | 高 | 一文件四职责（视图机+取数+签到重算+补间） | 拆 composable + 三个视图组件 |
| 8 | UserSpaceMain.vue:150-152 / 406-424 | 高 | 同一面板两个活实例共存，共享一份视图镜像 | 只留一个实例，设置里跳 tab |
| 9 | AssetsHubPanel.css:652-655 | 中 | 双前缀 `.user-space-page[data-theme] .user-space-page[data-theme]` 永不匹配 | 删除 |
| 10 | AssetsHubPanel.css:739-751 | 中 | 三段空注释 + 空规则 `@media (prefers-reduced-transparency: reduce){}` | 删除 |
| 11 | AssetsHubPanel.css:589-600 | 中 | `:nth-child(2..5) animation-delay`，而该类 `animation:none` | 删除 |
| 12 | AssetsHubPanel.css:181-207 vs 209-232 | 中 | `.ah-ledger`/`.ah-ledger-item` 两套冲突定义（gap 20→0 等） | 合并为一份 |
| 13 | AssetsHubPanel.css:674-680 | 中 | 暗色把明细行又变回卡片（背景+阴影），与亮色「去卡片化」相反 | 删暗色卡底，只留 border/hover |
| 14 | AssetsHubPanel.css:1264-1267 | 中 | `.ah-skin-option/.ah-card-preset` 背景与 957/1057 同值 no-op | 删除 |
| 15 | AssetsHubPanel.css:1338-1339 | 中 | 注释「无需 !important」紧贴 3 条 !important（基线 3） | 修正注释 |
| 16 | AssetsHubPanel.vue:602, 1034-1041 | 中 | `subscriptionLoading` 初值 true 且只由 home 复位 ⇒ 深链 decor/points 永久「正在读取会员状态」 | onMounted 无条件加载会员态 |
| 17 | AssetsHubPanel.vue:793-859, 864 | 中 | 三路 allSettled 各自吞错，缺数据无提示，净变化算错 | 合并后判「部分失败」并提示 |
| 18 | AssetsHubPanel.vue:757 | 中 | `ledgerLoaded` 永久闩锁，账本挂载后永不刷新 | 扣分后失效重取 / 加 TTL |
| 19 | AssetsHubPanel.vue:867-871 | 中 | 账本用 supabase 直查 3 张表，绕过 request-core 缓存与分层 | 建 `utils/api/points-card-api.js` |
| 20 | UserSpaceMain.vue:3201-3520 | 中 | 积分卡面 7 个 RPC + 3 表直连 supabase（分层基线 15 处） | 同上，域内收口 |
| 21 | PointsCard.vue:103-129 | 中 | 自建 600ms rAF 补间，与 tween-number（320ms）第二份实现 | 改用 tweenNumber |
| 22 | AssetsHubPanel.css:1366 + SponsorPanel.vue:156 | 中 | 顶部避让公式逐字复制两份（ProfileHomePanel 第三份变体） | 抽 token/外壳类 |
| 23 | UserSpaceMain.vue:4201-4203 | 中 | 宿主必须写 `.assets-inline{padding-top:0}` 反补组件自带避让 | 避让交给外壳 |
| 24 | AssetsHubPanel.vue:905 vs SubscriptionPlans.vue:630 | 中 | 同一订阅列表两次取、includeExpired 参数不同 ⇒ 双请求双缓存、结论可能不一致 | 统一参数后单次分发 |
| 25 | UserSpaceMain.vue:1041-1063, 2115-2311 | 中 | 赞助 5 个 ref + 4 函数全在 4307 行页面壳里，SponsorPanel 纯转发 | 抽 `useSponsorPanel()` |
| 26 | UserSpaceMain.vue:2282-2301 | 中 | `sponsorQrTimer` 无卸载清理（全文件 0 个 onBeforeUnmount） | onBeforeUnmount 清理 |
| 27 | SponsorPanel.vue:1047-1062 / UserSpaceMain.vue:2267-2280 | 中 | 支付宝永久 disabled，但选择/提示/守卫分支全留 ⇒ 半死状态 | 删该档位与分支 |
| 28 | AssetsHubPanel.vue:629 | 中 | 兜底 `'Free'`，而 `PLAN_DISPLAY_NAMES.free='Standard'` | 统一取真源表 |
| 29 | AssetsHubPanel.vue:292-296 | 中 | 所有预设按钮同一句 aria-label（还 v-bind 常量） | 带序号/时间的可区分标签 |
| 30 | SponsorPanel.vue:123 | 中 | 错误文案把 `src/assets/images/qrcode.webp` 内部路径印给用户 | 改人话 |
| 31 | SponsorPanel.vue:146-157 | 中 | 组件 scoped 覆写共享 `.profile-subpage-shell` 内边距 | 壳层定义，组件不覆写 |
| 32 | SponsorPanel.vue:164 与 2303-2311 | 中 | `props` 变量未用；qr-load/qr-error 两个 handler 只是 ref setter | 删无用变量与转发层 |
| 33 | scripts/probes/probe-assets-glass.mjs:44-114 | 中 | 全量锁已删除的 `.ah-hub-card/.ah-tab/.ah-lottery-*`，且未注册 ⇒ 死探针 | 删除或按新 DOM 重写 |
| 34 | scripts/probes/probe-user-space-ia.mjs:494 | 中 | 用已删除的 `.ah-fulfillment-section` 判 orders，分支恒假 | 删该分支与 orders 期望 |
| 35 | AssetsHubPanel.vue:519-526 / 3384-3409 | 中 | 小猫卡面守卫在子层与父层各判一遍（三分支三处） | 只留父层（或只留子层） |
| 36 | SponsorPanel 全文件 | 中 | 二维码失败无任何日志（只翻 flag） | 补 `logger.warn('sponsor',…)` |
| 37 | UserSpaceMain.vue:3236-3250 | 低 | `loadPointsCardCatsUnlock` 无 loading 闩锁，每次进装扮页重复请求 | 加闩锁或并入同一次批取 |
| 38 | AssetsHubPanel.vue:68 vs 385 | 低 | 零值符号不一致：`> 0 ? '+' : ''` vs `>= 0` ⇒ 一处显 `+0` | 统一符号函数 |
| 39 | AssetsHubPanel.vue:617 vs PointsCard.vue:131 | 低 | `toLocaleString()` vs `toLocaleString('zh-CN')` | 统一本地化口径 |
| 40 | AssetsHubPanel.vue:718-723 | 低 | 组件内自建 `formatDate`（仓库无共享实现，暂不可直接复用） | 后续抽 `utils/format-date.js` |
| 41 | AssetsHubPanel.vue:734-754, 872-880 | 低 | 时区混用：`toWeekKey` 用 UTC，`formatWeekLabel`/`resolveCheckinAmount` 用本地 | 统一 Asia/Shanghai 口径 |
| 42 | AssetsHubPanel.vue 模板 184-304 | 低 | `$emit(...)` 与脚本 `emit(...)` 混用 | 统一 `emit` |
| 43 | AssetsHubPanel.vue:981-1024 | 低 | `slice(0,3)` 永不生效；`handleTodo` 的 `openView(未知 target)` 静默归一 home | 删死守卫，未知 target 显式分支 |
| 44 | AssetsHubPanel.vue:513 与 PointsCard.vue:132 | 低 | `HOME_CAT_ASSETS → 数组` 两份 | 提到 `home-cat-theme.js` 导出 |
| 45 | AssetsHubPanel.vue:459, UserSpaceMain.vue:684, SubscriptionPlans.vue:347 | 低 | 同一二维码资源 3 处 import | 常量模块导出一次 |
| 46 | UserSpaceMain.vue:1047-1062 | 低 | 图标位写 `'VX'`/`'AL'` 字符串，label 与 icon 重复 | 用图标组件/常量表 |
| 47 | AssetsHubPanel.css:2,10-11 | 低 | 头注释仍写「三个二级页」「订单与地址」（实为 decor/points） | 更新注释 |
| 48 | AssetsHubPanel.css:103-107 | 低 | 注释称「模板里没有 ah-skeleton 类」，模板 277 明确在用 | 更新注释 |
| 49 | UserSpaceMain.vue:1117-1127 | 低 | 注释仍写「四视图 home/decor/orders/points」，VIEW_IDS 已三值 | 更新注释 |
| 50 | AssetsHubPanel.vue:495,3187 等 | 低 | 卡面容量 3、签到 5、清 90 天、limit 50、86400000×5、620px×3、z-10000、8000ms 等散装常量 | 收进域内常量表 |

---

## 11. 三个最大屎山点

1. **同一面板双宿主 + 5 处视图状态**（`UserSpaceMain.vue:150-152/406-424` + `1149-1156`）：设置右栏与 assets tab 各挂一个活实例、共享 `assetsInitialView`，一边翻页会悄悄改另一边；绑定还逐字写两遍（7 props + 8 events）。
2. **账本的「自算」逻辑**（`AssetsHubPanel.vue:730-754/821/793-859/757`）：前端重算周签到积分、reason 白名单丢流水、allSettled 吞错、`ledgerLoaded` 永不失效 —— 用户看到的余额明细可能与真实余额长期对不上，且没有任何报错。
3. **`AssetsHubPanel.css` 2307 行里约 490 行是已迁出模块的尸块**（`.ah-gift-*` / `.ah-fulfillment-*` / `.ah-shop-btn*` / 空 media / 双前缀选择器），外加两套互相覆盖的 `.ah-ledger` 定义和 3 条与代码相反的注释，任何后续改动都得先趟这片雷。

## 12. 建议的动手顺序（不改行为优先）

1. 删死 CSS 与死探针（§6/§33/§34，可 `audit:css:orphans` + `compare:builds` 自证）。
2. 修一致性/静默错：§4 reason 白名单、§17 部分失败提示、§3 签到改读真值、§28 'Free'。
3. 再动结构：AssetsHubPanel 拆 composable、单实例化、绑定对象化。
