/* global __BOH_COMMIT_COUNT__ -- 构建期由 vite.config.js define 注入 */
/**
 * useYearReviewStats — 年度回顾页数据编排。
 *
 * 把「个人年度成绩单」需要的东西聚成一组屏描述（data-only，不含模板）：
 * 发帖/评论/点赞(累计)/最热帖(条件)/签到/代码提交/2026活动/陪伴天数/收尾。
 * 查询走 utils/api/year-review-api.js（不直连 supabase）；活动复用 useActivities 单例。
 */
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { fetchYearReviewStats } from '@/utils/api/year-review-api.js';
import { sortedActivities } from '@/composables/useActivities';

const REVIEW_YEAR = 2026;

function readCommitCount() {
  // typeof 对未声明标识符也安全；vite define 已在构建/开发期把它替换成数字
  try {
    return typeof __BOH_COMMIT_COUNT__ === 'number' ? __BOH_COMMIT_COUNT__ : 0;
  } catch {
    return 0;
  }
}

function activityYear(raw) {
  const m = String(raw || '').match(/(\d{4})/);
  return m ? Number(m[1]) : NaN;
}

export function useYearReviewStats() {
  const auth = useAuthStore();
  const { userInfo, isLoggedIn } = storeToRefs(auth);

  const loading = ref(false);
  const error = ref('');
  const stats = ref(null);
  const commitCount = readCommitCount();

  const yearActivities = computed(() =>
    (sortedActivities.value || []).filter((a) => activityYear(a.date) === REVIEW_YEAR),
  );

  const joinDays = computed(() => {
    const raw = String(userInfo.value?.joinDate || '').trim();
    if (!raw) return null;
    const joined = new Date(`${raw}T00:00:00+08:00`);
    if (Number.isNaN(joined.getTime())) return null;
    const diff = Date.now() - joined.getTime();
    if (diff < 0) return 0;
    return Math.floor(diff / 86400000);
  });

  const screens = computed(() => {
    if (!stats.value) return [];
    const s = stats.value;
    const list = [{ type: 'cover' }];
    list.push({ type: 'posts', value: s.postsCount, accent: '#5fa8ff' });
    list.push({ type: 'comments', value: s.commentsCount, accent: '#8a7dff' });
    list.push({ type: 'likes', value: s.likesGiven, accent: '#ff6b8b', note: '累计送出' });
    if (s.hotPost) list.push({ type: 'hot', hotPost: s.hotPost, accent: '#ff8a3d' });
    list.push({ type: 'checkins', value: s.checkinWeeks, accent: '#57c98a' });
    list.push({ type: 'commits', value: commitCount, accent: '#4fd1c5' });
    list.push({
      type: 'activities',
      value: yearActivities.value.length,
      list: yearActivities.value,
      accent: '#ffd166',
    });
    if (joinDays.value != null)
      list.push({ type: 'join', value: joinDays.value, accent: '#79b8ff' });
    list.push({ type: 'closing' });
    return list;
  });

  async function load() {
    if (!isLoggedIn.value || !userInfo.value?.id) {
      stats.value = null;
      return;
    }
    loading.value = true;
    error.value = '';
    try {
      const data = await fetchYearReviewStats(userInfo.value.id, REVIEW_YEAR);
      stats.value = data;
      if (!data.ok) error.value = data.error || '加载失败';
    } finally {
      loading.value = false;
    }
  }

  return {
    loading,
    error,
    stats,
    screens,
    year: REVIEW_YEAR,
    commitCount,
    joinDays,
    isLoggedIn,
    userInfo,
    load,
  };
}
