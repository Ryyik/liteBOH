import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

describe('settings search native field contract', () => {
  it('BohField 保留原生 input 与可访问名称，不再生成包裹 label', () => {
    const template = read(
      'src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue',
    ).slice(
      0,
      read('src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue').indexOf(
        '<script setup>',
      ),
    );
    expect(template).toMatch(/<BohField[\s\S]*?\bpreserve\b[\s\S]*?>/);
    expect(template).toContain('aria-label="搜索设置"');
    expect(template).toContain('class="gs-search-input"');
  });

  it('原生输入框沿用 40px 搜索框几何', () => {
    const css = read('src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue');
    const search = css.slice(css.indexOf('.gs-search {'), css.indexOf('.gs-search-icon {'));
    expect(search).toMatch(/height:\s*40px/);
    expect(css).toMatch(/\.gs-search-input\s*\{[^}]*height:\s*100%/s);
  });
});
