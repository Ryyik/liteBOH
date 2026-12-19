// RETIRED(053): /ai-chat 已换 V2；等价覆盖见 probe-aichat-v2.mjs
/**
 * probe-bolek-shell.mjs — BOH AI 整页「壳 + 空态」几何探针（plans/025 v2 · Step 6-1）
 *
 * Step 6 把 `BolekMain.vue`（3183 行）拆成「薄壳 + 5 个区域组件」。拆壳最大的风险不是逻辑，
 * 而是 **scoped 样式随 DOM 搬走后失效**（不报错、只是布局错）⇒ 本探针在**替换前后**都钉死
 * 「壳的布局骨架 + 空态几何」，每次替换都用它对照。
 *
 * 三档视口（DESIGN §3.1 的 4+1 断点表）：
 *   · 1440×900（桌面 ≥1024×600）：左栏 88px；`.boh-shell` 在栏右；会话侧栏静态列 280px 且
 *     主列让位；浮动操作组在场；**空态由 React 岛接管（`.boh-home.is-on`：头像 canvas +
 *     玻璃输入框，整组居中）**；Work 面板收起
 *   · 390×844（竖屏 ≤768）：左栏 `display:none`；侧栏是抽屉（未开 ⇒ 整体在视口左侧外）；
 *     主列不让位；岛输入框不横向溢出视口；Work 面板不出现
 *   · 844×390（矮横屏 landscape ≤600 高）：浮动操作组在场、岛整组高度收在视口内、Work 不出现
 *   · 场景 D（同 1440×900）：发第一条消息 ⇒ 岛退场、Vue 输入框接管并贴底
 *
 * ⚠️ 2026-12-13 口径变更：空态不再是「虚影字 + Vue 输入框」，而是 React 岛
 *   （`src/islands/bolek/BolekHomeIsland.tsx`，默认开启，`?bohHome=0` 回退老空态）。
 *   ⇒ 空态几何全部改判岛（`.boh-home.is-on` / `canvas.bohx-avatar-canvas` / `.bohx-composer`）；
 *   ⇒ 场景 D 的「同一个输入框从居中 FLIP 到底部」不成立了 —— 空态输入框（岛）与消息态
 *     输入框（Vue）**不是同一个节点**，岛退场时旧节点没有落点，故改为锁「交接」。
 *
 * 用法（**打 dev server**，本沙箱 `npm run build` 被拦）：
 *   npx vite --port 5173            # 另开一个终端
 *   node scripts/probes/probe-bolek-shell.mjs http://localhost:5173
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://localhost:5173';
const OUT = process.env.OUT || 'debug-screenshots';

const violations = [];
let total = 0;
const check = (name, ok, detail = '') => {
  total += 1;
  if (ok) console.log(`PASS  ${name}  -- ${detail}`);
  else {
    console.log(`FAIL  ${name}  -- ${detail}`);
    violations.push(name);
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const openPage = async (viewport, waitMs = 4500) => {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
  await page.waitForTimeout(waitMs);
  return { ctx, page, errors };
};

try {
  // ── 桌面档 1440×900 ─────────────────────────────────────────────
  {
    const { ctx, page, errors } = await openPage({ width: 1440, height: 900 });

    const d = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const rect = (el) => (el ? el.getBoundingClientRect() : null);
      const pageEl = q('.bolek-page');
      const rail = q('.userspace-rail');
      const shell = q('.boh-shell');
      const sidebar = q('.boh-sidebar');
      const main = q('.boh-main');
      const topbar = q('.boh-float-actions');
      const stream = q('.boh-stream');
      const empty = q('.boh-empty');
      const composer = q('.boh-composer');
      // 2026-12-13：空态 = React 岛（`BolekHomeIsland`）。老空态的 `.boh-empty__ghost` 仍在
      // DOM 里，但被 `:has(> .boh-home.is-on)` 摘成 `display:none`（见 islands/bolek/bolek-home.css）。
      const home = q('.boh-home');
      const avatarCanvas = q('canvas.bohx-avatar-canvas');
      const islandComposer = q('.bohx-composer');
      const work = q('.boh-work');
      return {
        hasPage: !!pageEl,
        railDisplay: rail ? getComputedStyle(rail).display : 'none',
        railWidth: Math.round(rect(rail)?.width ?? 0),
        shellLeft: Math.round(rect(shell)?.x ?? -1),
        sidebarFound: !!sidebar,
        sidebarOpen: !!sidebar && sidebar.classList.contains('is-open'),
        // 2026-10-11 用户口径「初始状态下默认收起侧栏」：收起态的宽度应为 0
        sidebarCollapsedWidth: Math.round(rect(sidebar)?.width ?? -1),
        // 收起态的入口必须在场（否则侧栏再也召不出来）
        openSidebarBtn: !!topbar?.querySelector('[title="打开侧栏"]'),
        sidebarWidth: Math.round(rect(sidebar)?.width ?? 0),
        sidebarLeft: Math.round(rect(sidebar)?.x ?? -1),
        // 侧栏内的水平溢出：2026-10-08 用户报「新对话和搜索的条有超出」。
        // 起因是一类通用缺陷 —— `min-width` 算的是元素**自身**宽度、不含水平外距，
        // 于是带 `margin: 0 12px` 的块会比容器宽 24px 并被 `overflow: hidden` 裁断。
        // 这里对**所有直接子元素**取最大右溢出，任何一条再冒头都会在这里报出来。
        sidebarChildOverflow: sidebar
          ? Math.round(
              [...sidebar.children].reduce(
                (max, child) =>
                  Math.max(
                    max,
                    child.getBoundingClientRect().right - sidebar.getBoundingClientRect().right,
                  ),
                0,
              ),
            )
          : 0,
        mainLeft: Math.round(rect(main)?.x ?? -1),
        mainMarginLeft: main ? getComputedStyle(main).marginLeft : '',
        // 消息列（AI 回复 / 用户气泡 / 输入框）的**横向布局**（2026-10-12 两轮口径）：
        //   · 容器 `.boh-stream-pad` **全宽**（列宽约束下移到消息级）
        //   · AI 回复靠左、宽 `--boh-content-w`（880）；用户气泡贴可用区域右边
        //   · 输入框与 AI 回复同一条列
        // ⚠️ 容器全宽 ⇒ 拿容器右缘判「靠左 / 靠右」会永远失败，消息自己的盒子在**场景 E** 量。
        // ⚠️ 比「同列」必须比**内容左缘**：`.boh-stream-pad` 的横向内衬写在它自己身上
        //    （盒内），输入框的让位来自父级 `.boh-composer-wrap` 的 padding（盒外）
        //    ⇒ 直接比两个盒子的 `x` 会差一个 padding（实测 1440 下 40px）。
        mainRight: Math.round(rect(main)?.right ?? -1),
        padLeft: Math.round(rect(q('.boh-stream-pad'))?.x ?? -1),
        padRight: Math.round(rect(q('.boh-stream-pad'))?.right ?? -1),
        padPadLeft: Math.round(parseFloat(getComputedStyle(q('.boh-stream-pad')).paddingLeft) || 0),
        composerLeft: Math.round(rect(composer)?.x ?? -1),
        topbarHeight: Math.round(rect(topbar)?.height ?? 0),
        topbarWork: !!topbar?.querySelector('.is-work'),
        streamHeight: Math.round(rect(stream)?.height ?? 0),
        emptyDisplay: empty ? getComputedStyle(empty).display : '',
        // ── 空态 React 岛（2026-12-13）的几何 ──
        homeFound: !!home,
        homeOn: !!home && home.classList.contains('is-on'),
        homeVisible: home
          ? getComputedStyle(home).visibility === 'visible' &&
            getComputedStyle(home).opacity === '1'
          : false,
        avatarSize: avatarCanvas
          ? Math.min(
              Math.round(rect(avatarCanvas)?.width ?? 0),
              Math.round(rect(avatarCanvas)?.height ?? 0),
            )
          : 0,
        islandComposerWidth: Math.round(rect(islandComposer)?.width ?? 0),
        islandComposerLeft: Math.round(rect(islandComposer)?.x ?? -1),
        islandComposerRight: Math.round(rect(islandComposer)?.right ?? -1),
        viewportW: window.innerWidth,
        // 头像底 → 输入框顶的间距（整组内部的唯一一段竖向空隙）
        islandGap: (() => {
          const a = rect(avatarCanvas);
          const c = rect(islandComposer);
          return a && c ? Math.round(c.top - a.bottom) : -1;
        })(),
        mainHeight: Math.round(rect(main)?.height ?? 0),
        // 空态**水平**居中判据（2026-10-13 用户报障「空状态的输入框不居中」）：
        // 相对主区量左右留白之差。岛接管后这条仍然成立（岛整组在可用区域里居中）。
        islandCenterDelta: (() => {
          const m = main?.getBoundingClientRect();
          const c = islandComposer?.getBoundingClientRect();
          if (!m || !c) return -1;
          return Math.round(Math.abs(c.left - m.left - (m.right - c.right)));
        })(),
        hasComposer: !!composer,
        workDisplay: work ? getComputedStyle(work).display : 'none',
        workWidth: Math.round(rect(work)?.width ?? 0),
      };
    });

    check('桌面：.bolek-page 存在', d.hasPage);
    // ⚠️ 2026-11 左栏改版：60px 竖排胶囊（原 88px 横排），`.boh-shell` 落在 76（60 + 16 缝）。
    //    这三个数原先写死 88 / 88 / 368，改版后一直红着 —— 以 `side-rail.css` 的 `width: 60px` 为准。
    check(
      '桌面：左栏可见且宽 60px（竖排胶囊）',
      d.railDisplay === 'flex' && d.railWidth === 60,
      `display=${d.railDisplay} w=${d.railWidth}`,
    );
    check('桌面：.boh-shell 在左栏右侧', d.shellLeft >= 60, `left=${d.shellLeft}`);
    // ── 消息列的横向布局（2026-10-12 用户口径）────────────────────────────
    // 「列宽约束在**消息级**、容器全宽」是「用户气泡能贴到右边」的前提：容器一旦限宽，
    // 气泡就只能贴到内容列右缘（实测 1440 下 928），够不到可用区域右边（1400）。
    // 消息自己的两条几何断言在**场景 E**（那里才有消息）。
    check(
      '桌面：消息容器全宽（列宽约束在消息级，不在容器）',
      d.padLeft === d.mainLeft && d.padRight === d.mainRight,
      `pad=${d.padLeft}..${d.padRight} main=${d.mainLeft}..${d.mainRight}`,
    );
    // ⚠️ 2026-10-13 口径变更：这条原先在**空态**断言「输入框与消息列同一条列（内容左缘对齐）」。
    //    但空态根本没有消息列可对齐 —— 那条断言让输入框在宽屏贴左、右侧空一大片
    //    （用户报「空状态的输入框不居中」，1440 下实测左 40 / 右 432）。
    // ⚠️ 2026-12-13 口径变更：空态的输入框已换成 **React 岛**（`.bohx-composer`）。
    //    下面这几条判据全部改成岛的几何；老空态（虚影字 + Vue 输入框）只在 `?bohHome=0` 时出现。
    check(
      '桌面（空态）：由 React 岛接管（.boh-home.is-on 可见）',
      d.homeFound && d.homeOn && d.homeVisible,
      `found=${d.homeFound} is-on=${d.homeOn} visible=${d.homeVisible}`,
    );
    check('桌面（空态）：头像 canvas 在场且尺寸 ≥120', d.avatarSize >= 120, `size=${d.avatarSize}`);
    check(
      '桌面（空态）：岛输入框宽度 > 0 且不溢出视口',
      d.islandComposerWidth > 0 &&
        d.islandComposerLeft >= 0 &&
        d.islandComposerRight <= d.viewportW,
      `w=${d.islandComposerWidth} ${d.islandComposerLeft}..${d.islandComposerRight} / ${d.viewportW}`,
    );
    // 反向保险：两处 `margin:auto` 写错位置时整组中间会裂开一个大洞（旧空态实测 309px）。
    check(
      '桌面（空态）：头像底 → 输入框顶的 gap 在 0–64 之间（整组不裂）',
      d.islandGap >= 0 && d.islandGap <= 64,
      `gap=${d.islandGap}px`,
    );
    check(
      '桌面（空态）：岛整组水平居中（左右留白差 ≤ 2px）',
      d.islandCenterDelta >= 0 && d.islandCenterDelta <= 2,
      `左右留白差=${d.islandCenterDelta}px`,
    );
    // 2026-10-11：默认收起。判据是「宽度 0 + 主列不让位 + 入口在场」三条一起 ——
    // 只判 `is-open` 为假会把「侧栏被 display:none 干掉」也读成通过。
    check(
      '桌面：会话侧栏存在且**默认收起**（宽度 0）',
      d.sidebarFound && !d.sidebarOpen && d.sidebarCollapsedWidth === 0,
      `open=${d.sidebarOpen} w=${d.sidebarCollapsedWidth}`,
    );
    check('桌面：收起态的「打开侧栏」入口在场', d.openSidebarBtn, `btn=${d.openSidebarBtn}`);
    check(
      '桌面：收起态主列吃满剩余空间（让位 0）',
      d.mainLeft === 76 && d.mainMarginLeft === '0px',
      `mainLeft=${d.mainLeft} marginLeft=${d.mainMarginLeft}`,
    );

    // 展开路径不能被这次改动带坏：点入口 → 280 宽 + 主列让位 280
    await page.locator('.boh-float-actions [title="打开侧栏"]').first().click();
    await page.waitForTimeout(500);
    const opened = await page.evaluate(() => {
      const sidebar = document.querySelector('.boh-sidebar');
      const main = document.querySelector('.boh-main');
      const sb = sidebar?.getBoundingClientRect();
      const mb = main?.getBoundingClientRect();
      return {
        open: !!sidebar?.classList.contains('is-open'),
        width: Math.round(sb?.width ?? -1),
        left: Math.round(sb?.x ?? -1),
        mainLeft: Math.round(mb?.x ?? -1),
        mainMargin: main ? getComputedStyle(main).marginLeft : '',
        overflow: sidebar
          ? Math.round(
              [...sidebar.children].reduce(
                (max, child) =>
                  Math.max(
                    max,
                    child.getBoundingClientRect().right - sidebar.getBoundingClientRect().right,
                  ),
                0,
              ),
            )
          : 0,
      };
    });
    check(
      '桌面：点入口展开 → 宽 280 且接在左栏右侧（76），主列让位 280',
      opened.open &&
        opened.width === 280 &&
        opened.left === 76 &&
        opened.mainLeft === 356 &&
        opened.mainMargin === '280px',
      JSON.stringify(opened),
    );
    check(
      '桌面：展开后侧栏子元素不水平溢出（新对话 / 搜索条）',
      opened.overflow <= 0,
      `右溢出 ${opened.overflow}px`,
    );
    // 收回去：入口按钮此刻已消失（v-if），要靠侧栏自己的「收起侧栏」键
    await page.locator('[title="收起侧栏"]').first().click();
    await page.waitForTimeout(400);
    const recollapsed = await page.evaluate(() => ({
      open: !!document.querySelector('.boh-sidebar')?.classList.contains('is-open'),
      width: Math.round(
        document.querySelector('.boh-sidebar')?.getBoundingClientRect().width ?? -1,
      ),
    }));
    check(
      '桌面：侧栏内「收起侧栏」→ 回到收起态（宽度 0）',
      !recollapsed.open && recollapsed.width === 0,
      JSON.stringify(recollapsed),
    );
    // 2026-10-08：顶栏整条已删（用户口径「整体布局参考 Codex 那种感觉」），
    // 入口收成主区右上角的浮动操作组；桌面档里有「工作台」按钮在场。
    check(
      '桌面：右上角浮动操作在场（替代已删的顶栏）',
      d.topbarHeight > 0 && d.topbarWork,
      `h=${d.topbarHeight} work=${d.topbarWork}`,
    );
    // 2026-12-13：空态的几何判据整块上移成「岛判据」（见 .boh-home 那几条）。
    // 老的「虚影字在场 / 整组垂直居中 / Vue 输入框水平居中 / 二者 gap」全部退役 ——
    // 客体现在是 `.bohx-home`（flex 居中）＋ 岛自己的 gap，同一个事实不该有第二份断言。
    check('桌面：Vue 输入区在空态仍挂载（v-show 隐藏，消息态接管）', d.hasComposer);
    check(
      '桌面：Work 面板已挂载但收起（宽度 0）',
      d.workDisplay === 'flex' && d.workWidth === 0,
      `display=${d.workDisplay} w=${d.workWidth}`,
    );
    check('桌面：无 pageerror', errors.length === 0, errors[0] || '');

    await ctx.close();
  }

  // ── 竖屏档 390×844 ─────────────────────────────────────────────
  {
    const { ctx, page } = await openPage({ width: 390, height: 844 }, 4000);
    const m = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const rect = (el) => (el ? el.getBoundingClientRect() : null);
      const rail = q('.userspace-rail');
      const sidebar = q('.boh-sidebar');
      const main = q('.boh-main');
      const topbar = q('.boh-float-actions');
      const work = q('.boh-work');
      const home = q('.boh-home');
      const islandComposer = q('.bohx-composer');
      const pad = q('.boh-stream-pad');
      const orb = q('.unified-nav-surface.nav-immersive');
      const orbRect = rect(orb);
      return {
        streamPadTop: pad ? parseFloat(getComputedStyle(pad).paddingTop) : 0,
        orbBottom: Math.round(orbRect?.bottom ?? 0),
        railDisplay: rail ? getComputedStyle(rail).display : 'none',
        sidebarRight: Math.round(rect(sidebar)?.right ?? 0),
        sidebarOpen: !!sidebar && sidebar.classList.contains('is-open'),
        mainMarginLeft: main ? getComputedStyle(main).marginLeft : '',
        topbarHeight: Math.round(rect(topbar)?.height ?? 0),
        workDisplay: work ? getComputedStyle(work).display : '(无节点)',
        // 竖屏空态 = React 岛：窄屏最容易顶破的是岛的输入框（`.bohx-composer` 限宽 660 + 内衬）
        homeOn: !!home && home.classList.contains('is-on'),
        islandComposerLeft: Math.round(rect(islandComposer)?.left ?? -1),
        islandComposerRight: Math.round(rect(islandComposer)?.right ?? -1),
        docScrollW: document.documentElement.scrollWidth,
        viewportW: window.innerWidth,
      };
    });
    check('竖屏：左栏隐藏', m.railDisplay === 'none', m.railDisplay);
    check(
      '竖屏：侧栏是抽屉且默认收起（在视口左侧外）',
      !m.sidebarOpen && m.sidebarRight <= 0,
      `open=${m.sidebarOpen} right=${m.sidebarRight}`,
    );
    check('竖屏：主列不让位', m.mainMarginLeft === '0px', m.mainMarginLeft);
    // 2026-10-08：顶栏已删 ⇒ 竖屏不再有 46px 横条，只剩右上角浮动操作（贴边 8px）。
    check('竖屏：浮动操作在场（顶栏已删）', m.topbarHeight > 0, `${m.topbarHeight}px`);
    // 2026-12-13：空态由 React 岛接管 ⇒ 判据改成「岛输入框右缘 ≤ 视口宽、页面无横向溢出」。
    check(
      '竖屏：空态岛接管，输入框右缘不越出视口且无横向溢出',
      m.homeOn &&
        m.islandComposerLeft >= 0 &&
        m.islandComposerRight <= m.viewportW &&
        m.docScrollW <= m.viewportW,
      `left=${m.islandComposerLeft} right=${m.islandComposerRight}/${m.viewportW} docW=${m.docScrollW}`,
    );
    // 2026-10-11 用户报障「竖屏下打开侧栏按钮和消息重叠」：沉浸球模式下页面顶到满屏，
    // 悬浮球（实测 14..66）与浮动操作（8..40）都压在消息头上 ⇒ 消息区必须留出顶部一条。
    check(
      '竖屏：消息区顶部留白让开悬浮球（≥68px）',
      m.streamPadTop >= 68,
      `padding-top=${m.streamPadTop}`,
    );
    check(
      '竖屏：Work 面板不出现',
      m.workDisplay === 'none' || m.workDisplay === '(无节点)',
      m.workDisplay,
    );

    // B4 为了量宽度已经把抽屉收回了，这里重新打开再判球
    await page.locator('.boh-float-actions [title="打开侧栏"]').first().click();
    await page.waitForTimeout(500);
    // 2026-10-11 用户报障「悬浮球会遮挡内容」：抽屉打开时球正好压住头部左侧。
    // 判据是**命中测试**而不是肉眼看 opacity —— 只藏不挡会留下一个看不见却能吃点击的
    // 52px 靶子（vendor 给 surface 写了 `pointer-events: auto !important`）。
    const orbWhileOpen = await page.evaluate(() => {
      const orb = document.querySelector('.unified-nav-surface.nav-immersive');
      const b = orb?.getBoundingClientRect();
      const x = Math.round((b?.left ?? 0) + 26);
      const y = Math.round((b?.top ?? 0) + 26);
      const hit = document.elementFromPoint(x, y);
      return {
        opacity: orb ? getComputedStyle(orb).opacity : '',
        visibility: orb ? getComputedStyle(orb).visibility : '',
        hitIsNav: !!hit?.closest('#unified-nav-container'),
        hit: hit
          ? `${hit.tagName.toLowerCase()}.${(hit.className || '').toString().split(' ')[0]}`
          : 'none',
      };
    });
    check(
      '竖屏：抽屉打开时悬浮球让位（不可见且不吃点击）',
      orbWhileOpen.opacity === '0' &&
        orbWhileOpen.visibility === 'hidden' &&
        !orbWhileOpen.hitIsNav,
      JSON.stringify(orbWhileOpen),
    );
    await ctx.close();
  }

  // ── 矮横屏档 844×390 ───────────────────────────────────────────
  {
    const { ctx, page } = await openPage({ width: 844, height: 390 }, 4000);
    const l = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const rect = (el) => (el ? el.getBoundingClientRect() : null);
      const home = q('.boh-home');
      const avatar = q('canvas.bohx-avatar-canvas');
      const islandComposer = q('.bohx-composer');
      const topbar = q('.boh-float-actions');
      const work = q('.boh-work');
      const a = rect(avatar);
      const c = rect(islandComposer);
      return {
        homeOn: !!home && home.classList.contains('is-on'),
        // 整组高度 = 头像顶 → 输入框底（矮横屏最怕它把输入框顶出视口）
        groupHeight: a && c ? Math.round(c.bottom - a.top) : -1,
        viewportH: window.innerHeight,
        topbarHeight: Math.round(rect(topbar)?.height ?? 0),
        workDisplay: work ? getComputedStyle(work).display : '(无节点)',
      };
    });
    check('矮横屏：浮动操作在场（顶栏已删）', l.topbarHeight > 0, `${l.topbarHeight}px`);
    // 2026-12-13：空态换成 React 岛 ⇒ 判据从「虚影字收窄」改成「整组高度收在视口内」
    //（390px 高的屏上，头像 150 + gap + 输入框 56 必须仍留出视口余量）。
    check(
      '矮横屏：空态岛整组高度 ≤ 视口高 − 20',
      l.homeOn && l.groupHeight > 0 && l.groupHeight <= l.viewportH - 20,
      `groupH=${l.groupHeight} / 视口高=${l.viewportH}`,
    );
    check(
      '矮横屏：Work 面板不出现（≤1023）',
      l.workDisplay === 'none' || l.workDisplay === '(无节点)',
      l.workDisplay,
    );
    await ctx.close();
  }
  // ── 场景 D：第一条消息 → 岛退场、Vue 输入框接手并贴底（2026-12-13 改判据）─────
  //   ⚠️ 为什么不再量「FLIP 位移」：空态输入框是 React 岛的 `textarea.bohx-input`，
  //      消息态的 Vue 输入框是**另一个节点**（`.boh-composer-input`）。岛在第一条消息发出后
  //      随 `.boh-home` 一起 `visibility:hidden` 退场，旧节点根本没有「落点」可言 ——
  //      「同一个盒子从居中飞到贴底、途中量到非零 transform」这条判据已经不成立。
  //      现在锁的是**交接本身**：岛退场 + Vue 输入框接管 + 落点贴底 + `is-empty` 已摘 + 消息已渲染。
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    // ⚠️ 模式清单必须 mock：拉不到 ⇒ 模型表为空 ⇒ 发送被引擎拒绝 ⇒
    // 「FLIP 没发生」和「发送失败」在断言上长得一模一样（实测踩过）。
    await page.route('**/rest/v1/rpc/list_public_bolek_modes*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'fast',
            mode_id: 'fast',
            model_id: 'deepseek-ai/DeepSeek-V3',
            name: 'Fast',
            display_name: 'Fast',
            tagline: '极速响应',
            min_tier: 'free',
            status: 'active',
            sort_order: 10,
            quota_multiplier: 1,
          },
        ]),
      });
    });
    await page.route('**/functions/v1/api-key-vault**', async (route) => {
      const body = route.request().postData() || '';
      if (!body.includes('runtime-chat-stream')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, data: {} }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, message: '探针不调真模型' }),
      });
    });
    await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
    // 空态输入框 = 岛内的 `.bohx-input`（老 `.boh-composer-input` 此时是 `display:none`）
    await page.waitForSelector('.bohx-input', { timeout: 20000 });
    await page.waitForTimeout(1500);

    const before = await page.evaluate(() => {
      const home = document.querySelector('.boh-home');
      const wrap = document.querySelector('.boh-composer-wrap');
      return {
        islandOn: !!home?.classList.contains('is-on'),
        vueComposerDisplay: wrap ? getComputedStyle(wrap).display : '(无节点)',
        msgs: document.querySelectorAll('.boh-msg').length,
      };
    });
    check(
      '桌面：发第一条消息前空态由岛接管（Vue 输入框仍 display:none）',
      before.islandOn && before.vueComposerDisplay === 'none' && before.msgs === 0,
      JSON.stringify(before),
    );

    await page.fill('.bohx-input', '探针：第一条消息');
    await page.locator('.bohx-send').click();
    await page.waitForTimeout(1200);
    const end = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const main = q('.boh-main');
      const wrap = q('.boh-composer-wrap');
      return {
        top: Math.round(wrap?.getBoundingClientRect().top ?? -1),
        msgs: document.querySelectorAll('.boh-msg').length,
        mainBottom: Math.round(main?.getBoundingClientRect().bottom ?? -1),
        isEmptyClass: main?.classList.contains('is-empty'),
        islandOn: !!q('.boh-home')?.classList.contains('is-on'),
        vueComposerDisplay: wrap ? getComputedStyle(wrap).display : '(无节点)',
      };
    });
    check(
      '桌面：第一条消息 → 岛退场 + Vue 输入框接管 + 落点贴底 + is-empty 已摘 + 消息已渲染',
      !end.islandOn &&
        end.vueComposerDisplay !== 'none' &&
        Math.abs(end.top - end.mainBottom) < 200 &&
        !end.isEmptyClass &&
        end.msgs >= 1,
      JSON.stringify(end),
    );
    // ── 2026-11-22 用户报障「对话列表点三个点不显示」回归 ─────────────────────
    // 菜单已 Teleport 到 body + fixed 定位（旧实现挂条目内部，absolute 向下弹 ——
    // 被 .boh-sb-gbody-inner 的 overflow: hidden（折叠动画承重墙）与
    // .boh-sb-groups 的 overflow-y: auto 两层祖先裁剪，组内末条的菜单整块被吃）。
    // 判据：点第一个 ⋯ → 菜单可见 + elementFromPoint 命中菜单本体（AGENTS 遮挡检测口径）。
    await page.locator('.boh-float-actions [title="打开侧栏"]').first().click();
    await page.waitForTimeout(500);
    await page.locator('.boh-sb-item .boh-sb-more').first().click();
    await page.waitForTimeout(300);
    const menuChk = await page.evaluate(() => {
      const menu = document.querySelector('.boh-sb-menu');
      if (!menu) return { present: false };
      const r = menu.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        present: true,
        visible: menu.checkVisibility(),
        inViewport: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
        hitIsMenu: !!hit && (menu === hit || menu.contains(hit)),
        items: menu.querySelectorAll('button').length,
      };
    });
    check(
      '桌面：⋯ 菜单 Teleport 弹出、可见且 elementFromPoint 命中（不再被 gbody/groups 裁剪）',
      menuChk.present &&
        menuChk.visible &&
        menuChk.inViewport &&
        menuChk.hitIsMenu &&
        menuChk.items >= 2, // 单会话 ⇒ 重命名+置顶 两项（删除按钮 sessions>1 才出现）
      JSON.stringify(menuChk),
    );
    await page.screenshot({ path: `${OUT}/bolek-shell-sidebar-menu.png` });
    await ctx.close();
  }
  // ── 场景 E：消息列的横向布局（2026-10-12 用户口径）────────────────────
  //   用户报障两连：①「AI 回复要往左靠一些」②「右边栏关闭时用户消息应该靠右」。
  //   两条都是**消息级**几何（空态量不到）⇒ 这里**播种会话**后量（不调真模型，
  //   几何是确定的；也让这条断言与「模型能不能回」解耦）。
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      localStorage.setItem(
        'boh_chat_sessions',
        JSON.stringify([
          {
            title: '探针：横向布局',
            pinned: false,
            timestamp: Date.now(),
            messages: [
              { role: 'user', content: '你好' },
              { role: 'assistant', content: '你好！很高兴见到你。有什么我可以帮助你的吗？' },
            ],
          },
        ]),
      );
    });
    await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
    await page.waitForSelector('.boh-msg.is-user .boh-bubble', { timeout: 20000 });
    await page.waitForTimeout(800);

    const g = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const r = (el) => (el ? el.getBoundingClientRect() : null);
      const pad = q('.boh-stream-pad');
      const cs = getComputedStyle(pad);
      return {
        padLeft: Math.round(r(pad).left),
        padRight: Math.round(r(pad).right),
        padPadLeft: Math.round(parseFloat(cs.paddingLeft) || 0),
        padPadRight: Math.round(parseFloat(cs.paddingRight) || 0),
        aiLeft: Math.round(r(q('.boh-msg.is-ai'))?.left ?? -1),
        aiRight: Math.round(r(q('.boh-msg.is-ai'))?.right ?? -1),
        aiWidth: Math.round(r(q('.boh-msg.is-ai'))?.width ?? -1),
        bubbleRight: Math.round(r(q('.boh-msg.is-user .boh-bubble'))?.right ?? -1),
        bubbleBg: getComputedStyle(q('.boh-msg.is-user .boh-bubble')).backgroundColor,
        // 输入框：折射玻璃 + 浮在消息流之上（2026-10-12 用户口径；2026-10-14 §21.7 材质升级）
        // ⚠️ 材质已搬到独立覆盖层 `.boh-glass-under`（BohGlassRefract）—— 查询跟着搬家
        composerGlassBackdrop: (() => {
          const glass = q('.boh-composer-anchor .boh-glass-under');
          if (!glass) return 'MISSING';
          let found = 'none';
          glass.querySelectorAll('*').forEach((n) => {
            const v = getComputedStyle(n).backdropFilter || '';
            if (v.includes('blur') && found === 'none') found = v;
          });
          return found;
        })(),
        composerGlassPointer: (() => {
          const glass = q('.boh-composer-anchor .boh-glass-under');
          return glass ? getComputedStyle(glass).pointerEvents : 'MISSING';
        })(),
        composerBg: getComputedStyle(q('.boh-composer')).backgroundColor,
        composerTop: Math.round(r(q('.boh-composer'))?.top ?? -1),
        streamBottom: Math.round(r(q('.boh-stream'))?.bottom ?? -1),
        composerLeft: Math.round(r(q('.boh-composer'))?.left ?? -1),
        streamPaddingBottom: Math.round(
          parseFloat(getComputedStyle(q('.boh-stream')).paddingBottom) || 0,
        ),
      };
    });
    const contentLeft = g.padLeft + g.padPadLeft;
    const availableRight = g.padRight - g.padPadRight;

    check(
      '桌面（有消息）：AI 回复靠左且宽 880（主列够宽时）',
      g.aiLeft === contentLeft && g.aiWidth === 880,
      `aiLeft=${g.aiLeft} 内容左缘=${contentLeft} w=${g.aiWidth}`,
    );
    check(
      '桌面（有消息）：AI 回复右侧留白明显大于左侧（靠左而非居中）',
      availableRight - g.aiRight > g.aiLeft - contentLeft + 40,
      `右留白=${availableRight - g.aiRight} 左留白=${g.aiLeft - contentLeft}`,
    );
    // 2026-10-13：这条原在空态断言（那里已改为「水平居中」）——「与消息列同列」只在**有消息**
    // 时才有意义：输入框必须与 AI 回复共用同一条列，否则两者横向错开。
    check(
      '桌面（有消息）：输入框与消息列同一条列（内容左缘对齐）',
      Math.abs(contentLeft - g.composerLeft) <= 2,
      `内容左缘=${contentLeft} composer=${g.composerLeft}`,
    );
    check(
      '桌面（有消息）：用户气泡贴可用区域右边（不是贴内容列右缘）',
      Math.abs(g.bubbleRight - availableRight) <= 2,
      `bubble=${g.bubbleRight} 可用右缘=${availableRight}`,
    );
    check(
      '桌面（有消息）：用户气泡是白底（不是 `--boh-bg-card` 的 #f5f5f5 灰）',
      g.bubbleBg === 'rgb(255, 255, 255)',
      g.bubbleBg,
    );
    // ── 输入框：液态玻璃 + 浮在消息流之上（2026-10-12 用户口径）──────────────
    // 玻璃的价值是「透出底下的内容」⇒ 只判材质不够，必须同时判**真的叠在消息区上**：
    // 流式布局里两者不重叠时，底下只有页面底色，玻璃等于白上。
    check(
      '桌面（有消息）：输入框上了折射玻璃（覆盖层 backdrop-filter 非 none + 不吃点击）',
      typeof g.composerGlassBackdrop === 'string' &&
        g.composerGlassBackdrop.includes('blur') &&
        g.composerGlassPointer === 'none',
      `backdrop=${g.composerGlassBackdrop} pointerEvents=${g.composerGlassPointer}`,
    );
    check(
      '桌面（有消息）：.boh-composer 本体背景透明（材质由玻璃层出，不叠第二层）',
      g.composerBg === 'rgba(0, 0, 0, 0)',
      g.composerBg,
    );
    check(
      '桌面（有消息）：输入框浮在消息流之上（消息区补了等高底部内衬，且真的重叠）',
      g.streamPaddingBottom >= 40 && g.composerTop < g.streamBottom,
      `streamPaddingBottom=${g.streamPaddingBottom} composerTop=${g.composerTop} streamBottom=${g.streamBottom}`,
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(`\n合计 ${total} 条，失败 ${violations.length} 条`);
if (violations.length) {
  console.log('失败项：\n- ' + violations.join('\n- '));
  process.exit(1);
}
