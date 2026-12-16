<script setup>
/**
 * 第 5 幕 · 回顾 / 变化：2026 年站内重大变化时间线（静态文案，见 data/content.js）。
 */
import { SITE_MILESTONES } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
});
</script>

<template>
  <section class="ny-scene ny-scene--changes" :class="{ 'is-active': active }" data-scene="changes">
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">05 · 回顾 / 变化</p>
      <h2 class="ny-headline ny-headline--split ny-rise" style="--d: 80">
        <span class="ny-headline-thin">2026，</span>
        <strong class="ny-headline-bold">方块之家变了这些</strong>
      </h2>

      <ol class="ny-milestones">
        <li
          v-for="(item, i) in SITE_MILESTONES"
          :key="item.month + item.title"
          class="ny-ms ny-rise"
          :class="`ny-ms--${item.color}`"
          :style="{ '--d': 160 + i * 70 }"
        >
          <span class="ny-ms-month">
            <i class="ny-ms-dot" aria-hidden="true"></i>{{ item.month }} 月
          </span>
          <span class="ny-ms-body">
            <strong class="ny-ms-title">{{ item.title }}</strong>
            <span class="ny-ms-desc">{{ item.desc }}</span>
          </span>
        </li>
      </ol>
    </div>
  </section>
</template>
