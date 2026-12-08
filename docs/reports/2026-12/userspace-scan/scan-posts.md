# UserSpace「空间」子 tab（个人主页）屎山扫描报告

- 审计范围：`src/views/user-center/UserSpace/components/` 的 ProfileHomePanel / AvatarFrameGrid / ProfileImpressionsPanel / ProfileImpressionsSection / ProfilePostMenu / FramedAvatar / ActivityHeatmap / ActivityHeatmapLauncher / PointsCard / ProfileHomeSkeleton；`composables/` 的 useProfileImpressions / useUserOnlineStatus / useMemoryTtlCache；`UserSpaceMain.vue` 的 posts 段（profilePosts / heatmap / userStats / fetchProfileContent 等）
- 性质：**只读**审计，未修改仓库任何文件（脚本与中间产物只写 /tmp）
- 实测口径（可重跑，工作目录 = 仓库根）：
  - 行数：`wc -l src/views/user-center/UserSpace/components/{ProfileHomePanel,AvatarFrameGrid,ActivityHeatmap,ActivityHeatmapLauncher,PointsCard,ProfileImpressionsPanel,ProfilePostMenu,FramedAvatar,ProfileImpressionsSection}.vue src/views/user-center/UserSpace/UserSpaceMain.vue`
  - scoped 类名与全局 profile-base.css / profile-panels.css 的同名重叠：`node /tmp/scan-classes.cjs`（脚本逻辑：抽 `<style>` 内类名 → 与模板/全局表比对）
  - 死选择器：`grep -rn "<类名>" src/views/user-center/UserSpace src/views/Profile`（0 个模板消费点即判死）
  - 同名 keyframes：`grep -rn "@keyframes <名>" src`
  - TODO/FIXME：`grep -rn "TODO|FIXME|XXX|HACK" <被审文件>` → **0 条**
- 判定严重度：高 = 已在制造「改一处要动四处」或已在生产口径上分叉；中 = 明确的债，近期会咬人；低 = 卫生问题

---

## 1. 超大文件 / 职责过多

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | `components/ProfileHomePanel.vue:1-1610` | 高 | 1610 行单文件同时承载 7 类职责：身份卡（封面/头像/徽章/bio）+ 积分卡 + 作品-笔记合并流 + 回复列表 + 印象 tab + 粉丝关注弹窗 + 代表作置顶写入；`<script setup>` 内含 3 个互不相关的取数函数（follow / replies / quoted-posts 回源） | 按职责切 4 个块：`ProfileHeroCard`（含 bio 测量）、`ProfileWorkFeed`（含置顶/笔记合并）、`ProfileFollowModalHost`、`ProfileContentTabs`；置顶写库逻辑收进 `useShowcasePosts()`（见 #17） |
| 2 | `UserSpaceMain.vue:1478-2058`（posts 段） | 高 | 一个 tab 的取数由 5 套并行通道驱动：`fetchProfileContent` / `fetchUserStats` / `fetchCloudPlusUsage` / `fetchActivityHeatmap` / `fetchAggregatedUserSpaceSummary`，每套自带 token+AbortController+5s 节流+TTL 缓存回填；`runProfileCriticalFetches`(:3713) 又在上面再套一层 5s 去重 —— 双层节流 | 抽 `useUserSpaceResource({ key, ttl, fetch })` 统一「节流→缓存→token→loading/error」四件套（见 #20），主文件只保留 4 行调用 |
| 3 | `components/AvatarFrameGrid.vue:71-161` | 高 | 「我的框」「限定收藏」两个网格的卡片 markup 逐字复制 45 行（仅多一枚「限定」角标）；两份都要各自改选中态/锁 pill/角标错位 | 合并成一个 `<v-for frame in groupedFrames>`，`limited` 角标由数据 `frame.limited` 驱动（模板里已有该字段，见 `:240-241`） |
| 4 | `components/ActivityHeatmap.vue:1-683` | 中 | 文件内混编排数据层（`days`/`weeks`/`monthLabels` 三连 computed）、绘制层、tooltip 定位、空态、图例、暗色桥接、`embedded` 变体 | 铺格算法（`parseKey`/`levelOf`/`days`/`weeks`/`monthLabels`，:43-138）抽 `useHeatmapGrid(payload)` 纯函数模块，可直接单测 |
| 5 | `components/ProfileImpressionsSection.vue:1-43` | 中 | 43 行纯透传壳：props 逐名转发 + emits 逐名转发，唯一作用是多包一个 `div`；且 `showBack` 默认值（false）与 Panel 的默认（true）不一致，两层语义分叉 | 删除该层，让 ProfileHomePanel 直接引 `ProfileImpressionsPanel`（ForumSectionShell 里引用它只是注释，无需兼容） |

## 2. 死代码 / 未引用状态

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 6 | `components/ProfileHomePanel.vue:607-612` | 中 | 注释写「cloudPlusUsageMeterStyle 在主页已无消费点，prop 一并移除」，但 `subscriptionSummaryText` 仍被声明、父层也不传 → 声明与注释互相打脸 | 直接删 prop（父层确认无传参：`UserSpaceMain.vue:91-128` 无该绑定） |
| 7 | `components/ProfileHomePanel.vue:804-816` | 中 | `defineEmits` 里 `data-management` / `cloud-plus` / `photo-albums` 三个事件**从未 emit**（`grep '$emit('` 无此三名），父层 `UserSpaceMain.vue:118-124` 仍在监听 → 双向死通道 | 删三个 emit 声明 + 删父层对应 `@xxx` 监听（handler 本体仍被资产页复用，保留函数） |
| 8 | `UserSpaceMain.vue:117` | 低 | 父层监听 `@sponsor="openSponsorPage"`，但 ProfileHomePanel 既不声明也不 emit `sponsor`（PointsCard 的 `showSponsorAction` 也未启用）→ 死监听 | 删该行（其它宿主 `:195`/`:422` 仍有效） |
| 9 | `components/ProfileHomePanel.vue:1082-1111` | 中 | `.profile-section-heading`（3 条规则）与 `.profile-action-chevron` 在模板中零消费（`grep` 仅命中定义）；全局 `profile-base.css:171-190,271-284` 还各有一份同名片，同样零消费 | 两处一起删（共 4 组规则），删前跑 `npm run audit:css:orphans` 复核 |
| 10 | `components/ProfileHomePanel.vue:1342-1344,1387-1389` | 低 | `.profile-post-cover.empty` 及暗色版零消费：模板只渲染 `is-multi`，从不建 `.empty` | 删；如要保留空态封面，用类名 `is-empty` 并在模板真正接线 |
| 11 | `components/ActivityHeatmap.vue:21` 与 `:155-166` | 中 | `timezoneLabel` prop 声明后**全程未使用**（原消费点 `.heatmap-hint` 已于 2026-10-26 删）；`emptyState.description` 也在精简后不再渲染（模板只取 title/actionText） | 删 prop 与 description 字段；空态文案单源收敛到模板字面量 |
| 12 | `composables/useUserOnlineStatus.js:46` | 中 | 导出 `isRecentlyActive` / `ONLINE_THRESHOLD_MS` / `RECENT_ACTIVE_THRESHOLD_MS`，全仓零消费（两个调用方只解构 3 个函数之一） | 删三个导出；`RECENT_ACTIVE_THRESHOLD_MS` 若将来要用，届时再随用随出 |
| 13 | `components/ProfileImpressionsSection.vue:9-10` | 低 | `back` 事件链完整转发，但 ProfileHomePanel 不监听 `@back`、且 `showBack` 恒 false → 整条链死 | 随 #5 一起删壳 |
| 14 | `styles/profile-base.css:115-190`（`.profile-service-meter/grid/divider`、`.profile-section-heading`） | 中 | 「服务 / 摄影集」段已从主页删除（组件注释 `:1079-1080` 自认），但全局样式表仍留 9 条规则，全仓零模板消费 | 删这段 CSS；`profile-service-*` 若 Cloud+ 页要复用应改名迁到 cloud 样式表 |

## 3. 重复逻辑与重复 CSS

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 15 | `components/ProfileHomePanel.vue:745-797` 与 `views/Profile/ProfileMain.vue:1682-1705` | 高 | 「作品 + 公开笔记混排 + 置顶按 showcase 顺序排前」的 `workItems` 计算（含 `rankOf`/`unpinned`/`timeOf`）**逐字复制**两份；改排序规则必须两边同时改 | 抽 `src/utils/profile-work-items.js` 的 `buildWorkItems({ posts, showcaseIds, noteCards })` 纯函数，两页共用 + 单测锁 |
| 16 | `components/ProfileHomePanel.vue:673-737` 与 `views/Profile/ProfileMain.vue:1001-1010,1763-1781` | 高 | 代表作归一/上限/补拉三段逻辑两份实现：主页 `normalizeShowcaseIds` 只 slice(0,3)，他人页 `normalizeShowcasePostIds` 还做 UUID 过滤+去重 → **同一份 DB 数据两页解析口径不同** | 同上抽 `utils/showcase-posts.js`（含 `MAX_SHOWCASE`、UUID 校验、补拉），两页都调它 |
| 17 | `components/ProfileHomePanel.vue:673` 与 `components/ProfilePostMenu.vue:91` | 中 | 上限 3 在主页是常量 `MAX_SHOWCASE`，菜单里却硬编码文案「已满 3 条」—— 上限一旦调整，菜单文案静默说错 | 菜单改为 `:limit-hint="`已满 ${max} 条`"` 由宿主传入，或由 `MAX_SHOWCASE` 单源注入 |
| 18 | `components/ProfileHomePanel.vue:63-64` 与 `components/FramedAvatar.vue` | 中 | 主页大头像手搓一套「img + 首字母兜底 + `.boh-avatar-frame` + scale 兜底 1.24」，AvatarFrameGrid 却走 `<FramedAvatar>`；两根渲染路径的兜底值/圆形裁切各自维护 | 主页改用 `FramedAvatar`（`size=88`），编辑画笔浮层作为 slot 叠加，`1.24` 兜底只在 `avatar-frame.css` 保留一份 |
| 19 | `UserSpaceMain.vue:1490-1511 / 1593-1613 / 1726-1734 / 1961-1984` | 高 | 同一段「5s 节流 → 读 TTL 缓存 → 回填 → 提前 return」被复制 4 份，且第二段（非节流）与第一段字面等价；改节流口径要改 4 处 | 见 #2 的 `useUserSpaceResource`；等价分支只留一份 |
| 20 | `composables/useProfileImpressions.js:106-124` | 中 | 两个 cache 命中分支字面相同：`if (!force && now-lastFetchAt<5s) {读缓存}` 与 `if (!force) {读缓存}` —— 节流分支没有额外语义，是历史叠加 | 合成一个 `if (!force)` 分支；节流只用于「是否发请求」判定 |
| 21 | `styles/profile-base.css:1118` 与 `components/ProfileHomePanel.vue:1228` | 高 | `@keyframes profile-post-card-in` **同名双定义**：全局 340ms + scale(0.99)，组件 260ms 无 scale。keyframes 不受 scoped 隔离，后注入者赢 → 他人主页（ProfileMain）实际也在用主页那份 260ms，哪页先加载决定全局动画 | 保留全局唯一一份；组件只覆盖 `animation` 的 duration/delay，不重定义 keyframes |
| 22 | `styles/profile-base.css:431` 与 `components/ActivityHeatmap.vue:373` | 中 | `@keyframes userspace-panel-in` 同样双定义；且 `ProfileHomePanel.vue:1119` 消费的是 ActivityHeatmap 里那份（本文件不定义）→ 隐式依赖 | 删除组件内副本；需要热力图专属时长就用 `animation-duration` 覆盖 |
| 23 | `components/ProfileHomePanel.vue` 全文件 vs `styles/profile-base.css` | 高 | 实测：组件 scoped 样式 34 个类名中 **28 个**与全局 `profile-base.css`/`profile-panels.css` 同名双写（`.profile-post-card` / `.profile-post-cover` / `.profile-post-copy` / `.profile-content-panel` / `.profile-load-more-btn` / `.profile-points-card-*` …）。文件里为压过全局反复写「必须带 `.profile-home-shell` 前缀」「本文件靠后」等注释（:1163-1170、:1414-1435、:1587-1598、:1600-1609）—— 这是「改一处要动四处」的教科书形态 | 一次性收口：主页专属形态整体迁移进 `profile-base.css` 的 `.profile-home-shell` 作用域块，组件只保留真正的局部件（如 skeleton、置顶让位）；迁移后跑 `npm run compare:builds` + 竖/横屏视觉回归 |
| 24 | `styles/profile-base.css:1308,1646` 与 `components/ProfileHomePanel.vue:1447` | 中 | 「主页积分卡宽度」在三个文件各写一份：全局 1308（基础）、全局 1646（竖屏 `max-width:none`）、组件 1447（横屏 `max-width:520px`）；组件注释还写着「368→520」的推导 | 合并到全局两档（竖屏 none / 横屏 520），组件不再直写子组件内部类（同时解决 #63） |
| 25 | `components/AvatarFrameGrid.vue:482-512` 与 `:657-682`，暗色再各一份 `:713-736,774-789` | 中 | 档位色板写了两套 pill（`.afg-tier-pill.is-*` / `.afg-lock-pill.is-*`），同类档位取值还不一致（`is-free` `#b3491f` vs `is-limit` `#993c1d`；`is-plus` `var(--boh-accent)` vs `#005bb8`）→ 亮/暗 × 两套 × 5 档 = 20 条手写色 | 档位色提到 CSS 变量（`--tier-free/pro/max/ultra/limit` 的 bg/fg 两件），两个 pill 只引用变量 |
| 26 | `components/ActivityHeatmapLauncher.vue:33-36` 与 `components/ActivityHeatmap.vue:140-150` | 中 | `activeDays` / `totalCount` 两处各算一遍（组件注释自认「两处各算一遍会漂」）；弹窗副标题用 launcher 的值、图例用组件的值，同屏两个真源 | 把两个 computed 提成 `payload` 派生函数（`utils/heatmap-summary.js`），launcher 与 heatmap 都调它 |
| 27 | `composables/useUserOnlineStatus.js:5-44` | 中 | 4 个函数把同一组守卫（`hideAll`→`last_active_at`→`hide_online_status`→`hideOnlineStatus`）抄了 4 遍，且 snake/camel 双写处只此一处（隐式数据形状约定）；文件名叫 `use*` 却没有任何响应式状态（纯函数集合），与 `use*` 惯例不符 | 提取 `resolveVisibleLastActive(user, hideAll)` 返回 ms 或 null，4 个函数各一行；文件名改 `online-status.js`（或保留名但在文档说明是纯函数模块） |
| 28 | `components/ProfileHomePanel.vue:1000-1009`、`components/ProfileImpressionsPanel.vue:183-196`、`utils/time.js:12-66` | 中 | 同一个页面族里有三套时间格式化：主页 `YYYY.MM.DD`、印象 Tab 自造「x 分钟前/x 小时前/x 天前/YYYY-MM-DD」、公共 `formatSmartTime` 语义又不同。**注意：三者语义不同，不可盲目合并**（仓库已因 `formatDate` 26 处误判吃过亏） | 只在 `utils/time.js` 增加两个命名明确的函数（`formatDayDot` / `formatRelativeShort`），两组件改为调用；语义差异写进函数名与注释 |
| 29 | `components/ProfileHomePanel.vue:1540-1552`、`components/ProfileImpressionsPanel.vue:481-489`、`components/ActivityHeatmap.vue:439-446`、`components/ActivityHeatmapLauncher.vue:269-277` | 中 | 骨架 shimmer 有 4 份自造 keyframes（`userspace-stat-shimmer` / `impression-shimmer` / `heatmap-shimmer` / `profile-trigger-shimmer`），参数各异（1.15s / 1.5s / 1.4s / 1.4s，方向 `translateX(-100%)` vs `background-position`） | 全站已有 `components/ui/skeleton.css` 单一真源（项目记录：B1 归并时用过），四份改为 `boh-skeleton` 基础类 |
| 30 | `components/ProfilePostMenu.vue:27-39` | 低 | `onAction / onEdit / onDelete` 是三个一行 emit 包装，模板里还要写 `onAction(); close();` 两步 | 模板直接 `@click="$emit('toggle')"`（配合 `close()`），或收敛成 `run(action)` |
| 31 | `components/ProfileHomePanel.vue:216-244` 与 `:384-392` | 低 | 两处骨架标记长得很像但结构不同（3 卡全量 vs 2 行简版），且都内联在模板里，和 `ProfileHomeSkeleton.vue` 是第三份骨架语汇 | 帖子和回复两个骨架合成一个 `<ProfileFeedSkeleton :variant>`，与 `ProfileHomeSkeleton` 共用 `boh-skeleton` 类 |

## 4. 隐式 / 全局状态与副作用

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 32 | `components/ActivityHeatmapLauncher.vue:74-87` | 中 | 弹窗自造滚动锁：`document.documentElement.classList.add('profile-sheet-lock')` + 全局 `keydown` 监听，与 BohModal 体系并行；**无焦点陷阱**（只 `closeRef.focus()`），打开后 Tab 可走到弹窗背后的页面；嵌套弹层（如详情弹窗里再开）会把锁提前摘掉 | 迁 `BohModal`（项目已有 `probe-hero-lottery-picker` 等门禁覆盖）；至少把 Esc/锁交给统一 `useBodyScrollLock(count)` |
| 33 | `components/AvatarFrameGrid.vue:311` | 中 | 购买成功后直接 `userInfo.value.points = res.currentPoints` —— 绕过 `authStore.updateUserProfile()`，硬规则明写「更新走 updateUserProfile」；同时 `PointsCard` 的滚动数字动画与 `userStats.points` 不会同步（二层真值分叉） | 走 store action 或 `refreshCurrentUserProfile()`；积分只在 `userInfo.points` 一处真源 |
| 34 | `UserSpaceMain.vue:3449-3451` | 中 | 兑换小猫卡面时连续三写：`userInfo.value.points=…` / `authStore.userInfo.pointsCardSkin='cats'` / `userStats.points=…`，再 `refreshCurrentUserProfile({force:true})` —— 同一次状态变更 4 个写点 | 统一为一次 `updateUserProfile({ points_card_skin })` + 以服务端回包刷新；`userStats.points` 改为 computed 派生 |
| 35 | `composables/useAvatarFrame.js:135-147`（被 ProfileHomePanel:848 / AvatarFrameGrid:208-217 调用） | 中 | 模块级单例（`equippedId` / `purchasedIds` / `nowMs` / `remoteFrames`）+ **import 即启动** `scheduleFreeUntilRefresh()` 的链式 `setTimeout`，无 dispose；单例状态被「主页大头像」「装扮网格」「资产页」三处共享，任一处的 `equip` 会即时改别人 | 计时器收进 `useEffectScope`/首次消费时启动并返回 `stop()`；把「限免到期」放在一个显式 `startFreeCampaignClock()`（App 层一次） |
| 36 | `components/ProfileHomePanel.vue:686-688,713-737` | 中 | `showcaseIds` 从 **props.profile（即 authStore.userInfo 对象）** 现算；写库走 store，读库走 props —— 数据往返依赖父层对象同一性。`toggleShowcase` 失败时只 `return`（`!result.success` 静默），用户看到勾不动但无提示 | 抽 `useShowcasePosts()` 持真源（写后本地 patch + 失败回滚 + toast），组件只读它 |
| 37 | `UserSpaceMain.vue:1467-1469` | 中 | 删帖后用 `window.dispatchEvent(new CustomEvent('boh:forum-post-deleted'))` 做跨模块失效 —— 无类型、无契约、无注册表；`grep` 侧消费点难以追踪 | 换成项目既有的事件总线/`useForumPostCache().invalidate(id)`，或至少把事件名与 payload 收进常量表 |
| 38 | `components/ProfileHomePanel.vue:980-991` | 低 | `brokenCovers = reactive(new Set())` 只增不减（跨页长开时无上限），且 key 是 URL（CDN 加参数就会重复记） | 换成 `shallowRef(new Set())` + 上限 200 的 LRU；或直接记 `post.id` |
| 39 | `UserSpaceMain.vue:1371-1377,1843-1848,1618-1619,3449,3795` | 中 | `userStats` 是 `shallowReactive` 但写入点 5 处（summary 回填 / 四查询 / watch(points) / 兑换流程 / 重置），无单一 setter；`points` 同时又被 `userInfo.points` 承载 → 同一数值两套真源 | 提供 `applyStats(patch)` 单一入口；`points` 只从 `userInfo` 派生 |
| 40 | `UserSpaceMain.vue:754-760` | 低 | `lastFetchTime` 用 `reactive()` 包 4 个时间戳，但没有任何模板/computed 消费 → 白付响应式代理开销 | 改普通对象（或 `markRaw`） |
| 41 | `components/ProfileHomePanel.vue:733-737` | 低 | `watch(showcaseIds, …, {immediate:true})` + `watch(() => props.posts, …)` 两个 watcher 都会在挂载与每次换页时各跑一次 `hydrateShowcase`；缺 id 时**同一 tick 发两次 `getPostsByIds`** | 合并为一个 `watch([showcaseIds, () => props.posts.length], …, {immediate:true})` + 请求去重（inflight map） |
| 42 | `components/ProfileHomePanel.vue:849-859` | 低 | `watch(profileId)` 里 `await fetchUserTier(id)` 无 try/catch、无 token；换账号/连续触发时旧的 tier 回包可能覆盖新的（`nicknameClass` / `tierCode` 一起被写） | 加 `let tierToken = 0` 守卫 + catch 兜底 `tierCode='free'` |
| 43 | `components/ProfileHomePanel.vue:1028-1037` | 中 | 回复列表取数（`loadReplies`）没有 AbortController/竞态守卫，错误直接吞成空数组（`replies.value = result.error ? [] : …`）→ 网络失败与「真的没有回复」在 UI 上完全同形 | 传 signal + 记 `repliesError`，空态文案区分「加载失败，重试」与「还没有回复」 |

## 5. 命名 / 结构不一致

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 44 | `components/ProfileHomePanel.vue:489-515` | 中 | 三个 tab 的计数来自三种口径：作品 = `stats.posts`（服务端总数）+ `publicNotes.length`（**仅已加载的公开笔记**）；回复 = `replies.length`（只有第一页 20 条）；印象 = `impressions.length`（只有第一页 30 条）→ 三个数字都不是真总数，且混了 total 与 page | 计数统一走「服务端 count」；拿不到就显示 `—` 而不是假数字；`posts` 与 `notes` 分两槽 |
| 45 | `components/ProfileHomePanel.vue:568-591` | 低 | `stats` prop 默认值只有 `{posts, points, rank}`，但真实契约含 `followers/following`（父层传 5 字段）→ 默认值即过期文档 | 默认值补齐 5 字段；或 `stats` 改 required + 由父层统一 normalize |
| 46 | `components/AvatarFrameGrid.vue:242` | 低 | `isEquippedOwned` 名字读作「已拥有且佩戴」，实际是 `effectiveFrame.id !== 'none'`（有框佩戴）；`:55` 用它渲染「佩戴中 / 未佩戴」 | 改名 `hasActiveFrame`（或 `isWearingFrame`） |
| 47 | `components/ProfileImpressionsPanel.vue:2-9` | 中 | 该组件在「空间页内容面板的一个 tab」里渲染**整页头**（`UserCenterPageHeader`「我的印象」+ 返回条 + `profile-subpage-shell` 页壳）→ 卡片内套整页标题，层级语义错位，也是 `showBack` 默认值打架的根因 | 拆出 `ProfileImpressionsList`（无页头）；独立路由页才包 `UserCenterPageHeader` |
| 48 | `UserSpaceMain.vue:1543` 与 `composables/useProfileImpressions.js:95` | 低 | 同一「还有下一页吗」判定，一处 `incoming.length === PAGE_SIZE`、一处 `>= PAGE_SIZE` → 服务端返回超额时两页行为不同 | 统一 `>=`（更宽容）并抽 `hasNextPage(rows, size)` |
| 49 | `components/ProfileHomePanel.vue:836` vs `views/Profile/ProfileMain.vue` 的 nickname 体系 | 低 | 主页显示名用 `profile.username`，他人页走 `nickname`（`useUserTier` 体系）；同一用户在两页可能显示不同名字，`nicknameClass` 却已按 tier 计算 | 抽 `displayNameOf(profile)` 单源（优先 nickname → username） |
| 50 | `components/ProfileHomePanel.vue:911-929` | 低 | 「转发帖引用回源」用 `quotedPostsMap`（按 `repost_of_post_id`），「回复列表」却另一套 `getCommentsByUsername` 的嵌套 `post.title` —— 同一屏两条内容获取路线，命名无区分 | 注释或改名（`quotedSourceMap` / `replyTarget`）即可，属可读性问题 |

## 6. console.warn / error 的运行时来源

> 实测：被审 9 个组件与 3 个 composable 内 **0 处裸 `console.*`**（统一走 `logger`，好）。真正会刷控制台的是 posts 段取数与两处静默吞错。

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 51 | `UserSpaceMain.vue:1645,1652,1668,1698` | 中 | `fetchUserStats` 一个 `try` 内三连 `logger.warn`（帖子数/积分/排名各自 catch-warn），任一 4xx/RLS 问题会在每次进「我」页刷 3+ 条；`:1698` 再兜一条 → 失败风暴 | 聚合为一条 warn（带 `step` 字段），或按 `sqlstate/code` 去重；失败态同时浮到 UI（见 #52） |
| 52 | `UserSpaceMain.vue:1531,1551,1646,1653,1669,1699,1756,2025` | 中 | `dataState.profile/stats/heatmap/cloud.error` 有 8 个写点、**0 个读点**（`grep 'dataState.*\.error'` 只有赋值，无模板/computed 消费）→ 错误只进日志不进界面，用户看到的是「0 个作品 / 空热力图」 | 把 error 传进面板（或页面级 alert 条），空态文案区分失败；否则这些字段就是死状态 |
| 53 | `components/ProfileHomePanel.vue:706-708`、`components/AvatarFrameGrid.vue:201-204,315-317` | 中 | 三处 `catch {}` / `catch` 空吞：代表作补拉、tier 拉取、积分解锁异常 —— 失败后 UI 表现与「本来就为空 / 本来 free」同形，线上无法归因 | 至少 `logger.warn('profile-home', …)` + 用户可见提示（解锁失败已有 `purchaseError`，补拉与 tier 没有） |
| 54 | `composables/useProfileImpressions.js:89,98,139,151,178` | 低 | 5 条 warn 均带模块前缀（可接受）；但删除失败的 `notify('error', …, '网络错误')` 把 HTTP/业务错误统一改写成「网络错误」→ 归因误导 | 透传 `error.message` 或分类（网络 vs 权限 vs 不存在） |
## 7. 硬编码 / 魔法数字

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 55 | `UserSpaceMain.vue:1490,1584,1593,1733,1961` + `:3713` | 中 | 重入节流的 `5000` 写了 5 遍，另有一个 `PROFILE_CRITICAL_FETCH_DEDUPE_MS = 5000` 常量 → 同一语义 6 个源；双层节流叠加后「实际冷却 5s 还是 10s」取决于调用顺序 | 收成 `REENTRY_THROTTLE_MS` 一处常量（与 `useProfileImpressions.js:29` 的 5000 同源），删掉外层重复去重 |
| 56 | `UserSpaceMain.vue:1387` / `ProfileHomePanel.vue:483` / `useProfileImpressions.js:25` | 中 | 三个列表三套页长：作品 15、粉丝关注 20、印象 30，且都写成局部字面量；作品页 15 还是「四列 × 3 行 + 3」的隐式排版常数 | 提到 `config/userspace-pagination.js` 并注释各自来源；作品页与网格列数联动就由布局常量推导 |
| 57 | `ProfileHomePanel.vue:64`、`useAvatarFrame.js:521,525`、`utils/api/avatar-frames-api.js:26,74`、`styles/common/avatar-frame.css:28` | 中 | 头像框默认缩放 `1.24` 在 6 处出现（含两处 API 映射与两处组件兜底）→ 改缩放策略要动整条链 | 只在 `avatar-frame.css` 保留 `var(--boh-avatar-frame-scale, 1.24)`；JS 侧统一 `DEFAULT_FRAME_SCALE` 常量（或干脆不兜底，让 CSS 决定） |
| 58 | `ActivityHeatmap.vue:43-44` 与 `:528-529,539-543,545-546` | 中 | 格子几何 `CELL_SIZE=12 / CELL_GAP=3` 在 JS 常量与 CSS（`grid-template-rows: repeat(7, 12px)` / `gap: 3px` / `width:12px` / 月标签 `span * (CELL_SIZE+CELL_GAP)`）各写一份 → 改格子尺寸必静默错位 | 由 JS 单源注入 CSS 变量（`--heat-cell / --heat-gap`），CSS 只引用变量 |
| 59 | `ActivityHeatmap.vue:45` 与 `UserSpaceMain.vue:1717` | 中 | 时间窗口两处真源：组件 `MAX_WEEKS = 53`（铺格上限）与服务端 `HEATMAP_WINDOW_DAYS = 371`（RPC 参数）；`safety < MAX_WEEKS*7+7` 又是第三个隐含常数 | 服务端天数是唯一源，组件只按 `start/end_date` 铺格并删掉 `safety` 魔数（边界由 payload 保证） |
| 60 | `ProfileHomePanel.vue:938,950,1014`、`ProfileImpressionsPanel.vue:180` | 低 | 截断长度 30 / 90 / 80 / 12 四处各自字面量，语义都是「单行/摘录/摘要/按钮 aria」，但只在 CSS 有行数约束（3 行）→ JS 截断与 CSS 裁切双重裁 | 抽 `truncate(text, {words|chars})` 工具 + 常量表；优先只留 CSS 裁剪（`postExcerpt` 只服务长度语义明确的场景） |
| 61 | `ProfileImpressionsPanel.vue:38` vs `PostCard.vue:518` / `ProfileMain.vue:515` | 低 | 卡片交错入场 stagger 常量 55ms（印象）与 45ms（帖子）不一致；且 `ProfileHomePanel` 作品卡根本没传 `--post-appear-delay`（全局 340ms 规则里的 delay 被 scoped 的 animation 简写重置为 0） | stagger 收进 tokens（`--stagger-step`），三处都按 `min(index,8)*step` |
| 62 | `PointsCard.vue:118`、`ProfileImpressionsPanel.vue:153`、`UserSpaceMain.vue:2300,1694` | 低 | 600ms（数字滚动）/ 2600ms（两步删除回弹）/ 8000ms（二维码超时）/ 900ms（统计重试）都是散落字面量 | 前两个进 tokens 或模块常量；后两个就地命名常量（`QR_TIMEOUT_MS` / `STATS_RETRY_MS`） |

## 8. Prop drilling / 耦合

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 63 | `UserSpaceMain.vue:91-128` → `ProfileHomePanel.vue:568-663` | 中 | 父层一次灌 20 个 prop（其中印象五件套 `impressions/impressionsLoading/impressionsHasMore/isLoadingMoreImpressions/+delete/loadMore` 逐个转发），子组件对父层内部状态机（`dataState.*` 扁平化后的布尔）形成硬耦合 | 印象改用 `useProfileImpressions` 的实例直传（或 `provide/inject` 一个 `impressionsApi` 对象），props 减到 8 个以内 |
| 64 | `ProfileHomePanel.vue:1447` | 中 | scoped CSS 直写子组件内部类 `.points-card.is-compact`（跨组件穿透），配合全局同规则共三份（见 #24） | 由 `PointsCard` 暴露 `--card-max-width` 变量，宿主只设变量 |
| 65 | `UserSpaceMain.vue:1623-1636,1657-1660,1741-1744` | 中 | 视图层直连 `supabase.from/rpc`（posts/profiles/user_follows 计数与 `get_user_activity_heatmap`）；`check:layering` 棘轮基线内但新增即红，且这里是 posts 段唯一的取数路径 | 迁进 `utils/api/profile-api.js` / `forum-api.js`，视图只调封装（与 `getPostsByUsername` 已在 api 层形成不对称） |
| 66 | `components/ProfileImpressionsSection.vue:3-12` | 低 | 四层同名 props 转发 + 三同名 emits 转发，链路打通了所有层但没产出任何语义 | 见 #5：删壳 |
| 67 | `components/PointsCard.vue:176-179` | 低 | 宿主传 `title="点击设置卡面"`，但组件未声明 `title` prop → 依赖 attr fallthrough 落到根 `<article>`；同一屏另有 `aria-label` 由组件内部生成，两处文案独立 | 声明 `title`/`ariaLabel` prop，或让宿主不传（组件内统一） |

## 9. TODO / FIXME

| # | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 68 | 全被审文件 | 低 | `TODO/FIXME/XXX/HACK` **0 条**（good）；但替代形态是**52 处日期化历史注释**（ProfileHomePanel 52 / ActivityHeatmap 10 / AvatarFrameGrid 6），大量「第 N 次改 / 曾试过 X / 必须留在组件里」的决策记录内联在样式块里 | 决策搬 `docs/plans` 或 `docs/guides/gate-matrix.md`，代码只留一行链接 + 一句结论；否则样式注释会持续膨胀（本文件 566 行样式里约 1/3 是注释） |
| 69 | `components/ProfileImpressionsPanel.vue:45-47` | 低 | `getAvatarUrl(imp.author?.avatar_url,'sm')` 在同一行调两次（`v-if` 与 `:src`），每行每条渲染 2 次 URL 变换 + 该函数内部可能有默认参数逻辑 | 用 `const avatar = getAvatarUrl(...)` 预计算（`v-for` 内联 `function` 即可），或滑入 `<FramedAvatar>` 复用头像渲染 |
| 70 | `components/ProfileHomePanel.vue:252,268,276,280,284,297,305`（笔记 `321,325,326,331`） | 中 | 模板里同一张卡的 `postCover()` 被调用 **4 次**、`postImageCount()` 2 次；每次调用都重跑 `getProfilePostCover`（含 `resolveStoredCoverUrl` 与 `getQuotedPost` 查找）→ N 张卡 × 4 次/渲染 | 在 `workItems` 里预计算 `coverUrl / imageCount / excerpt / title` 落到 item 上（数据只算一次），模板只读字段 |
| 71 | `components/ProfileHomePanel.vue:119` + `UserSpaceMain.vue:2739-2746` | 高 | 身份卡里「发帖」统计按钮 `@click="$emit('switch-tab','posts')"`：本页就在 `posts` tab 内，`switchTab` 首句 `if (currentTab.value === tabId) return` 恒成立 → **死按钮**（同批已修的「三处空态 CTA」漏了这一处） | 改为 `$emit('compose')`（与空态 CTA 同口径）；或在 `switchTab` 里对「已在目标 tab」执行 `openProfileComposer` 兜底 |
| 72 | `components/ProfileHomePanel.vue:1048-1054` + `UserSpaceMain.vue:1081` | 高 | `requestedContentTab` 的 watch **没有 `immediate`**，而组件是异步 chunk 加载；冷启动深链 `?view=impressions` 时父层在面板挂载前已把 `profileContentTab='impressions'` 写定 → 子组件 `activeContentTab` 初值仍是 `'posts'`，且 prop 之后再赋同值不触发 watcher ⇒ **深链落到「作品」且无任何提示** | watch 加 `{ immediate: true }`（子组件以 prop 为初值），或 `const activeContentTab = ref(props.requestedContentTab || 'posts')` |

---

## 补充：跨维度但必须点名的一条

- `UserSpaceMain.vue:3715-3724`（`runProfileCriticalFetches`）每次进入/回到「我」页并发 5 个请求（stats/cloud/entries/posts/heatmap），而每个请求内部又各自有 5s 节流与缓存 —— **总请求数不是由一处决定的**。这与记忆里的实测结论（单请求 p50 ≈ 444ms，提速应按「省请求数」排）直接相关：优化前必须先有「一次进页发了几个请求」的单一统计点。

---

## 问题总表

> 严重度：高 = 已造成/持续制造口径分叉或死交互；中 = 明确债，近期会咬人；低 = 卫生问题。全部条目可在上文对应编号处查到判据与修复细节。

| 序号 | file:line | 严重度 | 问题 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | ProfileHomePanel.vue:1-1610 | 高 | 1610 行 7 类职责、3 套取数 | 拆 4 组件 + useShowcasePosts |
| 2 | UserSpaceMain.vue:1478-2058 | 高 | posts 段 5 套并行取数各带节流 | 抽 useUserSpaceResource |
| 3 | AvatarFrameGrid.vue:71-161 | 高 | 两个网格卡片 markup 复制 45 行 | 合并单 v-for，按 frame.limited 出角标 |
| 4 | ActivityHeatmap.vue:1-683 | 中 | 数据/绘制/tooltip/空态/暗色混居 | 铺格算法抽 useHeatmapGrid |
| 5 | ProfileImpressionsSection.vue:1-43 | 中 | 纯透传壳，showBack 默认值分叉 | 删壳直连 Panel |
| 6 | ProfileHomePanel.vue:607-612 | 中 | 注释称已删、prop 仍在 | 删 subscriptionSummaryText |
| 7 | ProfileHomePanel.vue:814-816 | 中 | data-management/cloud-plus/photo-albums 从不 emit | 删 emit 声明与父层监听 |
| 8 | UserSpaceMain.vue:117 | 低 | @sponsor 监听无对应 emit | 删该监听 |
| 9 | ProfileHomePanel.vue:1082-1111 | 中 | section-heading/action-chevron 死 CSS（全局同名片亦死） | 两处一起删 |
| 10 | ProfileHomePanel.vue:1342,1387 | 低 | .profile-post-cover.empty 零消费 | 删或接线 is-empty |
| 11 | ActivityHeatmap.vue:21,155-166 | 中 | timezoneLabel prop 与 description 字段未使用 | 删 |
| 12 | useUserOnlineStatus.js:46 | 中 | 3 个导出零消费 | 删导出 |
| 13 | ProfileImpressionsSection.vue:9-10 | 低 | back 事件链死链 | 随 #5 删 |
| 14 | profile-base.css:115-190 | 中 | .profile-service-* 与 section-heading 零消费 | 删段 |
| 15 | ProfileHomePanel.vue:745-797 ≈ ProfileMain.vue:1682-1705 | 高 | 作品混排+置顶排序逐字复制 | 抽 utils/profile-work-items |
| 16 | ProfileHomePanel.vue:673-737 ≈ ProfileMain.vue:1001-1010,1763-1781 | 高 | 代表作归一/补拉两套口径 | 抽 utils/showcase-posts |
| 17 | ProfileHomePanel.vue:673 vs ProfilePostMenu.vue:91 | 中 | 上限 3 常量 vs 文案硬编码 | 文案由上限生成 |
| 18 | ProfileHomePanel.vue:39-67 vs FramedAvatar.vue | 中 | 头像/框两套渲染路径与 1.24 兜底 | 主页改用 FramedAvatar |
| 19 | UserSpaceMain.vue:1490-1511/1593-1613/1726-1734/1961-1984 | 高 | 节流+缓存模板复制 4 份 | 统一 helper |
| 20 | useProfileImpressions.js:106-124 | 中 | 两个 cache 分支字面等价 | 合一个 if(!force) |
| 21 | profile-base.css:1118 vs ProfileHomePanel.vue:1228 | 高 | 同名 keyframes 双定义，后注入者全局覆盖 | 只留全局一份 |
| 22 | profile-base.css:431 vs ActivityHeatmap.vue:373 | 中 | 同名 keyframes 双定义 + 跨文件隐式依赖 | 删组件内副本 |
| 23 | ProfileHomePanel.vue 全文件 vs profile-base.css | 高 | 34 scoped 类名中 28 个与全局同名双写，靠前缀/scoped 顺序对撞 | 一次性收口到 .profile-home-shell 作用域 |
| 24 | profile-base.css:1308,1646 + ProfileHomePanel.vue:1447 | 中 | 积分卡宽度三份规则 | 合并两档，组件不穿透 |
| 25 | AvatarFrameGrid.vue:482-512,657-682,713-736,774-789 | 中 | 档位色板两套 pill × 亮暗 × 5 档手写，取值不一致 | 提 --tier-* 变量 |
| 26 | ActivityHeatmapLauncher.vue:33-36 vs ActivityHeatmap.vue:140-150 | 中 | activeDays/totalCount 双算 | 抽 heatmap-summary |
| 27 | useUserOnlineStatus.js:5-44 | 中 | 守卫四抄 + snake/camel 双写；use* 名不副实 | 抽 resolveVisibleLastActive，改名 |
| 28 | ProfileHomePanel.vue:1000-1009 / ProfileImpressionsPanel.vue:183-196 / utils/time.js | 中 | 三套时间格式化（语义不同，勿盲并） | 在 time.js 增两个命名化函数 |
| 29 | 四处 shimmer keyframes | 中 | 4 份自造骨架动画 | 统一 boh-skeleton 类 |
| 30 | ProfilePostMenu.vue:27-39 | 低 | 三个一行 emit 包装 | 模板直接 emit |
| 31 | ProfileHomePanel.vue:216-244,384-392 | 低 | 两处内联骨架 + 第三份 ProfileHomeSkeleton | 合并 FeedSkeleton |
| 32 | ActivityHeatmapLauncher.vue:74-87 | 中 | 自造滚动锁 + 无焦点陷阱 | 迁 BohModal |
| 33 | AvatarFrameGrid.vue:311 | 中 | 直写 userInfo.points 绕过 store | 走 updateUserProfile |
| 34 | UserSpaceMain.vue:3449-3451 | 中 | 一次变更 4 个写点 | 单次 action + 派生 |
| 35 | useAvatarFrame.js:135-147(import 即起定时器) | 中 | 模块级单例 + 无清理链式 setTimeout | 显式 start/stop |
| 36 | ProfileHomePanel.vue:686-688,713-737 | 中 | 读 props 写 store 不对称；失败静默 | 抽 useShowcasePosts + 回滚提示 |
| 37 | UserSpaceMain.vue:1467-1469 | 中 | window CustomEvent 做跨模块失效 | 换统一缓存失效 API |
| 38 | ProfileHomePanel.vue:980-991 | 低 | brokenCovers 只增不减 | shallowRef + 上限/LRU |
| 39 | UserSpaceMain.vue:1371,1618,1843,3449,3795 | 中 | userStats 5 个写点，points 双真源 | applyStats 单入口 |
| 40 | UserSpaceMain.vue:754-760 | 低 | reactive 包时间戳无消费 | 普通对象 |
| 41 | ProfileHomePanel.vue:733-737 | 低 | 两个 watcher 各跑一次 hydrate | 合并 watch + 去重 |
| 42 | ProfileHomePanel.vue:849-859 | 低 | tier 拉取无 token/无 catch | 加守卫 + 兜底 |
| 43 | ProfileHomePanel.vue:1028-1037 | 中 | 回复取数无 abort；失败与空同形 | signal + repliesError |
| 44 | ProfileHomePanel.vue:489-515 | 中 | 三个 tab 计数三种口径（total 混 page） | 统一服务端 count |
| 45 | ProfileHomePanel.vue:568-591 | 低 | stats 默认值缺 followers/following | 补齐或 required |
| 46 | AvatarFrameGrid.vue:242 | 低 | isEquippedOwned 名不副实 | 改名 hasActiveFrame |
| 47 | ProfileImpressionsPanel.vue:2-9 | 中 | tab 内渲染整页头 | 拆 List 与 PageHeader |
| 48 | UserSpaceMain.vue:1543 vs useProfileImpressions.js:95 | 低 | === vs >= 分页尾判 | 统一 hasNextPage |
| 49 | ProfileHomePanel.vue:836 vs ProfileMain nickname 体系 | 低 | 显示名两套 | displayNameOf 单源 |
| 50 | ProfileHomePanel.vue:911-929 | 低 | 引用回源与回复标题两条路线命名无区分 | 改名/注释 |
| 51 | UserSpaceMain.vue:1645,1652,1668,1698 | 中 | 单 try 三连 warn → 失败风暴 | 聚合一条 + 去重 |
| 52 | UserSpaceMain.vue:1531-2025（8 写 0 读） | 中 | dataState.*.error 只写不读 | 错误态上 UI |
| 53 | ProfileHomePanel.vue:706-708 / AvatarFrameGrid.vue:201-204,315-317 | 中 | 三处空 catch 吞错 | logger + 可见提示 |
| 54 | useProfileImpressions.js:89-178 | 低 | 删除失败统称「网络错误」 | 透传/分类 message |
| 55 | UserSpaceMain.vue:1490,1584,1593,1733,1961,3713 | 中 | 5000 节流 6 个源 + 双层去重 | 单一常量 |
| 56 | UserSpaceMain.vue:1387 / ProfileHomePanel.vue:483 / useProfileImpressions.js:25 | 中 | 页长 15/20/30 三套字面量 | 配置表 |
| 57 | ProfileHomePanel.vue:64 + useAvatarFrame.js:521,525 + avatar-frames-api.js:26,74 + avatar-frame.css:28 | 中 | 1.24 六处 | 单源 |
| 58 | ActivityHeatmap.vue:43-44 vs 528-546 | 中 | 格子几何 JS/CSS 双源 | CSS 变量注入 |
| 59 | ActivityHeatmap.vue:45 vs UserSpaceMain.vue:1717 | 中 | 53 周 vs 371 天两处窗口真源 | 服务端天数单源 |
| 60 | ProfileHomePanel.vue:938,950,1014 / ProfileImpressionsPanel.vue:180 | 低 | 截断 30/90/80/12 散落 | truncate 工具 |
| 61 | ProfileImpressionsPanel.vue:38 vs PostCard.vue:518 | 低 | stagger 55ms vs 45ms；主页未传 delay | tokens 单源 |
| 62 | PointsCard.vue:118 / ProfileImpressionsPanel.vue:153 / UserSpaceMain.vue:1694,2300 | 低 | 600/2600/900/8000ms 散落 | 命名常量 |
| 63 | UserSpaceMain.vue:91-128 → ProfileHomePanel.vue:568-663 | 中 | 20 prop，印象五件套逐个转发 | inject impressionsApi |
| 64 | ProfileHomePanel.vue:1447 | 中 | scoped 穿透子组件内部类 | 暴露 CSS 变量 |
| 65 | UserSpaceMain.vue:1623-1660,1741 | 中 | 视图直连 supabase（layering） | 迁 api 层 |
| 66 | ProfileImpressionsSection.vue:3-12 | 低 | 四层同名 props 转发 | 见 #5 |
| 67 | PointsCard.vue:176-179 | 低 | title 走 attrs，aria-label 组件内生成 | 声明 prop |
| 68 | 全文件 52 处日期注释 | 低 | 决策内联在样式块 | 搬 docs + 留链接 |
| 69 | ProfileImpressionsPanel.vue:45-47 | 低 | getAvatarUrl 同行两调 | 预计算 |
| 70 | ProfileHomePanel.vue:252-331 | 中 | postCover 每卡 4 调、noteCover 4 调 | 预计算进 workItems item |
| 71 | ProfileHomePanel.vue:119 + UserSpaceMain.vue:2739 | 高 | 「发帖」统计按钮是死按钮 | 改 emit compose |
| 72 | ProfileHomePanel.vue:1048-1054 + UserSpaceMain.vue:1081 | 高 | 深链 ?view=impressions 冷启动落空（watch 无 immediate） | 加 immediate 或 ref 初值 |
