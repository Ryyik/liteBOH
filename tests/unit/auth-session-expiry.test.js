import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nextTick } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  refreshSession: vi.fn(),
  getUser: vi.fn(),
  onAuthStateChange: vi.fn(),
}));
vi.mock('@/utils/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/utils/auth.js', () => ({
  supabase: { auth: mocks, from: vi.fn(), rpc: vi.fn() },
  signOut: vi.fn(),
}));
vi.mock('@/stores/notifications', () => ({
  useNotificationStore: () => ({ resetState: vi.fn() }),
}));
vi.mock('@/stores/bag', () => ({ useBagStore: () => ({ resetState: vi.fn() }) }));
vi.mock('@/stores/products', () => ({ useProductsStore: () => ({ resetState: vi.fn() }) }));
vi.mock('@/stores/homeHeroes', () => ({ useHomeHeroesStore: () => ({ resetState: vi.fn() }) }));

import { useAuthStore } from '@/stores/auth';
import { useSessionExpiryGuard } from '@/composables/useSessionExpiryGuard.js';

beforeEach(() => {
  vi.clearAllMocks();
  setActivePinia(createPinia());
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
  mocks.refreshSession.mockResolvedValue({ data: { session: null }, error: null });
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

/**
 * 说明（评审返修）：第一版这些用例只是 `readFileSync` + `toContain` 的源码级断言，
 * 评审判为「偏源码级」。这里改为对 store 与共享守卫 composable 做**真实状态转换**
 * 的行为断言：真正调用 expireSession / updateLocalState / SIGNED_OUT 回调，
 * 真正观察 version、isLoggedIn、userInfo 与 watcher 回调的变化。
 * 末尾保留一条瘦身版「接线守卫」，只保证四个页面确实用了共享 guard
 * （真实行为已在 composable 层被覆盖），不是主证据。
 */

describe('session expiry signal — real state transitions', () => {
  it('publishes once per expiry and clears private state in place', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    store.userInfo.username = 'alice';

    await store.expireSession();
    expect(store.sessionExpired).toBe(true);
    expect(store.sessionExpiryVersion).toBe(1);
    expect(store.isLoggedIn).toBe(false);
    expect(store.userInfo.id).toBe('');
    expect(store.userInfo.username).toBe('');

    // 同一段过期重复触发（心跳 / 可见性竞态）不得再发一次信号。
    await store.expireSession();
    expect(store.sessionExpiryVersion).toBe(1);
  });

  it('re-login clears the expired flag so protected views can recover', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    await store.expireSession();
    expect(store.sessionExpired).toBe(true);

    await store.updateLocalState({ id: 'private-user', email: 'u@example.com' });
    expect(store.sessionExpired).toBe(false);
    expect(store.isLoggedIn).toBe(true);
  });

  it('explicit SIGNED_OUT still publishes expiry when local auth was already cleared', async () => {
    const store = useAuthStore();
    await store.initLoginState();
    const onAuthStateChange = mocks.onAuthStateChange.mock.calls[0][0];

    // 模拟「logout() 已经把本地认证清干净，随后 SIGNED_OUT 才到」的时序：
    // isLoggedIn=false 且 userInfo.id='' —— 旧实现的 early-return 会漏发信号。
    store.isLoggedIn = false;
    store.userInfo.id = '';
    expect(store.sessionExpired).toBe(false);

    await onAuthStateChange('SIGNED_OUT', null);
    expect(store.sessionExpired).toBe(true);
    expect(store.sessionExpiryVersion).toBe(1);
  });

  it('SIGNED_OUT awaits the reset so callers observe a fully-cleared store', async () => {
    const store = useAuthStore();
    await store.initLoginState();
    const onAuthStateChange = mocks.onAuthStateChange.mock.calls[0][0];
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';

    await onAuthStateChange('SIGNED_OUT', null);
    // await 之后同步可读到已清空 —— resetState 已确定完成。
    expect(store.isLoggedIn).toBe(false);
    expect(store.userInfo.id).toBe('');
    expect(store.sessionExpired).toBe(true);
  });

  it('refresh with no session publishes expiry when private state was loaded', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    await store.refreshCurrentUserProfile();
    expect(store.sessionExpired).toBe(true);
    expect(store.sessionExpiryVersion).toBe(1);
  });
});

describe('useSessionExpiryGuard — real state transitions', () => {
  const stops = [];
  const guard = () => {
    const g = useSessionExpiryGuard();
    return g;
  };
  beforeEach(() => {
    // 每个用例新建 pinia（外层 beforeEach 已做），这里只清停止句柄
    stops.length = 0;
  });

  it('blocks loading when the page mounts into an already-expired session', () => {
    const store = useAuthStore();
    store.sessionExpired = true;
    const g = guard();
    expect(g.isBlocked()).toBe(true);
  });

  it('does not block when the session is active', () => {
    const g = guard();
    expect(g.isBlocked()).toBe(false);
  });

  it('treats in-flight work as stale once the session expires (late requests dropped)', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    const g = guard();
    const generation = g.captureGeneration();
    expect(g.isStale(generation)).toBe(false);

    await store.expireSession();
    // 过期前抓的代次，过期后必须判为作废 → 迟到响应不得写回。
    expect(g.isStale(generation)).toBe(true);
    // 过期后新抓的代次同样作废（已过期就不该再加载）。
    expect(g.isStale(g.captureGeneration())).toBe(true);
  });

  it('fires the expiry reset exactly once and never on mount', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    const g = guard();
    const hits = [];
    stops.push(g.onExpire((v) => hits.push(v)));
    await nextTick();
    expect(hits).toEqual([]);

    await store.expireSession();
    await nextTick();
    expect(hits).toEqual([1]);

    // 重复过期不再回调
    await store.expireSession();
    await nextTick();
    expect(hits).toEqual([1]);
  });

  it('re-initializes on re-login but not on the expiry itself', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    const g = guard();
    const reloads = [];
    stops.push(g.onRestore(() => reloads.push('reload')));

    await store.expireSession();
    await nextTick();
    expect(reloads).toEqual([]);

    await store.updateLocalState({ id: 'private-user', email: 'u@example.com' });
    await nextTick();
    expect(reloads).toEqual(['reload']);
  });

  it('teardown stops watchers (no leak across page lifecycles)', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    const g = guard();
    const hits = [];
    const stop = g.onExpire((v) => hits.push(v));
    stop();
    await store.expireSession();
    await nextTick();
    expect(hits).toEqual([]);
  });
});

/**
 * 接线守卫（瘦身版）：只证明四个受保护页面确实接到了共享 guard 上，
 * 且各自保留了「过期时清空私密状态」的必要动作。真实状态转换由上面的
 * composable 用例覆盖 —— 这条不是主证据，只是防止某个页面漏接线。
 */
describe('protected views are wired to the shared expiry guard', () => {
  it('each protected view consumes the guard and shows the re-login message', () => {
    const read = (path) => readFileSync(resolve(import.meta.dirname, '../../src', path), 'utf8');
    const cases = [
      [
        'views/PhotoAlbums/index.vue',
        [
          'useSessionExpiryGuard',
          'isBlocked()',
          'captureGeneration()',
          'isStale(generation)',
          'albums.value = []',
        ],
      ],
      [
        'views/PhotoAlbumEditor/index.vue',
        ['useSessionExpiryGuard', 'isBlocked()', 'captureGeneration()', 'album.value = null'],
      ],
      [
        'views/Camera/index.vue',
        ['useSessionExpiryGuard', 'isBlocked()', 'stop()', 'releaseAllShots()'],
      ],
      [
        'components/NotificationSettings/index.vue',
        [
          'useSessionExpiryGuard',
          'isBlocked()',
          'captureGeneration()',
          'mailLoaded.value = false',
          'birthdayMailLoaded.value = false',
        ],
      ],
    ];
    for (const [path, markers] of cases) {
      const source = read(path);
      expect(source, path).toContain('useSessionExpiryGuard');
      expect(source, path).toContain('onExpire(');
      expect(source, path).toContain('onRestore(');
      for (const marker of markers) expect(source, `${path}: ${marker}`).toContain(marker);
      expect(source, path).toContain('会话已过期，请重新登录');
    }
  });
});
