<script setup>
/**
 * 第 8 幕 · 终章：四色圆片向中心汇聚成太阳 + 新年快乐 + 落印。
 * 提供「再看一遍」（回到封面并重播）与「回到首页」两个出口。
 */
import { onBeforeUnmount, watch } from 'vue';
import confetti from 'canvas-confetti';
import { FOUR_COLORS, NEW_YEAR } from '../data/content.js';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
});

defineEmits(['replay', 'home']);

let timer = 0;

watch(
  () => props.active,
  (on) => {
    clearTimeout(timer);
    if (!on || props.reduce) return;
    timer = setTimeout(() => {
      try {
        confetti({
          particleCount: 90,
          spread: 78,
          startVelocity: 32,
          origin: { x: 0.5, y: 0.5 },
          colors: FOUR_COLORS,
          disableForReducedMotion: true,
        });
      } catch {
        /* 彩纸只是点缀，失败静默 */
      }
    }, 880);
  },
  { immediate: true },
);

onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <section class="ny-scene ny-scene--finale" :class="{ 'is-active': active }" data-scene="finale">
    <div class="ny-shapes ny-shapes--sun" aria-hidden="true">
      <span class="ny-sun ny-sun--blue" style="--i: 0"></span>
      <span class="ny-sun ny-sun--red" style="--i: 1"></span>
      <span class="ny-sun ny-sun--yellow" style="--i: 2"></span>
      <span class="ny-sun ny-sun--green" style="--i: 3"></span>
    </div>

    <div class="ny-inner ny-finale">
      <p class="ny-eyebrow ny-rise" style="--d: 0">08 · 终章</p>
      <h2 class="ny-finale-title">
        <span class="ny-reveal"><span>新年快乐</span></span>
      </h2>
      <p class="ny-finale-year ny-rise" style="--d: 520">{{ NEW_YEAR }}</p>
      <p class="ny-finale-line ny-rise" style="--d: 660">愿新的一年，每一块都落在喜欢的位置。</p>
      <div class="ny-finale-actions ny-rise" style="--d: 820">
        <button type="button" class="ny-btn ny-btn--ink" @click="$emit('replay')">再看一遍</button>
        <button type="button" class="ny-btn ny-btn--ghost" @click="$emit('home')">回到首页</button>
      </div>
    </div>
    <div class="ny-stamp ny-stamp--finale" aria-hidden="true" style="--sd: 900">新</div>
  </section>
</template>
