#!/usr/bin/env node
/**
 * check-css-hygiene.mjs — CSS 卫生五项门禁（docs/未完成任务清单.md 的 P1-4）
 *
 * 覆盖 `src/` 下全部 `.css` 与 `.vue` 的 `<style>` 块（未跟踪新文件也扫，防「本地绿 CI 红」）：
 *
 *   a) `@keyframes` 撞名：**按有效作用域**统计同名定义，>1 即红。
 *      口径为什么不是「全仓同名就红」：`<style scoped>` / `<style module>` / `.module.css`
 *      的 keyframes 由 Vue / CSS Modules 编译器按作用域加 hash 重命名（`compileStyle`
 *      实测 `@keyframes spin` → `@keyframes spin-<scopeId>`），不同组件各自定义同名
 *      keyframes 不会互相覆盖。真正会撞的是 **全局作用域**（含被全局 CSS 引入 / JS import
 *      的 `.css`）与**同一作用域内**重复定义。有效作用域 = 全局 / 单个 SFC 的 scoped /
 *      单个 CSS Modules 文件三档；同一档内同名出现 >1 次即红。
 *      （2026-12-28 实测：原始 grep 同名 13 组，经作用域判定有效撞名 0 组。）
 *   b) 同文件重复选择器：同一文件（`.vue` 按 `<style>` 块）内，在**同一 at-rule 上下文**
 *      （同一 `@media` / `@supports` / `@layer` 等嵌套路径）下归一化后完全相同的选择器
 *      出现 >1 次。不同媒体查询 / 伪类上下文不算；注释先剥离；`@keyframes` 的
 *      `from/to/0%` 步进不是选择器，跳过。
 *      存量 467 处 / 57 文件（2026-12-28 实测），走「只许降」的按文件基线；
 *      新文件出现任何重复即红。清理后请手动下调 DUP_SELECTOR_BASELINE。
 *   c) 裸 `z-index` 数字：全仓 CSS / Vue style 块内 `z-index: -?\d+` 总数只许降；
 *      `z-index: var(--boh-z-*)` 不命中。2026-12-28 实测 540（2026-12-18 文档口径 514；
 *      原始 grep 含注释/模板内联为 558），基线取实测值。
 *   d) 新增文件里的无前缀通用类名：以 git HEAD 为基线，`src/` 下未出现在 HEAD 的
 *      `.css` / `.vue` 视为新增文件；其选择器里出现 `.card` / `.panel` / `.modal` /
 *      `.btn` 这类裸通用名（含 `card-*` / `btn-*` 写法）即红。存量文件不追溯。
 *   e) scoped `@import` 共享 partial：`.vue` 的 `<style scoped|module>` 里 `@import`
 *      的目标若同时被 ≥2 个不同 `.vue` 的 style 块 `@import`（= 共享 partial），即红。
 *      scoped 编译会按各自 data-v 重复产出整份规则，P1-5 已把共享 partial 单源化归零；
 *      目前 0，新增即红。详细字节口径见 `scripts/audit-css.mjs --duplication`。
 *
 * 用法：
 *   node scripts/check-css-hygiene.mjs              校验（verify / verify:serial 调用）
 *   node scripts/check-css-hygiene.mjs --list       打印全部重复选择器清单（信息性，不判定）
 *   node scripts/check-css-hygiene.mjs --only=b,c   只跑指定规则（排查用）
 *
 * 说明：b / c 的基线目前内嵌在本脚本顶部（无独立 baseline json）；要下调基线直接改常量。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse } from '@vue/compiler-sfc';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const LIST = process.argv.includes('--list');
const ONLY_ARG = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length);
const ONLY = ONLY_ARG
  ? new Set(
      ONLY_ARG.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    )
  : null;
const active = (rule) => !ONLY || ONLY.has(rule);

// ── 棘轮基线（2026-12-28 实测，只许降；下调时直接改这里）──────────────────
const Z_INDEX_BASELINE = 540;

/**
 * 同文件重复选择器基线（按文件；未列出的文件 = 0）。
 * 口径：同文件同一 at-rule 上下文内，归一化（折叠空白、`>`/`+`/`~` 两侧留单空格）
 * 后完全相同的选择器，第 2 次及以后出现计 1 处。
 */
const DUP_SELECTOR_BASELINE = {
  'src/components/AccountBindPrompt/index.vue': 2,
  'src/components/AddressManager.vue': 1,
  'src/components/BohIsland.vue': 1,
  'src/components/SubscriptionPlans.vue': 10,
  'src/components/TierUpgradeProfileCard.vue': 1,
  'src/components/UnifiedNavbar/style.scoped.css': 1,
  'src/islands/ai-chat/ai-chat-page.css': 1,
  'src/islands/ai-chat/app/app/global.css': 1,
  'src/islands/ai-chat/app/app/theme.css': 6,
  'src/islands/ai-chat/app/components/markdown/markdown.css': 7,
  'src/style.css': 3,
  'src/styles/common/glass-ui.css': 1,
  'src/styles/common/tokens.css': 2,
  'src/styles/components/buttons.css': 1,
  'src/styles/pages/globalpage.css': 1,
  'src/styles/themes/bolek-dark.css': 7,
  'src/styles/themes/dark-mode.css': 1,
  'src/styles/themes/user-space-dark.css': 1,
  'src/styles/vendor/unified-nav.css': 2,
  'src/views/BOH8YearsJourney/style.scoped.css': 3,
  'src/views/Bolek/Bolek/components/BolekSettingsPanel.vue': 1,
  'src/views/Bolek/Bolek/components/styles/boh-composer.css': 1,
  'src/views/Bolek/Bolek/components/styles/boh-stream.css': 1,
  'src/views/DataManagement/DataAdmin.vue': 1,
  'src/views/DataManagement/styles/console.css': 1,
  'src/views/DataManagement/styles/google-components.css': 3,
  'src/views/DataManagement/styles/overlays.css': 1,
  'src/views/DataManagement/styles/responsive.css': 21,
  'src/views/Download/index.vue': 1,
  'src/views/Forum/components/ForumToolbar.vue': 1,
  'src/views/Forum/components/ImageEditModal.vue': 1,
  'src/views/Forum/styles/base.css': 1,
  'src/views/Forum/styles/composer.css': 2,
  'src/views/Forum/styles/drawers-skeletons.css': 1,
  'src/views/Forum/styles/feed.css': 1,
  'src/views/Forum/styles/post-polish-sweep.css': 1,
  'src/views/Forum/styles/replies-responsive.css': 1,
  'src/views/Home/components/Beta6RenewalHero.vue': 3,
  'src/views/Home/components/ShowcaseBookHero.vue': 3,
  'src/views/Login/style.scoped.css': 12,
  'src/views/Newsroom/style.scoped.css': 2,
  'src/views/NewYear/new-year.css': 274,
  'src/views/PostDetail/modal-layout.css': 1,
  'src/views/PostDetail/style.scoped.css': 4,
  'src/views/Profile/style.scoped.css': 29,
  'src/views/Shop/ProductDetailSheet.vue': 1,
  'src/views/Shop/style.scoped.css': 1,
  'src/views/user-center/Cloud+/style.scoped.css': 5,
  'src/views/user-center/Messages/style.scoped.css': 24,
  'src/views/user-center/UserSpace/components/AccountSecurityPanel.vue': 1,
  'src/views/user-center/UserSpace/components/ActivityHeatmap.vue': 1,
  'src/views/user-center/UserSpace/components/bottom-nav.css': 1,
  'src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue': 1,
  'src/views/user-center/UserSpace/styles/landscape-rail.css': 2,
  'src/views/user-center/UserSpace/styles/profile-base.css': 3,
  'src/views/user-center/UserSpace/styles/responsive-integrations.css': 3,
  'src/views/user-center/UserSpace/styles/shell-community.css': 3,
};

/**
 * 裸通用类名词表（d 规则）：新文件里出现这些名字（或 `名字-*` / `名字_*`）
 * 的类选择器即视为「无前缀通用类名」。只对新增文件生效，存量文件不追溯。
 */
const BARE_GENERIC = new Set([
  'action',
  'actions',
  'alert',
  'avatar',
  'backdrop',
  'badge',
  'banner',
  'block',
  'box',
  'breadcrumb',
  'btn',
  'button',
  'card',
  'cell',
  'checkbox',
  'chip',
  'col',
  'column',
  'container',
  'content',
  'cover',
  'dialog',
  'divider',
  'drawer',
  'dropdown',
  'empty',
  'field',
  'footer',
  'form',
  'grid',
  'header',
  'hero',
  'icon',
  'image',
  'img',
  'input',
  'item',
  'label',
  'link',
  'list',
  'loader',
  'loading',
  'mask',
  'menu',
  'modal',
  'nav',
  'navbar',
  'overlay',
  'page',
  'pagination',
  'panel',
  'popover',
  'popup',
  'progress',
  'radio',
  'row',
  'section',
  'select',
  'separator',
  'sheet',
  'sidebar',
  'skeleton',
  'slider',
  'spinner',
  'subtitle',
  'switch',
  'tab',
  'table',
  'tabs',
  'tag',
  'text',
  'textarea',
  'thumb',
  'thumbnail',
  'title',
  'toast',
  'toolbar',
  'tooltip',
  'wrapper',
]);

const isBareGenericClass = (name) => {
  const lower = name.toLowerCase();
  if (BARE_GENERIC.has(lower)) return true;
  for (const g of BARE_GENERIC) {
    if (lower.startsWith(`${g}-`) || lower.startsWith(`${g}_`)) return true;
  }
  return false;
};

/** 保留字符串字面量，只剥真正的 CSS 注释。 */
const stripCssComments = (css) =>
  css.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\/\*[\s\S]*?\*\//g,
    (m, quoted) => quoted || ' ',
  );

const cssExists = (rel) =>
  typeof rel === 'string' &&
  rel.startsWith('src/') &&
  rel.endsWith('.css') &&
  existsSync(join(ROOT, rel));

const resolveSpec = (fromRel, spec) => {
  if (!spec) return null;
  let raw;
  if (spec.startsWith('@/')) raw = join('src', spec.slice(2));
  else if (spec.startsWith('/src/')) raw = spec.slice(1);
  else if (spec.startsWith('.')) raw = join(dirname(fromRel), spec);
  else return null; // 裸包名（如 tailwindcss/theme.css）/ 外部 URL 不归本门禁管
  return relative(ROOT, resolve(ROOT, raw)).replaceAll('\\', '/');
};

/** 递归列出 src 下全部文件（相对 ROOT，/ 分隔，排序后返回，保证确定性）。 */
const listSrcFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(relative(ROOT, full).replaceAll('\\', '/'));
    }
  };
  walk(SRC);
  return out.sort();
};

const normalizeSelector = (selector) =>
  selector
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*([>+~])\s*/g, ' $1 ');

/**
 * 轻量 CSS 结构扫描（不依赖 postcss）：返回
 *   selectors  — 全部规则选择器（归一化后）
 *   dupes      — 同一 at-rule 上下文内重复出现的选择器记录
 *   keyframes  — `@keyframes` 名称列表
 * 跳过 `@keyframes` 内部步进与 `@font-face` 等非规则块；`@media` / `@supports` /
 * `@layer` / `@container` / `@scope` / `@starting-style` 等进入上下文栈。
 */
const analyzeCssBlock = (css) => {
  const selectors = [];
  const dupes = [];
  const keyframes = [];
  const seen = new Map();
  let i = 0;
  const n = css.length;

  const readUntil = (stops) => {
    let s = '';
    let par = 0;
    while (i < n) {
      const c = css[i];
      if (c === '"' || c === "'") {
        const q = c;
        s += c;
        i++;
        while (i < n) {
          if (css[i] === '\\') {
            s += css[i] + (css[i + 1] || '');
            i += 2;
            continue;
          }
          s += css[i];
          if (css[i] === q) {
            i++;
            break;
          }
          i++;
        }
        continue;
      }
      if (c === '(') par++;
      else if (c === ')') par = Math.max(0, par - 1);
      if (stops.includes(c) && par === 0) break;
      s += c;
      i++;
    }
    return s;
  };

  const skipBalancedBlock = () => {
    let depth = 1;
    while (i < n && depth > 0) {
      const c = css[i];
      if (c === '"' || c === "'") {
        const q = c;
        i++;
        while (i < n) {
          if (css[i] === '\\') i += 2;
          else if (css[i] === q) {
            i++;
            break;
          } else i++;
        }
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      i++;
    }
  };

  const block = (ctx) => {
    while (i < n) {
      const rawPrelude = readUntil(['{', '}', ';']);
      const ch = css[i];
      if (ch === ';') {
        i++;
        continue;
      }
      if (ch === '}') {
        i++;
        return;
      }
      if (ch !== '{') continue;
      i++;
      const prelude = rawPrelude.replace(/\s+/g, ' ').trim();
      if (!prelude) {
        skipBalancedBlock();
        continue;
      }
      if (prelude.startsWith('@')) {
        const kf = prelude.match(/^@(?:-[a-z0-9]+-)?keyframes\s+([\w-]+)/i);
        if (kf) {
          keyframes.push(kf[1]);
          skipBalancedBlock();
          continue;
        }
        if (
          /^@(?:-(?:webkit|moz|ms|o)-)?(?:font-face|page|counter-style|property|font-feature-values|font-palette-values|viewport)\b/i.test(
            prelude,
          )
        ) {
          skipBalancedBlock();
          continue;
        }
        block([...ctx, prelude]);
        continue;
      }
      const selector = normalizeSelector(prelude);
      if (selector) {
        selectors.push(selector);
        const key = `${ctx.join(' || ')} :: ${selector}`;
        if (seen.has(key)) {
          dupes.push({ key, selector, ctx: ctx.join(' || ') });
        } else {
          seen.set(key, true);
        }
        // 继续进入块内：既可能是声明，也可能是 CSS 嵌套规则。
        block([...ctx, selector]);
      } else {
        skipBalancedBlock();
      }
    }
  };

  block([]);
  return { selectors, dupes, keyframes };
};

// ── 读取 src：.css 文本 + .vue 的 style 块与 script import ────────────────
const allFiles = listSrcFiles();
const cssFiles = allFiles.filter((f) => f.endsWith('.css'));
const vueFiles = allFiles.filter((f) => f.endsWith('.vue'));
const jsFiles = allFiles.filter((f) => /\.(js|ts|mjs|cjs)$/.test(f));

const cssText = new Map();
const analyzedCss = new Map();
for (const f of cssFiles) {
  let source;
  try {
    source = readFileSync(join(ROOT, f), 'utf-8');
  } catch {
    continue;
  }
  const stripped = stripCssComments(source);
  cssText.set(f, stripped);
  analyzedCss.set(f, analyzeCssBlock(stripped));
}

/** .vue 的 style 块元信息 + 已剥离注释的样式文本 */
const vueStyles = new Map(); // rel -> [{ content, scoped, module, src, analyzed }]
const sfcScriptImports = []; // { file, code }
for (const f of vueFiles) {
  let source;
  try {
    source = readFileSync(join(ROOT, f), 'utf-8');
  } catch {
    continue;
  }
  let descriptor;
  try {
    descriptor = parse(source, { filename: f }).descriptor;
  } catch {
    // SFC 语法错误由 type-check / vue 编译负责；这里跳过，不制造第二份解析报错。
    continue;
  }
  const styles = descriptor.styles.map((st) => {
    const content = stripCssComments(st.content || '');
    return {
      content,
      scoped: Boolean(st.scoped),
      module: Boolean(st.module),
      src: st.src ? resolveSpec(f, st.src) : null,
      analyzed: analyzeCssBlock(content),
    };
  });
  vueStyles.set(f, styles);
  const scriptCode = [descriptor.script?.content || '', descriptor.scriptSetup?.content || ''].join(
    '\n',
  );
  if (scriptCode) sfcScriptImports.push({ file: f, code: scriptCode });
}

const jsCssImportsOf = (file, code) => {
  const found = [];
  const push = (spec) => {
    const t = resolveSpec(file, spec);
    if (cssExists(t)) found.push(t);
  };
  // 副作用 import / 动态 import()
  for (const m of code.matchAll(/(?<!@)\bimport\s*\(?\s*['"]([^'"]+\.css)['"]/g)) push(m[1]);
  // import x from '...css' / export ... from '...css'
  for (const m of code.matchAll(/\bfrom\s+['"]([^'"]+\.css)['"]/g)) push(m[1]);
  return found;
};

// ── 规则 a 的前置：CSS 文件被哪些作用域加载（global / scope:<vue> / module:<vue|css>）──
const cssImports = new Map(); // css rel -> Set<css rel>
for (const f of cssFiles) {
  const set = new Set();
  for (const m of (cssText.get(f) || '').matchAll(/@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/g)) {
    const t = resolveSpec(f, m[1]);
    if (cssExists(t)) set.add(t);
  }
  cssImports.set(f, set);
}

const contexts = new Map(); // css rel -> Set<context>
const addCtx = (target, ctx) => {
  if (!cssExists(target)) return;
  if (!contexts.has(target)) contexts.set(target, new Set());
  contexts.get(target).add(ctx);
};

for (const [f, styles] of vueStyles) {
  for (const st of styles) {
    const ctx = st.scoped ? `scope:${f}` : st.module ? `module:${f}` : 'global';
    if (st.src) addCtx(st.src, ctx);
    for (const m of st.content.matchAll(/@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/g)) {
      const t = resolveSpec(f, m[1]);
      if (cssExists(t)) addCtx(t, ctx);
    }
  }
}
for (const imp of sfcScriptImports) {
  for (const t of jsCssImportsOf(imp.file, imp.code)) addCtx(t, 'global');
}
for (const f of jsFiles) {
  let code;
  try {
    code = readFileSync(join(ROOT, f), 'utf-8');
  } catch {
    continue;
  }
  for (const t of jsCssImportsOf(f, code)) addCtx(t, 'global');
}

let grew = true;
while (grew) {
  grew = false;
  for (const [f, ctxs] of [...contexts.entries()]) {
    for (const target of cssImports.get(f) || []) {
      if (!contexts.has(target)) {
        contexts.set(target, new Set());
        grew = true;
      }
      for (const ctx of ctxs) {
        if (!contexts.get(target).has(ctx)) {
          contexts.get(target).add(ctx);
          grew = true;
        }
      }
    }
  }
}

// ── 规则 a：@keyframes 有效作用域撞名 ────────────────────────────────────
const kfDefs = new Map(); // `${ctx}::${name}` -> [{ file, ctx }]
const rawKfCounts = new Map(); // 仅用于说明「全仓同名」的原始计数（按定义出现次数，不按作用域展开）
const addKf = (name, file, ctx) => {
  const key = `${ctx}::${name}`;
  if (!kfDefs.has(key)) kfDefs.set(key, []);
  kfDefs.get(key).push({ file, ctx });
};
for (const [f, styles] of vueStyles) {
  for (const st of styles) {
    const ctx = st.scoped ? `scope:${f}` : st.module ? `module:${f}` : 'global';
    for (const name of st.analyzed.keyframes) {
      addKf(name, f, ctx);
    }
  }
}
// 原始同名计数按「定义出现次数」算，不随生效作用域展开（一个 .css 被全局 + scoped 同时加载只算 1 次定义）。
for (const styles of vueStyles.values()) {
  for (const st of styles) {
    for (const name of st.analyzed.keyframes)
      rawKfCounts.set(name, (rawKfCounts.get(name) || 0) + 1);
  }
}
for (const [f, info] of analyzedCss) {
  for (const name of info.keyframes) rawKfCounts.set(name, (rawKfCounts.get(name) || 0) + 1);
  let eff;
  if (/\.module\.css$/.test(f)) eff = [`module:${f}`];
  else {
    const ctxs = contexts.get(f);
    eff = ctxs && ctxs.size ? [...ctxs].sort() : ['global'];
  }
  for (const name of info.keyframes) for (const ctx of eff) addKf(name, f, ctx);
}
const kfCollisions = [...kfDefs.entries()].filter(([, arr]) => arr.length > 1);
const rawKfCollisionNames = [...rawKfCounts.entries()].filter(([, n]) => n > 1).length;

// ── 规则 b：同文件重复选择器 ─────────────────────────────────────────────
const dupesByFile = new Map(); // rel -> [{ selector, ctx, block }]
for (const [f, info] of analyzedCss) {
  if (info.dupes.length) {
    dupesByFile.set(
      f,
      info.dupes.map((d) => ({ ...d, block: null })),
    );
  }
}
for (const [f, styles] of vueStyles) {
  const acc = [];
  styles.forEach((st, idx) => {
    for (const d of st.analyzed.dupes) acc.push({ ...d, block: idx + 1 });
  });
  if (acc.length) dupesByFile.set(f, acc);
}
const dupesTotal = [...dupesByFile.values()].reduce((a, list) => a + list.length, 0);
const dupesBaselineTotal = Object.values(DUP_SELECTOR_BASELINE).reduce((a, n) => a + n, 0);
const dupesGrew = [];
const dupesShrank = [];
for (const [f, list] of dupesByFile) {
  const base = DUP_SELECTOR_BASELINE[f] || 0;
  if (list.length > base) dupesGrew.push({ file: f, base, now: list.length, list });
  else if (list.length < base) dupesShrank.push({ file: f, base, now: list.length });
}
for (const [f, base] of Object.entries(DUP_SELECTOR_BASELINE)) {
  if (!dupesByFile.has(f)) dupesShrank.push({ file: f, base, now: 0 });
}

// ── 规则 c：裸 z-index 数字 ──────────────────────────────────────────────
const Z_INDEX_RE = /(?<![\w-])z-index\s*:\s*-?\d+/gi;
const zIndexByFile = new Map();
let zIndexTotal = 0;
for (const f of cssFiles) {
  const n = cssText.get(f)?.match(Z_INDEX_RE)?.length || 0;
  if (n) {
    zIndexByFile.set(f, n);
    zIndexTotal += n;
  }
}
for (const [f, styles] of vueStyles) {
  let n = 0;
  for (const st of styles) n += st.content.match(Z_INDEX_RE)?.length || 0;
  if (n) {
    zIndexByFile.set(f, n);
    zIndexTotal += n;
  }
}

// ── 规则 d：新增文件的无前缀通用类名 ─────────────────────────────────────
let newCssVueFiles = [];
let headFileSet = null;
let gitBaselineError = null;
if (active('d')) {
  try {
    const out = execFileSync(
      'git',
      ['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'src'],
      { cwd: ROOT, encoding: 'utf-8' },
    );
    headFileSet = new Set(out.split('\n').filter(Boolean));
  } catch (err) {
    gitBaselineError = err.message;
  }
  if (headFileSet) {
    newCssVueFiles = allFiles.filter(
      (f) => (f.endsWith('.css') || f.endsWith('.vue')) && !headFileSet.has(f),
    );
  }
}
const genericClassHits = [];
for (const f of newCssVueFiles) {
  const selectors = f.endsWith('.css')
    ? analyzedCss.get(f)?.selectors || []
    : (vueStyles.get(f) || []).flatMap((st) => st.analyzed.selectors);
  const bad = new Set();
  for (const sel of selectors) {
    for (const m of sel.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) {
      if (isBareGenericClass(m[1])) bad.add(m[1]);
    }
  }
  if (bad.size) genericClassHits.push({ file: f, classes: [...bad].sort() });
}

// ── 规则 e：scoped @import 指向共享 partial ─────────────────────────────
const vueStyleImporters = new Map(); // target css rel -> Set<vue rel>
const scopedImports = []; // { from, target, block }
for (const [f, styles] of vueStyles) {
  styles.forEach((st, idx) => {
    for (const m of st.content.matchAll(/@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/g)) {
      const t = resolveSpec(f, m[1]);
      if (!cssExists(t)) continue;
      if (!vueStyleImporters.has(t)) vueStyleImporters.set(t, new Set());
      vueStyleImporters.get(t).add(f);
      if (st.scoped || st.module) scopedImports.push({ from: f, target: t, block: idx + 1 });
    }
  });
}
const sharedScopedImports = [];
for (const occ of scopedImports) {
  const importers = vueStyleImporters.get(occ.target);
  if (importers && importers.size > 1) {
    sharedScopedImports.push({ ...occ, importers: [...importers].sort() });
  }
}

// ── 输出 ────────────────────────────────────────────────────────────────
if (LIST) {
  console.log(
    `[check:css-hygiene --list] 同文件重复选择器：${dupesTotal} 处 / ${dupesByFile.size} 个文件（基线 ${dupesBaselineTotal} / ${Object.keys(DUP_SELECTOR_BASELINE).length} 个文件）`,
  );
  for (const [f, list] of [...dupesByFile.entries()].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n${f}（${list.length}，基线 ${DUP_SELECTOR_BASELINE[f] || 0}）`);
    for (const d of list) {
      console.log(
        `   ${d.selector}${d.ctx ? `   [${d.ctx}]` : ''}${d.block ? `   <style #${d.block}>` : ''}`,
      );
    }
  }
  process.exit(0);
}

const failures = [];

if (active('a')) {
  if (kfCollisions.length) {
    const lines = kfCollisions.map(
      ([key, arr]) =>
        `   同名「${key}」×${arr.length}：${arr.map((x) => `${x.file}（${x.ctx}）`).join('、')}`,
    );
    failures.push(
      `❌ a) @keyframes 有效作用域内撞名（同一全局/同一 SFC scoped/同一 module 内 >1）：\n${lines.join('\n')}`,
    );
  } else {
    console.log(
      `✅ a) @keyframes 有效作用域撞名：0（原始全仓同名 ${rawKfCollisionNames} 组均跨独立作用域，编译期会自动加 scope hash）`,
    );
  }
}

if (active('b')) {
  if (dupesGrew.length) {
    const lines = dupesGrew.map((g) => {
      const samples = g.list.slice(g.base, g.base + 3).map((d) => d.selector);
      return `   ${g.file}: 基线 ${g.base} → 当前 ${g.now}（+${g.now - g.base}）；如 ${samples
        .map((s) => `「${s}」`)
        .join('、')}`;
    });
    failures.push(
      `❌ b) 同文件重复选择器超出棘轮基线（同一 at-rule 上下文内完全相同的选择器只许降不许升）：\n${lines.join('\n')}`,
    );
  } else {
    const downNotes = dupesShrank.length
      ? `；已下降 ${dupesShrank.length} 个文件（可下调 DUP_SELECTOR_BASELINE）`
      : '';
    console.log(
      `✅ b) 同文件重复选择器：当前 ${dupesTotal} / 基线 ${dupesBaselineTotal}（${dupesByFile.size} 个文件）${downNotes}`,
    );
  }
}

if (active('c')) {
  if (zIndexTotal > Z_INDEX_BASELINE) {
    failures.push(
      `❌ c) 裸 z-index 数字超出棘轮基线：当前 ${zIndexTotal} > 基线 ${Z_INDEX_BASELINE}（+${zIndexTotal - Z_INDEX_BASELINE}）；新增请改用 var(--boh-z-*)`,
    );
  } else {
    const saved = Z_INDEX_BASELINE - zIndexTotal;
    console.log(
      `✅ c) 裸 z-index 数字：当前 ${zIndexTotal} / 基线 ${Z_INDEX_BASELINE}` +
        (saved > 0 ? `（已下降 ${saved}，可下调 Z_INDEX_BASELINE）` : ''),
    );
  }
}

if (active('d')) {
  if (gitBaselineError) {
    failures.push(
      `❌ d) 无法读取 git HEAD 的 src 文件清单，新增文件检查无法判定（拒绝假绿）：${gitBaselineError}`,
    );
  } else if (genericClassHits.length) {
    const lines = genericClassHits.map(
      (h) => `   ${h.file}: ${h.classes.map((c) => `.${c}`).join(' ')}`,
    );
    failures.push(
      `❌ d) 新增文件出现无前缀通用类名（规范要求带模块前缀，如 forum-/pd-/dm-/up-/boh-）：\n${lines.join('\n')}`,
    );
  } else {
    console.log(
      `✅ d) 新增文件无前缀通用类名：0（新增 .css/.vue 文件 ${newCssVueFiles.length} 个）`,
    );
  }
}

if (active('e')) {
  if (sharedScopedImports.length) {
    const lines = sharedScopedImports.map(
      (s) =>
        `   ${s.from} <style #${s.block}> @import '${s.target}'（被 ${s.importers.length} 个 .vue 导入：${s.importers.join('、')}）`,
    );
    failures.push(
      `❌ e) scoped @import 指向共享 partial（应按单源方式全局引入一次，勿在多个 scoped 块各编译一份）：\n${lines.join('\n')}`,
    );
  } else {
    console.log(
      `✅ e) scoped @import 共享 partial：0（${scopedImports.length} 个 scoped @import 均为单消费方私有 partial）`,
    );
  }
}

if (failures.length) {
  console.error(`[check:css-hygiene] 未通过（${failures.length} 项）：\n`);
  for (const f of failures) console.error(f);
  console.error(
    '\n规则说明见 scripts/check-css-hygiene.mjs 顶部注释；棘轮基线只许下调，下调请改脚本顶部常量。',
  );
  process.exit(1);
}

console.log(
  `✅ check:css-hygiene 通过：keyframes 撞名 0 · 重复选择器 ${dupesTotal}/${dupesBaselineTotal} · 裸 z-index ${zIndexTotal}/${Z_INDEX_BASELINE} · 新增文件通用类 0 · scoped 共享 @import 0`,
);
