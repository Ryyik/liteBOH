import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (relPath) => squeezeSource(stripComments(scriptSection(read(relPath))));
const wholeOf = (relPath) => squeezeSource(read(relPath));

const queryMock = vi.hoisted(() => ({ error: null, data: [] }));
vi.mock('@/utils/supabase-client.js', () => ({
  supabase: {
    from: vi.fn(() => {
      const query = {
        select: vi.fn(() => query),
        ilike: vi.fn(() => query),
        limit: vi.fn(() => query),
        abortSignal: vi.fn(() => query),
        then: (resolve, reject) => Promise.resolve(queryMock).then(resolve, reject),
      };
      return query;
    }),
  },
}));
vi.mock('@/utils/logger.js', () => ({ logger: { warn: vi.fn() } }));

import { searchProfiles } from '@/utils/api/site-search-api';

beforeEach(() => {
  queryMock.error = null;
  queryMock.data = [];
  vi.clearAllMocks();
});

describe('search review regressions', () => {
  it('论坛与全屏搜索共用同一份历史实现，不再各存一份快照', () => {
    const code = scriptOf('src/views/Forum/composables/useForumFeedQuery.js');
    expect(code).toContain('useSearchHistory');
    expect(code).not.toContain("const SEARCH_HISTORY_KEY = 'boh-forum-search-history'");
    expect(code).not.toContain('const readSearchHistory =');
  });

  it('帖子检索把 API error 当失败，不再伪装成空结果', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    expect(code).toMatch(/const\s*\{\s*data\s*,\s*error\s*\}\s*=\s*await\s+getPosts/);
    expect(code).toContain('if (error) throw error');
  });

  it('搜索页卸载时清防抖并作废在途响应', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const unmount = code.slice(
      code.indexOf('onBeforeUnmount('),
      code.indexOf('watch(', code.indexOf('onBeforeUnmount(')),
    );
    expect(unmount).toContain('clearTimeout(debounceTimer)');
    expect(unmount).toContain('searchSeq += 1');
  });

  it('显式提交把查询词写入 URL，详情返回后可恢复', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const start = code.indexOf('const onSubmit =');
    const end = code.indexOf('const applyHistoryKeyword =', start);
    const body = code.slice(start, end);
    expect(body).toContain('router.replace');
    expect(body).toContain('q: keyword.value');
  });

  it('搜索结果作者名可进入主页，不再被卡片吞掉点击', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const whole = wholeOf('src/views/Search/SearchPage.vue');
    expect(whole).toContain('@go-to-profile="openProfile"');
    expect(code).toMatch(
      /const\s+openProfile\s*=\s*\(username\)\s*=>\s*\{[\s\S]*router\.push\(`\/profile\//,
    );
  });

  it('优先展示服务端命中片段并安全高亮，无片段时回退正文', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const whole = wholeOf('src/views/Search/SearchPage.vue');
    expect(code).toMatch(
      /const\s+postSnippet\s*=\s*\(post\)\s*=>[\s\S]*?post\??\.search_excerpt[\s\S]*?post\??\.content/,
    );
    expect(code).toContain('splitMarks');
    expect(whole).toContain('<span v-for="');
    expect(whole).toContain('<mark');
    expect(whole).toContain('postSnippet(post)');
    expect(whole).not.toContain('v-html');
  });

  it('官方帖子作者不可跳转主页', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const whole = wholeOf('src/views/Search/SearchPage.vue');
    expect(code).toContain('isOfficialForumPost');
    expect(whole).toContain(':profile-clickable="!isOfficialForumPost(post)"');
  });

  it('成员查询失败时显示可重试错误态，而不是空结果', async () => {
    queryMock.error = { status: 500, message: 'profiles unavailable' };
    await expect(searchProfiles('probe', { strict: true })).rejects.toMatchObject({ status: 500 });
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const whole = wholeOf('src/views/Search/SearchPage.vue');
    expect(code).toContain('strict: true');
    expect(whole).toContain('@click="runSearch()"');
    expect(whole).toContain('重试');
  });

  it('成员查询默认仍容错，空关键词不请求数据库', async () => {
    queryMock.error = { status: 500, message: 'profiles unavailable' };
    await expect(searchProfiles('probe')).resolves.toEqual([]);
    await expect(searchProfiles('   ')).resolves.toEqual([]);
  });
});
