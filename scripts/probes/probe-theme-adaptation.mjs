/**
 * probe-theme-adaptation.mjs — 自定义主题全站 token 生效探针（2026-11-20）
 *
 * 目标不是逐页视觉验收，而是钉住「用户切到 home-cat / anniversary-mc 后，
 * 页面底和玻璃面确实跟着主题走」这条链路，防止 token 层被后续页面级规则盖回亮色。
 *
 * 覆盖：2 主题 × 4 个公开页（首页 / 论坛 / 资讯 / 商城）。
 * 断言：data-theme、body 底色、--boh-page-bg、--liquid-bg、页面根、零 pageerror；
 *       页面存在 .liquid-glass 时再核对它的 computed 底色 == --liquid-bg。
 * D3：每页再取一个稳定可见文本，用 computed color + 祖先背景合成执行 WCAG
 *       4.5:1 对比度检查；主题刻意隐藏目标时记 SKIP，绝不伪造成 PASS。
 *
 * ⚠️ 不覆盖需要登录的消息 / Cloud+ / 个人主页；那些页由 043 的阶段 2–3 记录里的
 *    Playwright 实测覆盖，后续若要把本探针扩到登录态，按 AI-ENV 的 pinia 注入口径做，
 *    不要种 sb-*-auth-token 当登录。
 *
 * 用法（先起 dev server，默认 http://localhost:5173）：
 *   node scripts/probes/probe-theme-adaptation.mjs
 *   node scripts/probes/probe-theme-adaptation.mjs http://[::1]:5173
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://localhost:5173';

const THEMES = {
  'home-cat': {
    pageBg: 'rgb(255, 253, 248)',
    pageToken: '#fffdf8',
    liquidToken: 'hsla(0,0%,100%,.78)',
  },
  'anniversary-mc': {
    pageBg: 'rgb(233, 238, 227)',
    pageToken: '#e9eee3',
    liquidToken: 'hsla(47,69%,95%,.96)',
  },
};

const PAGES = [
  {
    path: '/#/',
    label: 'home',
    root: '.home',
    gate: true,
    contrast: { selector: '.toolbar-hero-pill', label: '问博莱克', allowHiddenSkip: true },
  },
  {
    path: '/#/forum',
    label: 'forum',
    root: '.forum-page',
    gate: true,
    contrast: { selector: '.toolbar-hero-pill', label: '问博莱克', allowHiddenSkip: true },
  },
  {
    path: '/#/newsroom',
    label: 'newsroom',
    root: '.newsroom-page',
    gate: false,
    contrast: { selector: '.news-title', label: '资讯标题' },
  },
  {
    path: '/#/shop',
    label: 'shop',
    root: '.store-page',
    gate: false,
    contrast: { selector: '.store-head h1', label: '周边标题' },
  },
];

const norm = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const failures = [];
const counts = {
  legacy: { total: 0, pass: 0, skip: 0 },
  contrast: { total: 0, pass: 0, skip: 0 },
};
const check = (name, ok, detail, status = ok ? 'pass' : 'fail', scope = 'legacy') => {
  counts[scope].total += 1;
  if (status === 'pass') counts[scope].pass += 1;
  if (status === 'skip') counts[scope].skip += 1;
  console.log(`${status.toUpperCase().padEnd(4)} ${name} -- ${detail}`);
  if (status === 'fail') failures.push(`${name}: ${detail}`);
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

for (const [theme, expected] of Object.entries(THEMES)) {
  for (const pageInfo of PAGES) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript((t) => {
      try {
        localStorage.setItem('boh-theme', t);
      } catch {
        /* ignore */
      }
    }, theme);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 160)));

    await page.goto(`${BASE}${pageInfo.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page
      .waitForFunction((t) => document.documentElement.getAttribute('data-theme') === t, theme, {
        timeout: 15000,
      })
      .catch(() => {});
    await page.waitForSelector(pageInfo.root, { timeout: 20000 }).catch(() => {});
    if (pageInfo.gate) {
      await page.evaluate(() => document.querySelector('.home-gate-skip')?.click());
      await page.waitForTimeout(2600);
    }
    await page.waitForTimeout(800);

    const snapshot = await page.evaluate((rootSelector) => {
      const root = document.querySelector(rootSelector);
      const glass = document.querySelector('.liquid-glass');
      const html = getComputedStyle(document.documentElement);
      // 把 token 归一成 computed 颜色（hsla(...) → rgba(...)），
      // 否则 token 原串与 glass 的 backgroundColor 永远对不上。
      const probe = document.createElement('span');
      probe.style.color = html.getPropertyValue('--liquid-bg');
      document.body.appendChild(probe);
      const liquidColor = getComputedStyle(probe).color;
      probe.remove();
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        pageToken: html.getPropertyValue('--boh-page-bg').trim(),
        liquidToken: html.getPropertyValue('--liquid-bg').trim(),
        liquidColor,
        rootPresent: !!root,
        glassBg: glass ? getComputedStyle(glass).backgroundColor : null,
      };
    }, pageInfo.root);

    const prefix = `${theme}/${pageInfo.label}`;
    check(`${prefix} data-theme`, snapshot.theme === theme, `got ${snapshot.theme}`);
    check(
      `${prefix} body bg`,
      norm(snapshot.bodyBg) === norm(expected.pageBg),
      `got ${snapshot.bodyBg} want ${expected.pageBg}`,
    );
    check(
      `${prefix} page token`,
      norm(snapshot.pageToken) === norm(expected.pageToken),
      `got ${JSON.stringify(snapshot.pageToken)} want ${expected.pageToken}`,
    );
    check(
      `${prefix} liquid token`,
      norm(snapshot.liquidToken) === norm(expected.liquidToken),
      `got ${JSON.stringify(snapshot.liquidToken)} want ${expected.liquidToken}`,
    );
    check(`${prefix} page root`, snapshot.rootPresent, pageInfo.root);
    if (snapshot.glassBg) {
      check(
        `${prefix} glass surface`,
        norm(snapshot.glassBg) === norm(snapshot.liquidColor),
        `got ${snapshot.glassBg} want ${snapshot.liquidColor}`,
      );
    }
    check(`${prefix} no pageerror`, pageErrors.length === 0, pageErrors.join(' | ') || 'none');

    const contrast = await page.evaluate(({ selector, allowHiddenSkip }) => {
      const parseColor = (value) => {
        const match = String(value).match(/^rgba?\(([^)]+)\)$/);
        if (!match) return null;
        const channels = match[1].includes(',')
          ? match[1].split(',').map(Number)
          : match[1].replace('/', ' ').trim().split(/\s+/).map(Number);
        const [r, g, b, a = 1] = channels;
        return [r, g, b, a];
      };
      const composite = (fg, bg) => [
        fg[0] * fg[3] + bg[0] * (1 - fg[3]),
        fg[1] * fg[3] + bg[1] * (1 - fg[3]),
        fg[2] * fg[3] + bg[2] * (1 - fg[3]),
        1,
      ];
      const luminance = ([r, g, b]) => {
        const linear = (value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      };
      const ratio = (fg, bg) => {
        const first = luminance(fg);
        const second = luminance(bg);
        return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
      };
      const isVisible = (element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        if (
          rect.bottom <= 0 ||
          rect.top >= innerHeight ||
          rect.right <= 0 ||
          rect.left >= innerWidth
        )
          return false;
        let node = element;
        let opacity = 1;
        while (node) {
          const style = getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          opacity *= Number(style.opacity);
          node = node.parentElement;
        }
        if (opacity <= 0.01) return false;
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        return element === hit || element.contains(hit);
      };

      const matches = [...document.querySelectorAll(selector)];
      const element = matches.find(isVisible);
      if (!element) {
        const bar = matches[0]?.closest('.toolbar-hero-bar');
        const anniversarySkin = document.querySelector('.forum-page')?.dataset.anniversarySkin;
        const intentionallyHidden =
          allowHiddenSkip &&
          matches.length > 0 &&
          anniversarySkin === 'active' &&
          bar &&
          getComputedStyle(bar).display === 'none' &&
          matches.every((match) => !isVisible(match));
        return {
          status: intentionallyHidden ? 'skip' : 'fail',
          reason: intentionallyHidden
            ? 'anniversary-mc 皮肤刻意隐藏 .toolbar-hero-bar；本页无可见目标'
            : matches.length === 0
              ? `稳定选择器不存在：${selector}`
              : `选择器存在但无可见文本：${selector}`,
        };
      }

      const text = element.textContent.trim();
      if (!text) return { status: 'fail', reason: `目标文本为空：${selector}` };
      const style = getComputedStyle(element);
      const foreground = parseColor(style.color);
      if (!foreground) {
        return { status: 'fail', reason: `前景色无法解析：${style.color}` };
      }

      const layers = [];
      const backgroundImages = [];
      let node = element;
      let opacity = 1;
      while (node) {
        const nodeStyle = getComputedStyle(node);
        opacity *= Number(nodeStyle.opacity);
        const color = parseColor(nodeStyle.backgroundColor);
        if (!color) {
          return { status: 'fail', reason: `背景色无法解析：${nodeStyle.backgroundColor}` };
        }
        if (nodeStyle.backgroundImage !== 'none') {
          backgroundImages.push(`${node.tagName}.${String(node.className).slice(0, 60)}`);
        }
        layers.push({ color, image: nodeStyle.backgroundImage !== 'none' });
        node = node.parentElement;
      }

      // 只有不透明前景叠在图像上时，黑/白终极底色才能包住真实对比度范围。
      // 半透明前景或祖先 opacity 会让最终合成色依赖未知图像，不能再声称保守下界。
      if (backgroundImages.length > 0 && (foreground[3] < 1 || opacity < 1)) {
        return {
          status: 'fail',
          reason: `图像背景上的半透明内容无法可靠给出对比度下界（前景 alpha=${foreground[3]}，祖先 opacity=${opacity}）`,
          backgroundImages,
        };
      }

      // 背景图无法用单一 computed color 代表：以黑/白终极底色包住其可能范围，
      // 再按外→内合成半透明层。阈值检查的是保守下界，避免把渐变当纯色假绿。
      let backgrounds = [
        [0, 0, 0, 1],
        [255, 255, 255, 1],
      ];
      for (const layer of layers.reverse()) {
        backgrounds = layer.image
          ? backgrounds.flatMap((bg) => [
              composite(layer.color, bg),
              [0, 0, 0, 1],
              [255, 255, 255, 1],
            ])
          : backgrounds.map((bg) => composite(layer.color, bg));
      }
      const ratios = backgrounds.map((bg) => {
        const fg = composite(
          [foreground[0], foreground[1], foreground[2], foreground[3] * opacity],
          bg,
        );
        return ratio(fg, bg);
      });
      const minimum = Math.min(...ratios);
      const maximum = Math.max(...ratios);
      return {
        status: minimum >= 4.5 ? 'pass' : 'fail',
        text: text.slice(0, 40),
        foreground: style.color,
        opacity,
        minimum,
        maximum,
        backgroundImages,
      };
    }, pageInfo.contrast);
    const contrastPrefix = `${prefix} WCAG ${pageInfo.contrast.label}`;
    const contrastDetail =
      contrast.status === 'skip' || (contrast.status === 'fail' && contrast.reason)
        ? contrast.reason
        : `text=${JSON.stringify(contrast.text)} fg=${contrast.foreground} opacity=${contrast.opacity} ratio=${contrast.minimum.toFixed(2)}–${contrast.maximum.toFixed(2)}:1 threshold=4.5:1 backgroundImages=${contrast.backgroundImages.length}`;
    check(
      `${contrastPrefix} ≥4.5:1`,
      contrast.status === 'pass',
      contrastDetail,
      contrast.status,
      'contrast',
    );

    await page.screenshot({
      path: `debug-screenshots/theme-adaptation-${theme}-${pageInfo.label}.png`,
      fullPage: false,
    });
    await context.close();
  }
}

await browser.close();
const total = counts.legacy.total + counts.contrast.total;
const passCount = counts.legacy.pass + counts.contrast.pass;
const skipCount = counts.legacy.skip + counts.contrast.skip;
console.log(
  `\n${passCount}/${total} PASS (${skipCount} SKIP; legacy ${counts.legacy.pass}/${counts.legacy.total}, contrast ${counts.contrast.pass}/${counts.contrast.total} + ${counts.contrast.skip} SKIP)`,
);
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n${failures.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log('All executed theme adaptation checks passed; SKIPs are listed above.');
}
