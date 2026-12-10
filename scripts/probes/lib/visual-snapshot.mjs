/**
 * visual-snapshot.mjs — 视觉回归 harness（跨面 CSS 改动的安全前提）
 *
 * 用途：对关键页 × 亮暗 × 竖横 截图存基线；改动后重截并做像素 diff（超阈值即红）。
 * 这样 CSS 810KB 去重 / --userspace-nav-h 单源 / 任何视觉类改动才有客观判据（revert 兜不住静默视觉回归）。
 *
 * 前置：dev/preview 服务在跑 + 真实登录态 `/tmp/boh-auth-state.json`（见 auth-state.mjs）。
 *   node scripts/probes/lib/visual-snapshot.mjs capture <baseUrl> <outDir>
 *   node scripts/probes/lib/visual-snapshot.mjs compare <baselineDir> <currentDir> [thresholdPct=0.15]
 *
 * 确定性：截图前注入「禁用动画/过渡/光标闪烁」，稳定到同一帧再截（否则同 CSS 也会逐帧抖）。
 */
import { chromium } from 'playwright';
import { loadAuthState, DEFAULT_STATE_PATH } from './auth-state.mjs';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROUTES = [
  ['home', '/'],
  ['user-space-assets', '/user-space?tab=assets'],
  ['user-space-posts', '/user-space?tab=posts'],
  ['user-space-messages', '/user-space?tab=messages'],
  ['user-space-community', '/user-space?tab=community'],
  /* 设置（settings-glass.css 的宿主，共 13 处 @import）：主页 + 各子页。
     子页深链 = ?tab=settings&view=<slug>（见 SETTINGS_SECTIONS / compat 重定向）。 */
  ['settings-home', '/user-space?tab=settings'],
  ['settings-edit-profile', '/user-space?tab=settings&view=edit-profile'],
  ['settings-data-management', '/user-space?tab=settings&view=data-management'],
  ['settings-data-export', '/user-space?tab=settings&view=data-export'],
  ['settings-account-security', '/user-space?tab=settings&view=account-security'],
  ['settings-avatar-frame', '/user-space?tab=settings&view=avatar-frame'],
  ['settings-notification-settings', '/user-space?tab=settings&view=notification-settings'],
  ['settings-theme', '/user-space?tab=settings&view=theme'],
  ['settings-version', '/user-space?tab=settings&view=version'],
  ['settings-shipping-address', '/user-space?tab=settings&view=shipping-address'],
  ['settings-photo-albums', '/user-space?tab=settings&view=photo-albums'],
  ['settings-cloud-plus', '/user-space?tab=settings&view=cloud-plus'],
  /* 独立渲染的通知设置页（历史邮件深链落点，另一处 settings-glass 宿主） */
  ['notification-settings-page', '/user-space/pushplus-settings'],
];
const VIEWPORTS = [
  [1440, 900, 'landscape'],
  [390, 844, 'portrait'],
];
const THEMES = ['light', 'dark'];

const FREEZE = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;}`;
/* 登录态按 origin 存：并行 lane 在自己的端口登录后，用 AUTH_STATE 指向各自的 state 文件。 */
const STATE_PATH = process.env.AUTH_STATE || DEFAULT_STATE_PATH;

async function capture(base, outDir) {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
  });
  let n = 0;
  try {
    for (const theme of THEMES) {
      const ctx = await loadAuthState(browser, STATE_PATH, {
        viewport: { width: 1440, height: 900 },
        serviceWorkers: 'block',
      });
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem('boh-theme', t);
        } catch {
          /* ignore */
        }
      }, theme);
      const page = await ctx.newPage();
      for (const [name, route] of ROUTES) {
        for (const [w, h, vp] of VIEWPORTS) {
          await page.setViewportSize({ width: w, height: h });
          await page
            .goto(`${base}/#${route}`, { waitUntil: 'load', timeout: 30000 })
            .catch(() => {});
          await page.addStyleTag({ content: FREEZE }).catch(() => {});
          await page.waitForTimeout(2600);
          await page.addStyleTag({ content: FREEZE }).catch(() => {});
          const file = path.join(outDir, `${name}__${vp}__${theme}.png`);
          await page.screenshot({ path: file }).catch(() => {});
          n += 1;
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`[visual] 采集完成：${n} 张 → ${outDir}`);
}

async function diffPct(aPath, bPath, th = 16) {
  const a = await sharp(aPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(bPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return 100;
  const A = a.data;
  const B = b.data;
  let diff = 0;
  for (let i = 0; i < A.length; i += 4) {
    if (
      Math.abs(A[i] - B[i]) > th ||
      Math.abs(A[i + 1] - B[i + 1]) > th ||
      Math.abs(A[i + 2] - B[i + 2]) > th ||
      Math.abs(A[i + 3] - B[i + 3]) > th
    ) {
      diff += 1;
    }
  }
  return (diff / (A.length / 4)) * 100;
}

async function compare(baselineDir, currentDir, thresholdPct = 0.15) {
  /* 含实时数据的页面（消息列表/头像加载有先后）同 CSS 也会小幅抖 → 单独放宽，避免假红。 */
  const FLAKY_PREFIX = { 'user-space-messages': 2.5 };
  const effThreshold = (file) => {
    let t = thresholdPct;
    for (const [k, v] of Object.entries(FLAKY_PREFIX)) if (file.startsWith(k)) t = Math.max(t, v);
    return t;
  };
  const files = readdirSync(baselineDir).filter((f) => f.endsWith('.png'));
  let fail = 0;
  for (const f of files) {
    const b = path.join(baselineDir, f);
    const c = path.join(currentDir, f);
    let pct;
    try {
      pct = await diffPct(b, c);
    } catch {
      console.log(`  ✗ ${f}：缺失/无法比（基线有、当前无）`);
      fail += 1;
      continue;
    }
    const th = effThreshold(f);
    const ok = pct <= th;
    if (!ok) fail += 1;
    console.log(`  ${ok ? '✓' : '✗'} ${f}：差异 ${pct.toFixed(3)}%${ok ? '' : ` > ${th}%`}`);
  }
  console.log(`\n[visual] 比对 ${files.length} 张，超阈值 ${fail} 张${fail ? '（红）' : '（绿）'}`);
  if (fail) process.exitCode = 1;
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'capture') {
  capture(args[0] || 'http://localhost:5173', args[1] || '/tmp/boh-visual-baseline').catch((e) => {
    console.error('[visual] capture 失败：', e?.message || e);
    process.exitCode = 1;
  });
} else if (mode === 'compare') {
  compare(args[0], args[1], args[2] ? Number(args[2]) : undefined).catch((e) => {
    console.error('[visual] compare 失败：', e?.message || e);
    process.exitCode = 1;
  });
} else {
  console.log(
    '用法：capture <baseUrl> <outDir> | compare <baselineDir> <currentDir> [thresholdPct]',
  );
}
