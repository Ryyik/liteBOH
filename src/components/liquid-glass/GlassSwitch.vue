<template>
  <span ref="root" class="glass-switch" :class="{ 'is-ready': ready }">
    <!-- 兜底形态：玻璃没起来（?glass=0 / 无 WebGL2 / 模块加载失败）时保持原来的 CSS 开关 -->
    <slot v-if="!ready" />
    <span ref="anchor" class="glass-switch__mount" />
  </span>
</template>

<script setup>
/**
 * 官方液态玻璃开关（GlassSwitch）的 Vue 挂载壳。
 *
 * 与 GlassSurface 同一套规矩：
 * · React 只在**真要用**时才加载（`?glass=0`、0×0 不加载）；
 * · 宿主宽度由官方尺寸决定（md = 28px 高 / 约 64px 宽），比原来的 48×28 宽 16px；
 * · 加载失败 / 无 WebGL2 时**不报错、不占位**，回落到 slot 里的原开关。
 *
 * `controls/Switch.tsx` 是官方原版（MIT，逐字节），它自己带 role/键盘/隐藏 input，
 * 所以外壳不额外给 aria —— 给了反而会多一层。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  checked: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  /** 官方控件的配色档；跟随本仓 [data-theme] */
  theme: { type: String, default: 'light' },
  size: { type: String, default: 'md' },
  label: { type: String, default: '' },
});
const emit = defineEmits(['change']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);

let host = null;
let reactRoot = null;
let element = null; // { createElement, Switch }
let disposed = false;

/** 把最新 props 画进 React（同类型 element ⇒ reconcile，不会重挂载动画） */
const render = () => {
  if (!reactRoot || !element) return;
  const { createElement, Switch } = element;
  reactRoot.render(
    createElement(Switch, {
      checked: props.checked,
      disabled: props.disabled,
      theme: props.theme,
      size: props.size,
      label: props.label,
      // 官方控件在 pointerup 时自己切换；键盘/点击走这里
      onChange: (next) => emit('change', next),
    }),
  );
};

async function boot() {
  /* 刻意**不**按 disabled 跳过：官方控件自带 disabled 形态（opacity-40 + 不可点）。
     跳过会让「保存中的开关」当场退回另一种形状（CSS 开关），保存完再变回来 ——
     肉眼是一次形状闪烁。disabled 是常态外观，不是「不值得加载」。 */
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  host = anchor.value;
  if (!host) return;
  /* 用**外层**那个 span 量可见性：内层 mount 是空节点，永远 0×0（2026-12-10 踩过：
     按 mount 量会把闸门判成「未布局」，开关就永远停在兜底形态）。 */
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) return; // 真·未布局（隐藏 tab）不加载

  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/controls/Switch'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = { createElement: React.createElement, Switch: mod.Switch };
    // 官方组件自己就是那个圆角按钮，外壳只给一个定位用的容器
    host.style.position = 'relative';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassSwitch = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[glass-switch] 官方开关未启用，保留原开关', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [props.checked, props.disabled, props.theme, props.size],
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
.glass-switch {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

/* 挂载点本身是 inline-flex 的 React 根；若按普通行内盒参与基线排版，
   父级行高会把 28px 开关撑成 37px（设置行随之变 49px）。 */
.glass-switch__mount {
  display: inline-flex;
  align-items: center;
  line-height: 0;
}
</style>
