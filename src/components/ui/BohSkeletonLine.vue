<script setup>
import './skeleton.css';

/**
 * BohSkeletonLine — 文本行占位条（plans/045 B1）
 *
 * shimmer 动画与配色真源在 ./skeleton.css（全站唯一 keyframes），
 * 本组件只定几何：默认 12px 高、全宽、6px 圆角 = 正文行档。
 *
 * @example
 * <BohSkeletonLine width="42%" />
 * <BohSkeletonLine :height="14" width="30%" />
 */
defineProps({
  /** 行宽（CSS 长度或百分比） */
  width: { type: String, default: '100%' },
  /** 行高 px */
  height: { type: Number, default: 12 },
});
</script>

<template>
  <span
    class="boh-skeleton boh-skeleton-line"
    :style="{ width, height: `${height}px` }"
    aria-hidden="true"
  ></span>
</template>

<style scoped>
.boh-skeleton-line {
  display: block;
  border-radius: 6px;
}
</style>
