import { describe, expect, it } from 'vitest';
import {
  clamp01,
  computeDepth,
  computeSectionProgress,
  computeShift,
  computeTilt,
} from '../../src/utils/stage-motion.js';

describe('stage-motion 纯函数', () => {
  it('clamp01 把任意输入压到 [0, 1]', () => {
    expect(clamp01(-0.4)).toBe(0);
    expect(clamp01(0.35)).toBe(0.35);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
  });

  it('computeTilt 中心为 0，指针方向决定正负', () => {
    expect(computeTilt(0, 0, 3)).toEqual({ rx: 0, ry: 0 });
    expect(computeTilt(1, 0, 3)).toEqual({ rx: 0, ry: 3 });
    expect(computeTilt(0, -1, 3)).toEqual({ rx: 3, ry: 0 });
    expect(computeTilt(-1, 1, 2.5)).toEqual({ rx: -2.5, ry: -2.5 });
  });

  it('computeTilt 对越界输入做钳制', () => {
    expect(computeTilt(9, -9, 3)).toEqual({ rx: 3, ry: 3 });
  });

  it('computeShift 最大位移受 maxPx 约束', () => {
    expect(computeShift(0, 0, 10)).toEqual({ tx: 0, ty: 0 });
    expect(computeShift(1, -1, 10)).toEqual({ tx: 10, ty: -10 });
    expect(computeShift(2, 2, 6)).toEqual({ tx: 6, ty: 6 });
  });

  it('computeDepth 三个端点：-max / 0 / +max', () => {
    expect(computeDepth(0, 40)).toBe(-40);
    expect(computeDepth(0.5, 40)).toBe(0);
    expect(computeDepth(1, 40)).toBe(40);
  });

  it('computeSectionProgress 覆盖入视口 → 居中的关键点', () => {
    /* 视口 800、section 高 400：下沿刚进入时为 0 */
    expect(computeSectionProgress({ scrollY: 0, viewportHeight: 800, top: 800, height: 400 })).toBe(
      0,
    );
    /* 完全离开时（top + height <= scrollY）为 1 */
    expect(
      computeSectionProgress({ scrollY: 1200, viewportHeight: 800, top: 0, height: 400 }),
    ).toBe(1);
    /* 几何退化时安全返回 [0,1] */
    expect(
      computeSectionProgress({ scrollY: 0, viewportHeight: 0, top: 0, height: 0 }),
    ).toBeGreaterThanOrEqual(0);
  });
});
