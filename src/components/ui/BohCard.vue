<script setup>
/**
 * BohCard — 卡片 DOM 边界与渐进迁移薄壳（plans/045 D2）。
 *
 * 默认档只补全站液态玻璃材质与轻微悬停抬升；preserve 档不套任何 kit 类，
 * 宿主 class / style / 事件与既有视觉保持权威。两档都直接以 article 为根，
 * 不增加包装 DOM，默认槽原样落在根内。
 */
defineOptions({ inheritAttrs: false });

defineProps({
  /** 渐进迁移档：保留原生 article 与宿主视觉，不挂 boh-card / liquid-glass */
  preserve: { type: Boolean, default: false },
});
</script>

<template>
  <article v-if="preserve" v-bind="$attrs">
    <slot />
  </article>
  <article v-else class="boh-card liquid-glass" v-bind="$attrs">
    <slot />
  </article>
</template>

<style scoped>
.boh-card {
  color: var(--liquid-text-primary);
  border-radius: var(--liquid-radius-md);
  transition: transform var(--duration-fast) var(--ease-out);
}

@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .boh-card:hover {
    transform: translateY(-2px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .boh-card {
    transform: none;
    transition: none;
  }
}
</style>
