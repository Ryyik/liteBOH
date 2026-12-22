import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { useUserSpaceTabTransition } from '../../src/views/user-center/UserSpace/composables/useUserSpaceTabTransition.js';
import {
  hasBottomNavEntered,
  hasUserSpaceTabReplayed,
  markBottomNavEntered,
  markUserSpaceTabReplayed,
  resetUserSpaceSessionFlags,
} from '../../src/utils/user-space-session-flags.js';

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
  // 会话标记由模块级变量承载，每个用例前重置，等价于旧版每个用例都是全新 window 桩
  resetUserSpaceSessionFlags();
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

  it('竖屏（window 滚动）：保存/恢复走 window.scrollY，不再读恒为 0 的 tabEl.scrollTop', async () => {
    const raf = vi.fn((cb) => cb());
    vi.stubGlobal('requestAnimationFrame', raf);
    const win = {
      history: { state: null },
      scrollY: 0,
      scrollTo: vi.fn((x, y) => {
        win.scrollY = y;
      }),
      getComputedStyle: () => ({ overflowY: 'visible', position: 'relative' }),
    };
    vi.stubGlobal('window', win);
    const { engine } = make();
    const el = {
      ownerDocument: { defaultView: win },
      scrollTop: 0,
      scrollHeight: 3000,
      clientHeight: 844,
      scrollTo: vi.fn(),
    };
    engine.setTabPageRef('posts', el);
    win.scrollY = 1200;
    engine.saveTabScrollPosition('posts');
    expect(engine.tabScrollPositions.posts).toBe(1200);
    win.scrollY = 0;
    await engine.restoreTabScrollPosition('posts');
    await nextTick();
    expect(win.scrollTo).toHaveBeenCalledWith(0, 1200);
    expect(win.scrollY).toBe(1200);
    engine.setTabPageRef('posts', null);
  });

  it('再点当前 tab：scrollTabToTop 按滚动宿主回到顶部（尊重 reduced-motion）', () => {
    const win = {
      history: { state: null },
      scrollY: 600,
      scrollTo: vi.fn(),
      getComputedStyle: () => ({ overflowY: 'visible' }),
      matchMedia: () => ({ matches: true }),
    };
    vi.stubGlobal('window', win);
    const { engine } = make();
    const el = { ownerDocument: { defaultView: win }, scrollTop: 0, scrollTo: vi.fn() };
    engine.setTabPageRef('posts', el);
    engine.scrollTabToTop('posts');
    expect(win.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('打断续播：快速连点时旧离场页降为 ghost、新离场页从当前计算值续播（不回跳）', async () => {
    const raf = vi.fn((cb) => cb());
    vi.stubGlobal('requestAnimationFrame', raf);
    const makeEl = (style) => ({
      style: {},
      __style: { display: 'block', ...style },
      animate: vi.fn(() => ({ cancel: vi.fn() })),
      getAnimations: () => [],
      scrollTop: 0,
      scrollHeight: 1000,
      clientHeight: 800,
      ownerDocument: null,
    });
    const win = {
      history: { state: null },
      scrollY: 0,
      scrollTo: vi.fn(),
      matchMedia: () => ({ matches: false }),
      getComputedStyle: (el) => el.__style || { display: 'block' },
    };
    vi.stubGlobal('window', win);

    const { currentTab, engine } = make();
    engine.setTabPageRef(
      'community',
      makeEl({ transform: 'none', opacity: '0.85', filter: 'none' }),
    );
    engine.setTabPageRef(
      'posts',
      makeEl({ transform: 'translateX(14px)', opacity: '0.6', filter: 'none' }),
    );

    // 第一切：无进行中的转场 → 纯 CSS（不产生 WAAPI 调用、无 ghost）
    engine.updateTabTransitionDirection('posts', 'community');
    engine.leavingTab.value = 'community';
    currentTab.value = 'posts';
    engine.startLeaveClear('community');
    await nextTick();
    await nextTick();
    expect(engine.ghostLeavingTabs.value).toEqual([]);
    expect(engine.getTabPageEl('community').animate).not.toHaveBeenCalled();

    // 第二切（80ms 后打断）：posts 进场中、community 离场中 → 捕获当前计算值并续播
    engine.updateTabTransitionDirection('assets', 'posts');
    engine.leavingTab.value = 'posts';
    currentTab.value = 'assets';
    engine.startLeaveClear('posts');
    await nextTick();
    await nextTick();

    // 旧离场页降为 ghost，仍在 is-leaving 里继续淡出（不瞬间消失）
    expect(engine.ghostLeavingTabs.value).toEqual(['community']);
    expect(engine.isTabLeaving('community')).toBe(true);
    expect(engine.isTabVisible('community')).toBe(true);
    expect(engine.isTabLeaving('posts')).toBe(true);

    const postsAnim = engine.getTabPageEl('posts').animate;
    const ghostAnim = engine.getTabPageEl('community').animate;
    expect(postsAnim).toHaveBeenCalledTimes(1);
    expect(ghostAnim).toHaveBeenCalledTimes(1);
    // 起点是打断瞬间的计算值（不是 keyframe from 的 opacity:1/transform:none）
    const postsFrames = postsAnim.mock.calls[0][0];
    expect(postsFrames[0].opacity).toBe('0.6');
    expect(postsFrames[0].transform).toBe('translateX(14px)');
    expect(postsFrames[1].opacity).toBe('0');
    const ghostFrames = ghostAnim.mock.calls[0][0];
    expect(ghostFrames[0].opacity).toBe('0.85');
    // 内联 animation:none 压住 CSS keyframes，避免从 from 重播
    expect(engine.getTabPageEl('posts').style.animation).toBe('none');
    engine.disposeTransitions();
  });

  it('会话闩：第二次进入直接挂 tab-no-replay；冷加载（无 back）不挂', () => {
    const first = make();
    expect(first.engine.tabNoReplay.value).toBe(false);
    const second = make();
    expect(second.engine.tabNoReplay.value).toBe(true);
  });

  it('会话标记 helper：读写持久并可由 resetUserSpaceSessionFlags 重置', () => {
    expect(hasUserSpaceTabReplayed()).toBe(false);
    expect(hasBottomNavEntered()).toBe(false);
    markUserSpaceTabReplayed();
    markBottomNavEntered();
    expect(hasUserSpaceTabReplayed()).toBe(true);
    expect(hasBottomNavEntered()).toBe(true);
    resetUserSpaceSessionFlags();
    expect(hasUserSpaceTabReplayed()).toBe(false);
    expect(hasBottomNavEntered()).toBe(false);
  });
});
