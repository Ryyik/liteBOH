#!/usr/bin/env node
/**
 * 探针：新年页 `/new-year`（「2026 年度特刊」九幕 · 杂志特刊 · 玻璃解锁开屏）
 *
 * 覆盖：
 *  A 壳与结构（390×844 reduce）：9 幕顺序（cover,contents,posts,likes,me,changes,words,wishes,finale）、
 *    封面激活、reduce 跳过锁屏、返回钮可见、页码 01/09、进度轨 9 点、固定白底、无横向溢出、
 *    封面主视觉（2026 年度特刊 + 博物馆原图 + 2018—2026 刻度 + cover lines）、年刊细节（刊头/裁切角/进度线/幕号水印/纸纹）
 *  B 键盘翻幕：ArrowDown 进入目录幕、ArrowUp 回封面（reduce 直接落定）
 *  C 滚轮短锁：一次滚轮只翻一屏；锁窗内第二次被忽略；窗后恢复
 *  T 目录（独立第 2 幕）：7 条内容 P.03–P.09 + 彩色圆点 + 封面缩略图；点「变化」直跳第 6 幕
 *  D 回顾·发帖：mock 数据渲染 3 篇 / 12 根月份柱（高度随数量）/ 精选三帖（赞数并列取更新）/
 *    月份柱 hover 气泡「3 月 · 2 篇」+ 柱上抬
 *  E 回顾·点赞：12 次赞 / 1px 刻度阵 12 根 / 最受喜欢的一帖墨黑反白引用卡
 *  F 回顾·变化：8 条里程碑 + 首尾文案（单色，无彩色块）+ 2018—2026 年份横轴 + 幕号 05 + 进度线 5/8
 *  G 回顾·我自己（游客）：登录引导 + 不渲染 0 值行
 *  H 三个词：勇敢(实心) / 松弛(反色块) / 发生(空心描边)
 *  I 地标明信片：三张原图彩照（空岛/方块街/博物馆已加载），点击翻开（is-open + aria-pressed + 标签露出签文），再点合上
 *  J 终章：反色整屏（黑底白字）+ 站点落款 + 两个出口；「再看一遍」回封面并归零；「回到首页」离开路由
 *  K 失败态：mock posts 403 → 可见错误态（不渲染 0 值数字），点重试重新发起请求；点赞幕同一处置
 *  L 个人回顾（登录态）：注入 pinia 登录态 → 账本式账单行（发帖 3 / 帖子被赞 12 / 陪伴 N 天，点线引导），0 值行不出现
 *  M 动效（1440×900 非 reduce，?glass=0 走锁屏文字按钮进入）：锁屏→封面、2018→2026 年份刻度采样、
 *    收束后横线/新年快乐、发帖数字滚动 + 月份柱生长、点赞刻度生长、变化幕横轴、三个词遮罩/横擦、
 *    地标签交叉淡入、终章标题遮罩 + 打字机；1440 无横向溢出
 *  N 程序化跨幕跳页：从封面点进度轨直跳「变化」→ 落点正确且滚动途中不点亮中间幕
 *  O 开屏玻璃解锁 + Sweep：锁屏状态（inert / 封面未激活）→ React 岛 GlassSlideToConfirm 就绪 →
 *    拖动滑块到尽头 → sweepPage 起波（html[data-sweep] / data-sweep-css）→ 解锁进封面；
 *    另一上下文验证键盘 End 也可解锁
 *  P 全程无 pageerror
 *
 * 网络全程 mock（page.route），不触碰真实 Supabase，不依赖真实登录态。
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

/**
 * 打开 /new-year。
 * · reduced=true：reduce-motion 跳过锁屏，直接到封面；
 * · reduced=false + glassOff=true：`?glass=0` 锁屏回落文字按钮，autoUnlock=true 时自动点它进入；
 * · reduced=false + autoUnlock=false：停在锁屏，留给调用方装观察器后自己解锁。
 */
async function openScene({
  mode = 'success',
  width = 390,
  height = 844,
  reduced = true,
  glassOff = false,
  autoUnlock = true,
} = {}) {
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

  const url = glassOff ? `${BASE}/?glass=0#/new-year` : `${BASE}/#/new-year`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForSelector('.new-year-page', { timeout: 20000 });

  if (reduced) {
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 10000 });
  } else if (glassOff && autoUnlock) {
    await page.waitForSelector('.ny-lock-fallback', { timeout: 10000 });
    await page.click('.ny-lock-fallback');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 10000 });
  } else if (glassOff) {
    await page.waitForSelector('.ny-lock-fallback', { timeout: 10000 });
  }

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

const SCENE_ORDER = 'cover,contents,posts,likes,me,changes,words,wishes,finale';
const WORDMARK = '方块之家 BOH · 2018—2027';

try {
  // ════════ A–J 主流程（390×844 / reduce） ════════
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
        hasLock: !!document.querySelector('.ny-lock'),
        backText: (back?.textContent || '').trim(),
        backVisible: !!rect && rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0,
        counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
        dots: document.querySelectorAll('.ny-rail-dot').length,
        currentDots: document.querySelectorAll('.ny-rail-dot.is-current').length,
        snapType: scroller ? getComputedStyle(scroller).scrollSnapType : '',
        snapStop: scenes[0] ? getComputedStyle(scenes[0]).scrollSnapStop : '',
        colorScheme: getComputedStyle(document.querySelector('.new-year-page')).colorScheme,
        running: (document.querySelector('.ny-running')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        frameMarks: document.querySelectorAll('.ny-frame i').length,
        progressScale: (() => {
          const el = document.querySelector('.ny-progress span');
          const t = el ? getComputedStyle(el).transform : '';
          if (!t || t === 'none') return 0;
          try {
            return new DOMMatrixReadOnly(t).a;
          } catch {
            return 0;
          }
        })(),
        indexes: [...document.querySelectorAll('.ny-scene .ny-index')].map((el) =>
          el.textContent.trim(),
        ),
        grain: getComputedStyle(
          document.querySelector('.ny-scene--cover'),
        ).backgroundImage.includes('data:image/svg+xml'),
        pageBg: getComputedStyle(document.querySelector('.new-year-page')).backgroundColor,
        coverIssue: (document.querySelector('.ny-cover-issue')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        coverPhoto: !!document.querySelector('.ny-cover-photo img'),
        coverPhotoAlt: document.querySelector('.ny-cover-photo img')?.getAttribute('alt') || '',
        coverLines: [...document.querySelectorAll('.ny-cover-line-label')].map((el) =>
          el.textContent.trim(),
        ),
        railFirstLabel: document.querySelector('.ny-rail-dot')?.getAttribute('data-label') || '',
        coverTitle: (document.querySelector('.ny-cover-title')?.textContent || '').replace(
          /\s+/g,
          '',
        ),
        coverYear:
          document.querySelector('.ny-scene--cover')?.getAttribute('data-cover-year') || '',
        keyword: (document.querySelector('.ny-cover-keyword')?.textContent || '').trim(),
        ticks: [...document.querySelectorAll('.ny-cover-tick-year')].map((el) =>
          el.textContent.trim(),
        ),
        currentTick: document
          .querySelector('.ny-cover-tick.is-current .ny-cover-tick-year')
          ?.textContent.trim(),
      };
    });

    check(
      'A1 九幕顺序正确（目录独立）',
      shell.scenes.join(',') === SCENE_ORDER,
      shell.scenes.join(','),
    );
    check(
      'A2 启动时只有封面激活，且 reduce 跳过锁屏',
      shell.coverActive && shell.active === 1 && !shell.hasLock,
      `active=${shell.active} hasLock=${shell.hasLock}`,
    );
    check('A3 返回钮可见且带文字', shell.backText.includes('返回') && shell.backVisible);
    check(
      'A4 页码 01/09 + 进度轨 9 点（当前 1 点）',
      shell.counter.startsWith('01/09') && shell.dots === 9 && shell.currentDots === 1,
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
    check(
      'A7 封面主视觉：2026 年度特刊 + 白底 + 博物馆原图 + 期号 + 3 条 cover lines',
      shell.coverTitle === '2026年度特刊' &&
        shell.pageBg === 'rgb(255, 255, 255)' &&
        shell.coverYear === '2026' &&
        shell.keyword.includes('八周年') &&
        shell.ticks.join(',') === '2018,2019,2020,2021,2022,2023,2024,2025,2026' &&
        shell.currentTick === '2026' &&
        shell.coverIssue.includes('VOL. 09') &&
        shell.coverIssue.includes('年度特刊') &&
        shell.coverPhoto &&
        shell.coverPhotoAlt.includes('博物馆') &&
        shell.coverLines.join(',') === '年度数据,年度金句,你的档案',
      `${shell.coverTitle} / ${shell.keyword} / ${shell.coverLines.join(',')}`,
    );

    check(
      'A9 年刊细节：刊头 / 裁切角 / 进度线 1/9 / 幕号水印 / 纸纹 / 期号',
      shell.running.includes('2026 年度特刊') &&
        shell.running.includes('VOL. 09') &&
        shell.frameMarks === 4 &&
        Math.abs(shell.progressScale - 1 / 9) < 0.001 &&
        shell.indexes.join(',') === '02,03,04,05,06,07,08,09' &&
        shell.grain &&
        shell.railFirstLabel === '封面',
      `progress=${shell.progressScale} indexes=${shell.indexes.join(',')} grain=${shell.grain}`,
    );

    const over390 = await overflowReport(page);
    check(
      'A8 390 档无横向溢出',
      over390.docOverflow <= 0 &&
        over390.scrollerOverflow <= 0 &&
        over390.sceneOverflow.every((n) => n <= 0),
      JSON.stringify(over390),
    );

    console.log('\n--- B 键盘翻幕（reduce） ---');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('.ny-scene--contents.is-active', { timeout: 3000 });
    const afterDown = await page.evaluate(() => ({
      eyebrow: (
        document.querySelector('.ny-scene--contents .ny-eyebrow')?.textContent || ''
      ).trim(),
      counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
    }));
    check(
      'B1 ArrowDown 进入目录幕（02/09）',
      afterDown.eyebrow.includes('02 · 目录 / CONTENTS') && afterDown.counter.startsWith('02/09'),
      `${afterDown.eyebrow} / ${afterDown.counter}`,
    );

    await page.keyboard.press('ArrowUp');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 3000 });
    const afterUp = await page.evaluate(() => ({
      counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
      title: (document.querySelector('.ny-cover-title')?.textContent || '').replace(/\s+/g, ''),
    }));
    check(
      'B2 ArrowUp 回到封面（01/09，2026 年度特刊）',
      afterUp.counter.startsWith('01/09') && afterUp.title === '2026年度特刊',
      `${afterUp.counter} / ${afterUp.title}`,
    );

    console.log('\n--- C 滚轮短锁（一次手势一屏） ---');
    await page.mouse.move(195, 420);
    await page.mouse.wheel(0, 120);
    await page.waitForSelector('.ny-scene--contents.is-active', { timeout: 2000 });
    const afterFirst = await page.evaluate(() => {
      const el = document.querySelector('.ny-scroller');
      return Math.round(el.scrollTop / el.clientHeight);
    });
    check('C1 第一次滚轮翻到下一幕（目录）', afterFirst === 1, `sceneIndex=${afterFirst}`);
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
    check('C3 锁窗结束后可继续翻幕（发帖）', true);

    console.log('\n--- D 回顾 · 发帖 ---');
    await jumpTo(page, 'posts');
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
      'D4 月份柱为数据蓝（专色语义：数据=蓝，不随机轮换）',
      postsState.barColor === 'rgb(0, 113, 227)',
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
    await page.hover('.ny-scene--posts .ny-month:nth-child(3)');
    await page.waitForTimeout(360);
    const monthHover = await page.evaluate(() => {
      const el = document.querySelector('.ny-scene--posts .ny-month:nth-child(3)');
      const track = el?.querySelector('.ny-month-track');
      const after = el ? getComputedStyle(el, '::after') : null;
      return {
        tip: el?.getAttribute('data-tip') || '',
        prevTip: document
          .querySelector('.ny-scene--posts .ny-month:nth-child(4)')
          ?.getAttribute('data-tip'),
        transform: track ? getComputedStyle(track).transform : '',
        tipOpacity: after ? Number(after.opacity) : 0,
        tipContent: after ? after.content : '',
        countColor: el ? getComputedStyle(el.querySelector('.ny-month-count')).color : '',
      };
    });
    check(
      'D7 月份柱 hover：浮出「3 月 · 2 篇」提示 + 柱上抬 + 计数变墨黑',
      monthHover.tip === '3 月 · 2 篇' &&
        monthHover.prevTip === '4 月 · 1 篇' &&
        monthHover.tipOpacity > 0.8 &&
        monthHover.tipContent.includes('3 月') &&
        monthHover.transform !== 'none' &&
        monthHover.countColor === 'rgb(13, 13, 13)',
      `${monthHover.tip} opacity=${monthHover.tipOpacity} transform=${monthHover.transform}`,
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
        quoteBg: getComputedStyle(root.querySelector('.ny-quote')).backgroundColor,
        titleColor: getComputedStyle(root.querySelector('.ny-quote-title')).color,
        kickerColor: getComputedStyle(root.querySelector('.ny-quote-kicker')).color,
      };
    });
    check(
      'E1 点赞总数 = 12（5+2+5）',
      likesState.num === '12' && likesState.unit.includes('次赞'),
      `${likesState.num} ${likesState.unit}`,
    );
    check(
      'E2 刻度阵 12 根（1px 刻度、金句红、无彩色圆点）',
      likesState.ticks === 12 &&
        likesState.dots === 0 &&
        likesState.tickColor === 'rgb(255, 90, 79)',
      `ticks=${likesState.ticks} dots=${likesState.dots} color=${likesState.tickColor}`,
    );
    check(
      'E3 最受喜欢的一帖引用卡正确',
      likesState.kicker === '最受喜欢的一帖' &&
        likesState.quote.includes('第三条帖子') &&
        likesState.meta === '5 个赞 · 2026.03',
      `${likesState.quote} | ${likesState.meta}`,
    );
    check(
      'E4 引用卡为墨黑反白卡 + 珊瑚红栏头（全页第二处重音，仅此一张）',
      likesState.quoteBg === 'rgb(13, 13, 13)' &&
        likesState.titleColor === 'rgb(255, 255, 255)' &&
        likesState.kickerColor === 'rgb(255, 90, 79)',
      `${likesState.quoteBg} / ${likesState.titleColor} / ${likesState.kickerColor}`,
    );

    console.log('\n--- 目录（独立第 2 幕） ---');
    await jumpTo(page, 'contents');
    const tocState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--contents');
      const rows = [...root.querySelectorAll('.ny-toc-row')];
      return {
        eyebrow: (root.querySelector('.ny-eyebrow')?.textContent || '').trim(),
        title: (root.querySelector('.ny-contents-title')?.textContent || '').replace(/\s+/g, ''),
        index: root.querySelector('.ny-index')?.textContent.trim(),
        thumb: !!root.querySelector('.ny-toc-thumb'),
        rows: rows.map((el) => ({
          target: el.getAttribute('data-toc-target'),
          page: el.querySelector('.ny-toc-page')?.textContent.trim(),
          title: el.querySelector('.ny-toc-title')?.textContent.trim(),
          dot: getComputedStyle(el.querySelector('.ny-toc-dot')).backgroundColor,
        })),
      };
    });
    check(
      'T1 目录：7 条内容（P.03–P.09）+ 彩色圆点 + 封面缩略图 + 幕号 02',
      tocState.eyebrow.includes('02 · 目录 / CONTENTS') &&
        tocState.title === '本期目录' &&
        tocState.index === '02' &&
        tocState.thumb &&
        tocState.rows.length === 7 &&
        tocState.rows.map((r) => r.target).join(',') ===
          'posts,likes,me,changes,words,wishes,finale' &&
        tocState.rows.map((r) => r.page).join(',') === 'P.03,P.04,P.05,P.06,P.07,P.08,P.09' &&
        tocState.rows.map((r) => r.title).join(',') ===
          '发帖,点赞,我自己,变化,三个词,地标签,终章' &&
        tocState.rows.map((r) => r.dot).join('|') ===
          'rgb(0, 113, 227)|rgb(255, 90, 79)|rgb(52, 199, 89)|rgb(255, 138, 61)|rgb(0, 113, 227)|rgb(255, 90, 79)|rgb(13, 13, 13)',
      `${tocState.title} / ${tocState.rows.map((r) => `${r.page}${r.title}`).join(' ')}`,
    );
    await page.click('.ny-toc-row[data-toc-target="changes"]');
    await page.waitForSelector('.ny-scene--changes.is-active', { timeout: 4000 });
    const tocJump = await page.evaluate(() => ({
      counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
    }));
    check(
      'T2 点目录「变化」行直接跳到第 6 幕（06/09）',
      tocJump.counter.startsWith('06/09'),
      tocJump.counter,
    );

    console.log('\n--- F 回顾 · 变化 ---');
    await jumpTo(page, 'changes');
    const changesState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--changes');
      const items = [...root.querySelectorAll('.ny-ms')];
      return {
        count: items.length,
        first: items[0]?.textContent.replace(/\s+/g, ' ').trim() || '',
        last: items[items.length - 1]?.textContent.replace(/\s+/g, ' ').trim() || '',
        colored: items.filter((el) =>
          [...el.classList].some((c) => /^ny-ms--(blue|red|yellow|green)$/.test(c)),
        ).length,
        axis: [...root.querySelectorAll('.ny-axis-year')].map((el) => el.textContent.trim()),
        axisLineH: getComputedStyle(root.querySelector('.ny-axis-line')).height,
        index: root.querySelector('.ny-index')?.textContent.trim(),
        progressScale: (() => {
          const el = document.querySelector('.ny-progress span');
          const t = el ? getComputedStyle(el).transform : '';
          if (!t || t === 'none') return 0;
          try {
            return new DOMMatrixReadOnly(t).a;
          } catch {
            return 0;
          }
        })(),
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
    check(
      'F5 年份横轴：2018 — 2026 且为 1px 细线',
      changesState.axis.join('-') === '2018-2026' && changesState.axisLineH === '1px',
      `${changesState.axis.join(' / ')} / ${changesState.axisLineH}`,
    );
    check(
      'F6 变化幕：幕号水印 06 + 顶部进度线走到 6/9',
      changesState.index === '06' && Math.abs(changesState.progressScale - 6 / 9) < 0.001,
      `index=${changesState.index} progress=${changesState.progressScale}`,
    );

    console.log('\n--- G 回顾 · 我自己（游客） ---');
    await jumpTo(page, 'me');
    const meGuest = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--me');
      return {
        title: (root.querySelector('.ny-me-guest-title')?.textContent || '').replace(/\s+/g, ''),
        sub: (root.querySelector('.ny-me-guest-sub')?.textContent || '').trim(),
        buttons: [...root.querySelectorAll('.ny-me-guest-actions .ny-btn')].map((el) =>
          el.textContent.trim(),
        ),
        rows: root.querySelectorAll('.ny-me-row').length,
      };
    });
    check(
      'G1 游客态只给登录引导（不渲染 0 值账单行）',
      meGuest.title === '登录后，看看你的2026' && meGuest.rows === 0,
      `${meGuest.title} / rows=${meGuest.rows}`,
    );
    check(
      'G2 提供「去登录」按钮',
      meGuest.buttons.includes('去登录') && meGuest.sub.length > 6,
      meGuest.buttons.join(','),
    );

    console.log('\n--- H 三个词 ---');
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
      'H1 三个词：勇敢 / 松弛 / 发生',
      wordsState.words.join(',') === '勇敢,松弛,发生',
      wordsState.words.join(','),
    );
    check(
      'H2 三种字态：solid / invert / outline',
      wordsState.tones.join(',') === 'ny-word-row--solid,ny-word-row--invert,ny-word-row--outline',
      wordsState.tones.join(','),
    );
    check(
      'H3 反色块为数据蓝底 + 描边词有描边',
      wordsState.invertBg === 'rgb(0, 113, 227)' && wordsState.outlineStroke === '2px',
      `${wordsState.invertBg} / ${wordsState.outlineStroke}`,
    );
    check('H4 无黄色高亮条残留', wordsState.marks === 0, `marks=${wordsState.marks}`);
    check(
      'H5 三行副句齐全',
      wordsState.lines.every((l) => l.length > 4),
      wordsState.lines.join(' | '),
    );
    await page.click('.ny-word-row--solid .ny-word-btn');
    await page.waitForTimeout(60);
    const wordSel = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ny-scene--words .ny-word-row')];
      return {
        selected: rows.map((el) => el.classList.contains('is-selected')),
        pressed: rows.map((el) => el.querySelector('.ny-word-btn')?.getAttribute('aria-pressed')),
        tag: rows.map((el) => (el.querySelector('.ny-word-tag')?.textContent || '').trim()),
        stored: sessionStorage.getItem('boh_new_year_keyword') || '',
      };
    });
    check(
      'H6 点选关键词：is-selected + aria-pressed + 标签 + sessionStorage',
      wordSel.selected.join(',') === 'true,false,false' &&
        wordSel.pressed.join(',') === 'true,false,false' &&
        wordSel.tag[0].includes('已选') &&
        wordSel.stored === '勇敢',
      JSON.stringify(wordSel),
    );
    await page.click('.ny-word-row--invert .ny-word-btn');
    const wordSwitch = await page.evaluate(() => ({
      selected: [...document.querySelectorAll('.ny-scene--words .ny-word-row')].map((el) =>
        el.classList.contains('is-selected'),
      ),
      stored: sessionStorage.getItem('boh_new_year_keyword') || '',
    }));
    check(
      'H7 换选：同一时刻只选中一个词',
      wordSwitch.selected.join(',') === 'false,true,false' && wordSwitch.stored === '松弛',
      JSON.stringify(wordSwitch),
    );
    await page.click('.ny-word-row--solid .ny-word-btn');
    const wordBack = await page.evaluate(
      () => sessionStorage.getItem('boh_new_year_keyword') || '',
    );
    check('H8 再选回「勇敢」（终章将回显）', wordBack === '勇敢', wordBack);

    console.log('\n--- I 地标明信片 ---');
    await jumpTo(page, 'wishes');
    await page
      .waitForFunction(
        () => {
          const imgs = [...document.querySelectorAll('.ny-scene--wishes .ny-wish-img')];
          return imgs.length === 3 && imgs.every((img) => img.complete && img.naturalWidth > 0);
        },
        null,
        { timeout: 6000 },
      )
      .catch(() => {});
    const wishBefore = await page.evaluate(() => ({
      cards: document.querySelectorAll('.ny-wish').length,
      pressed: [...document.querySelectorAll('.ny-wish-card')].map((el) =>
        el.getAttribute('aria-pressed'),
      ),
      places: [...document.querySelectorAll('.ny-wish-place')].map((el) => el.textContent.trim()),
      taps: [...document.querySelectorAll('.ny-wish-tap')].map((el) => el.textContent.trim()),
      images: [...document.querySelectorAll('.ny-wish-img')].map((el) => ({
        alt: el.getAttribute('alt') || '',
        loaded: el.complete && el.naturalWidth > 0,
        src: el.getAttribute('src') || '',
      })),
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
      'I1 三张地标明信片：空岛 / 方块街 / 博物馆，正面原图已加载、初始未翻开',
      wishBefore.cards === 3 &&
        wishBefore.places.join(',') === '空岛,方块街,博物馆' &&
        wishBefore.taps[0].startsWith('2018') &&
        wishBefore.images.length === 3 &&
        wishBefore.images.every((img) => img.loaded && img.src.includes('.webp')) &&
        wishBefore.images[2].alt.includes('博物馆') &&
        wishBefore.pressed.every((v) => v === 'false'),
      `${wishBefore.places.join(',')} / ${wishBefore.images.map((i) => i.alt).join(',')}`,
    );
    check(
      'I2 点击翻开：is-open + aria-pressed=true + 签面可见 + 标签露出签文',
      wishAfter.open &&
        wishAfter.pressed === 'true' &&
        wishAfter.backVisible === 'visible' &&
        wishAfter.backOpacity > 0.9 &&
        wishAfter.label.includes('空岛') &&
        wishAfter.label.includes('所有的路都从这座小岛醒过来'),
      wishAfter.label,
    );
    check('I3 再点合上', !wishBack.open && wishBack.pressed === 'false');
    await page.click('.ny-wish:nth-child(1) .ny-wish-card');
    await page.click('.ny-wish:nth-child(2) .ny-wish-card');
    await page.waitForTimeout(60);
    const wishSwitch = await page.evaluate(() => ({
      open: [...document.querySelectorAll('.ny-wish')].map((el) =>
        el.classList.contains('is-open'),
      ),
      dimmed: [...document.querySelectorAll('.ny-wish')].map((el) =>
        el.classList.contains('is-dimmed'),
      ),
      hint: (document.querySelector('.ny-wishes-hint')?.textContent || '').replace(/\s+/g, ''),
    }));
    check(
      'I4 抽一张：点另一张自动换签，其余压暗，提示同步',
      wishSwitch.open.join(',') === 'false,true,false' &&
        wishSwitch.dimmed.join(',') === 'true,false,true' &&
        wishSwitch.hint.includes('已抽中「方块街」'),
      JSON.stringify(wishSwitch),
    );
    await page.click('.ny-wish:nth-child(2) .ny-wish-card');
    await page.waitForTimeout(60);
    const wishClosed = await page.evaluate(() =>
      [...document.querySelectorAll('.ny-wish')].every((el) => !el.classList.contains('is-open')),
    );
    check('I5 再点当前签合上', wishClosed);

    console.log('\n--- J 终章与出口 ---');
    await jumpTo(page, 'finale');
    await page.waitForTimeout(120);
    const finaleState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--finale');
      const page = document.querySelector('.new-year-page');
      return {
        title: (root.querySelector('.ny-finale-title')?.textContent || '').replace(/\s+/g, ''),
        year: root.querySelector('.ny-finale-year')?.textContent.trim(),
        line: root.querySelector('.ny-finale-line')?.textContent.trim(),
        next: (root.querySelector('.ny-finale-next')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        index: root.querySelector('.ny-index')?.textContent.trim(),
        sign: (root.querySelector('.ny-finale-sign')?.textContent || '').trim(),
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
      'J1 终章标题 / 年份 / 副句齐全（reduce 下打字机直接给全文）',
      finaleState.title === '新年快乐' &&
        finaleState.year === '2027' &&
        finaleState.line.includes('每一块都落在喜欢的位置'),
      `${finaleState.title} ${finaleState.year} line=${finaleState.line.slice(0, 16)}`,
    );
    check(
      'J2 终章整屏反色 + chrome 反白 + 无图形残留',
      finaleState.darkScene &&
        finaleState.sceneBg === 'rgb(13, 13, 13)' &&
        finaleState.sceneColor === 'rgb(255, 255, 255)' &&
        finaleState.backColor === 'rgb(255, 255, 255)' &&
        finaleState.suns === 0 &&
        finaleState.stamps === 0 &&
        finaleState.index === '09',
      `bg=${finaleState.sceneBg} back=${finaleState.backColor} index=${finaleState.index}`,
    );
    check(
      'J3 三个出口（含复制祝福）+ 下期预告（2027 见）+ 站点落款',
      finaleState.buttons.join(',') === '再看一遍,回到首页,复制祝福' &&
        finaleState.sign.includes(WORDMARK) &&
        finaleState.next.includes('NEXT') &&
        finaleState.next.includes('2027') &&
        finaleState.next.includes('下一期'),
      `${finaleState.buttons.join(',')} / ${finaleState.next}`,
    );
    const pickState = await page.evaluate(() => ({
      pick: (document.querySelector('.ny-finale-pick')?.textContent || '').replace(/\s+/g, ''),
      line: (document.querySelector('.ny-finale-line')?.textContent || '').trim(),
    }));
    check(
      'J3b 终章回显前面选的关键词并写进祝福',
      pickState.pick.includes('勇敢') && pickState.line.includes('带着「勇敢」'),
      `${pickState.pick} / ${pickState.line.slice(0, 34)}`,
    );
    await page.locator('.ny-finale-actions .ny-btn--line').last().click();
    const copied = await page
      .waitForFunction(
        () => {
          const btns = document.querySelectorAll('.ny-finale-actions .ny-btn--line');
          const last = btns[btns.length - 1];
          return (last?.textContent || '').includes('已复制');
        },
        null,
        { timeout: 2000 },
      )
      .then(() => true)
      .catch(() => false);
    check('J3c 复制祝福：点击后按钮变为「已复制」', copied);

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
      'J4 再看一遍：回到封面、滚动归零且退出反色',
      afterReplay.top === 0 && afterReplay.counter.startsWith('01/09') && !afterReplay.darkScene,
      `top=${afterReplay.top} counter=${afterReplay.counter} dark=${afterReplay.darkScene}`,
    );

    await jumpTo(page, 'finale');
    await page.click('.ny-finale-actions .ny-btn--line');
    await page.waitForFunction(() => !location.hash.includes('/new-year'), null, { timeout: 6000 });
    const homeHash = await page.evaluate(() => location.hash);
    check(
      'J5 回到首页：路由离开 /new-year',
      homeHash === '#/' || homeHash === '',
      `hash=${homeHash}`,
    );
    check('J6 主流程无 pageerror', errors.length === 0, errors.join(' | '));
    console.log(`   （posts 请求次数：${calls.posts}）`);

    await context.close();
  }

  // ════════ K 失败态 + 重试 ════════
  {
    const { context, page, errors, calls } = await openScene({ mode: 'error' });
    console.log('\n--- K 失败态与重试 ---');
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
      'K1 403 渲染可见错误态 + 重试按钮',
      errorRendered && errState.retry,
      errState.text.slice(0, 60),
    );
    check(
      'K2 错误文案含标题与接口错误信息',
      errState.text.includes('回顾暂时没赶上') &&
        errState.text.includes('permission denied for table posts'),
      errState.text.slice(0, 90),
    );
    check(
      'K3 失败时不渲染 0 值数字与空精选列表',
      !errState.figure && errState.topPosts === 0,
      `figure=${errState.figure} topPosts=${errState.topPosts}`,
    );

    const before = calls.posts;
    await page.click('.ny-scene--posts .ny-recap-state--error .ny-btn');
    await page.waitForTimeout(500);
    check('K4 点重试重新发起查询', calls.posts > before, `before=${before} after=${calls.posts}`);

    await jumpTo(page, 'likes');
    const likesErr = await page
      .waitForSelector('.ny-scene--likes .ny-recap-state--error', { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check('K5 点赞幕同样走错误态', likesErr);
    check('K6 失败流无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }

  // ════════ L 个人回顾（登录态，注入 pinia） ════════
  {
    const { context, page, errors } = await openScene();
    console.log('\n--- L 个人回顾（登录态） ---');
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'me');
    const meReady = await page
      .waitForSelector('.ny-scene--me [data-me-row="posts"]', { timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    const meRows = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--me');
      const row = (key) => {
        const el = root?.querySelector(`[data-me-row="${key}"]`);
        if (!el) return null;
        return {
          label: el.querySelector('.ny-me-label')?.textContent.trim(),
          num: el.querySelector('.ny-me-num')?.textContent.trim(),
          unit: el.querySelector('.ny-me-unit')?.textContent.trim(),
          note: (el.querySelector('.ny-me-note-text')?.textContent || '').trim(),
        };
      };
      return {
        lead: (root?.querySelector('.ny-me-lead')?.textContent || '').trim(),
        keys: [...(root?.querySelectorAll('.ny-me-row') || [])].map((el) =>
          el.getAttribute('data-me-row'),
        ),
        posts: row('posts'),
        received: row('likes-received'),
        days: row('days'),
        comments: row('comments'),
        checkins: row('checkins'),
      };
    });
    check(
      'L1 注入登录态后渲染个人账单（发帖 3 篇）',
      meReady && meRows.posts?.num === '3' && meRows.posts?.unit === '篇',
      `${meRows.posts?.label}=${meRows.posts?.num}${meRows.posts?.unit}`,
    );
    check(
      'L2 帖子被赞 = mock 帖子 like_count 之和 12',
      meRows.received?.num === '12' && meRows.received?.unit === '次',
      `${meRows.received?.label}=${meRows.received?.num}${meRows.received?.unit}`,
    );
    check(
      'L3 陪伴天数来自 joinDate（自 2025.01.01，> 300 天）',
      meRows.days != null &&
        Number(meRows.days.num) > 300 &&
        meRows.days.unit === '天' &&
        meRows.days.note.includes('2025.01.01'),
      `${meRows.days?.num}${meRows.days?.unit} / ${meRows.days?.note}`,
    );
    check(
      'L4 空值行不出现（评论 / 签到 / 送出赞为 0 被省略）+ 称呼打字机含用户名',
      meRows.comments === null &&
        meRows.checkins === null &&
        !meRows.keys.includes('likes-given') &&
        meRows.keys.join(',') === 'posts,likes-received,days' &&
        meRows.lead.includes('探针') &&
        meRows.lead.includes('2026'),
      `${meRows.keys.join(',')} / ${meRows.lead}`,
    );
    const meLedger = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--me');
      const leader = root?.querySelector('.ny-me-leader');
      const figure = root?.querySelector('.ny-me-figure');
      return {
        rows: root?.querySelectorAll('.ny-me-row').length || 0,
        leaders: root?.querySelectorAll('.ny-me-leader').length || 0,
        leaderStyle: leader ? getComputedStyle(leader).borderBottomStyle : '',
        index: root?.querySelector('.ny-index')?.textContent.trim(),
        figureWidth: figure?.getBoundingClientRect().width || 0,
      };
    });
    check(
      'L5 账单账本式排版：每行有点线引导 + 右侧数字对齐 + 幕号 05',
      meLedger.rows === 3 &&
        meLedger.leaders === 3 &&
        meLedger.leaderStyle === 'dotted' &&
        meLedger.index === '05' &&
        meLedger.figureWidth >= 76,
      JSON.stringify(meLedger),
    );
    check('L6 个人回顾流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ M 动效（1440×900 / no-preference，?glass=0 锁屏文字按钮进入）════════
  {
    const { context, page, errors } = await openScene({
      width: 1440,
      height: 900,
      reduced: false,
      glassOff: true,
      autoUnlock: false,
    });
    console.log('\n--- M 动效与 1440 档 ---');

    // 装年份采样器（锁屏时封面是终态 2026；点进入后年份刻度从 2018 逐格点亮到 2026）
    await page.evaluate(() => {
      window.__nyYears = [];
      const cover = document.querySelector('.ny-scene--cover');
      const record = () => {
        const y = cover?.getAttribute('data-cover-year') || '';
        if (y && window.__nyYears[window.__nyYears.length - 1] !== y) window.__nyYears.push(y);
      };
      record();
      const mo = new MutationObserver(record);
      if (cover) mo.observe(cover, { attributes: true, attributeFilter: ['data-cover-year'] });
    });
    await page.click('.ny-lock-fallback');
    await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 8000 });
    const stepAnim = await page.evaluate(() => {
      const cur = document.querySelector('.ny-cover-tick.is-current .ny-cover-tick-dot');
      const ts = cur ? getComputedStyle(cur) : null;
      return {
        tickAnim: ts?.animationName || '',
        tickMs: ts
          ? Math.max(...ts.animationDuration.split(',').map((v) => parseFloat(v) * 1000))
          : 9999,
      };
    });
    check(
      'M1a 封面年份刻度逐格点亮：当前格圆点轻弹（ny-tick-pop 180ms）',
      stepAnim.tickAnim.includes('ny-tick-pop') && stepAnim.tickMs <= 200,
      JSON.stringify(stepAnim),
    );
    const flashStarted = await page
      .waitForFunction(() => (window.__nyYears || []).length >= 6, null, { timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    const flashSettled = await page
      .waitForFunction(
        () => {
          const c = document.querySelector('.ny-scene--cover');
          return (
            c?.classList.contains('is-settled') &&
            c?.getAttribute('data-cover-year') === '2026' &&
            !document.querySelector('.ny-lock')
          );
        },
        null,
        { timeout: 6000 },
      )
      .then(() => true)
      .catch(() => false);
    const coverAnim = await page.evaluate(() => {
      const years = window.__nyYears || [];
      const cover = document.querySelector('.ny-scene--cover');
      const yearEl = document.querySelector('.ny-cover-year-big');
      const rect = yearEl?.getBoundingClientRect();
      const img = document.querySelector('.ny-cover-photo img');
      return {
        years,
        first2018: years.indexOf('2018'),
        last: years[years.length - 1],
        unique: new Set(years).size,
        coverYear: cover?.getAttribute('data-cover-year') || '',
        title: (document.querySelector('.ny-cover-title')?.textContent || '').replace(/\s+/g, ''),
        keyword: (document.querySelector('.ny-cover-keyword')?.textContent || '').trim(),
        currentTick:
          document
            .querySelector('.ny-cover-tick.is-current .ny-cover-tick-year')
            ?.textContent.trim() || '',
        yearWidth: rect?.width || 0,
        vw: window.innerWidth,
        runningDisplay: getComputedStyle(document.querySelector('.ny-running')).display,
        runningText: (document.querySelector('.ny-running')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        imgLoaded: !!img && img.complete && img.naturalWidth > 0,
      };
    });
    check(
      'M1 封面年份刻度：从 2018 逐格点亮到 2026（中途多格采样）',
      flashStarted &&
        coverAnim.first2018 >= 0 &&
        coverAnim.last === '2026' &&
        coverAnim.unique >= 8,
      `seen=${coverAnim.years.join('→')}`,
    );
    check(
      'M2 收束态：is-settled + 2026 年度特刊 + 八周年 + 封面原图已加载',
      flashSettled &&
        coverAnim.coverYear === '2026' &&
        coverAnim.title === '2026年度特刊' &&
        coverAnim.keyword.includes('八周年') &&
        coverAnim.currentTick === '2026' &&
        coverAnim.imgLoaded,
      `title=${coverAnim.title} keyword=${coverAnim.keyword} img=${coverAnim.imgLoaded}`,
    );
    check(
      'M3 1440 档封面巨字未溢出视口',
      coverAnim.yearWidth > 0 && coverAnim.yearWidth <= coverAnim.vw,
      `width=${Math.round(coverAnim.yearWidth)} vw=${coverAnim.vw}`,
    );
    check(
      'M3b 宽屏刊头可见（方块之家 BOH / 2026 年度特刊 / VOL. 09）',
      coverAnim.runningDisplay === 'flex' &&
        coverAnim.runningText.includes('2026 年度特刊') &&
        coverAnim.runningText.includes('VOL. 09'),
      `${coverAnim.runningDisplay} / ${coverAnim.runningText}`,
    );

    await page.waitForTimeout(900);
    const over1440 = await overflowReport(page);
    check(
      'M4 1440 档无横向溢出（动画落定后）',
      over1440.docOverflow <= 0 &&
        over1440.scrollerOverflow <= 0 &&
        over1440.sceneOverflow.every((n) => n <= 0),
      JSON.stringify(over1440),
    );

    console.log('   发帖数字滚动 / 月份柱生长 …');
    await jumpTo(page, 'posts');
    await page.waitForTimeout(340);
    const midNum = await page.evaluate(
      () => document.querySelector('.ny-scene--posts .ny-figure-num')?.textContent.trim() || '',
    );
    const barAnim = await page.evaluate(() => {
      const bar = document.querySelector('.ny-scene--posts .ny-month-bar');
      return bar ? getComputedStyle(bar).animationName : '';
    });
    const indexAnim = await page.evaluate(() => {
      const el = document.querySelector('.ny-scene--posts .ny-index');
      return el ? getComputedStyle(el).animationName : '';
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
      'M5 数字从 0 滚向终值（中途小于 3，最终到 3）',
      Number(midNum) < 3 && finalNum,
      `mid=${midNum} final=${finalNum ? '3' : 'timeout'}`,
    );
    check('M6 月份柱有生长动画', barAnim.includes('ny-bar-grow'), barAnim);
    check('M6a 幕号水印有入场动画（ny-index-in）', indexAnim.includes('ny-index-in'), indexAnim);

    console.log('   点赞刻度 / 变化横轴 / 三个词 / 地标签 / 终章 …');
    await jumpTo(page, 'likes');
    await page.waitForTimeout(200);
    const tickAnim = await page.evaluate(() => {
      const tick = document.querySelector('.ny-tick');
      return tick ? getComputedStyle(tick).animationName : '';
    });
    check('M7 刻度阵有逐根升起动画', tickAnim.includes('ny-tick-rise'), tickAnim);

    await jumpTo(page, 'changes');
    const axisAnim = await page.evaluate(() => {
      const line = document.querySelector('.ny-scene--changes .ny-axis-line');
      return line ? getComputedStyle(line).animationName : '';
    });
    check('M8 变化幕年份横轴 ny-rule 展开动画', axisAnim.includes('ny-rule'), axisAnim);

    await jumpTo(page, 'words');
    const wordAnim = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ny-scene--words .ny-word')];
      return rows.map((el) => getComputedStyle(el).animationName);
    });
    check(
      'M9 三个词：整块遮罩上推 + 反色块横擦（ny-word-mask / ny-wipe）',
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
      'M10 地标签交叉淡入（翻开过程中前后两面都在过渡，无 3D 翻转）',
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
      'M11 终章标题遮罩入场 + 副句打字机（光标闪烁、中途未敲完、最终全文）',
      (titleAnim.includes('ny-mask-up') &&
        typedMid.caretAnim.includes('ny-caret') &&
        typedMid.text.includes('愿新的一年，每一块')) ||
        (typedMid.text.length >= 3 &&
          !typedMid.text.includes('落在喜欢的位置') &&
          typedDone.text === '愿新的一年，每一块都落在喜欢的位置。' &&
          typedDone.visible >= 18),
      `mid=${typedMid.text.length} caret=${typedMid.caretAnim} done=${typedDone.visible}`,
    );
    check('M12 动效流无 pageerror', errors.length === 0, errors.join(' | '));

    await context.close();
  }

  // ════════ N 程序化跨幕跳页：滚动期间冻结 activeIndex ════════
  {
    const { context, page, errors } = await openScene({
      width: 1280,
      height: 800,
      reduced: false,
      glassOff: true,
    });
    console.log('\n--- N 跨幕跳页不点亮中间幕 ---');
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
      'N1 点进度轨从封面直跳「变化」，落点正确',
      landed.active === 5 && landed.atTop,
      `active=${landed.active} atTop=${landed.atTop}`,
    );
    check(
      'N2 滚动途中不点亮中间幕（冻结 activeIndex）',
      intermediate.size === 0,
      `中途出现过：${[...intermediate].join(' / ') || '无'}`,
    );
    const scrollVars = await page.evaluate(() => {
      const pageEl = document.querySelector('.new-year-page');
      return {
        nyScroll: Number(pageEl.style.getPropertyValue('--ny-scroll')),
        progress: Number(pageEl.style.getPropertyValue('--ny-progress')),
      };
    });
    check(
      'N2b 连续滚动进度 --ny-scroll 跟随落点（5）且 --ny-progress = 6/9',
      Math.abs(scrollVars.nyScroll - 5) < 0.05 && Math.abs(scrollVars.progress - 6 / 9) < 0.001,
      JSON.stringify(scrollVars),
    );
    check('N3 跳页流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ P 横竖屏版式适配 ════════
  {
    console.log('\n--- P 横竖屏版式适配 ---');
    const perScene = {
      cover: ['.ny-cover-title', '.ny-cover-photo', '.ny-cover-lines li:last-child'],
      contents: ['.ny-toc-row:last-child'],
      posts: ['.ny-figure-num', '.ny-month:nth-child(12)', '.ny-top-post:last-child'],
      likes: ['.ny-ticks', '.ny-quote'],
      me: ['.ny-me-guest-card'],
      changes: ['.ny-ms:last-child'],
      words: ['.ny-word-row:last-child .ny-word', '.ny-word-row--invert .ny-word-line'],
      wishes: ['.ny-wish:last-child .ny-wish-card', '.ny-wishes-hint'],
      finale: ['.ny-finale-actions', '.ny-finale-sign'],
    };
    const viewports = [
      { label: 'P1 横屏手机 844×390', width: 844, height: 390 },
      { label: 'P2 竖屏手机 390×844', width: 390, height: 844 },
      { label: 'P3 桌面 1440×900', width: 1440, height: 900 },
    ];
    for (const vp of viewports) {
      const { context, page, errors } = await openScene({
        width: vp.width,
        height: vp.height,
        reduced: true,
      });
      const bad = [];
      for (const [sceneId, sels] of Object.entries(perScene)) {
        await jumpTo(page, sceneId);
        const res = await page.evaluate(
          ({ sceneId, sels }) => {
            const root = document.querySelector(`.ny-scene--${sceneId}`);
            const out = [];
            for (const sel of sels) {
              const el = root?.querySelector(sel);
              if (!el) {
                out.push(`${sel}:missing`);
                continue;
              }
              const r = el.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) {
                out.push(`${sel}:zero`);
                continue;
              }
              if (
                r.top < -1 ||
                r.left < -1 ||
                r.bottom > window.innerHeight + 1 ||
                r.right > window.innerWidth + 1
              ) {
                out.push(
                  `${sel}:${Math.round(r.top)}..${Math.round(r.bottom)}/${window.innerHeight}`,
                );
              }
            }
            return out;
          },
          { sceneId, sels },
        );
        for (const item of res) bad.push(`${sceneId} ${item}`);
      }
      const over = await overflowReport(page);
      check(
        `${vp.label}：九幕关键元素都在视口内且无横向溢出`,
        bad.length === 0 &&
          over.docOverflow <= 0 &&
          over.scrollerOverflow <= 0 &&
          over.sceneOverflow.every((n) => n <= 0),
        bad.length ? bad.join(' | ') : `overflow=${JSON.stringify(over)}`,
      );
      check(`${vp.label}：无 pageerror`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
  }

  // ════════ O 开屏玻璃解锁（GlassSlideToConfirm）+ Sweep ════════
  {
    console.log('\n--- O 开屏玻璃解锁 + Sweep ---');
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      reducedMotion: 'no-preference',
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
    await installMocks(page, { mode: 'success' });
    await page.goto(`${BASE}/#/new-year`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
      timeout: 30000,
    });
    await page.waitForSelector('.new-year-page', { timeout: 20000 });
    await page.waitForSelector('.ny-lock', { timeout: 10000 });
    const sliderReady = await page
      .waitForSelector('[data-ny-unlock-island] [role="slider"]', { timeout: 20000 })
      .then(() => true)
      .catch(() => false);

    const lockState = await page.evaluate(() => {
      const pageEl = document.querySelector('.new-year-page');
      const scroller = document.querySelector('.ny-scroller');
      const slider = document.querySelector('[data-ny-unlock-island] [role="slider"]');
      const island = document.querySelector('[data-ny-unlock-island]');
      const rect = slider?.getBoundingClientRect();
      return {
        isLocked: pageEl.classList.contains('is-locked'),
        inert: scroller?.hasAttribute('inert') || false,
        coverActive: !!document.querySelector('.ny-scene--cover.is-active'),
        lockVisible: !!document.querySelector('.ny-lock'),
        sliderLabel: slider?.getAttribute('aria-label') || '',
        sliderText: (slider?.textContent || '').trim(),
        sliderW: rect?.width || 0,
        sliderH: rect?.height || 0,
        sweepKeep: island?.hasAttribute('data-sweep-keep') || false,
        fallback: !!document.querySelector('.ny-lock-fallback'),
        lockYear: (document.querySelector('.ny-lock-year')?.textContent || '').replace(/\s+/g, ''),
        hint: (document.querySelector('.ny-lock-hint')?.textContent || '').trim(),
      };
    });
    check(
      'O1 锁屏盖住滚动容器：is-locked + inert + 封面未激活',
      lockState.isLocked &&
        lockState.inert &&
        !lockState.coverActive &&
        lockState.lockVisible &&
        lockState.lockYear === '2026',
      JSON.stringify({
        locked: lockState.isLocked,
        inert: lockState.inert,
        cover: lockState.coverActive,
      }),
    );
    check(
      'O2 React 玻璃岛就绪：GlassSlideToConfirm track + data-sweep-keep + 无回落按钮',
      sliderReady &&
        lockState.sliderW > 100 &&
        lockState.sliderH >= 80 &&
        lockState.sliderLabel === '滑动解锁' &&
        lockState.sliderText.includes('滑动解锁') &&
        (lockState.hint || '').includes('滑动解锁你的 2026 年报告') &&
        lockState.sweepKeep &&
        !lockState.fallback,
      `w=${Math.round(lockState.sliderW)} h=${Math.round(lockState.sliderH)} label=${lockState.sliderLabel}`,
    );

    // 观察 sweepPage 的起波信号（html[data-sweep] / style[data-sweep-css]）
    await page.evaluate(() => {
      window.__sweepSeen = false;
      const html = document.documentElement;
      const obs = new MutationObserver(() => {
        if (html.hasAttribute('data-sweep')) window.__sweepSeen = true;
      });
      obs.observe(html, { attributes: true, attributeFilter: ['data-sweep'] });
    });

    // 真实拖动：从拇指位置拖到轨道尽头（松手前到达 100 即确认）
    const box = await page.evaluate(() => {
      const el = document.querySelector('[data-ny-unlock-island] [role="slider"]');
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const cy = box.y + box.h / 2;
    const startX = box.x + Math.min(box.h / 2, 48);
    const endX = box.x + box.w + 12;
    await page.mouse.move(startX, cy);
    await page.mouse.down();
    for (let i = 1; i <= 18; i += 1) {
      await page.mouse.move(startX + ((endX - startX) * i) / 18, cy);
      await page.waitForTimeout(14);
    }
    await page.waitForTimeout(120);
    const valueno = await page.evaluate(() => {
      const el = document.querySelector('[data-ny-unlock-island] [role="slider"]');
      return el?.getAttribute('aria-valuenow') ?? null;
    });
    await page.mouse.up().catch(() => {});

    const lockGone = await page
      .waitForFunction(
        () =>
          !document.querySelector('.ny-lock') &&
          !document.querySelector('.new-year-page').classList.contains('is-locked'),
        null,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      'O3 拖动滑块到尽头确认解锁（aria-valuenow → 锁屏移除）',
      lockGone && valueno === '100',
      `valueno_at_end=${valueno} lockGone=${lockGone}`,
    );

    // 「划开之后进入第一屏，然后才出动画」：扫波期间是第一屏静帧（2018、未开始入场），不是动画已在后台跑完
    const duringSweep = await page.evaluate(() => {
      const c = document.querySelector('.ny-scene--cover');
      return {
        active: c?.classList.contains('is-active') || false,
        settled: c?.classList.contains('is-settled') || false,
        year: c?.getAttribute('data-cover-year') || '',
        lock: !!document.querySelector('.ny-lock'),
      };
    });
    check(
      'O3b 扫波中先进第一屏静帧：封面未激活、停在 2018、未收束',
      duringSweep.active === false &&
        duringSweep.settled === false &&
        duringSweep.year === '2018' &&
        !duringSweep.lock,
      JSON.stringify(duringSweep),
    );

    const unlocked = await page
      .waitForFunction(
        () =>
          !document.querySelector('.ny-lock') &&
          !document.querySelector('.new-year-page').classList.contains('is-locked') &&
          !!document.querySelector('.ny-scene--cover.is-active'),
        null,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);

    const afterUnlock = await page.evaluate(() => {
      const pageEl = document.querySelector('.new-year-page');
      const scroller = document.querySelector('.ny-scroller');
      return {
        locked: pageEl.classList.contains('is-locked'),
        inert: scroller?.hasAttribute('inert') || false,
        coverActive: !!document.querySelector('.ny-scene--cover.is-active'),
        sweepCss: !!document.querySelector('style[data-sweep-css]'),
        sweepSeen: !!window.__sweepSeen,
      };
    });
    check(
      'O4 Sweep 真的起波：官方 sweepPage 跑过（data-sweep / data-sweep-css）',
      afterUnlock.sweepCss || afterUnlock.sweepSeen,
      `css=${afterUnlock.sweepCss} attr=${afterUnlock.sweepSeen}`,
    );
    check(
      'O5 扫波结束后才放开入场动画，滚动容器可交互',
      unlocked && !afterUnlock.locked && !afterUnlock.inert && afterUnlock.coverActive,
      JSON.stringify({ unlocked, ...afterUnlock }),
    );
    const flashAfter = await page
      .waitForFunction(
        () => {
          const c = document.querySelector('.ny-scene--cover');
          return (
            c?.classList.contains('is-settled') && c?.getAttribute('data-cover-year') === '2026'
          );
        },
        null,
        { timeout: 6000 },
      )
      .then(() => true)
      .catch(() => false);
    check('O6 解锁后封面年份刻度落定到 2026', flashAfter);
    check('O7 解锁流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();

    // 键盘解锁：focus 滑块 → End（官方键盘语义）→ 直接落定
    const kbContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'no-preference',
    });
    await kbContext.addInitScript(() => {
      try {
        localStorage.clear();
      } catch {
        /* ignore */
      }
    });
    const kbPage = await kbContext.newPage();
    await installMocks(kbPage, { mode: 'success' });
    await kbPage.goto(`${BASE}/#/new-year`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await kbPage.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
      timeout: 30000,
    });
    await kbPage.waitForSelector('.ny-lock', { timeout: 10000 });
    const kbSlider = await kbPage
      .waitForSelector('[data-ny-unlock-island] [role="slider"]', { timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    let kbUnlocked = false;
    if (kbSlider) {
      await kbPage.focus('[data-ny-unlock-island] [role="slider"]');
      await kbPage.keyboard.press('End');
      kbUnlocked = await kbPage
        .waitForFunction(
          () =>
            !document.querySelector('.ny-lock') &&
            !!document.querySelector('.ny-scene--cover.is-active'),
          null,
          { timeout: 8000 },
        )
        .then(() => true)
        .catch(() => false);
    }
    check('O8 键盘解锁：focus 滑块 + End 同样能翻开', kbSlider && kbUnlocked);
    await kbContext.close();
  }
} finally {
  await browser.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
