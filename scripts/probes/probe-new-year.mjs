#!/usr/bin/env node
/**
 * 探针：新年页 `/new-year`（「2026 年度特刊」九幕 · 杂志特刊 · 玻璃解锁开屏）
 *
 * 覆盖：
 *  A 壳与结构（390×844 reduce）：9 幕顺序（cover,contents,posts,likes,me,changes,calendar,words,settlement）、
 *    封面激活、reduce 跳过锁屏、返回钮可见、页码 01/09、进度轨 9 点、固定白底、无横向溢出、
 *    封面主视觉（2026 年度特刊 + 博物馆原图 + 2018—2026 刻度 + cover lines）、年刊细节（刊头/裁切角/进度线/幕号水印/纸纹）
 *  B 键盘翻幕：ArrowDown 进入目录幕、ArrowUp 回封面（reduce 直接落定）
 *  C 滚轮短锁：一次滚轮只翻一屏；锁窗内第二次被忽略；窗后恢复
 *  T 目录（独立第 2 幕）：8 条内容 P.03–P.10 + 彩色圆点 + 封面缩略图；点「变化」直跳第 6 幕
 *  D 回顾·发帖：mock 数据渲染 3 篇 / 12 根月份柱（高度随数量）/ 精选三帖（赞数并列取更新）/
 *    月份柱 hover 气泡「3 月 · 2 篇」+ 柱上抬
 *  E 回顾·点赞：12 次赞 / 1px 刻度阵 12 根 / 最受喜欢的一帖墨黑反白引用卡
 *  F 回顾·变化：8 条里程碑 + 首尾文案（单色，无彩色块）+ 2018—2026 年份横轴 + 幕号 05 + 进度线 5/8
 *  G 回顾·我自己（游客）：锁定回放机 + 去登录（不渲染选项与档案格）
 *  H 选一个词：勇敢(实心) / 松弛(反色块) / 发生(空心描边)，三选一单选 + sessionStorage
 *  I/J 结算页：关键词 + 小猫称号 + 新年抽奖三张牌 + 站点落款 + 出口；「再看一遍」回封面并归零；「回到首页」离开路由
 *  LOT 结算页抽奖（登录态）：称号携带 + 棉球小猫动图 + 点牌 RPC p_card_index + 三张全翻开高亮中奖牌 + 已有记录还原（Max 自动到账）
 *  K 失败态：mock posts 403 → 可见错误态（不渲染 0 值数字），点重试重新发起请求；点赞幕同一处置
 *  L 个人回顾（登录态，reduce）：注入 pinia 登录态 → 棉球小猫「年度回放机」四轮对话
 *    （打招呼 + 频率反应 / 三问必看完 / 档案格 / 乱序提问 / 自动颁发称号 / 复制 / 翻下一章 / 再聊一次）
 *    + L2 1440 档：窗框做大吃满版心 + 手写体 + 棉球小猫动图
 *  Q 思考等待 + 打字机（非 reduce）：打招呼逐字、开场逐字、点击后 thinking + 猫片思考态、答案逐字到终态
 *  M 动效（1440×900 非 reduce，?glass=0 走锁屏文字按钮进入）：锁屏→封面、2018→2026 年份刻度采样、
 *    收束后横线/新年快乐、发帖数字滚动 + 月份柱生长、点赞刻度生长、变化幕横轴、选词遮罩/横擦、
 *    结算页标题遮罩 + 打字机；1440 无横向溢出
 *  N 程序化跨幕跳页：从封面点进度轨直跳「变化」→ 落点正确且滚动途中不点亮中间幕；
 *    1.2s 慢速缓动 + 过渡锁（连续快按/连续滚轮爆发只翻一屏）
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

const MOCK_CHECKINS = [
  { signed_at: '2026-01-04T10:00:00+08:00' },
  { signed_at: '2026-01-11T10:00:00+08:00' },
  { signed_at: '2026-01-18T10:00:00+08:00' },
  { signed_at: '2026-03-01T10:00:00+08:00' },
];

const MOCK_ACTIVITIES = [
  {
    id: 'probe-a1',
    title: '八周年·沉默乐章剧本杀',
    date: '2026-07-21',
    image: '@/assets/images/2025-7years.webp',
    description: '',
  },
  {
    id: 'probe-a2',
    title: '冬眠生存第四季',
    date: '2026/2/3',
    image: '@/assets/images/26lfhome.webp',
    description: '',
  },
  { id: 'probe-a3', title: '2025 旧活动', date: '2025/12/12', image: null, description: '' },
];

const MOCK_POSTS = [
  {
    id: 'probe-p1',
    content: '第一条帖子',
    // 23:15：作「一天里时刻最晚的一篇」→ 探针同时覆盖「夜深了」分支
    created_at: '2026-03-01T23:15:00+08:00',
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
async function installMocks(page, { mode = 'success', lotteryPrize = 'luckin_coffee' } = {}) {
  const calls = { posts: 0, lotteryDraws: 0 };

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
  await page.route('**/rest/v1/forum_weekly_checkins*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, MOCK_CHECKINS, {
      headers: { 'Content-Range': `0-${MOCK_CHECKINS.length - 1}/${MOCK_CHECKINS.length}` },
    });
  });
  await page.route('**/rest/v1/activities*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, MOCK_ACTIVITIES, {
      headers: {
        'Content-Range': `0-${MOCK_ACTIVITIES.length - 1}/${MOCK_ACTIVITIES.length}`,
      },
    });
  });
  await page.route('**/rest/v1/new_year_lottery_draws*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, []);
  });
  await page.route('**/rest/v1/rpc/draw_new_year_lottery*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    let body = {};
    try {
      body = route.request().postDataJSON() || {};
    } catch {
      body = {};
    }
    const cardIndex = Math.min(2, Math.max(0, Number(body?.p_card_index) || 0));
    calls.lotteryDraws += 1;
    const isMax = lotteryPrize === 'max_subscription';
    return fulfillJson(route, {
      ok: true,
      already_drawn: false,
      draw: {
        id: isMax ? 'probe-draw-max-new' : 'probe-draw-1',
        prize_code: lotteryPrize,
        prize_name: isMax ? 'Max 订阅（1 个月）' : '瑞幸咖啡券',
        card_index: cardIndex,
        fulfillment_status: isMax ? 'fulfilled' : 'pending',
        granted_expires_at: isMax ? '2027-01-22T10:00:00+08:00' : null,
        created_at: '2026-12-22T10:00:00+08:00',
      },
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
  lotteryPrize = 'luckin_coffee',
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

  const calls = await installMocks(page, { mode, lotteryPrize });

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
  // 慢速缓动期间 goTo 会忽略新输入（防快滑连翻两页）：先等上一段过渡收束再点进度轨
  await page
    .waitForFunction(
      () => !document.querySelector('.ny-scroller')?.classList.contains('is-ny-tween'),
      null,
      { timeout: 6000 },
    )
    .catch(() => {});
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

const SCENE_ORDER = 'cover,contents,posts,likes,me,changes,calendar,words,settlement';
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
      'A1 九幕顺序正确（目录独立，含 07 年度日历）',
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
      'T1 目录：7 条内容（P.03–P.09，含 07 年度日历）+ 彩色圆点 + 封面缩略图 + 幕号 02',
      tocState.eyebrow.includes('02 · 目录 / CONTENTS') &&
        tocState.title === '本期目录' &&
        tocState.index === '02' &&
        tocState.thumb &&
        tocState.rows.length === 7 &&
        tocState.rows.map((r) => r.target).join(',') ===
          'posts,likes,me,changes,calendar,words,settlement' &&
        tocState.rows.map((r) => r.page).join(',') === 'P.03,P.04,P.05,P.06,P.07,P.08,P.09' &&
        tocState.rows.map((r) => r.title).join(',') ===
          '发帖,点赞,我自己,变化,年度日历,选一个词,结算' &&
        tocState.rows.map((r) => r.dot).join('|') ===
          'rgb(0, 113, 227)|rgb(255, 90, 79)|rgb(52, 199, 89)|rgb(255, 138, 61)|rgb(13, 13, 13)|rgb(0, 113, 227)|rgb(13, 13, 13)',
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
        locked: !!root?.querySelector('[data-ny-interview="locked"]'),
        brand: (root?.querySelector('.ny-tv-brand')?.textContent || '').trim(),
        line: (root?.querySelector('.ny-tv-lock-line')?.textContent || '').replace(/\s+/g, ''),
        buttons: [...(root?.querySelectorAll('.ny-tv-lock .ny-tv-solid') || [])].map((el) =>
          el.textContent.trim(),
        ),
        options: root?.querySelectorAll('[data-ny-option]').length || 0,
        ready: root?.querySelectorAll('[data-ny-interview="ready"]').length || 0,
        slots: root?.querySelectorAll('.ny-tv-slot').length || 0,
      };
    });
    check(
      'G1 游客态锁定回放机：不渲染对话选项 / 档案格 / 数据',
      meGuest.locked && meGuest.options === 0 && meGuest.ready === 0 && meGuest.slots === 0,
      `locked=${meGuest.locked} ready=${meGuest.ready} options=${meGuest.options}`,
    );
    check(
      'G2 棉球小猫口吻锁定文案 + 去登录按钮',
      meGuest.brand.includes('年度回放机') &&
        meGuest.buttons.includes('去登录') &&
        meGuest.line.includes('这份访谈要本人拆封') &&
        meGuest.line.includes('登录后，我翻给你看'),
      `${meGuest.brand} / ${meGuest.buttons.join(',')} / ${meGuest.line}`,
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
    check('H8 再选回「勇敢」（结算页将回显）', wordBack === '勇敢', wordBack);

    console.log('\n--- J 结算页与出口 ---');
    await jumpTo(page, 'settlement');
    await page.waitForTimeout(200);
    const finaleState = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--settlement');
      const page = document.querySelector('.new-year-page');
      const cards = [...root.querySelectorAll('.ny-settle-deck .ny-wish')];
      return {
        title: (root.querySelector('.ny-settle-title')?.textContent || '').replace(/\s+/g, ''),
        year: root.querySelector('.ny-settle-year')?.textContent.trim(),
        line: root.querySelector('.ny-settle-blessing')?.textContent.trim(),
        next: (root.querySelector('.ny-settle-next')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        index: root.querySelector('.ny-index')?.textContent.trim(),
        sign: (root.querySelector('.ny-settle-sign')?.textContent || '').trim(),
        buttons: [...root.querySelectorAll('.ny-settle-actions .ny-btn')].map((el) =>
          el.textContent.trim(),
        ),
        word: (root.querySelector('[data-ny-settle-word]')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        award: (root.querySelector('.ny-settle-award-title')?.textContent || '').trim(),
        catSrc: root.querySelector('.ny-settle-cat')?.getAttribute('src') || '',
        catLoaded: (() => {
          const img = root.querySelector('.ny-settle-cat');
          return !!img && img.complete && img.naturalWidth > 0;
        })(),
        cards: cards.length,
        revealedCards: cards.filter((el) => el.classList.contains('is-open')).length,
        wonCards: cards.filter((el) => el.classList.contains('is-won')).length,
        loginBtn: !!root.querySelector('.ny-lot-login'),
        result: (root.querySelector('.ny-lot-result')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        darkScene: page.classList.contains('is-dark-scene'),
        sceneBg: getComputedStyle(root).backgroundColor,
        sceneColor: getComputedStyle(root).color,
        backColor: getComputedStyle(document.querySelector('.ny-back')).color,
        suns: root.querySelectorAll('.ny-sun').length,
        stamps: root.querySelectorAll('.ny-stamp').length,
      };
    });
    check(
      'J1 结算页标题 / 年份 / 副句齐全（reduce 下打字机直接给全文）',
      finaleState.title === '新年快乐' &&
        finaleState.year.includes('2027') &&
        finaleState.line.includes('带着「勇敢」') &&
        finaleState.line.includes('但不能被打败'),
      `${finaleState.title} ${finaleState.year} line=${finaleState.line.slice(0, 16)}`,
    );
    check(
      'J2 结算页恢复白纸杂志版式（黑字白底，无暗色残留）+ 幕号 09',
      !finaleState.darkScene &&
        finaleState.sceneBg === 'rgb(244, 240, 231)' &&
        finaleState.sceneColor === 'rgb(13, 13, 13)' &&
        finaleState.backColor === 'rgb(13, 13, 13)' &&
        finaleState.suns === 0 &&
        finaleState.stamps === 0 &&
        finaleState.index === '09',
      `bg=${finaleState.sceneBg} color=${finaleState.sceneColor} back=${finaleState.backColor} index=${finaleState.index}`,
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
    check(
      'J3b 结算页回显所选关键词并写进祝福',
      finaleState.word.includes('勇敢') && finaleState.line.includes('带着「勇敢」'),
      `${finaleState.word} / ${finaleState.line.slice(0, 34)}`,
    );
    check(
      'J3d 游客结算页：称号待揭晓 + 三张地标卡未翻开 + 登录后抽奖入口 + 棉球小猫就位',
      finaleState.award === '称号待揭晓' &&
        finaleState.catLoaded &&
        finaleState.catSrc.includes('/sticker-packs/mianqiu/v1/cat-') &&
        finaleState.cards === 3 &&
        finaleState.revealedCards === 0 &&
        finaleState.wonCards === 0 &&
        finaleState.loginBtn &&
        finaleState.result.includes('登录后翻开属于你的新年礼物'),
      JSON.stringify({
        award: finaleState.award,
        cat: finaleState.catLoaded,
        cards: finaleState.cards,
        revealed: finaleState.revealedCards,
        login: finaleState.loginBtn,
        result: finaleState.result,
      }),
    );
    await page.locator('.ny-settle-actions .ny-btn--line').last().click();
    const copied = await page
      .waitForFunction(
        () => {
          const btns = document.querySelectorAll('.ny-settle-actions .ny-btn--line');
          const last = btns[btns.length - 1];
          return (last?.textContent || '').includes('已复制');
        },
        null,
        { timeout: 2000 },
      )
      .then(() => true)
      .catch(() => false);
    check('J3c 复制祝福：点击后按钮变为「已复制」', copied);

    await page.click('.ny-settle-actions .ny-btn--solid');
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
      'J4 再看一遍：回到封面、滚动归零且无暗色残留',
      afterReplay.top === 0 && afterReplay.counter.startsWith('01/09') && !afterReplay.darkScene,
      `top=${afterReplay.top} counter=${afterReplay.counter} dark=${afterReplay.darkScene}`,
    );

    await jumpTo(page, 'settlement');
    await page.locator('.ny-settle-actions button').filter({ hasText: '回到首页' }).click();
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

  // ════════ LOT 结算页 · 抽奖（登录态，真实发奖接口 mock） ════════
  {
    const { context, page, errors, calls } = await openScene();
    console.log('\n--- LOT 结算页抽奖（登录态） ---');
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'words');
    await page.click('.ny-word-row--solid .ny-word-btn');
    await jumpTo(page, 'settlement');
    await page
      .waitForFunction(
        () => {
          const cards = [...document.querySelectorAll('.ny-settle-deck .ny-wish-card')];
          return cards.length === 3 && cards.every((btn) => !btn.disabled);
        },
        null,
        { timeout: 8000 },
      )
      .catch(() => {});
    const awardReady = await page
      .waitForFunction(
        () => {
          const title = document.querySelector('.ny-settle-award-title')?.textContent || '';
          const img = document.querySelector('.ny-settle-cat');
          return title.includes('社区夜猫子') && !!img && img.complete && img.naturalWidth > 0;
        },
        null,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);
    const pre = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--settlement');
      return {
        award: (root.querySelector('.ny-settle-award-title')?.textContent || '').trim(),
        reason: (root.querySelector('.ny-settle-award-reason')?.textContent || '').trim(),
        catSrc: root.querySelector('.ny-settle-cat')?.getAttribute('src') || '',
        word: (root.querySelector('[data-ny-settle-word]')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        cards: [...root.querySelectorAll('.ny-settle-deck .ny-wish')].map((el) => ({
          revealed: el.classList.contains('is-open'),
          disabled: el.querySelector('.ny-wish-card')?.disabled === true,
          prize: el.getAttribute('data-lot-prize') || '',
        })),
        result: (root.querySelector('.ny-lot-result')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
      };
    });
    check(
      'LOT1 称号带到结算页：棉球小猫同款动图 + 称号与依据 + 所选词',
      awardReady &&
        pre.award === '社区夜猫子' &&
        pre.reason.includes('凌晨 0–5 点写过 1 篇——夜越深，你越精神。') &&
        pre.catSrc.includes('/sticker-packs/mianqiu/v1/cat-48') &&
        pre.word.includes('勇敢'),
      JSON.stringify({ award: pre.award, reason: pre.reason, cat: pre.catSrc, word: pre.word }),
    );
    check(
      'LOT2 抽奖前：三张地标式礼物卡未翻开可点 + 提示选一张',
      pre.cards.length === 3 &&
        pre.cards.every((c) => !c.revealed && !c.disabled && !c.prize) &&
        pre.result.includes('选一张地标明信片翻开抽奖'),
      JSON.stringify(pre.cards),
    );
    const rpcReq = page.waitForRequest('**/rest/v1/rpc/draw_new_year_lottery*');
    await page.click('.ny-wish[data-lot-card="1"] .ny-wish-card');
    const req = await rpcReq;
    let rpcBody = {};
    try {
      rpcBody = req.postDataJSON() || {};
    } catch {
      rpcBody = {};
    }
    const drawn = await page
      .waitForFunction(
        () =>
          document.querySelectorAll('.ny-wish.is-open').length === 3 &&
          document.querySelectorAll('.ny-wish.is-won').length === 1,
        null,
        { timeout: 4000 },
      )
      .then(() => true)
      .catch(() => false);
    const after = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--settlement');
      return {
        cards: [...root.querySelectorAll('.ny-settle-deck .ny-wish')].map((el) => ({
          revealed: el.classList.contains('is-open'),
          won: el.classList.contains('is-won'),
          prize: el.getAttribute('data-lot-prize') || '',
          text: (el.querySelector('.ny-wish-back')?.textContent || '').replace(/\s+/g, ' ').trim(),
          disabled: el.querySelector('.ny-wish-card')?.disabled === true,
        })),
        result: (root.querySelector('.ny-lot-result')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
      };
    });
    check(
      'LOT3 点牌抽奖：RPC 收到牌位 p_card_index=1，只请求一次',
      Number(rpcBody?.p_card_index) === 1 && calls.lotteryDraws === 1,
      JSON.stringify(rpcBody),
    );
    check(
      'LOT4 抽完三张地标卡全部翻开：奖品全展示 + 高亮抽中的瑞幸咖啡券',
      drawn &&
        after.cards.every((c) => c.revealed && c.disabled) &&
        after.cards.filter((c) => c.won).length === 1 &&
        after.cards[1].won &&
        after.cards[1].prize === 'luckin_coffee' &&
        after.cards.map((c) => c.prize).join(',') ===
          'max_subscription,luckin_coffee,mystery_gift' &&
        after.cards[0].text.includes('MAX 订阅') &&
        after.cards[0].text.includes('1 个月') &&
        after.cards[1].text.includes('瑞幸咖啡券') &&
        after.cards[2].text.includes('神秘礼物') &&
        after.cards[2].text.includes('新年公布') &&
        after.result.includes('你抽中了「瑞幸咖啡券」') &&
        after.result.includes('管理员会联系发放'),
      JSON.stringify({ cards: after.cards, result: after.result }),
    );

    // 抽完奖自动弹「保存结算明信片」：16:9 PNG 预览（2400×1350 = 1200×675 @2x）
    const postcardReady = await page
      .waitForFunction(
        () => {
          const img = document.querySelector('.ny-pc-preview img');
          return (
            !!document.querySelector('.ny-pc-modal') &&
            !!img &&
            img.complete &&
            img.naturalWidth > 0
          );
        },
        null,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    const postcardState = await page.evaluate(() => {
      const modal = document.querySelector('.ny-pc-modal');
      const img = modal?.querySelector('.ny-pc-preview img');
      return {
        src: (img?.getAttribute('src') || '').slice(0, 22),
        w: img?.naturalWidth || 0,
        h: img?.naturalHeight || 0,
        buttons: [...(modal?.querySelectorAll('.ny-pc-btn') || [])].map((el) =>
          (el.textContent || '').trim(),
        ),
        word: (document.querySelector('.ny-pc-word')?.textContent || '').trim(),
        acts: [...document.querySelectorAll('.ny-pc-act')].map((el) =>
          (el.textContent || '').replace(/\s+/g, ' ').trim(),
        ),
        personal: (document.querySelector('.ny-pc-personal-v')?.textContent || '').trim(),
        made: (document.querySelector('.ny-pc-made')?.textContent || '').trim(),
        stats: [...document.querySelectorAll('.ny-pc-stat')].map((el) =>
          (el.textContent || '').replace(/\s+/g, ' ').trim(),
        ),
        hasSaveEntry: [...document.querySelectorAll('.ny-settle-actions .ny-btn')].some((el) =>
          (el.textContent || '').includes('保存结算'),
        ),
      };
    });
    check(
      'LOT4b 抽完奖自动弹明信片：16:9 预览 2400×1350 PNG + 关键词/小猫称号/2026 活动 + 专属定制与保存入口（不展示礼物内容）',
      postcardReady &&
        postcardState.src.startsWith('data:image/png') &&
        postcardState.w === 2400 &&
        postcardState.h === 1350 &&
        postcardState.word === '勇敢' &&
        postcardState.personal === 'For @探针' &&
        postcardState.made.includes('@探针') &&
        postcardState.acts.length === 2 &&
        postcardState.acts[0].includes('八周年') &&
        postcardState.stats.length >= 3 &&
        postcardState.hasSaveEntry &&
        postcardState.buttons.join(',') === '保存图片,关闭',
      JSON.stringify(postcardState),
    );
    // 背景随机取自活动照片 + 可点击缩略图更换（换完重新出图）
    const bgBefore = await page.evaluate(() => ({
      count: document.querySelectorAll('.ny-pc-bgpick-item').length,
      active: [...document.querySelectorAll('.ny-pc-bgpick-item')].findIndex((el) =>
        el.classList.contains('is-active'),
      ),
      src: document.querySelector('.ny-pc-bg')?.getAttribute('src') || '',
      label: (document.querySelector('.ny-pc-bgpick-label')?.textContent || '')
        .replace(/\s+/g, ' ')
        .trim(),
    }));
    const pickIdx = bgBefore.active === 0 ? 1 : 0;
    if (bgBefore.count > 1) await page.locator('.ny-pc-bgpick-item').nth(pickIdx).click();
    const bgSwitched =
      bgBefore.count > 1
        ? await page
            .waitForFunction(
              (args) => {
                const img = document.querySelector('.ny-pc-preview img');
                const items = [...document.querySelectorAll('.ny-pc-bgpick-item')];
                const bg = document.querySelector('.ny-pc-bg');
                return (
                  !!img &&
                  img.complete &&
                  img.naturalWidth > 0 &&
                  !!bg &&
                  bg.getAttribute('src') !== args.prevSrc &&
                  !!items[args.idx] &&
                  items[args.idx].classList.contains('is-active')
                );
              },
              { prevSrc: bgBefore.src, idx: pickIdx },
              { timeout: 15000 },
            )
            .then(() => true)
            .catch(() => false)
        : false;
    const bgAfter = await page.evaluate(() => ({
      src: document.querySelector('.ny-pc-bg')?.getAttribute('src') || '',
      w: document.querySelector('.ny-pc-preview img')?.naturalWidth || 0,
      active: [...document.querySelectorAll('.ny-pc-bgpick-item')].findIndex((el) =>
        el.classList.contains('is-active'),
      ),
    }));
    check(
      'LOT4b2 明信片背景随机取自活动封面且可点缩略图更换（换背景后重新出图 2400 宽）',
      bgBefore.count === 2 &&
        bgBefore.active >= 0 &&
        bgBefore.label.includes('背景来自活动') &&
        (bgBefore.label.includes('八周年') || bgBefore.label.includes('冬眠')) &&
        bgSwitched &&
        bgAfter.src !== bgBefore.src &&
        bgAfter.w === 2400 &&
        bgAfter.active === pickIdx,
      JSON.stringify({ before: bgBefore, after: bgAfter, pickIdx, bgSwitched }),
    );

    // 点「保存图片」= 用户确认：关键词 + 背景选择 upsert 到 new_year_postcard_choices
    const choicePosts = [];
    const onChoiceReq = (req) => {
      if (req.method() === 'POST' && req.url().includes('/rest/v1/new_year_postcard_choices')) {
        try {
          choicePosts.push(JSON.parse(req.postData() || '{}'));
        } catch {
          /* 非 JSON 载荷不计 */
        }
      }
    };
    page.on('request', onChoiceReq);
    await page.locator('.ny-pc-btn--solid').first().click();
    await page.waitForTimeout(1500);
    page.off('request', onChoiceReq);
    check(
      'LOT4b3 点「保存图片」把用户选择落库：word=关键词 + bg_key 指向活动封面',
      choicePosts.length === 1 &&
        choicePosts[0].word === '勇敢' &&
        /^activity:probe-a\d$/.test(String(choicePosts[0].bg_key || '')) &&
        !!choicePosts[0].bg_title &&
        !!choicePosts[0].user_id,
      JSON.stringify(choicePosts),
    );

    await page.click('.ny-pc-close').catch(() => {});
    const postcardClosed = await page
      .waitForFunction(() => !document.querySelector('.ny-pc-modal'), null, { timeout: 2000 })
      .then(() => true)
      .catch(() => false);
    await page
      .locator('.ny-settle-actions .ny-btn')
      .filter({ hasText: '保存结算' })
      .click()
      .catch(() => {});
    const postcardReopen = await page
      .waitForFunction(
        () => {
          const img = document.querySelector('.ny-pc-preview img');
          return !!document.querySelector('.ny-pc-modal') && !!img && img.complete;
        },
        null,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      'LOT4c 关闭弹窗后可从结算页「保存结算」重开并重新出图',
      postcardClosed && postcardReopen,
      `closed=${postcardClosed} reopen=${postcardReopen}`,
    );
    await page.click('.ny-pc-close').catch(() => {});

    const luckinNoCelebration = await page.evaluate(
      () =>
        document.querySelectorAll('[data-testid="tier-upgrade-modal"]').length === 0 &&
        document.documentElement.dataset.tierUpgradeOpen === undefined,
    );
    check('LOT5b 抽中瑞幸咖啡券不弹 Max 升级礼', luckinNoCelebration, '');
    check('LOT5 抽奖流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ LOT2 已有中奖记录（刷新/重进）：Max 自动到账文案 + 牌位还原 ════════
  {
    const { context, page, errors, calls } = await openScene();
    console.log('\n--- LOT2 已有抽奖记录（Max 自动到账） ---');
    await page.route('**/rest/v1/new_year_lottery_draws*', (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
      }
      return fulfillJson(route, [
        {
          id: 'probe-draw-max',
          prize_code: 'max_subscription',
          prize_name: 'Max 订阅（1 个月）',
          card_index: 2,
          fulfillment_status: 'fulfilled',
          granted_expires_at: '2027-01-22T10:00:00+08:00',
          created_at: '2026-12-22T10:00:00+08:00',
          updated_at: '2026-12-22T10:00:00+08:00',
        },
      ]);
    });
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'settlement');
    const restored = await page
      .waitForFunction(
        () =>
          document.querySelectorAll('.ny-wish.is-open').length === 3 &&
          document.querySelectorAll('.ny-wish.is-won').length === 1,
        null,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);
    const restoredState = await page.evaluate(() => ({
      won: [...document.querySelectorAll('.ny-settle-deck .ny-wish')].map((el) => ({
        won: el.classList.contains('is-won'),
        prize: el.getAttribute('data-lot-prize') || '',
      })),
      result: (document.querySelector('.ny-lot-result')?.textContent || '')
        .replace(/\s+/g, ' ')
        .trim(),
    }));
    check(
      'LOT6 已有记录直接三张翻开并高亮原中奖牌（不再请求抽奖）',
      restored &&
        restoredState.won[2].won &&
        restoredState.won[2].prize === 'max_subscription' &&
        restoredState.won.filter((x) => x.won).length === 1 &&
        calls.lotteryDraws === 0,
      JSON.stringify(restoredState.won),
    );
    check(
      'LOT7 Max 自动到账文案含上海时间到期',
      restoredState.result.includes('你抽中了「Max 订阅（1 个月）」') &&
        restoredState.result.includes('已自动到账') &&
        restoredState.result.includes('2027-01-22 10:00'),
      restoredState.result,
    );
    await page.waitForTimeout(1100);
    const restoreCelebration = await page.evaluate(
      () =>
        document.querySelectorAll('[data-testid="tier-upgrade-modal"]').length === 0 &&
        document.documentElement.dataset.tierUpgradeOpen !== 'true',
    );
    check('LOT8a 历史抽中 Max 重进还原不弹升级礼', restoreCelebration, '');
    check('LOT8 已有记录流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ LOT9 本次新抽中 Max：升级礼弹窗（非 reduce 动画态）→ 点「收下」后再开明信片 ════════
  {
    const { context, page, errors } = await openScene({
      reduced: false,
      glassOff: true,
      autoUnlock: true,
      lotteryPrize: 'max_subscription',
    });
    console.log('\n--- LOT9 新抽中 Max 触发档位升级礼 ---');
    // 覆盖通用 mock：profiles 返回服务端真实行（个签与 pinia 缓存不同），验证资料卡读真库
    await page.route('**/rest/v1/profiles*', (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
      }
      const row = {
        id: 'probe-user',
        username: '探针',
        bio: '服务端真实个签',
        avatar_url: '',
        avatar_frame_url: '/avatars/frames/orange-cat-frame.png',
        profile_background_url: '/src/assets/images/2025-7years.webp',
        join_date: '2025-01-01',
        points: 100,
        role: 'user',
      };
      const accept = route.request().headers()['accept'] || '';
      return fulfillJson(route, accept.includes('application/vnd.pgrst.object') ? row : [row]);
    });
    await page.route('**/rest/v1/user_follows*', (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
      }
      const isFollowers = route.request().url().includes('following_id=eq.');
      return fulfillJson(route, [], {
        headers: { 'Content-Range': isFollowers ? '0-0/34' : '0-0/56' },
      });
    });
    await page.route('**/rest/v1/posts*', (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
      }
      return fulfillJson(route, [], { headers: { 'Content-Range': '0-0/12' } });
    });
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.bio = '夜越深，越精神';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'words');
    await page.click('.ny-word-row--solid .ny-word-btn');
    await jumpTo(page, 'settlement');
    await page
      .waitForFunction(
        () => {
          const cards = [...document.querySelectorAll('.ny-settle-deck .ny-wish-card')];
          return cards.length === 3 && cards.every((btn) => !btn.disabled);
        },
        null,
        { timeout: 8000 },
      )
      .catch(() => {});
    await page.click('.ny-wish[data-lot-card="0"] .ny-wish-card');

    const modalAppeared = await page
      .waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="tier-upgrade-modal"]');
          return !!el && el.getBoundingClientRect().width > 0;
        },
        null,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);

    // 等服务端资料快照回填 + 资料卡 / 水印 / 扫光动画播到接近终态再采样与截图
    await page
      .waitForFunction(
        () => {
          const el = document.querySelector('.tu-card-stats');
          return !!el && (el.textContent || '').includes('粉丝');
        },
        null,
        { timeout: 5000 },
      )
      .catch(() => {});
    await page.waitForTimeout(1200);
    const maxModalState = await page.evaluate(() => {
      const body = document.querySelector('[data-testid="tier-upgrade-modal"]');
      if (!body) return null;
      const dialog = body.closest('.boh-modal__dialog');
      const card = body.querySelector('.tu-card');
      const wm = body.querySelector('.tu-card-watermark');
      const sheen = body.querySelector('.tu-card-sheen');
      return {
        title: (dialog?.querySelector('.boh-modal__title')?.textContent || '').trim(),
        subtitle: (body.querySelector('.tu-modal-subtitle')?.textContent || '').trim(),
        expiry: (body.querySelector('.tu-modal-expiry')?.textContent || '').trim(),
        tier: card?.getAttribute('data-tier') || '',
        wmText: (wm?.textContent || '').trim(),
        wmAnimation: wm ? getComputedStyle(wm).animationName : '',
        sheenAnimation: sheen ? getComputedStyle(sheen).animationName : '',
        badge: (card?.querySelector('.tu-card-badge')?.textContent || '').trim(),
        name: (card?.querySelector('.tu-card-name')?.textContent || '').trim(),
        bio: (card?.querySelector('.tu-card-bio')?.textContent || '').trim(),
        rootFlag: document.documentElement.dataset.tierUpgradeOpen || '',
        postcardOpen: Boolean(document.querySelector('.ny-pc-modal')),
      };
    });
    check(
      'LOT9a 抽中 Max 弹升级礼：标题/到期日 + 资料卡（昵称/简介/Max 徽章）+ MAX 水印与动画在跑 + 明信片未叠弹',
      modalAppeared &&
        !!maxModalState &&
        maxModalState.title === 'Max 已到账' &&
        maxModalState.expiry === '有效期至 2027-01-22' &&
        maxModalState.tier === 'max' &&
        maxModalState.wmText === 'MAX' &&
        maxModalState.wmAnimation.includes('tu-wm-reveal') &&
        maxModalState.sheenAnimation.includes('tu-sheen-pass') &&
        maxModalState.badge === 'Max' &&
        maxModalState.name === '探针' &&
        maxModalState.bio === '服务端真实个签' &&
        maxModalState.rootFlag === 'true' &&
        !maxModalState.postcardOpen,
      JSON.stringify(maxModalState),
    );
    await page.screenshot({ path: '/tmp/boh-tier-upgrade-lottery.png' });

    await page
      .locator('.boh-modal__dialog .boh-modal__foot button')
      .filter({ hasText: '收下' })
      .first()
      .click();
    const afterCloseState = await page
      .waitForFunction(
        () =>
          !document.querySelector('[data-testid="tier-upgrade-modal"]') &&
          document.documentElement.dataset.tierUpgradeOpen === undefined,
        null,
        { timeout: 4000 },
      )
      .then(() => true)
      .catch(() => false);
    const postcardAfter = await page
      .waitForFunction(
        () => {
          const img = document.querySelector('.ny-pc-preview img');
          return !!document.querySelector('.ny-pc-modal') && !!img && img.complete;
        },
        null,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      'LOT9b 点「收下」关闭升级礼后，自动接力打开「保存结算明信片」且根标记清除',
      afterCloseState && postcardAfter,
      `closed=${afterCloseState} postcard=${postcardAfter}`,
    );
    check('LOT9c 新抽 Max 升级礼流无 pageerror', errors.length === 0, errors.join(' | '));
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
    console.log('\n--- L 个人回顾 · 棉球小猫年度回放机（登录态 / reduce） ---');
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'me');

    const waitStage = (pg, stage, timeout = 6000) =>
      pg
        .waitForFunction(
          (s) =>
            document.querySelector('[data-ny-interview="ready"]')?.getAttribute('data-ny-stage') ===
            s,
          stage,
          { timeout },
        )
        .then(() => true)
        .catch(() => false);

    const ask = async (pg, id) => {
      await pg.waitForSelector(`[data-ny-option="${id}"]:not([disabled])`, { timeout: 6000 });
      await pg.click(`[data-ny-option="${id}"]`);
      await pg.waitForFunction(
        (qid) =>
          document.querySelector(`[data-slot="${qid}"]`)?.classList.contains('is-filled') ||
          !!document.querySelector('[data-ny-continue]'),
        id,
        { timeout: 6000 },
      );
    };

    const snap = (pg) =>
      pg.evaluate(() => {
        const root = document.querySelector('.ny-scene--me');
        const itv = root?.querySelector('[data-ny-interview="ready"]');
        const screen = root?.querySelector('.ny-tv-screen');
        const tv = root?.querySelector('.ny-tv');
        const cat = root?.querySelector('[data-ny-cat]');
        const catImg = root?.querySelector('.ny-tv-cat');
        const tvRect = tv?.getBoundingClientRect();
        return {
          brand: (root?.querySelector('.ny-tv-brand')?.textContent || '').trim(),
          name: (root?.querySelector('.ny-tv-name')?.textContent || '').trim(),
          index: (root?.querySelector('.ny-index')?.textContent || '').trim(),
          round: itv?.getAttribute('data-ny-round'),
          stage: itv?.getAttribute('data-ny-stage'),
          typing: itv?.getAttribute('data-ny-typing'),
          greet: (itv?.querySelector('[data-ny-line="greeting"]')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
          react: (itv?.querySelector('[data-ny-line="react"]')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
          opening: (itv?.querySelector('[data-ny-line="opening"]')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
          options: [...(root?.querySelectorAll('[data-ny-option]') || [])].map((el) => ({
            id: el.getAttribute('data-ny-option'),
            text: el.textContent.trim(),
            disabled: el.disabled,
          })),
          asked: [...(root?.querySelectorAll('.ny-tv-asked-tag') || [])].map((el) =>
            el.textContent.trim(),
          ),
          slots: [...(root?.querySelectorAll('.ny-tv-slot') || [])].map((el) => ({
            id: el.getAttribute('data-slot'),
            filled: el.classList.contains('is-filled'),
            text: el.textContent.trim(),
          })),
          answers: [...(root?.querySelectorAll('.ny-tv-log .ny-tv-line') || [])].map((el) =>
            el.textContent.replace(/\s+/g, ' ').trim(),
          ),
          hl: [...(root?.querySelectorAll('.ny-tv-hl') || [])].map((el) => el.textContent.trim()),
          whisper: (root?.querySelector('.ny-tv-whisper')?.textContent || '').trim(),
          screenBg: screen ? getComputedStyle(screen).backgroundColor : '',
          screenColor: screen ? getComputedStyle(screen).color : '',
          cat: !!cat,
          mood: cat?.getAttribute('data-ny-mood') || '',
          catId: cat?.getAttribute('data-ny-cat-id') || '',
          catSrc: catImg?.getAttribute('src') || '',
          tvRadius: tv ? getComputedStyle(tv).borderRadius : '',
          tvBorderTop: tv ? getComputedStyle(tv).borderTopWidth : '',
          tvW: tvRect?.width || 0,
          tvH: tvRect?.height || 0,
          continueText: (root?.querySelector('[data-ny-continue]')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
        };
      });

    const meReady = await page
      .waitForSelector('[data-ny-interview="ready"]', { timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    await waitStage(page, 'idle');
    const s1 = await snap(page);
    check(
      'L1 回放机上线（棉球小猫）：白底像素窗 + 打招呼 + 频率反应 + 第 1 轮三问 + 三个空档案格',
      meReady &&
        s1.index === '05' &&
        s1.brand.includes('年度回放机') &&
        s1.name === '棉球小猫' &&
        s1.round === '0' &&
        s1.stage === 'idle' &&
        s1.options.length === 3 &&
        s1.options.every((o) => o.text.endsWith('？') && !o.disabled) &&
        s1.slots.length === 3 &&
        s1.slots.every((x) => !x.filled && x.text === '?') &&
        s1.greet === '你终于来啦！你的 2026 小本本，我早就翻好啦。' &&
        s1.react.includes('今年你来了 4 周') &&
        s1.react.includes('我一条都没漏') &&
        s1.opening.includes('发了 3 篇') &&
        s1.opening.includes('想先听哪一件') &&
        s1.screenBg === 'rgb(255, 255, 255)' &&
        s1.screenColor === 'rgb(13, 13, 13)' &&
        s1.tvRadius === '0px' &&
        s1.tvBorderTop === '3px' &&
        s1.cat &&
        s1.mood === 'idle' &&
        s1.catSrc.includes('/sticker-packs/mianqiu/v1/cat-') &&
        s1.catSrc.endsWith('.s.webp') &&
        s1.tvW >= 320 &&
        s1.tvH >= 540,
      `${s1.brand} / greet=${s1.greet} / react=${s1.react} / opening=${s1.opening} / cat=${s1.catId}:${s1.mood} tv=${Math.round(s1.tvW)}x${Math.round(s1.tvH)}`,
    );

    await ask(page, 'words');
    const s2 = await snap(page);
    check(
      'L2 先问「今年一共写了多少字」：15 个字 / 均篇 5 个字 / 最长《第一条帖子》 + 绿色高亮 + 档案格 15字 + 已问提示',
      s2.answers.some((t) => t.includes('今年你写了 15 个字，平均每篇 5 个字。')) &&
        s2.answers.some((t) => t.includes('最长的一篇是《第一条帖子》，5 个字——我都数过啦。')) &&
        s2.hl.includes('15 个字') &&
        s2.slots.find((x) => x.id === 'words')?.filled === true &&
        s2.slots.find((x) => x.id === 'words')?.text === '15字' &&
        s2.options.length === 2 &&
        s2.options.every((o) => !o.disabled) &&
        s2.asked.length === 1 &&
        s2.asked[0].includes('今年一共写了多少字') &&
        s2.whisper === '还想听哪一段？我都翻出来啦。',
      `${s2.answers.join(' | ')} / hl=${s2.hl.join(',')} / slots=${JSON.stringify(s2.slots)}`,
    );

    await ask(page, 'month');
    const s3 = await snap(page);
    check(
      'L3 再问「哪个月写得最密」（乱序提问）：3 月最密 / 2 篇 / 2 个月留字 + 档案格短值 3月·2篇 + 剩最后 1 问',
      s3.answers.some((t) =>
        t.includes('翻到 3 月——这个月你写得最勤，发了 2 篇。全年动笔的月份有 2 个。'),
      ) &&
        s3.slots.find((x) => x.id === 'month')?.text === '3月·2篇' &&
        s3.options.length === 1 &&
        s3.options[0].id === 'late' &&
        s3.asked.length === 2,
      `${s3.answers.join(' | ')} / options=${s3.options.map((o) => o.id).join(',')}`,
    );

    await ask(page, 'late');
    const rd = await waitStage(page, 'round-done');
    const s4 = await snap(page);
    check(
      'L4 三问看完才收束：时刻最晚一篇（3 月 1 日 23:15）+ 夜深了 + 凌晨篇数 + 三格填满 + 才出现「下一页 · 喜欢」',
      rd &&
        s4.answers.some((t) =>
          t.includes(
            '最晚的一篇是《第一条帖子》，停在 3 月 1 日晚上 11 点 15 分。夜深啦，方块之家还亮着灯陪你。今年你在凌晨写过 1 篇。',
          ),
        ) &&
        s4.slots.every((x) => x.filled) &&
        s4.slots.find((x) => x.id === 'late')?.text === '03.01' &&
        s4.answers.some((t) => t.includes('写作这一页看完啦——下一页去翻「喜欢」。')) &&
        s4.continueText.includes('下一页 · 喜欢') &&
        s4.options.length === 0 &&
        s4.asked.length === 3,
      `${s4.answers.slice(-1)[0]} / slots=${s4.slots.map((x) => x.text).join(',')} / next=${s4.continueText}`,
    );

    await page.click('[data-ny-continue]');
    await waitStage(page, 'idle');
    const s5 = await snap(page);
    check(
      'L5 进入第 2 轮·喜欢：12 个赞 + 三个新问题 + 档案格清零',
      s5.round === '1' &&
        s5.opening.includes('大家一共送了你 12 个赞') &&
        s5.options.length === 3 &&
        s5.slots.every((x) => !x.filled) &&
        s5.asked.length === 0,
      `${s5.opening} / options=${s5.options.map((o) => o.id).join(',')}`,
    );

    await ask(page, 'given');
    await ask(page, 'top');
    await ask(page, 'avg');
    await waitStage(page, 'round-done');
    const s6 = await snap(page);
    check(
      'L6 喜欢轮乱序问完：累计送出 0 次 + 收到更多对比 / 《第三条帖子》5 个赞 + 日期 / 平均 4 个赞 + 收束进时间轮',
      s6.answers.some((t) => t.includes('你送出去 0 个赞，今年收到了 12 个呢。')) &&
        s6.answers.some((t) =>
          t.includes('最受欢迎的是《第三条帖子》——有 5 个赞呢，3 月 15 日发的。'),
        ) &&
        s6.answers.some((t) => t.includes('平均一篇 4 个赞——12 个赞，都藏在这 3 篇帖子里啦。')) &&
        s6.answers.some((t) => t.includes('喜欢这一页也看完啦——下一页看看「时间」。')) &&
        s6.continueText.includes('下一页 · 时间') &&
        s6.slots.every((x) => x.filled),
      `${s6.answers.join(' | ')} / next=${s6.continueText}`,
    );

    await page.click('[data-ny-continue]');
    await waitStage(page, 'idle');
    const s7 = await snap(page);
    check(
      'L7 进入第 3 轮·时间：陪伴天数来自 joinDate（自 2025.01.01）+ 三个新问题',
      s7.round === '2' &&
        s7.opening.includes('你是从 2025.01.01 来的呀——到今天，我们已经认识 ') &&
        /我们已经认识 \d+ 天啦。/.test(s7.opening) &&
        s7.opening.includes('还有想知道的吗？') &&
        s7.options.length === 3,
      s7.opening,
    );

    await ask(page, 'weeks');
    await ask(page, 'streak');
    await ask(page, 'first');
    await waitStage(page, 'round-done');
    const s8 = await snap(page);
    check(
      'L8 时间轮问完：签到 4 周 / 最长连续 3 周 / 第一次发帖 3 月 1 日 + 去盖年度印章',
      s8.answers.some((t) => t.includes('今年你签到了 4 周——在签到本上，你盖了 4 个爪印。')) &&
        s8.answers.some((t) => t.includes('最长连着来了 3 周——小本本上连着画了 3 颗小星星。')) &&
        s8.answers.some((t) =>
          t.includes(
            '第一篇帖子是《第一条帖子》，发在 3 月 1 日——那天我给它夹上了小书签。从那天起，你一共发了 3 篇。',
          ),
        ) &&
        s8.slots.find((x) => x.id === 'weeks')?.text === '4周' &&
        s8.slots.find((x) => x.id === 'streak')?.text === '3周' &&
        s8.slots.find((x) => x.id === 'first')?.text === '03.01' &&
        s8.continueText.includes('去领称号'),
      `${s8.answers.join(' | ')} / next=${s8.continueText}`,
    );

    await page.click('[data-ny-continue]');
    const finaleReady = await page
      .waitForSelector('[data-ny-copy]', { timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    const finale = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--me');
      const itv = root?.querySelector('[data-ny-interview="ready"]');
      const cat = root?.querySelector('[data-ny-cat]');
      return {
        round: itv?.getAttribute('data-ny-round'),
        stage: itv?.getAttribute('data-ny-stage'),
        lines: [...(root?.querySelectorAll('.ny-tv-log .ny-tv-line') || [])].map((el) =>
          el.textContent.replace(/\s+/g, ' ').trim(),
        ),
        stamp: (root?.querySelector('[data-ny-stamp]')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        actions: [...(root?.querySelectorAll('.ny-tv-finale-actions button') || [])].map((el) =>
          el.textContent.trim(),
        ),
        titleButtons: root?.querySelectorAll('[data-ny-title]').length || 0,
        mood: cat?.getAttribute('data-ny-mood') || '',
        catId: cat?.getAttribute('data-ny-cat-id') || '',
      };
    });
    check(
      'L9 第 4 轮不选择、自动颁发称号：无称号选择按钮 + 称号落左栏 + 依据 + 猫片随称号切换',
      finaleReady &&
        finale.round === '3' &&
        finale.stage === 'finale' &&
        finale.titleButtons === 0 &&
        finale.stamp.includes('社区夜猫子') &&
        finale.stamp.includes('凌晨 0–5 点写过 1 篇——夜越深，你越精神。') &&
        finale.mood === 'award' &&
        finale.catId === '48',
      `stamp=${finale.stamp} / cat=${finale.catId}:${finale.mood} / titleButtons=${finale.titleButtons}`,
    );
    check(
      'L10 签发：开场 + 颁授句（高亮称号）+ 真数据结语 + 三个出口',
      finale.lines.some((t) => t.includes('三页都翻完啦——今年的称号，我早就悄悄写好咯！')) &&
        finale.lines.some((t) =>
          t.includes('「社区夜猫子」，颁给你！凌晨 0–5 点写过 1 篇——夜越深，你越精神。'),
        ) &&
        finale.lines.some(
          (t) =>
            t.includes('探针，你的 2026 就收在这里啦：3 篇帖子、12 个赞、') &&
            t.includes('天陪伴。称号「社区夜猫子」颁给你。2027，接着写——我还在小本本旁边等你。'),
        ) &&
        finale.actions.join(',') === '复制这段访谈,再聊一次,翻下一章',
      `${finale.stamp} / actions=${finale.actions.join(',')} / last=${finale.lines.slice(-1)[0]}`,
    );

    await page.click('[data-ny-copy]');
    const copied = await page
      .waitForFunction(
        () => (document.querySelector('[data-ny-copy]')?.textContent || '').includes('已复制'),
        null,
        { timeout: 2500 },
      )
      .then(() => true)
      .catch(() => false);
    check('L11 复制这段访谈：点击后按钮反馈「已复制」', copied);

    await page.click('[data-ny-next]');
    const movedNext = await page
      .waitForSelector('.ny-scene--changes.is-active', { timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    check('L12 翻下一章：跳到第 6 幕变化', movedNext);

    await jumpTo(page, 'me');
    await page.waitForSelector('[data-ny-interview="ready"]', { timeout: 5000 });
    await page.waitForSelector('[data-ny-copy]', { timeout: 5000 });
    await page.click('[data-ny-restart]');
    await waitStage(page, 'idle');
    const reset = await snap(page);
    check(
      'L13 再聊一次：回到第 1 轮、档案格清空、按钮复位',
      reset.round === '0' &&
        reset.stage === 'idle' &&
        reset.slots.length === 3 &&
        reset.slots.every((x) => !x.filled) &&
        reset.options.length === 3 &&
        reset.asked.length === 0 &&
        !reset.continueText,
      `round=${reset.round} slots=${reset.slots.map((x) => x.text).join(',')}`,
    );
    check('L14 个人回顾流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ L2 1440 档：窗框做大吃满版心 + 手写体 + 棉球小猫动图 ════════
  {
    const { context, page, errors } = await openScene({ width: 1440, height: 900 });
    console.log('\n--- L2 1440 档：窗框尺寸 / 手写体 / 猫片 ---');
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'me');
    await page.waitForSelector('[data-ny-interview="ready"]', { timeout: 6000 });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-ny-interview="ready"]')?.getAttribute('data-ny-stage') ===
        'idle',
      null,
      { timeout: 6000 },
    );
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(300);
    const big = await page.evaluate(() => {
      const root = document.querySelector('.ny-scene--me');
      const tv = root?.querySelector('.ny-tv');
      const line = root?.querySelector('.ny-tv-line');
      const opt = root?.querySelector('.ny-tv-opt');
      const img = root?.querySelector('.ny-tv-cat');
      const face = root?.querySelector('.ny-tv-face');
      const rect = tv?.getBoundingClientRect();
      return {
        w: rect?.width || 0,
        h: rect?.height || 0,
        vh: window.innerHeight,
        font: line ? getComputedStyle(line).fontFamily : '',
        optH: opt?.getBoundingClientRect().height || 0,
        faceW: face?.getBoundingClientRect().width || 0,
        imgOk: !!img && img.complete && img.naturalWidth > 0,
        imgSrc: img?.getAttribute('src') || '',
        loadedFont: document.fonts ? document.fonts.check('16px "BOH Hand NY"') : false,
      };
    });
    check(
      'L15 1440 档窗框做大：宽 ≥1100、高 ≥560（吃满版心）+ 手写体已加载 + 猫片就位',
      big.w >= 1100 &&
        big.h >= 560 &&
        big.h <= big.vh &&
        big.font.includes('BOH Hand NY') &&
        big.loadedFont &&
        big.faceW >= 200 &&
        big.optH >= 48 &&
        big.imgOk &&
        big.imgSrc.includes('/sticker-packs/mianqiu/v1/cat-') &&
        big.imgSrc.endsWith('.webp'),
      `tv=${Math.round(big.w)}x${Math.round(big.h)} vh=${big.vh} face=${big.faceW} optH=${Math.round(big.optH)} font=${big.font.slice(0, 40)} loaded=${big.loadedFont} img=${big.imgOk}`,
    );
    check('L16 1440 档无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ CAL 07 年度日历（全量帖子贴进日历 / Apple 式竖屏 / 点开放大 / 个人打标） ════════
  {
    console.log('\n--- CAL 年度日历 ---');
    // ── 竖屏 390：Apple 日历式单月视图（mock 3 帖：3/1、3/15、4/1） ──
    {
      const { context, page, errors } = await openScene();
      await jumpTo(page, 'calendar');
      await page.waitForSelector('.ny-cal-apple .ny-cal-apple-head', { timeout: 8000 });
      const apple = await page.evaluate(() => {
        const root = document.querySelector('.ny-scene--calendar');
        const grid = root.querySelector('.ny-cal-apple-grid');
        return {
          index: root.querySelector('.ny-index')?.textContent.trim(),
          eyebrow: (root.querySelector('.ny-eyebrow')?.textContent || '').trim(),
          counter: (document.querySelector('.ny-counter')?.textContent || '').replace(/\s+/g, ''),
          wallDisplay: getComputedStyle(root.querySelector('.ny-cal-wall')).display,
          appleDisplay: getComputedStyle(root.querySelector('.ny-cal-apple')).display,
          monthText: (root.querySelector('.ny-cal-apple-month')?.textContent || '').trim(),
          hint: (root.querySelector('.ny-cal-apple-hint')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
          cells: root.querySelectorAll('.ny-cal-apple-cell').length,
          weekdays: root.querySelectorAll('.ny-cal-apple-weekdays span').length,
          overflow: root.scrollWidth - root.clientWidth,
          gridH: Math.round(grid.getBoundingClientRect().height),
        };
      });
      check(
        'CAL1 竖屏：Apple 日历式单月视图（默认 3 月 + 大月名 + 切月钮 + 42 格 + 无溢出）',
        apple.index === '07' &&
          apple.eyebrow.includes('07 · 回顾 / 年度日历') &&
          apple.counter.startsWith('07/09') &&
          apple.wallDisplay === 'none' &&
          apple.appleDisplay === 'flex' &&
          apple.monthText === '2026年3月' &&
          apple.hint.includes('条帖子') &&
          apple.cells === 42 &&
          apple.weekdays === 7 &&
          apple.overflow <= 0 &&
          apple.gridH > 100,
        JSON.stringify(apple),
      );
      // 切到 3 月（mock 里 3 月有两条帖子），看 chip 与放大层
      for (let i = 0; i < 11; i += 1) {
        const cur = await page.evaluate(
          () => document.querySelector('.ny-cal-apple-month')?.textContent || '',
        );
        if (cur.includes('3月')) break;
        const moved = await page.evaluate(() => {
          const prev = document.querySelector('[data-cal-prev]');
          const next = document.querySelector('[data-cal-next]');
          if (prev && !prev.disabled) {
            prev.click();
            return true;
          }
          if (next && !next.disabled) {
            next.click();
            return true;
          }
          return false;
        });
        if (!moved) break;
        await page.waitForTimeout(60);
      }
      const mar = await page.evaluate(() => {
        const root = document.querySelector('.ny-scene--calendar');
        return {
          monthText: (root.querySelector('.ny-cal-apple-month')?.textContent || '').trim(),
          chips: root.querySelectorAll('.ny-cal-apple .ny-cal-chip').length,
          hint: (root.querySelector('.ny-cal-apple-hint')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim(),
          listItems: root.querySelectorAll('[data-cal-month-list] [data-cal-month-item]').length,
          listText: (root.querySelector('[data-cal-month-list]')?.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80),
        };
      });
      check(
        'CAL2 切到 3 月：真实帖子变成日期格里的 chip + 下方「本月帖子」列表可读（全量，不按月限量）',
        mar.monthText.includes('3月') &&
          mar.chips === 2 &&
          mar.hint.includes('2 条帖子') &&
          mar.listItems === 2 &&
          mar.listText.includes('3 月的帖子'),
        JSON.stringify(mar),
      );
      await page.click('.ny-cal-apple .ny-cal-chip');
      await page.waitForSelector('[data-cal-zoom]', { timeout: 3000 });
      const zoom = await page.evaluate(() => ({
        title: (
          document.querySelector('[data-cal-zoom] .ny-cal-zoom-title')?.textContent || ''
        ).trim(),
        content: (document.querySelector('[data-cal-zoom] .ny-cal-zoom-content')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        date: (document.querySelector('[data-cal-zoom] .ny-cal-zoom-date')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        meta: (document.querySelector('[data-cal-zoom] .ny-cal-zoom-meta')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
      }));
      check(
        'CAL3 点 chip 放大：放大层展示完整贴正文 + 日期 + 作者与赞数',
        zoom.content.includes('第一条帖子') &&
          zoom.date.includes('3 月') &&
          zoom.meta.includes('个赞'),
        JSON.stringify(zoom),
      );
      await page.keyboard.press('Escape');
      const zoomGone = await page
        .waitForFunction(() => !document.querySelector('[data-cal-zoom]'), null, { timeout: 2000 })
        .then(() => true)
        .catch(() => false);
      check('CAL4 ESC 关闭放大层', zoomGone);
      check('CAL5 竖屏日历流无 pageerror', errors.length === 0, errors.join(' | '));
      await context.close();
    }

    // ── 横屏 1440：2×2 大月历翻页 + 照片贴纸 + 多条 +N → 当天列表 → 放大 + 个人打标 ──
    {
      const CAL_PHOTO = '/favicon.png';
      const CAL_POSTS = [
        {
          id: 'cal-m1',
          content: '五月一日甲图',
          created_at: '2026-05-01T10:00:00+08:00',
          like_count: 6,
          author_username: '@甲',
          forum_post_images: [
            { id: 'cal-i1', url: CAL_PHOTO, sort_order: 0, moderation_status: 'approved' },
            { id: 'cal-i2', url: CAL_PHOTO, sort_order: 1, moderation_status: 'approved' },
          ],
        },
        {
          id: 'cal-m2',
          content: '五月一日乙文',
          created_at: '2026-05-01T11:00:00+08:00',
          like_count: 2,
          author_username: '乙',
        },
        {
          id: 'cal-a1',
          content: '三月开篇',
          created_at: '2026-03-01T09:00:00+08:00',
          like_count: 3,
          author_username: '丙',
        },
        {
          id: 'cal-a2',
          content: '三月最热',
          created_at: '2026-03-15T12:00:00+08:00',
          like_count: 9,
          author_username: '丁',
        },
      ];
      const { context, page, errors } = await openScene({ width: 1440, height: 900 });
      await page.route('**/rest/v1/posts*', (route) => {
        if (route.request().method() === 'OPTIONS') {
          return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
        }
        return fulfillJson(route, CAL_POSTS, {
          headers: { 'Content-Range': `0-${CAL_POSTS.length - 1}/${CAL_POSTS.length}` },
        });
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
        timeout: 30000,
      });
      await page.waitForSelector('.ny-scene--cover.is-active', { timeout: 10000 });
      await jumpTo(page, 'calendar');
      await page.waitForSelector('.ny-cal-wall .ny-cal-pin', { timeout: 8000 });
      const readWall = () =>
        page.evaluate(() => {
          const root = document.querySelector('.ny-scene--calendar');
          const months = [...root.querySelectorAll('.ny-cal-month')];
          const multi = [...root.querySelectorAll('.ny-cal-pin')].find((el) =>
            el.querySelector('.ny-cal-pin-more'),
          );
          const pager = root.querySelector('[data-cal-pager]');
          return {
            page: root.querySelector('.ny-cal-wall')?.getAttribute('data-cal-page'),
            weeks: root.querySelector('.ny-cal-month .ny-cal-weekdays')?.children.length || 0,
            months: months.length,
            firstMonth: root.querySelector('.ny-cal-month .ny-cal-mname')?.textContent.trim(),
            lastMonth: months[months.length - 1]
              ?.querySelector('.ny-cal-mname')
              ?.textContent.trim(),
            pins: root.querySelectorAll('.ny-cal-pin').length,
            photoPins: root.querySelectorAll('.ny-cal-pin.is-photo').length,
            notePins: root.querySelectorAll('.ny-cal-pin.is-note').length,
            multiKey: multi?.getAttribute('data-cal-key') || '',
            multiMore: multi?.querySelector('.ny-cal-pin-more')?.textContent.trim() || '',
            mine: root.querySelectorAll('.ny-cal-pin.is-mine').length,
            pagerLabel: (pager?.querySelector('.ny-cal-pager-label')?.textContent || '').trim(),
            prevDisabled: pager?.querySelector('[data-cal-wall-prev]')?.disabled === true,
            nextDisabled: pager?.querySelector('[data-cal-wall-next]')?.disabled === true,
            appleDisplay: getComputedStyle(root.querySelector('.ny-cal-apple')).display,
            overflow: root.scrollWidth - root.clientWidth,
          };
        });
      const p1 = await readWall();
      check(
        'CAL6 横屏：2×2 大月历（每页 4 个月，首页从 3–6 月开始）+ 全量帖子贴进格子',
        p1.page === '0' &&
          p1.months === 4 &&
          p1.weeks === 7 &&
          p1.firstMonth === '3月' &&
          p1.lastMonth === '6月' &&
          p1.pins === 3 &&
          p1.notePins === 2 &&
          p1.photoPins === 1 &&
          p1.multiKey === '4-1' &&
          p1.multiMore === '+1' &&
          p1.pagerLabel.includes('3–6 月') &&
          p1.pagerLabel.includes('1/3') &&
          p1.prevDisabled === true &&
          p1.nextDisabled === false &&
          p1.appleDisplay === 'none' &&
          p1.mine === 0 &&
          p1.overflow <= 0,
        JSON.stringify(p1),
      );
      await page.click('[data-cal-wall-next]');
      const p2 = await readWall();
      await page.click('[data-cal-wall-next]');
      const p3 = await readWall();
      check(
        'CAL6b 翻页：7–10 月（无帖）→ 11–2 月（含 1–2 月）；末页下一页禁用',
        p2.page === '1' &&
          p2.firstMonth === '7月' &&
          p2.lastMonth === '10月' &&
          p2.pins === 0 &&
          p2.pagerLabel.includes('7–10 月') &&
          p2.pagerLabel.includes('2/3') &&
          p3.page === '2' &&
          p3.firstMonth === '11月' &&
          p3.lastMonth === '2月' &&
          p3.pins === 0 &&
          p3.pagerLabel.includes('11–2 月') &&
          p3.pagerLabel.includes('3/3') &&
          p3.nextDisabled === true &&
          p3.prevDisabled === false,
        JSON.stringify({ p2, p3 }),
      );
      await page.click('[data-cal-wall-prev]');
      await page.click('[data-cal-wall-prev]');
      const wall2 = await readWall();
      await page.click(`.ny-cal-pin[data-cal-key="${wall2.multiKey}"]`);
      await page.waitForSelector('[data-cal-sheet]', { timeout: 3000 });
      const sheet = await page.evaluate(() => ({
        title: (document.querySelector('[data-cal-sheet] .ny-cal-sheet-title')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
        items: document.querySelectorAll('[data-cal-sheet] [data-cal-sheet-item]').length,
      }));
      check(
        'CAL7 当天多条 → 先开当天列表（不丢帖）',
        sheet.title.includes('5 月 1 日') && sheet.items === 2,
        JSON.stringify(sheet),
      );
      await page.click('[data-cal-sheet] [data-cal-sheet-item]');
      await page.waitForSelector('[data-cal-zoom]', { timeout: 3000 });
      await page
        .waitForFunction(
          () => {
            const imgs = [...document.querySelectorAll('[data-cal-zoom] .ny-cal-zoom-photo img')];
            return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
          },
          null,
          { timeout: 4000 },
        )
        .catch(() => {});
      const zoom2 = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll('[data-cal-zoom] .ny-cal-zoom-photo img')];
        return {
          content: (
            document.querySelector('[data-cal-zoom] .ny-cal-zoom-content')?.textContent || ''
          )
            .replace(/\s+/g, ' ')
            .trim(),
          photos: imgs.length,
          photosLoaded:
            imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0),
          closeBtn: !!document.querySelector('.ny-cal-close--zoom'),
        };
      });
      check(
        'CAL8 列表项 → 完整贴放大层（正文全文 + 全部图片）',
        zoom2.content.includes('五月一日甲图') &&
          zoom2.photos === 2 &&
          zoom2.photosLoaded &&
          zoom2.closeBtn,
        JSON.stringify(zoom2),
      );
      await page.keyboard.press('Escape');
      await page.waitForTimeout(240);
      const sheetStill = await page.evaluate(
        () =>
          !!document.querySelector('[data-cal-sheet]') &&
          !document.querySelector('[data-cal-zoom]'),
      );
      check('CAL9 ESC 先关放大层、当天列表还在', sheetStill);
      await page.keyboard.press('Escape');
      const sheetGone = await page
        .waitForFunction(() => !document.querySelector('[data-cal-sheet]'), null, { timeout: 2000 })
        .then(() => true)
        .catch(() => false);
      check('CAL10 再按 ESC 关当天列表', sheetGone);
      // 当前仍在第 1 页（3–6 月）→ 登录后看个人打标（我的第一帖 / 最受欢迎 / 最晚一篇）
      await page.waitForFunction(
        () => document.querySelector('.ny-cal-wall')?.getAttribute('data-cal-page') === '0',
        null,
        { timeout: 2000 },
      );
      await page.evaluate(() => {
        const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
        const auth = pinia.state.value.auth;
        auth.userInfo.id = 'probe-user';
        auth.userInfo.username = '探针';
        auth.userInfo.joinDate = '2025-01-01';
        auth.isLoggedIn = true;
      });
      const mineOk = await page
        .waitForFunction(
          () => document.querySelectorAll('.ny-scene--calendar .ny-cal-pin.is-mine').length > 0,
          null,
          { timeout: 8000 },
        )
        .then(() => true)
        .catch(() => false);
      const mineCount = await page.evaluate(
        () => document.querySelectorAll('.ny-scene--calendar .ny-cal-pin.is-mine').length,
      );
      check(
        'CAL11 登录后混入个人打标（我的第一帖 / 最受欢迎 / 最晚一篇 → 绿色标）',
        mineOk && mineCount >= 1,
        `mine=${mineCount}`,
      );
      check('CAL12 横屏日历流无 pageerror', errors.length === 0, errors.join(' | '));
      await context.close();
    }
  }

  // ════════ Q 思考等待 + 打字机（非 reduce，390×844） ════════
  {
    const { context, page, errors } = await openScene({
      reduced: false,
      glassOff: true,
      autoUnlock: true,
    });
    console.log('\n--- Q 思考等待与逐字输出（非 reduce） ---');
    await page.evaluate(() => {
      const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const auth = pinia.state.value.auth;
      auth.userInfo.id = 'probe-user';
      auth.userInfo.username = '探针';
      auth.userInfo.joinDate = '2025-01-01';
      auth.isLoggedIn = true;
    });
    await jumpTo(page, 'me');
    await page.waitForSelector('[data-ny-interview="ready"]', { timeout: 8000 });

    const greetFull = '你终于来啦！你的 2026 小本本，我早就翻好啦。';
    const typingGreet = await page
      .waitForFunction(
        (full) => {
          const el = document.querySelector('[data-ny-interview="ready"]');
          const line = (el?.querySelector('[data-ny-line="greeting"]')?.textContent || '').trim();
          return (
            el?.getAttribute('data-ny-typing') === 'true' &&
            line.length > 0 &&
            line.length < full.length &&
            full.startsWith(line)
          );
        },
        greetFull,
        { timeout: 5000 },
      )
      .then(() => true)
      .catch(() => false);
    check('Q0 开场先逐字打招呼（你终于来啦！你的 2026 小本本，我早就翻好啦。）', typingGreet);

    const openingFull = '翻到你的写作页啦：今年发了 3 篇帖子。想先听哪一件？';
    const typingOpening = await page
      .waitForFunction(
        (full) => {
          const el = document.querySelector('[data-ny-interview="ready"]');
          const line = (el?.querySelector('[data-ny-line="opening"]')?.textContent || '').trim();
          return (
            el?.getAttribute('data-ny-typing') === 'true' &&
            line.length > 0 &&
            line.length < full.length &&
            full.startsWith(line)
          );
        },
        openingFull,
        { timeout: 9000 },
      )
      .then(() => true)
      .catch(() => false);
    const idleAfterOpening = await page
      .waitForFunction(
        () =>
          document.querySelector('[data-ny-interview="ready"]')?.getAttribute('data-ny-stage') ===
            'idle' && document.querySelectorAll('[data-ny-option]:not([disabled])').length === 3,
        null,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    check(
      'Q1 开场逐字打字（data-ny-typing=true 且文本是全文前缀）',
      typingOpening,
      `typing=${typingOpening}`,
    );
    check('Q2 打完才放出 3 个可选问题', idleAfterOpening);

    await page.waitForSelector('[data-ny-option="month"]:not([disabled])', { timeout: 5000 });
    const clickedAt = Date.now();
    await page.click('[data-ny-option="month"]');
    const thinkingState = await page
      .waitForFunction(
        () => {
          const el = document.querySelector('[data-ny-interview="ready"]');
          const slot = document.querySelector('[data-slot="month"]');
          const cat = el?.querySelector('[data-ny-cat]');
          const thinkText = el?.querySelector('.ny-tv-thinking')?.textContent || '';
          return (
            el?.getAttribute('data-ny-stage') === 'thinking' &&
            !!el?.querySelector('.ny-tv-dots-anim') &&
            thinkText.includes('拿笔猫正在翻小本本') &&
            cat?.getAttribute('data-ny-mood') === 'think' &&
            cat?.getAttribute('data-ny-cat-id') === '15' &&
            !!slot &&
            !slot.classList.contains('is-filled')
          );
        },
        null,
        { timeout: 2500 },
      )
      .then(() => true)
      .catch(() => false);
    const answeringState = await page
      .waitForFunction(
        () => {
          const el = document.querySelector('[data-ny-interview="ready"]');
          const cat = el?.querySelector('[data-ny-cat]');
          return (
            el?.getAttribute('data-ny-stage') === 'answering' &&
            el?.getAttribute('data-ny-typing') === 'true' &&
            cat?.getAttribute('data-ny-cat-id') === '15' &&
            cat?.getAttribute('data-ny-mood') === 'answer'
          );
        },
        null,
        { timeout: 5000 },
      )
      .then(() => true)
      .catch(() => false);
    const thinkMs = Date.now() - clickedAt;
    const answered = await page
      .waitForFunction(
        () =>
          document.querySelector('[data-slot="month"]')?.classList.contains('is-filled') &&
          document.querySelector('[data-ny-interview="ready"]')?.getAttribute('data-ny-stage') ===
            'idle',
        null,
        { timeout: 12000 },
      )
      .then(() => true)
      .catch(() => false);
    const totalMs = Date.now() - clickedAt;
    check(
      'Q3 点击问题先假装思考：思考点 + 拿笔猫心声轮换（拿笔猫正在翻小本本）+ data-ny-mood=think + 档案格未填',
      thinkingState,
      `thinking=${thinkingState} at=${thinkMs}ms`,
    );
    check(
      'Q4 思考等待约 THINK_MS（>= 400ms）后才进入作答；作答中仍是拿笔猫(15) 循环',
      thinkingState && answeringState && thinkMs >= 400,
      `think=${thinkMs}ms answering=${answeringState}`,
    );
    check(
      'Q5 答案逐字输出到终态：总耗时明显大于思考等待',
      answered && totalMs >= thinkMs + 200,
      `total=${totalMs}ms think=${thinkMs}ms`,
    );
    check('Q6 动效流无 pageerror', errors.length === 0, errors.join(' | '));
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

    console.log('   点赞刻度 / 变化横轴 / 选一个词 / 结算页 …');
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
      'M9 选一个词：整块遮罩上推 + 反色块横擦（ny-word-mask / ny-wipe）',
      wordAnim[0].includes('ny-word-mask') && wordAnim[1].includes('ny-wipe'),
      wordAnim.join(' / '),
    );

    await jumpTo(page, 'settlement');
    const titleAnim = await page.evaluate(() => {
      const span = document.querySelector('.ny-settle-title.ny-reveal > span');
      return span ? getComputedStyle(span).animationName : '';
    });
    await page.waitForTimeout(2900);
    const typedMid = await page.evaluate(() => {
      const el = document.querySelector('.ny-settle-blessing .ny-type');
      const caret = el?.querySelector('.ny-type-caret');
      return {
        text: (el?.textContent || '').replace(/\s+/g, ''),
        caretAnim: caret ? getComputedStyle(caret).animationName : '',
      };
    });
    await page.waitForTimeout(2800);
    const typedDone = await page.evaluate(() => {
      const el = document.querySelector('.ny-settle-blessing .ny-type');
      return {
        text: el?.getAttribute('aria-label') || '',
        visible: (el?.textContent || '').length,
      };
    });
    check(
      'M11 结算页标题遮罩入场 + 副句打字机（光标闪烁、中途未敲完、最终全文）',
      titleAnim.includes('ny-mask-up') &&
        typedMid.caretAnim.includes('ny-caret') &&
        typedMid.text.length >= 2 &&
        !typedMid.text.includes('如日之升') &&
        typedDone.text === '愿新的一年，如月之恒，如日之升。' &&
        typedDone.visible >= 14,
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
    await page.waitForTimeout(1500);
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

    // 慢速缓动（~1.2s）+ 过渡锁：连续快按 / 连续滚轮爆发都只翻一屏
    await page.keyboard.press('Home');
    const homeStartAt = Date.now();
    await page
      .waitForFunction(
        () => {
          const el = document.querySelector('.ny-scroller');
          return el && Math.abs(el.scrollTop) < 2;
        },
        null,
        { timeout: 4000 },
      )
      .catch(() => {});
    const tweenMs = Date.now() - homeStartAt;
    check(
      'N4 程序化翻页放慢成 1.2s 缓动（不是原生短滑 / 瞬时跳）',
      tweenMs >= 850 && tweenMs <= 2600,
      `ms=${tweenMs}`,
    );

    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1600);
    const readSceneIndex = () =>
      page.evaluate(() => {
        const el = document.querySelector('.ny-scroller');
        const scenes = [...document.querySelectorAll('.ny-scene')];
        return {
          active: scenes.findIndex((s) => s.classList.contains('is-active')),
          topIndex: Math.round(el.scrollTop / el.clientHeight),
        };
      });
    const afterDoubleKey = await readSceneIndex();
    check(
      'N5 过渡中第二次按键被吞掉：快速连按只翻一屏（不会一下滑走两页）',
      afterDoubleKey.active === 1 && afterDoubleKey.topIndex === 1,
      JSON.stringify(afterDoubleKey),
    );

    await page.mouse.move(640, 420);
    for (let i = 0; i < 5; i += 1) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(24);
    }
    await page.waitForTimeout(1700);
    const afterBurstWheel = await readSceneIndex();
    check(
      'N6 连续滚轮爆发（触控板惯性）只翻一屏：目录 → 发帖',
      afterBurstWheel.active === 2 && afterBurstWheel.topIndex === 2,
      JSON.stringify(afterBurstWheel),
    );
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
      me: ['.ny-tv', '.ny-tv-lock-line', '.ny-tv-lock .ny-tv-solid'],
      changes: ['.ny-ms:last-child'],
      calendar: ['.ny-cal', '.ny-scene--calendar .ny-eyebrow'],
      words: ['.ny-word-row:last-child .ny-word-btn', '.ny-word-row--invert .ny-word-line'],
      settlement: ['.ny-settle-deck', '.ny-settle-actions'],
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
