<script setup>
/**
 * 第 4 幕 · 回顾 / 点赞：2026 年帖子累计获赞 + 1px 刻度阵 + 最受喜欢的一帖。
 * 口径：点赞数 = 当年所有帖子当前累计 like_count 之和（见 new-year-recap-api.js 注释）。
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
const likesTotal = computed(() => Number(props.recap?.likesTotal) || 0);
const tickCount = computed(() => Math.min(96, Math.max(0, likesTotal.value)));
const topPost = computed(() => props.recap?.topPosts?.[0] || null);
const showQuote = computed(() => !!topPost.value && (Number(topPost.value.likes) || 0) > 0);
const formatMonth = (date) =>
  String(date || '')
    .slice(0, 7)
    .replace('-', '.');
</script>

<template>
  <section
    class="ny-scene ny-scene--likes ny-tone-red"
    :class="{ 'is-active': active }"
    data-scene="likes"
  >
    <span class="ny-index" aria-hidden="true">04</span>
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">04 · 回顾 / 点赞</p>

      <template v-if="ready">
        <div class="ny-likes-grid">
          <div class="ny-likes-main">
            <h2 class="ny-headline ny-reveal" style="--d: 70">
              <span>这些帖子，一共收到了</span>
            </h2>
            <div class="ny-figure">
              <NyCountUp
                class="ny-figure-num"
                :to="likesTotal"
                :active="active"
                :reduce="reduce"
                :delay="260"
              />
              <span class="ny-figure-unit ny-rise" style="--d: 700">次赞</span>
            </div>

            <div
              v-if="tickCount > 0"
              class="ny-ticks"
              role="img"
              :aria-label="`${likesTotal} 次赞`"
            >
              <span
                v-for="i in tickCount"
                :key="i"
                class="ny-tick"
                :style="{ '--i': i - 1 }"
                aria-hidden="true"
              ></span>
            </div>
            <p v-else class="ny-empty-line ny-rise" style="--d: 520">
              {{ RECAP_YEAR }} 年的喜欢还在路上，等你来点第一个赞。
            </p>
            <p v-if="tickCount > 0" class="ny-chart-caption ny-rise" style="--d: 760">
              Fig. 02 — 每一根刻度，是一声喜欢
            </p>
          </div>

          <figure v-if="showQuote" class="ny-quote ny-rise" style="--d: 680">
            <figcaption class="ny-quote-kicker">最受喜欢的一帖</figcaption>
            <blockquote class="ny-quote-title">「{{ topPost.title }}」</blockquote>
            <p class="ny-quote-meta">{{ topPost.likes }} 个赞 · {{ formatMonth(topPost.date) }}</p>
          </figure>
        </div>
      </template>

      <RecapStatus v-else :loading="loading" :error="error" @retry="$emit('retry')" />
    </div>
  </section>
</template>
