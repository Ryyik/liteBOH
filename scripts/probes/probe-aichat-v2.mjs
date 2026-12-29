/**
 * probe-aichat-v2.mjs — `/ai-chat` V2 整页 React 岛探针（plans/053 Task 15）
 *
 * `/ai-chat` 已从 V1 Vue 博莱克整页原地换成 V2 React 岛（`src/islands/ai-chat/`，
 * 宿主 `src/views/AiChatV2/index.vue`，路由 name 仍为 `AiChat`，meta：
 * `immersiveNav / keepAlive / keepAliveName: BolekChatPage`）。V1 的 `.boh-shell` /
 * `.bohx-*` / `.boh-composer-*` 已随页面退场，旧 `probe-bolek-*` 探针统一退休
 * （文件头 `RETIRED(053)`），等价覆盖收在本探针。
 *
 * 全部网络 mock，不打真实模型 / Edge Function：
 *   · `POST …/rest/v1/rpc/list_public_bolek_modes` → 运行时模型清单；
 *   · `POST …/functions/v1/api-key-vault` 按 body.action 分流：
 *       - `quota-status`     → 额度（Max 50% 或 guest）；
 *       - `runtime-chat-stream` → 按需回 SSE（纯文本 / tool_calls）或失败；
 *       - `runtime-search` / `runtime-free-search` → web_search 结果；
 *   · `…/rest/v1/**` 兜底 `[]`，再按表 mock `products / news / activities /
 *     rpc/list_forum_posts`（site_search 的卡片数据源）；
 *   · `…/functions/v1/boh-ai-retrieval` → memory_search chunks。
 * ⚠️ Playwright 路由按**注册逆序**匹配：先注册 catch-all，再注册具体路径。
 *
 * 覆盖组（对应 Task 15 brief 1–15）：
 *   1 加载/品牌/0 console error  2 导航球  3 无搜索/语音开关  4 模型选择器自适应
 *   5 斜杠 12 条 + /work /chat /web(tool_choice)  6 工具循环（site_search / memory_search）
 *   7 联网来源条（tool_end.sources → sources 块 → 来源条 + 来源面板）
 *   8 卡片 5 形态  9 Work 产物 + 移动端工作台  10 multimodal 上传门控
 *   11 额度 50% + guest 登录引导  12 暗色 remount  13 keepAlive 慢流不断
 *   14 全局 AI 岛 + 论坛内联卡交接  15 反证（见文末「反证」）
 *
 * 用法（dev server 需在 5173）：
 *   BASE=http://[::1]:5173 node scripts/probes/probe-aichat-v2.mjs
 *
 * 反证（2026-12-19 实测，改完必须复验）：
 *   · 撤掉 `src/router/routes/public.ts` 里 `/ai-chat` 的 `immersiveNav: true`
 *     → 「2A/2B 导航球」必红（body 无 nav-orb-mode、surface 不是 52px 球）；
 *   · 撤掉 `ChatInput.tsx` 的 capability 门控（`canAttachImages` 恒 true）
 *     → 「10A 全 chat 无上传按钮」必红（上传按钮出现）；
 *   · 撤掉路由 `keepAlive: true` → 「13C 回页后仍是同一岛 DOM 实例」必红（V2 流在模块级
 *     store 里、不随卸载中止，但 KeepAlive 失效会让整页重挂成新节点）。
 *   详细实测记录见 docs/guides/PROBES.md 的 `probe-aichat-v2.mjs` 条目。
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:5173';

let pass = 0;
let fail = 0;
const failures = [];

const check = (name, ok, detail = '') => {
  if (ok) pass += 1;
  else {
    fail += 1;
    failures.push(name);
  }
  const suffix = detail ? ` -- ${String(detail).slice(0, 240)}` : '';
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${suffix}`);
};

/* ─────────────────────────── mock 数据 ─────────────────────────── */

/** 运行时模式（`list_public_bolek_modes` 行；缺 model_id 会被整条丢弃） */
const MODE_BALANCE = {
  id: 'balance',
  mode_id: 'balance',
  model_id: 'boh:balance',
  display_name: 'Balance',
  tagline: '日常推荐',
  capability: 'chat',
  min_tier: 'free',
  sort_order: 10,
  quota_multiplier: 1.05,
  status: 'active',
};
/** 长模型名：验证选择器宽度自适应（封顶 172px）——刻意不含 DeepSeek（第 1 组品牌断言） */
const MODE_LONG = {
  id: 'pro',
  mode_id: 'pro',
  model_id: 'boh:pro',
  display_name: 'Bolek Pro Extended Long Name',
  tagline: '长名',
  capability: 'chat',
  min_tier: 'free',
  sort_order: 20,
  quota_multiplier: 1,
  status: 'active',
};
/** multimodal 能力模式：只有选中它才会出现图片上传入口 */
const MODE_VISION = {
  id: 'vision',
  mode_id: 'vision',
  model_id: 'boh:vision',
  display_name: 'Vision',
  tagline: '多模态',
  capability: 'multimodal',
  min_tier: 'pro',
  sort_order: 30,
  quota_multiplier: 2,
  status: 'active',
};

const PRODUCT_ROWS = [
  {
    id: 201,
    category: '周边',
    title: '方块之家徽章',
    description: '金属徽章',
    stock: 12,
    image: '',
    specifications: [
      { label: '配色', value: '蓝' },
      { label: '配色', value: '红' },
    ],
    is_active: true,
    points_cost: 300,
    is_purchasable: true,
    payment_mode: 'points_only',
    rmb_price: null,
    sort_order: 1,
  },
  {
    id: 202,
    category: '周边',
    title: '八周年贴纸包',
    description: '限定贴纸',
    stock: 5,
    image: '',
    specifications: [
      { label: '配色', value: '蓝' },
      { label: '配色', value: '金' },
    ],
    is_active: true,
    points_cost: null,
    is_purchasable: true,
    payment_mode: 'rmb_only',
    rmb_price: 2800,
    sort_order: 2,
  },
];
const NEWS_ROWS = [
  {
    id: 101,
    category: '公告',
    title: '八周年资讯标题',
    excerpt: '八周年资讯摘要',
    date: '2026-12-01',
    author: '官方',
    image: '',
  },
];
const ACTIVITY_ROWS = [
  {
    id: 301,
    title: '八周年庆典活动',
    date: '2026-12-20',
    image: '',
    description: '主广场举行',
  },
];
const POST_ROWS = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    title: '八周年论坛帖',
    content: '帖子正文内容',
    body: '帖子正文内容',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    author_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    author_username: '方块玩家',
    author: { username: '方块玩家', avatar_url: '', avatar_frame_url: null, is_banned: false },
    like_count: 5,
    comment_count: 2,
    cover_image_url: '',
    tag: '讨论',
    status: 'approved',
    post_kind: 'post',
    images: [],
  },
];

/* ─────────────────────────── SSE 构造 ─────────────────────────── */

const sseText = (chunks) =>
  [
    ...chunks.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`),
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`,
    'data: [DONE]\n\n',
  ].join('');

/** 一次返回完整 tool_calls（applyAgentChunk 按 index 累积，单帧给全参数也能拼对） */
const sseToolCalls = (calls) =>
  [
    `data: ${JSON.stringify({
      choices: [
        {
          delta: {
            tool_calls: calls.map((call, index) => ({
              index,
              id: call.id,
              type: 'function',
              function: {
                name: call.name,
                arguments: typeof call.args === 'string' ? call.args : JSON.stringify(call.args),
              },
            })),
          },
        },
      ],
    })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
    'data: [DONE]\n\n',
  ].join('');

/* ─────────────────────────── 状态 + 路由 mock ─────────────────────────── */

const createState = (overrides = {}) => ({
  modes: [MODE_BALANCE, MODE_LONG],
  quota: {
    ok: true,
    data: {
      tier: 'max',
      usedTokens: 1500000,
      tokenLimit: 3000000,
      baseTokenLimit: 3000000,
      bonusTokens: 0,
      webSearchUsed: 0,
      webSearchLimit: 100,
    },
  },
  search: {
    ok: true,
    data: {
      results: [
        {
          title: '示例来源标题',
          url: 'https://example.com/source',
          content: '来源摘要',
        },
      ],
    },
  },
  memory: {
    ok: true,
    data: {
      chunks: [
        {
          title: '记忆标题',
          content: '这是一条记忆片段',
          source_type: 'core_memory',
          source_id: 'm1',
          similarity: 0.9,
        },
      ],
    },
  },
  products: PRODUCT_ROWS,
  news: NEWS_ROWS,
  activities: ACTIVITY_ROWS,
  posts: POST_ROWS,
  /** (body, index) => SSE 文本 | { json, status } */
  chat: () => sseText(['好的。']),
  chatRequests: [],
  ...overrides,
});

const fulfillJson = (route, body, status = 200, extraHeaders = {}) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'Access-Control-Expose-Headers': 'Content-Range', ...extraHeaders },
    body: JSON.stringify(body),
  });

const installMocks = async (page, state) => {
  // catch-all 先注册（最低优先级）
  await page.route('**/rest/v1/**', (route) =>
    fulfillJson(route, [], 200, { 'Content-Range': '0-0/0' }),
  );
  await page.route('**/functions/v1/**', (route) => fulfillJson(route, { ok: true, data: null }));

  // 具体路径后注册（高优先级）
  await page.route('**/rest/v1/rpc/list_public_bolek_modes*', (route) =>
    fulfillJson(route, state.modes),
  );
  await page.route('**/rest/v1/products**', (route) => fulfillJson(route, state.products));
  await page.route('**/rest/v1/news**', (route) => fulfillJson(route, state.news));
  await page.route('**/rest/v1/activities**', (route) => fulfillJson(route, state.activities));
  await page.route('**/rest/v1/rpc/list_forum_posts**', (route) => fulfillJson(route, state.posts));
  await page.route('**/rest/v1/posts**', (route) => fulfillJson(route, state.posts));
  await page.route('**/functions/v1/boh-ai-retrieval**', (route) =>
    fulfillJson(route, state.memory),
  );

  await page.route('**/functions/v1/api-key-vault**', async (route) => {
    let body = {};
    try {
      body = JSON.parse(route.request().postData() || '{}');
    } catch {
      body = {};
    }
    const action = body?.action || '';
    if (action === 'quota-status') {
      return fulfillJson(route, state.quota);
    }
    if (action === 'runtime-search' || action === 'runtime-free-search') {
      return fulfillJson(route, state.search);
    }
    if (action === 'runtime-chat-stream') {
      const index = state.chatRequests.length;
      state.chatRequests.push(body);
      const out = await state.chat(body, index);
      if (out && typeof out === 'object' && out.json) {
        return fulfillJson(route, out.json, out.status || 200);
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: typeof out === 'string' ? out : sseText(['好的。']),
      });
    }
    return fulfillJson(route, { ok: false, message: `探针 mock：未处理 action ${action}` });
  });
};

/* ─────────────────────────── 浏览器 / 页面 helpers ─────────────────────────── */

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const openPage = async ({
  state,
  viewport = { width: 1440, height: 900 },
  initScript,
  initArg,
} = {}) => {
  // 不设 serviceWorkers: 'block'：Playwright 的拦截脚本会被注入 sandbox iframe，
  // 读取 navigator.serviceWorker 时抛 SecurityError（HTML 产物 iframe 的假 pageerror）。
  const context = await browser.newContext({
    viewport,
    locale: 'zh-CN',
  });
  if (initScript) {
    await context.addInitScript(initScript, initArg);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) =>
    errors.push(`pageerror: ${String(error?.message || error).slice(0, 200)}`),
  );
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text().slice(0, 200)}`);
  });
  const localState = state || createState();
  await installMocks(page, localState);
  return { context, page, errors, state: localState };
};

const waitFor = async (fn, timeout = 8000, interval = 100) => {
  const start = Date.now();
  for (;;) {
    if (await fn()) return true;
    if (Date.now() - start > timeout) return false;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
};

const openAiChat = async (page) => {
  await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('.boh-ai-root', { timeout: 30000 });
  await page.waitForSelector('.boh-ai-frame textarea', { timeout: 30000 });
  await page.waitForFunction(
    () => !!document.querySelector('.boh-ai-model-select__value')?.textContent?.trim(),
    null,
    { timeout: 15000 },
  );
  await page.waitForTimeout(300);
};

const fillInput = async (page, text) => {
  const ta = page.locator('.boh-ai-frame textarea').first();
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  await page.waitForTimeout(100);
};

/** 发送一条普通消息（Enter 提交；不用发送按钮避免 aria-disabled 时机） */
const sendMessage = async (page, text) => {
  await fillInput(page, text);
  await page.locator('.boh-ai-frame textarea').first().press('Enter');
};

const frameText = (page) =>
  page.evaluate(() => document.querySelector('.boh-ai-frame')?.innerText || '');

/** 等回复出现并流式结束（停止生成按钮消失 + 尾部一次渲染落地） */
const waitReplyText = async (page, text, timeout = 12000) => {
  const ok = await waitFor(async () => (await frameText(page)).includes(text), timeout, 120);
  const idle = await waitFor(
    () =>
      page.evaluate(() => !document.querySelector('.boh-ai-frame button[aria-label="停止生成"]')),
    timeout,
    100,
  );
  await page.waitForTimeout(250);
  return ok && idle;
};

const readModelSelect = (page) =>
  page.evaluate(() => {
    const trigger = document.querySelector('.boh-ai-model-select__trigger');
    const value = trigger?.querySelector('.boh-ai-model-select__value');
    const canvas = trigger?.querySelector('canvas');
    const tr = trigger?.getBoundingClientRect();
    const cr = canvas?.getBoundingClientRect();
    return {
      model: (value?.textContent || '').trim(),
      w: tr ? Math.round(tr.width) : 0,
      h: tr ? Math.round(tr.height) : 0,
      canvasW: cr ? Math.round(cr.width) : 0,
    };
  });

const openSettings = async (page) => {
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.boh-ai-frame button')];
    const hit = buttons.find((button) => button.textContent.trim() === '设置');
    hit?.click();
  });
  await page.waitForSelector('[role="dialog"]', { timeout: 8000 });
  await page.waitForTimeout(900); // 等用量卡 /usage 落地
  return page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText || '');
};

const closeDialog = async (page) => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
};

try {
  /* ═════════════════ 场景 A（1440×900）：1–8 ═════════════════ */
  {
    console.log('\n=== A · 加载/品牌/导航球/输入区/模型/斜杠/工具循环/卡片 ===');
    const state = createState();
    const { context, page, errors } = await openPage({ state });
    try {
      await openAiChat(page);

      // ── 1 加载 / 品牌 / 0 console error ──
      const loaded = await page.evaluate(() => ({
        root: !!document.querySelector('.boh-ai-root'),
        frame: !!document.querySelector('.boh-ai-frame'),
        trigger: !!document.querySelector('.boh-ai-model-select__trigger'),
        placeholder:
          document.querySelector('.boh-ai-frame textarea')?.getAttribute('placeholder') || '',
        text: document.querySelector('.boh-ai-frame')?.innerText || '',
      }));
      check(
        '1A 渲染 .boh-ai-root / .boh-ai-frame / 模型选择器，输入框占位为「请输入消息」',
        loaded.root && loaded.frame && loaded.trigger && loaded.placeholder === '请输入消息',
        `placeholder=${loaded.placeholder}`,
      );
      check(
        '1B 品牌含 Bolek、无 DeepSeek',
        /Bolek/.test(loaded.text) && !/DeepSeek/i.test(loaded.text),
        loaded.text.slice(0, 80).replace(/\n/g, ' '),
      );
      check(
        '1C 首屏 0 pageerror / 0 console error',
        errors.length === 0,
        errors.slice(0, 2).join(' | '),
      );

      // ── 2 导航球（immersiveNav）──
      const readOrb = () =>
        page.evaluate(() => {
          const surface = document.querySelector('#unified-nav-container .unified-nav-surface');
          const rect = surface?.getBoundingClientRect();
          return {
            bodyClass: document.body.className,
            orbMode: document.body.classList.contains('nav-orb-mode'),
            barClass: document.querySelector('#unified-nav-container')?.className || '',
            w: rect ? Math.round(rect.width) : 0,
            h: rect ? Math.round(rect.height) : 0,
            position: surface ? getComputedStyle(surface).position : '',
          };
        });
      const orb = await readOrb();
      check(
        '2A 导航球：page-aichat + nav-orb-mode + 52px fixed 圆球',
        orb.bodyClass.includes('page-aichat') &&
          orb.orbMode &&
          orb.barClass.includes('nav-immersive-on') &&
          orb.w === 52 &&
          orb.h === 52 &&
          orb.position === 'fixed',
        JSON.stringify({
          cls: orb.bodyClass,
          bar: orb.barClass,
          w: orb.w,
          h: orb.h,
          pos: orb.position,
        }),
      );
      await page.locator('#unified-nav-container .unified-nav-surface').click();
      await page.waitForTimeout(900);
      const expanded = await readOrb();
      check(
        '2B 点球可唤醒导航（摘 nav-orb-mode + 胶囊回宽 > 300）',
        !expanded.orbMode && expanded.w > 300,
        `orbMode=${expanded.orbMode} w=${expanded.w}`,
      );
      // 1440×900 下 `navMini` 为真（hover:hover + pointer:fine），点球走的是「开移动菜单」
      // 展开路径；Esc 是导航自己登记的统一出口（handleNavEsc → closeMobileMenu）。
      // 鼠标移开后 hover 放大（1.06）消退，球回到 52px。
      await page.keyboard.press('Escape');
      await page.mouse.move(800, 700);
      await page.waitForTimeout(1200);
      const collapsed = await readOrb();
      check(
        '2C 收回球态（Esc / 点外部 → nav-orb-mode 恢复、52px）',
        collapsed.orbMode &&
          collapsed.barClass.includes('nav-immersive-on') &&
          !collapsed.barClass.includes('nav-immersive-expanded') &&
          collapsed.w === 52 &&
          collapsed.h === 52,
        `orbMode=${collapsed.orbMode} w=${collapsed.w} bar=${collapsed.barClass}`,
      );

      // ── 3 无智能搜索 / 语音 / 朗读 ──
      const inputAudit = await page.evaluate(() => {
        const frame = document.querySelector('.boh-ai-frame');
        const els = [...frame.querySelectorAll('button, [role="switch"], input, [aria-label]')];
        const bad = els
          .map((el) => `${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`)
          .filter((text) => /智能搜索|语音|朗读|麦克风|voice|read\s*aloud|深度思考/i.test(text))
          .map((text) => text.trim().slice(0, 40));
        return {
          bad,
          switches: frame.querySelectorAll('[role="switch"], input[type="checkbox"]').length,
        };
      });
      check(
        '3A 输入区没有智能搜索 / 语音 / 朗读按钮',
        inputAudit.bad.length === 0,
        JSON.stringify(inputAudit.bad),
      );
      check(
        '3B 没有搜索 / 深度思考假开关（role=switch / checkbox 计数 0）',
        inputAudit.switches === 0,
        `switches=${inputAudit.switches}`,
      );

      // ── 4 模型选择器宽度自适应 ──
      const initialModel = await readModelSelect(page);
      check(
        '4A Balance 自适应宽度（84–110px，≤ 172 上限）',
        initialModel.model === 'Balance' &&
          initialModel.w >= 84 &&
          initialModel.w <= 110 &&
          initialModel.w <= 172,
        JSON.stringify(initialModel),
      );
      await sendMessage(page, '/model pro');
      await waitFor(async () => (await readModelSelect(page)).model !== 'Balance', 4000);
      await page.waitForTimeout(350);
      const longModel = await readModelSelect(page);
      check(
        '4B 切长名变宽且封顶 172px',
        longModel.model === 'Bolek Pro Extended Long Name' &&
          longModel.w > initialModel.w &&
          longModel.w <= 172 &&
          longModel.w >= 150,
        JSON.stringify(longModel),
      );
      check(
        '4C 玻璃 canvas 跟随宿主宽度（差值恒定）',
        longModel.canvasW > initialModel.canvasW &&
          Math.abs(longModel.canvasW - longModel.w - (initialModel.canvasW - initialModel.w)) <= 2,
        `canvas ${initialModel.canvasW}→${longModel.canvasW} host ${initialModel.w}→${longModel.w}`,
      );
      // 切回 Balance，后续用例模型稳定
      await sendMessage(page, '/model balance');
      await waitFor(async () => (await readModelSelect(page)).model === 'Balance', 4000);
      await page.waitForTimeout(200);

      // ── 5 斜杠命令 ──
      await fillInput(page, '/');
      await page.waitForSelector('[role="listbox"][aria-label="斜杠命令"]', { timeout: 5000 });
      const slash = await page.evaluate(() => {
        const listbox = document.querySelector('[role="listbox"][aria-label="斜杠命令"]');
        const opts = [...(listbox?.querySelectorAll('[role="option"]') || [])].map((option) =>
          (option.querySelector('span')?.textContent || option.textContent || '').trim(),
        );
        return { count: opts.length, opts };
      });
      check(
        '5A 输入 / 出现 listbox，恰 12 条命令',
        slash.count === 12 &&
          [
            '/chat',
            '/work',
            '/new',
            '/clear',
            '/model',
            '/settings',
            '/usage',
            '/stop',
            '/web',
            '/memory',
            '/cloud',
            '/help',
          ].every((keyword) => slash.opts.includes(keyword)),
        `${slash.count}: ${slash.opts.join(' ')}`,
      );

      await fillInput(page, '/work');
      await page.waitForTimeout(120);
      await page.locator('.boh-ai-frame textarea').first().press('Enter');
      await page.waitForTimeout(700);
      const workState = await page.evaluate(() => ({
        hash: location.hash,
        surface: document.querySelector('.boh-ai-frame')?.getAttribute('data-surface'),
        workbench: !!document.querySelector('[data-boh-workbench]'),
      }));
      check(
        '5B /work 切到 Work：右侧工作台出现 + ?surface=work 同步',
        workState.surface === 'work' &&
          workState.workbench &&
          workState.hash.includes('surface=work'),
        JSON.stringify(workState),
      );

      await fillInput(page, '/chat');
      await page.waitForTimeout(120);
      await page.locator('.boh-ai-frame textarea').first().press('Enter');
      await page.waitForTimeout(600);
      const chatState = await page.evaluate(() => ({
        hash: location.hash,
        surface: document.querySelector('.boh-ai-frame')?.getAttribute('data-surface'),
        workbench: !!document.querySelector('[data-boh-workbench]'),
      }));
      check(
        '5C /chat 切回 Chat：工作台消失 + hash 去掉 surface',
        chatState.surface === 'chat' &&
          !chatState.workbench &&
          !chatState.hash.includes('surface=work'),
        JSON.stringify(chatState),
      );

      await fillInput(page, '/web');
      await page.waitForTimeout(120);
      await page.locator('.boh-ai-frame textarea').first().press('Enter');
      await page.waitForTimeout(350);
      const webToast = await page.evaluate(() =>
        document.body.innerText.includes('下一轮强制联网'),
      );
      check('5D /web 提示「下一轮强制联网」', webToast);
      state.chat = () => sseText(['联网回答', '完成。']);
      const nextRoundAnswer = '联网回答完成。';
      const beforeWebReq = state.chatRequests.length;
      await sendMessage(page, '搜索一下今天的资讯');
      await waitReplyText(page, nextRoundAnswer);
      const webReq = state.chatRequests[beforeWebReq];
      const toolChoice = webReq?.payload?.tool_choice;
      check(
        '5E /web 后下一轮请求体 tool_choice = web_search',
        JSON.stringify(toolChoice) ===
          JSON.stringify({ type: 'function', function: { name: 'web_search' } }),
        JSON.stringify(toolChoice),
      );

      // ── 6 + 8 工具循环（site_search 5 形态）──
      await sendMessage(page, '/new');
      await page.waitForTimeout(500);
      const beforeCardsReq = state.chatRequests.length;
      state.chat = (body) => {
        const messages = body?.payload?.messages || [];
        const hasTool = messages.some((message) => message.role === 'tool');
        if (!hasTool) {
          return sseToolCalls([
            { id: 'call_p', name: 'site_search', args: { kind: 'product', query: '徽章' } },
            { id: 'call_c', name: 'site_search', args: { kind: 'compare', query: '贴纸' } },
            { id: 'call_n', name: 'site_search', args: { kind: 'news', query: '八周年' } },
            { id: 'call_a', name: 'site_search', args: { kind: 'activity', query: '八周年' } },
            { id: 'call_f', name: 'site_search', args: { kind: 'post', query: '八周年' } },
          ]);
        }
        return sseText(['都查到了，', '请看下方卡片。']);
      };
      await sendMessage(page, '查一下站内商品、对比、资讯、活动和帖子');
      await waitReplyText(page, '请看下方卡片。', 15000);
      await page.waitForTimeout(400);

      const cardReqs = state.chatRequests.slice(beforeCardsReq);
      const secondReq = cardReqs.find((request) =>
        (request?.payload?.messages || []).some((message) => message.role === 'tool'),
      );
      const toolMessages = (secondReq?.payload?.messages || []).filter(
        (message) => message.role === 'tool',
      );
      const assistantToolCalls = (secondReq?.payload?.messages || []).find(
        (message) => message.role === 'assistant' && Array.isArray(message.tool_calls),
      );
      check(
        '6A 工具循环发出 2 次请求，第二次 messages 含 role=tool（5 条）',
        cardReqs.length === 2 &&
          toolMessages.length === 5 &&
          ['call_p', 'call_c', 'call_n', 'call_a', 'call_f'].every((id) =>
            toolMessages.some((message) => message.tool_call_id === id),
          ),
        `reqs=${cardReqs.length} toolMsgs=${toolMessages.length}`,
      );
      check(
        '6B 第二次请求含 assistant.tool_calls（模型发起的 5 个 site_search）',
        !!assistantToolCalls &&
          assistantToolCalls.tool_calls.length === 5 &&
          assistantToolCalls.tool_calls.every(
            (call) => call.type === 'function' && call.function.name === 'site_search',
          ),
        JSON.stringify(assistantToolCalls?.tool_calls?.length),
      );

      const cardSnapshot = await page.evaluate(() => {
        const frame = document.querySelector('.boh-ai-frame');
        const hrefs = (selector) =>
          [...frame.querySelectorAll(selector)].map((node) => node.getAttribute('href') || '');
        const compare = frame.querySelector('.boh-card-compare');
        return {
          frameText: frame.innerText,
          productCount: frame.querySelectorAll('.boh-card-product').length,
          productHrefs: hrefs('.boh-card-product'),
          productTitle: frame.querySelector('.boh-card-product .boh-card-title')?.textContent || '',
          compare: !!compare,
          compareHrefs: hrefs('.boh-compare-link'),
          compareHasTable: !!compare?.querySelector('.boh-compare-table'),
          compareDims: [...(compare?.querySelectorAll('.boh-compare-table tbody th') || [])].map(
            (th) => th.textContent.trim(),
          ),
          compareValues: [...(compare?.querySelectorAll('.boh-compare-table tbody td') || [])].map(
            (td) => td.textContent.trim(),
          ),
          newsHref: frame.querySelector('.boh-card-news')?.getAttribute('href') || '',
          activityHref: frame.querySelector('.boh-card-activity')?.getAttribute('href') || '',
          forumHref: frame.querySelector('.boh-card-forum')?.getAttribute('href') || '',
          forumTitle: frame.querySelector('.boh-card-forum .boh-card-title')?.textContent || '',
        };
      });
      check(
        '8A 商品卡：.boh-card-product 存在且链接 #/shop、标题来自 DB 行',
        cardSnapshot.productCount === 2 &&
          cardSnapshot.productHrefs.every((href) => href === '#/shop') &&
          cardSnapshot.productTitle === '方块之家徽章',
        `count=${cardSnapshot.productCount} hrefs=${cardSnapshot.productHrefs.join(',')} title=${cardSnapshot.productTitle}`,
      );
      check(
        '8B 对比卡：.boh-card-compare 表格含 dimensions 行与商品列',
        cardSnapshot.compare &&
          cardSnapshot.compareHasTable &&
          cardSnapshot.compareDims.includes('价格') &&
          cardSnapshot.compareDims.includes('积分') &&
          cardSnapshot.compareDims.includes('库存') &&
          cardSnapshot.compareDims.length >= 5 &&
          cardSnapshot.compareValues.includes('300 积分') &&
          cardSnapshot.compareValues.includes('¥28.00') &&
          cardSnapshot.compareValues.includes('纯积分') &&
          cardSnapshot.compareValues.includes('纯现金') &&
          // 桌面表格 + 窄屏列两份 DOM 各自渲染 CompareHead → 链接数 ≥ 2
          cardSnapshot.compareHrefs.length >= 2 &&
          cardSnapshot.compareHrefs.every((href) => href === '#/shop'),
        `dims=${cardSnapshot.compareDims.join(',')} values=${cardSnapshot.compareValues.join(',')}`,
      );
      check(
        '8C 资讯卡链接 #/news/101',
        cardSnapshot.newsHref === '#/news/101',
        cardSnapshot.newsHref,
      );
      check(
        '8D 活动卡链接 #/newsroom?tab=activities',
        cardSnapshot.activityHref === '#/newsroom?tab=activities',
        cardSnapshot.activityHref,
      );
      check(
        '8E 帖子卡链接 #/forum/post/:id?from=ai-chat 且标题正确',
        cardSnapshot.forumHref ===
          '#/forum/post/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?from=ai-chat' &&
          cardSnapshot.forumTitle === '八周年论坛帖',
        `${cardSnapshot.forumHref} / ${cardSnapshot.forumTitle}`,
      );
      check(
        '6C 页面出现工具步骤摘要（检索站内商品…）且无原始检索转储',
        /检索站内商品/.test(cardSnapshot.frameText) &&
          !cardSnapshot.frameText.includes('[卡片 ') &&
          !cardSnapshot.frameText.includes('tool_call_id'),
        cardSnapshot.frameText.includes('[卡片 ') ? '发现 [卡片 原始转储' : 'ok',
      );
      const searchSwitches = await page.evaluate(() => {
        const frame = document.querySelector('.boh-ai-frame');
        return frame.querySelectorAll('[role="switch"], input[type="checkbox"]').length;
      });
      check('6D 工具循环后仍无搜索开关', searchSwitches === 0, `switches=${searchSwitches}`);

      // ── 6 续：memory_search（强制调用 + 证据回填）──
      await sendMessage(page, '/new');
      await page.waitForTimeout(500);
      const beforeMemory = state.chatRequests.length;
      state.chat = (body) => {
        const messages = body?.payload?.messages || [];
        const hasTool = messages.some((message) => message.role === 'tool');
        if (!hasTool) {
          return sseToolCalls([
            { id: 'call_m', name: 'memory_search', args: { query: '我的记忆' } },
          ]);
        }
        return sseText(['记忆里是这样。']);
      };
      await fillInput(page, '/memory');
      await page.waitForTimeout(120);
      await page.locator('.boh-ai-frame textarea').first().press('Enter');
      await page.waitForTimeout(350);
      const memoryToast = await page.evaluate(() =>
        document.body.innerText.includes('下一轮强制查记忆'),
      );
      await sendMessage(page, '我的记忆里有什么');
      await waitReplyText(page, '记忆里是这样。', 12000);
      const memoryReqs = state.chatRequests.slice(beforeMemory);
      const memorySecond = memoryReqs.find((request) =>
        (request?.payload?.messages || []).some((message) => message.role === 'tool'),
      );
      const memoryToolMsg = (memorySecond?.payload?.messages || []).find(
        (message) => message.role === 'tool',
      );
      check(
        '6E /memory 强制 memory_search：第二次请求 tool 消息带 [M1] 证据',
        memoryToast &&
          JSON.stringify(memoryReqs[0]?.payload?.tool_choice) ===
            JSON.stringify({ type: 'function', function: { name: 'memory_search' } }) &&
          !!memoryToolMsg &&
          String(memoryToolMsg.content).includes('[M1] 记忆标题'),
        String(memoryToolMsg?.content || '').slice(0, 80),
      );
      const memoryFrame = await frameText(page);
      check(
        '6F 记忆工具步骤摘要显示（查阅 Bolek 记忆（1 条））',
        memoryFrame.includes('查阅 Bolek 记忆（1 条）'),
        memoryFrame.slice(0, 120).replace(/\n/g, ' '),
      );

      // ── 7 联网来源条：web_search tool_end.sources → sources 块 → 来源条 + 来源面板 ──
      await sendMessage(page, '/new');
      await page.waitForTimeout(500);
      state.chat = (body) => {
        const messages = body?.payload?.messages || [];
        const hasTool = messages.some((message) => message.role === 'tool');
        if (!hasTool) {
          return sseToolCalls([{ id: 'call_w', name: 'web_search', args: { query: '方块之家' } }]);
        }
        return sseText(['联网查到了。']);
      };
      await sendMessage(page, '联网查一下');
      await waitReplyText(page, '联网查到了。', 12000);
      const webSearchFrame = await frameText(page);
      const webSearchStepShown = /联网检索/.test(webSearchFrame);
      const webSourceStripShown =
        webSearchFrame.includes('示例来源标题') || webSearchFrame.includes('example.com/source');
      check(
        '7A web_search 工具步骤摘要含「联网检索…（1 条）」',
        webSearchStepShown,
        webSearchFrame.slice(0, 120).replace(/\n/g, ' '),
      );
      const sourcesStrip = await page.evaluate(() => {
        const strip = document.querySelector('.boh-ai-frame [data-boh-sources]');
        const rect = strip?.getBoundingClientRect();
        return {
          exists: !!strip,
          visible: !!strip && rect.width > 0 && rect.height > 0,
          text: strip?.innerText || '',
        };
      });
      check(
        '7B 联网来源条（标题/URL）',
        sourcesStrip.visible && sourcesStrip.text.includes('1 个网页'),
        `${JSON.stringify(sourcesStrip).slice(0, 160)} / webSourceStripShown=${webSourceStripShown}`,
      );
      let sourcePanel = { hasTitle: false, href: '' };
      if (sourcesStrip.visible) {
        await page.locator('.boh-ai-frame [data-boh-sources]').last().click();
        await page.waitForTimeout(350);
        sourcePanel = await page.evaluate(() => {
          const anchor = document.querySelector(
            '.boh-ai-frame a[href="https://example.com/source"]',
          );
          return {
            hasTitle: (anchor?.innerText || '').includes('示例来源标题'),
            href: anchor?.getAttribute('href') || '',
          };
        });
      }
      check(
        '7C 来源面板含来源标题与 URL',
        sourcePanel.hasTitle && sourcePanel.href === 'https://example.com/source',
        JSON.stringify(sourcePanel),
      );

      check(
        '1D 场景 A 全程 0 pageerror / 0 console error',
        errors.length === 0,
        errors.slice(0, 3).join(' | '),
      );
    } finally {
      await context.close();
    }
  }

  /* ═════════════════ 场景 B（1440×900）：9 Work 产物 ═════════════════ */
  {
    console.log('\n=== B · Work 产物（桌面 1440×900）===');
    const state = createState();
    state.chat = (body) => {
      const messages = body?.payload?.messages || [];
      const hasTool = messages.some((message) => message.role === 'tool');
      if (!hasTool) {
        return sseToolCalls([
          {
            id: 'call_art',
            name: 'create_artifact',
            args: {
              kind: 'html',
              title: '探针测试页面',
              content: '<h1>Hello Work 产物</h1>',
            },
          },
        ]);
      }
      return sseText(['已生成页面产物。']);
    };
    const { context, page, errors } = await openPage({ state });
    try {
      await openAiChat(page);
      await fillInput(page, '/work');
      await page.waitForTimeout(120);
      await page.locator('.boh-ai-frame textarea').first().press('Enter');
      await page.waitForTimeout(600);
      await sendMessage(page, '帮我做一个页面');
      await waitReplyText(page, '已生成页面产物。', 12000);
      await page.waitForTimeout(400);

      const workSnap = await page.evaluate(() => {
        const wb = document.querySelector('[data-boh-workbench]');
        const rect = wb?.getBoundingClientRect();
        const iframe = wb?.querySelector('iframe');
        const downloadButtons = [...(wb?.querySelectorAll('button') || [])].filter((button) =>
          (button.textContent || '').includes('下载'),
        );
        return {
          exists: !!wb,
          visible: !!wb && rect.width > 0 && rect.height > 0,
          text: wb?.innerText || '',
          downloadCount: downloadButtons.length,
          downloadLabel: downloadButtons[0]?.getAttribute('aria-label') || '',
          iframeTitle: iframe?.getAttribute('title') || '',
          iframeSrcdoc: iframe?.getAttribute('srcdoc') || '',
          htmlArtifact: (wb?.innerText || '').includes('探针测试页面'),
        };
      });
      const secondReq = state.chatRequests.find((request) =>
        (request?.payload?.messages || []).some((message) => message.role === 'tool'),
      );
      const toolMsg = (secondReq?.payload?.messages || []).find(
        (message) => message.role === 'tool',
      );
      check(
        '9A create_artifact 工具结果回填进第二轮（role=tool）',
        !!toolMsg && String(toolMsg.content).includes('产物已创建'),
        String(toolMsg?.content || '').slice(0, 60),
      );
      check(
        '9B 右侧工作台显示产物条目与「下载」按钮',
        workSnap.exists && workSnap.visible && workSnap.htmlArtifact && workSnap.downloadCount >= 1,
        `exists=${workSnap.exists} visible=${workSnap.visible} downloads=${workSnap.downloadCount}`,
      );
      check(
        '9C html 产物有 iframe 预览（srcdoc 含产物正文）',
        workSnap.iframeTitle === '探针测试页面' &&
          workSnap.iframeSrcdoc.includes('Hello Work 产物'),
        `title=${workSnap.iframeTitle}`,
      );
      check('9D Work 场景 0 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    } finally {
      await context.close();
    }
  }

  /* ═════════════════ 场景 C（390×844）：9 移动端工作台 ═════════════════ */
  {
    console.log('\n=== C · Work 移动端工作台（390×844）===');
    const state = createState();
    state.chat = (body) => {
      const messages = body?.payload?.messages || [];
      const hasTool = messages.some((message) => message.role === 'tool');
      if (!hasTool) {
        return sseToolCalls([
          {
            id: 'call_art_m',
            name: 'create_artifact',
            args: { kind: 'markdown', title: '移动端产物', content: '# 移动端产物正文' },
          },
        ]);
      }
      return sseText(['移动端产物已生成。']);
    };
    const { context, page, errors } = await openPage({
      state,
      viewport: { width: 390, height: 844 },
    });
    try {
      await openAiChat(page);
      await fillInput(page, '/work');
      await page.waitForTimeout(120);
      await page.locator('.boh-ai-frame textarea').first().press('Enter');
      await page.waitForTimeout(600);
      await sendMessage(page, '生成一个移动端产物');
      await waitReplyText(page, '移动端产物已生成。', 12000);
      const toggle = page.locator('.boh-ai-frame button[aria-label="打开 Bolek Work 工作台"]');
      check(
        '9E 移动端 Work 形态出现「工作台」抽屉入口',
        (await toggle.count()) === 1 && (await toggle.first().isVisible()),
        `count=${await toggle.count()}`,
      );
      await toggle.first().click();
      await page.waitForSelector('[data-boh-workbench]', { timeout: 5000 });
      await page.waitForTimeout(350);
      const mobileSnap = await page.evaluate(() => {
        const wb = document.querySelector('[data-boh-workbench]');
        const rect = wb?.getBoundingClientRect();
        return {
          text: wb?.innerText || '',
          left: rect ? Math.round(rect.left) : -1,
          right: rect ? Math.round(rect.right) : -1,
          width: rect ? Math.round(rect.width) : 0,
          viewportW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
        };
      });
      check(
        '9F 移动端工作台可打开、显示产物、不溢出视口',
        mobileSnap.text.includes('移动端产物') &&
          mobileSnap.left >= -1 &&
          mobileSnap.right <= mobileSnap.viewportW + 1 &&
          mobileSnap.scrollW <= mobileSnap.viewportW + 1,
        JSON.stringify(mobileSnap),
      );
      check('9G 移动端 Work 场景 0 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    } finally {
      await context.close();
    }
  }

  /* ═════════════════ 场景 D：10 图片上传 capability 门控 ═════════════════ */
  {
    console.log('\n=== D · multimodal 上传门控 ===');
    // D1 全 chat → 无上传按钮
    {
      const state = createState();
      const { context, page } = await openPage({ state });
      try {
        await openAiChat(page);
        const uploadCount = await page
          .locator('.boh-ai-frame button[aria-label="上传文件"]')
          .count();
        check('10A 全部 capability=chat → 无上传按钮', uploadCount === 0, `count=${uploadCount}`);
      } finally {
        await context.close();
      }
    }
    // D2 选中 multimodal → 上传按钮出现；切回 chat → 消失
    {
      const state = createState({ modes: [MODE_BALANCE, MODE_VISION] });
      const { context, page } = await openPage({ state });
      try {
        await openAiChat(page);
        await sendMessage(page, '/model vision');
        await waitFor(async () => (await readModelSelect(page)).model === 'Vision', 5000);
        await page.waitForTimeout(350);
        const uploadAfter = await page
          .locator('.boh-ai-frame button[aria-label="上传文件"]')
          .count();
        check(
          '10B 选中 capability=multimodal → 上传按钮出现',
          uploadAfter === 1,
          `model=${(await readModelSelect(page)).model} count=${uploadAfter}`,
        );
        await sendMessage(page, '/model balance');
        await waitFor(async () => (await readModelSelect(page)).model === 'Balance', 5000);
        await page.waitForTimeout(350);
        const uploadBack = await page
          .locator('.boh-ai-frame button[aria-label="上传文件"]')
          .count();
        check('10C 切回 capability=chat → 上传按钮消失', uploadBack === 0, `count=${uploadBack}`);
      } finally {
        await context.close();
      }
    }
  }

  /* ═════════════════ 场景 E：11 额度 50% + guest 登录引导 ═════════════════ */
  {
    console.log('\n=== E · 额度显示 / guest 登录引导 ===');
    // E1 Max 50%
    {
      const state = createState();
      const { context, page } = await openPage({ state });
      try {
        await openAiChat(page);
        const dialogText = await openSettings(page);
        check(
          '11A Max 已用 50%：设置面板显示「今日剩余 50%」（不是 150%/250%）',
          dialogText.includes('今日剩余') &&
            dialogText.includes('50%') &&
            !dialogText.includes('150%') &&
            !dialogText.includes('250%'),
          dialogText.replace(/\n+/g, ' | ').slice(0, 160),
        );
        await closeDialog(page);
      } finally {
        await context.close();
      }
    }
    // E2 guest 登录引导
    {
      const state = createState({
        quota: {
          ok: true,
          data: { tier: 'guest', usedTokens: 0, tokenLimit: 0, baseTokenLimit: 0, bonusTokens: 0 },
        },
      });
      const { context, page } = await openPage({ state });
      try {
        await openAiChat(page);
        const dialogText = await openSettings(page);
        check(
          '11B guest 用量卡显示「登录后使用更强的 Bolek」+「去登录」按钮',
          dialogText.includes('登录后使用更强的 Bolek') && dialogText.includes('去登录'),
          dialogText.replace(/\n+/g, ' | ').slice(0, 120),
        );
        await page.locator('[role="dialog"] button', { hasText: '去登录' }).first().click();
        const loginVisible = await page
          .waitForSelector('.boh-login-modal-container', { timeout: 10000 })
          .then(() => true)
          .catch(() => false);
        check('11C 点「去登录」后主站登录弹窗（.boh-login-modal-container）出现', loginVisible);
      } finally {
        await context.close();
      }
    }
  }

  /* ═════════════════ 场景 F：12 主题跟随主站（进入→离开→再进）═════════════════
     2026-12-29（plans/054 · Lane A）：V2 不再有自己的主题偏好（chat-demo:theme-preference
     已删），主题真源 = 主站 theme-manager（boh-theme → html[data-theme] / html.dark）。
     本段改为：以站点暗色启动 → 进 /ai-chat 应自動有 data-ds-dark-theme（且不写 body.dark）；
     离开摘掉；再进恢复。 */
  {
    console.log('\n=== F · 主题跟随主站（进入→离开→再进）===');
    const state = createState();
    const { context, page } = await openPage({
      state,
      initScript: () => {
        try {
          // 主站主题偏好：暗色（theme-manager.init 读它写 html[data-theme] / html.dark）。
          // 12D 会切 light 并 reload；initScript 每次文档加载都会重跑，若无脑写 dark
          // 会把 12D 的浅色覆盖回去（探针自伤），故看到「已切浅色」标记就不再种暗色。
          if (localStorage.getItem('boh-aichat-probe-light') !== '1') {
            localStorage.setItem('boh-theme', 'dark');
          }
        } catch {
          /* ignore */
        }
      },
    });
    try {
      await openAiChat(page);
      const readTheme = () =>
        page.evaluate(() => ({
          hash: location.hash,
          siteDark: document.documentElement.classList.contains('dark'),
          siteTheme: document.documentElement.getAttribute('data-theme'),
          // 旧实现会写 body.dark；新实现不应有（body.dark 上不存在）
          bodyDark: document.body.classList.contains('dark'),
          dsDark: document.body.hasAttribute('data-ds-dark-theme'),
          dsDarkValue: document.body.getAttribute('data-ds-dark-theme'),
          active: document.body.classList.contains('boh-ai-active'),
        }));
      const first = await readTheme();
      check(
        '12A 站点暗色 + 进 /ai-chat：body 有 data-ds-dark-theme 且不写 body.dark',
        first.siteDark &&
          first.siteTheme === 'dark' &&
          first.dsDark &&
          first.dsDarkValue === 'dark' &&
          !first.bodyDark &&
          first.active,
        JSON.stringify(first),
      );
      await page.evaluate(() => {
        location.hash = '#/';
      });
      await page.waitForTimeout(700);
      const away = await readTheme();
      check(
        '12B 离开到 /：岛失活撤掉 boh-ai-active 与 data-ds-dark-theme',
        !away.active && !away.dsDark,
        JSON.stringify(away),
      );
      await page.evaluate(() => {
        location.hash = '#/ai-chat';
      });
      await page.waitForSelector('.boh-ai-frame textarea', { timeout: 15000 });
      await page.waitForTimeout(800);
      const back = await readTheme();
      check(
        '12C 再进 /ai-chat：data-ds-dark-theme 恢复（跟随主站，不写 body.dark）',
        back.active && back.dsDark && back.dsDarkValue === 'dark' && !back.bodyDark,
        JSON.stringify(back),
      );
      // 12D：主站切回浅色（写 boh-theme=light 后 reload —— 探针口径同 probe-theme-adaptation，
      // themeManager 没挂 window，重载是唯一可靠的主站切换路径）→ 岛内 data-ds-dark-theme 必须被摘掉。
      await page.evaluate(() => {
        localStorage.setItem('boh-aichat-probe-light', '1');
        localStorage.setItem('boh-theme', 'light');
        location.reload();
      });
      await page.waitForSelector('.boh-ai-frame textarea', { timeout: 15000 });
      await page.waitForTimeout(800);
      const toLight = await readTheme();
      check(
        '12D 主站切浅色后进 /ai-chat：data-ds-dark-theme 被摘掉（主题跟随）',
        !toLight.dsDark && !toLight.siteDark && toLight.siteTheme === 'light',
        JSON.stringify(toLight),
      );
    } finally {
      await context.close();
    }
  }

  /* ═════════════════ 场景 G：13 keepAlive 慢流不断 ═════════════════ */
  {
    console.log('\n=== G · keepAlive 切页不断流（慢速 SSE）===');
    const SENTINEL = 'KEEPALIVE-END-SENTINEL';
    const CHUNKS = ['这', '是', '一', '条', '慢', '慢', '吐', '出', '的', '答', '案'];
    const CHUNK_GAP_MS = 320;
    const state = createState();
    const { context, page, errors } = await openPage({
      state,
      initScript: ({ chunks, sentinel, gapMs }) => {
        const originalFetch = window.fetch.bind(window);
        window.__slowChatStarted = 0;
        window.__slowChatAborted = 0;
        window.fetch = async (input, init = {}) => {
          const url = typeof input === 'string' ? input : input?.url || '';
          if (url.includes('/functions/v1/api-key-vault')) {
            let body = {};
            try {
              body = JSON.parse(init.body || '{}');
            } catch {
              body = {};
            }
            if (body.action === 'runtime-chat-stream') {
              window.__slowChatStarted += 1;
              const encoder = new TextEncoder();
              const items = [...chunks, sentinel];
              const frames = items.map(
                (text, index) =>
                  `data: ${JSON.stringify({
                    choices: [
                      {
                        delta: { content: text },
                        ...(index === items.length - 1 ? { finish_reason: 'stop' } : {}),
                      },
                    ],
                  })}\n\n`,
              );
              const stream = new ReadableStream({
                start(controller) {
                  let index = 0;
                  let timer = null;
                  const signal = init.signal;
                  const onAbort = () => {
                    window.__slowChatAborted += 1;
                    if (timer) clearTimeout(timer);
                    try {
                      controller.error(new DOMException('Aborted', 'AbortError'));
                    } catch {
                      /* already closed */
                    }
                  };
                  if (signal) {
                    if (signal.aborted) {
                      onAbort();
                      return;
                    }
                    signal.addEventListener('abort', onAbort, { once: true });
                  }
                  const tick = () => {
                    if (signal?.aborted) return;
                    if (index < frames.length) {
                      controller.enqueue(encoder.encode(frames[index]));
                      index += 1;
                      timer = setTimeout(tick, gapMs);
                    } else {
                      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                      controller.close();
                    }
                  };
                  tick();
                },
              });
              return new Response(stream, {
                status: 200,
                headers: { 'Content-Type': 'text/event-stream' },
              });
            }
          }
          return originalFetch(input, init);
        };
      },
      initArg: { chunks: CHUNKS, sentinel: SENTINEL, gapMs: CHUNK_GAP_MS },
    });
    try {
      await openAiChat(page);
      await sendMessage(page, '来一条慢流回答');
      await page.waitForFunction(
        () => (document.querySelector('.boh-ai-frame')?.innerText || '').includes('慢'),
        null,
        { timeout: 8000 },
      );
      const midStream = await page.evaluate(() => ({
        streaming: !!document.querySelector('.boh-ai-frame button[aria-label="停止生成"]'),
        started: window.__slowChatStarted,
        text: document.querySelector('.boh-ai-frame')?.innerText || '',
      }));
      check(
        '13A 慢流进行中：出现「停止生成」且仅 1 次请求',
        midStream.streaming && midStream.started === 1,
        `streaming=${midStream.streaming} started=${midStream.started}`,
      );

      // 记住当前岛根节点：KeepAlive 缓存的是同一棵 DOM（切走只是 deactivate），
      // 若缓存失效会整页卸载重挂 → 回页后是另一个节点。
      await page.evaluate(() => {
        window.__aichatFrameBeforeLeave = document.querySelector('.boh-ai-frame');
        location.hash = '#/';
      });
      await page.waitForTimeout(650);
      const awayState = await page.evaluate(() => ({
        hash: location.hash,
        active: document.body.classList.contains('boh-ai-active'),
        started: window.__slowChatStarted,
        aborted: window.__slowChatAborted,
      }));
      check(
        '13B 切到 / 期间：岛失活（boh-ai-active 摘除）但流未被中止',
        awayState.hash.startsWith('#/') &&
          !awayState.active &&
          awayState.started === 1 &&
          awayState.aborted === 0,
        JSON.stringify(awayState),
      );

      await page.evaluate(() => {
        location.hash = '#/ai-chat';
      });
      await page.waitForSelector('.boh-ai-frame', { timeout: 10000 });
      const completed = await waitFor(
        async () => {
          const text = await frameText(page);
          return (
            text.includes(SENTINEL) &&
            !(await page.evaluate(
              () => !!document.querySelector('.boh-ai-frame button[aria-label="停止生成"]'),
            ))
          );
        },
        10000,
        150,
      );
      const endState = await page.evaluate(() => ({
        text: document.querySelector('.boh-ai-frame')?.innerText || '',
        started: window.__slowChatStarted,
        aborted: window.__slowChatAborted,
      }));
      check(
        '13C 回 /ai-chat：慢流跑到自然结束（哨兵到达、未断流、未重发）',
        completed &&
          endState.text.includes(SENTINEL) &&
          endState.started === 1 &&
          endState.aborted === 0,
        `started=${endState.started} aborted=${endState.aborted}`,
      );
      const sameNode = await page.evaluate(
        () =>
          !!window.__aichatFrameBeforeLeave &&
          document.querySelector('.boh-ai-frame') === window.__aichatFrameBeforeLeave,
      );
      check(
        '13D 回 /ai-chat 后仍是同一岛 DOM 实例（KeepAlive 缓存生效，非重挂）',
        sameNode,
        `sameNode=${sameNode}`,
      );
      check('13E keepAlive 场景 0 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    } finally {
      await context.close();
    }
  }

  /* ═════════════════ 场景 H：14 全局 AI 岛回答（V2 ephemeral） ═════════════════ */
  {
    console.log('\n=== H · 全局 AI 岛（V2 AgentEngine ephemeral）===');
    const state = createState();
    state.chat = (body) => {
      const messages = body?.payload?.messages || [];
      const lastUser = [...messages].reverse().find((m) => m.role === 'user');
      const hasToolResult = messages.some((m) => m.role === 'tool');
      if (!hasToolResult && String(lastUser?.content || '').includes('商品')) {
        return sseToolCalls([
          { id: 'call_island_card', name: 'site_search', args: { kind: 'product', query: '徽章' } },
        ]);
      }
      return sseText(['八周年庆典在主广场举行，', '本周六下午两点开始。']);
    };
    const { context, page, errors } = await openPage({
      state,
      initScript: () => {
        try {
          localStorage.setItem('boh-home-gate-passed', String(Date.now()));
        } catch {
          /* ignore */
        }
      },
    });
    try {
      await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('#unified-nav-container', { timeout: 30000 });
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }),
        );
      });
      await page.waitForTimeout(600);
      const islandOpen = await page.evaluate(() => {
        const root = document.querySelector('.boh-island-root');
        return !!root?.classList.contains('open') && !!root.querySelector('.boh-card');
      });
      check('14A `/` 唤起 AI 岛', islandOpen);
      if (islandOpen) {
        await page.locator('.boh-answer-input').fill('八周年庆典在哪举行');
        await page.locator('.boh-answer-input').press('Enter');
        const answered = await waitFor(
          async () =>
            (
              await page.evaluate(() => document.querySelector('.boh-answer-text')?.innerText || '')
            ).includes('本周六下午两点开始。'),
          12000,
          150,
        );
        const answerText = await page.evaluate(
          () => document.querySelector('.boh-answer-text')?.innerText || '',
        );
        check(
          '14B 岛用 mock SSE 流式回答（V2 ephemeral，无真实模型）',
          answered && answerText.includes('八周年庆典在主广场举行'),
          answerText.slice(0, 80).replace(/\n/g, ' '),
        );
        // 追问触发 site_search：岛内应渲染站内卡片（与 /ai-chat 共用 CardsBlock）
        await waitFor(async () => !(await page.locator('.boh-foot-stop').count()), 8000, 120);
        await page.locator('.boh-answer-input').fill('看看周边商品');
        await page.locator('.boh-answer-input').press('Enter');
        const cardShown = await waitFor(
          async () => (await page.locator('.boh-ephemeral-cards .boh-card-product').count()) > 0,
          12000,
          150,
        );
        const cardTitle = await page.evaluate(
          () =>
            document.querySelector('.boh-ephemeral-cards .boh-card-product .boh-card-title')
              ?.innerText || '',
        );
        check(
          '14B2 岛内渲染 site_search 站内商品卡片（复用 CardsBlock）',
          cardShown && cardTitle.includes('方块之家徽章'),
          `title=${cardTitle}`,
        );
      }
      check('14C 岛场景 0 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    } finally {
      await context.close();
    }
  }

  /* ═════════════════ 场景 I：14 论坛内联卡 → /ai-chat 打开会话 ═════════════════ */
  {
    console.log('\n=== I · 论坛内联卡交接（/search 博莱克 chip → /ai-chat）===');
    const state = createState();
    const ANSWER_SENTINEL = '论坛里说八周年庆典在主广场举行。';
    state.chat = () => sseText(['论坛里说', '八周年庆典在主广场举行。']);
    const { context, page, errors } = await openPage({ state });
    try {
      await page.goto(`${BASE}/#/search`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('.search-input', { timeout: 30000 });
      await page.waitForTimeout(800);
      await page.locator('.search-chip', { hasText: '博莱克' }).first().click();
      await page.locator('.search-input').fill('八周年庆典');
      await page.locator('.search-input').press('Enter');
      const cardAppeared = await page
        .waitForSelector('.boh-forum-answer', { timeout: 12000 })
        .then(() => true)
        .catch(() => false);
      const answerReady = await waitFor(
        async () =>
          (
            await page.evaluate(
              () => document.querySelector('.boh-forum-answer-text')?.innerText || '',
            )
          ).includes('八周年庆典在主广场举行。'),
        12000,
        150,
      );
      check('14D 论坛内联卡（.boh-forum-answer）流式回答到达哨兵', cardAppeared && answerReady);
      const cta = page.locator('.boh-forum-answer-cta');
      const ctaVisible = await waitFor(
        async () => (await cta.count()) > 0 && cta.first().isVisible(),
        8000,
        120,
      );
      check('14E 回答完成出现「在完整对话页继续聊」出口', ctaVisible);
      if (ctaVisible) {
        await cta.first().click();
        const onAiChat = await waitFor(
          async () => (await page.evaluate(() => location.hash)).startsWith('#/ai-chat'),
          10000,
          150,
        );
        await page.waitForSelector('.boh-ai-frame textarea', { timeout: 15000 });
        const sessionOpened = await waitFor(
          async () => {
            const text = await frameText(page);
            return text.includes('八周年庆典') && text.includes(ANSWER_SENTINEL);
          },
          10000,
          150,
        );
        const openedText = await frameText(page);
        check(
          '14F 点卡片后进 /ai-chat 且该会话被打开（问题与回答可见）',
          onAiChat && sessionOpened && openedText.includes(ANSWER_SENTINEL),
          `hash=${await page.evaluate(() => location.hash)} text=${openedText.slice(0, 100).replace(/\n/g, ' ')}`,
        );
      }
      check('14G 内联卡场景 0 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

console.log(`\n合计 ${pass} PASS / ${fail} FAIL`);
if (fail > 0) {
  console.log(`失败项：\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
