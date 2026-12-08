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
 *   · 块级 `div` / `p`  → 每个块边界各补一个 `\n`（空块也算，连续空行不塌陷）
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
        // 每个块级元素都开启新的一行：只要它不是父节点的第一个孩子，就先补一个 `\n`。
        // **不能**用「上一个 part 是否已以 \n 结尾」来决定 —— 连续空块（Chrome 回车给的
        // `<div><br></div>`）里第二个空块的边界换行会被吞掉，症状就是「空行塌陷」
        // （论坛加猫之后详情页回车两次只剩一行，就是这个）。
        if (index > 0) parts.push('\n');
        // 空块里的 <br> 只是占位符（让光标有落脚点），本身不再算换行。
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
 * `serializeRichInput` 的逆运算：序列化下标 → DOM 点（`{ node, offset }`）。
 *
 * @ 提及要「删掉光标前 N 个字符再换成 @名字」，N 是从存库文本算出来的；
 * 正文里夹着表情（一个表情占 12 个字符），字符下标和 DOM 下标不是一回事，
 * 所以必须按**同一套换行 / 表情计数口径**反查，否则多行正文会多删或漏删。
 *
 * 口径与 `serializeRichInput` 严格对齐：块边界算一个字符、空块的占位 `<br>` 不算、
 * 表情按 token 长度算。找不到（越界）返回 null。
 *
 * @param {Node | null | undefined} root
 * @param {number} offset
 * @returns {{ node: Node, offset: number } | null}
 */
export function richInputPointAt(root, offset) {
  if (!root) return null;
  let remaining = Math.max(0, Number(offset) || 0);
  let found = null;

  const walk = (node) => {
    const children = node.childNodes || [];
    for (let index = 0; index < children.length; index += 1) {
      if (found) return;
      const child = children[index];

      if (child.nodeType === 3) {
        const length = child.nodeValue.length;
        if (remaining <= length) {
          found = { node: child, offset: remaining };
          return;
        }
        remaining -= length;
        continue;
      }
      if (child.nodeType !== 1) continue;

      const stickerId = child.dataset && child.dataset.stickerId;
      if (stickerId) {
        const length = stickerToken(stickerId).length;
        if (remaining < length) {
          found = { node, offset: index };
          return;
        }
        remaining -= length;
        continue;
      }

      const tag = String(child.tagName || '').toUpperCase();
      if (tag === 'DIV' || tag === 'P') {
        const only = child.childNodes || [];
        const isPlaceholder =
          only.length === 1 && String(only[0].tagName || '').toUpperCase() === 'BR';
        if (index > 0) {
          // 块边界换行占一个字符；吃完正好落到 0 ⇒ 光标在本块行首
          remaining -= 1;
          if (remaining <= 0) {
            walk(child);
            if (!found) found = { node: child, offset: 0 };
            return;
          }
        }
        // 空块的占位 <br> 不参与计数，别递归进去多算一个换行
        if (!isPlaceholder) walk(child);
        continue;
      }
      if (tag === 'BR') {
        if (remaining <= 0) {
          found = { node, offset: index };
          return;
        }
        remaining -= 1;
        continue;
      }
      walk(child);
    }
  };

  walk(root);
  return found;
}

const stickerNode = (node) =>
  node && node.nodeType === 1 && node.dataset && node.dataset.stickerId ? node : null;

/**
 * 光标紧贴着的表情图（Backspace 看前一个 / Delete 看后一个）。
 *
 * 为什么需要它：点一张 `contenteditable=false` 的 <img>，浏览器既不选中它、
 * 也不把光标落到它旁边（Chromium / WebKit 实测都一样），所以按删除键要一路删
 * 到它才生效（实测 7 次）。组件用这个判定，在键按下时直接删掉整张图。
 *
 * @param {{ startContainer: any, startOffset: number } | null} range 折叠选区
 * @param {'before' | 'after'} direction
 * @returns {any | null} 命中的表情 <img> 节点，没有则 null
 */
export function stickerNeighborOfCaret(range, direction) {
  if (!range) return null;
  const container = range.startContainer;
  const offset = range.startOffset;
  if (!container) return null;

  if (container.nodeType === 3) {
    if (direction === 'before') {
      if (offset > 0) return null;
      return stickerNode(container.previousSibling);
    }
    if (offset < String(container.nodeValue || '').length) return null;
    return stickerNode(container.nextSibling);
  }

  const nodes = container.childNodes || [];
  const neighbor = direction === 'before' ? nodes[offset - 1] : nodes[offset];
  return stickerNode(neighbor);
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
