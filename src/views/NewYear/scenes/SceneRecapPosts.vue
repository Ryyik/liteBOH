<script setup>
/**
 * 第 3 幕 · 回顾 / 发帖：2026 年发帖总数 + 十二个月节奏柱 + 最受喜欢的三帖。
 * 数据来自 fetchNewYearRecap；加载 / 失败态交给 RecapStatus（不渲染 0 值）。
 */
import { computed } from 'vue';
import { RECAP_YEAR } from '../data/content.js';
import NyCountUp from '../components/NyCountUp.vue';
import RecapStatus from '../components/RecapStatus.vue';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  recap: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
});

defineEmits(['retry']);

const ready = computed(() => !props.loading && !props.error && !!props.recap);
const postsCount = computed(() => Number(props.recap?.postsCount) || 0);
const monthly = computed(() =>
  Array.isArray(props.recap?.monthlyPosts) ? props.recap.monthlyPosts : Array(12).fill(0),
);
const maxMonthly = computed(() => Math.max(1, ...monthly.value.map((n) => Number(n) || 0)));
const barHeight = (n) => `${Math.max(6, Math.round(((Number(n) || 0) / maxMonthly.value) * 100))}%`;
const topPosts = computed(() =>
  Array.isArray(props.recap?.topPosts) ? props.recap.topPosts.slice(0, 3) : [],
);
const formatMonth = (date) =>
  String(date || '')
    .slice(0, 7)
    .replace('-', '.');
</script>

<template>
  <section class="ny-scene ny-scene--posts" :class="{ 'is-active': active }" data-scene="posts">
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">03 · 回顾 / 发帖</p>

      <template v-if="ready">
        <h2 class="ny-headline ny-rise" style="--d: 80">
          <span class="ny-headline-thin">{{ RECAP_YEAR }} 年，方块社区一共发出了</span>
        </h2>
        <div class="ny-figure">
          <NyCountUp
            class="ny-figure-num"
            :to="postsCount"
            :active="active"
            :reduce="reduce"
            :delay="240"
          />
          <span class="ny-figure-unit ny-rise" style="--d: 640">篇帖子</span>
        </div>

        <div class="ny-months" role="img" :aria-label="`${RECAP_YEAR} 年 1 月到 12 月的每月发帖数`">
          <div v-for="(n, i) in monthly" :key="i" class="ny-month" :style="{ '--i': i }">
            <span class="ny-month-count" aria-hidden="true">{{ n }}</span>
            <span class="ny-month-track" aria-hidden="true">
              <i class="ny-month-bar" :style="{ height: barHeight(n) }"></i>
            </span>
            <span class="ny-month-label" aria-hidden="true">{{ i + 1 }}</span>
          </div>
        </div>

        <ol v-if="topPosts.length" class="ny-top-posts">
          <li
            v-for="(post, i) in topPosts"
            :key="post.id || i"
            class="ny-top-post ny-rise"
            :style="{ '--d': 520 + i * 110 }"
          >
            <span class="ny-top-rank">0{{ i + 1 }}</span>
            <span class="ny-top-title">{{ post.title }}</span>
            <span class="ny-top-meta">{{ formatMonth(post.date) }} · {{ post.likes }} 赞</span>
          </li>
        </ol>
        <p v-else class="ny-empty-line ny-rise" style="--d: 520">帖子还在路上，新的一年慢慢写。</p>
      </template>

      <RecapStatus v-else :loading="loading" :error="error" @retry="$emit('retry')" />
    </div>
  </section>
</template>
