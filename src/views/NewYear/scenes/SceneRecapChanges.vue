<script setup>
/**
 * 第 6 幕 · 回顾 / 变化：2026 年站内重大变化时间线（静态文案，见 data/content.js）。
 * 版式：先画 2018——2026 年份横轴（1px 细线自左展开），再由左到右等宽月份 +
 * 右侧标题/说明逐行模糊上浮（stagger 60ms）。
 */
import { RECAP_YEAR, SITE_MILESTONES } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
});
</script>

<template>
  <section
    class="ny-scene ny-scene--changes ny-tone-orange"
    :class="{ 'is-active': active }"
    data-scene="changes"
  >
    <span class="ny-index" aria-hidden="true">06</span>
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">06 · 回顾 / 变化</p>
      <h2 class="ny-headline ny-reveal" style="--d: 80">
        <span>{{ RECAP_YEAR }}，方块之家变了这些</span>
      </h2>

      <div class="ny-axis" aria-hidden="true">
        <span class="ny-axis-year">2018</span>
        <span class="ny-axis-line"></span>
        <span class="ny-axis-year">{{ RECAP_YEAR }}</span>
      </div>

      <div
        class="ny-ruler"
        role="img"
        :aria-label="`${RECAP_YEAR} 年 12 个月里有 ${litMonths} 个月发生了站内大事`"
      >
        <span
          v-for="(m, i) in ruler"
          :key="m.key"
          class="ny-ruler-cell"
          :class="{ 'is-lit': m.count > 0, 'is-multi': m.count > 1 }"
          :style="{ '--i': i }"
          aria-hidden="true"
        >
          <span class="ny-ruler-tick"></span>
          <span class="ny-ruler-label">{{ m.key }}</span>
        </span>
      </div>

      <ol class="ny-milestones">
        <li
          v-for="(item, i) in SITE_MILESTONES"
          :key="item.month + item.title"
          class="ny-ms ny-rise"
          :style="{ '--d': 160 + i * 60 }"
        >
          <span class="ny-ms-month">{{ item.month }}</span>
          <span class="ny-ms-body">
            <strong class="ny-ms-title">{{ item.title }}</strong>
            <span class="ny-ms-desc">{{ item.desc }}</span>
          </span>
        </li>
      </ol>
    </div>
  </section>
</template>
