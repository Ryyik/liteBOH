/**
 * useForumSectionSwipe — 论坛分区（官方 / 最新 / 关注 / 资讯 / 成员）横滑切换。
 *
 * 轻量「滑一下触发切分区」：不跟手拖页、不并排渲染多套 ForumMain（最新/关注/资讯
 * 共用同一个 ForumMain，靠 externalFeed 切数据；并排 Pager 要复制整页虚拟列表）。
 * 命中手势后直接调用既有 selectSection(target) ⇒ 数据、URL、页签指示条、脉冲动画
 * 全部沿用点页签那条链路，不产生第二份状态。
 *
 * 手势仲裁（顺序即优先级）：
 *   1. 屏幕左缘 24px 让给 iOS 浏览器返回手势；
 *   2. 起点落在页签行 / 输入控件 / 横向滚动容器 / 弹层 / 标注 ignore 的节点上 → 不接管；
 *   3. 首次位移超过 10px 才判方向：竖向占优直接放弃，必须横向且 |dx| > |dy| * 1.25；
 *   4. 目标方向已到边界（第一席往右 / 最后一席往左）→ 不接管、不 preventDefault；
 *   5. 锁定横向后才 preventDefault，避免误伤纵向滚动与下拉刷新。
 * 触发判据：位移 ≥ 56px，或 28px 以上且 400ms 内速度 ≥ 0.35px/ms（甩一下）。
 */

import { onBeforeUnmount, onMounted } from 'vue';

export const FORUM_SECTION_SWIPE_SLOP_PX = 10;
export const FORUM_SECTION_SWIPE_THRESHOLD_PX = 56;
export const FORUM_SECTION_SWIPE_FLICK_MIN_PX = 28;
export const FORUM_SECTION_SWIPE_FLICK_MAX_MS = 400;
export const FORUM_SECTION_SWIPE_FLICK_VELOCITY = 0.35;
export const FORUM_SECTION_SWIPE_EDGE_GUARD_PX = 24;

const IGNORE_TARGET_SELECTOR = [
  '.segment-tabs-row',
  'input',
  'textarea',
  'select',
  'video',
  'audio',
  '[contenteditable="true"]',
  '[data-section-swipe-ignore]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '.boh-image-lightbox',
  '.modal-overlay',
  '.mobile-composer-overlay',
].join(',');

/** 根据滑动方向找相邻分区 id：dx < 0（左滑）→ 下一席；dx > 0 → 上一席。 */
export const resolveSectionSwipeTarget = (sections, currentId, dx) => {
  if (!Array.isArray(sections) || !sections.length) return null;
  const index = sections.findIndex((item) => item?.id === currentId);
  if (index < 0) return null;
  const step = dx < 0 ? 1 : -1;
  const next = sections[index + step];
  return next?.id || null;
};

/** 松手时是否达到切换判据（位移阈值或快速甩动）。 */
export const shouldTriggerSectionSwipe = (dx, elapsedMs) => {
  const distance = Math.abs(Number(dx) || 0);
  if (distance >= FORUM_SECTION_SWIPE_THRESHOLD_PX) return true;
  if (distance < FORUM_SECTION_SWIPE_FLICK_MIN_PX) return false;
  const elapsed = Math.max(1, Number(elapsedMs) || 1);
  return (
    elapsed <= FORUM_SECTION_SWIPE_FLICK_MAX_MS &&
    distance / elapsed >= FORUM_SECTION_SWIPE_FLICK_VELOCITY
  );
};

const shouldIgnoreSwipeTarget = (target, rootEl) => {
  const el = target?.nodeType === 1 ? target : target?.parentElement;
  if (!el) return true;
  if (typeof el.closest === 'function' && el.closest(IGNORE_TARGET_SELECTOR)) return true;
  if (!rootEl || typeof window === 'undefined') return false;
  let node = el;
  while (node && node !== rootEl) {
    if (node.nodeType === 1) {
      if (node.hasAttribute?.('data-section-swipe-ignore')) return true;
      const style = window.getComputedStyle(node);
      const overflowX = String(style?.overflowX || '');
      const overflowY = String(style?.overflowY || '');
      const scrollable = /(auto|scroll)/.test(overflowX) || /(auto|scroll)/.test(overflowY);
      if (scrollable && node.scrollWidth > node.clientWidth + 4) return true;
    }
    node = node.parentElement;
  }
  return false;
};

export function useForumSectionSwipe({
  rootRef,
  getSections,
  getCurrentId,
  onSelect,
  onTargetLocked,
  isEnabled = () => true,
}) {
  let gesture = null;
  let cleanupListeners = null;

  const cancelGesture = () => {
    gesture = null;
  };

  const handleTouchStart = (event) => {
    if (event.touches?.length !== 1) {
      cancelGesture();
      return;
    }
    if (!isEnabled()) {
      cancelGesture();
      return;
    }
    const touch = event.touches[0];
    if (touch.clientX <= FORUM_SECTION_SWIPE_EDGE_GUARD_PX) {
      cancelGesture();
      return;
    }
    const rootEl = rootRef?.value || null;
    if (shouldIgnoreSwipeTarget(event.target, rootEl)) {
      cancelGesture();
      return;
    }
    gesture = {
      id: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: performance.now(),
      lastX: touch.clientX,
      locked: '',
    };
  };

  const handleTouchMove = (event) => {
    if (!gesture) return;
    const touches = event.touches || [];
    if (touches.length !== 1) {
      cancelGesture();
      return;
    }
    const touch = touches[0];
    if (gesture.id !== undefined && touch.identifier !== gesture.id) return;
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    gesture.lastX = touch.clientX;

    if (!gesture.locked) {
      if (
        Math.abs(dx) < FORUM_SECTION_SWIPE_SLOP_PX &&
        Math.abs(dy) < FORUM_SECTION_SWIPE_SLOP_PX
      ) {
        return;
      }
      if (Math.abs(dy) >= Math.abs(dx) || Math.abs(dx) < Math.abs(dy) * 1.25) {
        gesture.locked = 'vertical';
        return;
      }
      const target = resolveSectionSwipeTarget(getSections(), getCurrentId(), dx);
      if (!target) {
        gesture.locked = 'boundary';
        return;
      }
      gesture.locked = 'horizontal';
      onTargetLocked?.(target);
    }
    if (gesture.locked === 'horizontal' && event.cancelable) {
      event.preventDefault();
    }
  };

  const finishGesture = (event, cancelled) => {
    if (!gesture) return;
    const active = gesture;
    gesture = null;
    if (cancelled || active.locked !== 'horizontal') return;
    const touch = event?.changedTouches?.[0];
    const endX = Number.isFinite(touch?.clientX) ? touch.clientX : active.lastX;
    const dx = endX - active.startX;
    const elapsed = Math.max(1, performance.now() - active.startTime);
    if (!shouldTriggerSectionSwipe(dx, elapsed)) return;
    const target = resolveSectionSwipeTarget(getSections(), getCurrentId(), dx);
    if (!target) return;
    onSelect?.(target);
  };

  const handleTouchEnd = (event) => finishGesture(event, false);
  const handleTouchCancel = (event) => finishGesture(event, true);

  if (typeof onMounted === 'function') {
    onMounted(() => {
      const el = rootRef?.value;
      if (!el) return;
      el.addEventListener('touchstart', handleTouchStart, { passive: true });
      el.addEventListener('touchmove', handleTouchMove, { passive: false });
      el.addEventListener('touchend', handleTouchEnd, { passive: true });
      el.addEventListener('touchcancel', handleTouchCancel, { passive: true });
      cleanupListeners = () => {
        el.removeEventListener('touchstart', handleTouchStart);
        el.removeEventListener('touchmove', handleTouchMove);
        el.removeEventListener('touchend', handleTouchEnd);
        el.removeEventListener('touchcancel', handleTouchCancel);
        cleanupListeners = null;
      };
    });
    onBeforeUnmount(() => {
      cleanupListeners?.();
      gesture = null;
    });
  }

  return { handleTouchStart, handleTouchMove, handleTouchEnd, handleTouchCancel };
}
