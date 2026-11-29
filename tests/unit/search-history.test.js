import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import {
  SEARCH_HISTORY_KEY,
  SEARCH_HISTORY_MAX,
  useSearchHistory,
} from '../../src/composables/useSearchHistory.js';

/*
 * 站内搜索历史 —— 模块级单例的真实行为断言。
 *
 * 2026-09-27 原始口径：显式提交才记录、去重、最新在前、最多 6 条、
 * 隐私模式退化为会话内有效。这里对「单例共享 + 去重 + 排序 + 封顶 + 清空 + 落盘」
 * 逐条做行为断言；只断言函数产出或存储内容，不读源码字符串。
 */

let store;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
      clear: () => store.clear(),
    },
  });
  // 模块级 ref 是单例，会跨用例残留 —— 每个用例前用空存储重置一次。
  useSearchHistory().loadSearchHistory();
});
afterEach(() => vi.unstubAllGlobals());

describe('useSearchHistory singleton', () => {
  it('shares reactive history across independently mounted consumers', async () => {
    const forum = useSearchHistory();
    const search = useSearchHistory();
    forum.loadSearchHistory();
    search.loadSearchHistory();
    search.rememberSearchKeyword('新词');
    await nextTick();
    expect(forum.searchHistory.value).toEqual(['新词']);
    forum.clearSearchHistory();
    expect(search.searchHistory.value).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_KEY))).toEqual([]);
  });

  it('records newest-first and de-duplicates an existing keyword', () => {
    const { rememberSearchKeyword, searchHistory } = useSearchHistory();
    rememberSearchKeyword('A');
    rememberSearchKeyword('B');
    rememberSearchKeyword('A');
    // A 被移到最前，不产生重复项
    expect(searchHistory.value).toEqual(['A', 'B']);
  });

  it('caps the list at SEARCH_HISTORY_MAX, dropping the oldest', () => {
    const { rememberSearchKeyword, searchHistory } = useSearchHistory();
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'].forEach(rememberSearchKeyword);
    expect(searchHistory.value).toHaveLength(SEARCH_HISTORY_MAX);
    expect(searchHistory.value[0]).toBe('G');
    // 最早的一条 A 已被挤出
    expect(searchHistory.value).not.toContain('A');
  });

  it('ignores blank / whitespace-only keywords', () => {
    const { rememberSearchKeyword, searchHistory } = useSearchHistory();
    rememberSearchKeyword('');
    rememberSearchKeyword('   ');
    rememberSearchKeyword('\n');
    expect(searchHistory.value).toEqual([]);
  });

  it('persists to localStorage and a fresh consumer reloads the same list', () => {
    const first = useSearchHistory();
    first.rememberSearchKeyword('已保存词');
    expect(JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_KEY))).toEqual(['已保存词']);

    // 模拟另一个消费者从同一存储加载
    const second = useSearchHistory();
    second.loadSearchHistory();
    expect(second.searchHistory.value).toEqual(['已保存词']);
  });

  it('clearSearchHistory empties both the ref and the persisted value', () => {
    const { rememberSearchKeyword, clearSearchHistory, searchHistory } = useSearchHistory();
    rememberSearchKeyword('待清空');
    clearSearchHistory();
    expect(searchHistory.value).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_KEY))).toEqual([]);
  });
});
