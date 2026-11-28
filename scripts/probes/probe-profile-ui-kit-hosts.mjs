// 探针：Profile 域三件迁壳（plans/045 A4，2026-11-28）
//
// PostCreateModal / ProfileEditModal 迁 BohModal（flush 通栏 + BohButton footer），
// ProfilePostMenu 迁 BohDropdown（disable-sheet 保贴按钮形态）。
//
// ⚠️ 覆盖口径（如实声明，别当测过了）：ProfilePostMenu 的宿主是帖子卡片，
//    探针的空数据 mock 下个人主页没有帖子 ⇒ 菜单不可达。它的壳契约已被
//    probe-boh-dropdown-messages.mjs（27 条）与本探针之外的接线守卫覆盖，
//    这里如实 SKIP，不伪造。
//
// 守住：
//   B 编辑弹窗：role/aria、680 定宽、flush 让 banner 贴边（左缘 == 弹窗左缘）、Esc 关
//   C 发帖弹窗：600 定宽、footer BohButton 空内容禁用 → 填内容解锁 → 发布后弹窗关
//
// 用法：先 `npm run dev`，再 node scripts/probes/probe-profile-ui-kit-hosts.mjs
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://localhost:5173';
const USER_UUID = 'a1b2c3d4-0000-4000-8000-0000000000dd';

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

const browser = await chromium.launch({
  channel: process.env.PROBE_CHANNEL || 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*', '--no-sandbox'],
});

const boot = async (page, viewport) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  await page.route('**/rest/v1/**', (route) => {
    const url = route.request().url();
    if (url.includes('/rpc/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'content-range': '0-0/0' },
      body: '[]',
    });
  });
  await page.setViewportSize(viewport);
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(800);
  await page.evaluate((uid) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const s = pinia.state.value.auth;
    s.isLoggedIn = true;
    s.isInitialized = true;
    if (s.userInfo) Object.assign(s.userInfo, { username: 'probe_user', id: uid, role: 'user' });
  }, USER_UUID);
  await page.goto(`${BASE}/#/profile/probe_user`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  return errors;
};

await (async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = await boot(page, { width: 1280, height: 900 });

  // ---------- B) 编辑资料弹窗 ----------
  const editBtn = page.locator('.profile-edit-btn--primary').first();
  await editBtn.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  check('B0 编辑资料入口可见（本人主页）', await editBtn.isVisible().catch(() => false));
  await editBtn.click();
  await page.waitForSelector('.boh-modal__dialog', { timeout: 5000 });
  await page.waitForTimeout(700);

  const edit = await page.evaluate(() => {
    const dialog = document.querySelector('.boh-modal__dialog');
    if (!dialog) return null;
    const r = dialog.getBoundingClientRect();
    const banner = dialog.querySelector('.edit-banner-preview')?.getBoundingClientRect();
    return {
      role: dialog.getAttribute('role'),
      label: dialog.getAttribute('aria-label'),
      w: Math.round(r.width),
      left: Math.round(r.left),
      bannerLeft: banner ? Math.round(banner.left) : null,
      bannerW: banner ? Math.round(banner.width) : null,
      footerBtn: dialog.querySelector('.boh-modal__foot .boh-btn')?.textContent?.trim() || '',
    };
  });
  check(
    'B1 role=dialog + aria-label=编辑资料',
    edit?.role === 'dialog' && edit?.label === '编辑资料',
  );
  check('B2 定宽 680（壳 maxWidth 口子）', Math.abs((edit?.w ?? 0) - 680) <= 2, `w=${edit?.w}`);
  check(
    'B3 flush 通栏：banner 贴弹窗左缘（无 24px 内衬）',
    edit?.bannerLeft !== null && Math.abs(edit.bannerLeft - edit.left) <= 2,
    `dialogLeft=${edit?.left} bannerLeft=${edit?.bannerLeft}`,
  );
  check('B4 footer 保存钮走 BohButton', edit?.footerBtn === '保存', edit?.footerBtn);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('B5 Esc 关闭（壳焦点陷阱）', (await page.locator('.boh-modal__dialog').count()) === 0);

  // ---------- C) 发帖弹窗（空态 CTA 入口） ----------
  const cta = page.locator('.boh-empty-state__action').first();
  const ctaVisible = await cta.isVisible().catch(() => false);
  check('C0 空态 CTA 可见（空数据 mock 下本人主页即空态）', ctaVisible);
  if (ctaVisible) {
    await cta.click();
    await page.waitForSelector('.boh-modal__dialog', { timeout: 5000 });
    await page.waitForTimeout(600);
    const create = await page.evaluate(() => {
      const dialog = document.querySelector('.boh-modal__dialog');
      if (!dialog) return null;
      const r = dialog.getBoundingClientRect();
      return {
        label: dialog.getAttribute('aria-label'),
        w: Math.round(r.width),
        submitDisabled: dialog.querySelector('.boh-modal__foot .boh-btn')?.disabled ?? null,
        textarea: Boolean(dialog.querySelector('.post-textarea-large')),
      };
    });
    check('C1 role=dialog + aria-label=发布新动态', create?.label === '发布新动态');
    check('C2 定宽 600', Math.abs((create?.w ?? 0) - 600) <= 2, `w=${create?.w}`);
    check('C3 正文区在默认槽（textarea 存在）', create?.textarea === true);

    const disabledBefore = create?.submitDisabled === true;
    await page.locator('.post-textarea-large').fill('探针发的测试动态');
    await page.waitForTimeout(300);
    const disabledAfter = await page.evaluate(
      () => document.querySelector('.boh-modal__foot .boh-btn')?.disabled ?? null,
    );
    check(
      'C4 空内容禁用 → 填内容解锁（BohButton disabled 链路）',
      disabledBefore && disabledAfter === false,
      `before=${disabledBefore} after=${disabledAfter}`,
    );

    await page.evaluate(() => document.querySelector('.boh-modal__foot .boh-btn')?.click());
    await page.waitForTimeout(1200);
    check('C5 发布后弹窗关闭', (await page.locator('.boh-modal__dialog').count()) === 0);
  }

  console.log('  SKIP  ProfilePostMenu 壳契约（宿主需帖子数据，见文件头口径；接线由单测锁）');

  check('X0 无页面报错', errors.length === 0, errors.join(' | ').slice(0, 200));
  await ctx.close();
  console.log(`\n${passed} passed, ${failed} failed (1 SKIP)`);
  process.exitCode = failed === 0 ? 0 : 1;
})();

await browser.close();
