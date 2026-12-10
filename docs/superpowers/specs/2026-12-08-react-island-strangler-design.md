# React 岛 Strangler 设计（UserSpace 起手）

> 状态：设计待评审
> 提出：2026-12-08
> 目标读者：实现者（含 AI）
> 关联：AGENTS.md §2（门禁）、§5（工具链）、§4（环境事实）

---

## 0. 一句话

在**全 Vue 的 SPA 内**，把 React UI 生态组件以「生产级 Strangler 岛」的方式逐块接入：先建最小挂载桥，再用纯展示面板（ActivityHeatmap / PointsCard）验证，God 组件壳不动、每块岛可单点回退。**不改任何原版 React 组件源码。**

## 1. 背景与目标

**动机（已确认）**：想吃 React UI 组件生态（Motion / recharts / 液态玻璃这类现成高质量件），且**要进生产、真用 React 组件做线上 UI**。

**不做什么（非目标，避免误解）**：
- 不是「把整个应用迁到 React」。UserSpace 只是第一块，God 壳不动。
- 不是「修屎山」本身。屎山是 UserSpaceMain 的 God 编排；本次只证明「React 岛能安全上线」，不重构壳。若后续要治壳，那是独立的 Vue 内重构议题（见 §11）。

## 2. 现状实测（可复跑，2026-12-08）

| 维度 | 实测值 | 判据 |
|---|---|---|
| UserSpace 体量 | 52 文件 / ~33,371 行（Vue 19,046 + JS 907 + CSS 13,418） | `find src/views/user-center/UserSpace -type f \| wc -l`；分扩展名 `wc -l` |
| God 组件 | `UserSpaceMain.vue` 4,316 行（模板 1–497，脚本 499–4316） | `grep -n '<script'` |
| 该文件复杂度 | 136 函数 / 100 个 ref·reactive·computed·watch | `grep -cE '\bref\(|\breactive\(|\bcomputed\(|\bwatch\(|\bwatchEffect\('` |
| 现有 React 接入 | 仅 `src/components/liquid-glass/`（bilalgursen 原版 3 文件 + 自写适配壳），**2026-12-10 起生产启用**（按宿主可见性懒加载，`?glass=0` 可关） | `grep -rIn 'import.meta.env.DEV' GlassSurface.vue`（应为 0 条） |
| React 依赖位置 | `react`/`react-dom` 均在 `dependencies`（2026-12-10 从 devDependencies 迁移，生产运行时需要） | `node -e` 读 package.json |
| 玻璃挂载点 | 2 处：`UserSpaceBottomNav.vue:22`、`ForumMain.vue:4120` | `grep -rIl GlassSurface src` |

**原版文件逐字节校验（硬约束的前半）**：

| 文件 | 本地 blob SHA = 上游 `bilalgursen/liquid-glass@main` |
|---|---|
| engine.ts | `e0911f651fce0d6c1c388727db532fb1352c9777` ✅ |
| dom-snapshot.ts | `0e769d3887154aafca42ce53cb108683d1b37915` ✅ |
| glass-layer.tsx | `874ac66291bdfd0b697d3cd0ccdca4cbed9f3db0` ✅ |

判据：`git hash-object src/components/liquid-glass/{engine.ts,dom-snapshot.ts,glass-layer.tsx}` 与 GitHub blob sha 对比；SHA 相同 = 字节相同。

## 3. 关键技术事实：为什么桥要分「装饰岛 / 交互岛」

| | 液态玻璃（现状装饰岛） | ActivityHeatmap / PointsCard（交互岛） |
|---|---|---|
| React 管什么 | 只画 canvas 垫在宿主后 | 拥有一整棵 DOM 子树 + 全部事件 |
| 样式隔离 | WebGL2 自绘，**天然免疫** CSS | ❌ 需真 CSS，会与全局 token/reset 冲突 |
| props/emits | 只进不出 | 需双向（emits→callback） |
| 生产化 | 被 `DEV` 门砍掉 | 必须进包 + 分包 + 失败兜底 |

**结论**：玻璃只证明了「挂载/portal/生命周期」约 1/3 的桥；交互岛真正难的是「拥有 DOM + 双向事件 + CSS 作用域 + 分包兜底」，需补。

## 4. 分阶段实施

### Phase 0a — 液态玻璃生产化（最便宜的"React 能否进生产"活体验证）

- 去掉 `GlassSurface.vue` 里 2 处 `import.meta.env.DEV`（`glassKit` 构造、`boot()` 守卫），React 动态 import 分流为独立 chunk。
- 保留 `?glass=0` killswitch（dev+prod 通用）。
- 兜底天然成立：玻璃仅在首帧画完 `data-glass-ready` 后才令宿主背景透明；chunk 加载失败 / 无 WebGL2 → 宿主保持原样式。
- **硬约束：这 3 个原版文件一字节都不动**（SHA 必须保持 §2 三值）。只改适配壳 + 构建配置。

### Phase 0b — 生产级挂载桥（一次性基建）

```js
// src/react-island/mountReactIsland.js
mountReactIsland(containerEl, { loader, props, on })
//  loader: () => import('...')  动态分包
//  props:  Vue props → React props（update(props) 时浅比较后重渲染）
//  on:     React emits → Vue emit 回调映射
//  返回 { update(props), unmount() }
//  chunk 加载失败 / 渲染异常 → onError，宿主回退（保留骨架/原样式）
```

```vue
<!-- src/react-island/ReactIsland.vue —— Vue 侧统一入口 -->
<ReactIsland :loader="..." :props="..." @some-emit="..." />
<!-- 内部：容器 div + createRoot；onActivated/onDeactivated 对齐 KeepAlive；beforeUnmount 卸载 -->
```

必须处理：
- **KeepAlive 生灭**：底栏 / UserSpace 是 keepAlive；`onActivated` 重渲染、`onDeactivated` 保留或停 rAF（依岛而定）。
- **容器测量时序**：宽度/尺寸测量要等挂载落定（双 rAF 或 ResizeObserver）。
- **错误边界**：React 树异常 → onError → 回退宿主兜底 UI。
- **只注册一次**：动态 import 在模块级缓存，多次挂载共享同一 chunk。

### Phase 1 — ActivityHeatmap + PointsCard 交互岛

- 用 `ReactIsland` 包一层，props 直接透传（两者本就 props-in/emits-out：`ActivityHeatmap` 零外部依赖；`PointsCard` 仅 2 个纯函数 util）。
- 先**照搬现有模板/CSS 迁成 React + CSS Module**，不追求重画；先证"同款渲染 + 事件回传"。
- emits（heatmap `compose`、points `click/sponsor`）经桥回传，`UserSpaceMain` 侧接口不变。
- 渲染位置在 `UserSpaceMain` 模板里替换对应 Vue 子组件的标签，其余不动。

## 5. 样式隔离策略（最关键的开放决策）

玻璃靠 WebGL 自绘免疫样式；真面板没有这个待遇。**默认方案**：

- 岛根节点 `class="boh-react-island"` + `all: initial` 中和继承；样式走 **CSS Module**。
- 共享设计 token 通过 CSS 变量注入（读 `tokens.css` 的 `--liquid-*` / 色板），不复制色值。
- **不引入 Tailwind**（除非将来确实要拖 shadcn 这类 Tailwind 组件，届时另开决策：`preflight:false` + 限定 `@layer` 到岛内）。

> 若评审时倾向「直接上 Tailwind 吃 shadcn」，需在本节替换为 Tailwind 方案并补「防 preflight 冲全局」的验证。

## 6. 分包 / 体积 / 兜底

- `manualChunks`：`react`/`react-dom` 抽独立 `react-vendor` chunk，玻璃与后续所有岛共享。
- 每个岛 `import()` 懒加载，挂载才拉。
- **代价（须实测）**：React19+react-dom ≈ 45KB gzip（估算）。底栏几乎每页渲染 → 玻璃岛使这些页首屏多拉此量。实现时用 `dist` 前后体积对照量出真值，写进验收。
- 全局：chunk 失败 → 兜底骨架或回退 Vue 组件；记一次错误上报。

## 7. 验收（对应仓库门禁）

- `npm run verify`（含 lint / type-check / doc-truth 计数）；动玻璃/构建 → `npm run verify:full` 看产物。
- `check:liquid-glass` 保持绿（其管 backdrop-filter 材质单源；玻璃走 WebGL 不影响）。
- 新增探针（Playwright `channel: 'chrome'`）：
  - 生产构建下玻璃真出现；`?glass=0` 能关；无 WebGL2 不破坏布局。
  - 热力图 / 积分卡各一条「React 岛挂载 + emits 回传」。
- 单测（jsdom / vitest）：`ReactIsland` 的挂载 / 卸载 / KeepAlive / chunk 失败兜底。
- **原版文件 SHA 守卫**：可加一条单测，断言 `git hash-object` 三值 = §2 常量（防后续被误改）。

## 8. 风险与回退

- 每块岛可单点回退：换回 Vue 组件一个 import 的事。
- React vendor 体积是唯一不可压缩的固定成本，用实测数据说话；若超预算，退到「仅特定页面懒加载玻璃」。
- 若 React 岛与全局 CSS 冲突不可控 → 升级为 Shadow DOM 隔离（备选，代价是主题/token 桥更重）。

## 9. 受影响文件清单（Phase 0a/0b/1）

- 改：`src/components/liquid-glass/GlassSurface.vue`（去 DEV 门、接 mountReactIsland）
- 改：`vite.config.js`（manualChunks 增 `react-vendor`；`esbuild.jsx` 已有）
- 新：`src/react-island/mountReactIsland.js`、`src/react-island/ReactIsland.vue`
- 新：`src/views/user-center/UserSpace/components/react/ActivityHeatmap.jsx`（+ css module）、`PointsCard.jsx`
- 改：`UserSpaceMain.vue` 模板里替换这两个子组件标签（最小改动）
- 新：探针 + 单测

## 10. 待评审确认项

1. §5 样式隔离：CSS Module（默认）还是直接上 Tailwind？—— 影响后续能吃多少 React 组件。
2. §6 体积预算上限：能接受底栏页首屏 +~45KB gzip（估算，待实测）吗？

## 11. 明确的非目标（Defer）

- 状态桥（pinia auth）/ 路由桥：Phase 1 用不到，推迟到 AssetsHub 那批（Phase 2+）。
- 重构 `UserSpaceMain` God 壳：独立议题；本项目只搬壳下可自包含的块。
- 引入 shadcn/Tailwind 全家桶：待 §5 决策。
- 引入上游其余玻璃组件（card/dialog/search…）：按需逐字节拷 + 校验，另开。
