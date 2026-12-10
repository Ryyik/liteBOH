/**
 * probe-login-modal-sweep.mjs — 弹窗登录成功的扫波转场观感验收
 *
 * 背景：全站登录入口走的都是 App 级登录弹窗（顶栏「登录」→ `showLoginModal = true`）。
 * 弹窗模式不换页，所以早先的 sweep 只在独立 `/login` 页播 —— 桌面/竖屏实际都看不到。
 * 现在改为「围着登录层消失」播一次：旧快照＝卡片还在，彩带走过后＝页面已经属于你。
 *
 * 本探针不伪造登录成功，直接复刻组件内的同一段调用（同一 `sweepTurn`、同一起波点、
 * 同一个 change：关弹窗 → 等 220ms 退场 → 下一帧），只看**画面**是否成立：
 *   · 彩带真的出现（不是只有倾身）；
 *   · 彩带后面的「新页面」里没有残留的登录卡片。
 *
 * 用法：node scripts/probes/probe-login-modal-sweep.mjs http://[::1]:5173
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://[::1]:5173';
const OUT = process.env.OUT || 'debug-screenshots/login-modal-sweep';
const TUNE = JSON.parse(process.env.TUNE || '{}');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

for (const [label, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['portrait', { width: 390, height: 844 }],
]) {
  const ctx = await browser.newContext({
    viewport,
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });

  // 打开全局登录弹窗（生产入口同一条：authStore.showLoginModal = true）
  await page.evaluate(() => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    pinia.state.value.auth.showLoginModal = true;
  });
  await page.waitForSelector('.boh-login-modal-container', { timeout: 15000 });
  await page.waitForTimeout(900);

  const result = await page.evaluate(async (tune) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const mod = await import('/src/utils/liquid-sweep.js');
    const card = document.querySelector('.boh-login-modal-container');
    const rect = card.getBoundingClientRect();
    // 与组件里的 modalSweepPoint 同一条口径：卡片中心 x、顶边 y（线性带）
    const at = {
      x: Math.min(Math.max(rect.left + rect.width / 2, 0), window.innerWidth),
      y: 0,
    };
    const played = await mod.sweepTurn({
      at,
      // 调色试验：TUNE='{"brightness":1.2}' node scripts/probes/... （生产值在 liquid-sweep.js）
      tune,
      change: async () => {
        pinia.state.value.auth.showLoginModal = false;
        await new Promise((r) => setTimeout(r, 260));
      },
    });
    return { played, at, rect: { w: Math.round(rect.width), h: Math.round(rect.height) } };
  }, TUNE);
  console.log(`[modal-sweep/${label}] ${JSON.stringify(result)}`);

  const shots = [180, 420, 620, 820, 1100, 1500];
  let last = 0;
  for (const t of shots) {
    await page.waitForTimeout(t - last);
    last = t;
    await page.screenshot({ path: `${OUT}/${label}-t${t}.png` });
  }

  const modalGone = await page.evaluate(
    () => !document.querySelector('.boh-login-modal-container'),
  );
  console.log(`[modal-sweep/${label}] 弹窗已移除：${modalGone}`);
  await ctx.close();
}

await browser.close();
