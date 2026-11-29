import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

beforeEach(() => {
  vi.clearAllMocks();
  setActivePinia(createPinia());
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
  mocks.refreshSession.mockResolvedValue({ data: { session: null }, error: null });
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe('auth session expiry signal', () => {
  it('notifies consumers once per expiry and clears on a restored login', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    store.expireSession();
    expect(store.sessionExpired).toBe(true);
    expect(store.sessionExpiryVersion).toBe(1);
    expect(store.userInfo.id).toBe('');
    await store.updateLocalState({ id: 'private-user', email: 'u@example.com' });
    expect(store.sessionExpired).toBe(false);
  });

  it('SIGNED_OUT emits the same expiry signal', async () => {
    const store = useAuthStore();
    await store.initLoginState();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    const callback = mocks.onAuthStateChange.mock.calls[0][0];
    await callback('SIGNED_OUT', null);
    expect(store.sessionExpired).toBe(true);
    expect(store.sessionExpiryVersion).toBe(1);
  });

  it('refresh with no session emits expiry when private state was loaded', async () => {
    const store = useAuthStore();
    store.isLoggedIn = true;
    store.userInfo.id = 'private-user';
    await store.refreshCurrentUserProfile();
    expect(store.sessionExpired).toBe(true);
    expect(store.sessionExpiryVersion).toBe(1);
  });

  it('protected views clear private state and show expiry instead of empty state', () => {
    const read = (path) => readFileSync(resolve(import.meta.dirname, '../../src', path), 'utf8');
    const cases = [
      ['views/PhotoAlbums/index.vue', ['albums.value = []', 'v-if="sessionExpired"']],
      [
        'views/PhotoAlbumEditor/index.vue',
        ['album.value = null', 'photos.value = []', 'pages.value = []', 'v-if="sessionExpired"'],
      ],
      ['views/Camera/index.vue', ['stop()', 'releaseAllShots()', 'v-if="sessionExpired"']],
      [
        'components/NotificationSettings/index.vue',
        ['mailLoaded.value = false', 'birthdayMailLoaded.value = false', 'sessionExpired'],
      ],
    ];
    for (const [path, markers] of cases) {
      const source = read(path);
      expect(source, path).toContain('watch(sessionExpiryVersion');
      for (const marker of markers) expect(source, `${path}: ${marker}`).toContain(marker);
      expect(source, path).toContain('会话已过期，请重新登录');
    }
  });
});
