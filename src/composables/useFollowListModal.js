import { reactive } from 'vue';
import { getFollowers, getFollowing, unfollowUser } from '@/utils/api/profile-api.js';

export const FOLLOW_LIST_PAGE_SIZE = 20;

/**
 * 粉丝 / 关注列表弹窗的唯一实现。
 *
 * 原先 ProfileHomePanel 与 ProfileMain 各有一份：字段名（currentPage / page）、
 * 分页语义、去重、加载更多防重入、取关防重入都不一致。这里统一为一套：
 * - `page` 表示**下一页要请求的页码**（从 1 开始，成功加载后 +1）；
 * - 追加时按 id 去重（避免翻页过程中新增关注导致同一个人出现两次）；
 * - 加载更多带 `loadingMore` 防重入，首屏加载带请求序号，陈旧响应直接丢弃；
 * - 取关带 `_unfollowing` 防重入，成功后从列表移除。
 *
 * @param {Object} options
 * @param {() => string} options.getUserId 动态读取当前主页用户 id（props/computed 变化后取新值）
 * @param {number} [options.pageSize]
 */
export function useFollowListModal({ getUserId, pageSize = FOLLOW_LIST_PAGE_SIZE } = {}) {
  const modal = reactive({
    show: false,
    type: 'followers',
    users: [],
    loading: false,
    loadingMore: false,
    hasMore: false,
    page: 1,
  });

  let requestSeq = 0;

  const resolveUserId = () => {
    const raw = typeof getUserId === 'function' ? getUserId() : getUserId;
    return raw ?? '';
  };

  const loadPage = async ({ reset = false } = {}) => {
    const userId = resolveUserId();
    if (!userId) {
      if (reset) modal.loading = false;
      return;
    }
    if (reset) {
      requestSeq += 1;
      modal.loading = true;
    } else {
      if (modal.loading || modal.loadingMore || !modal.hasMore) return;
      modal.loadingMore = true;
    }
    const seq = requestSeq;
    const pageToLoad = reset ? 1 : modal.page;
    const fetchFn = modal.type === 'followers' ? getFollowers : getFollowing;
    try {
      const res = await fetchFn(userId, { page: pageToLoad, pageSize });
      if (seq !== requestSeq) return;
      const incoming = !res?.error && Array.isArray(res?.data) ? res.data : [];
      if (reset) {
        modal.users = incoming;
      } else {
        const existingIds = new Set(modal.users.map((u) => u.id));
        const newItems = incoming.filter((u) => !existingIds.has(u.id));
        modal.users = [...modal.users, ...newItems];
      }
      modal.hasMore = incoming.length >= pageSize;
      modal.page = pageToLoad + 1;
    } catch {
      if (seq !== requestSeq) return;
      if (reset) {
        modal.users = [];
        modal.hasMore = false;
      }
    } finally {
      if (seq === requestSeq) {
        if (reset) modal.loading = false;
        else modal.loadingMore = false;
      }
    }
  };

  const openFollowList = async (type) => {
    if (!resolveUserId()) return;
    modal.type = type;
    modal.show = true;
    modal.users = [];
    modal.page = 1;
    modal.hasMore = false;
    modal.loadingMore = false;
    await loadPage({ reset: true });
  };

  const loadFollowListMore = async () => {
    await loadPage();
  };

  const closeFollowList = () => {
    modal.show = false;
  };

  const handleUnfollow = async (user) => {
    if (!user || user._unfollowing) return;
    const userId = resolveUserId();
    if (!userId) return;
    user._unfollowing = true;
    try {
      const res = await unfollowUser(userId, user.id);
      if (!res?.error) {
        modal.users = modal.users.filter((u) => u.id !== user.id);
      }
    } catch {
      // 与旧实现一致：取关失败静默保留列表项
    } finally {
      user._unfollowing = false;
    }
  };

  const reset = () => {
    requestSeq += 1;
    modal.show = false;
    modal.type = 'followers';
    modal.users = [];
    modal.loading = false;
    modal.loadingMore = false;
    modal.hasMore = false;
    modal.page = 1;
  };

  return {
    modal,
    openFollowList,
    loadFollowListMore,
    loadMore: loadFollowListMore,
    closeFollowList,
    handleUnfollow,
    reset,
  };
}
