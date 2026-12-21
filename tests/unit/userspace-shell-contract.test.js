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

  it('三个隐藏 input 由宿主以函数 ref 赋回 composable（模板自动解包 ref，不能直接传 ref 对象）', () => {
    const pairs = [
      ['setAvatarInputRef', ':set-avatar-input-ref="setAvatarInputRef"'],
      [
        'setProfileBackgroundInputRef',
        ':set-profile-background-input-ref="setProfileBackgroundInputRef"',
      ],
      ['setPointsCardInputRef', ':set-points-card-input-ref="setPointsCardInputRef"'],
    ];
    for (const [name, binding] of pairs) {
      expect(shellSource).toContain(`:ref="props.${name}"`);
      expect(shellSource).toContain(`${name}: { type: Function`);
      expect(mainSource).toContain(binding);
    }
    // 反证：传 ref 本身会被模板解包成 null，壳的 :ref 永不绑定（点换头像无反应）
    expect(mainSource).not.toContain(':avatar-input-ref="avatarInputRef"');
    expect(mainSource).not.toContain(':profile-background-input-ref="profileBackgroundInputRef"');
    expect(mainSource).not.toContain(':points-card-input-ref="pointsCardInputRef"');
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
