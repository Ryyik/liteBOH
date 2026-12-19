#!/usr/bin/env node
// RETIRED(053): /ai-chat 已换 V2；等价覆盖见 probe-aichat-v2.mjs
/**
 * probe-bolek-token-scope.mjs — 博莱克设计令牌「不许泄漏到全站」守卫探针（2026-12-11）
 *
 * ## 背景（事故级，报告 `docs/reports/2026-12/2026-12-10-CSS冲突与减法清单.md` §1.1）
 *
 * `BolekMain.vue` 用**非 scoped** 的 `<style src="./styles/tokens.css">` 注入令牌。
 * 该文件曾经把整块令牌定义在 `:root` 上，而 `/ai-chat` 是懒加载路由、`<style>` 注入后
 * **不会卸载** ⇒ 只要访问过一次博莱克，全站同名令牌就被永久改写。最坏的是
 * `--boh-accent`：全局真源（`src/styles/common/tokens.css:231`）是品牌蓝 #0071e3，
 * 博莱克把它改成近黑 #0a0a0a（浅色）/ 近白 #f5f5f5（暗色），而全站有 413 处
 * `var(--boh-accent)` 消费（登录弹窗 / 玻璃别名 / Hero / 消息暗色 / unified-nav…）。
 * `data-boh-theme` 原先离开博莱克也不会被清（`useBohShell` 只写不删；2026-12-11 起按
 * 宿主计数在最后一个宿主离场时清理）。
 *
 * 修法：令牌作用域收进 `.bolek-page`（+ body 下 Teleport 出去的 `.boh-sidebar` 根），
 * 暗色块用 `:root[data-boh-theme='dark'] .bolek-page`。两块放在 `@layer bolek-tokens`，
 * 让未分层的站点声明（`[data-theme="dark"]` 直接声明在 `.bolek-page` 上）继续按
 * 改动前的实际值生效 —— 这是 /ai-chat 视觉 A/B 0.000% 的前提（见 tokens.css 文件头）。
 *
 * ## 断言（A–F，共 11 条）
 *
 *   A  访问 /ai-chat **之前**：documentElement `--boh-accent` === #0071e3
 *   B  进入 /ai-chat 后：`.bolek-page` `--boh-accent` === #0a0a0a；且发送键实底 =
 *      rgb(10,10,10)（证明令牌真被页面消费，不是只读了一个变量）
 *   C  `<html data-boh-theme='dark'>`：`.bolek-page` `--boh-accent` === #f5f5f5、
 *      `--boh-bg-page` / `--boh-text-1` 跟着翻转；**documentElement 仍是 #0071e3**
 *      （暗色块只作用于博莱克宿主，不许再泄漏回 :root）
 *   D  返回首页：documentElement `--boh-accent` 仍 === #0071e3（泄漏回归锁）；
 *      且 `data-boh-theme` 已被宿主计数归零清掉（离页清理）
 *   E  访问非博莱克面 `/user-space?tab=settings`：`.gs-icon.is-blue` 的 computed
 *      `color`（规则就是 `color: var(--boh-accent)`）=== #0071e3；页面根解析出的
 *      `--boh-accent` 也是 #0071e3（访问过博莱克之后，站点面不许变黑/变白）
 *   F  全程零 pageerror
 *
 * ## 用法
 *
 *   node scripts/probes/probe-bolek-token-scope.mjs            # 默认 http://localhost:5173
 *   node scripts/probes/probe-bolek-token-scope.mjs http://127.0.0.1:5176
 *   BASE=http://… / BASE_URL=http://… node scripts/probes/probe-bolek-token-scope.mjs
 *
 * ## 反证（判据必须有牙，改修法前先做）
 *
 *   · 把 tokens.css 的浅色块 `:root` 改回（或把 `.bolek-page` 改回 `:root`）：
 *     A 仍绿，**D 与 E 当场红**（首页 / 设置页解析出 #0a0a0a）。
 *   · 只删 `@layer bolek-tokens {}` 包裹：A–F 全绿，但 /ai-chat 暗色 A/B 会漂
 *     （发送键由站点暗色蓝变墨白，856px）—— 那条由人眼 A/B 兜，不在本探针内。
 *   · 删掉 `body > .boh-sidebar`：本探针不红（侧栏是收起态），但 `probe-bolek-shell`
 *     展开侧栏后配色全丢 —— 两条探针互为补充。
 */
import { chromium } from 'playwright';
import { gotoLoggedIn, ensureLogin } from './lib/fake-login.mjs';

const BASE = process.argv[2] || process.env.BASE || process.env.BASE_URL || 'http://localhost:5173';
const BLUE = '#0071e3';
const INK_LIGHT = '#0a0a0a';
const INK_DARK = '#f5f5f5';
const PAGE_BLACK = '#000000';

/** 颜色归一：`rgb(0, 113, 227)` / `#0071e3` / `#000` → 统一 `#rrggbb` 小写。 */
const norm = (raw) => {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  const m = s.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (m)
    return `#${m
      .slice(1, 4)
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join('')}`;
  if (/^#[0-9a-f]{3}$/.test(s))
    return `#${s
      .slice(1)
      .split('')
      .map((c) => c + c)
      .join('')}`;
  return s;
};

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

const readToken = (page, selector, prop) =>
  page.evaluate(
    ({ selector, prop }) => {
      const el = selector === ':root' ? document.documentElement : document.querySelector(selector);
      return el ? getComputedStyle(el).getPropertyValue(prop).trim() : '';
    },
    { selector, prop },
  );

const readColor = (page, selector) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    return el ? getComputedStyle(el).color : '';
  }, selector);

/** 等某个计算值落定（容忍慢网/懒加载），超时不计失败，交给断言判。 */
const settle = async (page, selector, prop, expected, timeout = 9000) =>
  page
    .waitForFunction(
      ({ selector, prop, expected }) => {
        const el =
          selector === ':root' ? document.documentElement : document.querySelector(selector);
        if (!el) return false;
        const v = getComputedStyle(el).getPropertyValue(prop).trim().toLowerCase();
        return v === expected || v.replace(/\s+/g, '') === expected;
      },
      { selector, prop, expected },
      { timeout },
    )
    .catch(() => false);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));

  // ── A：先到首页（**此时从未访问过 /ai-chat**，令牌文件尚未注入）──────────
  await gotoLoggedIn(page, BASE, '/', { settleMs: 1200 });
  const accentBefore = norm(await readToken(page, ':root', '--boh-accent'));
  check(
    'A 访问前首页 :root --boh-accent = 全局品牌蓝',
    accentBefore === BLUE,
    `got ${accentBefore || 'EMPTY'}`,
  );

  // ── B：进入 /ai-chat（懒加载注入令牌），博莱克宿主要拿到墨色 accent ──────
  await page.evaluate(() => (window.location.hash = '#/ai-chat'));
  await page.waitForSelector('.bolek-page', { timeout: 30000 });
  await ensureLogin(page);
  await settle(page, '.bolek-page', '--boh-accent', INK_LIGHT);
  await page.waitForTimeout(400);
  const accentBolek = norm(await readToken(page, '.bolek-page', '--boh-accent'));
  check(
    'B1 /ai-chat .bolek-page --boh-accent = 墨色（令牌作用在自己的宿主上）',
    accentBolek === INK_LIGHT,
    `got ${accentBolek || 'EMPTY'}`,
  );
  const sendBg = norm(
    await page.evaluate(
      () => getComputedStyle(document.querySelector('.boh-send') || document.body).backgroundColor,
    ),
  );
  check(
    'B2 发送键实底 = 墨色（证明 --boh-accent 真被页面消费，不只是变量可读）',
    sendBg === INK_LIGHT,
    `got ${sendBg || 'EMPTY'}`,
  );

  // ── C：博莱克暗色（真实入口是 <html data-boh-theme='dark'>）──────────────
  await page.evaluate(() => document.documentElement.setAttribute('data-boh-theme', 'dark'));
  await settle(page, '.bolek-page', '--boh-accent', INK_DARK);
  await page.waitForTimeout(300);
  const darkAccent = norm(await readToken(page, '.bolek-page', '--boh-accent'));
  const darkBgPage = norm(await readToken(page, '.bolek-page', '--boh-bg-page'));
  const darkText1 = norm(await readToken(page, '.bolek-page', '--boh-text-1'));
  check(
    'C1 暗色 .bolek-page --boh-accent = 墨白',
    darkAccent === INK_DARK,
    `got ${darkAccent || 'EMPTY'}`,
  );
  check(
    'C2 暗色 .bolek-page --boh-bg-page = 纯黑 / --boh-text-1 = 墨白（整套跟着翻）',
    darkBgPage === PAGE_BLACK && darkText1 === INK_DARK,
    `bg=${darkBgPage || 'EMPTY'} text1=${darkText1 || 'EMPTY'}`,
  );
  const rootDuringDark = norm(await readToken(page, ':root', '--boh-accent'));
  check(
    'C3 暗色块不许回写 :root（documentElement 仍是品牌蓝）',
    rootDuringDark === BLUE,
    `got ${rootDuringDark || 'EMPTY'}`,
  );

  // ── D：回首页（2026-12-11 起最后一个宿主离场会清掉属性）────────────────────
  await page.evaluate(() => (window.location.hash = '#/'));
  await page.waitForTimeout(1600);
  await ensureLogin(page);
  await settle(page, ':root', '--boh-accent', BLUE, 6000);
  const accentHomeAfter = norm(await readToken(page, ':root', '--boh-accent'));
  const leftoverTheme = await page.evaluate(() =>
    document.documentElement.getAttribute('data-boh-theme'),
  );
  check(
    'D 访问过 /ai-chat 后回首页，:root --boh-accent 仍是品牌蓝（泄漏回归锁）',
    accentHomeAfter === BLUE,
    `got ${accentHomeAfter || 'EMPTY'}（data-boh-theme=${leftoverTheme}）`,
  );
  check(
    'D2 离开 /ai-chat 后 data-boh-theme 被清掉（宿主计数归零）',
    leftoverTheme === null,
    `got ${leftoverTheme || 'null'}`,
  );

  // ── E：非博莱克面（设置页）里 `color: var(--boh-accent)` 的实元素 ────────
  await page.evaluate(() => (window.location.hash = '#/user-space?tab=settings'));
  await page.waitForSelector('.gs-icon.is-blue', { timeout: 30000 });
  await ensureLogin(page);
  await page.waitForTimeout(600);
  const settingsIconColor = norm(await readColor(page, '.gs-icon.is-blue'));
  const settingsAccent = norm(await readToken(page, '.tab-page.settings-shell', '--boh-accent'));
  check(
    'E1 设置页 .gs-icon.is-blue 实色 = 品牌蓝（该规则就是 color: var(--boh-accent)）',
    settingsIconColor === BLUE,
    `got ${settingsIconColor || 'EMPTY'}`,
  );
  check(
    'E2 设置页根解析出的 --boh-accent = 品牌蓝（非博莱克面不许被改写）',
    settingsAccent === BLUE,
    `got ${settingsAccent || 'EMPTY'}`,
  );

  // ── F：零 pageerror ───────────────────────────────────────────────────
  check(
    'F 全程零 pageerror',
    pageErrors.length === 0,
    pageErrors.length ? pageErrors.join(' | ') : 'clean',
  );

  await ctx.close();
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n[probe-bolek-token-scope] ${passed}/${results.length} 断言通过`);
if (passed !== results.length) {
  console.log(
    `FAIL: ${results
      .filter((r) => !r.pass)
      .map((r) => r.name)
      .join('；')}`,
  );
  process.exit(1);
}
