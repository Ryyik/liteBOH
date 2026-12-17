<script setup>
/**
 * 新年页（`/new-year`）：「白纸上的新年」，聚焦粗体极简。
 *
 * 结构：一个铺满视口的竖向滚动容器（scroll-snap 整屏钉住），共 8 幕：
 *   01 封面 → 02 跨年 → 03 回顾·发帖 → 04 回顾·点赞 → 05 回顾·变化
 *   → 06 三个词 → 07 新年签 → 08 终章。
 * 当前幕由滚动位置取整得出（`activeIndex`），只有 `.is-active` 的幕会播放入场动画，
 * 离开即复位、再次进入可完整重播。
 *
 * ⚠️ 程序化跳页（进度轨 / 键盘 / 滚轮）滚动期间**冻结 activeIndex**，只在落定后切幕：
 *    否则跨两幕跳转会在中途把中间那幕点亮，动画先播一半再被顶掉（实测很难看）。
 *
 * 交互：
 *   · 滚轮带短锁（一次手势只翻一屏）；触摸走原生 scroll-snap-stop: always；
 *   · 键盘 ↑/↓、PageUp/PageDown、空格、Home/End；
 *   · 右侧进度轨可点击跳页；左上角返回、右上角页码。
 * 口径：全页固定浅色（`color-scheme: light`），不跟随暗色主题；白纸就是白纸。
 * 数据：`fetchNewYearRecap(2026)` 在挂载时拉一次；失败显示错误 + 重试，不静默成 0。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { prefersReducedMotion } from '@/utils/motion.js';
import { fetchNewYearRecap } from '@/utils/api/new-year-recap-api.js';
import { RECAP_YEAR, SCENES } from './data/content.js';
import SceneCover from './scenes/SceneCover.vue';
import SceneTurn from './scenes/SceneTurn.vue';
import SceneRecapPosts from './scenes/SceneRecapPosts.vue';
import SceneRecapLikes from './scenes/SceneRecapLikes.vue';
import SceneRecapChanges from './scenes/SceneRecapChanges.vue';
import SceneWords from './scenes/SceneWords.vue';
import SceneWishes from './scenes/SceneWishes.vue';
import SceneFinale from './scenes/SceneFinale.vue';
import './new-year.css';

defineOptions({ name: 'NewYear' });

const router = useRouter();
const scroller = ref(null);
const activeIndex = ref(0);
const reduce = ref(false);

const recap = ref(null);
const recapLoading = ref(true);
const recapError = ref('');
let recapSeq = 0;

const total = SCENES.length;
const pad = (n) => String(n).padStart(2, '0');

async function loadRecap() {
  const seq = (recapSeq += 1);
  recapLoading.value = true;
  recapError.value = '';
  const res = await fetchNewYearRecap(RECAP_YEAR);
  if (seq !== recapSeq) return;
  if (res && res.ok) {
    recap.value = res;
  } else {
    recap.value = null;
    recapError.value = (res && res.error) || '年度回顾加载失败';
  }
  recapLoading.value = false;
}

let scrollRaf = 0;
/** 程序化滚动目标（null = 用户自由滚动）。滚动期间冻结切幕，避免中途点亮中间幕。 */
let programmatic = null;
let programmaticTimer = 0;

function releaseProgrammatic() {
  clearTimeout(programmaticTimer);
  programmaticTimer = 0;
  if (programmatic === null) return;
  programmatic = null;
  syncActive();
}

function syncActive() {
  const el = scroller.value;
  if (!el) return;
  const h = el.clientHeight || 1;
  if (programmatic !== null) {
    activeIndex.value = programmatic;
    return;
  }
  const idx = Math.min(total - 1, Math.max(0, Math.round(el.scrollTop / h)));
  if (idx !== activeIndex.value) activeIndex.value = idx;
}

function onScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    syncActive();
  });
}

function goTo(index) {
  const el = scroller.value;
  if (!el) return;
  const idx = Math.min(total - 1, Math.max(0, index));
  const top = idx * (el.clientHeight || 1);
  programmatic = idx;
  activeIndex.value = idx;
  clearTimeout(programmaticTimer);
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ top, behavior: reduce.value ? 'auto' : 'smooth' });
  } else {
    el.scrollTop = top;
  }
  if (reduce.value) {
    releaseProgrammatic();
    return;
  }
  // 兜底：没有 scrollend 的浏览器按 900ms 释放；scrollend 先到则提前释放
  programmaticTimer = setTimeout(releaseProgrammatic, 900);
}

/* 滚轮短锁：一次手势只翻一屏，避免触控板惯性一次滑过多幕 */
let wheelLockedUntil = 0;
let wheelAccum = 0;

function onWheel(e) {
  const el = scroller.value;
  if (!el || e.ctrlKey) return;
  e.preventDefault();
  const now = performance.now();
  if (now < wheelLockedUntil) return;
  wheelAccum += e.deltaY;
  if (Math.abs(wheelAccum) < 24) return;
  const dir = wheelAccum > 0 ? 1 : -1;
  wheelAccum = 0;
  const cur = Math.round(el.scrollTop / (el.clientHeight || 1));
  const next = Math.min(total - 1, Math.max(0, cur + dir));
  if (next === cur) return;
  wheelLockedUntil = now + (reduce.value ? 420 : 780);
  goTo(next);
}

function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function onKeydown(e) {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (isTypingTarget(e.target)) return;
  const cur = activeIndex.value;
  let next = null;
  if (e.key === 'ArrowDown' || e.key === 'PageDown') next = cur + 1;
  else if (e.key === 'ArrowUp' || e.key === 'PageUp') next = cur - 1;
  else if (e.key === ' ' || e.key === 'Spacebar') {
    const tag = e.target && e.target.tagName;
    if (tag === 'BUTTON' || tag === 'A') return;
    next = cur + 1;
  } else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = total - 1;
  if (next === null) return;
  e.preventDefault();
  goTo(next);
}

function goBack() {
  if (window.history.length > 1) router.back();
  else router.push('/');
}

function goHome() {
  router.push('/');
}

onMounted(() => {
  reduce.value = prefersReducedMotion();
  const el = scroller.value;
  if (el) {
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scrollend', releaseProgrammatic);
  }
  window.addEventListener('keydown', onKeydown);
  void loadRecap();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(scrollRaf);
  scrollRaf = 0;
  clearTimeout(programmaticTimer);
  const el = scroller.value;
  if (el) {
    el.removeEventListener('scroll', onScroll);
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('scrollend', releaseProgrammatic);
  }
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <main class="new-year-page" :class="{ 'is-reduce': reduce, 'is-dark-scene': activeIndex === 7 }">
    <button type="button" class="ny-back" aria-label="返回" @click="goBack">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="square"
        aria-hidden="true"
      >
        <path d="M19 12H5" />
        <path d="M11 18l-6-6 6-6" />
      </svg>
      <span>返回</span>
    </button>

    <div class="ny-counter" aria-hidden="true">
      <span class="ny-counter-now">{{ pad(activeIndex + 1) }}</span>
      <span class="ny-counter-sep">/</span>
      <span class="ny-counter-total">{{ pad(total) }}</span>
      <span class="ny-counter-label">{{ SCENES[activeIndex]?.label }}</span>
    </div>

    <nav class="ny-rail" aria-label="章节导航">
      <button
        v-for="(scene, i) in SCENES"
        :key="scene.id"
        type="button"
        class="ny-rail-dot"
        :class="{ 'is-current': i === activeIndex }"
        :aria-current="i === activeIndex ? 'step' : undefined"
        :aria-label="`第 ${i + 1} 章 ${scene.label}`"
        :data-scene-target="scene.id"
        @click="goTo(i)"
      >
        <span class="ny-rail-pip" aria-hidden="true"></span>
      </button>
    </nav>

    <div ref="scroller" class="ny-scroller" data-ny-scroller>
      <SceneCover :active="activeIndex === 0" />
      <SceneTurn :active="activeIndex === 1" :reduce="reduce" />
      <SceneRecapPosts
        :active="activeIndex === 2"
        :reduce="reduce"
        :recap="recap"
        :loading="recapLoading"
        :error="recapError"
        @retry="loadRecap"
      />
      <SceneRecapLikes
        :active="activeIndex === 3"
        :reduce="reduce"
        :recap="recap"
        :loading="recapLoading"
        :error="recapError"
        @retry="loadRecap"
      />
      <SceneRecapChanges :active="activeIndex === 4" />
      <SceneWords :active="activeIndex === 5" />
      <SceneWishes :active="activeIndex === 6" />
      <SceneFinale :active="activeIndex === 7" :reduce="reduce" @replay="goTo(0)" @home="goHome" />
    </div>
  </main>
</template>
