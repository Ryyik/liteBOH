/**
 * 探针：会话过期反馈（2026-11-29 SDD Task 13)
 *
 * 覆盖受保护页面在「会话过期」时的四类行为：
 *   1. 过期态挂载（mount-while-expired）：带着过期标记进入 /user-space/albums，
 *      私密影集不得渲染，必须直接显示「会话已过期，请重新登录」。
 *   2. 过期清理：在列表页内触发过期 → 私密内容清空、过期提示出现。
 *   3. 重登恢复（re-login reinit）：sessionExpired true→false 后过期遮挡消失。
 *   4. 相机过期停流：相机页触发过期 → 出现过期 gate，视频节点消失。
 *
 * 依赖本地 dev server（默认 http://[::1]:5173）。
 * ⚠️ 本探针在 worktree 的返修会话里**未执行**（无 dev server / 后端），
 *    仅作为可运行的验收脚本提交；判据为「DOM 状态」而非网络数据，故不依赖真实影集。
 * 反证：删掉页面里的 onExpire / onRestore / isBlocked 接线，对应断言必红。
 */
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://[::1]:5173';

let pass = 0;
let fail = 0;
const check = (name, cond, detail) => {
  if (cond) {
    pass += 1;
    console.log('PASS ', name, detail === undefined ? '' : '— ' + detail);
  } else {
    fail += 1;
    console.log('FAIL ', name, detail === undefined ? '' : '— ' + detail);
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const patchAuth = (page, patch) =>
  page.evaluate((p) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const store = pinia._s.get('auth');
    store.isLoggedIn = p.isLoggedIn;
    Object.assign(store.userInfo, p.userInfo || {});
    store.sessionExpired = p.sessionExpired;
    store.sessionExpiryVersion = p.sessionExpiryVersion ?? store.sessionExpiryVersion;
  }, patch);

const navigate = async (page, hash) => {
  await page.evaluate((h) => {
    window.location.hash = h;
  }, hash);
  await page.waitForTimeout(900);
};

const pageText = (page, sel) =>
  page
    .locator(sel)
    .first()
    .innerText()
    .catch(() => '');

const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

await page.goto(`${BASE}/#/user-space?tab=community`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
  timeout: 30000,
});

const PROBE_UID = '00000000-0000-4000-8000-000000000013';

// ---- 1) 过期态挂载 ----
await patchAuth(page, {
  isLoggedIn: true, // 守卫放行（持久化的「已登录」仍在），但服务端会话已失效
  userInfo: { id: PROBE_UID, username: 'probe_user', role: 'user' },
  sessionExpired: true,
  sessionExpiryVersion: 1,
});
await navigate(page, '#/user-space/albums');
await page.waitForSelector('.photo-albums-page', { timeout: 20000 });
const mountCards = await page.locator('.pa-card').count();
const mountText = await pageText(page, '.photo-albums-page');
check('mount-while-expired：私密影集卡不渲染', mountCards === 0, `cards=${mountCards}`);
check(
  'mount-while-expired：显示重登提示',
  mountText.includes('会话已过期，请重新登录'),
  mountText.slice(0, 40),
);

// ---- 2) 列表页内过期清理 ----
await patchAuth(page, {
  isLoggedIn: true,
  userInfo: { id: PROBE_UID, username: 'probe_user', role: 'user' },
  sessionExpired: false,
  sessionExpiryVersion: 1,
});
await navigate(page, '#/user-space?tab=community');
await navigate(page, '#/user-space/albums');
await page.waitForSelector('.photo-albums-page', { timeout: 20000 });
await page.evaluate(() => {
  const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
  void pinia._s.get('auth').expireSession();
});
await page.waitForTimeout(700);
const expiredCards = await page.locator('.pa-card').count();
const expiredText = await pageText(page, '.photo-albums-page');
check('expiry：过期后私密影集清空', expiredCards === 0, `cards=${expiredCards}`);
check('expiry：过期后显示重登提示', expiredText.includes('会话已过期，请重新登录'));

// ---- 3) 重登恢复 ----
await patchAuth(page, {
  isLoggedIn: true,
  userInfo: { id: PROBE_UID, username: 'probe_user', role: 'user' },
  sessionExpired: false, // 触发 onRestore
});
await page.waitForTimeout(900);
const recoveredText = await pageText(page, '.photo-albums-page');
check(
  're-login：过期遮挡消失',
  !recoveredText.includes('会话已过期，请重新登录'),
  recoveredText.slice(0, 40),
);

// ---- 4) 相机过期停流 ----
await patchAuth(page, {
  isLoggedIn: true,
  userInfo: { id: PROBE_UID, username: 'probe_user', role: 'user' },
  sessionExpired: false,
});
await navigate(page, '#/user-space/note/camera');
await page.waitForTimeout(600);
await page.evaluate(() => {
  const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
  void pinia._s.get('auth').expireSession();
});
let cameraGate = false;
try {
  await page.waitForSelector('[data-testid=camera-session-expired]', { timeout: 8000 });
  cameraGate = true;
} catch {
  cameraGate = false;
}
const videoCount = await page.locator('.boh-cam__video').count();
check('camera：过期后显示停机 gate', cameraGate);
check('camera：过期后视频节点消失', videoCount === 0, `video=${videoCount}`);

check('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
