/**
 * 探针：会话过期反馈（相机页）
 *
 * 覆盖相机页在「会话过期」时的行为：触发过期 → 出现过期 gate，视频节点消失。
 *
 * 依赖本地 dev server（默认 http://[::1]:5173）。
 * 判据为「DOM 状态」而非网络数据。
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

const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

await page.goto(`${BASE}/#/user-space?tab=community`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
  timeout: 30000,
});

const PROBE_UID = '00000000-0000-4000-8000-000000000013';

// ---- 相机过期停流 ----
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
