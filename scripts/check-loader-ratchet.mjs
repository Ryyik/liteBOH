#!/usr/bin/env node
/**
 * check-loader-ratchet.mjs — 加载动效 keyframes 棘轮（plans/045 B1，2026-11-28）
 *
 * ── 规则 ────────────────────────────────────────────────────────────
 * `src` 下全部 .vue / .css（`src/components/ui/` 除外 —— BohSpinner / skeleton.css
 * 是全站唯一 spin / shimmer keyframes 的所在）里，出现名字命中
 * /spin|shimmer|skeleton/i 的 `@keyframes` 即「加载动效重复定义」。
 * 加载环用 BohSpinner，骨架 shimmer 用 BohSkeletonLine / Block。
 *
 * 已知盲区（明账）：名字不带这三个词的加载动效数不到（如 `phs-pulse` 这类
 * 私有命名的 pulse）。B1 已归并 ProfileHomeSkeleton；其余私有命名的骨架
 * 在按家族归并时逐个消失，不为此把 pulse 纳入计数 —— pulse 有大量非加载
 * 用途（在线状态点 / 提示呼吸），按它数会满屏假阳性。
 *
 * ── 棘轮口径（与 check-overlay-ratchet 同款）────────────────────────
 *   ① 总量不得上升；
 *   ② 新文件不得出现；
 *   ③ 清掉一批后跑 --update 下调基线。
 * 列文件走**文件系统**而不是 git ls-files —— 新文件在 `git add` 之前是
 * 未跟踪状态，git 清单看不见它（overlay-ratchet 被 gates-self-test 抓过的同款坑）。
 *
 * 用法：
 *   node scripts/check-loader-ratchet.mjs           校验
 *   node scripts/check-loader-ratchet.mjs --update  以当前状态重写基线
 *   node scripts/check-loader-ratchet.mjs --list    只列清单
 *   node scripts/check-loader-ratchet.mjs --json    机读出口（棘轮总账用）
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const BASELINE_FILE = join(ROOT, 'scripts', 'loader-ratchet-baseline.json');
const UPDATE = process.argv.includes('--update');
const LIST = process.argv.includes('--list');
const KIT_DIR = 'src/components/ui/';

/** 保留字符串字面量，只剥真正的 CSS 注释，避免 content: "/*" 吃掉后续真实规则。 */
const stripCssComments = (css) =>
  css.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\/\*[\s\S]*?\*\//g,
    (match, quoted) => quoted || ' ',
  );

/**
 * Vue 只在 style 块内剥 CSS 注释；HTML 注释可出现在模板任意位置。
 * 不能对 .vue 全文剥 CSS 注释：accept="image/*" 会误配到远处的闭注释符，
 * 把中间的真实 keyframes 一起隐藏（tests/unit/loader-ratchet.test.js 锁此边界）。
 */
const stripComments = (source, file) => {
  const withoutHtml = source.replace(/<!--[\s\S]*?-->/g, ' ');
  if (file.endsWith('.css')) return stripCssComments(withoutHtml);
  return withoutHtml.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_match, open, css, close) => open + stripCssComments(css) + close,
  );
};

const listFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.vue') || entry.name.endsWith('.css')) out.push(full);
    }
  };
  walk(join(ROOT, 'src'));
  return out
    .map((p) => p.slice(ROOT.length + 1).replaceAll('\\', '/'))
    .filter((f) => !f.startsWith(KIT_DIR));
};

const counts = {};
let total = 0;
for (const file of listFiles()) {
  let source;
  try {
    source = readFileSync(join(ROOT, file), 'utf-8');
  } catch {
    continue;
  }
  const searchable = stripComments(source, file);
  const names = [...searchable.matchAll(/@keyframes\s+([\w-]+)/gi)]
    .map((m) => m[1])
    .filter((name) => /spin|shimmer|skeleton/i.test(name));
  if (!names.length) continue;
  counts[file] = names.length;
  total += names.length;
}

if (LIST) {
  console.log(
    `[check:loader-ratchet] ui kit 之外的加载动效 keyframes：${total} 处 / ${Object.keys(counts).length} 文件`,
  );
  for (const [f, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(3)}  ${f}`);
  }
  process.exit(0);
}

if (UPDATE || !existsSync(BASELINE_FILE)) {
  const next = {
    total,
    updatedAt: new Date().toISOString().slice(0, 10),
    files: Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1])),
  };
  writeFileSync(BASELINE_FILE, JSON.stringify(next, null, 2) + '\n');
  console.log(
    `✅ 加载动效基线已${UPDATE ? '更新' : '建立'}：${total} 处 / ${Object.keys(counts).length} 个文件`,
  );
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf-8'));

if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify({
      ratchet: 'loader-keyframes',
      label: 'ui kit 之外的 spin/shimmer/skeleton keyframes',
      current: total,
      baseline: baseline.total,
      unit: '处',
    }),
  );
  process.exit(0);
}

const newFiles = Object.entries(counts).filter(([f]) => !(f in baseline.files));
const grewFiles = Object.entries(counts).filter(
  ([f, n]) => f in baseline.files && n > baseline.files[f],
);
const totalUp = total > baseline.total;

if (newFiles.length || grewFiles.length || totalUp) {
  console.error(
    '❌ 加载动效 keyframes 重复定义（真源：BohSpinner / components/ui/skeleton.css）：',
  );
  for (const [f, n] of newFiles) {
    console.error(`   · 新文件 ${f}：${n} 处（基线为 0）`);
  }
  for (const [f, n] of grewFiles) {
    console.error(`   · ${f}：${baseline.files[f]} → ${n}（+${n - baseline.files[f]}）`);
  }
  if (totalUp) {
    console.error(`   · 总量 ${baseline.total} → ${total}（+${total - baseline.total}）`);
  }
  process.exit(1);
}

const downs = total < baseline.total;
console.log(
  `✅ 加载动效棘轮通过：${total}/${baseline.total} 处` +
    (downs ? `（较基线 -${baseline.total - total}，跑 --update 下调基线）` : '（持平）'),
);
