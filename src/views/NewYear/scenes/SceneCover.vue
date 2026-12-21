<script setup>
/**
 * 第 1 幕 · 封面：杂志特刊主视觉 —— 「2026 年度特刊」+ 博物馆原图封面。
 * 年份刻度带 2018 → 2026 逐格点亮（每格 95ms，停 2026），关键词取自八周年旅程；
 * 2027 与「新年快乐」留给终章。cover lines 可点跳对应幕。
 * `prestart`：解锁扫波期间「第一屏已到、动画还没开始」——刻度静态停在 2018。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { FLASH_YEARS, ISSUE_LABEL, RECAP_YEAR, REPORT_LABEL } from '../data/content.js';
import coverImage from '@/assets/images/boh-journey/2025-museum.webp';

const props = defineProps({
  active: { type: Boolean, default: false },
  prestart: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
});

defineEmits(['jump']);

const LAST = FLASH_YEARS.length - 1;
const index = ref(LAST);
const settled = ref(true);
let stepTimer = 0;
let settleTimer = 0;

function stopTimers() {
  clearInterval(stepTimer);
  clearTimeout(settleTimer);
  stepTimer = 0;
  settleTimer = 0;
}

function start() {
  stopTimers();
  if (props.reduce) {
    index.value = LAST;
    settled.value = true;
    return;
  }
  index.value = 0;
  settled.value = false;
  stepTimer = setInterval(() => {
    if (index.value >= LAST) return;
    index.value += 1;
    if (index.value === LAST) {
      clearInterval(stepTimer);
      stepTimer = 0;
      settleTimer = setTimeout(() => {
        settled.value = true;
      }, 220);
    }
  }, 95);
}

watch(
  () => [props.active, props.prestart, props.reduce],
  ([on]) => {
    if (on) {
      start();
      return;
    }
    stopTimers();
    if (props.prestart) {
      index.value = 0;
      settled.value = false;
      return;
    }
    index.value = LAST;
    settled.value = true;
  },
  { immediate: true },
);

onBeforeUnmount(stopTimers);

const current = computed(() => FLASH_YEARS[index.value] || FLASH_YEARS[LAST]);

const coverLines = [
  { id: 'posts', tone: 'blue', label: '年度数据', text: '社区这一年发了多少' },
  { id: 'likes', tone: 'red', label: '年度金句', text: '最受喜欢的一帖' },
  { id: 'me', tone: 'green', label: '你的档案', text: '登录查看年度账单' },
];
</script>

<template>
  <section
    class="ny-scene ny-scene--cover ny-tone-red"
    :class="{ 'is-active': active, 'is-settled': settled }"
    data-scene="cover"
    :data-cover-year="current.year"
  >
    <div class="ny-inner">
      <div class="ny-cover-grid">
        <div class="ny-cover-copy">
          <div class="ny-cover-meta">
            <p class="ny-eyebrow ny-rise" style="--d: 0">方块之家 BOH</p>
            <p class="ny-cover-issue ny-rise" style="--d: 60">
              <span class="ny-issue-tag">{{ ISSUE_LABEL }}</span>
              <span>2026.12 · 年度特刊</span>
            </p>
          </div>

          <div class="ny-cover-kicker" aria-hidden="true">
            <span>VOL. 09</span><i></i><span>THE WORLD WE BUILT TOGETHER</span>
          </div>

          <p class="ny-cover-deck ny-rise" style="--d: 120">
            <em>The Annual Issue</em>
            <span>把方块之家的这一年，装订成一册。</span>
          </p>

          <h1 class="ny-cover-title" aria-label="2026 年度特刊">
            <span class="ny-cover-year-big ny-reveal" style="--d: 80">
              <span>{{ RECAP_YEAR }}</span>
            </span>
            <span class="ny-cover-subtitle ny-reveal" style="--d: 180">
              <span>年度特刊</span>
            </span>
          </h1>

          <div class="ny-cover-ruler" aria-hidden="true">
            <div class="ny-cover-ticks">
              <span
                v-for="(item, i) in FLASH_YEARS"
                :key="item.year"
                class="ny-cover-tick"
                :class="{ 'is-on': i <= index, 'is-current': i === index }"
              >
                <i class="ny-cover-tick-dot"></i>
                <i class="ny-cover-tick-year">{{ item.year }}</i>
              </span>
            </div>
            <p :key="current.year" class="ny-cover-keyword">
              <span class="ny-sq" aria-hidden="true"></span>{{ current.keyword }}
              <em class="ny-cover-keyword-en" aria-hidden="true">Keyword · {{ current.year }}</em>
            </p>
            <span class="ny-sr-only">
              2018 到 {{ RECAP_YEAR }} 的关键词：{{
                FLASH_YEARS.map((x) => x.keyword).join('、')
              }}。
            </span>
          </div>

          <ul class="ny-cover-lines">
            <li v-for="(line, i) in coverLines" :key="line.id">
              <button
                type="button"
                class="ny-cover-line"
                :class="`ny-line--${line.tone}`"
                :style="{ '--d': 360 + i * 90 }"
                @click="$emit('jump', line.id)"
              >
                <span class="ny-cover-line-dot" aria-hidden="true"></span>
                <span class="ny-cover-line-label">{{ line.label }}</span>
                <span class="ny-cover-line-text">{{ line.text }}</span>
              </button>
            </li>
          </ul>
        </div>

        <figure class="ny-cover-photo ny-rise" style="--d: 240">
          <span class="ny-cover-photo-orbit" aria-hidden="true"></span>
          <span class="ny-cover-seam" aria-hidden="true"></span>
          <img
            :src="coverImage"
            alt="2025 年方块之家博物馆合照"
            decoding="async"
            fetchpriority="high"
          />
          <span class="ny-cover-spine" aria-hidden="true"
            >BOH ANNUAL — 方块之家 · 2026 · VOL. 09</span
          >
          <span class="ny-cover-badge" aria-hidden="true">
            <b>{{ RECAP_YEAR }}</b>
            <i>年度特刊</i>
            <i>{{ ISSUE_LABEL }}</i>
          </span>
          <span class="ny-cover-code" aria-hidden="true"><i></i></span>
          <figcaption>
            <span class="ny-sq" aria-hidden="true"></span>博物馆里的旧世界 · 2025 七周年档案
          </figcaption>
        </figure>
      </div>
      <div class="ny-cover-footer" aria-hidden="true">
        <span>AN EDITION OF MEMORIES, PEOPLE &amp; PLACES</span>
        <span>SCROLL TO OPEN</span>
      </div>
    </div>

    <p class="ny-cover-hint ny-rise" style="--d: 960">
      <span class="ny-cover-hint-line" aria-hidden="true"></span>向下滑动
    </p>
    <span class="ny-sr-only">{{ REPORT_LABEL }}</span>
  </section>
</template>
