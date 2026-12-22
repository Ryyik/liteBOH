import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const settingsSource = read('src/views/user-center/UserSpace/SettingsPanel.vue');
const mainSource = read('src/views/user-center/UserSpace/UserSpaceMain.vue');

describe('SettingsPanel 契约收口（2026-12-10 P6）', () => {
  it('isAdmin 内化：面板自己从 authStore 派生，宿主不再透传', () => {
    expect(settingsSource).toMatch(/isAdmin: isAdmin\.value/);
    expect(settingsSource).not.toMatch(/isAdmin:\s*\{\s*type:\s*Boolean/);
    expect(settingsSource).toContain("computed(() => userInfo.value?.role === 'admin')");
    expect(mainSource).not.toMatch(/:is-admin=/);
  });

  it('登录入口内化：直接写 authStore.showLoginModal，不再发 login 事件', () => {
    expect(settingsSource).toContain('authStore.showLoginModal = true');
    expect(settingsSource).not.toMatch(/'login',/);
    expect(settingsSource).toContain('<LoginPrompt');
    // 2026-12-22：宿主内部统一改用 <LoginPrompt @login="…">；但 SettingsPanel 标签本身不得再透传 @login
    const settingsPanelTag = mainSource.match(/<SettingsPanel[\s\S]*?>/)?.[0] || '';
    expect(settingsPanelTag).not.toMatch(/@login=/);
  });

  it('数据面板跳转内化：shared-memories / admin 的 router.push 归面板', () => {
    expect(settingsSource).toContain(
      "router.push('/user-space/shared-memories?from=userspace-data')",
    );
    expect(settingsSource).toContain("router.push('/admin/data-management')");
    expect(settingsSource).not.toMatch(/'data-navigate',/);
    expect(mainSource).not.toMatch(/@data-navigate=/);
  });

  it('个人信息表单下沉：宿主不再持有 editProfileForm，面板经 useEditProfileForm 供给', () => {
    expect(settingsSource).toContain(
      "import { useEditProfileForm } from './composables/useEditProfileForm.js'",
    );
    expect(settingsSource).toMatch(/<EditProfilePanel/);
    expect(settingsSource).not.toMatch(/<slot name="inline-edit" \/>/);
    expect(mainSource).not.toMatch(/editProfileForm/);
    expect(mainSource).not.toMatch(/<template #inline-edit>/);
  });

  it('onActivated 只在设置 tab 激活时重读邮件偏好（常驻隐藏态不再白打 RPC）', () => {
    expect(settingsSource).toMatch(/active:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/);
    expect(settingsSource).toMatch(
      /onActivated\(\s*\(\)\s*=>\s*\{[^}]*if \(props\.active\)\s+void loadFollowMailPrefs\(\)/,
    );
    expect(mainSource).toContain(':active="isTabVisible(\'settings\')"');
  });
});
