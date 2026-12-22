import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock('../../src/utils/supabase-client.js', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));

import {
  getMyUserSpaceSummary,
  getUserSpaceStatsFallback,
} from '../../src/utils/api/user-space-api.js';

const createQueryMock = (payload) => {
  const calls = [];
  const query = {
    calls,
    select(...args) {
      calls.push(['select', ...args]);
      return query;
    },
    or(...args) {
      calls.push(['or', ...args]);
      return query;
    },
    eq(...args) {
      calls.push(['eq', ...args]);
      return query;
    },
    gt(...args) {
      calls.push(['gt', ...args]);
      return query;
    },
    abortSignal(...args) {
      calls.push(['abortSignal', ...args]);
      return query;
    },
    maybeSingle() {
      calls.push(['maybeSingle']);
      return Promise.resolve(payload);
    },
    then(resolve, reject) {
      return Promise.resolve(payload).then(resolve, reject);
    },
  };
  return query;
};

const mockStatsQueries = (overrides = {}) => {
  const queries = {
    posts: createQueryMock(overrides.posts ?? { count: 5, error: null }),
    points: createQueryMock(overrides.points ?? { data: { points: '80' }, error: null }),
    followers: createQueryMock(overrides.followers ?? { count: 3, error: null }),
    following: createQueryMock(overrides.following ?? { count: 2, error: null }),
    rank: createQueryMock(overrides.rank ?? { count: 4, error: null }),
  };
  let profilesCalls = 0;
  let followsCalls = 0;
  mocks.from.mockImplementation((table) => {
    if (table === 'posts') return queries.posts;
    if (table === 'profiles') return profilesCalls++ === 0 ? queries.points : queries.rank;
    if (table === 'user_follows') {
      return followsCalls++ === 0 ? queries.followers : queries.following;
    }
    throw new Error(`unexpected table: ${table}`);
  });
  return queries;
};

describe('user-space-api', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the aggregated summary', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        posts: 12,
        points: 80,
        rank: 3,
        cloud_image_used: 9,
        cloud_image_limit: 150,
        cloud_storage_used_bytes: 104857600,
        cloud_storage_limit_bytes: 524288000,
      },
      error: null,
    });

    const result = await getMyUserSpaceSummary();
    expect(result.ok).toBe(true);
    expect(result.data.posts).toBe(12);
    expect(result.data.cloud_storage_used_bytes).toBe(104857600);
    expect(result.data.cloud_storage_limit_bytes).toBe(524288000);
    expect(mocks.rpc).toHaveBeenCalledWith('get_my_user_space_summary');
  });

  it('marks a missing migration as unsupported', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find get_my_user_space_summary in schema cache',
      },
    });

    const result = await getMyUserSpaceSummary();
    expect(result.ok).toBe(false);
    expect(result.unsupported).toBe(true);
  });

  it('getUserSpaceStatsFallback 保持原查询条件/abortSignal 并按积分阈值发排名查询', async () => {
    const queries = mockStatsQueries();
    const controller = new AbortController();

    const result = await getUserSpaceStatsFallback({
      userId: 'u1',
      username: 'alice',
      fallbackPoints: 10,
      signal: controller.signal,
    });

    expect(result.aborted).toBe(false);
    expect(result.postsResult).toEqual({ count: 5, error: null });
    expect(result.pointsResult).toEqual({ data: { points: '80' }, error: null });
    expect(result.followersResult).toEqual({ count: 3, error: null });
    expect(result.followingResult).toEqual({ count: 2, error: null });
    expect(result.rankResult).toEqual({ count: 4, error: null });
    expect(queries.posts.calls).toContainEqual(['or', 'author_id.eq.u1,author_username.eq.alice']);
    expect(queries.posts.calls).toContainEqual(['select', 'id', { count: 'exact', head: true }]);
    expect(queries.posts.calls).toContainEqual(['abortSignal', controller.signal]);
    expect(queries.points.calls).toContainEqual(['eq', 'id', 'u1']);
    expect(queries.rank.calls).toContainEqual(['gt', 'points', 80]);
    expect(queries.rank.calls).toContainEqual(['abortSignal', controller.signal]);
    expect(queries.followers.calls).toContainEqual(['eq', 'following_id', 'u1']);
    expect(queries.following.calls).toContainEqual(['eq', 'follower_id', 'u1']);
  });

  it('getUserSpaceStatsFallback 透传 error、无用户名时只按 author_id 过滤，陈旧时跳过排名查询', async () => {
    const postsError = { message: 'posts down' };
    const pointsError = { message: 'points down' };
    const queries = mockStatsQueries({
      posts: { count: null, error: postsError },
      points: { data: null, error: pointsError },
      rank: { count: 7, error: null },
    });
    const controller = new AbortController();

    const result = await getUserSpaceStatsFallback({
      userId: 'u2',
      fallbackPoints: 25,
      signal: controller.signal,
    });
    expect(result.aborted).toBe(false);
    expect(result.postsResult.error).toBe(postsError);
    expect(result.pointsResult.error).toBe(pointsError);
    expect(queries.posts.calls).toContainEqual(['or', 'author_id.eq.u2']);
    // 积分查询失败时门槛回落到 fallbackPoints
    expect(queries.rank.calls).toContainEqual(['gt', 'points', 25]);

    vi.clearAllMocks();
    const staleQueries = mockStatsQueries();
    const staleResult = await getUserSpaceStatsFallback({
      userId: 'u3',
      signal: controller.signal,
      isStale: () => true,
    });
    expect(staleResult.aborted).toBe(true);
    expect(staleResult.rankResult).toBeNull();
    expect(mocks.from).toHaveBeenCalledTimes(4);
    expect(staleQueries.rank.calls).toEqual([]);
  });
});
