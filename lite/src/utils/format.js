/** 轻量日期格式化：Lite 只需要「2026年11月27日」与「11.27」两种。 */
export function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatShortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getMonth() + 1}.${String(date.getDate()).padStart(2, '0')}`;
}

export function formatWindow(startAt, endAt) {
  const start = formatShortDate(startAt);
  const end = formatShortDate(endAt);
  if (start && end) return `${start} — ${end}`;
  return start || end || '';
}
