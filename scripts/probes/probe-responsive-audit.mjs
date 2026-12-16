// =====================================================================
// 探针：全站响应式适配审计（只读，不改任何源码）
//
//   背景：2026-12-13 用户报「27 英寸显示器适配不好，订阅页卡片被拉得超级长」。
//   本探针不解具体问题，只负责**把所有页面在六档视口下的几何量出来**，
//   让「哪一页在哪个尺寸坏、坏在哪一类」变成可复现的数字，而不是靠肉眼猜。
//
//   六档视口（覆盖 4K/2K 显示器、笔记本、平板、手机）：
//     2560×1440  27" QHD 100%（也是 4K 200% 的逻辑尺寸）
//     1920×1080  24" FHD
//     1512×982   MacBook Pro 14"
//     1280×800   13" 老笔记本 / 分屏右半
//     834×1194   iPad 竖屏
//     390×844    iPhone 竖屏
//
//   每档每页采四类指标（都能直接对应到一种「难看」）：
//     ① hOverflow   横向溢出（scrollWidth 超视口）→ 页面能左右晃、右侧被裁
//     ② shell       内容壳宽度 / 左右留白 → 大屏是否被拉满、是否居中
//     ③ tallCards   class 含 card 且 高/宽 > 1.8 → 「卡片被拉成竖长条」
//     ④ emptyGap    超高卡片内部「最后一块内容底边 → 卡片底边」的空白 → 空洞有多大
//   另采 minTextPx（正文字号下限）与 maxCpl（单行字符数，中文按 1 字 ≈ 1em 估）：
//   大屏「内容还是手机字号、行宽 200 字」也属于适配缺陷。
//
//   用法：先 npm run dev（默认 5173），再
//     node scripts/probes/probe-responsive-audit.mjs
//   可选：ONLY=sub,home VIEWPORTS=2560x1440,390x844 缩小范围
//   产物：debug-screenshots/responsive-audit/{report.json, *.png}
// =====================================================================
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.PROBE_BASE || 'http://[::1]:5173';
const OUT = path.join('debug-screenshots', 'responsive-audit');
fs.mkdirSync(OUT, { recursive: true });

const VIEWPORTS = (
  process.env.VIEWPORTS || '2560x1440,1920x1080,1512x982,1280x800,834x1194,390x844'
)
  .split(',')
  .map((s) => {
    const [w, h] = s.split('x').map(Number);
    return { w, h };
  });

const ROUTES = [
  { key: 'home', path: '/', wait: '.home-forum-stage', shell: '.forum-container' },
  { key: 'shop', path: '/shop', wait: '.store-page', shell: '.store-main' },
  {
    key: 'sub',
    path: '/user-space/subscriptions',
    wait: '.apple-pricing',
    shell: '.cards-wrap',
  },
  { key: 'newsroom', path: '/newsroom', wait: '.newsroom-page', shell: '.newsroom-page' },
  { key: 'search', path: '/search', wait: '.search-page', shell: '.search-page' },
  { key: 'about', path: '/about', wait: '.about-us-page', shell: '.about-us-page' },
  { key: 'join', path: '/join', wait: '.join-page', shell: '.join-page' },
  { key: 'download', path: '/download', wait: '.resources-page', shell: '.resources-page' },
  { key: 'app', path: '/app', wait: '.boh-app-page', shell: '.boh-app-page' },
  { key: 'mbti', path: '/mbti', wait: '.mbti-page', shell: '.mbti-page' },
  { key: 'history', path: '/history', wait: '.history-page', shell: '.history-page' },
  {
    key: 'charbook',
    path: '/character-book',
    wait: '.character-book-page',
    shell: '.character-book-page',
  },
  { key: 'gift', path: '/gift', wait: '.gift-page', shell: '.gift-page' },
  { key: 'userspace', path: '/user-space', wait: '.user-space-page', shell: '.user-space-page' },
  {
    key: 'album',
    path: '/albums',
    wait: '.albums-page, .album-page',
    shell: '.albums-page, .album-page',
  },
];

const ONLY = (process.env.ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const routes = ONLY.length ? ROUTES.filter((r) => ONLY.includes(r.key)) : ROUTES;

const shortCls = (el) => {
  const raw = typeof el.className === 'string' ? el.className : el.getAttribute('class') || '';
  const list = raw.trim().split(/\s+/).filter(Boolean).slice(0, 3);
  return el.tagName.toLowerCase() + (list.length ? '.' + list.join('.') : '');
};

/* 单页采集：所有选择器 / 阈值都作为参数传入（page.evaluate 只序列化函数体） */
const collect = (page, shellSel) =>
  page.evaluate((shell) => {
    const de = document.documentElement;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const round = (n) => Math.round(n);
    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
    };
    const clsOf = (el) => {
      const raw = typeof el.className === 'string' ? el.className : el.getAttribute('class') || '';
      const list = raw.trim().split(/\s+/).filter(Boolean).slice(0, 3);
      return el.tagName.toLowerCase() + (list.length ? '.' + list.join('.') : '');
    };

    /* ① 横向溢出：谁把页面撑宽了 */
    const overflow = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 8) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none') continue;
      const over = Math.max(r.right - vw, -r.left);
      if (over > 2) {
        overflow.push({
          sel: clsOf(el),
          over: round(over),
          w: round(r.width),
          h: round(r.height),
          pos: s.position,
        });
      }
    }
    overflow.sort((a, b) => b.over - a.over);

    /* ② 内容壳 */
    let sh = null;
    const shellEl = shell ? document.querySelector(shell) : null;
    if (shellEl) {
      const r = shellEl.getBoundingClientRect();
      sh = { w: round(r.width), left: round(r.left), right: round(r.right) };
    }

    /* ③ 竖长条卡片 + ④ 卡片内部空洞 */
    const tall = [];
    for (const el of document.querySelectorAll('[class*="card"], [class*="Card"]')) {
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 140 || r.height < 260) continue;
      const aspect = r.height / r.width;
      if (aspect < 1.8) continue;
      /* 卡片内「最后一块可见内容」的底边：用来量底部空洞 */
      let lastBottom = r.top;
      for (const child of el.querySelectorAll('*')) {
        if (!isVisible(child)) continue;
        const cr = child.getBoundingClientRect();
        if (cr.bottom > lastBottom && cr.bottom <= r.bottom + 2) lastBottom = cr.bottom;
      }
      tall.push({
        sel: clsOf(el),
        w: round(r.width),
        h: round(r.height),
        aspect: Number(aspect.toFixed(2)),
        empty: round(r.bottom - lastBottom),
      });
    }
    tall.sort((a, b) => b.aspect - a.aspect);

    /* 字号下限与单行字符数（中文 1 字 ≈ 1em；只统计成段文字） */
    let minTextPx = 99;
    let maxCharsPerLine = 0;
    for (const el of document.querySelectorAll('p, li, dd, td')) {
      const text = (el.textContent || '').trim();
      if (text.length < 24 || !isVisible(el)) continue;
      const s = getComputedStyle(el);
      const fs = parseFloat(s.fontSize) || 16;
      if (fs < minTextPx) minTextPx = fs;
      const cpl = el.getBoundingClientRect().width / fs;
      if (cpl > maxCharsPerLine) maxCharsPerLine = cpl;
    }

    const rootCs = getComputedStyle(de);
    return {
      vw,
      vh,
      scrollW: de.scrollWidth,
      clientW: de.clientWidth,
      hOverflow: de.scrollWidth - de.clientWidth,
      overflow: overflow.slice(0, 6),
      shell: sh,
      tall: tall.slice(0, 6),
      minTextPx: minTextPx === 99 ? null : Number(minTextPx.toFixed(1)),
      maxCharsPerLine: Math.round(maxCharsPerLine),
      contentMax: (rootCs.getPropertyValue('--page-content-max') || '').trim() || null,
    };
  }, shellSel);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const report = [];
for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
  const page = await ctx.newPage();
  /* 探针只量静态版面：把会拖慢/干扰的外链请求挡掉（活动图、字体、统计） */
  await page.route('**/res.cloudinary.com/**', (r) => r.abort());
  await page.route('**/analytics/**', (r) => r.abort());

  for (const route of routes) {
    const tag = `${route.key}-${vp.w}x${vp.h}`;
    const started = Date.now();
    let data = null;
    let error = null;
    try {
      await page.goto(`${BASE}/#${route.path}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForSelector(route.wait, { timeout: 12000 }).catch(() => {});
      /* 版面落定：reveal 动画 / 迟到数据 / 字体加载都可能改高度 */
      await page.waitForTimeout(900);
      data = await collect(page, route.shell);
    } catch (e) {
      error = String(e.message || e).split('\n')[0];
    }
    await page.screenshot({ path: path.join(OUT, `${tag}.png`) }).catch(() => {});
    report.push({
      route: route.key,
      path: route.path,
      vp,
      ms: Date.now() - started,
      ...(data || {}),
      error,
    });
    console.log(
      `${error ? 'ERR ' : 'OK  '} ${tag.padEnd(26)} ${data ? `ovf=${data.hOverflow} shell=${data.shell?.w} tall=${data.tall.length} minPx=${data.minTextPx} cpl=${data.maxCharsPerLine}` : error}`,
    );
  }
  await ctx.close();
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(`\nreport → ${path.join(OUT, 'report.json')}`);
