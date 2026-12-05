/**
 * 生日会活动单一真源（`/birthday` 手绘房间 + 论坛「近期生日会」宣传卡共用）
 *
 * 为什么要单独一个文件：房间页（views/BirthdayRoom）里硬编码了寿星 / 日期 / 入群日，
 * 论坛宣传卡要展示「还有几天」。两边各写一份的话，改日期必须改两处，
 * 迟早对不上（AGENTS.md 单一真源）。
 *
 * ⚠️ 卡片的展示窗口是**本地日粒度**，用 'YYYY-MM-DD' 字符串比较，
 * 不要过 `new Date()` 再比时间戳 —— 时区会把 12-05 变成 12-04。
 */

export const BIRTHDAY_CAMPAIGN = {
  /** 本场寿星（展示名） */
  honoree: 'CELLINIA',
  /** profiles.id：birthday_wishes 的归属键 */
  honoreeId: '884fae06-b2a6-41e6-af79-25fcdac0fccc',
  /** 生日当天（birthday_wishes.celebration_date 的检索键） */
  celebrationDate: '2026-12-05',
  /** 寿星进群日（活动档案只收这之后的活动） */
  joinDate: '2023/9/16',
  /** 小房间路由 */
  roomPath: '/birthday',
  /** 论坛宣传卡的防重版本号：改了文案要 +1，已关闭过的人才看得到新卡 */
  promoVersion: 1,
};

/** 宣传卡提前多少天开始出现 */
const PROMO_LEAD_DAYS = 7;

const toDayKey = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
};

const shiftDayKey = (dayKey, deltaDays) => {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  if (!y || !m || !d) return '';
  return toDayKey(new Date(y, m - 1, d + deltaDays));
};

/**
 * 「近期生日会」宣传卡的展示窗口：生日前 7 天 ~ 生日当天（含当天）。
 * 生日过后自动消失，不需要人工下线。
 * @param {Date} now
 * @returns {{ start: string, end: string, today: string, daysUntil: number } | null}
 */
export const resolveBirthdayPromoWindow = (now = new Date()) => {
  const end = BIRTHDAY_CAMPAIGN.celebrationDate;
  const start = shiftDayKey(end, -PROMO_LEAD_DAYS);
  const today = toDayKey(now);
  if (!start || !end || !today) return null;
  if (today < start || today > end) return null;
  const daysUntil = Math.round(
    (new Date(`${end}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000,
  );
  return { start, end, today, daysUntil: Math.max(0, daysUntil) };
};
