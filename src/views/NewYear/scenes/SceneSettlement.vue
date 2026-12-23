<script setup>
/**
 * 第 9 幕（终幕）· 结算页：把第 8 幕选的一个词、第 5 幕棉球小猫颁的称号、
 * 以及「新年抽奖」三张活动地标卡收在同一页（白纸杂志版式）。
 *
 * 抽奖口径（真实发奖，见迁移 2026122202_new_year_lottery.sql 与权重迁移 2026122301）：
 * · 必须登录；服务端按账号唯一记录，每人一次（结果幂等，刷新/重进显示同一张中奖牌）；
 * · 概率由服务端 RPC 决定：Max 订阅（1 个月）75% / 瑞幸咖啡券 15% / 神秘随机礼物 10%；
 * · 用户点一张地标卡触发抽奖，抽完三张一起翻开显示全部奖品，并高亮抽中的那张；
 * · Max 订阅自动到账 1 个月；瑞幸咖啡券 / 神秘随机礼物进入后台台账人工发放并站内通知。
 *
 * 入场动画（prefers-reduced-motion / 关界面动效时不播）：标题落版 → 关键词盖章 →
 * 小猫称号滑入盖章 → 三张礼物卡依次发牌 → 抽奖提示与祝福；抽中时中奖卡红框抬起 + 扫光。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { useGlobalAiPreferences } from '@/composables/useGlobalAiPreferences.js';
import { useUserTier } from '@/composables/useUserTier.js';
import {
  celebrateTierUpgrade,
  shouldCelebrateLotteryPrize,
} from '@/composables/useTierUpgradeCelebration.js';
import { clearUserTierCache } from '@/utils/api/api-key-runtime-api.js';
import { stickerAnimatedUrl, stickerStillUrl } from '@/config/sticker-pack.js';
import { drawNewYearLottery, fetchMyNewYearLotteryDraw } from '@/utils/api/new-year-lottery-api.js';
import { NEW_YEAR, NEW_YEAR_BLESSING, WORDMARK, WORDS } from '../data/content.js';
import { buildLotterySlots } from '../data/lottery.js';
import { activitiesData, initActivities, sortedActivities } from '@/composables/useActivities.js';
import { DB_DETAIL_IMAGE_TRANSFORM, resolveDbImageUrl } from '@/utils/db-image-url.js';
import NyType from '../components/NyType.vue';
import SettlementPostcardModal from '../components/SettlementPostcardModal.vue';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  keyword: { type: String, default: '' },
  award: { type: Object, default: null },
  stats: { type: Object, default: null },
});

const emit = defineEmits(['replay', 'home']);

const auth = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(auth);
const { preferences } = useGlobalAiPreferences();
const animOff = computed(() => props.reduce || preferences.animationsEnabled === false);

const draw = ref(null);
const drawLoading = ref(false);
const drawing = ref(false);
const lotteryError = ref('');
const revealed = ref(false);
const pickedIndex = ref(-1);
const justDrawn = ref(false);
const resultEl = ref(null);
const postcardOpen = ref(false);
let flipTimer = 0;
let revealScrollTimer = 0;
let postcardTimer = 0;
let celebrationTimer = 0;
const { setTierCache } = useUserTier();

const keyword = computed(() => String(props.keyword || '').trim());
const award = computed(() => props.award || null);
const wordItem = computed(() => WORDS.find((item) => item.word === keyword.value) || null);
const wordToneClass = computed(() => (wordItem.value ? `is-${wordItem.value.tone}` : ''));
const wordLine = computed(() => wordItem.value?.line || '');
const wordSource = computed(() => wordItem.value?.source || '');

/* 小猫动图：默认沿用颁称号那款棉球小猫，未获称号时用开心款 40 */
const catId = computed(() => String(award.value?.cat || '40'));
const catStill = computed(() => stickerStillUrl(catId.value));
const catSrc = computed(() => (animOff.value ? catStill.value : stickerAnimatedUrl(catId.value)));
const catAlt = computed(() =>
  award.value?.title ? `棉球小猫 · ${award.value.title}` : '棉球小猫',
);

const slots = computed(() => buildLotterySlots(draw.value));

const blessing = computed(() => {
  if (!keyword.value) return NEW_YEAR_BLESSING;
  const blessLine = wordItem.value?.blessLine;
  if (!blessLine) return `带着「${keyword.value}」，${NEW_YEAR_BLESSING}`;
  return `带着「${keyword.value}」，${blessLine}`;
});

function formatShanghaiTime(value) {
  const ms = Date.parse(String(value || ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 8 * 60 * 60 * 1000);
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function ensureResultVisible() {
  nextTick(() => {
    const el = resultEl.value;
    const scene = el?.closest('.ny-scene--settlement');
    if (!el || !scene) return;
    const rect = el.getBoundingClientRect();
    const overflow = rect.bottom - (window.innerHeight - 12);
    if (overflow > 0) {
      scene.scrollTo({
        top: scene.scrollTop + overflow,
        behavior: animOff.value ? 'auto' : 'smooth',
      });
    }
  });
}

function applyDraw(nextDraw, { justDrawnNow = false } = {}) {
  draw.value = nextDraw || null;
  revealed.value = Boolean(nextDraw);
  pickedIndex.value = nextDraw ? Math.min(2, Math.max(0, Number(nextDraw.cardIndex) || 0)) : -1;
  justDrawn.value = Boolean(nextDraw && justDrawnNow);
  clearTimeout(flipTimer);
  clearTimeout(revealScrollTimer);
  clearTimeout(postcardTimer);
  clearTimeout(celebrationTimer);
  if (justDrawn.value) {
    flipTimer = setTimeout(() => {
      justDrawn.value = false;
    }, 1800);
    revealScrollTimer = setTimeout(ensureResultVisible, 450);
    if (shouldCelebrateLotteryPrize(nextDraw?.prizeCode, { justDrawnNow: true })) {
      /* 本次新抽中 Max：先弹档位升级礼，明信片延到「收下」之后再开，不叠两层弹窗 */
      setTierCache(userInfo.value?.id, 'max');
      clearUserTierCache().catch(() => undefined);
      celebrationTimer = setTimeout(
        () => {
          const opened = celebrateTierUpgrade({
            tier: 'max',
            source: 'lottery',
            expiresAt: draw.value?.grantedExpiresAt || '',
            onAfterClose: () => {
              if (draw.value) postcardOpen.value = true;
            },
          });
          if (!opened && draw.value) postcardOpen.value = true;
        },
        animOff.value ? 700 : 1750,
      );
    } else {
      /* 翻开三张牌后自动弹「保存结算明信片」；reduce 下等翻牌淡入稍短 */
      postcardTimer = setTimeout(
        () => {
          if (draw.value) postcardOpen.value = true;
        },
        animOff.value ? 700 : 1600,
      );
    }
  }
}

/* ── 结算明信片数据（16:9 保存用） ── */
function activityMonthDay(raw) {
  const m = String(raw || '').match(/^\d{4}[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (!m) return '';
  return `${m[1].padStart(2, '0')}${m[2] ? `.${m[2].padStart(2, '0')}` : ''}`;
}

/** 2026 年社区活动（活动数据是全局单例，结算幕按需触发一次加载；失败则不放这一块） */
const postcardActivities = computed(() =>
  (sortedActivities.value || [])
    .filter((item) => {
      const year = String(item?.date || '').match(/\d{4}/);
      return year && Number(year[0]) === 2026 && String(item?.title || '').trim();
    })
    .slice(0, 4)
    .map((item) => ({
      date: activityMonthDay(item.date),
      title: String(item.title).trim(),
    })),
);

/**
 * 明信片背景候选：全部活动里带封面的那些（DB 图片列混存 @/assets 别名与 Cloudinary 地址，
 * 必须经 resolveDbImageUrl 解析，否则 Cloudinary 那几条指向大陆不可达域名会裂图）。
 */
const postcardBackgrounds = computed(() =>
  (sortedActivities.value || [])
    .map((item) => {
      const raw = String(item?.image || '').trim();
      const title = String(item?.title || '').trim();
      if (!raw || !title) return null;
      const url = resolveDbImageUrl(raw, DB_DETAIL_IMAGE_TRANSFORM);
      if (!url) return null;
      return { key: `activity:${item.id}`, url, title };
    })
    .filter(Boolean),
);

const postcardStats = computed(() => {
  const s = props.stats;
  if (!s) return [];
  const out = [];
  [
    ['发帖', s.postsCount],
    ['评论', s.commentsCount],
    ['获赞', s.likesReceived],
    ['送出赞', s.likesGiven],
    ['签到周', s.checkinWeeks],
  ].forEach(([label, value]) => {
    const n = Number(value);
    if (value != null && Number.isFinite(n)) out.push({ label, value: n });
  });
  return out;
});

const postcardBless = computed(() => wordItem.value?.blessLine || '');

const postcardPrizeNote = computed(() => {
  const d = draw.value;
  if (!d) return '';
  if (d.prizeCode === 'max_subscription') {
    const expires = formatShanghaiTime(d.grantedExpiresAt);
    return expires ? `已自动到账 · 有效期至 ${expires}` : '已自动到账';
  }
  if (d.prizeCode === 'luckin_coffee') return '中奖记录已保存 · 管理员联系发放';
  return '礼物将在新年公布 · 留意站内通知';
});

const postcardDrawDate = computed(() => {
  const raw = formatShanghaiTime(draw.value?.createdAt || '');
  return raw ? raw.slice(0, 10).replace(/-/g, '.') : '';
});

async function loadDraw() {
  if (!isLoggedIn.value) {
    draw.value = null;
    revealed.value = false;
    return;
  }
  drawLoading.value = true;
  lotteryError.value = '';
  const result = await fetchMyNewYearLotteryDraw(userInfo.value?.id);
  drawLoading.value = false;
  if (!isLoggedIn.value) return;
  if (result.error) {
    lotteryError.value = result.error;
    return;
  }
  applyDraw(result.draw, { justDrawnNow: false });
}

watch(
  [isLoggedIn, () => props.active],
  ([logged, active]) => {
    if (!logged) {
      clearTimeout(celebrationTimer);
      clearTimeout(postcardTimer);
      draw.value = null;
      revealed.value = false;
      pickedIndex.value = -1;
      justDrawn.value = false;
      lotteryError.value = '';
      return;
    }
    if (active && !draw.value && !drawLoading.value && !drawing.value) {
      void loadDraw();
    }
  },
  { immediate: true },
);

const canDraw = computed(
  () =>
    isLoggedIn.value && !draw.value && !drawLoading.value && !drawing.value && !lotteryError.value,
);

const slotDelay = (index) => {
  if (!revealed.value || !justDrawn.value) return 0;
  const base = Math.min(2, Math.max(0, Number(pickedIndex.value) || 0));
  if (index === base) return 0;
  return 150 + Math.abs(index - base) * 110;
};

const cardAriaLabel = (slot, index) => {
  if (revealed.value) {
    return `${slot.isWinner ? '中奖牌：' : ''}${slot.prize.name}`;
  }
  if (!isLoggedIn.value) return `第 ${index + 1} 张牌：登录后翻开抽新年礼物`;
  return `翻开第 ${index + 1} 张牌，抽新年礼物`;
};

async function onCardClick(index) {
  if (!isLoggedIn.value) {
    auth.showLoginModal = true;
    return;
  }
  if (!canDraw.value) return;
  drawing.value = true;
  pickedIndex.value = index;
  lotteryError.value = '';
  const result = await drawNewYearLottery(index);
  drawing.value = false;
  if (result.error) {
    lotteryError.value = result.error;
    pickedIndex.value = -1;
    return;
  }
  applyDraw(result.draw, { justDrawnNow: true });
}

function retryLoad() {
  lotteryError.value = '';
  void loadDraw();
}

const resultText = computed(() => {
  if (!isLoggedIn.value) return '登录后翻开属于你的新年礼物 · 每人一次';
  if (drawLoading.value) return '正在确认你的抽奖记录…';
  if (lotteryError.value) return lotteryError.value;
  if (drawing.value) return '正在翻开你的新年礼物…';
  if (!draw.value) return '选一张地标明信片翻开抽奖';
  const name = draw.value.prizeName || '新年礼物';
  if (draw.value.prizeCode === 'max_subscription') {
    const expires = formatShanghaiTime(draw.value.grantedExpiresAt);
    return `你抽中了「${name}」${expires ? ` · 已自动到账，有效期至 ${expires}` : ' · 已自动到账'}`;
  }
  if (draw.value.prizeCode === 'luckin_coffee') {
    return `你抽中了「${name}」· 中奖记录已保存，请留意站内通知，管理员会联系发放`;
  }
  return `你抽中了「${name}」· 中奖记录已保存，礼物将在新年公布，请留意站内通知`;
});

const copied = ref(false);
let copyTimer = 0;

async function copyBlessing() {
  const text = `${blessing.value} ${NEW_YEAR}`;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('clipboard unavailable');
    }
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      /* 复制失败也不打断页面 */
    }
    ta.remove();
  }
  copied.value = true;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
  }, 1600);
}

onMounted(() => {
  if (!(activitiesData.value || []).length) void initActivities();
});

onBeforeUnmount(() => {
  clearTimeout(copyTimer);
  clearTimeout(flipTimer);
  clearTimeout(revealScrollTimer);
  clearTimeout(postcardTimer);
  clearTimeout(celebrationTimer);
});
</script>

<template>
  <section
    class="ny-scene ny-scene--settlement"
    :class="{ 'is-active': active, 'is-anim-off': animOff }"
    data-scene="settlement"
  >
    <span class="ny-index" aria-hidden="true">09</span>
    <span class="ny-settle-ghost" aria-hidden="true">{{ NEW_YEAR }}</span>
    <div class="ny-inner ny-settle">
      <header class="ny-settle-head">
        <p class="ny-eyebrow ny-rise" style="--d: 0">09 · 结算</p>
        <div class="ny-settle-headline">
          <h2 class="ny-settle-title ny-reveal" style="--d: 60"><span>新年快乐</span></h2>
          <p class="ny-settle-year ny-rise" style="--d: 200">{{ NEW_YEAR }} · 年度结算</p>
        </div>
      </header>

      <div class="ny-settle-grid">
        <aside class="ny-settle-side">
          <section class="ny-settle-word" :class="wordToneClass" data-ny-settle-word>
            <span class="ny-settle-label">你选择的关键词</span>
            <strong class="ny-settle-word-text">{{ keyword || '还没选' }}</strong>
            <span class="ny-settle-word-line">
              {{ keyword ? wordLine : '回到第 7 幕，选一个词带走' }}
              <small v-if="keyword && wordSource" class="ny-word-source">{{ wordSource }}</small>
            </span>
            <span class="ny-settle-word-seal" aria-hidden="true">{{
              keyword ? 'MY 2027' : 'KEYWORD'
            }}</span>
          </section>

          <section class="ny-settle-award" :class="{ 'is-empty': !award }" data-ny-settle-award>
            <img class="ny-settle-cat" :src="catSrc" :alt="catAlt" width="92" height="92" />
            <div class="ny-settle-award-copy">
              <span class="ny-settle-label">棉球小猫颁给你的称号</span>
              <strong class="ny-settle-award-title">{{ award?.title || '称号待揭晓' }}</strong>
              <span class="ny-settle-award-reason">{{
                award?.reason || '登录并完成第 5 幕年度回放机，称号就会出现在这里。'
              }}</span>
            </div>
            <span class="ny-settle-award-stamp" aria-hidden="true">2026</span>
          </section>

          <p class="ny-settle-blessing">
            <NyType :text="blessing" :active="active" :reduce="reduce" :delay="2150" :speed="105" />
          </p>

          <div class="ny-settle-actions ny-rise" style="--d: 880">
            <button type="button" class="ny-btn ny-btn--solid" @click="emit('replay')">
              再看一遍
            </button>
            <button
              v-if="draw"
              type="button"
              class="ny-btn ny-btn--line"
              @click="postcardOpen = true"
            >
              保存结算
            </button>
            <button type="button" class="ny-btn ny-btn--line" @click="emit('home')">
              回到首页
            </button>
            <button type="button" class="ny-btn ny-btn--line" @click="copyBlessing">
              {{ copied ? '已复制' : '复制祝福' }}
            </button>
          </div>
        </aside>

        <section class="ny-settle-lottery" data-ny-lottery>
          <header class="ny-settle-lottery-head">
            <div>
              <p class="ny-settle-lottery-eyebrow">NEW YEAR LOTTERY</p>
              <h3 class="ny-settle-lottery-title">翻开一张，带走新年礼物</h3>
            </div>
            <span class="ny-settle-lottery-note">{{
              isLoggedIn ? '每人一次 · 三张一起揭晓' : '登录后参与 · 每人一次'
            }}</span>
          </header>

          <div class="ny-wish-deck ny-settle-deck" :class="{ 'has-draw': revealed }">
            <div
              v-for="(slot, index) in slots"
              :key="index"
              class="ny-wish"
              :class="{
                'is-open': revealed,
                'is-won': revealed && slot.isWinner,
                'is-lost': revealed && !slot.isWinner,
              }"
              :style="{
                '--i': index,
                '--flip-delay': revealed ? `${slotDelay(index)}ms` : '0ms',
              }"
              :data-lot-card="index"
              :data-lot-state="revealed ? (slot.isWinner ? 'won' : 'lost') : 'hidden'"
              :data-lot-prize="revealed ? slot.prize.code : ''"
            >
              <button
                type="button"
                class="ny-wish-card"
                :disabled="drawing || drawLoading || !!draw || !!lotteryError"
                :aria-pressed="revealed ? 'true' : 'false'"
                :aria-label="cardAriaLabel(slot, index)"
                @click="onCardClick(index)"
              >
                <span class="ny-wish-front">
                  <img
                    class="ny-wish-img"
                    :src="slot.prize.cover"
                    :alt="slot.prize.imageAlt"
                    loading="lazy"
                    decoding="async"
                  />
                  <span class="ny-wish-no">0{{ index + 1 }}</span>
                  <span class="ny-wish-place">
                    {{ slot.prize.frontLabel }}
                    <small v-if="slot.prize.frontEvent" class="ny-wish-event">{{
                      slot.prize.frontEvent
                    }}</small>
                  </span>
                  <span class="ny-wish-tap">{{
                    isLoggedIn ? '2026 · 点击翻开' : '登录后翻开'
                  }}</span>
                </span>
                <span class="ny-wish-back">
                  <span v-if="slot.isWinner" class="ny-settle-won-seal" aria-hidden="true"
                    >你抽中了</span
                  >
                  <span class="ny-wish-char">{{ slot.prize.backTitle }}</span>
                  <span class="ny-wish-line">{{ slot.prize.backLine }}</span>
                  <span class="ny-wish-year">{{
                    slot.isWinner ? '恭喜 · 2027' : slot.prize.tag
                  }}</span>
                </span>
              </button>
            </div>
          </div>

          <p
            ref="resultEl"
            class="ny-lot-result"
            :class="{ 'is-won': revealed, 'is-error': !!lotteryError }"
            aria-live="polite"
          >
            {{ resultText }}
          </p>
          <button
            v-if="lotteryError"
            type="button"
            class="ny-btn ny-btn--line ny-lot-retry"
            @click="retryLoad"
          >
            重试
          </button>
          <button
            v-else-if="!isLoggedIn"
            type="button"
            class="ny-btn ny-btn--line ny-lot-login"
            @click="auth.showLoginModal = true"
          >
            登录后抽奖
          </button>
        </section>
      </div>

      <p class="ny-settle-next ny-rise" style="--d: 960">
        <span class="ny-settle-next-tag">NEXT · {{ NEW_YEAR }}</span>
        <span>下一期，{{ NEW_YEAR }} 见。</span>
      </p>
      <p class="ny-settle-sign ny-rise" style="--d: 1020">
        <span class="ny-sq" aria-hidden="true"></span>{{ WORDMARK }}
      </p>
    </div>

    <SettlementPostcardModal
      :open="postcardOpen"
      :username="userInfo?.username || ''"
      :user-id="userInfo?.id || ''"
      :word="keyword"
      :quote="wordLine"
      :quote-source="wordSource"
      :blessing="postcardBless"
      :award-title="award?.title || ''"
      :award-reason="award?.reason || ''"
      :cat-src="catStill"
      :prize-name="draw?.prizeName || ''"
      :prize-note="postcardPrizeNote"
      :draw-date="postcardDrawDate"
      :activities="postcardActivities"
      :backgrounds="postcardBackgrounds"
      :stats="postcardStats"
      @close="postcardOpen = false"
    />
  </section>
</template>
