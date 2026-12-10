/**
 * useUserSpaceTabTransition — tab 切换的转场方向 / 离场闩 / 滚动记忆（2026-12-10 S1a）。
 *
 * 从 UserSpaceMain 逐字搬出「转场 + 滚动」引擎：
 *   · tabTransitionDirection / leavingTab / tabNoReplay（含 window 会话闩）；
 *   · 每个 tab 的滚动位置与 restore 双 rAF + token；
 *   · 340ms 离场清理定时器 —— 点击路径（switchTab）与路由路径（route.query.tab watch）
 *     共用这一份，是蓝图风险 #2「两套时长/两套清方向」的单一真源。
 *
 * 不搬的部分：switchTab 的业务编排（分区复位 / 预热 / 取数）与 URL 层级推导仍在宿主；
 * 「谁在什么时机调 startLeaveClear」也由宿主决定（点击路径在设置 currentTab 之后，
 * 路由路径在下次 tick 前 —— 顺序差异是既有行为，这里不合并）。
 */
import { nextTick, reactive, ref } from 'vue';

const TAB_LEAVE_CLEAR_DELAY_MS = 340;

export function useUserSpaceTabTransition({
  currentTab,
  navItems,
  validTabs,
  communitySection,
  isForumFeedSection,
  refreshCommunityScroll,
}) {
  const tabTransitionDirection = ref('');
  const leavingTab = ref(null);
  const tabNoReplay = ref(false);

  const tabPageRefs = new Map();
  const tabScrollPositions = reactive(Object.fromEntries(validTabs.map((tab) => [tab, 0])));
  let latestTabScrollRestoreToken = 0;
  let clearLeavingTabTimer = null;

  const armTabNoReplay = () => {
    tabNoReplay.value = true;
  };

  if (typeof window !== 'undefined') {
    if (window.__bohUserSpaceTabReplayed === true) armTabNoReplay();
    window.__bohUserSpaceTabReplayed = true;
    /* 会话内第一次进 user-space 且是应用内导航（history.state.back 有值）→ 跳过入场；
       只有冷加载保留真正的页面进场。必须 setup 同步执行，晚一 tick 类名就和首帧错开。 */
    if (window.history?.state?.back) armTabNoReplay();
  }

  const getTabOrderIndex = (tabId) => {
    const index = navItems.findIndex((item) => item.id === tabId);
    if (index >= 0) return index;
    return validTabs.indexOf(tabId);
  };

  const updateTabTransitionDirection = (nextTab, previousTab = currentTab.value) => {
    const nextIndex = getTabOrderIndex(nextTab);
    const previousIndex = getTabOrderIndex(previousTab);
    if (nextIndex < 0 || previousIndex < 0 || nextIndex === previousIndex) return;
    tabTransitionDirection.value = nextIndex > previousIndex ? 'forward' : 'back';
  };

  const setTabPageRef = (tabId, el) => {
    if (!tabId) return;
    if (el) {
      tabPageRefs.set(tabId, el);
    } else {
      tabPageRefs.delete(tabId);
    }
  };

  const getTabPageEl = (tabId) => tabPageRefs.get(tabId) || null;

  const saveTabScrollPosition = (tabId = currentTab.value) => {
    const safeTab = String(tabId || '');
    const tabEl = getTabPageEl(safeTab);
    if (!tabEl) return;
    tabScrollPositions[safeTab] = Math.max(0, Number(tabEl.scrollTop || 0));
  };

  const restoreTabScrollPosition = async (tabId = currentTab.value) => {
    const safeTab = String(tabId || '');
    const restoreToken = ++latestTabScrollRestoreToken;
    await nextTick();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (restoreToken !== latestTabScrollRestoreToken) return;
        const tabEl = getTabPageEl(safeTab);
        if (!tabEl) return;
        tabEl.scrollTop = Math.max(0, Number(tabScrollPositions[safeTab] || 0));
        if (safeTab === 'community' && isForumFeedSection(communitySection.value)) {
          refreshCommunityScroll();
        }
      });
    });
  };

  /** 清掉未触发的离场清理（下一步切页前必调） */
  const clearLeavingTimer = () => {
    if (clearLeavingTabTimer) {
      clearTimeout(clearLeavingTabTimer);
      clearLeavingTabTimer = null;
    }
  };

  /** 落定 340ms 后摘 leavingTab 并清方向（两条切页路径共用同一份时长与清理语义） */
  const startLeaveClear = (previousTab) => {
    clearLeavingTimer();
    clearLeavingTabTimer = setTimeout(() => {
      if (leavingTab.value === previousTab) {
        leavingTab.value = null;
      }
      tabTransitionDirection.value = '';
      clearLeavingTabTimer = null;
    }, TAB_LEAVE_CLEAR_DELAY_MS);
  };

  return {
    tabTransitionDirection,
    leavingTab,
    tabNoReplay,
    tabPageRefs,
    tabScrollPositions,
    armTabNoReplay,
    updateTabTransitionDirection,
    setTabPageRef,
    getTabPageEl,
    saveTabScrollPosition,
    restoreTabScrollPosition,
    clearLeavingTimer,
    startLeaveClear,
  };
}
