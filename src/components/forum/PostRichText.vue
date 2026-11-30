<script setup>
/**
 * PostRichText — 把带表情 token 的纯文本渲染成「文字 + 表情图」。
 *
 * 存在的唯一理由：**不给 token 用 `v-html`**。token 来自用户输入，拼 HTML 就是 XSS；
 * 这里全部走插值（`{{ }}` / `<img :src>`），文本段原样成文本节点。
 *
 * 表情图**不判断是否已下载**：正文里的图由 `<img loading="lazy">` 单独取，
 * 读到哪张下哪张（单张 ≤ 76KB）。「主动下载」管的是**面板**（选表情那一步），
 * 不是阅读 —— 否则别人发的表情在没下载的人眼里全变成占位方块。
 *
 * 落点是 `<p>`（detail 正文/评论）或 `<div>`（其它容器），由 `tag` 决定；
 * 宿主传进来的 class 会合并到根节点上（单根，attribute fallthrough）。
 */
import { computed } from 'vue';
import { hasStickerToken, parseStickerText } from '@/utils/sticker-token.js';

const props = defineProps({
  text: { type: String, default: '' },
  tag: { type: String, default: 'div' },
});

const segments = computed(() => {
  const source = String(props.text ?? '');
  if (!hasStickerToken(source)) return [{ type: 'text', value: source }];
  return parseStickerText(source);
});
</script>

<template>
  <component :is="tag">
    <template v-for="(segment, index) in segments" :key="index">
      <img
        v-if="segment.type === 'sticker'"
        class="rich-sticker"
        :src="segment.src"
        :alt="`表情 ${segment.id}`"
        width="96"
        height="96"
        loading="lazy"
        decoding="async"
      />
      <template v-else>{{ segment.value }}</template>
    </template>
  </component>
</template>

<style scoped>
/* 尺寸用 clamp：竖屏 390 时约 66px，横屏/桌面封顶 88px。
   不做到 96+ 的原因：行内大图会把行盒撑到 3~5 倍，一段话里有三四个表情时
   行距忽大忽小，读起来像排版坏了（2026-11-30 实测 82px 版）。 */
.rich-sticker {
  display: inline-block;
  width: clamp(64px, 17vw, 88px);
  height: auto;
  vertical-align: middle;
  margin: 2px 2px;
  /* 透明底素材，不加边框/圆角 —— 圆角会切掉胡须和尾巴尖 */
  user-select: none;
  -webkit-user-drag: none;
}

@media (prefers-reduced-motion: reduce) {
  /* 动图在减少动效下没有静态兜底（正文体积优先），至少不做额外过渡 */
  .rich-sticker {
    transition: none;
  }
}
</style>
