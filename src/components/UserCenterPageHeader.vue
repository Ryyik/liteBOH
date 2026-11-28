<template>
  <BohNavHeader
    :title="title"
    :back-label="backLabel"
    :show-back="showBack"
    :max-width="maxWidth"
    @back="$emit('back', $event)"
  >
    <template #actions><slot name="actions"></slot></template>
  </BohNavHeader>
</template>

<script setup>
import BohNavHeader from '@/components/ui/BohNavHeader.vue';

/**
 * ⛔ 已退役为薄壳（plans/045 B2b，2026-11-28）——真源在 `components/ui/BohNavHeader.vue`。
 *
 * 视觉与 props API 逐项等值（--user-center-* 变量钩子由 BohNavHeader 原样承接），
 * 15 个域内宿主**零改动自动迁移**。新代码禁止再 import 本文件，直接用 BohNavHeader；
 * 本壳随宿主逐步直迁后删除（防回潮守卫锁「必须转发」这条事实）。
 */
defineProps({
  title: {
    type: String,
    required: true,
  },
  backLabel: {
    type: String,
    default: '返回',
  },
  showBack: {
    type: Boolean,
    default: true,
  },
  maxWidth: {
    type: String,
    default: '1400px',
  },
});

defineEmits(['back']);
</script>

<style scoped>
/* 样式已全量上移 BohNavHeader；这里不再有任何页头视觉 */
</style>
