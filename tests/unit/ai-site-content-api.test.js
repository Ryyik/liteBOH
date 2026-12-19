// tests/unit/ai-site-content-api.test.js
// 数据层（唯一碰 supabase 的文件）接线守卫：mock supabase + getPosts，锁住查询构造、
// id 顺序还原、limit 封顶、空对比返回 null 与错误 rethrow。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state = {
    results: {},
    queues: {},
    calls: [],
  };
  const reset = () => {
    state.results = {};
    state.queues = {};
    state.calls = [];
  };
  const supabase = {
    from: vi.fn((table) => {
      const record =
        (method) =>
        (...args) => {
          state.calls.push({ table, method, args });
          return query;
        };
      const query = {
        select: record('select'),
        eq: record('eq'),
        in: record('in'),
        or: record('or'),
        order: record('order'),
        limit: record('limit'),
        then: (resolve, reject) => {
          const queue = state.queues[table];
          const result =
            Array.isArray(queue) && queue.length
              ? queue.shift()
              : (state.results[table] ?? { data: [], error: null });
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
    }),
  };
  const getPosts = vi.fn();
  const loggerWarn = vi.fn();
  return { state, reset, supabase, getPosts, loggerWarn };
});

vi.mock('@/utils/supabase-client.js', () => ({ supabase: h.supabase }));
vi.mock('@/utils/logger.js', () => ({
  logger: { warn: h.loggerWarn, info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/utils/api/forum/post-api.js', () => ({ getPosts: h.getPosts }));

import {
  searchProductsForCards,
  compareProductsForCards,
  searchNewsForCards,
  searchActivitiesForCards,
  searchPostsForCards,
} from '../../src/utils/api/ai-site-content-api.js';

const PRODUCT_FIELDS =
  'id,category,title,description,stock,image,specifications,is_active,points_cost,is_purchasable,payment_mode,rmb_price,sort_order';

const callsOf = (table, method) =>
  h.state.calls.filter((call) => call.table === table && (!method || call.method === method));

beforeEach(() => {
  h.reset();
  vi.clearAllMocks();
});

describe('ai-site-content-api 商品查询', () => {
  it('ids 分支：is_active=true + .in(id) + 按传入顺序还原 + limit 取 ids 数', async () => {
    h.state.results.products = {
      data: [
        { id: 1, title: '一', payment_mode: 'points_only' },
        { id: 3, title: '三', payment_mode: 'rmb_only' },
      ],
      error: null,
    };
    const cards = await searchProductsForCards({ ids: ['3', '1', 'bad'], limit: 5 });

    expect(h.supabase.from).toHaveBeenCalledWith('products');
    expect(callsOf('products', 'select')[0].args[0]).toBe(PRODUCT_FIELDS);
    expect(callsOf('products', 'eq')).toEqual([
      expect.objectContaining({ args: ['is_active', true] }),
    ]);
    // 非数字 id 被剔除，去重后传给 .in()
    expect(callsOf('products', 'in')).toEqual([
      expect.objectContaining({ args: ['id', ['3', '1']] }),
    ]);
    expect(callsOf('products', 'or')).toEqual([]);
    expect(callsOf('products', 'order').map((c) => c.args)).toEqual([
      ['sort_order', { ascending: true }],
      ['id', { ascending: true }],
    ]);
    expect(callsOf('products', 'limit')[0].args[0]).toBe(2);
    // 结果按调用方传入的 id 顺序（3 → 1），不是 DB 返回顺序
    expect(cards.map((c) => c.id)).toEqual(['3', '1']);
    expect(cards.map((c) => c.url)).toEqual(['/shop', '/shop']);
  });

  it('query 分支：多关键词拆词后各自 OR 命中 title/description/category', async () => {
    h.state.results.products = { data: [], error: null };
    await searchProductsForCards({ query: '方块,杯' });
    expect(callsOf('products', 'in')).toEqual([]);
    expect(callsOf('products', 'or')[0].args[0]).toBe(
      'title.ilike.%方块%,description.ilike.%方块%,category.ilike.%方块%,title.ilike.%杯%,description.ilike.%杯%,category.ilike.%杯%',
    );
    expect(callsOf('products', 'limit')[0].args[0]).toBe(6);
  });

  it('query 零命中时回退在售列表（不返回空手而归的 0 项）', async () => {
    h.state.queues.products = [
      { data: [], error: null },
      {
        data: [{ id: 9, title: '周边福袋', category: '周边', payment_mode: 'points_only' }],
        error: null,
      },
    ];
    const cards = await searchProductsForCards({ query: '周边' });
    expect(callsOf('products', 'or')).toHaveLength(1);
    expect(cards.map((card) => card.id)).toEqual(['9']);
    expect(callsOf('products', 'eq')).toHaveLength(2);
  });

  it('默认分支：无条件取在售列表；limit 封顶 12、非法值回落默认 6', async () => {
    h.state.results.products = { data: [], error: null };
    await searchProductsForCards({});
    expect(callsOf('products', 'in')).toEqual([]);
    expect(callsOf('products', 'or')).toEqual([]);
    expect(callsOf('products', 'eq')[0].args).toEqual(['is_active', true]);

    h.state.calls = [];
    await searchProductsForCards({ limit: 999 });
    expect(callsOf('products', 'limit')[0].args[0]).toBe(12);

    h.state.calls = [];
    await searchProductsForCards({ limit: 0 });
    expect(callsOf('products', 'limit')[0].args[0]).toBe(6);
  });
});

describe('ai-site-content-api 商品对比', () => {
  it('空结果返回 null（不构造对比卡）', async () => {
    h.state.results.products = { data: [], error: null };
    const card = await compareProductsForCards({ query: '不存在' });
    expect(card).toBeNull();
    expect(callsOf('products', 'eq')[0].args).toEqual(['is_active', true]);
  });

  it('非空结果构造对比卡，limit 默认 4 封顶 6', async () => {
    h.state.results.products = {
      data: [
        {
          id: 1,
          title: 'A',
          payment_mode: 'points_only',
          specifications: [{ label: '配色', value: '蓝' }],
        },
        {
          id: 2,
          title: 'B',
          payment_mode: 'rmb_only',
          specifications: [{ label: '配色', value: '卡其' }],
        },
      ],
      error: null,
    };
    const card = await compareProductsForCards({ query: '包', limit: 99 });
    expect(card.kind).toBe('product_compare');
    expect(card.items).toHaveLength(2);
    for (const dim of card.dimensions) expect(dim.values).toHaveLength(2);
    expect(callsOf('products', 'limit')[0].args[0]).toBe(6);
  });
});

describe('ai-site-content-api 新闻 / 活动', () => {
  it('news：查询列 + or(title/excerpt/category) + date 倒序 + limit 封顶 10 + 卡片映射', async () => {
    h.state.results.news = {
      data: [
        {
          id: 3,
          title: '公告',
          excerpt: 'e',
          image: '',
          date: '2026-12-01',
          author: 'a',
          category: '新闻',
        },
      ],
      error: null,
    };
    const cards = await searchNewsForCards({ query: '公告', limit: 50 });
    expect(callsOf('news', 'select')[0].args[0]).toBe(
      'id,category,title,excerpt,date,author,image',
    );
    expect(callsOf('news', 'or')[0].args[0]).toBe(
      'title.ilike.%公告%,excerpt.ilike.%公告%,category.ilike.%公告%',
    );
    expect(callsOf('news', 'order')[0].args).toEqual(['date', { ascending: false }]);
    expect(callsOf('news', 'limit')[0].args[0]).toBe(10);
    expect(cards[0]).toMatchObject({ kind: 'news', id: '3', url: '/news/3' });
  });

  it('activities：查询列 + or(title/description) + date 倒序 + 默认 limit 5 + 固定活动链接', async () => {
    h.state.results.activities = {
      data: [{ id: 5, title: '活动', image: '', date: '12-01', description: 'd' }],
      error: null,
    };
    const cards = await searchActivitiesForCards({ query: '活动' });
    expect(callsOf('activities', 'select')[0].args[0]).toBe('id,title,date,image,description');
    expect(callsOf('activities', 'or')[0].args[0]).toBe(
      'title.ilike.%活动%,description.ilike.%活动%',
    );
    expect(callsOf('activities', 'order')[0].args).toEqual(['date', { ascending: false }]);
    expect(callsOf('activities', 'limit')[0].args[0]).toBe(5);
    expect(cards[0]).toMatchObject({ kind: 'activity', id: '5', url: '/newsroom?tab=activities' });
  });
});

describe('ai-site-content-api 论坛帖子', () => {
  it('走 getPosts：searchQuery + pageSize 映射，不传不支持的 sortMode，并截断到 limit', async () => {
    h.getPosts.mockResolvedValue({
      data: [
        {
          id: 'p1',
          title: '帖1',
          content: '<p>正文</p>',
          author_username: 'u',
          like_count: 3,
          comment_count: 2,
        },
        { id: 'p2', title: '帖2', content: 'x', author_username: 'v' },
        { id: 'p3', title: '帖3', content: 'y', author_username: 'w' },
      ],
      error: null,
    });
    const cards = await searchPostsForCards({ query: ' 方块 ', limit: 2 });
    expect(h.getPosts).toHaveBeenCalledTimes(1);
    const [userId, options] = h.getPosts.mock.calls[0];
    expect(userId).toBeNull();
    expect(options).toEqual({ searchQuery: '方块', pageSize: 2 });
    // getPosts 只认 latest / hottest，relevance 会被静默回落 —— 这里不得依赖它
    expect(options.sortMode).toBeUndefined();
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ kind: 'forum_post', id: 'p1', url: '/forum/post/p1' });
    expect(cards[0].excerpt).not.toContain('<p>');
  });

  it('limit 默认 4、封顶 8', async () => {
    h.getPosts.mockResolvedValue({ data: [], error: null });
    await searchPostsForCards({ query: 'x', limit: 99 });
    expect(h.getPosts.mock.calls[0][1].pageSize).toBe(8);
    await searchPostsForCards({ query: 'x', limit: 0 });
    expect(h.getPosts.mock.calls[1][1].pageSize).toBe(4);
  });
});

describe('ai-site-content-api 错误路径', () => {
  it('products / news / activities 查询错误：logger.warn 后原样 rethrow（不伪装成空结果）', async () => {
    const productErr = { message: 'products boom' };
    h.state.results.products = { data: null, error: productErr };
    await expect(searchProductsForCards({ query: 'x' })).rejects.toBe(productErr);
    expect(h.loggerWarn).toHaveBeenCalled();

    const newsErr = { message: 'news boom' };
    h.state.results.news = { data: null, error: newsErr };
    await expect(searchNewsForCards({ query: 'x' })).rejects.toBe(newsErr);

    const activityErr = { message: 'activities boom' };
    h.state.results.activities = { data: null, error: activityErr };
    await expect(searchActivitiesForCards({ query: 'x' })).rejects.toBe(activityErr);
    expect(h.loggerWarn).toHaveBeenCalledTimes(3);
  });

  it('posts 错误：logger.warn 后 rethrow', async () => {
    const postErr = { message: 'posts boom' };
    h.getPosts.mockResolvedValue({ data: [], error: postErr });
    await expect(searchPostsForCards({ query: 'x' })).rejects.toBe(postErr);
    expect(h.loggerWarn).toHaveBeenCalled();
  });
});
