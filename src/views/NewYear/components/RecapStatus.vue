<script setup>
/**
 * 回顾屏的加载 / 失败状态块。
 * 加载：一条 1px 扫描线（无彩色圆点）；失败：可读错误 + 1px 线框「重试」出口。
 */
defineProps({
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
});

defineEmits(['retry']);
</script>

<template>
  <div v-if="loading" class="ny-recap-state ny-recap-state--loading" role="status">
    <span class="ny-loading-line" aria-hidden="true"></span>
    <p class="ny-recap-state-detail">正在翻阅 2026…</p>
  </div>
  <div v-else-if="error" class="ny-recap-state ny-recap-state--error" role="alert">
    <p class="ny-recap-state-title">回顾暂时没赶上</p>
    <p class="ny-recap-state-detail">{{ error }}</p>
    <button type="button" class="ny-btn ny-btn--line" @click="$emit('retry')">重试</button>
  </div>
</template>
