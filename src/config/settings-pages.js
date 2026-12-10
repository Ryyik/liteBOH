/**
 * 设置三级页登记表 —— 唯一真源（2026-12-10 P5）。
 *
 * 层级：home（第 1 层）→ group（?group=，第 1.5 层）→ page（?view=，第 2 层）
 *      → securityPanel（?panel=，第 3 层，仅 account-security）。
 *
 * ⚠️ 两处历史「名字分裂」，刻意保留、不要改名（会破深链）：
 * · `data-management`：catalog 行 id 是 `data-privacy`，但 page 用 `data-management`；
 * · `assets`：资产 tab（switchTab('assets')）与设置子页（?view=assets）同 id 不同义，
 *   本表只描述「设置子页」这一侧。
 */
import { resolveAccountSecurityPanelTitle } from '@/config/account-security-panels.js';

export const SETTINGS_PAGES = {
  home: { title: null, railGroup: '', kind: 'home' },
  'edit-profile': { title: null, railGroup: 'g-profile', kind: 'edit' },
  'account-security': {
    title: null,
    railGroup: 'g-security',
    kind: 'page',
    titleFrom: 'securityPanel',
  },
  'data-management': { title: '数据与隐私', railGroup: 'g-data', kind: 'page' },
  'data-export': { title: '导出我的数据', railGroup: 'g-data', kind: 'page' },
  'avatar-frame': { title: '头像框', railGroup: 'g-profile', kind: 'page' },
  'notification-settings': { title: '通知设置', railGroup: 'g-notify', kind: 'page' },
  assets: { title: '资产', railGroup: 'g-storage', kind: 'page' },
  theme: { title: '主题设置', railGroup: 'g-general', kind: 'page' },
  version: { title: '版本', railGroup: 'g-general', kind: 'page' },
  'shipping-address': { title: '收货地址', railGroup: 'g-storage', kind: 'page' },
  'photo-albums': { title: '图文', railGroup: 'g-storage', kind: 'page' },
  'cloud-plus': { title: 'Cloud+', railGroup: 'g-storage', kind: 'page' },
};

export const SETTINGS_PAGE_IDS = Object.keys(SETTINGS_PAGES);

export const isSettingsPage = (id) => Object.hasOwn(SETTINGS_PAGES, String(id || ''));

export const settingsPageTitle = (id, securityPanel = '') =>
  id === 'account-security'
    ? resolveAccountSecurityPanelTitle(securityPanel)
    : SETTINGS_PAGES[id]?.title || '';

export const settingsRailGroup = (id) => SETTINGS_PAGES[id]?.railGroup || '';
