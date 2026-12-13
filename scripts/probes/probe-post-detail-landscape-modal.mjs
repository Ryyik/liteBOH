#!/usr/bin/env node
/**
 * probe-post-detail-landscape-modal.mjs — 横屏详情「一律弹窗」契约（2026-12-13）
 *
 * 口径：横屏（landscape + ≥1024 + ≥600）不再渲染整页详情。直链 / 刷新 / 旋转进横屏
 * 都必须接管成弹窗；图文帖左右分栏、纯文字帖单栏；关闭时直链回内容首页，站内点开退回来处。
 *
 * 需要真实登录态（详情数据来自 Supabase）：
 *   BOH_AUTH_STATE=/tmp/boh-auth-state.json node scripts/probes/probe-post-detail-landscape-modal.mjs
 * 没有登录态时打印 SKIP 并退出 0（本探针不进 CI）。
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const AUTH = process.env.BOH_AUTH_STATE || '/tmp/boh-auth-state.json';
const IMAGE_POST = process.env.POST || '0ac059e1-b258-41ee-8407-0e0a5752f6a7';
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

if (!existsSync(AUTH)) {
  console.log(`SKIP  无登录态文件（${AUTH}）—— 设 BOH_AUTH_STATE 后重跑`);
  process.exit(0);
}

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});
const ctx = await browser.newContext({
  storageState: AUTH,
  viewport: { width: 1180, height: 820 },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));

const dismissLogin = async () => {
  const close = page.locator('.boh-login-modal-close');
  if (await close.count()) {
    await close
      .first()
      .click()
      .catch(() => {});
    await page.waitForTimeout(300);
  }
};

const state = () =>
  page.evaluate(() => {
    const roots = document.querySelectorAll('.post-detail-page');
    const modal = document.querySelector('.post-detail-page--modal');
    const media = document.querySelector('.post-detail-page--modal .pd-modal-media');
    const info = document.querySelector('.post-detail-page--modal .pd-info-scroll');
    return {
      hash: decodeURIComponent(location.hash),
      trees: roots.length,
      modal: !!modal,
      split: !!media,
      infoW: info ? Math.round(info.getBoundingClientRect().width) : -1,
    };
  });

const waitDetail = async () => {
  await page
    .waitForSelector(
      '.post-detail-page--modal .pd-title, .post-detail-page--modal .pd-modal-media',
      {
        timeout: 25000,
      },
    )
    .catch(() => {});
  await page.waitForTimeout(900);
};

/* 1) 直链（横屏）→ 弹窗，且只有一棵详情树 */
await page.goto(`${BASE}/#/forum/post/${IMAGE_POST}`, {
  waitUntil: 'networkidle',
  timeout: 40000,
});
await dismissLogin();
await waitDetail();
const direct = await state();
check(
  '横屏直链接管为弹窗（无第二棵整页树）',
  direct.modal && direct.trees === 1,
  JSON.stringify(direct),
);
check('图文帖弹窗为左右分栏（媒体列存在）', direct.split, JSON.stringify(direct));

/* 2) 刷新 → 仍然是弹窗 */
await page.reload({ waitUntil: 'networkidle', timeout: 40000 });
await waitDetail();
const refreshed = await state();
check(
  '刷新后仍还原为弹窗（不落回横屏整页）',
  refreshed.modal && refreshed.trees === 1,
  JSON.stringify(refreshed),
);

/* 3) 关闭 → 直链没有本站来源，回内容首页 */
await dismissLogin();
const closeBtn = page.locator('.pd-modal-close').first();
if (await closeBtn.count()) await closeBtn.click();
await page.waitForTimeout(1400);
const closed = await state();
check(
  '直链关闭回内容首页（不把用户带出站点）',
  closed.hash === '#/' && !closed.modal,
  JSON.stringify(closed),
);

/* 4) 竖屏直链仍是整页；旋转进横屏自动接管，转回竖屏回整页 */
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/#/forum/post/${IMAGE_POST}`, {
  waitUntil: 'networkidle',
  timeout: 40000,
});
await dismissLogin();
await page.waitForTimeout(1800);
const portrait = await state();
check('竖屏直链保持整页详情', !portrait.modal && portrait.trees === 1, JSON.stringify(portrait));

await page.setViewportSize({ width: 1180, height: 820 });
await waitDetail();
const rotated = await state();
check('旋转进横屏自动接管为弹窗', rotated.modal && rotated.trees === 1, JSON.stringify(rotated));

await page.setViewportSize({ width: 390, height: 900 });
await page.waitForTimeout(1200);
const backPortrait = await state();
check(
  '转回竖屏退回整页（弹窗关闭、URL 不变）',
  !backPortrait.modal && backPortrait.trees === 1,
  JSON.stringify(backPortrait),
);

/* 5) 纯文字帖：弹窗单栏（无媒体列） */
await page.setViewportSize({ width: 1180, height: 820 });
await page.goto(`${BASE}/#/user-space?tab=community`, {
  waitUntil: 'networkidle',
  timeout: 40000,
});
await dismissLogin();
await page.waitForTimeout(1800);
let textOpened = false;
try {
  const idx = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.forum-virtual-post article')).findIndex(
      (a) => !a.classList.contains('image-post-card-v2'),
    ),
  );
  if (idx >= 0) {
    await page.evaluate((i) => {
      document.querySelectorAll('.forum-virtual-post article')[i]?.click();
    }, idx);
    await waitDetail();
    textOpened = true;
  }
} catch {}
if (textOpened) {
  const textState = await state();
  check(
    '纯文字帖弹窗不分栏（无媒体列、单栏信息）',
    textState.modal && !textState.split && textState.trees === 1,
    JSON.stringify(textState),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
} else {
  console.log('SKIP  当前信息流没有纯文字帖，纯文字单栏由单测 + CSS 契约覆盖');
}

/* 6) 站内点开：关闭退回来处（不是首页） */
await page.goto(`${BASE}/#/user-space?tab=community`, {
  waitUntil: 'networkidle',
  timeout: 40000,
});
await dismissLogin();
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelector('.forum-virtual-post article')?.click());
await waitDetail();
const inApp = await state();
const closeBtn2 = page.locator('.pd-modal-close').first();
if (await closeBtn2.count()) await closeBtn2.click();
await page.waitForTimeout(1300);
const back = await state();
check(
  '站内点开的弹窗关闭后退回信息流',
  inApp.modal && back.hash.includes('user-space') && !back.modal,
  `open=${inApp.hash} back=${back.hash}`,
);

check('零页面 JS 错误', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
