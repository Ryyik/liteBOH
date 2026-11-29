import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { useSearchHistory } from '../../src/composables/useSearchHistory.js';

beforeEach(() => {
  const values = new Map();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, String(value)),
      clear: () => values.clear(),
    },
  });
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
    expect(JSON.parse(window.localStorage.getItem('boh-forum-search-history'))).toEqual([]);
  });
});
