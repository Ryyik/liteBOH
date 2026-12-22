<!--
  液态玻璃「透镜」（Vue 壳，官方 glass-lens.tsx）—— 官方文档 https://liquidglass.onemorethink.dev

  官方文档对它的定位就是**给你自己的 tabs 用**：
    "GlassLens puts the travelling lens on your own tabs (Radix Tabs, a radiogroup)."
  所以它比 GlassTabs 便宜得多 —— 不接管 DOM、不接管键盘/ARIA，只在容器里画一层玻璃：
  选中项变化时，透镜从旧项出发、中途膨成清晰玻璃、落到新项；按住会就地开镜。

  用法（宿主是 tablist / radiogroup 容器）：
    <div class="my-filter" role="tablist">
      <GlassLensSurface :value="current" />
      <button role="tab" :aria-selected="..." :class="{ active }">
        <span v-if="active" data-glass-highlight class="my-filter__hl" aria-hidden="true" />
        <span class="my-filter__label">{{ label }}</span>
      </button>
    </div>

  ⚠️ 契约（官方，别改）：
  1. 宿主里每个选项带 `role="tab"`（或 radio）；
  2. 选中项内部有一个 `data-glass-highlight` 的元素 —— 它的**背景色就是透镜色**、
     它的**圆角就是透镜圆角**（`999px` 走胶囊，`8px` 走圆角矩形）；
  3. 透镜可见期间宿主会被写上：
       `data-glass-moving`    → 请把高亮元素隐藏（官方用 [[data-glass-moving]_&]:opacity-0）
       `data-glass-traveling` → 选中项的文字按「未选中」画，玻璃底下才读得出来
  4. 无 WebGL2 / reduced-motion：高亮直接跳，不画玻璃（官方行为，天然兜底）。

  与 GlassSurface 的差别：这里**不**给宿主挂 `data-glass-engine/ready` ——
  透镜不替换宿主背景（轨道的底色/描边仍归 CSS），只往容器里加一张 z-30 的画布。
-->
<template>
  <span ref="anchorRef" class="glass-lens-anchor" aria-hidden="true" />
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  /** 当前选中项；任何变化都会让透镜滑过去（null = 没有选中） */
  value: { type: [String, Number], default: null },
  /** 关掉：高亮原地跳，不画玻璃 */
  disabled: { type: Boolean, default: false },
});

const anchorRef = ref(null);

/** 动态 import 一次、全站复用（React + 透镜本体；?glass=0 时完全不加载） */
let kit = null;
/** 官方组件引用（模块级单份，与 GlassSurface 同规矩：不挂 window） */
let LensComponent = null;
/**
 * ⚠️ portal 的**组件类型必须稳定**：每次 render 新建一个箭头函数会让 React 认为换了组件类型，
 * 整棵子树重挂载 —— 透镜动画会归零、监听器重加，切一次 tab 就闪一次。
 */
let LensPortal = null;

let host = null;
let root = null;
let rootEl = null;
let React = null;
let ReactDOM = null;
let disposed = false;
let resizeObserver = null;

const loadKit = () => {
  kit ||= Promise.all([
    import('react'),
    import('react-dom'),
    import('react-dom/client'),
    import('./glass-lens.tsx'),
  ]);
  return kit;
};

const isLaidOut = () =>
  !!host && host.isConnected && host.offsetWidth >= 2 && host.offsetHeight >= 2;

function renderInto() {
  if (!root || !LensPortal) return;
  root.render(
    React.createElement(LensPortal, { value: props.value, disabled: props.disabled, host }),
  );
}

async function mountLens() {
  if (disposed || !host) return;
  const hostEl = host;
  const [{ createElement }, reactDom, { createRoot }, lensMod] = await loadKit();
  if (disposed || host !== hostEl) return;

  React = { createElement };
  ReactDOM = reactDom;
  LensComponent = lensMod.GlassLens || lensMod.default;

  rootEl = document.createElement('div');
  rootEl.setAttribute('data-glass-root', '');
  rootEl.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.appendChild(rootEl);
  root = createRoot(rootEl);

  LensPortal ||= (p) =>
    ReactDOM.createPortal(
      React.createElement(LensComponent, { value: p.value, disabled: p.disabled }),
      p.host,
    );

  renderInto();
}

async function boot() {
  if (props.disabled) return;
  if (new URLSearchParams(location.search).get('glass') === '0') {
    if (import.meta.env.DEV) console.info('[glass] ?glass=0 → 本页不挂玻璃透镜');
    return;
  }

  host = anchorRef.value?.parentElement;
  if (!host || host.classList.contains('glass-off')) return;

  /* 透镜用 canvas.parentElement 当 root 量选项，宿主必须是定位元素；画布 z-30 也靠
     isolation 关在宿主里（否则会压过页面其它浮层）。 */
  const cs = getComputedStyle(host);
  if (cs.position === 'static') {
    host.dataset.glassPos = 'added';
    host.style.position = 'relative';
  }
  host.setAttribute('data-glass-lens', '1');

  if (isLaidOut()) {
    void mountLens();
    return;
  }
  resizeObserver = new ResizeObserver(() => {
    if (!isLaidOut()) return;
    resizeObserver?.disconnect();
    resizeObserver = null;
    void mountLens();
  });
  resizeObserver.observe(host);
}

onMounted(boot);

/* flush: 'post'：等宿主（Vue 渲染的 tab 高亮）DOM 落定后再把新 value 交给官方透镜。
   默认 pre 会在父层 patch 之前触发 React 的 sync(true)，量到的仍是旧高亮 ⇒
   `same` 直接 return，切换时透镜不动（表现为「没有透镜滑过来的动画」）。 */
watch(
  () => [props.value, props.disabled],
  () => renderInto(),
  { flush: 'post' },
);

onBeforeUnmount(() => {
  disposed = true;
  resizeObserver?.disconnect();
  resizeObserver = null;
  try {
    root?.unmount();
  } catch {
    /* React 已卸载 */
  }
  rootEl?.remove();
  if (host) {
    host.removeAttribute('data-glass-lens');
    if (host.dataset.glassPos === 'added') {
      host.style.position = '';
      delete host.dataset.glassPos;
    }
  }
  root = null;
  rootEl = null;
  host = null;
});
</script>

<style>
/* 锚点不参与布局 */
.glass-lens-anchor {
  display: none;
}

/* 宿主：定位 + 关住 z-30 的画布（透镜自己写 position/pointer-events） */
[data-glass-lens='1'] {
  position: relative;
  isolation: isolate;
  -webkit-tap-highlight-color: transparent;
}

/* 官方契约：透镜可见期间隐藏高亮元素（等价官方 [[data-glass-moving]_&]:opacity-0）。
   各个宿主的选中底色都挂在 [data-glass-highlight] 上，所以这一条能一次覆盖所有宿主。 */
[data-glass-lens='1'][data-glass-moving] [data-glass-highlight] {
  opacity: 0;
}
</style>
