<!--
  全站唯一的圆形返回钮（UserSpace / 设置子页 / 消息详情 / 各页头共用这一颗）

  ── 它现在是「官方的 React 玻璃按钮」的 Vue 宿主形态 ────────────────────
  对照官方 `GlassButton`（glass-button.tsx，MIT；本仓库只 vendored 了
  glass-layer.tsx，官方 Button 依赖 @ui-sdk/react + Tailwind，无法逐字照搬），
  这里保留它**全部结构性约定**，只把样式语言从 Tailwind 换成项目 CSS：

    官方                                  这里
    <button data-glass-host>              <button class="user-center-back-btn">
      <GlassLayer/>          ← 第一个子节点   <GlassSurface/>（portal 同一层玻璃）
      <GlassSwap>icon</GlassSwap>           <svg>（图标本就静态，无需 Swap 动效）
    </button>                             </button>

  · material="clear"：折射背后的页面，不是给底色加模糊 —— 官方默认档；
  · swell：悬停 1.04 / 按下 1.08（engine 的 HOVER_SCALE / PRESS_SCALE，官方 Button 同款）；
  · pull：按住拖拽的凝胶回弹（官方默认开）。**只在玻璃接管后生效**，
   无 WebGL2 时退回 CSS 的按压位移；
  · bleed：圆钮的投影/折射圈画在宿主外侧 8–11px，必须允许溢出，否则边缘被裁成平口；
  · 未接管前保持原来的 CSS 玻璃（等同官方 Button 的 fallback 类：白底 + 描边 + 投影），
    所以「没 WebGL2 / chunk 还没到」的观感与改动前一致。

  ⚠️ 三类外部契约（改名前先看）：
  1. `scripts/probes/probe-settings-glass.mjs` 直接选 `.user-center-back-btn` 做命中测试；
  2. `.gs-inline-back`（SettingsSubpageHeader 传入）断言 width=40px / radius=50% ——
     尺寸仍由 `--user-center-back-size` 提供，宿主照旧用这个变量压档；
  3. `tests/unit/boh-ui-kit.test.js` 守「页头只转发、不自己画一颗」。
-->
<template>
  <button
    class="user-center-back-btn"
    type="button"
    :aria-label="label"
    @pointerdown="onPointerDown"
    @click="onClick"
  >
    <!-- 玻璃层必须是宿主的第一个子节点（官方 GlassButton 同构） -->
    <GlassSurface material="clear" :swell="true" :pull="true" bleed />
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      aria-hidden="true"
    >
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </svg>
  </button>
</template>

<script setup>
import GlassSurface from '@/components/liquid-glass/GlassSurface.vue';

defineProps({
  label: {
    type: String,
    default: '返回',
  },
});

const emit = defineEmits(['click']);

/*
  官方的 pull 让按钮跟手拉伸，但浏览器在 pointerup 后照样派发 click ——
  手指按住返回钮往下拖（想滚动页面）再松手，就会莫名其妙退一页。
  这里记下按下后的最大位移：超过 DRAG_CANCEL 就当拖拽，吞掉这次 click。
  阈值取 8px：小于它是手抖/按压形变，大于它就是明确的拖拽意图。
*/
const DRAG_CANCEL = 8;
let suppressClick = false;

function onPointerDown(event) {
  const startX = event.clientX;
  const startY = event.clientY;
  let moved = 0;
  suppressClick = false;
  const onMove = (ev) => {
    moved = Math.max(moved, Math.hypot(ev.clientX - startX, ev.clientY - startY));
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    suppressClick = moved > DRAG_CANCEL;
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp, { once: true });
  window.addEventListener('pointercancel', onUp, { once: true });
}

function onClick(event) {
  if (suppressClick) {
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  emit('click', event);
}
</script>

<style scoped>
/*
  尺寸：48px 默认；宿主用 --user-center-back-size 压档（设置子页 = 40px），
  图标同理由 --user-center-back-icon-size 压档（嵌入页头 = 20px）。
*/
.user-center-back-btn {
  width: var(--user-center-back-size, 48px);
  height: var(--user-center-back-size, 48px);
  padding: 0;
  border: 1px solid var(--user-center-back-border, rgba(255, 255, 255, 0.72));
  border-radius: 50%;
  background:
    radial-gradient(circle at 30% 22%, rgba(218, 255, 228, 0.82), transparent 34%),
    linear-gradient(145deg, rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.58));
  color: var(--user-center-back-color, #0f1419);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  box-shadow:
    0 18px 36px rgba(15, 23, 42, 0.1),
    0 8px 18px rgba(132, 204, 154, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  transition:
    box-shadow 0.2s ease,
    transform 0.2s ease,
    background 0.2s ease;
}

/*
  悬停/按下的位移只属于 CSS 兜底档。玻璃接管后这两下由 engine 自己写
  translate/scale（官方 Button 的 swell / pull）—— 再留 CSS transform 会叠成双倍放大。
*/
.user-center-back-btn:hover:not([data-glass-ready]) {
  transform: translateX(-1px) translateY(-1px);
  box-shadow:
    0 22px 42px rgba(15, 23, 42, 0.13),
    0 10px 22px rgba(132, 204, 154, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
}

.user-center-back-btn:active:not([data-glass-ready]) {
  transform: scale(0.94) translateX(-2px);
}

.user-center-back-btn:focus-visible {
  outline: 2px solid var(--user-center-back-focus-ring, rgba(0, 122, 255, 0.55));
  outline-offset: 2px;
}

.user-center-back-btn svg {
  width: var(--user-center-back-icon-size, 24px);
  height: var(--user-center-back-icon-size, 24px);
  filter: drop-shadow(0 1px 1px rgba(255, 255, 255, 0.45));
}

/* 玻璃引擎按背后亮度写 data-glass-tone；图标跟着换色（官方 data-[glass-tone=dark]:text-white）。
   浅色主题踩到深色底（深色横幅/图片）时同样成立。 */
:global(html [data-glass-tone='dark'].user-center-back-btn) {
  color: #ffffff;
}

:global([data-theme='dark'] .user-center-back-btn) {
  --user-center-back-color: #ffffff;
  --user-center-back-border: rgba(255, 255, 255, 0.14);
  --user-center-back-focus-ring: rgba(103, 162, 255, 0.7);
  background:
    radial-gradient(circle at 30% 22%, rgba(76, 125, 92, 0.45), transparent 34%),
    linear-gradient(145deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.68));
}
</style>
