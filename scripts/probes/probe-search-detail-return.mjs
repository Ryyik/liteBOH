import { chromium } from 'playwright';
import fs from 'node:fs';

/* =====================================================================
 * 探针：搜索页 → 帖子详情 → 返回，必须回到搜索页并保留查询词 q
 *
 * 背景（P0 报障）：`/search?q=...` 点结果卡进竖屏帖子详情，点返回落到了
 * 论坛首页（`/user-space?tab=community`），搜索结果丢失。
 * 根因两处：
 *   ① SearchPage.openDetail 竖屏 push `/forum/post/:id` 时不带 `from`；
 *   ② PostDetailMain.goBack 只认 profile / user-space / forum 三种来源，
 *      `/search` 落进兜底 `router.replace(论坛首页)`。
 * 修复：`isSafePostDetailHistoryReturn` 增加 `search` 来源（仅放行 `/search` 前缀），
 *      SearchPage 竖屏跳详情统一走 `openForumPost(..., { from: 'search', q })`，
 *      PostDetail goBack 对 `from=search` 增加 `/search?q=` 的 replace 兜底。
 *
 * 场景（全 mock 网络，不读写线上库）：
 *   A 竖屏 390×844：深链 `#/search?q=探针` → 点结果卡 → 详情页 rendered
 *     → 点页头返回 → hash 回到 `/search` 且 q=探针 / 输入框回填 / 结果重新出卡
 *   B 竖屏 390×844：只输入不回车（URL 还没有 q）→ 点结果卡 → 返回
 *     → 仍回 `/search?q=探针`（openDetail 在跳转前把 q 写回当前历史记录）
 *   C 竖屏 390×844：直接落详情 `#/forum/post/:id?from=search&q=探针`（无站内 back）
 *     → 点返回 → 落到 `/search?q=探针`，不得掉论坛首页
 *   D 横屏 1280×900（回归）：点结果仍是详情弹窗，Esc 关闭后回到 `/search?q=探针`
 *   E 竖屏 390×844：首页内容流 `#/?view=latest` 点帖 → 详情 → 返回
 *     → 回到 `/?view=latest`（source=user-space 放行首页根路径）
 *   F 竖屏 390×844：直落 `from=messages` 详情（无站内 back）→ 返回
 *     → 兜底落 `/user-space?tab=messages`，不得掉论坛首页
 *   G 竖屏 390×844：搜索「成员」chip 点成员卡 → /profile/:name 带 from=search&q=
 *
 * 跑法：`node scripts/probes/probe-search-detail-return.mjs`
 * BASE 可覆盖（默认 http://[::1]:5173，与 probe-forum-search 一致）。
 * ⚠️ Playwright 路由按注册逆序匹配：catch-all 先注册，具体路径后注册才生效。
 * ===================================================================== */

const BASE = process.env.BASE || 'http://[::1]:5173';
const OUT = 'debug-screenshots';
fs.mkdirSync(OUT, { recursive: true });

const POST_ID = '00000000-0000-0000-0000-0000000000a1';
const KEYWORD = '探针';

const MOCK_ROW = {
  id: POST_ID,
  content: '这是一个用于探针的测试帖子，内容里包含探针关键词',
  title: '探针测试帖',
  body: '这是一个用于探针的测试帖子，内容里包含探针关键词',
  tag: 'daily',
  post_kind: 'post',
  author_id: '00000000-0000-0000-0000-0000000000b1',
  author_username: 'probe_search_user',
  author_avatar_url: '',
  author_avatar_frame_url: null,
  author: { avatar_url: '', avatar_frame_url: null },
  created_at: '2026-09-27T00:00:00Z',
  updated_at: '2026-09-27T00:00:00Z',
  status: 'approved',
  comment_count: 0,
  like_count: 0,
  is_liked: false,
  image_count: 0,
  cover_image_url: '',
  images: [],
  replies: [],
  replies_has_more: false,
  hot_score: 0,
  search_rank: 1.4,
  search_excerpt: '…包含[[探针]]的片段…',
  has_more: false,
};

const MOCK_PROFILE = {
  id: '00000000-0000-0000-0000-0000000000b1',
  username: 'probe_search_user',
  avatar_url: '',
  bio: '探针用成员简介',
  tags: [],
};

const results = [];
let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass += 1;
  else fail += 1;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 等页面内条件成立（返回最后一次读数） */
const waitForState = async (page, fn, { timeout = 15000, interval = 200 } = {}) => {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    last = await page.evaluate(fn).catch(() => null);
    if (last && last.done) return last;
    await sleep(interval);
  }
  return last;
};

const launch = () =>
  chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
  });

/** 打开页面：清 localStorage（保留首页门禁已通过标记）+ 全量 mock REST */
const openPage = async (browser, viewport = { width: 390, height: 844 }) => {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => {
    try {
      localStorage.clear();
      localStorage.setItem('boh-home-gate-passed', String(Date.now()));
    } catch {}
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)));

  // ① catch-all 先注册（匹配优先级最低）
  await page.route('**/rest/v1/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );
  await page.route('**/rest/v1/rpc/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );
  // ② 具体路径后注册，覆盖 catch-all
  await page.route('**/rest/v1/posts**', (route) => {
    const url = route.request().url();
    const body = url.includes('id=eq.') ? MOCK_ROW : [MOCK_ROW];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
      headers: {
        'Access-Control-Expose-Headers': 'Content-Range',
        'Content-Range': `0-0/1`,
      },
    });
  });
  await page.route('**/rest/v1/likes**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: route.request().method() === 'GET' ? 'null' : JSON.stringify({ id: 'probe-like' }),
    }),
  );
  await page.route('**/rest/v1/comments**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );
  await page.route('**/rest/v1/rpc/list_forum_posts**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([MOCK_ROW]),
    }),
  );
  await page.route('**/rest/v1/profiles**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([MOCK_PROFILE]),
    }),
  );

  return { context, page, errors };
};

const readHash = (page) => page.evaluate(() => window.location.hash || '');
const hashHasQ = (hash) => {
  const raw = hash.split('?')[1] || '';
  return raw
    .split('&')
    .some((pair) => decodeURIComponent(pair.replace(/\+/g, ' ')) === `q=${KEYWORD}`);
};

const waitDetailReady = (page) =>
  waitForState(
    page,
    () => {
      const root = document.querySelector('.post-detail-page');
      const back = document.querySelector('.pd-author-bar-back');
      const text = root?.innerText || '';
      return {
        done: Boolean(root && back && text.includes('探针测试帖')),
        hasRoot: Boolean(root),
        hasBack: Boolean(back),
        hash: window.location.hash,
      };
    },
    { timeout: 25000 },
  );

const waitSearchResults = (page) =>
  waitForState(
    page,
    () => {
      const cards = document.querySelectorAll('.search-result-card').length;
      const input = document.querySelector('.search-input');
      return {
        done: cards > 0 && Boolean(input),
        cards,
        inputValue: input ? input.value : '',
        hash: window.location.hash,
      };
    },
    { timeout: 25000 },
  );

const browser = await launch();

try {
  // ════════ A 竖屏：/search?q= → 详情 → 返回 ════════
  {
    const { context, page, errors } = await openPage(browser);
    await page.goto(`${BASE}/#/search?q=${encodeURIComponent(KEYWORD)}`, {
      waitUntil: 'domcontentloaded',
    });
    const initial = await waitSearchResults(page);
    check(
      'A1 深链进入搜索页并出结果卡',
      initial?.done === true && initial.hash.startsWith('#/search') && hashHasQ(initial.hash),
      `hash=${initial?.hash} cards=${initial?.cards}`,
    );

    await page.locator('.search-result-card').first().click();
    const detail = await waitDetailReady(page);
    check(
      'A2 点结果卡进入竖屏帖子详情（带 from=search）',
      detail?.done === true &&
        detail.hash.startsWith(`#/forum/post/${POST_ID}`) &&
        detail.hash.includes('from=search'),
      `hash=${detail?.hash}`,
    );

    const backState = await page.evaluate(() => ({
      back: String(window.history.state?.back || ''),
      state: JSON.stringify(window.history.state || {}),
    }));
    check(
      'A3 详情历史条目的 back 指向 /search（带 q）',
      backState.back.startsWith('/search') && backState.back.includes('q='),
      `back=${backState.back}`,
    );

    await page.locator('.pd-author-bar-back').click();
    const returned = await waitSearchResults(page);
    const afterHash = await readHash(page);
    check(
      'A4 点返回回到搜索页（不是论坛首页）',
      afterHash.startsWith('#/search') && hashHasQ(afterHash),
      `hash=${afterHash}`,
    );
    check(
      'A5 返回后查询词 q 保留（URL + 输入框）',
      hashHasQ(afterHash) && returned?.inputValue === KEYWORD,
      `input=${returned?.inputValue}`,
    );
    check('A6 返回后按 q 重新出结果卡', (returned?.cards || 0) > 0, `cards=${returned?.cards}`);
    check('A7 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    await page.screenshot({ path: `${OUT}/probe-search-detail-return-a.png` });
    await context.close();
  }

  // ════════ B 竖屏：输入未回车（URL 无 q）→ 详情 → 返回仍保留 q ════════
  {
    const { context, page, errors } = await openPage(browser);
    await page.goto(`${BASE}/#/search`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.search-input', { timeout: 25000 });
    await page.fill('.search-input', KEYWORD);
    const searched = await waitSearchResults(page);
    const beforeHash = await readHash(page);
    check(
      'B1 仅输入（未回车）已出结果卡，此时 URL 尚无 q',
      searched?.done === true && !hashHasQ(beforeHash),
      `hash=${beforeHash} cards=${searched?.cards}`,
    );

    await page.locator('.search-result-card').first().click();
    const detail = await waitDetailReady(page);
    check('B2 进入详情', detail?.done === true, `hash=${detail?.hash}`);
    await page.locator('.pd-author-bar-back').click();
    const returned = await waitSearchResults(page);
    const afterHash = await readHash(page);
    check(
      'B3 返回仍落搜索页且 q 保留（输入词写回历史记录）',
      afterHash.startsWith('#/search') && hashHasQ(afterHash) && returned?.inputValue === KEYWORD,
      `hash=${afterHash} input=${returned?.inputValue} cards=${returned?.cards}`,
    );
    check('B4 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    await context.close();
  }

  // ════════ C 竖屏：无 safe back 的 from=search 详情 → 兜底回 /search ════════
  {
    const { context, page, errors } = await openPage(browser);
    await page.goto(
      `${BASE}/#/forum/post/${POST_ID}?from=search&q=${encodeURIComponent(KEYWORD)}`,
      { waitUntil: 'domcontentloaded' },
    );
    const detail = await waitDetailReady(page);
    check('C1 直落 from=search 详情页正常渲染', detail?.done === true, `hash=${detail?.hash}`);

    await page.locator('.pd-author-bar-back').click();
    const afterHash = await waitForState(
      page,
      () => {
        const h = window.location.hash || '';
        return { done: h.startsWith('#/search'), hash: h };
      },
      { timeout: 10000 },
    );
    check(
      'C2 无站内 back 时兜底落 /search?q=（不掉论坛首页）',
      Boolean(afterHash?.done) && hashHasQ(afterHash?.hash || ''),
      `hash=${afterHash?.hash}`,
    );
    check('C3 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    await context.close();
  }

  // ════════ D 横屏回归：点结果仍是弹窗，Esc 关闭回到搜索页 ════════
  {
    const { context, page, errors } = await openPage(browser, { width: 1280, height: 900 });
    await page.goto(`${BASE}/#/search?q=${encodeURIComponent(KEYWORD)}`, {
      waitUntil: 'domcontentloaded',
    });
    const initial = await waitSearchResults(page);
    check('D1 横屏搜索页出结果卡', initial?.done === true, `cards=${initial?.cards}`);

    await page.locator('.search-result-card').first().click();
    const modal = await waitForState(
      page,
      () => {
        const overlay = document.querySelector('.boh-modal__overlay');
        return { done: Boolean(overlay), hasOverlay: Boolean(overlay) };
      },
      { timeout: 20000 },
    );
    check('D2 横屏点结果仍走详情弹窗', modal?.hasOverlay === true);

    await page.keyboard.press('Escape');
    const closed = await waitForState(
      page,
      () => {
        const overlay = document.querySelector('.boh-modal__overlay');
        const hash = window.location.hash || '';
        return {
          done: !overlay && hash.startsWith('#/search') && hash.includes('q='),
          hasOverlay: Boolean(overlay),
          hash,
        };
      },
      { timeout: 10000 },
    );
    check(
      'D3 Esc 关闭弹窗后回到搜索页（q 保留、结果还在）',
      Boolean(closed?.done) && (await page.locator('.search-result-card').count()) > 0,
      `hash=${closed?.hash} overlay=${closed?.hasOverlay}`,
    );
    check('D4 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    await context.close();
  }

  // ════════ E 首页内容流（/?view=latest）→ 详情 → 返回首页 ════════
  {
    const { context, page, errors } = await openPage(browser);
    await page.goto(`${BASE}/#/?view=latest`, { waitUntil: 'domcontentloaded' });
    const cardReady = await waitForState(
      page,
      () => {
        const card = document.querySelector('.post-card-v2 .post-title-v2');
        return { done: Boolean(card), hash: window.location.hash };
      },
      { timeout: 30000 },
    );
    check('E1 首页内容流渲染帖子卡', cardReady?.done === true, `hash=${cardReady?.hash}`);

    if (cardReady?.done) {
      await page.locator('.post-card-v2 .post-title-v2').first().click();
      const detail = await waitDetailReady(page);
      const back = await page.evaluate(() => String(window.history.state?.back || ''));
      check(
        'E2 首页点帖进详情且带 from=user-space，back 指向首页根路径',
        detail?.done === true &&
          detail.hash.includes('from=user-space') &&
          (back === '/' || back.startsWith('/?')),
        `back=${back} hash=${detail?.hash}`,
      );

      await page.locator('.pd-author-bar-back').click();
      const returned = await waitForState(
        page,
        () => {
          const hash = window.location.hash || '';
          return { done: hash.startsWith('#/?view=latest'), hash };
        },
        { timeout: 12000 },
      );
      check(
        'E3 首页点帖返回回到 /?view=latest（不掉 /user-space?tab=community）',
        Boolean(returned?.done),
        `hash=${returned?.hash}`,
      );
      check('E4 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    }
    await context.close();
  }

  // ════════ F 消息中心来源（from=messages）无站内 back 兜底 ════════
  {
    const { context, page, errors } = await openPage(browser);
    await page.goto(`${BASE}/#/forum/post/${POST_ID}?from=messages`, {
      waitUntil: 'domcontentloaded',
    });
    const detail = await waitDetailReady(page);
    check('F1 直落 from=messages 详情页正常渲染', detail?.done === true, `hash=${detail?.hash}`);

    await page.locator('.pd-author-bar-back').click();
    const afterHash = await waitForState(
      page,
      () => {
        const h = window.location.hash || '';
        return { done: h.startsWith('#/user-space?tab=messages'), hash: h };
      },
      { timeout: 10000 },
    );
    check(
      'F2 返回兜底落 /user-space?tab=messages（不掉论坛首页）',
      Boolean(afterHash?.done),
      `hash=${afterHash?.hash}`,
    );
    check('F3 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    await context.close();
  }

  // ════════ G 搜索成员卡 → 个人主页带 from=search&q= ════════
  {
    const { context, page, errors } = await openPage(browser);
    await page.goto(`${BASE}/#/search?q=${encodeURIComponent(KEYWORD)}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('.search-chip', { timeout: 25000 });
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.search-chip')].find(
        (c) => c.textContent.trim() === '成员',
      );
      btn?.click();
    });
    const memberReady = await waitForState(
      page,
      () => ({
        done: Boolean(document.querySelector('.search-member-card')),
        count: document.querySelectorAll('.search-member-card').length,
      }),
      { timeout: 20000 },
    );
    check('G1 成员 chip 出匹配成员卡', memberReady?.done === true, `count=${memberReady?.count}`);

    if (memberReady?.done) {
      await page.locator('.search-member-card').first().click();
      const afterHash = await waitForState(
        page,
        () => {
          const h = window.location.hash || '';
          return { done: h.startsWith('#/profile/probe_search_user'), hash: h };
        },
        { timeout: 10000 },
      );
      const hash = afterHash?.hash || '';
      check(
        'G2 成员卡跳主页带 from=search 且保留 q',
        Boolean(afterHash?.done) && hash.includes('from=search') && hashHasQ(hash),
        `hash=${hash}`,
      );
      check('G3 全程无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    }
    await context.close();
  }
} catch (error) {
  check('Z9 探针未抛异常', false, String(error?.message || error).slice(0, 200));
} finally {
  await browser.close();
  console.log('\n' + results.join('\n'));
  console.log(`\n===== probe-search-detail-return: ${pass}/${pass + fail} PASS =====`);
  if (fail > 0) console.log(`❗ ${fail} 项失败`);
  process.exit(fail > 0 ? 1 : 0);
}
