/**
 * probe-download-glass-segmented.mjs — 资源中心分段控件换玻璃内核的验收探针
 *
 * 背景：`Download` 顶部的两段分段原来是自绘 thumb（测量 offsetWidth/offsetLeft），
 * 现在玻璃形态换官方 GlassButtonGroup（一段玻璃、按压会鼓），自绘段只做兜底。
 *
 * 两个已踩的坑（探针钉死）：
 *   · 本仓选项数组惯用 `{ id, label }`，官方 API 吃 `{ key, label }` —— 壳里要 keyOf 兼容；
 *   · 全局 `button { background:none; border:none }`（未分层）压掉 utilities 的 px-3.5，
 *     两个标签会挤成一个词 —— 壳里必须显式还原内距。
 *
 * 断言：
 *   A. 玻璃形态：挂载 1 组、两项、首项选中（aria-pressed + .boh-seg-active）；
 *      点第二项 → 选中移动 + 教程面板出现。
 *   B. 兜底形态（?glass=0）：玻璃不挂载、自绘分段可见，点第二项同样切面板。
 *
 * 用法：BASE=http://127.0.0.1:5188 node scripts/probes/probe-download-glass-segmented.mjs
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5188';
const OUT = 'debug-screenshots/download-segmented';
mkdirSync(OUT, { recursive: true });

const problems = [];
const fail = (m) => problems.push(m);
const log = (m) => console.log(`[download-seg] ${m}`);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const open = async (page, glassParam) => {
  await page.goto(`${BASE}${glassParam ? '/?glass=0' : ''}#/download`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(4500);
};

try {
  // ── A. 玻璃形态 ──
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 150)));
  await open(page, false);

  const ready = await page.locator('.glass-segmented.is-ready').count();
  log(`玻璃分段挂载：${ready}`);
  if (ready !== 1) fail(`玻璃分段应挂载 1 组，实际 ${ready}`);

  const items = page.locator('[role="toolbar"] button');
  const n = await items.count();
  if (n !== 2) fail(`应有 2 个分段项，实际 ${n}`);

  const pressed = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role="toolbar"] button')].map((b) => ({
        t: b.textContent.trim(),
        pressed: b.getAttribute('aria-pressed') === 'true',
        active: b.classList.contains('boh-seg-active'),
      })),
    );
  const s0 = await pressed();
  log(`初始：${JSON.stringify(s0)}`);
  if (s0[0].pressed !== true || s0[0].active !== true) fail('首项没有被选中');
  if (s0[1].pressed !== false) fail('次项不应被选中');

  await items.nth(1).click();
  await page.waitForTimeout(900);
  const s1 = await pressed();
  const panel = await page.evaluate(() => ({
    tutorial: !!document.querySelector('.tutorial-content'),
    downloads: !!document.querySelector('.download-grid'),
  }));
  log(`点第二项：${JSON.stringify(s1)}，面板 tutorial=${panel.tutorial}`);
  if (s1[1].pressed !== true || s1[0].pressed !== false) {
    fail(`选中态没有移动（出现双选中）：${JSON.stringify(s1)}`);
  }
  if (!panel.tutorial) fail('切到「教程中心」后面板没有切换');
  await page.screenshot({ path: `${OUT}/tutorial.png` });

  await items.nth(0).click();
  await page.waitForTimeout(900);
  const back = await page.evaluate(() => !!document.querySelector('.download-grid'));
  if (!back) fail('切回「下载资源」后面板没有回来');
  if (errors.length) fail(`页面错误：${errors.join(' | ')}`);
  await ctx.close();

  // ── B. 兜底形态 ──
  const ctx2 = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: 'block',
  });
  const page2 = await ctx2.newPage();
  await open(page2, true);
  const readyB = await page2.locator('.glass-segmented.is-ready').count();
  if (readyB !== 0) fail(`?glass=0 仍挂上了玻璃分段（${readyB}）`);
  const fallback = await page2.locator('.segmented').count();
  if (fallback !== 1) fail('?glass=0 没有渲染兜底自绘分段');
  await page2.locator('.segment-btn').nth(1).click();
  await page2.waitForTimeout(900);
  const panelB = await page2.evaluate(() => !!document.querySelector('.tutorial-content'));
  if (!panelB) fail('兜底分段点击后没有切换面板');
  await page2.locator('.segmented').screenshot({ path: `${OUT}/fallback.png` });
  await ctx2.close();
} catch (error) {
  fail(`探针异常：${String(error.message || error)}`);
} finally {
  await browser.close();
}

if (problems.length) {
  console.error('\n[download-seg] 失败：');
  problems.forEach((p) => console.error('  ✗', p));
  process.exitCode = 1;
} else {
  console.log('\n[download-seg] 全部通过。截图在', OUT);
}
