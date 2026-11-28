# 045 — Boh UI Kit：全站组件统一（大换血）

> **执行框架定稿（2026-11-23 用户确认）：组件层从零建 + 两条铁律。**
> · Kit 在 `src/components/ui/` 从零设计（API 按 Demo 定稿），**不继承旧组件实现**；
>   旧件（UserCenterPageHeader/EmptyState/SegmentTabs…）最终变成消费者后被替换下线。
> · 铁律 A：Kit 合入之日起，**新页面/新功能必须用 ui/ 组件**——门禁棘轮锁死
>   （新增手写 position:fixed 弹层 = exit 1；新增裸写 backdrop-filter = exit 1）。
> · 铁律 B：存量按本计划家族顺序渐进迁移，迁完一个锁一个，方向不可逆。

> 依据：2026-11-23 全站四域并行扫描（社区 / 商业管理 / 用户中心 / 横切层）+ Demo 原型
> `docs/demos/boh-ui-kit-demo.html`（v0.1，探针 `scripts/probes/probe-ui-kit-demo.mjs` 24/24）。
> 视觉基因：论坛 UI 的 `--liquid-*` 液态玻璃体系，**不另起材质**。
> 目标：页面不再自带 UI，只负责内容和数据。

## 0a. 动画过渡层（用户明确要求：组件自带动画，页面零配置）

真源是 tokens.css 既有 motion 单源（--duration-* / --ease-* / --motion-* Ladder），
Kit 原则：**动画长在组件里，tokens 是唯一参数**。

| 组件 | 内置动画 | token 口径 |
| --- | --- | --- |
| BohButton | 按压 scale(0.97) / hover 抬升 / loading spinner 无缝替换文字 | --duration-press(160ms) + --ease-emphasized |
| BohModal / BohSheet | 遮罩淡入 + 弹窗上浮缩放；Sheet 底部滑入；关闭走出场 | --duration-slow(360ms) + --ease-emphasized |
| BohToast | 顶部滑入淡入 / 到时滑出 | --duration-base(240ms) + --ease-emphasized |
| BohDropdown / Popover | 面板上浮展开；位置翻转有过渡 | --duration-base + --ease-emphasized |
| BohNavHeader | 返程离场（位移+淡出） | --motion-morph-out(360ms) + --ease-morph-out（**棘轮现值不许动**） |
| 列表/卡片容器 | 入场 stagger（55ms/项，最多叠 6 项） | --motion-stagger / --motion-stagger-max |
| BohSpinner / Skeleton | spin 0.8s / shimmer 1.4s 循环 | 全站唯一 keyframes |
| BohSwitch / Segmented | 滑块位移 / 选中胶囊滑动 | --duration-base + --ease-emphasized |
| 卡片↔详情（跨屏形变） | 窗口展开/收口 | --motion-morph-in(620) / -out(360)，经 motion.js 读 token |

实现约定：
- `src/components/ui/motion.css` 收敛过渡预设类（.boh-enter / .boh-exit / .boh-stagger）+
  Vue `<Transition name="boh-...">` 约定；动画内置在组件里，业务页面**零 CSS**。
- 门禁：新组件动画时长**禁止写死毫秒**，必须读 token（与 motion.js「JS 不写第二份
  毫秒数」同一条纪律）。
- 可达性：`prefers-reduced-motion` 下一律退化为直切（liquid-glass.css 交互类已有先例）。

## 0. 统一清单（18 必选 + 1 第二批）

| # | 组件 | 现状规模（实测） | 共享实现现状 |
| --- | --- | --- | --- |
| 1 | 材质层 Liquid Glass（地基） | 56 文件裸写 backdrop-filter | tokens.css + liquid-glass.css 已单源，缺的是采用 |
| 2 | 按钮 BohButton | btn-primary 17 文件 62 处；21 文件硬编码蓝 hex | GlassPillButton 仅 3 文件用 |
| 3 | 弹窗 BohModal | 68/213 视图手写遮罩 | 无；useDialogFocusTrap 是积木 |
| 4 | 底部 Sheet BohSheet | Shop 9 份同源弹层（源码注释自认同源） | store-tokens.css 只共享了 token |
| 5 | 确认框 BohConfirm | 3 处原生 confirm 残留 | useConfirmDialog 22 import，基本统一 |
| 6 | Toast notify() | 8 套手写状态机；notify.js 3 调用方；三通道并存 | 通道存在 |
| 7 | BohSpinner + 骨架屏 | 17 文件 spinner；28 文件 4 套骨架命名；keyframes 重定义 113 次 | 无 |
| 8 | 空态 EmptyState | 34 文件手写 | 已有，采用 3/11（user-center 域） |
| 9 | 输入件 Field 族 | 5 套字段组（ck-/am-/field-group/field/gs-） | 无 |
| 10 | 标签 Tag/Badge | 各页 ≥9 套写法 | 无 |
| 11 | 头像 Avatar | 55 文件各自渲染 | 无（仅裁剪弹窗共享） |
| 12 | 导航头 BohNavHeader | 22 文件手写返回按钮 | UserCenterPageHeader 域内 93%，域外 0 |
| 13 | 下拉/选择器 BohDropdown | 15 文件手写 | **已建壳（2026-11-24）**：`BohDropdown` + `boh-dropdown-position.js`；宿主 Messages ×2 |
| 14 | 无限滚动 useInfiniteScroll | 10 文件手写 IntersectionObserver | 无 |
| 15 | 图片查看器 ImageLightbox | Forum/PostDetail 两份逐行级复制分叉 | 无 |
| 16 | 设置分组行 GroupedSettingList | 9 面板复制 gs-row/gs-group | 无；ProfileSettingsPanel 是蓝本 |
| 17 | 上传管线 useUploadPipeline | 编排 5+ 处重复（Join 380 行手搓） | 原语全共享（AvatarCropModal 7 方） |
| 18 | 筛选 Chips | 23 文件手写 | 无 |
| 19 | 卡片 BohCard（第二批） | border-radius 裸写 1041 处/129 文件 | 渐进迁移，不设门槛 |

## 1. 阶段划分

### 阶段 0 · token 打底（先做，半天）—— ✅ 2026-11-23 已完成（新 token 为增量，物理更名挪到阶段 5）
- ~~`--boh-brand-blue` 更名~~ → **调整**：`--boh-brand-blue` 15 文件在用，阶段 0 不动它；改为在 tokens.css **增量新增语义色层**（--boh-accent/-accent-text/-accent-strong/-accent-soft + success/warning/danger/info 五类 soft 变体），物理更名放到阶段 5 BohButton 迁移时随消费者一起切换。
- 暗色主色 `#0a84ff` 压深到 `#0a72da`（白字 3.65→4.74:1）+ `--boh-accent-text`（暗 `#6cb0ff`）：已落地 tokens.css，亮/暗/home-cat/anniversary-mc 四套全配齐，单测锁定。
- `src/components/ui/` 规范就位：一组件一文件 + 源码守卫测试（本仓无 jsdom，测试 = 纯函数 + 源码断言，见 tests/unit/boh-ui-kit.test.js）。

### 阶段 0.5 · motion.css 预设层 —— ✅ 2026-11-23 已完成
- `src/components/ui/motion.css`：boh-pop / boh-fade / boh-slide-up 三组 Vue Transition 预设 + .boh-stagger-item 列表入场（55ms 步长、6 项封顶，读 Ladder token）+ prefers-reduced-motion 全降级。
- 已由 main.js 全局加载；**守卫**：预设层禁止写死毫秒（var() 回退值也不行——首版踩过，单测锁）。

### 阶段 1 · 零成本收割（1–2 天，全是「通道已有、只做迁移」）
1. **Toast 统一**：8 套手写 → `notify()` 单入口（五类语义）。HeroConsole/ShopConsole 的 console-toast 逐字相同直接删。顺带决策三通道收敛：toast=轻提示 / showIsland=强提示，`stores/notifications.ts` 与 App.vue 双渲染层合并。
2. **EmptyState 补采用**：34 文件迁移；收编 Bolek 的 BohEmptyState 双胞胎；Messages 同文件混用两套的一并清。
3. **useConfirmDialog 清尾**：3 处原生 confirm、AddressManager 手写残留弹窗。
4. **僵尸 composable 处置**：useGlassBlur / useImageLoaded / useImageFailure / useKeyboardInset / useSwipeActions / useScrollStage / useDebounceThrottle / useRoutePrefetch 零外部消费——逐个二选一（接入或删除），不许保持现状。

### 阶段 2 · 浮层体系（3–5 天，最大宗）
1. `BohModal` + `BohSheet`：Teleport + 遮罩 + 滚锁（useBodyScrollLock 内置）+ 焦点陷阱（useDialogFocusTrap 内置）+ 暗色 + 窄屏自动 Sheet 化。
   - ✅ **B 类 5 份已全部收编（2026-11-24 收官）**：ProductSpecs（二）→ ProductEdit（三）→ AdminOrder（四，首个 `portraitPage`）→ PaymentSuccess（五，卡片钉住只滚文字）→ OrderDetail（六）。壳现有四个口子：`maxWidth` / `#head` / `flush` / `portraitPage`。
   - 🔄 **C 类实际只有 3 份**（`ShopAccountPanel` 用 `mode="page"` 挂在 `ShopAccountPage` 里、本身就是页面，普查时误算进浮层，已划掉）。三份卡在**同一个缺口**：壳只有「单列卡 + 淡入缩放」，而它们要「任意几何 + 形变进出场」⇒ 已拆成两步（方案 `plans/047`）。
     - ✅ **第一步已完成（2026-11-24）：壳补第五个口子 `morph` + 抽 `useBohMorphSurface`**。形变是 `clip-path` 从被点卡片矩形推开/收回（WAAPI），**不能被壳的 CSS transition 压掉** —— 这是全站 5 个文件共用、且**失效时没有任何测试会红**的地方，所以先补守卫（`probe-boh-morph-surface.mjs` 15 条 + 四条反证）再迁宿主。
     - ✅ **商品详情 `ProductDetailSheet` 已迁**（首个形变宿主，净删 77 行）。
     - ✅ **抽奖详情 `LotteryDetailSheet` 处理完毕（2026-11-24）—— 但不是迁壳**：普查发现它**已经不是浮层**了（列表 2026-11-20 起就 `router.push` 跳独立页，`standalone` 恒真 ⇒ Teleport/遮罩/滚锁/WAAPI 形变全是死代码），所以做的是**删掉无宿主的那半**（净删 76 行），而不是往 `BohModal` 里塞一个路由页。顺带修掉 `LotteryPanel` 里「采了 origin 不消费」的引用泄漏。新增 `probe-lottery-detail-page.mjs`（25 条，这个页面此前零布局守卫），五条反证全命中 —— 详见 `plans/047` §9。
     - ✅ **结算 `CheckoutSheet` 已迁（2026-11-24）—— 三个缺口全部解决，做法比 §8 的初判更省**：① Esc 分级**改宿主不改壳**（真因是监听阶段：壳的陷阱在 overlay 冒泡，而 document **捕获**阶段抢得到 ⇒ 结算自己挂捕获，有地址层时收掉并 stopPropagation，没有时让壳正常关）；② 加第六个口子 `maxHeight`（与 `maxWidth` 对称，9 个既有宿主不传参 ⇒ 零变化）；③ 竖屏动效**接受**壳默认 `boh-pop`（6 份宿主都已一致，不为一份破例）。<br>⚠️ **§8 的「少 46px 裁掉底栏」实测是错的**：撤口子后 dialog 304px，底栏没被裁（`.ck-body` 有 `flex:1;min-height:0` 会自己让位），真实后果是内容区 231→185px。所以守卫写成「高度用上宿主声明的值」(E4) +「内容区没被压到极限」(E5)，而不是「底栏可见」（那种永远绿）。<br>**过程中撞到两个壳缺陷**：① `flush` 没把高度让给唯一子元素（子元素 `height:100%` 的包含块退化成 auto，实测 `.ck-sheet` 455px vs dialog 350px）；② `portraitPage` 竖屏仍画半透明遮罩（整页背后没有可压暗的页面）。两条都已修，并用商品详情 / 订单详情 / 订单管理三个探针复核无副作用。<br>探针 40→44（E4/E5 + A3 拆 A3/A3b + A4b 页头撑满）。**四条反证全命中**。详见 `plans/047` §10。
2. 试点收割：Shop 9 份弹层 + HeroConsole 的 lottery-picker；随后 PostComposer 3 套 overlay、Profile/DataManagement 各手写 Modal。
   - PostComposer 的「更多」菜单已普查：280px 宽 / 28px 圆角 / **3 列图标网格**（不是列表），迁 BohDropdown 会静默改视觉比例，需先给壳加「网格面板」档或确认降级 —— **别当普通菜单直接换**。
   - 管理台 `UserPicker` 已普查：结果是**内联**搜索（结果在文档流里），不是浮层 ⇒ **不在 BohDropdown 收编范围**，此项从清单里划掉。
3. `BohDropdown`：触发器 + 玻璃面板 + 外点/Esc 关闭 + 位置翻转；收 PostComposer「更多」、Messages 筛选、管理台 UserPicker 泛化。
   - ✅ 壳已建（2026-11-24）+ 首个宿主 Messages 筛选（两处）。剩余宿主见上一条的普查结论。

### 阶段 3 · 内容基元（2–3 天）
1. `BohSpinner` + `SkeletonLine/Block`：全站唯一 spin 与 shimmer keyframes；删孤儿 AiChatSkeleton、归并 ProfileHomeSkeleton。
2. `BohNavHeader`：泛化 UserCenterPageHeader（back/title/actions + embed 模式），收编 22 个手写返回按钮；返程动画内置 `--ease-morph-out`（620/360 棘轮口径不动）。
3. `useInfiniteScroll(target, onLoadMore)`：10 处哨兵收敛；ForumMain 一文件双 observer 的先收。

### 阶段 4 · 形态件（3–5 天）
1. Field 族（Input/Textarea/Switch/Segmented）：统一玻璃面 + accent 聚焦环 + 错误态；5 套字段组按此收敛。
2. `GroupedSettingList`：9 个 gs-row 面板数据驱动化。
3. Tag/Badge + 筛选 Chips：五类语义胶囊 + 选中态 accent。
4. `ImageLightbox`：Forum 版为基准合并 PostDetail 版（两份几乎同源，合并即消双份 bug 面）。
5. `useUploadPipeline`：选图→压缩→裁剪→审核→上传→回填一条 composable；Join/Forum/NewsEditor/ShopEditor 编排接入。

### 阶段 5 · 按钮与主色（最后，影响面最大）
1. `BohButton`：四档权重 × 三尺寸 + 内置 loading；纪律：**primary 一屏一个**。
2. 21 文件硬编码蓝 hex → token；62 处 btn-primary 渐进替换。
3. BohCard 渐进迁移（允许长期共存，只锁新页面必须用）。

## 2. 门禁与验收纪律（每阶段不变式）

- 每迁一个家族：`npm run verify:fast` + 家族专属探针；**样式类改动必须截图肉眼过**（程序化差分抓不住大面积塌陷）。
- 材质：新组件禁裸写 `backdrop-filter`，只准走 `.liquid-glass` 类；`check:liquid-glass` 把关。
- lint 警告棘轮（现值以 package.json 为准）只许下调；清理一批随手下调。
- 视觉回归探针（portrait-visual-audit 等）在阶段 2/5 结束后各全量跑一遍。
- 每家族迁完，把旧写法加进对应 check（如 `backdrop-filter` 裸写计数棘轮化），防回潮。

## 3. 风险与纪律

- **并行会话**：动 src/ 大搬迁前 `git status --porcelain` 核对在途改动；一次 commit 只带一个家族。
- **破坏性阈值**：删组件/删 composable 前先全仓搜引用（AiChatSkeleton 教训：看着像共享件其实是孤儿，反之亦然）。
- **返程动效棘轮**：BohNavHeader 内置 `--ease-morph-out` 时不得改 tokens 现值；改档走 plans/035 的口径。
- **自定义主题**：home-cat / anniversary-mc 两套主题的语义 token 层（tokens.css:249 起）必须同步吃到新组件——验收探针在两主题下各跑一遍对比度。

## 4. 本计划的交付锚点

- Demo（视觉与交互口径真源）：`docs/demos/boh-ui-kit-demo.html`
- 探针：`scripts/probes/probe-ui-kit-demo.mjs`（24 断言，`DEMO_FILE` 可覆盖被测文件）
- 扫描证据：2026-11-23 工作日志（`.workbuddy/memory/2026-11-23.md`）

## 5. 执行进度（按 commit 追加）

| 日期 | 批次 | 结果 |
| --- | --- | --- |
| 2026-11-23 | 阶段 0 + 首批组件（`70a45ba7`） | 语义色层 + motion.css + BohButton/BohModal/BohToast + 21 断言 |
| 2026-11-23 | Toast 统一（`e8e0b591`） | 9 处手写 toast → bohtoast，18 文件净删 348 行 |
| 2026-11-23 | 确认框清尾（`7f538b26` `ce0571e9`） | 5 处原生 confirm → useConfirmDialog，全仓归零 |
| 2026-11-23 | EmptyState 第一批（`05b5220b`） | user-center 域 7 文件 14 处，净删 123 行 |
| 2026-11-23 | EmptyState 第二批 | BOH8YearsEvent ×2、SharedMemoryManagement、PostDetail（4 处结构简单空态）；**例外保留**：ForumMain（4 分支 + chip）、DataAdmin（3 分支 + 筛选 chip）——强收会让结构退化。BohEmptyState 不是「双胞胎」：只有一行品牌字标、形态不同，不收编（死 props 另清）。28/28 验收断言 + 双主题截图人眼过 |
| 2026-11-23 | EmptyState 第三批 + 类名去撞（`e6a42ffb`） | CommunityAlbums ×2、PhotoAlbums ×2、ProfileMain ×3（帖子/回复/印象墙统一 `.empty-list-state` 承载分栏行为）、MyAlbumBook（保留书页衬线标题）；**例外保留**：Birthday（页面零暗色皮肤，kit 跟随暗色 token 会在浅底上不可读——A1 暗色截图实证）、CommunityLotteries（页面早已被 IA 重定向退役、全仓无 import，属死代码，不迁）。**类名从 `.empty-state*` 改为 `.boh-empty-state*`**：全站早有一批手写 `.empty-state`，dark-mode / user-space-dark / user-center-dark 都给它配过暗色卡底，同名会把 kit 画上一块意外深色板（C 组截图实证）；`boh-empty` 已被 Bolek 私有件占用，故用全名。probes（post-detail-verify / campaign-ui / pd-modal / impressions ×2）同步改选择器。48/48 验收断言（B–E 四组双主题）+ 双主题截图人眼过
| 2026-11-23 | 僵尸 composable 处置（阶段 1 · 第 4 项收口） | **审计清单 8/8 是假阳性**：useGlassBlur→BohGlassRefract、useImageLoaded→10 处（CommunityAlbums/PhotoAlbums/ProfileMain/Shop 系列）、useImageFailure→9 处、useKeyboardInset→main.js `initKeyboardInset` + UserSpaceBottomNav、useSwipeActions→Messages、useScrollStage→BOHApp/AIPlaza、useDebounceThrottle→Messages/CloudPlusMain、useRoutePrefetch→UnifiedNavbar。真僵尸面在 composable 内部：`useDebounceThrottle` 的 lodash 兼容变体（`useDebounceWithCallback` / `useThrottleWithCallback`，339 行）全仓零引用、零测试，已删（461→122 行）。新增守卫 `tests/unit/composable-adoption.test.js`：`src/composables/` 下每个共享 composable 必须 ≥1 个 src import（判据是 import 语句、不是名字出现）；`useLabQuota` 进 ALLOWLIST（实验室退场、配额真源待 Work 接管，文件头有注）。反证做过：临时加一个零消费 composable → 守卫当场红。8 个 composable 的已知消费方另用第二条用例钉死，避免下轮审计再报一遍 |
| 2026-11-23 | 阶段 2 起步 · BohModal 首批试点（`e696a5b1`） | **先给壳补三件缺失能力**：`--boh-z-modal` 层级 token（原组件写 100，会落在导航 9999 之下）、`maxWidth`（尺寸档）、`flush`（通栏内容）、`#head`（整块自定义头）。**Shop 普查结论 A=0/B=5/C=4**：B 类 5 份（ProductSpecs/OrderDetail/AdminOrder/ProductEdit/PaymentSuccess）共性 = Teleport+遮罩+居中卡，可迁；C 类 4 份（ProductDetail/LotteryDetail/Checkout/AccountPanel）各有专属布局（整页表单/嵌套滚动/进场方向），需先扩壳再迁。⚠️ **「B 类共性 = 居中卡」在第四家族时被实测修正**：`OrderDetail`/`AdminOrder`/`Checkout`/`ProductDetail` 竖屏其实是 `inset: 0` **整页铺满**，只有 ProductSpecs/ProductEdit/PaymentSuccess 三份是收窄形态。剩下的别照「居中卡」直接套壳（详见第四家族那行）。**首个真宿主**：HeroConsole 抽奖选择器 → `<BohModal max-width="520px" flush>`，删手写遮罩/头部/暗色补丁，内容 CSS 改读 `--liquid-*`。探针 `probe-hero-lottery-picker.mjs`（19：层级/宽度/flush/过滤/滚锁-html/Esc/竖屏 Sheet/暗色），反证 = 去掉 `max-width` → A3 红；单测新增「试点宿主接线」2 条锁壳与旧类名不回潮 |
| 2026-11-23 | 阶段 2 · 第二家族 Shop 规格面板 | `ProductSpecsSheet` 迁 BohModal：`#head` 保 kicker+标题+关闭钮（`.specs-head{width:100%}` —— #head 是 flex 包层，不铺满会让关闭钮贴着标题）、`#footer` 保「取消/保存」双钮、`flush` 交给内部 `.specs-body` 自管内衬；`modalOpen` 用 computed 收发，关闭统一走 `requestClose`（saving 闸门只此一处），组件级 Esc 监听删掉（交给焦点陷阱）。⚠️ **焦点回抢必须双 rAF**：陷阱在 overlay mounted 的 rAF 里把焦点给关闭钮，本面板 watcher 的 rAF 注册更早 ⇒ 单层被盖回（实测 activeElement 停在 `BUTTON.specs-close`）。探针 `probe-shop-specs-sheet.mjs`（20：层级/560 宽/既有规格回填/新增行/重复校验不关面板/取消释放滚锁/竖屏 Sheet/暗色输入），反证 = 去掉 `max-width="560px"` → A2 红；单测新增「商城规格面板接线」3 条 |
| 2026-11-23 | 阶段 2 · 第三家族 Shop 商品设置面板 | `ProductEditSheet` 迁 BohModal（与规格面板同源，同一入口点开的两个面板视觉对齐）：`#head` 保 kicker+标题+关闭钮、`#footer` 保「取消/保存」、`flush` 让 `.pes-body` 自管内衬（滚动交给壳的 body）、三段（定价/库存/说明）原样保留；`modalOpen` computed 收发、关闭统一 `requestClose`，组件级 Esc 监听删除；颜色从 `--boh-text-*` 迁到 `--liquid-*`（弹层材质同源），按钮过渡改读 motion token。探针 `probe-shop-product-edit-sheet.mjs`（20：层级/600 宽/回填/支付方式切换/0 价校验不关面板/取消释放滚锁/竖屏 Sheet/暗色），反证 = 去掉 `max-width="600px"` → A2 红（420）；单测新增「商品设置面板接线」3 条 |
| 2026-11-23 | 阶段 2 · 第四家族 Shop 订单管理 + **壳开第四个口子 `portraitPage`** | **先纠正交接里的一个前提**：`AdminOrderSheet` 竖屏不是「贴底 Sheet」，而是 `inset: 0` **整页铺满**（既有探针 B4 实测 390×844），与 `OrderDetail`/`Checkout`/`ProductDetail` 同一族；`plans/037` 把「竖屏全屏 / 横屏居中」定为全站最成熟形态。BohModal 窄屏默认是贴底 Sheet ⇒ 直接迁会**静默改用户口径**。经确认走「给壳加变体」，且断点用 `orientation`（与 Shop 九份弹层既有口径一致，不用宽度：否则 900×1200 竖屏平板会退化成居中弹窗）。**壳改动**：`portraitPage` prop + `--page` 类 + `@media (orientation: portrait)` 块（`height: 100%`、零圆角零边框无阴影、grab 条消失、body `flex:1 + min-height:0`、底色改不透明 `--boh-page-bg` 且关掉全屏 backdrop-filter）。**宿主改动**：头部与筛选条进 `#head` 槽（包一层 column 容器）、列表进默认槽 `flush`、720 宽、删滚锁/Esc/遮罩/进场动画四份手写。**两个只有截图才看得出的坑**：① `#head` 槽外层是 flex **行**容器，头部与筛选条直接塞进去会横排挤扁、筛选条整条消失，而探针 C6/C7 照样绿（Playwright click 能命中被压扁元素）⇒ 补 C8–C10 几何断言，且必须测**堆叠关系**（第一版只测高度/宽度/inView，反证时去掉 `flex-direction` 仍绿）；② 删根元素时把 `shop-sheet-tokens` 一起丢了，卡片回落成全站暗色 `#0a0a0f`，比页面底 `#16120e` 更暗 —— 层次视觉上反了 ⇒ 补 F3「卡片必须比页面底更亮」。探针 17→32 条（新增壳能力/整页/几何/暗色层次），反证 = 去掉 `portrait-page` → B4/B5/B6 三条同红（退化成 179px 贴底 Sheet + 28px 圆角 + grab=block）；去掉 `shop-sheet-tokens` → F3 红（card=rgb(10,10,15)）；单测 34→42 条 |
| 2026-11-23 | 阶段 2 · 第五家族 Shop 支付成功页 | `ShopPaymentSuccessModal` 迁 BohModal（结构最特殊的一份：**卡片钉住、只有文字滚**）。形态本身与壳口径一致（≤440 窄屏贴底 Sheet、横屏居中），**不需要** `portraitPage`；难点在分区：标语 + 翻转卡片 + 关闭钮进 `#head` 槽（钉住），正文走默认槽（滚动），彻底不再用「关闭钮 `position: absolute` 挂在滚动容器上」那种写法 —— 那正是 2026-11-10 报障的根因。`close-on-backdrop="false"`（「已提交」确认态，误关会让人以为没成功）。**三个坑**：① 壳的 `#head` 槽与默认槽是**兄弟节点** ⇒ `shop-sheet-tokens` 必须**挂两次**，只挂 body 时 head 里的标语/卡片拿不到商城域 token；② 旧实现靠 `.payment-success-overlay` 的 `color` 继承出全屏基色，那层删掉后标题回落成壳 body 的 `--liquid-text-secondary`（亮 `#6e6e73`、暗 `#a1a1a6`，实测 `rgb(110,110,115)` 中灰）⇒ head 和 body 各自显式给 `color: var(--boh-text-primary)`；③ 卡片下方内容滚动时被硬切，补一条 `::after` 渐变（基色取壳的 `--liquid-bg-strong` 而非不透明页面色，否则亮色下会出现一条白带）。探针 `probe-shop-checkout.mjs` 23→38 条（新增 G 组壳契约 + 暗色）；反证 = 删 `#head` 槽 → G4/G5/G6 同红、去掉两处基色 → G7+G15 同红、去掉 `close-on-backdrop` → G8 红。单测 `shop-payment-success-layer.test.js` 3→9 条（层级改锁「壳的 `--boh-z-modal` 压得过导航」而非宿主写死数字）、`boh-ui-kit.test.js` 43→49 条。
| 2026-11-24 | 组件 13 新建 · `BohDropdown` + 首个真实宿主（`8d597aa2`） | 清单第 13 项「下拉/选择器」原为 15 份手写、零组件，本批先建壳再收编：`BohDropdown` = Teleport + `position: fixed` + 玻璃面板 + `role=menuitemradio` 单选语义 + 外点/Esc 关闭 + **焦点归还触发器** + 窄屏（≤900）底部上拉；定位逻辑抽成纯函数 `boh-dropdown-position.js`（下方放不下翻上方、横向夹回视口、上拉档），15 条单测覆盖（无 jsdom，只测纯函数）。**刻意不做焦点陷阱与滚锁** —— 它不是模态，锁焦点/锁滚动反而挡路（与 BohModal 口径分开，避免下一批人「顺手补齐」）。第一个宿主：Messages 两处按类型筛选（删 `filterDropdownOpen` 状态 + `closeSelectFilterDropdown` 里的处理、清理 843B 死 CSS）。**四个实测坑（前三个都让画面错了而探针全绿）**：① 焦点归还不能写在 `emit` 之后 —— 面板已进移除流程，`contains(activeElement)` 恒 false；② `rAF` / `setTimeout(0)` 也不行 —— leave 过渡期面板还在 DOM，焦点搬不走，必须等 `Transition` 的 **after-leave**；③ after-leave 里直接 `focus()` 包裹层 `<span>` 静默无效，须 `querySelector` 找里面真正的按钮；④ 指示器 absolute 在面板外 6px，被 `overflow-y:auto` 整块裁掉 ⇒ 面板 `overflow:visible` + 滚动挪进内层 `.boh-dropdown__scroll`。探针 `probe-boh-dropdown-messages.mjs`（27，A 开合/B 形态/C 单选语义/D 选中/E 外点/F Esc+焦点/G 窄屏上拉），反证 = 去 `pointerdown` → E2 红、去焦点进面板 → F2+F3 同红、去归还 → F2 红、`overflow` 改回 `auto` → B4 红、删内层滚动层 → B4+E4 同红。另修 `messages-glass-surfaces.test.js`：`.x-filter-dropdown` 从页头子树清单移除并加反向守卫（改回页头内 absolute 即红） |
| 2026-11-24 | 阶段 2 · 第六家族 Shop 礼物详情（**B 类 5 份收官**） | `OrderDetailSheet` 迁 BohModal（`max-width="560px"` + `portrait-page` + `flush`），Shop「B 类」5 份全部收编完成。三区分配：`od-head`（返回钮 + 居中标题）进 `#head`、正文进默认槽、动作区（推进/取消）进 `#footer` 并按 `v-if="canCancel \|\| adminNextStatus"` 整块收起（不该空占一条）。删掉宿主自带的手写外壳：遮罩/面板/`od-slide-up` 进场/`od-leave-*` 离场/`od-fade-in`/横屏 `orientation: landscape` 媒体查询、声明式滚锁、window 级 Esc 监听；`modalOpen` 用 computed 收发（组件常驻挂载、靠 `order` 判空显示），关闭统一走 `requestClose`。**三个实测坑，第一个是截图才发现、探针完全没覆盖**：① **头部必须显式 `width: 100%`** —— `#head` 槽外层是 flex **行**容器，宿主 header 作为唯一子项时宽度**按内容收缩**，于是标题贴到返回按钮右侧、底部分隔线只画一半（实测 headW=174 / dialogW=390、标题中心偏移 −108px；迁移前是居中 + 分隔线贯通）。原探针只判「文字是礼物详情」，对「是否撑满」完全无感 ⇒ 补 A6（头部撑满，左右空档 ≤1px）+ A7（标题中心与弹窗中线偏差 ≤2px）两条几何断言，反证去掉 `width:100%` 两条同红；② **`shop-sheet-tokens` 要挂三处**（head / body / foot 是三个兄弟节点，token 只能各自继承）；③ **内容区必须去掉 `overflow-y:auto`** —— 双层滚动会让竖屏整页先滚内层、到底才带动外层，手感是断的；滚动只归壳的 body（`flush` + `portrait-page` 给 body 补了 `flex:1/min-height:0`），C5 抓这个。**暗色层次有两个方向**：抬起件（商品行/收货块，`--boh-bg-primary`）应比页面**亮**、凹陷件（状态条/备注块，`--boh-bg-secondary`）应比页面**暗** —— 第一版只判「状态条要比页面亮」，红得对但断言本身是错的。顺带量出一个真实变化：迁移前整页底色取商城域 `--boh-page-bg`=`#1c1c1e`、抬起件也是 `#1c1c1e` ⇒ **卡片与页面同色、边界消失**（旧实现缺陷，这次顺带修好了）；迁壳后整页取全局 `--boh-page-bg`=`#16120e`，抬起件反而浮得起来。探针 `probe-shop-order-detail.mjs`（36：A 壳契约含 A6/A7 几何、B 内容口径 B1–B9、C 动作区 C1–C5、D Esc+滚锁、E 横屏、F 已寄出、G 暗色 G0–G4）。**反证四条全命中**：去 `portrait-page` → A1/A2/A3 同红（退化成 y=118/高 726/圆角 28px/grab=block）；去 body 的 `shop-sheet-tokens` → G3+G4 同红（抬起件回落 `#0a0a0f`，比页面更暗）；内容区写回 `overflow-y:auto` → C5 红；去 `.od-head` 的 `width:100%` → A6+A7 同红。单测：`boh-ui-kit.test.js` 49→61（新增第六家族 5 条接线 + 防回潮），`shop-order-cancel.test.js` 那条「宿主自己写 `@media (orientation: landscape)`」改为锁「宿主声明 `portrait-page` + 断点真在壳里」；`shop-checkout-sheet.test.js` 两条同源断言（`od-slide-up` 离场、宿主自己的 reduced-motion）改为锁壳的 `boh-fade`/`boh-pop` 与 `motion.css` 的降级块 —— **改这些不是放宽，是把判据从"哪一层实现"移到"契约是否还在"**。⚠️ 注释纪律：迁壳时一度把 `Teleport`/`useBodyScrollLock`/`od-overlay` 等旧写法逐字写进文件头注，`stripComments` 只剥 JS 注释、不剥模板 HTML 注释 ⇒ 「不得回潮」的否定断言被注释满足而假红，已改为不复述旧标识符 |
| 2026-11-24 | 清债 · `probe-pd-modal` 两条长红假断言（A6/A9） | 与上一批 A8 同源：都是 2026-10-22「媒体满出血」改造留下的**过时口径**，红久了被当「环境问题」跳过。**A6**：旧期望「媒体左/顶 16px、列间 18px」，改造后容器 `padding:0`+`gap:0`、内衬搬到 `.pd-modal-info` 的 `padding: 0 24px` ⇒ 旧值永不成立。改判「媒体贴面板边 ≤2px」**且**「info 左内衬 = 24px」——两半各自反证过（去掉内衬 → 红在 24px 那半；容器写回 16px → 红在 ≤2 那半，且媒体实测 17px）。**A9 的真因不是口径漂移，是选错对象**（三层）：① 旧判据 `!card.querySelector('.image-post-thumb')` 用的是**懒加载 img**，没进视口就不渲染，判据本身不可靠；② **广告位也带 `.post-card-v2`**（`ad-slot ad-slot-fixed`，实测 12 张卡里 2 张是它），广告卡没有 post/标题/缩略图 ⇒ 旧判据优先命中广告卡，`clickCardAt` 按索引点 `.post-title-v2` 时**错位到别的帖子**；③ 关闭后不等 overlay 移除，下一次轮询读到**残留旧面板**（实测出现 `panelW:760` 与 `infoLeftGap:565` 自相矛盾的读数）。三处全修：判据换 `image-post-card-v2` 类（由 `post.hasImages` 驱动）+ 显式 `:not(.ad-slot)` + 关闭后 `waitForFunction(!overlay)`；断言改「无媒体区 + 无 has-media + info 铺满整格（`|infoW-(panelW-2)|≤4`，旧式子的 32 是改造前内衬）」；输出带上「目标帖 id / 实开 id」让绿红都能自证对象没选错。**无图帖路径本轮仍是 SKIP**（实测当前 feed 真的一条 `hasImages:false` 都没有），如实 SKIP 不伪造；改用源码守卫补上 —— `postdetail-actionbar-dock-guard.test.js` 6→9 条（`hasMedia` 只认非 cover-fallback / 媒体列与 has-media 同类驱动 / 基础列模板是单列），三条反证全命中。结果：`probe-pd-modal` **43/43 全绿**（原 3 红）；单测 5273 通过；lint 89/90 持平 |
| 2026-11-24 | 阶段 2 · C 类第一步：壳第五口子 `morph` + 商品详情迁壳 | **给壳补「形变进出场」能力，不迁全部 C 类**（plans/047）。C 类三份（`ShopAccountPanel` 已划掉：`mode="page"` 本身就是页面）卡在同一缺口 —— 壳只有「单列卡 + 淡入缩放」，它们要「任意几何 + 形变」。**关键判断：先把能力单独做一批**，因为形变原语被 5 个文件共用（PostDetailModal / ProductDetail / LotteryDetail / 两个 ImageViewer），改错代价高，且**失效时没有任何测试会红**（弹窗照常打开、内容全对，只是没动画）。<br>**壳侧**：加 `morph` prop —— ① 过渡名二选一 `morph ? 'boh-morph' : 'boh-pop'`（`boh-pop` 的 transition 带 transform，CSS transitions 在层叠里压过 WAAPI ⇒ 形变整段失效且无报错）；② 新增 `boh-morph` 预设：**只声明时长、不动任何属性**（Vue 靠它算离场时长，否则节点下一帧就摘掉；但不能真去动 clip-path/opacity）；③ `--morph` 类把 dialog 的底/边框/圆角/阴影/backdrop 全摘掉（否则与宿主面板叠成双层外壳，形变时两块一起缩）；④ header 条件加 `!morph`（`showClose` 默认 true，即使 title 为空也会渲染 52px 空头把面板撑高 —— 实测 dialog 904 vs 面板 852）；⑤ `defineExpose({ dialogRef })`。<br>**composable `useBohMorphSurface`**：原样保留 `PostDetailModal` 五条实测坑（ref 退场解绑→DOM 回落 / `transition-property` 收成 width / `transform: none` / 透明度独立 linear 且末帧显式 `offset:1` / 退场 `keepFinal:true`），**外加本批新发现的第六条**：退场必须 `await` 几何播完再返回 —— 宿主常被父级 `v-if` 控制，`emit('close')` 让子树**立即**卸载，实测节点 **8ms** 就被摘除、一帧没跑（用户看到「硬切消失」），壳的 `<Transition>` 写了离场时长也保不住。<br>**首个宿主 `ProductDetailSheet`**（净删 77 行）：外层交给壳，双列 grid / 封面区 / 内容滚动 / 滚动聚焦 / 编辑态留在宿主侧。**三个额外实测坑**：① **`min-height:0` 让 grid 封面区塌成 56px** —— grid item 允许收缩到内容高度，必须显式 `grid-template-rows: minmax(0,1fr)` 并去掉 `min-height:0`；② **`.is-landscape .detail-surface` 写成后代选择器永远不匹配**（两个类在同一 `<article>` 上，必须 `.is-landscape.detail-surface` 无空格）—— 表现为**双列静默退回单列 flex、右栏文字被挤到 0 高**，内容断言全绿、只有截图看得出来；③ 域 token 必须挂宿主自己的面板上（壳的 overlay 不是宿主后代）。<br>**探针 `probe-boh-morph-surface.mjs`（15）**：A 进场（A1 挂了动画 / A2 作用于 clipPath / **A3 起点是卡片矩形非全屏** / A4 结束清空）、B 退场（**B1 clipPath 与 opacity 两条并行** / B2 窗口收回 / **B3 四帧末帧 offset 1** / B4 都 `fill:forwards` / **B5 节点存活到播完**）、R 降级（reduced-motion 不播且关闭仍生效）、C 壳契约（C1 纯定位容器 / C2 无空 header / C3 遮罩仍模糊）。**四条反证全命中**：淡出改回「await 几何后发」→ **B1+B3+B4 同红**；删末帧 `offset:1` → B3 红；morph 模式恢复渲染 header → C2 红；`keepFinal:false` → B4 红。<br>⚠️ **三条写探针的坑**：`getComputedStyle().clipPath` **读不到 WAAPI 中间值**（全程 `none`，据此误判「形变没播」，实际在跑 ⇒ 必须走 `getAnimations()`）；采样器要与点击在**同一个 `evaluate`** 里启动（分开写时前 20 帧全在点击前跑完）；`page.evaluate` 不能直接接本地函数（本探针串源码 + `new Function`）。<br>单测 `boh-ui-kit` 61→66（morph 口子 5 条守卫）；`shop-checkout-sheet` 那条「字面锁 `name=\"boh-pop\"`」改为锁默认分支（判据从「字面」移到「契约」）。顺带清掉 `BohDropdown` 两处 `!important`（上一批漏跑该门禁）：窄屏上拉**不写内联定位**、交给 CSS，基线 606→603。门禁：verify:fast 绿、lint 89/90 持平、type-check 干净、全量 5247 条通过 |
| 2026-11-28 | 阶段 2 · A1 PostComposer 三套 overlay 普查（**零代码**，结论进本行） | **三套全是手写 `<Teleport to="body">`，共性缺口：无 Esc、无滚锁、无焦点管理、层级手写（220100–220200）、材质倒是已用 `--liquid-*`**。① **更多菜单**（`more-overlay` 透明 click-catcher + JS 定位：按钮上方右对齐 gap 8 / ≤900 上拉贴底；280px / 28px 圆角 / **3 列图标网格**，窄屏 4 列 100vw−24px / 20px 圆角 / item min-height 80px；scroll+resize 双 window 监听重定位约 70 行 JS，`PostComposer.vue:734–804`）→ **迁 BohDropdown，卡 A2 拍板**：壳已有按钮锚定+翻转+窄屏上拉+外点/Esc+焦点归还，缺「动作菜单」语义（壳现只有 menuitemradio 单选，这里是 menuitem 动作 + disabled + mini-spinner）与「网格面板」档——直塞会静默改视觉，两版截图对比后拍板；② **位置面板**（遮罩 0.3 + 居中卡 360px / max-height 80vh / 自滚 + contain:paint，≤900 贴底 Sheet 顶部圆角 32px + safe-area-inset）→ **迁 BohModal，A3 首选、低风险**：与 ProductSpecs 同族（窄卡 + #head + 内容滚），窄屏自动 Sheet 化正是壳默认；两个已知坑要带上：autoFocus 搜索框须双 rAF（ProductSpecs 实测陷阱抢焦点）、内衬 flush 自管；③ **图片预览**（深遮罩 0.78 + `min(920px,100%)×min(760px,calc(100vh−48px))` 媒体容器 + **absolute 悬浮 chrome**：close 右上 / meta 左下 / edit 右下，样式在 `Forum/styles/composer.css:706`）→ **缓迁，归 C1 ImageLightbox 合并同批**：灯箱形态（遮罩即画布、媒体贴边、悬浮钮）不是表单卡，为它给壳开「灯箱豁免」将来还要拆；且它是**第三份同源灯箱**（Forum / PostDetail / composer，前两份即 045 清单第 15 项），C1 一并收编消三份分叉，遮罩 0.78 由灯箱家族自留。**层级核验**：宿主 `mobile-composer-overlay` z=100000（`replies-responsive.css:258`），两壳均 Teleport body + `--boh-z-modal`(2147482600) 压得过 ✅，迁移后手写层级统一归壳管。**壳缺口清单（A2/A6 输入）**：BohDropdown 需加「动作菜单 + 网格面板」两档；Esc 三套全缺，迁壳免费获得 |
| 2026-11-28 | 阶段 2 · A3 位置面板迁 BohModal | **壳用法**：`title="添加位置"`（默认头部自带关闭钮）+ `max-width="360px"` + `flush`（`.location-body` 自管 22px 内衬与自滚，flex:1/min-height:0）；窄屏断点从手写 ≤900 **统一到壳的 ≤560**（Shop 九份弹层同款口径；561–900 档从贴底变居中卡，是「有意统一」不是回归，窄屏 Sheet 顶部圆角 32→28px 同理）；forum-dark.css 删 `.location-panel` 暗色覆盖（材质归壳 token）。**⭐ 新坑：两个壳抢焦点**——从更多菜单点「添加位置」时，菜单离场的焦点归还（after-leave → 触发器）跑在它面板 DOM 摘除当拍，会盖掉弹窗侧**一切**聚焦：壳的焦点陷阱（mounted rAF→关闭钮）与宿主单/双 rAF 全输，焦点停在触发器上、**Esc 因此够不着弹窗**（keydown 不经过 overlay 冒泡），反证实测 = 移除等待后整条流程死锁（比单断言红重得多）。解法：`focusWhenMenuGone` rAF 轮询等 `.boh-dropdown__panel` 真被摘除后再抢一帧（归还是摘除当拍同步跑的，下一帧必胜）。凡「菜单项打开另一张焦点管理浮层」的宿主都会踩，已写进宿主注释。**顺手修存量缺陷**：搜索框硬编码白底黑字 + `#0071e3` 聚焦环且无暗色覆盖（暗色下刺眼浅灰块，截图实证）→ `--liquid-bg-strong` / `--liquid-text-primary` / `--liquid-border-hairline` / `--boh-accent`（亮色逐项等值，暗色自动翻转）。**探针判据三坑**：① 首页基线 html 是 `overflow-x:hidden; overflow-y:scroll`，滚锁断言必须判 **overflowY**、整串 `includes('hidden')` 会把 x 轴误判成锁；② Chrome 把 `align-items:flex-end` 序列化成 `flow-end`，断言要两个都收；③ 发帖浮层自身持有一份滚锁引用——弹窗关了浮层还开着 ⇒ 锁在是**对的**，泄漏判定 = 连浮层一起关掉后引用清零。**门禁**：新探针 `probe-composer-location-panel.mjs`（**20 条**：A 壳 6 / B 滚锁 2 / C 焦点 1 / D 关闭回填 3 / E 内容 3 / F 窄屏 Sheet 3 / X 报错 2；反证 2 发全命中：焦点等待移除→死锁、丢 maxWidth→w=420 A4 红）+ boh-ui-kit 单测 75→79（含 A2 那条「主题覆盖只留位置面板」的旧判据被 A3 正当推翻后当场改写）+ verify:fast 绿 + lint 88/88（本批新增 1 条 unused helper 被当场删）+ 亮暗截图人眼过 |
| 2026-11-28 | 阶段 2 · A4 Profile 域三件迁壳（PostCreateModal / ProfileEditModal / ProfilePostMenu） | **迁**：① PostCreateModal → BohModal（title + 600px + footer BohButton primary :loading；硬编码 `#fff` 卡/`#0f1419` 钮/`#eff3f4` 线全改 liquid token，z 10001→壳管）；② ProfileEditModal → BohModal `flush`（旧 body 零内衬、banner 通栏贴边 ⇒ flush + `.edit-profile-body` flex:1 自管滚动；680px；保存钮 → BohButton）；③ ProfilePostMenu → BohDropdown `disable-sheet`（保「手机上贴按钮弹小菜单」既有形态，壳默认 ≤900 上拉会改行为）+ bottom-end + 156px；净删手写 scrim/定位/resize 监听/Esc/focus-return（378→273 行）。**划掉 6 件（普查有主）**：热力图 Sheet（注释明说「实色不玻璃：62% 会让页面文字透进标题」）、充值 QR（用户拍板「充值弹窗不要有模糊」，壳遮罩自带玻璃 scrim——两份都是刻意实色，开豁口将来要拆，同 LotteryDetail 先例）、CommonAlertModal（自带 frosted 材质系统的全站共享件）、AvatarCropModal（canvas 专用件、7 方共享原语）、ApiKeyConsole discovery（plans/048 刚落地域内 dialog.css 体系 + probe-admin-dialogs，不打架）、Messages 详情抽屉（`:disabled` teleport 的双态页面面板，非浮层家族）。**探针**：`probe-profile-ui-kit-hosts.mjs` 13 绿 + 1 诚实 SKIP（ProfilePostMenu 宿主需帖子数据不可达，壳契约由 Messages 探针 27 条覆盖 + 接线守卫锁）；**单测** boh-ui-kit 79→82。**三个小坑**：① perl 正则里 `@close` 被当数组插值 → flush 静默没写进去（单测 B1 抓回）；② 负断言 `background: #fff` 管过界——表单字段存量白底是 C2 Field 族的活，放宽到壳级；③ 空态 CTA 选择器要用 kit 的 `.boh-empty-state__action`（文本「发布」会撞别处） |
| 2026-11-28 | 阶段 2 · A5 PostDetailModal 迁 BohModal morph 口子（**手写形变原语的最后一个真浮层宿主收进 composable**） | 576→348 行（净删 228）：遮罩/Teleport/`pd-modal` 过渡类/整段手写 WAAPI 形变（~130 行）全删，壳 morph 模式 + `useBohMorphSurface`（surfaceSelector `.pd-modal-panel` / depthSelector `.pd-modal-scroll` / radius 12）接管；z 2147482400→壳 token；`watch(isOpen)` 双向触发保持（五条关闭路径里 Esc/后退不经过本组件的口径不变——watch 兜住所有路径）。**判红纪律实战**：动手前没跑基线（违规），初跑见 6 红差点误判——stash 后无改动基线**同红**，确认 A6/K1/K4 是 2026-11-27 论坛极简改版遗留探针债（A6 的 Lnull 实为 feed 首卡变无图帖、探针假设有媒体；K1/K4 是评论区样式被改），与本批无关；本批真引入的是 3 个探针旧选择器（`.pd-modal-overlay` ×3 文件 14 处 → `.boh-modal__overlay`，A1/J1/A5 全回绿），红集与基线差集 = ∅。**门禁**：probe-pd-modal 与基线同红集（A6/K1/K4 记为探针债，待清账批）+ boh-ui-kit 单测 82→84（morph 接线 + 防回潮）+ 相关单测 109 全绿 + 亮暗截图人眼过（面板/关闭钮/贴底操作栏逐项与迁前一致）。**形变原语采用面**：5 个共用文件里 4 个已收编（商品详情/帖子详情/已删的抽奖详情/结算不用形变），剩两个 ImageViewer 归 C1 |
| 2026-11-28 | 阶段 2 · A6 收官门禁：**「手写弹层计数」棘轮落地**（铁律 A 首次有了牙齿） | 新门禁 `check:overlay-ratchet`：`src` 全部 .vue（ui kit 除外）数 `<Teleport to="body">`，基线 **35 处 / 26 文件**（`overlay-ratchet-baseline.json`）；规则与 layering 同款——总量不升 + **新文件即红**。**口径刻意只数 Teleport 不数 position:fixed**：fixed 有悬浮球/底栏等大量合法用途，按它数会满屏假阳性然后被习惯性绕过（本仓两次「假绿」的同款成因）；Teleport 是浮层的必要条件且误报面最小。**gates-self-test 抓到一版假绿**：初版用 `git ls-files` 列文件——新文件在 `git add` 之前是未跟踪状态，门禁根本看不见它 → 改文件系统遍历后 fixture 才真红（这正是「改门禁必须跑自检」的活例）。已接进 `verify:serial`（verify 主链）与 `build:ci`；`--json` 出口进棘轮总账（35/35 持平）。doc-truth 字节基线随手下调。**阶段 2 全量视觉回归**：`probe-portrait-visual-audit` 全站巡检全绿（各页横向溢出 0 / 截断 0 / 遮挡组 0）。verify:fast 绿 |
| 2026-11-28 | 阶段 3 · B1 `BohSpinner` + `SkeletonLine/Block`（首批宿主 + 加载动效棘轮） | **组件三件**：`BohSpinner.vue`（唯一 `boh-spin`；轨道色 color-mix(currentColor 12%) 派生——暗色免覆盖，旧 `.mini-spinner` 那份暗色 `!important` 覆盖就此退休；size 14/18/24；label 空 = 装饰 aria-hidden）+ `BohSkeletonLine/Block.vue`（几何档）+ `skeleton.css`（唯一 `boh-shimmer`）。**配色采纳 ProfileHomeSkeleton 的实测方案**：color-mix 从 `--liquid-text-primary` 派生——零裸色值、暗色自动翻转、**dark-tokens 棘轮零新增**（比「加 token」更优，直接采纳为 kit 口径）。**宿主首批**：PostComposer 四处 mini-spinner（含发布按钮白档 `style="color:#fff"`）+ ProfileHomeSkeleton 归并（phs-pulse 退场；replies-responsive.css 的 `.mini-spinner` 规则 + `@keyframes spin` + forum-dark 覆盖删除）。**普查修正：AiChatSkeleton 不是孤儿**——它是 async-loaders 的 loadingComponent（11-23 普查误判），归并留 B1b，不删。**新棘轮 `check:loader-ratchet`**：ui kit 之外的 spin/shimmer/skeleton keyframes，基线 **76 处 / 57 文件**；与 overlay-ratchet 同款（文件系统遍历、总量不升、新文件即红）；已知盲区=明账（私有命名的 pulse 数不到，纳它会满屏假阳性）。fixture 进 gates-self-test 全绿；`--json` 进总账（76/76 持平）；boh-ui-kit 单测 84→88。**如实记账**：骨架 shimmer 实拍撞上 keepAlive 分帧竞态没抓到（探针连拍 TOCTOU），视觉人眼确认留 B1b（AiChatSkeleton 归并时一并截）；BohSpinner 与 mini-spinner 逐项等值（同 18px/2px/0.8s），parity by construction |
| 2026-11-28 | 阶段 3 · B3 `useInfiniteScroll(target, onLoadMore)`（6 处哨兵收编） | **composable**：sentinel ref + onLoadMore + `{ rootMargin, root, threshold, once, enabled, fallback }`——`enabled` 是**函数**（宿主守卫读 ref，闭包每次求值）；`once`（命中即自断，HomeFooter 归档区）；`fallback`（IntersectionObserver 不可用时的宿主兜底）；`root` 可以是函数（虚拟列表滚动容器重建时才确定）；`onScopeDispose` 自动清理。**六处收编**：Newsroom（320px 预载）/ CommunityTab（160px，enabled=移动档+分页筛选）/ Messages×2（200px，hasMore+loading 守卫 → watch(hasMore) 分支改 disconnect）/ HomeFooter（800px once+fallback）/ **useForumVirtualFeed**（800px+threshold 0.01+函数式 root+四条守卫，性能关键逐条等价迁移）。**顺带清死机器**：Messages 的三组 debounce/throttle 包装（HEAD 时就只有 cancel 被调，旧哨兵时代遗留）→ 删（lint 88→85），采用守卫的钉死清单同步改 CloudPlusMain。**划掉有主 5 处**：SubscriptionPlans/StreetSceneHero/BOH8YearsJourney/ForumMain anniversary/Newsroom in-view 是 reveal/窗口观察，不是无限滚动。**判红纪律**：probe-forum-viewport VP1/VP2 红 → stash 基线**同红**（11-27 极简改版探针债，forum-grid 结构被改），与本批无关，红集差集=∅。**守卫**：boh-ui-kit 91→94（composable API 六件套 + 六处宿主接线 + 防回潮）；composable-adoption 钉死清单更新 |
| 2026-11-28 | 阶段 4 · C4a `BohTag`（组件先行，学 plans/047「先补能力」） | 五类语义（neutral/success/warning/danger/info）直接吃阶段 0 铺的 `--boh-*-soft` 层——**那层 token 当初就是为这个组件铺的**；选中态 accent 实底（§2 口径）。三形态一体：静态徽标 / interactive 筛选胶囊（button + aria-pressed）/ closable（emit close，命中区 16px 触屏下限）。普查口径修正：grep `(tag|chip|badge)` 撞 "stage" 假阳性——真族是 header-tag / x-filter-chip / unread-badge / tile-mood-badge / post-location-tag / filter-chip / toolbar-tag-chip / tag-item / tag / search-history-chip / imgedit-chip ~11 族。**宿主批迁留 C4b**（按域分小批 + 每族截图人眼）；tag 家族无可靠的机械签名，**不设棘轮**（明账：防回潮靠评审 + 接线守卫），别硬造一个满屏假阳性的 check。boh-ui-kit 94 单测全绿 |
| 2026-11-28 | 阶段 4 · C4b 首族宿主：搜索历史胶囊 ×2（SearchPage + ForumToolbar） | 两处 history chip 换 BohTag interactive（`@mousedown.prevent` 走 Vue 透传保住点击）；旧 `.search-history-chip` CSS（含 hover/active 手写态）删除——按压/hover 反馈由 kit 统一。**排障实录（两次教训）**：① 探针 E5 空数组 → 先误判探针债，stash 基线 33/33 全绿 = **自己改坏**；② 二次排查才发现 probe-forum-search 走的是**全屏搜索页**（11-27 改版后 E4 的 `.search-history-panel`=SearchPage），我第一版把选择器改到了 ForumToolbar 的包装类上——**改探针选择器前先确认探针的真实宿主**，别按文件名想当然。修正后 33/33 全绿。视觉：BohTag md（22px/12px 字）替代旧 6px 12px 内衬 13px 字 = kit 统一口径（已记账）。lint 保持 85 |
| 2026-11-28 | 阶段 4 · C3a `GroupedSettingList`（组件先行，宿主批迁留 C3b） | 数据驱动行 = `{ key, icon(lucide 组件引用), iconTone, label, desc, static, value }` + `#trailing` 作用域插槽逃生口（开关继续用 SettingToggle——它的 click.stop 双触发坑有自家实测注释）+ `@row-click`。**样式口径**：类名沿用 `gs-group/gs-rows/gs-row/gs-icon/gs-text`，视觉真源仍是 `UserSpace/styles/settings-glass.css`（九面板全加载），组件**零视觉复制**（复制=第二真源，注释里写死）；仅补 `gs-group-title`（旧面板各自手写 h3 的那行）与 `gs-value`（行尾只读值）。C3b 按面板逐个迁（VersionPanel 的信息行是最简样板）。boh-ui-kit 94→96；verify:fast 绿 |
| 2026-11-28 | 阶段 4 · C3b-1 VersionPanel 首迁 | 信息行 → `GroupedSettingList` 数据行（icon=Sparkles 引用 + iconTone + static + #trailing 放「正在使用」徽标）；`gs-row is-static` 手写块删除，gs-* 类名与 settings-glass 视觉不变（同一份真源）。**如实记账**：设置子页导航路径随 11-26 设置改版变了（`?tab=settings` 落在论坛页），版本子页实拍留待 C3b 批迁其余面板时按真实导航路径一并补；结构逐类等值 + boh-ui-kit 96 锁住。tsc/eslint/verify:fast 绿 |
| 2026-11-28 | 阶段 4 · C3b-2 AvatarFramePanel + ThemePanel 迁入 | 两面板的信息行 → 数据行；**自抓嵌套 bug**：ThemePanel 首版把组件包在宿主自己的 `<section class="gs-group">` 里 → 双层卡片（组件自带同款 section），AvatarFramePanel 因替换块含 section 全貌而幸免——**宿主不得再包 gs-group 壳，组件自带**。boh-ui-kit 96 全绿；verify:fast 绿 |
| 2026-11-28 | 阶段 4 · C3b-3 ShippingAddressPanel + DataExportPanel 迁入 | 提示行 → 数据行（ SAP 登录钮走 #trailing 插槽；DataExport 的长 desc 并成单行字符串）。boh-ui-kit 96 全绿；verify:fast 绿（doc-truth 因并行 lite 会话加文件又漂一次，对齐后绿） |
| 2026-11-28 | 阶段 4 · C3b-4 AccountSecurityPanel 迁入（C3b 主宿主收口）+ 组件升能力 | 24 行主列表（账户 + 安全两组）→ 数据行：`gs-value`（邮箱值）走 #trailing、chevron **内建成可点行标配**（gs-side 包 trailing+chevron，静态行不包——VersionPanel 的 vp-live 是裸元素的既有 anatomy）、`danger` 档（gs-label-danger + gs-chevron-danger，注销行）、passkeySupported 条件行进 computed 展开；五入口 → `@row-click` 分发表。组件同批升级：ChevronRight 内置 + danger 档 + gs-side 规则。**划掉有主**：NotificationSettings（行是 push 状态机分支 + 行间夹表单，数据化会倒退可读性）、AdminTabList（只是注释对齐视觉语言，非设置行）、SharedMemoryManagement（0 命中）。**C3 家族收官**：6 宿主迁完（VersionPanel/AvatarFramePanel/ThemePanel/ShippingAddressPanel/DataExportPanel/AccountSecurityPanel）+ 组件。**如实记账**：设置子页实拍两次撞导航竞态未成（子页流有状态），结构逐类等值 + boh-ui-kit 96 锁住，实拍留 C 家族收官补拍。verify:fast 绿 |
| 2026-11-28 | 阶段 4 · C2a `BohField`（组件先行） | 文本输入/文本域一体（`multiline` + rows）、label 在上 + `#icon`/`#action` 插槽、`error` 非空即错误态（danger 边 + 软环）、attrs 透传 + `aria-invalid`；面 = 玻璃 token，**聚焦环走 accent**（045 §2 口径）。`v-bind="attrs"` 透传 placeholder/maxlength 等。宿主批迁留 C2b（五族：gs-/ck-/am-/field/form-，按域分小批）；Switch 档 = SettingToggle 已是共享件（3 宿主），C2b 顺手升位 ui/。boh-ui-kit 96→98；verify:fast 绿 |
| 2026-11-28 | 阶段 3 · B2 `BohNavHeader` 泛化页头 + UCPH 退役为薄壳（B2a+B2b 一批收口） | **定案（写死在组件文件头防再争议）**：返程离场归**页面级唯一机制**（plans/035 L3 `morph-layer.js` 克隆收缩 / 路由过渡），045 §0a 那行「BohNavHeader 返程离场」由上述机制承担，组件只内置按压反馈（:active 位移向行进方向）——**不造第二套返程机制**。**组件**：`BohNavHeader.vue`（back/title/actions 三栏 + `embed` 档 56px/44px/17px + 域变量钩子 `--user-center-back-*`/`--user-center-page-header-height` 原样保留 ⇒ 15 宿主**零视觉变化**）。**B2b 一招收 15 宿主**：`UserCenterPageHeader` 退役为纯转发薄壳（props API 逐项等值，宿主零改动），新代码禁用，随宿主直迁后删除。**B2c 逐个判**：9 个裸 ArrowLeft 全部划掉有主——Camera 是键盘方向键（非返回钮）、PostDetailMain/两 ImageViewer/PhotoAlbumReader/Editor/NewsDetailPage/BolekSettingsPanel/PostComposer 全是特殊面 chrome 的内联返回语义，套 48px 玻璃圆钮会改视觉。**守卫**：boh-ui-kit 88→91（embed 档/变量钩子/UCPH 只转发无页头视觉/返程定案——后两条锚在注释里，stripComments 会剥，守卫改读原文——stripComments 盲区的又一实例）。**实拍**：设置页经薄壳渲染逐项与迁前一致（玻璃圆钮+居中标题）。verify:fast 绿 |
| 2026-11-28 | 阶段 2 · A2 「更多」菜单迁 BohDropdown **panel 变体**（2026-11-28 用户拍板**保网格**，§6 A2 收口） | **壳改动**：BohDropdown 加 `variant`（menu/panel 两档，validator 锁死）+ `#head` 槽（钉在滚动区外，close 走 `requestClose('head')` 保焦点归还）+ `--panel` 材质档（bg 回 `--liquid-bg` 一档、border/shadow 同步回落，与手写期观感逐项对齐）；面板改 **flex 列**——旧机制是 `__scroll` 继承面板 `max-height`，只对「整块面板是一条滚动列表」成立，钉了头部会两头溢出；箭头 `v-if` 加 `variant !== 'panel'`。**宿主改动**（PostComposer）：迁壳，删手写 Teleport+透明遮罩+JS 定位（scroll/resize 双 window 监听约 70 行）+ 220100/220101 手写层级 + 进场 keyframes + 两个零引用 wrap 死类；动作项补 `role="menuitem"`；forum-dark.css 删 `.more-panel` 两行暗色覆盖（材质归壳 token）。**三个实测坑**：① **媒体查询挪到基础规则前面 → 窄屏 3 列压过 4 列**（E3 当场红）——同级特异性靠源码顺序取胜，已修并把顺序要求写进注释；② **宿主普查修正：桌面内嵌发帖卡已不存在**——PostComposer 只剩竖屏浮层（isMobileComposer）与帖子编辑态（edit-mode 藏菜单）两个挂点，「更多」菜单的 280px panel 形态真实落点是 **iPad 竖屏 1024 宽这类宽视口浮层** ⇒ 探针手法 = FAB 开浮层后 `setViewportSize(1280)` 测 panel 形态（浮层是状态驱动，resize 不关）；③ **280 不是 minWidth 承重**——删 `min-width` 面板仍 ~280（3 轨道×79 + 内衬的内容合成宽），反证2 实测真正敏感的是**网格轨道数**（3→2 时 B2+B3 同红）；`min-width="280px"` 保留（定宽不随文案漂）。**顺手修存量缺陷**：菜单文字三处硬编码 `#1d1d1f` 且全仓无暗色覆盖 → 暗色下压深底不可读（宽暗截图实证），改继承壳 `--liquid-text-primary` / `--liquid-text-secondary`，暗色宽/窄截图复核可读。**门禁**：新探针 `probe-composer-more-menu.mjs`（**30 条**：A 壳契约 8 / B 网格 4 / C 动作 3 / D 关闭与焦点 6 / E 窄屏 Sheet 6 / X 报错 2；反证 2×2 全命中：箭头→A4 红、网格 3→2→B2+B3 红）+ Messages 探针 27/27 回归（壳被改）+ `boh-ui-kit.test.js` 66→75（panel 档壳守卫 4 + 宿主接线与防回潮 4 + 主题覆盖清理 1）+ verify:fast 绿 + **lint 棘轮 90→88**（删死代码净降 2，随手下调）+ 四张截图人眼过（宽/窄 × 亮/暗，宽亮与旧版逐项一致） |

## 6. 剩余批次路线图（2026-11-28 规划，接续 §5）

> **断点续传三条**：
> ① 真源唯一 = 本文件 §5（逐 commit 进度）+ §6（批次状态列），不另建任何进度文档；
> ② 每批一 commit（message 带 plans/045），§5 表随 commit 追加一行、§6 状态列同步改 ⬜→🔄→✅；
> ③ 新会话恢复动作固定三步：读 §6 第一个非 ✅ 批 → `git log --oneline` 与 §5 最后一行对账 → 从该批继续。
>
> ⚠️ 开工前 `git status --porcelain` 核对在途改动（§3 纪律）。2026-11-28 在途的 lite/APUS 与
> hero 图像变换属另一条线，**不许混进本任务的任何批次**。
> 每批通用门禁见 §2（verify:fast + 家族探针 + 双主题截图人眼过），下表不逐行重复。
> 批号与「阶段」的映射：P-A=阶段 2 收官，P-B=阶段 3，P-C=阶段 4，P-D=阶段 5。

### P-A · 阶段 2 收官（约 2–3 天）

| 批 | 内容 | 状态 |
| --- | --- | --- |
| A1 | PostComposer 三套 overlay 普查 → 分类结论（迁 BohModal / 迁 BohDropdown / 保留理由），结论写进 §5 新行 | ✅ 2026-11-28：更多菜单→BohDropdown（卡 A2 拍板）；位置面板→BohModal（A3 首选）；图片预览→缓迁归 C1；壳缺口=动作菜单+网格面板两档 |
| A2 | 「更多」菜单网格面板档：**两版截图对比**（普通下拉 vs 280px / 3 列网格档）→ 用户拍板 → 壳加档（或确认降级）→ 迁移 | ✅ 2026-11-28 拍板**保网格**；壳加 `variant="panel"` + `#head` 槽，宿主已迁，探针 30/30（详见 §5 同日行） |
| A3 | PostComposer 剩余 overlay 迁移（按 A1 结论） | ✅ 2026-11-28：位置面板已迁 BohModal（探针 20/20，详见 §5 同日行）；图片预览按 A1 结论**不迁**，归 C1。本批收口 = PostComposer 域全部完成 |
| A4 | Profile / DataManagement 手写 Modal 迁移 | ✅ 2026-11-28 Profile 域三件已迁（探针 13 绿 1 SKIP，见 §5 同日行）；**划掉 6 件有主**（热力图/充值 QR 刻意实色、CommonAlert 自带材质系统、AvatarCrop canvas 专用、ApiKeyConsole 归 048 域壳、Messages 抽屉是双态页面面板）——DataManagement 域按普查结论**不再迁**，本批收口 |
| A5 | PostDetailModal 迁 BohModal + `useBohMorphSurface` | ✅ 2026-11-28（探针选择器同步改 3 文件；probe-pd-modal 与基线同红集，A6/K1/K4 记为 11-27 改版探针债待清账，见 §5 同日行） |
| A7 | 【插队批 · 用户指令 2026-11-28，非换血家族】「上次看到这里」彻底退场 | ✅ 2026-11-28 执行完毕（见 §5 同日行）；无表结构变更 |
| A6 | 收官门禁：新增「手写弹层计数」棘轮 | ✅ 2026-11-28 `check:overlay-ratchet` 落地（35 处/26 文件基线，gates-self-test 实证会红并抓掉一版 git 清单假绿；接进 verify:serial + build:ci + 棘轮总账）；阶段 2 全量视觉回归全绿（见 §5 同日行）。**阶段 2 正式收官** |

### P-B · 阶段 3 内容基元（约 2–3 天）

| 批 | 内容 | 状态 |
| --- | --- | --- |
| B1 | BohSpinner + SkeletonLine/Block | ✅ 2026-11-28 组件三件 + 棘轮（76/57 基线）+ PostComposer×4 + ProfileHomeSkeleton 归并；**普查修正：AiChatSkeleton 非孤儿**（loadingComponent），归并留 B1b；骨架实拍留 B1b 补（见 §5 同日行） |
| B2 | BohNavHeader | ✅ 2026-11-28 B2a 组件 + B2b UCPH 薄壳（15 宿主零改动自动迁移）+ B2c 九个裸 ArrowLeft 划掉有主；返程职责定案=页面级机制（见 §5 同日行） |
| B3 | `useInfiniteScroll(target, onLoadMore)` | ✅ 2026-11-28 六处真哨兵收编（Newsroom/CommunityTab/Messages×2/HomeFooter/ForumVirtualFeed），5 处 reveal/窗口观察划掉有主；VP1/VP2 探针债记账（见 §5 同日行） |

### P-C · 阶段 4 形态件（约 3–5 天）

| 批 | 内容 | 状态 |
| --- | --- | --- |
| C4 | Tag/Badge + 筛选 Chips（五类语义胶囊 + accent 选中态） | ⬜ |
| C3 | GroupedSettingList | ✅ 2026-11-28 C3a 组件 + C3b 六宿主迁完收官（NotificationSettings/AdminTabList/SharedMemoryManagement 划掉有主，见 §5 同日行）；实拍留 C 家族收官补 |
| C2 | Field 族 | 🔄 2026-11-28 C2a `BohField` 组件已落（boh-ui-kit 98，见 §5 同日行）；C2b 五族宿主分批迁待做；Switch=SettingToggle 升位 ui/ 顺手做 |
| 2026-11-28 | 阶段 4 · C2b-1 SettingToggle 升位 `components/ui/`（Switch 档） | `git mv` + 3 引用方（ProfileSettingsPanel/NotificationSettings/GroupedSettingList 注释）路径更新；a11y（role=switch + click.stop 双触发坑注释）随文件走。boh-ui-kit + composable-adoption 100 单测全绿 |
| 2026-11-28 | 阶段 4 · C2b-2 设置搜索框 → BohField（#icon/#action 槽首个组合宿主） | ProfileSettingsPanel 的 gs-search-input 换 BohField；**自抓组合错误**：首版只换了 `<input>`，图标与清除钮掉到字段外（BohField 自带 wrap）——正解是 `#icon` 槽放放大镜、`#action` 槽放清除钮（v-if 保留）。checkout 字段族**刻意未迁**：v-model.trim + 粘贴 ref + 支付关键流探针 32 条，需给壳补 `defineExpose({ inputRef })` 后单独一批。boh-ui-kit 98 全绿；verify:fast 绿 |
| 2026-11-28 | 阶段 4 · C5 **改判划掉**（普查前提溶解） | 11-23 普查说「编排 5+ 处重复（Join 380 行手搓）」——重查实证已溶解：① 原语单源（`image-compression.js` 压缩计划+执行、`cloudinary-client.uploadImageToCloudinary`、`avatar-storage.uploadAvatarFile`、`content-moderation`）；② Forum 的管线是**专属域 composable**（`useForumDraftImagePipelines` 664 行：draftImagePipelines Map + classify 全局互斥队列 + 云端冻结 60s 兜底 + 预载 composable——这套领域行为**不该被通用管线摊平**）；③ Join 头像流 = 30 行薄胶水；④ 各编辑器 2-5 处原语薄调用。造 `useUploadPipeline` = 给 2-3 行胶水套间接层，负价值。**教训入册**：普查前提随中间重构腐烂，动手前必须重查（AiChatSkeleton 同款）。真源清单：`src/utils/image-compression.js` / `cloudinary-client.js` / `avatar-storage.js` / `content-moderation.js` / `useForumDraftImagePipelines.js` |
| 2026-11-28 | 阶段 4 · C2b-4 CheckoutSheet 五字段迁 BohField（**支付关键流**）+ 组件补 `defineExpose({ controlRef })` | 收件人/电话（trim 走 @update 兜尾）、**粘贴域**（ref 穿组件：宿主 `pasteInputRef.value?.controlRef`；@paste 走透传；识别钮走 #action 槽）、明细 multiline（trim 同法）、城市/省份 select 留原生。**自抓两坑**：① 同键覆盖——attrs.onInput 与内部 onInput 同名，v-bind 在前显式在后 ⇒ 宿主的粘贴自动拆分**静默失效**；修法 = 剥离 attrs.onInput 由内部 handler 手动转发（守卫同步改转发契约）；② `event.target === pasteInputRef.value` 同一性判断因组件 ref 永假——改比 `controlRef`。**门禁**：probe-shop-checkout 全绿（粘贴拆分/聚焦链路/暗色全量回归）+ boh-ui-kit/shop-checkout-sheet 单测 24 全绿 + verify:fast 绿。**⛔ 提交纪律事故（当场修复）**：重试提交时误用 `git add -u`，把并行 lite 会话的 12 个在途文件扫进了提交——`reset --soft` + `restore --staged` 拆出重提，本 commit 只含 4 个自有文件。**铁律：并行会话期间只 `git add <明确列出的文件>`，永远不用 `add -u` / `add .`** |
| 2026-11-28 | 阶段 5 · D1-i `BohButton` 品牌覆盖口子 + href 锚点档（**用户拍板材料已出，按推荐 C 路线的零视觉部分先行**） | ① primary 色四变量覆盖口子（`--boh-btn-primary-bg/-ink/-shadow/-hover`）：品牌门面域设变量保自家色，不设 = 走 accent；② `href` prop → 渲染 `<a>`（下载/登录锚点；hash 路由下与 router-link 等价；loading 在锚点上只走 aria）。对比材料 = `docs/demos/boh-d1-primary-comparison.html`（三域现状 vs accent 逐字复刻 + 色板）。**D1 拍板材料关键事实**：三域 primary 是刻意品牌色——管理台 `#4285f4`/暗 `#fc2c50`（红！）、BOHApp `#79a947` 绿、Join `#0a0a0a` 纸墨黑 |
| 2026-11-28 | 阶段 5 · D1-ii BOHApp + Join 迁 BohButton（品牌色原样保留，**视觉零变化实拍验证**） | BOHApp 两处下载锚点 → BohButton href 档 + 品牌绿覆盖变量（实拍 bg=rgb(121,169,71)=#79a947 逐值保留）；Join 四处（submit×2 / 去登录 router-link×2→href="#/login" / passkey 按钮）→ BohButton + 纸墨覆盖变量（hover 用 color-mix 86% 墨等价旧 opacity .86；shadow=transparent 等价旧无阴影）+ `join-flex-primary` 接替旧 flex:1。**迁移期自抓两错**：① ghost 锚点的闭合 `</a>` 被上一批正则误伤成 `</BohButton>`（Invalid end tag 编译错 → 实拍抓回）；② attrs 同键覆盖坑在 BohField 已修过的同源问题在 BohButton 的 href 档不复现（无内部 click 冲突）。**待用户拍板**：DataManagement（亮 #4285f4 微调 / **暗 #fc2c50 红→蓝重变化**）——对比页已备，migration 挂起等签字 |
| 2026-11-28 | 阶段 5 · D1-iii DataManagement 11 处迁 BohButton（**用户签字「可以」，accent 化含暗色红→蓝**） | DataAdmin 7 处（含空态动态 tone 行 → 条件 `variant`）+ DetailActionBar 2 + SubscriptionEditModal 1 + EditDrawer 1；域 CSS 三份 `.btn-primary` 定义退役（panel-buttons / console 主块 + is-plain-object-list 死覆盖）。**双主题实拍**：亮 `rgb(0,113,227)`=#0071e3 ✓ 暗 `rgb(10,114,218)`=#0a72da ✓（**红→蓝签字兑现**）。**判红纪律**：probe-admin-dialogs 2-3 条红（F4 焦点归还 / D1 直达落点）→ stash 基线同红（11-25 设置页化探针债），红集差集=∅；probe-admin-sidebar-settings-style 57/0 全绿。**教训**：多文件迁移脚本中途 assert 失败 = 全部未写（all-or-nothing 救了一次），但后续批的「已完成」打印要核对真实落盘状态。verify:fast 绿 |
| 2026-11-28 | 阶段 4 · C2b-3 AddressManager 四字段 → BohField（am-field 族首族） | 收件人/电话/省市区 + 详细地址（multiline）走 BohField；select 保留原生（下拉档归 C2b 后续）；`am-field-full` 类透传保住网格跨列。**D1 普查修正**：AddressManager 用的是自家 `am-btn-primary` 族，61 处 `.btn-primary` 分布在 DataManagement/BOHApp 等各有自家定义的域——**每域 btn-primary 视觉不同**，迁 BohButton 前必须逐域视觉对账 + 双主题截图，这正是 D 排最后的理由。am-field 余下 13 处（多为 modal 表单沿用）随 C2b 后续小批。boh-ui-kit 98 全绿；verify:fast 绿 |
| C5 | `useUploadPipeline` | ⛔ **2026-11-28 改判划掉（前提溶解，见 §5 同日行）**：原语早已单源（image-compression.js / cloudinary-client / avatar-storage / content-moderation），Forum 有专属域管线（useForumDraftImagePipelines 664 行：审核互斥队列+云端冻结兜底），Join 头像流是 30 行薄胶水（avatar-storage API），编辑器各 2-5 处原语薄调用——**造通用管线 = 给 2-3 行胶水套一层间接，负价值**。与 AiChatSkeleton 同款教训：普查前提会随中间重构腐烂，动手前必须重查 |
| C1 | ImageLightbox 合并 | ✅ 2026-11-28 收官（C1a 升位 + C1b 双宿主合一 + C1c 判定 + **专项排查收口**）：
   **专项「重开时入场 morph 偶发未播」实锤两坑**（probe-forum-image-viewer 27/27×2 连续全绿）：
   ① **采样器读错元素**——C 组 scale 读的是 stage 的 transform，而 flip 形变作用在 img 上 ⇒
   morph 明明在飞（活体诊断：WAAPI 320ms 3 关键帧 scale 0.88）采样器恒见 scale=1，
   C1/C6/C9 三周假红（11-04 起就没绿过）；修 = 采样器改读 img（scale）/root（opacity）；
   ② **B5 竞态**——Esc 后 ~200ms 离场过渡里 count 翻面（同一断言两次调用得 1 和 0）；
   修 = 等 detached 再断言。行为实现两处没改——**一直是探针的错，不是产品的**；**1600 行双分叉已消**（BohImageLightbox 唯一灯箱）；C1c = composer 预览**划掉有主**——它是「发布前本地 blob 预览 + 编辑入口」，与灯箱（已发布图浏览）语义不同源且零复制（40 行自洽 + composer.css 域内），塞进 BohImageLightbox 需要 action 槽 + 遮罩档 + chrome 豁口三件套，负价值（详见 §5 C1b/C1a 行） |：两份 877/709 行已实质分叉（PostDetail 版多 zoom/wheel/keydown，Forum 版多多图下标）——「几乎同源」前提过时，合并=做超集新组件，是阶段 4 最重单件 ⇒ **C 内按体量升序执行 C4→C3→C2→C5→C1**，C1 收官单独满血做 |
| 2026-11-28 | 阶段 4 · C1a Forum 灯箱升位 `ui/BohImageLightbox`（82% 相似度 rename） | 类名 `forum-image-viewer-*` → `boh-lightbox-*`、常量前缀简化、`postTitle` prop（alt 文案接通）、死 `goToImage` 顺手清；ForumMain 换引用（API 不变）；三份探针锚点同步。**判红纪律实战**：C 组 3-4 条红（入场 scale=1 / 时长 0ms）→ stash 基线**同红**（11-04 硬切审计 P1-3 把入场改成纯 opacity 淡入，探针的 scale 期望三周前就过时）+ 活体诊断实锤组件 morph 本身正常（data URI 下 320ms WAAPI 3 关键帧 scale 0.879 在飞）；C 组的「重开时 morph 偶发未播」记专项（间歇、基线同红）。红集差集=∅ |
| 2026-11-28 | 阶段 4 · C1b PostDetail 宿主迁 BohImageLightbox + 旧 ImageViewer 删除 | 宿主索引是外部管理 → 映射为 `initial-index` + `@update:current-index` 回同步；morph 起点 = `origin-key="detail-image"`（前缀匹配吃住宿主的 `captureOrigin('detail-image:<key>')`）；键盘方向键由组件内联接管（宿主的 handleDetailKeydown 本就让位）。`ImageViewer.vue` 删除；probe-post-detail-verify 锚点同步（10/10 全绿）；**probe-forum-motion 34/40 vs 基线 20/40（严格更优）**；boh-ui-kit + morph-guard 单测 111 全绿；verify:fast 绿。composer 预览收编留 C1c |
| 2026-11-28 | 阶段 4 · C1c composer 预览**划掉有主**（C1 收官） | A1 曾判「第三份同源灯箱归 C1 收编」——细看后不成立：composer 预览（发布前本地 blob + 编辑入口 + meta 胶囊）与灯箱（已发布图浏览 + 缩放/翻页）**语义不同源、实现零复制**；真正的双份分叉（Forum/PostDetail 两份 1600 行）已在 C1a/b 合并消除。把它塞进 BohImageLightbox = action 槽 + 遮罩档（0.78 深 vs 0.88）+ 关 chrome 定制三豁口换 40 行自洽代码——负价值。C1 完整收官：双宿主合一 + 一项有主划掉 |

| C5 | `useUploadPipeline`（选图→压缩→裁剪→审核→上传→回填；Join/Forum/NewsEditor/ShopEditor 编排接入） | ⬜ |

### P-D · 阶段 5 按钮与主色（最后，影响面最大；约 2–3 天）

| 批 | 内容 | 状态 |
| --- | --- | --- |
| D1 | BohButton 迁移 | 🔄 2026-11-28 D1-i 口子 + D1-ii BOHApp/Join 迁完（品牌色零变化实拍验证）；**DataManagement 等用户看对比页拍板**（暗色红→蓝重变化）；hex→token 91 文件待批 |
| D2 | BohCard 渐进迁移（允许长期共存，只锁新页面必须用）；lint 警告棘轮随批只降不升 | ⬜ |
| D3 | 收官：阶段 5 全量视觉回归 + home-cat / anniversary-mc 双主题对比度探针各跑一遍 + §6 全表 ✅ + `check:ratchets` 总账无上升 | ⬜ |
