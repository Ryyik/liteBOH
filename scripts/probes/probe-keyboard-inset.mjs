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
 *
 * 用法：先起 preview（vite preview --outDir dist-check --port 4180），再 `node scripts/probes/probe-keyboard-inset.mjs`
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

  // ---- 2. 动态测量：Forum 发帖 overlay 用 padding-bottom 吃 --kb-inset ----
  // overlay CSS 在 ForumMain chunk 里，但 /forum 有登录守卫，未登录拿不到 chunk——
  // 直接注入产物 CSS 文本验证行为（静态断言另行确认规则存在于产物）。
  // 2026-12-25 起 replies-responsive.css 改为 ForumMain 全局单源（.mobile-composer-overlay
  // 为唯一根，规则不再带 data-v）；仍保留「若产物带 scope 属性则一并补上」的兼容逻辑。
  const forumCssFile = readdirSync(join(DIST, 'static', 'css'), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.startsWith('ForumMain-') && e.name.endsWith('.css'))
    .map((e) => join(DIST, 'static', 'css', e.name))[0];
  if (forumCssFile) {
    const cssText = readFileSync(forumCssFile, 'utf8');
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
    check('.mobile-composer-overlay 动态测量', false, 'ForumMain CSS 产物不存在');
  }

  await browser.close();
} catch (error) {
  result.pass = false;
  result.checks.push({ name: 'probe-execution', ok: false, detail: String(error) });
}

// ---- 3. 静态断言 ----
const cssNeedle = 'calc(100dvh - var(--kb-inset, 0px))';
let calcFiles = 0;
let overlayHasContract = false;
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(p);
      continue;
    }
    if (!entry.name.endsWith('.css')) continue;
    const text = readFileSync(p, 'utf8');
    if (text.includes(cssNeedle)) calcFiles += 1;
    if (!text.includes('.mobile-composer-overlay')) continue;
    for (const m of text.matchAll(/\.mobile-composer-overlay\{([^}]*)\}/g)) {
      const body = m[1];
      // 压缩器会把 var(--kb-inset, 0px) 归一成 var(--kb-inset,0)
      if (
        body.includes('height:100dvh') &&
        /padding-bottom:var\(--kb-inset,0(?:px)?\)/.test(body)
      ) {
        overlayHasContract = true;
      }
    }
  }
};
walk(DIST);
check(
  'CSS 产物存在 calc(100dvh - var(--kb-inset, 0px)) 消费者（防假绿）',
  calcFiles >= 1,
  `命中文件数: ${calcFiles}`,
);
check(
  'CSS 产物的 .mobile-composer-overlay 块为 height:100dvh + padding-bottom:var(--kb-inset,0px)',
  overlayHasContract,
  overlayHasContract ? '命中' : '未找到',
);

for (const { name, ok, detail } of result.checks) {
  console.log(`${ok ? '✅' : '❌'} ${name} — ${detail}`);
}
console.log(result.pass ? '\nALL GREEN' : '\nRED');
process.exit(result.pass ? 0 : 1);
