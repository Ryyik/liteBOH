import { chromium } from 'playwright';

// 论坛「最新」顶部两卡：签到卡 + 年度特刊运营卡。
// 覆盖两个宿主、仅最新分区、关闭持久化、签到后消失与极简几何。
const BASE = process.env.BASE || 'http://[::1]:5173';
let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass += 1;
  else fail += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  // --disable-quic：本机到 Supabase(Cloudflare) 的 HTTP/3 会挂住第二批并发请求
  // （首批 5 条 2s 内返回，随后 home_heroes / posts 全部卡到 8s 超时被 abort）。
  // 关掉 QUIC 回退 TCP 后整页请求 1–2s 内全部完成，不改任何产品代码。
  args: [
    '--no-proxy-server',
    '--proxy-server=direct://',
    '--proxy-bypass-list=*',
    '--disable-quic',
  ],
});

/* ── 顶部卡数据确定性 mock（2026-12-25）─────────────────────────────
   顶部两卡（签到卡 + 年度特刊运营卡）原先依赖线上真实数据：
   · forum_card_items 无在架运营位 → 只剩签到卡，A-F 一大半断言失败；
   · 运营卡缺位还会让依赖 .forum-top-cards / 首帖几何的 evaluate 抛空引用。
   签到状态若走真实 RPC，响应晚到还会把 C1 本地改的状态覆盖回去。
   这里统一 mock：签到状态（未签／提交后已签）+ 运营位 + 年度特刊英雄区 +
   一条基准帖（几何断言需要一个 .post-card-v2 作对照）。
   注册顺序：Playwright 按「最后注册优先」匹配 → catch-all 先注册、具体路径后注册。 */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,POST,PATCH,DELETE,OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Range',
};

const fulfillJson = (route, body, { status = 200, headers = {} } = {}) => {
  if (route.request().method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
  }
  return route.fulfill({
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
};

const listHeaders = (rows) => ({
  'Content-Range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}`,
});

const MOCK_PROMO_ITEM = {
  id: 'probe-top-card-item',
  label: '年度特刊',
  kind: 'hero',
  hero_id: 'probe-hero-annual',
  hero_ids: [],
  status: 'active',
  priority: 1,
  starts_at: null,
  ends_at: null,
  version: 1,
  updated_at: '2026-12-21T00:00:00.000Z',
};

const MOCK_HEROES = [
  {
    id: 'probe-hero-annual',
    sort_order: -30,
    is_archived: false,
    template: 'builtin',
    variant: 'light',
    builtin_key: 'new-year-2026',
    eyebrow: '年度特刊',
    title: '2026 年度特刊',
    subtitle: '把方块之家的这一年，装订成一册。',
    image_config: {},
    content_layout: null,
    links: [{ text: '翻开年度特刊', type: 'primary', to: '/new-year' }],
    split_cards: null,
    showcase_config: {},
    image_portrait: null,
    image_landscape: null,
    greeting_text: null,
    hint_text: null,
    label: '年度特刊',
    aria_label: '方块之家 2026 年度特刊',
    status: 'published',
    published_at: '2026-12-21T00:00:00.000Z',
    published_by: null,
    created_at: '2026-12-21T00:00:00.000Z',
    updated_at: '2026-12-21T00:00:00.000Z',
    created_by: null,
    updated_by: null,
  },
];

const MOCK_POSTS = [
  {
    id: '00000000-0000-0000-0000-0000000000c1',
    content: '用于顶部卡位几何对照的基准帖',
    title: '用于顶部卡位几何对照的基准帖',
    body: '用于顶部卡位几何对照的基准帖',
    tag: 'daily',
    author_id: '00000000-0000-0000-0000-0000000000b1',
    author_username: 'probe_card',
    author_avatar_url: '',
    author_avatar_frame_url: null,
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    status: 'approved',
    post_kind: 'post',
    comment_count: 0,
    like_count: 0,
    is_liked: false,
    image_count: 0,
    cover_image_url: '',
    images: [],
    replies: [],
    replies_has_more: false,
    hot_score: 0,
    search_rank: 0,
    search_excerpt: null,
    has_more: false,
  },
];

const MOCK_CHECKIN_UNSIGNED = {
  ok: true,
  has_signed_this_week: false,
  streak_total: 0,
  current_streak: 0,
  current_week_start: null,
  current_points: 42,
  cycle_size: 4,
};

const MOCK_CHECKIN_SIGNED = {
  ok: true,
  has_signed_this_week: true,
  already_signed: true,
  streak_total: 1,
  current_streak: 1,
  current_week_start: '2026-12-21',
  current_points: 42,
  points_awarded: 0,
  cycle_size: 4,
  cycle_progress: 1,
  next_reward_in: 3,
};

const installMocks = async (context) => {
  await context.route('**/rest/v1/**', (route) =>
    fulfillJson(route, [], { headers: { 'Content-Range': '*/0' } }),
  );
  await context.route('**/rest/v1/forum_card_items**', (route) =>
    fulfillJson(route, [MOCK_PROMO_ITEM], { headers: listHeaders([MOCK_PROMO_ITEM]) }),
  );
  await context.route('**/rest/v1/home_heroes**', (route) =>
    fulfillJson(route, MOCK_HEROES, { headers: listHeaders(MOCK_HEROES) }),
  );
  await context.route('**/rest/v1/forum_weekly_checkins**', (route) =>
    fulfillJson(route, [], { headers: { 'Content-Range': '*/0' } }),
  );
  await context.route('**/rest/v1/posts**', (route) =>
    fulfillJson(route, MOCK_POSTS, { headers: listHeaders(MOCK_POSTS) }),
  );
  await context.route('**/rest/v1/rpc/list_forum_posts**', (route) =>
    fulfillJson(route, MOCK_POSTS, { headers: listHeaders(MOCK_POSTS) }),
  );
  await context.route('**/rest/v1/rpc/get_weekly_checkin_status**', (route) =>
    fulfillJson(route, MOCK_CHECKIN_UNSIGNED),
  );
  await context.route('**/rest/v1/rpc/submit_weekly_checkin**', (route) =>
    fulfillJson(route, MOCK_CHECKIN_SIGNED),
  );
};

const injectAuth = async (page) => {
  await page
    .waitForFunction(
      () =>
        document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia?.state?.value
          ?.auth?.isInitialized,
      null,
      { timeout: 20000 },
    )
    .catch(() => {});
  for (let i = 0; i < 20; i += 1) {
    await page.evaluate(() => {
      const pinia = document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia;
      const auth = pinia?.state?.value?.auth;
      if (!auth) return;
      auth.isLoggedIn = true;
      auth.userInfo = {
        id: 'probe-forum-card-user',
        username: 'probe_card',
        role: 'user',
        points: 42,
      };
    });
    await page.waitForTimeout(200);
    if (
      (await page.locator('.section-checkin').count()) &&
      (await page.locator('.forum-top-card').count())
    ) {
      return;
    }
  }
};

const open = async (url, viewport = { width: 390, height: 844 }) => {
  const context = await browser.newContext({ viewport });
  await installMocks(context);
  await context.addInitScript(() => {
    localStorage.setItem('boh-home-gate-passed', String(Date.now()));
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/#${url}`, { waitUntil: 'domcontentloaded' });
  await injectAuth(page);
  await page.waitForSelector('.section-checkin', { timeout: 15000 }).catch(() => {});
  await page
    .waitForFunction(() => document.querySelectorAll('.forum-top-card').length >= 2, null, {
      timeout: 15000,
    })
    .catch(() => {});
  // 等 .posts-feed 的入场动画（fade-in-up，delay 0.2s + 位移）收尾：
  // 断言量的是相对 .segment-tabs-row / .forum-toolbar 的间距，动画途中容器带 translateY，
  // mock 下页面就绪更快，固定的 300ms 会撞上位移（实测 A6 19.9px、F4 16.7px 假红）。
  await page
    .waitForFunction(
      () => {
        const feed = document.querySelector('.posts-feed');
        if (!feed || typeof feed.getAnimations !== 'function') return true;
        return feed.getAnimations().every((a) => a.playState === 'finished');
      },
      null,
      { timeout: 5000 },
    )
    .catch(() => {});
  await page.waitForTimeout(300);
  return { context, page };
};

const cardInfo = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.forum-top-card')).map((el) => {
      const rect = el.getBoundingClientRect();
      const cta = el.querySelector('.forum-promo-cta, .forum-top-card-cta');
      return {
        cls: el.className,
        text: el.innerText.replace(/\n/g, ' | '),
        x: +rect.x.toFixed(1),
        y: +rect.y.toFixed(1),
        h: +rect.height.toFixed(1),
        w: +rect.width.toFixed(1),
        ctaHref: cta?.getAttribute('href') || '',
      };
    }),
  );

try {
  // ---------- A. UserSpace 竖屏：两张卡、顺序与几何 ----------
  {
    const { context, page } = await open('/user-space?tab=community');
    const cards = await cardInfo(page);
    check('A1 UserSpace 最新分区展示两张卡', cards.length === 2, `count=${cards.length}`);
    check(
      'A2 顺序为签到卡 → 年度特刊运营卡',
      cards[0]?.cls.includes('is-checkin') && cards[1]?.cls.includes('is-promo'),
      cards.map((card) => card.cls).join(' / '),
    );
    check(
      'A3 年度特刊卡文案来自 New Year Hero',
      cards[1]?.text.includes('2026 年度特刊') && cards[1]?.text.includes('装订成一册'),
      cards[1]?.text,
    );
    check(
      'A4 年度特刊卡 CTA 指向 /new-year',
      cards[1]?.ctaHref.endsWith('/new-year'),
      cards[1]?.ctaHref,
    );
    check(
      'A5 签到卡紧凑、运营卡呈论坛帖卡形态',
      cards[0]?.h <= 60 && cards[1]?.h >= 90 && cards[1]?.h <= 170,
      cards.map((card) => card.h).join('/'),
    );

    const geometry = await page.evaluate(() => {
      const tabs = document.querySelector('.segment-tabs-row').getBoundingClientRect();
      const group = document.querySelector('.forum-top-cards').getBoundingClientRect();
      const post = document.querySelector('.post-card-v2').getBoundingClientRect();
      return {
        gapTabs: +(group.top - tabs.bottom).toFixed(1),
        cardW: +group.width.toFixed(1),
        postW: +post.width.toFixed(1),
        firstPostBelow: post.top > group.bottom,
      };
    });
    check(
      'A6 页签与卡位间距 ≤16px',
      geometry.gapTabs >= 0 && geometry.gapTabs <= 16,
      `${geometry.gapTabs}px`,
    );
    check(
      'A7 卡位与首帖同宽',
      Math.abs((cards[0]?.w || 0) - geometry.postW) <= 1,
      `card=${cards[0]?.w} post=${geometry.postW}`,
    );
    check('A8 首帖在两张卡之后', geometry.firstPostBelow);

    // ---------- B. 关闭持久化 ----------
    await page.locator('.forum-top-card.is-promo .forum-top-card-close').click();
    await page.waitForTimeout(200);
    check(
      'B1 关闭年度特刊卡后只剩签到卡',
      (await page.locator('.forum-top-card.is-promo').count()) === 0 &&
        (await page.locator('.forum-top-card').count()) === 1,
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await injectAuth(page);
    await page.waitForSelector('.forum-top-card.is-checkin', { timeout: 15000 });
    check(
      'B2 刷新后年度特刊卡仍关闭',
      (await page.locator('.forum-top-card.is-promo').count()) === 0,
    );

    await page.locator('.forum-top-card.is-checkin .forum-top-card-close').click();
    await page.waitForTimeout(200);
    const weekKey = await page.evaluate(() =>
      localStorage.getItem('boh-forum-checkin-card-dismissed-week'),
    );
    check('B3 关闭签到卡写入本周键', /^\d{4}-\d{2}-\d{2}$/.test(weekKey || ''), weekKey || 'EMPTY');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await injectAuth(page);
    await page.waitForTimeout(800);
    check('B4 刷新后两张卡都关闭', (await page.locator('.forum-top-card').count()) === 0);
    await context.close();
  }

  // ---------- C. 签到成功后签到卡消失 ----------
  // ⚠️ preview 产物（生产构建）不会给 DOM 挂 `__vueParentComponent`，
  //    旧写法 `shell.__vueParentComponent.setupState.weeklyCheckinStatus` 恒为 undefined，
  //    是空操作（实测 DOM 上该属性直接缺失 → C1 恒红）。
  //    改为走真实交互链：点签到卡 CTA → submit_weekly_checkin（mock 回「本周已签」）
  //    → 本地状态置「已签」→ 签到卡消失、运营卡保留。
  {
    const { context, page } = await open('/user-space?tab=community');
    await page.locator('.forum-top-card.is-checkin .forum-top-card-cta').click();
    await page
      .waitForFunction(
        () => document.querySelectorAll('.forum-top-card.is-checkin').length === 0,
        null,
        {
          timeout: 8000,
        },
      )
      .catch(() => {});
    check(
      'C1 本周已签后签到卡消失、运营卡保留',
      (await page.locator('.forum-top-card.is-checkin').count()) === 0 &&
        (await page.locator('.forum-top-card.is-promo').count()) === 1,
    );
    await context.close();
  }

  // ---------- D. 仅最新分区 ----------
  {
    const { context, page } = await open('/user-space?tab=community');
    await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll('.segment-tab'));
      tabs.find((tab) => tab.textContent.trim() === '官方')?.click();
    });
    await page.waitForTimeout(300);
    check('D1 切到官方分区后卡位隐藏', (await page.locator('.forum-top-card').count()) === 0);
    await context.close();
  }

  // ---------- E. 首页宿主 ----------
  {
    const { context, page } = await open('/');
    check('E1 首页论坛同样展示两张卡', (await page.locator('.forum-top-card').count()) === 2);
    await page.screenshot({ path: 'debug-screenshots/forum-top-cards-home.png' });
    await context.close();
  }

  // ---------- F. 桌面宽屏 ----------
  {
    const { context, page } = await open('/user-space?tab=community', {
      width: 1440,
      height: 900,
    });
    const cards = await cardInfo(page);
    const layout = await page.evaluate(() => {
      const toolbar = document.querySelector('.forum-toolbar').getBoundingClientRect();
      const post = document.querySelector('.post-card-v2').getBoundingClientRect();
      return {
        toolbarBottom: +toolbar.bottom.toFixed(1),
        postW: +post.width.toFixed(1),
      };
    });
    check('F1 桌面双宿主共用卡位', cards.length === 2, `count=${cards.length}`);
    check(
      'F2 横屏卡宽 = 帖子卡宽',
      cards.every((card) => Math.abs(card.w - layout.postW) <= 1),
      cards.map((card) => card.w).join('/') + ` / post=${layout.postW}`,
    );
    check(
      'F3 两张卡位于搜索框下方',
      cards.every((card) => card.y > layout.toolbarBottom),
      cards.map((card) => `${card.y}>${layout.toolbarBottom}`).join(' / '),
    );
    check(
      'F4 搜索框与卡行间距 ≤24px',
      cards.every((card) => card.y - layout.toolbarBottom <= 24),
      cards.map((card) => +(card.y - layout.toolbarBottom).toFixed(1)).join('/'),
    );
    check(
      'F5 两张横屏卡并排占两列',
      cards[0]?.x !== cards[1]?.x,
      cards.map((card) => card.x).join('/'),
    );
    await page.screenshot({ path: 'debug-screenshots/forum-top-cards-landscape.png' });
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\n===== probe-forum-top-cards: ${pass}/${pass + fail} PASS =====`);
if (fail) process.exitCode = 1;
