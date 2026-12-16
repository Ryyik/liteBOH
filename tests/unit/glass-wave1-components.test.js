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

const VENDORED = {
  'src/components/liquid-glass/glass-tabs.tsx': 'ce0964e240d2553673faf419871c6e0a1517bf69',
  'src/components/liquid-glass/glass-input.tsx': '759d4b6587034c9574bac077860edc6af110d85b',
  'src/components/liquid-glass/glass-select.tsx': '119ce508407532acea40a0b37a3bc778cd2aa6c7',
  'src/components/liquid-glass/glass-counter.tsx': '7c9d140e84b6d802d6784425e5b0268748efc027',
  'src/components/liquid-glass/controls/Icon.tsx': 'd6116c55123def9cbca2c4d298d2a606c4ff68f8',
  'src/components/liquid-glass/controls/RangeSlider.tsx':
    '137ce1f9415c55d9b83146d984fd74086e47277d',
};

describe('第二波官方玻璃组件 · vendored 原版', () => {
  it('全部逐字节未改', () => {
    for (const [file, sha] of Object.entries(VENDORED)) {
      expect(gitBlobSha(read(file)), file).toBe(sha);
    }
  });

  it('被 tsconfig / prettier 排除，且 Tailwind 扫描到根部四件', () => {
    const ts = read('tsconfig.app.json');
    const ignore = read('.prettierignore');
    const css = read('src/styles/common/island-glass.css');
    for (const name of Object.keys(VENDORED)) {
      expect(ts).toContain(`liquid-glass/${name.split('liquid-glass/')[1]}`);
      expect(ignore).toContain(`liquid-glass/${name.split('liquid-glass/')[1]}`);
    }
    for (const name of [
      'glass-tabs.tsx',
      'glass-input.tsx',
      'glass-select.tsx',
      'glass-counter.tsx',
    ]) {
      expect(css).toContain(`@source '../../components/liquid-glass/${name}'`);
    }
  });
});

describe('第二波 · Vue 挂载壳回退契约', () => {
  const shells = [
    ['src/components/liquid-glass/GlassTabs.vue', '<slot v-if="!ready" />'],
    ['src/components/liquid-glass/GlassInput.vue', 'glass-input__fallback-field'],
    ['src/components/liquid-glass/GlassSelect.vue', 'glass-select__fallback'],
    ['src/components/liquid-glass/GlassRangeSlider.vue', 'glass-range-slider__fallback'],
  ];

  for (const [file, fallbackNeedle] of shells) {
    it(`${file.split('/').pop()}：?glass=0 / 未布局 / 卸载 unmount / 原生回退`, () => {
      const src = read(file);
      expect(src).toContain("get('glass') === '0'");
      expect(src).toContain('!rect.width && !rect.height');
      expect(src).toContain('reactRoot?.unmount()');
      expect(src).toContain(fallbackNeedle);
    });
  }

  it('GlassTabs 选项兼容 value/key/id 三套键名', () => {
    const src = read('src/components/liquid-glass/GlassTabs.vue');
    expect(src).toContain('option.value ?? option.key ?? option.id');
  });

  it('GlassSelect 回退值为字符串且 emit update/change', () => {
    const src = read('src/components/liquid-glass/GlassSelect.vue');
    expect(src).toContain("emit('update:modelValue', next)");
    expect(src).toContain("emit('change', next)");
  });

  it('GlassSelect 在 <label> 宿主里拦下选项点击的 label 转发（否则选完列表重开）', () => {
    const src = read('src/components/liquid-glass/GlassSelect.vue');
    expect(src).toContain('@click="onRootClick"');
    expect(src).toContain('event.stopPropagation()');
    expect(src).toContain('event.preventDefault()');
  });
});
