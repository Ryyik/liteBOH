/**
 * probe-visual-key-states.mjs — 关键态视觉/布局 smoke（可重复执行，只读交互，不写库）
 *
 * 为什么单独一条（不复用 lib/visual-snapshot.mjs）：
 *   · visual-snapshot 需要真实登录态 /tmp/boh-auth-state.json，且只走路由；
 *   · 这里要覆盖**发帖遮罩交互态**（点 FAB 打开 → 填标题/正文 → 切暗色），只读点击，**不点发布**。
 *
 * 覆盖：S1 桌面论坛页（1440×900，亮色）、S2 竖屏发帖遮罩（390×844，空态/填充/暗色）。
 *   ⚠️ 暗色阶段必须走真实路径（localStorage `boh-theme=dark` + reload → theme-manager 套主题
 *   并按需 import dark-mode.css/forum-dark.css）；直接 `setAttribute('data-theme','dark')` 不加载
 *   暗色 CSS，测到的是「半暗」态（曾把发布按钮测成白底白字），会被「按钮可读」断言抓出。
 * 截图留档 → debug-screenshots/visual-key-states/（gitignore 内，不做像素基线 diff）。
 *
 * 登录态：复用 lib/fake-login.mjs（注入 pinia auth，不种 sb-*-auth-token）。
 * ⚠️ 伪造登录没有真实 JWT ⇒ 两个需鉴权的 RPC 会回 401/400（get_unread_notification_count /
 *    image_quota_status），Chrome 因此各打一条「Failed to load resource」console error。
 *    这是**已知的 fake-login 副作用**，不是页面缺陷：探针把网络噪声单独归账、打印出来，
 *    并断言除这两个白名单端点外没有任何 4xx/5xx；其余 console error 与 pageerror 仍严格判 0。
 *
 * 开场遮罩：预置 localStorage `boh-home-gate-passed=Date.now()` 跳过 2s 开场画。
 *    生产构建的 storage key 带 `<meta name="boh-build-id">` 后缀（见 utils/home-gate-storage.js），
 *    故先从页面 HTML 取 build id，把裸 key 与带后缀 key 一起预置（dev 无 build id，只留裸 key）。
 *
 * 运行：BASE=http://[::1]:5173 node scripts/probes/probe-visual-key-states.mjs
 *       （验收 dist-check：BASE=http://[::1]:4193 …，先 vite preview --outDir dist-check）
 */

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForApp, injectLogin, ensureLogin } from './lib/fake-login.mjs';

const BASE = process.env.BASE || 'http://[::1]:5173';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOT_DIR = path.join(ROOT, 'debug-screenshots', 'visual-key-states');

const TITLE_TEXT = '视觉校验标题';
const CONTENT_TEXT =
  '这是一段用于视觉校验的正文长句，检查输入后的排版、计数器以及底部工具条是否仍然完整可见、没有错位或溢出。';

/* fake-login 无真实 session ⇒ 这两个需鉴权 RPC 必回 401/400（见文件头）。除此之外的失败响应一律红。 */
const BENIGN_FAILED_URL = [
  /\/auth\/v1\//,
  /\/rest\/v1\/rpc\/get_unread_notification_count(\?|$)/,
  /\/rest\/v1\/rpc\/image_quota_status(\?|$)/,
];
const isBenignFailedUrl = (url) => BENIGN_FAILED_URL.some((re) => re.test(url));

let passed = 0;
let failed = 0;

const assert = (scene, name, ok, detail = '') => {
  if (ok) {
    passed += 1;
    console.log(`  PASS  [${scene}] ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed += 1;
    console.log(`  FAIL  [${scene}] ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

/** 生产构建的首页说明（build id 决定开场打卡的 storage key 后缀）。 */
async function fetchBuildId() {
  try {
    const html = await (await fetch(`${BASE}/`)).text();
    return /<meta\s+name="boh-build-id"\s+content="([^"]+)"/.exec(html)?.[1] || '';
  } catch {
    return '';
  }
}

/**
 * 建一个场景 context：预置 localStorage（跳过开场画 + 亮色）、挂错误采集器。
 * 返回 { ctx, page, tracker }。
 */
async function createScene(browser, buildId, viewport, deviceScaleFactor = 1) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor, serviceWorkers: 'block' });
  await ctx.addInitScript((bid) => {
    try {
      const now = String(Date.now());
      /* 只在首次（无值）时写 light：S2 暗色阶段会先写 boh-theme=dark 再 reload，
         addInitScript 每次导航都会跑，无条件覆写会把暗色冲回亮色 */
      if (!localStorage.getItem('boh-theme')) localStorage.setItem('boh-theme', 'light');
      localStorage.setItem('boh-home-gate-passed', now);
      if (bid) localStorage.setItem(`boh-home-gate-passed:${bid}`, now);
    } catch {
      /* ignore */
    }
  }, buildId);
  const page = await ctx.newPage();
  const tracker = {
    pageErrors: [],
    consoleErrors: [],
    networkConsoleErrors: [],
    failedResponses: [],
  };
  page.on('pageerror', (e) => tracker.pageErrors.push(String(e.message).slice(0, 200)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text().slice(0, 200);
    /* Chrome 对失败的 fetch/xhr 只打这一句（不含 URL），归为网络噪声；端点白名单由 failedResponses 把关 */
    if (/Failed to load resource|net::ERR_/i.test(text)) tracker.networkConsoleErrors.push(text);
    else tracker.consoleErrors.push(text);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) tracker.failedResponses.push({ status: r.status(), url: r.url() });
  });
  return { ctx, page, tracker };
}

/** 每个场景结尾：pageerror=0、非网络 console error=0、4xx/5xx 只允许 fake-login 白名单。 */
function assertSceneErrors(scene, tracker) {
  assert(
    scene,
    '无未捕获 pageerror',
    tracker.pageErrors.length === 0,
    tracker.pageErrors.length ? tracker.pageErrors.join(' | ') : '0',
  );
  assert(
    scene,
    '无非网络 console error',
    tracker.consoleErrors.length === 0,
    tracker.consoleErrors.length ? tracker.consoleErrors.join(' | ') : '0',
  );
  const nonBenign = tracker.failedResponses.filter((r) => !isBenignFailedUrl(r.url));
  assert(
    scene,
    '4xx/5xx 仅限已知 fake-login 白名单（REST 鉴权 RPC）',
    nonBenign.length === 0,
    nonBenign.length
      ? nonBenign.map((r) => `${r.status} ${r.url}`).join(' | ')
      : `benign=${tracker.failedResponses.length}`,
  );
  if (tracker.failedResponses.length || tracker.networkConsoleErrors.length) {
    /* 如实打印，不静默放过：让每次运行的噪声构成都有账可查 */
    console.log(
      `  INFO  [${scene}] fake-login 网络噪声：console=${tracker.networkConsoleErrors.length} 条，` +
        `失败响应=${tracker.failedResponses
          .map((r) => `${r.status} ${r.url.replace(/^https?:\/\/[^/]+/, '')}`)
          .join(', ')}`,
    );
  }
}

/** 页面内通用的可见性/矩形工具（通过 evaluate 注入，避免散落多份）。 */
const PAGE_HELPERS = `
  const __rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
  };
  const __visible = (el) => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      cs.display !== 'none' &&
      cs.visibility !== 'hidden' &&
      Number(cs.opacity) > 0 &&
      r.width > 0 &&
      r.height > 0
    );
  };
  const __inViewport = (rect) =>
    !!rect &&
    rect.x >= -1 &&
    rect.y >= -1 &&
    rect.right <= window.innerWidth + 1 &&
    rect.bottom <= window.innerHeight + 1;
`;

async function runDesktopScene(browser, buildId) {
  console.log('\n── S1 桌面论坛页（1440×900，亮色）──');
  const { ctx, page, tracker } = await createScene(
    browser,
    buildId,
    { width: 1440, height: 900 },
    1,
  );
  try {
    await page.goto(`${BASE}/#/`, { waitUntil: 'load', timeout: 30000 }).catch(() => {});
    await waitForApp(page);
    await injectLogin(page);
    await page
      .waitForSelector('.forum-section-shell', { state: 'visible', timeout: 15000 })
      .catch(() => {});
    /* 帖子流/空态来自异步论坛 chunk + 真实后端：先等骨架屏（.skeleton-feed）换成 .posts-list（帖子或空态），
       再给入场动效一个 settle 窗口。超时不失败，但报告会如实显示是否还停在骨架上。 */
    await page
      .waitForSelector('.posts-feed .posts-list', { state: 'attached', timeout: 12000 })
      .catch(() => {});
    /* 封面图来自 CDN：只等首屏可见的图落定（上限 5s，超时不算失败），截图别停在骨架帧 */
    await page
      .waitForFunction(
        () => {
          const imgs = [...document.querySelectorAll('.posts-feed img')].filter((img) => {
            const r = img.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
          });
          return imgs.length === 0 || imgs.every((img) => img.complete);
        },
        null,
        { timeout: 5000 },
      )
      .catch(() => {});
    await page.waitForTimeout(2200);
    await ensureLogin(page);

    const s = await page.evaluate(`(() => {${PAGE_HELPERS}
      const app = document.querySelector('#app');
      const shell = document.querySelector('.forum-section-shell');
      const feed = document.querySelector('.posts-feed');
      const empty = document.querySelector('.forum-empty');
      const nav = document.querySelector('.unified-nav');
      const rail = document.querySelector('.userspace-rail');
      const navRect = __rect(nav);
      const railRect = __rect(rail);
      return {
        innerW: window.innerWidth,
        scrollW: document.documentElement.scrollWidth,
        appVisible: __visible(app),
        shellVisible: __visible(shell),
        shellRect: __rect(shell),
        feedVisible: __visible(feed),
        emptyVisible: __visible(empty),
        skeletonPresent: !!document.querySelector('.skeleton-feed'),
        navVisible: __visible(nav),
        navRect,
        navInViewport: __inViewport(navRect),
        railVisible: __visible(rail),
        railRect,
        railInViewport: __inViewport(railRect),
      };
    })()`);

    const fmtRect = (r) =>
      r
        ? `x=${Math.round(r.x)} y=${Math.round(r.y)} w=${Math.round(r.w)} h=${Math.round(r.h)}`
        : 'null';

    assert('S1', '#app 可见', s.appVisible);
    assert('S1', '.forum-section-shell 可见', s.shellVisible, fmtRect(s.shellRect));
    assert(
      'S1',
      '无横向溢出（scrollWidth <= innerWidth + 1）',
      s.scrollW <= s.innerW + 1,
      `scrollW=${s.scrollW} innerW=${s.innerW}`,
    );
    assert(
      'S1',
      '导航栏未溢出视口',
      s.navVisible && s.navInViewport,
      `visible=${s.navVisible} ${fmtRect(s.navRect)}`,
    );
    assert(
      'S1',
      '左侧栏未溢出视口',
      s.railVisible && s.railInViewport,
      `visible=${s.railVisible} ${fmtRect(s.railRect)}`,
    );
    assert(
      'S1',
      '.posts-feed 或空态存在且可见',
      s.feedVisible || s.emptyVisible,
      `feed=${s.feedVisible} empty=${s.emptyVisible} skeleton=${s.skeletonPresent}`,
    );

    const shot = path.join(SHOT_DIR, 'forum-desktop-light.png');
    await page.screenshot({ path: shot }).catch(() => {});
    console.log(`  SHOT  ${path.relative(ROOT, shot)}`);

    assertSceneErrors('S1', tracker);
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function runMobileComposerScene(browser, buildId) {
  console.log('\n── S2 竖屏发帖遮罩（390×844，空态 → 填充 → 暗色）──');
  const VW = 390;
  const VH = 844;
  const { ctx, page, tracker } = await createScene(browser, buildId, { width: VW, height: VH }, 2);
  try {
    await page.goto(`${BASE}/#/`, { waitUntil: 'load', timeout: 30000 }).catch(() => {});
    await waitForApp(page);
    await injectLogin(page);
    await page.waitForTimeout(2200);
    await ensureLogin(page);

    const fab = page.locator('.mobile-compose-fab').first();
    await fab.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    await fab.click().catch(() => {});
    await page
      .waitForSelector('.mobile-composer-overlay', { state: 'visible', timeout: 8000 })
      .catch(() => {});
    await page.waitForTimeout(700);

    const open = await page.evaluate(`(() => {${PAGE_HELPERS}
      const overlay = document.querySelector('.mobile-composer-overlay');
      const bar = document.querySelector('.mobile-composer-bar');
      const back = document.querySelector('.mobile-composer-back');
      const submit = document.querySelector('.mobile-composer-submit');
      const title = document.querySelector('.post-title-input');
      const content = document.querySelector('.post-content-input');
      const footer = document.querySelector('.editor-footer');
      const actions = document.querySelector('.composer-actions');
      const barRect = __rect(bar);
      const footerRect = __rect(footer);
      return {
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        scrollW: document.documentElement.scrollWidth,
        overlayVisible: __visible(overlay),
        overlayRect: __rect(overlay),
        barText: bar ? bar.innerText : '',
        backText: back ? back.innerText.trim() : '',
        submitText: submit ? submit.innerText.trim() : '',
        barVisible: __visible(bar),
        barInViewport: __inViewport(barRect),
        barRect,
        titleVisible: __visible(title),
        titleRect: __rect(title),
        titleTag: title ? title.tagName : null,
        contentVisible: __visible(content),
        contentRect: __rect(content),
        contentTag: content ? content.tagName : null,
        contentEditable: content ? content.getAttribute('contenteditable') : null,
        footerVisible: __visible(footer),
        footerInViewport: __inViewport(footerRect),
        footerRect,
        actionsVisible: __visible(actions),
      };
    })()`);

    const fmtRect = (r) =>
      r
        ? `x=${Math.round(r.x)} y=${Math.round(r.y)} w=${Math.round(r.w)} h=${Math.round(r.h)}`
        : 'null';

    assert('S2', '发帖遮罩可见', open.overlayVisible);
    assert(
      'S2',
      `遮罩尺寸 ${VW}×${VH}（±2px）且贴齐视口`,
      !!open.overlayRect &&
        Math.abs(open.overlayRect.w - VW) <= 2 &&
        Math.abs(open.overlayRect.h - VH) <= 2 &&
        Math.abs(open.overlayRect.x) <= 2 &&
        Math.abs(open.overlayRect.y) <= 2,
      fmtRect(open.overlayRect),
    );
    assert(
      'S2',
      '无横向溢出（scrollWidth <= innerWidth + 1）',
      open.scrollW <= open.innerW + 1,
      `scrollW=${open.scrollW} innerW=${open.innerW}`,
    );
    assert(
      'S2',
      '遮罩内顶栏/底栏未越界视口',
      open.barVisible && open.barInViewport && open.footerVisible && open.footerInViewport,
      `bar=${fmtRect(open.barRect)} footer=${fmtRect(open.footerRect)}`,
    );
    assert(
      'S2',
      '顶栏包含「取消」「发布」文本',
      open.barText.includes('取消') &&
        open.barText.includes('发布') &&
        open.backText === '取消' &&
        open.submitText.includes('发布'),
      `back="${open.backText}" submit="${open.submitText}"`,
    );
    assert(
      'S2',
      '.post-title-input 可见（标题输入框）',
      open.titleVisible,
      `<${open.titleTag}> ${fmtRect(open.titleRect)}`,
    );
    assert(
      'S2',
      '.post-content-input 可见（正文富输入框）',
      open.contentVisible,
      `<${open.contentTag}> contenteditable=${open.contentEditable} ${fmtRect(open.contentRect)}`,
    );
    assert(
      'S2',
      '底部工具条可见（.editor-footer / .composer-actions）',
      open.footerVisible && open.actionsVisible,
      `footer=${fmtRect(open.footerRect)} actions=${open.actionsVisible}`,
    );

    await mkdirSync(SHOT_DIR, { recursive: true });
    const shotEmpty = path.join(SHOT_DIR, 'composer-mobile-empty.png');
    await page.screenshot({ path: shotEmpty }).catch(() => {});
    console.log(`  SHOT  ${path.relative(ROOT, shotEmpty)}`);

    // 填充：标题走 .fill（触发 input），正文是 contenteditable → 聚焦后 insertText
    await page
      .locator('.post-title-input')
      .fill(TITLE_TEXT)
      .catch(() => {});
    await page
      .locator('.post-content-input')
      .click()
      .catch(() => {});
    await page.keyboard.insertText(CONTENT_TEXT).catch(() => {});
    await page.waitForTimeout(500);

    const filled = await page.evaluate(`(() => {${PAGE_HELPERS}
      const title = document.querySelector('.post-title-input');
      const content = document.querySelector('.post-content-input');
      const titleCount = document.querySelector('.composer-title-count');
      const charCount = document.querySelector('.composer-char-count');
      return {
        titleValue: title ? title.value : null,
        contentText: content ? content.innerText.trim() : '',
        titleCountText: titleCount ? titleCount.innerText.trim() : '',
        titleCountVisible: __visible(titleCount),
        charCountText: charCount ? charCount.innerText.trim() : '',
        charCountVisible: __visible(charCount),
      };
    })()`);

    assert('S2', '标题值生效', filled.titleValue === TITLE_TEXT, `value="${filled.titleValue}"`);
    assert(
      'S2',
      '正文值生效',
      filled.contentText === CONTENT_TEXT,
      `len=${filled.contentText.length}/${CONTENT_TEXT.length}`,
    );
    assert(
      'S2',
      '标题计数器出现',
      filled.titleCountVisible && /^\d+\/\d+$/.test(filled.titleCountText),
      `"${filled.titleCountText}"`,
    );
    assert(
      'S2',
      '正文计数器出现',
      filled.charCountVisible && /^\d+\s*字$/.test(filled.charCountText),
      `"${filled.charCountText}"`,
    );

    const shotFilled = path.join(SHOT_DIR, 'composer-mobile-filled.png');
    await page.screenshot({ path: shotFilled }).catch(() => {});
    console.log(`  SHOT  ${path.relative(ROOT, shotFilled)}`);

    /* 暗色：走**真实暗色用户路径** —— 只改 html[data-theme] 不会触发 theme-manager 的
       ensureThemeCSS('dark') 按需加载 dark-mode.css / forum-dark.css，测到的是「半暗」态
       （曾实测：发布按钮退到 #fff 白底白字、遮罩走的是 replies-responsive 的兜底色）。
       这里写 localStorage `boh-theme=dark` 后 reload，让 theme-manager.init() 自己套主题并加载暗色 CSS； */
    await page.evaluate(() => localStorage.setItem('boh-theme', 'dark'));
    await page.reload({ waitUntil: 'load', timeout: 30000 }).catch(() => {});
    await waitForApp(page);
    await ensureLogin(page);
    const darkCssLoaded = await page
      .waitForFunction(
        () =>
          document.documentElement.getAttribute('data-theme') === 'dark' &&
          [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) =>
            /\/dark-mode-[^/]+\.css$/.test(l.href || ''),
          ),
        null,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    await page.waitForTimeout(1200);

    // 重开遮罩并填入同内容（刷新会丢会话态）
    const darkFab = page.locator('.mobile-compose-fab').first();
    await darkFab.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    await darkFab.click().catch(() => {});
    await page
      .waitForSelector('.mobile-composer-overlay', { state: 'visible', timeout: 8000 })
      .catch(() => {});
    await page.waitForTimeout(600);
    await ensureLogin(page);
    await page
      .locator('.post-title-input')
      .fill(TITLE_TEXT)
      .catch(() => {});
    await page
      .locator('.post-content-input')
      .click()
      .catch(() => {});
    await page.keyboard.insertText(CONTENT_TEXT).catch(() => {});
    await page.waitForTimeout(400);

    const dark = await page.evaluate(`(() => {${PAGE_HELPERS}
      const parseRgb = (value) => {
        const m = /rgba?\\(([^)]+)\\)/.exec(value || '');
        if (!m) return null;
        const p = m[1].split(',').map((v) => parseFloat(v));
        return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
      };
      const brightness = (c) => (c ? c.r * 0.299 + c.g * 0.587 + c.b * 0.114 : null);
      const overlay = document.querySelector('.mobile-composer-overlay');
      const cs = overlay ? getComputedStyle(overlay) : null;
      const bg = cs ? parseRgb(cs.backgroundColor) : null;
      const fg = cs ? parseRgb(cs.color) : null;
      const submit = document.querySelector('.mobile-composer-submit');
      const submitCs = submit ? getComputedStyle(submit) : null;
      const submitBg = submitCs ? parseRgb(submitCs.backgroundColor) : null;
      const submitFg = submitCs ? parseRgb(submitCs.color) : null;
      const title = document.querySelector('.post-title-input');
      const content = document.querySelector('.post-content-input');
      return {
        dataTheme: document.documentElement.getAttribute('data-theme'),
        bgRaw: cs ? cs.backgroundColor : '',
        fgRaw: cs ? cs.color : '',
        bgBrightness: brightness(bg),
        bgAlpha: bg ? bg.a : 0,
        submitBgRaw: submitCs ? submitCs.backgroundColor : '',
        submitFgRaw: submitCs ? submitCs.color : '',
        submitBgBrightness: brightness(submitBg),
        submitFgBrightness: brightness(submitFg),
        titleVisible: __visible(title),
        contentVisible: __visible(content),
      };
    })()`);

    assert(
      'S2',
      '暗色主题 CSS 已按需加载（dark-mode-*.css，theme-manager 真实路径）',
      darkCssLoaded && dark.dataTheme === 'dark',
      `cssLoaded=${darkCssLoaded} data-theme=${dark.dataTheme}`,
    );
    assert(
      'S2',
      '暗色遮罩背景为深色实底（亮度 < 80 且 alpha ≥ 0.95）',
      dark.bgBrightness !== null && dark.bgAlpha >= 0.95 && dark.bgBrightness < 80,
      `bg=${dark.bgRaw} brightness=${dark.bgBrightness === null ? 'null' : dark.bgBrightness.toFixed(1)} color=${dark.fgRaw}`,
    );
    assert(
      'S2',
      '暗色下标题/正文仍可见',
      dark.titleVisible && dark.contentVisible,
      `title=${dark.titleVisible} content=${dark.contentVisible}`,
    );
    assert(
      'S2',
      '暗色下「发布」按钮可读（底色与字色亮度差 ≥ 120）',
      dark.submitBgBrightness !== null &&
        dark.submitFgBrightness !== null &&
        Math.abs(dark.submitBgBrightness - dark.submitFgBrightness) >= 120,
      `bg=${dark.submitBgRaw} color=${dark.submitFgRaw}`,
    );

    const shotDark = path.join(SHOT_DIR, 'composer-mobile-dark.png');
    await page.screenshot({ path: shotDark }).catch(() => {});
    console.log(`  SHOT  ${path.relative(ROOT, shotDark)}`);

    assertSceneErrors('S2', tracker);
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function main() {
  mkdirSync(SHOT_DIR, { recursive: true });
  const buildId = await fetchBuildId();
  console.log(
    `[probe] BASE=${BASE} shotDir=${path.relative(ROOT, SHOT_DIR)} buildId=${buildId || '(dev)'}`,
  );

  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
  });
  try {
    await runDesktopScene(browser, buildId);
    await runMobileComposerScene(browser, buildId);
  } finally {
    await browser.close().catch(() => {});
  }
}

main()
  .catch((e) => {
    failed += 1;
    console.error('[probe-visual-key-states] 未预期异常：', e?.stack || e);
  })
  .finally(() => {
    console.log(`\n=== probe-visual-key-states: ${passed} PASS / ${failed} FAIL ===`);
    process.exitCode = failed > 0 ? 1 : 0;
  });
