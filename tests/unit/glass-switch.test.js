import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 官方玻璃开关（controls/Switch.tsx）接入守卫（2026-12-10）
 *
 * 这一件解决的是**结构 bug**，不只是换皮：原 SettingToggle 是 `<button role="switch">`，
 * 而设置页把它套在 `<button class="gs-row">` 里 —— button 套 button 是非法 HTML，
 * 浏览器会改写解析树，历史表现就是「点一次切两次」。只给内层加 click.stop 是在压症状。
 */
const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

describe('玻璃开关 · 结构修正', () => {
  it('SettingToggle 的根不再是 button（避免 button 套 button）', () => {
    const src = read('src/components/ui/SettingToggle.vue');
    const template = src.slice(
      src.indexOf('<template>') + '<template>'.length,
      src.indexOf('<script setup>'),
    );
    // 注释里解释了旧结构，会提到 <button> —— 先剥掉注释再判断「第一个元素是什么」
    const stripped = template.replace(/<!--[\s\S]*?-->/g, '');
    const firstTag = stripped.match(/<([a-z-]+)/i)?.[1];
    expect(firstTag).toBe('span');
    expect(stripped).toContain('class="setting-toggle-host"');
  });

  it('设置页的开关行用动态标签（开关行 = div，其余行 = button）', () => {
    const panel = read('src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue');
    expect(panel).toContain(":is=\"item.kind === 'toggle' ? 'div' : 'button'\"");
    expect(panel).toContain(":type=\"item.kind === 'toggle' ? undefined : 'button'\"");
  });

  it('兜底按钮仍能自己切换（不能只把 emit 挂在岛上）', () => {
    const src = read('src/components/ui/SettingToggle.vue');
    expect(src).toContain('@click="onChange(!modelValue)"');
  });

  it('官方 label 文本视觉隐藏但保留可访问名（不是 display:none）', () => {
    const src = read('src/components/ui/SettingToggle.vue');
    expect(src).toContain('clip-path: inset(50%)');
    expect(src).not.toMatch(/label[^{]*\{[^}]*display:\s*none/);
  });
});

describe('玻璃开关 · 挂载壳', () => {
  const shell = read('src/components/liquid-glass/GlassSwitch.vue');

  it('可见性按**外层**量（内层 mount 永远 0×0，按它量会永远停在兜底形态）', () => {
    expect(shell).toContain('(root.value || host).getBoundingClientRect()');
  });

  it('?glass=0 与未布局不加载 React', () => {
    expect(shell).toContain("get('glass') === '0'");
    expect(shell).toMatch(/!rect\.width && !rect\.height\) return;/);
  });

  /* 2026-12-10：disabled **不再**跳过加载 —— 官方控件自带 disabled 形态，跳过会让
     「保存中的开关」当场退回 CSS 开关再变回来（肉眼是形状闪烁，BolekSwitchRow
     的 isTreeholeMemoryToggling 就是这个场景）。 */
  it('disabled 也保持玻璃形态（官方控件自带 opacity-40 形态）', () => {
    expect(shell).not.toMatch(/if \(props\.disabled\) return;/);
    expect(shell).toMatch(/disabled: props\.disabled/);
  });

  it('卸载时 unmount React root（17 个开关不能泄漏 root）', () => {
    expect(shell).toContain('reactRoot?.unmount()');
  });

  it('主题用单例观察器（17 个开关 = 1 个 MutationObserver）', () => {
    const theme = read('src/composables/useGlassControlTheme.js');
    expect(theme).toContain('if (!observer) {');
    expect(theme).toContain('consumers');
  });
});

describe('玻璃开关 · vendored 控件', () => {
  it('controls/ 目录被 vue-tsc 与 prettier 排除（原版不许手改）', () => {
    expect(read('tsconfig.app.json')).toContain('src/components/liquid-glass/controls/**');
    expect(read('.prettierignore')).toContain('src/components/liquid-glass/controls');
  });

  it('@ui-sdk 版本锁死（beta 包不能漂到未验证的次版本）', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies['@ui-sdk/core']).toBe('0.1.0-beta.13');
    expect(pkg.dependencies['@ui-sdk/react']).toBe('0.1.0-beta.13');
  });

  it('官方 Switch 仍在（没被我们改尺寸/改行为）', () => {
    const sw = read('src/components/liquid-glass/controls/Switch.tsx');
    expect(sw).toContain("import { Switch as SwitchControl } from '@ui-sdk/react/switch'");
    expect(sw).toContain('const TRACK = { w: 137, h: 60 }');
  });
});
