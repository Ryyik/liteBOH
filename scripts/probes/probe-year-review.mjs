#!/usr/bin/env node
/**
 * 探针：年度回顾页 `/year-review`
 *
 * 覆盖：
 *  A 游客态：页面壳 + 返回按钮 + 开场英雄区渲染；牌组位置显示登录引导（不显示成绩单/错误态）
 *  B 游客 → 登录：注入 pinia auth 状态后不必刷新，登录引导消失、成绩单牌组自动加载出来
 *    （防回归：旧实现只在 onMounted 调 load()，游客打开后再登录会一直是空牌组）
 *  C API 失败：mock posts 查询回 403 → 可见错误态（含错误文案 + 重试按钮），不渲染 0 值牌组；
 *    点重试会重新发起查询
 *  D 全程无 pageerror
 *
 * 网络全程 mock（page.route），不触碰真实 Supabase，也不依赖真实登录凭据。
 * 使用 reducedMotion=reduce：英雄区直接落定、CountUp 直接给终值，避免动画时序抖动。
 * 依赖本地 dev server（默认 http://[::1]:5173），不自行启动。
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || process.env.PROBE_BASE || 'http://[::1]:5173';
const PROBE_UID = '00000000-0000-4000-8000-0000000000a1';

let pass = 0;
let fail = 0;
const check = (name, condition, detail = '') => {
  if (condition) {
    pass += 1;
    console.log('PASS ', name, detail ? `— ${detail}` : '');
  } else {
    fail += 1;
    console.log('FAIL ', name, detail ? `— ${detail}` : '');
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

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

const countResponse = (route, count) => {
  if (route.request().method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
  }
  return route.fulfill({
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'content-type': 'application/json',
      'Content-Range': `0-0/${count}`,
    },
    body: route.request().method() === 'HEAD' ? '' : '[]',
  });
};

/** 安装所有网络 mock；返回可观察的请求计数 */
async function installMocks(page, { mode = 'success' } = {}) {
  const calls = { posts: 0, likesCount: 0, likesByPost: 0 };

  // ⚠️ 注册顺序 = Playwright 按「最后注册优先」匹配：先 catch-all，再具体路径。
  await page.route('**/rest/v1/**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, '[]', { headers: { 'Content-Range': '*/0' } });
  });
  await page.route('**/auth/v1/**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, { message: 'probe: anonymous' }, { status: 401 });
  });

  await page.route('**/rest/v1/activities*', (route) =>
    fulfillJson(route, [
      {
        id: 'probe-act-1',
        title: '探针年度活动',
        date: '2026-05-01',
        image: '',
        description: '',
      },
    ]),
  );

  await page.route('**/rest/v1/posts*', (route) => {
    calls.posts += 1;
    if (mode === 'error') {
      return fulfillJson(
        route,
        {
          code: '42501',
          details: null,
          hint: null,
          message: 'permission denied for table posts',
        },
        { status: 403 },
      );
    }
    return fulfillJson(route, [
      {
        id: 'probe-post-1',
        content: '探针年度热帖',
        created_at: '2026-03-01T00:00:00+08:00',
      },
      {
        id: 'probe-post-2',
        content: '探针第二篇帖子',
        created_at: '2026-04-01T00:00:00+08:00',
      },
    ]);
  });

  await page.route('**/rest/v1/comments*', (route) => countResponse(route, 3));
  await page.route('**/rest/v1/forum_weekly_checkins*', (route) => countResponse(route, 12));

  await page.route('**/rest/v1/likes*', (route) => {
    const url = new URL(route.request().url());
    const select = url.searchParams.get('select') || '';
    if (select.includes('post_id') || url.searchParams.has('post_id')) {
      calls.likesByPost += 1;
      return fulfillJson(route, [
        { post_id: 'probe-post-1' },
        { post_id: 'probe-post-1' },
        { post_id: 'probe-post-1' },
        { post_id: 'probe-post-1' },
        { post_id: 'probe-post-1' },
        { post_id: 'probe-post-1' },
        { post_id: 'probe-post-2' },
      ]);
    }
    calls.likesCount += 1;
    return countResponse(route, 7);
  });

  return calls;
}

async function openScene({ mode = 'success' } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  await context.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message || error).slice(0, 200)));

  const calls = await installMocks(page, { mode });
  const activitiesLoaded = page
    .waitForResponse((res) => /\/rest\/v1\/activities/.test(res.url()), { timeout: 15000 })
    .catch(() => null);

  await page.goto(`${BASE}/#/year-review`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForSelector('.year-review-page', { timeout: 20000 });
  await page.waitForSelector('.yr-hero', { timeout: 10000 });
  await activitiesLoaded;

  return { context, page, errors, calls };
}

const injectLogin = (page) =>
  page.evaluate((uid) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const auth = pinia.state.value.auth;
    auth.isLoggedIn = true;
    auth.isInitialized = true;
    Object.assign(auth.userInfo, {
      id: uid,
      username: '探针用户',
      role: 'user',
      joinDate: '2024-01-01',
    });
  }, PROBE_UID);

try {
  // ════════ A 游客态 + B 游客 → 登录自动加载 ════════
  {
    const { context, page, errors } = await openScene();
    console.log('\n--- A 游客态 ---');

    const shell = await page.evaluate(() => {
      const back = document.querySelector('.yr-back');
      const backRect = back?.getBoundingClientRect();
      const hero = document.querySelector('.yr-hero');
      const gate = document.querySelector('.yr-slide--gate');
      const cta = gate?.querySelector('.yr-cta.is-primary');
      return {
        back: !!back,
        backText: (back?.textContent || '').trim(),
        backVisible: !!backRect && backRect.width > 0 && backRect.height > 0,
        backOnScreen: !!backRect && backRect.left >= 0 && backRect.top >= 0,
        hero: !!hero,
        heroReduce: !!hero?.classList.contains('is-reduce'),
        gate: !!gate,
        gateText: gate?.textContent || '',
        ctaText: (cta?.textContent || '').trim(),
        errorSlides: document.querySelectorAll('.yr-slide--error').length,
        coverSlides: document.querySelectorAll('.yr-slide--cover').length,
      };
    });

    check(
      'A1 页面壳与返回按钮渲染且可见',
      shell.back && shell.backVisible && shell.backOnScreen && shell.backText.includes('返回'),
      `text=${shell.backText}`,
    );
    check('A2 开场英雄区渲染（reduce-motion 直接落定）', shell.hero && shell.heroReduce);
    check(
      'A3 游客显示登录引导卡',
      shell.gate && shell.gateText.includes('登录后') && shell.ctaText.includes('登录'),
      `cta=${shell.ctaText}`,
    );
    check(
      'A4 游客不渲染成绩单牌组与错误态',
      shell.coverSlides === 0 && shell.errorSlides === 0,
      `cover=${shell.coverSlides} error=${shell.errorSlides}`,
    );

    console.log('\n--- B 游客 → 登录后自动加载 ---');
    await injectLogin(page);

    let coverRendered = true;
    try {
      await page.waitForSelector('.yr-slide--cover', { timeout: 10000 });
    } catch {
      coverRendered = false;
    }
    const gateGone = await page
      .waitForFunction(() => !document.querySelector('.yr-slide--gate'), null, { timeout: 5000 })
      .then(() => true)
      .catch(() => false);

    // 活动数据来自 initActivities 单例；等它把"2026 活动"数字刷成 1，避免时序抖动
    await page
      .waitForFunction(
        () => document.querySelector('.yr-slide--activities .count-up')?.textContent.trim() === '1',
        null,
        { timeout: 8000 },
      )
      .catch(() => {});

    const deck = await page.evaluate(() => {
      const slide = (type) => document.querySelector(`.yr-slide--${type}`);
      const num = (type) => slide(type)?.querySelector('.count-up')?.textContent.trim() ?? null;
      const types = [...document.querySelectorAll('.yr-slide')]
        .map(
          (el) =>
            [...el.classList].find((c) => c.startsWith('yr-slide--'))?.replace(/^yr-slide--/, '') ||
            '',
        )
        .filter(Boolean);
      return {
        types,
        gateCount: document.querySelectorAll('.yr-slide--gate').length,
        errorCount: document.querySelectorAll('.yr-slide--error').length,
        postsNum: num('posts'),
        commentsNum: num('comments'),
        likesNum: num('likes'),
        checkinsNum: num('checkins'),
        activitiesNum: num('activities'),
        postsKicker: slide('posts')?.querySelector('.yr-slide-kicker')?.textContent.trim() || '',
        likesLine: slide('likes')?.querySelector('.yr-slide-line')?.textContent || '',
        coverName: slide('cover')?.querySelector('.yr-cover-name')?.textContent || '',
        hotTitle: slide('hot')?.querySelector('.yr-hot-title')?.textContent || '',
      };
    });

    check(
      'B1 注入登录态后牌组出现（不再卡在空白）',
      coverRendered,
      `types=${deck.types.join(',')}`,
    );
    check('B2 登录引导消失', gateGone && deck.gateCount === 0, `gate=${deck.gateCount}`);
    check('B3 无错误态', deck.errorCount === 0, `error=${deck.errorCount}`);
    check(
      'B4 成绩单各屏齐全（cover/posts/comments/likes/hot/checkins/commits/activities/join/closing）',
      [
        'cover',
        'posts',
        'comments',
        'likes',
        'hot',
        'checkins',
        'commits',
        'activities',
        'join',
        'closing',
      ].every((t) => deck.types.includes(t)),
      `types=${deck.types.join(',')}`,
    );
    check(
      'B5 数字屏取到 mock 数据（posts=2 / comments=3 / likes=7 / checkins=12 / activities=1）',
      deck.postsNum === '2' &&
        deck.commentsNum === '3' &&
        deck.likesNum === '7' &&
        deck.checkinsNum === '12' &&
        deck.activitiesNum === '1',
      `posts=${deck.postsNum} comments=${deck.commentsNum} likes=${deck.likesNum} checkins=${deck.checkinsNum} activities=${deck.activitiesNum}`,
    );
    check(
      'B6 封面/最热帖/点赞文案正确',
      deck.coverName.includes('探针用户') &&
        deck.postsKicker === '发帖' &&
        deck.hotTitle.includes('探针年度热帖') &&
        deck.likesLine.includes('累计送出'),
      `cover=${deck.coverName.trim()} hot=${deck.hotTitle.trim()}`,
    );
    check('B7 无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }

  // ════════ C API 失败 → 可见错误态 + 重试 ════════
  {
    const { context, page, errors, calls } = await openScene({ mode: 'error' });
    console.log('\n--- C API 失败错误态 ---');
    await injectLogin(page);

    let errorRendered = true;
    try {
      await page.waitForSelector('.yr-slide--error', { timeout: 10000 });
    } catch {
      errorRendered = false;
    }

    const errState = await page.evaluate(() => {
      const el = document.querySelector('.yr-slide--error');
      return {
        text: el?.textContent || '',
        card: !!el?.querySelector('.yr-gate-card'),
        retry: !!el?.querySelector('.yr-cta'),
        coverSlides: document.querySelectorAll('.yr-slide--cover').length,
        gateCount: document.querySelectorAll('.yr-slide--gate').length,
      };
    });

    check('C1 API error 渲染可见错误态卡片', errorRendered && errState.card && errState.retry);
    check(
      'C2 错误态显示失败文案与 API 错误信息',
      errState.text.includes('年度数据加载失败') &&
        errState.text.includes('permission denied for table posts'),
      `text=${errState.text.replace(/\s+/g, ' ').trim().slice(0, 90)}`,
    );
    check(
      'C3 失败时不渲染 0 值成绩单牌组',
      errState.coverSlides === 0 && errState.gateCount === 0,
      `cover=${errState.coverSlides} gate=${errState.gateCount}`,
    );

    const before = calls.posts;
    const retryReq = page
      .waitForRequest((req) => /\/rest\/v1\/posts/.test(req.url()), { timeout: 5000 })
      .catch(() => null);
    await page.locator('.yr-slide--error .yr-cta').click();
    await retryReq;
    check('C4 点重试重新发起查询', calls.posts > before, `before=${before} after=${calls.posts}`);
    check('C5 无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
