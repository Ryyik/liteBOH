#!/usr/bin/env node
/**
 * probe-data-admin-density.mjs — 数据管理列表首屏密度（C 批验收探针）
 *
 * 用 mock 的 40 行 users，在 1440×900 / 1280×900 测当前 users/gifts 紧凑行：
 *   容器顶部位置、首屏完整可见行数、标准行高、chips 可见性、横向溢出。
 *
 * 验收线（plans/050 §6）：
 *   · `.mobile-row-card`.top ≤ 240
 *   · 首屏完整可见行 ≥ 10
 *   · 标准行高 = 74px（±1）
 *   · chips 可见
 *   · 页面与紧凑行容器均无横向溢出
 *
 * 默认是**诊断模式**（只打印 PASS/FAIL，exit 0）；`--strict` 用作门禁。
 * 2026-11-29 更新：旧 thead/tbody/tab 断言已随紧凑行 DOM 退役。
 * 2026-11-29 fix round 1：chips 断言改查真实 `.collection-chip`；反证：注入
 * `.collection-chip { display: none !important; }` 后两档 chips 断言均须 FAIL。
 *
 * 运行：node scripts/probes/probe-data-admin-density.mjs [--strict]
 * 依赖：dev server 在 5173（BASE 可覆盖）；假 admin 登录态 + 全量 mock PostgREST。
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:5173';
const ADMIN_UUID = '00ac36b4-6594-440f-a9c1-38b7bd47ee8b';
const rows = Array.from({ length: 40 }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  username: `user_${i + 1}`,
  role: i % 7 === 0 ? 'moderator' : 'user',
  points: 100 + i,
  experience: 10 + i,
  join_date: '2026-01-01T00:00:00.000Z',
  bio: '',
  avatar_url: '',
  avatar_frame_url: '',
  tags: [],
}));

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const measure = async (width, height) => {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/rest/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/rpc/')) {
      if (url.includes('admin_data_management_counts')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, users: 40, forum: 137, lotteries: 3 }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'content-range': '0-39/40',
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'content-range',
      },
      body: JSON.stringify(rows),
    });
  });
  await page.route('**/functions/v1/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false}' }),
  );

  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(1800);
  await page.evaluate((uid) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const s = pinia.state.value.auth;
    s.isLoggedIn = true;
    s.isInitialized = true;
    if (s.userInfo) Object.assign(s.userInfo, { username: 'probe_admin', id: uid, role: 'admin' });
  }, ADMIN_UUID);
  await page.goto(`${BASE}/#/admin/data-management?section=data&tab=users`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForSelector('.data-management-page', { timeout: 30000 });
  await page.waitForTimeout(3000);

  const vmState = await page.evaluate(() => {
    let c = document.querySelector('.data-management-page')?.__vueParentComponent;
    while (c && !c.setupState?.totalRecordCount) c = c.parent;
    return c
      ? {
          total: c.setupState.totalRecordCount,
          currentLen: c.setupState.currentData?.length,
          queryTotals: JSON.parse(JSON.stringify(c.setupState.tabQueryTotals || {})),
        }
      : null;
  });
  console.log('VM state:', JSON.stringify(vmState));
  const data = await page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width) };
    };
    const card = document.querySelector('.mobile-row-card');
    const cardRect = card?.getBoundingClientRect();
    const rows = [...document.querySelectorAll('.mobile-row-card .mobile-row')];
    const visibleRows = rows.filter((row) => {
      const b = row.getBoundingClientRect();
      return b.width > 0 && b.top >= 0 && b.bottom <= window.innerHeight;
    }).length;
    const rowHeights = rows.map((row) => row.getBoundingClientRect().height);
    const noHorizontalOverflow =
      document.documentElement.scrollWidth <= window.innerWidth &&
      (!card || card.scrollWidth <= card.clientWidth + 1);
    const blocks = [];
    const sels = [
      '.g-topbar',
      '.admin-breadcrumb',
      '.management-section',
      '.g-module-tabs',
      '.toolbar-primary',
      '.toolbar-secondary',
      '.collection-overview',
      '.g-sheet',
      '.g-sheet-head',
      '.g-sheet-body',
      '.g-sheet-table-scroll',
    ];
    for (const sel of sels) {
      const r = rect(sel);
      if (r) blocks.push({ sel, ...r });
    }
    const chips = [...document.querySelectorAll('.collection-chip')];
    const visibleChips = chips.filter((chip) => {
      const style = getComputedStyle(chip);
      const r = chip.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.visibility !== 'collapse' &&
        Number(style.opacity) > 0 &&
        r.width > 0 &&
        r.height > 0 &&
        r.right > 0 &&
        r.bottom > 0 &&
        r.left < window.innerWidth &&
        r.top < window.innerHeight
      );
    });
    const chipVisible = chips.length > 0 && visibleChips.length > 0;
    return {
      containerTop: cardRect ? Math.round(cardRect.top) : null,
      visibleRows,
      totalRows: rows.length,
      firstRowHeight: Math.round(rowHeights[0] || 0),
      rowHeights: rowHeights.map(Math.round),
      chipVisible,
      chipCount: chips.length,
      visibleChipCount: visibleChips.length,
      noHorizontalOverflow,
      blocks,
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.documentElement.scrollWidth,
    };
  });
  await page.screenshot({ path: `debug-screenshots/fix-layout-${width}x${height}.png` });
  await ctx.close();
  return { width, height, ...data };
};

const strict = process.argv.includes('--strict');
const targets = { containerTop: 240, visibleRows: 10, firstRowHeight: 74 };
const summary = [];
for (const [w, h] of [
  [1440, 900],
  [1280, 900],
]) {
  const out = await measure(w, h);
  const checks = [
    {
      name: '.mobile-row-card.top ≤ 240',
      pass: out.containerTop !== null && out.containerTop <= targets.containerTop,
      value: out.containerTop,
    },
    {
      name: '首屏完整可见行 ≥ 10',
      pass: out.totalRows > 0 && out.visibleRows >= targets.visibleRows,
      value: `${out.visibleRows}/${out.totalRows}`,
    },
    {
      name: 'chips 可见',
      pass: out.chipVisible === true,
      value: `${out.visibleChipCount}/${out.chipCount} 个可见`,
    },
    {
      name: '标准密度行高 = 74(±1)',
      pass:
        out.totalRows > 0 &&
        out.rowHeights.every((height) => Math.abs(height - targets.firstRowHeight) <= 1),
      value: out.firstRowHeight,
    },
    {
      name: '无横向溢出',
      pass: out.noHorizontalOverflow === true,
      value: `${out.bodyScrollWidth}/${out.innerWidth}`,
    },
  ];
  console.log(`\n=== ${w}×${h} ===`);
  for (const c of checks) {
    console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}  -- ${c.value}`);
    summary.push({ viewport: `${w}x${h}`, ...c });
  }
  console.log('blocks:', JSON.stringify(out.blocks));
  console.log('rowHeights:', JSON.stringify(out.rowHeights));
}
const failed = summary.filter((c) => !c.pass);
console.log(`\n──── 合计 ${summary.length} 条，失败 ${failed.length} 条 ────`);
await browser.close();
process.exit(strict && failed.length ? 1 : 0);
