<script setup>
import './skeleton.css';

/**
 * BohSkeletonBlock — 块面占位（卡片 / 封面 / 统计格）（plans/045 B1）
 *
 * shimmer 动画与配色真源在 ./skeleton.css（全站唯一 keyframes）。
 *
 * @example
 * <BohSkeletonBlock :height="176" :radius="18" />   <!-- 封面带 -->
 * <BohSkeletonBlock :height="44" :radius="12" />    <!-- 统计格 -->
 */
defineProps({
  /** 块宽（CSS 长度或百分比） */
  width: { type: String, default: '100%' },
  /** 块高 px */
  height: { type: Number, default: 80 },
  /** 圆角 px */
  radius: { type: Number, default: 12 },
});
</script>

<template>
  <span
    class="boh-skeleton boh-skeleton-block"
    :style="{ width, height: `${height}px`, borderRadius: `${radius}px` }"
    aria-hidden="true"
  ></span>
</template>

<style scoped>
.boh-skeleton-block {
  display: block;
}
</style>
