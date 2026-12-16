<script setup>
/**
 * 第 1 幕 · 封面：2027 从留白里升起来。
 * 入场节拍：线 → 字（逐位升起）→ 细体新年快乐 → 四色彩纸飞入 → 落印。
 */
import { NEW_YEAR, RECAP_YEAR } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
});

const yearDigits = String(NEW_YEAR).split('');
const yearLabel = String(RECAP_YEAR);
</script>

<template>
  <section class="ny-scene ny-scene--cover" :class="{ 'is-active': active }" data-scene="cover">
    <div class="ny-shapes" aria-hidden="true">
      <span class="ny-shape ny-shape--blue"></span>
      <span class="ny-shape ny-shape--red"></span>
      <span class="ny-shape ny-shape--yellow"></span>
      <span class="ny-shape ny-shape--green"></span>
    </div>

    <div class="ny-inner ny-cover">
      <p class="ny-eyebrow ny-rise" style="--d: 80">BOH · NEW YEAR {{ NEW_YEAR }}</p>
      <div class="ny-rule" aria-hidden="true"></div>
      <h1 class="ny-cover-year" :aria-label="String(NEW_YEAR)">
        <span
          v-for="(digit, i) in yearDigits"
          :key="i"
          class="ny-cover-digit"
          :style="{ '--i': i }"
          aria-hidden="true"
        >
          <span>{{ digit }}</span>
        </span>
      </h1>
      <p class="ny-cover-greet">
        <span class="ny-reveal"><span>新年快乐</span></span>
      </p>
      <div class="ny-cover-meta">
        <span>方块之家 · {{ yearLabel }} 年度回顾</span>
        <span class="ny-swipe-hint"><i aria-hidden="true"></i>向上滑动</span>
      </div>
      <div class="ny-stamp ny-stamp--cover" aria-hidden="true">新</div>
    </div>
  </section>
</template>
