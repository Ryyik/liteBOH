<script setup>
/**
 * 新年页（`/new-year`）：「白纸上的新年」，聚焦粗体极简。
 *
 * 开屏（no-preference 且未 `?glass=0`）：锁屏 + 官方 one more think
 * `GlassSlideToConfirm`（React 岛 `NewYearUnlockIsland`）→ 滑到尽头 → 官方
 * `sweepPage` 从拇指处起波扫到封面。reduce-motion 直接跳锁屏落到封面；
 * 无 WebGL2 / `?glass=0` / 岛加载失败时锁屏里回落为文字按钮「进入 2027」。
 *
 * 滚动结构：竖向 scroll-snap 整屏钉住，共 9 幕（杂志特刊）：
 *   01 封面（2026 年度特刊 + 2018→2026 年份刻度）→ 02 目录 → 03 回顾·发帖
 *   → 04 回顾·点赞 → 05 回顾·我自己 → 06 回顾·变化 → 07 回顾·年度日历
 *   → 08 选一个词 → 09 结算（关键词 + 小猫称号 + 新年抽奖 + 终章）。
 * 当前幕由滚动位置取整得出（`activeIndex`），只有 `.is-active` 的幕会播放入场动画，
 * 离开即复位、再次进入可完整重播。
 *
 * ⚠️ 程序化跳页（进度轨 / 键盘 / 滚轮）走 1.2s 缓动（SCENE_TWEEN_MS）且**冻结 activeIndex**：
 *    滚动期间忽略后续翻页输入（滚轮手势需停顿后重新蓄力、触屏一次滑动最多翻一屏），
 *    快滑也不会一下滑走两页；落定后切幕，避免中途把中间那幕点亮。
 *
 * 交互：
 *   · 滚轮带短锁（一次手势只翻一屏）；触摸走原生 scroll-snap-stop: always；
 *   · 键盘 ↑/↓、PageUp/PageDown、空格、Home/End；
 *   · 右侧进度轨可点击跳页；左上角返回、右上角页码。
 * 口径：全页固定浅色（`color-scheme: light`），不跟随暗色主题；白纸就是白纸。
 * 数据：`fetchNewYearRecap(2026)` 在挂载时拉一次；失败显示错误 + 重试，不静默成 0。
 *       个人年度数字在子幕 `SceneMe`（「年度回放机」· 棉球小猫年年对话）里走
 *       `useYearReviewStats`（登录态驱动），台词规则在 `data/interview.js`。
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { prefersReducedMotion } from '@/utils/motion.js';
import { isInternalHistoryBack } from '@/utils/profile-return-state.js';
import { fetchNewYearRecap } from '@/utils/api/new-year-recap-api.js';
import { preloadSweep, sweepUnlock } from '@/utils/liquid-sweep.js';
import { useYearReviewStats } from '@/composables/useYearReviewStats.js';
import {
  ISSUE_LABEL,
  NEW_YEAR,
  RECAP_YEAR,
  REPORT_LABEL,
  SCENES,
  WORDMARK,
  WORD_STORAGE_KEY,
  WORDS,
} from './data/content.js';
import SceneCover from './scenes/SceneCover.vue';
import SceneContents from './scenes/SceneContents.vue';
import SceneRecapPosts from './scenes/SceneRecapPosts.vue';
import SceneRecapLikes from './scenes/SceneRecapLikes.vue';
import SceneMe from './scenes/SceneMe.vue';
import SceneRecapChanges from './scenes/SceneRecapChanges.vue';
import SceneCalendar from './scenes/SceneCalendar.vue';
import SceneWords from './scenes/SceneWords.vue';
import SceneSettlement from './scenes/SceneSettlement.vue';
import './new-year.css';

defineOptions({ name: 'NewYear' });

const router = useRouter();
const pageEl = ref(null);
const scroller = ref(null);
const activeIndex = ref(0);
const reduce = ref(false);

/* 「我的 2027 关键词」：选一个词 → 结算页回显并写进祝福；sessionStorage 保留 */
const keyword = ref('');
/** 棉球小猫颁发的年度称号（第 05 幕 emits；结算页携带展示） */
const award = ref(null);

function readKeyword() {
  try {
    const saved = sessionStorage.getItem(WORD_STORAGE_KEY) || '';
    keyword.value = WORDS.some((w) => w.word === saved) ? saved : '';
  } catch {
    keyword.value = '';
  }
}

function selectWord(word) {
  if (!WORDS.some((w) => w.word === word)) return;
  keyword.value = word;
  try {
    sessionStorage.setItem(WORD_STORAGE_KEY, word);
  } catch {
    /* 隐私模式下不持久化也不影响当前会话 */
  }
}

function setAward(nextAward) {
  award.value = nextAward && nextAward.title ? nextAward : null;
}

/* ── 开屏锁屏 + 玻璃解锁岛 ── */
const glassOff = new URLSearchParams(location.search).get('glass') === '0';
const locked = ref(!prefersReducedMotion());
/** 封面入场动画放行：解锁扫波彻底结束后才置 true（「先进第一屏，再出动画」） */
const armed = ref(!locked.value);
const unlockAnchor = ref(null);
const unlockReady = ref(false);
const unlockFallback = ref(false);
let unlockReactRoot = null;
let unlockElement = null;
let unlockDisposed = false;
let unlocking = false;

const lockDigits = String(RECAP_YEAR).split('');

const recap = ref(null);
const recapLoading = ref(true);
const recapError = ref('');
let recapSeq = 0;

/* 个人年度统计：05 对话幕（SceneMe）与 07 日历幕（SceneCalendar 的个人打标）共用一次拉取 */
const {
  stats: reviewStats,
  loading: reviewLoading,
  error: reviewError,
  joinDays: reviewJoinDays,
  load: loadReview,
} = useYearReviewStats();

const total = SCENES.length;
const FINALE_INDEX = total - 1;
const pad = (n) => String(n).padStart(2, '0');

function hasWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function unmountUnlockIsland() {
  try {
    unlockReactRoot?.unmount();
  } catch {
    /* React 已卸载时忽略 */
  }
  unlockReactRoot = null;
  unlockElement = null;
  unlockReady.value = false;
}

const unlockIslandProps = () => ({
  // 轨道在 390 档只有 ~300px 宽（xl 标签左起 96px），轨道内只放短词，整句提示在上方
  label: '滑动解锁',
  pendingLabel: '正在解锁',
  successLabel: '已解锁',
  onUnlock: unlockNow,
});

async function bootUnlockIsland() {
  if (glassOff || !hasWebGL2()) {
    unlockFallback.value = true;
    return;
  }
  if (!unlockAnchor.value) {
    unlockFallback.value = true;
    return;
  }
  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/islands/new-year/NewYearUnlockIsland'),
      import('react-dom/client'),
    ]);
    if (unlockDisposed || !locked.value || !unlockAnchor.value) return;
    unlockElement = { createElement: React.createElement, Island: mod.default };
    unlockReactRoot = createRoot(unlockAnchor.value);
    unlockReactRoot.render(unlockElement.createElement(unlockElement.Island, unlockIslandProps()));
    let committed = false;
    for (let i = 0; i < 60; i += 1) {
      if (unlockDisposed || !locked.value) return;
      if (unlockAnchor.value?.querySelector('[role="slider"]')) {
        committed = true;
        break;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    if (!committed) {
      unmountUnlockIsland();
      unlockFallback.value = true;
      return;
    }
    unlockReady.value = true;
    preloadSweep();
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[new-year] 解锁玻璃岛未启用，改用文字按钮', error);
    unmountUnlockIsland();
    unlockFallback.value = true;
  }
}

/** 等扫波的 view transition 结束（html[data-sweep] 先挂上再摘掉）；超时兜底不卡死 */
function waitSweepSettled(timeout = 5000) {
  return new Promise((resolve) => {
    const root = document.documentElement;
    let seen = root.hasAttribute('data-sweep');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      obs.disconnect();
      clearTimeout(timer);
      resolve();
    };
    const obs = new MutationObserver(() => {
      if (root.hasAttribute('data-sweep')) {
        seen = true;
        return;
      }
      if (seen) finish();
    });
    obs.observe(root, { attributes: true, attributeFilter: ['data-sweep'] });
    const timer = setTimeout(finish, timeout);
  });
}

async function unlockNow() {
  if (!locked.value || unlocking) return;
  unlocking = true;
  const change = async () => {
    locked.value = false;
    await nextTick();
  };
  try {
    const slider = unlockReady.value ? unlockAnchor.value?.querySelector('[role="slider"]') : null;
    let played = false;
    if (slider) {
      played = await sweepUnlock({ control: slider, change });
    } else {
      await change();
    }
    if (played) {
      await waitSweepSettled();
      // 扫波收束、第一屏（2018 静帧）已经露出，停一拍再放开闪年入场
      await new Promise((resolve) => setTimeout(resolve, 140));
    }
    armed.value = true;
  } finally {
    unlocking = false;
  }
}

watch(locked, (isLocked) => {
  if (!isLocked) unmountUnlockIsland();
});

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
let tweenRaf = 0;
let tweening = false;
/* 整屏翻页时长：放慢到 1.2s 的缓动，比浏览器原生 smooth 更舒展 */
const SCENE_TWEEN_MS = 1200;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function finishTween(el, targetTop) {
  if (tweenRaf) cancelAnimationFrame(tweenRaf);
  tweenRaf = 0;
  el.classList.remove('is-ny-tween');
  if (el.scrollTop !== targetTop) el.scrollTop = targetTop;
  tweening = false;
  programmatic = null;
  syncActive();
  updateScrollVars();
}

function syncActive() {
  const el = scroller.value;
  if (!el || locked.value) return;
  const h = el.clientHeight || 1;
  if (programmatic !== null) {
    activeIndex.value = programmatic;
    return;
  }
  const idx = Math.min(total - 1, Math.max(0, Math.round(el.scrollTop / h)));
  if (idx !== activeIndex.value) activeIndex.value = idx;
}

/** 连续滚动进度（0..total-1）：写进 --ny-scroll，供封面视差 / 进度轨墨线等纯 CSS 消费 */
function updateScrollVars() {
  const el = scroller.value;
  const page = pageEl.value;
  if (!el || !page) return;
  page.style.setProperty('--ny-scroll', (el.scrollTop / (el.clientHeight || 1)).toFixed(4));
}

function onScroll() {
  if (scrollRaf || locked.value) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    updateScrollVars();
    syncActive();
  });
}

function goTo(index) {
  const el = scroller.value;
  if (!el || locked.value || tweening) return;
  const idx = Math.min(total - 1, Math.max(0, index));
  const targetTop = idx * (el.clientHeight || 1);
  programmatic = idx;
  activeIndex.value = idx;
  if (reduce.value || Math.abs(el.scrollTop - targetTop) < 1) {
    el.scrollTop = targetTop;
    programmatic = null;
    updateScrollVars();
    syncActive();
    return;
  }
  tweening = true;
  const startTop = el.scrollTop;
  const delta = targetTop - startTop;
  const startAt = performance.now();
  el.classList.add('is-ny-tween');
  const step = (now) => {
    const progress = Math.min(1, (now - startAt) / SCENE_TWEEN_MS);
    el.scrollTop = startTop + delta * easeInOutCubic(progress);
    updateScrollVars();
    if (progress < 1) {
      tweenRaf = requestAnimationFrame(step);
    } else {
      finishTween(el, targetTop);
    }
  };
  tweenRaf = requestAnimationFrame(step);
}

/* 滚轮短锁：一次手势只翻一屏；连续滚动（含触控板惯性）必须停顿 ≥160ms 才重新蓄力，
   过渡期间的事件全部丢弃，避免一次快滑连翻两幕。 */
const WHEEL_IDLE_MS = 160;
let wheelAccum = 0;
let wheelArmed = true;
let wheelLastAt = 0;
let wheelRearmTimer = 0;

function scheduleWheelRearm() {
  clearTimeout(wheelRearmTimer);
  wheelRearmTimer = setTimeout(() => {
    if (performance.now() - wheelLastAt < WHEEL_IDLE_MS) {
      scheduleWheelRearm();
      return;
    }
    wheelArmed = true;
  }, 180);
}

function onWheel(e) {
  const el = scroller.value;
  if (!el || e.ctrlKey || locked.value) return;
  e.preventDefault();
  wheelLastAt = performance.now();
  if (tweening || !wheelArmed) {
    scheduleWheelRearm();
    return;
  }
  wheelAccum += e.deltaY;
  if (Math.abs(wheelAccum) < 28) return;
  const dir = wheelAccum > 0 ? 1 : -1;
  wheelAccum = 0;
  const cur = Math.min(total - 1, Math.max(0, Math.round(el.scrollTop / (el.clientHeight || 1))));
  const next = Math.min(total - 1, Math.max(0, cur + dir));
  if (next === cur) return;
  wheelArmed = false;
  scheduleWheelRearm();
  goTo(next);
}

/* 触屏：非内嵌滚动区里的竖向滑动由 JS 接管，一次手势只翻一屏（fast fling 也不会连翻）；
   SceneMe 对话记录、日历月列表等内嵌滚动区放行原生滚动。 */
let touchStartX = 0;
let touchStartY = 0;
let touchStartAt = 0;
let touchActive = false;
let touchMoved = false;
let touchIgnore = false;

function isNestedScrollable(target) {
  const root = scroller.value;
  let node = target instanceof Element ? target : null;
  while (node && node !== root) {
    const overflowY = getComputedStyle(node).overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

function onTouchStart(e) {
  if (locked.value) return;
  if (e.touches.length !== 1) {
    touchActive = false;
    return;
  }
  const t = e.touches[0];
  touchStartX = t.clientX;
  touchStartY = t.clientY;
  touchStartAt = performance.now();
  touchMoved = false;
  touchIgnore = tweening || isNestedScrollable(e.target);
  touchActive = true;
}

function onTouchMove(e) {
  if (!touchActive || touchIgnore || e.touches.length !== 1) return;
  const t = e.touches[0];
  const dy = t.clientY - touchStartY;
  const dx = t.clientX - touchStartX;
  if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
  touchMoved = true;
  if (Math.abs(dy) >= Math.abs(dx)) e.preventDefault();
}

function onTouchEnd(e) {
  if (!touchActive) return;
  touchActive = false;
  if (touchIgnore || !touchMoved || tweening || locked.value) return;
  if (e.touches && e.touches.length > 0) return;
  const t = e.changedTouches?.[0];
  if (!t) return;
  const dy = t.clientY - touchStartY;
  const dx = t.clientX - touchStartX;
  const elapsed = performance.now() - touchStartAt;
  if (Math.abs(dy) < 48 || Math.abs(dy) <= Math.abs(dx) || elapsed > 900) return;
  const el = scroller.value;
  if (!el) return;
  const cur = Math.min(total - 1, Math.max(0, Math.round(el.scrollTop / (el.clientHeight || 1))));
  const next = Math.min(total - 1, Math.max(0, cur + (dy < 0 ? 1 : -1)));
  if (next === cur) return;
  goTo(next);
}

function onTouchCancel() {
  touchActive = false;
}

function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function onKeydown(e) {
  if (locked.value) return;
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
  if (e.repeat || tweening) return;
  goTo(next);
}

function jumpToScene(id) {
  const idx = SCENES.findIndex((scene) => scene.id === id);
  if (idx >= 0) goTo(idx);
}

function goBack() {
  if (isInternalHistoryBack(window.history.state?.back)) router.back();
  else router.push('/');
}

function goHome() {
  router.push('/');
}

onMounted(() => {
  reduce.value = prefersReducedMotion();
  readKeyword();
  if (reduce.value) locked.value = false;
  const el = scroller.value;
  if (el) {
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
  }
  window.addEventListener('keydown', onKeydown);
  updateScrollVars();
  void loadRecap();
  if (locked.value) void bootUnlockIsland();
});

onBeforeUnmount(() => {
  unlockDisposed = true;
  unmountUnlockIsland();
  cancelAnimationFrame(scrollRaf);
  scrollRaf = 0;
  if (tweenRaf) cancelAnimationFrame(tweenRaf);
  tweenRaf = 0;
  tweening = false;
  clearTimeout(wheelRearmTimer);
  const el = scroller.value;
  if (el) {
    el.classList.remove('is-ny-tween');
    el.removeEventListener('scroll', onScroll);
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('touchstart', onTouchStart);
    el.removeEventListener('touchmove', onTouchMove);
    el.removeEventListener('touchend', onTouchEnd);
    el.removeEventListener('touchcancel', onTouchCancel);
  }
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <main
    ref="pageEl"
    class="new-year-page"
    :class="{
      'is-reduce': reduce,
      'is-locked': locked,
      'is-prestart': !locked && !armed,
    }"
    :style="{ '--ny-progress': (activeIndex + 1) / total }"
  >
    <div class="ny-progress" aria-hidden="true">
      <span></span>
    </div>
    <div class="ny-running" aria-hidden="true">
      <span>方块之家 BOH</span>
      <i></i>
      <span>{{ REPORT_LABEL }}</span>
      <i></i>
      <span>{{ ISSUE_LABEL }}</span>
    </div>
    <div class="ny-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>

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
        :data-label="scene.label"
        @click="goTo(i)"
      >
        <span class="ny-rail-pip" aria-hidden="true"></span>
      </button>
    </nav>

    <div v-if="locked" class="ny-lock" data-ny-lock>
      <div class="ny-lock-top">
        <span class="ny-lock-brand">方块之家 BOH</span>
        <span class="ny-lock-range">2018 — {{ NEW_YEAR }}</span>
      </div>

      <div class="ny-lock-center">
        <p class="ny-lock-eyebrow">YOUR {{ RECAP_YEAR }} REPORT</p>
        <h1 class="ny-lock-year" :aria-label="String(RECAP_YEAR)">
          <span v-for="(d, i) in lockDigits" :key="i" class="ny-lock-digit" :style="{ '--i': i }">
            <span>{{ d }}</span>
          </span>
        </h1>
        <div class="ny-lock-rule" aria-hidden="true"></div>
        <p class="ny-lock-hint">滑动解锁你的 {{ RECAP_YEAR }} 年报告</p>
      </div>

      <div class="ny-lock-foot">
        <div
          v-show="!unlockFallback"
          ref="unlockAnchor"
          class="ny-lock-island"
          :class="{ 'is-ready': unlockReady }"
        ></div>
        <button
          v-if="unlockFallback"
          type="button"
          class="ny-btn ny-btn--solid ny-lock-fallback"
          @click="unlockNow"
        >
          进入 {{ NEW_YEAR }}
        </button>
        <p class="ny-lock-note"><span class="ny-sq" aria-hidden="true"></span>{{ WORDMARK }}</p>
      </div>
    </div>

    <div
      ref="scroller"
      class="ny-scroller"
      data-ny-scroller
      :inert="locked || undefined"
      :aria-hidden="locked || undefined"
    >
      <SceneCover
        :active="armed && !locked && activeIndex === 0"
        :prestart="!locked && !armed && activeIndex === 0"
        :reduce="reduce"
        @jump="jumpToScene"
      />
      <SceneContents :active="activeIndex === 1" @jump="jumpToScene" />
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
      <SceneMe
        :active="activeIndex === 4"
        :reduce="reduce"
        :stats="reviewStats"
        :loading="reviewLoading"
        :error="reviewError"
        :join-days="reviewJoinDays"
        @next="goTo(5)"
        @retry="loadReview"
        @award="setAward"
      />
      <SceneRecapChanges :active="activeIndex === 5" />
      <SceneCalendar
        :active="activeIndex === 6"
        :reduce="reduce"
        :recap="recap"
        :loading="recapLoading"
        :error="recapError"
        :stats="reviewStats"
        @retry="loadRecap"
      />
      <SceneWords :active="activeIndex === 7" :selected="keyword" @select="selectWord" />
      <SceneSettlement
        :active="activeIndex === FINALE_INDEX"
        :reduce="reduce"
        :keyword="keyword"
        :award="award"
        :stats="reviewStats"
        @replay="goTo(0)"
        @home="goHome"
      />
    </div>
  </main>
</template>
