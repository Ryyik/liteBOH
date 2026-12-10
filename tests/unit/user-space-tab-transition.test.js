import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { useUserSpaceTabTransition } from '../../src/views/user-center/UserSpace/composables/useUserSpaceTabTransition.js';

const make = (overrides = {}) => {
  const currentTab = ref('community');
  const engine = useUserSpaceTabTransition({
    currentTab,
    navItems: [{ id: 'community' }, { id: 'posts' }, { id: 'assets' }],
    validTabs: ['community', 'posts', 'assets'],
    communitySection: ref('latest'),
    isForumFeedSection: () => false,
    refreshCommunityScroll: () => {},
    ...overrides,
  });
  return { currentTab, engine };
};

beforeEach(() => {
  // vitest 环境是 node：window 只在本测试里以最小桩存在（history.state.back 控制会话闩）
  vi.stubGlobal('window', { history: { state: null } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useUserSpaceTabTransition（S1a）', () => {
  it('转场方向按 navItems 顺序判 forward / back；同一 tab 不写', () => {
    const { engine } = make();
    engine.updateTabTransitionDirection('posts', 'community');
    expect(engine.tabTransitionDirection.value).toBe('forward');
    engine.updateTabTransitionDirection('community', 'posts');
    expect(engine.tabTransitionDirection.value).toBe('back');
    engine.tabTransitionDirection.value = '';
    engine.updateTabTransitionDirection('posts', 'posts');
    expect(engine.tabTransitionDirection.value).toBe('');
  });

  it('340ms 离场清理同时摘 leavingTab 与方向；提前 clear 则不触发', () => {
    vi.useFakeTimers();
    const { engine } = make();
    engine.leavingTab.value = 'community';
    engine.tabTransitionDirection.value = 'forward';
    engine.startLeaveClear('community');
    vi.advanceTimersByTime(339);
    expect(engine.leavingTab.value).toBe('community');
    vi.advanceTimersByTime(1);
    expect(engine.leavingTab.value).toBeNull();
    expect(engine.tabTransitionDirection.value).toBe('');

    engine.leavingTab.value = 'posts';
    engine.startLeaveClear('posts');
    engine.clearLeavingTimer();
    vi.advanceTimersByTime(500);
    expect(engine.leavingTab.value).toBe('posts');
  });

  it('startLeaveClear 只清「仍是上一页」的 leaving（中途又切走不误伤）', () => {
    vi.useFakeTimers();
    const { engine } = make();
    engine.leavingTab.value = 'posts';
    engine.startLeaveClear('community');
    vi.advanceTimersByTime(340);
    expect(engine.leavingTab.value).toBe('posts');
    expect(engine.tabTransitionDirection.value).toBe('');
  });

  it('保存 / 还原滚动位置（双 rAF 落定后写 scrollTop）', async () => {
    const raf = vi.fn((cb) => cb());
    vi.stubGlobal('requestAnimationFrame', raf);
    const { engine } = make();
    const el = { scrollTop: 120 };
    engine.setTabPageRef('posts', el);
    engine.saveTabScrollPosition('posts');
    el.scrollTop = 0;
    await engine.restoreTabScrollPosition('posts');
    await nextTick();
    expect(el.scrollTop).toBe(120);
    engine.setTabPageRef('posts', null);
    vi.unstubAllGlobals();
  });

  it('会话闩：第二次进入直接挂 tab-no-replay；冷加载（无 back）不挂', () => {
    const first = make();
    expect(first.engine.tabNoReplay.value).toBe(false);
    const second = make();
    expect(second.engine.tabNoReplay.value).toBe(true);
  });
});
