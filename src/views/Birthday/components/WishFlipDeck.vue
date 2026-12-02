<template>
  <div v-if="sortedWishes.length === 0" class="bd-flip-empty">
    <BookHeart :size="48" stroke-width="1.5" aria-hidden="true" />
    <h3>还没有祝福</h3>
    <p>快来写下第一条祝福吧 ✨</p>
  </div>

  <div v-else class="bd-flip-container">
    <div
      class="bd-flip-stage"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointerleave="onPointerUp"
    >
      <div v-for="(wish, idx) in sortedWishes" :key="wish.id" class="bd-flip-stack">
        <div
          class="bd-flip-card"
          :class="{
            'is-active': idx === activeIndex,
            'is-prev': idx < activeIndex,
            'is-next': idx > activeIndex,
          }"
          :style="{ '--stack-offset': Math.min(idx - activeIndex, 3) * 6 }"
        >
          <div class="bd-flip-inner">
            <div class="bd-flip-content">
              <div
                class="bd-flip-avatar"
                :style="{ background: `var(${avatarTokens[idx % avatarTokens.length]})` }"
              >
                {{ wish.author_name.slice(0, 1).toUpperCase() }}
              </div>
              <div class="bd-flip-text">
                <p>{{ wish.content }}</p>
              </div>
              <div class="bd-flip-meta">
                <span class="bd-flip-author">{{ wish.author_name }}</span>
                <button
                  type="button"
                  class="bd-flip-like"
                  :class="{
                    'is-liked': likedWishes.has(wish.id),
                    'is-pulsing': pulsingLikeId === wish.id,
                  }"
                  @click.stop="toggleLike(wish)"
                >
                  <Heart
                    class="bd-flip-heart"
                    :size="14"
                    stroke-width="2"
                    :fill="likedWishes.has(wish.id) ? 'currentColor' : 'none'"
                    aria-hidden="true"
                  />
                  <span>{{ (wish.likes || 0) + (likedWishes.has(wish.id) ? 1 : 0) }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="bd-flip-controls">
      <button
        type="button"
        class="bd-flip-btn"
        :disabled="activeIndex === 0"
        aria-label="上一条祝福"
        @click="prevCard"
      >
        <ChevronLeft :size="20" stroke-width="2.5" aria-hidden="true" />
      </button>
      <span class="bd-flip-counter" aria-live="polite"
        >{{ activeIndex + 1 }} / {{ sortedWishes.length }}</span
      >
      <button
        type="button"
        class="bd-flip-btn"
        :disabled="activeIndex === sortedWishes.length - 1"
        aria-label="下一条祝福"
        @click="nextCard"
      >
        <ChevronRight :size="20" stroke-width="2.5" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { BookHeart, ChevronLeft, ChevronRight, Heart } from 'lucide-vue-next';

const props = defineProps({
  wishes: { type: Array, default: () => [] },
});

const avatarTokens = ['--boh-accent', '--boh-success', '--boh-warning', '--liquid-text-secondary'];

const activeIndex = ref(0);
const likedWishes = ref(new Set());
const pulsingLikeId = ref(null);
let pulsingTimer = null;
let pointerStartX = 0;
let pointerDeltaX = 0;

const sortedWishes = computed(() =>
  [...props.wishes].sort((a, b) => {
    if (a.is_featured && !b.is_featured) return -1;
    if (!a.is_featured && b.is_featured) return 1;
    return new Date(b.created_at) - new Date(a.created_at);
  }),
);

watch(
  () => sortedWishes.value.length,
  () => {
    activeIndex.value = 0;
  },
);

const nextCard = () => {
  if (activeIndex.value < sortedWishes.value.length - 1) activeIndex.value += 1;
};

const prevCard = () => {
  if (activeIndex.value > 0) activeIndex.value -= 1;
};

const onPointerDown = (event) => {
  pointerStartX = event.clientX;
  pointerDeltaX = 0;
};

const onPointerMove = (event) => {
  pointerDeltaX = event.clientX - pointerStartX;
};

const onPointerUp = () => {
  if (Math.abs(pointerDeltaX) > 60) {
    if (pointerDeltaX < 0) nextCard();
    else prevCard();
  }
};

const toggleLike = (wish) => {
  if (likedWishes.value.has(wish.id)) {
    likedWishes.value.delete(wish.id);
  } else {
    likedWishes.value.add(wish.id);
    pulsingLikeId.value = wish.id;
    clearTimeout(pulsingTimer);
    pulsingTimer = setTimeout(() => {
      pulsingLikeId.value = null;
    }, 420);
  }
  likedWishes.value = new Set(likedWishes.value);
};

onBeforeUnmount(() => {
  clearTimeout(pulsingTimer);
});
</script>

<style scoped>
.bd-flip-empty {
  text-align: center;
  padding: 72px 20px;
  color: var(--hero-text-muted);
}

.bd-flip-empty h3 {
  margin: 16px 0 6px;
  font-size: 20px;
  font-weight: 700;
  color: var(--hero-text);
}

.bd-flip-empty p {
  margin: 0;
  font-size: 15px;
}

.bd-flip-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
}

.bd-flip-stage {
  position: relative;
  width: 100%;
  max-width: 520px;
  height: 360px;
  perspective: 1200px;
  cursor: grab;
  touch-action: pan-y;
}

.bd-flip-stack {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bd-flip-card {
  position: absolute;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition:
    transform var(--duration-page) var(--ease-emphasized),
    opacity var(--duration-page) var(--ease-emphasized);
}

.bd-flip-card.is-prev {
  opacity: 0;
  transform: translateX(-80px) rotateY(25deg) scale(0.92);
  pointer-events: none;
}

.bd-flip-card.is-next {
  opacity: 0;
  transform: translateX(80px) rotateY(-25deg) scale(0.92);
  pointer-events: none;
}

.bd-flip-card.is-active {
  opacity: 1;
  transform: translateX(0) rotateY(0deg) scale(1);
  z-index: 2;
}

.bd-flip-inner {
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: var(--liquid-radius-lg);
  background: var(--liquid-bg-strong);
  -webkit-backdrop-filter: var(--liquid-filter-lg);
  backdrop-filter: var(--liquid-filter-lg);
  box-shadow:
    var(--liquid-highlight),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow);
}

.bd-flip-content {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 32px 28px;
  text-align: center;
}

.bd-flip-avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 24px;
  font-weight: 800;
  color: #fff;
  flex-shrink: 0;
  box-shadow: var(--liquid-shadow-sm);
}

.bd-flip-text p {
  margin: 0;
  max-width: 420px;
  font-size: clamp(18px, 2.5vw, 24px);
  line-height: 1.55;
  font-weight: 600;
  color: var(--hero-text);
}

.bd-flip-meta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
}

.bd-flip-author {
  font-size: 14px;
  font-weight: 600;
  color: var(--hero-text-secondary);
}

.bd-flip-like {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 12px;
  border: 1px solid var(--liquid-border-hairline);
  border-radius: var(--liquid-radius-pill);
  background: transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--hero-text-secondary);
  cursor: pointer;
  transition:
    color var(--duration-fast) ease,
    background-color var(--duration-fast) ease,
    transform var(--duration-fast) ease;
}

.bd-flip-like.is-liked {
  color: var(--boh-danger);
  background: var(--boh-accent-soft);
}

.bd-flip-like.is-pulsing {
  animation: bdLikePop 420ms var(--ease-emphasized);
}

.bd-flip-controls {
  display: flex;
  align-items: center;
  gap: 16px;
}

.bd-flip-btn {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border: 1px solid var(--liquid-border-hairline);
  border-radius: 50%;
  background: var(--liquid-bg-strong);
  color: var(--hero-text);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) ease,
    color var(--duration-fast) ease,
    transform var(--duration-fast) ease;
}

.bd-flip-btn:disabled {
  opacity: 0.3;
  cursor: default;
}

@media (hover: hover) {
  .bd-flip-btn:not(:disabled):hover {
    background: var(--hero-text);
    color: var(--boh-bg-primary);
    transform: scale(1.05);
  }
  .bd-flip-like:hover {
    transform: scale(1.05);
  }
}

.bd-flip-counter {
  min-width: 60px;
  text-align: center;
  font-size: 15px;
  font-weight: 700;
  color: var(--hero-text-secondary);
}

@keyframes bdLikePop {
  0% {
    transform: scale(1);
  }
  40% {
    transform: scale(1.18);
  }
  100% {
    transform: scale(1);
  }
}

@media (max-width: 600px) {
  .bd-flip-stage {
    height: 330px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bd-flip-card {
    transition-duration: 1ms;
  }
  .bd-flip-like.is-pulsing {
    animation: none;
  }
}
</style>
