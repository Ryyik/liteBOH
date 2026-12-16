<!--
  液态玻璃按钮（Vue 壳，对应官方 `GlassButton` 的结构；样式由宿主类提供）

  官方 GlassButton = `<button data-glass-host><GlassLayer swell pull/>{label}</button>`
  （MIT；依赖 @ui-sdk/react，无法逐字照搬）。这里保留它全部结构性约定：

    <button class="宿主的类">          ← 宿主：圆角/尺寸/兜底底色都由宿主 CSS 给
      <GlassSurface clear swell pull bleed />   ← 第一个子节点（官方同构）
      <slot/>                          ← 图标 / 文字 / 徽标
    </button>

  · clear + swell + pull：官方默认档 —— 悬停 1.04、按下 1.08，按住拖拽凝胶回弹；
  · bleed：画布比宿主大一圈，投影与折射带画在宿主外侧；
  · 未接管前（?glass=0 / 无 WebGL2 / chunk 未到）宿主原样式原样生效，观感不变。

  ⚠️ pull 之后浏览器仍会派发 click：手指按住按钮往下拖（想滚列表）再松手，
  会误触发一次点击。按下后位移超过 DRAG_CANCEL 就吞掉这次 click
  （与 UserCenterBackButton 同一阈值；那个钮是圆形返回钮、带独立的尺寸契约，
  暂不合并成同一个组件）。
-->
<template>
  <button type="button" @pointerdown="onPointerDown" @click="onClick">
    <!-- 玻璃层必须是宿主的第一个子节点（官方 GlassButton 同构） -->
    <GlassSurface material="clear" :tint="tint" :optics="optics" :swell="true" :pull="true" bleed />
    <slot />
  </button>
</template>

<script setup>
import GlassSurface from './GlassSurface.vue';

defineProps({
  /** 透传给 GlassSurface：亮色保持既有观感，暗色由外壳默认补中性提亮 + 亮边 */
  tint: { type: Number, default: null },
  optics: { type: Object, default: null },
});

const emit = defineEmits(['click']);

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
