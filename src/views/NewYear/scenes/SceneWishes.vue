<script setup>
/**
 * 第 8 幕 · 地标签：三张站点地标卡（空岛 2018 / 方块街 2024 / 博物馆 2025），
 * 1px 黑框白卡，点击留白翻开——不用 3D 翻转，只做交叉淡入。
 * 离开本幕自动复位；reduce-motion 下无过渡。
 */
import { computed, ref, watch } from 'vue';
import { WISHES } from '../data/content.js';

const props = defineProps({
  active: { type: Boolean, default: false },
});

const open = ref(WISHES.map(() => false));
const drawnIndex = computed(() => open.value.findIndex(Boolean));
const drawnWish = computed(() => WISHES[drawnIndex.value] || null);
const reset = () => {
  open.value = WISHES.map(() => false);
};
/** 抽一张：同一时刻只翻开一张；点另一张换签，再点当前签合上 */
const toggle = (i) => {
  open.value = open.value.map((wasOpen, k) => (k === i ? !wasOpen : false));
};

watch(
  () => props.active,
  (on) => {
    if (!on) reset();
  },
);
</script>

<template>
  <section
    class="ny-scene ny-scene--wishes ny-tone-red"
    :class="{ 'is-active': active }"
    data-scene="wishes"
  >
    <span class="ny-index" aria-hidden="true">08</span>
    <div class="ny-inner ny-wishes">
      <p class="ny-eyebrow ny-rise" style="--d: 0">08 · 地标签</p>
      <h2 class="ny-wishes-lead ny-reveal" style="--d: 80">
        <span>翻一张，给新的一年</span>
      </h2>

      <div class="ny-wish-deck" :class="{ 'has-draw': drawnIndex >= 0 }">
        <div
          v-for="(wish, i) in WISHES"
          :key="wish.key"
          class="ny-wish"
          :class="{ 'is-open': open[i], 'is-dimmed': drawnIndex >= 0 && !open[i] }"
          :style="{ '--i': i }"
        >
          <button
            type="button"
            class="ny-wish-card"
            :aria-pressed="open[i]"
            :aria-label="`第 ${i + 1} 张地标签${open[i] ? `：${wish.place}，${wish.line}` : `，${wish.place}，点击翻开`}`"
            @click="toggle(i)"
          >
            <span class="ny-wish-front">
              <img
                class="ny-wish-img"
                :src="wish.image"
                :alt="wish.imageAlt"
                loading="lazy"
                decoding="async"
              />
              <span class="ny-wish-no">{{ wish.no }}</span>
              <span class="ny-wish-place">{{ wish.place }}</span>
              <span class="ny-wish-tap">{{ wish.year }} · 点击翻开</span>
            </span>
            <span class="ny-wish-back">
              <span class="ny-wish-char">{{ wish.place }}</span>
              <span class="ny-wish-line">{{ wish.line }}</span>
              <span class="ny-wish-year">{{ wish.year }}</span>
            </span>
          </button>
        </div>
      </div>

      <p class="ny-wishes-hint ny-rise" style="--d: 480">
        <span class="ny-sq" aria-hidden="true"></span>
        <template v-if="drawnWish">已抽中「{{ drawnWish.place }}」—— </template
        >三处地标，抽中哪张都算数。
      </p>
    </div>
  </section>
</template>
