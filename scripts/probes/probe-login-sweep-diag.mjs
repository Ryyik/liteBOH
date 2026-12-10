/**
 * probe-login-sweep-diag.mjs — 诊断「登录成功看不到扫波转场」
 *
 * 用途：在**真实登录页**上，把 `utils/liquid-sweep.js` 的每一道闸门逐个量出来，
 * 而不是凭猜。sweep 的任何一环失败都是**静默**的（设计如此：不卡导航），
 * 所以线上表现就是「没感觉」—— 必须把中间值打出来。
 *
 * 量什么：
 *   1. `canPlaySweep()` 的四个条件（View Transitions / hidden / reduced-motion / ?glass=0）
 *   2. `sweepFrom(登录按钮)` 是否能量出起波点（按钮 0×0 或全在视口外 ⇒ 不打）
 *   3. `sweepPage` 内部：glass engine 有没有（canSweep + WebGL2），band 能不能建
 *   4. 真跑一次 sweepTurn（change = 真的 push('/')），期间逐帧截图
 *
 * 用法：node scripts/probes/probe-login-sweep-diag.mjs http://[::1]:5173
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://[::1]:5173';
const OUT = 'debug-screenshots/login-sweep';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  serviceWorkers: 'block',
});
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));

await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.login-form-section, .boh-login-btn', { timeout: 20000 });
// 桌面/竖屏都有一道「登录 BOH」入口门（mobileFormOpen）—— 先把表单点开
if ((await page.locator('.boh-login-btn').count()) === 0) {
  await page.locator('.mobile-login-primary').first().click({ timeout: 8000 });
}
await page.waitForSelector('.boh-login-btn', { timeout: 20000 });
await page.waitForTimeout(1500);

const report = await page.evaluate(async () => {
  const out = {};
  out.hasViewTransition = typeof document.startViewTransition === 'function';
  out.hidden = document.hidden;
  out.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? null;
  out.glassParam = new URLSearchParams(location.search).get('glass');

  const mod = await import('/src/utils/liquid-sweep.js');
  out.canPlaySweep = mod.canPlaySweep();

  const btn = document.querySelector('.boh-login-btn');
  out.buttonRect = btn ? btn.getBoundingClientRect().toJSON() : null;

  const sweep = await import('/src/components/liquid-glass/glass-sweep.ts');
  out.sweepExports = Object.keys(sweep);
  if (btn) {
    const from = sweep.sweepFrom(btn);
    out.sweepFrom = from ? { at: from.at, from: from.from } : null;
  }
  return out;
});

console.log('[sweep-diag] 闸门快照：');
console.log(JSON.stringify(report, null, 2));

// 真跑一次，逐帧看有没有东西被画出来
const ran = await page.evaluate(async () => {
  const mod = await import('/src/utils/liquid-sweep.js');
  const router = document.querySelector('#app').__vue_app__.config.globalProperties.$router;
  const btn = document.querySelector('.boh-login-btn');
  window.__sweepDiag = { played: null, changed: false, error: null };
  try {
    window.__sweepDiag.played = await mod.sweepTurn({
      control: btn,
      change: async () => {
        window.__sweepDiag.changed = true;
        await router.push('/');
      },
    });
  } catch (e) {
    window.__sweepDiag.error = String(e?.message || e);
  }
  return window.__sweepDiag;
});
console.log('[sweep-diag] sweepTurn 结果：', JSON.stringify(ran));

// sweep 会在 head 里注入 style[data-boh-sweep]
const cssInjected = await page.evaluate(() => !!document.querySelector('style[data-boh-sweep]'));
console.log('[sweep-diag] SWEEP_CSS 已注入：', cssInjected);

await page.waitForTimeout(120);
await page.screenshot({ path: `${OUT}/t120.png` });
await page.waitForTimeout(220);
await page.screenshot({ path: `${OUT}/t340.png` });
await page.waitForTimeout(260);
await page.screenshot({ path: `${OUT}/t600.png` });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/t1000.png` });

console.log('[sweep-diag] 控制台：');
logs.slice(-15).forEach((l) => console.log('   ', l));

await browser.close();
