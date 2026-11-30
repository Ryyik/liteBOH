import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 小猫主题「居中大图」通道的单测。
 *
 * 重点锁三件事（都是产品口径，不是实现细节）：
 *   ① 主题没开 ⇒ 不触发、不赋值 src（顺带就是「不下载」）；
 *   ② 只有 like / success 两种，且 reduce 命中时给静帧、时长更短；
 *   ③ 连点必须重挂（burstKey 递增）并重置定时器，不能叠加多个 setTimeout。
 */

const { themeState, motionState } = vi.hoisted(() => ({
  themeState: { preference: 'home-cat', theme: 'home-cat' },
  motionState: { reduced: false },
}));

vi.mock('@/utils/theme-manager.js', () => ({
  themeManager: {
    getPreference: () => themeState.preference,
    getTheme: () => themeState.theme,
  },
}));

vi.mock('@/utils/motion.js', () => ({
  prefersReducedMotion: () => motionState.reduced,
}));

const {
  triggerCatBurst,
  dismissCatBurst,
  useCatBurst,
  CAT_BURST_DURATION_MS,
  CAT_BURST_STILL_MS,
  CAT_BURST_LEAVE_MS,
  CAT_BURST_TOUCH_SLOP_PX,
} = await import('../../src/composables/useHomeCatBurst.js');
const { HOME_CAT_REACTIONS } = await import('../../src/config/home-cat-reactions.js');

const state = useCatBurst();

/**
 * 单测跑在 node 环境（vitest.config.js `environment: 'node'`），没有 window。
 * composable 有一道 `typeof window === 'undefined' ⇒ return false` 的 SSR/非浏览器兜底，
 * 所以这里显式补一个 window，否则所有触发路径都会被那道兜底挡掉（首版就是这么红的）。
 */
beforeAll(() => {
  vi.stubGlobal('window', {});
});

describe('useHomeCatBurst: 主题与素材', () => {
  beforeEach(() => {
    dismissCatBurst();
    themeState.preference = 'home-cat';
    themeState.theme = 'home-cat';
    motionState.reduced = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('非小猫主题时不触发，也不产生任何图片 src', () => {
    themeState.preference = 'light';
    themeState.theme = 'light';
    state.reactionSrc.value = '';

    expect(triggerCatBurst('like')).toBe(false);
    expect(state.visible.value).toBe(false);
    expect(state.reactionSrc.value).toBe('');
  });

  it('点赞给「头顶爱心」动图', () => {
    expect(triggerCatBurst('like')).toBe(true);
    expect(state.visible.value).toBe(true);
    expect(state.reactionSrc.value).toBe(HOME_CAT_REACTIONS.like.animated);
  });

  it('回复成功给「眼冒星星」动图', () => {
    expect(triggerCatBurst('success')).toBe(true);
    expect(state.reactionSrc.value).toBe(HOME_CAT_REACTIONS.success.animated);
  });

  it('未知 kind 回落到点赞素材（与 getHomeCatReaction 的兜底口径一致）', () => {
    triggerCatBurst('nonexistent');
    expect(state.reactionSrc.value).toBe(HOME_CAT_REACTIONS.like.animated);
  });
});

describe('useHomeCatBurst: 减少动效', () => {
  beforeEach(() => {
    dismissCatBurst();
    themeState.preference = 'home-cat';
    themeState.theme = 'home-cat';
    motionState.reduced = true;
  });

  afterEach(() => {
    motionState.reduced = false;
    vi.useRealTimers();
  });

  it('命中 reduce 时走静帧，且不做动画（组件侧据 isStill 切 keyframes）', () => {
    triggerCatBurst('like');
    expect(state.isStill.value).toBe(true);
    expect(state.reactionSrc.value).toBe(HOME_CAT_REACTIONS.like.still);
  });

  it('静帧停留时长比动图短', () => {
    vi.useFakeTimers();
    triggerCatBurst('like');
    vi.advanceTimersByTime(CAT_BURST_STILL_MS - 1);
    expect(state.visible.value).toBe(true);
    vi.advanceTimersByTime(2);
    expect(state.visible.value).toBe(false);
  });
});

describe('useHomeCatBurst: 时序与连点', () => {
  beforeEach(() => {
    dismissCatBurst();
    themeState.preference = 'home-cat';
    themeState.theme = 'home-cat';
    motionState.reduced = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('到时自动收起（不依赖调用方清理）', () => {
    vi.useFakeTimers();
    triggerCatBurst('like');
    vi.advanceTimersByTime(CAT_BURST_DURATION_MS - 1);
    expect(state.visible.value).toBe(true);
    vi.advanceTimersByTime(2);
    expect(state.visible.value).toBe(false);
  });

  it('连点靠 burstKey 重挂，且只保留一个定时器（不会提前收或叠加）', () => {
    vi.useFakeTimers();
    triggerCatBurst('like');
    const firstKey = state.burstKey.value;

    vi.advanceTimersByTime(600);
    triggerCatBurst('like');
    expect(state.burstKey.value).toBe(firstKey + 1);

    // 从第二次触发重新计时：第一次的 1500ms 到点时不应收起
    vi.advanceTimersByTime(CAT_BURST_DURATION_MS - 100);
    expect(state.visible.value).toBe(true);
    vi.advanceTimersByTime(200);
    expect(state.visible.value).toBe(false);
  });

  it('dismiss 立即收起（路由切换兜底）', () => {
    triggerCatBurst('like');
    dismissCatBurst();
    expect(state.visible.value).toBe(false);
  });
});

/**
 * 2026-11-30 补充口径：存留从 1.5s 延长到 2.5s，但**用户一开始翻页就淡出**，
 * 大图不能挂在正在下滑的页面上挡内容。
 * 只认用户手势（wheel / touch）：scrollIntoView、滚动锚定、评论插入引起的 scrollTop 修正
 * 都会派发 scroll，用 scroll 事件会把刚冒出来的猫瞬间打掉。
 */
describe('useHomeCatBurst: 存留时长与滚动收起', () => {
  const createFakeWindow = () => {
    const listeners = new Map();
    return {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type, event) {
        for (const fn of [...(listeners.get(type) || [])]) fn(event);
      },
      count(type) {
        return listeners.get(type)?.size || 0;
      },
    };
  };

  let fakeWindow;

  beforeEach(() => {
    dismissCatBurst();
    themeState.preference = 'home-cat';
    themeState.theme = 'home-cat';
    motionState.reduced = false;
    fakeWindow = createFakeWindow();
    vi.stubGlobal('window', fakeWindow);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.stubGlobal('window', {});
  });

  it('动图存留 2.5s、静帧 2.1s（各比首版多 1s）', () => {
    expect(CAT_BURST_DURATION_MS).toBe(2500);
    expect(CAT_BURST_STILL_MS).toBe(2100);
  });

  it('滚轮一下就开始淡出，不等 2.5s 到点', () => {
    vi.useFakeTimers();
    triggerCatBurst('like');
    expect(state.visible.value).toBe(true);

    fakeWindow.dispatch('wheel', { deltaY: 60 });
    expect(state.leaving.value).toBe(true);
    expect(state.visible.value).toBe(true);

    vi.advanceTimersByTime(CAT_BURST_LEAVE_MS - 1);
    expect(state.visible.value).toBe(true);
    vi.advanceTimersByTime(2);
    expect(state.visible.value).toBe(false);
    expect(state.leaving.value).toBe(false);
  });

  it('触屏滑动超过阈值才收，1~2px 抖动不算', () => {
    vi.useFakeTimers();
    triggerCatBurst('like');

    fakeWindow.dispatch('touchstart', { touches: [{ clientY: 100 }] });
    fakeWindow.dispatch('touchmove', { touches: [{ clientY: 103 }] });
    expect(state.leaving.value).toBe(false);

    fakeWindow.dispatch('touchmove', { touches: [{ clientY: 100 + CAT_BURST_TOUCH_SLOP_PX }] });
    expect(state.leaving.value).toBe(true);
  });

  it('收起后解绑手势监听，不会越攒越多', () => {
    vi.useFakeTimers();
    triggerCatBurst('like');
    fakeWindow.dispatch('wheel', { deltaY: 40 });
    vi.advanceTimersByTime(CAT_BURST_LEAVE_MS + 1);

    expect(state.visible.value).toBe(false);
    expect(fakeWindow.count('wheel')).toBe(0);
    expect(fakeWindow.count('touchmove')).toBe(0);
  });
});
