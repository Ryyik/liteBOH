// 消息中心视图逻辑单源（2026-12-12 壳拆分）：从 index.vue 原样搬出，行为零改动。
// 只为把 3057 行的 SFC 压成「模板 + 薄 setup」；绑定清单由模板实耗符号反推，
// 少一条会在 dev 下报 "was accessed during render but is not defined" —— 探针会抓。
import { ref, computed, onMounted, onUnmounted, watch, reactive, nextTick } from 'vue';
import { useInfiniteScroll } from '@/composables/useInfiniteScroll.js';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { storeToRefs } from 'pinia';
import { ensureNotificationStore } from '@/stores/notification-loader';
import {
  getUserNotifications,
  archiveNotification,
  unarchiveNotification,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  filterSelfActionNotifications,
} from '@/utils/api/notifications-api.js';
import { createComment, retryPostModeration } from '@/utils/api/forum-api.js';
import { supabase } from '@/utils/supabase-client.js';
import { logger } from '@/utils/logger.js';
import { invalidateByTags } from '@/utils/request-core.js';
import {
  getForumPostBody,
  getForumPostExcerpt,
  getForumPostTitle,
} from '@/utils/forum-post-format.js';
import {
  POST_REJECTED_NOTICE_TEXT,
  POST_REJECTED_NOTIFICATION_TYPE,
  POST_REPORT_LIMITED_NOTICE_TEXT,
  POST_REPORT_LIMITED_NOTIFICATION_TYPE,
  COMMENT_REJECTED_NOTICE_TEXT,
  COMMENT_REJECTED_NOTIFICATION_TYPE,
  POST_IMAGE_REJECTED_NOTICE_TEXT,
  POST_IMAGE_REJECTED_NOTIFICATION_TYPE,
  canRetryModerationNotificationBySet,
  loadRetriedNotificationIdSet,
  markRetriedNotificationId,
  persistRetriedNotificationIdSet,
} from '@/utils/moderation-retry-cache.js';
import { useVirtualList } from '@vueuse/core';
import { bohtoast } from '@/components/ui/boh-toast-controller.js';
import { showIsland } from '@/composables/useIsland.js';
import { useAutoGrowTextarea } from '@/composables/useAutoGrowTextarea.js';
import { isDialogBusy, useConfirmDialog } from '@/composables/useConfirmDialog.js';
import { useSwipeActions } from '@/composables/useSwipeActions.js';
import {
  buildAggregateEntries,
  buildDateGroups,
  aggregateActorNames,
} from '@/utils/notification-list-view.js';
import {
  MESSAGE_PAGE_SIZE,
  mergeById,
  insertSorted,
  settleBatch,
  useMessageList,
} from './useMessageList.js';
import { useMessageSelection } from './useMessageSelection.js';

export function useMessagesCenter() {
  const route = useRoute();
  const isFromUserSpace = computed(
    () => String(route.query.from || '').startsWith('userspace') || route.path === '/user-space',
  );

  const refreshUnreadCount = async (options = {}) => {
    const notificationStore = await ensureNotificationStore();
    notificationStoreRef.value = notificationStore;
    await notificationStore.refreshUnreadCount(options);
  };

  /** 服务端未读真源：与底栏徽标 / 一键已读建议岛同源（get_unread_notification_count RPC），
   *  不受列表分页影响——「全部已读」按钮的启用判定用它，不用本地已加载页的 unreadTotalCount。 */
  const notificationStoreRef = ref(null);
  const serverUnreadCount = computed(() => notificationStoreRef.value?.unreadCount ?? 0);
  // setup 期就取 store（异步 loader 有缓存）：不依赖某次 refresh 才赋值，否则按钮
  // 初次挂载会一直停在禁用态（2026-11-21 自查补上）。
  void ensureNotificationStore().then((store) => {
    notificationStoreRef.value = store;
  });

  const router = useRouter();
  const authStore = useAuthStore();
  const { userInfo, isLoggedIn, isInitialized, showLoginModal } = storeToRefs(authStore);
  const selectedMessage = ref(null);
  const detailPanelRef = ref(null);
  const detailTitleRef = ref(null);
  const detailMoreOpen = ref(false);
  const detailMoreDropdownRef = ref(null);
  const lastFocusedMessageId = ref(null);
  const showOverlay = ref(false);
  const windowWidth = ref(window.innerWidth);
  const isMobile = computed(() => windowWidth.value < 1024);
  // 防止 Transition 动画期间 Teleport 切换导致 insertBefore 错误
  const isTransitioning = ref(false);
  const teleportDisabled = ref(!isMobile.value);
  /* 竖屏抽屉离场态（2026-12-12）：玻璃是 WebGL 画布，若和 v-if 同帧摘除，
     320ms 的离场窗口里会露出 CSS 兜底底 —— 用户看到的就是「闪回旧样式」。
     先留在 closing 态播完动画，再统一 teardown。 */
  const isDetailClosing = ref(false);
  let detailCloseTimer = null;
  const DETAIL_CLOSE_ANIM_MS = 300;

  // ─── 列表取数单源（2026-12-11 Phase A）：收件箱 / 已归档两条 loader 与
  // 反复出现的 allSettled 分流都在 composables/useMessageList.js。
  // enrichMessage / showFeedback / 两个 observer 函数都在下方定义，这里用惰性箭头
  // 传参 —— 真正的调用发生在 onMounted 之后，setup 期求值会踩 TDZ。
  const {
    currentUserId,
    messages,
    loading,
    dataLoadedOnce,
    loadingMoreNotifications,
    notificationsLoadError,
    hasMoreNotifications,
    archivedMessages,
    archivedHasMore,
    archivedLoading,
    archivedLoadingMore,
    archivedLoadedOnce,
    applyInboxPage,
    trimCacheIfNeeded,
    loadNotifications,
    loadMoreNotifications,
    loadArchivedNotifications,
    loadMoreArchivedNotifications,
  } = useMessageList({
    enrichMessage: (row) => enrichMessage(row),
    isLoggedIn,
    afterInboxSettled: () => setupLoadMoreObserver(),
    afterArchivedSettled: () => setupArchivedLoadMoreObserver(),
    showError: (message) => showFeedback(message, 'error'),
  });

  const loadMoreSentinelRef = ref(null);
  // 无限滚动哨兵：真源在 composables/useInfiniteScroll.js（plans/045 B3 收编）
  const { observe: observeMessagesLoadMore, disconnect: disconnectMessagesLoadMore } =
    useInfiniteScroll(loadMoreSentinelRef, () => loadMoreNotifications(), {
      rootMargin: '200px',
      enabled: () => hasMoreNotifications.value && !loadingMoreNotifications.value,
    });
  const currentTab = ref('all'); // 'all' | 'like' | 'comment' | 'impression' | 'system'
  const LOTTERY_WIN_NOTIFICATION_TYPE = 'lottery_win';
  const SUBSCRIPTION_NOTIFICATION_TYPE = 'subscription';
  /* 商城订单进度（2026-11-03）：发送端 = 迁移 2026110322 的 trg_notify_shop_order_progress。
   与礼物通知（gift）拆成两个类型，是为了在「系统」分组里各自有正确的标题/文案 ——
   合并成一个 gift 会让订单消息显示成「礼物进度更新」。 */
  const ORDER_NOTIFICATION_TYPE = 'order';
  const VIRTUAL_SCROLL_THRESHOLD = 100; // 虚拟滚动阈值
  const NOTIFICATION_TABS = [
    { id: 'all', label: '全部' },
    { id: 'comment', label: '评论' },
    { id: 'like', label: '点赞' },
    { id: 'follow', label: '关注' },
    { id: 'impression', label: '印象' },
    { id: 'system', label: '系统' },
    { id: 'archived', label: '已归档' },
  ];

  // ─── AbortController 管理 ───────────────────────────────────────────────
  const abortControllers = reactive({
    notifications: null,
    archived: null,
    moreNotifications: null,
    moreArchived: null,
  });

  // ⚠️ 2026-10-04 删除：这里原有一个 createAbortController(key)，但**全文件从未调用过**
  // ⇒ 上面的 abortControllers 永远是空的、abortAllRequests 实际是空操作（请求取消未接线）。
  // 若要把取消真正接上，请直接用 @/utils/request-core.js 的 createKeyedAbortController，
  // 不要再写一份本地实现。
  const abortAllRequests = () => {
    Object.keys(abortControllers).forEach((key) => {
      if (abortControllers[key]) {
        abortControllers[key].abort();
        abortControllers[key] = null;
      }
    });
  };

  // ─── 合并状态管理 ───────────────────────────────────────────────────────
  const messageState = reactive({
    inbox: {
      loading: false,
      error: null,
      loadingMore: false,
      hasMore: false,
      cursor: null,
    },
    archived: {
      loading: false,
      error: null,
      loadingMore: false,
      hasMore: false,
      cursor: null,
      loadedOnce: false,
    },
    realtime: {
      connected: false,
      reconnectAttempts: 0,
      lastError: null,
    },
  });

  // ─── 虚拟滚动 ───────────────────────────────────────────────────────────────
  const shouldUseVirtualScroll = computed(() => {
    return filteredMessages.value.length > VIRTUAL_SCROLL_THRESHOLD;
  });

  const virtualListMessages = ref([]);

  const {
    list: virtualMessages,
    containerProps,
    wrapperProps,
  } = useVirtualList(virtualListMessages, {
    itemHeight: 88, // 大约的消息项高度
    overscan: 10,
  });

  const handleVirtualScroll = () => {
    // 虚拟滚动时的加载更多逻辑（已通过 IntersectionObserver 处理）
    // 这里不需要额外处理，保留函数以备将来扩展
  };
  let unreadRefreshInflight = null;
  let lastUnreadRefreshAt = 0;
  const UNREAD_REFRESH_MIN_INTERVAL_MS = 1200;
  let messageCenterRealtimeChannels = [];
  let realtimeRefreshTimer = null;
  let pendingRealtimeRefresh = {
    notifications: false,
    forceCache: false,
  };
  const retryingNotificationIds = reactive({});
  const retriedNotificationIdSet = ref(new Set());
  const showUnreadOnly = ref(false);
  // 列表内搜索（2026-12-12 IA 改版）：发送者 / 标题 / 摘要 / 预览 的宽松包含匹配。
  const searchQuery = ref('');
  const normalizedSearchQuery = computed(() => searchQuery.value.trim().toLowerCase());
  const isSearchActive = computed(() => normalizedSearchQuery.value.length > 0);
  const matchesSearchQuery = (m, q) => {
    if (!q) return true;
    return [m.sender?.username, m._title, m._summary, m._preview].some((value) =>
      String(value || '')
        .toLowerCase()
        .includes(q),
    );
  };
  const clearSearch = () => {
    searchQuery.value = '';
  };
  const filterDropdownOpen = ref(false);
  const selectFilterOpen = ref(false); // 预留：筛选下拉面板状态
  const archivedLoadMoreSentinelRef = ref(null);
  const { observe: observeArchivedLoadMore, disconnect: disconnectArchivedLoadMore } =
    useInfiniteScroll(archivedLoadMoreSentinelRef, () => loadMoreArchivedNotifications(), {
      rootMargin: '200px',
      enabled: () => archivedHasMore.value && !archivedLoadingMore.value,
    });

  const loadRetriedNotificationIds = () => {
    retriedNotificationIdSet.value = loadRetriedNotificationIdSet();
  };

  const markNotificationRetried = (notificationId) => {
    const marked = markRetriedNotificationId(retriedNotificationIdSet.value, notificationId);
    if (!marked) return;
    persistRetriedNotificationIdSet(retriedNotificationIdSet.value);
  };

  const canRetryModerationNotification = (notification) => {
    return canRetryModerationNotificationBySet(
      notification,
      retriedNotificationIdSet.value,
      POST_REJECTED_NOTIFICATION_TYPE,
    );
  };

  const isRetryingSelectedNotification = computed(() => {
    const key = String(selectedMessage.value?.id || '');
    return Boolean(key && retryingNotificationIds[key]);
  });

  // Reply to comment state
  const showReplyInput = ref(false);
  const replyContent = ref('');
  const isReplySubmitting = ref(false);
  const { confirm: confirmDialog } = useConfirmDialog();
  // 回复框「多字扩展」：高度随内容长高，真源见 composables/useAutoGrowTextarea.js。
  // ⚠️ 必须传 value：取消 / 发送成功 / 关闭详情都会主动清空 replyContent，
  // 只绑 @input 的实现在这些路径上不会收缩。
  const { textareaRef: replyTextareaRef } = useAutoGrowTextarea({
    value: () => replyContent.value,
  });

  const showMessageIsland = (title, message = '', type = 'info', options = {}) => {
    const iconMap = {
      success: 'success',
      error: 'warning',
      warning: 'warning',
      info: 'notification',
    };
    const icon = iconMap[type] || 'notification';
    const durationMs = options.action ? 5200 : type === 'error' || type === 'warning' ? 3600 : 3000;
    try {
      const payload = { title, message, icon, durationMs };
      if (typeof options.action === 'function') payload.onAction = options.action;
      return showIsland.notify(payload);
    } catch {
      return false;
    }
  };
  const _originShowFeedback = (message, type = 'info', options = {}) => {
    // 兜底走全站 BohToast 通道（plans/045 阶段 1）：actionLabel+action 归一为 action 对象
    if (options.actionLabel) {
      bohtoast.show(type, message, {
        sticky: true,
        action: {
          label: options.actionLabel,
          run: typeof options.action === 'function' ? options.action : null,
        },
      });
      return;
    }
    bohtoast.show(type, message);
  };
  const showFeedback = (message, type = 'info', options = {}) => {
    const text = String(message || '');
    // 将常见消息拆为标题/副标题
    let title = text;
    let msg = '';
    if (
      text.startsWith('已归档') ||
      text.startsWith('已取消归档') ||
      text.startsWith('已标记') ||
      text.startsWith('已恢复') ||
      text.startsWith('已撤销')
    ) {
      const parts = text.split('，');
      title = parts[0].slice(0, 24);
      msg = parts.slice(1).join('，') || (text.length > 24 ? text.slice(24) : '');
    } else if (text.length > 24) {
      title = text.slice(0, 24);
      msg = text.slice(24);
    }
    // 优先灵动岛
    const ok = showMessageIsland(title, msg, type, options);
    if (ok) return;
    return _originShowFeedback(message, type, options);
  };

  const waitForAuthReady = async (timeoutMs = 4000) => {
    if (isInitialized.value) return;

    await Promise.race([
      new Promise((resolve) => {
        const stop = watch(
          isInitialized,
          (ready) => {
            if (ready) {
              stop();
              resolve();
            }
          },
          { immediate: true },
        );
      }),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  };

  const invalidateMessageCenterCaches = (userId = currentUserId.value) => {
    const safeUserId = String(userId || '').trim();
    invalidateByTags(['notifications', safeUserId ? `notifications:user:${safeUserId}` : '']);
  };

  const visibleNotificationMessages = computed(() => filterSelfActionNotifications(messages.value));
  const isSystemNotificationType = (type) =>
    [
      'system',
      'gift',
      ORDER_NOTIFICATION_TYPE,
      LOTTERY_WIN_NOTIFICATION_TYPE,
      POST_REJECTED_NOTIFICATION_TYPE,
      POST_REPORT_LIMITED_NOTIFICATION_TYPE,
      COMMENT_REJECTED_NOTIFICATION_TYPE,
      SUBSCRIPTION_NOTIFICATION_TYPE,
    ].includes(type);

  const filteredMessages = computed(() => {
    const q = normalizedSearchQuery.value;

    if (currentTab.value === 'archived') {
      return q
        ? archivedMessages.value.filter((m) => matchesSearchQuery(m, q))
        : archivedMessages.value;
    }

    const tab = currentTab.value;
    const unreadOnly = showUnreadOnly.value;
    const isSystemType = tab === 'system';
    const isSpecificType = tab !== 'all' && !isSystemType;

    return visibleNotificationMessages.value.filter((m) => {
      if (m.archived_at) return false;
      if (isSystemType && !isSystemNotificationType(m.type)) return false;
      if (isSpecificType && m.type !== tab) return false;
      if (unreadOnly && m.status !== 'unread') return false;
      if (!matchesSearchQuery(m, q)) return false;
      return true;
    });
  });

  // 选择态单源（2026-12-11 Phase B）：模式 / 选中集合 / shift 区间 / body 标记。
  const {
    isSelectMode,
    selectedMessageIds,
    enterSelectMode,
    exitSelectMode,
    clearSelectionKeepMode,
    toggleMessageSelection,
    isAllFilteredSelected,
    selectAllFiltered,
  } = useMessageSelection({
    filteredMessages,
    selectedMessage,
    showOverlay,
    isMobile,
  });

  // 虚拟滚动列表：监听 filteredMessages 变化
  watch(
    filteredMessages,
    (newMessages) => {
      if (shouldUseVirtualScroll.value) {
        virtualListMessages.value = newMessages;
      }
    },
    { immediate: true },
  );

  // ─── 列表视图整形:同帖点赞聚合 + 日期分组(2026-11-21 消息中心 UX 二期) ────
  // 只作用于普通列表分支;虚拟滚动(>100 条)维持原始流(useVirtualList 固定 itemHeight,
  // 异构行会撑破行高假设,边界说明见 utils/notification-list-view.js 头注)。
  const expandedAggregateIds = ref(new Set());

  const toggleAggregate = (groupId) => {
    const next = new Set(expandedAggregateIds.value);
    if (next.has(groupId)) {
      next.delete(groupId);
    } else {
      next.add(groupId);
    }
    expandedAggregateIds.value = next;
  };

  const displayListEntries = computed(() => {
    if (shouldUseVirtualScroll.value) return [];
    // 选择模式退回原始流:多选语义按条,聚合行不可勾选(Instagram/微博同款边界);
    // 包装条目统一携带 created_at(buildDateGroups 的分组键读它)
    const base = isSelectMode.value
      ? filteredMessages.value.map((m) => ({
          kind: 'message',
          id: m.id,
          msg: m,
          created_at: m.created_at,
        }))
      : buildAggregateEntries(filteredMessages.value, expandedAggregateIds.value);
    return buildDateGroups(base);
  });

  const aggregateRowText = (entry) => {
    const title = getForumPostTitle(entry.post);
    return title && title !== '无标题' ? `赞了你的帖子《${title}》` : '赞了你的帖子';
  };

  const typeFilterTabs = computed(() => NOTIFICATION_TABS);
  const selectedMessageCount = computed(() => selectedMessageIds.value.size);
  const unreadTotalCount = computed(
    () => messages.value.filter((m) => m.status === 'unread').length,
  );
  const currentTabLabel = computed(
    () => NOTIFICATION_TABS.find((tab) => tab.id === currentTab.value)?.label || '全部',
  );
  const filterSummaryText = computed(() => {
    const parts = [currentTabLabel.value];
    if (showUnreadOnly.value && currentTab.value !== 'archived') {
      parts.push('未读');
    }
    return parts.join(' · ');
  });
  const emptyStateTitle = computed(() => {
    if (isSearchActive.value) return '没有匹配的消息';
    if (currentTab.value === 'archived') return '暂无已归档通知';
    if (showUnreadOnly.value) {
      return currentTab.value === 'all' ? '暂无未读通知' : `暂无未读${currentTabLabel.value}类通知`;
    }
    if (currentTab.value !== 'all') return `暂无${currentTabLabel.value}类通知`;
    return '暂无通知';
  });
  const emptyStateDescription = computed(() => {
    if (isSearchActive.value) return '换个关键词试试，或清空搜索查看全部消息。';
    if (currentTab.value === 'archived') return '当你归档通知后，可以在这里找到它们。';
    if (showUnreadOnly.value) return '当前筛选下没有需要处理的未读消息。';
    if (currentTab.value !== 'all')
      return `当有新的${currentTabLabel.value}类互动时，会显示在这里。`;
    return '当有伙伴与你互动或系统有新消息时，你会在这里看到它们。';
  });
  const emptyStateActionText = computed(() => (isSearchActive.value ? '清空搜索' : '刷新试试'));
  const handleEmptyStateAction = () => {
    if (isSearchActive.value) {
      clearSearch();
      return;
    }
    loadNotifications();
  };

  const refreshMessageCenter = async ({ includeNotifications = true, forceCache = false } = {}) => {
    if (!currentUserId.value) return;

    const now = Date.now();
    if (!forceCache && now - lastUnreadRefreshAt < UNREAD_REFRESH_MIN_INTERVAL_MS) return;
    if (unreadRefreshInflight) {
      await unreadRefreshInflight;
      return;
    }

    unreadRefreshInflight = (async () => {
      try {
        if (forceCache) {
          invalidateMessageCenterCaches();
        }

        await Promise.allSettled([
          includeNotifications
            ? (async () => {
                // 首屏页写入口与 useMessageList 的 loader 同源（applyInboxPage）
                applyInboxPage(
                  await getUserNotifications(currentUserId.value, {
                    limit: MESSAGE_PAGE_SIZE,
                  }),
                );
              })()
            : Promise.resolve(),
        ]);

        await refreshUnreadCount({ force: forceCache });
        lastUnreadRefreshAt = Date.now();
      } catch (err) {
        logger.error('messages', '实时刷新消息中心失败', err);
      }
    })();

    try {
      await unreadRefreshInflight;
    } finally {
      unreadRefreshInflight = null;
    }
  };

  const scheduleRealtimeRefresh = ({ notifications = true, forceCache = false } = {}) => {
    pendingRealtimeRefresh.notifications = pendingRealtimeRefresh.notifications || notifications;
    pendingRealtimeRefresh.forceCache = pendingRealtimeRefresh.forceCache || forceCache;

    if (realtimeRefreshTimer) return;

    realtimeRefreshTimer = window.setTimeout(async () => {
      const refreshOptions = {
        includeNotifications: pendingRealtimeRefresh.notifications,
        forceCache: pendingRealtimeRefresh.forceCache,
      };
      pendingRealtimeRefresh = {
        notifications: false,
        forceCache: false,
      };
      realtimeRefreshTimer = null;
      await refreshMessageCenter(refreshOptions);
    }, 120);
  };

  const removeRealtimeChannels = async () => {
    if (realtimeRefreshTimer) {
      clearTimeout(realtimeRefreshTimer);
      realtimeRefreshTimer = null;
    }
    pendingRealtimeRefresh = {
      notifications: false,
      forceCache: false,
    };

    if (!messageCenterRealtimeChannels.length) return;

    const channels = messageCenterRealtimeChannels;
    messageCenterRealtimeChannels = [];
    await Promise.allSettled(channels.map((channel) => supabase.removeChannel(channel)));
  };

  const applyRealtimeRow = (rowsRef, payload) => {
    const eventType = String(payload?.eventType || '').toUpperCase();
    const newRow = payload?.new;
    const oldRow = payload?.old;
    const rowId = newRow?.id || oldRow?.id;
    if (!rowId) return false;

    if (eventType === 'DELETE') {
      rowsRef.value = rowsRef.value.filter((row) => row.id !== rowId);
      return true;
    }

    if (eventType === 'INSERT') {
      // 如果新插入的消息已经归档，不添加到主列表
      if (newRow?.archived_at) {
        return false;
      }
      const existingRow = rowsRef.value.find((r) => r.id === newRow.id);
      rowsRef.value = insertSorted(
        rowsRef.value,
        enrichMessage(existingRow ? { ...existingRow, ...newRow } : newRow),
      );
      return true;
    }

    // UPDATE 事件：如果消息被归档，从主列表中删除
    if (newRow?.archived_at && !oldRow?.archived_at) {
      rowsRef.value = rowsRef.value.filter((row) => row.id !== rowId);
      return true;
    }

    // UPDATE 事件：如果消息取消归档，添加到主列表
    if (!newRow?.archived_at && oldRow?.archived_at) {
      const existingRow = rowsRef.value.find((r) => r.id === newRow.id);
      rowsRef.value = mergeById(
        [enrichMessage(existingRow ? { ...existingRow, ...newRow } : newRow)],
        rowsRef.value,
      );
      return true;
    }

    // UPDATE 事件：普通更新
    rowsRef.value = rowsRef.value.map((row) =>
      row.id === rowId ? enrichMessage({ ...row, ...newRow }) : row,
    );
    return true;
  };

  const refreshUnreadCountAfterRealtime = async () => {
    invalidateMessageCenterCaches();
    await refreshUnreadCount({ force: true });
  };

  const startRealtimeChannels = async (userId) => {
    const rawUserId = String(userId || '').trim();
    if (!rawUserId) return;
    const safeUserId = rawUserId.replace(/[^\w\-]/g, '');
    if (!safeUserId) return;

    await removeRealtimeChannels();

    const notificationsChannel = supabase
      .channel(`messages-center-notifications:${safeUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${safeUserId}`,
        },
        (payload) => {
          const eventType = String(payload?.eventType || '').toUpperCase();
          const newRow = payload?.new;
          const oldRow = payload?.old;

          // applyRealtimeRow 会从 messages.value 中移除归档的消息
          // 需要在它执行之前保存完整数据（含 sender/post/comment JOIN）
          const archivedFullRow =
            eventType === 'UPDATE' && newRow?.archived_at && !oldRow?.archived_at
              ? { ...(messages.value.find((m) => m.id === newRow.id) || {}), ...newRow }
              : null;

          const patched = applyRealtimeRow(messages, payload);

          // 处理归档列表
          if (archivedFullRow) {
            archivedMessages.value = mergeById([archivedFullRow], archivedMessages.value);
          } else if (eventType === 'INSERT' && newRow?.archived_at) {
            archivedMessages.value = mergeById([newRow], archivedMessages.value);
          } else if (eventType === 'UPDATE') {
            if (!newRow?.archived_at && oldRow?.archived_at) {
              // 消息取消归档，从归档列表中删除
              archivedMessages.value = archivedMessages.value.filter(
                (row) => row.id !== newRow?.id,
              );
            }
          } else if (eventType === 'DELETE') {
            const rowId = newRow?.id || oldRow?.id;
            if (rowId) {
              archivedMessages.value = archivedMessages.value.filter((row) => row.id !== rowId);
            }
          }

          // LRU 缓存清理
          trimCacheIfNeeded();

          void refreshUnreadCountAfterRealtime();
          if (!patched || eventType === 'INSERT') {
            scheduleRealtimeRefresh({
              notifications: true,
              forceCache: true,
            });
          }
        },
      )
      .subscribe((status, err) => {
        // ─── 实时订阅状态监控 ─────────────────────────────────────────────
        if (status === 'SUBSCRIBED') {
          messageState.realtime.connected = true;
          messageState.realtime.reconnectAttempts = 0;
          messageState.realtime.lastError = null;
          logger.debug('messages', '实时订阅已连接');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          messageState.realtime.connected = false;
          messageState.realtime.lastError = err?.message || status;
          logger.error('messages', '实时订阅出错', err || status);

          // ─── 异常恢复机制 ───────────────────────────────────────────────
          if (messageState.realtime.reconnectAttempts < 5) {
            messageState.realtime.reconnectAttempts++;
            const delay = Math.min(
              1000 * Math.pow(2, messageState.realtime.reconnectAttempts),
              30000,
            );
            logger.debug(
              'messages',
              `将在 ${delay}ms 后尝试重连（第 ${messageState.realtime.reconnectAttempts} 次）`,
            );
            setTimeout(() => {
              if (currentUserId.value && messageState.realtime.reconnectAttempts <= 5) {
                startRealtimeChannels(currentUserId.value);
              }
            }, delay);
          } else {
            logger.error('messages', '实时订阅重连失败次数过多，停止重连');
          }
        } else if (status === 'CLOSED') {
          messageState.realtime.connected = false;
          logger.debug('messages', '实时订阅已关闭');
        }
      });
    messageCenterRealtimeChannels = [notificationsChannel];
  };

  // ─── 详情连续处理(2026-11-21,Gmail auto-advance 模式) ─────────────────────
  const canViewOriginalPost = computed(() => {
    const type = selectedMessage.value?.type;
    return (
      (type === 'comment' || type === 'like') &&
      Boolean(selectedMessage.value?.post?.id || selectedMessage.value?.post_id)
    );
  });
  const selectedSourceTitle = computed(() => {
    if (!selectedMessage.value?.post) return '';
    const title = getForumPostTitle(selectedMessage.value.post);
    return title && title !== '无标题' ? title : '';
  });
  const currentDetailIndex = computed(() => {
    if (!selectedMessage.value) return -1;
    return filteredMessages.value.findIndex((m) => m.id === selectedMessage.value.id);
  });
  const hasPrevMessage = computed(() => currentDetailIndex.value > 0);
  const hasNextMessage = computed(() => {
    const idx = currentDetailIndex.value;
    return idx >= 0 && idx < filteredMessages.value.length - 1;
  });

  const navigateDetail = (delta) => {
    const idx = currentDetailIndex.value;
    if (idx < 0) return;
    const next = filteredMessages.value[idx + delta];
    if (!next) return;
    showDetail(next);
  };

  /**
   * 详情内的归档/取消归档都会让当前条目离开本列表，随后自动前移到「下一条」。
   *
   * ⚠️ 回复草稿按当前通知绑定，**不能跟到下一条** —— 否则用户给 A 写的回复会留在
   * 输入框里、发到 B 的发送者手上（2026-11-26 实测发现的串号路径）。所以：
   *   ① 动作前先问一次（与切换通知同一套 confirmDiscardReply）；
   *   ② 真的前进时才清空输入态，别把 showReplyInput/replyContent 带过去。
   */
  async function advanceAfterDetailRemoval(nextMessage) {
    if (nextMessage) {
      showReplyInput.value = false;
      replyContent.value = '';
      detailMoreOpen.value = false;
      selectedMessage.value = nextMessage;
      await nextTick();
      focusDetailTitle();
      return;
    }
    closeDetail();
  }

  const archiveMessageFromDetail = async () => {
    if (!selectedMessage.value) return;
    // 先问再删：取消时 **不归档**，避免「草稿被清掉但消息已经进了归档」
    if (!(await confirmDiscardReply())) return;
    const idx = filteredMessages.value.findIndex((m) => m.id === selectedMessage.value.id);
    const nextMessage = idx >= 0 ? filteredMessages.value[idx + 1] : null;
    const archived = await archiveMessage(selectedMessage.value);
    if (!archived) return;
    await advanceAfterDetailRemoval(nextMessage);
  };

  const unarchiveMessageFromDetail = async () => {
    if (!selectedMessage.value) return;
    if (!(await confirmDiscardReply())) return;
    const idx = filteredMessages.value.findIndex((m) => m.id === selectedMessage.value.id);
    const nextMessage = idx >= 0 ? filteredMessages.value[idx + 1] : null;
    const unarchived = await unarchiveMessage(selectedMessage.value);
    if (!unarchived) return;
    await advanceAfterDetailRemoval(nextMessage);
  };

  // 监听弹窗状态，控制 body 滚动（iOS 安全锁定）+ 管理 Teleport overlay 显隐
  let bodyScrollPosition = 0;
  watch(selectedMessage, (newVal) => {
    detailMoreOpen.value = false;
    if (newVal?.archived_at) {
      closeDetail();
      return;
    }
    if (newVal) {
      showOverlay.value = true;
    }
    if (isMobile.value) {
      if (newVal) {
        // 详情→详情连续处理(auto-advance)时锁已在:不重取 scrollY(锁定期恒为 0,重锁会跳页顶)
        if (document.body.style.position !== 'fixed') {
          bodyScrollPosition = window.scrollY;
          document.documentElement.style.overflow = 'hidden';
          document.body.style.overflow = 'hidden';
          document.body.style.position = 'fixed';
          document.body.style.top = `-${bodyScrollPosition}px`;
          document.body.style.width = '100%';
          const tabPage = document.querySelector('.tab-page.messages-tab');
          if (tabPage) {
            tabPage.dataset._overflowX = tabPage.style.overflowX || '';
            tabPage.dataset._overflowY = tabPage.style.overflowY || '';
            tabPage.style.overflow = 'hidden';
          }
        }
      } else {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.width = '';
        const tabPage = document.querySelector('.tab-page.messages-tab');
        if (tabPage) {
          tabPage.style.overflowX = tabPage.dataset._overflowX || '';
          tabPage.style.overflowY = tabPage.dataset._overflowY || '';
          delete tabPage.dataset._overflowX;
          delete tabPage.dataset._overflowY;
        }
        window.scrollTo(0, bodyScrollPosition);
      }
    } else {
      document.body.style.overflow = '';
    }
  });

  // 监听路由参数，自动切换到消息中心内部分区
  watch(
    () => route.query.section,
    (newSection) => {
      if (newSection === 'mail') {
        switchInboxSection('notifications');
        return;
      }
    },
    { immediate: true },
  );

  watch(
    () => route.query.to,
    () => {
      if (route.query.to) switchInboxSection('notifications');
    },
  );

  const setNotificationTab = (tabId) => {
    currentTab.value = NOTIFICATION_TABS.some((tab) => tab.id === tabId) ? tabId : 'all';
    if (currentTab.value === 'archived' && !archivedLoadedOnce.value) {
      loadArchivedNotifications();
    }
    const nextQuery = {
      ...route.query,
      tab: 'messages',
      section: 'notifications',
    };
    delete nextQuery.to;
    router.replace({
      query: nextQuery,
    });
  };

  const switchInboxSection = (section) => {
    if (section === 'mail') {
      showFeedback('私信功能已下架，消息中心仅保留站内通知。', 'info');
      setNotificationTab('all');
      return;
    }
    currentTab.value = NOTIFICATION_TABS.some((tab) => tab.id === currentTab.value)
      ? currentTab.value
      : 'all';
    const nextQuery = {
      ...route.query,
      tab: 'messages',
      section: 'notifications',
    };
    delete nextQuery.to;
    router.replace({
      query: nextQuery,
    });
  };

  watch(
    () => userInfo.value?.id,
    async (newId, oldId) => {
      if (!newId || newId === oldId) return;
      await loadNotifications();
      await startRealtimeChannels(newId);
    },
  );

  // hasMoreNotifications 变化时重连 IntersectionObserver（数据刷新/全部已读后 sentinel 重新出现）
  watch(hasMoreNotifications, async (val) => {
    if (val) {
      await nextTick();
      setupLoadMoreObserver();
    } else {
      disconnectMessagesLoadMore();
    }
  });

  watch(archivedHasMore, async (val) => {
    if (val) {
      await nextTick();
      setupArchivedLoadMoreObserver();
    } else {
      disconnectArchivedLoadMore();
    }
  });

  watch(isSelectMode, () => {
    selectFilterOpen.value = false;
    swipe.close();
  });

  // 组件卸载时恢复 body 滚动并取消订阅
  onUnmounted(() => {
    // ─── AbortController 清理 ─────────────────────────────────────────────
    abortAllRequests();

    // ─── 防抖和节流清理 ───────────────────────────────────────────────────

    // 完整恢复iOS滚动锁定样式（防止样式残留）
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.width = '';
    const tabPage = document.querySelector('.tab-page.messages-tab');
    if (tabPage) {
      tabPage.style.overflowX = '';
      tabPage.style.overflowY = '';
    }
    bodyScrollPosition = 0;

    if (realtimeRefreshTimer) {
      clearTimeout(realtimeRefreshTimer);
      realtimeRefreshTimer = null;
    }
    window.removeEventListener('boh_unread_refresh', handleUnreadRefreshEvent);
    window.removeEventListener('resize', handleWindowResize);
    window.removeEventListener('keydown', handleKeydown);
    document.removeEventListener('keydown', trapDetailFocus);
    void removeRealtimeChannels();
    disconnectMessagesLoadMore();
    disconnectArchivedLoadMore();
    document.removeEventListener('click', closeSelectFilterDropdown);
  });

  const handleUnreadRefreshEvent = async (event) => {
    logger.debug('messages', '收到未读刷新事件，刷新消息列表');
    if (!currentUserId.value) return;

    invalidateMessageCenterCaches();
    if (currentTab.value === 'archived') {
      loadArchivedNotifications();
    }
    scheduleRealtimeRefresh({
      notifications: true,
      forceCache: event?.detail?.source === 'realtime',
    });
  };

  // 窗口resize处理（响应式更新isMobile，但在过渡期间延迟更新 teleportDisabled）
  const handleWindowResize = () => {
    windowWidth.value = window.innerWidth;
    // 如果正在过渡，不更新 teleportDisabled，避免 insertBefore 错误
    if (!isTransitioning.value) {
      teleportDisabled.value = !isMobile.value;
    }
  };

  // 键盘：Esc 优先退出选择模式；详情打开时空草稿直接关闭，有草稿先确认。
  // J/K 切下一条/上一条（Gmail 惯例，2026-11-21）：只用 J/K 不用 ↑↓——方向键默认
  // 滚动详情面板，劫持会砸滚动；输入框内不劫持，修饰键组合不劫持。
  const handleKeydown = (event) => {
    if (event.key === 'Escape') {
      if (isSelectMode.value) {
        event.preventDefault();
        exitSelectMode();
        return;
      }
      if (selectedMessage.value) {
        event.preventDefault();
        void closeDetailWithDraftGuard();
      }
      return;
    }
    if (!selectedMessage.value || isSelectMode.value || isMobile.value) return;
    const key = String(event.key || '').toLowerCase();
    if (key !== 'j' && key !== 'k') return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    navigateDetail(key === 'j' ? 1 : -1);
  };

  // 初始化消息数据
  onMounted(async () => {
    loadRetriedNotificationIds();
    await waitForAuthReady();

    await Promise.allSettled([loadNotifications()]);

    // 横屏自动打开第一条消息
    await nextTick();
    if (window.innerWidth >= 1024 && filteredMessages.value.length > 0 && !selectedMessage.value) {
      selectedMessage.value = filteredMessages.value[0];
    }

    // 监听 boh_unread_refresh 事件来刷新消息列表
    window.addEventListener('boh_unread_refresh', handleUnreadRefreshEvent);
    // 监听窗口resize事件（响应式更新isMobile）
    window.addEventListener('resize', handleWindowResize);
    // Esc 退出选择模式
    window.addEventListener('keydown', handleKeydown);
    // Teleport 下拉的 keydown 不经过详情节点，焦点陷阱必须在 document 兜底。
    document.addEventListener('keydown', trapDetailFocus);
    // 监听全局点击事件来关闭筛选下拉框
    document.addEventListener('click', closeSelectFilterDropdown);
    await startRealtimeChannels(currentUserId.value || userInfo.value?.id);
  });

  // 加载通知 / 加载更多：真源在 composables/useMessageList.js（Phase A 收编，
  // 收件箱与已归档两条路径共用同一套分页写入口，勿在本文件重建）。

  function setupLoadMoreObserver() {
    observeMessagesLoadMore();
  }

  // ─── 归档 ──────────────────────────────────────────────────────────────────

  const restoreArchivedMessages = async (rows = []) => {
    const restorableRows = rows.filter((row) => row?.id);
    if (restorableRows.length === 0) return;

    // 先保存原始状态以便回滚
    const previousMessages = [...messages.value];
    const previousArchivedMessages = [...archivedMessages.value];

    try {
      // 部分失败分流收口到 settleBatch（与其余 4 处批量动作同一真源）
      const { succeeded: succeededRows, failed: failedRows } = await settleBatch(
        restorableRows,
        (row) => unarchiveNotification(row.id, currentUserId.value),
      );
      failedRows.forEach(({ item: row, error }) =>
        logger.error('messages', `撤销归档失败 [id=${row.id}]`, error?.message),
      );

      // 只更新成功恢复的消息状态
      const restoredRows = succeededRows.map((row) => ({ ...row, archived_at: null }));
      messages.value = mergeById(messages.value, restoredRows);
      archivedMessages.value = archivedMessages.value.filter(
        (message) => !succeededRows.some((row) => row.id === message.id),
      );

      await triggerUnreadRefresh();

      if (failedRows.length === 0) {
        showFeedback(`已恢复 ${succeededRows.length} 条通知`, 'success');
      } else if (succeededRows.length > 0) {
        showFeedback(`已恢复 ${succeededRows.length} 条通知，${failedRows.length} 条失败`, 'info');
      } else {
        // 全部失败，回滚本地状态
        messages.value = previousMessages;
        archivedMessages.value = previousArchivedMessages;
        showFeedback('撤销归档失败，请稍后重试', 'error');
      }
    } catch (error) {
      // 异常情况回滚
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      logger.error('messages', '撤销归档失败', error);
      showFeedback(error?.message || '撤销归档失败，请稍后重试', 'error');
    }
  };

  const archiveMessage = async (msg) => {
    if (!msg?.id) return false;
    const previousArchivedAt = msg.archived_at;
    msg.archived_at = new Date().toISOString();
    const archivedSnapshot = { ...msg };
    try {
      const result = await archiveNotification(msg.id, currentUserId.value);
      if (result?.error) throw result.error;
      const idx = messages.value.findIndex((m) => m.id === msg.id);
      if (idx !== -1) {
        messages.value.splice(idx, 1);
      }
      archivedMessages.value = mergeById(archivedMessages.value, [archivedSnapshot]);
      await triggerUnreadRefresh();
      showFeedback('已归档', 'success', {
        actionLabel: '撤销',
        action: () => restoreArchivedMessages([archivedSnapshot]),
      });
      return true;
    } catch (error) {
      msg.archived_at = previousArchivedAt;
      logger.error('messages', '归档失败', error);
      showFeedback(error?.message || '归档失败，请稍后重试', 'error');
      return false;
    }
  };

  const unarchiveMessage = async (msg) => {
    if (!msg?.id) return false;
    const previousArchivedAt = msg.archived_at;
    msg.archived_at = null;
    try {
      const result = await unarchiveNotification(msg.id, currentUserId.value);
      if (result?.error) throw result.error;
      const idx = archivedMessages.value.findIndex((m) => m.id === msg.id);
      if (idx !== -1) {
        archivedMessages.value.splice(idx, 1);
      }
      await triggerUnreadRefresh();
      if (!loading.value) {
        await loadNotifications();
      }
      showFeedback('已取消归档', 'success');
      return true;
    } catch (error) {
      msg.archived_at = previousArchivedAt;
      logger.error('messages', '取消归档失败', error);
      showFeedback(error?.message || '取消归档失败，请稍后重试', 'error');
      return false;
    }
  };

  // 已归档列表的取数（首次 / 加载更多）同样收在 composables/useMessageList.js。

  const setupArchivedLoadMoreObserver = () => {
    observeArchivedLoadMore();
  };

  const archiveSelectedMessages = async () => {
    const ids = Array.from(selectedMessageIds.value);
    if (ids.length === 0) {
      showFeedback('请先选择要归档的通知', 'info');
      return;
    }

    const previousMessages = [...messages.value];
    const previousArchivedMessages = [...archivedMessages.value];
    const archivedSnapshots = messages.value
      .filter((message) => selectedMessageIds.value.has(message.id))
      .map((message) => ({ ...message, archived_at: new Date().toISOString() }));

    try {
      const { succeeded: succeededIds, failed: failedRows } = await settleBatch(ids, (id) =>
        archiveNotification(id, currentUserId.value),
      );
      failedRows.forEach(({ item: id, error }) =>
        logger.error('messages', `归档失败 [id=${id}]`, error?.message),
      );

      // 只更新成功归档的消息状态
      messages.value = messages.value.filter((message) => !succeededIds.includes(message.id));
      const succeededSnapshots = archivedSnapshots.filter((snapshot) =>
        succeededIds.includes(snapshot.id),
      );
      archivedMessages.value = mergeById(archivedMessages.value, succeededSnapshots);

      if (selectedMessage.value && succeededIds.includes(selectedMessage.value.id)) {
        closeDetail();
      }

      // 清空选择状态
      clearSelectionKeepMode();

      await triggerUnreadRefresh();

      if (failedRows.length === 0) {
        showFeedback(`已归档 ${succeededIds.length} 条通知`, 'success', {
          actionLabel: '撤销',
          action: () => restoreArchivedMessages(succeededSnapshots),
        });
      } else if (succeededIds.length > 0) {
        showFeedback(`已归档 ${succeededIds.length} 条通知，${failedRows.length} 条失败`, 'info', {
          actionLabel: '撤销',
          action: () => restoreArchivedMessages(succeededSnapshots),
        });
      } else {
        // 全部失败，回滚本地状态
        messages.value = previousMessages;
        archivedMessages.value = previousArchivedMessages;
        showFeedback('批量归档失败，请稍后重试', 'error');
      }
    } catch (error) {
      // 异常情况回滚
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      logger.error('messages', '批量归档所选通知失败', error);
      showFeedback(error?.message || '批量归档失败，请稍后重试', 'error');
    }
  };

  const unarchiveSelectedMessages = async () => {
    const ids = Array.from(selectedMessageIds.value);
    if (ids.length === 0) {
      showFeedback('请先选择要取消归档的通知', 'info');
      return;
    }

    const previousMessages = [...messages.value];
    const previousArchivedMessages = [...archivedMessages.value];
    const unarchivedSnapshots = archivedMessages.value
      .filter((message) => selectedMessageIds.value.has(message.id))
      .map((message) => ({ ...message, archived_at: null }));

    try {
      const { succeeded: succeededIds, failed: failedRows } = await settleBatch(ids, (id) =>
        unarchiveNotification(id, currentUserId.value),
      );
      failedRows.forEach(({ item: id, error }) =>
        logger.error('messages', `取消归档失败 [id=${id}]`, error?.message),
      );

      const succeededSnapshots = unarchivedSnapshots.filter((snapshot) =>
        succeededIds.includes(snapshot.id),
      );
      archivedMessages.value = archivedMessages.value.filter(
        (message) => !succeededIds.includes(message.id),
      );
      messages.value = mergeById(messages.value, succeededSnapshots);

      if (selectedMessage.value && succeededIds.includes(selectedMessage.value.id)) {
        closeDetail();
      }

      clearSelectionKeepMode();

      await triggerUnreadRefresh();

      if (failedRows.length === 0) {
        showFeedback(`已取消归档 ${succeededIds.length} 条通知`, 'success', {
          actionLabel: '撤销',
          action: () => restoreUnarchivedMessages(succeededSnapshots),
        });
      } else if (succeededIds.length > 0) {
        showFeedback(
          `已取消归档 ${succeededIds.length} 条通知，${failedRows.length} 条失败`,
          'info',
          {
            actionLabel: '撤销',
            action: () => restoreUnarchivedMessages(succeededSnapshots),
          },
        );
      } else {
        messages.value = previousMessages;
        archivedMessages.value = previousArchivedMessages;
        showFeedback('批量取消归档失败，请稍后重试', 'error');
      }
    } catch (error) {
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      logger.error('messages', '批量取消归档所选通知失败', error);
      showFeedback(error?.message || '批量取消归档失败，请稍后重试', 'error');
    }
  };

  const restoreUnarchivedMessages = async (snapshots) => {
    if (!snapshots || snapshots.length === 0) return;

    const previousMessages = [...messages.value];
    const previousArchivedMessages = [...archivedMessages.value];

    // 乐观更新：从 messages 移回 archivedMessages
    messages.value = messages.value.filter(
      (message) => !snapshots.some((row) => row.id === message.id),
    );
    archivedMessages.value = mergeById(
      archivedMessages.value,
      snapshots.map((row) => ({ ...row, archived_at: new Date().toISOString() })),
    );

    const { succeeded: succeededRows, failed: failedRows } = await settleBatch(snapshots, (row) =>
      archiveNotification(row.id, currentUserId.value),
    );
    failedRows.forEach(({ item: row, error }) =>
      logger.error('messages', `撤销取消归档失败 [id=${row.id}]`, error?.message),
    );

    if (failedRows.length === 0) {
      showFeedback(`已撤销 ${succeededRows.length} 条通知`, 'success');
    } else if (succeededRows.length > 0) {
      showFeedback(`已撤销 ${succeededRows.length} 条通知，${failedRows.length} 条失败`, 'info');
    } else {
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      showFeedback('撤销取消归档失败，请稍后重试', 'error');
    }

    await triggerUnreadRefresh();
  };

  const markSelectedMessagesAsRead = async () => {
    const ids = Array.from(selectedMessageIds.value);
    if (ids.length === 0) {
      showFeedback('请先选择要标记的通知', 'info');
      return;
    }

    const selectedRows = messages.value.filter((message) =>
      selectedMessageIds.value.has(message.id),
    );
    const unreadRows = selectedRows.filter((message) => message.status === 'unread');
    if (unreadRows.length === 0) {
      clearSelectionKeepMode();
      showFeedback('所选通知已经是已读', 'info');
      return;
    }

    // 保存原始状态以便回滚
    const previousStatuses = new Map(unreadRows.map((message) => [message.id, message.status]));

    try {
      const { succeeded: succeededRows, failed: failedRows } = await settleBatch(
        unreadRows,
        (message) => markNotificationAsRead(message.id, currentUserId.value),
      );
      succeededRows.forEach((message) => {
        // 成功的标记为已读
        message.status = 'read';
      });
      failedRows.forEach(({ item: message, error }) => {
        // 失败的恢复原始状态
        message.status = previousStatuses.get(message.id) || message.status;
        logger.error('messages', `标记已读失败 [id=${message.id}]`, error?.message);
      });

      clearSelectionKeepMode();
      await triggerUnreadRefresh();

      if (failedRows.length === 0) {
        showFeedback(`已标记 ${succeededRows.length} 条通知为已读`, 'success');
      } else if (succeededRows.length > 0) {
        showFeedback(
          `已标记 ${succeededRows.length} 条通知为已读，${failedRows.length} 条失败`,
          'info',
        );
      } else {
        showFeedback('标记已读失败，请稍后重试', 'error');
      }
    } catch (error) {
      // 异常情况回滚所有状态
      unreadRows.forEach((message) => {
        message.status = previousStatuses.get(message.id) || message.status;
      });
      logger.error('messages', '批量标记所选通知已读失败', error);
      showFeedback(error?.message || '标记已读失败，请稍后重试', 'error');
    }
  };

  // ─── 长按 / 右键直接进选择模式（省掉「点选择 → 点行」两步） ────────────────
  const LONG_PRESS_MS = 450;
  let longPressTimer = null;
  let suppressClickUntil = 0;

  const cancelLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const onItemPointerDown = (msg, event) => {
    if (isSelectMode.value) return;
    if (event?.pointerType === 'mouse') return;
    cancelLongPress();
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      suppressClickUntil = Date.now() + 700;
      enterSelectMode(msg.id);
      if (typeof navigator.vibrate === 'function') navigator.vibrate(8);
    }, LONG_PRESS_MS);
  };

  // ─── 左滑快捷手势(2026-11-21,iOS Mail 式):仅普通列表分支、浏览态 ──────────
  // 与长按共存:横向位移判定为滑动 → onSwipeStart 回调 cancelLongPress;
  // 拖拽过程 useSwipeActions 直接改 DOM(行有 v-memo,响应式绑定会被跳过)。
  const swipe = useSwipeActions({ onSwipeStart: cancelLongPress });
  const swipeEnabled = () => !isSelectMode.value && !shouldUseVirtualScroll.value;

  const onRowGestureDown = (msg, event) => {
    swipe.onRowPointerDown(event, msg.id, { enabled: swipeEnabled });
    onItemPointerDown(msg, event);
  };

  const onRowGestureMove = (event) => swipe.onRowPointerMove(event);

  const onRowGestureUp = (event) => {
    cancelLongPress();
    const result = swipe.onRowPointerUp(event);
    if (result) suppressClickUntil = Date.now() + 400;
  };

  const onRowGestureCancel = () => {
    cancelLongPress();
    swipe.onRowPointerCancel();
  };

  const swipeMarkRead = (msg) => {
    swipe.close();
    void markAsRead(msg);
  };

  const swipeArchive = (msg) => {
    // 归档会把行移出列表 → 先复位手势状态再执行,免得 close() 去摸已卸载的 DOM
    swipe.resetIf(msg.id);
    void (currentTab.value === 'archived' ? unarchiveMessage(msg) : archiveMessage(msg));
  };

  const onItemContextMenu = (msg) => {
    if (isSelectMode.value) return;
    suppressClickUntil = Date.now() + 700;
    enterSelectMode(msg.id);
  };

  const onItemClick = (msg, event) => {
    // 长按 / 右键刚触发过：吞掉紧随其后的合成 click，否则会立刻把刚选中那条取消掉
    if (Date.now() < suppressClickUntil) return;
    if (isSelectMode.value) toggleMessageSelection(msg.id, event);
    else showDetail(msg);
  };

  /* 外点关闭：只处理还留在本文件里的两处手写下拉。
   `filterDropdownOpen` 已迁 BohDropdown（2026-11-24，plans/045 组件 13），
   外点/Esc 由组件内置 —— 这里**不能再写它**，否则会和组件抢着关、还会把
   「点面板内部」误判成外点（旧实现靠包一层包裹元素 + closest() 才行）。 */
  const closeSelectFilterDropdown = (e) => {
    const wrap = e.target.closest('.x-select-actions-dropdown');
    if (!wrap) {
      selectFilterOpen.value = false;
    }
  };

  const triggerUnreadRefresh = async () => {
    // 从数据库刷新未读计数
    invalidateMessageCenterCaches();
    await refreshUnreadCount({ force: true });
    // 使用自定义事件来通知同标签页内的其他组件刷新；storeRefreshed 让监听方跳过重复 RPC
    const event = new CustomEvent('boh_unread_refresh', {
      detail: { source: 'local-action', storeRefreshed: true },
    });
    window.dispatchEvent(event);
    // 使用 localStorage 事件来通知其他标签页刷新
    localStorage.setItem('boh_unread_refresh', Date.now().toString());
    setTimeout(() => {
      localStorage.removeItem('boh_unread_refresh');
    }, 100);
  };

  // 标记单条已读（快捷操作）
  const markAsRead = async (msg) => {
    if (!msg || msg.status !== 'unread') return;

    const previousStatus = msg.status;
    msg.status = 'read';
    try {
      const result = await markNotificationAsRead(msg.id, currentUserId.value);
      if (result?.error) throw result.error;
      await triggerUnreadRefresh();
      showFeedback('已标记为已读', 'success');
    } catch (error) {
      msg.status = previousStatus;
      logger.error('messages', '标记已读失败', error);
      showFeedback(error?.message || '标记已读失败，请稍后重试', 'error');
    }
  };

  // 标记全部已读
  // silent=true：宿主（UserSpaceMain 智能建议岛）调用时，成功反馈由灵动岛自己的 done 态
  // （「已全部标记为已读」）呈现，页面内不再叠一条同义 toast —— 否则同一结果岛 + 提示两处重复。
  // 失败仍照常提示：岛只会还原成「可重试」态，不足以说明失败原因。
  const markAllAsRead = async ({ silent = false } = {}) => {
    if (!currentUserId.value) {
      logger.debug('messages', '标记全部已读跳过：currentUserId 为空');
      return;
    }

    try {
      await markAllNotificationsAsRead(currentUserId.value);
      messages.value.forEach((m) => (m.status = 'read'));
      // 触发未读消息数量更新
      await triggerUnreadRefresh();
      if (!silent) showFeedback('通知已全部标记为已读', 'success');
    } catch (error) {
      logger.error('messages', '标记全部已读失败', error);
      showFeedback(error?.message || '操作失败，请稍后重试', 'error');
    }
  };

  function focusDetailTitle() {
    detailTitleRef.value?.focus?.({ preventScroll: true });
  }

  async function confirmDiscardReply() {
    if (!replyContent.value.trim()) return true;
    try {
      return await confirmDialog({
        title: '放弃回复草稿？',
        message: '切换或关闭通知后，当前回复内容将不会保留。',
        confirmText: '放弃草稿',
        cancelText: '继续编辑',
        tone: 'warning',
      });
    } catch (error) {
      if (isDialogBusy(error)) return false;
      throw error;
    }
  }

  // 显示详情并标记已读
  const showDetail = async (msg) => {
    // 离场动画未走完就点了另一条：取消 teardown，别把新选中项也关掉
    if (isDetailClosing.value) {
      clearTimeout(detailCloseTimer);
      isDetailClosing.value = false;
      isTransitioning.value = false;
    }
    if (
      selectedMessage.value?.id &&
      selectedMessage.value.id !== msg.id &&
      replyContent.value.trim()
    ) {
      const confirmed = await confirmDiscardReply();
      if (!confirmed) return false;
    }

    showReplyInput.value = false;
    replyContent.value = '';
    lastFocusedMessageId.value = msg.id;
    selectedMessage.value = msg;
    detailMoreOpen.value = false;

    await nextTick();
    focusDetailTitle();

    if (msg.status === 'unread') {
      try {
        const result = await markNotificationAsRead(msg.id, currentUserId.value);
        if (result?.error) throw result.error;
        msg.status = 'read';
        // 触发未读消息数量更新
        await triggerUnreadRefresh();
      } catch (error) {
        logger.error('messages', '标记已读失败', error);
        showFeedback(error?.message || '标记已读失败，请稍后重试', 'error');
      }
    }

    return true;
  };

  async function closeDetailWithDraftGuard() {
    if (isReplySubmitting.value) return;
    if (!(await confirmDiscardReply())) return;
    closeDetail();
  }

  const trapDetailFocus = (event) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const panel = detailPanelRef.value;
    if (!panel || !selectedMessage.value || !showOverlay.value) return;
    // BohDropdown 的 Teleport 面板不在 detailPanel 内；只纳入本实例，避免把页面其他下拉吸进循环。
    const dropdownPanel = detailMoreOpen.value ? detailMoreDropdownRef.value?.panelRef : null;
    const dropdowns =
      dropdownPanel && dropdownPanel.getClientRects().length > 0 ? [dropdownPanel] : [];
    const selector =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const detailFocusables = [...panel.querySelectorAll(selector)].filter(
      (element) => element.getClientRects().length > 0,
    );
    const dropdownFocusables = dropdowns
      .flatMap((dropdown) => [...dropdown.querySelectorAll(selector)])
      .filter((element) => element.getClientRects().length > 0);
    const focusables = [...detailFocusables, ...dropdownFocusables];
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const firstDetail = detailFocusables[0];
    const lastDetail = detailFocusables[detailFocusables.length - 1];
    const firstDropdown = dropdownFocusables[0];
    const lastDropdown = dropdownFocusables[dropdownFocusables.length - 1];
    const focusInside =
      panel.contains(document.activeElement) ||
      dropdowns.some((dropdown) => dropdown.contains(document.activeElement));
    if (!focusInside) {
      event.preventDefault();
      first.focus();
      return;
    }
    // Teleport 面板不在详情的 DOM 顺序里：四个组边界都要显式接上，否则 Tab 会先落到背景。
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (
      !event.shiftKey &&
      lastDetail &&
      document.activeElement === lastDetail &&
      firstDropdown
    ) {
      event.preventDefault();
      firstDropdown.focus();
    } else if (
      event.shiftKey &&
      firstDetail &&
      document.activeElement === firstDetail &&
      lastDropdown
    ) {
      event.preventDefault();
      lastDropdown.focus();
    } else if (
      event.shiftKey &&
      firstDropdown &&
      document.activeElement === firstDropdown &&
      lastDetail
    ) {
      event.preventDefault();
      lastDetail.focus();
    } else if (
      !event.shiftKey &&
      lastDropdown &&
      document.activeElement === lastDropdown &&
      firstDetail
    ) {
      event.preventDefault();
      firstDetail.focus();
    }
  };

  const restoreFocusAfterClose = () => {
    if (!lastFocusedMessageId.value) return;
    nextTick(() => {
      const item = document.querySelector(
        `.x-item[data-message-id="${lastFocusedMessageId.value}"]`,
      );
      if (item instanceof HTMLElement) item.focus();
      lastFocusedMessageId.value = null;
    });
  };

  const finalizeDetailClose = () => {
    isTransitioning.value = false;
    isDetailClosing.value = false;
    teleportDisabled.value = !isMobile.value;
    selectedMessage.value = null;
    showOverlay.value = false;
    restoreFocusAfterClose();
  };

  const closeDetail = (options = {}) => {
    if (isDetailClosing.value && !options.immediate) return;
    detailMoreOpen.value = false;
    showReplyInput.value = false;
    replyContent.value = '';
    // 竖屏：先留住玻璃播离场动画，再真正卸载（否则离场窗口露出兜底底）。
    // 立即跳转（查看原文）走 immediate：动画会把遮罩留在新页面上 300ms。
    if (!options.immediate && isMobile.value && selectedMessage.value && showOverlay.value) {
      isTransitioning.value = true;
      isDetailClosing.value = true;
      clearTimeout(detailCloseTimer);
      detailCloseTimer = setTimeout(finalizeDetailClose, DETAIL_CLOSE_ANIM_MS);
      return;
    }
    finalizeDetailClose();
  };

  const openReplyInput = () => {
    if (!isLoggedIn.value) {
      authStore.showLoginModal = true;
      return;
    }
    showReplyInput.value = true;
    nextTick(() => replyTextareaRef.value?.focus?.());
  };

  const cancelReply = () => {
    showReplyInput.value = false;
    replyContent.value = '';
  };

  const getNotificationReplyParentId = (msg) => {
    const comment = msg?.comment || {};
    const parent = comment.parent || {};
    return parent.parent_id || comment.parent_id || msg?.comment_id || null;
  };

  const submitReply = async () => {
    if (!isLoggedIn.value || !replyContent.value.trim() || isReplySubmitting.value) return;

    isReplySubmitting.value = true;

    try {
      const commentStatus = 'approved';
      const msg = selectedMessage.value;
      const rawReplyContent = replyContent.value.trim();

      const { error } = await createComment(
        msg.post_id,
        rawReplyContent,
        userInfo.value.id,
        userInfo.value.username,
        commentStatus,
        getNotificationReplyParentId(msg),
        msg.sender?.username || null,
      );

      if (error) throw error;
      showFeedback('回复已发送', 'success');
      showReplyInput.value = false;
      replyContent.value = '';
    } catch (error) {
      logger.error('messages', '回复失败', error);
      showFeedback(error?.message || '回复发送失败，请稍后重试', 'error');
    } finally {
      isReplySubmitting.value = false;
    }
  };

  const viewOriginalPost = async () => {
    if (!(await confirmDiscardReply())) return;
    const postId = selectedMessage.value?.post?.id || selectedMessage.value?.post_id;
    if (postId) {
      const commentId = selectedMessage.value?.comment?.id || selectedMessage.value?.comment_id;
      closeDetail({ immediate: true });
      router.push({
        path: `/forum/post/${postId}`,
        query: commentId ? { comment: commentId } : {},
      });
    } else {
      logger.warn('messages', '无法跳转：帖子ID不存在', selectedMessage.value);
      showFeedback('无法跳转到原文，该帖子可能已被删除', 'error');
    }
  };

  const retryRejectedPostFromNotification = async () => {
    if (!selectedMessage.value || !canRetryModerationNotification(selectedMessage.value)) {
      return;
    }

    const notificationId = String(selectedMessage.value.id || '');
    const postId = selectedMessage.value.post?.id || selectedMessage.value.post_id;
    if (!notificationId || !postId) return;

    retryingNotificationIds[notificationId] = true;
    try {
      const { ok, resultStatus, error } = await retryPostModeration(postId, userInfo.value.id);
      if (!ok) {
        showFeedback(`重试失败：${error?.message || '请稍后重试'}`, 'error');
        return;
      }

      markNotificationRetried(notificationId);
      if (resultStatus === 'approved') {
        showFeedback('重试通过：帖子已恢复展示', 'success');
      } else {
        showFeedback('本次重试后仍未通过审查，如有疑问请联系客服', 'info');
      }
    } catch (error) {
      logger.error('messages', '帖子复审重试失败', error);
      showFeedback('重试失败，请稍后再试', 'error');
    } finally {
      retryingNotificationIds[notificationId] = false;
    }
  };

  // 获取通知类型简短标签
  const getTypeLabel = (type) => {
    const labels = {
      like: '赞了你',
      comment: '评论了你',
      follow: '关注了你',
      impression: '给你印象',
      [POST_REJECTED_NOTIFICATION_TYPE]: '审查通知',
      [POST_IMAGE_REJECTED_NOTIFICATION_TYPE]: '审查通知',
      [COMMENT_REJECTED_NOTIFICATION_TYPE]: '审查通知',
      [LOTTERY_WIN_NOTIFICATION_TYPE]: '中奖通知',
      [SUBSCRIPTION_NOTIFICATION_TYPE]: '订阅通知',
      system: '系统消息',
      gift: '礼物通知',
      [ORDER_NOTIFICATION_TYPE]: '订单通知',
    };
    return labels[type] || '消息';
  };

  // 获取通知类型标签
  const getNotificationTypeLabel = (type) => {
    const labels = {
      like: '点赞通知',
      comment: '评论通知',
      follow: '关注通知',
      impression: '印象通知',
      [POST_REJECTED_NOTIFICATION_TYPE]: '发帖审查',
      [POST_IMAGE_REJECTED_NOTIFICATION_TYPE]: '图片审查',
      [POST_REPORT_LIMITED_NOTIFICATION_TYPE]: '举报处理',
      [COMMENT_REJECTED_NOTIFICATION_TYPE]: '评论审查',
      [LOTTERY_WIN_NOTIFICATION_TYPE]: '中奖通知',
      [SUBSCRIPTION_NOTIFICATION_TYPE]: '订阅通知',
      system: '系统通知',
      gift: '礼物通知',
      [ORDER_NOTIFICATION_TYPE]: '订单通知',
    };
    return labels[type] || '消息';
  };

  // 获取通知标题
  const getNotificationTitle = (notification) => {
    switch (notification.type) {
      case 'like':
        return `${notification.sender?.username || '有人'} 点赞了你的内容`;
      case 'comment':
        return `${notification.sender?.username || '有人'} 评论了你的内容`;
      case 'follow':
        return `${notification.sender?.username || '有人'} 关注了你`;
      case 'impression':
        return `${notification.sender?.username || '有人'} 对你发表了印象`;
      case POST_REJECTED_NOTIFICATION_TYPE:
        return '发帖审查未通过';
      case POST_IMAGE_REJECTED_NOTIFICATION_TYPE:
        return '图片未通过复审';
      case POST_REPORT_LIMITED_NOTIFICATION_TYPE:
        return '帖子已设为仅自己可见';
      case COMMENT_REJECTED_NOTIFICATION_TYPE:
        return '评论审查未通过';
      case LOTTERY_WIN_NOTIFICATION_TYPE:
        return '你中奖啦';
      case SUBSCRIPTION_NOTIFICATION_TYPE:
        return '您已获得订阅权益';
      case 'system':
        return '系统通知';
      case 'gift':
        return '礼物进度更新';
      case ORDER_NOTIFICATION_TYPE:
        return '订单进度更新';
      default:
        return '新消息';
    }
  };

  // 获取通知预览
  const getNotificationPreview = (notification) => {
    if (notification.type === 'impression') {
      return '查看新的印象评价';
    }
    if (notification.type === 'gift') {
      return notification.content || '查看礼物最新进度';
    }
    if (notification.type === ORDER_NOTIFICATION_TYPE) {
      return notification.content || '查看订单最新进度';
    }
    if (notification.type === 'system') {
      return notification.content || '系统消息';
    }
    if (notification.type === POST_REJECTED_NOTIFICATION_TYPE) {
      return notification.content || POST_REJECTED_NOTICE_TEXT;
    }
    if (notification.type === POST_IMAGE_REJECTED_NOTIFICATION_TYPE) {
      return notification.content || POST_IMAGE_REJECTED_NOTICE_TEXT;
    }
    if (notification.type === POST_REPORT_LIMITED_NOTIFICATION_TYPE) {
      return notification.content || POST_REPORT_LIMITED_NOTICE_TEXT;
    }
    if (notification.type === COMMENT_REJECTED_NOTIFICATION_TYPE) {
      return notification.content || COMMENT_REJECTED_NOTICE_TEXT;
    }
    if (notification.type === LOTTERY_WIN_NOTIFICATION_TYPE) {
      return notification.content || '你在 BOH 抽奖中中奖啦，请等待管理员联系。';
    }
    if (notification.type === SUBSCRIPTION_NOTIFICATION_TYPE) {
      return notification.content || '您已获得新的订阅权益，快去查看吧。';
    }
    if (notification.comment?.content) {
      return (
        notification.comment.content.substring(0, 50) +
        (notification.comment.content.length > 50 ? '...' : '')
      );
    }
    if (notification.post) {
      return getForumPostExcerpt(notification.post, 50);
    }
    return '查看详情';
  };

  // 列表第二行：只放真实内容（评论正文/帖子摘要/系统内容），没有就渲染单行
  const getNotificationSummary = (notification) => {
    const socialTypes = ['like', 'comment', 'follow', 'impression'];
    const isSocial = socialTypes.includes(notification.type);
    if (isSocial) {
      if (notification.comment?.content) {
        const c = notification.comment.content.trim();
        return c.substring(0, 50) + (c.length > 50 ? '...' : '');
      }
      if (notification.post) {
        const excerpt = getForumPostExcerpt(notification.post, 50);
        return excerpt || null;
      }
      return null;
    }
    // 系统/礼物/审查/中奖类：内容本身就是正文，缺省不渲染 filler
    return String(notification.content || '').trim() || null;
  };

  // 获取通知完整内容
  const getNotificationContent = (notification) => {
    if (notification.type === 'impression') {
      return '有伙伴为您撰写了新的社区印象，快去个人中心查看吧！';
    }
    if (notification.type === 'gift') {
      return notification.content || '您的礼物进度有更新，请前往礼物中心查看。';
    }
    if (notification.type === ORDER_NOTIFICATION_TYPE) {
      return notification.content || '您的订单进度有更新，请前往购物袋查看。';
    }
    if (notification.type === 'system') {
      return notification.content || '系统消息';
    }
    if (notification.type === POST_REJECTED_NOTIFICATION_TYPE) {
      return notification.content || POST_REJECTED_NOTICE_TEXT;
    }
    if (notification.type === POST_IMAGE_REJECTED_NOTIFICATION_TYPE) {
      return notification.content || POST_IMAGE_REJECTED_NOTICE_TEXT;
    }
    if (notification.type === POST_REPORT_LIMITED_NOTIFICATION_TYPE) {
      return notification.content || POST_REPORT_LIMITED_NOTICE_TEXT;
    }
    if (notification.type === COMMENT_REJECTED_NOTIFICATION_TYPE) {
      return notification.content || COMMENT_REJECTED_NOTICE_TEXT;
    }
    if (notification.type === LOTTERY_WIN_NOTIFICATION_TYPE) {
      return notification.content || '你在 BOH 抽奖中中奖啦，请等待管理员联系。';
    }
    if (notification.type === SUBSCRIPTION_NOTIFICATION_TYPE) {
      return notification.content || '您已获得新的订阅权益，快去查看吧。';
    }
    if (notification.comment?.content) {
      return notification.comment.content;
    }
    if (notification.type === 'like' && notification.post) {
      const title = getForumPostTitle(notification.post);
      return title && title !== '无标题' ? `点赞了你的帖子《${title}》` : '点赞了你的帖子';
    }
    return '您收到了一条新通知';
  };

  const getNotificationSourceLabel = (notification) => {
    if (notification?.type === 'comment') return '原帖内容：';
    return '原文内容：';
  };

  const getNotificationSourceText = (notification) => {
    if (notification?.post) {
      return getForumPostBody(notification.post) || getForumPostTitle(notification.post);
    }
    return String(notification?.comment?.content || '').trim();
  };

  // 格式化日期
  const formatDate = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    const now = new Date();
    const diff = now - date;

    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes}分钟前`;
    if (hours < 24) return `${hours}小时前`;
    if (days < 7) return `${days}天前`;

    return date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  };

  const enrichMessage = (m) => ({
    ...m,
    _title: getNotificationTitle(m),
    _summary: getNotificationSummary(m),
    _preview: getNotificationPreview(m),
    _typeLabel: getTypeLabel(m.type),
    _formattedDate: formatDate(m.created_at),
  });

  // 按类型统计未读数（筛选下拉徽标）
  const typeUnreadCounts = computed(() => {
    const counts = {};
    for (const m of messages.value) {
      if (m.status === 'unread' && m.type) {
        counts[m.type] = (counts[m.type] || 0) + 1;
      }
    }
    return counts;
  });

  // 头像 fallback：按用户名 hash 从固定色板取色，替代千篇一律的蓝底
  const AVATAR_TONES = [
    { bg: 'rgba(0, 113, 227, 0.14)', fg: '#0059b3' },
    { bg: 'rgba(52, 199, 89, 0.16)', fg: '#1a7a38' },
    { bg: 'rgba(255, 159, 10, 0.18)', fg: '#8a5300' },
    { bg: 'rgba(191, 90, 242, 0.16)', fg: '#7a2ea0' },
    { bg: 'rgba(255, 69, 58, 0.13)', fg: '#b3261e' },
    { bg: 'rgba(100, 210, 255, 0.2)', fg: '#0a6a8a' },
  ];
  const avatarTone = (username) => {
    const name = String(username || '').trim();
    if (!name) return { background: AVATAR_TONES[0].bg, color: AVATAR_TONES[0].fg };
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    }
    const tone = AVATAR_TONES[hash % AVATAR_TONES.length];
    return { background: tone.bg, color: tone.fg };
  };

  const loadMoreNotificationLabel = computed(() => {
    if (loadingMoreNotifications.value) return '加载中...';
    return hasMoreNotifications.value ? '加载更多通知' : '没有更多通知';
  });

  // 供宿主（UserSpaceMain 的智能建议岛）调用：一键全部已读走组件内完整闭环
  // （markAllNotificationsAsRead RPC + 本地列表翻转 + triggerUnreadRefresh）
  // 宿主必须传 { silent: true }：成功反馈归灵动岛，页面内不再重复弹 toast。

  return {
    aggregateRowText,
    archiveMessage,
    archiveMessageFromDetail,
    archiveSelectedMessages,
    archivedHasMore,
    archivedLoading,
    archivedLoadingMore,
    avatarTone,
    canRetryModerationNotification,
    canViewOriginalPost,
    cancelLongPress,
    cancelReply,
    closeDetailWithDraftGuard,
    containerProps,
    currentTab,
    dataLoadedOnce,
    detailMoreOpen,
    displayListEntries,
    emptyStateDescription,
    emptyStateTitle,
    enterSelectMode,
    exitSelectMode,
    expandedAggregateIds,
    filterDropdownOpen,
    filterSummaryText,
    filteredMessages,
    formatDate,
    getNotificationContent,
    getNotificationSourceLabel,
    getNotificationSourceText,
    getNotificationTitle,
    getNotificationTypeLabel,
    handleVirtualScroll,
    hasMoreNotifications,
    hasNextMessage,
    hasPrevMessage,
    isAllFilteredSelected,
    isFromUserSpace,
    isLoggedIn,
    isReplySubmitting,
    isRetryingSelectedNotification,
    isSelectMode,
    loadMoreArchivedNotifications,
    loadMoreNotificationLabel,
    loadMoreNotifications,
    loadNotifications,
    loading,
    loadingMoreNotifications,
    markAllAsRead,
    markAsRead,
    markSelectedMessagesAsRead,
    navigateDetail,
    notificationsLoadError,
    onItemClick,
    onItemContextMenu,
    onItemPointerDown,
    onRowGestureCancel,
    onRowGestureDown,
    onRowGestureMove,
    onRowGestureUp,
    isDetailClosing,
    openReplyInput,
    replyContent,
    retryRejectedPostFromNotification,
    selectAllFiltered,
    selectedMessage,
    selectedMessageCount,
    selectedMessageIds,
    selectedSourceTitle,
    serverUnreadCount,
    setNotificationTab,
    shouldUseVirtualScroll,
    showDetail,
    showLoginModal,
    showOverlay,
    showReplyInput,
    showUnreadOnly,
    submitReply,
    swipeArchive,
    swipeMarkRead,
    teleportDisabled,
    toggleAggregate,
    toggleMessageSelection,
    trapDetailFocus,
    typeFilterTabs,
    typeUnreadCounts,
    unarchiveMessage,
    unarchiveMessageFromDetail,
    unarchiveSelectedMessages,
    unreadTotalCount,
    viewOriginalPost,
    virtualMessages,
    wrapperProps,
    loadMoreSentinelRef,
    archivedLoadMoreSentinelRef,
    detailPanelRef,
    detailTitleRef,
    replyTextareaRef,
    detailMoreDropdownRef,
    aggregateActorNames,
    searchQuery,
    isSearchActive,
    clearSearch,
    emptyStateActionText,
    handleEmptyStateAction,
  };
}
