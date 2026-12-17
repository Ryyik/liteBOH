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

function setupTables(over = {}) {
  const results = {
    posts: { data: POSTS, error: null },
    comments: { count: 3, error: null },
    likesCount: { count: 7, error: null },
    checkins: { count: 12, error: null },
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
    ...over,
  };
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
      checkinWeeks: 12,
      hotPost: { id: 'p1', title: '探针的第一篇帖子', likes: 5 },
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
    expect(result.hotPost).toBeNull();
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

  it('抛出异常（网络层 rejection）时返回 ok:false 与错误文案', async () => {
    mocks.from.mockImplementation(() => {
      throw new Error('network down');
    });

    const result = await fetchYearReviewStats('user-1', 2026);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('network down');
    expect(mocks.loggerError).toHaveBeenCalled();
  });
});
