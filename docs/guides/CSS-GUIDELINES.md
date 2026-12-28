# CSS 规范（全站六条 + 判据命令）

> 本文是 `docs/未完成任务清单.md` 2026-12-18「CSS 全站规范治理」**P0-1** 的落地：六条口径照抄那一节，没有另立一套。
> 每条都带「为什么」与正反例；数字都是**实测**并标了日期，改完请重跑同一条命令对照。
>
> 为什么单独成文（2026-12-28）：`AGENTS.md` 是每次会话都读的**必读面**（有字节棘轮 `check:doc-truth`），
> 这六条只在写 / 改 CSS 时才需要 ⇒ 放这里按需读，`AGENTS.md` 只留一行索引。
>
> 本文只写**已经生效的规则**与**现状实测**。还没做完的治理项（P1-4 `check-css-hygiene`、`z-index` scale 扩表、
> 暗色三机制收拢、孤儿类清理）以 `docs/未完成任务清单.md` 为准，别把「待办」当「已生效门禁」。

## 0. 六条速查

| # | 规则 | 现在有没有牙（门禁） |
| --- | --- | --- |
| ① | 文件归属分层，禁止新增无归属全局裸样式 | 部分：`check-first-paint*`、`audit:css:duplication` |
| ② | 类名与 `@keyframes` 带模块前缀，禁裸通用名 | 无（P1-4 待建） |
| ③ | `z-index` 只走 `--boh-z-*` scale | 无（P1-4 待建，另外 scale 本身待扩表） |
| ④ | 新写 0 `!important`、暗色只走 `[data-theme]` + token、同文件不重复选择器 | 前两条有棘轮；重复选择器无 |
| ⑤ | 色值 / 圆角 / 阴影 / 动效引用 token，同义变量不在页面重复定义 | 部分：`check-liquid-glass` |
| ⑥ | reduce-motion 用时长归零，不用 `animation: none !important` | 间接：`check-important-budget` |

「无门禁」的三条**不是可选项**：它们靠评审拦，评审时按本文判据命令给数字。

---

## ① 文件归属分层

四层，从下往上；改动只能落在自己那一层，**不允许新增「无归属」的全局裸样式**
（既不是 token、又不属于 common / components / helpers、也说不清挂哪个页面的 `.css`）。

| 层 | 位置 | 职责 | 谁加载 |
| --- | --- | --- | --- |
| 1 tokens / themes | `src/styles/common/tokens.css`、`src/styles/themes/*.css` | `:root` + `[data-theme="dark"]` 的全部取值（动效 / 玻璃 / 布局 / 层级 / 色板） | `src/main.js:7`；themes 由 `src/utils/theme-css-loader.js:25-32` 按当前主题动态 import |
| 2 common | `src/styles/common/*.css`、`src/styles/helpers/` | 全站材质与行为：`liquid-glass.css` / `glass-ui.css` / `animations.css` / `nav-icon-soft.css` … | `src/main.js` 静态 import |
| 3 components | `src/styles/components/*.css`、`src/components/**` 的样式 | 可复用组件自己的皮肤 | 各自组件 |
| 4 页面 | `src/views/**` 的 `style.scoped.css` / `style.css`（经 `<style scoped src>` 或 scoped `@import` 引入） | 只服务这一页 | 该页组件 |
| 例外 | `src/style.css` | preflight 补偿 + 4 个遗留变量（`--color-primary` / `--radius-*`） | `src/main.js:52`，**不再往里长新规则** |

**为什么**：全站只有一份 `tokens.css` + 一组 `themes/`，任何「到处再写一份」的值都会变成改一处要动 N 处
（`--accent` 13 处、`--shadow-sm` 10 处、`--glass-border` 10 处就是这么长出来的）。另外，往 `main.js` 的全局链里
加 CSS 会直接进首屏闭包 —— `check:first-paint` / `check:first-paint-closure`（都在 `verify:fast` 内）会拦。

- **正例**：页面私有样式写在 `src/views/Foo/style.scoped.css`，由该页 `<style scoped src="./style.scoped.css">` 引入。
- **反例**：给一页打补丁却新建 `src/styles/common/foo-fix.css` 再塞进 `main.js`；或在 `src/views/**` 新建非 scoped 的 `<style>` 块（等于给全站加裸样式）。

**判据**（2026-12-28 实测）：

- `find src -name "*.css" | wc -l` → **143**
- `grep -rho "<style[^>]*>" src --include=*.vue | wc -l` → **313**；其中非 scoped：`grep -rho "<style[^>]*>" src --include=*.vue | grep -vc scoped` → **38**
- 共享 partial 的重复体量：`node scripts/audit-css.mjs --duplication` → **0 bytes**（2026-12-25 `f95793da` + `6d4fa250` 单源化后归零，新增即涨）

---

## ② 类名与 `@keyframes` 带模块前缀

新写的类名、`@keyframes` 名必须带下表前缀之一，**禁止** `.card` / `.panel` / `.modal` / `.btn` 这类裸通用名。

| 域 | 前缀 | 目录 |
| --- | --- | --- |
| 论坛 | `forum-` | `src/views/Forum/` |
| 帖子详情 | `pd-` | `src/views/PostDetail/` |
| 数据管理后台 | `dm-` | `src/views/DataManagement/` |
| 用户中心 / 我的 | `up-` | `src/views/user-center/UserSpace/`、`src/views/user-center/Messages/` |
| 全站 / BOH AI | `boh-` | `src/styles/common/`、`src/views/Bolek/`、`src/components/ui/` |

沿用库里已在用的同域等价写法（`post-detail-*`、`data-management-*`、`user-space-*`、`bolek-*`）不算违规；
**不要再新造第六种同域别名**（同一页三种前缀 = 谁也搜不全）。

**为什么**（两条，都踩过）：

1. **全局类名没有命名空间**。本仓还有全局 `.btn`（`src/styles/components/buttons.css:29`）、`.glass-card` 等旧名字；
   同名规则互相覆盖时，谁赢取决于加载顺序 —— 这类 bug 没有报错，只有「某页按钮突然变形」。
2. **`@keyframes` 撞名只坑全局层**。Vue 的 scoped 样式会被 `@vue/compiler-sfc` 改写关键帧名（`name-<shortId>`），
   所以 scoped 块 / CSS Modules 里的同名是本地名字，互不干扰；**全局（非 scoped）CSS 之间同名才是事故** ——
   后定义者覆盖前者，表现是「这页的转圈在另一页变了样」。2026-12-21（`15d51156`）改的就是全局那一批
   （DataManagement `spin→dm-spin`、`shimmer→dm-shimmer`，login-modal `fadeIn/slideDown→boh-login-*`，
   unified-nav `slideDown→un-nav-slide-down`）。

- **正例**：`@keyframes forum-spin { … }`、`.pd-comments-block`、`.dm-drawer`、`.boh-ai-body`。
- **反例**：全局 CSS 里写 `@keyframes spin` / `@keyframes fadeIn`；`<style scoped>` 里写 `.card` / `.panel`（提成全局或 `:deep` 出去就撞）；往 `src/styles/common/animations.css` 再加无前缀通用名（库里既有 `fadeIn` / `pulse` / `shimmer` / `spin` / `fadeInUp` 是动画库的既有全局出口，**不再增**）。

**判据**：

```bash
# ① 全仓撞名清单（空 = 没有重名）
grep -rhoE "@keyframes\s+[-a-zA-Z0-9_]+" src --include=*.css --include=*.vue \
  | sed -E 's/@keyframes[[:space:]]+//' | sort | uniq -c | awk '$1>1'
# ② 全局层的裸通用名
grep -rnE "^\s*\.(card|panel|modal|btn)\b" src/style.css src/styles --include=*.css
```

- ⚠️ 清单里写的 `sed -E 's/@keyframes\s+//'` 在 **macOS 自带 BSD sed 上不生效**（BSD sed 不认 `\s`），
  原样跑会把 `@keyframes ` 一起留下 —— 计数仍然对，但看着像没剥。要写成 `[[:space:]]`（上面已改）。
- 2026-12-28 实测：① 仍输出 **13 个重名**（`spin` 11、`pulse` 5、`fadeIn` 5、`shimmer` 4、`bohAiRotate` 4、`dm-pop-in` 3，其余 7 个各 2）。
  **逐条核对定义点**：这 13 个名字各自**至多只有 1 处在全局作用域**（`animations.css` / `feed.css` / `profile-base.css` / `overlays.css`），
  其余全落在 `<style scoped>`、`<style scoped src>` 或 `*.module.css`（都被编译器改名隔离）⇒ **全局层之间 0 撞名**。
  看这条命令的输出时，**先判作用域再判撞名**，别把 scoped 重名报成事故。
- ② 实测：命中全在存量文件（`components/buttons.css` 的 `.btn`、`themes/user-center-dark.css` 的 `.card-*` / `.btn-*` 暗色覆盖），**不再新增**。

---

## ③ `z-index` 只走 `--boh-z-*` scale

新写（以及动到的旧行）一律 `z-index: var(--boh-z-*)`，不写字面量。scale 唯一定义在 `src/styles/common/tokens.css:143-149`：

| token | 值 | 消费方（现状） |
| --- | --- | --- |
| `--boh-z-modal` | 2147482600 | `src/components/ui/BohModal.vue:172`、`BohDropdown.vue:325` |
| `--boh-z-report` | 2147482700 | `src/components/forum/ReportPostModal.vue:113` |
| `--boh-z-toast` | 2147482800 | `src/components/ui/BohToastHost.vue:80` |
| `--boh-z-lightbox` | 2147483000 | `src/components/ui/BohImageLightbox.vue:515` |
| `--boh-z-celebrate` | 2147483100 | `src/components/HomeCatBurst.vue:39` |

顺序固定 `modal < report < toast < lightbox`（`tokens.css:136`），`--boh-z-celebrate` 是 2026-11-30 追加的装饰层、压在 toast 与查看器之上（`tokens.css:147-149` 的注释）。组件里不要写第二份数字。

**为什么**：全站层级是历史乱账 —— 导航 9999、灵动岛 10001、弹层 2147482400、查看器 2147483000、登录 2147483500、
`CommonAlertModal` 2147483647，全都在组件里各写各的；互相压、toast 被盖住这类问题都来自「各自一个魔数」。
这 5 个 token 是 2026-11-23（`plans/045` 阶段 2）从乱账里收出来的一格。**要新的层级（base / sticky / toolbar / nav）
就扩 `tokens.css` 这张表，不要在页面里另起编号** —— 扩表本身是清单里的 P2 待办。

- **正例**：`z-index: var(--boh-z-modal);`
- **反例**：`z-index: 2147482600;`（抄了 token 的值却没引 token，下次调层级必然漏）；`z-index: 99999;`（新魔数）。

**判据**（2026-12-28 实测）：

```bash
# 硬编码字面量（只增不减 = 债在涨）
grep -rhoE "z-index:\s*-?[0-9]+" src --include=*.css --include=*.vue | wc -l          # 558
# 走 token 的消费点
grep -rn "var(--boh-z-" src --include=*.css --include=*.vue | wc -l                   # 6
# 还有顶到 int32 上限的字面量
grep -rhoE "z-index:\s*-?[0-9]+" src --include=*.css --include=*.vue | grep -oE "\-?[0-9]+" | sort -n | tail -1   # 2147483647
```

---

## ④ 新写 0 `!important`、暗色只走 `[data-theme]` + token、同文件不重复选择器

三条并列，本质是同一条：**不要用「覆盖」去解决顺序问题**。

1. **`!important`**：新文件 / 新规则 0 处。棘轮 `node scripts/check-important-budget.mjs`（`themes/` 白名单豁免但总量照算）。
   新文件基线是 0，写一个就红。抢不过特异性时先想四件事：改选择器结构（Vue scoped 的 `[data-v-*]` 会让特异性 +1）、
   把规则放到正确的那一层（见 ①）、用 `:where()` 降权、或把竞争的那条收敛成 token。
2. **暗色**：只写 `[data-theme="dark"]`（或容器形式 `[data-theme="dark"] .xxx`）+ token，**不许再写第三套机制**。
   棘轮 `node scripts/check-dark-tokens.mjs --strict`（只降不升）。存量残留别照抄：
   `@media (prefers-color-scheme: dark)` 还有 3 块（`login-modal.css:512`、`glass-ui.css:399`、`vendor/unified-nav.css:1174`）；
   `.dark-mode` 类选择器还有 20 行（`AlertStyleEditor/style.scoped.css` 等）。暗色 token 真源在
   `src/styles/themes/dark-mode.css`，glass 族的暗色在 `tokens.css` 的 `[data-theme="dark"]`（`tokens.css:280`）。
3. **同文件不重复选择器**：同一文件里同一选择器只保留一条顶层规则（`@media` 内的不算）。
   `glass-ui.css` 曾把 `.glass-card` 写三遍、`.glass-modal-content` 写两遍（P0-3，2026-12-21 `15d51156` 已清）——
   重复定义让「哪条生效」取决于源序，下一个改的人必然改错一条。

- **正例**：

```css
/* 暗色只换 token 指向，不重写整段规则 */
.pd-comments-block { background: var(--boh-surface-card); }
```

- **反例**：

```css
.comments { color: #333 !important; }
@media (prefers-color-scheme: dark) { .comments { color: #eee; } }
.dark-mode .comments { color: #eee; }
```

**判据**：

```bash
node scripts/check-important-budget.mjs            # 2026-12-28: ✅ 当前 396 / 基线 396
node scripts/check-important-budget.mjs --json     # 机读：{"current":396,"baseline":396}
node scripts/check-dark-tokens.mjs --strict        # 2026-12-28: ✅ 1759 / 基线 1759（79 个文件）
grep -rnE "@media[^{]*prefers-color-scheme:\s*dark" src --include=*.css --include=*.vue   # 3 块（+2 行注释）
grep -rnE "\.dark-mode\b" src --include=*.css --include=*.vue | grep -v "dark-mode.css" | wc -l   # 20
```

同文件重复选择器**暂无门禁**（P1-4 `scripts/check-css-hygiene.mjs` 待建），现在只能评审时看。

---

## ⑤ 色值 / 圆角 / 阴影 / 动效引用 token；同义变量不在页面重复定义

| 族 | 真源 |
| --- | --- |
| 动效曲线 / 时长 | `src/styles/common/tokens.css:35+`（`--ease-*` / `--duration-*` / `--motion-*`） |
| 阴影 | `tokens.css:404-406`（`--boh-shadow-sm/md/lg`）；暗色覆写在 `themes/dark-mode.css:31-33,95-97` |
| 圆角 | `src/style.css:10-13`（`--radius-sm/md/lg/xl`，唯一真源；该文件头注释：删改前先全库搜 `var(--radius-`） |
| 液态玻璃 | `--liquid-*` 唯一出口是 `tokens.css`；`backdrop-filter: blur(≥14px)` 只许出现在 `liquid-glass.css`（门禁唯一豁免） |
| 页面底色 | `--boh-page-bg`（首屏骨架与 `public/boot.js` 的硬编码值由 `check:first-paint` 对齐，改一处要同步三处） |
| 层级 | `--boh-z-*`（见 ③） |

**为什么**：「同名不同值」已经在库里了 —— `--radius-sm` 全局 0.375rem（6px），`Cloud+/style.scoped.css:32` 又定义成 8px；
`--shadow-sm` 在 `themes/user-space-dark.css:18` 与 `Cloud+/style.scoped.css:26` 各一份。这种漂移看起来是同一个 token，
改全局那份却不生效，只能靠搜索才找得到。**页面里不许重定义已存在的同名变量**；确实要局部量就用页面前缀命名
（如 `--cloud-radius-card`）且只在本文件消费。

- **正例**：`box-shadow: var(--boh-shadow-sm); border-radius: var(--radius-md); transition: transform var(--duration-base) var(--ease-out);`
- **反例**：页面 `:root` 里写 `--shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04)`；`background: #fff` 代替 `var(--boh-surface-card)`；组件里写 `backdrop-filter: blur(20px)`。

**判据**：

```bash
node scripts/check-liquid-glass.mjs        # 2026-12-28: ✅ Liquid Glass material checks passed.
# 同义变量重定义（存量，只许降）
grep -rnE "^\s*--accent\s*:" src --include=*.css --include=*.vue | wc -l        # 13
grep -rnE "^\s*--shadow-sm\s*:" src --include=*.css --include=*.vue | wc -l     # 10
grep -rnE "^\s*--glass-border\s*:" src --include=*.css --include=*.vue | wc -l  # 10
```

---

## ⑥ reduce-motion 用「时长归零」，不用 `animation: none !important`

`@media (prefers-reduced-motion: reduce)` 里把 `animation-duration` / `transition-duration` 与各自的 `*-delay`
归零（`0s` 或 `0.001ms`），**不要**写 `animation: none !important` / `transition: none !important`。

**为什么**：

- **事件**：`animationend` / `transitionend` 是 JS 的流程信号（例如离场收起、按动画落定改状态）。`0.001ms` 仍然会派发；
  `animation: none` / `transition: none` **不派发**，等它的 JS 只能靠兜底超时 ——
  `src/views/PostDetail/PostDetailMain.vue:998-1002` 的保底超时注释写的就是「即便 transitionend 因元素被隐藏 / reduced-motion 等原因没触发」。
- **`!important`**：全站 175 个 `prefers-reduced-motion: reduce` 块若每个都自带 `!important`，`check:important-budget` 当场爆。
  不用 `!important` 也能生效：竞争的声明在本文件更早的位置、特异性同级或更低时，靠源码序即可胜出 ——
  `src/styles/common/compose-choice.css:38-47` 的注释是范本（也写了为什么选 `0.001ms` 而不是 `transition: none`）。
- **库级兜底已有一份**：`src/styles/common/animations.css:1034-1056`（`*` 归零 + 三条流程反馈类显式恢复 300ms）。
  2026-09-24 晚修的教训：全压成 0.001ms 会让用户觉得「滑进论坛瞬跳 / 底栏没有升起」。组件级**不要再套一层** `animation: none !important`。

- **正例**：

```css
@media (prefers-reduced-motion: reduce) {
  .compose-choice-ball,
  .mobile-compose-fab span {
    transition-duration: 0.001ms;
    transition-delay: 0ms;
  }
}
```

- **反例**：

```css
@media (prefers-reduced-motion: reduce) { .ball { animation: none !important; } }
```

**判据**（2026-12-28 实测）：

```bash
grep -rnE "animation[^;]*:\s*none\s*!important" src --include=*.css --include=*.vue | wc -l     # 12（存量债）
grep -rnE "transition[^;]*:\s*none\s*!important" src --include=*.css --include=*.vue | wc -l    # 9（存量债）
grep -rnE "@media[^{]*prefers-reduced-motion:\s*reduce" src --include=*.css --include=*.vue | wc -l    # 175
```

存量 21 处不动（动了要配视觉回归）；**新写一行都不允许** —— 新文件的 `!important` 会被 `check-important-budget` 直接拦下。

---

## 现状（2026-12-28 实测，按工作树）

| 项 | 现值 | 判据 |
| --- | --- | --- |
| 规模 | 143 个 `.css`；313 个 style 块（275 scoped / 38 非 scoped） | `find src -name "*.css" \| wc -l`；`grep -rho "<style[^>]*>" src --include=*.vue` |
| `!important` | 396 / 基线 396 | `node scripts/check-important-budget.mjs --json` |
| 暗色裸色 | 1759 / 基线 1759（79 文件） | `node scripts/check-dark-tokens.mjs --strict` |
| `@keyframes` | 419 个唯一名；原始 grep 13 个重名、**全局层 0 撞名** | 见 ② |
| 共享 partial 重复 | 0 bytes | `node scripts/audit-css.mjs --duplication` |
| `z-index` | 字面量 558 处 / `--boh-z-*` 6 处 / 极值 2147483647 | 见 ③ |
| 液态玻璃材质 | 通过 | `node scripts/check-liquid-glass.mjs` |
| 暗色旧机制残留 | `prefers-color-scheme` 3 块、`.dark-mode` 20 行 | 见 ④ |

已落地（2026-12-21 / 12-25，**不要回退**）：`@keyframes` 全局撞名加前缀（`15d51156`）、`glass-ui.css` 重复选择器清理
（同 commit）、4 个共享 partial 单源化且重复字节归零（`f95793da` + `6d4fa250`）。

## 改完 CSS 的自证

1. `npm run verify:fast`（含 `check:first-paint*`、`check:doc-truth`、`check:doc-links`）。
2. 按上面各条跑判据命令，**数字只能降**；抬基线要按 `AGENTS.md` §3 的规矩在 commit message 里交代理由。
3. 删 CSS / 外置 CSS 另按 `docs/guides/重构验证协议.md`（L1–L6）；`audit:css` 只报告不删除，孤儿类不可照单全删。
