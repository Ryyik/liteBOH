import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetBottomNavHandoffForTests,
  __resetRailNavHandoffForTests,
  beginBottomNavHandoff,
  beginRailNavHandoff,
  consumeBottomNavHandoff,
  consumeRailNavHandoff,
  refreshBottomNavHandoff,
} from '../../src/views/user-center/UserSpace/composables/bottom-nav-motion.js';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

let now = 10_000;

beforeEach(() => {
  vi.stubGlobal('window', {});
  now = 10_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  __resetBottomNavHandoffForTests();
});

afterEach(() => {
  __resetBottomNavHandoffForTests();
  __resetRailNavHandoffForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('底栏跨页选中态接力', () => {
  it('匹配目标时把来源席交给目标底栏，且只消费一次', () => {
    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: 0, navCount: 5 });

    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toEqual({
      fromId: 'community',
      toId: 'posts',
      fromIndex: 0,
    });
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toBeNull();
  });

  it('目标或席位数不匹配时丢弃，避免脏状态跨导航存活', () => {
    beginBottomNavHandoff({ fromId: 'community', toId: 'messages', fromIndex: 0, navCount: 5 });
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toBeNull();

    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: 0, navCount: 5 });
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 6 })).toBeNull();
  });

  it('同一个落点不产生接力；非法来源下标也拒绝', () => {
    beginBottomNavHandoff({ fromId: 'posts', toId: 'posts', fromIndex: 4, navCount: 5 });
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toBeNull();

    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: -1, navCount: 5 });
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toBeNull();
  });

  it('过期后不消费（防止很久以后误播一次旧导航）', () => {
    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: 0, navCount: 5 });
    now += 3_500;
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toBeNull();
  });

  it('refreshBottomNavHandoff 能在确认草稿期间延长有效期', () => {
    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: 0, navCount: 5 });
    now += 1_200;
    refreshBottomNavHandoff({ fromId: 'community', toId: 'posts' });
    now += 1_000;
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toEqual({
      fromId: 'community',
      toId: 'posts',
      fromIndex: 0,
    });
  });

  it('prefers-reduced-motion 下不记录接力（直接落终点）', () => {
    window.matchMedia = vi.fn(() => ({ matches: true }));
    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: 0, navCount: 5 });
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })).toBeNull();
  });
});

describe('底栏动画接线守卫', () => {
  const component = read('src/views/user-center/UserSpace/components/UserSpaceBottomNav.vue');
  const code = squeezeSource(stripComments(scriptSection(component)));
  const css = read('src/views/user-center/UserSpace/components/bottom-nav.css');

  it('点击记录来源席，安装/激活时消费接力', () => {
    expect(code).toContain(
      squeezeSource(
        'beginBottomNavHandoff({ fromId, toId: itemId, fromIndex: activeIndex.value, navCount: props.navItems.length })',
      ),
    );
    expect(code).toContain('consumeBottomNavHandoff(');
    expect(code).toContain('onActivated(');
    expect(code).toContain('applyActivatedHandoff()');
  });

  it('同页 tab 切换不记录跨页接力（只由组件内 watch 做位移）', () => {
    expect(code).toContain(
      squeezeSource("const targetPath = String(target?.route || '').split('?')[0]"),
    );
    expect(code).toContain(
      squeezeSource('const leavesCurrentPage = Boolean(targetPath && targetPath !== route.path)'),
    );
    expect(code).toContain(squeezeSource('if (fromId !== itemId && leavesCurrentPage)'));
  });

  it('指示器位置由组件派生（displayIndex → indicatorDisplayIndex），而不是直接吃父层 index', () => {
    expect(code).toContain("'--active-nav-index': indicatorDisplayIndex.value");
    expect(component).toContain(':style="resolvedNavIndicatorStyle"');
  });

  it('按住拖动透镜交给官方 GlassLens（不再自建长按拖选、不拦 pointerdown）', () => {
    expect(component).not.toContain('@pointerdown="handleNavPointerDown"');
    expect(component).not.toContain('@click.capture="handleNavClickCapture"');
    expect(component).not.toContain('@contextmenu="handleNavContextMenu"');
    expect(code).not.toContain('stopImmediatePropagation');
    expect(code).not.toContain('DRAG_LONGPRESS_MS');
    expect(code).not.toContain('dragPreviewId');
    expect(code).not.toContain('isDragSelecting');
    expect(component).toContain('@click.stop="handleNavClick(item.id)"');
    expect(css).not.toContain('is-drag-selecting');
  });

  it('位移时长由 CSS 变量驱动，且缓动是收尾柔和的 ease-out 族', () => {
    expect(css).toContain('--nav-indicator-duration: 320ms');
    expect(css).toContain(
      'transform var(--nav-indicator-duration, 320ms) var(--nav-indicator-ease)',
    );
    expect(css).toContain('--nav-indicator-ease: cubic-bezier(0.22, 1, 0.36, 1)');
  });

  it('位移步长仍是一整格（高亮宽 + 6px = 100% + 6px；每格要减掉自身格号）', () => {
    expect(css).toContain('width: calc(100% - 6px)');
    expect(css.replace(/\s+/g, ' ')).toMatch(
      /translateX\( calc\(\(var\(--active-nav-index, 0\) - var\(--nav-slot-index, 0\)\) \* \(100% \+ 6px\)\) \)/,
    );
  });

  it('底栏选中高亮 = 官方 GlassLens 锚点（不透明高亮色 + 按需透镜壳）', () => {
    expect(component).toContain('<GlassLensSurface :value="currentTab" />');
    expect(component).toMatch(/data-glass-highlight/);
    expect(component).toContain('defineAsyncComponent');
    expect(css).toMatch(/\.nav-item-highlight\s*\{[^}]*background:\s*#e9ecf1/);
    expect(css).toMatch(
      /\[data-theme='dark'\]\s*\.nav-item-highlight\s*\{[^}]*background:\s*#2e3135/,
    );
  });
});

describe('横屏左栏跨页选中态接力（2026-12-22）', () => {
  it('左栏与底栏各用独立命名空间，互不抢消费', () => {
    beginBottomNavHandoff({ fromId: 'community', toId: 'posts', fromIndex: 0, navCount: 5 });
    beginRailNavHandoff({ fromId: 'community', toId: 'messages', fromIndex: 0, navCount: 5 });
    expect(consumeRailNavHandoff({ toId: 'messages', navCount: 5 })?.fromIndex).toBe(0);
    // 左栏消费不影响底栏
    expect(consumeBottomNavHandoff({ toId: 'posts', navCount: 5 })?.fromIndex).toBe(0);
  });

  it('左栏挂载消费接力 + 先旧席再切当前席（官方 GlassTabs 透镜才有起点）', () => {
    const rail = read('src/views/user-center/UserSpace/components/UserSpaceSideRail.vue');
    expect(rail).toContain('beginRailNavHandoff(');
    expect(rail).toContain('consumeRailNavHandoff(');
    expect(rail).toContain(':model-value="displayTab"');
  });

  it('底栏有透镜未挂载时的 CSS 胶囊兜底，且高亮只在透镜挂上后才隐藏', () => {
    const css = read('src/views/user-center/UserSpace/components/bottom-nav.css');
    expect(css).toContain(".nav-items[data-glass-lens='1']::before");
    expect(css).toContain(".nav-items:not([data-glass-lens='1']) .nav-item-highlight");
    expect(css).toContain(".nav-items[data-glass-lens='1'].is-lens-pending .nav-item-highlight");
  });
});
