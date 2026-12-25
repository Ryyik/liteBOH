/**
 * `scripts/compare-builds.mjs` 的 L1–L4 回归闸。
 *
 * 事故背景：L3 声明级对比一度用「归一后的 key（含 `-<hash>` 占位）」去读产物路径，
 * 真实文件名是 `Foo-Dzmu6m6U.css` ⇒ readFileSync ENOENT，整段对比直接崩。
 * 另一条容易退化的路径：文件名哈希归一失效，会把同一份产物报成「全部新增/删除」。
 *
 * 这里用 /tmp 假产物目录跑真 CLI，不依赖真实构建、毫秒级：
 *   · 同名不同哈希 + 字节略变（尾换行）→ L3 读真实路径，丢失 0 / 新增 0、无 ENOENT
 *   · 归一后声明变化 → 报出丢失/新增，不崩溃（脚本仍 exit 0，由输出判读）
 *   · 新增/删除文件与总字节统计（L1/L2）正确
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../scripts/compare-builds.mjs', import.meta.url));
const tempDirs = [];

afterEach(() => {
  while (tempDirs.length) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

/** 用 { 相对路径: 内容 } 造一份假产物目录 */
const makeBuild = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'boh-compare-builds-'));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return root;
};

const runCompare = (before, after) =>
  execFileSync(process.execPath, [SCRIPT, before, after], { encoding: 'utf8' });

describe('compare-builds 的 L1–L4 回归', () => {
  it('同内容 CSS 但哈希文件名不同 + 字节略变 → L3 读真实路径，丢失 0 / 新增 0', () => {
    const css =
      '.mobile-composer-overlay[data-v-1a2b3c4d]{height:100dvh;padding-bottom:var(--kb-inset,0)}';
    const js = 'const x="data-v-1a2b3c4d";';
    const before = makeBuild({
      'static/css/ForumMain-1111aaaa.css': css,
      'static/js/ForumMain-1111aaaa.js': js,
    });
    const after = makeBuild({
      // 尾换行让字节数变化（触发 changed），但归一后的规则集合应完全一致
      'static/css/ForumMain-2222bbbb.css': `${css}\n`,
      'static/js/ForumMain-2222bbbb.js': js,
    });

    const out = runCompare(before, after);

    expect(out).not.toContain('ENOENT');
    expect(out).toContain('内容变化: 1 | 新增: 0 | 删除: 0');
    expect(out).toContain('✅ static/css/ForumMain-<hash>.css  规则 1 → 1  丢失 0 / 新增 0');
    expect(out).toContain('语义中性 ✓');
  });

  it('归一后声明有变化 → 报出丢失/新增（不崩溃）', () => {
    const before = makeBuild({ 'static/css/App-aaaa1111.css': '.a{color:red}' });
    const after = makeBuild({ 'static/css/App-bbbb2222.css': '.a{color:blue}.b{display:none}' });

    const out = runCompare(before, after);

    expect(out).not.toContain('ENOENT');
    expect(out).toContain('丢失 1 / 新增 2');
    expect(out).toContain('丢失: .a => color:red');
    expect(out).toContain('新增: .a => color:blue');
    expect(out).toContain('新增: .b => display:none');
    expect(out).toContain('存在差异，需人工核对');
  });

  it('新增/删除文件统计正确（L2）', () => {
    const before = makeBuild({
      'static/js/app-aaaaaaaa.js': 'console.log(1)',
      'static/js/legacy-11112222.js': 'console.log(2)',
    });
    const after = makeBuild({
      'static/js/app-bbbbbbbb.js': 'console.log(1)',
      'static/js/fresh-33334444.js': 'console.log(3)',
    });

    const out = runCompare(before, after);

    expect(out).toContain('内容变化: 0 | 新增: 1 | 删除: 1');
    expect(out).toContain('[新增] static/js/fresh-<hash>.js');
    expect(out).toContain('[删除] static/js/legacy-<hash>.js');
  });

  it('总字节差按真实字节统计（L1）', () => {
    const before = makeBuild({ 'static/js/app-aaaaaaaa.js': 'console.log(1)' });
    const after = makeBuild({ 'static/js/app-bbbbbbbb.js': 'console.log(1234567890)' });

    const out = runCompare(before, after);

    expect(out).toContain('before: 14 bytes / 1 文件');
    expect(out).toContain('after : 23 bytes / 1 文件');
    expect(out).toContain('差    : +9 bytes');
  });
});
