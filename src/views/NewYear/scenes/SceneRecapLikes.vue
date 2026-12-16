<script setup>
/**
 * 第 4 幕 · 回顾 / 点赞：2026 年帖子累计获赞 + 点赞圆点墙 + 最受喜欢的一帖。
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

const DOT_STYLES = ['blue', 'red', 'yellow', 'green'];

const ready = computed(() => !props.loading && !props.error && !!props.recap);
const likesTotal = computed(() => Number(props.recap?.likesTotal) || 0);
const dotCount = computed(() => Math.min(72, Math.max(0, likesTotal.value)));
const topPost = computed(() => props.recap?.topPosts?.[0] || null);
const showQuote = computed(() => !!topPost.value && (Number(topPost.value.likes) || 0) > 0);
const formatMonth = (date) =>
  String(date || '')
    .slice(0, 7)
    .replace('-', '.');
const dotStyle = (i) => DOT_STYLES[i % DOT_STYLES.length];
</script>

<template>
  <section class="ny-scene ny-scene--likes" :class="{ 'is-active': active }" data-scene="likes">
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">04 · 回顾 / 点赞</p>

      <template v-if="ready">
        <h2 class="ny-headline ny-rise" style="--d: 80">
          <span class="ny-headline-thin">这些帖子，一共收到了</span>
        </h2>
        <div class="ny-figure">
          <NyCountUp
            class="ny-figure-num"
            :to="likesTotal"
            :active="active"
            :reduce="reduce"
            :delay="240"
          />
          <span class="ny-figure-unit ny-rise" style="--d: 640">次赞</span>
        </div>

        <div v-if="dotCount > 0" class="ny-dotwall" :aria-label="`${likesTotal} 次赞`">
          <span
            v-for="i in dotCount"
            :key="i"
            class="ny-dot"
            :class="`ny-dot--${dotStyle(i - 1)}`"
            :style="{ '--i': i - 1 }"
            aria-hidden="true"
          ></span>
        </div>
        <p v-else class="ny-empty-line ny-rise" style="--d: 520">
          {{ RECAP_YEAR }} 年的喜欢还在路上，等你来点第一个赞。
        </p>

        <figure v-if="showQuote" class="ny-quote ny-rise" style="--d: 640">
          <figcaption class="ny-quote-kicker">最受喜欢的一帖</figcaption>
          <blockquote class="ny-quote-title">「{{ topPost.title }}」</blockquote>
          <p class="ny-quote-meta">{{ topPost.likes }} 个赞 · {{ formatMonth(topPost.date) }}</p>
        </figure>
      </template>

      <RecapStatus v-else :loading="loading" :error="error" @retry="$emit('retry')" />
    </div>
  </section>
</template>
