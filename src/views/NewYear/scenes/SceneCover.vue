<script setup>
/**
 * 第 1 幕 · 封面：2027 从一条细线里长出来。
 * 入场：眉标 → 巨字逐位遮罩升起（位间 55ms）→ 细线横折 → 底部引导。
 * 终态全部可见（无 JS 也成立）；只有 `.is-active` 在 no-preference 下播放动画。
 */
import { NEW_YEAR, RECAP_YEAR } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
});

const digits = String(NEW_YEAR).split('');
const recap = String(RECAP_YEAR);
</script>

<template>
  <section class="ny-scene ny-scene--cover" :class="{ 'is-active': active }" data-scene="cover">
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">BOH · NEW YEAR {{ NEW_YEAR }}</p>

      <h1 class="ny-cover-year" :aria-label="String(NEW_YEAR)">
        <span
          v-for="(d, i) in digits"
          :key="i"
          class="ny-cover-digit"
          :style="{ '--i': i }"
          aria-hidden="true"
        >
          <span>{{ d }}</span>
        </span>
      </h1>

      <div class="ny-cover-rule" aria-hidden="true"></div>

      <div class="ny-cover-foot">
        <p class="ny-cover-greet ny-reveal"><span>新年快乐</span></p>
        <p class="ny-cover-sub ny-rise" style="--d: 700">方块之家 {{ recap }} 年度回顾</p>
      </div>
    </div>

    <p class="ny-cover-hint ny-rise" style="--d: 860">
      <span class="ny-cover-hint-line" aria-hidden="true"></span>向下滑动
    </p>
  </section>
</template>
