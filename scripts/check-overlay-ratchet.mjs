#!/usr/bin/env node
/**
 * check-overlay-ratchet.mjs — 手写弹层棘轮（plans/045 铁律 A 的牙齿，2026-11-28 落地）
 *
 * ── 规则 ────────────────────────────────────────────────────────────
 * `src` 下全部 .vue（`src/components/ui/` 除外 —— 壳自己就是 Teleport 的合法宿主）
 * 里出现 `<Teleport to="body">` 即手写弹层。BohModal / BohDropdown / BohToastHost
 * 已覆盖全站浮层形态（模态 / 下拉 / Sheet / 整页 / 形变），新代码不该再手搓。
 *
 * ── 棘轮口径（与 check-layering 同款）───────────────────────────────
 * 存量锁死在 `overlay-ratchet-baseline.json`，两条硬约束：
 *   ① **总量不得上升**（文件间搬移不判红，债务没增加）；
 *   ② **新文件不得出现** —— 这是本规则的主要价值：新浮层必须走壳。
 * 存量只许降：清掉一批后跑 `--update` 下调基线（下调永远是好方向，不用交代；
 * 上调必须在 commit message 里说明理由）。
 *
 * ⚠️ 口径刻意的松：只数 `<Teleport to="body">`，不数 `position:fixed` 遮罩 ——
 * fixed 定位有大量合法用途（悬浮球 / 底栏 / 灵动岛），按 fixed 数会满屏假阳性，
 * 然后被习惯性绕过（本仓两次「检查在跑但永远绿」都是这么来的）。Teleport 是
 * 「浮层」的必要条件（不 Teleport 的 fixed 浮层会被祖先 transform 裁掉，
 * 是全站踩过的坑），把牙齿放在这条上，误报面最小。
 *
 * 用法：
 *   node scripts/check-overlay-ratchet.mjs           校验
 *   node scripts/check-overlay-ratchet.mjs --update  以当前状态重写基线
 *   node scripts/check-overlay-ratchet.mjs --list    只列清单（审计用）
 *   node scripts/check-overlay-ratchet.mjs --json    机读出口（棘轮总账用）
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@vue/compiler-sfc';

const ROOT = process.cwd();
const BASELINE_FILE = join(ROOT, 'scripts', 'overlay-ratchet-baseline.json');
const UPDATE = process.argv.includes('--update');
const LIST = process.argv.includes('--list');
/** ui kit 自己是壳的所在，Teleport 是它的实现细节，不在管辖面 */
const KIT_DIR = 'src/components/ui/';
const TELEPORT = /<Teleport\s+[^>]*to=["']body["']/g;

/* ⚠️ 必须走文件系统而不是 git ls-files：本门禁的主规则是「新文件不得出现」，
   而新文件在 `git add` 之前就是未跟踪状态 —— 用 git 清单会看不见它，
   门禁永远绿（check:gates-self-test 实测抓到过）。 */
const listFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.vue')) out.push(full);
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
  // 只扫 template：script/style 里的字符串或注释符不能跨越块边界吞掉真实模板违规。
  const template = parse(source).descriptor.template?.content ?? '';
  const searchable = template.replace(/<!--[\s\S]*?-->/g, ' ');
  const n = (searchable.match(TELEPORT) || []).length;
  if (!n) continue;
  counts[file] = n;
  total += n;
}

if (LIST) {
  console.log(
    `[check:overlay-ratchet] 手写 Teleport 浮层：${total} 处 / ${Object.keys(counts).length} 文件`,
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
    `✅ 手写弹层基线已${UPDATE ? '更新' : '建立'}：${total} 处 / ${Object.keys(counts).length} 个文件`,
  );
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf-8'));

if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify({
      ratchet: 'overlay-teleport',
      label: '手写 Teleport 浮层（ui kit 除外）',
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
  console.error('❌ 出现了手写弹层（BohModal/BohDropdown 已覆盖全站浮层形态，新代码必须走壳）：');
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
  `✅ 手写弹层棘轮通过：${total}/${baseline.total} 处` +
    (downs ? `（较基线 -${baseline.total - total}，跑 --update 下调基线）` : '（持平）'),
);
