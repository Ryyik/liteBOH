#!/usr/bin/env node
/**
 * 探针：新年页 `/new-year`（「白纸上的新年」八幕）
 *
 * 覆盖：
 *  A 壳与结构（390×844 reduce）：8 幕顺序、封面激活、返回钮可见、页码 01/08、进度轨 8 点、无横向溢出
 *  B 键盘翻幕：ArrowDown / ArrowUp 切幕，倒数幕在 reduce 下直接落定「2027 来了」
 *  C 滚轮短锁：一次滚轮只翻一屏；锁窗内的第二次滚轮被忽略；窗后恢复
 *  D 回顾·发帖：mock 数据渲染 3 篇 / 12 根月份柱（高度按当月数量）/ 精选三帖（赞数并列取更新）
 *  E 回顾·点赞：12 次赞 / 圆点墙 12 点 / 最受喜欢的一帖引用卡
 *  F 回顾·变化：8 条里程碑 + 首尾文案
 *  G 三个词：粗黑 / 细衬线 / 空心描边（高亮条存在）
 *  H 新年签：点击翻面（is-flipped + aria-pressed + 签面大字），再点翻回
 *  I 终章：「再看一遍」回封面并归零滚动；「回到首页」跳回 `#/`
 *  J 失败态：mock posts 403 → 可见错误态（不渲染 0 值数字），点重试重新发起请求
 *  K 动效（1440×900 非 reduce）：封面逐字动画真的在跑、倒数 3→2→1 约 2 秒后落定、
 *    跳过倒数立即落定、发帖数字从 0 滚到终值、月份柱有生长动画、新年签翻面为 3D 矩阵
 *  L 全程无 pageerror、无横向溢出（390 与 1440 两档）
 *
 * 网络全程 mock（page.route），不触碰真实 Supabase，不依赖登录态。
 * 依赖本地 dev server（默认 http://[::1]:5173），不自行启动。
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || process.env.PROBE_BASE || 'http://[::1]:5173';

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

const MOCK_POSTS = [
  {
    id: 'probe-p1',
    content: '第一条帖子',
    created_at: '2026-03-01T00:00:00+08:00',
    like_count: 5,
  },
  {
    id: 'probe-p2',
    content: '第二条帖子',
    created_at: '2026-04-01T00:00:00+08:00',
    like_count: 2,
  },
  {
    id: 'probe-p3',
    content: '第三条帖子',
    created_at: '2026-03-15T12:00:00+08:00',
    like_count: 5,
  },
];

/** 安装网络 mock；返回可观察的请求计数 */
async function installMocks(page, { mode = 'success' } = {}) {
  const calls = { posts: 0 };

  // ⚠️ Playwright 路由按「最后注册优先」匹配：先 catch-all，再具体路径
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
    return fulfillJson(route, MOCK_POSTS, {
      headers: { 'Content-Range': `0-${MOCK_POSTS.length - 1}/${MOCK_POSTS.length}` },
    });
  });

  return calls;
}

async function openScene({ mode = 'success', width = 390, height = 844, reduced = true } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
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

  await page.goto(`${BASE}/#/new-year`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForSelector('.new-year-page', { timeout: 20000 });
  await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 10000 });

  return { context, page, errors, calls };
}

const jumpTo = async (page, sceneId) => {
  await page.click(`.ny-rail-dot[data-scene-target="${sceneId}"]`);
  await page.waitForSelector(`.ny-scene--${sceneId}.is-active`, { timeout: 5000 });
};

const overflowReport = (page) =>
  page.evaluate(() => {
    const scroller = document.querySelector('.ny-scroller');
    return {
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      scrollerOverflow: scroller ? scroller.scrollWidth - scroller.clientWidth : 0,
      sceneOverflow: [...document.querySelectorAll('.ny-scene')].map(
        (el) => el.scrollWidth - el.clientWidth,
      ),
    };
  });

try {
  // ════════ A–I 主流程（390×844 / reduce） ════════
  {
    const { context, page, errors, calls } = await openScene();
    console.log('\n--- A 壳与结构 ---');

    const shell = await page.evaluate(() => {
      const back = document.querySelector('.ny-back');
      const rect = back?.getBoundingClientRect();
      const scroller = document.querySelector('.ny-scroller');
      const scenes = [...document.querySelectorAll('.ny-scene')];
      return {
        scenes: scenes.map((el) => el.getAttribute('data-scene')),
        active: scenes.filter((el) => el.classList.contains('is-active')).length,
        coverActive: !!document.querySelector('.ny-scene--cover.is-active'),
        backText: (back?.textContent || '').trim(),
        backVisible: !!rect && rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0,
        counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
        dots: document.querySelectorAll('.ny-rail-dot').length,
        currentDots: document.querySelectorAll('.ny-rail-dot.is-current').length,
        snapType: scroller ? getComputedStyle(scroller).scrollSnapType : '',
        snapStop: scenes[0] ? getComputedStyle(scenes[0]).scrollSnapStop : '',
        colorScheme: getComputedStyle(document.querySelector('.new-year-page')).colorScheme,
      };
    });

    check(
      'A1 八幕顺序正确',
      shell.scenes.join(',') === 'cover,countdown,posts,likes,changes,words,wishes,finale',
      shell.scenes.join(','),
    );
    check(
      'A2 启动时只有封面激活',
      shell.coverActive && shell.active === 1,
      `active=${shell.active}`,
    );
    check('A3 返回钮可见且带文字', shell.backText.includes('返回') && shell.backVisible);
    check(
      'A4 页码 01/08 + 进度轨 8 点（当前 1 点）',
      shell.counter.startsWith('01/08') && shell.dots === 8 && shell.currentDots === 1,
      `counter=${shell.counter}`,
    );
    check(
      'A5 滚动容器竖向强制吸附 + 每屏必停',
      shell.snapType.includes('y mandatory') && shell.snapStop === 'always',
      `${shell.snapType} / ${shell.snapStop}`,
    );
    check(
      'A6 页面固定浅色（color-scheme: light）',
      shell.colorScheme === 'light',
      shell.colorScheme,
    );

    const over390 = await overflowReport(page);
    check(
      'A7 390 档无横向溢出',
      over390.docOverflow <= 0 &&
        over390.scrollerOverflow <= 0 &&
        over390.sceneOverflow.every((n) => n <= 0),
      JSON.stringify(over390),
    );

    console.log('\n--- B 键盘翻幕 + 倒数落定（reduce） ---');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('.ny-scene--countdown.is-active', { timeout: 3000 });
    await page.waitForSelector('.ny-scene--countdown .ny-count-done', { timeout: 3000 });
    const cd = await page.evaluate(() => ({
      done: (document.querySelector('.ny-count-done')?.textContent || '').replace(/\s+/g, ''),
      sub: document.querySelector('.ny-count-sub')?.textContent || '',
      skip: !!document.querySelector('.ny-text-btn'),
      ring: document.querySelector('.ny-ring-fill')?.getAttribute('stroke-dashoffset') || '',
    }));
    check(
      'B1 ArrowDown 进入倒数幕（reduce 直接落定）',
      cd.done.includes('2027') && cd.done.includes('来了'),
      `done=${cd.done}`,
    );
    check(
      'B2 reduce 下无「跳过倒数」按钮且圆环填满',
      !cd.skip && Number(cd.ring) < 1,
      `skip=${cd.skip} offset=${cd.ring}`,
    );

    await page.keyboard.press('ArrowUp');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 3000 });
    check('B3 ArrowUp 回到封面', true);

    console.log('\n--- C 滚轮短锁（一次手势一屏） ---');
    await page.mouse.move(195, 420);
    await page.mouse.wheel(0, 120);
    await page.waitForSelector('.ny-scene--countdown.is-active', { timeout: 2000 });
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(120);
    const lockedStill = await page.evaluate(
      () => !!document.querySelector('.ny-scene--countdown.is-active'),
    );
    await page.waitForTimeout(420);
    await page.mouse.wheel(0, 120);
    await page.waitForSelector('.ny-scene--posts.is-active', { timeout: 2000 });
    check('C1 第一次滚轮翻到下一幕', true);
    check('C2 锁窗内第二次滚轮被忽略', lockedStill);
    check('C3 锁窗结束后可继续翻幕', true);

    console.log('\n--- D 回顾 · 发帖 ---');
    await page.waitForFunction(
      () => document.querySelector('.ny-scene--posts .ny-figure-num')?.textContent.trim() === '3',
      null,
      { timeout: 5000 },
    );
    const postsState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--posts');
      const bars = [...root.querySelectorAll('.ny-month-bar')].map(
        (el) => el.getBoundingClientRect().height,
      );
      const counts = [...root.querySelectorAll('.ny-month-count')].map((el) =>
        el.textContent.trim(),
      );
      const posts = [...root.querySelectorAll('.ny-top-post')].map((el) => ({
        title: el.querySelector('.ny-top-title')?.textContent.trim(),
        meta: el.querySelector('.ny-top-meta')?.textContent.trim(),
      }));
      return {
        num: root.querySelector('.ny-figure-num')?.textContent.trim(),
        unit: root.querySelector('.ny-figure-unit')?.textContent.trim(),
        barCount: bars.length,
        bars,
        counts,
        posts,
      };
    });
    check(
      'D1 发帖总数取 mock 的 3（不是 0 也不是分页数）',
      postsState.num === '3' && postsState.unit.includes('篇帖子'),
      `${postsState.num} ${postsState.unit}`,
    );
    check(
      'D2 12 根月份柱 + 各月数量正确（3 月 2 篇 / 4 月 1 篇）',
      postsState.barCount === 12 &&
        postsState.counts[2] === '2' &&
        postsState.counts[3] === '1' &&
        postsState.counts[0] === '0',
      postsState.counts.join(','),
    );
    check(
      'D3 柱高随数量：3 月 > 4 月 > 空月',
      postsState.bars[2] > postsState.bars[3] && postsState.bars[3] > postsState.bars[0],
      `m3=${postsState.bars[2].toFixed(0)} m4=${postsState.bars[3].toFixed(0)} m1=${postsState.bars[0].toFixed(0)}`,
    );
    check(
      'D4 精选三帖按赞数降序、并列取更新',
      postsState.posts.length === 3 &&
        postsState.posts[0].title === '第三条帖子' &&
        postsState.posts[1].title === '第一条帖子' &&
        postsState.posts[2].title === '第二条帖子',
      postsState.posts.map((p) => p.title).join(' / '),
    );
    check(
      'D5 帖子 meta 显示年月与赞数',
      postsState.posts[0].meta === '2026.03 · 5 赞' &&
        postsState.posts[2].meta === '2026.04 · 2 赞',
      postsState.posts.map((p) => p.meta).join(' | '),
    );

    console.log('\n--- E 回顾 · 点赞 ---');
    await jumpTo(page, 'likes');
    await page.waitForFunction(
      () => document.querySelector('.ny-scene--likes .ny-figure-num')?.textContent.trim() === '12',
      null,
      { timeout: 5000 },
    );
    const likesState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--likes');
      return {
        num: root.querySelector('.ny-figure-num')?.textContent.trim(),
        unit: root.querySelector('.ny-figure-unit')?.textContent.trim(),
        dots: root.querySelectorAll('.ny-dot').length,
        dotStyles: [...root.querySelectorAll('.ny-dot')].slice(0, 4).map((el) => el.className),
        kicker: root.querySelector('.ny-quote-kicker')?.textContent.trim(),
        quote: root.querySelector('.ny-quote-title')?.textContent.trim(),
        meta: root.querySelector('.ny-quote-meta')?.textContent.trim(),
      };
    });
    check(
      'E1 点赞总数 = 12（5+2+5）',
      likesState.num === '12' && likesState.unit.includes('次赞'),
      `${likesState.num} ${likesState.unit}`,
    );
    check(
      'E2 圆点墙 12 点 + 四色轮换',
      likesState.dots === 12 &&
        likesState.dotStyles.some((c) => c.includes('ny-dot--blue')) &&
        likesState.dotStyles.some((c) => c.includes('ny-dot--green')),
      `dots=${likesState.dots}`,
    );
    check(
      'E3 最受喜欢的一帖引用卡正确',
      likesState.kicker === '最受喜欢的一帖' &&
        likesState.quote.includes('第三条帖子') &&
        likesState.meta === '5 个赞 · 2026.03',
      `${likesState.quote} | ${likesState.meta}`,
    );

    console.log('\n--- F 回顾 · 变化 ---');
    await jumpTo(page, 'changes');
    const changesState = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.ny-scene--changes .ny-ms')];
      return {
        count: items.length,
        first: items[0]?.textContent.replace(/\s+/g, ' ').trim() || '',
        last: items[items.length - 1]?.textContent.replace(/\s+/g, ' ').trim() || '',
        colors: [
          ...new Set(items.map((el) => [...el.classList].find((c) => c.startsWith('ny-ms--')))),
        ],
      };
    });
    check('F1 8 条里程碑', changesState.count === 8, `count=${changesState.count}`);
    check(
      'F2 首条 = 06 月 博莱克重构',
      changesState.first.includes('06 月') && changesState.first.includes('博莱克重构'),
      changesState.first.slice(0, 40),
    );
    check(
      'F3 末条 = 12 月 官方液态玻璃与 Cloud+',
      changesState.last.includes('12 月') && changesState.last.includes('官方液态玻璃与 Cloud+'),
      changesState.last.slice(0, 60),
    );
    check('F4 四色里程碑色卡齐全', changesState.colors.length === 4, changesState.colors.join(','));

    console.log('\n--- G 三个词 ---');
    await jumpTo(page, 'words');
    const wordsState = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ny-scene--words .ny-word-row')];
      return {
        words: rows.map((el) => el.querySelector('.ny-word')?.textContent.trim()),
        styles: rows.map((el) => [...el.classList].find((c) => c.startsWith('ny-word-row--'))),
        marks: document.querySelectorAll('.ny-scene--words .ny-word-mark').length,
        lines: rows.map((el) => el.querySelector('.ny-word-line')?.textContent.trim()),
      };
    });
    check(
      'G1 三个词：勇敢 / 松弛 / 发生',
      wordsState.words.join(',') === '勇敢,松弛,发生',
      wordsState.words.join(','),
    );
    check(
      'G2 三种字形：bold / thin / outline',
      wordsState.styles.join(',') === 'ny-word-row--bold,ny-word-row--thin,ny-word-row--outline',
      wordsState.styles.join(','),
    );
    check('G3 仅描边词带黄色高亮条', wordsState.marks === 1);
    check(
      'G4 三行副句齐全',
      wordsState.lines.every((l) => l.length > 4),
      wordsState.lines.join(' | '),
    );

    console.log('\n--- H 新年签 ---');
    await jumpTo(page, 'wishes');
    const wishBefore = await page.evaluate(() => ({
      cards: document.querySelectorAll('.ny-wish').length,
      pressed: [...document.querySelectorAll('.ny-wish-card')].map((el) =>
        el.getAttribute('aria-pressed'),
      ),
      chars: [...document.querySelectorAll('.ny-wish-char')].map((el) => el.textContent.trim()),
    }));
    await page.click('.ny-wish:nth-child(1) .ny-wish-card');
    await page.waitForTimeout(80);
    const wishAfter = await page.evaluate(() => {
      const first = document.querySelector('.ny-wish');
      return {
        flipped: !!first?.classList.contains('is-flipped'),
        pressed: document.querySelector('.ny-wish-card')?.getAttribute('aria-pressed'),
        label: document.querySelector('.ny-wish-card')?.getAttribute('aria-label') || '',
      };
    });
    await page.click('.ny-wish:nth-child(1) .ny-wish-card');
    await page.waitForTimeout(80);
    const wishBack = await page.evaluate(() => ({
      flipped: !!document.querySelector('.ny-wish')?.classList.contains('is-flipped'),
      pressed: document.querySelector('.ny-wish-card')?.getAttribute('aria-pressed'),
    }));
    check(
      'H1 三张签：字面 勇 / 松 / 生，初始未翻开',
      wishBefore.cards === 3 &&
        wishBefore.chars.join(',') === '勇,松,生' &&
        wishBefore.pressed.every((v) => v === 'false'),
      wishBefore.chars.join(','),
    );
    check(
      'H2 点击翻面：is-flipped + aria-pressed=true + 标签露出签文',
      wishAfter.flipped &&
        wishAfter.pressed === 'true' &&
        wishAfter.label.includes('勇') &&
        wishAfter.label.includes('路会在脚下长出来'),
      wishAfter.label,
    );
    check('H3 再点翻回', !wishBack.flipped && wishBack.pressed === 'false');

    console.log('\n--- I 终章与出口 ---');
    await jumpTo(page, 'finale');
    const finaleState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--finale');
      return {
        title: (root.querySelector('.ny-finale-title')?.textContent || '').replace(/\s+/g, ''),
        year: root.querySelector('.ny-finale-year')?.textContent.trim(),
        line: root.querySelector('.ny-finale-line')?.textContent.trim(),
        buttons: [...root.querySelectorAll('.ny-finale-actions .ny-btn')].map((el) =>
          el.textContent.trim(),
        ),
        suns: root.querySelectorAll('.ny-sun').length,
      };
    });
    check(
      'I1 终章标题 / 年份 / 副句 / 四色圆片齐全',
      finaleState.title === '新年快乐' &&
        finaleState.year === '2027' &&
        finaleState.line.includes('每一块都落在喜欢的位置') &&
        finaleState.suns === 4,
      `${finaleState.title} ${finaleState.year}`,
    );
    check(
      'I2 两个出口：再看一遍 / 回到首页',
      finaleState.buttons.join(',') === '再看一遍,回到首页',
      finaleState.buttons.join(','),
    );

    await page.click('.ny-finale-actions .ny-btn--ink');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 4000 });
    const afterReplay = await page.evaluate(() => {
      const el = document.querySelector('.ny-scroller');
      return {
        top: el?.scrollTop || 0,
        counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
      };
    });
    check(
      'I3 再看一遍：回到封面且滚动归零',
      afterReplay.top === 0 && afterReplay.counter.startsWith('01/08'),
      `top=${afterReplay.top} counter=${afterReplay.counter}`,
    );

    await jumpTo(page, 'finale');
    await page.click('.ny-finale-actions .ny-btn--ghost');
    await page.waitForFunction(() => !location.hash.includes('/new-year'), null, { timeout: 6000 });
    const homeHash = await page.evaluate(() => location.hash);
    check(
      'I4 回到首页：路由离开 /new-year',
      homeHash === '#/' || homeHash === '',
      `hash=${homeHash}`,
    );
    check('I5 主流程无 pageerror', errors.length === 0, errors.join(' | '));
    console.log(`   （posts 请求次数：${calls.posts}）`);

    await context.close();
  }

  // ════════ J 失败态 + 重试 ════════
  {
    const { context, page, errors, calls } = await openScene({ mode: 'error' });
    console.log('\n--- J 失败态与重试 ---');
    await jumpTo(page, 'posts');
    let errorRendered = true;
    try {
      await page.waitForSelector('.ny-scene--posts .ny-recap-state--error', { timeout: 6000 });
    } catch {
      errorRendered = false;
    }
    const errState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--posts');
      const box = root?.querySelector('.ny-recap-state--error');
      return {
        text: (box?.textContent || '').replace(/\s+/g, ' ').trim(),
        figure: !!root?.querySelector('.ny-figure-num'),
        topPosts: root?.querySelectorAll('.ny-top-post').length || 0,
        retry: !!box?.querySelector('.ny-btn'),
      };
    });
    check(
      'J1 403 渲染可见错误态 + 重试按钮',
      errorRendered && errState.retry,
      errState.text.slice(0, 60),
    );
    check(
      'J2 错误文案含标题与接口错误信息',
      errState.text.includes('回顾暂时没赶上') &&
        errState.text.includes('permission denied for table posts'),
      errState.text.slice(0, 90),
    );
    check(
      'J3 失败时不渲染 0 值数字与空精选列表',
      !errState.figure && errState.topPosts === 0,
      `figure=${errState.figure} topPosts=${errState.topPosts}`,
    );

    const before = calls.posts;
    await page.click('.ny-scene--posts .ny-recap-state--error .ny-btn');
    await page.waitForTimeout(500);
    check('J4 点重试重新发起查询', calls.posts > before, `before=${before} after=${calls.posts}`);

    await jumpTo(page, 'likes');
    const likesErr = await page
      .waitForSelector('.ny-scene--likes .ny-recap-state--error', { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check('J5 点赞幕同样走错误态', likesErr);
    check('J6 失败流无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }

  // ════════ K 动效（1440×900 / no-preference） ════════
  {
    const { context, page, errors } = await openScene({
      width: 1440,
      height: 900,
      reduced: false,
    });
    console.log('\n--- K 动效与 1440 档 ---');

    const coverAnim = await page.evaluate(() => {
      const digit = document.querySelector('.ny-cover-digit > span');
      const rule = document.querySelector('.ny-rule');
      const year = document.querySelector('.ny-cover-year');
      const rect = year?.getBoundingClientRect();
      return {
        digitAnim: digit ? getComputedStyle(digit).animationName : '',
        ruleAnim: rule ? getComputedStyle(rule).animationName : '',
        yearWidth: rect?.width || 0,
        vw: window.innerWidth,
      };
    });
    check(
      'K1 封面逐字 / 横线入场动画真的在跑',
      coverAnim.digitAnim.includes('ny-digit-up') && coverAnim.ruleAnim.includes('ny-rule-draw'),
      `${coverAnim.digitAnim} / ${coverAnim.ruleAnim}`,
    );
    check(
      'K2 1440 档封面巨字未溢出视口',
      coverAnim.yearWidth > 0 && coverAnim.yearWidth <= coverAnim.vw,
      `width=${Math.round(coverAnim.yearWidth)} vw=${coverAnim.vw}`,
    );

    // 彩纸入场时从屏外飞入（被 .ny-scene 的 overflow:hidden 裁掉），等落定后再量
    await page.waitForTimeout(2100);
    const over1440 = await overflowReport(page);
    check(
      'K3 1440 档无横向溢出（动画落定后）',
      over1440.docOverflow <= 0 &&
        over1440.scrollerOverflow <= 0 &&
        over1440.sceneOverflow.every((n) => n <= 0),
      JSON.stringify(over1440),
    );

    console.log('   倒数自动播放（约 2.1s）…');
    await page.click('.ny-rail-dot[data-scene-target="countdown"]');
    await page.waitForSelector('.ny-scene--countdown.is-active', { timeout: 4000 });
    const t0 = Date.now();
    const skipShown = await page
      .waitForSelector('.ny-scene--countdown .ny-text-btn', { timeout: 2000 })
      .then(() => true)
      .catch(() => false);
    const doneShown = await page
      .waitForSelector('.ny-count-done', { timeout: 7000 })
      .then(() => true)
      .catch(() => false);
    const elapsed = Date.now() - t0;
    check('K4 倒数幕先显示「跳过倒数」', skipShown);
    check(
      'K5 倒数自动走完 3→2→1 落定（≥1.5s 且 ≤6s）',
      doneShown && elapsed >= 1500 && elapsed <= 6000,
      `elapsed=${elapsed}ms`,
    );

    // 跳过倒数：再次进入后立刻点跳过
    await jumpTo(page, 'cover');
    await page.click('.ny-rail-dot[data-scene-target="countdown"]');
    await page.waitForSelector('.ny-scene--countdown.is-active', { timeout: 4000 });
    const skipBtn = page.locator('.ny-scene--countdown .ny-text-btn');
    await skipBtn.waitFor({ state: 'visible', timeout: 2000 });
    const skipT0 = Date.now();
    await skipBtn.click();
    const skipDone = await page
      .waitForSelector('.ny-count-done', { timeout: 2000 })
      .then(() => true)
      .catch(() => false);
    const skipElapsed = Date.now() - skipT0;
    check('K6 点「跳过倒数」立即落定', skipDone && skipElapsed < 1200, `elapsed=${skipElapsed}ms`);

    console.log('   发帖数字滚动 / 月份柱生长 …');
    await jumpTo(page, 'posts');
    await page.waitForTimeout(380);
    const midNum = await page.evaluate(
      () => document.querySelector('.ny-scene--posts .ny-figure-num')?.textContent.trim() || '',
    );
    const barAnim = await page.evaluate(() => {
      const bar = document.querySelector('.ny-scene--posts .ny-month-bar');
      return bar ? getComputedStyle(bar).animationName : '';
    });
    const finalNum = await page
      .waitForFunction(
        () => document.querySelector('.ny-scene--posts .ny-figure-num')?.textContent.trim() === '3',
        null,
        { timeout: 5000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      'K7 数字从 0 滚向终值（中途小于 3，最终到 3）',
      Number(midNum) < 3 && finalNum,
      `mid=${midNum} final=${finalNum ? '3' : 'timeout'}`,
    );
    check('K8 月份柱有生长动画', barAnim.includes('ny-bar-grow'), barAnim);

    console.log('   新年签翻面（3D） …');
    await jumpTo(page, 'wishes');
    await page.click('.ny-wish:nth-child(1) .ny-wish-card');
    await page.waitForTimeout(750);
    const flipMatrix = await page.evaluate(() => {
      const inner = document.querySelector('.ny-wish-inner');
      return {
        transform: inner ? getComputedStyle(inner).transform : '',
        flipped: !!document.querySelector('.ny-wish.is-flipped'),
      };
    });
    check(
      'K9 翻面后为 3D 矩阵（matrix3d）且带 is-flipped',
      flipMatrix.flipped && flipMatrix.transform.startsWith('matrix3d'),
      flipMatrix.transform.slice(0, 40),
    );

    console.log('   终章圆片汇聚 …');
    await jumpTo(page, 'finale');
    const sunAnim = await page.evaluate(() => {
      const sun = document.querySelector('.ny-sun');
      return {
        anim: sun ? getComputedStyle(sun).animationName : '',
        titleAnim: getComputedStyle(document.querySelector('.ny-finale-title .ny-reveal > span'))
          .animationName,
      };
    });
    await page.waitForTimeout(1300);
    check(
      'K10 终章圆片汇聚 + 标题遮罩入场动画',
      sunAnim.anim.includes('ny-sun-in') && sunAnim.titleAnim.includes('ny-mask-up'),
      `${sunAnim.anim} / ${sunAnim.titleAnim}`,
    );
    check('K11 动效流无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
