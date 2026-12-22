import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock('../../src/utils/supabase-client.js', () => ({
  supabase: { from: mocks.from },
}));

vi.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: mocks.loggerError,
  },
}));

import { fetchNewYearRecap } from '../../src/utils/api/new-year-recap-api.js';

/**
 * supabase-js 的链式查询构造器是 thenable：这里记录每一步参数，
 * 在被 await 时交给 handler 决定返回 `{ data, count, error }`。
 */
function makeQuery(handler) {
  const state = {
    cols: '',
    selectOpts: {},
    or: null,
    gte: null,
    lt: null,
    orders: [],
    range: null,
  };
  const query = {
    select(cols, opts) {
      state.cols = cols;
      state.selectOpts = opts || {};
      return query;
    },
    or(expr) {
      state.or = expr;
      return query;
    },
    gte(col, val) {
      state.gte = [col, val];
      return query;
    },
    lt(col, val) {
      state.lt = [col, val];
      return query;
    },
    order(col, opts) {
      state.orders.push([col, opts]);
      return query;
    },
    range(from, to) {
      state.range = [from, to];
      return query;
    },
    then(resolve, reject) {
      Promise.resolve()
        .then(() => handler(state))
        .then(resolve, reject);
    },
  };
  return query;
}

const POSTS = [
  {
    id: 'p1',
    content: '第一条帖子',
    created_at: '2026-03-01T00:00:00+08:00',
    like_count: 5,
  },
  {
    id: 'p2',
    content: '第二条帖子',
    created_at: '2026-04-01T00:00:00+08:00',
    like_count: 2,
  },
  {
    id: 'p3',
    content: '第三条帖子',
    created_at: '2026-03-15T12:00:00+08:00',
    like_count: 5,
  },
];

describe('new-year-recap-api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('聚合成功：总数 / 点赞和 / 月度分布 / 精选三帖（赞数并列取更新）', async () => {
    const calls = [];
    mocks.from.mockImplementation((table) => {
      expect(table).toBe('posts');
      return makeQuery((state) => {
        calls.push(state);
        return { data: POSTS, count: POSTS.length, error: null };
      });
    });

    const result = await fetchNewYearRecap(2026);

    expect(result).toEqual({
      year: 2026,
      postsCount: 3,
      likesTotal: 12,
      monthlyPosts: [0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0],
      topPosts: [
        { id: 'p3', title: '第三条帖子', likes: 5, date: '2026-03-15' },
        { id: 'p1', title: '第一条帖子', likes: 5, date: '2026-03-01' },
        { id: 'p2', title: '第二条帖子', likes: 2, date: '2026-04-01' },
      ],
      calendarEvents: [
        {
          id: 'p1',
          month: 2,
          day: 1,
          date: '2026-03-01',
          title: '第一条帖子',
          fullTitle: '',
          content: '第一条帖子',
          author: '',
          likes: 5,
          image: null,
          images: [],
        },
        {
          id: 'p3',
          month: 2,
          day: 15,
          date: '2026-03-15',
          title: '第三条帖子',
          fullTitle: '',
          content: '第三条帖子',
          author: '',
          likes: 5,
          image: null,
          images: [],
        },
        {
          id: 'p2',
          month: 3,
          day: 1,
          date: '2026-04-01',
          title: '第二条帖子',
          fullTitle: '',
          content: '第二条帖子',
          author: '',
          likes: 2,
          image: null,
          images: [],
        },
      ],
      ok: true,
    });

    // 查询契约：fields / 审核口径 / Asia/Shanghai 自然年边界 / 排序 / 分页
    expect(calls).toHaveLength(1);
    expect(calls[0].cols).toContain('like_count');
    expect(calls[0].cols).toContain('forum_post_images');
    expect(calls[0].selectOpts).toEqual({ count: 'exact' });
    expect(calls[0].or).toBe('status.is.null,status.eq.approved');
    expect(calls[0].gte).toEqual(['created_at', '2026-01-01T00:00:00+08:00']);
    expect(calls[0].lt).toEqual(['created_at', '2027-01-01T00:00:00+08:00']);
    expect(calls[0].orders).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: true }],
    ]);
    expect(calls[0].range).toEqual([0, 999]);
  });

  it('月份按 Asia/Shanghai 归月：跨年边界不串月，越界 / 非法时间不计入月度分布', async () => {
    const rows = [
      { id: 'a', content: '年初', created_at: '2026-01-01T00:00:00+08:00', like_count: 1 },
      { id: 'b', content: '年末', created_at: '2026-12-31T23:59:59+08:00', like_count: 2 },
      // 东八区仍属 2025 年 —— 即便服务端误返回也不计入 2026 的月度柱
      { id: 'c', content: '去年', created_at: '2025-12-31T23:59:59+08:00', like_count: 9 },
      { id: 'd', content: '坏时间', created_at: 'not-a-date', like_count: 3 },
    ];
    mocks.from.mockImplementation(() =>
      makeQuery(() => ({ data: rows, count: rows.length, error: null })),
    );

    const result = await fetchNewYearRecap(2026);

    expect(result.ok).toBe(true);
    expect(result.postsCount).toBe(4);
    expect(result.monthlyPosts[0]).toBe(1);
    expect(result.monthlyPosts[11]).toBe(1);
    expect(result.monthlyPosts.reduce((sum, n) => sum + n, 0)).toBe(2);
    expect(result.likesTotal).toBe(15);
  });

  it('分页拉全量：第二页起不再请求 count，页码按 pageSize 递进', async () => {
    const calls = [];
    const rows = [
      { id: 'x1', content: '甲', created_at: '2026-02-01T00:00:00+08:00', like_count: 4 },
      { id: 'x2', content: '乙', created_at: '2026-05-01T00:00:00+08:00', like_count: 3 },
      { id: 'x3', content: '丙', created_at: '2026-06-01T00:00:00+08:00', like_count: 8 },
    ];
    mocks.from.mockImplementation(() =>
      makeQuery((state) => {
        calls.push(state);
        const [from, to] = state.range;
        return {
          data: rows.slice(from, to + 1),
          count: calls.length === 1 ? rows.length : undefined,
          error: null,
        };
      }),
    );

    const result = await fetchNewYearRecap(2026, { pageSize: 2 });

    expect(calls).toHaveLength(2);
    expect(calls[0].selectOpts).toEqual({ count: 'exact' });
    expect(calls[1].selectOpts).toEqual({});
    expect(calls[0].range).toEqual([0, 1]);
    expect(calls[1].range).toEqual([2, 3]);
    expect(result.postsCount).toBe(3);
    expect(result.likesTotal).toBe(15);
    expect(result.topPosts.map((p) => p.id)).toEqual(['x3', 'x1', 'x2']);
  });

  it('分页上限 maxPages 是明账：postsCount 取 exact 总数，点赞 / 月度只统计已取页', async () => {
    const calls = [];
    const rows = [
      { id: 'm1', content: 'm1', created_at: '2026-01-05T00:00:00+08:00', like_count: 1 },
      { id: 'm2', content: 'm2', created_at: '2026-02-05T00:00:00+08:00', like_count: 2 },
      { id: 'm3', content: 'm3', created_at: '2026-03-05T00:00:00+08:00', like_count: 4 },
      { id: 'm4', content: 'm4', created_at: '2026-04-05T00:00:00+08:00', like_count: 8 },
      { id: 'm5', content: 'm5', created_at: '2026-05-05T00:00:00+08:00', like_count: 16 },
    ];
    mocks.from.mockImplementation(() =>
      makeQuery((state) => {
        calls.push(state);
        const [from, to] = state.range;
        return {
          data: rows.slice(from, to + 1),
          count: calls.length === 1 ? rows.length : undefined,
          error: null,
        };
      }),
    );

    const result = await fetchNewYearRecap(2026, { pageSize: 1, maxPages: 2 });

    expect(calls).toHaveLength(2);
    expect(result.ok).toBe(true);
    expect(result.postsCount).toBe(5);
    expect(result.likesTotal).toBe(3);
    expect(result.monthlyPosts.slice(0, 3)).toEqual([1, 1, 0]);
  });

  it('查询失败（第一页）：返回 { ok: false, error } 且不静默成一年 0 篇', async () => {
    mocks.from.mockImplementation(() =>
      makeQuery(() => ({
        data: null,
        count: null,
        error: { message: 'permission denied for table posts' },
      })),
    );

    const result = await fetchNewYearRecap(2026);

    expect(result).toEqual({
      year: 2026,
      postsCount: 0,
      likesTotal: 0,
      monthlyPosts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      topPosts: [],
      calendarEvents: [],
      ok: false,
      error: 'permission denied for table posts',
    });
    expect(mocks.loggerError).toHaveBeenCalledTimes(1);
  });

  it('查询失败（第二页）：同样透传错误而不是返回半截统计', async () => {
    let page = 0;
    mocks.from.mockImplementation(() =>
      makeQuery((state) => {
        page += 1;
        if (state.range[0] === 0) {
          return { data: POSTS.slice(0, 2), count: 3, error: null };
        }
        return { data: null, count: null, error: { message: 'timeout' } };
      }),
    );

    const result = await fetchNewYearRecap(2026, { pageSize: 2 });

    expect(page).toBe(2);
    expect(result.ok).toBe(false);
    expect(result.error).toBe('timeout');
    expect(result.postsCount).toBe(0);
    expect(result.likesTotal).toBe(0);
  });

  it('请求抛异常：被捕获并返回 { ok: false, error }', async () => {
    mocks.from.mockImplementation(() =>
      makeQuery(() => {
        throw new Error('network down');
      }),
    );

    const result = await fetchNewYearRecap(2026);

    expect(result.ok).toBe(false);
    expect(result.error).toBe('network down');
    expect(mocks.loggerError).toHaveBeenCalledTimes(1);
  });

  it('空年：成功返回全 0 形状，topPosts 为空数组', async () => {
    mocks.from.mockImplementation(() => makeQuery(() => ({ data: [], count: 0, error: null })));

    const result = await fetchNewYearRecap(2025);

    expect(result).toEqual({
      year: 2025,
      postsCount: 0,
      likesTotal: 0,
      monthlyPosts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      topPosts: [],
      calendarEvents: [],
      ok: true,
    });
  });

  it('年度日历：当年全量帖子都进日历（不抽样）；有图带 image、作者去 @、未过审图按无图；同日排序有图优先', async () => {
    const img = (id, status = 'approved') => ({
      id,
      url: `https://res.cloudinary.com/demo/image/upload/v1/${id}.png`,
      width: 800,
      height: 600,
      sort_order: 0,
      moderation_status: status,
    });
    const rows = [
      {
        id: 'm-photo-a',
        content: '五月有图甲',
        created_at: '2026-05-02T10:00:00+08:00',
        like_count: 8,
        author_username: '@小方',
        forum_post_images: [img('a1'), img('a2')],
      },
      {
        id: 'm-photo-b',
        content: '五月有图乙',
        created_at: '2026-05-03T10:00:00+08:00',
        like_count: 2,
        author_username: '阿明',
        forum_post_images: [img('b1')],
      },
      {
        id: 'm-text-a',
        content: '五月文字甲',
        created_at: '2026-05-04T10:00:00+08:00',
        like_count: 4,
        author_username: '路人',
      },
      {
        id: 'm-text-b',
        content: '五月文字乙',
        created_at: '2026-05-05T10:00:00+08:00',
        like_count: 1,
      },
      {
        id: 'u-1',
        content: '未过审的图',
        created_at: '2026-07-01T10:00:00+08:00',
        like_count: 9,
        forum_post_images: [img('u1', 'pending')],
      },
      // 同一天：无图但赞多 vs 有图但赞少 → 有图的排前面
      {
        id: 'same-text',
        content: '同日文字',
        created_at: '2026-08-01T09:00:00+08:00',
        like_count: 50,
      },
      {
        id: 'same-photo',
        content: '同日照片',
        created_at: '2026-08-01T10:00:00+08:00',
        like_count: 1,
        forum_post_images: [img('d1')],
      },
    ];
    mocks.from.mockImplementation(() =>
      makeQuery(() => ({ data: rows, count: rows.length, error: null })),
    );

    const result = await fetchNewYearRecap(2026);
    expect(result.ok).toBe(true);
    // 全量：7 篇全进日历，不按月限量
    expect(result.calendarEvents).toHaveLength(rows.length);

    const byId = Object.fromEntries(result.calendarEvents.map((ev) => [ev.id, ev]));
    expect(byId['m-photo-a']).toMatchObject({
      month: 4,
      day: 2,
      date: '2026-05-02',
      title: '五月有图甲',
      author: '小方',
      likes: 8,
    });
    expect(byId['m-photo-a'].image).toBeTruthy();
    expect(byId['m-photo-a'].image.url).toContain('a1.png');
    expect(byId['m-photo-a'].image.detailUrl).toContain('a1.png');
    // 完整贴：全部已过审图都在 images，image 仍是第一张（供贴纸）；未过审图不进 images
    expect(byId['m-photo-a'].images).toHaveLength(2);
    expect(byId['m-photo-a'].images.map((img) => img.url)).toEqual([
      expect.stringContaining('a1.png'),
      expect.stringContaining('a2.png'),
    ]);
    expect(byId['u-1'].images).toEqual([]);
    expect(byId['m-photo-a'].content).toBe('五月有图甲');
    expect(byId['m-photo-a'].fullTitle).toBe('');
    expect(byId['m-text-a']).toMatchObject({ title: '五月文字甲', author: '路人', image: null });
    expect(byId['m-photo-b']).toBeTruthy();
    expect(byId['m-text-b']).toBeTruthy();
    // 未过审图不算 image → 当文字便签
    expect(byId['u-1']).toMatchObject({ image: null, month: 6, day: 1, title: '未过审的图' });

    // 同日排序：有图的在无图的前面（即使赞更少）
    const sameDay = result.calendarEvents
      .filter((ev) => ev.date === '2026-08-01')
      .map((ev) => ev.id);
    expect(sameDay).toEqual(['same-photo', 'same-text']);

    // 整体按日期升序
    const order = result.calendarEvents.map((ev) => ev.date);
    expect(order).toEqual([...order].sort());
  });

  it('完整贴字段：带【标题】的帖子拆出 fullTitle 与完整正文（不截断），多图全带 detailUrl', async () => {
    const longBody =
      '第一段正文。\n\n第二段正文：这里写得很长，超过十八个字的摘要上限也一个字都不截断，全部保留。';
    const rows = [
      {
        id: 'long-1',
        content: `【年度长帖】\n${longBody}`,
        created_at: '2026-09-01T10:00:00+08:00',
        like_count: 3,
        author_username: '长文作者',
        forum_post_images: [
          {
            id: 'l1',
            url: 'https://res.cloudinary.com/demo/image/upload/v1/l1.png',
            width: 800,
            height: 600,
            sort_order: 0,
            moderation_status: 'approved',
          },
          {
            id: 'l2',
            url: 'https://res.cloudinary.com/demo/image/upload/v1/l2.png',
            width: 640,
            height: 480,
            sort_order: 1,
            moderation_status: 'approved',
          },
          {
            id: 'l3',
            url: 'https://res.cloudinary.com/demo/image/upload/v1/l3.png',
            width: 640,
            height: 480,
            sort_order: 2,
            moderation_status: 'pending',
          },
        ],
      },
    ];
    mocks.from.mockImplementation(() =>
      makeQuery(() => ({ data: rows, count: rows.length, error: null })),
    );

    const result = await fetchNewYearRecap(2026);
    expect(result.ok).toBe(true);
    const ev = result.calendarEvents[0];
    expect(ev.fullTitle).toBe('年度长帖');
    expect(ev.content).toBe(longBody);
    expect(ev.content.length).toBeGreaterThan(30);
    expect(ev.title.length).toBeLessThanOrEqual(19);
    expect(ev.images).toHaveLength(2);
    expect(ev.images[1].detailUrl).toContain('l2.png');
    expect(ev.image.url).toContain('l1.png');
  });

  it('精选帖最多 3 条，且 like_count 为空 / 负数按 0 处理', async () => {
    const rows = [
      { id: 'z1', content: '一', created_at: '2026-01-01T00:00:00+08:00', like_count: null },
      { id: 'z2', content: '二', created_at: '2026-01-02T00:00:00+08:00', like_count: -3 },
      { id: 'z3', content: '三', created_at: '2026-01-03T00:00:00+08:00', like_count: 2 },
      { id: 'z4', content: '四', created_at: '2026-01-04T00:00:00+08:00', like_count: 7 },
      { id: 'z5', content: '五', created_at: '2026-01-05T00:00:00+08:00', like_count: 1 },
    ];
    mocks.from.mockImplementation(() =>
      makeQuery(() => ({ data: rows, count: rows.length, error: null })),
    );

    const result = await fetchNewYearRecap(2026);

    expect(result.topPosts).toHaveLength(3);
    expect(result.topPosts.map((p) => p.id)).toEqual(['z4', 'z3', 'z5']);
    expect(result.likesTotal).toBe(10);
    expect(result.topPosts.every((p) => p.likes >= 0)).toBe(true);
  });

  it('超长帖子正文走 excerptTitle 截断（共享 year-review 的单源实现）', async () => {
    const longText = '很长的正文'.repeat(10);
    mocks.from.mockImplementation(() =>
      makeQuery(() => ({
        data: [
          { id: 't1', content: longText, created_at: '2026-07-01T00:00:00+08:00', like_count: 1 },
        ],
        count: 1,
        error: null,
      })),
    );

    const result = await fetchNewYearRecap(2026);

    expect(result.topPosts[0].title.length).toBeLessThanOrEqual(19);
    expect(result.topPosts[0].title.endsWith('…')).toBe(true);
  });
});
