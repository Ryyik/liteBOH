<script setup>
/**
 * 第 7 幕 · 回顾 / 年度日历：把 2026 年社区真实发过的帖子贴进日历。
 *
 * 数据：`recap.calendarEvents`（fetchNewYearRecap，当年**全量**帖子：有图帖 → 照片贴纸，
 * 无图帖 → 文字便签；带 author / likes）+ 登录后 `stats` 给「我的第一帖 / 最受欢迎 /
 * 最晚一篇」打绿色个人标（只打标，不重复造条目）。
 * 版式：
 * · 横屏（>720）：12 个月 4×3 墙面月历；每个有帖子的日子贴一张（照片缩略 / 文字便签），
 *   当天多条时角标 +N；
 * · 竖屏（≤720）：Apple 日历式「一次一个月」—— 大月名 + 左右切月（按钮 / 左右滑动），
 *   格子里列当天帖子（最多 2 条 + 「+N 个」），今天用红圈标出；
 * · 交互：点贴纸（当天 1 条 → 直接放大，多条 → 先开当天列表）；列表项再点放大（照片走
 *   详情大图）；放大层支持点空白 / ESC / × 关闭；场景离开时全部收起。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RECAP_YEAR } from '../data/content.js';
import RecapStatus from '../components/RecapStatus.vue';
import PostRichText from '@/components/forum/PostRichText.vue';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  recap: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  stats: { type: Object, default: null },
});

defineEmits(['retry']);

const MONTH_EN = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAYS_LONG = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
/** 竖屏 Apple 格子：每天最多直接露几条，其余折成「+N 个」 */
const APPLE_VISIBLE_CHIPS = 2;

const ready = computed(() => !props.loading && !props.error && !!props.recap);

/* ── 年度日历条目：社区全量帖子 + 个人打标 ── */
function personalLabelMap(stats) {
  const map = new Map();
  if (!stats || typeof stats !== 'object') return map;
  const add = (id, label) => {
    const key = String(id || '').trim();
    if (!key) return;
    const list = map.get(key) || [];
    if (!list.includes(label)) list.push(label);
    map.set(key, list);
  };
  /* 按帖子 id 匹配：纯图帖的 excerptTitle 都是「一条帖子」，按标题会全体误戴个人标 */
  add(stats.firstPostId, '我的第一帖');
  add(stats.favoritePost?.id, '我的最受欢迎');
  add(stats.latestClockPost?.id, '我的最晚一篇');
  return map;
}

const events = computed(() => {
  const list = Array.isArray(props.recap?.calendarEvents) ? props.recap.calendarEvents : [];
  const labels = personalLabelMap(props.stats);
  return list
    .filter((ev) => ev && Number.isInteger(ev.month) && Number.isInteger(ev.day))
    .map((ev) => ({
      ...ev,
      badges: labels.get(String(ev.id || '').trim()) || [],
    }));
});

const eventsByDay = computed(() => {
  const map = new Map();
  for (const ev of events.value) {
    const key = `${ev.month}-${ev.day}`;
    const arr = map.get(key);
    if (arr) arr.push(ev);
    else map.set(key, [ev]);
  }
  return map;
});

const dayEvents = (month, day) => eventsByDay.value.get(`${month}-${day}`) || [];

const monthCounts = computed(() => {
  const arr = Array(12).fill(0);
  for (const ev of events.value) arr[ev.month] += 1;
  return arr;
});

/** 今天（只有当前真实年份 == 回顾年时才标红圈，与 Apple 日历同款） */
const todayParts = (() => {
  const now = new Date();
  if (now.getFullYear() !== RECAP_YEAR) return null;
  return { month: now.getMonth(), day: now.getDate() };
})();
const isToday = (month, day) =>
  !!todayParts && todayParts.month === month && todayParts.day === day;

/* ── 横屏：2×2 大月历 + 翻页（每页 4 个月；默认从最早的 1–4 月开始） ── */
const WALL_PAGE_SIZE = 4;
/* 横屏首页从 3 月开始（社区内容从 3 月起），1–2 月收在最后一页仍可回看 */
const WALL_MONTH_ORDER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1];
function monthCells(month) {
  const first = new Date(RECAP_YEAR, month, 1).getDay();
  const daysInMonth = new Date(RECAP_YEAR, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first; i += 1) cells.push(0);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(0);
  return cells;
}

const allWallMonths = computed(() =>
  WALL_MONTH_ORDER.map((month) => {
    const cells = monthCells(month);
    const rows = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return { month, rows, count: monthCounts.value[month] };
  }),
);
const wallPage = ref(0);
const wallPageCount = computed(() => Math.ceil(WALL_MONTH_ORDER.length / WALL_PAGE_SIZE));
const wallMonths = computed(() =>
  allWallMonths.value.slice(
    wallPage.value * WALL_PAGE_SIZE,
    wallPage.value * WALL_PAGE_SIZE + WALL_PAGE_SIZE,
  ),
);
const wallRangeLabel = computed(() => {
  const startIdx = wallPage.value * WALL_PAGE_SIZE;
  const first = WALL_MONTH_ORDER[startIdx] + 1;
  const last =
    WALL_MONTH_ORDER[Math.min(WALL_MONTH_ORDER.length - 1, startIdx + WALL_PAGE_SIZE - 1)] + 1;
  return `${first}–${last} 月`;
});
function stepWallPage(delta) {
  const next = Math.min(wallPageCount.value - 1, Math.max(0, wallPage.value + delta));
  if (next !== wallPage.value) wallPage.value = next;
}

const firstDayEvent = (month, day) => dayEvents(month, day)[0] || null;
const pinLabel = (month, day) => {
  const ev = firstDayEvent(month, day);
  if (!ev) return '';
  const n = dayEvents(month, day).length;
  const extra = n > 1 ? ` 等 ${n} 条` : '';
  return `${month + 1} 月 ${day} 日：${ev.title}${extra}`;
};

/* ── 竖屏：Apple 日历式单月视图 ── */
/** 默认落在 3 月（社区内容从 3 月起）；1–2 月仍可往前翻 */
function initialMonth() {
  return 2;
}
const viewMonth = ref(initialMonth());
const appleEl = ref(null);
/** 竖屏当前月的帖子列表（Apple 月历下方，按日期升序、同日内有图优先） */
const monthList = computed(() => events.value.filter((ev) => ev.month === viewMonth.value));
watch(viewMonth, () => {
  nextTick(() => {
    if (appleEl.value) appleEl.value.scrollTop = 0;
  });
});

const appleCells = computed(() => {
  const month = viewMonth.value;
  const first = new Date(RECAP_YEAR, month, 1).getDay();
  const daysInMonth = new Date(RECAP_YEAR, month + 1, 0).getDate();
  const prevDays = new Date(RECAP_YEAR, month, 0).getDate();
  const cells = [];
  for (let i = first - 1; i >= 0; i -= 1) cells.push({ day: prevDays - i, inMonth: false });
  for (let d = 1; d <= daysInMonth; d += 1) cells.push({ day: d, inMonth: true });
  let next = 1;
  while (cells.length < 42) {
    cells.push({ day: next, inMonth: false });
    next += 1;
  }
  return cells;
});

function onAppleCellClick(cell) {
  if (!cell.inMonth) return;
  if (!dayEvents(viewMonth.value, cell.day).length) return;
  openDay(viewMonth.value, cell.day);
}

function stepMonth(delta) {
  const next = Math.min(11, Math.max(0, viewMonth.value + delta));
  if (next !== viewMonth.value) viewMonth.value = next;
}

let touchStartX = 0;
let touchStartY = 0;
function onTouchStart(event) {
  const t = event.touches?.[0];
  if (!t) return;
  touchStartX = t.clientX;
  touchStartY = t.clientY;
}
function onTouchEnd(event) {
  const t = event.changedTouches?.[0];
  if (!t) return;
  const dx = t.clientX - touchStartX;
  const dy = t.clientY - touchStartY;
  if (Math.abs(dx) < 44 || Math.abs(dx) <= Math.abs(dy)) return;
  stepMonth(dx < 0 ? 1 : -1);
}

/* ── 交互：当天列表 + 放大层 ── */
const daySheet = ref(null); // { month, day, events }
const enlarged = ref(null); // event
/** 放大层展示完整贴：优先全部已过审图，兼容旧形状（只有 image 单图） */
const zoomImages = computed(() => {
  const ev = enlarged.value;
  if (!ev) return [];
  if (Array.isArray(ev.images) && ev.images.length) return ev.images;
  return ev.image ? [ev.image] : [];
});

function openDay(month, day) {
  const list = dayEvents(month, day);
  if (!list.length) return;
  if (list.length === 1) {
    enlarged.value = list[0];
    return;
  }
  daySheet.value = { month, day, events: list };
}

function openEnlarge(ev) {
  enlarged.value = ev;
}

function closeDay() {
  daySheet.value = null;
}

function closeEnlarge() {
  enlarged.value = null;
}

function closeAll() {
  daySheet.value = null;
  enlarged.value = null;
}

function onKeydown(event) {
  if (event.key !== 'Escape') return;
  if (enlarged.value) {
    closeEnlarge();
    return;
  }
  if (daySheet.value) closeDay();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

watch(
  () => props.active,
  (now) => {
    if (!now) closeAll();
  },
);
</script>

<template>
  <section
    class="ny-scene ny-scene--calendar ny-tone-ink"
    :class="{ 'is-active': active }"
    data-scene="calendar"
  >
    <span class="ny-index" aria-hidden="true">07</span>
    <div class="ny-inner ny-cal">
      <p class="ny-eyebrow ny-rise" style="--d: 0">07 · 回顾 / 年度日历</p>
      <h2 class="ny-headline ny-cal-headline ny-reveal" style="--d: 70">
        <span>社区这一年，贴进日历里</span>
      </h2>
      <div class="ny-cal-bar">
        <p class="ny-cal-lead ny-rise" style="--d: 140">
          点任意一格或贴纸，放大看那天的帖子<span v-if="stats">；绿色小标是你的年度记录</span>。
        </p>
        <div v-if="ready" class="ny-cal-pager" data-cal-pager>
          <button
            type="button"
            class="ny-cal-pager-btn"
            data-cal-wall-prev
            aria-label="上一页月份"
            :disabled="wallPage === 0"
            @click="stepWallPage(-1)"
          >
            ‹
          </button>
          <span class="ny-cal-pager-label"
            >{{ wallRangeLabel }} · {{ wallPage + 1 }}/{{ wallPageCount }}</span
          >
          <button
            type="button"
            class="ny-cal-pager-btn"
            data-cal-wall-next
            aria-label="下一页月份"
            :disabled="wallPage >= wallPageCount - 1"
            @click="stepWallPage(1)"
          >
            ›
          </button>
        </div>
      </div>

      <template v-if="ready">
        <!-- 横屏：2×2 大月历（每页 4 个月，首页从 3–6 月开始，1–2 月收在末页） -->
        <div class="ny-cal-wall" role="list" aria-label="2026 年度日历" :data-cal-page="wallPage">
          <article
            v-for="m in wallMonths"
            :key="m.month"
            class="ny-cal-month"
            role="listitem"
            :data-cal-month="m.month"
          >
            <header class="ny-cal-head">
              <span class="ny-cal-mname">{{ m.month + 1 }}月</span>
              <span class="ny-cal-mmono">{{ MONTH_EN[m.month] }}</span>
              <span v-if="m.count" class="ny-cal-mcount">{{ m.count }} 帖</span>
            </header>
            <div class="ny-cal-weekdays" aria-hidden="true">
              <span v-for="w in WEEKDAYS" :key="w">{{ w }}</span>
            </div>
            <div class="ny-cal-days">
              <template v-for="(row, ri) in m.rows" :key="ri">
                <span
                  v-for="(d, ci) in row"
                  :key="`${ri}-${ci}`"
                  class="ny-cal-cell"
                  :class="{
                    'is-blank': !d,
                    'is-today': d && isToday(m.month, d),
                  }"
                >
                  <template v-if="d">
                    <span class="ny-cal-day">{{ d }}</span>
                    <button
                      v-if="dayEvents(m.month, d).length"
                      type="button"
                      class="ny-cal-pin"
                      :class="[
                        firstDayEvent(m.month, d).image ? 'is-photo' : 'is-note',
                        { 'is-mine': firstDayEvent(m.month, d).badges.length },
                      ]"
                      data-cal-pin
                      :data-cal-key="`${m.month}-${d}`"
                      :aria-label="pinLabel(m.month, d)"
                      :title="pinLabel(m.month, d)"
                      @click="openDay(m.month, d)"
                    >
                      <img
                        v-if="firstDayEvent(m.month, d).image"
                        :src="
                          firstDayEvent(m.month, d).image.thumbUrl ||
                          firstDayEvent(m.month, d).image.url
                        "
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                      <span v-else class="ny-cal-pin-txt">{{
                        firstDayEvent(m.month, d).title
                      }}</span>
                      <i v-if="dayEvents(m.month, d).length > 1" class="ny-cal-pin-more"
                        >+{{ dayEvents(m.month, d).length - 1 }}</i
                      >
                    </button>
                  </template>
                </span>
              </template>
            </div>
          </article>
        </div>

        <!-- 竖屏：Apple 日历式单月视图 -->
        <article ref="appleEl" class="ny-cal-apple" data-cal-apple>
          <header class="ny-cal-apple-head">
            <h3 class="ny-cal-apple-month">{{ RECAP_YEAR }}年{{ viewMonth + 1 }}月</h3>
            <div class="ny-cal-apple-nav">
              <button
                type="button"
                class="ny-cal-apple-btn"
                data-cal-prev
                aria-label="上个月"
                :disabled="viewMonth === 0"
                @click="stepMonth(-1)"
              >
                ‹
              </button>
              <button
                type="button"
                class="ny-cal-apple-btn"
                data-cal-next
                aria-label="下个月"
                :disabled="viewMonth === 11"
                @click="stepMonth(1)"
              >
                ›
              </button>
            </div>
          </header>
          <p class="ny-cal-apple-hint">
            这个月有 {{ monthCounts[viewMonth] }} 条帖子<span v-if="monthCounts[viewMonth]"
              >，点格子看全部</span
            >
          </p>
          <div class="ny-cal-apple-weekdays" aria-hidden="true">
            <span v-for="w in WEEKDAYS_LONG" :key="w">{{ w }}</span>
          </div>
          <div
            class="ny-cal-apple-grid"
            @touchstart.passive="onTouchStart"
            @touchend.passive="onTouchEnd"
          >
            <div
              v-for="(cell, idx) in appleCells"
              :key="idx"
              class="ny-cal-apple-cell"
              :class="{
                'is-out': !cell.inMonth,
                'is-today': cell.inMonth && isToday(viewMonth, cell.day),
                'has-events': cell.inMonth && dayEvents(viewMonth, cell.day).length > 0,
              }"
              :data-cal-day="cell.inMonth ? `${viewMonth}-${cell.day}` : ''"
              @click="onAppleCellClick(cell)"
            >
              <span class="ny-cal-apple-day">{{ cell.day }}</span>
              <template v-if="cell.inMonth">
                <button
                  v-for="ev in dayEvents(viewMonth, cell.day).slice(0, APPLE_VISIBLE_CHIPS)"
                  :key="ev.id"
                  type="button"
                  class="ny-cal-chip"
                  :class="[ev.image ? 'is-photo' : 'is-text', { 'is-mine': ev.badges.length }]"
                  data-cal-chip
                  :data-cal-id="ev.id"
                  :title="ev.title"
                  @click.stop="openEnlarge(ev)"
                >
                  <img
                    v-if="ev.image"
                    :src="ev.image.thumbUrl || ev.image.url"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <span class="ny-cal-chip-txt">{{ ev.title }}</span>
                </button>
                <button
                  v-if="dayEvents(viewMonth, cell.day).length > APPLE_VISIBLE_CHIPS"
                  type="button"
                  class="ny-cal-chip-more"
                  data-cal-more
                  @click.stop="openDay(viewMonth, cell.day)"
                >
                  +{{ dayEvents(viewMonth, cell.day).length - APPLE_VISIBLE_CHIPS }} 个
                </button>
              </template>
            </div>
          </div>
          <section v-if="monthList.length" class="ny-cal-month-list" data-cal-month-list>
            <p class="ny-cal-month-list-head">
              {{ viewMonth + 1 }} 月的帖子 <em>{{ monthList.length }} 条</em>
            </p>
            <ul class="ny-cal-month-list-ul">
              <li v-for="ev in monthList" :key="`ml-${ev.id}`">
                <button
                  type="button"
                  class="ny-cal-sheet-item"
                  :class="{ 'is-mine': ev.badges.length }"
                  data-cal-month-item
                  @click="openEnlarge(ev)"
                >
                  <img
                    v-if="ev.image"
                    :src="ev.image.thumbUrl || ev.image.url"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <span v-else class="ny-cal-sheet-mark" aria-hidden="true">文</span>
                  <span class="ny-cal-sheet-body">
                    <strong>{{ ev.day }} 日 · {{ ev.title }}</strong>
                    <em>
                      <template v-if="ev.badges.length">{{ ev.badges.join(' · ') }} · </template>
                      <template v-if="ev.author">@{{ ev.author }} · </template>
                      {{ ev.likes }} 个赞
                    </em>
                  </span>
                </button>
              </li>
            </ul>
          </section>
          <p v-else class="ny-cal-month-empty">这个月还没有帖子。</p>
        </article>
      </template>
      <RecapStatus v-else :loading="loading" :error="error" @retry="$emit('retry')" />
    </div>

    <!-- 当天列表 -->
    <Transition name="ny-cal-fade">
      <div
        v-if="daySheet"
        class="ny-cal-sheet"
        data-cal-sheet
        role="dialog"
        aria-modal="true"
        :aria-label="`${daySheet.month + 1} 月 ${daySheet.day} 日的帖子`"
        @click.self="closeDay"
      >
        <div class="ny-cal-sheet-card">
          <header class="ny-cal-sheet-head">
            <span class="ny-cal-sheet-title">
              {{ daySheet.month + 1 }} 月 {{ daySheet.day }} 日
              <em>{{ daySheet.events.length }} 条帖子</em>
            </span>
            <button
              type="button"
              class="ny-cal-close"
              data-cal-close
              aria-label="关闭"
              @click="closeDay"
            >
              ×
            </button>
          </header>
          <ul class="ny-cal-sheet-list">
            <li v-for="ev in daySheet.events" :key="ev.id">
              <button
                type="button"
                class="ny-cal-sheet-item"
                :class="{ 'is-mine': ev.badges.length }"
                data-cal-sheet-item
                @click="openEnlarge(ev)"
              >
                <img
                  v-if="ev.image"
                  :src="ev.image.thumbUrl || ev.image.url"
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <span v-else class="ny-cal-sheet-mark" aria-hidden="true">文</span>
                <span class="ny-cal-sheet-body">
                  <strong>{{ ev.title }}</strong>
                  <em>
                    <template v-if="ev.badges.length">{{ ev.badges.join(' · ') }} · </template>
                    <template v-if="ev.author">@{{ ev.author }} · </template>
                    {{ ev.likes }} 个赞
                  </em>
                </span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </Transition>

    <!-- 放大层：完整贴（标题 + 全部图片 + 完整正文） -->
    <Transition name="ny-cal-fade">
      <div
        v-if="enlarged"
        class="ny-cal-zoom"
        data-cal-zoom
        role="dialog"
        aria-modal="true"
        :aria-label="enlarged.fullTitle || enlarged.title"
        @click.self="closeEnlarge"
      >
        <article class="ny-cal-zoom-card">
          <header class="ny-cal-zoom-head">
            <p class="ny-cal-zoom-date">
              {{ enlarged.month + 1 }} 月 {{ enlarged.day }} 日
              <em v-if="enlarged.badges.length">{{ enlarged.badges.join(' · ') }}</em>
            </p>
            <p class="ny-cal-zoom-meta">
              <span v-if="enlarged.author">@{{ enlarged.author }}</span>
              <span>{{ enlarged.likes }} 个赞</span>
            </p>
          </header>
          <h3 v-if="enlarged.fullTitle" class="ny-cal-zoom-title">{{ enlarged.fullTitle }}</h3>
          <div
            v-if="zoomImages.length"
            class="ny-cal-zoom-gallery"
            :class="{ 'is-multi': zoomImages.length > 1 }"
          >
            <figure
              v-for="(img, idx) in zoomImages"
              :key="img.url || idx"
              class="ny-cal-zoom-photo"
            >
              <img
                :src="img.detailUrl || img.url"
                :alt="`${enlarged.fullTitle || enlarged.title} 第 ${idx + 1} 张图`"
                loading="lazy"
                decoding="async"
              />
            </figure>
          </div>
          <PostRichText
            v-if="enlarged.content"
            tag="div"
            class="ny-cal-zoom-content"
            :text="enlarged.content"
          />
          <p v-else-if="!enlarged.fullTitle" class="ny-cal-zoom-title">{{ enlarged.title }}</p>
        </article>
        <button
          type="button"
          class="ny-cal-close ny-cal-close--zoom"
          data-cal-close
          aria-label="关闭"
          @click="closeEnlarge"
        >
          ×
        </button>
      </div>
    </Transition>
  </section>
</template>
