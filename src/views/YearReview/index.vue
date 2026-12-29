<script setup>
/**
 * 年度回顾英雄页（`/year-review`）。
 *
 * 结构：一个铺满视口的竖向滚动容器（scroll-snap 整屏翻页）：
 *   第 1 屏 = 开场动画 YearReviewHero（多图快切翻页 + 文字映射逐字放大）；
 *   其后 = YearReviewStats 个人年度成绩单牌组（一屏一个新东西）。
 * 未登录时牌组首屏替换为登录引导。返回入口由左上角按钮提供（沉浸页，无导航/页脚）。
 */
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { resolveDbDetailImage } from '@/utils/db-image-url.js';
import { isInternalHistoryBack } from '@/utils/profile-return-state.js';
import { initActivities, sortedActivities } from '@/composables/useActivities';
import YearReviewHero from './components/YearReviewHero.vue';
import YearReviewStats from './components/YearReviewStats.vue';

defineOptions({ name: 'YearReview' });

const router = useRouter();

const goBack = () => {
  if (isInternalHistoryBack(window.history.state?.back)) router.back();
  else router.push('/');
};

// 开场快切用详情档大图（全屏铺满）
const heroFrames = computed(() =>
  sortedActivities.value
    .map((a) => ({ key: `hero-${a.id}`, src: resolveDbDetailImage(a.image), title: a.title }))
    .filter((f) => f.src),
);

onMounted(() => {
  void initActivities();
});
</script>

<template>
  <main class="year-review-page">
    <button type="button" class="yr-back" aria-label="返回" @click="goBack">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="15 18 9 12 15 6" />
      </svg>
      <span>返回</span>
    </button>

    <div class="yr-scroller">
      <div class="yr-snap">
        <YearReviewHero :frames="heroFrames" />
      </div>
      <YearReviewStats />
    </div>
  </main>
</template>

<style scoped>
.year-review-page {
  position: relative;
  height: 100dvh;
  overflow: hidden;
  background: #070709;
  color: #fff;
  font-family:
    'Inter',
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    'PingFang SC',
    'Microsoft YaHei',
    sans-serif;
}

/* 竖向整屏翻页容器 */
.yr-scroller {
  height: 100dvh;
  overflow-y: auto;
  overflow-x: hidden;
  scroll-snap-type: y mandatory;
  scroll-behavior: smooth;
  -webkit-overflow-scrolling: touch;
}
.yr-snap {
  height: 100dvh;
  scroll-snap-align: start;
}

/* 返回按钮 */
.yr-back {
  position: absolute;
  top: calc(env(safe-area-inset-top, 0px) + 14px);
  left: calc(env(safe-area-inset-left, 0px) + 14px);
  z-index: 30;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 8px 14px 8px 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 999px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(10, 10, 12, 0.42);
  backdrop-filter: var(--glass-filter-light);
  -webkit-backdrop-filter: var(--glass-filter-light);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease;
}
.yr-back:hover {
  background: rgba(10, 10, 12, 0.66);
  border-color: rgba(255, 255, 255, 0.4);
}
</style>
