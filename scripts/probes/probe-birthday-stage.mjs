/**
 * 生日会 3D 舞台探针（/birthday）
 *
 * 自证目标：
 *   1. 首屏 stage 真的有 perspective（不是写着玩）
 *   2. 桌面指针移动会改 --stage-ry / .bd-card transform
 *   3. 滚动会给 section 写 --stage-depth
 *   4. 蜡烛 Canvas 彩蛋在允许档出现
 *   5. reduced-motion 档全部归零、且不建 canvas
 *   6. 竖屏没有指针倾斜、布局收敛为单列
 *   7. 海报仍能生成（html2canvas 没被 3D / 玻璃破坏）
 *
 * 用法：
 *   npm run dev                      # 另开一个终端（IPv6: http://[::1]:5173）
 *   node scripts/probes/probe-birthday-stage.mjs
 *   BASE=http://[::1]:5173 node scripts/probes/probe-birthday-stage.mjs
 *
 * ⚠️ mock 纪律（见 AGENTS.md §4）：
 *   · catch-all 必须先注册（Playwright 逆序匹配）
 *   · 每条 REST mock 必须回 Content-Range，否则 supabase-js 会把数组当空
 *   · 生日取「北京时间今天」，与 src/utils/birthday.js 同口径
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'http://localhost:5173';
const OUT = path.resolve('output/birthday-stage');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -- ${detail}` : ''}`);
};

/** 北京时间今天（与页面 isBirthdayToday 同口径） */
const beijingToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return { month: get('month'), day: get('day') };
};

const { month, day } = beijingToday();

const mockProfiles = [
  {
    id: 'birthday-user-1',
    username: '小天光',
    avatar_url: null,
    birth_month: month,
    birth_day: day,
    is_banned: false,
  },
  {
    id: 'birthday-user-2',
    username: '阿岚',
    avatar_url: null,
    birth_month: month,
    birth_day: day,
    is_banned: false,
  },
];

const mockWishes = [
  {
    id: 'wish-1',
    author_name: '阿岚',
    author_id: 'author-1',
    content: '愿你新的一岁，快乐且自由。',
    is_featured: true,
    likes: 3,
    created_at: '2026-11-30T10:00:00.000Z',
  },
  {
    id: 'wish-2',
    author_name: '可乐',
    author_id: 'author-2',
    content: '生日快乐！今年也要一起打怪。',
    is_featured: false,
    likes: 1,
    created_at: '2026-11-30T09:00:00.000Z',
  },
  {
    id: 'wish-3',
    author_name: '南风',
    author_id: 'author-3',
    content: '愿你的愿望都实现。',
    is_featured: false,
    likes: 0,
    created_at: '2026-11-30T08:00:00.000Z',
  },
];

const fulfillRows = (route, rows) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: {
      'Content-Range': `0-${Math.max(0, rows.length - 1)}/${rows.length}`,
      'Access-Control-Expose-Headers': 'Content-Range',
    },
    body: JSON.stringify(rows),
  });

const installMocks = async (page) => {
  /* catch-all 先注册 */
  await page.route('**/rest/v1/**', (route) => fulfillRows(route, []));
  await page.route('**/rest/v1/profiles**', (route) => fulfillRows(route, mockProfiles));
  await page.route('**/rest/v1/birthday_wishes**', (route) => fulfillRows(route, mockWishes));
};

const nextFrames = (page, count = 2) =>
  page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let left = n;
        const tick = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    count,
  );

const openBirthday = async (page) => {
  await page.goto(`${BASE}/#/birthday`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForSelector('.bd-stage', { timeout: 30000 });
  await page.waitForSelector('.bd-candle-card', { timeout: 30000 });
};

const readStage = (page) =>
  page.evaluate(() => {
    const stage = document.querySelector('.bd-stage');
    const card = document.querySelector('.bd-card');
    return {
      perspective: stage ? getComputedStyle(stage).perspective : '',
      ry: stage ? getComputedStyle(stage).getPropertyValue('--stage-ry').trim() : '',
      cardTransform: card ? getComputedStyle(card).transform : '',
      canvasCount: document.querySelectorAll('.bd-burst-canvas').length,
      sections: Array.from(document.querySelectorAll('.bd-section')).map((el) =>
        getComputedStyle(el).getPropertyValue('--stage-depth').trim(),
      ),
      columns: (() => {
        const depth = document.querySelector('.bd-depth');
        return depth ? getComputedStyle(depth).gridTemplateColumns.split(' ').length : 0;
      })(),
    };
  });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

/* ───────────── 1. 桌面：倾斜 / 景深 / Canvas / 海报 ───────────── */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error.message).slice(0, 160)));
  await installMocks(page);
  await openBirthday(page);
  await nextFrames(page, 3);

  const initial = await readStage(page);
  check('stage 声明了 perspective', initial.perspective === '1200px', initial.perspective);

  const box = await page.locator('.bd-stage').boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.2, { steps: 6 });
    await nextFrames(page, 3);
  }
  const tilted = await readStage(page);
  check(
    '指针移动改写 --stage-ry',
    tilted.ry !== '' && tilted.ry !== initial.ry && Math.abs(parseFloat(tilted.ry)) > 0,
    `before=${initial.ry || '∅'} after=${tilted.ry}`,
  );
  check(
    '卡片 transform 跟随倾斜',
    tilted.cardTransform !== 'none' && tilted.cardTransform !== initial.cardTransform,
    tilted.cardTransform,
  );

  check('蜡烛 Canvas 彩蛋已创建', initial.canvasCount === 1, `count=${initial.canvasCount}`);

  await page.evaluate(() => {
    const sections = document.querySelectorAll('.bd-section');
    sections[1]?.scrollIntoView({ block: 'center' });
  });
  await nextFrames(page, 6);
  const afterScroll = await readStage(page);
  const nonZeroDepth = afterScroll.sections.some((value) => {
    const n = parseFloat(value);
    return Number.isFinite(n) && Math.abs(n) > 0.5;
  });
  check(
    '滚动写入 section 景深',
    nonZeroDepth,
    afterScroll.sections.map((value) => value || '∅').join('/'),
  );

  /* 海报：html2canvas 必须还能抓到扁平 DOM */
  const posterBtn = page.locator('.gift-actions .primary-btn');
  await posterBtn.scrollIntoViewIfNeeded();
  await posterBtn.click();
  let posterOk = false;
  try {
    await page.waitForSelector('.poster-modal img[src^="data:image"]', { timeout: 30000 });
    posterOk = true;
  } catch {
    posterOk = false;
  }
  check('生日海报仍可生成', posterOk);

  await page.screenshot({ path: path.join(OUT, 'desktop.png'), fullPage: false });
  check('桌面无 pageerror', pageErrors.length === 0, pageErrors.join(' | '));
  await context.close();
}

/* ───────────── 2. 减少动效：全部归零且不建 canvas ───────────── */
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await installMocks(page);
  await openBirthday(page);
  const box = await page.locator('.bd-stage').boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.2, { steps: 5 });
    await nextFrames(page, 3);
  }
  const reduced = await readStage(page);
  const ryValue = parseFloat(reduced.ry || '0');
  check(
    'reduced-motion 不产生倾斜',
    !Number.isFinite(ryValue) || Math.abs(ryValue) < 0.01,
    reduced.ry || '∅',
  );
  check('reduced-motion 不创建 Canvas', reduced.canvasCount === 0, `count=${reduced.canvasCount}`);
  const depthZero = reduced.sections.every((value) => {
    const n = parseFloat(value);
    return !Number.isFinite(n) || Math.abs(n) < 0.01;
  });
  check('reduced-motion 不写景深', depthZero, reduced.sections.join('/'));
  await context.close();
}

/* ───────────── 3. 竖屏：单列布局、无倾斜 ───────────── */
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await installMocks(page);
  await openBirthday(page);
  await page.touchscreen.tap(200, 300).catch(() => {});
  await nextFrames(page, 3);
  const mobile = await readStage(page);
  check('竖屏 stage 布局收敛为单列', mobile.columns === 1, `columns=${mobile.columns}`);
  const mobileRy = parseFloat(mobile.ry || '0');
  check(
    '竖屏不产生指针倾斜',
    !Number.isFinite(mobileRy) || Math.abs(mobileRy) < 0.01,
    mobile.ry || '∅',
  );
  await page.screenshot({ path: path.join(OUT, 'mobile.png'), fullPage: false });
  await context.close();
}

await browser.close();

const failed = results.filter((item) => !item.pass);
console.log(`\n生日会 3D 舞台探针：${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) {
  console.log(failed.map((item) => `  ✗ ${item.name} ${item.detail}`).join('\n'));
  process.exit(1);
}
