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
//   R 选图读文件失败/中止：注入一个 readAsDataURL 必失败的 FileReader，断言
//     「编辑层被放回 + 草稿还在 + 有可读反馈 + 关掉反馈仍停在编辑层」
//
// ⚠️ mock 必须给 profiles 一条真实行：`.single()` 把 Accept 换成 object+json，
//    回 `[]` 会当场报错、本人主页停在 loading，编辑入口根本不渲染（B0 直接 FAIL）。
//    其余查询回 `[]` + `content-range: 0-0/0`。
//
// 用法：先 `npm run dev`，再 node scripts/probes/probe-profile-ui-kit-hosts.mjs
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://localhost:5173';
const USER_UUID = 'a1b2c3d4-0000-4000-8000-0000000000dd';

/* 个人主页必须有真实 profile 行才脱离 loading（`.single()` 收到 [] 会当场报错，
   编辑入口根本不渲染）。mock 只满足页面读取所需的最小字段集。 */
const PROFILE_ROW = {
  id: USER_UUID,
  username: 'probe_user',
  bio: '',
  avatar_url: '',
  avatar_frame_url: '',
  join_date: '2026-01-01',
  points: 0,
  birth_month: null,
  birth_day: null,
  experience: 0,
  tags: [],
  role: 'user',
  is_boh_creator: false,
  creator_platform_ids: {},
  creator_platform_visibility: {},
  creator_platform_order: [],
  showcase_post_ids: [],
  last_active_at: null,
  hide_online_status: false,
  hide_follow_data: false,
  profile_background_url: '',
  profile_background_public_id: '',
  points_card_skin: '',
  points_card_image_url: '',
  points_card_image_public_id: '',
};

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

const boot = async (page, viewport, { fileReaderFailure = '' } = {}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  if (fileReaderFailure) {
    await page.addInitScript((mode) => {
      const NativeFileReader = window.FileReader;
      window.FileReader = class extends NativeFileReader {
        readAsDataURL(_file) {
          setTimeout(() => {
            const event = new ProgressEvent(mode);
            if (mode === 'abort') this.onabort?.(event);
            else this.onerror?.(event);
          }, 30);
        }
      };
    }, fileReaderFailure);
  }
  await page.route('**/rest/v1/**', (route) => {
    const request = route.request();
    const url = request.url();
    if (url.includes('/rpc/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
    }
    // `.single()` 会把 Accept 换成 object+json 并要求**对象**；其余查询要数组。
    const wantsObject = String(request.headers().accept || '').includes('object+json');
    if (wantsObject) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': '0-0/1' },
        body: JSON.stringify(PROFILE_ROW),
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

  // ---------- R) FileReader 失败 / 中止：恢复编辑层 + 可读反馈 ----------
  for (const mode of ['error', 'abort']) {
    const label = mode === 'error' ? '读取失败' : '读取中止';
    const expectedTitle = mode === 'error' ? '图片读取失败' : '已取消读取图片';
    const expectedMessage =
      mode === 'error' ? '无法读取所选图片，请重新选择' : '图片读取已取消，请重新选择';
    const failureCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const failurePage = await failureCtx.newPage();
    const failureErrors = await boot(
      failurePage,
      { width: 1280, height: 900 },
      {
        fileReaderFailure: mode,
      },
    );
    const failureEditBtn = failurePage.locator('.profile-edit-btn--primary').first();
    await failureEditBtn.waitFor({ state: 'visible', timeout: 12000 });
    await failureEditBtn.click();
    await failurePage.waitForSelector('.boh-modal__dialog', { timeout: 5000 });
    await failurePage.locator('.edit-form-grid input[type="text"]').fill('保留的草稿');
    await failurePage.setInputFiles('input[type="file"][accept="image/*"]', {
      name: 'unreadable.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not-a-readable-image'),
    });
    await failurePage
      .waitForSelector('.common-alert-modal', { state: 'visible', timeout: 4000 })
      .catch(() => {});

    const recovery = await failurePage.evaluate(() => {
      const alert = document.querySelector('.common-alert-modal');
      const edit = document.querySelector('.boh-modal__dialog');
      return {
        alertTitle: alert?.querySelector('.alert-title')?.textContent?.trim() || '',
        alertMessage: alert?.querySelector('.alert-message')?.textContent?.trim() || '',
        editRestored: edit?.getAttribute('aria-label') === '编辑资料',
        draft: edit?.querySelector('.edit-form-grid input[type="text"]')?.value || '',
        cropCount: document.querySelectorAll('.glass-modal-overlay').length,
      };
    });
    check(
      `R-${mode}-1 ${label}显示明确标题`,
      recovery.alertTitle === expectedTitle,
      recovery.alertTitle,
    );
    check(
      `R-${mode}-2 ${label}显示可操作的反馈`,
      recovery.alertMessage === expectedMessage,
      recovery.alertMessage,
    );
    check(
      `R-${mode}-3 ${label}后恢复编辑弹窗`,
      recovery.editRestored && recovery.cropCount === 0,
      `edit=${recovery.editRestored} crop=${recovery.cropCount}`,
    );
    check(`R-${mode}-4 ${label}后编辑草稿保留`, recovery.draft === '保留的草稿', recovery.draft);

    if (recovery.alertTitle) {
      await failurePage.locator('.alert-confirm-btn').click();
      await failurePage.waitForTimeout(400);
    }
    check(
      `R-${mode}-5 关闭反馈后仍停在编辑弹窗`,
      (await failurePage.locator('.boh-modal__dialog[aria-label="编辑资料"]').count()) === 1,
    );
    check(
      `R-${mode}-6 ${label}流程无页面报错`,
      failureErrors.length === 0,
      failureErrors.join(' | ').slice(0, 200),
    );
    await failureCtx.close();
  }

  console.log('  SKIP  ProfilePostMenu 壳契约（宿主需帖子数据，见文件头口径；接线由单测锁）');

  check('X0 无页面报错', errors.length === 0, errors.join(' | ').slice(0, 200));
  await ctx.close();
  console.log(`\n${passed} passed, ${failed} failed (1 SKIP)`);
  process.exitCode = failed === 0 ? 0 : 1;
})();

await browser.close();
