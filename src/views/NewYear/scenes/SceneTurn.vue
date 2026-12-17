<script setup>
/**
 * 第 2 幕 · 跨年：2026 → 2027 的「里程表」式年份滚动。
 * 没有 3-2-1 倒数、没有圆环：四位数字逐位纵滚（位间 70ms），底下一条 1px 线
 * 从左走到右（2.4s），走完闪一帧反色并把年份落定为 2027。可点「跳过」。
 * reduce-motion 直接落定终态（无过渡）。
 */
import { onBeforeUnmount, ref, watch } from 'vue';
import { NEW_YEAR, RECAP_YEAR } from '../data/content.js';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
});

const from = String(RECAP_YEAR);
const to = String(NEW_YEAR);
const turned = ref(false);
const flash = ref(false);
let timer = 0;
let flashTimer = 0;

function finish() {
  clearTimeout(timer);
  timer = 0;
  turned.value = true;
}

function flashOnce() {
  if (props.reduce) return;
  flash.value = true;
  flashTimer = setTimeout(() => {
    flash.value = false;
  }, 180);
}

function start() {
  clearTimeout(timer);
  if (props.reduce) {
    turned.value = true;
    return;
  }
  turned.value = false;
  timer = setTimeout(() => {
    finish();
    flashOnce();
  }, 2400);
}

watch(
  () => props.active,
  (on) => {
    if (on) {
      start();
      return;
    }
    clearTimeout(timer);
    clearTimeout(flashTimer);
    flash.value = false;
    turned.value = false;
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearTimeout(timer);
  clearTimeout(flashTimer);
});
</script>

<template>
  <section
    class="ny-scene ny-scene--turn"
    :class="{ 'is-active': active, 'is-turned': turned, 'is-flash': flash }"
    data-scene="turn"
  >
    <div class="ny-inner">
      <p class="ny-eyebrow ny-rise" style="--d: 0">02 · 跨年</p>

      <h2 class="ny-turn-title ny-rise" style="--d: 70">
        从 {{ RECAP_YEAR }}，到 {{ NEW_YEAR }}。
      </h2>

      <div class="ny-turn-board" aria-live="polite">
        <span
          v-for="(_, i) in 4"
          :key="i"
          class="ny-turn-cell"
          :style="{ '--i': i }"
          aria-hidden="true"
        >
          <span class="ny-turn-col">
            <span>{{ from[i] }}</span>
            <span>{{ to[i] }}</span>
          </span>
        </span>
        <span class="ny-sr-only">{{ RECAP_YEAR }} 到 {{ NEW_YEAR }}</span>
      </div>

      <div class="ny-turn-track" aria-hidden="true">
        <span class="ny-turn-fill"></span>
      </div>

      <div class="ny-turn-foot">
        <p class="ny-turn-note ny-rise" style="--d: 520">
          时间走到这里，前一年的事情就都成了回忆。
        </p>
        <button v-if="!turned" type="button" class="ny-text-btn" @click="finish">跳过</button>
        <p v-else class="ny-turn-done ny-rise">— 写给新的 365 天 —</p>
      </div>
    </div>
  </section>
</template>
