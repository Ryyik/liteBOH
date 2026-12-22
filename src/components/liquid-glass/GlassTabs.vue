<template>
  <span ref="root" class="glass-tabs" :class="{ 'is-ready': ready }">
    <slot v-if="!ready" />
    <span ref="anchor" class="glass-tabs__mount" />
  </span>
</template>

<script setup>
/**
 * 官方 GlassTabs（分段 + 滑动液态透镜）的 Vue 挂载壳。
 * 官方文档：https://liquidglass.onemorethink.dev （上游与许可见同目录 UPSTREAM.md）
 * 回退：?glass=0 / 未布局 / 加载失败时渲染宿主插槽里的原分段实现。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  /** [{ key | id | value, label, iconSvg?, 'aria-label'?, disabled? }] */
  options: { type: Array, required: true },
  modelValue: { type: String, default: '' },
  ariaLabel: { type: String, default: '视图' },
  orientation: { type: String, default: 'horizontal' },
  size: { type: String, default: 'md' },
  name: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'ready']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;
let layoutObserver = null;

const valueOf = (option) => String(option.value ?? option.key ?? option.id ?? '');
const labelOf = (option) => option.label ?? option.title ?? '';
/* iconSvg 是底栏导航图标序列化后的 SVG 字符串（单一真源），转成 React 节点喂给
   官方 option.icon；官方会把 icon 包在相对定位的 span 里并按 [&_svg]:size-4 控尺寸。 */
const iconOf = (h, option) => {
  if (option.iconImg) {
    return h('img', {
      src: option.iconImg,
      alt: '',
      draggable: false,
      style: { display: 'block', objectFit: 'cover' },
    });
  }
  return option.iconSvg
    ? h('span', { dangerouslySetInnerHTML: { __html: option.iconSvg } })
    : undefined;
};

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Tabs } = element;
  reactRoot.render(
    h(Tabs, {
      options: props.options.map((option) => ({
        value: valueOf(option),
        label: labelOf(option),
        icon: iconOf(h, option),
        'aria-label': option['aria-label'] || option.ariaLabel || undefined,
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

const clearLayoutObserver = () => {
  layoutObserver?.disconnect();
  layoutObserver = null;
};

/** 宿主在挂载时可能还是隐藏态（例如横屏左栏在竖屏窗口里 display:none）——
   等它真正有布局再挂载，旋转到横屏后不会永远停在兜底插槽。 */
const watchForLayout = () => {
  const el = root.value || anchor.value;
  if (!el || typeof ResizeObserver !== 'function') return;
  clearLayoutObserver();
  layoutObserver = new ResizeObserver(() => {
    const rect = (root.value || anchor.value)?.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return;
    clearLayoutObserver();
    void boot();
  });
  layoutObserver.observe(el);
};

async function boot() {
  if (disposed || ready.value || reactRoot) return;
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  const host = anchor.value;
  if (!host) return;
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) {
    watchForLayout();
    return;
  }
  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/glass-tabs'),
      import('react-dom/client'),
    ]);
    if (disposed || reactRoot) return;
    element = { createElement: React.createElement, Tabs: mod.GlassTabs };
    host.style.display = 'inline-flex';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassTabs = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
    emit('ready');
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
  clearLayoutObserver();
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
