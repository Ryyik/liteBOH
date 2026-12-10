import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const mainSource = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
const shellSource = read('src/views/user-center/UserSpace/components/UserSpaceShell.vue');

describe('UserSpaceShell 接线（2026-12-10 S0b）', () => {
  it('宿主只渲染壳；根节点 / 导航 / 全局浮层不再直接出现在宿主', () => {
    expect(mainSource).toMatch(/<UserSpaceShell\b/);
    expect(mainSource).not.toMatch(/class="user-space-page"/);
    expect(mainSource).not.toMatch(/<UserSpaceNav\b/);
    expect(mainSource).not.toMatch(/<CommonAlertModal\b/);
    expect(mainSource).not.toMatch(/<AvatarCropModal\b/);
    expect(mainSource).not.toContain('pageRootRef');
  });

  it('根节点四条页级 class 与 data-theme 在壳里持续绑定', () => {
    for (const cls of [
      'tab-transition-forward',
      'tab-transition-back',
      'tab-no-replay',
      'community-tab-active',
    ]) {
      expect(shellSource).toContain(cls);
    }
    expect(shellSource).toMatch(/:data-theme="props\.currentTheme"/);
  });

  it('三个隐藏 input 的 ref 由宿主 composable 传入（ref 对象经 :ref 绑定）', () => {
    const pairs = [
      ['avatarInputRef', ':avatar-input-ref="avatarInputRef"'],
      ['profileBackgroundInputRef', ':profile-background-input-ref="profileBackgroundInputRef"'],
      ['pointsCardInputRef', ':points-card-input-ref="pointsCardInputRef"'],
    ];
    for (const [name, binding] of pairs) {
      expect(shellSource).toContain(`:ref="props.${name}"`);
      expect(mainSource).toContain(binding);
    }
  });

  it('岛高实测（--userspace-nav-h）随壳走：observer 注册与注销都在壳内', () => {
    expect(shellSource).toContain("root.style.setProperty('--userspace-nav-h'");
    expect(shellSource).toContain('new ResizeObserver(syncUserspaceNavHeight)');
    expect(shellSource).toMatch(
      /onUnmounted\(\(\) => \{[\s\S]*navIslandResizeObserver\.disconnect\(\)/,
    );
    expect(mainSource).not.toContain('--userspace-nav-h');
  });
});
