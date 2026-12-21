import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const gitBlobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

describe('GlassDateReel · vendored 原版与壳', () => {
  it('官方 glass-date-reel.tsx 逐字节未改', () => {
    expect(gitBlobSha(read('src/components/liquid-glass/glass-date-reel.tsx'))).toBe(
      'ed27d83432fb22c26c244b0312ad48451a2dbd1f',
    );
  });

  it('原版被 vue-tsc / prettier 排除，且 Tailwind 扫描到它', () => {
    expect(read('tsconfig.app.json')).toContain('liquid-glass/glass-date-reel.tsx');
    expect(read('.prettierignore')).toContain('liquid-glass/glass-date-reel.tsx');
    expect(read('src/styles/common/island-glass.css')).toContain(
      "@source '../../components/liquid-glass/glass-date-reel.tsx';",
    );
  });

  it('Vue 壳保留 ?glass=0 / 未布局不加载 / 卸载 unmount / 原生输入兜底', () => {
    const shell = read('src/components/liquid-glass/GlassDateReel.vue');
    expect(shell).toContain("get('glass') === '0'");
    expect(shell).toContain('!rect.width && !rect.height');
    expect(shell).toContain('reactRoot?.unmount()');
    expect(shell).toContain("'datetime-local'");
    expect(shell).toContain("mode: { type: String, default: 'date' }");
  });

  it('GlassDateField 只在确认时回写，日期值保持原生字符串格式', () => {
    const field = read('src/components/liquid-glass/GlassDateField.vue');
    expect(field).toContain('<GlassDateReel');
    expect(field).toContain('<BohModal');
    expect(field).toContain('@click="confirm"');
    expect(field).toContain("emit('update:modelValue', next)");
  });

  it('GlassDateField 月-日模式（生日）：对外 MM-DD，内部用哨兵闰年并隐藏年份列', () => {
    const field = read('src/components/liquid-glass/GlassDateField.vue');
    expect(field).toContain("props.mode === 'month-day'");
    expect(field).toContain("MONTH_DAY_YEAR = '2000'");
    expect(field).toContain("fromReelValue(draft.value || '')");
    expect(field).toContain(".gdf-reel-wrap.is-month-day :deep([data-reel='year'])");
  });
});
