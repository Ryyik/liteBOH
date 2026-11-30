<template>
  <Teleport to="body">
    <!--
      屏幕中心的猫反馈层（2026-11-30）。
      四条硬约束：
        ① **Teleport 到 body** —— 任何带 `overflow: hidden` / `contain: paint` / `transform` 的祖先都会裁掉它
           （左栏「更多」浮层当年就是被 68px 的滚动容器裁废的）；
        ② `pointer-events: none` —— 盖在最上层但不能抢点击，点赞后立刻能继续操作；
        ③ z-index 取整型上限附近（2147483000），压过站内既有最大值 21474 与所有弹窗 / toast；
        ④ 只做「猫周围提亮」的柔光，不做全屏压暗 —— 全屏蒙层会让点赞像弹窗一样重。
      动画时长与 `useHomeCatBurst.js` 的 `CAT_BURST_DURATION_MS`（1500ms）必须一致。
    -->
    <div
      v-if="visible"
      :key="burstKey"
      class="home-cat-burst"
      :class="{ 'is-still': isStill }"
      aria-hidden="true"
    >
      <span class="home-cat-burst__halo" />
      <span class="home-cat-burst__ring" />
      <img class="home-cat-burst__img" :src="reactionSrc" alt="" draggable="false" />
    </div>
  </Teleport>
</template>

<script setup>
import { useCatBurst } from '@/composables/useHomeCatBurst.js';

const { visible, reactionSrc, isStill, burstKey } = useCatBurst();
</script>

<style scoped>
.home-cat-burst {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: grid;
  place-items: center;
  pointer-events: none;
  /* 独立合成层：避免动画期间触发整页重绘 */
  contain: layout paint style;
}

/* 猫周围的柔光：保证压在照片 / 深色底图上时轮廓仍然清楚 */
.home-cat-burst__halo {
  grid-area: 1 / 1;
  width: clamp(320px, 70vmin, 520px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(
    circle,
    rgba(255, 253, 248, 0.92) 0%,
    rgba(255, 253, 248, 0.66) 42%,
    rgba(255, 253, 248, 0) 70%
  );
  animation: cat-burst-halo 1500ms ease both;
}

.home-cat-burst__ring {
  grid-area: 1 / 1;
  width: clamp(200px, 46vmin, 340px);
  aspect-ratio: 1;
  border-radius: 50%;
  border: 2px solid rgba(212, 83, 126, 0.32);
  animation: cat-burst-ring 900ms ease-out both;
}

.home-cat-burst__img {
  grid-area: 1 / 1;
  width: clamp(200px, 46vmin, 340px);
  height: auto;
  filter: drop-shadow(0 18px 34px rgba(124, 96, 61, 0.26));
  animation: cat-burst-pop 1500ms cubic-bezier(0.22, 1, 0.36, 1) both;
  will-change: transform, opacity;
}

@keyframes cat-burst-pop {
  0% {
    opacity: 0;
    transform: scale(0.55);
  }
  16% {
    opacity: 1;
    transform: scale(1.08);
  }
  26% {
    transform: scale(1);
  }
  68% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.12) translateY(-10px);
  }
}

@keyframes cat-burst-ring {
  from {
    opacity: 0.75;
    transform: scale(0.62);
  }
  to {
    opacity: 0;
    transform: scale(1.5);
  }
}

@keyframes cat-burst-halo {
  0% {
    opacity: 0;
    transform: scale(0.8);
  }
  18% {
    opacity: 1;
    transform: scale(1);
  }
  68% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: scale(1.05);
  }
}

/* 减少动效：不缩放、不扩散，只留一段很轻的淡入淡出 */
.home-cat-burst.is-still .home-cat-burst__img {
  animation: cat-burst-still 1100ms ease both;
}

.home-cat-burst.is-still .home-cat-burst__halo {
  animation: cat-burst-still 1100ms ease both;
}

.home-cat-burst.is-still .home-cat-burst__ring {
  display: none;
}

@keyframes cat-burst-still {
  0% {
    opacity: 0;
  }
  18% {
    opacity: 1;
  }
  76% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

/* 兜底：JS 已按偏好选静帧，这里防止有人直接改 CSS 时忘了减少动效 */
@media (prefers-reduced-motion: reduce) {
  .home-cat-burst__ring {
    display: none;
  }
}
</style>
