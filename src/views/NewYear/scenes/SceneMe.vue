<script setup>
/**
 * 第 5 幕 · 回顾 / 我自己：登录后的一份个人年度账单。
 * 数字全部来自 `useYearReviewStats()`（年度发帖 / 评论 / 签到周数 / 帖子被赞 /
 * 累计送出赞 / 陪伴天数），空值行直接不出现；失败显示可重试错误态，不静默成 0。
 * 游客态只留一行登录引导（点按钮打开全站登录弹窗，不自动弹）。
 */
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { useYearReviewStats } from '@/composables/useYearReviewStats.js';
import { RECAP_YEAR } from '../data/content.js';
import NyCountUp from '../components/NyCountUp.vue';
import NyType from '../components/NyType.vue';
import RecapStatus from '../components/RecapStatus.vue';

defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
});

const auth = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(auth);
const { stats, loading, error, joinDays, load } = useYearReviewStats();

const ready = computed(() => !loading.value && !error.value && !!stats.value);

const displayName = computed(() => {
  const name = String(userInfo.value?.username || '').trim();
  return name || '你';
});

const joinDateText = computed(() => {
  const raw = String(userInfo.value?.joinDate || '').trim();
  const m = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}.${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')}`;
});

const rows = computed(() => {
  const s = stats.value;
  if (!s) return [];
  const list = [];
  const add = (key, label, value, unit, note = '') => {
    if (value != null && value > 0) list.push({ key, label, value, unit, note });
  };
  add('posts', '发帖', Number(s.postsCount) || 0, '篇');
  add('comments', '评论', Number(s.commentsCount) || 0, '条');
  add('likes-received', '帖子被赞', Number(s.likesReceived) || 0, '次');
  add('checkins', '签到', Number(s.checkinWeeks) || 0, '周');
  add('likes-given', '送出赞', Number(s.likesGiven) || 0, '次', '累计');
  if (joinDays.value != null) {
    add(
      'days',
      '陪伴',
      Number(joinDays.value) || 0,
      '天',
      joinDateText.value ? `自 ${joinDateText.value}` : '',
    );
  }
  return list;
});

const leadText = computed(() => `${displayName.value}，这是你的 ${RECAP_YEAR}。`);

function openLogin() {
  auth.showLoginModal = true;
}
</script>

<template>
  <section
    class="ny-scene ny-scene--me ny-tone-green"
    :class="{ 'is-active': active }"
    data-scene="me"
  >
    <span class="ny-index" aria-hidden="true">05</span>
    <div class="ny-inner ny-me">
      <p class="ny-eyebrow ny-rise" style="--d: 0">05 · 回顾 / 我自己</p>

      <template v-if="isLoggedIn">
        <div class="ny-me-card">
          <span class="ny-me-stamp" aria-hidden="true">{{ RECAP_YEAR }} · 年度档案</span>
          <h2 class="ny-me-lead ny-rise" style="--d: 60">
            <NyType
              :text="leadText"
              :active="active && ready"
              :reduce="reduce"
              :delay="120"
              :speed="70"
            />
          </h2>

          <template v-if="ready && rows.length">
            <ol class="ny-me-rows">
              <li
                v-for="(row, i) in rows"
                :key="row.key"
                class="ny-me-row ny-rise"
                :data-me-row="row.key"
                :style="{ '--d': 220 + i * 140 }"
              >
                <span class="ny-me-label">{{ row.label }}</span>
                <span class="ny-me-mid">
                  <span class="ny-me-note">
                    <span v-if="row.note" class="ny-me-note-text">{{ row.note }}</span>
                  </span>
                  <span class="ny-me-leader" aria-hidden="true"></span>
                </span>
                <span class="ny-me-figure">
                  <NyCountUp
                    class="ny-me-num"
                    :to="row.value"
                    :active="active"
                    :reduce="reduce"
                    :delay="220 + i * 140"
                    :duration="900"
                  />
                  <span class="ny-me-unit">{{ row.unit }}</span>
                </span>
              </li>
            </ol>
          </template>

          <template v-else-if="loading || error">
            <RecapStatus :loading="loading" :error="error" @retry="load" />
          </template>

          <p v-else class="ny-empty-line ny-rise" style="--d: 260">
            {{ RECAP_YEAR }} 年，你还没有在这里留下数字。新的一年，写第一条。
          </p>
        </div>
      </template>

      <template v-else>
        <div class="ny-me-guest-card">
          <span class="ny-me-guest-stamp" aria-hidden="true">待填写</span>
          <h2 class="ny-me-guest-title ny-reveal">
            <span>登录后，看看你的 {{ RECAP_YEAR }}</span>
          </h2>
          <p class="ny-me-guest-sub ny-rise" style="--d: 140">
            发帖、评论、签到、陪伴天数——这一年的数字都记在账号里。
          </p>
          <div class="ny-me-guest-actions ny-rise" style="--d: 280">
            <button type="button" class="ny-btn ny-btn--line" @click="openLogin">去登录</button>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
