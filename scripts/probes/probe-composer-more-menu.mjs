// 探针：PostComposer「更多」面板迁 BohDropdown panel 变体（plans/045 A2，2026-11-28）
//
// 2026-11-28 用户拍板「保网格」：壳加 panel 档（无指示器 + #head 钉住头部 +
// 材质回落 --liquid-bg 一档），网格布局与动作项留在宿主，定位/翻转/窄屏上拉/
// 外点/Esc/焦点归还全部归壳。
//
// ⚠️ 宿主事实（2026-11-28 普查修正）：桌面内嵌发帖卡已不存在 —— PostComposer 只有
// 两个挂点：竖屏发帖浮层（ForumMain，isMobileComposer=true）与帖子编辑态
// （PostDetail，edit-mode=true 时更多菜单整体隐藏）。所以「更多」菜单的所有形态
// 都从浮层宿主走：FAB 开浮层 → **resize 到宽视口** 得 panel 形态（iPad 竖屏
// 1024 宽同理，这是该形态的真实落点），390 竖屏得 Sheet 形态。
//
// 守住五组：
//   A 壳契约（宽视口）：Teleport 到 body、role=menu、panel 档类、无指示器、
//     材质 0.72、层级压过发帖器宿主（z=100000）、定宽 280（minWidth 掉了缩到 180）、
//     面板锚在触发器上方（top-end 翻转）
//   B 网格：#head 头部条 + 3 列网格轨道 + 条目 min-height 56
//   C 动作：提及用户写入 @、添加位置打开位置面板、浮层宿主有「拍照」项
//   D 关闭：Esc / 外点 / 头部关闭钮 / 焦点归还触发器 / aria-expanded 同步
//   E 窄屏 390：上拉 Sheet（贴底 12px、左右 12px）、4 列网格、头部仍在
//
// 反证敏感对：A4（panel 档丢了 → 箭头回来）、B2（网格列数被改 → 宽度与轨道双红）、
// B2（网格列数）、E1（窄屏没走壳的 Sheet）。
//
// 用法：先 `npm run dev`（默认 5173），再
//   node scripts/probes/probe-composer-more-menu.mjs
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://localhost:5173';
const USER_UUID = 'a1b2c3d4-0000-4000-8000-0000000000bb';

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

/** 登录态 + 网络兜底（与 probe-boh-dropdown-messages 同法：运行时改 Pinia state） */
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
  // 跳过首屏开场画（dev 裸 key，值为时间戳）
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

/** FAB → 竖屏发帖浮层（「更多」菜单的唯一活宿主，见文件头说明） */
const openComposerOverlay = async (page) => {
  const fab = page.locator('.mobile-compose-fab').first();
  await fab.waitFor({ state: 'visible', timeout: 12000 });
  await fab.click();
  await page.waitForSelector('.composer-more-btn', { timeout: 10000 });
  await page.waitForTimeout(600);
};

const openMenu = async (page) => {
  await page.locator('.composer-more-btn').first().click();
  await page.waitForSelector('.boh-dropdown__panel', { timeout: 5000 });
  await page.waitForTimeout(420);
};

await (async () => {
  /* ══════════ 宽视口档 1280×900（浮层宿主 + resize → panel 形态） ══════════ */
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = await boot(page, { width: 390, height: 844 });

    await openComposerOverlay(page);
    // 浮层是状态驱动（isMobileComposerOpen），resize 不关；面板几何按当前视口算
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(600);

    // ---------- A) 壳契约 ----------
    await openMenu(page);
    const shell = await page.evaluate(() => {
      const p = document.querySelector('.boh-dropdown__panel');
      if (!p) return null;
      const cs = getComputedStyle(p);
      const r = p.getBoundingClientRect();
      const trigger = document.querySelector('.composer-more-btn')?.getBoundingClientRect();
      return {
        inBody: p.parentElement === document.body,
        role: p.getAttribute('role'),
        label: p.getAttribute('aria-label'),
        isPanel: p.classList.contains('boh-dropdown__panel--panel'),
        isSheet: p.classList.contains('boh-dropdown__panel--sheet'),
        arrow: Boolean(p.querySelector('.boh-dropdown__arrow')),
        bg: cs.backgroundColor,
        backdrop: cs.backdropFilter !== 'none' && cs.backdropFilter !== '',
        z: parseInt(cs.zIndex, 10) || 0,
        w: Math.round(r.width),
        bottom: Math.round(r.bottom),
        triggerTop: trigger ? Math.round(trigger.top) : null,
      };
    });
    check(
      'A0 宽视口下浮层与「更多」按钮仍在（状态驱动不随 resize 关）',
      Boolean(shell),
      JSON.stringify(shell?.w),
    );
    check('A1 面板 Teleport 到 body（不被祖先 transform/overflow 裁）', shell?.inBody === true);
    check(
      'A2 role=menu + aria-label=更多选项',
      shell?.role === 'menu' && shell?.label === '更多选项',
    );
    check(
      'A3 panel 档类挂在面板上（宽视口非 Sheet）',
      shell?.isPanel === true && shell?.isSheet === false,
    );
    check('A4 panel 档无指示器箭头（反证敏感：丢了档位箭头回来）', shell?.arrow === false);
    check(
      'A5 材质 = --liquid-bg 一档（rgba 255,255,255,0.72）+ backdrop-filter 生效',
      shell?.bg === 'rgba(255, 255, 255, 0.72)' && shell?.backdrop === true,
      shell?.bg,
    );
    check('A6 层级压过发帖器宿主（z ≥ 100000）', (shell?.z ?? 0) >= 100000, `z=${shell?.z}`);
    check(
      'A7 定宽 280（反证敏感：网格轨道数被改时随 B2 同红——280 是 3 轨道+内衬的内容合成宽）',
      Math.abs((shell?.w ?? 0) - 280) <= 2,
      `w=${shell?.w}`,
    );
    check(
      'A8 面板整体在触发器上方（top-end 翻转口径）',
      shell?.bottom <= (shell?.triggerTop ?? 0) + 2,
      `panelBottom=${shell?.bottom} triggerTop=${shell?.triggerTop}`,
    );

    // ---------- B) 网格 ----------
    const grid = await page.evaluate(() => {
      const head = document.querySelector('.boh-dropdown__panel .more-panel-header');
      const list = document.querySelector('.boh-dropdown__panel .more-menu-list');
      const items = [...document.querySelectorAll('.boh-dropdown__panel .more-menu-item')];
      if (!head || !list) return null;
      const tracks = getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean);
      const rects = items.map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          minH: cs.minHeight,
          label: el.textContent.trim(),
        };
      });
      return { headText: head.textContent.trim(), tracks, items: rects };
    });
    check('B1 #head 头部条在面板里（「更多选项」）', grid?.headText === '更多选项', grid?.headText);
    check(
      'B2 网格 3 列轨道（反证敏感）',
      (grid?.tracks?.length ?? 0) === 3,
      `tracks=${grid?.tracks?.length}`,
    );
    check(
      'B3 三个动作项各占一列、同一行（浮层宿主含拍照；≠通栏列表）',
      grid?.items?.length === 3 &&
        grid.items.every((i) => Math.abs(i.y - grid.items[0].y) <= 2) &&
        new Set(grid.items.map((i) => i.x)).size === 3 &&
        grid.items.every((i) => i.w <= 110),
      JSON.stringify(grid?.items),
    );
    check(
      'B4 条目 min-height 56（网格卡片的既有口径）',
      grid?.items?.every((i) => i.minH === '56px'),
      JSON.stringify(grid?.items?.map((i) => i.minH)),
    );

    // ---------- C) 动作 ----------
    check(
      'C1 浮层宿主有「拍照」项（isMobileComposer=true；桌面内嵌宿主已不存在）',
      grid?.items?.some((i) => i.label.includes('拍照')) === true,
      JSON.stringify(grid?.items?.map((i) => i.label)),
    );

    await page.evaluate(() => {
      const items = [...document.querySelectorAll('.boh-dropdown__panel .more-menu-item')];
      items.find((el) => el.textContent.includes('提及用户'))?.click();
    });
    await page.waitForTimeout(420);
    const mention = await page.evaluate(() => {
      const panelOpen = Boolean(document.querySelector('.boh-dropdown__panel'));
      const ta = document.querySelector('.post-content-input');
      return { panelOpen, value: ta ? String(ta.value) : null };
    });
    check(
      'C2 提及用户：面板关 + 正文写入 @',
      mention.panelOpen === false && (mention.value || '').includes('@'),
      `value=${mention.value}`,
    );
    await page.evaluate(() => {
      const ta = document.querySelector('.post-content-input');
      if (ta) {
        ta.value = '';
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });

    await openMenu(page);
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('.boh-dropdown__panel .more-menu-item')];
      items.find((el) => el.textContent.includes('添加位置'))?.click();
    });
    await page.waitForTimeout(420);
    const locationOpened = await page.evaluate(() => {
      const loc = document.querySelector('.location-panel-overlay');
      const menuOpen = Boolean(document.querySelector('.boh-dropdown__panel'));
      return { loc: Boolean(loc), menuOpen };
    });
    check(
      'C3 添加位置：更多面板关 + 位置面板开（既有宿主链路不断）',
      locationOpened.loc === true && locationOpened.menuOpen === false,
      JSON.stringify(locationOpened),
    );
    await page.evaluate(() => document.querySelector('.location-panel-overlay')?.click());
    await page.waitForTimeout(320);

    // ---------- D) 关闭 ----------
    await openMenu(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(420);
    check(
      'D1 Esc 关闭（壳内置，手写期没有）',
      (await page.locator('.boh-dropdown__panel').count()) === 0,
    );

    await openMenu(page);
    await page.mouse.click(640, 60);
    await page.waitForTimeout(420);
    check('D2 外点关闭', (await page.locator('.boh-dropdown__panel').count()) === 0);

    await openMenu(page);
    await page.evaluate(() => {
      document.querySelector('.boh-dropdown__panel .more-close-btn')?.click();
    });
    await page.waitForTimeout(420);
    check('D3 头部关闭钮关闭', (await page.locator('.boh-dropdown__panel').count()) === 0);

    // 焦点归还：打开时壳把焦点送进面板第一项，Tab 造位移后 Esc ——
    // 只有真做过归还才会回到触发器（手法与 probe-boh-dropdown-messages F 组相同）
    await openMenu(page);
    const focusInPanel = await page.evaluate(() =>
      Boolean(document.querySelector('.boh-dropdown__panel')?.contains(document.activeElement)),
    );
    await page.keyboard.press('Tab');
    await page.waitForTimeout(160);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(420);
    const focusBack = await page.evaluate(
      () => document.activeElement?.classList.contains('composer-more-btn') === true,
    );
    check('D4 打开时焦点进入面板', focusInPanel === true);
    check('D5 Esc 后焦点归还触发器（WCAG 2.4.3）', focusBack === true);

    await openMenu(page);
    const expanded = await page.locator('.composer-more-btn').first().getAttribute('aria-expanded');
    check('D6 触发器 aria-expanded 同步 true', expanded === 'true', `expanded=${expanded}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(320);

    check('X0 宽视口档无页面报错', errors.length === 0, errors.join(' | ').slice(0, 200));
    await ctx.close();
  }

  /* ══════════ 窄屏档 390×844（FAB → 竖屏发帖器浮层） ══════════ */
  {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    const errors = await boot(page, { width: 390, height: 844 });

    await openComposerOverlay(page);
    await openMenu(page);
    const sheet = await page.evaluate(() => {
      const p = document.querySelector('.boh-dropdown__panel');
      if (!p) return null;
      const r = p.getBoundingClientRect();
      const list = p.querySelector('.more-menu-list');
      const tracks = list
        ? getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length
        : 0;
      return {
        isSheet: p.classList.contains('boh-dropdown__panel--sheet'),
        x: Math.round(r.x),
        w: Math.round(r.width),
        bottom: Math.round(r.bottom),
        vw: window.innerWidth,
        vh: window.innerHeight,
        tracks,
        camera: [...p.querySelectorAll('.more-menu-item')].some((el) =>
          el.textContent.includes('拍照'),
        ),
        head: Boolean(p.querySelector('.more-panel-header')),
      };
    });
    check(
      'E1 窄屏走壳的底部上拉 Sheet（贴底 12px、左右 12px）',
      sheet?.isSheet === true &&
        Math.abs(sheet.bottom - sheet.vh + 12) <= 2 &&
        Math.abs(sheet.x - 12) <= 2,
      JSON.stringify(sheet),
    );
    check(
      'E2 宽度 = 视口 − 24（与手写期一致）',
      Math.abs((sheet?.w ?? 0) - (sheet?.vw ?? 0) + 24) <= 2,
      `w=${sheet?.w} vw=${sheet?.vw}`,
    );
    check(
      'E3 网格切 4 列（≤900 媒体查询仍在宿主）',
      sheet?.tracks === 4,
      `tracks=${sheet?.tracks}`,
    );
    check('E4 Sheet 里头部条仍在', sheet?.head === true);
    check('E5 「拍照」项出现', sheet?.camera === true);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(420);
    check('E6 Esc 关 Sheet', (await page.locator('.boh-dropdown__panel').count()) === 0);

    check('X1 窄屏档无页面报错', errors.length === 0, errors.join(' | ').slice(0, 200));
    await ctx.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed === 0 ? 0 : 1;
})();

await browser.close();
