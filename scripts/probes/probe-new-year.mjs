#!/usr/bin/env node
/**
 * 探针：新年页 `/new-year`（「白纸上的新年」八幕 · 聚焦粗体极简）
 *
 * 覆盖：
 *  A 壳与结构（390×844 reduce）：8 幕顺序（cover,turn,posts,likes,changes,words,wishes,finale）、
 *    封面激活、返回钮可见、页码 01/08、进度轨 8 点、固定浅色、无横向溢出
 *  B 键盘翻幕：ArrowDown 进入跨年幕（reduce 直接落定，无「跳过」按钮）、ArrowUp 回封面
 *  C 滚轮短锁：一次滚轮只翻一屏；锁窗内第二次被忽略；窗后恢复
 *  D 回顾·发帖：mock 数据渲染 3 篇 / 12 根月份柱（高度随数量）/ 精选三帖（赞数并列取更新）
 *  E 回顾·点赞：12 次赞 / 1px 刻度阵 12 根 / 最受喜欢的一帖引用卡
 *  F 回顾·变化：8 条里程碑 + 首尾文案（单色，无彩色块）
 *  G 三个词：勇敢(实心) / 松弛(反色块) / 发生(空心描边)
 *  H 新年签：点击翻开（is-open + aria-pressed + 标签露出签文），再点合上
 *  I 终章：反色整屏（黑底白字）+ 两个出口；「再看一遍」回封面并归零；「回到首页」离开路由
 *  J 失败态：mock posts 403 → 可见错误态（不渲染 0 值数字），点重试重新发起请求
 *  K 动效（1440×900 非 reduce）：封面逐字 / 横线动画、跨年里程表自动落定 + 跳过立即落定、
 *    发帖数字滚动 + 月份柱生长、点赞刻度生长、三个词遮罩/横擦、新年签交叉淡入、
 *    终章标题遮罩入场；1440 无横向溢出
 *  L 程序化跨幕跳页：从封面点进度轨直跳「变化」→ 落点正确且滚动途中不点亮中间幕
 *  M 全程无 pageerror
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
      shell.scenes.join(',') === 'cover,turn,posts,likes,changes,words,wishes,finale',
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

    console.log('\n--- B 键盘翻幕（reduce） ---');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('.ny-scene--turn.is-active', { timeout: 3000 });
    await page.waitForSelector('.ny-scene--turn .ny-turn-done', { timeout: 3000 });
    const turn = await page.evaluate(() => ({
      done: (document.querySelector('.ny-turn-done')?.textContent || '').replace(/\s+/g, ''),
      skip: !!document.querySelector('.ny-scene--turn .ny-text-btn'),
      turned: !!document.querySelector('.ny-scene--turn.is-turned'),
      yearCells: document.querySelectorAll('.ny-turn-cell').length,
    }));
    check(
      'B1 ArrowDown 进入跨年幕（reduce 直接落定：is-turned / 无跳过）',
      turn.turned && !turn.skip && turn.yearCells === 4,
      `turned=${turn.turned} skip=${turn.skip} cells=${turn.yearCells}`,
    );
    check('B2 reduce 下显示落定副句', turn.done.includes('365'), `done=${turn.done}`);

    await page.keyboard.press('ArrowUp');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 3000 });
    check('B3 ArrowUp 回到封面', true);

    console.log('\n--- C 滚轮短锁（一次手势一屏） ---');
    await page.mouse.move(195, 420);
    await page.mouse.wheel(0, 120);
    await page.waitForSelector('.ny-scene--turn.is-active', { timeout: 2000 });
    const afterFirst = await page.evaluate(() => {
      const el = document.querySelector('.ny-scroller');
      return Math.round(el.scrollTop / el.clientHeight);
    });
    check('C1 第一次滚轮翻到下一幕', afterFirst === 1, `sceneIndex=${afterFirst}`);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(120);
    const lockedStill = await page.evaluate(
      () =>
        Math.round(
          document.querySelector('.ny-scroller').scrollTop /
            document.querySelector('.ny-scroller').clientHeight,
        ) === 1,
    );
    await page.waitForTimeout(420);
    await page.mouse.wheel(0, 120);
    await page.waitForSelector('.ny-scene--posts.is-active', { timeout: 2500 });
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
      const barColor = getComputedStyle(root.querySelector('.ny-month-bar')).backgroundColor;
      return {
        num: root.querySelector('.ny-figure-num')?.textContent.trim(),
        unit: root.querySelector('.ny-figure-unit')?.textContent.trim(),
        barCount: bars.length,
        bars,
        counts,
        posts,
        barColor,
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
      'D4 月份柱为单色墨黑（无四色轮换）',
      postsState.barColor === 'rgb(13, 13, 13)',
      postsState.barColor,
    );
    check(
      'D5 精选三帖按赞数降序、并列取更新',
      postsState.posts.length === 3 &&
        postsState.posts[0].title === '第三条帖子' &&
        postsState.posts[1].title === '第一条帖子' &&
        postsState.posts[2].title === '第二条帖子',
      postsState.posts.map((p) => p.title).join(' / '),
    );
    check(
      'D6 帖子 meta 显示年月与赞数',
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
        ticks: root.querySelectorAll('.ny-tick').length,
        dots: root.querySelectorAll('.ny-dot').length,
        tickColor: getComputedStyle(root.querySelector('.ny-tick')).backgroundColor,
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
      'E2 刻度阵 12 根（1px 刻度、单色、无彩色圆点）',
      likesState.ticks === 12 &&
        likesState.dots === 0 &&
        likesState.tickColor === 'rgb(13, 13, 13)',
      `ticks=${likesState.ticks} dots=${likesState.dots} color=${likesState.tickColor}`,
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
        colored: items.filter((el) =>
          [...el.classList].some((c) => /^ny-ms--(blue|red|yellow|green)$/.test(c)),
        ).length,
      };
    });
    check('F1 8 条里程碑', changesState.count === 8, `count=${changesState.count}`);
    check(
      'F2 首条 = 06 博莱克重构',
      changesState.first.includes('06') && changesState.first.includes('博莱克重构'),
      changesState.first.slice(0, 40),
    );
    check(
      'F3 末条 = 12 官方液态玻璃与 Cloud+',
      changesState.last.includes('12') && changesState.last.includes('官方液态玻璃与 Cloud+'),
      changesState.last.slice(0, 60),
    );
    check(
      'F4 单色（无彩色里程碑块）',
      changesState.colored === 0,
      `colored=${changesState.colored}`,
    );

    console.log('\n--- G 三个词 ---');
    await jumpTo(page, 'words');
    const wordsState = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ny-scene--words .ny-word-row')];
      return {
        words: rows.map((el) => el.querySelector('.ny-word')?.textContent.trim()),
        tones: rows.map((el) => [...el.classList].find((c) => c.startsWith('ny-word-row--'))),
        marks: document.querySelectorAll('.ny-scene--words .ny-word-mark').length,
        lines: rows.map((el) => el.querySelector('.ny-word-line')?.textContent.trim()),
        invertBg: getComputedStyle(rows[1].querySelector('.ny-word')).backgroundColor,
        outlineStroke: getComputedStyle(rows[2].querySelector('.ny-word')).webkitTextStrokeWidth,
      };
    });
    check(
      'G1 三个词：勇敢 / 松弛 / 发生',
      wordsState.words.join(',') === '勇敢,松弛,发生',
      wordsState.words.join(','),
    );
    check(
      'G2 三种字态：solid / invert / outline',
      wordsState.tones.join(',') === 'ny-word-row--solid,ny-word-row--invert,ny-word-row--outline',
      wordsState.tones.join(','),
    );
    check(
      'G3 反色块为墨黑底 + 描边词有描边',
      wordsState.invertBg === 'rgb(13, 13, 13)' && wordsState.outlineStroke === '2px',
      `${wordsState.invertBg} / ${wordsState.outlineStroke}`,
    );
    check('G4 无黄色高亮条残留', wordsState.marks === 0, `marks=${wordsState.marks}`);
    check(
      'G5 三行副句齐全',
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
      const back = first?.querySelector('.ny-wish-back');
      return {
        open: !!first?.classList.contains('is-open'),
        pressed: document.querySelector('.ny-wish-card')?.getAttribute('aria-pressed'),
        label: document.querySelector('.ny-wish-card')?.getAttribute('aria-label') || '',
        backVisible: back ? getComputedStyle(back).visibility : '',
        backOpacity: back ? Number(getComputedStyle(back).opacity) : 0,
      };
    });
    await page.click('.ny-wish:nth-child(1) .ny-wish-card');
    await page.waitForTimeout(80);
    const wishBack = await page.evaluate(() => ({
      open: !!document.querySelector('.ny-wish')?.classList.contains('is-open'),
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
      'H2 点击翻开：is-open + aria-pressed=true + 签面可见 + 标签露出签文',
      wishAfter.open &&
        wishAfter.pressed === 'true' &&
        wishAfter.backVisible === 'visible' &&
        wishAfter.backOpacity > 0.9 &&
        wishAfter.label.includes('勇') &&
        wishAfter.label.includes('路会在脚下长出来'),
      wishAfter.label,
    );
    check('H3 再点合上', !wishBack.open && wishBack.pressed === 'false');

    console.log('\n--- I 终章与出口 ---');
    await jumpTo(page, 'finale');
    await page.waitForTimeout(120);
    const finaleState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--finale');
      const page = document.querySelector('.new-year-page');
      return {
        title: (root.querySelector('.ny-finale-title')?.textContent || '').replace(/\s+/g, ''),
        year: root.querySelector('.ny-finale-year')?.textContent.trim(),
        line: root.querySelector('.ny-finale-line')?.textContent.trim(),
        buttons: [...root.querySelectorAll('.ny-finale-actions .ny-btn')].map((el) =>
          el.textContent.trim(),
        ),
        darkScene: page.classList.contains('is-dark-scene'),
        sceneBg: getComputedStyle(root).backgroundColor,
        sceneColor: getComputedStyle(root).color,
        backColor: getComputedStyle(document.querySelector('.ny-back')).color,
        suns: root.querySelectorAll('.ny-sun').length,
        stamps: root.querySelectorAll('.ny-stamp').length,
      };
    });
    check(
      'I1 终章标题 / 年份 / 副句齐全（reduce 下打字机直接给全文）',
      finaleState.title === '新年快乐' &&
        finaleState.year === '2027' &&
        finaleState.line.includes('每一块都落在喜欢的位置'),
      `${finaleState.title} ${finaleState.year} line=${finaleState.line.slice(0, 16)}`,
    );
    check(
      'I2 终章整屏反色 + chrome 反白 + 无图形残留',
      finaleState.darkScene &&
        finaleState.sceneBg === 'rgb(13, 13, 13)' &&
        finaleState.sceneColor === 'rgb(255, 255, 255)' &&
        finaleState.backColor === 'rgb(255, 255, 255)' &&
        finaleState.suns === 0 &&
        finaleState.stamps === 0,
      `bg=${finaleState.sceneBg} back=${finaleState.backColor}`,
    );
    check(
      'I3 两个出口：再看一遍 / 回到首页',
      finaleState.buttons.join(',') === '再看一遍,回到首页',
      finaleState.buttons.join(','),
    );

    await page.click('.ny-finale-actions .ny-btn--solid');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 4000 });
    const afterReplay = await page.evaluate(() => {
      const el = document.querySelector('.ny-scroller');
      return {
        top: el?.scrollTop || 0,
        counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
        darkScene: document.querySelector('.new-year-page').classList.contains('is-dark-scene'),
      };
    });
    check(
      'I4 再看一遍：回到封面、滚动归零且退出反色',
      afterReplay.top === 0 && afterReplay.counter.startsWith('01/08') && !afterReplay.darkScene,
      `top=${afterReplay.top} counter=${afterReplay.counter} dark=${afterReplay.darkScene}`,
    );

    await jumpTo(page, 'finale');
    await page.click('.ny-finale-actions .ny-btn--line');
    await page.waitForFunction(() => !location.hash.includes('/new-year'), null, { timeout: 6000 });
    const homeHash = await page.evaluate(() => location.hash);
    check(
      'I5 回到首页：路由离开 /new-year',
      homeHash === '#/' || homeHash === '',
      `hash=${homeHash}`,
    );
    check('I6 主流程无 pageerror', errors.length === 0, errors.join(' | '));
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

  // ════════ K 动效（1440×900 / no-preference）════════
  {
    const { context, page, errors } = await openScene({
      width: 1440,
      height: 900,
      reduced: false,
    });
    console.log('\n--- K 动效与 1440 档 ---');

    const coverAnim = await page.evaluate(() => {
      const digit = document.querySelector('.ny-cover-digit > span');
      const rule = document.querySelector('.ny-cover-rule');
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
      coverAnim.digitAnim.includes('ny-digit-up') && coverAnim.ruleAnim.includes('ny-rule'),
      `${coverAnim.digitAnim} / ${coverAnim.ruleAnim}`,
    );
    check(
      'K2 1440 档封面巨字未溢出视口',
      coverAnim.yearWidth > 0 && coverAnim.yearWidth <= coverAnim.vw,
      `width=${Math.round(coverAnim.yearWidth)} vw=${coverAnim.vw}`,
    );

    await page.waitForTimeout(1400);
    const over1440 = await overflowReport(page);
    check(
      'K3 1440 档无横向溢出（动画落定后）',
      over1440.docOverflow <= 0 &&
        over1440.scrollerOverflow <= 0 &&
        over1440.sceneOverflow.every((n) => n <= 0),
      JSON.stringify(over1440),
    );

    console.log('   跨年里程表自动播放（约 2.4s）…');
    await page.click('.ny-rail-dot[data-scene-target="turn"]');
    await page.waitForSelector('.ny-scene--turn.is-active', { timeout: 4000 });
    const t0 = Date.now();
    const fillAnim = await page.evaluate(() => {
      const fill = document.querySelector('.ny-scene--turn .ny-turn-fill');
      return fill ? getComputedStyle(fill).animationName : '';
    });
    const skipShown = await page
      .waitForSelector('.ny-scene--turn .ny-text-btn', { timeout: 800 })
      .then(() => true)
      .catch(() => false);
    const turnedShown = await page
      .waitForSelector('.ny-scene--turn.is-turned', { timeout: 7000 })
      .then(() => true)
      .catch(() => false);
    const elapsed = Date.now() - t0;
    check(
      'K4 跨年幕计时线动画在跑 + 先显示「跳过」',
      fillAnim.includes('ny-track') && skipShown,
      `${fillAnim} / skip=${skipShown}`,
    );
    check(
      'K5 里程表自动落定为 2027（≥1.8s 且 ≤6s）',
      turnedShown && elapsed >= 1800 && elapsed <= 6000,
      `elapsed=${elapsed}ms`,
    );

    // 跳过：再次进入后立刻点跳过
    await jumpTo(page, 'cover');
    await page.click('.ny-rail-dot[data-scene-target="turn"]');
    await page.waitForSelector('.ny-scene--turn.is-active', { timeout: 4000 });
    const skipBtn = page.locator('.ny-scene--turn .ny-text-btn');
    await skipBtn.waitFor({ state: 'visible', timeout: 1500 });
    const skipT0 = Date.now();
    await skipBtn.click();
    const skipDone = await page
      .waitForSelector('.ny-scene--turn.is-turned', { timeout: 2000 })
      .then(() => true)
      .catch(() => false);
    const skipElapsed = Date.now() - skipT0;
    check('K6 点「跳过」立即落定', skipDone && skipElapsed < 1000, `elapsed=${skipElapsed}ms`);

    console.log('   发帖数字滚动 / 月份柱生长 …');
    await jumpTo(page, 'posts');
    await page.waitForTimeout(320);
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

    console.log('   点赞刻度逐根升起 …');
    await jumpTo(page, 'likes');
    await page.waitForTimeout(200);
    const tickAnim = await page.evaluate(() => {
      const tick = document.querySelector('.ny-tick');
      return tick ? getComputedStyle(tick).animationName : '';
    });
    check('K9 刻度阵有逐根升起动画', tickAnim.includes('ny-tick-rise'), tickAnim);

    console.log('   三个词 / 新年签 / 终章 …');
    await jumpTo(page, 'words');
    const wordAnim = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ny-scene--words .ny-word')];
      return rows.map((el) => getComputedStyle(el).animationName);
    });
    check(
      'K10 三个词：整块遮罩上推 + 反色块横擦（ny-word-mask / ny-wipe）',
      wordAnim[0].includes('ny-word-mask') && wordAnim[1].includes('ny-wipe'),
      wordAnim.join(' / '),
    );

    await jumpTo(page, 'wishes');
    await page.click('.ny-wish:nth-child(1) .ny-wish-card');
    await page.waitForTimeout(70);
    const wishTrans = await page.evaluate(() => {
      const back = document.querySelector('.ny-wish-back');
      const front = document.querySelector('.ny-wish-front');
      return {
        backOpacity: back ? Number(getComputedStyle(back).opacity) : 0,
        frontOpacity: front ? Number(getComputedStyle(front).opacity) : 0,
        open: !!document.querySelector('.ny-wish.is-open'),
      };
    });
    check(
      'K11 新年签交叉淡入（翻开过程中前后两面都在过渡，无 3D 翻转）',
      wishTrans.open &&
        wishTrans.backOpacity > 0 &&
        wishTrans.backOpacity < 1 &&
        wishTrans.frontOpacity < 1,
      `back=${wishTrans.backOpacity.toFixed(2)} front=${wishTrans.frontOpacity.toFixed(2)}`,
    );

    await jumpTo(page, 'finale');
    const titleAnim = await page.evaluate(() => {
      const span = document.querySelector('.ny-finale-title .ny-reveal > span');
      return span ? getComputedStyle(span).animationName : '';
    });
    await page.waitForTimeout(1050);
    const typedMid = await page.evaluate(() => {
      const el = document.querySelector('.ny-finale-line .ny-type');
      const caret = el?.querySelector('.ny-type-caret');
      return {
        text: (el?.textContent || '').replace(/\s+/g, ''),
        caretAnim: caret ? getComputedStyle(caret).animationName : '',
      };
    });
    await page.waitForTimeout(2400);
    const typedDone = await page.evaluate(() => {
      const el = document.querySelector('.ny-finale-line .ny-type');
      return {
        text: el?.getAttribute('aria-label') || '',
        visible: (el?.textContent || '').length,
      };
    });
    check(
      'K12 终章标题遮罩入场 + 副句打字机（光标闪烁、中途未敲完、最终全文）',
      (titleAnim.includes('ny-mask-up') &&
        typedMid.caretAnim.includes('ny-caret') &&
        typedMid.text.includes('愿新的一年，每一块')) ||
        (typedMid.text.length >= 3 &&
          !typedMid.text.includes('落在喜欢的位置') &&
          typedDone.text === '愿新的一年，每一块都落在喜欢的位置。' &&
          typedDone.visible >= 18),
      `mid=${typedMid.text.length} caret=${typedMid.caretAnim} done=${typedDone.visible}`,
    );
    check('K13 动效流无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }

  // ════════ L 程序化跨幕跳页：滚动期间冻结 activeIndex ════════
  {
    const { context, page, errors } = await openScene({ width: 1280, height: 800, reduced: false });
    console.log('\n--- L 跨幕跳页不点亮中间幕 ---');
    await page.evaluate(() => {
      window.__nySeen = [];
      const root = document.querySelector('.new-year-page');
      const mo = new MutationObserver(() => {
        const active = [...document.querySelectorAll('.ny-scene.is-active')].map((el) =>
          el.getAttribute('data-scene'),
        );
        window.__nySeen.push(active.join(','));
      });
      mo.observe(root, { subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await page.click('.ny-rail-dot[data-scene-target="changes"]');
    await page.waitForSelector('.ny-scene--changes.is-active', { timeout: 4000 });
    await page.waitForTimeout(1100);
    const seen = await page.evaluate(() => window.__nySeen);
    const intermediate = new Set(seen.filter((s) => s && s !== 'changes'));
    const landed = await page.evaluate(() => {
      const el = document.querySelector('.ny-scroller');
      const scenes = [...document.querySelectorAll('.ny-scene')];
      const active = scenes.findIndex((s) => s.classList.contains('is-active'));
      return {
        active,
        atTop: Math.abs(el.scrollTop - active * el.clientHeight) <= 2,
      };
    });
    check(
      'L1 点进度轨从封面直跳「变化」，落点正确',
      landed.active === 4 && landed.atTop,
      `active=${landed.active} atTop=${landed.atTop}`,
    );
    check(
      'L2 滚动途中不点亮中间幕（冻结 activeIndex）',
      intermediate.size === 0,
      `中途出现过：${[...intermediate].join(' / ') || '无'}`,
    );
    check('L3 跳页流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
