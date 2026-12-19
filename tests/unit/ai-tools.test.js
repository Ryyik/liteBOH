// tests/unit/ai-tools.test.js
// Task 7：工具注册表与 4 个工具（web_search / memory_search / site_search / create_artifact）。
// 数据源（api-key-runtime-api / knowledge-search-api / ai-site-content-api）全部 mock，不打网络。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/utils/api/api-key-runtime-api.js', () => ({
  searchVaultTavily: vi.fn(),
  searchVaultFree: vi.fn(),
}));
vi.mock('@/utils/api/treehole/knowledge-search-api.js', () => ({
  searchBolekKnowledgeForAI: vi.fn(),
}));
vi.mock('@/utils/api/ai-site-content-api.js', () => ({
  searchProductsForCards: vi.fn(),
  compareProductsForCards: vi.fn(),
  searchNewsForCards: vi.fn(),
  searchActivitiesForCards: vi.fn(),
  searchPostsForCards: vi.fn(),
}));

import {
  createToolRegistry,
  toolDefs,
  normalizeToolArgs,
} from '../../src/utils/ai/tools/registry.ts';
import { truncate } from '../../src/utils/ai/tools/web-search.ts';
import {
  ALLOWED_MEMORY_SOURCES,
  normalizeMemoryChunks,
  normalizeMemorySources,
} from '../../src/utils/ai/tools/memory-search.ts';
import {
  SITE_SEARCH_KINDS,
  buildSiteEvidence,
  formatSiteCardEvidence,
} from '../../src/utils/ai/tools/site-search.ts';
import {
  ARTIFACT_KINDS,
  createArtifact,
  createArtifactTool,
} from '../../src/utils/ai/tools/create-artifact.ts';
import { searchVaultTavily, searchVaultFree } from '@/utils/api/api-key-runtime-api.js';
import { searchBolekKnowledgeForAI } from '@/utils/api/treehole/knowledge-search-api.js';
import {
  searchProductsForCards,
  compareProductsForCards,
  searchNewsForCards,
  searchActivitiesForCards,
  searchPostsForCards,
} from '@/utils/api/ai-site-content-api.js';

const toolOf = (name) => createToolRegistry().find((t) => t.def.name === name);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('工具注册表', () => {
  it('默认 4 个工具，schema 为 object 且 descriptions 非空', () => {
    const tools = createToolRegistry();
    expect(tools.map((t) => t.def.name)).toEqual([
      'web_search',
      'memory_search',
      'site_search',
      'create_artifact',
    ]);
    for (const t of tools) {
      expect(t.def.description.length).toBeGreaterThan(10);
      expect(t.def.parameters.type).toBe('object');
      expect(typeof t.execute).toBe('function');
    }
  });

  it('normalizeToolArgs 容错', () => {
    expect(normalizeToolArgs('')).toEqual({});
    expect(normalizeToolArgs('{bad')).toEqual({});
    expect(normalizeToolArgs('{"query":"x"}')).toEqual({ query: 'x' });
    expect(normalizeToolArgs({ query: 'y' })).toEqual({ query: 'y' });
    // 额外边界：空白串 / null / 数组 / 非对象 JSON 一律回落空参数
    expect(normalizeToolArgs('   ')).toEqual({});
    expect(normalizeToolArgs(null)).toEqual({});
    expect(normalizeToolArgs(undefined)).toEqual({});
    expect(normalizeToolArgs('[1,2]')).toEqual({});
    expect(normalizeToolArgs('null')).toEqual({});
    expect(normalizeToolArgs(42)).toEqual({});
    expect(normalizeToolArgs(['a'])).toEqual({});
  });

  it('toolDefs 按 allow 过滤', () => {
    const tools = createToolRegistry();
    expect(toolDefs(tools, ['web_search']).map((d) => d.name)).toEqual(['web_search']);
    expect(toolDefs(tools).map((d) => d.name)).toEqual([
      'web_search',
      'memory_search',
      'site_search',
      'create_artifact',
    ]);
    expect(toolDefs(tools, [])).toEqual([]);
    expect(toolDefs(tools, ['not_a_tool'])).toEqual([]);
  });

  it('工具参数 schema 枚举与白名单一致', () => {
    const memory = toolOf('memory_search');
    expect(memory.def.parameters.required).toEqual(['query']);
    expect(memory.def.parameters.properties.sources.type).toBe('array');
    expect(memory.def.parameters.properties.sources.items.enum).toEqual([
      ...ALLOWED_MEMORY_SOURCES,
    ]);

    const site = toolOf('site_search');
    expect(site.def.parameters.properties.kind.enum).toEqual([
      'product',
      'news',
      'activity',
      'post',
      'compare',
    ]);
    expect(site.def.parameters.required).toEqual(['kind']);

    const artifact = createArtifactTool;
    expect(artifact.def.parameters.properties.kind.enum).toEqual([
      'html',
      'markdown',
      'docx',
      'pptx',
      'csv',
    ]);
    expect(artifact.def.parameters.required).toEqual(['kind', 'title', 'content']);
  });

  it('create_artifact 仅 work 形态可用', async () => {
    const tool = createToolRegistry().find((t) => t.def.name === 'create_artifact');
    const denied = await tool.execute(
      { kind: 'markdown', title: 't', content: '# hi' },
      { surface: 'chat' },
    );
    expect(denied.artifact).toBeUndefined();
    expect(denied.ok).toBe(false);
    expect(denied.content).toBe('当前不是 Work 形态，不能创建产物');
    expect(denied.summary).toBe('创建产物被拒绝');
    const ok = await tool.execute(
      { kind: 'markdown', title: 't', content: '# hi' },
      { surface: 'work' },
    );
    expect(ok.artifact).toMatchObject({ kind: 'markdown', title: 't', content: '# hi' });
    expect(ok.artifact.id).toMatch(/^art_[0-9a-z]+(?:_[0-9a-z]+)?$/);
    expect(ok.ok).not.toBe(false);
    expect(ok.summary).toBe('生成产物「t」');
    expect(ok.content).toBe('产物已创建，可在右侧工作台预览/下载');
  });

  it('create_artifact 产物 id 唯一：同毫秒连续调用也不撞号，且保留 art_ 前缀', async () => {
    const sameNow = 1700000000000;
    const first = createArtifact({ kind: 'markdown', title: 'A', content: 'a', now: sameNow });
    const second = createArtifact({ kind: 'markdown', title: 'B', content: 'b', now: sameNow });
    expect(first.id).not.toBe(second.id);
    expect(first.id.startsWith('art_')).toBe(true);
    expect(second.id.startsWith('art_')).toBe(true);

    const tool = createToolRegistry().find((t) => t.def.name === 'create_artifact');
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(sameNow);
    try {
      const r1 = await tool.execute(
        { kind: 'markdown', title: 'x', content: '1' },
        { surface: 'work' },
      );
      const r2 = await tool.execute(
        { kind: 'markdown', title: 'y', content: '2' },
        { surface: 'work' },
      );
      expect(r1.artifact.id).toMatch(/^art_/);
      expect(r2.artifact.id).toMatch(/^art_/);
      expect(r1.artifact.id).not.toBe(r2.artifact.id);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('create_artifact 拒绝非法 kind 且不产出 artifact', async () => {
    const res = await createArtifactTool.execute(
      { kind: 'exe', title: 't', content: 'x' },
      { surface: 'work' },
    );
    expect(res.artifact).toBeUndefined();
    expect(res.ok).toBe(false);
    expect(res.content).toContain('工具失败：');
    expect(ARTIFACT_KINDS).toEqual(['html', 'markdown', 'docx', 'pptx', 'csv']);
  });
});

describe('truncate 纯函数', () => {
  it('短文本原样返回；超长按码点截断且总长不超过上限（含省略号）', () => {
    expect(truncate('方块之家', 10)).toBe('方块之家');
    expect(truncate('方块之家生日快乐', 4)).toBe('方块之…');
    expect(truncate('abcd', 4)).toBe('abcd');
    const cut = truncate('a'.repeat(50), 10);
    expect(cut).toHaveLength(10);
    expect(cut.endsWith('…')).toBe(true);
    // 按码点截断，不把 emoji 的代理对劈开
    expect(truncate('🎉🎉🎉', 2)).toBe('🎉…');
  });

  it('空值 / 非正上限安全；保留换行', () => {
    expect(truncate(null, 10)).toBe('');
    expect(truncate(undefined, 10)).toBe('');
    expect(truncate('abc', 0)).toBe('');
    expect(truncate('abc', -5)).toBe('');
    expect(truncate('abc', Number.NaN)).toBe('');
    expect(truncate('第一行\n第二行', 20)).toBe('第一行\n第二行');
  });
});

describe('memory_search 纯函数', () => {
  it('normalizeMemoryChunks：最多 6 条、content 截 260 字、字段归一', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      title: `记忆 ${i}`,
      content: `${i}:${'字'.repeat(300)}`,
      source_type: 'core_memory',
      source_id: `s${i}`,
      similarity: 0.5 + i / 100,
      embedding_model: 'ignored',
    }));
    const chunks = normalizeMemoryChunks(rows);
    expect(chunks).toHaveLength(6);
    expect(chunks[0]).toEqual({
      title: '记忆 0',
      content: `0:${'字'.repeat(257)}…`,
      source_type: 'core_memory',
      source_id: 's0',
      similarity: 0.5,
    });
    expect(Array.from(chunks[0].content)).toHaveLength(260);
  });

  it('normalizeMemoryChunks：过滤非对象 / 空内容 / 非法 similarity', () => {
    const chunks = normalizeMemoryChunks([
      null,
      'bad',
      { title: '空', content: '   ' },
      {
        title: ' 好 ',
        content: ' 内容 ',
        source_type: 'cloud_entry',
        source_id: 9,
        similarity: 'bad',
      },
    ]);
    expect(chunks).toEqual([
      {
        title: '好',
        content: '内容',
        source_type: 'cloud_entry',
        source_id: '9',
        similarity: null,
      },
    ]);
    expect(normalizeMemoryChunks(null)).toEqual([]);
    expect(normalizeMemoryChunks('bad')).toEqual([]);
  });

  it('normalizeMemorySources：过滤白名单外与非字符串，去重保序', () => {
    expect(normalizeMemorySources(['cloud_entry', 'bogus', 'cloud_entry', 7, ''])).toEqual([
      'cloud_entry',
    ]);
    expect(normalizeMemorySources('forum_memory')).toEqual(['forum_memory']);
    expect(normalizeMemorySources(['bogus'])).toEqual([]);
    expect(normalizeMemorySources(undefined)).toEqual([]);
  });

  it('白名单与 knowledge-search-api.js 的单一真源一致（防漂移）', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../src/utils/api/treehole/knowledge-search-api.js'),
      'utf8',
    );
    const match = source.match(/ALLOWED_KNOWLEDGE_SOURCE_TYPES = \[([\s\S]*?)\];/);
    expect(match).not.toBeNull();
    const apiTypes = [...match[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...ALLOWED_MEMORY_SOURCES].sort()).toEqual(apiTypes.sort());
  });
});

describe('web_search 工具', () => {
  it('Tavily 成功：payload 固定、content/sources/summary 按约定格式', async () => {
    searchVaultTavily.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        results: [
          { title: '方块 wiki', url: 'https://example.com/a', content: 'A'.repeat(400) },
          { title: '第二篇', url: 'https://example.com/b', content: '短内容' },
        ],
      },
      error: null,
    });
    const res = await toolOf('web_search').execute({ query: ' 方块之家 ' }, { surface: 'chat' });
    expect(searchVaultTavily).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { query: '方块之家', max_results: 5, include_answer: false },
        timeoutMs: 12000,
      }),
    );
    expect(searchVaultFree).not.toHaveBeenCalled();
    expect(res.ok).not.toBe(false);
    expect(res.summary).toBe('联网检索「方块之家」（2 条）');
    expect(res.content).toContain('[W1] 方块 wiki\nhttps://example.com/a\n');
    expect(res.content).toContain('[W2] 第二篇\nhttps://example.com/b\n短内容');
    expect(res.content).not.toContain('A'.repeat(301));
    expect(res.sources).toEqual([
      { title: '方块 wiki', url: 'https://example.com/a' },
      { title: '第二篇', url: 'https://example.com/b' },
    ]);
  });

  it('Tavily 失败时回落 searchVaultFree', async () => {
    searchVaultTavily.mockResolvedValue({
      ok: false,
      status: 500,
      data: null,
      error: { message: 'tavily down' },
    });
    searchVaultFree.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        results: [{ title: '免费结果', url: 'https://example.com/free', content: '内容' }],
      },
      error: null,
    });
    const res = await toolOf('web_search').execute({ query: 'q' }, { surface: 'chat' });
    expect(searchVaultTavily).toHaveBeenCalledTimes(1);
    expect(searchVaultFree).toHaveBeenCalledTimes(1);
    expect(res.ok).not.toBe(false);
    expect(res.summary).toBe('联网检索「q」（1 条）');
    expect(res.content).toBe('[W1] 免费结果\nhttps://example.com/free\n内容');
    expect(res.sources).toEqual([{ title: '免费结果', url: 'https://example.com/free' }]);
  });

  it('两条通道都失败 / 空 query / 抛错：返回 ok:false 而不抛错', async () => {
    searchVaultTavily.mockResolvedValue({
      ok: false,
      status: 500,
      data: null,
      error: { message: 'tavily down' },
    });
    searchVaultFree.mockResolvedValue({
      ok: false,
      status: 503,
      data: null,
      error: { message: '免费通道也挂了' },
    });
    const failed = await toolOf('web_search').execute({ query: 'q' }, { surface: 'chat' });
    expect(failed.ok).toBe(false);
    expect(failed.content).toBe('工具失败：免费通道也挂了');
    expect(failed.summary).toBe('联网检索失败');
    expect(failed.sources).toBeUndefined();

    searchVaultTavily.mockReset();
    const empty = await toolOf('web_search').execute({ query: '   ' }, { surface: 'chat' });
    expect(empty.ok).toBe(false);
    expect(searchVaultTavily).not.toHaveBeenCalled();
    expect(empty.content).toContain('工具失败：');

    searchVaultTavily.mockRejectedValue(new Error('网络断开'));
    const thrown = await toolOf('web_search').execute({ query: 'q' }, { surface: 'chat' });
    expect(thrown.ok).toBe(false);
    expect(thrown.content).toBe('工具失败：网络断开');
    expect(thrown.summary).toBe('联网检索失败');
  });

  it('无结果时仍成功返回（0 条 + 兜底文案）', async () => {
    searchVaultTavily.mockResolvedValue({
      ok: true,
      status: 200,
      data: { results: [] },
      error: null,
    });
    const res = await toolOf('web_search').execute({ query: '冷门词' }, { surface: 'chat' });
    expect(res.ok).not.toBe(false);
    expect(res.summary).toBe('联网检索「冷门词」（0 条）');
    expect(res.content).toBe('未找到相关网页结果');
    expect(res.sources).toEqual([]);
  });
});

describe('memory_search 工具', () => {
  it('默认无 sources：sourceTypes undefined、limit 6、ensureIndexed true', async () => {
    searchBolekKnowledgeForAI.mockResolvedValue({
      ok: true,
      data: {
        chunks: [
          {
            title: '用户偏好',
            content: '喜欢蓝色',
            source_type: 'core_memory',
            source_id: 's1',
            similarity: 0.9,
          },
          {
            title: '云笔记',
            content: 'B'.repeat(400),
            source_type: 'cloud_entry',
            source_id: 's2',
            similarity: 0.5,
          },
        ],
      },
      error: null,
    });
    const res = await toolOf('memory_search').execute({ query: ' 偏好 ' }, { surface: 'chat' });
    expect(searchBolekKnowledgeForAI).toHaveBeenCalledWith({
      query: '偏好',
      sourceTypes: undefined,
      limit: 6,
      ensureIndexed: true,
    });
    expect(res.ok).not.toBe(false);
    expect(res.summary).toBe('查阅 Bolek 记忆（2 条）');
    expect(res.content).toContain('[M1] 用户偏好（core_memory）\n喜欢蓝色');
    expect(res.content).toContain('[M2] 云笔记（cloud_entry）\n');
    expect(res.content).not.toContain('B'.repeat(261));
  });

  it('sources 过滤白名单后透传；全非法回落 undefined（不传限定）', async () => {
    searchBolekKnowledgeForAI.mockResolvedValue({
      ok: true,
      data: { chunks: [] },
      error: null,
    });
    await toolOf('memory_search').execute(
      { query: '云', sources: ['cloud_entry', 'bogus'] },
      { surface: 'chat' },
    );
    expect(searchBolekKnowledgeForAI).toHaveBeenLastCalledWith({
      query: '云',
      sourceTypes: ['cloud_entry'],
      limit: 6,
      ensureIndexed: true,
    });
    await toolOf('memory_search').execute({ query: '云', sources: ['bogus'] }, { surface: 'chat' });
    expect(searchBolekKnowledgeForAI).toHaveBeenLastCalledWith({
      query: '云',
      sourceTypes: undefined,
      limit: 6,
      ensureIndexed: true,
    });
  });

  it('空结果 / API ok:false / 抛错 / 空 query：都不抛错并准确标注', async () => {
    searchBolekKnowledgeForAI.mockResolvedValue({ ok: true, data: { chunks: [] }, error: null });
    const empty = await toolOf('memory_search').execute({ query: '无' }, { surface: 'chat' });
    expect(empty.ok).not.toBe(false);
    expect(empty.summary).toBe('查阅 Bolek 记忆（0 条）');
    expect(empty.content).toBe('没有查到相关记忆');

    searchBolekKnowledgeForAI.mockResolvedValue({
      ok: false,
      data: null,
      error: { message: '向量检索失败' },
    });
    const failed = await toolOf('memory_search').execute({ query: 'x' }, { surface: 'chat' });
    expect(failed.ok).toBe(false);
    expect(failed.content).toBe('工具失败：向量检索失败');
    expect(failed.summary).toBe('查阅 Bolek 记忆失败');

    searchBolekKnowledgeForAI.mockRejectedValue(new Error('boom'));
    const thrown = await toolOf('memory_search').execute({ query: 'x' }, { surface: 'chat' });
    expect(thrown.ok).toBe(false);
    expect(thrown.content).toBe('工具失败：boom');

    searchBolekKnowledgeForAI.mockReset();
    const blank = await toolOf('memory_search').execute({ query: '' }, { surface: 'chat' });
    expect(blank.ok).toBe(false);
    expect(searchBolekKnowledgeForAI).not.toHaveBeenCalled();
  });
});

describe('site_search 工具', () => {
  const productCards = [
    { kind: 'product', id: '7', title: '方块杯', url: '/shop', rmbPrice: 1990 },
    { kind: 'product', id: '8', title: '斜挎包', url: '/shop', rmbPrice: 2990 },
  ];

  it('product：调用 searchProductsForCards(query, ids, limit 4)，返回卡片与证据行', async () => {
    searchProductsForCards.mockResolvedValue(productCards);
    const res = await toolOf('site_search').execute(
      { kind: 'product', query: '方块', ids: [7, '8'] },
      { surface: 'chat' },
    );
    expect(searchProductsForCards).toHaveBeenCalledWith({
      query: '方块',
      ids: [7, '8'],
      limit: 4,
    });
    expect(res.ok).not.toBe(false);
    expect(res.cards).toEqual(productCards);
    expect(res.summary).toBe('检索站内商品（2 项）');
    expect(res.content).toBe('[卡片 product #7] 方块杯\n[卡片 product #8] 斜挎包');
  });

  it('compare：一张 product_compare 卡；无命中时无 cards 且给出指定文案', async () => {
    const compareCard = {
      kind: 'product_compare',
      title: '商品对比',
      items: [productCards[0], productCards[1]],
      dimensions: [{ key: 'price', label: '价格', values: ['¥19.90', '¥29.90'] }],
    };
    compareProductsForCards.mockResolvedValue(compareCard);
    const res = await toolOf('site_search').execute(
      { kind: 'compare', ids: ['7', '8'] },
      { surface: 'chat' },
    );
    expect(compareProductsForCards).toHaveBeenCalledWith({
      query: '',
      ids: ['7', '8'],
      limit: 4,
    });
    expect(res.cards).toEqual([compareCard]);
    expect(res.summary).toBe('检索站内商品对比（1 项）');
    expect(res.content).toBe('[卡片 product_compare] 商品对比（方块杯 / 斜挎包）');

    compareProductsForCards.mockResolvedValue(null);
    const none = await toolOf('site_search').execute(
      { kind: 'compare', query: '不存在' },
      { surface: 'chat' },
    );
    expect(none.cards).toBeUndefined();
    expect(none.content).toBe('没有找到可对比的商品');
    expect(none.summary).toBe('检索站内商品对比（0 项）');
    expect(none.ok).not.toBe(false);
  });

  it('news / activity / post 调用对应数据层并带正确 label', async () => {
    searchNewsForCards.mockResolvedValue([
      { kind: 'news', id: '11', title: '更新公告', url: '/news/11' },
    ]);
    searchActivitiesForCards.mockResolvedValue([
      { kind: 'activity', id: '21', title: '周末活动', url: '/newsroom?tab=activities' },
    ]);
    searchPostsForCards.mockResolvedValue([
      { kind: 'forum_post', id: '31', title: '论坛帖', url: '/forum/post/31' },
    ]);

    const news = await toolOf('site_search').execute(
      { kind: 'news', query: '公告' },
      { surface: 'chat' },
    );
    expect(searchNewsForCards).toHaveBeenCalledWith({ query: '公告', limit: 5 });
    expect(news.summary).toBe('检索站内新闻（1 项）');
    expect(news.content).toBe('[卡片 news #11] 更新公告');

    const activity = await toolOf('site_search').execute(
      { kind: 'activity', query: '活动' },
      { surface: 'chat' },
    );
    expect(searchActivitiesForCards).toHaveBeenCalledWith({ query: '活动', limit: 5 });
    expect(activity.summary).toBe('检索站内活动（1 项）');
    expect(activity.content).toBe('[卡片 activity #21] 周末活动');

    const post = await toolOf('site_search').execute(
      { kind: 'post', query: '帖' },
      { surface: 'chat' },
    );
    expect(searchPostsForCards).toHaveBeenCalledWith({ query: '帖', limit: 4 });
    expect(post.summary).toBe('检索站内帖子（1 项）');
    expect(post.content).toBe('[卡片 forum_post #31] 论坛帖');

    // view 只是可接受的提示参数，不影响数据层调用
    await toolOf('site_search').execute(
      { kind: 'news', query: '公告', view: 'newsroom' },
      { surface: 'chat' },
    );
    expect(searchNewsForCards).toHaveBeenLastCalledWith({ query: '公告', limit: 5 });
  });

  it('content 为紧凑证据且总长 ≤ 500 字（超长标题被截断）', async () => {
    const longCards = Array.from({ length: 5 }, (_, i) => ({
      kind: 'news',
      id: `${i + 1}`,
      title: `很长的新闻标题${i}${'长'.repeat(180)}`,
      url: `/news/${i + 1}`,
    }));
    expect(buildSiteEvidence(longCards).length).toBeLessThanOrEqual(500);
    searchNewsForCards.mockResolvedValue(longCards);
    const res = await toolOf('site_search').execute({ kind: 'news' }, { surface: 'chat' });
    expect(res.cards).toEqual(longCards);
    expect(res.content.length).toBeLessThanOrEqual(500);
    expect(res.summary).toBe('检索站内新闻（5 项）');
  });

  it('证据行格式：普通卡带 kind/id，对比卡无 id 时带商品名', () => {
    expect(formatSiteCardEvidence(productCards[0])).toBe('[卡片 product #7] 方块杯');
    expect(
      formatSiteCardEvidence({
        kind: 'product_compare',
        title: '商品对比',
        items: [productCards[0], productCards[1]],
        dimensions: [],
      }),
    ).toBe('[卡片 product_compare] 商品对比（方块杯 / 斜挎包）');
    expect(SITE_SEARCH_KINDS).toEqual(['product', 'news', 'activity', 'post', 'compare']);
  });

  it('非法 kind / 空结果 / 数据层抛错：ok:false 或空态文案，不抛错', async () => {
    const bad = await toolOf('site_search').execute({ kind: 'video' }, { surface: 'chat' });
    expect(bad.ok).toBe(false);
    expect(bad.content).toContain('工具失败：');
    expect(searchProductsForCards).not.toHaveBeenCalled();

    searchProductsForCards.mockResolvedValue([]);
    const empty = await toolOf('site_search').execute(
      { kind: 'product', query: '无' },
      { surface: 'chat' },
    );
    expect(empty.ok).not.toBe(false);
    expect(empty.cards).toBeUndefined();
    expect(empty.content).toBe('没有找到相关商品');
    expect(empty.summary).toBe('检索站内商品（0 项）');

    searchProductsForCards.mockRejectedValue(new Error('db down'));
    const failed = await toolOf('site_search').execute(
      { kind: 'product', query: 'x' },
      { surface: 'chat' },
    );
    expect(failed.ok).toBe(false);
    expect(failed.content).toBe('工具失败：db down');
    expect(failed.summary).toBe('站内检索失败');
  });
});
