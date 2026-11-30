/**
 * 表情 token 的唯一解析实现。
 *
 * 存进库的是纯文本 `[[cat:07]]`，不是图片、不是 base64、不是 HTML。
 * 好处：数据库零改动、正文长度可算、跨端一致、以后换素材包只要换 id 映射。
 *
 * 三条硬规矩（都有单测锁）：
 *   ① **只认 `[[cat:` + 两位数字 + `]]`**。`[[cat:7]]`、`[[cat:999]]`、`[[cat:07`
 *      一律当普通文字原样显示 —— 宁可显示原码，也不要「猜」出一个用户没选的图。
 *   ② 解析结果按**文本段 / 表情段**切片返回，宿主只对文本段做插值（`{{ }}`）。
 *      **不允许**把整段拼成 HTML 再 `v-html`：token 是用户可控输入，拼 HTML 就是 XSS。
 *   ③ 摘要类场景（帖子卡、通知、搜索摘要）用 `stripStickerTokens` 降级成单个
 *      字形，不要把 96px 的图塞进三行摘要里。
 */
import { isStickerId, stickerAnimatedUrl } from '@/config/sticker-pack.js';

/** 表情 token 的形状。两位数字是刻意的：id 恒为 '01'…'50'。 */
const TOKEN_SOURCE = '\\[\\[cat:(\\d{2})\\]\\]';

export function stickerToken(id) {
  return `[[cat:${id}]]`;
}

/**
 * 把一段正文切成 `{ type:'text' | 'sticker' }` 的段序列。
 * 非法 id 不会被吞掉：它会留在紧随其后的文本段里，用户能看到自己打的原始字符。
 *
 * @param {string} text
 * @returns {Array<{type:'text', value:string} | {type:'sticker', id:string, src:string}>}
 */
export function parseStickerText(text) {
  const source = String(text ?? '');
  if (!source) return [];

  const segments = [];
  let cursor = 0;

  // matchAll 会克隆正则（不共享 lastIndex），多次调用互不干扰
  for (const match of source.matchAll(new RegExp(TOKEN_SOURCE, 'g'))) {
    const id = match[1];
    if (!isStickerId(id)) continue;
    if (match.index > cursor) {
      segments.push({ type: 'text', value: source.slice(cursor, match.index) });
    }
    segments.push({ type: 'sticker', id, src: stickerAnimatedUrl(id) });
    cursor = match.index + match[0].length;
  }

  if (cursor < source.length) segments.push({ type: 'text', value: source.slice(cursor) });
  return segments;
}

/**
 * 摘要降级：合法 token 换成一个字形（默认 🐱），非法 token 原样保留。
 * 帖子卡 / 通知 / 转发引用走这条，避免把大图塞进摘要。
 */
export function stripStickerTokens(text, fallback = '🐱') {
  const source = String(text ?? '');
  if (!source) return '';
  return source.replace(new RegExp(TOKEN_SOURCE, 'g'), (whole, id) =>
    isStickerId(id) ? fallback : whole,
  );
}

/** 合法 token 的个数（发帖上限、字数统计口径用） */
export function countStickerTokens(text) {
  const source = String(text ?? '');
  if (!source) return 0;
  let count = 0;
  for (const match of source.matchAll(new RegExp(TOKEN_SOURCE, 'g'))) {
    if (isStickerId(match[1])) count += 1;
  }
  return count;
}

/** 便宜的前置判断：没有 `[[cat:` 就不必解析 */
export function hasStickerToken(text) {
  return String(text ?? '').includes('[[cat:');
}

/**
 * 删掉第 `index` 个合法 token（0 开始，按出现顺序），连带吞掉紧随其后的**一个**空格 ——
 * 插入时我们写的是 "token + 空格"，只删 token 会留下 `你好  世界` 的双空格。
 *
 * 为什么按序号而不是按 id：同一条正文可以有 3 个 07 号表情，用户点第二格的 ×
 * 只能说「删第 2 个」，说「删 07 号」会把三个一起删掉。
 */
export function removeStickerAt(text, index) {
  const source = String(text ?? '');
  if (!source) return '';
  const target = Number(index);
  if (!Number.isInteger(target) || target < 0) return source;

  let seen = -1;
  return source.replace(new RegExp(`${TOKEN_SOURCE} ?`, 'g'), (whole, id) => {
    if (!isStickerId(id)) return whole;
    seen += 1;
    return seen === target ? '' : whole;
  });
}
