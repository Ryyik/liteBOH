#!/usr/bin/env node
/**
 * probe-boh-card.mjs — plans/045 D2/D3：DashboardStat 首迁与默认 BohCard 守卫。
 *
 * 真源是 probe-admin-drawer-fix.mjs 的 admin 登录 + PostgREST mock 口径：
 * 等启动期会话检查放完再注 pinia，不种 auth token，不写真实库。
 * BohCard preserve 必须仍是 .g-overview-stats 的直接 article 子节点，
 * 亮/暗计算样式对齐 D2 迁移前基线；反证注入 boh-card 后守卫必须拒绝。
 * D3 在真实 app 浏览器上下文动态挂载默认 BohCard（不新增产品 story page），
 * 核对液态玻璃材质、无包装 DOM、普通 hover 与 reduced-motion 直切。
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:5173';
const OUT = 'debug-screenshots/boh-card';
const UUID = '3f9d5c1e-8a2b-4c7d-9e0f-1a2b3c4d5e6f';
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

const DEFAULT_CARD_BASELINE = {
  light: { background: 'rgba(255, 255, 255, 0.72)', radius: '16px' },
  dark: { background: 'rgba(0, 0, 0, 0.72)', radius: '16px' },
};

const BASELINE = {
  light: {
    background: 'rgba(255, 255, 255, 0.62)',
    color: 'rgb(14, 17, 21)',
    border: '1px solid rgb(235, 235, 235)',
    radius: '12px',
    padding: '19.2px',
    shadow: 'rgba(255, 255, 255, 0.55) 0px 1px 0px 0px inset',
    disabledBackground: 'rgb(239, 241, 244)',
    disabledColor: 'rgb(127, 141, 159)',
  },
  dark: {
    background: 'rgba(29, 29, 28, 0.66)',
    color: 'rgb(239, 241, 244)',
    border: '1px solid rgb(29, 29, 28)',
    radius: '12px',
    padding: '19.2px',
    shadow: 'rgba(255, 255, 255, 0.08) 0px 1px 0px 0px inset',
    disabledBackground: 'rgb(56, 56, 56)',
    disabledColor: 'rgb(148, 148, 148)',
  },
};

const setupRoutes = async (page) => {
  // 一条 REST 路由内分流 RPC / profiles / 表查询，避免 catch-all 逆序匹配 shadow RPC。
  await page.route('**/rest/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/rest/v1/rpc/')) {
      const body = url.includes('get_unread_notification_count') ? { count: 0 } : {};
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
      return;
    }
    const isProfiles = url.includes('/rest/v1/profiles');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'content-range': isProfiles ? '0-0/1' : '0-0/0',
        'access-control-expose-headers': 'Content-Range',
      },
      body: JSON.stringify(
        isProfiles
          ? [{ id: UUID, username: 'probe_admin', points: 0, role: 'admin', avatar_url: null }]
          : [],
      ),
    });
  });
  await page.route('**/functions/v1/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false}' });
  });
};

const openOverview = async (page) => {
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(3000); // 启动期会话检查放完后再伪造登录
  await page.evaluate((uid) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const state = pinia.state.value.auth;
    state.isLoggedIn = true;
    state.isInitialized = true;
    if (state.userInfo) {
      Object.assign(state.userInfo, {
        username: 'probe_admin',
        id: uid,
        role: 'admin',
        avatarUrl: '',
      });
    }
  }, UUID);
  await page.evaluate(() => {
    location.hash = '#/admin/data-management?section=overview';
  });
  await page.waitForSelector('.admin-shell', { timeout: 30000 });
  await page.waitForFunction(
    () => document.querySelectorAll('.g-overview-stats > .stat-card-wrap').length === 4,
    null,
    { timeout: 30000 },
  );
  await page.waitForTimeout(500);
};

const readCards = (page) =>
  page.evaluate(() => {
    const read = (card) => {
      if (!card) return null;
      const style = getComputedStyle(card);
      const rect = card.getBoundingClientRect();
      return {
        tag: card.tagName,
        classes: [...card.classList],
        parentClass: card.parentElement?.className || '',
        directChild: card.parentElement?.classList.contains('g-overview-stats'),
        background: style.backgroundColor,
        color: style.color,
        border: style.border,
        radius: style.borderRadius,
        padding: style.padding,
        shadow: style.boxShadow,
        display: style.display,
        gap: style.gap,
        transform: style.transform,
        cursor: style.cursor,
        left: rect.left,
        right: rect.right,
      };
    };
    return {
      normal: read(document.querySelector('.stat-card-wrap:not(.interactive):not(.disabled)')),
      disabled: read(document.querySelector('.stat-card-wrap.disabled')),
      interactive: read(document.querySelector('.stat-card-wrap.interactive:not(.disabled)')),
      count: document.querySelectorAll('.g-overview-stats > .stat-card-wrap').length,
      wrapped: [...document.querySelectorAll('.g-overview-stats > :not(.stat-card-wrap)')].length,
      theme: document.querySelector('.data-management-page')?.dataset.theme || '',
      viewport: window.innerWidth,
      htmlWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
    };
  });

const collectPreserveCardViolations = (cards, theme) => {
  const card = cards.normal;
  const expected = BASELINE[theme];
  const violations = [];
  if (
    !card ||
    card.tag !== 'ARTICLE' ||
    !card.directChild ||
    !card.classes.includes('g-card') ||
    !card.classes.includes('stat-card-wrap') ||
    cards.count !== 4 ||
    cards.wrapped !== 0
  ) {
    violations.push('preserve-structure');
  }
  if (card?.classes.includes('boh-card') || card?.classes.includes('liquid-glass')) {
    violations.push('preserve-kit-class');
  }
  const mismatches = card
    ? Object.entries({
        background: expected.background,
        color: expected.color,
        border: expected.border,
        radius: expected.radius,
        padding: expected.padding,
        shadow: expected.shadow,
      })
        .filter(([key, value]) => card[key] !== value)
        .map(([key, value]) => `${key}: ${card[key]} != ${value}`)
    : ['card missing'];
  if (mismatches.length > 0) violations.push('preserve-visual');
  return { card, violations, mismatches };
};

const auditNormal = (page, tag, theme) => {
  return readCards(page).then((cards) => {
    const { card, violations, mismatches } = collectPreserveCardViolations(cards, theme);
    check(
      `${tag} preserve 是直接 ARTICLE 根且保留宿主类`,
      !violations.includes('preserve-structure') && !violations.includes('preserve-kit-class'),
      JSON.stringify({ card, violations }),
    );
    check(
      `${tag} ${theme} .g-card 计算样式零变化`,
      mismatches.length === 0,
      mismatches.join(' | '),
    );
    check(
      `${tag} display=grid / gap=2px`,
      card?.display === 'grid' && card?.gap === '2px',
      `display=${card?.display} gap=${card?.gap}`,
    );
    check(`${tag} 页面主题真源=${theme}`, cards.theme === theme, `pageTheme=${cards.theme}`);
    const overflow = Math.max(cards.htmlWidth, cards.bodyWidth) - cards.viewport;
    check(
      `${tag} 无横向溢出`,
      overflow <= 1 && card.right <= cards.viewport + 1,
      `viewport=${cards.viewport} html=${cards.htmlWidth} body=${cards.bodyWidth} cardRight=${card?.right}`,
    );
    return cards;
  });
};

const auditInteractiveHover = async (page, tag) => {
  const before = (await readCards(page)).interactive;
  const card = page.locator('.stat-card-wrap.interactive').first();
  await card.hover();
  await page.waitForTimeout(300);
  const after = (await readCards(page)).interactive;
  await page.screenshot({ path: `${OUT}/${tag}-interactive-hover.png` });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(250);
  check(
    `${tag} interactive hover 保留宿主描边与 -1px 抬升`,
    before?.transform === 'none' &&
      after?.transform === 'matrix(1, 0, 0, 1, 0, -1)' &&
      after?.border === '1px solid rgb(0, 113, 227)' &&
      after?.cursor === 'pointer',
    `before=${before?.transform}/${before?.border} after=${after?.transform}/${after?.border}`,
  );
};

const auditDisabled = async (page, tag, theme) => {
  const card = page.locator('.stat-card-wrap:not(.interactive)').first();
  const originalClass = await card.getAttribute('class');
  try {
    await card.evaluate((element) => element.classList.add('disabled'));
    await page.waitForTimeout(250);
    const disabled = (await readCards(page)).disabled;
    const expected = BASELINE[theme];
    check(
      `${tag} disabled 保留 .g-card 禁用视觉与几何`,
      disabled?.background === expected.disabledBackground &&
        disabled?.color === expected.disabledColor &&
        disabled?.cursor === 'not-allowed' &&
        disabled?.radius === expected.radius &&
        disabled?.padding === expected.padding &&
        disabled?.border === expected.border &&
        disabled?.shadow === expected.shadow,
      JSON.stringify(disabled),
    );
  } finally {
    await card.evaluate((element, value) => {
      element.className = value;
    }, originalClass);
    await page.waitForTimeout(250);
  }
  check(
    `${tag} disabled 临时 mutation 已撤销`,
    !(await card.getAttribute('class'))?.includes('disabled'),
  );
};

const auditReverseProof = async (page, tag, theme) => {
  const card = page.locator('.stat-card-wrap:not(.interactive)').first();
  const originalClass = await card.getAttribute('class');
  let proof;
  try {
    await card.evaluate((element) => element.classList.add('boh-card'));
    const validation = collectPreserveCardViolations(await readCards(page), theme);
    proof = {
      guardWouldFail: validation.violations.length > 0,
      violations: validation.violations,
      mismatches: validation.mismatches,
    };
  } finally {
    await card.evaluate((element, value) => {
      element.className = value;
    }, originalClass);
  }
  await page.waitForTimeout(250);
  check(
    `${tag} 反证：注入 boh-card 会触发守卫`,
    proof.guardWouldFail && proof.violations.includes('preserve-kit-class'),
    JSON.stringify(proof),
  );
  check(
    `${tag} 反证 mutation 未留在产品 DOM`,
    !(await card.getAttribute('class'))?.includes('boh-card') &&
      (await readCards(page)).normal?.radius === '12px',
  );
};

const readDefaultCardMotion = (page) =>
  page.locator('#d3-boh-card-host > article').evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      transform: style.transform,
      transition: style.transition,
      transitionProperty: style.transitionProperty,
    };
  });

const auditDefaultCard = async (page, tag, theme) => {
  const mounted = await page.evaluate(async () => {
    const [{ createApp, h, nextTick }, { default: BohCard }] = await Promise.all([
      import('/node_modules/.vite/deps/vue.js'),
      import('/src/components/ui/BohCard.vue'),
    ]);
    const host = document.createElement('div');
    host.id = 'd3-boh-card-host';
    host.style.cssText = 'position:fixed;left:64px;top:160px;width:360px;z-index:2147483000';
    document.body.append(host);
    const app = createApp({
      render: () =>
        h(BohCard, null, {
          default: () =>
            h('div', { style: 'padding:24px;font:16px/1.5 system-ui' }, '默认 BohCard'),
        }),
    });
    // app 引用只挂在临时探针节点上，finally 统一卸载并摘除，不进产品全局。
    host.__d3BohCardApp = app;
    app.mount(host);
    await nextTick();
    const root = host.firstElementChild;
    const style = getComputedStyle(root);
    const text = root.querySelector('div');
    return {
      tag: root.tagName,
      classes: [...root.classList],
      hostChildren: host.children.length,
      textParentIsRoot: text?.parentElement === root,
      background: style.backgroundColor,
      radius: style.borderRadius,
      backdropFilter: style.backdropFilter,
    };
  });

  check(
    `${tag} 默认 BohCard 根保留 boh-card + liquid-glass`,
    mounted.classes.includes('boh-card') && mounted.classes.includes('liquid-glass'),
    mounted.classes.join(' '),
  );
  const expected = DEFAULT_CARD_BASELINE[theme];
  check(
    `${tag} 默认 BohCard ${theme} 计算材质=液态背景/16px 圆角`,
    mounted.background === expected.background &&
      mounted.radius === expected.radius &&
      mounted.backdropFilter.includes('blur('),
    `background=${mounted.background} radius=${mounted.radius} filter=${mounted.backdropFilter}`,
  );
  check(
    `${tag} 默认 BohCard 无额外包装且内容直接落根`,
    mounted.tag === 'ARTICLE' && mounted.hostChildren === 1 && mounted.textParentIsRoot,
    JSON.stringify(mounted),
  );

  const card = page.locator('#d3-boh-card-host > article');
  try {
    await card.hover();
    await page.waitForTimeout(300);
    const normal = await readDefaultCardMotion(page);
    check(
      `${tag} 默认 BohCard 普通 hover 抬升 -2px`,
      normal.transform === 'matrix(1, 0, 0, 1, 0, -2)',
      JSON.stringify(normal),
    );
    await page.locator('#d3-boh-card-host').screenshot({
      path: `${OUT}/${tag}-default-card.png`,
    });

    if (tag === 'desktop-light') {
      await page.mouse.move(0, 0);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const before = await readDefaultCardMotion(page);
      await card.hover();
      await page.waitForTimeout(150);
      const after = await readDefaultCardMotion(page);
      const reduced = await page.evaluate(
        () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
      check(
        `${tag} reduced-motion hover 无 transform/transition`,
        reduced &&
          before.transform === 'none' &&
          after.transform === 'none' &&
          before.transitionProperty === 'none' &&
          after.transitionProperty === 'none',
        `reduced=${reduced} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`,
      );
      await page.locator('#d3-boh-card-host').screenshot({
        path: `${OUT}/${tag}-default-card-reduced-motion.png`,
      });
    }
  } finally {
    await page.mouse.move(0, 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => {
      const host = document.querySelector('#d3-boh-card-host');
      host?.__d3BohCardApp?.unmount();
      host?.remove();
    });
  }
  check(
    `${tag} 默认 BohCard 临时挂载已清理`,
    (await page.locator('#d3-boh-card-host').count()) === 0,
  );
};

const SCENARIOS = [
  { tag: 'desktop-light', theme: 'light', viewport: { width: 1440, height: 900 } },
  { tag: 'desktop-dark', theme: 'dark', viewport: { width: 1440, height: 900 } },
  { tag: 'portrait-light', theme: 'light', viewport: { width: 390, height: 844 } },
];

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

try {
  for (const scenario of SCENARIOS) {
    const context = await browser.newContext({
      viewport: scenario.viewport,
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
    });
    await context.addInitScript(
      (theme) => localStorage.setItem('boh-theme', theme),
      scenario.theme,
    );
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error.message).slice(0, 180)));
    try {
      await setupRoutes(page);
      await openOverview(page);
      await auditNormal(page, scenario.tag, scenario.theme);
      await page.screenshot({ path: `${OUT}/${scenario.tag}.png`, fullPage: true });
      if (scenario.tag === 'desktop-light') {
        await auditInteractiveHover(page, scenario.tag);
        await auditDisabled(page, scenario.tag, scenario.theme);
        await auditReverseProof(page, scenario.tag, scenario.theme);
      }
      if (scenario.tag === 'desktop-dark') {
        await auditDisabled(page, scenario.tag, scenario.theme);
      }
      if (scenario.tag.startsWith('desktop-')) {
        await auditDefaultCard(page, scenario.tag, scenario.theme);
      }
      check(`${scenario.tag} 无 JS pageerror`, pageErrors.length === 0, pageErrors.join(' | '));
    } catch (error) {
      check(`${scenario.tag} 流程`, false, String(error.message).slice(0, 240));
      await page.screenshot({ path: `${OUT}/${scenario.tag}-failure.png` }).catch(() => {});
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

const passCount = results.filter((result) => result.pass).length;
console.log(`\n${passCount}/${results.length} PASS`);
process.exit(passCount === results.length ? 0 : 1);
