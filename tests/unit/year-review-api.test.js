import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock('../../src/utils/supabase-client.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

vi.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: mocks.loggerError,
  },
}));

import { fetchYearReviewStats } from '../../src/utils/api/year-review-api.js';

/** supabase-js 的链式查询构造器是 thenable：mock 成同形状的链即可被 await/Promise.all 消费 */
function chain(result) {
  const query = {
    select: () => query,
    eq: () => query,
    or: () => query,
    gte: () => query,
    lt: () => query,
    in: () => query,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

const POSTS = [
  {
    id: 'p1',
    content: '探针的第一篇帖子',
    created_at: '2026-03-01T00:00:00+08:00',
    like_count: 2,
  },
  {
    id: 'p2',
    content: '第二篇帖子',
    created_at: '2026-04-01T00:00:00+08:00',
    like_count: 1,
  },
];

const CHECKINS = [
  { signed_at: '2026-01-04T10:00:00+08:00' },
  { signed_at: '2026-01-11T10:00:00+08:00' },
  { signed_at: '2026-01-18T10:00:00+08:00' },
  { signed_at: '2026-03-01T10:00:00+08:00' },
];

function setupTables(over = {}) {
  const results = {
    posts: { data: POSTS, error: null },
    comments: { count: 3, error: null },
    likesCount: { count: 7, error: null },
    checkins: { data: CHECKINS, error: null },
    hotLikes: {
      data: [
        { post_id: 'p1' },
        { post_id: 'p1' },
        { post_id: 'p1' },
        { post_id: 'p1' },
        { post_id: 'p1' },
        { post_id: 'p2' },
      ],
      error: null,
    },
    heatmap: {
      data: {
        start_date: '2025-12-20',
        end_date: '2026-12-20',
        active_days: 2,
        days: [
          { d: '2026-03-01', p: 1, c: 0 },
          { d: '2026-04-01', p: 1, c: 0 },
        ],
      },
      error: null,
    },
    ...over,
  };
  mocks.rpc.mockResolvedValue(results.heatmap);
  let likesCall = 0;
  mocks.from.mockImplementation((table) => {
    if (table === 'posts') return chain(results.posts);
    if (table === 'comments') return chain(results.comments);
    if (table === 'forum_weekly_checkins') return chain(results.checkins);
    if (table === 'likes') {
      likesCall += 1;
      return chain(likesCall === 1 ? results.likesCount : results.hotLikes);
    }
    throw new Error(`unexpected table: ${table}`);
  });
  return results;
}

describe('year-review-api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('聚合成功时返回现有成功形状与最热帖', async () => {
    setupTables();

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result).toEqual({
      year: 2026,
      postsCount: 2,
      commentsCount: 3,
      likesReceived: 3,
      likesGiven: 7,
      checkinWeeks: 4,
      checkinStreak: 3,
      hotPost: { id: 'p1', title: '探针的第一篇帖子', likes: 5 },
      monthlyPosts: [0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
      mostActiveMonth: 2,
      mostActiveMonthPosts: 1,
      firstPostAt: '2026-03-01T00:00:00+08:00',
      firstPostId: 'p1',
      firstPostTitle: '探针的第一篇帖子',
      lastPostAt: '2026-04-01T00:00:00+08:00',
      lastPostTitle: '第二篇帖子',
      lastPostHour: 0,
      lateNightCount: 2,
      totalChars: 13,
      longestPost: { id: 'p1', title: '探针的第一篇帖子', chars: 8 },
      favoritePost: {
        id: 'p1',
        title: '探针的第一篇帖子',
        likes: 2,
        date: '2026-03-01',
      },
      avgLikes: 1.5,
      activeDays: 2,
      imagePostsCount: 0,
      zeroLikePostsCount: 0,
      busiestDay: null,
      latestClockPost: { id: 'p2', title: '第二篇帖子', month: 4, day: 1, hour: 0, minute: 0 },
      ok: true,
    });
  });

  it('无 userId 时直接返回空统计，不打数据库', async () => {
    const result = await fetchYearReviewStats('  ', 2026);

    expect(result.ok).toBe(true);
    expect(result.postsCount).toBe(0);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it.each([
    ['posts', { posts: { data: null, error: { message: 'permission denied for table posts' } } }],
    [
      'comments',
      { comments: { count: null, error: { message: 'permission denied for table comments' } } },
    ],
    [
      'likes',
      { likesCount: { count: null, error: { message: 'permission denied for table likes' } } },
    ],
    [
      'forum_weekly_checkins',
      {
        checkins: {
          count: null,
          error: { message: 'permission denied for table forum_weekly_checkins' },
        },
      },
    ],
  ])('主查询 %s 返回 error 时传播为 ok:false（不静默成 0）', async (_table, over) => {
    setupTables(over);

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('permission denied');
    // 失败时不得回一份看似正常的 0 值成绩单
    expect(result.postsCount).toBe(0);
    expect(result.commentsCount).toBe(0);
    expect(result.likesReceived).toBe(0);
    expect(result.likesGiven).toBe(0);
    expect(result.checkinWeeks).toBe(0);
    expect(result.checkinStreak).toBe(0);
    expect(result.hotPost).toBeNull();
    expect(result.monthlyPosts).toEqual(Array(12).fill(0));
    expect(result.favoritePost).toBeNull();
    expect(result.longestPost).toBeNull();
    expect(mocks.loggerError).toHaveBeenCalled();
  });

  it('帖子被赞 = 当年帖子累计 like_count 之和（非数字/负值按 0）', async () => {
    setupTables({
      posts: {
        data: [
          { ...POSTS[0], like_count: '4' },
          { ...POSTS[1], like_count: null },
          { id: 'p3', content: '第三篇', created_at: '2026-05-01T00:00:00+08:00', like_count: -2 },
        ],
        error: null,
      },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(true);
    expect(result.postsCount).toBe(3);
    expect(result.likesReceived).toBe(4);
  });

  it('最热帖点赞查询返回 error 时同样传播 ok:false', async () => {
    setupTables({ hotLikes: { data: null, error: { message: 'rls blocked likes' } } });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('rls blocked likes');
    expect(result.hotPost).toBeNull();
  });

  it('派生字段：月度分布 / 最晚发帖 / 深夜篇数 / 最长篇 / 最受欢迎 / 平均赞', async () => {
    setupTables({
      posts: {
        data: [
          {
            id: 'a1',
            content: '![图](https://x/y.png) 深夜写的\n# 标题文字',
            created_at: '2026-07-02T01:30:00+08:00',
            like_count: 5,
          },
          {
            id: 'a2',
            content: '第二篇',
            created_at: '2026-07-20T12:00:00+08:00',
            like_count: 5,
          },
          {
            id: 'a3',
            content: '第三篇更短',
            created_at: '2026-11-03T02:17:00+08:00',
            like_count: 1,
          },
        ],
        error: null,
      },
      checkins: {
        data: [
          { signed_at: '2026-05-03T09:00:00+08:00' },
          { signed_at: '2026-05-10T09:00:00+08:00' },
          { signed_at: '2026-05-17T23:00:00+08:00' },
          { signed_at: '2026-06-07T09:00:00+08:00' },
          { signed_at: '2026-06-14T09:00:00+08:00' },
        ],
        error: null,
      },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(true);
    expect(result.monthlyPosts[6]).toBe(2);
    expect(result.monthlyPosts[10]).toBe(1);
    expect(result.mostActiveMonth).toBe(6);
    expect(result.mostActiveMonthPosts).toBe(2);
    expect(result.lastPostAt).toBe('2026-11-03T02:17:00+08:00');
    expect(result.lastPostHour).toBe(2);
    expect(result.firstPostAt).toBe('2026-07-02T01:30:00+08:00');
    expect(result.lateNightCount).toBe(2);
    expect(result.totalChars).toBe(16);
    expect(result.longestPost).toEqual({ id: 'a1', title: '深夜写的 标题文字', chars: 8 });
    expect(result.favoritePost).toEqual({
      id: 'a2',
      title: '第二篇',
      likes: 5,
      date: '2026-07-20',
    });
    expect(result.avgLikes).toBe(3.7);
    expect(result.checkinStreak).toBe(3);
  });

  it('空数据账号：派生字段保持空/零，不编造月份与最热帖', async () => {
    setupTables({
      posts: { data: [], error: null },
      comments: { count: 0, error: null },
      likesCount: { count: 0, error: null },
      checkins: { data: [], error: null },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(true);
    expect(result.postsCount).toBe(0);
    expect(result.mostActiveMonth).toBe(-1);
    expect(result.mostActiveMonthPosts).toBe(0);
    expect(result.firstPostAt).toBe('');
    expect(result.lastPostAt).toBe('');
    expect(result.lastPostHour).toBeNull();
    expect(result.totalChars).toBe(0);
    expect(result.longestPost).toBeNull();
    expect(result.favoritePost).toBeNull();
    expect(result.avgLikes).toBe(0);
    expect(result.checkinStreak).toBe(0);
  });

  it('抛出异常（网络层 rejection）时返回 ok:false 与错误文案', async () => {
    mocks.from.mockImplementation(() => {
      throw new Error('network down');
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('network down');
    expect(mocks.loggerError).toHaveBeenCalled();
  });

  it('activeDays 只数当年（Asia/Shanghai 自然日）的活跃天；跨年窗口里的去年天不计', async () => {
    setupTables({
      heatmap: {
        data: {
          start_date: '2025-12-20',
          end_date: '2026-12-20',
          active_days: 3,
          days: [
            { d: '2025-12-28', p: 1, c: 0 },
            { d: '2026-01-02', p: 0, c: 2 },
            { d: '2026-06-15', p: 1, c: 1 },
          ],
        },
        error: null,
      },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(true);
    expect(result.activeDays).toBe(2);
    expect(mocks.rpc).toHaveBeenCalledWith('get_user_activity_heatmap', {
      p_user_id: 'user-1',
      p_days: 371,
    });
  });

  it('活跃热力图 RPC 失败或窗口盖不住全年 → activeDays=null（不拖垮整张成绩单）', async () => {
    setupTables({ heatmap: { data: null, error: { message: 'rpc unavailable' } } });
    const failed = await fetchYearReviewStats('user-1', 2026);
    expect(failed.ok).toBe(true);
    expect(failed.postsCount).toBe(2);
    expect(failed.activeDays).toBeNull();

    setupTables({
      heatmap: {
        data: { start_date: '2026-02-01', end_date: '2027-02-01', days: [{ d: '2026-06-15' }] },
        error: null,
      },
    });
    const partial = await fetchYearReviewStats('user-1', 2026);
    expect(partial.ok).toBe(true);
    expect(partial.activeDays).toBeNull();
  });

  it('新增派生：首帖/末帖标题、配图篇数、零赞篇数、最勤一天（同日 ≥2 篇，并列取更早）', async () => {
    setupTables({
      posts: {
        data: [
          {
            id: 'b1',
            content: '![图](https://x/y.png) 周末散步',
            created_at: '2026-06-01T10:00:00+08:00',
            like_count: 0,
          },
          {
            id: 'b2',
            content: '第二条',
            created_at: '2026-06-01T21:30:00+08:00',
            like_count: 3,
          },
          {
            id: 'b3',
            content: '第三条',
            created_at: '2026-07-02T01:10:00+08:00',
            like_count: 2,
          },
          {
            id: 'b4',
            content: '第四条',
            created_at: '2026-06-01T12:00:00+08:00',
            like_count: 0,
          },
        ],
        error: null,
      },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(true);
    expect(result.firstPostAt).toBe('2026-06-01T10:00:00+08:00');
    expect(result.firstPostId).toBe('b1');
    expect(result.firstPostTitle).toBe('周末散步');
    expect(result.lastPostAt).toBe('2026-07-02T01:10:00+08:00');
    expect(result.lastPostTitle).toBe('第三条');
    expect(result.lastPostHour).toBe(1);
    expect(result.imagePostsCount).toBe(1);
    expect(result.zeroLikePostsCount).toBe(2);
    expect(result.busiestDay).toEqual({ month: 6, day: 1, count: 3 });
    // 最晚一篇按一天里的时刻取：21:30 的 b2 比 7 月 2 日 01:10 的 b3 更「晚」
    expect(result.latestClockPost).toEqual({
      id: 'b2',
      title: '第二条',
      month: 6,
      day: 1,
      hour: 21,
      minute: 30,
    });
  });

  it('空数据账号的派生字段也保持空/零（busiestDay null、标题空串）', async () => {
    setupTables({
      posts: { data: [], error: null },
      comments: { count: 0, error: null },
      likesCount: { count: 0, error: null },
      checkins: { data: [], error: null },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.firstPostTitle).toBe('');
    expect(result.lastPostTitle).toBe('');
    expect(result.imagePostsCount).toBe(0);
    expect(result.zeroLikePostsCount).toBe(0);
    expect(result.busiestDay).toBeNull();
    expect(result.latestClockPost).toBeNull();
  });

  it('跨 UTC 日界：东八区凌晨帖的 favoritePost.date / firstPostId 仍按上海自然日', async () => {
    setupTables({
      posts: {
        data: [
          {
            id: 'tz1',
            content: '凌晨发的图',
            created_at: '2026-03-01T00:30:00+08:00',
            like_count: 1,
          },
        ],
        error: null,
      },
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(true);
    expect(result.favoritePost.date).toBe('2026-03-01');
    expect(result.firstPostId).toBe('tz1');
    expect(result.latestClockPost.id).toBe('tz1');
  });
});
