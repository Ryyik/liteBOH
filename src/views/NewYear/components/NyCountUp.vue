<script setup>
/**
 * 新年页数字滚动：非激活态保持终值（不闪空值）；进入激活态时从 0 滚到目标值；
 * reduce-motion 直接给终值。
 */
import { onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps({
  to: { type: Number, default: 0 },
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  delay: { type: Number, default: 0 },
  duration: { type: Number, default: 1300 },
});

const display = ref(Math.max(0, Number(props.to) || 0));
let raf = 0;

const stop = () => {
  cancelAnimationFrame(raf);
  raf = 0;
};

const run = () => {
  stop();
  const target = Math.max(0, Number(props.to) || 0);
  if (props.reduce) {
    display.value = target;
    return;
  }
  display.value = 0;
  const startAt = performance.now() + Math.max(0, props.delay);
  const step = (now) => {
    if (now < startAt) {
      raf = requestAnimationFrame(step);
      return;
    }
    const p = Math.min(1, (now - startAt) / Math.max(1, props.duration));
    const eased = 1 - Math.pow(1 - p, 3);
    display.value = Math.round(target * eased);
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
};

watch(
  () => [props.active, props.to],
  () => {
    if (!props.active) {
      stop();
      display.value = Math.max(0, Number(props.to) || 0);
      return;
    }
    run();
  },
  { immediate: true },
);

onBeforeUnmount(stop);
</script>

<template>
  <span class="ny-count">{{ display.toLocaleString('en-US') }}</span>
</template>
