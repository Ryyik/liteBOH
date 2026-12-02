/**
 * useStageMotion —— 轻量 3D 舞台动效底座（生日会页 + 生日英雄卡共用）
 *
 * 只做三件事：
 *   1. 指针位置 → `--stage-rx / --stage-ry / --stage-tx / --stage-ty`
 *   2. 滚动位置 → 每个 section 的 `--stage-depth`
 *   3. 所有监听统一在卸载时清理
 *
 * 降级判据只有两个真源（与 `utils/motion.js` 一致）：
 *   · `prefers-reduced-motion` → 全部归零，不挂监听
 *   · `html.boh-perf-lite`（`isLitePerf()`）→ 同上
 * 指针倾斜额外要求 `(hover: hover) and (pointer: fine)`；触屏保留滚动景深。
 */

import { onBeforeUnmount, onMounted, unref } from 'vue';
import { isLitePerf, prefersReducedMotion } from '@/utils/motion.js';
import {
  clamp01,
  computeDepth,
  computeSectionProgress,
  computeShift,
  computeTilt,
} from '@/utils/stage-motion.js';

const ZERO_VARS = {
  '--stage-rx': '0deg',
  '--stage-ry': '0deg',
  '--stage-tx': '0px',
  '--stage-ty': '0px',
};

const resolveElement = (target) => {
  const value = unref(target);
  return value instanceof Element ? value : null;
};

/**
 * @param {import('vue').Ref<Element|null>} rootRef 舞台容器（变量写在这里）
 * @param {object} [options]
 * @param {number} [options.tilt=3] 最大倾斜角（deg）
 * @param {number} [options.shift=10] 最大指针位移（px）
 * @param {number} [options.maxDepth=40] 最大滚动景深（px）
 * @param {Array<Element|import('vue').Ref<Element|null>>} [options.sections=[]] 需要景深的 section
 * @param {boolean} [options.enablePointer=true]
 */
export function useStageMotion(rootRef, options = {}) {
  const { tilt = 3, shift = 10, maxDepth = 40, sections = [], enablePointer = true } = options;

  let frame = 0;
  let pointerX = 0;
  let pointerY = 0;
  let attachedRoot = null;
  let listeningScroll = false;
  let listeningPointer = false;

  const writeVars = (element, vars) => {
    Object.entries(vars).forEach(([name, value]) => element.style.setProperty(name, value));
  };

  const applyPointer = () => {
    const root = resolveElement(rootRef);
    if (!root) return;
    const { rx, ry } = computeTilt(pointerX, pointerY, tilt);
    const { tx, ty } = computeShift(pointerX, pointerY, shift);
    writeVars(root, {
      '--stage-rx': `${rx}deg`,
      '--stage-ry': `${ry}deg`,
      '--stage-tx': `${tx}px`,
      '--stage-ty': `${ty}px`,
    });
  };

  const applyDepth = () => {
    if (typeof window === 'undefined') return;
    const scrollY = window.scrollY || 0;
    const viewportHeight = window.innerHeight || 0;
    sections.forEach((target) => {
      const element = resolveElement(target);
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const progress = computeSectionProgress({
        scrollY,
        viewportHeight,
        top: rect.top + scrollY,
        height: rect.height,
      });
      element.style.setProperty('--stage-depth', `${computeDepth(progress, maxDepth)}px`);
    });
  };

  const schedule = (fn) => {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      fn();
    });
  };

  const onPointerMove = (event) => {
    const root = resolveElement(rootRef);
    if (!root) return;
    const rect = root.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerX = clamp01((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointerY = clamp01((event.clientY - rect.top) / rect.height) * 2 - 1;
    /* will-change 只在跟手期间挂上，离开即摘（避免长期占用合成层） */
    root.style.setProperty('will-change', 'transform');
    schedule(applyPointer);
  };

  const onPointerLeave = () => {
    pointerX = 0;
    pointerY = 0;
    const root = resolveElement(rootRef);
    if (root) root.style.removeProperty('will-change');
    schedule(applyPointer);
  };

  const onScroll = () => schedule(applyDepth);

  onMounted(() => {
    if (typeof window === 'undefined') return;
    const root = resolveElement(rootRef);
    if (!root) return;

    const disabled = prefersReducedMotion() || isLitePerf();
    if (disabled) {
      writeVars(root, ZERO_VARS);
      sections.forEach((target) => {
        const element = resolveElement(target);
        if (element) element.style.setProperty('--stage-depth', '0px');
      });
      return;
    }

    const finePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    if (enablePointer && finePointer) {
      attachedRoot = root;
      root.addEventListener('pointermove', onPointerMove, { passive: true });
      root.addEventListener('pointerleave', onPointerLeave, { passive: true });
      listeningPointer = true;
      applyPointer();
    }

    if (sections.length > 0) {
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll, { passive: true });
      listeningScroll = true;
      applyDepth();
    }
  });

  onBeforeUnmount(() => {
    if (typeof window === 'undefined') return;
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    if (listeningPointer && attachedRoot) {
      attachedRoot.removeEventListener('pointermove', onPointerMove);
      attachedRoot.removeEventListener('pointerleave', onPointerLeave);
      attachedRoot.style.removeProperty('will-change');
      attachedRoot = null;
      listeningPointer = false;
    }
    if (listeningScroll) {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      listeningScroll = false;
    }
  });
}
