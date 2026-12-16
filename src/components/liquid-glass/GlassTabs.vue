<template>
  <span ref="root" class="glass-tabs" :class="{ 'is-ready': ready }">
    <slot v-if="!ready" />
    <span ref="anchor" class="glass-tabs__mount" />
  </span>
</template>

<script setup>
/**
 * 官方 GlassTabs（分段 + 滑动液态透镜）的 Vue 挂载壳。
 * 回退：?glass=0 / 未布局 / 加载失败时渲染宿主插槽里的原分段实现。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  /** [{ key | id | value, label, disabled? }] */
  options: { type: Array, required: true },
  modelValue: { type: String, default: '' },
  ariaLabel: { type: String, default: '视图' },
  orientation: { type: String, default: 'horizontal' },
  size: { type: String, default: 'md' },
  name: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

const valueOf = (option) => String(option.value ?? option.key ?? option.id ?? '');
const labelOf = (option) => option.label ?? option.title ?? '';

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Tabs } = element;
  reactRoot.render(
    h(Tabs, {
      options: props.options.map((option) => ({
        value: valueOf(option),
        label: labelOf(option),
        disabled: !!option.disabled,
      })),
      value: props.modelValue,
      onValueChange: (next) => emit('update:modelValue', next),
      'aria-label': props.ariaLabel,
      orientation: props.orientation,
      size: props.size,
      name: props.name || undefined,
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
      import('@/components/liquid-glass/glass-tabs'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = { createElement: React.createElement, Tabs: mod.GlassTabs };
    host.style.display = 'inline-flex';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassTabs = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[glass-tabs] 官方分段未启用，保留原实现', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [
    props.options,
    props.modelValue,
    props.size,
    props.orientation,
    props.ariaLabel,
    themeRef.value,
  ],
  () => render(),
  { deep: true },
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
.glass-tabs {
  display: inline-flex;
  min-width: 0;
}

.glass-tabs__mount {
  display: inline-flex;
  line-height: 0;
}
</style>
