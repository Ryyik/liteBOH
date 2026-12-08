<script setup>
/**
 * StickerRichInput — 能「把表情画在字中间」的输入框。
 *
 * 为什么不继续用 `<textarea>`：textarea 里只能有字符，`[[cat:07]]` 永远是原码，
 * 用户看不到自己挑的是哪只猫。contenteditable 里可以放真实 `<img>`，
 * 而存库口径**不变**（序列化回 token），所以数据库、渲染层、字数口径都不用动。
 *
 * 四条硬规矩：
 *   ① **只在外部值变化时重建 DOM**。自己输入触发的 `update:modelValue` 回流会
 *      把光标打回行首（中文输入法尤其明显）；`lastValue` 比对就是拦这个的。
 *   ② 组合输入（IME）期间不序列化、不重建：候选词窗口会被拆掉。
 *   ③ 粘贴只收 `text/plain`，且**再解析一次 token** —— 从别处粘回来的 `[[cat:07]]`
 *      照样变成猫，而不是一串方括号。
 *   ④ Enter 统一由本组件插入 `\n`（配 `white-space: pre-wrap`），
 *      不交给浏览器 —— 它会塞 `<div>` / `<br>`，序列化后变成两个换行。
 *
 * 对外只暴露四个方法：`insertSticker(id)` / `insertText(text)` / `focus()` /
 * `replaceBeforeCaret(count, text)`（@ 提及用）。宿主不需要知道光标下标。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { stickerAnimatedUrl } from '@/config/sticker-pack.js';
import {
  richInputPointAt,
  richInputSegments,
  serializeRichInput,
  stickerNeighborOfCaret,
} from '@/utils/rich-input-text.js';

const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  /** 只读（整理中）：保留内容，不接受输入 */
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  ariaLabel: { type: String, default: '' },
  /** false ⇒ Enter 只 emit('enter')（评论框「回车发送」），Shift+Enter 仍是换行 */
  newlineOnEnter: { type: Boolean, default: true },
});

const emit = defineEmits([
  'update:modelValue',
  'input',
  'focus',
  'blur',
  'click',
  'keyup',
  'enter',
]);

const editorRef = ref(null);
const isEmpty = ref(!String(props.modelValue || ''));
let composing = false;
let lastValue = String(props.modelValue || '');
/**
 * 最后一次落在框内的选区。
 * 点「表情」按钮的瞬间框就失焦了，浏览器的选区虽然还在，但 `select` 已经不在框内；
 * 而且一旦重新 `focus()`，Chrome 会把光标丢到行首 —— 所以必须在**失焦之前**
 * 把 Range 克隆下来，插入时优先用它，句中插猫才不会跑到行首/末尾。
 */
let savedRange = null;

const createStickerNode = (id) => {
  const img = document.createElement('img');
  img.src = stickerAnimatedUrl(id);
  img.alt = `表情 ${id}`;
  img.dataset.stickerId = id;
  img.className = 'rich-input__sticker';
  img.setAttribute('contenteditable', 'false');
  img.setAttribute('draggable', 'false');
  return img;
};

/**
 * 字符串 → 子节点（文本段是文本节点，表情段是 `<img>`）。
 *
 * 换行留作文本里的 `\n`（配 `white-space: pre-wrap`）。**不要**在这里拆成 `<br>`：
 * 末尾的 `<br>` 之后放光标，Chrome 会把下一个字插到它前面（实测）。
 * 键盘回车走浏览器原生行为（div / br），由序列化统一归一成 `\n`。
 */
const buildNodes = (text) => {
  const nodes = [];
  for (const segment of richInputSegments(text)) {
    if (segment.type === 'sticker') {
      nodes.push(createStickerNode(segment.id));
    } else if (segment.value) {
      nodes.push(document.createTextNode(segment.value));
    }
  }
  return nodes;
};

const rebuild = (text) => {
  const el = editorRef.value;
  if (!el) return;
  el.textContent = '';
  for (const node of buildNodes(text)) el.appendChild(node);
  // DOM 重建后旧 Range 指向已删除的节点，必须丢掉
  savedRange = null;
  isEmpty.value = !String(text ?? '').trim() && !el.querySelector('.rich-input__sticker');
};

const sync = () => {
  if (composing) return;
  const el = editorRef.value;
  if (!el) return;
  /* 末尾的换行要吃掉：Chrome 回车后除了真换行，还会补一个「占位换行」让光标
     有落脚点（实测一次 Shift+Enter 得到两个 `\n`），存进库里就是尾巴上多空行。
     只裁尾部 —— 段落中间的换行是用户的真实排版。 */
  const value = serializeRichInput(el).replace(/\n+$/, '');
  isEmpty.value = !value.trim() && !el.querySelector('.rich-input__sticker');
  if (value === lastValue) return;
  lastValue = value;
  emit('update:modelValue', value);
  emit('input', value);
};

/** 光标若不在本框内，返回 null（点了别处的按钮就是这种情况） */
const caretRange = () => {
  const el = editorRef.value;
  if (!el || typeof window === 'undefined') return null;
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;
  return range;
};

const placeCaretAtEnd = () => {
  const el = editorRef.value;
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
};

const caretAfter = (node) => {
  const range = document.createRange();
  range.setStartAfter(node);
  range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
};

/** 删掉一张表情：连它后面那个自动补的空格一起收，再把光标落回删除处 */
const removeStickerNode = (img) => {
  const parent = img.parentNode;
  if (!parent) return;
  const index = Array.prototype.indexOf.call(parent.childNodes, img);
  const next = img.nextSibling;
  img.remove();
  // 插入时补的那个空格一起收掉，避免留下双空格
  if (next && next.nodeType === 3 && String(next.nodeValue).startsWith(' ')) {
    next.nodeValue = next.nodeValue.slice(1);
  }
  const range = document.createRange();
  range.setStart(parent, Math.min(index, parent.childNodes.length));
  range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
};

/**
 * 点中表情图：整张选中，让「点猫 → 按删除」一次生效。
 * 浏览器对 contenteditable 里的 <img> 既不选中、也不把光标落到旁边（实测 Chromium /
 * WebKit 都如此），所以这里主动 selectNode，并阻止默认那个不可靠的落点。
 */
const onMousedown = (event) => {
  const target = event.target;
  if (!target || target.nodeType !== 1 || !(target.dataset && target.dataset.stickerId)) return;
  event.preventDefault();
  const el = editorRef.value;
  if (el) el.focus();
  const range = document.createRange();
  range.selectNode(target);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
};

/**
 * 在光标处插入节点序列。面板是「点开就失焦」的，所以取不到光标时退到末尾 ——
 * 宁可插在末尾，也不要点了没反应。
 */
const insertNodesAtCaret = (nodes) => {
  const el = editorRef.value;
  if (!el || !nodes.length) return;
  if (props.readonly || props.disabled) return;

  const wasFocused = document.activeElement === el;
  const current = caretRange();
  const restored = savedRange && el.contains(savedRange.startContainer) ? savedRange : null;
  el.focus();
  // 失焦状态下 focus 会重置光标：这时必须用刚才存的 Range，否则会插到行首
  const range = wasFocused ? current : restored || current;
  if (!range) {
    placeCaretAtEnd();
  }
  const target = range || caretRange();
  if (!target) return;
  target.deleteContents();
  const fragment = document.createDocumentFragment();
  nodes.forEach((node) => fragment.appendChild(node));
  const last = nodes[nodes.length - 1];
  target.insertNode(fragment);
  caretAfter(last);
  // 连续选表情时，下一次要从「这一只后面」继续
  rememberRange();
  sync();
};

/** 表情：一张图 + 一个空格（和「插 token 再补空格」的老口径一致） */
const insertSticker = (id) => {
  if (!id) return;
  insertNodesAtCaret([createStickerNode(String(id)), document.createTextNode(' ')]);
};

const insertText = (text) => {
  const value = String(text ?? '');
  if (!value) return;
  insertNodesAtCaret(buildNodes(value));
};

/** 光标前的存库文本（表情按 token 计），@ 提及的匹配就用它 */
const textBeforeCaret = () => {
  const el = editorRef.value;
  const range = caretRange();
  if (!el || !range) return serializeRichInput(el);
  const probe = document.createRange();
  probe.selectNodeContents(el);
  probe.setEnd(range.startContainer, range.startOffset);
  return serializeRichInput(probe.cloneContents());
};

/** 删掉光标前 `count` 个字符，换成 `text`（@ 提及用） */
const replaceBeforeCaret = (count, text) => {
  const el = editorRef.value;
  if (!el || props.readonly || props.disabled) return;
  el.focus();
  const end = caretRange();
  if (!end) return;
  const total = textBeforeCaret().length;
  const start = Math.max(0, total - Math.max(0, Number(count) || 0));
  const startPoint = richInputPointAt(el, start);
  if (!startPoint) return;
  const range = document.createRange();
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(end.startContainer, end.startOffset);
  range.deleteContents();
  const node = document.createTextNode(String(text ?? ''));
  range.insertNode(node);
  caretAfter(node);
  sync();
};

const rememberRange = () => {
  const range = caretRange();
  if (range) savedRange = range.cloneRange();
};

const handleInput = () => {
  if (composing) return;
  rememberRange();
  sync();
};

const onCompositionStart = () => {
  composing = true;
};

const onCompositionEnd = () => {
  composing = false;
  sync();
};

const onKeydown = (event) => {
  if (event.isComposing || event.keyCode === 229) return;

  // Backspace / Delete：光标紧贴表情时一次删掉整张图（否则得一直删到它才生效）
  if (event.key === 'Backspace' || event.key === 'Delete') {
    const range = caretRange();
    if (range && range.collapsed) {
      const target = stickerNeighborOfCaret(range, event.key === 'Backspace' ? 'before' : 'after');
      if (target) {
        event.preventDefault();
        removeStickerNode(target);
        sync();
      }
    }
    return;
  }

  if (event.key !== 'Enter') return;
  if (!props.newlineOnEnter && !event.shiftKey) {
    event.preventDefault();
    emit('enter');
  }
  // 其余情况交给浏览器换行：它自己插的 div/br 带着正确光标，
  // 序列化会把两者归一成换行符（自插换行 / <br> 都会让下一个字插错位置）。
};

const onPaste = (event) => {
  const text = event.clipboardData?.getData('text/plain') ?? '';
  event.preventDefault();
  if (!text) return;
  // 粘贴进来的 token 也变成猫：先按段解析，再统一插入
  insertText(text);
};

const focus = () => {
  const el = editorRef.value;
  if (!el) return;
  el.focus();
  placeCaretAtEnd();
};

onMounted(() => rebuild(props.modelValue));
onBeforeUnmount(() => {
  composing = false;
});

watch(
  () => props.modelValue,
  (value) => {
    const next = String(value ?? '');
    if (next === lastValue) return;
    // IME 组合中不动 DOM（候选词窗口会被拆掉）；等 compositionend 再对齐
    if (composing) return;
    lastValue = next;
    rebuild(next);
  },
);

defineExpose({ insertSticker, insertText, focus, textBeforeCaret, replaceBeforeCaret });
</script>

<template>
  <div
    ref="editorRef"
    class="rich-input"
    :class="{ 'is-empty': isEmpty, 'is-readonly': readonly || disabled }"
    :data-placeholder="placeholder"
    :contenteditable="!readonly && !disabled"
    role="textbox"
    aria-multiline="true"
    :aria-label="ariaLabel || placeholder"
    :aria-disabled="disabled ? 'true' : 'false'"
    :aria-readonly="readonly ? 'true' : 'false'"
    @input="handleInput"
    @mousedown="onMousedown"
    @keydown="onKeydown"
    @paste="onPaste"
    @compositionstart="onCompositionStart"
    @compositionend="onCompositionEnd"
    @focus="emit('focus', $event)"
    @blur="
      rememberRange();
      emit('blur', $event);
    "
    @click="
      rememberRange();
      emit('click', $event);
    "
    @keyup="
      rememberRange();
      emit('keyup', $event);
    "
  ></div>
</template>

<style scoped>
.rich-input {
  position: relative;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  outline: none;
  cursor: text;
}

.rich-input.is-readonly {
  cursor: default;
}

/* 占位符：`:empty` 在 contenteditable 上不可靠（浏览器会先塞 `<br>`），
   所以用状态类 + 绝对定位。`pointer-events: none` 保证点它等于点输入框。 */
.rich-input.is-empty::before {
  content: attr(data-placeholder);
  position: absolute;
  pointer-events: none;
  color: var(--liquid-text-tertiary, #8b9098);
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

/* 表情尺寸跟着字号走（em）：发帖器 16px、评论框 15px、详情页 16px 各自都协调，
   不用给三处各写一份 px。2.9em ≈ 46px（16px 字号）—— 2.1em 那只在手机上
   小到要凑近看，用户 2026-11-30 明确要求放大。 */
.rich-input :deep(.rich-input__sticker) {
  display: inline-block;
  height: 2.9em;
  width: auto;
  margin: 0 3px;
  vertical-align: -0.72em;
  user-select: none;
  -webkit-user-drag: none;
}

@media (prefers-reduced-motion: reduce) {
  .rich-input :deep(.rich-input__sticker) {
    transition: none;
  }
}
</style>
