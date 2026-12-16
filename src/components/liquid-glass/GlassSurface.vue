<!--
  液态玻璃表面（Vue 壳，原版 React 组件）

  用途：把一个**已有的**元素现有背景换成 WebGL2 液态玻璃，不动物结构、不动布局。
  做法：在宿主元素内部放一个隐藏锚点，把原版 `glass-layer.tsx` 通过 React portal
  渲染进宿主 —— 原版会自己插一个 canvas 并把它垫在最底层（z-index:-1），
  第一帧画完后给宿主加 `data-glass-ready`，此后宿主原本的背景/边框/阴影由 CSS 让位。

  用法（宿主必须有 position，或让本组件替你补 relative）：

    <div class="searchbar">
      <GlassSurface material="clear" />
      <Icon /> 搜索帖子…
    </div>

  ⚠️ 三件事：
  1. **2026-12-10 起生产也生效**（用户拍板「开启 React」）。React 走动态 import，
     产物是独立异步 chunk，不进 index.html 的首屏闭包；宿主始终有 CSS 玻璃兜底，
     无 WebGL2 时不改变任何样式。运行时想临时关掉：URL 加 `?glass=0`。
  2. 原版组件**一行未改**：engine.ts / dom-snapshot.ts / glass-layer.tsx 均为 MIT 原文件。
     唯一改动是 vite.config.js 里加了 `esbuild: { jsx: 'automatic' }`（只影响 .tsx）。
  3. 要退出：删掉本文件与宿主里的 <GlassSurface/>，或给宿主加 `glass-off` class。
-->

<template>
  <span ref="anchorRef" class="glass-surface-anchor" aria-hidden="true" />
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';
import { resolveGlassAppearance } from './glass-appearance.js';

const props = defineProps({
  /** clear = 折射背景；tinted = 用宿主自己的填充色做玻璃 */
  material: { type: String, default: 'clear' },
  /** clear 玻璃：把背景磨砂化，单位 px（0 = 完全清晰） */
  blur: { type: Number, default: 0 },
  /** clear 玻璃：底色覆盖程度 0–1（亮色默认 0；暗色默认由 glass-appearance 给 0.5） */
  tint: { type: Number, default: null },
  /** 官方 GlassLayer optics（透传）：暗色外壳默认会补 optics.dark 亮边 */
  optics: { type: Object, default: null },
  /** 悬停鼓起 / 按下放大。底栏、搜索条这类「面」建议 false */
  swell: { type: Boolean, default: false },
  /**
   * 按住拖拽（官方 Button 的行为：跟手一点、拉伸、松手回弹）。只有 swell 为真时生效。
   * 默认 false —— 面类宿主拖一下就整块跟着走，不是想要的效果；按钮显式打开。
   */
  pull: { type: Boolean, default: false },
  /** 关掉，保留宿主原样式 */
  disabled: { type: Boolean, default: false },
  /**
   * 允许玻璃的边缘带与投影溢出宿主（画布比宿主大一圈）。
   * 只给真正的悬浮按钮开 —— 贴边/贴底的条状宿主开了会把投影漏到页面外，看起来像"向下位移"。
   */
  bleed: { type: Boolean, default: false },
});

/**
 * 懒加载：首次「宿主真的被布局出来」时才拉 React 与玻璃层，加载一次全站复用。
 * 刻意**不在模块作用域预取**：横屏/桌面底栏本身是隐藏的（由左栏替代），
 * 预取会让每个桌面访客白下载 ~105KB gzip（React + 引擎），
 * 而 check:first-paint-budget 只量首屏闭包，看不见这类运行时浪费。
 * 首挂载时宿主保持 CSS 玻璃兜底，chunk 就绪后由玻璃接管（原版设计如此）。
 */
let glassKit = null;
/* 原版 GlassLayer 组件引用：模块级单份，所有实例共用。
   ⚠️ 不能挂 window：同页会同时挂多个实例（底栏 + 发帖胶囊），任一实例卸载时若清全局，
   其它仍在挂载的实例后续 renderInto 会拿不到组件、静默丢掉 props 更新。 */
let LayerComponent = null;
const loadGlassKit = () => {
  glassKit ||= Promise.all([
    import('react'),
    import('react-dom'),
    import('react-dom/client'),
    import('./glass-layer.tsx'),
  ]);
  return glassKit;
};

const anchorRef = ref(null);
const glassTheme = useGlassControlTheme();
let host = null;
let root = null;
let rootEl = null;
let React = null;
let ReactDOM = null;
let disposed = false;
let resizeObserver = null;

/** 把当前 props 映射成原版 GlassLayer 的入参 */
function layerProps() {
  const appearance = resolveGlassAppearance({
    tint: props.tint,
    optics: props.optics,
    theme: glassTheme.value,
  });
  return {
    material: props.material,
    blur: props.blur,
    tint: appearance.tint,
    optics: appearance.optics,
    swell: props.swell,
    pull: props.pull,
  };
}

function renderInto(h) {
  if (!root || !React || !ReactDOM) return;
  const { createElement } = React;
  const { createPortal } = ReactDOM;
  const Layer = LayerComponent;
  if (!Layer) return;
  const Portal = () => createPortal(createElement(Layer, layerProps()), h);
  root.render(createElement(Portal));
}

/** 宿主真的被布局出来（横屏底栏 display:none ⇒ 0×0）才值得挂玻璃 */
const isLaidOut = () =>
  !!host && host.isConnected && host.offsetWidth >= 2 && host.offsetHeight >= 2;

async function mountGlass() {
  if (disposed || !host) return;
  const hostEl = host;
  const [{ createElement }, reactDom, { createRoot }, layerMod] = await loadGlassKit();
  if (disposed || host !== hostEl) return;

  React = { createElement };
  ReactDOM = reactDom;
  LayerComponent = layerMod.default;

  // React root 容器放在宿主之外（不进布局），玻璃本体通过 portal 渲染进宿主。
  rootEl = document.createElement('div');
  rootEl.setAttribute('data-glass-root', '');
  rootEl.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.appendChild(rootEl);

  root = createRoot(rootEl);
  renderInto(host);
}

async function boot() {
  if (props.disabled) return;
  /* 对照开关：地址栏加 ?glass=0 就完全不挂玻璃（宿主保持原样式）。
     用来分清「页面在动」是玻璃引起的还是本来就有 —— 两种模式各走一遍即可。 */
  if (new URLSearchParams(location.search).get('glass') === '0') {
    if (import.meta.env.DEV) console.info('[glass] ?glass=0 → 本页不挂玻璃');
    return;
  }

  host = anchorRef.value?.parentElement;
  if (!host || host.classList.contains('glass-off')) return;

  // 原版靠 canvas.parentElement 找宿主，并读宿主的 offsetWidth / borderRadius，
  // 所以宿主必须是定位元素，canvas 才能铺满它。
  const cs = getComputedStyle(host);
  if (cs.position === 'static') {
    host.dataset.glassPos = 'added';
    host.style.position = 'relative';
  }
  host.setAttribute('data-glass-host', '');
  host.setAttribute('data-glass-engine', '1');
  if (props.bleed) host.setAttribute('data-glass-bleed', '1');

  if (isLaidOut()) {
    void mountGlass();
    return;
  }
  /* 首帧隐藏（桌面横屏底栏）时先不下载 React；视口切到竖屏、宿主获得尺寸后再补挂。
     RO 只在「从 0 到有尺寸」这一次生效，挂载成功后立即断开。 */
  resizeObserver = new ResizeObserver(() => {
    if (!isLaidOut()) return;
    resizeObserver?.disconnect();
    resizeObserver = null;
    void mountGlass();
  });
  resizeObserver.observe(host);
}

onMounted(boot);

watch(
  () => [
    props.material,
    props.blur,
    props.tint,
    props.optics,
    props.swell,
    props.pull,
    glassTheme.value,
  ],
  () => {
    if (root && host) renderInto(host);
  },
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
    host.removeAttribute('data-glass-host');
    /* 这三个属性故意都不删（engine / ready / tone）：
       v-if 让宿主随路由生灭时，删掉它们会让「已透明」先弹回「原背景 + 原阴影」，
       下次挂载再切一次 —— 那一来一回就是切页时看到的闪底。
       保留后透明态延续，重挂载只有玻璃自己从无到有，底色不变。 */
    if (host.dataset.glassPos === 'added') {
      host.style.position = '';
      delete host.dataset.glassPos;
    }
  }
  root = null;
  rootEl = null;
  host = null;
  /* LayerComponent 不清：它由模块持有、可被其它仍挂载的实例复用（各实例的 React root 独立）。 */
});
</script>

<style>
/* 锚点不参与布局 */
.glass-surface-anchor {
  display: none;
}

/* 玻璃接管后，宿主原本的背景 / 边框 / 阴影让位（否则两层叠加会发灰）。
   只作用于显式挂了本组件的宿主（data-glass-engine），不误伤其它元素。 */
/* 让「原样式 → 玻璃」那一次切换是渐变而不是瞬切（切回页面时尤其明显） */
[data-glass-engine='1'] {
  transition:
    background-color 180ms ease,
    box-shadow 180ms ease,
    border-color 180ms ease,
    backdrop-filter 180ms ease;
}

html [data-glass-engine='1'][data-glass-ready] {
  background: transparent;
  border-color: transparent;
  /* 阴影不能用 canvas 那份：原版把投影画在宿主外侧（画布比宿主高 60px 左右），
     宿主一 overflow:hidden 就全被裁掉。切回页面时玻璃重新挂载，首帧未画 => 宿主这层
     box-shadow 若是 none，视觉上会从「浮起」瞬间塌成「压平」，看起来就是向下沉一下。
     保留一层 CSS 投影让浮起感与玻璃解耦。 */
  box-shadow:
    0 8px 26px rgba(15, 23, 42, 0.13),
    inset 0 1px 0 rgba(255, 255, 255, 0.62);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

/* 原版会把画布画得比宿主大一圈（每个方向 8–11px 的边缘带，折射与高光都在那里）。
   宿主自带 overflow:hidden 时会把这圈裁掉，玻璃就只剩中间一块平色 —— 放开它。
   collapsed（收成圆球）时仍要裁，否则图标会溢到球外。 */
html [data-glass-engine='1'][data-glass-ready][data-glass-bleed='1'] {
  overflow: visible;
}
</style>
