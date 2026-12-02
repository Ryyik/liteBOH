<template>
  <section ref="stageRef" class="bd-stage" :class="{ 'is-today': isToday }" aria-label="生日会">
    <div class="bd-glow bd-glow-a" aria-hidden="true"></div>
    <div class="bd-glow bd-glow-b" aria-hidden="true"></div>
    <div class="bd-ring" aria-hidden="true"></div>

    <article class="bd-card">
      <div class="bd-depth">
        <div class="bd-copy">
          <p class="bd-eyebrow">
            <PartyPopper :size="15" stroke-width="2.4" aria-hidden="true" />
            <span v-if="isToday">今日限定 · 生日会已开启</span>
            <span v-else>生日倒计时</span>
          </p>

          <h1 class="bd-title">
            <span class="bd-title-line">{{ nameLine }}，</span>
            <span class="bd-title-line bd-title-accent">生日快乐</span>
          </h1>

          <p class="bd-subtitle">{{ subtitle }}</p>

          <div class="bd-meta">
            <span v-if="isToday" class="bd-meta-pill">
              <Cake :size="16" stroke-width="2" aria-hidden="true" />
              <span>{{ displayDate }} · 今日限定会场</span>
            </span>
            <span v-else class="bd-meta-pill">
              <CalendarHeart :size="16" stroke-width="2" aria-hidden="true" />
              <span
                >距离 {{ displayDate }} 还有 <strong>{{ daysUntil }}</strong> 天</span
              >
            </span>
          </div>

          <div class="bd-actions">
            <button type="button" class="bd-btn is-primary" @click="emit('scroll-to', 'candle')">
              <WandSparkles :size="17" stroke-width="2.2" aria-hidden="true" />
              <span>许个愿</span>
            </button>
            <button type="button" class="bd-btn is-ghost" @click="emit('scroll-to', 'flip')">
              <BookHeart :size="17" stroke-width="2.2" aria-hidden="true" />
              <span>看祝福</span>
            </button>
            <button type="button" class="bd-btn is-ghost" @click="emit('scroll-to', 'write')">
              <PenLine :size="17" stroke-width="2.2" aria-hidden="true" />
              <span>写祝福</span>
            </button>
          </div>
        </div>

        <div class="bd-visual">
          <span class="bd-orb bd-orb-a" aria-hidden="true"></span>
          <span class="bd-orb bd-orb-b" aria-hidden="true"></span>
          <div class="bd-cake-tile">
            <img
              :src="cakeImg"
              alt="生日蛋糕"
              class="bd-cake-img"
              loading="lazy"
              decoding="async"
            />
          </div>
        </div>
      </div>
    </article>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import {
  BookHeart,
  Cake,
  CalendarHeart,
  PartyPopper,
  PenLine,
  WandSparkles,
} from 'lucide-vue-next';
import cakeImg from '@/assets/images/cake202512.webp?url';
import { useStageMotion } from '@/composables/useStageMotion.js';

defineProps({
  nameLine: { type: String, default: '朋友' },
  displayDate: { type: String, default: '--' },
  isToday: { type: Boolean, default: false },
  daysUntil: { type: Number, default: 0 },
  subtitle: { type: String, default: '' },
});

const emit = defineEmits(['scroll-to']);

const stageRef = ref(null);

/* 页面首屏：桌面 ±3° 倾斜 + 指针视差；触屏 / reduced-motion 由 composable 降级 */
useStageMotion(stageRef, { tilt: 3, shift: 10 });
</script>

<style scoped>
/* ============================================================
   生日会 3D 舞台（白玻璃）
   · perspective 只声明在本组件，preserve-3d 只在 .bd-depth
   · 倾斜 / 位移全部读 useStageMotion 写入的 --stage-* 变量
   · 颜色只用 --liquid-* / --hero-* / --boh-bg-*，零裸色
   ============================================================ */

.bd-stage {
  position: relative;
  min-height: clamp(540px, 84svh, 800px);
  display: grid;
  place-items: center;
  padding: 132px 24px 72px;
  background: var(--boh-bg-primary);
  perspective: 1200px;
  isolation: isolate;
  overflow: hidden;
}

.bd-glow {
  position: absolute;
  z-index: -1;
  border-radius: 50%;
  background: var(--boh-bg-secondary);
  filter: blur(72px);
  opacity: 0.6;
  pointer-events: none;
}

.bd-glow-a {
  width: 46vmax;
  height: 46vmax;
  top: -18%;
  left: -8%;
}

.bd-glow-b {
  width: 34vmax;
  height: 34vmax;
  right: -6%;
  bottom: -16%;
}

.bd-ring {
  position: absolute;
  z-index: -1;
  width: min(70vw, 760px);
  aspect-ratio: 1;
  border-radius: 50%;
  border: 1px solid var(--liquid-border-hairline);
  pointer-events: none;
}

.bd-card {
  position: relative;
  width: 100%;
  max-width: 1120px;
  transform: rotateX(var(--stage-rx, 0deg)) rotateY(var(--stage-ry, 0deg));
  transition: transform var(--duration-fast) var(--ease-out);
  animation: bdCardFade var(--duration-page) var(--ease-emphasized) both;
}

.bd-depth {
  display: grid;
  grid-template-columns: minmax(0, 1.02fr) minmax(0, 0.98fr);
  align-items: center;
  gap: clamp(16px, 3vw, 40px);
  padding: clamp(32px, 5vw, 64px);
  background: var(--liquid-bg);
  -webkit-backdrop-filter: var(--liquid-filter-lg);
  backdrop-filter: var(--liquid-filter-lg);
  border-radius: var(--liquid-radius-lg);
  box-shadow:
    var(--liquid-highlight),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow);
  transform-style: preserve-3d;
  animation: bdDepthReveal var(--duration-page) var(--ease-emphasized) both;
}

.bd-copy {
  transform: translateZ(0);
}

.bd-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 20px;
  padding: 7px 14px;
  border-radius: var(--liquid-radius-pill);
  background: var(--liquid-bg-subtle);
  box-shadow: inset 0 0 0 1px var(--liquid-border-hairline);
  color: var(--hero-accent);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.bd-title {
  margin: 0;
  font-size: var(--hero-headline-l);
  font-weight: 700;
  line-height: 1.04;
  letter-spacing: -0.03em;
  color: var(--hero-text);
}

.bd-title-line {
  display: block;
}

.bd-title-accent {
  color: var(--hero-accent);
}

.bd-subtitle {
  margin: 20px 0 0;
  max-width: 34ch;
  font-size: var(--hero-sub-size);
  line-height: 1.5;
  color: var(--hero-text-secondary);
}

.bd-meta {
  margin-top: 24px;
}

.bd-meta-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-radius: var(--liquid-radius-pill);
  background: var(--liquid-bg-subtle);
  box-shadow: inset 0 0 0 1px var(--liquid-border-hairline);
  color: var(--hero-text-secondary);
  font-size: 14px;
  font-weight: 500;
}

.bd-meta-pill strong {
  color: var(--hero-accent);
  font-weight: 700;
}

.bd-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 30px;
}

.bd-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 48px;
  padding: 0 22px;
  border: 0;
  border-radius: var(--liquid-radius-pill);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) ease,
    transform var(--duration-fast) ease;
}

.bd-btn.is-primary {
  background: var(--hero-accent);
  color: #fff;
}

.bd-btn.is-ghost {
  background: var(--liquid-bg-subtle);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  backdrop-filter: var(--liquid-filter-sm);
  box-shadow: inset 0 0 0 1px var(--liquid-border-hairline);
  color: var(--hero-text);
}

@media (hover: hover) {
  .bd-btn:hover {
    transform: translateY(-1px);
  }
  .bd-btn.is-primary:hover {
    background: var(--hero-accent-hover);
  }
}

.bd-btn:active {
  transform: scale(0.98);
  transition-duration: var(--duration-press);
}

.bd-btn:focus-visible {
  outline: 3px solid var(--boh-accent-soft);
  outline-offset: 3px;
}

/* ── 右侧 3D 视觉 ── */
.bd-visual {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  transform-style: preserve-3d;
  transform: translateZ(8px);
}

.bd-cake-tile {
  position: relative;
  z-index: 1;
  width: 100%;
  aspect-ratio: 4 / 3;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  border-radius: var(--liquid-radius-md);
  background: var(--liquid-bg-strong);
  box-shadow:
    inset 0 1px 0 var(--liquid-border-strong),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow-sm);
  transform: translate3d(calc(var(--stage-tx, 0px) * 0.6), calc(var(--stage-ty, 0px) * 0.6), 24px);
  transition: transform var(--duration-fast) var(--ease-out);
}

.bd-cake-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: calc(var(--liquid-radius-md) - 4px);
}

.bd-orb {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
  background: var(--liquid-bg-subtle);
  box-shadow:
    inset 0 1px 0 var(--liquid-border-strong),
    0 0 0 1px var(--liquid-border-hairline);
}

.bd-orb-a {
  width: 112px;
  height: 112px;
  top: -6%;
  right: 4%;
  transform: translateZ(-16px);
}

.bd-orb-b {
  width: 64px;
  height: 64px;
  left: 2%;
  bottom: -4%;
  transform: translateZ(12px);
}

@keyframes bdCardFade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes bdDepthReveal {
  from {
    transform: translateY(28px);
  }
  to {
    transform: translateY(0);
  }
}

@media (max-width: 900px) {
  .bd-stage {
    min-height: auto;
    padding: 120px 16px 56px;
  }
  .bd-depth {
    grid-template-columns: minmax(0, 1fr);
    text-align: center;
    padding: 36px 24px;
  }
  .bd-copy {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .bd-subtitle {
    margin-left: auto;
    margin-right: auto;
  }
  .bd-actions {
    justify-content: center;
  }
  .bd-visual {
    order: -1;
  }
  .bd-cake-tile {
    max-width: 320px;
  }
  .bd-orb {
    display: none;
  }
  .bd-ring {
    display: none;
  }
}

@media (max-width: 480px) {
  .bd-btn {
    padding: 0 18px;
  }
  .bd-cake-tile {
    max-width: 260px;
  }
}

@media (orientation: landscape) and (min-width: 768px) {
  .bd-stage {
    padding-left: 0;
    padding-right: 0;
  }
  .bd-depth {
    border-radius: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bd-card,
  .bd-depth,
  .bd-cake-tile {
    animation: none;
    transform: none;
  }
  .bd-btn {
    transition: none;
  }
}
</style>
