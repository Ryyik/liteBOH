<script setup>
/**
 * 第 7 幕 · 新年签：三张扇形纸卡，轻触 3D 翻转出签面（大字 + 一句签文）。
 * 离开本幕时自动复位；reduce-motion 下翻转无过渡（瞬间切换）。
 */
import { ref, watch } from 'vue';
import { WISHES } from '../data/content.js';

const props = defineProps({
  active: { type: Boolean, default: false },
});

const flipped = ref(WISHES.map(() => false));
const reset = () => {
  flipped.value = WISHES.map(() => false);
};
const toggle = (i) => {
  flipped.value[i] = !flipped.value[i];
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
      <h2 class="ny-wishes-lead ny-rise" style="--d: 80">
        <span class="ny-headline-thin">抽一张，</span><strong>给 2027</strong>
      </h2>

      <div class="ny-wish-deck">
        <div
          v-for="(wish, i) in WISHES"
          :key="wish.key"
          class="ny-wish"
          :class="[`ny-wish--${wish.color}`, { 'is-flipped': flipped[i] }]"
          :style="{ '--i': i, '--r': `${(i - 1) * 5}deg` }"
        >
          <button
            type="button"
            class="ny-wish-card"
            :aria-pressed="flipped[i]"
            :aria-label="`第 ${i + 1} 张新年签${flipped[i] ? `：${wish.char}，${wish.line}` : '，轻触翻开'}`"
            @click="toggle(i)"
          >
            <span class="ny-wish-inner">
              <span class="ny-wish-face ny-wish-front">
                <span class="ny-wish-band" aria-hidden="true"></span>
                <span class="ny-wish-no">{{ wish.label }}</span>
                <span class="ny-wish-year">2027</span>
                <span class="ny-wish-tap">轻触翻开</span>
              </span>
              <span class="ny-wish-face ny-wish-back">
                <span class="ny-wish-band" aria-hidden="true"></span>
                <span class="ny-wish-char">{{ wish.char }}</span>
                <span class="ny-wish-line">{{ wish.line }}</span>
                <span class="ny-wish-seal" aria-hidden="true">签</span>
              </span>
            </span>
          </button>
        </div>
      </div>

      <p class="ny-wishes-hint ny-rise" style="--d: 520">三张签，抽中哪张都算数。</p>
    </div>
  </section>
</template>
