<script setup>
/**
 * 第 7 幕 · 新年签：三张白卡（1px 黑框），点击留白翻开——不用 3D 翻转，
 * 正面是编号 + 2027，翻开后交叉淡入大字与一句签文。
 * 离开本幕自动复位；reduce-motion 下无过渡。
 */
import { ref, watch } from 'vue';
import { NEW_YEAR, WISHES } from '../data/content.js';

const props = defineProps({
  active: { type: Boolean, default: false },
});

const open = ref(WISHES.map(() => false));
const reset = () => {
  open.value = WISHES.map(() => false);
};
const toggle = (i) => {
  open.value[i] = !open.value[i];
};

watch(
  () => props.active,
  (on) => {
    if (!on) reset();
  },
);
</script>

<template>
  <section class="ny-scene ny-scene--wishes" :class="{ 'is-active': active }" data-scene="wishes">
    <div class="ny-inner ny-wishes">
      <p class="ny-eyebrow ny-rise" style="--d: 0">07 · 新年签</p>
      <h2 class="ny-wishes-lead ny-rise" style="--d: 80">抽一张，给 {{ NEW_YEAR }}</h2>

      <div class="ny-wish-deck">
        <div
          v-for="(wish, i) in WISHES"
          :key="wish.key"
          class="ny-wish"
          :class="{ 'is-open': open[i] }"
          :style="{ '--i': i }"
        >
          <button
            type="button"
            class="ny-wish-card"
            :aria-pressed="open[i]"
            :aria-label="`第 ${i + 1} 张新年签${open[i] ? `：${wish.char}，${wish.line}` : '，点击翻开'}`"
            @click="toggle(i)"
          >
            <span class="ny-wish-front">
              <span class="ny-wish-no">{{ wish.no }}</span>
              <span class="ny-wish-year">{{ NEW_YEAR }}</span>
              <span class="ny-wish-tap">点击翻开</span>
            </span>
            <span class="ny-wish-back">
              <span class="ny-wish-char">{{ wish.char }}</span>
              <span class="ny-wish-line">{{ wish.line }}</span>
            </span>
          </button>
        </div>
      </div>

      <p class="ny-wishes-hint ny-rise" style="--d: 480">三张签，抽中哪张都算数。</p>
    </div>
  </section>
</template>
