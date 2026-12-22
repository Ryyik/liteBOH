/**
 * useUserSpaceController — tab 切换编排 + URL 层级统一（2026-12-10 S1b）。
 *
 * 从 UserSpaceMain 逐字搬出「谁在什么时候切 tab、URL 三层怎么读怎么写」：
 *   · 切页编排：switchTab / jumpWithSection / handleCommunitySwitchTab；
 *   · URL 写回：setSectionRoute / syncUserSpaceTabRoute / withSectionQuery；
 *   · URL 读回：resolveSectionFromRoute + 资产 `?panel=` / 设置 `?group=&panel=` 的 apply/sync。
 *
 * 转场/滚动引擎在 useUserSpaceTabTransition（S1a）——这里只注入它的方法，不重复实现。
 * 业务动作仍由宿主注入（预热 / 取数 / 论坛激活 / 主题页深链），本文件不 import 数据层。
 *
 * ⚠️ 蓝图风险 #4/#8：`panel` 被资产与设置共用，切 tab 时两边互清；6 条 route watch
 *    与 onMounted 都调 resolveSectionFromRoute —— 这里保持「URL 与当前 tab 不一致就不采信」
 *    的闸门（jumpWithSection 后 replace 尚未落地的那一帧全靠它）。
 * ⚠️ 两条切页路径的时序差异是既有行为：switchTab 在设 currentTab 之前跑预热/取数，
 *    路由 watch 在之后跑；不要把两边顺序「顺手统一」。
 */
import { normalizeAccountSecurityPanel } from '@/config/account-security-panels.js';

/**
 * @param {object} deps
 * @param {import('vue-router').Router} deps.router
 * @param {import('vue-router').RouteLocationNormalized} deps.route
 * @param {import('vue').Ref} deps.currentTab
 * @param {(tabId: string) => void} deps.ensureTabMounted
 * @param {Record<string, boolean>} deps.mountedTabs
 * @param {object} deps.sections  communitySection / profileContentTab / messagesSection /
 *   assetsSection / settingsSection / settingsGroupId / settingsSecurityPanel / assetsInitialView
 * @param {string[]} deps.validTabs
 * @param {string[]} deps.messagesSections
 * @param {(view: string) => boolean} deps.isForumSection
 * @param {(view: string) => boolean} deps.isSettingsPage
 * @param {(tabId: string) => string} deps.resolveAccessibleTab
 * @param {string} deps.rawRequestedTab  setup 时的 route.query.tab 快照（旧 ?tab=assets 兼容）
 * @param {Record<string,string>} deps.legacyTabMap  旧 tab 映射（真源在宿主，别在此复制第二份）
 * @param {object} deps.transition  useUserSpaceTabTransition 的返回值
 * @param {(...args:any[])=>any} deps.ensureProfileContentReady  「我」页样式就绪门
 *   （preload 三件 profile 样式 + 就绪/超时后放行 data-styles-ready；幂等）
 * @param {(...args:any[])=>any} deps.runProfileCriticalFetches
 * @param {(...args:any[])=>any} deps.preloadSettingsSubPanels
 * @param {(...args:any[])=>any} deps.preloadForumComponent
 * @param {(...args:any[])=>any} deps.activateForumTab
 * @param {(...args:any[])=>any} deps.fetchCloudPlusUsage
 */
export function useUserSpaceController({
  router,
  route,
  currentTab,
  ensureTabMounted,
  mountedTabs,
  sections,
  validTabs,
  messagesSections,
  isForumSection,
  isSettingsPage,
  resolveAccessibleTab,
  rawRequestedTab,
  legacyTabMap,
  transition,
  ensureProfileContentReady,
  runProfileCriticalFetches,
  preloadSettingsSubPanels,
  preloadForumComponent,
  activateForumTab,
  fetchCloudPlusUsage,
}) {
  const {
    communitySection,
    profileContentTab,
    messagesSection,
    assetsSection,
    settingsSection,
    settingsGroupId,
    settingsSecurityPanel,
    assetsInitialView,
  } = sections;

  const SECTION_DEFAULTS = {
    community: 'latest',
    messages: 'inbox',
    settings: 'home',
  };
  let pendingSectionTab = null;
  // openAssetsHub 显式跳转的意图闩锁（null = 无意图）：URL 写入是异步的，落段 watch
  // 若立刻回读 URL 会被「尚未落地」的旧值覆盖（服务行直达被冲回概览的成因）。
  let pendingAssetsView = null;
  const setPendingAssetsView = (view) => {
    pendingAssetsView = view;
  };

  /** tab → 分区内存单源：URL 的 view 一律由这里推导，别再各写一套。 */
  const SECTION_REFS = {
    community: communitySection,
    messages: messagesSection,
    settings: settingsSection,
  };

  /** 内存视图 → query.panel（默认档 home 省略；非资产页一律清除） */
  const applyAssetsViewToQuery = (nextQuery) => {
    const isAssets = nextQuery.tab === 'assets';
    const panel = isAssets ? String(assetsInitialView.value || '').trim() : '';
    if (panel && panel !== 'home') nextQuery.panel = panel;
    else delete nextQuery.panel;
    return nextQuery;
  };

  /** URL ?panel= → 内存视图镜像（仅在资产页生效；无值即归默认）。
   *  `force` 供 switchTab 使用：切 tab 时 currentTab 尚未更新（仍是旧页），
   *  普通守卫会把深链 `?tab=posts&view=assets&panel=points` 的 panel 丢掉。
   *  ⚠️ force 只对「路由本来就指向资产」成立：设置页的 `?panel=passkey` 与资产共用
   *  同一个 query 键，无脑 force 读会把通行密钥带进资产页（并写回 URL）。 */
  const syncAssetsViewFromRoute = ({ force = false } = {}) => {
    if (currentTab.value !== 'assets' && !force) return;
    if (force) {
      const routeView = String(route.query.view || '').trim();
      const routeTab = String(route.query.tab || '').trim();
      const routeTargetsAssets =
        routeView === 'assets' || routeTab === 'assets' || rawRequestedTab === 'assets';
      if (!routeTargetsAssets) {
        // 目标不是资产深链：清掉上一段旅程遗留的 panel（如设置/通行密钥）
        assetsInitialView.value = '';
        return;
      }
    }
    assetsInitialView.value = String(route.query.panel || '').trim();
  };

  /** 内层视图切换 → 写 URL（组件 view-change 的唯一响应点；非资产页 / 同值不写）。 */
  const handleAssetsViewChange = (view) => {
    const next = String(view || '').trim();
    assetsInitialView.value = next === 'home' ? '' : next;
    if (currentTab.value !== 'assets') return;
    const nextQuery = applyAssetsViewToQuery({ ...route.query, tab: 'assets' });
    if (String(nextQuery.panel || '') === String(route.query.panel || '')) return;
    router.replace({ query: nextQuery });
  };

  /** 内存层级 → query（`group` / `panel`；非设置页一律清除，不留悬挂参数） */
  const applySettingsLayersToQuery = (nextQuery) => {
    const isSettings = nextQuery.tab === 'settings';
    if (!isSettings) {
      delete nextQuery.group;
      /* `panel` 与资产共用（蓝图风险 #4）：资产页的 panel 是有效参数，不能顺手删，
         否则 switchTab('assets') 刚写入的深链面板会在同一个 replace 里被抹掉。 */
      if (nextQuery.tab !== 'assets') delete nextQuery.panel;
      return nextQuery;
    }
    const group = String(settingsGroupId.value || '').trim();
    if (group) nextQuery.group = group;
    else delete nextQuery.group;

    const panel =
      nextQuery.view === 'account-security'
        ? normalizeAccountSecurityPanel(settingsSecurityPanel.value) || 'email'
        : '';
    if (panel) nextQuery.panel = panel;
    else delete nextQuery.panel;
    return nextQuery;
  };

  /** URL → 内存层级（仅在设置页生效）。值域归一交给 config/account-security-panels.js。 */
  const syncSettingsLayersFromRoute = () => {
    if (currentTab.value !== 'settings') {
      settingsGroupId.value = '';
      return;
    }
    settingsGroupId.value = String(route.query.group || '').trim();
    if (settingsSection.value === 'account-security') {
      settingsSecurityPanel.value =
        normalizeAccountSecurityPanel(route.query.panel) ||
        normalizeAccountSecurityPanel(settingsSecurityPanel.value) ||
        'email';
    }
  };

  /** 进 / 出二级组页的唯一写入口（面板 emit → 这里落 URL，再流回 props） */
  const openSettingsGroup = (groupId) => {
    const next = String(groupId || '').trim();
    if (!next) return;
    settingsGroupId.value = next;
    settingsSection.value = 'home';
    settingsSecurityPanel.value = '';
    const nextQuery = applySettingsLayersToQuery({ ...route.query, tab: 'settings' });
    delete nextQuery.view;
    delete nextQuery.panel;
    delete nextQuery.setting;
    const hasStaleLayers = ['view', 'panel', 'setting'].some(
      (key) => route.query[key] !== undefined && route.query[key] !== '',
    );
    if (String(nextQuery.group || '') === String(route.query.group || '') && !hasStaleLayers)
      return;
    router.replace({ query: nextQuery });
  };

  const closeSettingsGroup = () => {
    settingsGroupId.value = '';
    const nextQuery = { ...route.query };
    if (!nextQuery.group) return;
    delete nextQuery.group;
    router.replace({ query: nextQuery });
  };

  /** 把某 tab 的当前分区按统一口径写进 query：等于默认值则删 view，否则写 view */
  const withSectionQuery = (baseQuery, tabId) => {
    const nextQuery = { ...baseQuery };
    const section = SECTION_REFS[tabId]?.value || '';
    if (!section || section === SECTION_DEFAULTS[tabId]) delete nextQuery.view;
    else nextQuery.view = section;
    return nextQuery;
  };

  const setSectionRoute = (tabId, section) => {
    const nextQuery = { ...route.query, tab: tabId };
    if (!section || section === SECTION_DEFAULTS[tabId]) {
      delete nextQuery.view;
      delete nextQuery.setting;
    } else {
      nextQuery.view = section;
    }
    /* 2026-11-26：换一级分区 = 离开当前二级层，旧 group/panel 必须一起清 */
    const leavingNested = String(nextQuery.view || '') !== String(route.query.view || '');
    if (leavingNested) delete nextQuery.group;
    router.replace({ query: applySettingsLayersToQuery(applyAssetsViewToQuery(nextQuery)) });
  };

  const jumpWithSection = (tabId, section) => {
    // posts 没有分区了（2026-10-26）：传进来的 section 直接忽略，只负责切 tab
    if (tabId === 'community') communitySection.value = section;
    else if (tabId === 'messages') messagesSection.value = section;
    else if (tabId === 'settings') settingsSection.value = section;
    pendingSectionTab = tabId;
    if (currentTab.value !== tabId) {
      switchTab(tabId);
    } else {
      setSectionRoute(tabId, section);
    }
  };

  const handleCommunitySwitchTab = (tabId) => {
    // shows 段已并入内容页签重构（空间/Cloud+），节目中心落点回「我的 · 空间」
    if (tabId === 'shows') {
      jumpWithSection('posts', 'home');
      return;
    }
    switchTab(tabId);
  };

  const syncUserSpaceTabRoute = (tabId) => {
    // 分区必须随 tab 一起落到 URL：jumpWithSection('settings','edit-profile') 这类
    // 「切 tab + 带分区」的跳转，若 URL 只写 tab，随后 watch(currentTab) 的
    // resolveSectionFromRoute() 会按「无 view」把分区回落成默认值（编辑资料跳转踩过）。
    const nextQuery = withSectionQuery({ ...route.query, tab: tabId }, tabId);
    if (tabId !== 'messages') {
      delete nextQuery.section;
      delete nextQuery.to;
    } else {
      delete nextQuery.to;
      nextQuery.section = 'notifications';
    }
    // 资产段内层面板：仅在「posts + view=assets」保留，其余一并清除
    applyAssetsViewToQuery(nextQuery);

    /* 设置层级（2026-11-26）：`group` / `panel` 只在 tab=settings 下保留；
       本函数是「切 tab 后重写 URL」的收口，所以清理必须挂在这里 ——
       否则从「设置/通行密钥」切到「内容」，URL 会留着 `?group=&panel=passkey`。 */
    applySettingsLayersToQuery(nextQuery);

    const currentRouteTab = String(route.query.tab || '');
    const currentSection = String(route.query.section || '');
    const nextSection = String(nextQuery.section || '');
    const currentView = String(route.query.view || '');
    const nextView = String(nextQuery.view || '');
    const currentPanel = String(route.query.panel || '');
    const nextPanel = String(nextQuery.panel || '');
    const currentGroup = String(route.query.group || '');
    const nextGroup = String(nextQuery.group || '');
    if (
      currentRouteTab === tabId &&
      currentSection === nextSection &&
      currentView === nextView &&
      currentPanel === nextPanel &&
      currentGroup === nextGroup
    )
      return;

    router.replace({ path: '/user-space', query: nextQuery });
  };

  const switchTab = (tabId) => {
    const nextTab = resolveAccessibleTab(tabId);
    if (nextTab !== tabId) return;

    // 已在目标 tab：资产页还要处理「同一页再点某个内层入口」（如「积分明细」）——
    // 只应用面板意图，不走切页动画。
    if (currentTab.value === tabId) {
      if (tabId === 'assets' && pendingAssetsView !== null) {
        assetsSection.value = 'hub';
        assetsInitialView.value = pendingAssetsView;
        pendingAssetsView = null;
      }
      return;
    }

    transition.updateTabTransitionDirection(tabId);

    /* 判据：目标 tab 已经挂载过 ⇒ 这次只是「显示」，不是「挂载」——跳过入场。 */
    const isLazyMountTab = tabId === 'assets' || tabId === 'settings';
    if (!isLazyMountTab || mountedTabs[tabId]) transition.armTabNoReplay();

    // ⚠️ 资产内层面板必须在 ensureTabMounted **之前**归位
    if (tabId === 'assets') {
      if (pendingAssetsView !== null) {
        assetsInitialView.value = pendingAssetsView;
        pendingAssetsView = null;
      } else {
        // ⚠️ 必须 force：此刻 currentTab 还是旧 tab，守卫否则直接早退，
        //    深链 ?tab=posts&view=assets&panel=points 的 panel 会丢成概览。
        syncAssetsViewFromRoute({ force: true });
      }
    }

    ensureTabMounted(tabId);
    const previousTab = currentTab.value;
    transition.saveTabScrollPosition(previousTab);
    if (pendingSectionTab !== tabId) {
      communitySection.value = SECTION_DEFAULTS.community;
      // 内容面板的 tab 也是纯内存态：切走再回来回「作品」
      profileContentTab.value = 'posts';
      messagesSection.value = SECTION_DEFAULTS.messages;
      // 资产的内层档位（hub / sponsor）是纯内存态，回默认值即可
      assetsSection.value = 'hub';
      settingsSection.value = SECTION_DEFAULTS.settings;
      /* 2026-11-26：设置的两层钻取也回默认 */
      settingsGroupId.value = '';
      settingsSecurityPanel.value = 'email';
    }
    pendingSectionTab = null;
    if (tabId === 'posts') {
      /* ⚠️ 必须走就绪门（而不是只 preload 样式）：本路径先把 currentTab 设成 posts、
         再写 URL，随后的 route.query.tab watch 会因「已经是 posts」早退 ——
         只有路由路径会调门 ⇒ 点底栏进「我」时 data-styles-ready 永远停在 false，
         内容区 visibility:hidden（2026-12-12 复现：从内容/消息进「我」白屏，刷新才好）。 */
      ensureProfileContentReady();
      runProfileCriticalFetches();
    }
    if (tabId === 'settings') {
      // 进入设置即开始预热内部档位面板
      void preloadSettingsSubPanels();
    }
    transition.clearLeavingTimer();
    transition.leavingTab.value = previousTab;
    currentTab.value = tabId;
    syncUserSpaceTabRoute(tabId);
    void transition.restoreTabScrollPosition(tabId);
    transition.startLeaveClear(previousTab);
    if (tabId === 'community') {
      void preloadForumComponent();
      void activateForumTab();
    }
  };

  const resolveSectionFromRoute = () => {
    // URL 还停在旧 tab 时按「无 view」重算会把刚设好的分区冲成默认值 —— 不采信。
    const routeTab = legacyTabMap[route.query.tab] || String(route.query.tab || '');
    if (routeTab && validTabs.includes(routeTab) && routeTab !== currentTab.value) return;
    const requestedView = String(route.query.view || '').trim();
    if (currentTab.value === 'community') {
      if (isForumSection(requestedView)) communitySection.value = requestedView;
    } else if (currentTab.value === 'posts') {
      /* 2026-10-26：空间页不再有分段，旧链接全部按「新落点」兜住 */
      if (requestedView === 'assets' || (!requestedView && rawRequestedTab === 'assets')) {
        switchTab('assets');
        return;
      }
      if (requestedView === 'impressions') profileContentTab.value = 'impressions';
    } else if (currentTab.value === 'assets') {
      // ?panel= → 资产内层面板（覆盖「同 tab URL 变化」：前进/后退、深链直达）
      syncAssetsViewFromRoute();
    } else if (currentTab.value === 'messages') {
      if (messagesSections.includes(requestedView)) messagesSection.value = requestedView;
    } else if (currentTab.value === 'settings') {
      if (isSettingsPage(requestedView)) {
        settingsSection.value = requestedView;
      } else {
        settingsSection.value = 'home';
      }
      if (settingsSection.value === 'home') {
        void fetchCloudPlusUsage();
      }
      /* `?view=account-security` 只是深链，具体开哪一屏由 `?panel=` 给 */
      syncSettingsLayersFromRoute();
    }
  };

  return {
    switchTab,
    jumpWithSection,
    setSectionRoute,
    syncUserSpaceTabRoute,
    resolveSectionFromRoute,
    handleCommunitySwitchTab,
    handleAssetsViewChange,
    applySettingsLayersToQuery,
    openSettingsGroup,
    closeSettingsGroup,
    setPendingAssetsView,
  };
}
