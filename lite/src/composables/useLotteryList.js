import { computed, ref, watch } from 'vue';
import { getCommunityLotteries } from '@/utils/api/lottery-api.js';

export function useLotteryList(userId) {
  const lotteries = ref([]);
  const loading = ref(true);
  const error = ref('');
  const scope = computed(() => String(userId?.value || '').trim() || 'guest');
  let generation = 0;

  async function load(force = false) {
    const current = ++generation;
    const cacheKey = scope.value;
    loading.value = true;
    error.value = '';

    try {
      const result = await getCommunityLotteries({ force, cacheKey });
      if (current !== generation) return;

      if (result.error) {
        error.value = result.error.message || '抽奖加载失败，请稍后重试';
        return;
      }
      lotteries.value = Array.isArray(result.data) ? result.data : [];
    } catch (err) {
      if (current !== generation) return;
      error.value = err?.message || '抽奖加载失败，请稍后重试';
    } finally {
      if (current === generation) loading.value = false;
    }
  }

  watch(scope, () => void load(false), { immediate: true });

  return { lotteries, loading, error, reload: load };
}
