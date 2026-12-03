import { describe, expect, it } from 'vitest';
import { resolveBirthdayLock } from '../../src/utils/birthday-lock.js';

/**
 * 生日锁（plans/047）：前端只做提示，DB 触发器才是拒绝方。
 * 这里锁的是「提示口径」—— 尤其是 +1 年必须按日历算，且 2/29 要夹回 2/28，
 * 否则和 Postgres `interval '1 year'` 差一天，用户会看到「今天该解锁了却还锁着」。
 */
describe('resolveBirthdayLock（生日一年只能改一次）', () => {
  it('没填过 / 空值 / 非法值 ⇒ 不锁', () => {
    for (const raw of ['', null, undefined, 'not-a-date']) {
      const result = resolveBirthdayLock(raw);
      expect(result.locked, String(raw)).toBe(false);
      expect(result.nextChangeText).toBe('');
    }
  });

  it('一个月前改过 ⇒ 锁住，下次可改是明年同一天', () => {
    const result = resolveBirthdayLock('2026-11-03T04:00:00Z', Date.parse('2026-12-03T04:00:00Z'));
    expect(result.locked).toBe(true);
    expect(result.nextChangeText).toBe('生日一年只能修改一次，下次可改：2027-11-03');
  });

  it('刚好满一年 ⇒ 解锁（边界按 <= now）', () => {
    const result = resolveBirthdayLock('2025-12-03T04:00:00Z', Date.parse('2026-12-03T04:00:00Z'));
    expect(result.locked).toBe(false);
  });

  it('2/29 出生在平年顺延到 2/28（与 DB interval 1 year 同口径）', () => {
    const result = resolveBirthdayLock('2028-02-29T04:00:00Z', Date.parse('2028-06-01T04:00:00Z'));
    expect(result.locked).toBe(true);
    expect(result.nextChangeText).toBe('生日一年只能修改一次，下次可改：2029-02-28');
  });

  it('一年前的今天之前改过 ⇒ 不锁（不能永久锁死）', () => {
    const result = resolveBirthdayLock('2025-01-01T00:00:00Z', Date.parse('2026-12-03T00:00:00Z'));
    expect(result.locked).toBe(false);
  });
});
