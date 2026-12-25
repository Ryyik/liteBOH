/**
 * 键盘 inset 全链路探针（2026-09-24，2026-12-25 更新口径）
 *
 * 验证目标（桌面 Chrome 无法真弹键盘，用 mock visualViewport 模拟「键盘占 300px」）：
 *   1. main.js 的 initKeyboardInset() 已接线：mock 后 dispatch resize，
 *      documentElement 应写入 --kb-inset: 300px；
 *   2. CSS 消费生效（动态）：发帖遮罩 .mobile-composer-overlay 的当前契约是
 *      「高度恒为 100dvh + padding-bottom 吃 --kb-inset」（2026-10-01 修：不能减高度，
 *      否则 --kb-inset 偏大时遮罩只剩半屏）⇒ 断言 padding-bottom 随 0→300 增加 300，
 *      且高度保持 100dvh 不缩；
 *   3. CSS 消费存在（静态）：dist-check 的 CSS 产物里必须仍有
 *      calc(100dvh - var(--kb-inset, 0px)) 消费者（如 BohIsland），且
 *      .mobile-composer-overlay 规则块同时含 height:100dvh + padding-bottom:var(--kb-inset,0px)。
 *      （.bolek-page 是已退休的 Bolek V1 宿主，不再作为断言对象）
 *      规则按内容遍历 DIST 全部 CSS 定位，不猜 `ForumMain-*.css` 文件名；动态注入用的就是
 *      命中契约的那份文本，找不到则动态断言直接失败。
 *
 * 用法：先起 preview（`vite preview --outDir dist-check --port 4180`），再
 *      `node scripts/probes/probe-keyboard-inset.mjs`
 *      换端口用 `PROBE_BASE=http://[::1]:4191/ node scripts/probes/probe-keyboard-inset.mjs`
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist-check');
const BASE = process.env.PROBE_BASE || 'http://[::1]:4180/';
const KB = 300;

const result = { pass: true, checks: [] };
const check = (name, ok, detail) => {
  result.checks.push({ name, ok, detail });
  if (!ok) result.pass = false;
};

// ---- 产物 CSS 扫描（静态断言 + 动态注入的候选定位）----
// 不再按 `ForumMain-*.css` 文件名猜：CSS 归属哪个 chunk 随构建变化，按内容找唯一真源。
const cssFiles = [];
const walkCss = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walkCss(p);
    else if (entry.name.endsWith('.css')) cssFiles.push(p);
  }
};
walkCss(DIST);

const cssNeedle = 'calc(100dvh - var(--kb-inset, 0px))';
const OVERLAY_RULE_RE = /([^{}]*\.mobile-composer-overlay[^{}]*)\{([^{}]*)\}/g;
// 压缩器会把 var(--kb-inset, 0px) 归一成 var(--kb-inset,0)
const hasOverlayContract = (body) =>
  /height:\s*100dvh/.test(body) && /padding-bottom:\s*var\(--kb-inset,\s*0(?:px)?\)/.test(body);

let calcFiles = 0;
let overlayHasContract = false;
let overlayCssFile = null;
let overlayCssText = '';
for (const p of cssFiles) {
  const text = readFileSync(p, 'utf8');
  if (text.includes(cssNeedle)) calcFiles += 1;
  if (!text.includes('.mobile-composer-overlay')) continue;
  if (![...text.matchAll(OVERLAY_RULE_RE)].some((m) => hasOverlayContract(m[2]))) continue;
  overlayHasContract = true;
  if (!overlayCssFile) {
    overlayCssFile = p;
    overlayCssText = text;
  }
}

try {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(() => Boolean(document.querySelector('#app')?.children.length), null, {
    timeout: 15000,
  });

  // ---- 1. mock visualViewport：键盘占 300px ----
  const insetVar = await page.evaluate(async (kb) => {
    const fake = {
      height: window.innerHeight - kb,
      width: window.innerWidth,
      offsetTop: 0,
      offsetLeft: 0,
      pageLeft: 0,
      pageTop: 0,
      scale: 1,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return true;
      },
    };
    Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true });
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return document.documentElement.style.getPropertyValue('--kb-inset').trim();
  }, KB);
  check('initKeyboardInset 写入 --kb-inset', insetVar === `${KB}px`, `实际值: "${insetVar}"`);

  // ---- 2. 动态测量：发帖 overlay 用 padding-bottom 吃 --kb-inset ----
  // overlay CSS 在懒加载 chunk 里，但 /forum 有登录守卫，未登录拿不到 chunk——
  // 直接注入产物 CSS 文本验证行为（静态断言另行确认规则存在于产物）。
  // 候选文件由上方「含 .mobile-composer-overlay 且规则块满足契约」的内容扫描定位。
  // 2026-12-25 起 replies-responsive.css 改为全局单源（.mobile-composer-overlay
  // 为唯一根，规则不再带 data-v）；仍保留「若产物带 scope 属性则一并补上」的兼容逻辑。
  if (overlayCssFile) {
    const cssText = overlayCssText;
    const scopeMatch = /\.mobile-composer-overlay\[data-v-([a-f0-9]+)\]/.exec(cssText);
    await page.addStyleTag({ content: cssText });
    const scopeAttr = scopeMatch ? `data-v-${scopeMatch[1]}` : '';
    const d = await page.evaluate((attrs) => {
      const probe = document.createElement('div');
      probe.className = 'mobile-composer-overlay';
      if (attrs) probe.setAttribute(attrs, '');
      probe.style.cssText = 'left:-9999px;top:0;'; // 保留规则里的 position:fixed
      document.body.appendChild(probe);
      const read = () => {
        const cs = getComputedStyle(probe);
        return {
          h: Math.round(probe.getBoundingClientRect().height),
          pb: Math.round(parseFloat(cs.paddingBottom) || 0),
        };
      };
      document.documentElement.style.setProperty('--kb-inset', '0px');
      const noKb = read();
      document.documentElement.style.setProperty('--kb-inset', '300px');
      const withKb = read();
      probe.remove();
      return { noKb, withKb };
    }, scopeAttr);
    check(
      '.mobile-composer-overlay 用 padding-bottom 吃掉 --kb-inset（高度保持 100dvh 不缩）',
      Math.abs(d.noKb.h - d.withKb.h) <= 2 &&
        d.withKb.h >= 800 &&
        d.noKb.pb === 0 &&
        Math.abs(d.withKb.pb - KB) <= 2,
      `noKb=${d.noKb.h}/pb${d.noKb.pb} withKb=${d.withKb.h}/pb${d.withKb.pb} scope=${scopeAttr || '未提取'}`,
    );
  } else {
    check(
      '.mobile-composer-overlay 用 padding-bottom 吃掉 --kb-inset（高度保持 100dvh 不缩）',
      false,
      '未找到含 .mobile-composer-overlay + height:100dvh + padding-bottom:var(--kb-inset,0) 契约的 CSS 产物',
    );
  }

  await browser.close();
} catch (error) {
  result.pass = false;
  result.checks.push({ name: 'probe-execution', ok: false, detail: String(error) });
}

// ---- 3. 静态断言 ----
check(
  'CSS 产物存在 calc(100dvh - var(--kb-inset, 0px)) 消费者（防假绿）',
  calcFiles >= 1,
  `命中文件数: ${calcFiles}`,
);
check(
  'CSS 产物的 .mobile-composer-overlay 块为 height:100dvh + padding-bottom:var(--kb-inset,0px)',
  overlayHasContract,
  overlayHasContract ? `命中 ${overlayCssFile}` : '未找到',
);

for (const { name, ok, detail } of result.checks) {
  console.log(`${ok ? '✅' : '❌'} ${name} — ${detail}`);
}
console.log(result.pass ? '\nALL GREEN' : '\nRED');
process.exit(result.pass ? 0 : 1);
