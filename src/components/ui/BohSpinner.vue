<script setup>
import { computed } from 'vue';

/**
 * BohSpinner — 全站唯一加载旋转环（plans/045 B1，2026-11-28）
 *
 * 视觉口径 = 原 `.mini-spinner`（18px / 2px 边 / 0.8s linear infinite），
 * 但轨道色由 **currentColor 派生**（color-mix 12%）：
 * 宿主只要设 color（多数场景继承文字色），亮暗自动翻转，不需要再写
 * `[data-theme='dark']` 覆盖 —— 旧实现那份暗色 !important 覆盖就此退休。
 *
 * @example
 * <BohSpinner v-if="loading" />
 * <BohSpinner :size="14" style="color:#fff" />  <!-- 深底按钮里 -->
 */
const props = defineProps({
  /** 直径 px；14 = 按钮内联 / 18 = 既有 mini-spinner 档 / 24 = 独占区块 */
  size: { type: Number, default: 18 },
  /** 无障碍名（role=status 的可读内容）；传空串 = 纯装饰（aria-hidden） */
  label: { type: String, default: '' },
});

const style = computed(() => ({ '--boh-spinner-size': `${props.size}px` }));
</script>

<template>
  <span
    class="boh-spinner"
    :style="style"
    role="status"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
  ></span>
</template>

<style scoped>
.boh-spinner {
  display: inline-block;
  width: var(--boh-spinner-size, 18px);
  height: var(--boh-spinner-size, 18px);
  border-radius: 50%;
  /* 轨道：不支持 color-mix 的引擎先落回中性灰，支持的引擎按文字色派生（暗色自动） */
  border: 2px solid rgba(0, 0, 0, 0.1);
  border-color: color-mix(in srgb, currentColor 12%, transparent);
  border-top-color: currentColor;
  /* 全站唯一 spin keyframes：0.8s linear 是原 mini-spinner 的既有口径 */
  animation: boh-spin 0.8s linear infinite;
}

@keyframes boh-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .boh-spinner {
    /* 弱动效退成静止高亮环：状态语义（加载中）还在，但不闪转 */
    animation: none;
  }
}
</style>
