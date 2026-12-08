/**
 * fake-login.mjs — 可复用的「伪造登录」注入（探针/端到端验证共用）
 *
 * 口径（见 AGENTS.md）：伪造登录走**注入 pinia 的 auth store**，不要种 `sb-*-auth-token`。
 * 做法：拿到 `#app.__vue_app__.config.globalProperties.$pinia`，把 `auth.isLoggedIn / isInitialized`
 * 置真、合并 `userInfo`。⚠️ auth store 有 ~2 分钟会话心跳，无真实 session 时会把 isLoggedIn
 * 打回 false —— 所以**每次测量前都要幂等补打**（用 ensureLogin / gotoLoggedIn 的 settle 后再补一次）。
 *
 * 典型用法：
 *   import { gotoLoggedIn, ensureLogin } from './lib/fake-login.mjs';
 *   await page.goto(`${BASE}/#/`, { waitUntil: 'load' });
 *   await injectLogin(page);
 *   await page.evaluate(() => (window.location.hash = '#/user-space'));
 *   // 或一步到位：
 *   await gotoLoggedIn(page, BASE, '/user-space');
 *   // 之后每个测量动作前：
 *   await ensureLogin(page);
 *
 * 注意：注入只解决**前端路由守卫**；后端 Supabase 请求仍会 401（无真实 token）——
 * 用于验证「壳/导航/切换/前端 warn」足够，勿用于验证真实数据内容。
 */

export const DEFAULT_FAKE_USER = Object.freeze({
  id: '00ac36b4-6594-440f-a9c1-38b7bd47ee8b',
  username: 'probe_user',
  role: 'user',
  points: 42,
});

/** 等 Vue 应用挂载（#app 上有 __vue_app__）。返回是否等到。 */
export async function waitForApp(page, timeout = 30000) {
  let ok = true;
  await page
    .waitForFunction(() => !!document.querySelector('#app')?.__vue_app__, null, { timeout })
    .catch(() => {
      ok = false;
    });
  return ok;
}

/** 直接把 pinia auth store 打成已登录。返回是否注入成功。 */
export async function injectLogin(page, userOverrides = {}) {
  return page.evaluate(
    (overrides) => {
      try {
        const app = document.querySelector('#app');
        const pinia = app?.__vue_app__?.config?.globalProperties?.$pinia;
        const auth = pinia?.state?.value?.auth;
        if (!auth) return false;
        auth.isLoggedIn = true;
        auth.isInitialized = true;
        if (!auth.userInfo || typeof auth.userInfo !== 'object') auth.userInfo = {};
        Object.assign(auth.userInfo, overrides);
        return true;
      } catch {
        return false;
      }
    },
    { ...DEFAULT_FAKE_USER, ...userOverrides },
  );
}

/** 读当前 pinia auth.isLoggedIn。 */
export async function isLoggedIn(page) {
  return page.evaluate(() => {
    try {
      return !!document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia?.state
        ?.value?.auth?.isLoggedIn;
    } catch {
      return false;
    }
  });
}

/** 幂等补打：已登录则跳过，否则注入并等一拍再确认。 */
export async function ensureLogin(page, userOverrides = {}) {
  if (await isLoggedIn(page)) return true;
  await injectLogin(page, userOverrides);
  await page.waitForTimeout(120);
  return isLoggedIn(page);
}

/**
 * 一步到位：确保 app 挂载 → 注入登录 → 切到目标 hash → settle 后再补打一次。
 * @returns 最终是否处于登录态
 */
export async function gotoLoggedIn(
  page,
  base,
  hashPath,
  { userOverrides = {}, settleMs = 800 } = {},
) {
  await page.goto(`${base}/#/`, { waitUntil: 'load' }).catch(() => {});
  await waitForApp(page);
  await injectLogin(page, userOverrides);
  await page.evaluate((h) => {
    window.location.hash = `#${h}`;
  }, hashPath);
  await page.waitForTimeout(settleMs);
  await ensureLogin(page, userOverrides);
  return isLoggedIn(page);
}
