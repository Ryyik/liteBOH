// RETIRED(053): /ai-chat 已换 V2；等价覆盖见 probe-aichat-v2.mjs
/**
 * probe-bolek-slash-commands.mjs — 斜杠命令**执行语义**探针
 *
 * 背景（2026-10-08 用户报障，已复现）：
 *   用户输入 `/cloud` 后，AI 回复「你发送了 /cloud 指令」—— 说明命令被当成**普通文本**发给了模型。
 *   代码勘察（`grep -rn "runSlashCommand" src/`）显示执行逻辑只有 2 个调用点：
 *     ① `BolekMain.vue:171`  菜单项 mousedown
 *     ② `BolekMain.vue:1764` keydown 拦截器里的 Enter（仅菜单开着时）
 *   而发送按钮走的是完全独立的另一条线（`BohComposer.vue:325 emit('send')` → `BolekMain.vue:164`
 *   → `useChatEngine.js:1128 sendMessage`），**零斜杠分支** ⇒ 点发送键必然把字面量发给模型。
 *
 * ⚠️ **本探针是「判据」不是「回归」**：在当前代码上**预期红**（见 §预期状态）。
 *   修复（`docs/reports/2026-10/2026-10-08-博莱克对齐Codex优化方案与斜杠命令修复.md` §3）之后应转全绿。
 *   为什么现在就落成探针：判据必须能随仓库重跑 —— 只放在 gitignored 的 `output/` 里等于跑不了。
 *
 * ⚠️ 原 `probe-bolek-composer.mjs` 的 A8 **只断言菜单里的文案存在**、从未点过任何命令项
 *   （`grep -c "boh-slash-item" scripts/probes/probe-bolek-composer.mjs` → 0），
 *   也从未验证命令是否真的执行 —— 这正是「22 条断言全绿、功能却不可用」的原因。
 *   本探针补的就是这一层：**只断言「命令被执行」与「字面量没进模型」**。
 *
 * 三个场景：
 *   A 桌面 1440×900 —— 发送键 / 带参数 / 未知命令
 *   B 竖屏 390×844 + hasTouch —— 移动端（Enter 语义被接管，只剩发送键一条路）
 *   C 桌面 Work 形态 —— 空态建议卡（UI 主动填入 `/cloud …`，教出的用法本身就走漏）
 *
 * 用法（dev server 需在 5173；脚本自带登录注入，不需要真账号）：
 *   node scripts/probes/probe-bolek-slash-commands.mjs
 *   BASE=http://[::1]:5173 node scripts/probes/probe-bolek-slash-commands.mjs
 *
 * 反证（修复后必须做，否则不算自证）：
 *   · 把 `handleSend` 里的斜杠分支删掉 → A1 / A3 / A4 / B1 必红；
 *   · 把「剥掉命令字」改成原样透传 → A3 必红；
 *   · 把 `unknown` 分支改成放行 → A4 必红；
 *   · 把 `.boh-flags` 的 `v-if` 改 false（或撤掉 `toggleComposerFlag` 的某个 id 映射）
 *     → A1b / A1c / A1d / A1e / B1b 必红（开关芯片反馈与「可删除」手感全链，2026-10-16 增）；
 *   · 把 `.boh-slash` 的 `max-height` 改回单条 `calc(100vh - 120px)`（去掉
 *     `--boh-slash-top` 上限）→ B3 的 `top >= 0` 必红（竖屏空态下实测 top = −304）；
 *   · 把 `@media (hover: none)` 的 `min-height: 44px` 删掉 → B3 的 `itemH >= 44` 必红（掉到 ~43.8）；
 *   · 把 `::-webkit-scrollbar { display: none }` + `scrollbar-width: none` 删掉
 *     → B3 的 `scrollbarWidth === 'none'` 必红。
 *     ⚠️ 判据必须是 CSS 属性，**不能量布局宽度**：headless Chrome 的 overlay 滚动条不占宽度，
 *        `offsetWidth - clientWidth` 在有/无滚动条两种状态下都是「两侧边框」（实测都是 2）⇒ 假绿。
 *
 * 环境事实（本仓踩过的坑，照抄）：
 *   · Playwright 必须 `channel: 'chrome'` + 三个 proxy 参数（否则连不上 dev server）；
 *   · dev server 只监听 IPv6（`http://[::1]:5173`），`localhost` 在某些环境解析到 IPv4 会失败；
 *   · 一个 browser + 每场景新 context；mock 必须回 `Content-Range`（本探针不查列表，无需）；
 *   · 伪造登录注入 pinia，**不要**种 `sb-*-auth-token`。
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://[::1]:5173';
const PROBE_UID = '00ac36b4-6594-440f-a9c1-38b7bd47ee8b';

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail: String(detail || '').slice(0, 240) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

const SEL = {
  input: '.boh-composer-input',
  send: '.boh-send',
  slash: '.boh-slash',
  slashItem: '.boh-slash-item',
  userBubble: '.boh-msg.is-user .boh-bubble',
  webToggle: '.boh-cp-icon',
};

/**
 * 输入/发送的宿主在 2026-12-13 之后有**两种**：
 *   · 空态 = React 岛（`textarea.bohx-input` + `button.bohx-send`）；
 *   · 消息态 = Vue 输入区（`.boh-composer-input` + `.boh-send`，空态下 `display:none`）。
 * ⇒ 每次动作时现场解析，不要缓存选择器（发完第一条消息宿主就换了）。
 * ⚠️ 判可见性用 `checkVisibility()`（岛隐藏时节点仍在 DOM，`querySelector` 会撒谎）。
 */
const isIslandActive = (page) =>
  page.evaluate(
    // ⚠️ `checkVisibility()` 默认**不查 visibility**（`visibilityProperty` 是 opt-in）——
    //    岛未接管时 `.boh-home` 是 `visibility: hidden`，不传这个选项会读成「可见」。
    () => !!document.querySelector('.bohx-input')?.checkVisibility({ visibilityProperty: true }),
  );

const fillComposer = async (page, text) => {
  await page.fill((await isIslandActive(page)) ? '.bohx-input' : SEL.input, text);
};

const sendComposer = async (page) => {
  await page.locator((await isIslandActive(page)) ? '.bohx-send' : SEL.send).click();
};

/**
 * 播种一条已完成会话 ⇒ 页面直接进「消息态」，Vue 输入区（胶囊 / 斜杠菜单 / tag 反馈）可见。
 * ⚠️ 本探针断的是**命令执行语义**（Vue 壳的唯一闸门），不是空态外观 ——
 *    空态由 React 岛接管后没有斜杠菜单与 tag 反馈，故这里走消息态。
 */
const seedSession = async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'boh_chat_sessions',
      JSON.stringify([
        {
          title: '探针：斜杠命令',
          pinned: false,
          timestamp: Date.now(),
          messages: [
            { role: 'user', content: '你好' },
            { role: 'assistant', content: '你好，这里是博莱克。' },
          ],
        },
      ]),
    );
  });
};

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

/**
 * 本探针**不调用真实模型**：拦截 `api-key-vault`，把凡是带 `payload.messages` 的请求
 * 记进 `chatReqs`（这就是「哪些内容真的进了模型」的唯一可信来源 —— 读气泡只能证明
 * 消息落了 UI，读请求体才能证明它到了模型），然后一律回失败。
 */
/**
 * 模式清单 mock（`list_public_bolek_modes`）。
 * ⚠️ 必填 `model_id`：`normalizeBolekModelConfigRow` 会把缺 model_id 的行整条丢掉
 *    ⇒ `availableModels` 为空 ⇒ `callModelStream` 直接抛「Model not found」，
 *    请求根本没发出去（本探针会读成 chat请求=0，且**看起来像被测代码坏了**）。
 *    不 mock 的后果就是「线上 RPC 通的时候绿、网络一抖就红」—— 判据必须是可复现的。
 */
const MOCK_MODES = [
  {
    id: 'fast',
    mode_id: 'fast',
    model_id: 'deepseek-ai/DeepSeek-V3',
    name: 'Fast',
    display_name: 'Fast',
    tagline: '极速响应',
    min_tier: 'free',
    status: 'active',
    sort_order: 10,
    quota_multiplier: 1,
  },
];

const mockModeConfig = async (page) => {
  await page.route('**/rest/v1/rpc/list_public_bolek_modes*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_MODES),
    });
  });
};

const installModelSpy = async (page, chatReqs) => {
  await mockModeConfig(page);
  await page.route('**/functions/v1/api-key-vault**', async (route) => {
    let body = {};
    try {
      body = route.request().postDataJSON() || {};
    } catch {
      body = {};
    }
    if (body?.payload?.messages) chatReqs.push(body);

    if (body?.action === 'quota-status') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: { usedTokens: 1000, tokenLimit: 100000, webSearchUsed: 0, webSearchLimit: 10 },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, message: '探针环境不调用真实模型' }),
    });
  });
};

const injectAuth = async (page) => {
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(600);
  await page.evaluate((uid) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const auth = pinia.state.value.auth;
    auth.isLoggedIn = true;
    if (auth.userInfo) Object.assign(auth.userInfo, { username: 'probe_user', id: uid });
  }, PROBE_UID);
  await page.waitForTimeout(600);
};

/** 只有「带 payload.messages 的请求」才算模型调用（quota-status 等不算） */
const chatCount = (chatReqs) => chatReqs.filter((r) => r?.payload?.messages).length;

/**
 * 轮询等待「模型调用到达且连发停止」（2026-10-19）。
 *
 * 为什么不用固定 waitForTimeout(1400)：官方记忆开关合并了论坛搜索与社区知识后，
 * **每条消息**固定跑三路站内检索（论坛 getPosts + 官方/公共记忆两次向量检索），
 * 检索完才会发 chat 请求。探针环境这些调用打到真 supabase（401 / CORS / QUIC 慢失败），
 * 实测 chat 在点击后 ~2.7s 才到 —— 固定 1400ms 必假红。与仓纪律一致：禁固定 tick。
 *
 * 为什么「到第一个就返回」也不够：探针 mock 对 chat 回 ok:false ⇒ 引擎毫秒级连发 3 次
 * （重试链），只等第一个会把第 2、3 个漏进**下一条断言的窗口**（A3 曾因此误计成 2）。
 * ⇒ 等到计数 1s 无增长再返回。
 */
const waitForChatRequest = async (chatReqs, timeoutMs = 15000) => {
  const QUIET_MS = 1000;
  const deadline = Date.now() + timeoutMs;
  let seen = 0;
  let lastChange = Date.now();
  while (Date.now() < deadline) {
    const count = chatReqs.filter((r) => r?.payload?.messages).length;
    if (count !== seen) {
      seen = count;
      lastChange = Date.now();
    }
    if (seen > 0 && Date.now() - lastChange >= QUIET_MS) return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
};

/** 取「送进模型的最后一条 user 消息」的 <task> 段（BOH 的 prompt 装配格式） */
const lastTaskSegment = (chatReqs) => {
  const hit = chatReqs.find((r) => r?.payload?.messages);
  if (!hit) return null;
  const lastUser = [...hit.payload.messages].reverse().find((m) => m.role === 'user');
  const content = String(lastUser?.content || '');
  const m = content.match(/<task>([\s\S]*?)<\/task>/);
  return (m ? m[1] : content).trim();
};

const isSlashMenuOpen = (page) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return !!el && getComputedStyle(el).display !== 'none';
  }, SEL.slash);

const bubbleTexts = (page) =>
  page.evaluate(
    (sel) => [...document.querySelectorAll(sel)].map((n) => n.textContent.trim()),
    SEL.userBubble,
  );

/** 开关 tag 反馈（2026-10-16 用户口径）：输入框里 `.boh-flags` 的 tag 文案列表 */
const flagsOf = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.boh-flags .boh-flag')].map((n) => n.textContent.trim()),
  );

// ===================== 场景 A：桌面 1440×900 =====================
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const chatReqs = [];
  await installModelSpy(page, chatReqs);

  await seedSession(page);
  await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
  await injectAuth(page);
  await page.waitForSelector(SEL.input, { timeout: 20000 });
  await page.waitForTimeout(700);

  // 开关 tag 反馈的初始态（2026-10-16 用户口径）：默认开启的站内知识总开关（标签见 A1b）
  const flags0 = await flagsOf(page);
  // 播种会话 ⇒ 已有气泡；/web 的判据随之从「一个气泡都没有」改成「没有新增气泡」
  const bubbles0 = (await bubbleTexts(page)).length;

  // ── A1 点发送键：`/web` 应**本地执行**（开联网），而不是把 "web" 当消息发出去 ──
  chatReqs.length = 0;
  await fillComposer(page, '/web');
  await page.waitForTimeout(400);
  const menuBeforeSend = await isSlashMenuOpen(page);
  await sendComposer(page);
  await page.waitForTimeout(1400);
  const webOn = await page.evaluate(
    (sel) => document.querySelector(sel)?.classList.contains('is-on') || false,
    SEL.webToggle,
  );
  const a1Bubbles = await bubbleTexts(page);
  check(
    'A1 点发送键执行 /web（不把字面量发给模型，且联网真的打开）',
    chatCount(chatReqs) === 0 && webOn && a1Bubbles.length === bubbles0,
    `菜单=${menuBeforeSend} chat请求=${chatCount(chatReqs)} 联网on=${webOn} 气泡=${a1Bubbles.length}/${bubbles0}`,
  );

  // ── A1b 开关 tag 反馈（2026-10-16 用户口径）：/web 后「联网搜索」tag 出现，
  //        且默认开启的站内知识总开关同框；初始态不该出现未开的「联网搜索」──
  // ⚠️ 2026-10-20 用户口径把 `/memory` 的标签定为「博莱克社区知识库」
  //    （真源 `bolek-slash-commands.js` 的 `/memory` label），旧断言的「官方记忆」已作废。
  const MEMORY_FLAG = '博莱克社区知识库';
  const flags1 = await flagsOf(page);
  check(
    `A1b switch tag 反馈（默认「${MEMORY_FLAG}」在；/web 后「联网搜索」出现）`,
    flags0.includes(MEMORY_FLAG) &&
      !flags0.includes('联网搜索') &&
      flags1.includes('联网搜索') &&
      flags1.includes(MEMORY_FLAG),
    `初始=${JSON.stringify(flags0)} 之后=${JSON.stringify(flags1)}`,
  );

  // ── A1c tag 不挡打字（用户口径：「然后用户可以继续打字」）──
  await fillComposer(page, '继续打字不冲突');
  await page.waitForTimeout(250);
  const typedValue = await page.evaluate(
    (sel) => document.querySelector(sel)?.value || '',
    SEL.input,
  );
  const flags2 = await flagsOf(page);
  check(
    'A1c tag 出现后仍可继续输入（值正确，tag 保持）',
    typedValue === '继续打字不冲突' && flags2.includes('联网搜索'),
    `value=${JSON.stringify(typedValue)} flags=${JSON.stringify(flags2)}`,
  );

  // ── A1d 点击 chip 可删除（用户口径：「可以删除的那种感觉」）：点「联网搜索」的 ×
  //        ⇒ chip 消失 + 联网开关真的关掉（globe 不再 is-on）+ 输入框文字不受影响 ──
  await page.evaluate(() => {
    const chips = [...document.querySelectorAll('.boh-flags .boh-flag')];
    const hit = chips.find((n) => n.textContent.includes('联网搜索'));
    hit?.click();
  });
  await page.waitForTimeout(350);
  const flags3 = await flagsOf(page);
  const webOffAfterChip = await page.evaluate(
    (sel) => !document.querySelector(sel)?.classList.contains('is-on'),
    SEL.webToggle,
  );
  const valueAfterChip = await page.evaluate(
    (sel) => document.querySelector(sel)?.value || '',
    SEL.input,
  );
  check(
    'A1d 点 chip × 删除（联网搜索 chip 消失 + 开关关闭 + 文字不受影响）',
    !flags3.includes('联网搜索') && webOffAfterChip && valueAfterChip === '继续打字不冲突',
    `flags=${JSON.stringify(flags3)} webOff=${webOffAfterChip} value=${JSON.stringify(valueAfterChip)}`,
  );

  // ── A1e 空输入框按 Backspace = 删最右 chip（chip 输入的通用手感）──
  await fillComposer(page, '');
  await page.waitForTimeout(250);
  const beforeBackspace = await flagsOf(page);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(350);
  const afterBackspace = await flagsOf(page);
  check(
    `A1e 空输入框按 Backspace 删除最右 chip（${MEMORY_FLAG} 被移除）`,
    beforeBackspace.length > 0 && afterBackspace.length === beforeBackspace.length - 1,
    `前=${JSON.stringify(beforeBackspace)} 后=${JSON.stringify(afterBackspace)}`,
  );

  // ── A2 带参数：`/cloud 素材盘点成表格` ⇒ 应剥掉命令字，只把参数当消息发 ──
  chatReqs.length = 0;
  await fillComposer(page, '');
  await page.waitForTimeout(300);
  await fillComposer(page, '/cloud 素材盘点成表格');
  await page.waitForTimeout(400);
  const a2Menu = await isSlashMenuOpen(page);
  await page.keyboard.press('Enter');
  await waitForChatRequest(chatReqs);
  const a2Task = lastTaskSegment(chatReqs);
  check(
    'A2 带参数 /cloud 剥掉命令字（送进模型的 <task> 不含 "/cloud"）',
    chatCount(chatReqs) > 0 &&
      !!a2Task &&
      !a2Task.includes('/cloud') &&
      a2Task.includes('素材盘点'),
    `菜单=${a2Menu} chat请求=${chatCount(chatReqs)} <task>=${JSON.stringify(a2Task)}`,
  );

  // ── A3 未知命令：不应静默当普通文本发出去（否则未来加命令时必然再漏入口） ──
  chatReqs.length = 0;
  await fillComposer(page, '');
  await page.waitForTimeout(300);
  await fillComposer(page, '/zzz-not-a-command');
  await page.waitForTimeout(400);
  await sendComposer(page);
  await page.waitForTimeout(1400);
  const a3Task = lastTaskSegment(chatReqs);
  check(
    'A3 未知命令不静默放行（chat 请求 0）',
    chatCount(chatReqs) === 0,
    `chat请求=${chatCount(chatReqs)} <task>=${JSON.stringify(a3Task)}`,
  );

  // ── A4 护栏不误伤：普通消息里含 "/" 仍要正常发出 ──
  chatReqs.length = 0;
  await fillComposer(page, '');
  await page.waitForTimeout(300);
  await fillComposer(page, '路径是 /user-space?tab=posts 怎么走');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await waitForChatRequest(chatReqs);
  const a4Task = lastTaskSegment(chatReqs);
  check(
    'A4 非命令输入的 "/" 不被误判（含 "/" 的普通消息正常发出）',
    chatCount(chatReqs) > 0 && !!a4Task && a4Task.includes('user-space'),
    `chat请求=${chatCount(chatReqs)} <task>=${JSON.stringify(a4Task)}`,
  );

  await ctx.close();
}

// ===================== 场景 B：竖屏 390×844 + 触屏 =====================
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const chatReqs = [];
  await installModelSpy(page, chatReqs);

  await seedSession(page);
  await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
  await injectAuth(page);
  await page.waitForSelector(SEL.input, { timeout: 20000 });
  await page.waitForTimeout(700);

  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const bBubbles0 = (await bubbleTexts(page)).length;

  // ── B1 触屏上没有 Enter 可用（COARSE 下 handleEnter 直接 return）⇒ 发送键是唯一路径，
  //       它必须执行命令，否则移动端 / 命令彻底不可用 ──
  chatReqs.length = 0;
  await fillComposer(page, '/web');
  await page.waitForTimeout(400);
  const b1Menu = await isSlashMenuOpen(page);
  await sendComposer(page);
  await page.waitForTimeout(1400);
  const b1WebOn = await page.evaluate(
    (sel) => document.querySelector(sel)?.classList.contains('is-on') || false,
    SEL.webToggle,
  );
  const b1Bubbles = await bubbleTexts(page);
  check(
    'B1 触屏：点发送键执行 /web（移动端唯一可用路径）',
    coarse && chatCount(chatReqs) === 0 && b1WebOn && b1Bubbles.length === bBubbles0,
    `coarse=${coarse} 菜单=${b1Menu} chat请求=${chatCount(chatReqs)} 联网on=${b1WebOn} 气泡=${b1Bubbles.length}/${bBubbles0}`,
  );

  // ── B1b 竖屏 tag 反馈：可见、不横向溢出（390px 下多个 tag 必须折行而非撑破）──
  const bFlags = await flagsOf(page);
  const bOverflow = await page.evaluate(() => {
    const el = document.querySelector('.boh-flags');
    return el ? el.scrollWidth - el.clientWidth : 0;
  });
  check(
    'B1b 竖屏：tag 反馈可见且不横向溢出',
    bFlags.includes('联网搜索') && bOverflow <= 1,
    `flags=${JSON.stringify(bFlags)} overflow=${bOverflow}`,
  );

  // ── B2 触屏 + 带参数：菜单必关（含空格）⇒ 同样只能靠发送键，必须剥前缀 ──
  //    （合并开关后每条消息跑三路站内检索，chat 请求用轮询等 —— 见 waitForChatRequest）
  chatReqs.length = 0;
  await fillComposer(page, '');
  await page.waitForTimeout(300);
  await fillComposer(page, '/cloud 素材盘点成表格');
  await page.waitForTimeout(400);
  await sendComposer(page);
  await waitForChatRequest(chatReqs);
  const b2Task = lastTaskSegment(chatReqs);
  check(
    'B2 触屏：带参数命令剥掉命令字',
    chatCount(chatReqs) > 0 &&
      !!b2Task &&
      !b2Task.includes('/cloud') &&
      b2Task.includes('素材盘点'),
    `chat请求=${chatCount(chatReqs)} <task>=${JSON.stringify(b2Task)}`,
  );

  // ── B3 触屏几何（2026-10-11 紧凑档）────────────────────────────────────────
  //     竖屏 390 是斜杠菜单**唯一有真触屏**的档：紧凑档把行高压到 ~43.8px 会跌破 44px
  //     触控推荐值 ⇒ `@media (hover: none)` 里补 `min-height: 44px`，这条断言就是它的守卫。
  //     顺带锁「不越出视口」（`--boh-slash-top` 上限在竖屏同样要生效）与「无滚动条」。
  await fillComposer(page, '');
  await page.waitForTimeout(300);
  await fillComposer(page, '/');
  await page.waitForTimeout(400);
  const b3Geo = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el || getComputedStyle(el).display === 'none') return null;
    const r = el.getBoundingClientRect();
    const items = [...el.querySelectorAll('.boh-slash-item')];
    return {
      w: Math.round(r.width),
      top: Math.round(r.top),
      left: Math.round(r.left),
      right: Math.round(r.right),
      itemH: Math.round(Math.max(...items.map((n) => n.getBoundingClientRect().height)) * 10) / 10,
      rows: items.length,
      // ⚠️ 「无滚动条」读 CSS 属性而不是布局宽度：overlay 滚动条不占宽度，
      //    `offsetWidth - clientWidth` 在有/无滚动条两种状态下都是「两侧边框」⇒ 量宽度是假绿。
      scrollbarWidth: getComputedStyle(el).scrollbarWidth,
      vw: window.innerWidth,
    };
  }, SEL.slash);
  check(
    'B3 触屏几何（行高补回 44px / 不越出视口 / 无滚动条）',
    !!b3Geo &&
      b3Geo.rows > 0 &&
      b3Geo.itemH >= 44 &&
      b3Geo.top >= 0 &&
      b3Geo.left >= 0 &&
      b3Geo.right <= b3Geo.vw &&
      b3Geo.w <= 420 &&
      b3Geo.scrollbarWidth === 'none',
    JSON.stringify(b3Geo),
  );

  await ctx.close();
}

// ===================== 场景 C：Work 形态空态建议卡 =====================
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const chatReqs = [];
  await installModelSpy(page, chatReqs);

  await page.goto(`${BASE}/#/ai-chat`, { waitUntil: 'load' });
  await injectAuth(page);
  // 空态输入框是岛内的 `.bohx-input`（Vue 输入框此时 `display:none`）
  await page.waitForSelector('.bohx-input', { timeout: 20000 });
  await page.waitForTimeout(700);

  // ── C1 空态不再有建议卡（2026-10-11 重做，用户口径「按图全删」）────────────
  //    这条原来验的是「Work 形态第 4 张卡带 `/cloud` 前缀，点击后必须剥掉命令字」。
  //    卡片既然下线，那条**教学风险**（UI 用一张带命令前缀的卡暗示一种用户不知道的用法）
  //    也就没有载体了 —— 现在要锁的是「建议卡这个载体不再回来」。
  //    带参数命令的剥离仍由 B2（触屏）/ A4（桌面）两条覆盖，能力没丢。
  //    ⚠️ 2026-12-13：空态已换成 React 岛（虚影字被 `:has(> .boh-home.is-on)` 摘成
  //    `display:none`）⇒ 本条的第三半「虚影字在场」改成「空态由岛接管」。
  const emptyStateShape = await page.evaluate(() => {
    const home = document.querySelector('.boh-home');
    const ghost = document.querySelector('.boh-empty__ghost');
    return {
      hasSuggestions: !!document.querySelector('.boh-empty__suggestions'),
      cardCount: document.querySelectorAll('.boh-empty__suggestions button').length,
      islandOn: !!home?.classList.contains('is-on'),
      islandVisible: home ? getComputedStyle(home).visibility === 'visible' : false,
      islandInput: !!document.querySelector('textarea.bohx-input'),
      ghostDisplay: ghost ? getComputedStyle(ghost).display : '(无节点)',
    };
  });
  check(
    'C1 空态：建议卡整块下线（卡数 0）+ 空态由 React 岛接管',
    !emptyStateShape.hasSuggestions &&
      emptyStateShape.cardCount === 0 &&
      emptyStateShape.islandOn &&
      emptyStateShape.islandVisible &&
      emptyStateShape.islandInput,
    JSON.stringify(emptyStateShape),
  );

  await ctx.close();
}

await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length) {
  console.log('\n失败项（**修复前预期红**，见文件头说明）：');
  for (const f of failed) console.log(`  · ${f.name}\n    ${f.detail}`);
  process.exitCode = 1;
}
