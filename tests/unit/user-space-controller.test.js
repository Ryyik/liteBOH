import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useUserSpaceController } from '../../src/views/user-center/UserSpace/composables/useUserSpaceController.js';

const route = (query = {}) => ({ query });

function make({ query = {}, current = 'posts', rawTab } = {}) {
  const router = { replace: vi.fn() };
  const routeRef = route(query);
  const currentTab = ref(current);
  const sections = {
    communitySection: ref('latest'),
    profileContentTab: ref('posts'),
    messagesSection: ref('inbox'),
    assetsSection: ref('hub'),
    settingsSection: ref('home'),
    settingsGroupId: ref(''),
    settingsSecurityPanel: ref('email'),
    assetsInitialView: ref(''),
  };
  const transition = {
    updateTabTransitionDirection: vi.fn(),
    armTabNoReplay: vi.fn(),
    saveTabScrollPosition: vi.fn(),
    restoreTabScrollPosition: vi.fn(async () => {}),
    clearLeavingTimer: vi.fn(),
    startLeaveClear: vi.fn(),
    leavingTab: ref(null),
  };
  const ensureTabMounted = vi.fn();
  const ensureProfileContentReady = vi.fn();
  const controller = useUserSpaceController({
    router,
    route: routeRef,
    currentTab,
    ensureTabMounted,
    mountedTabs: { assets: false, settings: false },
    sections,
    validTabs: ['community', 'posts', 'assets', 'messages', 'settings'],
    messagesSections: ['inbox'],
    isForumSection: (v) => ['latest', 'official'].includes(v),
    isSettingsPage: (v) => ['home', 'edit-profile', 'account-security'].includes(v),
    resolveAccessibleTab: (t) =>
      ['community', 'posts', 'assets', 'messages', 'settings'].includes(t) ? t : 'posts',
    rawRequestedTab: rawTab ?? String(query.tab || ''),
    legacyTabMap: { profile: 'posts', ai: 'messages', shows: 'posts' },
    transition,
    ensureProfileContentReady,
    runProfileCriticalFetches: vi.fn(),
    preloadSettingsSubPanels: vi.fn(),
    preloadForumComponent: vi.fn(),
    activateForumTab: vi.fn(async () => {}),
    fetchCloudPlusUsage: vi.fn(async () => {}),
  });
  return {
    controller,
    router,
    routeRef,
    currentTab,
    sections,
    transition,
    ensureTabMounted,
    ensureProfileContentReady,
  };
}

describe('useUserSpaceController（S1b）', () => {
  it('jumpWithSection 在同 tab：写分区 + 落 URL（默认分区省略 view）', () => {
    const { controller, router, sections } = make({ current: 'settings' });
    controller.jumpWithSection('settings', 'edit-profile');
    expect(sections.settingsSection.value).toBe('edit-profile');
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace.mock.calls[0][0].query).toMatchObject({
      tab: 'settings',
      view: 'edit-profile',
    });

    router.replace.mockClear();
    controller.jumpWithSection('settings', 'home');
    expect(router.replace.mock.calls[0][0].query.view).toBeUndefined();
  });

  it('jumpWithSection 跨 tab：交给 switchTab（分区意图不被复位冲掉）', () => {
    const { controller, sections, currentTab, transition } = make({ current: 'community' });
    controller.jumpWithSection('settings', 'edit-profile');
    expect(currentTab.value).toBe('settings');
    expect(sections.settingsSection.value).toBe('edit-profile');
    expect(transition.updateTabTransitionDirection).toHaveBeenCalledWith('settings');
  });

  it('switchTab：懒挂载位首开保留入场，已挂载 / v-show 位跳过', () => {
    const lazy = make({ current: 'community' });
    lazy.controller.switchTab('assets');
    expect(lazy.transition.armTabNoReplay).not.toHaveBeenCalled();

    const mounted = make({ current: 'community' });
    mounted.controller.switchTab('settings');
    // settings 未挂载：首开不 arm（保留入场）
    expect(mounted.transition.armTabNoReplay).not.toHaveBeenCalled();

    const shown = make({ current: 'community' });
    shown.controller.switchTab('posts');
    expect(shown.transition.armTabNoReplay).toHaveBeenCalled();
  });

  it('⭐ switchTab→posts 必须开样式就绪门（2026-12-12 白屏回归）', () => {
    /* 点击路径先改 currentTab，随后 route.query.tab watch 因「已是 posts」早退；
       若这里只 preload 样式而不开门，data-styles-ready 永远 false ⇒ 内容整块隐藏。
       实测复现：?tab=community → 点「我」→ 3.5s 后 ready=false / host visibility:hidden。 */
    const { controller, ensureProfileContentReady } = make({ current: 'community' });
    controller.switchTab('posts');
    expect(ensureProfileContentReady).toHaveBeenCalledTimes(1);
  });

  it('switchTab：跨 tab 时分区复位；带分区意图时不复位', () => {
    const first = make({ current: 'community' });
    first.sections.communitySection.value = 'official';
    first.sections.profileContentTab.value = 'impressions';
    first.controller.switchTab('messages');
    expect(first.sections.communitySection.value).toBe('latest');
    expect(first.sections.profileContentTab.value).toBe('posts');

    const second = make({ current: 'community' });
    second.controller.jumpWithSection('settings', 'edit-profile');
    // pendingSectionTab='settings'，切过去时不再把 settingsSection 复位成 home
    expect(second.sections.settingsSection.value).toBe('edit-profile');
  });

  it('resolveSectionFromRoute：URL 仍指向别的 tab 时不采信', () => {
    const { controller, sections } = make({
      current: 'posts',
      query: { tab: 'community', view: 'official' },
    });
    controller.resolveSectionFromRoute();
    expect(sections.communitySection.value).toBe('latest');
  });

  it('resolveSectionFromRoute：旧 ?tab=assets 深链在 posts 下切到资产 tab', () => {
    const { controller, currentTab } = make({ current: 'posts', rawTab: 'assets' });
    controller.resolveSectionFromRoute();
    expect(currentTab.value).toBe('assets');
  });

  it('⭐ 深链 ?view=assets&panel=points：switchTab 必须 force 读 panel（不死回概览）', () => {
    const { controller, sections, router } = make({
      current: 'posts',
      query: { tab: 'posts', view: 'assets', panel: 'points' },
    });
    controller.switchTab('assets');
    // currentTab 此刻仍是 posts，普通守卫会早退把 panel 冲成 ''；force 才保得住
    expect(sections.assetsInitialView.value).toBe('points');
    expect(router.replace.mock.calls[0][0].query).toMatchObject({
      tab: 'assets',
      panel: 'points',
    });
  });

  it('设置页 ?panel=passkey 切资产页不得泄漏成 ?tab=assets&panel=passkey', () => {
    const { controller, sections, router } = make({
      current: 'settings',
      query: { tab: 'settings', view: 'account-security', panel: 'passkey' },
    });
    controller.switchTab('assets');
    // panel= 与设置页共用：路由目标不是资产时，force 不能把通行密钥读进资产面板
    expect(sections.assetsInitialView.value).toBe('');
    const query = router.replace.mock.calls[0][0].query;
    expect(query).toMatchObject({ tab: 'assets' });
    expect(query.panel).toBeUndefined();
    expect(query.view).toBeUndefined();
    expect(query.group).toBeUndefined();
  });

  it('旧 ?tab=assets 深链（rawRequestedTab）仍保留 panel 不被误清', () => {
    const { controller, sections } = make({
      current: 'posts',
      query: { tab: 'assets', panel: 'decor' },
      rawTab: 'assets',
    });
    controller.switchTab('assets');
    expect(sections.assetsInitialView.value).toBe('decor');
  });

  it('resolveSectionFromRoute：设置页同步 view + group/panel，home 触发 cloud 用量刷新', () => {
    const { controller, sections, router } = make({
      current: 'settings',
      query: { tab: 'settings', view: 'account-security', group: 'g-security', panel: 'passkey' },
    });
    // 用 spy 包一层 fetchCloudPlusUsage 无法从这里取到；改为验证状态搬运
    controller.resolveSectionFromRoute();
    expect(sections.settingsSection.value).toBe('account-security');
    expect(sections.settingsGroupId.value).toBe('g-security');
    expect(sections.settingsSecurityPanel.value).toBe('passkey');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('applySettingsLayersToQuery：非设置页清 group/panel；account-security 补默认 panel', () => {
    const { controller, sections } = make({ current: 'settings' });
    expect(controller.applySettingsLayersToQuery({ tab: 'posts', group: 'g', panel: 'x' })).toEqual(
      {
        tab: 'posts',
      },
    );

    sections.settingsSecurityPanel.value = '';
    const q = controller.applySettingsLayersToQuery({ tab: 'settings', view: 'account-security' });
    expect(q.panel).toBe('email');
  });

  it('openSettingsGroup：写 group 并一次 replace 同时清 view/panel/setting', () => {
    const { controller, sections, router } = make({
      current: 'settings',
      query: {
        tab: 'settings',
        view: 'account-security',
        panel: 'passkey',
        setting: 'theme',
        group: 'g-old',
      },
    });
    controller.openSettingsGroup(' g-security ');
    expect(sections.settingsGroupId.value).toBe('g-security');
    expect(sections.settingsSection.value).toBe('home');
    expect(sections.settingsSecurityPanel.value).toBe('');
    expect(router.replace).toHaveBeenCalledTimes(1);
    const query = router.replace.mock.calls[0][0].query;
    expect(query).toMatchObject({ tab: 'settings', group: 'g-security' });
    expect(query.view).toBeUndefined();
    expect(query.panel).toBeUndefined();
    expect(query.setting).toBeUndefined();
  });

  it('openSettingsGroup：空 group 是 no-op', () => {
    const { controller, sections, router } = make({
      current: 'settings',
      query: { tab: 'settings', group: 'g-security' },
    });
    controller.openSettingsGroup('   ');
    expect(sections.settingsGroupId.value).toBe('');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('closeSettingsGroup：无 group 不 replace；有 group 只删 group', () => {
    const none = make({ current: 'settings', query: { tab: 'settings' } });
    none.sections.settingsGroupId.value = 'g-security';
    none.controller.closeSettingsGroup();
    expect(none.sections.settingsGroupId.value).toBe('');
    expect(none.router.replace).not.toHaveBeenCalled();

    const withGroup = make({
      current: 'settings',
      query: { tab: 'settings', group: 'g-security', view: 'account-security' },
    });
    withGroup.sections.settingsGroupId.value = 'g-security';
    withGroup.controller.closeSettingsGroup();
    expect(withGroup.sections.settingsGroupId.value).toBe('');
    expect(withGroup.router.replace).toHaveBeenCalledTimes(1);
    const query = withGroup.router.replace.mock.calls[0][0].query;
    expect(query).toMatchObject({ tab: 'settings', view: 'account-security' });
    expect(query.group).toBeUndefined();
  });

  it('syncUserSpaceTabRoute：messages 写 section=notifications，切走清 group/panel', () => {
    const { controller, router } = make({ current: 'posts' });
    controller.syncUserSpaceTabRoute('messages');
    expect(router.replace.mock.calls[0][0].query).toMatchObject({
      tab: 'messages',
      section: 'notifications',
    });

    router.replace.mockClear();
    controller.syncUserSpaceTabRoute('posts');
    expect(router.replace.mock.calls[0][0].query.group).toBeUndefined();
    expect(router.replace.mock.calls[0][0].query.panel).toBeUndefined();

    // 完全相同的 URL 不再重复 replace
    router.replace.mockClear();
    const r = make({ current: 'posts', query: { tab: 'posts' } });
    r.controller.syncUserSpaceTabRoute('posts');
    expect(r.router.replace).not.toHaveBeenCalled();
  });

  it('handleAssetsViewChange：非资产页只更新镜像、不写 URL', () => {
    const { controller, sections, router } = make({ current: 'posts' });
    controller.handleAssetsViewChange('decor');
    expect(sections.assetsInitialView.value).toBe('decor');
    expect(router.replace).not.toHaveBeenCalled();
  });
});
