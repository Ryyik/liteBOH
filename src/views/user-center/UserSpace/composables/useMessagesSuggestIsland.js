/**
 * useMessagesSuggestIsland — 消息中心「智能建议岛」的完整逻辑（P3 从 UserSpaceMain 抽出）。
 *
 * 进入「消息 tab · 收件箱」且有较多未读时，导航岛自动弹「一键全部已读」卡片。
 * 逻辑（含 2 条 watch、sessionStorage 去重、任务岛让位、keepAlive 路由闸口）**逐字照搬**，
 * 仅在边界面把 `isLoggedIn / unreadCount / userInfo / currentTab / messagesSection / route` 改为入参。
 *
 * ⚠️ 弹岛是**时序 UI 行为**（依赖真实未读≥4 + 导航岛 surface），无头验不了"真弹岛"；
 *    装配正确性靠 build + 真会话冒烟（消息 tab 不报错）。真行为需真机有未读时确认。
 */
import { computed, ref, watch } from 'vue';
import NotificationSuggestIsland from '@/components/UnifiedNavbar/NotificationSuggestIsland.vue';
import { showIsland, islandTaskView } from '@/composables/useIsland.js';
import { buildUnreadDigest, UNREAD_DIGEST_MIN } from '@/utils/notification-digest.js';
import {
  getUserNotifications,
  filterSelfActionNotifications,
} from '@/utils/api/notifications-api.js';
import { ensureNotificationStore } from '@/stores/notification-loader';

export function useMessagesSuggestIsland({
  isLoggedIn,
  unreadCount,
  userInfo,
  currentTab,
  messagesSection,
  route,
}) {
  // ===== 消息中心智能建议岛：进入「消息 tab · 收件箱」且有未读时，导航岛自动弹「一键全部已读」 =====
  // actions 数组即「智能操作预测」插槽：本期只放 mark-all-read，后续动作往数组追加即可，卡片与调度不动。
  const SUGGEST_DISMISS_KEY = 'boh_notif_suggest_dismissed';
  const messagesHostRef = ref(null);
  let suggestIslandHandle = null;
  let suggestCloseTimer = null;

  const closeSuggestIsland = () => {
    if (suggestCloseTimer) {
      clearTimeout(suggestCloseTimer);
      suggestCloseTimer = null;
    }
    if (suggestIslandHandle) {
      suggestIslandHandle.close();
      suggestIslandHandle = null;
    }
  };

  let suggestActionRunning = false;
  const handleSuggestAction = async (actionId) => {
    if (actionId !== 'mark-all-read' || !suggestIslandHandle) return;
    suggestActionRunning = true;
    suggestIslandHandle.update({ busy: true });
    try {
      // 走 Messages 组件内完整闭环：RPC + 本地列表翻转 + triggerUnreadRefresh
      // silent 让成功反馈只由本岛的 done 态呈现，页面内不再弹同义 toast（避免同一结果两处提示）
      await messagesHostRef.value?.markAllAsRead?.({ silent: true });
    } finally {
      suggestActionRunning = false;
      if (!suggestIslandHandle) return;
      if (unreadCount.value === 0) {
        // 成功态：卡片变「已全部标记为已读」，短暂停留后收起
        suggestIslandHandle.update({ busy: false, done: true });
        suggestCloseTimer = setTimeout(closeSuggestIsland, 1400);
      } else {
        // 未清零（请求失败等）：还原可点，等待重试或倒计时自动收
        suggestIslandHandle.update({ busy: false });
      }
    }
  };

  const presentSuggestIsland = async () => {
    closeSuggestIsland();
    // 2026-10-15 拍板：未读 ≤3 条不弹岛（少量未读用户扫一眼列表即可），≥4 条才弹
    if (!isLoggedIn.value || unreadCount.value < UNREAD_DIGEST_MIN) return;
    // 同批次（未读数未增长）已被用户 × 掉过则不再打扰；未读有新增重新解锁
    const dismissedAtCount = Number(sessionStorage.getItem(SUGGEST_DISMISS_KEY) || 0);
    if (unreadCount.value <= dismissedAtCount) return;
    // 任务岛（发帖/上传进度）在展示时让位，不抢导航 surface
    if (islandTaskView.value) return;
    // 聚合文案是增强不是依赖：拉取失败/明细不足 4 条时 digest 留空，退回默认「N 条未读消息」
    let digest = '';
    const userId = String(userInfo.value.id || '').trim();
    if (userId) {
      try {
        const { data } = await getUserNotifications(userId, { limit: 30 });
        digest =
          buildUnreadDigest(filterSelfActionNotifications(data || []), {
            totalCount: unreadCount.value,
          }) || '';
      } catch {
        digest = '';
      }
    }
    // 拉取期间状态可能已变：登出 / 未读跌破阈值 / **用户已切离收件箱**（async 化引入的
    // 时序窗口——同步版不存在此问题）——三道都过才出卡，否则拉取结果直接丢弃。
    if (!isLoggedIn.value || unreadCount.value < UNREAD_DIGEST_MIN) return;
    if (!isMessagesInboxActive.value) return;
    suggestIslandHandle = showIsland.custom(NotificationSuggestIsland, {
      unreadCount: unreadCount.value,
      digest,
      busy: false,
      done: false,
      actions: [{ id: 'mark-all-read', label: '全部已读' }],
      lingerMs: 12000,
      onAction: handleSuggestAction,
      onDismiss: () => {
        // × 掉或超时：记住当前未读批次，同批次本会话不再弹
        sessionStorage.setItem(SUGGEST_DISMISS_KEY, String(unreadCount.value));
        closeSuggestIsland();
      },
    });
  };

  // 用户「来看消息」= 消息 tab 且停在收件箱分区；切走 tab / 切到 AI 分区即收
  // ⚠️ 2026-11-04 keepAlive：本页被缓存后，导航离开时 currentTab 不再变（route.query 的
  // tab 参数会变成目标页的、已被上面的闸门挡掉）⇒ 只看内存态的话，「一键全部已读」建议岛
  // 会继续挂在**别的页面**的导航槽位上（它渲染在全局导航区，不在本页 DOM 里）。
  // 因此判据补一条「当前路由就是本页」——离开即 false，返回再按未读数重新弹。
  const isMessagesInboxActive = computed(
    () =>
      currentTab.value === 'messages' &&
      messagesSection.value === 'inbox' &&
      route.name === 'UserSpace',
  );
  // 直达 ?tab=messages 时 notificationStoreRef 是 setup 期的 null 快照（mount 逻辑只在不为 messages
  // 的 tab 刷未读数），unreadCount computed 会恒 0 —— 建议岛不弹、底部导航徽标也丢。先确保 store 就位。
  void ensureNotificationStore();
  watch(
    isMessagesInboxActive,
    (active) => {
      if (active) void presentSuggestIsland();
      else closeSuggestIsland();
    },
    { immediate: true },
  );

  // 未读数变化跟随刷新卡片文案；清零即收（覆盖列表内手动点已读的路径）。
  // 计数是异步到达的（直达 ?tab=messages 时 watch 首值可能仍是 0）：岛未展示且收件箱激活时补弹。
  // CTA 执行期间清零不立即收——把节奏让给 handleSuggestAction 展示成功态。
  watch(unreadCount, (count) => {
    if (suggestIslandHandle) {
      if (count <= 0) {
        if (!suggestActionRunning) closeSuggestIsland();
        return;
      }
      suggestIslandHandle.update({ unreadCount: count });
      return;
    }
    if (isMessagesInboxActive.value && count >= UNREAD_DIGEST_MIN) void presentSuggestIsland();
  });

  return { messagesHostRef, closeSuggestIsland };
}
