/**
 * 生日锁（plans/047）：`profiles.birthday_updated_at` → 「还能不能改」。
 *
 * 真正的拒绝在 DB 触发器 `enforce_birthday_change_limit`（一年一次），
 * 这里只负责界面上的提前告知 —— 两边口径必须一致，所以日期用**日历年加法**
 * （+1 年），不是 +365 天，否则闰年附近的「下次可改」会差一天。
 */

/**
 * @param {string|Date|null|undefined} updatedAt 最后一次变更时间（ISO 或 Date）
 * @param {number} [now] 当前时间戳（测试注入用）
 * @returns {{ locked: boolean, nextChangeAt: Date|null, nextChangeText: string }}
 */
export function resolveBirthdayLock(updatedAt, now = Date.now()) {
  const empty = { locked: false, nextChangeAt: null, nextChangeText: '' };
  if (!updatedAt) return empty;

  const changedAt = updatedAt instanceof Date ? updatedAt : new Date(String(updatedAt));
  if (Number.isNaN(changedAt.getTime())) return empty;

  const next = new Date(changedAt);
  // 先落到 1 号再加年，最后夹回当月最后一天 —— 否则 2/29 在平年会滚到 3/1，
  // 与 Postgres 的 `interval '1 year'`（2029-02-28）差一天。
  const dayOfMonth = next.getDate();
  next.setDate(1);
  next.setFullYear(next.getFullYear() + 1);
  const lastDayOfMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(dayOfMonth, lastDayOfMonth));
  if (next.getTime() <= now) return empty;

  const pad = (n) => String(n).padStart(2, '0');
  return {
    locked: true,
    nextChangeAt: next,
    nextChangeText: `生日一年只能修改一次，下次可改：${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`,
  };
}
