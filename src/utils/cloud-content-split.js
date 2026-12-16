/**
 * Cloud+ 内容分区单源：帖子图片（公开）vs 手记（私密）。
 * 判据只看 source —— 论坛发帖成功自动落库的备份 source==='forum'，
 * 其它来源（manual / ai / migrated）都是用户自己的私密手记。
 */

/**
 * 是否为帖子图片条目（论坛备份，公开）。
 * @param {unknown} entry
 * @returns {boolean}
 */
export function isForumPostImageEntry(entry) {
  return String(entry?.source || '').trim() === 'forum';
}

/**
 * 是否为私密手记条目（非论坛来源，含 source 为空的对象）。
 * @param {unknown} entry
 * @returns {boolean}
 */
export function isJournalEntry(entry) {
  return !isForumPostImageEntry(entry);
}

/**
 * 把 Cloud+ 条目按来源分成两组，各自保持原顺序。
 * 非数组输入按空列表处理。
 * @param {unknown} entries
 * @returns {{ postImageEntries: Array, journalEntries: Array }}
 */
export function splitCloudEntries(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const postImageEntries = [];
  const journalEntries = [];
  for (const entry of list) {
    if (isForumPostImageEntry(entry)) postImageEntries.push(entry);
    else journalEntries.push(entry);
  }
  return { postImageEntries, journalEntries };
}
