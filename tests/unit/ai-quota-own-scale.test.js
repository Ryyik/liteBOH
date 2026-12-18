// tests/unit/ai-quota-own-scale.test.js
import { describe, it, expect } from 'vitest';
import { formatQuotaPercent, resolveAiQuotaDisplay } from '../../src/utils/ai-quota-display.js';

describe('额度自有刻度：每个档位满额都是 100%', () => {
  it('Pro/Max/Ultra/free 零使用都显示 100%', () => {
    for (const [tier, limit] of [
      ['free', 50000],
      ['pro', 1000000],
      ['max', 3000000],
      ['ultra', 6000000],
    ]) {
      const d = resolveAiQuotaDisplay({
        tier,
        usedTokens: 0,
        tokenLimit: limit,
        baseTokenLimit: limit,
        bonusTokens: 0,
      });
      expect(d.remainingLabel).toBe('100%');
      expect(d.usedLabel).toBe('0%');
      expect(d.meterPercent).toBe(0);
    }
  });
  it('用掉一半 → 剩余 50%，不同档互不影响', () => {
    expect(
      resolveAiQuotaDisplay({
        tier: 'pro',
        usedTokens: 500000,
        tokenLimit: 1000000,
        baseTokenLimit: 1000000,
        bonusTokens: 0,
      }).remainingLabel,
    ).toBe('50%');
    expect(
      resolveAiQuotaDisplay({
        tier: 'max',
        usedTokens: 1500000,
        tokenLimit: 3000000,
        baseTokenLimit: 3000000,
        bonusTokens: 0,
      }).remainingLabel,
    ).toBe('50%');
  });
  it('最多两位小数并去尾零', () => {
    expect(
      resolveAiQuotaDisplay({
        tier: 'pro',
        usedTokens: 333333,
        tokenLimit: 1000000,
        baseTokenLimit: 1000000,
        bonusTokens: 0,
      }).remainingLabel,
    ).toBe('66.67%');
    expect(formatQuotaPercent(100)).toBe('100');
    expect(formatQuotaPercent(99.5)).toBe('99.5');
    expect(formatQuotaPercent(33.333)).toBe('33.33');
  });
  it('剩余 > 0 但四舍五入成 100 时显示 99.99', () => {
    expect(
      resolveAiQuotaDisplay({
        tier: 'pro',
        usedTokens: 1,
        tokenLimit: 1000000,
        baseTokenLimit: 1000000,
        bonusTokens: 0,
      }).remainingLabel,
    ).toBe('99.99%');
  });
  it('附加包只在总额上超过 100%', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'pro',
      usedTokens: 0,
      tokenLimit: 1100000,
      baseTokenLimit: 1000000,
      bonusTokens: 100000,
    });
    expect(d.remainingLabel).toBe('110%');
    expect(d.hasPack).toBe(true);
  });
  it('不限量返回 ∞；超额剩余归零', () => {
    expect(
      resolveAiQuotaDisplay({ tier: 'ultra', usedTokens: 0, tokenLimit: -1, baseTokenLimit: -1 })
        .isUnlimited,
    ).toBe(true);
    expect(
      resolveAiQuotaDisplay({
        tier: 'free',
        usedTokens: 60000,
        tokenLimit: 50000,
        baseTokenLimit: 50000,
        bonusTokens: 0,
      }).remainingLabel,
    ).toBe('0%');
  });
});
