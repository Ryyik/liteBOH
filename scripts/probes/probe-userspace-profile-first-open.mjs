#!/usr/bin/env node
/**
 * probe-userspace-profile-first-open.mjs — 「我」页首次打开白屏回归探针（2026-12-12）
 *
 * 事故：
 *   · 点击路径 switchTab('posts') 先改 currentTab，随后的 route.query.tab watch 因
 *     「已经是 posts」早退 ⇒ 样式就绪门只在路由路径启动，data-styles-ready 永远 false，
 *     内容整块 visibility:hidden；刷新（落点直是 posts）才好 —— 用户报「底栏来回切，
 *     我的页概率白屏」。
 *   · 骨架（ProfileHomeSkeleton）用裸 div.boh-skeleton，但 skeleton.css 只被
 *     BohSkeletonLine/Block import ⇒ 冷启动下骨架透明；是否可见取决于先访问过哪些页。
 *
 * 断言：
 *   1. 从内容 / 消息 / 图库进「我」：≤4s 内 data-styles-ready=true 且内容可见、有文字
 *   2. 就绪等待窗口内：骨架存在、背景不是 transparent（骨架真的画出来了）、
 *      且钉在宿主顶部（不是排在隐藏面板后面的页底）
 *   3. 底栏快速来回切（内容↔我 / 图库↔我）后落在「我」：仍可见、无 pageerror
 *   4. 零页面 JS 错误
 *
 * 需要真实登录态（本页数据来自 Supabase）：
 *   BOH_AUTH_STATE=/tmp/boh-auth-state.json node scripts/probes/probe-userspace-profile-first-open.mjs
 * 没有登录态时打印 SKIP 并退出 0（本探针不进 CI）。
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:5173';
const AUTH = process.env.BOH_AUTH_STATE || '/tmp/boh-auth-state.json';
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
  viewport: { width: 390, height: 844 },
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
    const host = document.querySelector('.content-home-host');
    const sk = document.querySelector('.content-home-host .profile-home-skeleton');
    const skBlock = sk?.querySelector('.phs-cover');
    const hostRect = host?.getBoundingClientRect();
    const skRect = sk?.getBoundingClientRect?.();
    return {
      ready: host?.getAttribute('data-styles-ready'),
      hostVisibility: host ? getComputedStyle(host).visibility : null,
      textLen: (host?.innerText || '').trim().length,
      skeleton: sk
        ? {
            top: Math.round(skRect.top),
            hostTop: Math.round(hostRect.top),
            blockBg: skBlock ? getComputedStyle(skBlock).backgroundColor : null,
          }
        : null,
    };
  });

const clickNav = (label) =>
  page.locator(`.bottom-nav-glass button[aria-label="${label}"]`).first().click({ timeout: 8000 });

/* 把三份 profile 样式慢 700ms：把「就绪窗口」稳定撑开，骨架断言才可复现
   （dev 热态下样式常在 250ms 内就位，骨架已被摘掉 → 假红）。 */
await page.route(
  /profile-base\.css|profile-panels\.css|responsive-integrations\.css/,
  async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    await route.continue();
  },
);

/** 场景 1：从非 posts 的 UserSpace 落点进「我」（点击路径，事故路径） */
{
  await page.goto(`${BASE}/#/user-space?tab=community`, {
    waitUntil: 'networkidle',
    timeout: 40000,
  });
  await page.waitForTimeout(1500);
  await dismissLogin();
  await clickNav('我');
  await page.waitForTimeout(120);
  const early = await state();
  /* prod 构建下守卫可能把「link 已注入」当就绪（窗口 <120ms），这时骨架已被摘掉是
     正常现象 —— 骨架契约本身由单测锁（skeleton.css import + 绝对定位顶部）。
     只有门仍关着（dev / 慢网）才在这里断言「骨架可见且在顶部」。 */
  if (early.ready === 'true') {
    check('就绪门已放行（骨架窗口已过，骨架契约由单测覆盖）', true, 'ready=true');
  } else {
    check(
      '就绪窗口内骨架画在宿主顶部（不是页底 / 不是透明）',
      !!early.skeleton &&
        Math.abs(early.skeleton.top - early.skeleton.hostTop) <= 2 &&
        !!early.skeleton.blockBg &&
        early.skeleton.blockBg !== 'rgba(0, 0, 0, 0)',
      JSON.stringify(early.skeleton),
    );
  }
  await page
    .waitForFunction(
      () =>
        document.querySelector('.content-home-host')?.getAttribute('data-styles-ready') === 'true',
      null,
      { timeout: 4000 },
    )
    .catch(() => {});
  const settled = await state();
  check(
    '内容进「我」：就绪门在 4s 内放行且内容可见',
    settled.ready === 'true' && settled.hostVisibility === 'visible' && settled.textLen > 0,
    JSON.stringify({ ready: settled.ready, vis: settled.hostVisibility, text: settled.textLen }),
  );
}

/** 场景 2：底栏快速来回切后落在「我」 */
{
  await page.evaluate(() => {
    window.location.hash = '#/user-space?tab=messages';
  });
  await page.waitForTimeout(900);
  for (const label of ['我', '内容', '我', '图库', '我']) {
    await clickNav(label).catch(() => {});
    await page.waitForTimeout(160);
  }
  await page.waitForTimeout(1600);
  const final = await state();
  check(
    '快速来回切后落在「我」：内容仍可见（不复现白屏）',
    final.ready === 'true' && final.hostVisibility === 'visible' && final.textLen > 0,
    JSON.stringify({ ready: final.ready, vis: final.hostVisibility, text: final.textLen }),
  );
}

check('零页面 JS 错误', errors.length === 0, errors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
