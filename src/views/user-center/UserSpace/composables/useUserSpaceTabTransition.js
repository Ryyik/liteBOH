/**
 * useUserSpaceTabTransition — tab 切换的转场方向 / 离场闩 / 滚动记忆（2026-12-10 S1a）。
 *
 * 从 UserSpaceMain 逐字搬出「转场 + 滚动」引擎：
 *   · tabTransitionDirection / leavingTab / ghostLeavingTabs / tabNoReplay（含会话闩）；
 *   · 每个 tab 的滚动位置与 restore（window / 元素双宿主，含离场 fixed 层的对齐）；
 *   · 340ms 离场清理定时器 —— 点击路径（switchTab）与路由路径（route.query.tab watch）
 *     共用这一份，是蓝图风险 #2「两套时长/两套清方向」的单一真源；
 *   · 转场打断续播（2026-12-22）：正常单次切换仍完全由 CSS keyframes 播放（视觉形式不变）；
 *     快速连点打断时，在改 DOM 前抓取仍在播页面的当前计算值，下一 tick 用 WAAPI 从当前
 *     状态续到原 keyframe 终态（同位移/缩放/模糊/时长/曲线），旧离场页降为 ghost 层继续淡出，
 *     不再「关键帧从 from 重播」造成回跳或移动端亮度跳变。
 *
 * 不搬的部分：switchTab 的业务编排（分区复位 / 预热 / 取数）与 URL 层级推导仍在宿主；
 * 「谁在什么时机调 startLeaveClear」也由宿主决定（点击路径在设置 currentTab 之后，
 * 路由路径在下次 tick 前 —— 顺序差异是既有行为，这里不合并）。
 */
import { nextTick, reactive, ref, watch } from 'vue';
import {
  hasUserSpaceTabReplayed,
  markUserSpaceTabReplayed,
} from '@/utils/user-space-session-flags.js';

const TAB_LEAVE_CLEAR_DELAY_MS = 340;

/* 打断续播参数：必须与 shell-community.css 的 keyframes 终态 / 时长 / 曲线逐项一致。
   正常首切不走这里（纯 CSS）；只有打断路径补间到这些终态，视觉形式与单次切换一致。 */
const LEAVE_MS_DESKTOP = 180;
const LEAVE_MS_MOBILE = 260;
const ENTER_MS_DESKTOP = 300;
const EASE_DESKTOP = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EASE_MOBILE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const MOBILE_BREAKPOINT = '(max-width: 768px)';

/**
 * 解析「这个 tab 的滚动发生在谁身上」。
 *   · 横屏/桌面（>768px）：.tab-page 自己是 height:100% + overflow-y:auto 的滚动容器；
 *   · 竖屏（≤768px）：.tab-page 改 relative + overflow:visible，滚动在 window 上。
 * ⚠️ 2026-12-22：旧实现只读写 tabEl.scrollTop ⇒ 竖屏恒为 0，切走再切回必丢位置；
 *    而且离场页 absolute 脱流 + 新页未挂载时文档高度塌到一屏，window scrollY 被钳回 0
 *    （实测 1200 → 0）。两点都从这里收口成单一判据。
 */
const resolveTabScrollTarget = (tabEl) => {
  if (!tabEl) return null;
  const win = tabEl.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (!win || typeof win.getComputedStyle !== 'function') {
    // 单测 node 环境（window 只是最小桩）：沿用元素自身读数
    return { kind: 'element', tabEl, win };
  }
  let overflowY = '';
  try {
    overflowY = String(win.getComputedStyle(tabEl)?.overflowY || '');
  } catch {
    return { kind: 'element', tabEl, win };
  }
  if (/(auto|scroll|overlay)/.test(overflowY)) {
    return { kind: 'element', tabEl, win };
  }
  return { kind: 'window', tabEl, win };
};

const readTabScroll = (tabEl) => {
  const target = resolveTabScrollTarget(tabEl);
  if (!target) return 0;
  if (target.kind === 'window') {
    const raw = target.win.scrollY ?? target.win.document?.documentElement?.scrollTop ?? 0;
    return Math.max(0, Number(raw || 0));
  }
  return Math.max(0, Number(tabEl.scrollTop || 0));
};

const writeTabScroll = (tabEl, position) => {
  const target = resolveTabScrollTarget(tabEl);
  if (!target) return;
  const top = Math.max(0, Number(position || 0));
  if (target.kind === 'window') {
    if (typeof target.win.scrollTo === 'function') target.win.scrollTo(0, top);
    else target.win.scrollY = top;
    return;
  }
  tabEl.scrollTop = top;
};

const isMobileViewport = (win) => {
  try {
    if (typeof win.matchMedia === 'function') {
      return win.matchMedia(MOBILE_BREAKPOINT).matches;
    }
  } catch {
    /* ignore */
  }
  return Number(win.innerWidth || 0) <= 768;
};

const normalizeSnapshotFilter = (value) => {
  const raw = String(value || 'none').trim();
  return raw === 'none' || raw === '' ? 'blur(0px)' : raw;
};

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
  /** 更早的离场层（连点打断时让上一张离场页继续淡完，避免突然消失造成亮度跳变） */
  const ghostLeavingTabs = ref([]);
  const tabNoReplay = ref(false);

  const tabPageRefs = new Map();
  const tabScrollPositions = reactive(Object.fromEntries(validTabs.map((tab) => [tab, 0])));
  let latestTabScrollRestoreToken = 0;
  let clearLeavingTabTimer = null;
  const ghostClearTimers = new Map();
  /** tabId → { el, animation, role } —— WAAPI 打断续播记录（正常单切不产生） */
  const waapiRecords = new Map();
  let pendingInterruptionSnapshots = null;
  let pendingArchivedLeaving = [];

  const isTabLeaving = (tabId) =>
    leavingTab.value === tabId || ghostLeavingTabs.value.includes(tabId);
  const isTabVisible = (tabId) => currentTab.value === tabId || isTabLeaving(tabId);

  const armTabNoReplay = () => {
    tabNoReplay.value = true;
  };

  if (typeof window !== 'undefined') {
    if (hasUserSpaceTabReplayed()) armTabNoReplay();
    markUserSpaceTabReplayed();
    /* 会话内第一次进 user-space 且是应用内导航（history.state.back 有值）→ 跳过入场；
       只有冷加载保留真正的页面进场。必须 setup 同步执行，晚一 tick 类名就和首帧错开。 */
    if (window.history?.state?.back) armTabNoReplay();
  }

  const getTabOrderIndex = (tabId) => {
    const index = navItems.findIndex((item) => item.id === tabId);
    if (index >= 0) return index;
    return validTabs.indexOf(tabId);
  };

  const cleanupWaapiRecord = (tabId) => {
    const record = waapiRecords.get(tabId);
    if (!record) return;
    waapiRecords.delete(tabId);
    try {
      record.animation?.cancel?.();
    } catch {
      /* ignore */
    }
    const el = record.el;
    if (el?.style) {
      el.style.animation = '';
      el.style.zIndex = '';
    }
  };

  const cleanupAllWaapiRecords = () => {
    for (const tabId of [...waapiRecords.keys()]) cleanupWaapiRecord(tabId);
  };

  const hasRunningTabAnimations = () => {
    for (const el of tabPageRefs.values()) {
      if (!el || typeof el.getAnimations !== 'function') continue;
      try {
        if (el.getAnimations().some((anim) => anim.playState === 'running')) return true;
      } catch {
        /* ignore */
      }
    }
    return false;
  };

  const captureVisibleSnapshots = () => {
    const snapshots = new Map();
    if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return snapshots;
    }
    for (const [tabId, el] of tabPageRefs) {
      if (!el) continue;
      let computed;
      try {
        computed = window.getComputedStyle(el);
      } catch {
        continue;
      }
      if (!computed || computed.display === 'none') continue;
      snapshots.set(String(tabId), {
        transform: computed.transform || 'none',
        opacity: computed.opacity || '1',
        filter: computed.filter || 'none',
      });
    }
    return snapshots;
  };

  const updateTabTransitionDirection = (nextTab, previousTab = currentTab.value) => {
    /* 打断判定必须在改方向类/改 currentTab 之前做：此时 DOM 还是旧状态，
       getComputedStyle 拿到的是动画跑到一半的真实 transform/opacity/filter。 */
    const interrupted = Boolean(
      leavingTab.value ||
      ghostLeavingTabs.value.length ||
      tabTransitionDirection.value ||
      hasRunningTabAnimations(),
    );
    if (interrupted) {
      pendingInterruptionSnapshots = captureVisibleSnapshots();
      pendingArchivedLeaving = [leavingTab.value, ...ghostLeavingTabs.value].filter(Boolean);
    } else {
      pendingInterruptionSnapshots = null;
      pendingArchivedLeaving = [];
    }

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
    tabScrollPositions[safeTab] = readTabScroll(tabEl);
  };

  const restoreTabScrollPosition = async (tabId = currentTab.value) => {
    const safeTab = String(tabId || '');
    const restoreToken = ++latestTabScrollRestoreToken;
    await nextTick();
    if (restoreToken !== latestTabScrollRestoreToken) return;
    const tabEl = getTabPageEl(safeTab);
    if (!tabEl) return;
    const targetPosition = Math.max(0, Number(tabScrollPositions[safeTab] || 0));
    // 先同步落一次（同一帧内，浏览器绘制前）—— 旧实现等双 rAF 才写，
    // 竖屏从深滚动切回时会出现「先停在错位、再跳一下」。
    writeTabScroll(tabEl, targetPosition);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (restoreToken !== latestTabScrollRestoreToken) return;
        const currentEl = getTabPageEl(safeTab);
        if (!currentEl) return;
        // 面板 chunk / 字体尚未撑开高度时第一次 scrollTo 会被浏览器钳住；
        // 双 rAF 后再补一次，位置仍未落定才覆盖（用户已开始滚动则不抢）。
        if (Math.abs(readTabScroll(currentEl) - targetPosition) > 1) {
          writeTabScroll(currentEl, targetPosition);
        }
        if (safeTab === 'community' && isForumFeedSection(communitySection.value)) {
          refreshCommunityScroll();
        }
      });
    });
  };

  /**
   * 竖屏离场页是 `position: fixed; inset: 0; height: 100dvh; overflow: hidden`
   * 的视口盒子（见 shell-community.css ≤768 块）：它不再按文档坐标待在原地，
   * 必须把自身 scrollTop 对齐到用户离开时看到的那一段，否则离场动画会从旧页顶部开始放。
   * 桌面端 `.tab-page` 本来就是自己的滚动容器、离场时不改定位，这段是空转。
   */
  watch(leavingTab, async (tabId) => {
    if (!tabId) return;
    await nextTick();
    const el = getTabPageEl(String(tabId));
    if (!el) return;
    const win = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || typeof win.getComputedStyle !== 'function') return;
    let computed;
    try {
      computed = win.getComputedStyle(el);
    } catch {
      return;
    }
    if (computed.position !== 'fixed') return;
    if (!/(hidden|clip)/.test(String(computed.overflowY || ''))) return;
    el.scrollTop = Math.max(0, Number(tabScrollPositions[String(tabId)] || 0));
  });

  /** 再点一次当前 tab：原生约定回到内容顶部 */
  const scrollTabToTop = (tabId = currentTab.value, { smooth = true } = {}) => {
    const tabEl = getTabPageEl(String(tabId || ''));
    if (!tabEl) return;
    const target = resolveTabScrollTarget(tabEl);
    if (!target) return;
    const reduceMotion = Boolean(
      target.win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
    );
    const behavior = smooth && !reduceMotion ? 'smooth' : 'auto';
    if (target.kind === 'window') {
      if (typeof target.win.scrollTo === 'function') {
        target.win.scrollTo({ top: 0, behavior });
      } else {
        target.win.scrollTo(0, 0);
      }
      return;
    }
    if (typeof tabEl.scrollTo === 'function') {
      tabEl.scrollTo({ top: 0, behavior });
    } else {
      tabEl.scrollTop = 0;
    }
  };

  /**
   * 打断续播：只对「切换前已在播/仍在离场」的页面生效；正常单切（无快照）继续纯 CSS 动画。
   * 终点值必须与 shell-community.css 的 keyframes 一致 —— 见文件头常量注释。
   */
  const applyInterruptionContinuity = (snapshots) => {
    if (!snapshots || typeof window === 'undefined') return;
    const win = window;
    const mobile = isMobileViewport(win);
    const direction = tabTransitionDirection.value === 'back' ? 'back' : 'forward';
    const sign = direction === 'back' ? 1 : -1;

    const layers = [];
    if (leavingTab.value) {
      layers.push({ id: String(leavingTab.value), ghostIndex: -1 });
    }
    const ghosts = ghostLeavingTabs.value;
    ghosts.forEach((id, index) => layers.push({ id: String(id), ghostIndex: index }));

    const activeId = String(currentTab.value || '');
    const targets = new Map();
    for (const tabId of snapshots.keys()) {
      if (tabId === activeId) {
        targets.set(tabId, {
          role: 'active',
          transform: 'translate3d(0, 0, 0) scale(1)',
          opacity: '1',
          filter: 'blur(0px)',
        });
        continue;
      }
      const layer = layers.find((item) => item.id === tabId);
      if (!layer) continue;
      targets.set(tabId, {
        role: 'leaving',
        ghostIndex: layer.ghostIndex,
        transform: `translate3d(${mobile ? sign * 28 : sign * 18}px, 0, 0) scale(0.985)`,
        opacity: '0',
        filter: mobile ? null : 'blur(3px)',
      });
    }

    for (const tabId of [...waapiRecords.keys()]) cleanupWaapiRecord(tabId);

    for (const [tabId, target] of targets) {
      const el = getTabPageEl(tabId);
      const snapshot = snapshots.get(tabId);
      if (!el || !snapshot || typeof el.animate !== 'function') continue;

      const isActive = target.role === 'active';
      if (isActive && mobile) {
        // 竖屏入场无动画（form 不变）→ 重新激活的旧离场页直接归位
        continue;
      }
      const fromFrame = {
        opacity: snapshot.opacity,
        transform: snapshot.transform,
      };
      const toFrame = {
        opacity: target.opacity,
        transform: target.transform,
      };
      if (!mobile) {
        fromFrame.filter = normalizeSnapshotFilter(snapshot.filter);
        toFrame.filter = target.filter || 'blur(0px)';
      }
      const duration = isActive ? ENTER_MS_DESKTOP : mobile ? LEAVE_MS_MOBILE : LEAVE_MS_DESKTOP;
      const easing = mobile ? EASE_MOBILE : EASE_DESKTOP;

      try {
        el.style.animation = 'none';
        if (mobile && target.role === 'leaving' && Number.isInteger(target.ghostIndex)) {
          // 竖屏离场层 fixed 叠放：越早的离场层越靠上（上一张淡出中盖在新离场页之上）
          el.style.zIndex = String(
            target.ghostIndex >= 0 ? 4 + (ghosts.length - target.ghostIndex) : 2,
          );
        }
        const animation = el.animate([fromFrame, toFrame], {
          duration,
          easing,
          fill: 'forwards',
        });
        waapiRecords.set(tabId, { el, animation, role: target.role });
      } catch {
        el.style.animation = '';
        el.style.zIndex = '';
      }
    }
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
    const currentActive = String(currentTab.value || '');

    // ① 把上一轮仍在离场的页面降级为 ghost 层（同步改 reactive，保证本次 v-show 渲染仍保留它）
    const archived = pendingArchivedLeaving;
    pendingArchivedLeaving = [];
    if (archived.length) {
      const nextGhosts = new Set(ghostLeavingTabs.value);
      for (const rawId of archived) {
        const id = String(rawId || '');
        if (!id || id === String(previousTab || '') || id === currentActive) continue;
        nextGhosts.add(id);
        if (!ghostClearTimers.has(id)) {
          const timer = setTimeout(() => {
            ghostClearTimers.delete(id);
            if (!ghostLeavingTabs.value.includes(id)) return;
            ghostLeavingTabs.value = ghostLeavingTabs.value.filter((item) => item !== id);
            void nextTick(() => cleanupWaapiRecord(id));
          }, TAB_LEAVE_CLEAR_DELAY_MS);
          ghostClearTimers.set(id, timer);
        }
      }
      // 本轮重新激活的旧离场页要从 ghost 里摘掉
      if (nextGhosts.has(currentActive)) nextGhosts.delete(currentActive);
      ghostLeavingTabs.value = [...nextGhosts];
    }
    if (ghostClearTimers.has(currentActive)) {
      clearTimeout(ghostClearTimers.get(currentActive));
      ghostClearTimers.delete(currentActive);
    }

    // ② 处理打断续播（仅快照存在时；正常单切 pendingSnapshots=null）
    const snapshots = pendingInterruptionSnapshots;
    pendingInterruptionSnapshots = null;
    if (snapshots && snapshots.size) {
      void nextTick(() => applyInterruptionContinuity(snapshots));
    }

    // ③ 主离场层的 340ms 清理（与原语义一致：只清仍是上一页的 leaving，并清方向）
    clearLeavingTabTimer = setTimeout(() => {
      if (leavingTab.value === previousTab) {
        leavingTab.value = null;
        void nextTick(() => cleanupWaapiRecord(String(previousTab || '')));
      }
      tabTransitionDirection.value = '';
      // 被打断后重新激活的页面（WAAPI 入场）在方向类摘除后再撤内联覆盖
      if (waapiRecords.has(currentActive) && !ghostLeavingTabs.value.includes(currentActive)) {
        void nextTick(() => cleanupWaapiRecord(currentActive));
      }
      clearLeavingTabTimer = null;
    }, TAB_LEAVE_CLEAR_DELAY_MS);
  };

  const disposeTransitions = () => {
    clearLeavingTimer();
    ghostClearTimers.forEach((timer) => clearTimeout(timer));
    ghostClearTimers.clear();
    ghostLeavingTabs.value = [];
    cleanupAllWaapiRecords();
  };

  return {
    tabTransitionDirection,
    leavingTab,
    ghostLeavingTabs,
    tabNoReplay,
    tabPageRefs,
    tabScrollPositions,
    isTabLeaving,
    isTabVisible,
    armTabNoReplay,
    updateTabTransitionDirection,
    setTabPageRef,
    getTabPageEl,
    saveTabScrollPosition,
    restoreTabScrollPosition,
    scrollTabToTop,
    clearLeavingTimer,
    startLeaveClear,
    disposeTransitions,
  };
}
