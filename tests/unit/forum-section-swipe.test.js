import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  resolveSectionSwipeTarget,
  shouldTriggerSectionSwipe,
  FORUM_SECTION_SWIPE_THRESHOLD_PX,
} from '../../src/views/Forum/composables/useForumSectionSwipe.js';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const SECTIONS = [
  { id: 'official' },
  { id: 'latest' },
  { id: 'following' },
  { id: 'news' },
  { id: 'members' },
];

describe('内容分区横滑切换（方案 A：滑一下触发 selectSection）', () => {
  it('按页签顺序找相邻分区：左滑下一席、右滑上一席；边界返回 null', () => {
    expect(resolveSectionSwipeTarget(SECTIONS, 'latest', -80)).toBe('following');
    expect(resolveSectionSwipeTarget(SECTIONS, 'following', 80)).toBe('latest');
    expect(resolveSectionSwipeTarget(SECTIONS, 'official', 80)).toBeNull();
    expect(resolveSectionSwipeTarget(SECTIONS, 'members', -80)).toBeNull();
    expect(resolveSectionSwipeTarget(SECTIONS, 'ghost', -80)).toBeNull();
  });

  it('触发判据：位移够长，或短而快的甩动；慢速小位移不误触', () => {
    expect(FORUM_SECTION_SWIPE_THRESHOLD_PX).toBe(56);
    expect(shouldTriggerSectionSwipe(60, 500)).toBe(true);
    expect(shouldTriggerSectionSwipe(-60, 500)).toBe(true);
    expect(shouldTriggerSectionSwipe(20, 80)).toBe(false);
    expect(shouldTriggerSectionSwipe(32, 80)).toBe(true); // 400px/s 快甩
    expect(shouldTriggerSectionSwipe(32, 600)).toBe(false); // 同距离但慢
    expect(shouldTriggerSectionSwipe(0, 50)).toBe(false);
  });

  it('宿主壳接入同一套 selectSection（不复制数据/路由逻辑），并对目标做 chunk 预取', () => {
    const shell = read('src/views/user-center/UserSpace/components/ForumSectionShell.vue');
    expect(shell).toContain('useForumSectionSwipe({');
    expect(shell).toContain('onSelect: selectSection');
    expect(shell).toContain('getSections: () => FORUM_SECTION_ITEMS');
    expect(shell).toMatch(/<div ref="shellRef" class="forum-section-shell"/);
  });

  it('手势仲裁覆盖免触发区：页签行 / 输入控件 / 横向滚动容器 / 规范 data 标记 / 左缘返回', () => {
    const swipe = read('src/views/Forum/composables/useForumSectionSwipe.js');
    expect(swipe).toContain("'.segment-tabs-row'");
    expect(swipe).toContain("'[data-section-swipe-ignore]'");
    expect(swipe).toContain('\'[role="dialog"]\'');
    expect(swipe).toContain('node.scrollWidth > node.clientWidth + 4');
    expect(swipe).toContain('touch.clientX <= FORUM_SECTION_SWIPE_EDGE_GUARD_PX');
    // 只有锁成横向后才 preventDefault；纵向/边界不抢浏览器默认行为
    expect(swipe).toMatch(
      /if \(gesture\.locked === 'horizontal' && event\.cancelable\) \{\s*event\.preventDefault\(\);/,
    );
  });
});
