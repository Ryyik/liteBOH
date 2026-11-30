/**
 * 富文本输入框的「DOM ↔ 存库字符串」唯一转换实现。
 *
 * 背景：正文存的是纯文本 `[[cat:07]]`，但用户要求**在输入框里直接看到猫**，
 * `<textarea>` 塞不进图片，于是输入框换成 contenteditable，框里放的是真实 `<img>`。
 * 这层负责把两者对上：
 *   · `serializeRichInput(root)` —— 框内 DOM → 字符串（`img[data-sticker-id]` → token）
 *   · `richInputSegments(text)`  —— 字符串 → 段序列（复用 token 解析，纯文本段绝不拼 HTML）
 *
 * 序列化只认三样东西：文本节点、表情图、换行。其余标签一律「透明」地递归进去 ——
 * contenteditable 在浏览器里会自己塞 `<div>` / `<span style>` / `<b>`，全都不能出现在
 * 存库字符串里（否则同一条内容在两端显示不一致）。
 */
import { parseStickerText, stickerToken } from './sticker-token.js';

/**
 * 把 contenteditable 的 DOM 序列化成存库文本。
 *
 * 换行规则（浏览器行为不统一，这里是唯一裁决处）：
 *   · `<br>`            → `\n`
 *   · 块级 `div` / `p`  → 前面补一个 `\n`（首个块不补）
 *   · 文本节点          → 原样
 *   · 表情图            → `[[cat:07]]`
 *
 * @param {Node | null | undefined} root 可传 Element、DocumentFragment 或 Range 片段
 * @returns {string}
 */
export function serializeRichInput(root) {
  if (!root) return '';
  const parts = [];

  const walk = (node) => {
    const children = node.childNodes || [];
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      // 文本节点
      if (child.nodeType === 3) {
        if (child.nodeValue) parts.push(child.nodeValue);
        continue;
      }
      if (child.nodeType !== 1) continue;

      // 表情图：id 存在 dataset 上，取不到就按普通元素递归（宁可恶化为空，也不瞎猜）
      const stickerId = child.dataset && child.dataset.stickerId;
      if (stickerId) {
        parts.push(stickerToken(stickerId));
        continue;
      }

      const tag = String(child.tagName || '').toUpperCase();
      if (tag === 'BR') {
        parts.push('\n');
        continue;
      }
      if (tag === 'DIV' || tag === 'P') {
        const last = parts.length ? parts[parts.length - 1] : '';
        if (parts.length && !String(last).endsWith('\n')) parts.push('\n');
        // 空块（Chrome 回车后给的 `<div><br></div>`）只算**一个**换行：
        // 里面的 <br> 是占位符，再算一次就会变成两行空行。
        const only = child.childNodes || [];
        const isPlaceholder =
          only.length === 1 && String(only[0].tagName || '').toUpperCase() === 'BR';
        if (!isPlaceholder) walk(child);
        continue;
      }
      walk(child);
    }
  };

  walk(root);
  return parts.join('');
}

/**
 * 字符串 → 渲染段序列（文本段 / 表情段）。表情段带 `src`，文本段只带 `value`。
 * 非法 token 会原样留在文本段里 —— 用户能看到自己打的字符，而不是被悄悄吞掉。
 *
 * @param {string} text
 * @returns {Array<{type:'text', value:string} | {type:'sticker', id:string, src:string}>}
 */
export function richInputSegments(text) {
  const source = String(text ?? '');
  if (!source) return [];
  return parseStickerText(source);
}
