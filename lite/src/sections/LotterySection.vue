<script setup>
import { computed, ref, toRef, watch } from 'vue';
import { joinCommunityLottery } from '@/utils/api/lottery-api.js';
import { liteImage } from '@lite/utils/image';
import { formatDate } from '@lite/utils/format';
import { useLotteryList } from '@lite/composables/useLotteryList';

const props = defineProps({
  loggedIn: { type: Boolean, default: false },
  userId: { type: String, default: '' },
});

const emit = defineEmits(['require-login']);

const joinedIds = ref(new Set());
const busyId = ref('');
const feedback = ref('');
const { lotteries, loading, error, reload } = useLotteryList(toRef(props, 'userId'));
let feedbackTimer = null;

const active = computed(() => lotteries.value.filter((item) => item.status === 'open').slice(0, 6));
const history = computed(() =>
  lotteries.value.filter((item) => item.status !== 'open').slice(0, 6),
);

function pushFeedback(text) {
  feedback.value = text;
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    feedback.value = '';
  }, 3200);
}

function isJoined(item) {
  return Boolean(item.current_user_entry_id) || joinedIds.value.has(item.id);
}

async function join(item) {
  if (!props.loggedIn || !props.userId) {
    emit('require-login');
    return;
  }
  if (busyId.value || isJoined(item)) return;

  busyId.value = item.id;
  const res = await joinCommunityLottery(item.id);
  busyId.value = '';

  if (!res.error) {
    joinedIds.value = new Set([...joinedIds.value, item.id]);
    item.entry_count = Number(item.entry_count || 0) + 1;
    pushFeedback('参与成功，开奖后可在主站查看结果');
    return;
  }
  pushFeedback(`参与失败：${res.error.message || '请稍后重试'}`);
}

watch(
  () => props.userId,
  () => {
    joinedIds.value = new Set();
  },
);
</script>

<template>
  <section class="screen" data-screen="lotteries">
    <div class="screen-inner">
      <header class="section-head">
        <p class="eyebrow" data-reveal>Lottery</p>
        <h2 class="section-title" data-reveal style="--reveal-delay: 80ms">抽奖</h2>
        <p class="lede" data-reveal style="--reveal-delay: 150ms">
          正在进行的抽奖可以直接参与，历史结果一并保留。
        </p>
      </header>

      <Transition name="lite-fade">
        <p v-if="feedback" class="feedback" role="status">{{ feedback }}</p>
      </Transition>

      <div v-if="error" class="load-error" role="alert">
        <span>{{ error }}</span>
        <button type="button" class="btn" @click="reload(true)">重试</button>
      </div>

      <div v-else-if="loading" class="skeleton-grid" aria-hidden="true">
        <div v-for="n in 2" :key="n" class="skeleton-card"></div>
      </div>

      <template v-else>
        <div v-if="active.length" class="lottery-grid">
          <article
            v-for="(item, i) in active"
            :key="item.id"
            class="lottery-card"
            data-reveal
            :style="{ '--reveal-delay': `${200 + i * 70}ms` }"
          >
            <div v-if="liteImage(item.cover_image_url)" class="lottery-cover">
              <img
                :src="liteImage(item.cover_image_url, 'f_auto,q_auto:good,c_fill,w_800,h_500')"
                :alt="item.title"
                loading="lazy"
              />
            </div>
            <div class="lottery-body">
              <div class="lottery-meta">
                <span class="stage-chip is-live">进行中</span>
                <span v-if="item.entry_deadline_at" class="lottery-deadline">
                  截止 {{ formatDate(item.entry_deadline_at) }}
                </span>
              </div>
              <h3 class="lottery-title">{{ item.title }}</h3>
              <p v-if="item.prize_title" class="lottery-prize">奖品 · {{ item.prize_title }}</p>
              <p v-if="item.description" class="lottery-desc">{{ item.description }}</p>
              <div class="lottery-foot">
                <span class="lottery-count">{{ item.entry_count }} 人参与</span>
                <button
                  type="button"
                  class="btn"
                  :class="isJoined(item) ? '' : 'btn--primary'"
                  :disabled="isJoined(item) || busyId === item.id"
                  @click="join(item)"
                >
                  {{
                    isJoined(item)
                      ? '已参与'
                      : busyId === item.id
                        ? '提交中…'
                        : loggedIn
                          ? '参与抽奖'
                          : '登录后参与'
                  }}
                </button>
              </div>
            </div>
          </article>
        </div>

        <p v-else class="lede" data-reveal>当前没有进行中的抽奖。</p>

        <div v-if="history.length" class="history" data-reveal style="--reveal-delay: 260ms">
          <h3 class="history-title">历史结果</h3>
          <ul class="history-list">
            <li v-for="item in history" :key="item.id" class="history-row">
              <span class="history-name">{{ item.title }}</span>
              <span class="history-winner">
                {{
                  item.winner_username
                    ? `中奖 · ${item.winner_username}`
                    : item.status === 'drawn'
                      ? '已开奖'
                      : '已结束'
                }}
              </span>
              <span class="history-date">{{ formatDate(item.drawn_at || item.draw_at) }}</span>
            </li>
          </ul>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.section-head {
  text-align: left;
  margin-bottom: 56px;
}

.lede {
  text-align: left;
}

.feedback {
  margin: 0 0 16px;
  max-width: var(--lite-text-max);
  padding: 12px 16px;
  border: 1px solid var(--lite-line);
  background: transparent;
  font-size: 14px;
  text-align: left;
}

.lottery-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.lottery-card {
  display: flex;
  flex-direction: column;
  min-height: 460px;
  overflow: hidden;
  background: transparent;
  border: 1px solid var(--lite-line);
}

.lottery-cover {
  aspect-ratio: 16 / 9;
  background: var(--lite-bg-soft);
}

.lottery-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.lottery-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 28px;
  text-align: left;
}

.lottery-meta {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
}

.stage-chip {
  padding: 3px 8px;
  border-radius: 0;
  border: 1px solid var(--lite-line);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--lite-muted);
}

.stage-chip.is-live {
  border-color: var(--lite-fg);
  background: transparent;
  color: var(--lite-fg);
}

.lottery-deadline {
  font-size: 12px;
  color: var(--lite-muted);
  font-variant-numeric: tabular-nums;
}

.lottery-title {
  margin: 4px 0 0;
  font-size: clamp(20px, 2vw, 26px);
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.015em;
}

.lottery-prize {
  margin: 0;
  font-size: 15px;
  color: var(--lite-fg);
}

.lottery-desc {
  margin: 0;
  max-width: 40ch;
  font-size: 15px;
  line-height: 1.6;
  color: var(--lite-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.lottery-foot {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  margin-top: auto;
  padding-top: 18px;
  border-top: 1px solid var(--lite-line);
}

.lottery-count {
  font-size: 13px;
  color: var(--lite-muted);
  font-variant-numeric: tabular-nums;
}

.lottery-foot .btn {
  padding: 9px 16px;
  font-size: 13px;
}

.history {
  margin-top: 80px;
  border-top: 1px solid var(--lite-line);
  padding-top: 32px;
}

.history-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--lite-muted);
}

.history-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0 32px;
}

.history-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px 0;
  border-top: 1px solid var(--lite-line);
  background: transparent;
  font-size: 14px;
}

.history-name {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
}

.history-winner,
.history-date {
  color: var(--lite-muted);
  font-size: 13px;
}

.load-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
  padding: 14px 16px;
  border: 1px solid var(--lite-line);
  color: var(--lite-fg);
  font-size: 14px;
}

.skeleton-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.skeleton-card {
  height: 460px;
  background: var(--lite-bg-soft);
  border: 1px solid var(--lite-line);
  animation: lite-pulse 1.4s ease-in-out infinite;
}

@keyframes lite-pulse {
  0%,
  100% {
    opacity: 0.6;
  }
  50% {
    opacity: 1;
  }
}

.lite-fade-enter-active,
.lite-fade-leave-active {
  transition: opacity 0.25s var(--lite-ease);
}

.lite-fade-enter-from,
.lite-fade-leave-to {
  opacity: 0;
}

@media (max-width: 900px) {
  .lottery-grid,
  .skeleton-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .lottery-card {
    min-height: 420px;
  }

  .lottery-body {
    padding: 32px 24px;
  }

  .history-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
