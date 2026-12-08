/**
 * probe-rich-input-sticker — 富文本输入框（发帖器）两条回归的端到端探针。
 *
 *  A. 空行塌陷（论坛加猫之后详情页回车两次只剩一行）：
 *     在真实发帖器里打「第一行 ⏎ ⏎ 第二行」，模型必须是 "第一行\n\n第二行"，
 *     且 DOM 里出现 Chrome 的空块 `<div><br>`（证明走的就是那条块级路径）。
 *  B. 删猫要按很多次：
 *     B1 点中表情图 → 按一次 Delete 必须整张删掉；
 *     B2 光标紧贴表情图 → 按一次 Backspace 必须整张删掉。
 *
 * 反证：`git stash push -- src/components/forum/StickerRichInput.vue src/utils/rich-input-text.js`
 * 后重跑，A2 / B1 / B2 必须转红。
 *
 * 运行（仓库根，需先起 dev server）：node scripts/probes/probe-rich-input-sticker.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://localhost:5173';

let passed = 0;
let failed = 0;
const assert = (name, ok, detail = '') => {
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.message).slice(0, 200)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160));
});

await page.addInitScript(() => {
  try {
    window.localStorage.setItem('boh-home-gate-passed', String(Date.now()));
  } catch {
    /* ignore */
  }
});

const injectLogin = async (uid) => {
  await page
    .waitForFunction(
      () => {
        const p = document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia;
        return p && p.state.value.auth.isInitialized === true;
      },
      null,
      { timeout: 15000 },
    )
    .catch(() => {});
  for (let i = 0; i < 6; i += 1) {
    await page.evaluate(
      ({ uid }) => {
        const auth =
          document.querySelector('#app').__vue_app__.config.globalProperties.$pinia.state.value
            .auth;
        auth.isLoggedIn = true;
        const info = { id: uid, username: 'probe', role: 'user', points: 1024 };
        if (auth.userInfo && typeof auth.userInfo === 'object') Object.assign(auth.userInfo, info);
        else auth.userInfo = info;
      },
      { uid },
    );
    await page.waitForTimeout(420);
    const ok = await page.evaluate(
      () =>
        !!document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia?.state.value
          .auth.userInfo?.id,
    );
    if (ok) return true;
  }
  return false;
};

const UID = '11111111-2222-4333-8444-555555555555';

/** 每个场景都从干净首页重来：重载 → 伪造登录 → 打开竖屏发帖器。 */
const freshComposer = async () => {
  if (page.url().startsWith('http')) {
    await page.reload({ waitUntil: 'domcontentloaded' });
  } else {
    await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  }
  await page.waitForTimeout(1300);
  await injectLogin(UID);
  await page.waitForTimeout(300);
  await page.click('.mobile-compose-fab');
  await page.waitForSelector('.rich-input', { timeout: 8000 });
  await page.waitForTimeout(350);
  // 防御性清空（万一有草稿回填）
  await page.evaluate(() => {
    const el = document.querySelector('.rich-input');
    if (!el) return;
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    document.execCommand('delete');
  });
  await page.waitForTimeout(120);
};

const focusEditor = () =>
  page.evaluate(() => {
    const el = document.querySelector('.rich-input');
    el?.__vueParentComponent?.exposed?.focus?.();
  });

const readModel = () =>
  page.evaluate(() => {
    const el = document.querySelector('.rich-input');
    return el?.__vueParentComponent?.props?.modelValue ?? null;
  });

const waitModel = async (pred, timeout = 2500) => {
  const end = Date.now() + timeout;
  let last = null;
  while (Date.now() < end) {
    last = await readModel();
    if (pred(last)) return last;
    await page.waitForTimeout(80);
  }
  return last;
};

// ── 场景 A：空行不塌陷 ──
console.log('\n[A] 空行不塌陷');
await freshComposer();
const stageA = await page.evaluate(() => {
  const el = document.querySelector('.rich-input');
  return !!el && el.getAttribute('contenteditable') === 'true';
});
assert('A1 舞台：发帖器富文本输入框可编辑', stageA);

await focusEditor();
await page.keyboard.type('第一行');
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await page.keyboard.type('第二行');
const modelA = await waitModel((m) => m === '第一行\n\n第二行', 2500);
assert('A2 回车两次 → 模型保留空行', modelA === '第一行\n\n第二行', JSON.stringify(modelA));
const domEmptyBlock = await page.evaluate(() => !!document.querySelector('.rich-input div > br'));
assert('A3 DOM 出现 Chrome 空块 <div><br>（走块级换行路径）', domEmptyBlock);

// ── 场景 B1：点中表情 → 一次 Delete ──
console.log('\n[B1] 点中表情 → 一次 Delete');
await freshComposer();
await focusEditor();
await page.keyboard.type('前面文字');
await page.evaluate(() =>
  document.querySelector('.rich-input').__vueParentComponent.exposed.insertSticker('07'),
);
await page.waitForTimeout(150);
await page.keyboard.type('后面文字');
await page.waitForTimeout(200);
const countBefore = await page.evaluate(
  () => document.querySelectorAll('.rich-input .rich-input__sticker').length,
);
assert('B1 舞台：已插入 1 张表情', countBefore === 1, `count=${countBefore}`);

await page.click('.rich-input .rich-input__sticker');
const selState = await page.evaluate(() => {
  const sel = window.getSelection();
  const img = document.querySelector('.rich-input .rich-input__sticker');
  if (!sel || !sel.rangeCount || !img) return { ok: false };
  const r = sel.getRangeAt(0);
  const idx = Array.prototype.indexOf.call(img.parentNode.childNodes, img);
  return {
    ok: !r.collapsed && r.startContainer === img.parentNode && r.startOffset === idx,
  };
});
assert('B2 点表情后整张被选中（collapsed=false）', selState.ok, JSON.stringify(selState));

await page.keyboard.press('Delete');
await page.waitForTimeout(200);
const after1 = await page.evaluate(() => ({
  count: document.querySelectorAll('.rich-input .rich-input__sticker').length,
  model: document.querySelector('.rich-input').__vueParentComponent.props.modelValue,
}));
assert(
  'B3 点猫后按一次 Delete → 表情消失',
  after1.count === 0 && !String(after1.model).includes('[[cat:07]]'),
  JSON.stringify(after1),
);

// ── 场景 B2：光标紧贴表情 → 一次 Backspace ──
console.log('\n[B2] 光标紧贴表情 → 一次 Backspace');
await freshComposer();
await focusEditor();
await page.keyboard.type('AB');
await page.evaluate(() => {
  const el = document.querySelector('.rich-input');
  el.__vueParentComponent.exposed.insertSticker('07');
  // 把光标放到「图片」与「自动空格」之间（图片后一位）
  const img = el.querySelector('.rich-input__sticker');
  const parent = img.parentNode;
  const idx = Array.prototype.indexOf.call(parent.childNodes, img);
  const r = document.createRange();
  r.setStart(parent, idx + 1);
  r.collapse(true);
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(r);
});
await page.waitForTimeout(150);
await page.keyboard.press('Backspace');
await page.waitForTimeout(200);
const after2 = await page.evaluate(() => ({
  count: document.querySelectorAll('.rich-input .rich-input__sticker').length,
  model: document.querySelector('.rich-input').__vueParentComponent.props.modelValue,
}));
assert(
  'B4 光标紧贴表情按一次 Backspace → 表情消失且不留多余空格',
  after2.count === 0 && after2.model === 'AB',
  JSON.stringify(after2),
);

console.log(`\nRESULT: ${passed} pass / ${failed} fail`);
if (errors.length) console.log('页面错误：\n' + errors.slice(0, 6).join('\n'));
await browser.close();
process.exit(failed > 0 ? 1 : 0);
