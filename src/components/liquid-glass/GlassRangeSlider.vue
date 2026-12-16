<template>
  <span ref="root" class="glass-range-slider" :class="{ 'is-ready': ready }">
    <slot v-if="!ready">
      <input
        class="glass-range-slider__fallback"
        type="range"
        :value="modelValue"
        :min="min"
        :max="max"
        :step="step"
        :aria-label="ariaLabel || label || undefined"
        :name="name || undefined"
        @input="onFallbackInput"
        @change="onFallbackChange"
      />
    </slot>
    <span ref="anchor" class="glass-range-slider__mount" />
  </span>
</template>

<script setup>
/**
 * 官方 RangeSlider（液态玻璃滑杆 + 滚轮数字）的 Vue 挂载壳。
 * 回退：?glass=0 / 加载失败时保留原生 range input。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  modelValue: { type: Number, default: 0 },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  step: { type: Number, default: 1 },
  label: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  showValue: { type: Boolean, default: false },
  showLabel: { type: Boolean, default: false },
  color: { type: String, default: '' },
  size: { type: String, default: 'md' },
  startIcon: { type: String, default: 'none' },
  endIcon: { type: String, default: 'none' },
  name: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'change']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

const onFallbackInput = (event) => {
  emit('update:modelValue', Number(event.target.value));
};

const onFallbackChange = (event) => {
  const value = Number(event.target.value);
  emit('update:modelValue', value);
  emit('change', value);
};

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Slider } = element;
  reactRoot.render(
    h(Slider, {
      value: props.modelValue,
      onChange: (next) => {
        const value = Number(next);
        emit('update:modelValue', value);
        emit('change', value);
      },
      min: props.min,
      max: props.max,
      step: props.step,
      label: props.showLabel ? props.label : '',
      showValue: props.showValue,
      color: props.color || undefined,
      size: props.size,
      startIcon: props.startIcon,
      endIcon: props.endIcon,
      name: props.name || undefined,
      theme: themeRef.value === 'dark' ? 'dark' : 'light',
    }),
  );
};

async function boot() {
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  const host = anchor.value;
  if (!host) return;
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/controls/RangeSlider'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = { createElement: React.createElement, Slider: mod.RangeSlider };
    host.style.display = 'block';
    host.style.width = '100%';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassRangeSlider = '';
    mountEl.style.display = 'block';
    mountEl.style.width = '100%';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV)
      console.warn('[glass-range-slider] 官方滑杆未启用，保留原生 range', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [
    props.modelValue,
    props.min,
    props.max,
    props.step,
    props.label,
    props.showValue,
    props.showLabel,
    props.color,
    props.size,
    props.startIcon,
    props.endIcon,
    themeRef.value,
  ],
  () => render(),
);

onBeforeUnmount(() => {
  disposed = true;
  reactRoot?.unmount();
  reactRoot = null;
  element = null;
  ready.value = false;
});
</script>

<style scoped>
.glass-range-slider {
  display: block;
  width: 100%;
  min-width: 0;
}

.glass-range-slider__mount {
  display: block;
  width: 100%;
  line-height: 0;
}

.glass-range-slider__mount :deep(> span) {
  width: 100%;
}

.glass-range-slider__fallback {
  width: 100%;
  accent-color: var(--boh-accent, #0071e3);
}
</style>
