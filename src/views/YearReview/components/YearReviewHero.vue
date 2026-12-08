<script setup>
/**
 * 回顾历程英雄区 —— 年度回顾页开场。
 *
 * 编舞（用户 2026-12-08 口径）：
 *   · 图片翻页式切换，节奏由慢到快（间隔 1050ms→340ms 递减，翻转时长同步收紧）；
 *   · 中心句用 difference 混合「跟随每张图映射取色」，逐字出现；
 *   · 全部出现后整句放大，最后落定到暖金主视觉。
 * 文字是单元素（字符 span）做填充态切换，绝不出现多份文字叠在一起。
 * 点击/滚动可跳过；reduce-motion 直接落到定帧。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/utils/motion.js';

const props = defineProps({
  frames: { type: Array, default: () => [] },
  title: { type: String, default: '回顾你在方块之家的一年' },
  year: { type: String, default: '2026' },
  subtitle: { type: String, default: '把这一年的每一次相聚，都收进这里。' },
});

const emit = defineEmits(['landed']);

const REVEAL_MS = 5200;
const GROW_MS = 1000;
const FLIP_FROM_MS = 1050;
const FLIP_TO_MS = 340;

const GRADS = [
  'radial-gradient(circle at 30% 32%, #2a2f4a, #070709)',
  'radial-gradient(circle at 68% 42%, #3a2440, #070709)',
  'linear-gradient(135deg, #14203a, #070709)',
  'radial-gradient(circle at 50% 60%, #2b2418, #070709)',
];

const phase = ref('reveal'); // reveal | grow | land
const reduce = ref(false);
const pages = ref([]);
const revealedCount = ref(0);
const lastSrc = ref('');

const chars = computed(() => Array.from(props.title || ''));
const photoFrames = computed(() => (props.frames || []).filter((f) => f && f.src));
const phaseClass = computed(() => `is-${phase.value}`);

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const gradientFor = (i) => GRADS[i % GRADS.length];

let uid = 0;
let framePtr = -1;
let flipTimer = 0;
let revealTimer = 0;
let growTimer = 0;
let revealStart = 0;

function nextFrame() {
  const list = photoFrames.value;
  if (!list.length) {
    uid += 1;
    return { uid, src: '', grad: gradientFor(uid) };
  }
  framePtr = (framePtr + 1) % list.length;
  uid += 1;
  return { uid, src: list[framePtr].src };
}

function pushPage(page) {
  pages.value.unshift(page);
  if (pages.value.length > 4) pages.value.length = 4;
}

function scheduleFlip() {
  if (phase.value === 'land' || reduce.value) return;
  const p = Math.min(1, (now() - revealStart) / REVEAL_MS);
  const interval = FLIP_FROM_MS - (FLIP_FROM_MS - FLIP_TO_MS) * p;
  const page = nextFrame();
  page.dur = Math.round(interval * 0.92);
  pushPage(page);
  flipTimer = window.setTimeout(scheduleFlip, interval);
}

const totalChars = computed(() => chars.value.length);

function revealStep() {
  if (revealedCount.value < totalChars.value) {
    revealedCount.value += 1;
    const interval = Math.max(120, (REVEAL_MS - 400) / Math.max(totalChars.value, 1));
    revealTimer = window.setTimeout(revealStep, interval);
  } else {
    startGrow();
  }
}

function startGrow() {
  window.clearTimeout(revealTimer);
  phase.value = 'grow';
  growTimer = window.setTimeout(land, GROW_MS);
}

function land() {
  window.clearTimeout(flipTimer);
  window.clearTimeout(revealTimer);
  window.clearTimeout(growTimer);
  revealedCount.value = totalChars.value;
  lastSrc.value = photoFrames.value[framePtr]?.src || photoFrames.value[0]?.src || '';
  phase.value = 'land';
  emit('landed');
}

function skip() {
  land();
}

onMounted(() => {
  reduce.value = prefersReducedMotion();
  const first = nextFrame();
  first.dur = FLIP_FROM_MS;
  pages.value = [first];
  if (reduce.value) {
    land();
    return;
  }
  revealStart = now();
  flipTimer = window.setTimeout(scheduleFlip, FLIP_FROM_MS);
  revealTimer = window.setTimeout(revealStep, 400);
});

onBeforeUnmount(() => {
  window.clearTimeout(flipTimer);
  window.clearTimeout(revealTimer);
  window.clearTimeout(growTimer);
});
</script>

<template>
  <section
    class="yr-hero"
    :class="[phaseClass, { 'is-reduce': reduce }]"
    aria-label="方块之家年度回顾开场"
  >
    <!-- 图片：翻页式大图，全亮、无边框无阴影 -->
    <div class="yr-flux" aria-hidden="true">
      <div
        v-for="(page, i) in pages"
        :key="page.uid"
        class="yr-page"
        :style="{
          backgroundImage: page.src ? `url(${page.src})` : page.grad,
          '--flip-dur': `${page.dur || FLIP_FROM_MS}ms`,
          zIndex: pages.length - i,
        }"
      ></div>
    </div>

    <!-- 收尾定帧底图 -->
    <div
      class="yr-final-bg"
      :style="{ backgroundImage: lastSrc ? `url(${lastSrc})` : 'none' }"
      aria-hidden="true"
    ></div>

    <div class="yr-grain" aria-hidden="true"></div>

    <!-- 固定中心文字：逐字出现 → 放大，单元素不层叠 -->
    <div class="yr-anchor-wrap">
      <p class="yr-kicker">BOH · 年度回顾 · {{ year }}</p>
      <h1 class="yr-anchor" :class="phaseClass">
        <span
          v-for="(ch, i) in chars"
          :key="i"
          class="yr-char"
          :class="{ 'is-shown': i < revealedCount }"
          >{{ ch === ' ' ? '\u00A0' : ch }}</span
        >
      </h1>
      <p class="yr-sub" :class="{ 'is-shown': phase === 'land' }">{{ subtitle }}</p>
    </div>

    <button v-if="!reduce && phase !== 'land'" type="button" class="yr-skip" @click="skip">
      跳过开场
    </button>
    <div class="yr-cue" :class="{ visible: phase === 'land' }">
      <span>向下滚动，回顾这一年</span>
      <i />
    </div>
  </section>
</template>

<style scoped>
.yr-hero {
  position: relative;
  isolation: isolate;
  height: 100svh;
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

/* 翻页容器 */
.yr-flux {
  position: absolute;
  inset: 0;
  perspective: 1300px;
  perspective-origin: 50% 0%;
}
.yr-page {
  position: absolute;
  inset: 0;
  background-position: center center;
  background-size: cover;
  background-repeat: no-repeat;
  transform-origin: 50% 0%;
  backface-visibility: hidden;
  will-change: transform, opacity;
  animation: yr-flip-in var(--flip-dur, 900ms) cubic-bezier(0.22, 0.61, 0.36, 1) both;
}
@keyframes yr-flip-in {
  from {
    transform: rotateX(-92deg);
    opacity: 0.15;
  }
  55% {
    opacity: 1;
  }
  to {
    transform: rotateX(0deg);
    opacity: 1;
  }
}
.is-land .yr-flux {
  opacity: 0;
  transition: opacity 0.7s ease;
}

/* 收尾定帧底图 */
.yr-final-bg {
  position: absolute;
  inset: 0;
  background-position: center center;
  background-size: cover;
  filter: blur(28px) brightness(0.4) saturate(1.15);
  transform: scale(1.2);
  opacity: 0;
  transition: opacity 1s ease;
}
.is-land .yr-final-bg {
  opacity: 1;
}

/* 颗粒（极轻，仅质感，不压暗画面） */
.yr-grain {
  position: absolute;
  inset: 0;
  opacity: 0.06;
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>");
}

/* ── 固定中心文字 ── */
.yr-anchor-wrap {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(14px, min(2.6vh, 3vw), 28px);
  padding: 0 20px;
  text-align: center;
  pointer-events: none;
}
.yr-kicker {
  margin: 0;
  font-size: clamp(11px, min(1.4vw, 2.4vh), 16px);
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.94);
  text-shadow:
    0 2px 16px rgba(0, 0, 0, 0.85),
    0 0 4px rgba(0, 0, 0, 0.65);
}
.yr-anchor {
  display: inline-block;
  margin: 0;
  max-width: min(92vw, 1040px);
  font-size: clamp(1.9rem, min(6.6vw, 11vh), 5.6rem);
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.01em;
  /* 文字跟随图片映射取色：difference 让字色随每张图的明暗自动反转 */
  color: #ffffff;
  mix-blend-mode: difference;
  transform-origin: center center;
  will-change: transform;
  transition:
    transform 0.9s cubic-bezier(0.16, 1, 0.3, 1),
    color 0.4s ease;
}
.is-grow .yr-anchor,
.is-land .yr-anchor {
  transform: scale(1.14);
}
.is-land .yr-anchor {
  mix-blend-mode: normal;
  color: #ffce6b;
  text-shadow: 0 10px 40px rgba(255, 179, 71, 0.35);
}
.yr-char {
  display: inline-block;
  opacity: 0;
  transform: translateY(0.32em) scale(0.92);
  filter: blur(7px);
  transition:
    opacity 0.5s ease,
    transform 0.5s cubic-bezier(0.16, 1, 0.3, 1),
    filter 0.5s ease;
}
.yr-char.is-shown {
  opacity: 1;
  transform: none;
  filter: none;
}
.yr-sub {
  max-width: min(88vw, 640px);
  margin: 0;
  font-size: clamp(12px, min(1.5vw, 2.6vh), 17px);
  font-weight: 500;
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.92);
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.85);
  opacity: 0;
  transition: opacity 0.8s ease 0.2s;
}
.yr-sub.is-shown {
  opacity: 1;
}

/* ── 跳过与滚动提示 ── */
.yr-skip {
  position: absolute;
  top: clamp(16px, 3vw, 28px);
  right: clamp(16px, 3vw, 28px);
  z-index: 5;
  padding: 8px 16px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 999px;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.85);
  background: rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease;
}
.yr-skip:hover {
  background: rgba(0, 0, 0, 0.46);
  border-color: rgba(255, 255, 255, 0.5);
}
.yr-cue {
  position: absolute;
  left: 50%;
  bottom: clamp(24px, 4vw, 46px);
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  transform: translateX(-50%);
  color: rgba(255, 255, 255, 0.8);
  font-size: 13px;
  letter-spacing: 0.04em;
  opacity: 0;
  transition: opacity 0.6s ease 0.4s;
}
.yr-cue.visible {
  opacity: 1;
}
.yr-cue i {
  width: 1px;
  height: 34px;
  background: linear-gradient(rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0));
  animation: yr-cue-bob 1.8s ease-in-out infinite;
}
@keyframes yr-cue-bob {
  0%,
  100% {
    transform: translateY(0);
    opacity: 0.4;
  }
  50% {
    transform: translateY(6px);
    opacity: 1;
  }
}

/* ── 降级：reduce-motion ── */
.yr-hero.is-reduce .yr-page {
  animation: none;
}
.yr-hero.is-reduce .yr-cue i {
  animation: none;
}

/* 横屏矮视口：收紧宽度与提示，整屏完整可见 */
@media (orientation: landscape) and (max-height: 560px) {
  .yr-anchor {
    max-width: min(74vw, 900px);
  }
  .yr-cue {
    bottom: 14px;
    gap: 6px;
  }
  .yr-cue i {
    height: 20px;
  }
}
</style>
