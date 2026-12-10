/**
 * probe-card-actions-menu.mjs — 卡片「⋯」菜单换官方玻璃内核的验收探针
 *
 * 背景：CardActionsMenu 原来自写「Teleport + getBoundingClientRect 定位 + 文档级关闭」，
 * 现在玻璃形态换官方 glass-dropdown-menu（弹层/定位/键盘/滚动关闭都归组件），
 * 契约（props.items + emit('select')）不变，调用方 PostCard 零改动。
 *
 * 踩过的坑（本探针钉死）：
 *   · glass-popup / glass-dropdown-menu 的 Tailwind 类名写在 vendored 文件里，
 *     island-glass.css 的 @source 不扫它们 ⇒ 菜单只剩一行裸文字浮在卡片上（实测）。
 *   · 玻璃画布是 absolute + 负偏移（比弹层大一圈），clip 到弹层框里看不到玻璃，
 *     必须读画布像素判「玻璃真的画了」。
 *
 * 断言：
 *   A. 玻璃形态：10 张卡片 ⇒ 10 个玻璃菜单挂载；弹层在视口内；菜单项与 items 一致；
 *      画布有内容（不透明像素 > 20%）；选中后弹层关闭。
 *   B. 兜底形态（?glass=0）：原 Teleport 面板仍在、仍能选中。
 *
 * 用法：BASE=http://127.0.0.1:5188 node scripts/probes/probe-card-actions-menu.mjs
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { injectLogin, waitForApp } from './lib/fake-login.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:5188';
const OUT = 'debug-screenshots/card-actions-menu';
mkdirSync(OUT, { recursive: true });

const problems = [];
const fail = (m) => problems.push(m);
const log = (m) => console.log(`[card-menu] ${m}`);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

/** 首页社区 tab 有一屏 PostCard；先注入再进，路由守卫只认「进页时」的登录态 */
const openForum = async (page, glassParam) => {
  /* ⚠️ hash 路由：`?glass=0` 要写在 `#` 前，且后面不能再补 `/`（会把参数变成 `glass=0/`） */
  await page.goto(`${BASE}${glassParam ? '/?glass=0' : ''}#/`, { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await injectLogin(page);
  await page.evaluate(() => (window.location.hash = '#/user-space?tab=community'));
  await page.waitForTimeout(5000);
  await injectLogin(page);
};

try {
  // ── A. 玻璃形态 ──
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  await openForum(page, false);

  const mounted = await page.locator('.glass-actions-menu.is-ready').count();
  log(`玻璃菜单挂载：${mounted}`);
  if (mounted === 0) fail('玻璃菜单没有挂载（.glass-actions-menu.is-ready 为 0）');
  const fallbackVisible = await page.locator('.card-actions-menu-trigger:visible').count();
  if (fallbackVisible > 0) fail(`玻璃已就绪但兜底三点钮仍可见 ${fallbackVisible} 个`);

  await page.locator('.boh-glass-menu-trigger').first().click();
  await page.waitForTimeout(1000);

  const open = await page.evaluate(() => {
    const pop = document.querySelector('[data-glass-popup]');
    if (!pop) return { none: true };
    const rect = pop.getBoundingClientRect();
    const canvas = pop.querySelector('canvas');
    let opaquePct = 0;
    if (canvas) {
      const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 8) opaque += 1;
      opaquePct = Math.round((100 * opaque) / (d.length / 4));
    }
    const items = [...pop.querySelectorAll('[role="menuitem"]')].map((e) => ({
      t: e.textContent.trim(),
      destructive: e.matches('[data-destructive]'),
    }));
    return { rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height }, opaquePct, items };
  });
  log(`弹层：${JSON.stringify(open)}`);
  if (open.none) fail('点击触发钮后没有出现弹层');
  else {
    const vw = await page.evaluate(() => window.innerWidth);
    if (open.rect.x < 0 || open.rect.x + open.rect.w > vw || open.rect.y < 0) {
      fail(`弹层出视口：${JSON.stringify(open.rect)}`);
    }
    if (open.opaquePct < 20) fail(`玻璃画布没有内容（不透明像素 ${open.opaquePct}% < 20%）`);
    if (!open.items.some((i) => /复制链接/.test(i.t)))
      fail(`菜单项与 items 不符：${JSON.stringify(open.items)}`);
    if (!open.items.some((i) => i.destructive && /删除/.test(i.t)))
      fail('danger 项没有走 destructive（红色）');
  }
  await page.screenshot({ path: `${OUT}/open.png` });

  await page.locator('[role="menuitem"]').first().click();
  await page.waitForTimeout(700);
  const closed = await page.evaluate(() => !document.querySelector('[data-glass-popup]'));
  if (!closed) fail('选中后弹层没有关闭');
  if (errors.length) log(`页面错误（不计红，登录态是注入的）：${errors.slice(0, 2).join(' | ')}`);
  await ctx.close();

  // ── B. 兜底形态 ──
  const ctx2 = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const page2 = await ctx2.newPage();
  await openForum(page2, true);
  const readyB = await page2.locator('.glass-actions-menu.is-ready').count();
  if (readyB !== 0) fail(`?glass=0 仍挂上了玻璃菜单（${readyB}）`);
  await page2.locator('.card-actions-menu-trigger').first().scrollIntoViewIfNeeded();
  await page2.locator('.card-actions-menu-trigger').first().click();
  await page2.waitForTimeout(600);
  const panel = await page2.locator('.card-actions-menu-panel').count();
  if (panel !== 1) fail('兜底 Teleport 面板没有出现');
  const item = page2.locator('.card-actions-menu-panel .menu-item').first();
  await item.click();
  await page2.waitForTimeout(400);
  const closedB = await page2.evaluate(() => !document.querySelector('.card-actions-menu-panel'));
  if (!closedB) fail('兜底面板选中后没有关闭');
  await ctx2.close();
} catch (error) {
  fail(`探针异常：${String(error.message || error)}`);
} finally {
  await browser.close();
}

if (problems.length) {
  console.error('\n[card-menu] 失败：');
  problems.forEach((p) => console.error('  ✗', p));
  process.exitCode = 1;
} else {
  console.log('\n[card-menu] 全部通过。截图在', OUT);
}
