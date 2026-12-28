# PROBES.md — 浏览器探针索引

`scripts/probes/` 是 Playwright 探针的自留地：本地起 dev 服务，用真实 Chrome 跑一遍目标 UI，
把「肉眼可见但不进构建产物」的回归钉住。它们不参与 CI，靠人和 AI 在改动前后主动跑。

用法：`node scripts/probes/<文件名>`。本机 Playwright 必须是 `channel: 'chrome'` + `--no-proxy-server`，详见 AGENTS.md 第 4 节。

> 本表由文件头注释自动提取后人工归类，脚本描述可能不准 —— **跑之前先看一眼文件头**。

## 速查（改了什么 → 跑哪个）

| 改动范围 | 探针 | 断言数 |
| --- | --- | --- |
| 首页布局 / 左栏 / 底栏 | `probe-home-forum-rail.mjs` | 21 |
| 横屏左栏胶囊落位 | `probe-rail-landing.mjs` | 30 |
| **横屏左栏「更多」浮层**（60px 胶囊下菜单向右越出仍完整可见、不被内容层遮挡；含反证自检） | `probe-rail-more-menu.mjs` | 16 |
| 首页定时遮罩 / 渐隐落定 | `probe-home-gate-overlay.mjs` | 33 |
| 论坛搜索 | `probe-forum-search.mjs` | 45 |
| **搜索/首页/消息中心 → 帖子详情 → 返回来源页**（搜索保留 q；首页回 `/?view=latest`；消息中心回 `/user-space?tab=messages`；成员卡带 `from=search&q`；横屏弹窗回归） | `probe-search-detail-return.mjs` | 28 |
| **论坛「最新」顶部卡位**（签到卡 + 年度特刊运营卡；双宿主、仅最新、关闭持久化、签到后消失、极简高度；2026-12-25 起内置确定性 route mock（签到状态/运营位/年度特刊 hero/基准帖），preview 产物下 20/20 稳定通过） | `probe-forum-top-cards.mjs` | 20 |
| **论坛/详情「从哪来、回哪去」空间连续性**（图片查看器从缩略图 rect 起、关闭缩回同一张；详情正文卡从列表卡片 rect 形变入场；返程克隆层末帧落回入口卡片矩形；落定后 `transform: none`；reduce 下形变全跳过） | `probe-forum-motion.mjs` | 22 |
| **帖子列表大图浏览**（翻页左箭头不被 stage/图片盖住；点空白关闭、点图片不关闭、拖拽不误关；开合动效逐帧采样 + reduce 口径） | `probe-forum-image-viewer.mjs` | 27 |
| **帖子详情弹窗 chunk 加载失败兜底**（部署窗口期旧入口 import 旧 chunk 404：错误态出现、不再无声空白、DEV 不强刷、正常路径内容完整渲染） | `probe-pd-modal-chunk-fail.mjs` | 12 |
| 评论/回复输入框「多字扩展」（竖屏不随内容长高；2026-12-16 场景 C 改锁消息中心详情常驻回复框） | `probe-reply-autogrow.mjs` | 19 |
| **关键态视觉/布局 smoke**（桌面论坛页壳/导航/左栏几何与横向溢出 + 竖屏发帖遮罩空态/填充/暗色；暗色走 `boh-theme=dark` + reload 的真实路径，要求遮罩深色实底、「发布」按钮可读；截图留档 `debug-screenshots/visual-key-states/`，只读不点发布） | `probe-visual-key-states.mjs` | 28 |
| **移动端发帖选图反馈口径**（选图→发布保持安静、4s 卡顿观察器一次性提示、blob 首帧 / 无 lazy、徽章仅 failed；入口在首页 `/#/`，`/#/forum` 已被 IA 改版重定向） | `probe-composer-image-stall.mjs` | 6 |
| **Cloud+ 图库竖屏顶栏 + 设置页玻璃**（工具行不折字/不溢出、页头不吸顶、底栏玻璃、卡片玻璃材质） | `probe-cloud-portrait.mjs` | 27 |
| **自定义主题全站 token**（home-cat / anniversary-mc × 首页/论坛/资讯/商城：body 底、`--boh-page-bg`、`--liquid-bg`、玻璃面 computed、零 pageerror） | `probe-theme-adaptation.mjs`（`npm run probe:theme-adaptation`） | 54 |
| **Cloud+ 相册形态**（iOS 图库式密铺：去月份分组、多图铺开、捏合切列、宽屏铺满） | `probe-cloud-album.mjs` | 22 |
| **Cloud+ 动效**（格子放大/缩小、详情从点中的格子放大展开并缩回、三档切换过渡、切列落定回弹） | `probe-cloud-motion.mjs` | 16 |
| **Cloud+ 发布面板**（常驻按钮 ≤4、发布按钮恒在视口内、遮罩半透明、玻璃材质、情绪抽屉、多字扩展、草稿保护、Esc、暗色、上传链路对齐全站、失败原因上屏、开合过渡动画） | `probe-cloud-composer.mjs` | 65 |
| ~~**BOH AI 整页横屏左栏**~~（053 退休：V1 左栏暂无等价探针覆盖（待补）） | ~~`probe-aichat-landscape-rail.mjs`~~ → 无 | 14 |
| ~~**BOH AI 输入区 + 设置面板**~~（053 退休：V1 已换 V2；暂无等价探针覆盖（待补）） | ~~`probe-bolek-composer.mjs`~~ → 无 | 32 |
| ~~**BOH AI 斜杠命令执行语义**~~（053 退休；等价覆盖见 `probe-aichat-v2.mjs` 5A–5E） | ~~`probe-bolek-slash-commands.mjs`~~ → `probe-aichat-v2.mjs` | 7 |
| 活动页封面图 / 活动页报名区与月份轨道 | `probe-activities-images.mjs` / `probe-campaign-ui.mjs` | 7 / 35 |
| 方块积分卡自定义卡面裂图 | `probe-points-card-image.mjs` | 7 |
| 订阅权益 / 配额（四卡扇形、竖屏同效、页面只剩卡片+问答、内嵌资产页宿主的 React 岛） | `probe-subscription-benefits.mjs` | 35 |
| **BOH AI 整页 V2 React 岛（`/ai-chat` 原地换 V2）**：加载/品牌 0 error、导航球 `immersiveNav`、无智能搜索/语音、模型选择器自适应 ≤172、斜杠 12 条 + `/work` `/chat` `/web` `tool_choice`、工具循环 site_search 5 形态卡 + memory_search、web_search 工具步骤 + 来源条（标题/URL）+ 来源面板、Work 产物 + 移动端工作台、multimodal 上传门控、额度 50% + guest 登录引导、暗色 remount、KeepAlive 慢流不断 + 同 DOM 实例、全局 AI 岛 + 论坛内联卡交接（全部 mock 网络） | `node scripts/probes/probe-aichat-v2.mjs` | 60 断言 |
| **商城商品详情的滚动归属**（详情打开期间背后列表必须一动不动；竖屏详情内容区自己能滚；关闭后页面恢复可滚；上锁不引起横向位移；**遍历实际分区**逐个确认没有误上锁 + 钉住「订单已不是分区 tab」） | `probe-shop-detail-scroll.mjs` | 15 |
| **BohModal 试点宿主**（HeroConsole「从抽奖活动选择」：层级=2147482600 / 520 宽 / flush / 搜索过滤 / 滚锁在 html / Esc 关闭释放 / 竖屏退化成贴底 Sheet + grab 条 / 暗色浅字） | `probe-hero-lottery-picker.mjs` | 19 |
| **商城规格面板**（BohModal 第二家族：560 宽 / #head 保住 kicker+关闭钮 / 既有规格回填 / 新增一行 / 重复值校验上屏且不关面板 / 取消释放滚锁 / 竖屏 Sheet / 暗色输入可读；入口 `/admin/shop-editor` → 卡片「规格 N」） | `probe-shop-specs-sheet.mjs` | 20 |
| **商城商品设置面板**（BohModal 第三家族：600 宽 / 积分价·库存·支付方式回填 / 切支付方式后积分价被换出 / 0 价校验上屏且不关面板 / 取消释放滚锁 / 竖屏 Sheet / 暗色输入可读；入口 `/admin/shop-editor` → 卡片定价入口） | `probe-shop-product-edit-sheet.mjs` | 20 |
| **商城订单管理**（BohModal 第四家族 + **首个 `portraitPage` 宿主**：层级 / 720 宽 / **竖屏整页铺满·零圆角·无 grab 条** / 横屏回圆角居中 / 筛选条纵向堆叠且可见 / 状态-动作严格对应 / Esc 与滚锁交给壳 / 暗色卡片比页面亮；入口 `/shop` → 头像 →「礼物管理」） | `probe-shop-admin-orders.mjs` | 32 |
| **商城结算 + 支付成功页**（A–E 结算：竖屏整页 / 无自带遮罩 / 横屏居中且**高度用上 `maxHeight` 口子**（E4/E5，2026-11-24 迁壳补）/ 提交态与话术；F–G 支付成功（BohModal 第五家族）：**卡片钉住、只滚文字**（2026-11-10 报障判据）/ 关闭钮在 `#head` 槽内 / 424 宽贴底 Sheet / 横屏居中回圆角 / 标题不吃壳 body 中灰 / 点遮罩不关闭 / 暗色） | `probe-shop-checkout.mjs` | 44 |
| **商城礼物详情 / 订单详情**（BohModal 第六家族、Shop「B 类 5 份」收官：竖屏整页 + 横屏 560 居中 / **头部撑满且标题居中**（截图才发现的那条）/ 三段进度时间线 / 收货信息读下单快照 / 现金待收 / 两段式取消 / 滚动只归壳 body / Esc 释放滚锁 / 暗色**抬起件亮、凹陷件暗**；入口 `/shop` →「我的礼物」→ 点订单卡） | `probe-shop-order-detail.mjs` | 36 |
| **浮层形变进出场**（plans/047 第一步：壳的第五个口子 `morph` + `useBohMorphSurface`。**形变真的在播**（`getAnimations` 读到 clipPath）/ 起点是来源卡片矩形 / 退场 clipPath 与 opacity **两条并行** / 透明度末帧显式 `offset:1` 不反弹 / 两条都 `fill:forwards` / 节点存活到播完（不是硬切）/ reduced-motion 降级 / morph 模式 dialog 无底无边框无圆角、不渲染空 header、遮罩仍模糊；入口 `/shop` 点商品卡） | `probe-boh-morph-surface.mjs` | 15 |
| **商城大屏布局**（超大屏内容限宽 1480 居中（真源 `--page-content-max`）+ 商品/抽奖 auto-fill 自适应增列（2560→5 列 ~283px）+ 订单/袋/地址 760 面板居中；1440 档回归旧三列口径、竖屏 2 列不动；含反证） | `probe-large-screen-layout.mjs` | 17 |
| **抽奖独立详情页 `/lottery/:id`**（2026-11-24 清弹层死代码后**首次有守卫**：空态不假装存在 / 不锁页面滚动 / 遮罩已删 / 竖屏铺满且由 surface 自己滚（封面随滚动离开）/ 封面区不塌 / 关闭键竖屏左上·横屏右上且不被遮挡 / 横屏 1120 有上限 + 圆角 + 四周有底色 + 操作区不被裁 / 暗色深底浅字 / 关闭回 `/shop?tab=lottery`；注入样本数据，不依赖后端） | `probe-lottery-detail-page.mjs` | 25 |
| 竖屏导航菜单的接缝与内部几何（一级/二级/三级 + 窄横屏档） | `probe-nav-mobile-menu.mjs` | 48 |
| **数据管理面板「按功能名找入口」**（侧栏搜「补发」→ 积分发放 / 订阅发放；独立控制台页也能搜到；↵ 直接打开；⌘K 与侧栏共用同一份索引；同一个模块不在「功能」「模块」两组重复出现）。功能清单唯一真源 `src/views/DataManagement/config/function-index.js`（别名表也在里面），纯逻辑由 `tests/unit/admin-function-index.test.js` 覆盖 | `probe-admin-function-search.mjs` | 16 |
| **极简骨架第一个真模块**（`/admin/users-minimal`：第一行数据 ≤160px、首屏可交互 ≤40、6 列；竖屏行高 ≥56、三列折进第二行、编辑改底部抽屉；横屏编辑从右侧进；空用户名禁用保存；未接模块带「旧」角标且落回旧面板）。阈值是上限，骨架稳定后应继续收紧 | `probe-admin-users-minimal.mjs` | 15 |
| 头像框发放 | `probe-avatar-frame-grant.mjs` | 23 |
| 头像框控制台 | `probe-avatar-frame-console.mjs` | 44 |
| **生日会页 3D 舞台 + 生日英雄卡**（stage `perspective:1200px` 真生效 / 指针改写 `--stage-ry` 且卡片 transform 跟随 / 滚动写 section `--stage-depth` / 蜡烛 Canvas 彩蛋 / reduced-motion 全归零且不建 canvas / 竖屏单列且无倾斜 / 海报仍能出图，html2canvas 的 oklch 兜底在 `onclone`） | `probe-birthday-stage.mjs` | 12 |
| 加载性能基线（线上冷首访 CWV / 资源账本 / DB RTT；只读打线上，**不进 verify**） | `probe-perf-baseline.mjs` | 4 |
| AI 积分计费配置与对账（线上只读；配置真值 / 14 日用量分布 / ai_usage 流水对账；**不进 verify**） | `probe-ai-billing-config.mjs`（`npm run ai:config`，支持 `--json`） | 视配置 |
| vite 依赖预构建 | `probe-vite-dep-scan.mjs` | 6 |
| ~~AI 面板~~（053 退休：V1 已换 V2；暂无等价探针覆盖（待补），V2 见 `probe-aichat-v2.mjs`） | ~~`probe-ai-panels.mjs`~~ | — |
| ~~**博莱克令牌作用域**~~（053 退休：V1 已换 V2；暂无等价探针覆盖（待补）） | ~~`probe-bolek-token-scope.mjs`~~（原 `npm run probe:bolek-token-scope`） | 10 |
| 路由切换 | `probe-route-switch.mjs` | — |

## 分组清单

### CI 常驻 / 高价值守卫（16）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| ~~`probe-ai-panels.mjs`~~ | ~~`npm run probe:ai-panels`~~ | 053 退休：V1 `/ai-chat` 已换 V2；暂无等价探针覆盖（待补），V2 见 `probe-aichat-v2.mjs` |
| ~~`probe-bolek-composer.mjs`~~ | — | 053 退休：原 V1 输入区（composer）探针；暂无等价探针覆盖（待补） |
| `probe-avatar-frame-console-demo.mjs` | — | 探针：头像框控制台方案 demo（avatar-frame-console-demo.html） |
| `probe-avatar-frame-console.mjs` | — | 探针：头像框控制台（管理端）/admin/avatar-console + 用户侧积分解锁 |
| `probe-avatar-frame-grant.mjs` | — | 探针：头像框「按人发放」 |
| `probe-birthday-stage.mjs` | — | 探针：/birthday 3D 舞台（12 断言）—— perspective / 指针倾斜 / 滚动景深 / 蜡烛 Canvas / reduced-motion 归零 / 竖屏单列 / html2canvas 海报兜底。mock `profiles` 与 `birthday_wishes`，生日取北京时间今天 |
| `probe-datamanagement-errors.mjs` | `npm run probe:dm-errors` | 数据管理面板「一键查错」运行时探针 做法：伪造 admin 登录 → 遍历侧栏每个模块 + 每个页签 → 采集 |
| `probe-datamanagement-smoke.mjs` | — | 直接请求数据管理页模块，让 vite 现场编译，验证修复后的文件无编译错误 |
| `probe-datamanagement-validator.mjs` | — | 数据管理面板校验器回归测试：复现"新闻模板保存报 Cannot read properties of undefined (reading 'includes')" |
| `probe-forum-search.mjs` | — | 探针：论坛搜索体验增强（清除按钮 / ⌘K 聚焦 / 最近搜索 / 结果计数 / 无结果引导 / 2026-11-22 问博莱克内联回答卡片——不弹岛、卡片位置、原句回显、SSE 流式、换词收卡、点卡片跳 /ai-chat 交接 / 结果卡配图缩略图 + LQIP 模糊占位先出后淡入），网络全程 mock（AI 链路 = SSE fetch 包装逐块重放；旧的 `probe-bolek-keepalive-stream` 已退休） |
| `probe-forum-motion.mjs` | — | 探针：空间连续性（plans/035）—— 来源 rect 对齐 / 落点回归 / 落定 transform 归零 / 克隆层无残留 / reduce 降级 |
| `probe-home-forum-rail.mjs` | — | 探针：首页（论坛层）横屏左栏 —— 修复「换个入口进论坛，左右栏结构就没了」 |
| `probe-home-gate-overlay.mjs` | — | 探针：首页普通遮罩完整显示 2 秒 → 纯 opacity 渐隐；右下角跳过立即退场 |
| `probe-rail-landing.mjs` | — | 探针：横屏左栏「竖排胶囊条」验收（60×352 / 垂直居中 / 5 席 + 更多 / 纯图标 / 暗色淡染 / 1024×600 与竖屏零副作用） |
| `probe-route-switch.mjs` | `npm run probe:route-switch` | probe-route-switch.mjs — 路由级切换巡检（逐路由，不抽样） |
| `probe-subscription-benefits.mjs` | — | 探针：订阅页（/user-space/subscriptions）· 四卡扇形翻页回归。**2026-12-02 改版**：四档常显（Standard/Pro/Max/Ultra，扇形舞台 `fanPlans`）、页面只留卡片+问答（hero/权益总览/对比表/收尾 CTA 下线，B 组改为「已删区块不存在」）、竖屏与横屏同一套翻页（仅 reduced-motion 或视口 <560px 退化单列）、钉住几何冻结成像素 + `overflow-anchor:none` （H1–H3：来回滚动/模拟地址栏不抖）。**反证**：paintFan 的 f 恒 0 → F1/E4 红；恢复 900px 静态降级 → E1 红；去掉 inline height → H1 红；恢复任一已删区块 → B1 红。**H1–H5（2026-12-11）**：资产页展开方案后走同一座 React 岛（`.sub-fan-pin`、四卡、玻璃 CTA、无横向溢出）。**F1b（2026-12-20）**：翻页吸附到整数张（停在 1.2×vh 的 Pro/Max 之间时主卡落回 Max 居中；paintFan 去掉 `Math.round` 恢复连续映射 → 必红）；A2 权益文案同步 2026-12-16 口径（联网搜索并入 Bolek 调用额度句）。**W1/W2（2026-12-20）**：档位水印 —— 圆点已删、free 无水印、pro→max→ultra 右上角出血水印逐档变大；卡面去色（Pro 蓝框/推荐档类已移除、Pro 墨色实心、Max 淡金渐变、Ultra 淡彩渐变 opacity≤0.3）。共 35 条 |
| `probe-vite-dep-scan.mjs` | — | 探针：dev server 依赖预构建不炸（node 内置模块 / node-fetch 那条链） |

### 暗色模式 / 主题 / 毛玻璃（15）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-assets-glass.mjs` | — | 资产页液态玻璃化最终验证 |
| `probe-composer-dark.mjs` | — | （无头部说明） |
| `probe-dark-admin-theme.mjs` | — | 探针：DataManagement 暗色主题归因（P0 验收） 修的两个确定性 bug： |
| `probe-dark-audit.mjs` | — | 暗色模式全站审查探针 v2（保真版） |
| `probe-dark-counter-blindspot.mjs` | — | 量化 dark-token-counter 的计数盲区（它现在是门禁，口径必须站得住）。 |
| `probe-dark-gate-demo.mjs` | — | 探针：暗色裸色门禁评审 demo（dark-gate-demo.html） 用 file:// 直开，不需要 dev server。 |
| `probe-dark-note-verify.mjs` | — | A1 验收探针：暗色下底栏 .nav-label 的文字色（区分激活/非激活）。 修正前序探针缺陷：原写法只取 querySelectorAll[0]，而 UserSpace 首个 nav-label |
| `probe-dark-themes-shots.mjs` | — | A2 截图对比探针：暗色下覆盖 7 个暗色主题文件涉及的全部页面。 用同一份清单在删除前后各跑一次，逐文件比对渲染结果。 |
| `probe-dark-token-split.mjs` | — | 拆分「暗色块内字面量」的两类来源： 定义侧 --x: #hex / rgba() —— token 的家，字面量**必须**写在这里，是正确写法 |
| `probe-dark2-demo.mjs` | — | 验证 docs/dark-mode-demo.html：截图 + 控制台错误 + 抓出两侧实测对比度。 |
| `probe-glass-regression.mjs` | — | 全站玻璃视觉回归探针（plan 007 P0-0 收尾）： 1) token 计算值可解析 —— --liquid-filter* 与 --glass-filter* 含 blur()（自引用 bug 复发即空） |
| `probe-heatmap-tiers.mjs` | — | 热力图探针：动态四分位分档 + 月份/星期/中文日期标注（真实数据，需 dev server） |
| `probe-liquid-token-dark.mjs` | — | 液态玻璃 token 统一后：暗色实测（读计算值，不靠肉眼） |
| `probe-nav-dark.mjs` | — | 探针：暗色模式下导航栏 logo/链接文字颜色（vendor 无暗色规则的修复验证） |
| `probe-settings-glass.mjs` | — | 探针：设置子页液态玻璃统一验证。2026-09-30 起带 12 条断言（骨架 5 + 搜索 7，失败 exit 1）：iOS 式分组卡片骨架（容器 gap / 卡片圆角 / 组间留白 / 标题在卡片外 / 分隔线内缩越过图标）+ 设置搜索（命中、跨子页命中、空态、清除、输入框未被顶部固定导航遮挡的 elementFromPoint 命中测试） |

### 首页 / 入场闸门 / 导航栏 / 灵动岛（22）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-detail-island.mjs` | — | 探针：新闻/活动详情灵动岛 + 管理员投稿弹窗（玻璃/层级/上传入口） |
| `probe-forum-toolbar-hero.mjs` | — | 探针：论坛工具栏横屏 hero 改版（2026-09-15） |
| `probe-gate-bottomnav.mjs` | — | 首屏底栏浮现诊断：量化「位置偏移」到底偏在哪。 流程：新会话打开首页 → 滚轮触发进论坛 → 在底栏浮现动画的多个时刻采样 |
| `probe-gate-marker-reduce.mjs` | — | 验证 2026-09-24 晚修复： A. gate 标记 localStorage + 24h 窗口（同窗口跳过、清标记重播） |
| `probe-gate-scroll-lock.mjs` | — | 过渡期滚动锁 + 模糊渐显 验证探针。 断言： 1 触发进论坛后立刻猛滚（模拟长滑/惯性），滚动锁期间 scrollY 恒为 0 |
| `probe-header-audit.mjs` | — | 页头审查探针（ActivitiesList ↔ Newsroom 设计对齐 + 导航避让 + 响应式）： |
| `probe-home-revamp.mjs` | — | probe-home-revamp.mjs —— 首屏「一次性开场层 + 下滑直达方块论坛」验收探针 |
| `probe-lab-island-fixes.mjs` | — | 探针：灵动岛交互修复回归 |
| `probe-lab-quota-island.mjs` | — | 探针：Lab 页灵动岛综合管理 回归（配额/生成状态/模型/样式集/思考预算 全接入导航灵动岛） |
| `probe-login-island-retract.mjs` | — | 探针：灵动岛登录的「回收」（收起）动画必须逐帧插值，不能单帧闪掉 |
| `probe-login-island-width.mjs` | — | 登录岛宽度探针（只读，不改源码） 用途：横屏（orientation: landscape 且 min-width 769px）点击导航「登录」后， |
| `probe-nav-mini-bar.mjs` | — | 探针：竖屏导航 Mini Bar 形态（plans/009-portrait-nav-mini-bar.md） |
| `probe-nav-mobile-menu.mjs` | — | 探针：竖屏导航菜单的几何护栏（**48 断言** = 竖屏 3 个宽度档 × 14 + 窄横屏 707×354 × 6）。① 接缝：菜单上沿与岛底边齐平、展开时岛无下投影；② **菜单内部**：一级态收起态子菜单不占位（底余量落在 **[0, 24]**）、二级态面板从顶部开始、返回条在顶部、最后一项不被裁；③ **三级（分组）态**（2026-09-29 补，此前只有 `groupBackTop` 被量出来却没有任何断言、文档却宣称覆盖「一级/二级/三级」）：分组返回条真的出现、三级内容与二级**同基**（同一个容器内的偏移差 ≤1px）、最后一项不被裁；④ 窄横屏档只断接缝/投影/横向 —— 那一档走 vendor 的 `top: calc(10px + var(--global-nav-rest-height, 58px))`，与竖屏不是同一套几何（竖屏修正全在 `@media (orientation: portrait) and (max-width: 768px)` 内）。**实测记录四条**：`position: fixed` 遇 transform 祖先时包含块变化；`visibility: hidden` 不释放高度；**「父级 vs 它自己的第一个子元素」这类差值对 margin 折叠完全不敏感**（M 的第一版就是「分组返回条 vs 分组面板顶」，注入 `margin-top: 60px` 后父子一起下移、差值恒 0，断言当场失效）→ 必须换成「同一容器内、二级态 vs 三级态」的跨态对比（改后同一次注入 → 差 36px，M 红）；本探针**全程不滚动**，所以 `.scrolled` 那一类回归它抓不到 —— 由 `tests/unit/unified-nav-scrolled-guard.test.js` 在源码层锁死 |
| `probe-nav-mini-width.mjs` | — | 量 mini 胶囊的「固有内容宽」→ 反推合适的 --nav-mini-width（内容 + 两侧各 ~8px 余量） |
| `probe-nav-optical-center.mjs` | — | 探针：竖屏 mini 胶囊的「视觉居中」回归护栏 |
| `probe-notification-suggest-island-extra.mjs` | — | 探针：消息中心智能建议岛补充回归 —— 暗色主题 + 移动端视口 |
| `probe-notification-suggest-island.mjs` | — | 探针：消息中心智能建议岛回归（进入「消息 tab·收件箱」且有未读 → 导航岛自动弹「N 条未读·全部已读」） |
| `probe-pity-island.mjs` | — | 探针：社区抽奖保底进度自定义岛（PityIslandCard） |
| `probe-rail-indicator-diag.mjs` | — | （无头部说明） |
| `probe-rail-more-menu.mjs` | — | 探针：横屏左栏「更多」浮层可见性（2026-11-26 胶囊版）。菜单 172px 必须向右越出 60px 胶囊且完整可见：六档 = UserSpace 窄/宽、AI 页、首页 fixed、1024×600、**反证自检**（给胶囊注入 `overflow:hidden` ⇒ `widthLoss > 0`，防断言空转）。⚠️ 「不被祖先裁」≠「看得见」：菜单要压到内容区上，故断言同时做 `elementFromPoint` 遮挡检测 |
| `probe-share-island.mjs` | — | （无头部说明） |

### 论坛 / 帖子 / 发布器（18）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-search-detail-return.mjs` | — | 探针：多来源详情返回守卫（竖屏 390×844 搜深链/输入未回车/无 back 兜底、首页内容流 `/?view=latest`、`from=messages` 兜底、搜索结果点成员卡带 `from=search&q`；横屏 1280×900 详情弹窗 Esc 回归），网络全 mock，28 断言 |
| `probe-forum-image-viewer.mjs` | — | 探针：帖子列表大图浏览（2026-10-28）。锁三件事：① **翻页左箭头不能被 stage 盖住** —— `.forum-image-viewer` 子元素顺序是 close / toolbar / prev / stage / next / count，stage 是 `position: relative` 且铺满遮罩，同级定位元素按源序绘制 ⇒ prev 排在 stage 之前、又没带 z-index，会被 stage 里的 img 整个盖住（用户报障「翻页后左箭头消失、点不到返回」；close=2 / toolbar=1 各自有 z-index 所以只有左箭头出事）。断言用 `elementFromPoint` 抓**视觉命中**，不是抓 class；② **点空白关闭** —— 遮罩的 `@click.self` 收不到空白点击（stage 铺满遮罩），必须由 stage 自己判 target + 按下落点 + 位移阈值。⚠️ 反证已实测：撤 `z-index: 2` → A2/A4/A5 红（命中 `IMG.forum-image-viewer-img`）；撤 `@click="handleStageClick"` → B1/B4 红。默认竖屏 390×844，宽屏档用 `VIEWPORT=1440x900 node scripts/probes/probe-forum-image-viewer.mjs`（两档均 27 PASS）。C 组是**开合动效**：用 rAF 逐帧采 stage 的 `scale` / 根 `opacity` / 关闭钮 `opacity`（动效只存在几百毫秒，固定时刻读会踩空），断言「从 0.92 浮起 → 落定 1」「控件有 opacity=0 的延迟帧」「退场有中间帧 + 轻微缩回 + 结束后卸载」；D 组切 `emulateMedia({ reducedMotion: 'reduce' })`，断言 scale 恒为 1（砍位移）但仍存在中间透明度帧（保留反馈，plans/003 口径）。⚠️ 反证已实测：撤入场 `scale(0.92)` + 撤控件 `enter-from{opacity:0}` → C1/C4/C6 红，其余照常绿 |
| `probe-composer-chips.mjs` | — | composer 统一动作栏探针：横屏（UserSpace 社区 tab → 左栏「发布」→ 发布会话），验证标签 / 图片 / 智能整理 / 更多同排、标签菜单可用、第二发布出口与旧 chips 不再出现；含「内嵌编辑器已删除」反证 |
| `probe-composer-publish-dedupe.mjs` | — | 探针：发布会话出口去重（顶栏只保留取消 / 发布；横屏隐藏取消；内部动作栏保留图片 / 标签 / 智能整理 / 更多） |
| `probe-composer-motion.mjs` | — | 竖屏发布会话进出场：FAB 打开时以按钮中心放大、关闭时缩回同一点；读 100ms 中间帧的实际 `scale` / `transform-origin` / opacity，并含横屏即时切换反证 + reduced-motion 兜底 |
| `probe-composer-publish-fix.mjs` | — | 发帖修复验证探针（对应提交 a180938 引入的三个回归）： |
| `probe-desktop-composer.mjs` | — | 桌面端发帖编辑器回归：标题 textarea 化后布局无变形 |
| `probe-forum-content-tabs.mjs` | — | 探针：社区段控五档（含 资讯=news+activity）+ 竖屏不重复渲染 ForumToolbar（搜索只留页签行放大镜） |
| `probe-forum-filter.mjs` | — | 登录注入：/user-space 未登录时社区 tab 不渲染论坛（会看到「登录以查看」空态）， |
| `probe-forum-ux-fixes.mjs` | — | 探针：论坛交互感知修复（5 项）+ 竖屏导航修复 |
| `probe-forum-viewport.mjs` | — | 探针：论坛横竖屏单源判据 + 993/992 → 1024/1023 裂缝带修复 |
| `probe-lab-composer-pill.mjs` | — | 探针：输入框参数列表框回归（思考五档列表框 / 样式集 8 套列表框 / 双向同步 / 外点关闭） |
| `probe-mobile-composer.mjs` | — | 竖屏发帖器 UI 修复验证探针。⚠️ 2026-10-02 起**入口已过时**：`/#/forum` 被 IA 改版重定向到 `#/user-space?tab=posts`，需走首页 `/#/` 的 FAB（见 `probe-composer-image-stall.mjs` 的做法） |
| `probe-composer-image-stall.mjs` | — | 移动端发帖「选图反馈口径」探针（2026-10-02）。锁：A1 blob 首帧 ≤1500ms、A2 网格 img 无 `loading=lazy`（P1）、A3 3s 内底部状态行安静、A5 徽章仅 failed（产品口径：不给常驻反馈）、A4 4s 卡顿观察器一次性提示。⚠️ 反证：加回 `loading="lazy"` → A2 红；`IMAGE_STALL_HINT_DELAY_MS` 调大 → A4 红（均实测）。⚠️ mock 手法：api-key-vault 断流要**延迟 6s 再 abort**——秒败会让图过早 failed settle，A4 永不触发（踩过）。⚠️ A4 与「全部快速 settle」互斥，大图（2000² 噪声 PNG）+ 云端延迟断流是稳定性前提 |
| `probe-news-detail-route.mjs` | — | 探针：S4 新闻独立详情路由（/news/:id） |
| `probe-official-avatar.mjs` | — | （无头部说明） |
| `probe-official-card-images.mjs` | — | （无头部说明） |
| `probe-official-publish.mjs` | — | ===== Newsroom ===== |
| `probe-post-detail-fix.mjs` | — | probe-post-detail-fix.mjs — 论坛帖子详情两问题复现探针 |
| `probe-post-detail-verify.mjs` | — | probe-post-detail-verify.mjs — 修复后验证 P1: 活动/新闻帖详情显示封面图（@/assets 引用 + Cloudinary cover 两种） |
| 
### `probe-post-detail-adaptive-media.mjs`（7 项，横屏弹窗左栏自适应）

2026-10-22 用户口径：信息列固定 460px、宽图时面板真的变宽、切图实时变 + 慢速过渡。
媒体列宽 = 列高 × 图片宽高比，夹在 [380, 视口可用宽 − 460]；面板宽 = 媒体列 + 460。

⚠️ **断言设计陷阱（踩过）**：把 CSS 从 `var(--pd-info-col)` 改回 `minmax(340px, 1fr)`
做反证时，A 仍 PASS —— 面板宽恰好等于「媒体列 + 460」，`1fr` 会自动填成 460，
探针**区分不出「固定」与「自动填满」**。有效反证要写成与 JS 不一致的固定值（如 400px）。
改这条断言前先确认它能被证伪。

### `probe-post-detail-keyboard.mjs`（4 项，详情页键盘操作）

`←` / `→` 切图、`Esc` 关弹窗。三条防误伤：焦点在输入类元素时不抢方向键、
大图查看器打开时让位、带修饰键的组合不接管。
2026-10-22 反证：把箭头分支改成 `return` → A/C 当场 FAIL。

### `probe-post-detail-transition.mjs`（6 项，详情页开关过渡，2026-10-22）

用户口径「从帖子列表打开和关闭都要有灵动优雅的过渡，横竖屏都要」。两套机制不同，分别验：
A 横屏打开遮罩/面板错拍（面板 380ms > 遮罩 200ms） / B 横屏关闭离场**不缩小**（`scale(1.008)` 微胀，缩回小盒子是廉价感） / C 横屏进场有位移、离场无位移 / D 竖屏整页进场 animation 在跑 / E 竖屏离场挂 `.is-page-leaving` **且导航最终成功** / F 整页动画不叠加到弹窗态。
2026-10-22 反证：把离场守卫改成直接 `return true` → **E 当场 FAIL（5/6）**。
⚠️ 两个必读坑：① 进场/离场类由 Vue 在动画窗口内临时挂载，**超时再读会拿到 `none`（假红）**，统一在 80–150ms 窗口内读；② 本机到 Supabase 间歇性超时（实测同一查询 1449ms → 8001ms abort → 398ms 正常），详情取不到会渲染「帖子已失效」空态 ⇒ A–C 直接注入 DOM + 复用真实 scoped id，不依赖 DB。

### `probe-post-detail-portrait-dock.mjs`（5 项，竖屏底部浮条固定在视口底部，2026-10-23 / 2026-12-13 改悬浮口径）

用户报障「竖屏的操作栏应该固定在屏幕底部」。**不是没写 `position:fixed`**（那三条规则一直都在），
而是被祖先的 `transform` 破坏了包含块：进场动画当时写 `animation: … both`，`fill-mode: both` 让
transform 在动画结束后被永久保留（计算值仍是 `matrix(1,0,0,1,0,0)`）⇒ `position:fixed` 的包含块
从视口换成 `.post-detail-page` ⇒ 底栏贴到根元素底边（实测 `top:1618px`、距视口底 **−835px**）。
修法是 fill-mode 改 `backwards`（结束后不留 transform）。

判据：A 底栏 `position:fixed` / B 浮在视口底部（离底 6~14px，悬浮玻璃条口径 10px）/ C 滚动后间隙不变 / D 落定后根元素 `transform:none` / E 进场动画仍播放。
2026-12-13 用户口径「底栏统一成浮在上面的感觉」：B/C 从「贴死 0px」改成「固定 10px 间隙」，`position:fixed` 与 transform 包含块两条根因不变。
2026-10-23 反证：把 fill-mode 改回 `both` → **B/C/D 当场 FAIL（1/5）**。
⚠️ 两个必读坑：① D 必须等动画落定后读（太早读到中间帧是假红）；② E 必须"等元素出现后 rAF 连采、取第一个 opacity<1 的样本"——
固定 `waitForTimeout(110)` 后读一次会因路由异步挂载时机而读到 null（实测抖动出现过 4/5）。

### `probe-post-detail-refresh-restore.mjs`（5 项，刷新保留弹窗，2026-10-22）

F5 后不得掉回整页详情：A 横屏刷新仍是弹窗 / B 仍是同一帖 / C 竖屏整页刷新不被弹窗抢走 / D 关闭后刷新不再自动弹 / E 无 `history.state` 标记的直链不强行弹窗（分享链接保持整页）。
反证：去掉 `App.vue` 的跳过条件 → A 当场 FAIL。⚠️ 关键坑：只把 `isOpen` 置真会出现**两棵详情树**（`pageCount=2`），关掉弹窗后旧版整页详情露出 —— 必须同时让 RouterView 跳过整页组件，且该跳过标志**只在刷新还原时为真**（写成「弹窗开着就跳过」会把正常点开的详情变成「帖子已失效」空态）。

| `probe-post-detail-landscape-modal.mjs` | — | **横屏详情「一律弹窗」契约（10 项）**：直链/刷新/旋转进横屏都接管为弹窗且只有一棵详情树；图文帖左右分栏、纯文字帖单栏；直链关闭回 `/`、站内点开关闭回信息流；零 pageerror。需 `BOH_AUTH_STATE`，无登录态 SKIP（不进 CI）。 |
| `probe-post-detail-modal-xhs.mjs` | — | **横屏帖子详情弹窗读面度量器（8 项）**：面板实白 / 媒体满出血 / 媒体无自身圆角 / 动作条图标与数字同行 / 标题 22px / 正文 16px / 评论头像对齐标题 / 子回复头像 24px。2026-12-13 底栏改悬浮玻璃条、信息列 500→540、分享移入「⋯」菜单；接线守卫 `tests/unit/postdetail-float-chrome.test.js`。**默认永远 exit 0**（只打「现值-目标-达标」表），`--assert` 才判定。2026-12-13 起视口改 1180×820（横屏详情统一弹窗后，直链即弹窗；度量均为绝对值）；标题/正文由 18/15 上调为用户可读性口径 22/16。⚠️ 必读坑：`modal-layout.css` 由 `<style scoped>` 的 `@import` 引入，指向子组件类名（`CommentThread.vue` 的 `.x-comments-section` / `.comment-item-x` / `.child-reply-item`）的规则**必须写 `:deep()`**，否则 scoped 编译成 `.xxx[data-v-父]` 永不匹配、样式静默失效（第一版补丁即踩此坑，探针照样 FAIL）。只读 DOM 计算值、不截图 ⇒ 证明「度量到位」而非「看起来一样」 |
| `probe-reply-autogrow.mjs` | — | **评论/回复输入框「多字扩展」（19 断言，2026-09-30 新增 / 2026-10-01 场景 B 改回 A–D / 2026-10-19 删场景 D：伙伴印象页退场）**：竖屏 390×844，场景 A 打在用户空间内嵌论坛的卡片内联回复框（`PostCard` 的 `.reply-textarea-v2`）：A 空内容高度 = `rows` 撑出的高度且无内部滚动 / B 逐行加内容高度单调不减且未到上限时 `scrollHeight ≤ clientHeight + 1` / C 超上限后停在上限并框内滚动 / D 清空后回落 / E 父组件改写内容（同卡切嵌套回复，`replyContent` 被 `buildReplyDraft` 换成 `@user `）后必须回落。**E 是 `:value` 受控写法下唯一会命中 `watch(value)` 的真实路径**，只绑 `@input` 的实现不会收缩；前 6 张卡都没回复时记 SKIP 不记红。另有 F「键盘遮挡」仅测量上报（`plans/021` §8：先测再改）。场景 B（**2026-10-01 起已从绊线改回 A–D 断言**）：详情页底部评论输入已由单行 `input.pd-reply-input` 换成自动增高 `<textarea rows="1">`（产品口径「输入时自动扩充、输入完成自动收回」），所以它现在跑「形态 + A–D」共 5 条；`rows` 与内嵌 `.reply-textarea-x` 不渲染两条保留。⚠️ 两条口径坑：① 上限比较必须用 `offsetHeight` —— CSS `max-height` 约束 border-box，`clientHeight` 扣掉 1px 边框后会恒差 1~2px；② 该框只有 ~107px 宽，一行中文折两行，第 2 个采样点就触顶，故该场景 `minBelowCap: 1`（不变量是「存在一段无内部滚动的增长区间」，采样计数只是强度）。**反证已做**：`git checkout`/本地替换撤掉详情页接线后 B/C 红（高度恒为 42，即报障原状）；`git checkout -- src/views/Forum/components/PostCard.vue` 撤掉卡片接线后 B/C/E 红（高度恒为 85）。需先起本地 dev（默认 `http://[::1]:5173`，可用 `BASE` 覆盖） |

### 活动 / 方块墙 / 内容运营（4）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-activities-images.mjs` | — | **活动页封面图可用性（7 断言，2026-09-29 新增）**：逐张 `.activity-card__img` 断言「无 `@/` 别名残留 / `naturalWidth > 0` / 无一张仍指向 `res.cloudinary.com` / 无卡卡在未完成加载」。基线实测 **4 passed / 3 failed**（id=16 八周年、id=17 剧本杀两张裂图，`net::ERR_CONNECTION_RESET`），修复后 7/7。**用途**：`activities.image` 混存 `@/assets/...` 别名与 Cloudinary 绝对地址，只调 `getImageUrl` 会让后者裂图 —— 这条守卫就是钉住这个混合形态的。需先 `npx vite --port 5178 --strictPort`，可用 `PROBE_BASE` 覆盖 |
| `probe-activities-wall.mjs` | — | 活动&方块墙（/activities-wall）截图 + 打印。**无任何断言**，属「看起来有测试」的空壳（AGENTS.md 第 6 节已记为待补） |
| `probe-campaign-ui.mjs` | — | 活动页探针 v3（35 断言，mock + 真库双路）：报名卡/阶段徽章/报名反馈、月份轨道分组与精度角标、窄屏横滑、管理员投稿双路径（报名活动 vs 往期活动的字段差异与 payload 形状）。⚠️ 场景 B 原断言「真库 campaigns 恒为 0 行 → 空态必然命中」已于 2026-09-29 作废（真库有进行中活动），改为「主卡或空态恰好命中一种」 |
| `probe-campaign-draft-rls.py` | — | 只读校验 `activity_campaigns` 的 draft 行是否对 anon 可读（plans/008 §2.3 记的安全缺口） |

### AI / 博莱克 / 心理访谈（5）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-aichat-v2.mjs` | — | **探针：`/ai-chat` V2 整页 React 岛（60 断言，全 PASS / 0 SKIP，全部 mock 网络，不打真实模型/EF）**。`/ai-chat` 已原地换成 V2 岛（`views/AiChatV2/index.vue` + `src/islands/ai-chat/`；路由 meta `immersiveNav / keepAlive / keepAliveName: BolekChatPage`；`/ai-chat-v2` 重定向）。9 个场景：A 1440×900（加载/品牌 `Bolek` 无 `DeepSeek`/0 console error、导航球 52px ↔ 唤醒/收球、无智能搜索/语音/假开关、模型选择器 Balance 89px ↔ 长名封顶 172px + canvas 跟随、斜杠 listbox 12 条、`/work` `/chat` hash+工作台、`/web` 下一轮 `tool_choice = web_search`、site_search 5 形态卡 + 链接 `#/shop` `#/news/:id` `#/newsroom?tab=activities` `#/forum/post/:id` + 无原始转储、memory_search `[M1]` 证据、web_search 工具步骤 + **7B 来源条 `[data-boh-sources]`（「1 个网页」）** + **7C 点开来源面板含标题/URL**（`tool_end.sources` → `sources` 块 → `view.searchResults`））、B Work 产物（iframe 预览 + 下载）、C 390×844 移动端工作台抽屉不溢出、D multimodal capability 上传门控、E 额度 50%（非 150%/250%）+ guest 登录文案/点「去登录」弹主站登录框、F 暗色 remount（进→`/`→再进 body 仍有 `dark` + `data-ds-dark-theme`）、G KeepAlive 慢流（fetch 包装逐块 320ms + 接 abort）切 `/` 再回哨兵到达且**同一岛 DOM 实例**、H 全局岛 V2 ephemeral 流式回答 + 14B2 站内商品卡渲染、I `/search` 博莱克 chip 内联卡 → 点 CTA 进 `/ai-chat` 会话打开。mock：`rpc/list_public_bolek_modes`（含 `model_id`）、`api-key-vault` 按 `action` 分流（`quota-status` / `runtime-chat-stream` / `runtime-search`）、`rest/v1/{products,news,activities,rpc/list_forum_posts}`、`functions/v1/boh-ai-retrieval`；⚠️ Playwright 路由逆序匹配（catch-all 先注册）；⚠️ 不设 `serviceWorkers: 'block'`（其注入脚本会进 sandbox iframe 抛 `SecurityError` 假 pageerror）。**反证已做**：撤 `immersiveNav` → 2A/2C 红；撤 `ChatInput` capability 门控 → 10A/10C 红；撤 `keepAlive` → 13D 红（V2 流在模块 store 不随卸载中止，故 KeepAlive 判据锁「同一 DOM 节点」） |
| ~~`probe-bolek-mode-loading.mjs`~~ | — | 053 退休：原 V1 模式选择器 Loading 动画探针；暂无等价探针覆盖（待补） |
| `probe-lab-bolek-mode-chat.mjs` | — | 实测：Lab 选博莱克模型（Air）后发普通聊天 → 抓 vault runtime 请求验证 provider/mode/model 分流 |
| ~~`probe-psych-dialog-quality.mjs`~~ | — | 053 退休：原心理访谈对话质量探针（V1 页面已换 V2）；暂无等价探针覆盖（待补） |
| ~~`probe-psych-interview-wiring.mjs`~~ | — | 053 退休：原心理访谈接线探针（V1 页面已换 V2）；暂无等价探针覆盖（待补） |

> **053 退休**：V1 `/ai-chat` 整页换 V2 后，19 个老探针文件头已标 `RETIRED(053)`。其中 **3 个等价覆盖见 `probe-aichat-v2.mjs`**：`probe-bolek-quota-percent`（→ 11A–11C）、`probe-bolek-slash-commands`（→ 5A–5E）、`probe-bolek-keepalive-stream`（→ 13A–13E）。其余 **16 个暂无等价探针覆盖（待补）**：`probe-bolek-token-scope`、`probe-bolek-portrait`、`probe-bolek-autogrow`、`probe-bolek-pet`（全局 BohPetBlock 仍在）、`probe-aichat-landscape-rail`（V1 左栏）、`probe-bolek-mode-loading`、`probe-bolek-shell`、`probe-psych-interview-wiring`、`probe-bolek-settings-switches`、`probe-bolek-glass`、`probe-ai-panels`、`probe-bolek-search-status`、`probe-bolek-composer`、`probe-bolek-user-models`（BYOK）、`probe-bolek-jump-glass`、`probe-psych-dialog-quality`。**覆盖缺口（待补）**：全局小方挂件、V2 横屏左栏、BYOK、设置开关行、V1 玻璃/令牌作用域、输入框多字扩展、竖屏适配、模式加载态、推理过程块、心理访谈接线与对话质量、V1 面板可用性、消息流跳转玻璃。保留未动的共享能力探针：`probe-nav-immersive-orb`、`probe-nav-ask`、`probe-keyboard-inset`、`probe-rail-more-menu`、`probe-dark-themes-shots`、`probe-a11y`（其中仍引用 `.bolek-page` / `.boh-shell` 等 V1 选择器的断言未改写，跑之前先看文件头与现状）。

### 用户空间 / 资料 / 登录注册（20）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-account-bind-prompt.mjs` | — | probe-account-bind-prompt.mjs —— 账户绑定引导弹窗（AccountBindPrompt）的可视化探针 |
| `probe-cloud-portrait.mjs` | — | **Cloud+ 竖屏顶栏 + 设置页玻璃（27 断言，2026-10-01 新增）**：三档竖屏（390×844 / 375×667 / 320×568）走真实入口（用户空间设置 → Cloud+ → 底栏「内容」）后逐档断言 —— A 工具行 `flex-wrap: wrap`；B 搜索框 ≥150px 且内部 input ≥80px（报障原状 30px/0px，placeholder 与已输入内容全不可见）；C「筛选」「刷新」单行不折字（折行时 h≈69）；D「＋新建」不越出视口右缘（报障原状 right=518 > 390，右半边被祖先 overflow 裁掉）；E 无横向滚动；F 页头不吸顶；G 底栏液态玻璃未丢；H 零页面错误；I 设置页卡片为液态玻璃（`backdrop-filter` 真在 **且** 背景是半透明白 —— 只看 blur 会被 scoped 的实色底骗过去，改版前正是「blur 生效了但底色仍 #f5f5f7」）。⚠️ 三条取舍：① 必须走真实入口，直接 `goto('/user-space/note')` 会被路由守卫拦回首页（注入登录太晚）；② Cloud+ 整页无暗色适配，玻璃在暗色下主动退回页面实色底，故探针只测亮色档；③ 相册网格断言需 mock 带图条目（探测账号 0 条内容），未纳入本探针。**反证已做**：把 ≤640 块修复整段还原成 `flex-wrap: nowrap` + 搜索框 `flex: 1`，三档 B/C/D 全红（搜索框 30px、筛选 h=69、新建 right=518/503/448） |
| `probe-cloud-album.mjs` | — | **Cloud+ 相册「iOS 图库式密铺」（22 断言，2026-10-02 新增）**：两档视口（390×844 / 1280×900），用 `page.route` 拦 `boh_cloud_entries` 回 23 条 （20 单图 + 一条 3 图 + 一条 2 图 + 一条纯文字），**期望渲染 26 格** —— 这一个数字同时证明「多图贴摊平成 N 格」与「纯文字条目仍占 1 格纸片」。断言：去月份分组（`.album-month-heading` 必须为 0）/ 格子正方形 / 直角 0 圆角 / 无「N 图」角标 / 图片全加载 / 无横向滚动；竖屏另测固定 5 列 + 通栏贴边 + 1px 缝；横屏测自动多列（>5）；并模拟两指 TouchEvent 锁「捏合 5→4→3→4」与 localStorage 落盘。⚠️ 四条实测坑：① 必须 mock —— 探测账号 Cloud+ 是 0 条内容，空态不渲染网格；② 图片用 `data:image/svg+xml` 带序号，绕开外网与 `utils/db-image-url.js` 的云图改写；③ 探针开头要 `localStorage.removeItem('boh-cloud-album-columns')` —— 列数会落盘，不清起点会让「5 列」断言读到上一轮的 4 列而假红；④ 列数读的是 `--album-columns` 变量，不是 `grid-template-columns` 字面量（列数已由 JS 算，CSS 只消费变量）。**反证已做**：把 `albumTiles` 的 `flatMap` 换回「一条目一格」→ tiles 26→23、两档「多图贴铺开」当场变红 |
| `probe-cloud-motion.mjs` | — | **Cloud+ 动效：放大 / 缩小 / 切换（16 断言，2026-10-03 新增）**：竖屏 420×900，`page.route` 拦 `boh_cloud_entries` 回 8 条单图条目（图片用 `data:image/svg+xml`）。断言：格子有 transform 过渡 / hover 放大（`scale>1.01` + 上浮投影）/ 按压缩小（`scale<1`）/ 详情展开原点 == 点中格子中心（读 `--detail-origin-x/y` 与 `transform-origin`）/ 进场动画 `cloudDetailZoomIn` / 退场 `cloudDetailZoomOut` 且退场后节点移除 / 三档切换触发 `is-view-entering` 且动画名 `cloudViewEnter` / 捏合切列触发 `is-settling` 且动画名 `cloudAlbumSettle`。⚠️ 三条实测坑：① **瞬时类必须在动画窗口内读**（统一 120ms）——进场类由 Vue 在 `animationend` 后摘掉，600ms 才读会拿到 `animation: none` 与默认 `transform-origin`；② 按压测试的 `mouse.up` 落在格子上 = 一次真实点击 → 详情会打开，必须先关掉，否则后续点击被遮罩拦截而超时；③ 观察 `is-settling` 的 MutationObserver 必须在**切回内容档之后**重装（切 tab 会让内容档整体 `v-else` 重建，盯旧节点永远等不到）。**反证已做**：`openEntry` 读 rect 的分支改成恒 false → 两条 origin 断言当场 FAIL |
| `probe-cloud-composer.mjs` | — | **Cloud+ 发布面板（65 断言，2026-10-18 新增，同日第二轮扩到 65）**：五档视口（390×844 / 844×390 / 740×320 / 1024×768 / 1440×900）各跑 11 条 —— A 常驻按钮 ≤4（关闭/图片/心情/发布，改造前 12）；B「发布」在视口内；C 遮罩层自身不滚动（滚动只发生在 `.composer-body`）；D 面板不超出视口；E 遮罩半透明（alpha∈(0,1)，旧版是不透明白底全屏）；F 面板材质为液态玻璃（blur + 半透明底）；G 心情抽屉默认收起；H 正文多字扩展生效（或已被 CSS 上限封顶）；I 正文高度不超 CSS 上限；J 展开 9 个情绪胶囊后「发布」仍在视口内；K 零页面错误。竖屏另跑 L–P：L 有草稿点「×」先弹「放弃这次编辑？」、M 选「继续编辑」后面板与正文都在、N Esc 走同一条确认路径、O 选「放弃」面板关闭、P 暗色下面板变深且标题变浅（材质走 `--liquid-*`）。第二轮（用户报障「为啥还有图片上传失败 / 不显示原因 / 有过渡动画吗」）追加 Q–U 五条：Q 上传失败时面板渲染**文件名 + 真实原因**（`role="alert"`，把 Cloudinary 端点整个打桩回 400 带可识别文案，不依赖外网与真实配额）；R 上传走 Cloud+ 专属标记（签名网关 body 含 `"source":"cloud_plus"` + `"folder":"boh-cloud-plus"`，改造前落到 `generic` 桶、与装修台共用限流计数）；S 心情抽屉开合带过渡（读瞬时类，animationName 含 `cpTrayHeight`、duration>0.1s）；T 重试成功后缩略图出现且失败清单消失；U 整条链路无页面报错。⚠️ 四条实测坑：① 长正文用 `type` 而不是 `fill`（auto-grow 监听 input，逐字输入才覆盖组字分支）；② 判「发布按钮在视口内」必须读 `rect.bottom <= innerHeight`，`offsetTop` 是相对滚动容器的；③ 宽屏 672px 下 150 字只占 3~4 行、不到 `rows=5` 的初始高度 —— 用 ×3 会让 H 在 1024/1440 假红，必须 ×6；④ 读「失败清单消失」必须等节点真摘掉（`waitForFunction`）—— 它走 cp-status 退场动画，`waitForSelector('.upload-card')` 一满足就去读会读到 leaving 节点（本地实测踩到）。**反证已做（五条）**：A 把 `{{ failed.error }}` 改空串 → Q 当场红；B 删上传调用的 `pendingSource` → R 当场红（body 变 `"source":"generic"`）；C 把 `.cp-tray-enter-active` 的 animation 改 none → S 当场红；D 短路 `closeComposer` 的 `hasComposerDraft` → L/M/N 红；E 遮罩改 `transparent` → E 断言五档全红。**两条没做成的，如实记录**：① 只删 `folder:` 参数时 R 仍绿 —— cloudinary-client 的 `DEFAULT_FOLDER` 也是同一个目录，请求体看不出区别（能区分的是 source，所以原先那条「folder 出现即算对齐」的断言已删，别再加回来）；② 只删 `.composer-panel` 的 `max-height` 时 B/C/D/J 仍绿 —— 新布局足够紧凑，收敛实际由 `.composer-body{overflow-y:auto}` + 面板 `overflow:hidden` 承担；那四条锁的是**报障现象**（旧版 844×390 下发布按钮 y=818、overlay 可滚），不是某一条 CSS |
| ~~`probe-aichat-landscape-rail.mjs`~~ | — | 053 退休：V1 `/ai-chat` 横屏左栏探针（V1 页面已换 V2；V2 横屏左栏暂无等价探针覆盖（待补）） |
| `probe-impressions-ui.mjs` | — | 探针：我的印象面板液态玻璃重设计 |
| `probe-join-audit.mjs` | — | 探针：注册页（/#/join）样式取证 —— 竖屏桌面/横屏手机 × 六屏截图 + 计算样式与对比度实测（无断言，供评审看数） |
| `probe-join-mobile-metrics.mjs` | — | 探针：注册页四档视口的横向溢出 / 触控目标（≥44px）/ 对比度实测 |
| `probe-join-real.mjs` | — | 探针：真实注册页七屏「邮箱优先」全链路验收（136 条断言，9 场景；写操作全拦为合成响应） |
| `probe-join-wizard-demo.mjs` | — | 探针：注册页方案 demo（docs/demos/join-wizard-demo.html，离线三步向导）的行为验收 |
| `probe-lottery-join-rpc.py` | — | （无头部说明） |
| `probe-passkey-login.mjs` | `npm run probe:passkey` | probe-passkey-login.mjs — 登录页通行密钥入口 E2E 探针 |
| `probe-profile-impressions.mjs` | — | 探针：他人空间（/profile/:username）印象 tab 液态玻璃重设计 |
| `probe-profile-info-row.mjs` | — | probe-profile-info-row.mjs — 他人主页「积分卡 + 用户信息」横屏并排验证 |
| `probe-profile-rail.mjs` | — | 探针：他人空间（/profile/:username）横屏同体系分栏验收（2026-09-19） |
| `probe-reset-password-liquid.mjs` | — | 探针：重置密码页 liquid 改造验证（亮/暗两态截图） |
| `probe-user-space-ia.mjs` | — | 探针：用户空间 IA 回归（134 断言；2026-12-25 补 `user_impressions` 请求确定性 mock 与发布会话登录态回读，消除偶发 flake；2026-12-13 版：底栏五席 内容/消息/周边/图库/我 / 论坛五席 / 内容页签液态玻璃镜头（无下划线）/ 我页单一主页 / 资产独立 tab（?tab=assets + ?panel= 深链保留）/ 设置六类目录 / 横屏 60px 左栏 + 「更多」菜单（发布/资产/首页/主题/退出登录）/ 主题为设置三级页 / 暗色 / 手机横屏 / 旋转；BASE 可传 dev server 地址，默认 localhost:5173） |
| `probe-user-space-perf.mjs` | — | 探针：User Space 系统性性能审查 v2（索引切阶段 + 定时器堆栈归因） |
| `probe-userspace-pages.mjs` | `npm run probe:userspace-pages` | probe-userspace-pages.mjs — UserSpace **全页面**切换审计（逐页，不抽样） |
| `probe-userspace-switch.mjs` | `npm run probe:userspace-switch` | probe-userspace-switch.mjs — UserSpace 分区切换流畅度实测 |
| `repro-join-real.mjs` | — | 反证：注册页主探针的 8 处断言逐条改回缺陷版本，确认每条真的变红（2026-11-25 实测 8/8 成立，源码自动还原） |
| `repro-join-wizard-demo.mjs` | — | 反证：把每处修复改回缺陷版本，确认对应断言真的变红。 |

### 订阅 / 抽奖 / 积分 / 台账（7）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-campaign-draft-rls.py` | — | （无头部说明） |
| `probe-points-card-image.mjs` | — | 方块积分卡「自定义卡面」裂图探针（7 断言，真 CDN 端到端，非 mock）：DB 的 `points_card_image_url` 存 Cloudinary 直链（大陆实测 http 000），渲染必须经 `resolveDbPointsCardImage` 改写。覆盖概览/装扮两个宿主的 PointsCard；预设缩略图需真实会话（无则 SKIP） |
| `probe-campaign-ui.mjs` | — | 活动页面探针 v3（2026-09-17 活动页重构：顶部报名卡 + 按月份分组横向轨道） |
| `probe-dm-lottery-entries-jump.mjs` | — | 探针：数据管理面板「名单」按钮 → 抽奖报名记录跳转 + 翻页 |
| `probe-ledger-shop-checkin.mjs` | — | 探针：2026090905 商城/签到流水改造的远程契约验证（anon 视角） |
| `probe-ledger-verify.mjs` | — | 积分账本补全验证探针（2026090903 迁移后）： 1) subscribe_with_points anon 调用 → 期望 NOT_AUTHENTICATED（函数已替换且入口活着） |
| `probe-production-preview.mjs` | — | 生产预览验证探针（vite preview @4173，覆盖 dev 探针覆盖不到的盲区）： |

### 商城 / 周边（1）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-shop-detail-scroll.mjs` | — | 探针：商品详情的「滚动归属」（2026-11-10 用户报障「商城详情的滚动还是在滚动商品列表页」）。真因是页面滚动发生在 `html` 上（`html{overflow-y:auto!important}` + `body{overflow-y:visible!important}`），而代码只锁 `body` 的 inline 样式 ⇒ 等于没锁。A 组（横屏）钉：打开即锁根元素 / 封面·遮罩·内容三处滚轮都不带动背后列表 / 上锁不横向位移 / 关闭后恢复可滚；B 组（竖屏）钉内容区自己能滚且页面不动；C 组遍历实际存在的分区，逐个确认没有误上锁（并单独钉住「订单已不是分区 tab」）。**反证**：撤掉 `useBodyScrollLock` 里锁 `documentElement` 那几行 → A1–A3 立刻红（2026-11-10 实测）；在 `Shop/index.vue` 里挂载即 `acquireBodyScrollLock()` → A6 与 C 组四条同红（2026-11-24 实测）。⚠️ **2026-11-24 修过一次假门禁**：C 组原来写死「抽奖 / 订单」两个分区名，但「订单」早已不是分区 tab（改成管理员头像菜单 → `AdminOrderSheet`）⇒ `find(...)` 恒 `undefined`、`?.click()` 静默不点 ⇒ 断言**永久红且红的原因与「误上锁」毫无关系**。现在改为遍历实际分区按钮，并加 `C0`（取不到分区会让下面几条全假绿）+ 每轮先 `scrollTo(0,0)`（否则「已到底滚不动」会被误判成「被锁」） |

### BohModal / BohDropdown 浮层体系（8）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-hero-lottery-picker.mjs` | — | **BohModal 首批试点（19，2026-11-23 plans/045 阶段 2）**：HeroConsole「从抽奖活动选择」从手写 Teleport+遮罩迁到 `components/ui/BohModal.vue`。A 组（1280×900）钉：overlay `z-index === 2147482600`（`--boh-z-modal`，必须落在详情层 2147482400 之上、图片查看器 2147483000 之下）、`max-width="520px"` 生效、`flush` 后 body 内衬 0、搜索过滤、**滚锁判据读 `documentElement`**（本站真滚动容器是 html，body 被 `visible !important` 钉死）、Esc 关闭并释放锁；B 组（390×844）钉退化成贴底 Sheet + grab 条；C 组钉暗色下标题/候选是浅字、弹层底不是纯白。⚠️ 两个假红来源：① `boh-pop` 进场 0.96→1 的 scale 未落定就量宽高（520 量成 504、390 量成 378），统一等 ≥350ms；② 候选列表异步拉取，几何断言前要先等条目到位。**反证**：去掉 `max-width="520px"` → A3 当场 FAIL（回到默认 420，2026-11-23 实测） |
| `probe-shop-specs-sheet.mjs` | — | **商城规格面板（20，BohModal 第二家族）**：`/admin/shop-editor` 注入就地编辑后点卡片「规格 N」。A 组钉层级/560 宽/#head 的 kicker+关闭钮/两条既有规格回填/新增一行/重复值校验上屏且面板不关/取消关闭后滚锁释放；B 组钉竖屏贴底 Sheet；C 组钉暗色标题与输入是浅字、输入框非纯白。⚠️ 焦点坑：陷阱在 overlay mounted 的 rAF 里把焦点给关闭钮，本面板的 watcher rAF 更早注册 ⇒ 必须**双 rAF**才抢得回输入框（实测单 rAF 仍停在 `BUTTON.specs-close`）。**反证**：去掉 `max-width="560px"` → A2 FAIL（420） |
| `probe-shop-product-edit-sheet.mjs` | — | **商城商品设置面板（20，BohModal 第三家族）**：同一入口点卡片定价（`.p-price-editable`）开面板。A 组钉层级/600 宽/垂直居中/「商品设置」kicker + 标题/积分价·库存·支付方式回填/切「纯现金」后积分价被换出/0 价校验上屏且面板不关/取消关闭后滚锁释放；B 组钉竖屏贴底 Sheet；C 组钉暗色标题与输入是浅字、输入框非纯白。⚠️ 与规格面板同一焦点双 rAF 口径；「桌面居中」断言写成 `|top − (900−bottom)| ≤ 2`（面板高度贴着 max-height 时 top 恰好 99，用「上留白 > 100」会把居中判成失败）。**反证**：去掉 `max-width="600px"` → A2 FAIL（420，2026-11-23 实测） |
| `probe-shop-admin-orders.mjs` | — | **商城订单管理（32，BohModal 第四家族 + 首个 `portraitPage` 宿主）**：`/shop` → 头像 →「礼物管理」。A 组钉入口只对管理员出现（普通用户点头像走「我的礼物」）；B 组钉壳能力 + **竖屏整页**（铺满 390×844、`border-radius: 0`、无 grab 条、层级 2147482600、滚锁落在 html）；C 组钉三单全列/状态与动作严格对应（送达态不给推进按钮）/筛选/顶栏单数，外加 C8–C11 的**筛选条几何**与**亮色卡片层次**；D 组 Esc 关闭并释放滚锁；E 组横屏回圆角居中弹窗（720 宽）+ 点遮罩关闭；F 组暗色（主题真生效 → 底是深色 → 标题浅字 → **卡片比页面底更亮**）。⚠️ 三条实测坑：① **`#head` 槽外层是 flex 行容器**，把「头部」和「筛选条」两个块级元素直接塞进去会横排挤扁，筛选条整条消失，而探针的 click 仍能命中（假绿）⇒ 必须包一层 `flex-direction: column`，并断言**堆叠关系**（`filters.top ≥ head.bottom` + 横向重叠），只测高度/宽度/inView 抓不到（第一版反证实测仍绿）；② 切暗色必须写 localStorage 的 `boh-theme` 让 themeManager 懒加载 8 份暗色 CSS，手动 `setAttribute('data-theme')` 是假路径（`--boh-page-bg` 暗色值只在按需加载的 `dark-mode.css` 里）；③ 组件 Teleport 到 body、不在 `.store-page` 里，必须自带 `shop-sheet-tokens` 才拿得到商城域 token，丢了会让卡片比页面更暗（层次反向）—— F3 抓这个；④ 整页形态最容量错的还有一处**亮色层次**：页面色一路铺到底会让「页面 #fff + 白卡 #fff」糊成一片，列表区必须用次级底（C11 抓这个）。**反证**：去掉 `portrait-page` → B4/B5/B6 三条同时 FAIL（退化成贴底 Sheet，高 179 / 圆角 28px / grab=block）；去掉 `shop-sheet-tokens` → F3 FAIL（card=rgb(10,10,15) < page=rgb(22,18,14)），其余 31 条仍绿 |
| `probe-shop-checkout.mjs` | — | **商城结算 + 支付成功页（44）**：两段职责合在一个文件里。A–E 组测**结算**（2026-11-24 迁壳，plans/047 §8）：A1 竖屏整页铺满（量**壳的 dialog**，不是 `.ck-sheet` —— 后者迁壳后只是 body 段，y 不再是 0）、A3/A3b 竖屏不自带遮罩且 overlay 必须 transparent（整页语义）、E1–E3 横屏居中且 overlay 画半透明底、**E4 横屏高度必须用上宿主的 `maxHeight` 口子**（844×390 下 350，撤口子回落 304）、E5 内容区没被压到极限（body ≥200px）。F–G 组测**支付成功页**（BohModal 第五家族）：`/shop` 注入 `paymentSuccess` 走完结算，话术「礼物已提交」不用「支付成功」/ 含现金单写明待付多少谁来收 / 三个出口。这些是 2026-11-23 迁壳后补的**壳契约**：G4/G6 钉**卡片与关闭钮钉住不动、只有文字滚**（2026-11-10 用户报障「结算动画全部飘到页面外面」的回归判据）；G1–G3 竖屏贴底 Sheet（390 宽·贴底·grab 条·层级 2147482600）；G5 唯一滚动体是壳的 body；G5b/G5c 是**只有截图才看得出的两处**：卡面下沿必须留出间隙且「BOH」不被压住、滚动中段文字必须在滚动体顶边**淡出**而不是被硬切成半行（区间 `scrollTop=120` 量 mask）；G7/G15 标题**不吃壳 body 的继承色**；G8 点遮罩不关闭（「已提交」确认态误关会让人以为没成功）；G10–G12 横屏居中回圆角且文字区仍可滚；G13–G15 暗色。⚠️ 三条实测坑：① **`shop-sheet-tokens` 要挂两次** —— 壳的 `#head` 槽与默认槽是**兄弟节点**，只挂 body 的话 head 里的标语/卡片拿不到商城域 token；② **标题必须显式给基色** —— 旧实现靠 `.payment-success-overlay` 的 `color` 继承，壳 body 自带 `--liquid-text-secondary`（亮 `#6e6e73` / 暗 `#a1a1a6`），漏给就变中灰（实测 `rgb(110,110,115)`），只有截图看得出；③ **G15 只判 `lum > 0.5` 是假绿** —— 暗色下继承来的 `#a1a1a6` lum≈0.63 照样过，真判据是「标题色 ≠ 壳 body 继承色」（改成这样后反证能同时红 G7+G15）。另有 ④ **滚动中段的裁切**别用遮罩/底色去盖：head 加 `::after` 渐变会在玻璃上糊白带并盖掉 BOH、head 加不透明底会形成硬色带且管不到 body **内部**、只加 `padding-top` 也改不了裁切线 —— 正解是给**壳的滚动体**加 `mask-image` 渐隐，且必须写 `:global()`（宿主 scoped 生成的是后代选择器，壳元素不是宿主后代，实测 mask=none）；⑤ 源码守卫不能数裸词：CSS/模板注释里也写了 `.shop-sheet-tokens`，数出现次数会在真删掉类名后依然满足，必须只认 `class="…"` 属性。**反证**：删掉 `#head` 槽 → G4/G5/G6 三条 FAIL（不再崩溃）；去掉 `:global(.boh-modal__body)` 的 mask → G5c FAIL（mask=none）；head 的 padding-top 归零 → G5b FAIL（padTop=0）；去掉两处基色 → G7 `rgb(110,110,115)` + G15 `rgb(161,161,166)` 同 FAIL；去掉 `close-on-backdrop="false"` → G8 FAIL |
| ~~`probe-boh-dropdown-messages.mjs`~~ | — | 已下线（2026-12-16）：Messages 按类型筛选改 chip 行后页头下拉已删除；BohDropdown 组件仍由 StickerPicker / PostComposer / ProfilePostMenu / 选择动作下拉使用 |
| `probe-shop-order-detail.mjs` | — | **商城礼物详情 / 订单详情（36，BohModal 第六家族 / Shop「B 类 5 份」收官）**：`/shop` →「我的礼物」→ 点订单卡（探针走 `activeTab='order'` + 注入 `detailOrder`，见下）。A 组壳契约：**A1 竖屏铺满 390×844 / A2 零圆角 / A3 无 grab 条 / A4 层级 2147482600 / A5 滚锁落在 html**，外加 **A6 头部撑满弹窗宽度 + A7 标题在弹窗中线上**；B 组内容口径（B1–B9）：标题、状态词与提示、三段进度且当前档只有第一段、商品行标题/规格/数量、编号·领取时间·费用·运费四行、**收货信息读下单快照且文案不冒充"当前"**（`下单时留档，改地址不影响此单`）、地址与备注、现金待收写明金额与「由管理员联系收取」；C 组动作区（C1 未发货给「取消礼物」/ C2 普通用户无「推进进度」/ C3 动作区铺满宽度 / C4 首点只进确认态不直调接口 / C5 滚动只归壳 body）；D 组 Esc 关闭 + 释放滚锁；E 组横屏 560 居中、回圆角、可点遮罩；F 组已寄出：无取消入口、无空动作区、给出「联系管理员」替代说明、进度停在第二段；G 组暗色（G0 先证主题真生效 → G1 标题浅字 → G2 当前进度浅字 → **G3 抬起件比页面亮 / G4 凹陷件比页面暗**）。⚠️ 三条实测坑：① **头部宽度必须显式 `width: 100%`** —— `#head` 槽外层是 flex **行**容器，宿主 header 作为唯一子项时宽度按内容收缩 ⇒ 标题贴到返回按钮右侧、分隔线只画一半（实测 headW=174 vs dialogW=390、标题偏移 −108px）。**这条是截图发现的、第一版探针完全没覆盖**：B1 只判「文字是礼物详情」，量不到「是否撑满」，所以补了 A6/A7 两条几何断言；② **起点不能从 `.store-page` 往上找组件** —— OrderPanel 挂在 `<section :key="activeTab">` 里，从 store-page 的 `__vueParentComponent` 出发只会经过 index → KeepAlive → App，**中间根本不经过 OrderPanel**（恒 `no-order-panel`），必须从 `.order-panel` 元素取实例；③ **暗色层次有两个方向，不能一律判"更亮"** —— 抬起件（商品行/收货块，`--boh-bg-primary`）应比页面亮，凹陷件（状态条/备注块，`--boh-bg-secondary`）应比页面暗。第一版只判「状态条必须比页面亮」，红得对但断言本身是错的。顺带量出一个真实变化：迁移前整页底色是商城域 `#1c1c1e`、抬起件也是 `#1c1c1e` ⇒ **卡片与页面同色、边界消失**（旧实现缺陷）；迁壳后整页取全局 `--boh-page-bg`=`#16120e`，抬起件 `#1c1c1e` 反而浮得起来。**反证**：去 `portrait-page` → **A1/A2/A3 同红**（退化成 y=118/高 726/圆角 28px/grab=block）；去 body 的 `shop-sheet-tokens` → **G3+G4 同红**（抬起件回落全站暗色 `#0a0a0f`，比页面更暗，层次反向）；内容区写回 `overflow-y:auto` → C5 红；去 `.od-head` 的 `width:100%` → **A6+A7 同红**（headW=174） |
| `probe-boh-morph-surface.mjs` | — | **浮层形变进出场（15，plans/047 第一步：壳第五口子 `morph` + `useBohMorphSurface`）**：`/shop` 点商品卡，走真实点击（形变来源就是被点中的那张 `.p-card`）。A 组进场：A1 面板上确实挂了动画 / A2 作用于 clipPath / **A3 起点窗口是来源卡片矩形（非全屏）** / A4 结束后动画清空（不留 fill）；B 组退场：**B1 clipPath 与 opacity 是两条并行动画** / B2 窗口收回（2 帧 360ms）/ **B3 透明度 4 帧且末帧显式 offset 1** / B4 两条都 `fill:forwards` / **B5 节点存活到形变跑完（>120ms）**；R 组降级：R1 reduced-motion 下不播形变且面板直接可用 / R2 降级时关闭仍生效；C 组壳契约：C1 morph 模式 dialog 退化成纯定位容器（无底/边框/圆角/阴影）/ C2 不渲染壳的空 header / C3 遮罩仍保留模糊；Z1 全程无 pageerror。⚠️ **为什么必须有这道探针：形变失效时全站没有任何测试会红** —— 弹窗照常打开、内容全对，只是没有动画。实测过三种静默失效：① 壳的 `boh-pop` 的 transition 抢走 transform 通道；② `surfaceRef` 指到宿主内层而不是壳的 dialog；③ 退场时 `emit('close')` 让父级 `v-if` 立即卸载，节点 **8ms** 就被摘除、一帧都没跑（用户看到「硬切消失」）。⚠️ **三条写探针的方法坑**：① **`getComputedStyle().clipPath` 读不到 WAAPI 中间值** —— 第一版采样器全程读到 `none`，据此误判「形变没播」，实际动画在跑；必须走 `el.getAnimations()` 读关键帧与 offset。② **采样器要在点击的同一个 `evaluate` 里启动** —— 分开写（先 `page.click()` 再起 rAF）时前 20 帧全在点击之前跑完，采到一片 `n:0` 空帧。③ **`page.evaluate` 不能直接接本地函数**，本探针把读动画的逻辑串成源码常量再 `new Function('return ...')()`。**反证四条全命中**：淡出从「并行发」改回「await 几何后再发」→ **B1+B3+B4 同红**（只剩一条动画）；删末帧 `offset:1` → B3 红；让 morph 模式重新渲染壳 header → C2 红（head 52px）；退场 `keepFinal:false` → B4 红（fill 变 both）。**未单列的 G5**（无来源时降级）由 R1 同一路径覆盖 —— `canMorph()`/`enabled()` 为假时 `play()` 直接返 false，宿主当即 emit，再加一条只测同一个 if、没有新增判别力 |

### 数据管理面板 / RLS / 权限（9）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `audit-datamanagement-columns.mjs` | `npm run audit:dm-columns` | 数据管理面板「列错误」静态查错 原理：后台每个 tab 点击后会向 PostgREST 发一条带 select/filter/order 的查询。 |
| `probe-fulfillment-workbench.mjs` | — | **数据管理「订单与礼物」履约台（30 断言，2026-11-21）**：拦截 `shop_points_orders` / `user_gifts` / `user_addresses` / `profiles` 与 `rpc/*`，伪造 admin 后直接打开 `?section=data&tab=fulfillment`。断言：商城单 / 抽奖自动单 / 赠礼同屏四条、概览计数与优先顺序 4/1/2/1/1（「待补信息」排第二，竖屏横滑时前两张卡必须是该看的数）、缺地址的抽奖单默认排首位、来源标签、待补信息筛选、重置筛选、就地推进的 PATCH 载荷、推进后按钮换档、已送达无地址不再提示「待补」、抽奖单详情交代自动建单口径、**一键复制是带字段名的三行（收货人/电话/地址）**、**后台取消走 `admin_cancel_shop_order` RPC 且二次确认写明「已寄出不自动退积分」**、**展开详情查 `admin_shop_order_mail_status` 账本并如实显示「已由 Brevo 发出」**、**推进状态后重新查账本不沿用旧结论**、**竖屏 390px 无横向溢出 / 操作按钮 ≥44px / 复制按钮带字 ≥32px / 概览可横滑**、横屏压缩次要文案、零 pageerror。⚠️ 数据全部 mock（不读写线上）；依赖 `npm run dev`。 |
| `probe-privacy-cols.mjs` | — | （无头部说明） |
| `probe-resolve-email-rpc.mjs` | — | 探测远程 resolve_email_for_login 是否已修复（email 从 auth.users 取） |
| `probe-rest-spec.mjs` | — | （无头部说明） |
| `probe-rls-audit.mjs` | — | RLS 实测探针：拦截页面发出的 Supabase REST 请求抓取 anon apikey， |
| `probe-rls-verify.mjs` | — | RLS 加固复测：090803 应用后 anon 视角的权限验证。 |
| `verify-datamanagement-columns-live.mjs` | `npm run audit:dm-columns:live` | 数据管理面板 · 列引用「真打」验证 静态比对只能说明「前端声明了某个列，而 schema 快照里没有」。 |
| `verify-datamanagement-writable-fields.mjs` | `npm run audit:dm-writable` | 数据管理面板 · 写入白名单真打验证 `TAB_WRITABLE_FIELDS`（config/fields.js）是「编辑/新建保存」时真正的列白名单 —— |

### 构建 / 性能 / 产物验证（12）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `probe-blank-screen-diagnosis.mjs` | — | 白屏诊断探针（只读，不改任何源码） 精确区分两类 chunk： 应用壳依赖 = 入口 app-*.js 的静态 import（8 个，Vue mount 之前必须全部到位） |
| `probe-boot-perf.mjs` | — | 首屏性能对比：改造前(dist) vs 改造后(dist-check) 目的：确认内联启动骨架**让首帧内容提前出现**，并且不拖慢挂载/可交互。 |
| `probe-commit-pipeline.mjs` | — | 提交 a180938 验证探针：Beta5 选图预热管线（压缩→检测→3路并发上传） |
| `probe-console-entries.mjs` | — | 装修台入口探针 —— 验证数据管理面板里「商品编辑台 / 首页装修 / 头像框」 三个 page 类页签的接入与功能是否正常。 |
| `probe-core-pages-errors.mjs` | — | 核心路径运行时错误扫描：逐页访问并收集 pageerror / console.error， |
| `probe-final-check.mjs` | — | 1. 页面顶部：侧栏不应遮 Hero（top 应等于其自然位置） |
| `probe-first-paint-real.mjs` | — | 首屏测量受 Service Worker 安装态影响很大（第一次裸跑、第二次已被 SW 接管， |
| `probe-perf-baseline.mjs` | — | 加载性能基线（2026-09-29，源自 docs/reports/2026-09/2026-09-29-加载速度与提速全面评测报告.md 附录 A）：线上冷首访 CWV + 资源账本 + 入口闭包 BFS + 游客态 DB RTT/头像字节。只读打线上，**不进 verify/build:ci 主链**；改图片管线 / 预缓存 / 请求收敛后重跑对比，`--json` 落盘前后对照。2026-12-25：支持 `DIST_DIR`（本地可 `DIST_DIR=dist-check ... --skip-online`）；部署 a64dc7d 后实测 `/` REST 13 个，A3 上限由 15 收紧到 13 |
| `probe-four-issues.mjs` | — | 探针：四个问题修复后的验收（每个断言都对应本次修复的一条不变式） |
| `probe-release-p0-fixes.mjs` | — | probe-release-p0-fixes.mjs 验证 release 报告批次 0 的两处修复，逐条对应报告里的「验收」条款： |
| `probe-top.mjs` | — | （无头部说明） |
| `probe-verify-boot-changes.mjs` | — | 启动骨架回归探针（只读，不改源码） 三个场景，覆盖首屏骨架的全部不变量： V1 暗色首帧：data-theme 是否在首帧就已就绪、骨架/body 底色是否为暗色 |
| `probe-webp-compression.mjs` | — | 直测 image-compression.js 的 WebP 输出与文件名归一化（提交改动的核心点之一） |

### 一次性排障（大概率已过期）（5）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `_tmp-fetch-demo-images.mjs` | — | [文件名, picsum id, 宽, 高] —— 尺寸与 demo 素材对应（横/竖/方） |
| `probe-avatar-frame-new.mjs` | — | 探针：仓鼠瓜子 / 奶牛抱抱 两新头像框接入回归 |
| `probe-aw-z.mjs` | — | 点击第一张墙上的纸条 → 详情弹窗（.modal-backdrop） |
| `probe-blob.mjs` | — | （无头部说明） |
| `probe-fix-three-bugs.mjs` | — | 三 bug 修复验证探针： |
| `refute-avatar-frame-purchase.mjs` | — | 反证脚本：只验证一条因果 —— 「积分解锁成功后立即佩戴，且不再劝买」。 |

### 其它（32）

| 文件 | npm script | 说明 |
| --- | --- | --- |
| `fetch-db-schema.py` | `npm run audit:dm-schema-refresh` | （无头部说明） |
| `probe-about-heatmap.mjs` | — | 探针：关于我们页（/about）· GitHub 热力图加入后的回归 |
| `probe-activities-wall.mjs` | — | 1. 落地活动 tab |
| `probe-admin-drawer-fix.mjs` | — | 探针：DataManagement 编辑抽屉错位诊断 + 横竖屏回归 |
| `probe-avatar-circle.mjs` | — | 探针：论坛头像全圆化回归（发帖编辑器横/竖屏 + 列表 + 回复） |
| `probe-avatar-frame-elf.mjs` | — | 探针：Ultra 专属「菊花梨 / 奇丽草」两头像框接入回归（首发 7 天限时免费 → 到期转 Ultra） |
| `probe-avatar-hero-frame.mjs` | — | 探针：我的空间 / 他人空间 hero 大头像 圆形 + 佩戴框 回归 |
| `probe-beta6-hero.mjs` | — | BETA 6 焕新 Hero 探针： |
| `probe-beta6-removal.mjs` | — | 探针：4.9.1 回退通道移除 + Beta 6 版本页冒烟 |
| `probe-boh-app-page.mjs` | — | 探针：BOH App 产品介绍页（/app） |
| `probe-card-image-check.mjs` | — | 用内容类型筛选捞出全部活动官方卡 |
| `probe-cf-config-demo.mjs` | — | 1. 面板一：资源列表渲染 |
| `probe-character-ring-fix.mjs` | — | （无头部说明） |
| `probe-email-count.mjs` | — | （无头部说明） |
| `probe-export-demo.mjs` | — | ---------- 浅色 ---------- |
| `probe-export-v2-harness.mjs` | — | ---------- 1. 从 index.ts 抽出生产 previewHtml 模板并插值 ---------- |
| `probe-hero-console-street-scene.mjs` | — | 首屏可编辑性探针 —— 验证「数据管理 → 首页装修 → 首屏街景」这条控制链路是否真的可点通。 |
| `probe-hero-unify.mjs` | — | Hero 规范 V1 代码统一回归探针（零视觉变化验证）： 1) 关键计算样式数值快照（Beta6 headline/玻璃卡/AGC S 档标题/CTA 颜色） |
| `probe-keyboard-inset.mjs` | 4 | 键盘 inset 全链路探针（2026-09-24；2026-12-25 更新口径）：mock visualViewport 键盘占 300px，验证 ① `--kb-inset` 写入；② `.mobile-composer-overlay` 按现行契约用 `padding-bottom` 吃掉 inset（高度恒 100dvh 不缩，padding 0→300）；③ 产物存在 `calc(100dvh - var(--kb-inset, 0px))` 消费者；④ 静态扫描产物 CSS 中满足 height:100dvh + padding-bottom 的 overlay 块（不再写死 ForumMain chunk 文件名；已退休的 Bolek V1 `.bolek-page` 断言已移除）。用法：preview `dist-check` 后 `PROBE_BASE=http://[::1]:4180/ node scripts/probes/probe-keyboard-inset.mjs` |
| `probe-landscape-rail-demo.mjs` | — | 探针：横屏左栏改造 demo（landscape-rail-demo.html） |
| `probe-messages-metrics.mjs` | — | 量测：消息页顶部每一层的实际占位（竖屏 + 横屏） |
| ~~`probe-bolek-portrait.mjs`~~ | 5 | 053 退休：原博莱克竖屏 390×844 适配回归探针（V1 页面已换 V2；暂无等价探针覆盖（待补）） |
| `probe-messages-ui.mjs` | — | 探针：消息中心 UI 现状截图（注入 mock 通知数据） |
| `probe-messages-select.mjs` | 107 | **消息中心「选择模式」横竖屏**（2026-10-18，plans/028；2026-11-21 扩 K/L/M/N 组）：5 档视口（390×844 / 844×390 / 740×360 / 1024×600 / 1280×800）× 进入选择→勾选 1→Esc，另加长按 / 桌面右键 / 已归档分区 / 手机横屏详情（K）/ 页头一键已读（L）/ 动作后保持模式（M）/ shift-click 范围多选（N）。断言：取消按钮存在+可见+`elementFromPoint` 命中；动作条在视口内且不压底栏；≥1024 选择模式下详情收起、Esc 后恢复；Esc 后选中归零 + `body.boh-messages-selecting` 摘除；0 选中时「已读」禁用（防误触「全部已读」）；手机横屏完全可见行 ≥3；横屏底栏让位；长按 450ms / 右键进模式并勾中该条；已归档分区入口为「取消归档」；横屏详情返回钮可见可点（点它真能关详情）+ 动作条 static 不压正文；「全部已读」**常驻可见、0 未读置灰禁用**（启用判定走 serverUnreadCount 服务端真源）、点击后未读清零、筛选下拉不含该项；批量归档后选择模式保持（选择清零、动作条仍在）；shift-click 1→3 共 3 条入选。⚠️ 五坑：① ≥1024 挂载即自动选中首条 ⇒ `detail-open` 常真，旧实现把动作面按成 0（模式与详情必须互斥）；② 竖屏底距 88px 会压底栏 7px，用 `--messages-sab-offset` 分档；③ 横屏动作条贴底与底栏相交（nav z-index 更高）⇒ 靠 body 标记让底栏让位，KeepAlive 下必须 `onActivated`/`onDeactivated` 同步；④ L 组的列表 mock 必须随 `mark_all_as_read` RPC **有状态翻转**（生产语义 = RPC 落库后重拉返回已读；mock 恒返 unread 行会把本地翻转盖回去，实测踩过），未读 RPC 也要按翻转返回真计数——「全部已读」启用判定吃它；⑤ 页头「全部已读」「选择」两颗钮都挂 `.x-mark-all-btn-minimal`，探针定位必须按文本锁「选择」，`.first()` 会点错（实测连环假红）。2026-11-21（晚）批量减按钮：「全部\|未读」分段删除（未读筛选唯一真源 = 外置未读 chip）、计数并入全选 chip（徽标 `· N`，0 选中不渲染——旧 `已选 N 条` 文案断言已同步改） | 2026-12-16 类型筛选改 chip 行后同步：J 直接点归档 chip、L 改点头钮图标版「全部已读」（`.x-mark-readall-minimal`）、O 组去掉页头筛选下拉相关断言。 |
| `probe-messages-glass.mjs` | 19 | 消息中心液态玻璃验收（2026-10-15）：挂载/材质 token 口径/**像素级模糊开-关**（确定性条纹背板 + about:blank 整页重建）/采样根链（.tab-page 架构白名单）× 浅暗双主题 + 旧路由重定向。⚠️ 三坑：fixed 岛状态卡会探进页头 clip 污染能量读数（测前滚 300px + 藏岛）；暗色容器 `background !important`（0,2,0）会压平 0,1,0 背板条纹（同特异度 + 后注入才赢）；登录必须种**会话形状**（pinia 注入触发不了 supabase.getUser 的取数链 —— 无会话时它零网络静默返 null，实测踩过） |
| `probe-messages-list-ux.mjs` | 47 | 消息中心列表视图 UX（2026-11-21 二期；同日晚扩 B6b/B8–B10；2026-12-18 扩 G1 竖屏吸顶避让：下滑 300px 后页头 `top` ≥ 固定导航岛底边，可见 chip 与页头动作钮 `elementFromPoint` 均不被遮挡）：日期分组（今天/昨天/更早组头 + 顺序）、同帖点赞聚合（3 赞 1 行 + 头像堆叠 + 行内展开/收起 + 评论不聚 + **成员行归属标记/缩进/展开态聚合行强化**）、详情连续处理（上一条/下一条 + 边界禁用 + J/K 键盘 + 归档 auto-advance）、左滑手势（吸附展开 + 滑层按钮 + 纵向复位 + 回弹吞点击 + 选择模式禁用）、类型 chip 行（带计数，2026-12-16 替换页头下拉）+ 独立未读开关 chip 过滤往返、虚拟滚动边界（>100 条无组头/无聚合）。⚠️ 五坑：① 列表 mock 必须**有状态**（PATCH 归档 / mark_single_as_read RPC 翻转本地集合，生产语义 = 落库后重拉一致；静态 mock 会被 120ms 重拉盖回去）；② 归档 PATCH 路由用**谓词**不用正则（`[?&]id=eq\.` 对「id 是首参」的 URL 先天不匹配，裸 `id=eq\.` 又误匹配 `recipient_id`）；③ 行入场动画 `message-row-in` 是 fill-mode: both，会永久压住 inline transform ⇒ 左滑在 `.x-item-swipe-cell > .x-item` 上必须 `animation: none`；成员行错峰入场动画**挂在 cell 上**（行/动画/inline transform 三者不能共存，同理由）；④ `getUserNotifications` 按 limit 切片 ⇒ 要测 >100 虚拟阈值必须分页感知 mock + 滚动触发哨兵链（哨兵在视口外不自触发）；⑤ 横屏组头 CSS 隐藏（028 的 3 行预算被 ~30px 组头吃成 2 行，F 组断言抓到） |
| `probe-news-image-check.mjs` | — | （无头部说明） |
| `probe-pd-modal.mjs` | — | 探针：横屏帖子详情弹窗化（openForumPost 单源分流 + 小红书式布局） |
| `probe-ppt-quality.mjs` | — | 探针：PPT 质量优化全链路回归（mock vault 流 + 模型配置，直调 usePPTGenerator） |
| `probe-resources-hub.mjs` | — | 1. 下载分段 |
| `probe-street-scene-brand.mjs` | — | 品牌兜底首屏（白底 + 红苹果 logo + 黑字）视觉专项探针。 场景： A 竖屏（无街景图）：纯白底、logo 居中且完整、问候/提示为黑色且无阴影、无黑色渐晕 |
| `probe-street-scene-copy.mjs` | — | 首屏文案可配 ── 端到端探针（不写库，靠 mock home_heroes 响应驱动） |
| `probe-version-update-click.mjs` | — | probe-version-update-click.mjs — 「发现新版本 → 立即更新」点击后是否真的拿到新应用壳 |

---

生成自 156 个脚本文件。带 `_tmp-` 前缀的是一次性排障脚本，可以直接删。
