import { beforeEach, describe, expect, it, vi } from 'vitest';

const fm = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}));

vi.mock('../../src/utils/supabase-client.js', () => ({
  supabase: {
    from: fm.fromMock,
    rpc: fm.rpcMock,
  },
}));

vi.mock('../../src/utils/cloudinary-client.js', () => ({
  getCloudinaryTransformedUrl: vi.fn((url) => (url ? `transformed:${url}` : '')),
  getCloudinaryUrl: vi.fn((id) => `https://res.cloudinary.com/demo/image/upload/${id}`),
}));

vi.mock('../../src/utils/unified-content-moderation.js', () => ({
  runKeywordPrecheck: vi.fn(() => ({ status: 'approved', message: 'OK' })),
  runAsyncRelaxedModeration: vi.fn(() => Promise.resolve({ status: 'approved' })),
  writeModerationAuditLog: vi.fn(() => Promise.resolve()),
  isMissingDbColumnError: vi.fn(() => false),
  UNIFIED_APPROVED_STATUS: 'approved',
  UNIFIED_REJECTED_STATUS: 'rejected',
}));

vi.mock('../../src/utils/forum-post-format.js', () => ({
  getForumPostParts: vi.fn((post) => ({
    title: post?.title || '',
    body: post?.body || post?.content || '',
  })),
  getForumPostExcerpt: vi.fn(() => 'excerpt'),
}));

vi.mock('../../src/utils/api/notifications-api.js', () => ({
  createNotification: vi.fn(() => Promise.resolve({ ok: true })),
}));

import { clearRequestCache, invalidateByTags } from '../../src/utils/request-core.js';
import {
  getUserImpressions,
  addUserImpression,
  deleteUserImpression,
  getProfileByUsername,
  getPostsByUsername,
  getCommentsByUsername,
  getCommentsCountByUsername,
  getUserImpressionsCount,
  updateProfile,
  updateProfileBio,
  updateProfileAvatar,
  createShopOrderWithPoints,
} from '../../src/utils/api/profile-api.js';

function createQueryBuilder(result, calls = []) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn((col, val) => {
      calls.push({ method: 'eq', col, val });
      return query;
    }),
    ilike: vi.fn((col, val) => {
      calls.push({ method: 'ilike', col, val });
      return query;
    }),
    limit: vi.fn((n) => {
      calls.push({ method: 'limit', n });
      return query;
    }),
    order: vi.fn(() => query),
    range: vi.fn(() => query),
    in: vi.fn(() => query),
    or: vi.fn(() => query),
    single: vi.fn(() => query),
    maybeSingle: vi.fn(() => query),
    not: vi.fn(() => query),
    then: (resolve) => Promise.resolve(result).then(resolve),
  };
  return query;
}

describe('profile-api integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRequestCache();
  });

  describe('getUserImpressions', () => {
    it('fetches impressions with moderation filter', async () => {
      const query = createQueryBuilder({
        data: [{ id: 'imp1', content: 'Nice!', author_id: 'u1', target_id: 'u2' }],
        error: null,
      });
      fm.fromMock.mockReturnValue(query);

      const result = await getUserImpressions('u2');
      expect(result.data).toBeDefined();
      expect(result.error).toBeNull();
      expect(fm.fromMock).toHaveBeenCalledWith('user_impressions');
    });
  });

  describe('addUserImpression', () => {
    it('inserts impression and returns ok', async () => {
      // user_impressions 有 UNIQUE (author_id, target_id)：同一人对同一目标仅一条印象，
      // 重复填写走 upsert 覆盖更新并刷新 created_at（让新印象排到最前）；
      // 通知触发器是 AFTER INSERT，冲突走 UPDATE 路径不会重复发通知。
      // 故 mock 需提供 upsert 而非 insert。
      const upsertQuery = {
        select: vi.fn(() =>
          Promise.resolve({
            data: [{ id: 'new-imp', content: 'Hello', author_id: 'u1', target_id: 'u2' }],
            error: null,
          }),
        ),
      };
      const upsertMock = vi.fn(() => upsertQuery);
      fm.fromMock.mockReturnValue({ upsert: upsertMock });

      const result = await addUserImpression('u1', 'u2', 'Hello');
      expect(result.ok).toBe(true);
      expect(result.data).toBeDefined();
      expect(fm.fromMock).toHaveBeenCalledWith('user_impressions');
      expect(upsertMock).toHaveBeenCalledWith(expect.any(Array), {
        onConflict: 'author_id,target_id',
      });
    });

    it('blocks content that fails keyword check', async () => {
      const { runKeywordPrecheck } = await import('../../src/utils/unified-content-moderation.js');
      runKeywordPrecheck.mockReturnValue({ status: 'rejected', message: '包含违禁词' });

      const result = await addUserImpression('u1', 'u2', 'bad content');
      expect(result.ok).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('deleteUserImpression', () => {
    it('deletes own impression', async () => {
      const selectQuery = createQueryBuilder({
        data: { id: 'imp1', author_id: 'u1', target_id: 'u2' },
        error: null,
      });
      const deleteQuery = { eq: vi.fn(() => Promise.resolve({ error: null })) };
      fm.fromMock
        .mockReturnValueOnce(selectQuery)
        .mockReturnValueOnce({ delete: vi.fn(() => deleteQuery) });

      const result = await deleteUserImpression('imp1', 'u1');
      expect(result.ok).toBe(true);
    });

    it('rejects deletion by non-owner', async () => {
      const selectQuery = createQueryBuilder({
        data: { id: 'imp1', author_id: 'u1', target_id: 'u2' },
        error: null,
      });
      fm.fromMock.mockReturnValue(selectQuery);

      const result = await deleteUserImpression('imp1', 'u3');
      expect(result.ok).toBe(false);
      expect(result.error.message).toContain('权限');
    });
  });

  describe('getProfileByUsername', () => {
    it('fetches profile by username', async () => {
      const query = createQueryBuilder({
        data: { id: 'u1', username: 'testuser', bio: 'Hello' },
        error: null,
      });
      fm.fromMock.mockReturnValue(query);

      const result = await getProfileByUsername('testuser');
      expect(result.data).toBeDefined();
      expect(result.data.username).toBe('testuser');
    });
  });

  describe('getPostsByUsername', () => {
    it('fetches posts by username with author_id', async () => {
      const query = createQueryBuilder({
        data: [
          { id: 'p1', title: 'Post 1', body: 'Content', author_id: 'u1', forum_post_images: [] },
        ],
        error: null,
      });
      fm.fromMock.mockReturnValue(query);

      const result = await getPostsByUsername('testuser', 'u1');
      expect(result.data).toBeDefined();
      expect(result.data.length).toBeGreaterThan(0);
    });

    it('returns empty array for empty username and no userId', async () => {
      const result = await getPostsByUsername('', null);
      // Falls back to no query, returns empty
      expect(result.data).toBeDefined();
    });
  });

  describe('getCommentsByUsername', () => {
    it('fetches comments by username', async () => {
      const query = createQueryBuilder({
        data: [{ id: 'c1', content: 'Comment', author_id: 'u1' }],
        error: null,
      });
      fm.fromMock.mockReturnValue(query);

      const result = await getCommentsByUsername('testuser', 'u1');
      expect(result.data).toBeDefined();
    });
  });

  describe('updateProfile', () => {
    it('updates profile fields', async () => {
      const updateQuery = {
        eq: vi.fn(() => ({
          select: vi.fn(() =>
            Promise.resolve({ data: [{ id: 'u1', bio: 'new bio' }], error: null }),
          ),
        })),
      };
      fm.fromMock.mockReturnValue({ update: vi.fn(() => updateQuery) });

      const result = await updateProfile('u1', { bio: 'new bio' });
      expect(result.ok).toBe(true);
    });

    it('blocks direct points update', async () => {
      const result = await updateProfile('u1', { points: 999 });
      expect(result.ok).toBe(false);
      expect(result.error.code).toBe('NO_ALLOWED_FIELDS');
    });
  });

  describe('updateProfileBio', () => {
    it('delegates to updateProfile', async () => {
      const updateQuery = {
        eq: vi.fn(() => ({
          select: vi.fn(() => Promise.resolve({ data: [{ id: 'u1', bio: 'hello' }], error: null })),
        })),
      };
      fm.fromMock.mockReturnValue({ update: vi.fn(() => updateQuery) });

      const result = await updateProfileBio('u1', 'hello');
      expect(result.ok).toBe(true);
    });
  });

  describe('updateProfileAvatar', () => {
    it('delegates to updateProfile with avatar_url', async () => {
      const updateQuery = {
        eq: vi.fn(() => ({
          select: vi.fn(() => Promise.resolve({ data: [{ id: 'u1' }], error: null })),
        })),
      };
      fm.fromMock.mockReturnValue({ update: vi.fn(() => updateQuery) });

      const result = await updateProfileAvatar('u1', 'https://example.com/avatar.jpg');
      expect(result.ok).toBe(true);
    });
  });

  describe('createShopOrderWithPoints', () => {
    it('rejects empty items', async () => {
      const result = await createShopOrderWithPoints({ items: [] });
      expect(result.ok).toBe(false);
      expect(result.error.message).toContain('为空');
    });

    it('creates order with valid items', async () => {
      fm.rpcMock.mockResolvedValue({
        data: {
          ok: true,
          order_id: 'order-1',
          order_no: 'NO-001',
          points_deducted: 100,
          current_points: 900,
        },
        error: null,
      });

      const result = await createShopOrderWithPoints({
        items: [{ id: 1, quantity: 2, selectedSpec: 'S', selectedSpecLabel: 'Small' }],
      });
      expect(result.ok).toBe(true);
      expect(result.data.orderId).toBe('order-1');
    });

    it('handles RPC error', async () => {
      fm.rpcMock.mockResolvedValue({
        data: null,
        error: { message: 'Insufficient points', code: 'INSUFFICIENT_POINTS' },
      });

      const result = await createShopOrderWithPoints({
        items: [{ id: 1, quantity: 1 }],
      });
      expect(result.ok).toBe(false);
    });
  });
});
/* 他人空间 tab 上的数字（2026-11-15 修）：
   原先渲染的是 `comments.length` / `impressions.length`，也就是「已加载的那一页」，
   而 ensureActiveTabData() 只加载当前 tab ⇒ 回复数刚打开恒为 0、点开后才变成首屏 20。
   这两条守的是「计数走 head:true 服务端总数，且过滤口径与列表一致」。 */
describe('profile-api integration: 空间 tab 计数口径', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 计数已收进 executeRead（30s TTL）：同参数用例必须从空缓存起步，否则会命中上一条用例的缓存
    clearRequestCache();
  });

  // 计数查询走 executeRead（带 TTL 缓存）；断言仍盯原始查询链的过滤条件
  const createCountBuilder = (result, calls = []) => {
    const query = {
      select: vi.fn((cols, opts) => {
        calls.push({ method: 'select', cols, opts });
        return query;
      }),
      eq: vi.fn((col, val) => {
        calls.push({ method: 'eq', col, val });
        return query;
      }),
      or: vi.fn((filter) => {
        calls.push({ method: 'or', filter });
        return query;
      }),
      then: (resolve) => Promise.resolve(result).then(resolve),
    };
    return query;
  };

  it('回复总数：同时按 author_id 与 author_username 数，并带可见性过滤', async () => {
    const calls = [];
    fm.fromMock.mockReturnValue(createCountBuilder({ count: 42, error: null }, calls));

    const result = await getCommentsCountByUsername('alice', 'u1');

    expect(result).toEqual({ count: 42, error: null });
    expect(fm.fromMock).toHaveBeenCalledWith('comments');
    expect(calls).toContainEqual({
      method: 'select',
      cols: 'id',
      opts: { count: 'exact', head: true },
    });
    expect(calls).toContainEqual({
      method: 'or',
      filter: 'author_id.eq.u1,author_username.eq.alice',
    });
    expect(calls).toContainEqual({ method: 'or', filter: 'status.is.null,status.eq.approved' });
  });

  it('回复总数：只有 author_id 时只按 author_id 数（不做不可达的 username 回退）', async () => {
    const calls = [];
    fm.fromMock.mockReturnValue(createCountBuilder({ count: 7, error: null }, calls));

    const result = await getCommentsCountByUsername('', 'u1');

    expect(result).toEqual({ count: 7, error: null });
    expect(fm.fromMock).toHaveBeenCalledTimes(1);
    expect(calls).toContainEqual({ method: 'eq', col: 'author_id', val: 'u1' });
    expect(calls).toContainEqual({ method: 'or', filter: 'status.is.null,status.eq.approved' });
  });

  it('回复总数：查询失败时返回 null 计数而不是冒充 0', async () => {
    fm.fromMock.mockReturnValue(
      createCountBuilder({ count: null, error: { message: 'rls denied' } }),
    );

    const result = await getCommentsCountByUsername('alice', 'u1');

    expect(result.count).toBeNull();
    expect(result.error).toEqual({ message: 'rls denied' });
  });

  it('印象总数：只数 approved，且限定 target_id', async () => {
    const calls = [];
    fm.fromMock.mockReturnValue(createCountBuilder({ count: 5, error: null }, calls));

    const result = await getUserImpressionsCount('u9');

    expect(result).toEqual({ count: 5, error: null });
    expect(fm.fromMock).toHaveBeenCalledWith('user_impressions');
    expect(calls).toContainEqual({ method: 'eq', col: 'target_id', val: 'u9' });
    expect(calls).toContainEqual({ method: 'eq', col: 'moderation_status', val: 'approved' });
  });

  it('计数走 executeRead 缓存：同参数第二次不再打网络，且成功后返回形状不变', async () => {
    fm.fromMock.mockReturnValue(createCountBuilder({ count: 5, error: null }));

    const first = await getCommentsCountByUsername('bob', 'u2');
    const second = await getCommentsCountByUsername('bob', 'u2');
    expect(first).toEqual({ count: 5, error: null });
    expect(second).toEqual({ count: 5, error: null });
    expect(fm.fromMock).toHaveBeenCalledTimes(1);
  });

  it('计数缓存可被既有 tag 失效（写/删评论后不再返回旧计数）', async () => {
    fm.fromMock.mockReturnValue(createCountBuilder({ count: 3, error: null }));
    const first = await getCommentsCountByUsername('alice', 'u1');
    expect(first).toEqual({ count: 3, error: null });

    // 与评论写/删处调用的 invalidateByTags(['comments', ...]) 同一通道
    invalidateByTags(['comments']);
    fm.fromMock.mockReturnValue(createCountBuilder({ count: 4, error: null }));
    const afterWrite = await getCommentsCountByUsername('alice', 'u1');
    expect(afterWrite).toEqual({ count: 4, error: null });
    expect(fm.fromMock).toHaveBeenCalledTimes(2);
  });
});
