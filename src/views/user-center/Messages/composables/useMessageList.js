/**
 * useMessageList — 消息中心「列表取数」单源（2026-12-11 Phase A 抽取）
 *
 * 抽取口径：只搬**取数与行集合**，不搬详情 / 滚动 / 选择模式语义。
 *   · 收件箱 / 已归档两条 loader 路径 + 各自的「加载更多」，字段写入统一走
 *     applyInboxPage / applyArchivedPage（同一处 set messages/hasMore/cursor）；
 *   · 行合并（mergeById / insertSorted）、LRU 截断（trimCacheIfNeeded）、
 *     超时包装（withTaskTimeout）—— 实时订阅与详情也在用，故一并导出；
 *   · 批量动作里重复出现的 `Promise.allSettled → 逐条判定 → 失败打日志`
 *     收口成 settleBatch（成功/失败分流，日志文案由调用方保持原样）。
 *
 * 刻意**没有**搬进来的东西（保持原文件行为/时序不变）：
 *   · useInfiniteScroll 哨兵与 observer 的接线（滚动行为，属于组件）；
 *   · 实时订阅（startRealtimeChannels / refreshMessageCenter 的节流）；
 *   · 选择模式 / 详情 / 长按手势。
 * 加载完成后的 observer 重挂通过 options.afterInboxSettled / afterArchivedSettled 回调注入。
 */
import { nextTick, ref } from 'vue';
import { getCurrentUser } from '@/utils/api/auth-api.js';
import { getArchivedNotifications, getUserNotifications } from '@/utils/api/notifications-api.js';
import { logger } from '@/utils/logger.js';

export const MESSAGE_PAGE_SIZE = 24;
export const MAX_CACHE_SIZE = 200; // LRU 缓存上限
const TASK_TIMEOUT_MS = 12000;

export const withTaskTimeout = (
  promise,
  timeoutMs = TASK_TIMEOUT_MS,
  message = '请求超时，请稍后重试',
) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    Promise.resolve(promise)
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });

export const mergeById = (currentRows = [], incomingRows = []) => {
  const map = new Map();
  [...currentRows, ...incomingRows].forEach((row) => {
    if (row?.id) map.set(row.id, { ...(map.get(row.id) || {}), ...row });
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0),
  );
};

export const insertSorted = (rows, newRow) => {
  const ts = newRow.created_at || '';
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((rows[mid].created_at || '') > ts) lo = mid + 1;
    else hi = mid;
  }
  const result = [...rows];
  result.splice(lo, 0, newRow);
  return result;
};

/** 保留最新的 MAX_CACHE_SIZE 条消息（已按时间排序） */
export const applyLRUCache = (messages) => {
  if (messages.length <= MAX_CACHE_SIZE) {
    return messages;
  }
  return messages.slice(0, MAX_CACHE_SIZE);
};

/**
 * 批量动作的「部分失败」收口（原文件里 5 处一样的 allSettled + 分流循环）。
 * 判定与旧实现逐字一致：fulfilled 且 result.value 没有 error 才算成功。
 * 返回 item 原样（调用方要拿 row / id / message 各自处理），失败附带 error 供日志。
 */
export const settleBatch = async (items, task) => {
  const results = await Promise.allSettled(items.map((item) => task(item)));
  const succeeded = [];
  const failed = [];
  results.forEach((result, index) => {
    const item = items[index];
    if (result.status === 'fulfilled' && !result.value?.error) {
      succeeded.push(item);
    } else {
      failed.push({
        item,
        error: result.status === 'rejected' ? result.reason : result.value?.error,
      });
    }
  });
  return { succeeded, failed };
};

export function useMessageList(options = {}) {
  const {
    enrichMessage = (row) => row,
    isLoggedIn,
    getUserId,
    afterInboxSettled,
    afterArchivedSettled,
    showError,
  } = options;

  const currentUserId = ref(null);

  /* 用户 id 优先由宿主从 authStore 传入（单源、零网络）；拿不到时才回退
     getCurrentUser()（内部 supabase.auth.getUser 是一次额外 auth 往返）。 */
  const resolveUserId = async (
    timeoutMs = TASK_TIMEOUT_MS,
    timeoutMessage = '请求超时，请稍后重试',
  ) => {
    const provided = String(typeof getUserId === 'function' ? getUserId() || '' : '').trim();
    if (provided) return provided;
    const user = await withTaskTimeout(getCurrentUser(), timeoutMs, timeoutMessage);
    return String(user?.id || '').trim();
  };

  // ─── 收件箱 ───────────────────────────────────────────────────────────
  const messages = ref([]);
  const loading = ref(true);
  const dataLoadedOnce = ref(false);
  const loadingMoreNotifications = ref(false);
  const notificationsLoadError = ref('');
  const notificationsCursor = ref(null);
  const hasMoreNotifications = ref(false);
  let loadNotificationsInflight = null;

  // ─── 已归档 ───────────────────────────────────────────────────────────
  const archivedMessages = ref([]);
  const archivedHasMore = ref(false);
  const archivedCursor = ref(null);
  const archivedLoading = ref(false);
  const archivedLoadingMore = ref(false);
  const archivedLoadedOnce = ref(false);

  /** 一次分页响应落库的唯一写入口：收件箱首次/刷新/加载更多共用 */
  const applyInboxPage = ({ data, hasMore, nextCursor }, { append = false } = {}) => {
    const pageRows = (data || []).map(enrichMessage);
    messages.value = append ? mergeById(messages.value, pageRows) : pageRows;
    hasMoreNotifications.value = Boolean(hasMore);
    notificationsCursor.value = nextCursor || null;
  };

  /** 已归档分版的同一写入口 */
  const applyArchivedPage = ({ data, hasMore, nextCursor }, { append = false } = {}) => {
    const pageRows = (data || []).map(enrichMessage);
    archivedMessages.value = append ? mergeById(archivedMessages.value, pageRows) : pageRows;
    archivedHasMore.value = Boolean(hasMore);
    archivedCursor.value = nextCursor || null;
  };

  const trimCacheIfNeeded = () => {
    if (messages.value.length > MAX_CACHE_SIZE) {
      messages.value = applyLRUCache(messages.value);
      logger.debug('messages', `LRU 缓存清理：保留最新 ${MAX_CACHE_SIZE} 条消息`);
    }
    if (archivedMessages.value.length > MAX_CACHE_SIZE) {
      archivedMessages.value = applyLRUCache(archivedMessages.value);
      logger.debug('messages', `LRU 缓存清理：保留最新 ${MAX_CACHE_SIZE} 条归档消息`);
    }
  };

  const setupLoadMoreObserver = () => {
    if (typeof afterInboxSettled === 'function') afterInboxSettled();
  };

  const setupArchivedLoadMoreObserver = () => {
    if (typeof afterArchivedSettled === 'function') afterArchivedSettled();
  };

  // 加载通知（首次 / 重试）：保留 auth 竞态兜底与「拿不到用户也落空态」
  const loadNotifications = async () => {
    if (loadNotificationsInflight) {
      return loadNotificationsInflight;
    }

    loading.value = true;
    notificationsLoadError.value = '';

    loadNotificationsInflight = (async () => {
      try {
        const resolvedUserId = await resolveUserId();
        if (resolvedUserId) {
          currentUserId.value = resolvedUserId;
          const page = await withTaskTimeout(
            getUserNotifications(resolvedUserId, { limit: MESSAGE_PAGE_SIZE }),
          );
          applyInboxPage(page);
          dataLoadedOnce.value = true;
        } else if (isLoggedIn?.value) {
          // auth 竞态兜底：首次未拿到 user 时稍后补拉一次
          await new Promise((resolve) => setTimeout(resolve, 400));
          const retryUserId = await resolveUserId(8000, '获取用户信息超时');
          if (retryUserId) {
            currentUserId.value = retryUserId;
            const page = await withTaskTimeout(
              getUserNotifications(retryUserId, { limit: MESSAGE_PAGE_SIZE }),
            );
            applyInboxPage(page);
            dataLoadedOnce.value = true;
          } else {
            // 拿不到用户也必须落空态，否则列表/空态都不渲染（整页空白洞）
            dataLoadedOnce.value = true;
          }
        }
      } catch (error) {
        logger.error('messages', '加载通知失败', error);
        const friendlyError = error?.message?.includes('JWT')
          ? '登录已过期，请重新登录'
          : error?.message?.includes('fetch')
            ? '网络连接失败，请检查网络后重试'
            : '加载失败，请稍后重试';
        notificationsLoadError.value = friendlyError;
        dataLoadedOnce.value = true;
      } finally {
        loading.value = false;
        await nextTick();
        setupLoadMoreObserver();
      }
    })();

    try {
      await loadNotificationsInflight;
    } finally {
      loadNotificationsInflight = null;
    }
  };

  const loadMoreNotifications = async () => {
    if (!currentUserId.value || loadingMoreNotifications.value || !hasMoreNotifications.value) {
      return;
    }
    loadingMoreNotifications.value = true;
    try {
      const page = await withTaskTimeout(
        getUserNotifications(currentUserId.value, {
          limit: MESSAGE_PAGE_SIZE,
          cursor: notificationsCursor.value,
        }),
      );
      applyInboxPage(page, { append: true });
    } catch (error) {
      logger.error('messages', '加载更多通知失败', error);
      showError?.(error?.message || '加载更多失败，请稍后重试');
    } finally {
      loadingMoreNotifications.value = false;
      await nextTick();
      setupLoadMoreObserver();
    }
  };

  // 加载已归档通知（首次）
  const loadArchivedNotifications = async () => {
    archivedLoading.value = true;
    try {
      let userId = currentUserId.value;
      if (!userId) {
        userId = await resolveUserId();
        if (!userId) return;
        currentUserId.value = userId;
      }
      const page = await withTaskTimeout(
        getArchivedNotifications(userId, { limit: MESSAGE_PAGE_SIZE }),
      );
      applyArchivedPage(page);
      archivedLoadedOnce.value = true;
    } catch (error) {
      logger.error('messages', '加载已归档通知失败', error);
      showError?.(error?.message || '加载已归档通知失败');
    } finally {
      archivedLoading.value = false;
      await nextTick();
      setupArchivedLoadMoreObserver();
    }
  };

  const loadMoreArchivedNotifications = async () => {
    if (!currentUserId.value || archivedLoadingMore.value || !archivedHasMore.value) return;
    archivedLoadingMore.value = true;
    try {
      const page = await withTaskTimeout(
        getArchivedNotifications(currentUserId.value, {
          limit: MESSAGE_PAGE_SIZE,
          cursor: archivedCursor.value,
        }),
      );
      applyArchivedPage(page, { append: true });
    } catch (error) {
      logger.error('messages', '加载更多已归档通知失败', error);
      showError?.(error?.message || '加载更多已归档通知失败');
    } finally {
      archivedLoadingMore.value = false;
      await nextTick();
      setupArchivedLoadMoreObserver();
    }
  };

  return {
    currentUserId,
    messages,
    loading,
    dataLoadedOnce,
    loadingMoreNotifications,
    notificationsLoadError,
    notificationsCursor,
    hasMoreNotifications,
    archivedMessages,
    archivedHasMore,
    archivedCursor,
    archivedLoading,
    archivedLoadingMore,
    archivedLoadedOnce,
    applyInboxPage,
    applyArchivedPage,
    trimCacheIfNeeded,
    loadNotifications,
    loadMoreNotifications,
    loadArchivedNotifications,
    loadMoreArchivedNotifications,
  };
}
