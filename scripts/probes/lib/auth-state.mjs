/**
 * auth-state.mjs — 真实登录态的「采集 / 复用」（全程不接触密码）
 *
 * 采集（CLI）：起一个**有头** Chrome，用户在弹出的窗口里手动登录；脚本检测到 pinia
 *   `auth.isLoggedIn === true` 后，把 Playwright `storageState` 写盘（含 Supabase 会话 token）。
 *   用法： node scripts/probes/lib/auth-state.mjs [baseUrl] [statePath]
 *   默认 baseUrl=http://[::1]:5173（dev），statePath=/tmp/boh-auth-state.json
 *
 * 复用（探针）：用 loadAuthState(browser) 建 context —— 该 context 带着真实会话，
 *   后端请求不再 401/42501，可验证真实数据内容。
 *
 * ⚠️ 存盘文件含会话凭据：只放 /tmp 等**非仓库**目录，勿提交、勿粘进对话。
 */
import { chromium } from 'playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ⚠️ 登录态采集必须用 http://localhost:5173：auth-login 的 CORS 白名单
//   （supabase/functions/_shared/cors.ts）只精确放行 localhost:5173-5176 / 127.0.0.1，
//   用 [::1] 或其它端口会 Origin 不匹配 → 登录报「服务暂不可用」。复用 storageState 时
//   也必须同源（localStorage 按 origin 隔离），否则读不到会话。
export const DEFAULT_BASE = 'http://localhost:5173';
export const DEFAULT_STATE_PATH = '/tmp/boh-auth-state.json';

/** pinia auth.isLoggedIn 判据（与 fake-login 同源入口）。 */
export function loggedInProbe() {
  return () => {
    try {
      return !!document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia?.state
        ?.value?.auth?.isLoggedIn;
    } catch {
      return false;
    }
  };
}

/**
 * 起有头浏览器等用户手动登录，成功后保存 storageState。
 * @returns 保存的 statePath
 */
export async function captureAuthState({
  base = DEFAULT_BASE,
  statePath = DEFAULT_STATE_PATH,
  timeoutMs = 10 * 60 * 1000,
} = {}) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
  });
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${base}/#/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    // 打印给用户的指引（窗口已在屏幕上）
    console.log(`[auth-state] 浏览器已打开：请在窗口里正常登录。`);
    console.log(
      `[auth-state] 登录成功后会自动保存到 ${statePath}（最多等 ${timeoutMs / 1000}s）。`,
    );
    await page.waitForFunction(loggedInProbe(), null, { timeout: timeoutMs, polling: 500 });
    // 等会话落盘 / 心跳一拍，确保 storageState 抓到 token
    await page.waitForTimeout(1800);
    await ctx.storageState({ path: statePath });
    console.log(`[auth-state] ✅ 登录态已保存：${statePath}（含会话 token，勿提交/勿粘贴）`);
    return statePath;
  } finally {
    await browser.close();
  }
}

/** 用已保存的登录态建 context（探针复用）。 */
export function loadAuthState(browser, statePath = DEFAULT_STATE_PATH, contextOptions = {}) {
  return browser.newContext({ ...contextOptions, storageState: statePath });
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const base = process.argv[2] || DEFAULT_BASE;
  const statePath = process.argv[3] || DEFAULT_STATE_PATH;
  captureAuthState({ base, statePath }).catch((err) => {
    console.error('[auth-state] 失败：', err?.message || err);
    process.exitCode = 1;
  });
}
