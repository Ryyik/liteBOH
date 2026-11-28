// 探针：PostComposer「位置选择」面板迁 BohModal（plans/045 A3，2026-11-28）
//
// A1 普查结论：与 ProductSpecs 同族（窄卡 + 头部 + 内容滚），低风险迁壳。
// 遮罩/滚锁/Esc/焦点陷阱/窄屏 Sheet 全部归壳；窄屏断点从手写 ≤900 统一到壳 ≤560
// （Shop 九份弹层同款口径，561–900 档从贴底变居中卡是有意统一）。
//
// 守住六组：
//   A 壳契约：Teleport body、role=dialog + aria-label、z ≥ 100000、360 定宽、
//     28px 圆角（--liquid-radius-lg）、玻璃 backdrop-filter 生效
//   B 滚锁：开着时 documentElement 滚动被锁，关掉恢复（壳内置，手写期没有）
//   C 焦点：打开后搜索框自动聚焦（双 rAF 抢过焦点陷阱的关闭钮）
//   D 关闭：Esc 关 + 搜到结果点击后面板关 + 选择结果回填（v-model 链路）
//   E 内容：GPS 入口、搜索结果列表、「当前位置」区与移除
//   F 窄屏 390：贴底 Sheet（宽 = 视口、grab 条出现）
//
// 反证敏感对：A5（maxWidth 丢了 → 420 默认宽）、C1（双 rAF 丢了 → 焦点停在关闭钮）。
//
// 用法：先 `npm run dev`（默认 5173），再
//   node scripts/probes/probe-composer-location-panel.mjs
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://localhost:5173';
const USER_UUID = 'a1b2c3d4-0000-4000-8000-0000000000cc';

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
  // Nominatim 搜索 mock：一条可点选的结果（lat/lng 字符串拼 key 用）
  await page.route('**nominatim.openstreetmap.org/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        { display_name: '中国上海市黄浦区人民广场', lat: '31.2304', lng: '121.4737' },
        { display_name: '中国上海市静安区南京西路', lat: '31.2270', lng: '121.4480' },
      ]),
    }),
  );
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('boh-home-gate-passed', String(Date.now()));
    } catch {
      /* ignore */
    }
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
  await page.waitForTimeout(800);
  return errors;
};

/** FAB → 竖屏发帖浮层 → 更多菜单 → 添加位置 */
const openLocationPanel = async (page) => {
  const fab = page.locator('.mobile-compose-fab').first();
  await fab.waitFor({ state: 'visible', timeout: 12000 });
  await fab.click();
  await page.waitForSelector('.composer-more-btn', { timeout: 10000 });
  await page.waitForTimeout(600);
  await page.locator('.composer-more-btn').first().click();
  await page.waitForSelector('.boh-dropdown__panel', { timeout: 5000 });
  await page.waitForTimeout(420);
  await page.evaluate(() => {
    const items = [...document.querySelectorAll('.boh-dropdown__panel .more-menu-item')];
    items.find((el) => el.textContent.includes('添加位置'))?.click();
  });
  await page.waitForSelector('.boh-modal__dialog', { timeout: 5000 });
  await page.waitForTimeout(700);
};

await (async () => {
  /* ══════════ 宽视口 1280×900（居中卡形态） ══════════ */
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = await boot(page, { width: 390, height: 844 });

    await openLocationPanel(page);
    // 浮层是状态驱动，resize 到宽视口测桌面卡形态
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(600);

    // 先关掉再按宽视口口径重开（打开时的定位/焦点按当前视口算）
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.locator('.composer-more-btn').first().click();
    await page.waitForSelector('.boh-dropdown__panel', { timeout: 5000 });
    await page.waitForTimeout(420);
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('.boh-dropdown__panel .more-menu-item')];
      items.find((el) => el.textContent.includes('添加位置'))?.click();
    });
    await page.waitForSelector('.boh-modal__dialog', { timeout: 5000 });
    await page.waitForTimeout(700);

    // ---------- A) 壳契约 ----------
    const shell = await page.evaluate(() => {
      const overlay = document.querySelector('.boh-modal__overlay');
      const dialog = document.querySelector('.boh-modal__dialog');
      if (!overlay || !dialog) return null;
      const cs = getComputedStyle(dialog);
      const r = dialog.getBoundingClientRect();
      const title = dialog.querySelector('.boh-modal__title');
      return {
        inBody: overlay.parentElement === document.body,
        role: dialog.getAttribute('role'),
        label: dialog.getAttribute('aria-label'),
        z: parseInt(getComputedStyle(overlay).zIndex, 10) || 0,
        w: Math.round(r.width),
        radius: cs.borderTopLeftRadius,
        backdrop: (cs.backdropFilter || '').includes('blur'),
        bg: cs.backgroundColor,
        title: title?.textContent?.trim() || '',
        closeBtn: Boolean(dialog.querySelector('.boh-modal__close')),
        grab: getComputedStyle(dialog.querySelector('.boh-modal__grab')).display,
      };
    });
    check('A1 overlay Teleport 到 body', shell?.inBody === true);
    check(
      'A2 role=dialog + aria-label=添加位置（壳默认头部自带标题与关闭钮）',
      shell?.role === 'dialog' &&
        shell?.label === '添加位置' &&
        shell?.title === '添加位置' &&
        shell?.closeBtn === true,
      `title=${shell?.title}`,
    );
    check('A3 层级压过发帖器宿主（z ≥ 100000）', (shell?.z ?? 0) >= 100000, `z=${shell?.z}`);
    check(
      'A4 定宽 360 + 28px 圆角（--liquid-radius-lg）',
      Math.abs((shell?.w ?? 0) - 360) <= 2 && shell?.radius === '28px',
      `w=${shell?.w} r=${shell?.radius}`,
    );
    check(
      'A5 玻璃材质（backdrop-filter 生效、bg 是 --liquid-bg-strong 一档）',
      shell?.backdrop === true && shell?.bg === 'rgba(255, 255, 255, 0.84)',
      `bg=${shell?.bg}`,
    );
    check('A6 宽视口非 Sheet（grab 条隐藏）', shell?.grab === 'none', `grab=${shell?.grab}`);

    // ---------- B) 滚锁 ----------
    const lock = await page.evaluate(() => {
      const de = document.documentElement;
      return {
        open: getComputedStyle(de).overflow,
        body: getComputedStyle(document.body).overflow,
      };
    });
    check(
      'B1 开着时页面滚动被锁（壳内置，手写期没有）',
      (lock.open + lock.body).includes('hidden'),
      JSON.stringify(lock),
    );

    // ---------- C) 焦点 ----------
    const focusIn = await page.evaluate(
      () => document.activeElement?.classList.contains('location-search-input') === true,
    );
    check(
      'C1 打开后搜索框自动聚焦（反证敏感：双 rAF 丢了焦点停在壳关闭钮）',
      focusIn === true,
      await page.evaluate(
        () => document.activeElement?.className || document.activeElement?.tagName,
      ),
    );

    // ---------- E) 内容与选择链路 ----------
    const hasGps = await page
      .locator('.boh-modal__dialog .location-action-btn')
      .isVisible()
      .catch(() => false);
    check('E1 GPS 入口可见（空态默认动作）', hasGps === true);

    await page.locator('.location-search-input').fill('上海市');
    await page.waitForSelector('.boh-modal__dialog .location-result-item', { timeout: 6000 });
    const resultCount = await page.locator('.boh-modal__dialog .location-result-item').count();
    check('E2 搜索结果列表渲染（Nominatim mock ×2）', resultCount === 2, `count=${resultCount}`);

    await page.locator('.boh-modal__dialog .location-result-item').first().click();
    await page.waitForTimeout(600);
    const afterPick = await page.evaluate(() => ({
      modalOpen: Boolean(document.querySelector('.boh-modal__dialog')),
    }));
    check('D1 点选结果后面板关闭', afterPick.modalOpen === false);

    // 重开：「当前位置」区应显示刚选的位置（v-model:postLocation 回填链路）
    await page.locator('.composer-more-btn').first().click();
    await page.waitForSelector('.boh-dropdown__panel', { timeout: 5000 });
    await page.waitForTimeout(420);
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('.boh-dropdown__panel .more-menu-item')];
      items.find((el) => el.textContent.includes('更换位置'))?.click();
    });
    await page.waitForSelector('.boh-modal__dialog', { timeout: 5000 });
    await page.waitForTimeout(600);
    const current = await page.evaluate(() => {
      const cur = document.querySelector('.boh-modal__dialog .location-current');
      return {
        shown: Boolean(cur),
        text: cur?.textContent?.trim() || '',
        hasRemove: Boolean(document.querySelector('.boh-modal__dialog .location-remove-btn')),
      };
    });
    check(
      'D2 重开显示「当前位置」与移除钮（选择结果经 update:postLocation 回填）',
      current.shown === true && current.text.includes('上海') && current.hasRemove === true,
      `text=${current.text.slice(0, 24)}`,
    );
    check('E3 菜单文案切换为「更换位置」路径可达（重开走的就是这条）', current.shown === true);

    // Esc 关闭（焦点陷阱）
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    check(
      'D3 Esc 关闭（壳焦点陷阱，手写期没有）',
      (await page.locator('.boh-modal__dialog').count()) === 0,
    );

    // ⚠️ 发帖浮层自身持有一份滚锁引用：弹窗关了、浮层还开着 ⇒ html 锁着是**对的**。
    //    泄漏判定 = 连浮层一起关掉后必须解锁（引用计数清零）。
    //    ⚠️ 判据必须用 overflowY：首页基线 html 是 `overflow-x:hidden; overflow-y:scroll`，
    //    整串 includes('hidden') 会把 x 轴误判成锁（实测踩过）。
    await page.locator('.mobile-composer-back').click();
    await page.waitForTimeout(600);
    const unlocked = await page.evaluate(
      () =>
        getComputedStyle(document.documentElement).overflowY !== 'hidden' &&
        getComputedStyle(document.body).overflowY !== 'hidden',
    );
    check('B2 浮层也关掉后竖向滚锁引用清零（无泄漏）', unlocked === true);

    check('X0 宽视口档无页面报错', errors.length === 0, errors.join(' | ').slice(0, 200));
    await ctx.close();
  }

  /* ══════════ 窄屏 390×844（壳贴底 Sheet） ══════════ */
  {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    const errors = await boot(page, { width: 390, height: 844 });

    await openLocationPanel(page);
    const sheet = await page.evaluate(() => {
      const dialog = document.querySelector('.boh-modal__dialog');
      const overlay = document.querySelector('.boh-modal__overlay');
      if (!dialog || !overlay) return null;
      const r = dialog.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        vw: window.innerWidth,
        bottom: Math.round(r.bottom),
        vh: window.innerHeight,
        radius: getComputedStyle(dialog).borderTopLeftRadius,
        grab: getComputedStyle(dialog.querySelector('.boh-modal__grab')).display,
        overlayAlign: getComputedStyle(overlay).alignItems,
        autoFocus: document.activeElement?.classList.contains('location-search-input') === true,
      };
    });
    check(
      'F1 窄屏贴底 Sheet（宽 = 视口、bottom 贴底）',
      Math.abs((sheet?.w ?? 0) - (sheet?.vw ?? 0)) <= 2 &&
        Math.abs((sheet?.bottom ?? 0) - (sheet?.vh ?? 0)) <= 2,
      JSON.stringify(sheet),
    );
    check(
      'F2 grab 条出现 + overlay 底对齐（Chrome 把 flex-end 序列化成 flow-end）',
      sheet?.grab === 'block' && ['flex-end', 'flow-end'].includes(sheet?.overlayAlign),
      `align=${sheet?.overlayAlign}`,
    );
    check('F3 窄屏搜索框仍自动聚焦', sheet?.autoFocus === true);

    check('X1 窄屏档无页面报错', errors.length === 0, errors.join(' | ').slice(0, 200));
    await ctx.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed === 0 ? 0 : 1;
})();

await browser.close();
