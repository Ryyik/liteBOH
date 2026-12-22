import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SETTINGS_PAGE_IDS,
  isSettingsPage,
  settingsPageTitle,
  settingsRailGroup,
} from '../../src/config/settings-pages.js';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const settingsSource = read('src/views/user-center/UserSpace/SettingsPanel.vue');
const mainSource = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
const catalogSource = read('src/views/user-center/UserSpace/components/settings-catalog.js');
const loadersSource = read('src/views/user-center/UserSpace/async-loaders.js');

const mapBlock = (src, name) =>
  src.match(new RegExp(`${name} = \\{([\\s\\S]*?)\\n\\};`))?.[1] ?? '';

describe('settings-pages registry 单源', () => {
  it('SettingsPanel 的组件映射恰好覆盖 registry（home / edit-profile / assets 除外）', () => {
    const block = mapBlock(settingsSource, 'const SETTINGS_PAGE_COMPONENTS');
    const componentIds = [...block.matchAll(/'?([a-z][a-z-]*)'?:/g)].map((m) => m[1]);
    const covered = new Set([...componentIds, 'home', 'edit-profile', 'assets']);
    expect([...covered].sort()).toEqual([...SETTINGS_PAGE_IDS].sort());
  });

  it('registry 的 railGroup 都能在 settings-catalog 的 SETTINGS_GROUPS 里找到', () => {
    const groupsBlock = catalogSource.match(/SETTINGS_GROUPS = \[([\s\S]*?)\n\];/)?.[1] ?? '';
    const groupIds = new Set(
      [...groupsBlock.matchAll(/\bid: '([a-z-]+)'/g)].map((m) => `g-${m[1]}`),
    );
    expect(groupIds.size).toBeGreaterThan(0);
    for (const id of SETTINGS_PAGE_IDS) {
      const group = settingsRailGroup(id);
      if (!group) continue; // home 无归属组
      expect({ id, group, ok: groupIds.has(group) }).toEqual({ id, group, ok: true });
    }
  });

  it('async-loaders 的预载说明符与 SettingsPanel 的 import 逐字一致（防重复 chunk）', () => {
    const specifiers = (text) =>
      new Set(
        [...text.matchAll(/import\('\.\/components\/([A-Za-z0-9]+)\.vue'\)/g)].map((m) => m[1]),
      );
    const loadersBlock =
      loadersSource.match(/const settingsSubPanelLoaders = \[([\s\S]*?)\n\];/)?.[1] ?? '';
    const loaders = specifiers(loadersBlock);
    // EditProfilePanel 的表单留宿主（slot），其余在 SettingsPanel —— 两处声明都算声明点
    const panels = new Set([...specifiers(settingsSource), ...specifiers(mainSource)]);
    expect(loaders.size).toBe(3);
    for (const name of loaders) {
      expect({ name, ok: panels.has(name) }).toEqual({ name, ok: true });
    }
  });

  it('SettingsPanel 里 openPage(...) 的每个页面 id 都在 registry 内', () => {
    const ids = new Set([...settingsSource.matchAll(/openPage\('([a-z-]+)'/g)].map((m) => m[1]));
    expect(ids.size).toBeGreaterThan(5);
    for (const id of ids) {
      expect({ id, ok: isSettingsPage(id) }).toEqual({ id, ok: true });
    }
  });

  it('白名单与标题派生可用（account-security 走 ?panel= 例外）', () => {
    expect(isSettingsPage('cloud-plus')).toBe(true);
    expect(isSettingsPage('nope')).toBe(false);
    expect(settingsPageTitle('data-export')).toBe('导出我的数据');
    expect(settingsPageTitle('account-security', 'passkey')).not.toBe('');
  });
});
