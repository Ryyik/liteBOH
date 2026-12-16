<script setup>
/**
 * 回顾屏的加载 / 失败状态块。
 * 失败时不渲染 0 值数字，给可读错误与「重试」出口；重试由父级重新拉接口。
 */
defineProps({
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
});

defineEmits(['retry']);
</script>

<template>
  <div v-if="loading" class="ny-recap-state ny-recap-state--loading" role="status">
    <span class="ny-loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <p class="ny-recap-state-detail">正在翻阅 2026…</p>
  </div>
  <div v-else-if="error" class="ny-recap-state ny-recap-state--error" role="alert">
    <p class="ny-recap-state-title">回顾暂时没赶上</p>
    <p class="ny-recap-state-detail">{{ error }}</p>
    <button type="button" class="ny-btn ny-btn--ghost" @click="$emit('retry')">重试</button>
  </div>
</template>
