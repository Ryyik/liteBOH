<template>
  <div v-if="cards.length" class="forum-top-cards">
    <section
      v-for="card in cards"
      :key="card.key"
      class="forum-top-card"
      :class="[
        `is-${card.type}`,
        { 'is-annual': card.icon === 'book', 'is-birthday': card.icon === 'cake' },
      ]"
    >
      <template v-if="card.type === 'promo'">
        <header class="forum-promo-head">
          <span class="forum-promo-avatar" aria-hidden="true">
            <Cake v-if="card.icon === 'cake'" :size="16" :stroke-width="2" />
            <BookOpen v-else-if="card.icon === 'book'" :size="16" :stroke-width="2" />
            <Sparkles v-else :size="16" :stroke-width="2" />
          </span>
          <span class="forum-promo-author">方块之家</span>
          <span class="forum-promo-label">{{ card.eyebrow }}</span>
          <button
            v-if="card.dismissible"
            type="button"
            class="forum-top-card-close"
            :aria-label="`关闭${card.title}`"
            title="关闭"
            @click="emit('dismiss', card)"
          >
            <X :size="14" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </header>

        <div class="forum-promo-main">
          <div class="forum-promo-body">
            <h3 class="forum-promo-title">{{ card.title }}</h3>
            <p v-if="card.subtitle" class="forum-promo-subtitle">{{ card.subtitle }}</p>
          </div>
          <span v-if="card.icon === 'cake'" class="forum-promo-art" aria-hidden="true">
            <!-- 生日蛋糕（像素风，与圣诞树同一套 crispEdges 语言） -->
            <svg viewBox="0 0 18 20" shape-rendering="crispEdges">
              <rect class="cake-flame" x="4" y="0" width="1" height="2" />
              <rect class="cake-flame" x="8" y="0" width="1" height="2" />
              <rect class="cake-flame" x="12" y="0" width="1" height="2" />
              <rect class="cake-candle" x="4" y="2" width="1" height="4" />
              <rect class="cake-candle" x="8" y="2" width="1" height="4" />
              <rect class="cake-candle" x="12" y="2" width="1" height="4" />
              <rect class="cake-frost" x="2" y="6" width="14" height="3" />
              <rect class="cake-body" x="2" y="9" width="14" height="4" />
              <rect class="cake-frost" x="3" y="9" width="2" height="2" />
              <rect class="cake-frost" x="8" y="9" width="2" height="2" />
              <rect class="cake-frost" x="13" y="9" width="2" height="2" />
              <rect class="cake-dot" x="5" y="11" width="1" height="1" />
              <rect class="cake-dot is-gold" x="9" y="11" width="1" height="1" />
              <rect class="cake-dot" x="12" y="11" width="1" height="1" />
              <rect class="cake-plate" x="1" y="13" width="16" height="1" />
            </svg>
          </span>
          <span v-else-if="card.icon === 'book'" class="forum-promo-art" aria-hidden="true">
            <!-- 年度特刊（像素小志：墨黑封面 + 红书脊 + 语义色小方块） -->
            <svg viewBox="0 0 18 20" shape-rendering="crispEdges">
              <rect class="book-cover" x="2" y="1" width="14" height="18" />
              <rect class="book-spine" x="2" y="1" width="2" height="18" />
              <rect class="book-year" x="5" y="3" width="8" height="2" />
              <rect class="book-title" x="5" y="6" width="5" height="1" />
              <rect class="book-photo" x="5" y="8" width="9" height="6" />
              <rect class="book-chip is-blue" x="5" y="15" width="2" height="2" />
              <rect class="book-chip is-red" x="8" y="15" width="2" height="2" />
              <rect class="book-chip is-green" x="11" y="15" width="2" height="2" />
            </svg>
          </span>
        </div>

        <footer class="forum-promo-foot">
          <router-link
            v-if="card.to"
            class="forum-promo-cta"
            :to="card.to"
            @pointerdown="prefetchTarget(card)"
            @click="prefetchTarget(card)"
          >
            {{ card.ctaText }}
            <ArrowUpRight :size="14" :stroke-width="2.2" aria-hidden="true" />
          </router-link>
          <a
            v-else-if="card.href"
            class="forum-promo-cta"
            :href="card.href"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ card.ctaText }}
            <ArrowUpRight :size="14" :stroke-width="2.2" aria-hidden="true" />
          </a>
        </footer>
      </template>

      <template v-else>
        <span class="forum-top-card-icon" aria-hidden="true">
          <CalendarDays v-if="card.icon === 'calendar'" :size="16" :stroke-width="2" />
          <Sparkles v-else :size="16" :stroke-width="2" />
        </span>

        <div class="forum-top-card-copy">
          <span class="forum-top-card-eyebrow">{{ card.eyebrow }}</span>
          <span class="forum-top-card-title">{{ card.title }}</span>
          <span v-if="card.subtitle" class="forum-top-card-subtitle">{{ card.subtitle }}</span>
        </div>

        <button
          type="button"
          class="forum-top-card-cta"
          :disabled="checkinSubmitting"
          @click="emit('checkin')"
        >
          {{ checkinSubmitting ? '签到中' : card.ctaText }}
        </button>

        <button
          v-if="card.dismissible"
          type="button"
          class="forum-top-card-close"
          :aria-label="`关闭${card.title}`"
          title="关闭"
          @click="emit('dismiss', card)"
        >
          <X :size="14" :stroke-width="2.2" aria-hidden="true" />
        </button>
      </template>
    </section>
  </div>
</template>

<script setup>
import { ArrowUpRight, BookOpen, Cake, CalendarDays, Sparkles, X } from 'lucide-vue-next';
import { shouldSkipPrefetch } from '@/utils/route-prefetch.js';

defineProps({
  cards: { type: Array, default: () => [] },
  checkinSubmitting: { type: Boolean, default: false },
});

/**
 * 按下目标链接（pointerdown，或键盘 Enter 触发的 click）才预取**该卡**目标路由的 chunk。
 * 生日房间页是独立 chunk（手绘 SVG + 11 张活动图 + 44KB 手写体），
 * 年度特刊页更重（10 幕 + 棉球小猫动图 + 年度日历），静态图还牵着
 * SettlementPostcardModal → html2canvas（image-processing-vendor ≈45.6KB gz）——
 * 按下比 click 早约 80–120ms，足够把下载先启动；移动端没有 hover，按下才是真实意图。
 * ⚠️ 不要退回 pointerenter / focusin：此前划过卡片就会把**两张卡**的目标都拉下来，
 *    等于每个在论坛顶部掠过的访客都白下 html2canvas（2026-12-25 收紧）。
 * 省流 / 2G 跳过（口径同 utils/route-prefetch.js）；失败忘掉已预取标记，允许重试。
 * 同一个模块与路由的 `() => import(...)` 共享 chunk，不会重复打包。
 */
const PREFETCH_BY_TO = new Map([
  ['/birthday', () => import('@/views/BirthdayRoom/index.vue')],
  ['/new-year', () => import('@/views/NewYear/index.vue')],
]);
const prefetched = new Set();
const prefetchTarget = (card) => {
  const to = card?.to;
  if (!to || prefetched.has(to) || shouldSkipPrefetch()) return;
  const load = PREFETCH_BY_TO.get(to);
  if (!load) return;
  prefetched.add(to);
  void load().catch(() => {
    // 预取失败不影响导航：真点了路由会再 import 一次
    prefetched.delete(to);
  });
};

const emit = defineEmits(['checkin', 'dismiss']);
</script>

<style scoped>
.forum-top-cards {
  box-sizing: border-box;
  display: grid;
  gap: 8px;
  align-items: start;
  width: 100%;
}

.forum-top-card {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  padding: 8px 10px 8px 12px;
  border: 1px solid var(--liquid-border-hairline);
  border-radius: 16px;
  background: var(--appl-card, #ffffff);
}

.forum-top-card.is-promo {
  --promo-accent: var(--appl-text-4, #86868b);
  --promo-pine: var(--appl-text-3, #6e6e73);
  --promo-gold: var(--appl-text-4, #86868b);
  --promo-red: var(--appl-text-3, #6e6e73);
  --promo-trunk: var(--appl-text-4, #86868b);
  display: block;
  padding: 12px 14px 13px;
  border-radius: 20px;
}

.forum-top-card.is-promo.is-annual {
  --promo-accent: #d93025;
  --promo-pine: #1d1d1f;
  --promo-gold: #ff8a3d;
  --promo-red: #ff5a4f;
  --promo-cream: #f6f2e9;
  --promo-blue: #0071e3;
  --promo-green: #34c759;
}

/* 生日会：暖奶油 + 红烛 + 金托盘，和年度特刊卡同一套「白卡 + 小画格」版式 */
.forum-top-card.is-promo.is-birthday {
  --promo-accent: #a8552f;
  --promo-pine: #c08a3e;
  --promo-gold: #c3923d;
  --promo-red: #b34a43;
  --promo-cream: #f6e7c9;
  --promo-trunk: #7f5639;
}

.forum-promo-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 28px;
}

.forum-promo-avatar {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--appl-subtle, #f2f2f7);
  color: var(--appl-text-2, #3a3a3c);
}

.forum-top-card.is-annual .forum-promo-avatar {
  background: color-mix(in srgb, var(--promo-red) 10%, var(--appl-subtle, #f2f2f7));
  color: var(--promo-accent);
}

.forum-top-card.is-birthday .forum-promo-avatar {
  background: color-mix(in srgb, var(--promo-gold) 14%, var(--appl-subtle, #f2f2f7));
  color: var(--promo-accent);
}

.forum-promo-author {
  color: var(--appl-text-1, #1d1d1f);
  font-size: 12.5px;
  font-weight: 600;
}

.forum-promo-label {
  color: var(--promo-accent);
  font-size: 11.5px;
  font-weight: 600;
}

.forum-promo-label::before {
  content: '·';
  margin-right: 4px;
}

.forum-promo-head .forum-top-card-close {
  width: 26px;
  height: 26px;
  margin-left: auto;
}

.forum-promo-main {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}

.forum-promo-body {
  flex: 1;
  min-width: 0;
}

.forum-promo-art {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 58px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--promo-pine) 8%, var(--appl-subtle, #f2f2f7));
}

.forum-promo-art svg {
  width: 34px;
  height: 38px;
}

/* 年度特刊小画：白纸特刊的像素封面（墨黑 + 红书脊 + 语义色块） */
.forum-top-card.is-annual .forum-promo-art {
  background: color-mix(in srgb, var(--promo-gold) 10%, var(--appl-subtle, #f2f2f7));
}

.book-cover {
  fill: var(--promo-pine);
}

.book-spine {
  fill: var(--promo-red);
}

.book-year {
  fill: var(--promo-cream);
}

.book-title {
  fill: var(--promo-gold);
}

.book-photo {
  fill: var(--promo-cream);
}

.book-chip.is-blue {
  fill: var(--promo-blue);
}

.book-chip.is-red {
  fill: var(--promo-red);
}

.book-chip.is-green {
  fill: var(--promo-green);
}

/* 暗色：墨黑封面在暗底上不可见 → 翻成米白纸面，字与照片改墨色（走 token，不新增裸色） */
html[data-theme='dark'] .forum-top-card.is-promo.is-annual {
  --promo-pine: var(--appl-text-1);
  --promo-cream: var(--appl-card);
}

/* 生日蛋糕小画：同一套像素语言 */
.forum-top-card.is-birthday .forum-promo-art {
  background: color-mix(in srgb, var(--promo-gold) 12%, var(--appl-subtle, #f2f2f7));
}

.cake-flame {
  fill: var(--promo-gold);
}

.cake-candle {
  fill: var(--promo-red);
}

.cake-frost {
  fill: var(--promo-cream);
}

.cake-body {
  fill: var(--promo-pine);
}

.cake-dot {
  fill: var(--promo-red);
}

.cake-dot.is-gold {
  fill: var(--promo-cream);
}

.cake-plate {
  fill: var(--promo-trunk);
}

.forum-promo-title {
  margin: 0;
  color: var(--appl-text-1, #1d1d1f);
  font-size: 16.5px;
  font-weight: 600;
  line-height: 1.35;
}

.forum-promo-subtitle {
  margin: 3px 0 0;
  color: var(--appl-text-3, #6e6e73);
  font-size: 13px;
  line-height: 1.45;
}

.forum-promo-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}

.forum-promo-cta {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 0;
  color: var(--appl-text-1, #1d1d1f);
  font-size: 12.5px;
  font-weight: 650;
  text-decoration: none;
}

.forum-promo-cta:hover {
  opacity: 0.68;
}

.forum-top-card-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--appl-subtle, #f2f2f7);
  color: var(--appl-text-3, #6e6e73);
}

.forum-top-card-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  line-height: 1.25;
}

.forum-top-card-eyebrow {
  color: var(--appl-text-4, #86868b);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 0.03em;
}

.forum-top-card-title,
.forum-top-card-subtitle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.forum-top-card-title {
  color: var(--appl-text-1, #1d1d1f);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.25;
}

.forum-top-card-subtitle {
  color: var(--appl-text-3, #6e6e73);
  font-size: 12px;
  line-height: 1.25;
}

.forum-top-card-cta {
  flex-shrink: 0;
  padding: 6px 4px;
  border: 0;
  background: transparent;
  color: var(--appl-text-1, #1d1d1f);
  font: inherit;
  font-size: 12.5px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
}

.forum-top-card-cta:disabled {
  opacity: 0.55;
  cursor: wait;
}

.forum-top-card-close {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--appl-text-4, #86868b);
  cursor: pointer;
}

.forum-top-card-close:hover {
  background: var(--appl-subtle, #f2f2f7);
  color: var(--appl-text-2, #3a3a3c);
}

@media (max-width: 480px) {
  .forum-top-card-eyebrow {
    display: none;
  }
}

@media (max-width: 360px) {
  .forum-top-card-subtitle,
  .forum-promo-label {
    display: none;
  }
}
</style>
