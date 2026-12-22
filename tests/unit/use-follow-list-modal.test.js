import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/api/profile-api.js', () => ({
  getFollowers: vi.fn(),
  getFollowing: vi.fn(),
  unfollowUser: vi.fn(),
}));

import { getFollowers, getFollowing, unfollowUser } from '@/utils/api/profile-api.js';
import { useFollowListModal } from '@/composables/useFollowListModal.js';

const pageOf = (start, count) =>
  Array.from({ length: count }, (_, i) => ({ id: String(start + i), username: `u${start + i}` }));

describe('useFollowListModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('打开弹窗时加载第一页并设置分页状态', async () => {
    getFollowers.mockResolvedValue({ data: pageOf(1, 2), error: null });
    const { modal, openFollowList } = useFollowListModal({
      getUserId: () => 'me',
      pageSize: 2,
    });

    await openFollowList('followers');

    expect(modal.show).toBe(true);
    expect(modal.type).toBe('followers');
    expect(modal.loading).toBe(false);
    expect(modal.hasMore).toBe(true);
    expect(modal.page).toBe(2);
    expect(modal.users.map((u) => u.id)).toEqual(['1', '2']);
    expect(getFollowers).toHaveBeenCalledWith('me', { page: 1, pageSize: 2 });
    expect(getFollowing).not.toHaveBeenCalled();
  });

  it('关注列表走 getFollowing，id 在请求时动态读取', async () => {
    let currentId = 'old';
    getFollowing.mockResolvedValue({ data: [], error: null });
    const { modal, openFollowList } = useFollowListModal({
      getUserId: () => currentId,
      pageSize: 2,
    });

    currentId = 'new';
    await openFollowList('following');

    expect(modal.type).toBe('following');
    expect(modal.hasMore).toBe(false);
    expect(getFollowing).toHaveBeenCalledWith('new', { page: 1, pageSize: 2 });
  });

  it('加载更多按 id 去重后追加', async () => {
    getFollowers
      .mockResolvedValueOnce({ data: pageOf(1, 2), error: null })
      .mockResolvedValueOnce({ data: pageOf(2, 2), error: null });
    const { modal, openFollowList, loadFollowListMore } = useFollowListModal({
      getUserId: () => 'me',
      pageSize: 2,
    });

    await openFollowList('followers');
    await loadFollowListMore();

    expect(modal.users.map((u) => u.id)).toEqual(['1', '2', '3']);
    expect(modal.page).toBe(3);
    expect(modal.loadingMore).toBe(false);
    expect(getFollowers).toHaveBeenNthCalledWith(2, 'me', { page: 2, pageSize: 2 });
  });

  it('加载更多进行中或没有更多时不会重复请求', async () => {
    getFollowers.mockResolvedValueOnce({ data: pageOf(1, 2), error: null });
    const { openFollowList, loadFollowListMore, modal } = useFollowListModal({
      getUserId: () => 'me',
      pageSize: 2,
    });
    await openFollowList('followers');
    expect(modal.hasMore).toBe(true);

    let resolveSecond;
    getFollowers.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSecond = resolve;
        }),
    );

    const first = loadFollowListMore();
    const second = loadFollowListMore();
    await Promise.resolve();
    expect(getFollowers).toHaveBeenCalledTimes(2);
    expect(modal.loadingMore).toBe(true);

    resolveSecond({ data: [], error: null });
    await Promise.all([first, second]);
    expect(getFollowers).toHaveBeenCalledTimes(2);
    expect(modal.loadingMore).toBe(false);
    expect(modal.hasMore).toBe(false);

    // 没有更多时直接返回
    await loadFollowListMore();
    expect(getFollowers).toHaveBeenCalledTimes(2);
  });

  it('closeFollowList 关闭弹窗', async () => {
    getFollowers.mockResolvedValue({ data: [], error: null });
    const { modal, openFollowList, closeFollowList } = useFollowListModal({
      getUserId: () => 'me',
    });

    await openFollowList('followers');
    expect(modal.show).toBe(true);

    closeFollowList();
    expect(modal.show).toBe(false);
  });

  it('取关成功后从列表移除，且并发点击不重入', async () => {
    getFollowers.mockResolvedValue({ data: pageOf(1, 2), error: null });
    let resolveUnfollow;
    unfollowUser.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUnfollow = resolve;
        }),
    );
    const { modal, openFollowList, handleUnfollow } = useFollowListModal({
      getUserId: () => 'me',
      pageSize: 2,
    });
    await openFollowList('followers');
    const target = modal.users[0];

    const first = handleUnfollow(target);
    const second = handleUnfollow(target);
    expect(unfollowUser).toHaveBeenCalledTimes(1);
    expect(unfollowUser).toHaveBeenCalledWith('me', '1');
    expect(target._unfollowing).toBe(true);

    resolveUnfollow({ error: null });
    await Promise.all([first, second]);

    expect(target._unfollowing).toBe(false);
    expect(modal.users.map((u) => u.id)).toEqual(['2']);
  });

  it('取关失败时保留列表项并解除进行中标记', async () => {
    getFollowers.mockResolvedValue({ data: pageOf(1, 1), error: null });
    unfollowUser.mockResolvedValue({ error: { message: 'boom' } });
    const { modal, openFollowList, handleUnfollow } = useFollowListModal({
      getUserId: () => 'me',
    });
    await openFollowList('followers');
    const target = modal.users[0];

    await handleUnfollow(target);

    expect(target._unfollowing).toBe(false);
    expect(modal.users.map((u) => u.id)).toEqual(['1']);
  });
});
