import { nextTick, ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCommunityLotteries } = vi.hoisted(() => ({
  getCommunityLotteries: vi.fn(),
}));

vi.mock('@/utils/api/lottery-api.js', () => ({
  getCommunityLotteries,
}));

import { useLotteryList } from '../../lite/src/composables/useLotteryList.js';

describe('Apus lottery list', () => {
  beforeEach(() => {
    getCommunityLotteries.mockReset();
  });

  it('loads guests through the shared scoped cache', async () => {
    getCommunityLotteries.mockResolvedValue({ data: [{ id: 'lottery-1' }], error: null });
    const userId = ref('');
    const { lotteries, loading, error } = useLotteryList(userId);

    await vi.waitFor(() => expect(loading.value).toBe(false));

    expect(getCommunityLotteries).toHaveBeenCalledWith({ force: false, cacheKey: 'guest' });
    expect(lotteries.value).toEqual([{ id: 'lottery-1' }]);
    expect(error.value).toBe('');
  });

  it('reloads with the user scope when auth state resolves', async () => {
    getCommunityLotteries.mockResolvedValue({ data: [], error: null });
    const userId = ref('');
    const { loading } = useLotteryList(userId);

    await vi.waitFor(() => expect(loading.value).toBe(false));
    userId.value = 'user-1';
    await nextTick();

    await vi.waitFor(() => expect(loading.value).toBe(false));
    expect(getCommunityLotteries).toHaveBeenLastCalledWith({ force: false, cacheKey: 'user-1' });
  });

  it('keeps request failures distinct from an empty list', async () => {
    getCommunityLotteries.mockResolvedValue({ data: [], error: new Error('network down') });
    const userId = ref('guest');
    const { lotteries, loading, error, reload } = useLotteryList(userId);

    await vi.waitFor(() => expect(loading.value).toBe(false));

    expect(error.value).toContain('network down');
    expect(lotteries.value).toEqual([]);

    getCommunityLotteries.mockResolvedValue({ data: [{ id: 'lottery-2' }], error: null });
    await reload(true);
    expect(getCommunityLotteries).toHaveBeenLastCalledWith({ force: true, cacheKey: 'guest' });
    expect(error.value).toBe('');
    expect(lotteries.value).toEqual([{ id: 'lottery-2' }]);
  });
});
