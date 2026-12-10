import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * BolekSettingsPanel 开关行收敛守卫（2026-12-10）
 *
 * 面板里 12 个开关原来各抄一段 `<div role="switch" tabindex="0">` + 一枚纯装饰的 span 开关
 * （每份 23 行 × 12 ≈ 280 行）。改版成 BolekSwitchRow 时锁住四条结构事实：
 *   1. 行不再是交互元素（role/tabindex 只允许出现在内层的真开关上）；
 *   2. 玻璃开关的兜底是真 `<button role="switch">`，不是装饰 span —— 玻璃没起来时得能点；
 *   3. 面板里不再有第二份 `.ai-settings-switch` 样式（那颗兜底的样式只在组件里）；
 *   4. 文案必须走插槽（面板的 label/desc 是 scoped 样式，prop 传进来会丢样式，
 *      实测表现是「标题与描述挤成一行、开关压字」）。
 */
const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

describe('BolekSwitchRow · 组件结构', () => {
  const row = read('src/views/Bolek/Bolek/components/BolekSwitchRow.vue');

  it('行是 div，不挂 role/tabindex（交互只属于内层开关）', () => {
    expect(row).toContain('<div class="ai-settings-row clickable"');
    expect(row).not.toMatch(/ai-settings-row clickable"[\s\S]{0,120}role="switch"/);
    expect(row).not.toMatch(/ai-settings-row clickable"[\s\S]{0,120}tabindex=/);
  });

  it('右侧容器 .stop（否则点开关会被行点击再切一次，互相抵消）', () => {
    expect(row).toContain('@click.stop');
  });

  it('兜底是真 <button role="switch">，玻璃不可用时也能点', () => {
    const template = row.slice(0, row.indexOf('</template>'));
    expect(template).toMatch(/<button[^>]*role="switch"/);
    expect(template).toContain('@click="onChange(!modelValue)"');
    expect(template).not.toMatch(/<span[^>]*class="ai-settings-switch"/);
  });

  it('文案走默认插槽，不复制宿主的排版样式', () => {
    expect(row).toContain('<slot />');
    expect(row).not.toContain('ai-settings-label-stack');
    expect(row).not.toContain('.ai-settings-label ');
  });

  it('主题走单例观察器（12 行共用 1 个 MutationObserver）', () => {
    expect(row).toContain('useGlassControlTheme');
  });
});

describe('BolekSwitchRow · 面板接线', () => {
  const panel = read('src/views/Bolek/Bolek/components/BolekSettingsPanel.vue');

  it('12 处全部换成 BolekSwitchRow（不是部分替换）', () => {
    expect(panel.match(/<BolekSwitchRow/g)).toHaveLength(12);
  });

  it('面板里不再有行级 role="switch"（交互都收进组件）', () => {
    expect(panel).not.toMatch(/role="switch"/);
  });

  it('面板里不再保留第二份开关样式（兜底样式只在组件里）', () => {
    expect(panel).not.toContain('.ai-settings-switch {');
  });

  it('每处都带 label（可访问名来源）', () => {
    const usages = panel.split('<BolekSwitchRow').slice(1);
    const missing = usages.filter((u) => !/label="/.test(u.slice(0, u.indexOf('>'))));
    expect(missing).toHaveLength(0);
  });

  it('忙碌开关（个人记忆）用 disabled 表达，不再手写 guard 前缀', () => {
    expect(panel).toMatch(/:disabled="isTreeholeMemoryToggling"/);
    expect(panel).not.toMatch(/!isTreeholeMemoryToggling && \$emit\('toggleTreeholeMemory'\)/);
  });

  it('官方玻璃开关本体也接线（面板里不再有 CSS 假开关）', () => {
    expect(panel).toContain("import BolekSwitchRow from './BolekSwitchRow.vue'");
  });
});
