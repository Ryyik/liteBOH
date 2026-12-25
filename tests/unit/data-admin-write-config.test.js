import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  dataConfig,
  tabs,
  TABS_ACTIONS,
  TAB_WRITABLE_FIELDS,
} from '@/views/DataManagement/config.js';
import { SAVE_STRATEGIES } from '@/views/DataManagement/config/saveStrategies.js';
import { flattenSource, scriptSection, stripComments } from '../helpers/source.js';

const ROOT = resolve(import.meta.dirname, '../..');

/**
 * 有 create/edit 动作的**表格 tab** 必须有可写字段与表单字段。
 * 漏了 `TAB_WRITABLE_FIELDS` 不会报错：`pickWritableFields` 会静默返回 {}，
 * 用户点保存什么都不发生（2026-10-17 审查 photoAlbums 实测）。
 * 页面型 tab（keys-models / api-keys 等）由各自的 Console 组件维护，不在本断言内。
 */
describe('data admin write config', () => {
  it('create/edit 表格 tab 都有可写字段 + 表单字段', () => {
    const missing = [];
    for (const tab of tabs) {
      const tabId = tab.id;
      const actions = TABS_ACTIONS[tabId] || [];
      const wantsWrite = actions.includes('create') || actions.includes('edit');
      const table = dataConfig[tabId]?.table;
      if (!wantsWrite || !table) continue;
      if (!(TAB_WRITABLE_FIELDS[tabId] || []).length) missing.push(`${tabId}: 无可写字段`);
      if (!(dataConfig[tabId]?.fields || []).length) missing.push(`${tabId}: 无表单字段`);
      if (typeof SAVE_STRATEGIES[tabId] !== 'function') missing.push(`${tabId}: 无保存策略`);
    }
    expect(missing).toEqual([]);
  });

  /* forum_card_items 的写入必须清掉前台卡位清单缓存（listForumCardItems 的 executeRead
     LIST_DATA 缓存 30s）；漏接的症状是后台改完最多 30s 才在论坛生效。 */
  it('forumCards 写入成功后失效 FORUM_CARDS_CACHE_TAG（标签走单一真源）', () => {
    const vue = readFileSync(resolve(ROOT, 'src/views/DataManagement/DataAdmin.vue'), 'utf8');
    const src = flattenSource(stripComments(scriptSection(vue)));

    // 标签常量从 API 模块导入，禁止在 DataAdmin 里硬编码 'forum-cards'
    expect(src).toContain(
      flattenSource(`import { FORUM_CARDS_CACHE_TAG } from '@/utils/api/forum-cards-api.js';`),
    );

    // saveData 新增/编辑、行内编辑、批量编辑、按筛选全量删除、快照恢复
    const callSites = src.match(/invalidateByTags\(\[FORUM_CARDS_CACHE_TAG\]\)/g) || [];
    expect(callSites.length).toBeGreaterThanOrEqual(7);

    // 单条/批量删除走 mutations 中心，成功后才回调 recordDeletedSnapshots
    expect(src).toMatch(
      /constrecordDeletedSnapshots=\([^)]*\)=>\{if\(tab==='forumCards'\)invalidateByTags\(\[FORUM_CARDS_CACHE_TAG\]\)/,
    );
  });
});
