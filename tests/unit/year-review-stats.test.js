import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { effectScope, nextTick, reactive, ref } from 'vue';

const api = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock('@/utils/api/year-review-api.js', () => ({
  fetchYearReviewStats: api.fetch,
}));

vi.mock('@/composables/useActivities', () => ({
  sortedActivities: { value: [] },
}));

vi.mock('@/utils/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const authState = {
  isLoggedIn: ref(false),
  userInfo: reactive({ id: '', username: '', joinDate: '' }),
};

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => authState,
}));

import { useYearReviewStats } from '../../src/composables/useYearReviewStats.js';

const payload = (over = {}) => ({
  year: 2026,
  postsCount: 12,
  commentsCount: 3,
  likesGiven: 7,
  checkinWeeks: 4,
  hotPost: null,
  ok: true,
  ...over,
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

const scopes = [];

function mount() {
  const scope = effectScope();
  scopes.push(scope);
  return scope.run(() => useYearReviewStats());
}

beforeEach(() => {
  api.fetch.mockReset();
  authState.isLoggedIn.value = false;
  authState.userInfo.id = '';
  authState.userInfo.username = '';
  authState.userInfo.joinDate = '';
});

afterEach(() => {
  while (scopes.length) scopes.pop().stop();
});

describe('useYearReviewStats 登录态响应式加载', () => {
  it('已登录状态下挂载只发起一次请求（watch immediate 不重复拉取）', async () => {
    authState.isLoggedIn.value = true;
    authState.userInfo.id = 'user-a';
    api.fetch.mockResolvedValue(payload());

    const stats = mount();

    expect(api.fetch).toHaveBeenCalledTimes(1);
    await flush();
    expect(stats.loading.value).toBe(false);
    expect(stats.screens.value.length).toBeGreaterThan(0);
  });

  it('游客初始不请求；登录后自动重拉并生成牌组（登录引导消失不再空白）', async () => {
    const stats = mount();

    expect(api.fetch).not.toHaveBeenCalled();
    expect(stats.stats.value).toBeNull();
    expect(stats.screens.value).toEqual([]);

    const pending = deferred();
    api.fetch.mockReturnValue(pending.promise);

    authState.isLoggedIn.value = true;
    authState.userInfo.id = 'user-a';
    authState.userInfo.username = '瑞一颗';
    await nextTick();

    // watch(immediate) 与切换只触发一次，避免重复请求
    expect(api.fetch).toHaveBeenCalledTimes(1);
    expect(api.fetch).toHaveBeenCalledWith('user-a', 2026);
    expect(stats.loading.value).toBe(true);

    pending.resolve(payload());
    await flush();

    expect(stats.loading.value).toBe(false);
    expect(stats.error.value).toBe('');
    expect(stats.stats.value.postsCount).toBe(12);
    expect(stats.screens.value.map((s) => s.type)).toContain('posts');
    expect(stats.screens.value[0].type).toBe('cover');
  });

  it('登出立即清空 stats / error / loading，并丢弃在飞请求的迟到响应', async () => {
    const stats = mount();
    const pending = deferred();
    api.fetch.mockReturnValue(pending.promise);

    authState.isLoggedIn.value = true;
    authState.userInfo.id = 'user-a';
    await nextTick();
    expect(api.fetch).toHaveBeenCalledTimes(1);

    authState.isLoggedIn.value = false;
    await nextTick();

    expect(stats.stats.value).toBeNull();
    expect(stats.error.value).toBe('');
    expect(stats.loading.value).toBe(false);
    expect(stats.screens.value).toEqual([]);

    // 登出前发出的请求现在才回来：不得把上一个账号的数据写回页面
    pending.resolve(payload({ postsCount: 99 }));
    await flush();

    expect(stats.stats.value).toBeNull();
    expect(stats.error.value).toBe('');
    expect(stats.loading.value).toBe(false);
    expect(stats.screens.value).toEqual([]);
    expect(api.fetch).toHaveBeenCalledTimes(1);
  });

  it('切换账号后旧请求晚到不会覆盖新账号结果（请求序号守卫）', async () => {
    const stats = mount();
    const first = deferred();
    const second = deferred();
    api.fetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    authState.isLoggedIn.value = true;
    authState.userInfo.id = 'user-a';
    await nextTick();
    expect(api.fetch).toHaveBeenNthCalledWith(1, 'user-a', 2026);

    authState.userInfo.id = 'user-b';
    await nextTick();
    expect(api.fetch).toHaveBeenNthCalledWith(2, 'user-b', 2026);
    expect(stats.loading.value).toBe(true);

    // 新账号的请求先回来
    second.resolve(payload({ postsCount: 2 }));
    await flush();
    expect(stats.stats.value.postsCount).toBe(2);
    expect(stats.loading.value).toBe(false);

    // 旧账号的请求后回来：必须被忽略
    first.resolve(payload({ postsCount: 99 }));
    await flush();
    expect(stats.stats.value.postsCount).toBe(2);
    expect(stats.loading.value).toBe(false);
  });

  it('API 返回 ok:false 时落 error、清空 stats，不展示 0 值牌组', async () => {
    const stats = mount();
    api.fetch.mockResolvedValue(
      payload({ ok: false, error: 'permission denied for table posts', postsCount: 0 }),
    );

    authState.isLoggedIn.value = true;
    authState.userInfo.id = 'user-a';
    await nextTick();
    await flush();

    expect(stats.loading.value).toBe(false);
    expect(stats.error.value).toBe('permission denied for table posts');
    expect(stats.stats.value).toBeNull();
    expect(stats.screens.value).toEqual([]);

    // 重试成功时 error 必须被清掉
    api.fetch.mockResolvedValue(payload({ postsCount: 5 }));
    await stats.load();
    expect(stats.error.value).toBe('');
    expect(stats.stats.value.postsCount).toBe(5);
  });

  it('API 抛异常时同样落 error 并清空 stats', async () => {
    const stats = mount();
    api.fetch.mockRejectedValue(new Error('network down'));

    authState.isLoggedIn.value = true;
    authState.userInfo.id = 'user-a';
    await nextTick();
    await flush();

    expect(stats.error.value).toBe('network down');
    expect(stats.stats.value).toBeNull();
    expect(stats.loading.value).toBe(false);
  });
});

describe('YearReviewStats 宿主接线守卫', () => {
  const root = resolve(import.meta.dirname, '../..');
  const source = readFileSync(
    resolve(root, 'src/views/YearReview/components/YearReviewStats.vue'),
    'utf8',
  );

  it('onMounted 不再重复调 load（避免与 composable 的 watch immediate 双请求）', () => {
    const mounted = source.match(/onMounted\(\(\) => \{[\s\S]*?\}\);/)?.[0] ?? '';
    expect(mounted).toContain('prefersReducedMotion()');
    expect(mounted).not.toMatch(/\bload\s*\(/);
  });

  it('模板有可见的加载态与错误态（错误态显示 error 文案与重试）', () => {
    expect(source).toContain('yr-slide--loading');
    expect(source).toContain('yr-slide--error');
    expect(source).toContain('年度数据加载失败');
    expect(source).toContain('{{ error }}');
    expect(source).toContain('@click="load"');
  });
});
