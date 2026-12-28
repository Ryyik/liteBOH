import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractArrowFn,
  flattenSource,
  scriptSection,
  squeezeSource,
  stripComments,
} from '../helpers/source.js';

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
import * as siteSearchSources from '@/config/site-search-sources';
import {
  buildLocalExcerpt,
  buildResultSnippet,
  markMatches,
  splitMarks,
} from '@/utils/search-highlight';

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

  it('搜索结果作者名可进入主页，不再被卡片吞掉点击（带 from=search 以支持返回）', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const whole = wholeOf('src/views/Search/SearchPage.vue');
    expect(whole).toContain('@go-to-profile="openProfile"');
    expect(whole).toContain('@click="openProfile(member.username)"');
    const start = code.indexOf('const openProfile =');
    const end = code.indexOf('const goBack =', start);
    const body = code.slice(start, end);
    expect(body).toMatch(/router\.push\(\{[\s\S]*path:\s*`\/profile\//);
    expect(body).toMatch(/from:\s*'search'/);
  });

  it('高亮标记只有一个实现，全局搜索面板复用同一份', () => {
    expect(markMatches('Alpha alpha ALPHA', 'alpha')).toBe('[[Alpha]] [[alpha]] [[ALPHA]]');
    expect(markMatches('正文', '')).toBe('正文');
    // 函数同一性（不是两份同构实现）：面板导出必须就是 util 里那一个
    expect(siteSearchSources.markMatches).toBe(markMatches);
    expect(siteSearchSources.buildLocalExcerpt).toBe(buildLocalExcerpt);
  });

  it('有服务端片段时只交付片段，并按 [[..]] 拆成高亮节点', () => {
    const post = { search_excerpt: '前文 [[关键词]] 后文', content: '正文里的关键词不参与渲染' };
    const parts = splitMarks(buildResultSnippet(post, '关键词'));
    expect(parts.map((part) => part.text).join('')).toBe('前文 关键词 后文');
    expect(parts.filter((part) => part.marked).map((part) => part.text)).toEqual(['关键词']);
    expect(parts.map((part) => part.text).join('')).not.toContain('[[');
  });

  it('无服务端片段时回退正文，且每次命中都交付为高亮节点', () => {
    const post = { search_excerpt: '', body: '前段关键词一，后段关键词二。' };
    const parts = splitMarks(buildResultSnippet(post, '关键词'));
    expect(parts.filter((part) => part.marked).map((part) => part.text)).toEqual([
      '关键词',
      '关键词',
    ]);
    expect(parts.map((part) => part.text).join('')).toBe('前段关键词一，后段关键词二。');
  });

  it('正文回退不把 HTML 当标记，标签按纯文本交付', () => {
    const parts = splitMarks(buildResultSnippet({ content: '<b>关键词</b>出现' }, '关键词'));
    expect(parts.map((part) => part.text).join('')).toBe('<b>关键词</b>出现');
    expect(parts.some((part) => typeof part.text !== 'string')).toBe(false);
  });

  it('长正文回退只交付关键词周边窗口并标注省略', () => {
    const long = `${'前'.repeat(200)}关键词${'后'.repeat(200)}`;
    const text = splitMarks(buildResultSnippet({ content: long }, '关键词'))
      .map((part) => part.text)
      .join('');
    expect(text.startsWith('…')).toBe(true);
    expect(text.endsWith('…')).toBe(true);
    expect(text).toContain('关键词');
    expect(text.length).toBeLessThan(long.length);
  });

  it('搜索页复用高亮实现，片段只渲染文本节点（无 v-html）', () => {
    const code = scriptOf('src/views/Search/SearchPage.vue');
    const flat = flattenSource(read('src/views/Search/SearchPage.vue'));
    expect(code).toMatch(
      /import\s*\{\s*buildResultSnippet,\s*splitMarks\s*\}\s*from\s*'@\/utils\/search-highlight'/,
    );
    expect(flat).toContain(flattenSource('splitMarks(buildResultSnippet(post, keyword))'));
    expect(flat).toContain('<mark');
    expect(flat).not.toContain('v-html');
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

  it('帖子结果卡首图提炼：取 images 首图并带出 lqipUrl / srcset，无图帖不加 searchThumb', () => {
    const src = read('src/views/Search/SearchPage.vue');
    const fn = extractArrowFn(stripComments(scriptSection(src)), 'withSearchThumb');
    const withSearchThumb = new Function(`${fn}\nreturn withSearchThumb;`)();
    const decorated = withSearchThumb({
      id: 'post-1',
      title: '带图帖',
      images: [
        {
          id: 'img-1',
          url: 'https://cdn.example/w720.jpg',
          srcset: 's.jpg 360w, m.jpg 720w',
          lqipUrl: 'https://cdn.example/lqip.jpg',
        },
      ],
    });
    expect(decorated.title).toBe('带图帖');
    expect(decorated.searchThumb).toEqual({
      key: 'post-1:https://cdn.example/w720.jpg',
      url: 'https://cdn.example/w720.jpg',
      srcset: 's.jpg 360w, m.jpg 720w',
      lqipUrl: 'https://cdn.example/lqip.jpg',
    });
    expect(withSearchThumb({ id: 'post-2', images: [] }).searchThumb).toBeUndefined();
    expect(withSearchThumb({ id: 'post-3' }).searchThumb).toBeUndefined();
    expect(
      withSearchThumb({ id: 'post-4', images: ['https://cdn.example/raw.jpg'] }).searchThumb,
    ).toBeUndefined();
    expect(
      withSearchThumb({ id: 'post-5', images: [{ thumbUrl: 'https://cdn.example/t.jpg' }] })
        .searchThumb.url,
    ).toBe('https://cdn.example/t.jpg');
  });

  it('帖子结果卡渲染配图缩略图：LQIP 模糊层先出，主图 @load 后淡入', () => {
    const src = read('src/views/Search/SearchPage.vue');
    const flat = flattenSource(src);
    // 接线也要锁：只有声明不接线的话，CI 单测仍全绿，只有探针能发现
    expect(scriptOf('src/views/Search/SearchPage.vue')).toMatch(
      /postResults\.value\s*=\s*Array\.isArray\(data\)\s*\?\s*data\.map\(withSearchThumb\)\s*:\s*\[\]/,
    );
    expect(flat).toContain(
      flattenSource('v-if="post.searchThumb && !isThumbFailed(post.searchThumb.key)"'),
    );
    expect(flat).toContain(
      flattenSource(`:class="{ 'is-loaded': isThumbLoaded(post.searchThumb.key) }"`),
    );
    expect(flat).toContain(flattenSource('v-if="post.searchThumb.lqipUrl"'));
    expect(flat).toContain(flattenSource(':src="post.searchThumb.lqipUrl"'));
    expect(flat).toContain(flattenSource('class="search-result-thumb-lqip"'));
    expect(flat).toContain(flattenSource(':src="post.searchThumb.url"'));
    expect(flat).toContain(flattenSource(':srcset="post.searchThumb.srcset || undefined"'));
    expect(flat).toContain(flattenSource('class="search-result-thumb-img"'));
    expect(flat).toContain(flattenSource('@load="markThumbLoaded(post.searchThumb.key)"'));
    expect(flat).toContain(flattenSource('@error="markThumbFailed(post.searchThumb.key)"'));
  });

  it('搜索缩略图样式：LQIP 模糊层 + 加载后隐去 + 主图淡入', () => {
    const src = read('src/views/Search/SearchPage.vue');
    const css = squeezeSource(src.slice(src.indexOf('<style')));
    expect(css).toMatch(
      /\.search-result-thumb-lqip\s*\{[^}]*filter:\s*var\(--glass-filter-sm,\s*blur\(18px\)\)/,
    );
    expect(css).toMatch(
      /\.search-result-thumb\.is-loaded\s+\.search-result-thumb-lqip\s*\{[^}]*opacity:\s*0/,
    );
    expect(css).toMatch(
      /\.search-result-thumb\.is-loaded\s+\.search-result-thumb-img\s*\{[^}]*opacity:\s*1/,
    );
  });
});
