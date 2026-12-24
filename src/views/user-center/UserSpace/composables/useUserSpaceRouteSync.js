/**
 * useUserSpaceRouteSync — route.query → 页面状态 的同步 watcher 收口（P3-1）。
 *
 * 从 UserSpaceMain 逐字搬出 6 条「URL 变化 → 宿主状态 / controller 调用」的 watch：
 *   · `route.query.tab`      → 切 tab 编排（flush: 'sync'，keepAlive 闸门）
 *   · `route.query.assistant`→ 打开 / 关闭 AI 岛
 *   · `route.query.view`     → resolveSectionFromRoute + 设置页深链（?setting=theme）
 *   · `route.query.panel`    → resolveSectionFromRoute（资产内层视图 / 账户安全屏）
 *   · `route.query.group`    → resolveSectionFromRoute（设置二级组页）
 *   · `route.query.setting`  → openSettingsPanelFromRoute（?setting=theme 深链）
 *
 * 本文件只做编排，不复制 controller 逻辑：切页、层级读写、样式就绪门、取数预热
 * 全部由宿主经依赖注入传进来。
 *
 * ⚠️ 注册顺序是既有行为的一部分（tab 是 flush:'sync'；assistant 是 immediate，
 *    创建时同步执行；其余按 view → panel → group → setting 的原有顺序注册），不要重排。
 * ⚠️ `watch(isAiOverlayOpen, ...)` 不在本文件：它的 source 是 AI 岛开关而不是 route.query
 *    （只是副作用里清理 `?assistant=`），留在宿主原位。
 */

import { watch } from 'vue';

/**
 * @param {object} deps
 * @param {import('vue-router').RouteLocationNormalized} deps.route
 * @param {import('vue').Ref<string>} deps.currentTab
 * @param {import('vue').Ref<string|null>} deps.leavingTab
 * @param {import('vue').Ref<boolean>} deps.isAiOverlayOpen
 * @param {(rawTab: string) => string} deps.resolveRequestedUserSpaceTab
 * @param {(tabId: string) => string} deps.resolveAccessibleTab
 * @param {() => void} deps.resolveSectionFromRoute
 * @param {() => Promise<void>} deps.openSettingsPanelFromRoute
 * @param {(nextTab: string) => void} deps.updateTabTransitionDirection
 * @param {(nextTab: string) => void} deps.ensureTabMounted
 * @param {(tabId: string) => void} deps.saveTabScrollPosition
 * @param {(tabId: string) => Promise<void>} deps.restoreTabScrollPosition
 * @param {() => void} deps.clearLeavingTimer
 * @param {(previousTab: string) => void} deps.startLeaveClear
 * @param {(tabId: string) => void} deps.scheduleForumPreload
 * @param {() => Promise<void>} deps.activateForumTab
 * @param {() => void} deps.gateProfileContentUntilStylesReady
 * @param {() => void} deps.runProfileCriticalFetches
 * @param {() => Promise<void>} deps.preloadSettingsSubPanels
 * @param {() => void} deps.openGlobalAi
 * @param {() => void} deps.closeGlobalAi
 */
export function useUserSpaceRouteSync({
  route,
  currentTab,
  leavingTab,
  isAiOverlayOpen,
  resolveRequestedUserSpaceTab,
  resolveAccessibleTab,
  resolveSectionFromRoute,
  openSettingsPanelFromRoute,
  updateTabTransitionDirection,
  ensureTabMounted,
  saveTabScrollPosition,
  restoreTabScrollPosition,
  clearLeavingTimer,
  startLeaveClear,
  scheduleForumPreload,
  activateForumTab,
  gateProfileContentUntilStylesReady,
  runProfileCriticalFetches,
  preloadSettingsSubPanels,
  openGlobalAi,
  closeGlobalAi,
}) {
  watch(
    () => route.query.tab,
    (newTab) => {
      /* keepAlive 闸门（2026-11-04）：本页被缓存后，离开期间 `route.query` 是**目标页**的
         （`/user-space/note` 没有 tab 参数）⇒ 不设闸的话，缓存实例会在后台把 currentTab
         悄悄切回 community，返回「我」时再播一次 community→posts 的切换动画与滚动复位，
         用户看到内容平白滑一下 = 仍像「重挂」。判据是「当前路由是不是本页」。
         ⚠️ 返回那一次不会漏：route.name 在导航确认时就已是 UserSpace，watch 跑在新路由上。 */
      if (route.name !== 'UserSpace') return;
      const nextTab = resolveAccessibleTab(resolveRequestedUserSpaceTab(newTab));
      if (currentTab.value === nextTab) return;
      updateTabTransitionDirection(nextTab);
      ensureTabMounted(nextTab);
      const previousTab = currentTab.value;
      saveTabScrollPosition(previousTab);
      clearLeavingTimer();
      leavingTab.value = previousTab;
      currentTab.value = nextTab;
      void restoreTabScrollPosition(nextTab);
      // S1a：与 switchTab 共用同一份离场清理（时长 + 清方向）；
      // 路由路径以前是 170ms 且不清方向，会让下一轮转场方向判断用错。
      startLeaveClear(previousTab);
      resolveSectionFromRoute();
      if (nextTab === 'community') {
        scheduleForumPreload(currentTab.value);
        void activateForumTab();
      }
      if (nextTab === 'posts') {
        // 切回 posts 也走就绪门：样式已就绪时它是零成本空转（函数首行即 return）
        gateProfileContentUntilStylesReady();
        runProfileCriticalFetches();
      }
      if (nextTab === 'settings') {
        void preloadSettingsSubPanels();
        void openSettingsPanelFromRoute();
      }
    },
    { flush: 'sync' },
  );

  watch(
    () => route.query.assistant,
    (mode) => {
      if (mode === 'quick') {
        openGlobalAi();
      } else if (isAiOverlayOpen.value) {
        closeGlobalAi();
      }
    },
    { immediate: true },
  );

  watch(
    () => route.query.view,
    () => {
      // 同 tab 闸门：缓存实例不再采信「别的路由」的 query（见 route.query.tab 那条注释）
      if (route.name !== 'UserSpace') return;
      resolveSectionFromRoute();
      void openSettingsPanelFromRoute();
    },
  );

  // 资产段内层面板：view 不变的纯 panel 变化（前进/后退、同页改 URL）也要同步到组件；
  // view 同时变化的情形已由上面一条 watch 覆盖（resolveSectionFromRoute 内含面板同步）。
  // ⚠️ 2026-11-26：`panel` 现在也承载「账户与隐私开哪一屏」——
  //    resolveSectionFromRoute 内部调 syncSettingsLayersFromRoute 一并同步，
  //    所以这条不需要为设置页再写一份。
  watch(
    () => route.query.panel,
    () => {
      if (route.name !== 'UserSpace') return;
      resolveSectionFromRoute();
    },
  );

  /* 二级组页（`?group=`）：**只在这一层变化时同步** —— view 不变，
     resolveSectionFromRoute 的 view watch 抓不到（前进/后退、深链、手改 URL 都要靠这条）。
     ⚠️ resolveSectionFromRoute 里有「URL 的 tab 与当前 tab 不一致就不采信」的闸门，
        正好挡住「切 tab 途中 URL 还没落地」的那一帧，这里直接复用。 */
  watch(
    () => route.query.group,
    () => {
      if (route.name !== 'UserSpace') return;
      resolveSectionFromRoute();
    },
  );

  watch(
    () => route.query.setting,
    () => {
      if (route.name !== 'UserSpace') return;
      void openSettingsPanelFromRoute();
    },
  );
}
