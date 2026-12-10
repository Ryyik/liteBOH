/**
 * probe-glass-checkbox.mjs — 官方玻璃复选框在**真实页面**上的验收探针
 *
 * 为什么必须用真实页面而不是只跑单测：这一件最容易出错的不是「画得对不对」，
 * 而是**点击语义**——协议文案里有链接、兜底形态是原生 input、玻璃形态是 <button>，
 * 三种来源的点击都可能把「勾选」触发两次或者一次都不触发（本仓在 SettingToggle
 * 上就吃过 button 套 button 的亏）。
 *
 * 断言（两种形态各跑一遍）：
 *   A. 玻璃形态（默认）
 *      1. `.glass-checkbox.is-ready` 出现（React 岛真的起来了）；
 *      2. 点文案 → 勾选恰好切换一次（aria-checked 由 false 变 true，再点回 false）；
 *      3. 点「用户协议」→ 弹窗出现，且**勾选状态不变**；
 *      4. 「记住我」同样只切一次。
 *   B. 兜底形态（?glass=0）
 *      1. 没有 `.is-ready`，原生 input 在；
 *      2. 点文案 → input 被勾上（标签转发），且状态只变一次。
 *
 * 用法：node scripts/probes/probe-glass-checkbox.mjs http://[::1]:5173
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://[::1]:5173';
const OUT = 'debug-screenshots/glass-checkbox';
mkdirSync(OUT, { recursive: true });

const problems = [];
const fail = (m) => problems.push(m);
const log = (m) => console.log(`[glass-checkbox] ${m}`);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

/** 登录页有两种布局：桌面先要点开表单门（与 probe-passkey-login 同款） */
const openLogin = async (page) => {
  // 本仓是 hash 路由：`/login` 会被吃掉，必须写 `/#/login`
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mobile-login-primary', { timeout: 20000 });
  // 竖屏要先把「登录 BOH」入口点开，表单才存在
  await page
    .locator('.mobile-login-primary')
    .first()
    .click({ timeout: 8000 })
    .catch(() => {});
  await page.waitForSelector('.agreement-checkbox', { timeout: 15000 });
  await page.waitForTimeout(1200);
};

/** 玻璃控件的勾选态：官方把 aria-checked 放在 role=checkbox 的按钮上 */
const state = async (row) =>
  row.evaluate((el) => {
    const btn = el.querySelector('[role="checkbox"]');
    if (btn) return btn.getAttribute('aria-checked');
    const input = el.querySelector('input[type="checkbox"]');
    return input ? String(input.checked) : null;
  });

try {
  // ─────────── A. 玻璃形态 ───────────
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await openLogin(page);

  const ready = await page.locator('.glass-checkbox.is-ready').count();
  if (ready === 0) fail('玻璃形态未启动：页面上没有 .glass-checkbox.is-ready');
  else log(`玻璃复选框已挂载 ${ready} 个`);

  const agree = page.locator('.agreement-checkbox').first();
  const before = await state(agree);
  await agree.locator('.agreement-text').click({ position: { x: 8, y: 8 } });
  await page.waitForTimeout(250);
  const afterFirst = await state(agree);
  await agree.locator('.agreement-text').click({ position: { x: 8, y: 8 } });
  await page.waitForTimeout(250);
  const afterSecond = await state(agree);
  log(`协议勾选：${before} → ${afterFirst} → ${afterSecond}`);
  if (before !== 'false') fail(`初始态应为 false，实际 ${before}`);
  if (afterFirst !== 'true') fail(`点文案应勾上，实际 ${afterFirst}`);
  if (afterSecond !== 'false') fail(`再点应取消，实际 ${afterSecond}（可能切了两次）`);

  // 点链接：弹窗打开、勾选不变
  await agree.locator('a.agreement-link').first().click();
  await page.waitForTimeout(400);
  const modalOpen = await page.locator('.agreement-modal, [class*="agreement-modal"]').count();
  const afterLink = await state(agree);
  log(`点「用户协议」：弹窗=${modalOpen}，勾选=${afterLink}`);
  if (modalOpen === 0) fail('点「用户协议」没有打开协议弹窗');
  if (afterLink !== 'false') fail(`点链接不应改变勾选，实际 ${afterLink}`);
  await page.keyboard.press('Escape').catch(() => {});
  await page
    .locator('.agreement-modal__close, .agreement-modal button')
    .first()
    .click()
    .catch(() => {});
  await page.waitForTimeout(300);

  // 记住我
  const remember = page.locator('.boh-remember-me').first();
  const rBefore = await state(remember);
  await remember.locator('span').last().click();
  await page.waitForTimeout(250);
  const rAfter = await state(remember);
  log(`记住我：${rBefore} → ${rAfter}`);
  if (rBefore === rAfter) fail(`点「记住我」文案没有切换（${rBefore} → ${rAfter}）`);

  await page
    .locator('.agreement-section')
    .first()
    .screenshot({ path: `${OUT}/agree-glass.png` });
  await page
    .locator('.boh-form-links')
    .first()
    .screenshot({ path: `${OUT}/remember-glass.png` });
  await page.screenshot({ path: `${OUT}/login-glass.png`, fullPage: false });
  await ctx.close();

  // ─────────── B. 兜底形态 ───────────
  const ctx2 = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  const page2 = await ctx2.newPage();
  // ⚠️ 本仓是 hash 路由：`?glass=0` 必须在 `#` **之前**（放进 hash 里 location.search 读不到）
  await page2.goto(`${BASE}/?glass=0#/login`, { waitUntil: 'domcontentloaded' });
  await page2.waitForSelector('.mobile-login-primary', { timeout: 20000 });
  await page2
    .locator('.mobile-login-primary')
    .first()
    .click({ timeout: 8000 })
    .catch(() => {});
  await page2.waitForSelector('.agreement-checkbox', { timeout: 15000 });
  await page2.waitForTimeout(800);

  const readyB = await page2.locator('.glass-checkbox.is-ready').count();
  const nativeB = await page2.locator('.agreement-checkbox input[type="checkbox"]').count();
  log(`兜底形态：is-ready=${readyB}，原生 input=${nativeB}`);
  if (readyB !== 0) fail(`?glass=0 仍挂上了 React 岛（${readyB} 个）`);
  if (nativeB === 0) fail('?glass=0 没有渲染兜底原生勾选框');

  const agree2 = page2.locator('.agreement-checkbox').first();
  const b0 = await state(agree2);
  await agree2.locator('.agreement-text').click({ position: { x: 8, y: 8 } });
  await page2.waitForTimeout(250);
  const b1 = await state(agree2);
  await agree2.locator('.agreement-text').click({ position: { x: 8, y: 8 } });
  await page2.waitForTimeout(250);
  const b2 = await state(agree2);
  log(`兜底勾选：${b0} → ${b1} → ${b2}`);
  if (b0 !== 'false' || b1 !== 'true' || b2 !== 'false') {
    fail(`兜底形态点击序列不对：${b0} → ${b1} → ${b2}`);
  }
  await page2
    .locator('.agreement-section')
    .first()
    .screenshot({ path: `${OUT}/agree-fallback.png` });
  await ctx2.close();
} finally {
  await browser.close();
}

if (problems.length) {
  console.error('\n[glass-checkbox] 失败：');
  problems.forEach((p) => console.error('  ✗', p));
  process.exitCode = 1;
} else {
  console.log('\n[glass-checkbox] 全部通过。截图在', OUT);
}
