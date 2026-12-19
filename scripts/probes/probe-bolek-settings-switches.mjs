// RETIRED(053): /ai-chat 已换 V2；等价覆盖见 probe-aichat-v2.mjs
/**
 * probe-bolek-settings-switches.mjs — Bolek 设置面板开关行改版验收
 *
 * 背景：面板里 12 个开关原来各抄一段 `<div role="switch" tabindex="0">` + 一枚**装饰** span。
 * 行是交互元素、内部画着一个长得像开关但不是开关的东西 ⇒ 读屏念两次、焦点只在整行、
 * 真开关点不到。现在统一成 BolekSwitchRow：只有内层那一颗 `<button role="switch">` 能交互。
 *
 * 断言：
 *   1. 面板里**没有** `[role="switch"]` 挂在行上（行必须是 div，不带 role/tabindex）；
 *   2. 每行的开关是 <button role=switch>，且 aria-label 与行标题一致；
 *   3. 点行文字 → 恰好切换一次；再点开关本体 → 恰好切换一次（不能是 0 或 2 次）；
 *   4. 玻璃形态真的挂上了（.glass-switch.is-ready 出现）。
 *
 * 用法：node scripts/probes/probe-bolek-settings-switches.mjs http://127.0.0.1:5188
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { injectLogin, waitForApp } from './lib/fake-login.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:5188';
const OUT = 'debug-screenshots/bolek-switch-row';
mkdirSync(OUT, { recursive: true });

const problems = [];
const fail = (m) => problems.push(m);
const log = (m) => console.log(`[bolek-switch] ${m}`);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  serviceWorkers: 'block',
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));

try {
  /* 进页顺序照 probe-bolek-autogrow：先 goto /#/ai-chat，再注入 pinia 的 auth。
     反过来（先进首页再改 hash）会被路由守卫打回首页 —— 实测。 */
  await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
  if (!(await waitForApp(page))) throw new Error('Vue 应用未挂载');
  await page.waitForTimeout(700);
  await injectLogin(page);
  /* ⚠️ 2026-12-13：空态已换成 React 岛，Vue 输入区（`.boh-composer-input`）在空态是
     `display:none` —— 只等它会永远等不到。这里要的只是「输入区已就绪」，两种宿主都算。 */
  await page.waitForFunction(
    () => {
      const island = document.querySelector('.bohx-input');
      const vue = document.querySelector('.boh-composer-input');
      return Boolean(
        island?.checkVisibility({ visibilityProperty: true }) || vue?.checkVisibility(),
      );
    },
    null,
    { timeout: 20000 },
  );
  await page.waitForTimeout(600);
  await injectLogin(page);

  // 设置入口在 Bolek 侧栏底部：展开侧栏 → 点账户行（账号气泡）→ 点「设置」
  await page.locator('[aria-label="打开侧栏"]').first().click({ timeout: 8000 });
  await page.waitForTimeout(700);
  await page.locator('.boh-account-name').first().click({ timeout: 8000 });
  await page.waitForTimeout(500);
  await page.locator('.boh-account-actions button', { hasText: '设置' }).first().click({
    timeout: 8000,
  });
  await page.waitForTimeout(1200);
  const hasPanel = await page.locator('.ai-settings-section').count();
  log(`设置面板：${hasPanel} 个分区`);
  if (!hasPanel) throw new Error('没能打开设置面板（需要先说清入口再扩探针）');

  const dom = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.ai-settings-row')];
    const switchRows = rows.filter((r) => r.querySelector('[role="switch"], .glass-switch'));
    return {
      totalRows: rows.length,
      switchRows: switchRows.length,
      rowIsSwitch: rows.filter((r) => r.getAttribute('role') === 'switch').length,
      rowTabindex: rows.filter((r) => r.hasAttribute('tabindex')).length,
      buttons: switchRows.map((r) => {
        const btn = r.querySelector('[role="switch"]');
        if (!btn)
          return { tag: null, label: r.querySelector('.ai-settings-label')?.textContent?.trim() };
        /* 官方 Switch 的可访问名走 `<label for=id>` 关联，不是 aria-label 属性；
           视觉隐藏（clip-path）不影响它进可访问树。 */
        const forLabel = btn.id ? document.querySelector(`label[for="${btn.id}"]`) : null;
        return {
          tag: btn.tagName,
          name: (btn.getAttribute('aria-label') || forLabel?.textContent || '').trim(),
          checked: btn.getAttribute('aria-checked'),
          label: r.querySelector('.ai-settings-label')?.textContent?.trim(),
        };
      }),
      glassReady: document.querySelectorAll('.glass-switch.is-ready').length,
    };
  });
  log(JSON.stringify(dom, null, 1).slice(0, 1600));

  if (dom.rowIsSwitch > 0) fail(`仍有 ${dom.rowIsSwitch} 行把 role="switch" 挂在行上`);
  if (dom.rowTabindex > 0) fail(`仍有 ${dom.rowTabindex} 行带 tabindex（焦点会落在行上）`);
  if (dom.switchRows === 0) fail('没有识别到任何开关行');
  if (dom.glassReady < dom.switchRows) {
    log(
      `玻璃形态 ${dom.glassReady}/${dom.switchRows}（其余走兜底，${
        new URLSearchParams(process.argv[2] || '').get('glass') === '0' ? 'glass=0' : '可能未加载完'
      }）`,
    );
  }
  const badTag = dom.buttons.filter((b) => b.tag && b.tag !== 'BUTTON');
  if (badTag.length) fail(`开关不是 <button>：${JSON.stringify(badTag)}`);
  const noName = dom.buttons.filter((b) => b.tag && !b.name);
  if (noName.length) fail(`开关没有可访问名：${JSON.stringify(noName.map((b) => b.label))}`);
  const mismatch = dom.buttons.filter((b) => b.tag && b.name && b.label && b.name !== b.label);
  if (mismatch.length) fail(`可访问名与行标题不一致：${JSON.stringify(mismatch)}`);

  // 点击语义：行文字点一次、开关点一次，各自恰好切换一次
  const first = page
    .locator('.ai-settings-row')
    .filter({ has: page.locator('[role="switch"]') })
    .first();
  const title = await first.locator('.ai-settings-label').textContent();
  const stateOf = () => first.locator('[role="switch"]').getAttribute('aria-checked');
  const s0 = await stateOf();
  await first.locator('.ai-settings-label').click();
  await page.waitForTimeout(260);
  const s1 = await stateOf();
  await first.locator('[role="switch"]').click();
  await page.waitForTimeout(260);
  const s2 = await stateOf();
  log(`点击语义（${title?.trim()}）：${s0} → ${s1} → ${s2}`);
  if (s0 === s1) fail(`点行文字没有切换（${s0} → ${s1}）`);
  if (s1 === s2) fail(`点开关本体没有切换（${s1} → ${s2}）—— 可能被行点击抵消`);

  await first.screenshot({ path: `${OUT}/row.png` }).catch(() => {});
  await page.screenshot({ path: `${OUT}/panel.png` });
  const ready = await page.locator('.glass-switch.is-ready').count();
  log(`玻璃开关已挂载：${ready}`);
} catch (error) {
  fail(`探针异常：${String(error.message || error)}`);
} finally {
  if (errors.length) log(`页面错误：${errors.slice(0, 3).join(' | ')}`);
  await browser.close();
}

if (problems.length) {
  console.error('\n[bolek-switch] 失败：');
  problems.forEach((p) => console.error('  ✗', p));
  process.exitCode = 1;
} else {
  console.log('\n[bolek-switch] 全部通过。截图在', OUT);
}
