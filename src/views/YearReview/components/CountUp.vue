<script setup>
/** 数字滚动：进入视口才从 0 滚到目标值；reduce-motion 直接给终值。 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  to: { type: Number, default: 0 },
  duration: { type: Number, default: 1200 },
  reduce: { type: Boolean, default: false },
});

const el = ref(null);
const display = ref(0);
let raf = 0;
let observer = null;
let started = false;

function run() {
  if (started) return;
  started = true;
  if (props.reduce) {
    display.value = props.to;
    return;
  }
  const start = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - start) / props.duration);
    const eased = 1 - Math.pow(1 - p, 3);
    display.value = Math.round(props.to * eased);
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

onMounted(() => {
  if (props.reduce || typeof IntersectionObserver === 'undefined') {
    run();
    return;
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting) {
        run();
        observer?.disconnect();
      }
    },
    { threshold: 0.5 },
  );
  if (el.value) observer.observe(el.value);
});

watch(
  () => props.to,
  (v) => {
    if (started) display.value = v;
  },
);

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  observer?.disconnect();
});
</script>

<template>
  <span ref="el" class="count-up">{{ display.toLocaleString('zh-CN') }}</span>
</template>

<style scoped>
.count-up {
  display: inline-block;
  font-variant-numeric: tabular-nums;
}
</style>
