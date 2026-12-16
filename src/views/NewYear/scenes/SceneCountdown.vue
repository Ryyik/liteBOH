<script setup>
/**
 * 第 2 幕 · 倒数：3 → 2 → 1，归零时「2027 来了」+ 彩纸。
 * 激活时自动开跑（每 720ms 跳一格）；可点「跳过倒数」；离开后复位，
 * 再次滚入可完整重播；reduce-motion 直接落定终态。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import confetti from 'canvas-confetti';
import { COUNTDOWN_CN, FOUR_COLORS, NEW_YEAR } from '../data/content.js';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
});

const CIRC = 2 * Math.PI * 88;
const STEP_MS = 720;

const step = ref(3);
const done = ref(false);
let timers = [];

const clearTimers = () => {
  for (const id of timers) clearTimeout(id);
  timers = [];
};

function fire() {
  if (props.reduce) return;
  try {
    confetti({
      particleCount: 80,
      spread: 74,
      startVelocity: 34,
      origin: { x: 0.5, y: 0.52 },
      colors: FOUR_COLORS,
      disableForReducedMotion: true,
    });
  } catch {
    /* 彩纸只是点缀，失败静默 */
  }
}

function start() {
  clearTimers();
  if (props.reduce) {
    step.value = 1;
    done.value = true;
    return;
  }
  step.value = 3;
  done.value = false;
  timers.push(
    setTimeout(() => {
      step.value = 2;
    }, STEP_MS),
  );
  timers.push(
    setTimeout(() => {
      step.value = 1;
    }, STEP_MS * 2),
  );
  timers.push(
    setTimeout(() => {
      done.value = true;
      fire();
    }, STEP_MS * 3),
  );
}

function skip() {
  clearTimers();
  step.value = 1;
  done.value = true;
  fire();
}

watch(
  () => props.active,
  (on) => {
    if (on) {
      start();
      return;
    }
    clearTimers();
    step.value = 3;
    done.value = false;
  },
  { immediate: true },
);

const dashOffset = computed(() => {
  const p = done.value ? 1 : (4 - step.value) / 3;
  return CIRC * (1 - p);
});

onBeforeUnmount(clearTimers);
</script>

<template>
  <section
    class="ny-scene ny-scene--countdown"
    :class="{ 'is-active': active }"
    data-scene="countdown"
  >
    <div class="ny-inner ny-countdown">
      <p class="ny-eyebrow ny-rise" style="--d: 60">02 · 倒数</p>

      <div class="ny-countdown-stage">
        <div class="ny-countdown-ring" aria-hidden="true">
          <svg viewBox="0 0 200 200">
            <circle class="ny-ring-track" cx="100" cy="100" r="88" />
            <circle
              class="ny-ring-fill"
              cx="100"
              cy="100"
              r="88"
              :stroke-dasharray="CIRC"
              :stroke-dashoffset="dashOffset"
            />
          </svg>
        </div>

        <div class="ny-countdown-live" aria-live="polite">
          <Transition name="ny-tick" mode="out-in">
            <div v-if="!done" :key="step" class="ny-count-tick">
              <span class="ny-count-num">{{ step }}</span>
              <span class="ny-count-cn">{{ COUNTDOWN_CN[step] }}</span>
            </div>
            <div v-else key="done" class="ny-count-done-wrap">
              <h2 class="ny-count-done">{{ NEW_YEAR }}<span>来了</span></h2>
              <p class="ny-count-sub">把最后三秒，留给一起走过来的人。</p>
            </div>
          </Transition>
        </div>
      </div>

      <button v-if="!done" type="button" class="ny-text-btn" @click="skip">跳过倒数</button>
    </div>
  </section>
</template>
