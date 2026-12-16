/* global __BOH_COMMIT_COUNT__ -- 构建期由 vite.config.js define 注入 */
/**
 * useYearReviewStats — 年度回顾页数据编排。
 *
 * 把「个人年度成绩单」需要的东西聚成一组屏描述（data-only，不含模板）：
 * 发帖/评论/点赞(累计)/最热帖(条件)/签到/代码提交/2026活动/陪伴天数/收尾。
 * 查询走 utils/api/year-review-api.js（不直连 supabase）；活动复用 useActivities 单例。
 *
 * 登录态是响应式的：组件在 setup 里调用本 composable，内部 watch 登录态与 userInfo.id
 * （immediate），未登录清空展示态、登录/换号自动重拉 —— 不再依赖宿主 onMounted，
 * 否则「先以游客打开页面、再在弹窗里登录」时登录引导消失后牌组永远是空的。
 */
import { computed, getCurrentScope, onScopeDispose, ref, watch } from 'vue';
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

  // 请求序号：每次发起/取消请求都自增；响应回来只有序号仍是最新才允许落值，
  // 避免「先发后至」的旧响应覆盖新用户/新一次重试的结果。
  let requestSeq = 0;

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
    const seq = ++requestSeq;
    const uid = String(userInfo.value?.id || '').trim();
    if (!isLoggedIn.value || !uid) {
      // 未登录 / profile 未就绪：清空展示态，并让在飞的旧请求失效（序号已自增）
      stats.value = null;
      error.value = '';
      loading.value = false;
      return;
    }
    loading.value = true;
    error.value = '';
    try {
      const data = await fetchYearReviewStats(uid, REVIEW_YEAR);
      if (seq !== requestSeq) return;
      if (!data || data.ok === false) {
        // 失败时清掉 stats，避免「错误页 + 上一次成功数据」或 0 值牌组被当成真的
        stats.value = null;
        error.value = (data && data.error) || '年度数据加载失败';
        return;
      }
      stats.value = data;
    } catch (err) {
      if (seq !== requestSeq) return;
      stats.value = null;
      error.value = err?.message || String(err) || '年度数据加载失败';
    } finally {
      if (seq === requestSeq) loading.value = false;
    }
  }

  // watch immediate 负责首屏加载；宿主组件不要再在 onMounted 里重复调 load()。
  watch(
    [() => isLoggedIn.value, () => String(userInfo.value?.id || '')],
    () => {
      // 登录态 / 账号发生变化：先丢弃上一个用户的展示态，再按当前身份重拉或清空
      stats.value = null;
      error.value = '';
      loading.value = false;
      void load();
    },
    { immediate: true },
  );

  if (getCurrentScope()) {
    onScopeDispose(() => {
      // 卸载后在飞响应不得再写状态
      requestSeq += 1;
    });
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
