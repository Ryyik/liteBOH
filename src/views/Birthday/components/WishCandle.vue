<template>
  <div class="bd-candle-layout">
    <div class="bd-candle-card" :class="{ 'is-wished': hasMadeWish }">
      <div class="bd-candle-glow" :class="{ 'is-active': !hasMadeWish }" aria-hidden="true"></div>

      <div class="bd-candle-visual" aria-hidden="true">
        <span class="bd-flame" :class="{ 'is-out': hasMadeWish }"></span>
        <span class="bd-smoke" :class="{ 'is-visible': showSmoke }"></span>
        <span class="bd-candle-body"><span class="bd-wick"></span></span>
      </div>

      <canvas
        v-if="burstEnabled"
        ref="burstCanvas"
        class="bd-burst-canvas"
        aria-hidden="true"
      ></canvas>

      <button type="button" class="bd-candle-btn" :disabled="hasMadeWish" @click="makeWish">
        <WandSparkles :size="16" stroke-width="2.2" aria-hidden="true" />
        <span>{{ hasMadeWish ? '愿望已送达 ✨' : '点击许愿' }}</span>
      </button>
    </div>

    <div class="bd-note-card">
      <span class="bd-note-eyebrow">Birthday Note</span>
      <h3>{{ nameLine }}，生日快乐 🎂</h3>
      <p>
        这一页只在属于你的日子里变得热闹。愿你新的一岁继续有朋友、有地图、有夜晚冒险，也有许多刚刚好的好运。
      </p>
      <div class="bd-note-metrics">
        <div>
          <strong>{{ displayDate }}</strong>
          <span>生日日期</span>
        </div>
        <div>
          <strong>{{ wishCount }}</strong>
          <span>祝福收录</span>
        </div>
        <div>
          <strong>BOH</strong>
          <span>专属会场</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import confetti from 'canvas-confetti';
import { WandSparkles } from 'lucide-vue-next';
import { bohtoast } from '@/components/ui/boh-toast-controller.js';
import { isLitePerf, prefersReducedMotion } from '@/utils/motion.js';

const props = defineProps({
  nameLine: { type: String, default: '朋友' },
  displayDate: { type: String, default: '--' },
  isToday: { type: Boolean, default: false },
  wishCount: { type: Number, default: 0 },
});

const hasMadeWish = ref(false);
const showSmoke = ref(false);
const burstEnabled = ref(false);
const burstCanvas = ref(null);

let burst = null;
let introTimer = null;

const readToken = (name) => {
  if (typeof window === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
};

const fireBurst = () => {
  if (!burst) return;
  const colors = [
    readToken('--boh-accent'),
    readToken('--boh-warning'),
    readToken('--boh-success'),
    readToken('--liquid-text-primary'),
  ].filter(Boolean);
  burst({
    particleCount: 80,
    spread: 70,
    startVelocity: 35,
    origin: { x: 0.5, y: 0.55 },
    colors,
  });
};

const makeWish = () => {
  if (hasMadeWish.value) return;
  hasMadeWish.value = true;
  showSmoke.value = true;
  fireBurst();
  bohtoast.show('ok', '愿望已送达 ✨');
};

/** 供父级「重置许愿」调用 */
const restart = () => {
  hasMadeWish.value = false;
  showSmoke.value = false;
};

defineExpose({ restart });

onMounted(() => {
  if (typeof window === 'undefined') return;
  if (prefersReducedMotion() || isLitePerf()) return;
  let supports2d = false;
  try {
    supports2d = Boolean(document.createElement('canvas').getContext('2d'));
  } catch {
    supports2d = false;
  }
  if (!supports2d) return;
  burstEnabled.value = true;
  /* 等 v-if 的 canvas 落进 DOM 再创建实例 */
  requestAnimationFrame(() => {
    const element = burstCanvas.value;
    if (!element) return;
    /* ⚠️ 不开 useWorker：worker 模式会 transferControlToOffscreen，
       一旦这个 canvas 被 html2canvas 克隆（生成海报会克隆整页），
       浏览器会抛「Cannot transfer control from a canvas that has a rendering context」。
       单次 80 颗粒子的主线程开销可忽略。 */
    burst = confetti.create(element, { resize: true });
    if (props.isToday) {
      introTimer = window.setTimeout(fireBurst, 500);
    }
  });
});

onBeforeUnmount(() => {
  if (introTimer) {
    clearTimeout(introTimer);
    introTimer = null;
  }
  if (burst && typeof burst.reset === 'function') burst.reset();
  burst = null;
});
</script>

<style scoped>
.bd-candle-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
  gap: 16px;
}

.bd-candle-card,
.bd-note-card {
  position: relative;
  border-radius: var(--liquid-radius-lg);
  background: var(--liquid-bg);
  -webkit-backdrop-filter: var(--liquid-filter-lg);
  backdrop-filter: var(--liquid-filter-lg);
  box-shadow:
    var(--liquid-highlight),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow-sm);
}

.bd-candle-card {
  min-height: 280px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 32px 24px;
  overflow: hidden;
}

.bd-candle-glow {
  position: absolute;
  z-index: 0;
  width: 220px;
  height: 220px;
  border-radius: 50%;
  background: var(--boh-warning);
  opacity: 0.1;
  filter: blur(46px);
  transition: opacity var(--duration-slow) var(--ease-out);
}

.bd-candle-glow.is-active {
  opacity: 0.18;
}

.bd-candle-visual {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.bd-candle-body {
  position: relative;
  width: 42px;
  height: 132px;
  border-radius: 10px;
  background: var(--boh-bg-elevated);
  box-shadow:
    inset 0 1px 0 var(--liquid-border-strong),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow-sm);
}

.bd-wick {
  position: absolute;
  top: -10px;
  left: 50%;
  width: 2px;
  height: 12px;
  transform: translateX(-50%);
  border-radius: 2px;
  background: var(--liquid-text-tertiary);
}

.bd-flame {
  position: relative;
  width: 18px;
  height: 30px;
  margin-bottom: 4px;
  border-radius: 50% 50% 50% 50% / 62% 62% 38% 38%;
  background: var(--boh-warning);
  box-shadow: 0 0 24px var(--boh-warning);
  transform-origin: 50% 100%;
  animation: bdFlame 1.8s var(--ease-in-out) infinite alternate;
  transition:
    opacity var(--duration-slow) var(--ease-out),
    transform var(--duration-slow) var(--ease-out);
}

.bd-flame.is-out {
  opacity: 0;
  transform: scaleY(0.2);
}

.bd-smoke {
  position: absolute;
  top: 4px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid var(--liquid-text-tertiary);
  opacity: 0;
  transform: translateY(0) scale(0.6);
  transition:
    opacity var(--duration-slow) var(--ease-out),
    transform var(--duration-slow) var(--ease-out);
}

.bd-smoke.is-visible {
  opacity: 0.5;
  transform: translateY(-28px) scale(1.4);
}

.bd-burst-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.bd-candle-btn {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  padding: 0 22px;
  border: 0;
  border-radius: var(--liquid-radius-pill);
  background: var(--hero-accent);
  color: #fff;
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) ease,
    transform var(--duration-fast) ease;
}

.bd-candle-btn:disabled {
  opacity: 0.5;
  cursor: default;
  transform: none;
}

@media (hover: hover) {
  .bd-candle-btn:not(:disabled):hover {
    background: var(--hero-accent-hover);
    transform: translateY(-1px);
  }
}

.bd-candle-btn:active {
  transform: scale(0.98);
  transition-duration: var(--duration-press);
}

.bd-candle-btn:focus-visible {
  outline: 3px solid var(--boh-accent-soft);
  outline-offset: 3px;
}

/* ── 右侧祝福卡 ── */
.bd-note-card {
  padding: 28px 28px 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.bd-note-eyebrow {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--hero-accent);
}

.bd-note-card h3 {
  margin: 0;
  font-size: clamp(20px, 2.4vw, 26px);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.02em;
  color: var(--hero-text);
}

.bd-note-card p {
  margin: 0;
  font-size: 15px;
  line-height: 1.6;
  color: var(--hero-text-secondary);
}

.bd-note-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 10px;
  padding-top: 16px;
  border-top: 1px solid var(--liquid-border-hairline);
}

.bd-note-metrics div {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bd-note-metrics strong {
  font-size: 18px;
  font-weight: 700;
  color: var(--hero-text);
}

.bd-note-metrics span {
  font-size: 12px;
  color: var(--hero-text-muted);
}

@keyframes bdFlame {
  from {
    transform: rotate(-2deg) scaleY(1);
  }
  to {
    transform: rotate(2deg) scaleY(1.08);
  }
}

@media (max-width: 760px) {
  .bd-candle-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .bd-candle-card {
    min-height: 240px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bd-flame,
  .bd-candle-glow,
  .bd-smoke {
    animation: none;
    transition: none;
  }
}
</style>
