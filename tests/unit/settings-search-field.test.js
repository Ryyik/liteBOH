import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

const SETTINGS = 'src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue';

describe('settings search field contract', () => {
  it('搜索框走官方 GlassInput，并保留可访问名称与清除标签', () => {
    const src = read(SETTINGS);
    const template = src.slice(0, src.indexOf('<script setup>'));
    /* BohField preserve 档不渲染 #icon/#action 插槽，搜索图标与清除按钮会一起消失。
       现在整块交给官方 GlassInput（玻璃底 + 搜索图标 + 水滴清除都在它里面），
       守卫锁住：不再回退到 BohField / 自绘原生 input，可访问名称与清除标签留在宿主上。 */
    expect(template).not.toMatch(/<BohField[\s\S]*?\bpreserve\b[\s\S]*?>/);
    expect(template).toMatch(/<GlassInput[\s\S]*?\/>/);
    expect(template).toMatch(/<GlassInput[\s\S]*?v-model="searchQuery"/);
    expect(template).toContain('aria-label="搜索设置"');
    expect(template).toContain('clear-label="清除搜索"');
    expect(template).not.toMatch(/<input[^>]*class="gs-search-input"/);
  });

  it('搜索框沿用 40px 搜索框几何，外壳不再叠第二层玻璃', () => {
    const src = read(SETTINGS);
    const template = src.slice(0, src.indexOf('<script setup>'));
    const css = src.slice(src.indexOf('/* ---------- 设置搜索 ----------'));
    const search = css.slice(
      css.indexOf('.gs-search {'),
      css.indexOf('.gs-search :deep(.glass-input)'),
    );
    expect(template).toMatch(/<GlassInput[\s\S]*?\bsize="md"/);
    expect(search).toMatch(/height:\s*40px/);
    /* 官方 GlassInput 自己画玻璃底/描边：外壳只占位，写 background/backdrop-filter
       就是两层玻璃叠在一起（视觉发灰发重）。 */
    expect(search).not.toMatch(/background\s*:/);
    expect(search).not.toMatch(/backdrop-filter\s*:/);
  });
});
