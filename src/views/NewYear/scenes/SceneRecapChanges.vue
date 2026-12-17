<script setup>
/**
 * 第 5 幕 · 回顾 / 变化：2026 年站内重大变化时间线（静态文案，见 data/content.js）。
 * 版式：左侧等宽月份 + 1px 分隔线 + 右侧标题/说明；行入场用模糊上浮（stagger 60ms）。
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
      <h2 class="ny-headline ny-rise" style="--d: 80">2026，方块之家变了这些</h2>

      <ol class="ny-milestones">
        <li
          v-for="(item, i) in SITE_MILESTONES"
          :key="item.month + item.title"
          class="ny-ms ny-rise"
          :style="{ '--d': 140 + i * 60 }"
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
