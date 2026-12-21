<template>
  <!--
    2026 年度特刊 · 首页英雄区（builtin_key: new-year-2026）

    与 /new-year 封面同一套编辑语言：白纸 + 墨黑 + 4 个语义专色 + 原图照片。
    整块固定浅色、不跟站内主题切换 —— 特刊页自身是白纸，从首页点进去不该出现
    「黑白两个世界」。只引入封面那一张博物馆原图（42KB webp），不拉 content.js
    （它会连带 3 张明信片图进首页 hero chunk）。

    交互口径：
      · 进入视口一次：年份落位 → 2018→2026 刻度逐格点亮 → 照片从 1.06 缓归；
      · 整张封面可点（/new-year），hover 浮现「翻开年度特刊」并缓慢推近；
      · 滚动视差只让封面卡片在 ±7px 内轻移（rAF 节流、不改布局）；
      · reduce-motion / 低端档（boh-perf-lite）直接落终态，不挂监听、不播动画。
  -->
  <section
    ref="heroEl"
    class="nyh-hero"
    :class="{ 'is-armed': armed, 'is-open': opened }"
    :aria-label="ariaLabel"
  >
    <div class="nyh-inner">
      <div class="nyh-copy">
        <p class="nyh-eyebrow">
          <span class="nyh-dot" aria-hidden="true"></span>
          <span>方块之家 BOH</span>
          <span class="nyh-issue">VOL. 09</span>
          <span class="nyh-date">2026.12 · 年度特刊</span>
        </p>

        <h2 class="nyh-title" aria-label="2026 年度特刊">
          <span class="nyh-year" aria-hidden="true">2026</span>
          <span class="nyh-annual" aria-hidden="true">年度特刊</span>
        </h2>

        <p class="nyh-deck">
          <em>The Annual Issue</em>
          <span>把方块之家的这一年，装订成一册。</span>
        </p>

        <div class="nyh-ruler" aria-hidden="true">
          <ol class="nyh-ticks">
            <li
              v-for="(year, i) in rulerYears"
              :key="year"
              class="nyh-tick"
              :class="{ 'is-current': i === rulerYears.length - 1 }"
              :style="{ '--i': i }"
            >
              <i class="nyh-tick-dot"></i>
              <i class="nyh-tick-year">{{ year }}</i>
            </li>
          </ol>
        </div>

        <ul class="nyh-topics" aria-label="特刊内容">
          <li class="nyh-topic is-blue"><i aria-hidden="true"></i>年度数据</li>
          <li class="nyh-topic is-red"><i aria-hidden="true"></i>年度金句</li>
          <li class="nyh-topic is-green"><i aria-hidden="true"></i>我的档案</li>
          <li class="nyh-topic is-ink"><i aria-hidden="true"></i>年度日历</li>
        </ul>

        <div class="nyh-actions">
          <router-link class="nyh-cta" to="/new-year">
            翻开年度特刊
            <span class="nyh-cta-arrow" aria-hidden="true">→</span>
          </router-link>
          <span class="nyh-meta">10 幕 · 棉球小猫陪你翻阅</span>
        </div>
      </div>

      <figure class="nyh-cover">
        <router-link class="nyh-frame" to="/new-year" aria-label="翻开 2026 年度特刊">
          <img
            class="nyh-img"
            :src="coverImage"
            alt="2025 年方块之家博物馆合照"
            :loading="priority ? 'eager' : 'lazy'"
            :fetchpriority="priority ? 'high' : 'low'"
            decoding="async"
            draggable="false"
          />
          <span class="nyh-seam" aria-hidden="true"></span>
          <span class="nyh-spine" aria-hidden="true">BOH ANNUAL — 2026 — VOL. 09</span>
          <span class="nyh-seal" aria-hidden="true">
            <b>2026</b>
            <i>年度特刊</i>
            <i>VOL. 09</i>
          </span>
          <span class="nyh-bars" aria-hidden="true">
            <i class="is-blue"></i><i class="is-red"></i><i class="is-green"></i
            ><i class="is-ink"></i>
          </span>
          <span class="nyh-open" aria-hidden="true">翻开年度特刊 <i>→</i></span>
        </router-link>
        <figcaption>
          <span class="nyh-sq" aria-hidden="true"></span>博物馆里的旧世界 · 2025 七周年档案
        </figcaption>
      </figure>
    </div>
  </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { isLitePerf, prefersReducedMotion } from '@/utils/motion.js';
import coverImage from '@/assets/images/boh-journey/2025-museum.webp';

defineProps({
  /** 首屏第一块 hero 时优先加载，其余懒加载 */
  priority: { type: Boolean, default: false },
  ariaLabel: { type: String, default: '方块之家 2026 年度特刊' },
});

/* 2018→2026 八年刻度：只存年份，不引 content.js（那边连带 3 张明信片原图） */
const rulerYears = ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026'];

const heroEl = ref(null);
/** armed：CSS 入场初始态已接管（等 is-open 才播）；reduce/lite 档从不 armed */
const armed = ref(false);
const opened = ref(false);
let observer = null;
let rafId = 0;
let scrollHandler = null;

onMounted(() => {
  const el = heroEl.value;
  if (!el) return;
  if (prefersReducedMotion() || isLitePerf() || typeof IntersectionObserver === 'undefined') {
    opened.value = true;
    return;
  }

  armed.value = true;
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      opened.value = true;
      observer?.disconnect();
      observer = null;
    },
    { threshold: 0.22 },
  );
  observer.observe(el);

  const updateParallax = () => {
    rafId = 0;
    const rect = el.getBoundingClientRect();
    if (rect.bottom < -80 || rect.top > window.innerHeight + 80) return;
    const progress = (rect.top + rect.height / 2 - window.innerHeight / 2) / window.innerHeight;
    const shift = Math.max(-7, Math.min(7, progress * 14));
    el.style.setProperty('--nyh-par', `${shift.toFixed(2)}px`);
  };
  scrollHandler = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(updateParallax);
  };
  window.addEventListener('scroll', scrollHandler, { passive: true });
  updateParallax();
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
  if (scrollHandler) window.removeEventListener('scroll', scrollHandler);
  if (rafId) cancelAnimationFrame(rafId);
});
</script>

<style scoped>
.nyh-hero {
  --nyh-ink: #0d0d0d;
  --nyh-ink-2: #5f6368;
  --nyh-ink-3: #9aa0a6;
  --nyh-line: rgba(13, 13, 13, 0.12);
  --nyh-blue: #0071e3;
  --nyh-red: #ff5a4f;
  --nyh-green: #34c759;
  --nyh-mono: 'Geist Mono', 'SF Mono', ui-monospace, 'JetBrains Mono', Menlo, monospace;
  --nyh-serif: Georgia, 'Times New Roman', 'Songti SC', serif;
  --nyh-ease: cubic-bezier(0.16, 1, 0.3, 1);
  /* 与 /new-year 同一张单色纸纹（约 5% 灰度噪点） */
  --nyh-grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' seed='7' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.055 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");

  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: clamp(440px, 58svh, 620px);
  padding: clamp(32px, 4.2vw, 64px) clamp(24px, 5vw, 76px);
  overflow: hidden;
  color: var(--nyh-ink);
  color-scheme: light;
  background-color: #ffffff;
  background-image: var(--nyh-grain);
}

.nyh-inner {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  align-items: center;
  gap: clamp(24px, 4vw, 64px);
  width: 100%;
}

.nyh-copy {
  min-width: 0;
}

/* 刊头细线：眉题行下压一条发丝线，像杂志页眉 */
.nyh-eyebrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  margin: 0 0 clamp(12px, 1.8vw, 20px);
  padding-bottom: clamp(10px, 1.1vw, 14px);
  border-bottom: 1px solid var(--nyh-line);
  font-family: var(--nyh-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.16em;
  color: var(--nyh-ink);
  text-transform: uppercase;
}

.nyh-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--nyh-red);
}

.nyh-issue {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--nyh-red);
  color: #fff;
  font-size: 10px;
  letter-spacing: 0.12em;
}

.nyh-date {
  color: var(--nyh-ink-2);
  letter-spacing: 0.1em;
}

.nyh-title {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: clamp(2px, 0.6vw, 8px);
  margin: 0;
  font-weight: 900;
}

.nyh-year {
  font-size: clamp(88px, 10vw, 152px);
  line-height: 0.82;
  letter-spacing: -0.06em;
  font-variant-numeric: lining-nums;
}

.nyh-annual {
  font-size: clamp(36px, 4.2vw, 60px);
  line-height: 1;
  letter-spacing: -0.04em;
  color: var(--nyh-red);
}

.nyh-deck {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  margin: clamp(14px, 1.8vw, 22px) 0 0;
  font-size: 14px;
  line-height: 1.65;
  color: var(--nyh-ink-2);
}

.nyh-deck em {
  font-family: var(--nyh-serif);
  font-size: 14.5px;
  font-style: italic;
  letter-spacing: 0.01em;
  color: var(--nyh-ink);
}

/* 2018→2026 年份刻度（与 /new-year 封面同一套刻度语言） */
.nyh-ruler {
  width: min(100%, 560px);
  margin-top: clamp(12px, 1.5vw, 18px);
}

.nyh-ticks {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 2px;
  margin: 0;
  padding: 10px 0 0;
  border-top: 1px solid var(--nyh-line);
  list-style: none;
}

.nyh-tick {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.nyh-tick-dot {
  display: block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--nyh-ink);
}

.nyh-tick.is-current .nyh-tick-dot {
  background: var(--nyh-blue);
  transform: scale(1.9);
}

.nyh-tick-year {
  font-family: var(--nyh-mono);
  font-size: 9px;
  font-style: normal;
  letter-spacing: 0.01em;
  color: var(--nyh-ink-3);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.nyh-tick.is-current .nyh-tick-year {
  color: var(--nyh-ink);
  font-weight: 600;
}

.nyh-topics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 18px;
  margin: clamp(10px, 1.2vw, 14px) 0 0;
  padding: 0;
  list-style: none;
  font-family: var(--nyh-mono);
  font-size: 10.5px;
  letter-spacing: 0.1em;
  color: var(--nyh-ink-2);
}

.nyh-topic {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.nyh-topic i {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--nyh-ink);
}

.nyh-topic.is-blue i {
  background: var(--nyh-blue);
}

.nyh-topic.is-red i {
  background: var(--nyh-red);
}

.nyh-topic.is-green i {
  background: var(--nyh-green);
}

.nyh-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  margin-top: clamp(18px, 2.2vw, 28px);
}

.nyh-cta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 26px;
  border: 1px solid var(--nyh-ink);
  border-radius: 999px;
  background: var(--nyh-ink);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-decoration: none;
  transition:
    background-color 0.28s var(--nyh-ease),
    color 0.28s var(--nyh-ease);
}

.nyh-cta:hover {
  background: transparent;
  color: var(--nyh-ink);
}

.nyh-cta:focus-visible {
  outline: 2px solid var(--nyh-ink);
  outline-offset: 3px;
}

.nyh-cta-arrow {
  display: inline-block;
  transition: transform 0.32s var(--nyh-ease);
}

.nyh-cta:hover .nyh-cta-arrow {
  transform: translateX(4px);
}

.nyh-meta {
  font-family: var(--nyh-mono);
  font-size: 10.5px;
  letter-spacing: 0.08em;
  color: var(--nyh-ink-3);
}

.nyh-cover {
  min-width: 0;
  margin: 0;
}

.nyh-frame {
  position: relative;
  display: block;
  overflow: hidden;
  border: 1px solid var(--nyh-line);
  border-radius: 18px;
  background: #efe9dd;
  color: inherit;
  text-decoration: none;
  /* 滚动视差：由脚本写 --nyh-par（±7px），只移封面卡片本身，不碰内部层 */
  transform: translate3d(0, var(--nyh-par, 0px), 0);
}

.nyh-frame:focus-visible {
  outline: 2px solid var(--nyh-ink);
  outline-offset: 3px;
}

.nyh-img {
  display: block;
  width: 100%;
  height: clamp(260px, 31vw, 420px);
  object-fit: cover;
  object-position: center 42%;
}

.nyh-seam {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 2;
  width: 10px;
  background: var(--nyh-red);
}

.nyh-spine {
  position: absolute;
  top: 50%;
  right: 12px;
  z-index: 2;
  font-family: var(--nyh-mono);
  font-size: 9px;
  letter-spacing: 0.32em;
  color: rgba(255, 255, 255, 0.86);
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
  writing-mode: vertical-rl;
  transform: translateY(-50%);
  pointer-events: none;
}

.nyh-seal {
  position: absolute;
  top: clamp(12px, 1.6vw, 20px);
  right: clamp(12px, 1.6vw, 20px);
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  width: clamp(64px, 6.4vw, 92px);
  aspect-ratio: 1;
  border: 1px solid rgba(13, 13, 13, 0.24);
  border-radius: 50%;
  background: #efe9dd;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.24);
  color: var(--nyh-ink);
  transform: rotate(8deg);
}

.nyh-seal b {
  font-family: var(--nyh-serif);
  font-size: clamp(17px, 1.7vw, 24px);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: lining-nums;
}

.nyh-seal i {
  font-family: var(--nyh-mono);
  font-size: clamp(7px, 0.62vw, 8px);
  font-style: normal;
  letter-spacing: 0.14em;
  color: var(--nyh-ink-2);
}

.nyh-seal i:first-of-type {
  font-size: clamp(8px, 0.72vw, 9.5px);
  font-weight: 600;
  color: var(--nyh-red);
}

/* 封面底边的四色语义条：数据蓝 / 金句红 / 档案绿 / 日历墨 */
.nyh-bars {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 3;
  display: flex;
  height: 6px;
}

.nyh-bars i {
  flex: 1;
}

.nyh-bars .is-blue {
  background: var(--nyh-blue);
}

.nyh-bars .is-red {
  background: var(--nyh-red);
}

.nyh-bars .is-green {
  background: var(--nyh-green);
}

.nyh-bars .is-ink {
  background: var(--nyh-ink);
}

/* 整张封面可点：hover / 键盘聚焦时浮出提示胶囊 */
.nyh-open {
  position: absolute;
  left: 50%;
  bottom: 20px;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.22);
  color: var(--nyh-ink);
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, 8px);
  transition:
    opacity 0.28s ease,
    transform 0.4s var(--nyh-ease);
}

.nyh-open i {
  font-style: normal;
}

.nyh-frame:hover .nyh-open,
.nyh-frame:focus-visible .nyh-open {
  opacity: 1;
  transform: translate(-50%, 0);
}

.nyh-cover figcaption {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 10px 0 0;
  font-family: var(--nyh-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  color: var(--nyh-ink-3);
}

.nyh-sq {
  flex: none;
  width: 5px;
  height: 5px;
  background: var(--nyh-ink);
}

/* ── 入场 + hover：只在 no-preference 下挂载（reduce 直接落终态） ───────── */
@media (prefers-reduced-motion: no-preference) {
  .nyh-eyebrow,
  .nyh-year,
  .nyh-annual,
  .nyh-deck,
  .nyh-ruler,
  .nyh-topics,
  .nyh-actions,
  .nyh-cover {
    transition:
      opacity 0.6s ease,
      transform 0.75s var(--nyh-ease);
  }

  .nyh-eyebrow {
    transition-delay: 0.02s;
  }

  .nyh-year {
    transition-duration: 0.85s;
    transition-delay: 0.06s;
  }

  .nyh-annual {
    transition-delay: 0.14s;
  }

  .nyh-deck {
    transition-delay: 0.22s;
  }

  .nyh-ruler {
    transition-delay: 0.3s;
  }

  .nyh-topics {
    transition-delay: 0.5s;
  }

  .nyh-actions {
    transition-delay: 0.58s;
  }

  .nyh-cover {
    transition-duration: 0.95s;
    transition-delay: 0.12s;
  }

  .nyh-img {
    transition: transform 1.2s var(--nyh-ease);
  }

  .nyh-seal {
    transition:
      transform 0.9s var(--nyh-ease),
      opacity 0.5s ease 0.2s;
  }

  .nyh-tick-dot {
    transition:
      background-color 0.18s ease,
      transform 0.42s var(--nyh-ease);
    transition-delay: calc(var(--i, 0) * 65ms + 340ms);
  }

  .nyh-tick-year {
    transition:
      opacity 0.24s ease,
      color 0.18s ease;
    transition-delay: calc(var(--i, 0) * 65ms + 340ms);
  }

  /* 入场初始态：只有脚本 armed（JS 正常运行且非 reduce/lite）才接管 */
  .nyh-hero.is-armed:not(.is-open) .nyh-eyebrow,
  .nyh-hero.is-armed:not(.is-open) .nyh-deck,
  .nyh-hero.is-armed:not(.is-open) .nyh-ruler,
  .nyh-hero.is-armed:not(.is-open) .nyh-topics,
  .nyh-hero.is-armed:not(.is-open) .nyh-actions {
    opacity: 0;
    transform: translateY(8px);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-year {
    opacity: 0;
    transform: translateY(26px);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-annual {
    opacity: 0;
    transform: translateY(14px);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-cover {
    opacity: 0;
    transform: translateY(18px);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-img {
    transform: scale(1.06);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-seal {
    opacity: 0;
    transform: rotate(-6deg) scale(0.86);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-tick-dot {
    background: var(--nyh-line);
    transform: scale(0.5);
  }

  .nyh-hero.is-armed:not(.is-open) .nyh-tick-year {
    opacity: 0.3;
  }

  .nyh-frame:hover .nyh-img {
    transform: scale(1.03);
  }

  .nyh-frame:hover .nyh-seal {
    transform: rotate(15deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nyh-img,
  .nyh-cta,
  .nyh-cta-arrow,
  .nyh-seal,
  .nyh-open {
    transition: none;
  }
}

@media (max-width: 899px) {
  .nyh-hero {
    min-height: 0;
    padding: 26px 20px 30px;
  }

  .nyh-inner {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
  }

  .nyh-year {
    font-size: clamp(80px, 22vw, 118px);
  }

  .nyh-annual {
    font-size: clamp(32px, 9.6vw, 46px);
  }

  .nyh-deck {
    font-size: 13px;
  }

  .nyh-topics {
    gap: 6px 14px;
  }

  .nyh-img {
    height: clamp(170px, 46vw, 280px);
  }

  .nyh-seal {
    width: clamp(60px, 16vw, 76px);
  }

  .nyh-cover figcaption {
    justify-content: flex-start;
  }
}

/* 矮横屏（手机横过来）：回到左右两列，收起次要信息托住主标题 */
@media (orientation: landscape) and (max-height: 560px) {
  .nyh-hero {
    min-height: 300px;
    padding: 22px 26px;
  }

  .nyh-inner {
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
    gap: 22px;
    align-items: center;
  }

  .nyh-year {
    font-size: clamp(56px, 11vh, 78px);
  }

  .nyh-annual {
    font-size: clamp(24px, 5.4vh, 34px);
  }

  .nyh-deck,
  .nyh-ruler,
  .nyh-topics {
    display: none;
  }

  .nyh-actions {
    margin-top: 14px;
  }

  .nyh-cta {
    height: 40px;
    padding: 0 20px;
    font-size: 13px;
  }

  .nyh-img {
    height: clamp(180px, 42vh, 250px);
  }

  .nyh-seal {
    width: 56px;
  }

  .nyh-cover figcaption {
    display: none;
  }
}
</style>
