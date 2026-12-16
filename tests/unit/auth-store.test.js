import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

// ============================================================
// Mock 外部依赖
// ============================================================
vi.mock('@/utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

// Mock supabase 动态导入
const mockSupabase = {
  auth: {
    getSession: vi.fn(),
    getUser: vi.fn(),
    refreshSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: null } })),
    signOut: vi.fn(),
  },
  from: vi.fn(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        maybeSingle: vi.fn(),
        single: vi.fn(),
      })),
    })),
    insert: vi.fn(),
    update: vi.fn(() => ({
      eq: vi.fn(),
    })),
  })),
  rpc: vi.fn(),
  removeChannel: vi.fn(),
};

// passkey 登录相关（store 经 loadAuthApi 解构使用，mock 必须齐备）
const mockSignInWithPasskey = vi.fn();
const mockToPasskeyLoginMessage = vi.fn((error) => {
  const name = String(error?.name || '');
  if (name === 'NotAllowedError')
    return '这台设备还没有本站的通行密钥，或验证未完成。请先用密码登录，然后在 设置 → 账户安全 中添加通行密钥。';
  return error?.message || '通行密钥登录失败，请使用密码登录。';
});

vi.mock('@/utils/auth.js', () => ({
  supabase: mockSupabase,
  signIn: vi.fn(),
  signOut: vi.fn(),
  resetPassword: vi.fn(),
  verifyPasswordRecovery: vi.fn(),
  updatePassword: vi.fn(),
  deleteMyAccount: vi.fn(),
  requestMyAccountDeletion: vi.fn(),
  cancelMyAccountDeletion: vi.fn(),
  getMyAccountDeletion: vi.fn(),
  getCurrentUser: vi.fn(),
  getUserNotifications: vi.fn(),
  getUnreadNotificationCount: vi.fn(),
  subscribeToNotifications: vi.fn(),
  invalidateByTags: vi.fn(),
  signInWithPasskey: mockSignInWithPasskey,
  toPasskeyLoginMessage: mockToPasskeyLoginMessage,
}));

// Mock notification store
const mockNotificationReset = vi.fn();
vi.mock('@/stores/notifications', () => ({
  useNotificationStore: () => ({ resetState: mockNotificationReset }),
}));

// Mock bag store
const mockBagReset = vi.fn();
vi.mock('@/stores/bag', () => ({
  useBagStore: () => ({ resetState: mockBagReset }),
}));

// Mock products store
const mockProductsReset = vi.fn();
vi.mock('@/stores/products', () => ({
  useProductsStore: () => ({ resetState: mockProductsReset }),
}));

// Mock home heroes store
const mockHomeHeroesReset = vi.fn();
vi.mock('@/stores/homeHeroes', () => ({
  useHomeHeroesStore: () => ({ resetState: mockHomeHeroesReset }),
}));

import { useAuthStore } from '@/stores/auth';

// ============================================================
// 辅助函数
// ============================================================
function createStore() {
  const pinia = createPinia();
  setActivePinia(pinia);
  return useAuthStore();
}

function mockLoggedInSession() {
  mockSupabase.auth.getSession.mockResolvedValue({
    data: {
      session: {
        user: {
          id: 'user-123',
          email: 'test@example.com',
          user_metadata: { username: 'TestUser' },
        },
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      },
    },
    error: null,
  });

  mockSupabase.from.mockReturnValue({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id: 'user-123',
            username: 'TestUser',
            role: 'user',
            points: 100,
            join_date: '2024-01-01',
            bio: 'Hello',
            experience: 50,
            is_boh_creator: false,
            creator_platform_ids: {},
            creator_platform_visibility: {},
            creator_platform_order: [],
            showcase_post_ids: [],
          },
          error: null,
        }),
      })),
    })),
  });
}

// ============================================================
// 测试用例
// ============================================================

describe('auth store', () => {
  let store;

  beforeEach(() => {
    vi.clearAllMocks();
    store = createStore();
  });

  beforeEach(async () => {
    // 冷静期登录自动取消：默认返回「无待取消申请」，避免 undefined 解构
    const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
    cancelMyAccountDeletion.mockResolvedValue({
      ok: true,
      data: { cancelled: false, code: 'NO_PENDING_DELETION' },
      error: null,
    });
  });

  // --- 初始状态 ---
  describe('initial state', () => {
    it('isLoggedIn defaults to false', () => {
      expect(store.isLoggedIn).toBe(false);
    });

    it('isInitialized defaults to false', () => {
      expect(store.isInitialized).toBe(false);
    });

    it('isAdmin is false when role is user', () => {
      expect(store.isAdmin).toBe(false);
    });

    it('userInfo has default empty values', () => {
      expect(store.userInfo.id).toBe('');
      expect(store.userInfo.username).toBe('');
      expect(store.userInfo.email).toBe('');
      expect(store.userInfo.role).toBe('user');
      expect(store.userInfo.points).toBe(0);
      expect(store.userInfo.tags).toEqual([]);
      expect(store.userInfo.isBohCreator).toBe(false);
      expect(store.userInfo.creatorPlatformIds).toEqual({});
      expect(store.userInfo.creatorPlatformVisibility).toEqual({});
      expect(store.userInfo.creatorPlatformOrder).toEqual([]);
      expect(store.userInfo.showcasePostIds).toEqual([]);
    });
  });

  // --- isAdmin computed ---
  describe('isAdmin', () => {
    it('returns true when role is admin', () => {
      // isAdmin 含初始化门控：store 未初始化时一律返回 false
      store.isInitialized = true;
      store.userInfo.role = 'admin';
      expect(store.isAdmin).toBe(true);
    });

    it('returns false for non-admin roles', () => {
      store.userInfo.role = 'moderator';
      expect(store.isAdmin).toBe(false);

      store.userInfo.role = 'user';
      expect(store.isAdmin).toBe(false);
    });

    it('handles whitespace in role', () => {
      store.isInitialized = true;
      store.userInfo.role = '  admin  ';
      expect(store.isAdmin).toBe(true);
    });
  });

  // --- deductPoints ---
  describe('deductPoints', () => {
    it('deducts points when balance is sufficient', () => {
      store.userInfo.points = 100;
      const result = store.deductPoints(30);
      expect(result).toBe(true);
      expect(store.userInfo.points).toBe(70);
    });

    it('returns false when balance is insufficient', () => {
      store.userInfo.points = 20;
      const result = store.deductPoints(30);
      expect(result).toBe(false);
      expect(store.userInfo.points).toBe(20);
    });

    it('deducts exactly to zero', () => {
      store.userInfo.points = 50;
      const result = store.deductPoints(50);
      expect(result).toBe(true);
      expect(store.userInfo.points).toBe(0);
    });
  });

  // --- resetState ---
  describe('resetState', () => {
    it('sets isLoggedIn to false', () => {
      store.isLoggedIn = true;
      store.resetState();
      expect(store.isLoggedIn).toBe(false);
    });

    it('clears all userInfo fields', () => {
      store.userInfo.id = 'u1';
      store.userInfo.username = 'test';
      store.userInfo.email = 'test@test.com';
      store.userInfo.role = 'admin';
      store.userInfo.points = 999;
      store.userInfo.tags = ['tag1'];
      store.userInfo.isBohCreator = true;
      store.userInfo.creatorPlatformIds = { bilibili: '123' };
      store.userInfo.creatorPlatformVisibility = { bilibili: 'public' };
      store.userInfo.creatorPlatformOrder = ['bilibili'];
      store.userInfo.showcasePostIds = ['abc-123'];

      store.resetState();

      expect(store.userInfo.id).toBe('');
      expect(store.userInfo.username).toBe('');
      expect(store.userInfo.email).toBe('');
      expect(store.userInfo.role).toBe('user');
      expect(store.userInfo.points).toBe(0);
      expect(store.userInfo.tags).toEqual([]);
      expect(store.userInfo.isBohCreator).toBe(false);
      expect(store.userInfo.creatorPlatformIds).toEqual({});
      expect(store.userInfo.creatorPlatformVisibility).toEqual({});
      expect(store.userInfo.creatorPlatformOrder).toEqual([]);
      expect(store.userInfo.showcasePostIds).toEqual([]);
    });

    it('calls resetState on dependent stores', async () => {
      await store.resetState();
      expect(mockNotificationReset).toHaveBeenCalled();
      expect(mockBagReset).toHaveBeenCalled();
      expect(mockProductsReset).toHaveBeenCalled();
    });

    it('lite scope only resets the stores used by Apus', async () => {
      mockNotificationReset.mockClear();
      mockBagReset.mockClear();
      mockProductsReset.mockClear();
      mockHomeHeroesReset.mockClear();

      await store.resetState({ relatedStores: 'lite' });

      expect(mockHomeHeroesReset).toHaveBeenCalledTimes(1);
      expect(mockNotificationReset).not.toHaveBeenCalled();
      expect(mockBagReset).not.toHaveBeenCalled();
      expect(mockProductsReset).not.toHaveBeenCalled();
    });

    // BUG-U5: resetState should await dependent store cleanup properly
    it('awaits dependent store cleanup and catches errors (BUG-U5)', async () => {
      mockNotificationReset.mockRejectedValueOnce(new Error('cleanup failed'));
      mockBagReset.mockRejectedValueOnce(new Error('bag cleanup failed'));

      await expect(store.resetState()).resolves.toBeUndefined();
      expect(mockNotificationReset).toHaveBeenCalled();
      expect(mockBagReset).toHaveBeenCalled();
    });
  });

  // --- shouldRefreshSoon (通过 session 行为间接测试) ---
  describe('session refresh logic', () => {
    it('does not refresh when session is far from expiry', async () => {
      mockSupabase.auth.getSession.mockResolvedValue({
        data: {
          session: {
            user: { id: 'u1', email: 'test@test.com', user_metadata: {} },
            expires_at: Math.floor(Date.now() / 1000) + 7200, // 2 hours
          },
        },
        error: null,
      });

      // refreshSession 不应被调用
      mockSupabase.auth.refreshSession.mockResolvedValue({
        data: { session: null },
        error: null,
      });

      await store.syncAuthState({ reason: 'test', force: false });
      // 会话未过期时不应调用 refreshSession
      expect(mockSupabase.auth.refreshSession).not.toHaveBeenCalled();
    });

    it('refreshes session when near expiry', async () => {
      mockSupabase.auth.getSession.mockResolvedValue({
        data: {
          session: {
            user: { id: 'u1', email: 'test@test.com', user_metadata: {} },
            expires_at: Math.floor(Date.now() / 1000) + 60, // 1 minute left
          },
        },
        error: null,
      });

      mockSupabase.auth.refreshSession.mockResolvedValue({
        data: {
          session: {
            user: { id: 'u1', email: 'test@test.com', user_metadata: {} },
            expires_at: Math.floor(Date.now() / 1000) + 7200,
          },
        },
        error: null,
      });

      mockSupabase.from.mockReturnValue({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'u1',
                username: 'Tester',
                role: 'user',
                points: 0,
                join_date: '',
                bio: '',
                experience: 0,
                is_boh_creator: false,
                creator_platform_ids: {},
                creator_platform_visibility: {},
                creator_platform_order: [],
                showcase_post_ids: [],
              },
              error: null,
            }),
          })),
        })),
      });

      await store.syncAuthState({ reason: 'test', force: false });
      expect(mockSupabase.auth.refreshSession).toHaveBeenCalled();
    });
  });

  // --- isAuthSessionMissingError ---
  describe('error detection', () => {
    it('detects AuthSessionMissingError by code', async () => {
      mockSupabase.auth.getSession.mockResolvedValue({
        data: { session: null },
        error: null,
      });

      mockSupabase.auth.refreshSession.mockResolvedValue({
        data: { session: null },
        error: { code: 'AUTH_SESSION_MISSING', message: 'Auth session missing' },
      });

      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: { code: 'AUTH_SESSION_MISSING', message: 'Auth session missing' },
      });

      // syncAuthState 遇到 AUTH_SESSION_MISSING 时应调用 resetState
      await store.syncAuthState({ reason: 'test', force: false });
      expect(store.isLoggedIn).toBe(false);
    });
  });

  // --- updateUserProfile ---
  describe('updateUserProfile', () => {
    it('returns error when user is not logged in', async () => {
      const result = await store.updateUserProfile({ username: 'new' });
      expect(result.success).toBe(false);
      expect(result.message).toBe('用户未登录');
    });

    it('normalizes creator platform IDs on update', async () => {
      store.userInfo.id = 'user-123';

      mockSupabase.from.mockReturnValue({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: {
                id: 'user-123',
                username: 'TestUser',
                role: 'user',
                points: 100,
                join_date: '2024-01-01',
                bio: 'test',
                experience: 0,
                is_boh_creator: true,
                creator_platform_ids: { bilibili: '12345', douyin: 'hello' },
                creator_platform_visibility: { bilibili: 'public', douyin: 'public' },
                creator_platform_order: ['bilibili', 'douyin'],
                showcase_post_ids: [],
              },
              error: null,
            }),
          })),
        })),
        update: vi.fn(() => ({
          eq: vi.fn().mockResolvedValue({ error: null }),
        })),
      });

      const result = await store.updateUserProfile({
        creator_platform_ids: { bilibili: '  12345  ', douyin: 'hello', xiaohongshu: '' },
      });

      expect(result.success).toBe(true);
      expect(store.userInfo.isBohCreator).toBe(true);
      expect(store.userInfo.creatorPlatformIds.bilibili).toBe('12345');
    });

    /* 2026-11-26 报障：「隐藏在线状态」开关点了没反应。
       现在走仅能更新自己的 RPC，避免 authenticated 的列级直更权同时开放管理员改他人并绕过审计。 */
    it('通过 self-only RPC 写 hide_online_status，不再直更 profiles 列', async () => {
      store.userInfo.id = 'user-123';
      const updatePayload = vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }));
      mockSupabase.rpc.mockResolvedValue({ error: null });

      mockSupabase.from.mockReturnValue({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({
              data: { id: 'user-123', username: 'TestUser', hide_online_status: true },
              error: null,
            }),
          })),
        })),
        update: updatePayload,
      });

      const result = await store.updateUserProfile({ hide_online_status: true });

      expect(result.success).toBe(true);
      expect(mockSupabase.rpc).toHaveBeenCalledWith('update_my_hide_online_status', {
        p_hidden: true,
      });
      expect(updatePayload).not.toHaveBeenCalled();
      expect(store.userInfo.hideOnlineStatus).toBe(true);
    });
  });

  // --- deleteAccount ---
  describe('deleteAccount', () => {
    it('rejects short passwords', async () => {
      const result = await store.deleteAccount('12345');
      expect(result.success).toBe(false);
      expect(result.message).toContain('至少 6 位');
    });

    it('accepts valid password length', async () => {
      // 模拟 deleteMyAccount 成功
      const { deleteMyAccount } = await import('@/utils/auth.js');
      deleteMyAccount.mockResolvedValue({
        ok: true,
        error: null,
        data: { message: '账号已注销' },
      });

      store.userInfo.id = 'user-123';
      const result = await store.deleteAccount('123456');
      expect(result.success).toBe(true);
    });
  });

  // --- requestAccountDeletion（14 天冷静期） ---
  describe('requestAccountDeletion', () => {
    it('rejects short passwords', async () => {
      const result = await store.requestAccountDeletion('12345');
      expect(result.success).toBe(false);
      expect(result.message).toContain('至少 6 位');
    });

    it('submits request and returns scheduled deletion time', async () => {
      const { requestMyAccountDeletion } = await import('@/utils/auth.js');
      requestMyAccountDeletion.mockResolvedValue({
        ok: true,
        error: null,
        data: { message: '注销申请已提交', scheduled_at: '2026-12-27T00:00:00+00:00' },
      });

      store.userInfo.id = 'user-123';
      const result = await store.requestAccountDeletion('123456');
      expect(result.success).toBe(true);
      expect(result.scheduledAt).toBe('2026-12-27T00:00:00+00:00');
    });

    it('surfaces API error message', async () => {
      const { requestMyAccountDeletion } = await import('@/utils/auth.js');
      requestMyAccountDeletion.mockResolvedValue({
        ok: false,
        error: { message: '未登录，无法申请注销账号', code: 'NOT_AUTHENTICATED' },
        data: null,
      });

      store.userInfo.id = 'user-123';
      const result = await store.requestAccountDeletion('123456');
      expect(result.success).toBe(false);
      expect(result.message).toBe('未登录，无法申请注销账号');
    });
  });

  // --- 冷静期内登录自动取消注销 ---
  describe('pending deletion auto-cancel', () => {
    const PENDING_USER = {
      id: 'user-pending-del',
      email: 'pending@example.com',
      user_metadata: { username: 'PendingUser' },
    };
    const installProfileMock = () => {
      mockSupabase.from.mockReturnValue({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: PENDING_USER.id,
                username: 'PendingUser',
                role: 'user',
                points: 0,
                join_date: '',
                bio: '',
                experience: 0,
                is_boh_creator: false,
                creator_platform_ids: {},
                creator_platform_visibility: {},
                creator_platform_order: [],
                showcase_post_ids: [],
                is_banned: false,
                ban_reason: null,
                banned_until: null,
              },
              error: null,
            }),
            single: vi.fn().mockResolvedValue({
              data: { is_banned: false, ban_reason: null, banned_until: null },
              error: null,
            }),
          })),
        })),
      });
    };

    it('普通会话采纳（心跳 / 令牌刷新 / 启动恢复）不取消注销申请', async () => {
      const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();

      await store.updateLocalState(PENDING_USER, { force: true, skipProfileFetch: true });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(cancelMyAccountDeletion).not.toHaveBeenCalled();
    });

    it('心跳 syncAuthState 不触发取消（设备 B 仍有有效 access token 的场景）', async () => {
      const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();
      mockLoggedInSession();

      await store.syncAuthState({ reason: 'heartbeat', force: false });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(cancelMyAccountDeletion).not.toHaveBeenCalled();
    });

    it('真实登录（loginIntent）才触发取消', async () => {
      const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();
      cancelMyAccountDeletion.mockResolvedValue({
        ok: true,
        data: { cancelled: true, code: 'DELETION_CANCELLED' },
        error: null,
      });

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });

      await vi.waitFor(
        () => {
          expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 },
      );
    });

    it('密码登录成功 → 触发自动取消', async () => {
      const authApi = await import('@/utils/auth.js');
      authApi.cancelMyAccountDeletion.mockClear();
      authApi.signIn.mockResolvedValue({
        data: { user: PENDING_USER, session: { user: PENDING_USER } },
        error: null,
      });
      installProfileMock();

      const result = await store.login('pending@example.com', 'password123');

      expect(result.success).toBe(true);
      await vi.waitFor(
        () => {
          expect(authApi.cancelMyAccountDeletion).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 },
      );
    });

    it('通行密钥登录成功 → 触发自动取消', async () => {
      const authApi = await import('@/utils/auth.js');
      authApi.cancelMyAccountDeletion.mockClear();
      mockSignInWithPasskey.mockResolvedValue({
        data: { user: PENDING_USER, session: { user: PENDING_USER } },
        error: null,
      });
      installProfileMock();

      const result = await store.loginWithPasskey();

      expect(result.success).toBe(true);
      await vi.waitFor(
        () => {
          expect(authApi.cancelMyAccountDeletion).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 },
      );
    });

    it('令牌 / 重置链接验证成功（verifyPasswordRecovery）→ 触发自动取消', async () => {
      const authApi = await import('@/utils/auth.js');
      authApi.cancelMyAccountDeletion.mockClear();
      authApi.verifyPasswordRecovery.mockResolvedValue({ ok: true, data: {}, error: null });
      mockSupabase.auth.getSession.mockResolvedValue({
        data: { session: { user: PENDING_USER } },
        error: null,
      });

      const result = await store.verifyPasswordRecovery('token-hash');

      expect(result.success).toBe(true);
      await vi.waitFor(
        () => {
          expect(authApi.cancelMyAccountDeletion).toHaveBeenCalledTimes(1);
        },
        { timeout: 5000 },
      );
    });

    it('同一用户 10 分钟内的重复真实登录会被节流', async () => {
      const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });
      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(1), {
        timeout: 5000,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(1);
    });

    it('登出（resetState）清空节流：立即重新真实登录会再次尝试取消', async () => {
      const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });
      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(1), {
        timeout: 5000,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      await store.resetState();
      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });

      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(2), {
        timeout: 5000,
      });
    });

    it('提交注销申请后清空节流：立即重新真实登录会再次尝试取消', async () => {
      const { cancelMyAccountDeletion, requestMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });
      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(1), {
        timeout: 5000,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      requestMyAccountDeletion.mockResolvedValue({
        ok: true,
        error: null,
        data: { message: '注销申请已提交', scheduled_at: '2026-12-27T00:00:00+00:00' },
      });
      const requested = await store.requestAccountDeletion('123456');
      expect(requested.success).toBe(true);

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });

      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(2), {
        timeout: 5000,
      });
    });

    it('取消 RPC 失败不占节流窗：下一次真实登录立即重试', async () => {
      const { cancelMyAccountDeletion } = await import('@/utils/auth.js');
      cancelMyAccountDeletion.mockClear();
      cancelMyAccountDeletion.mockRejectedValueOnce(new Error('network error'));

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });
      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(1), {
        timeout: 5000,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      await store.updateLocalState(PENDING_USER, {
        force: true,
        skipProfileFetch: true,
        loginIntent: true,
      });

      await vi.waitFor(() => expect(cancelMyAccountDeletion).toHaveBeenCalledTimes(2), {
        timeout: 5000,
      });
    });
  });

  // --- login ---
  describe('login', () => {
    it('rejects empty login ID', async () => {
      const result = await store.login('', 'password');
      expect(result.success).toBe(false);
      expect(result.message).toContain('方块 ID 或邮箱');
    });

    it('rejects whitespace-only login ID', async () => {
      const result = await store.login('   ', 'password');
      expect(result.success).toBe(false);
      expect(result.message).toContain('方块 ID 或邮箱');
    });

    it('handles login error from API', async () => {
      const { signIn } = await import('@/utils/auth.js');
      signIn.mockResolvedValue({
        data: null,
        error: { message: 'Invalid credentials', code: 'INVALID_CREDENTIALS' },
      });

      const result = await store.login('testuser', 'wrongpass');
      expect(result.success).toBe(false);
      expect(result.message).toBe('Invalid credentials');
      expect(result.code).toBe('INVALID_CREDENTIALS');
    });

    // BUG-U1: login no longer accepts unused _verificationPayload / _deviceIdHash
    it('works without extra verification/device params (BUG-U1)', async () => {
      const { signIn } = await import('@/utils/auth.js');
      signIn.mockResolvedValue({
        data: {
          user: { id: 'u1', email: 't@t.com', user_metadata: { username: 't' } },
          session: { user: { id: 'u1' } },
        },
        error: null,
      });

      const result = await store.login('testuser', 'pass', false);
      expect(result.success).toBe(true);
    });
  });

  // ============================================================
  // 2026-10-17 全面审查 P2-9：登出再登录后浏览器生命周期监听永久丢失
  //   根因：只有 initLoginState 会 ensureBrowserLifecycleSync()，而 resetState()
  //   会 removeEventListener + 复位 browserLifecycleBound ⇒ 同标签页「登出→再登录」
  //   之后 visibilitychange / online 全没了（静默：切走不再补写 last_active_at、
  //   断网恢复不同步）。
  //   修复点：updateLocalState 的登录分支统一重绑（幂等守卫在函数内部）。
  // ============================================================
  describe('浏览器生命周期监听（P2-9）', () => {
    const stubBrowserGlobals = () => {
      const added = [];
      const removed = [];
      vi.stubGlobal('window', {
        addEventListener: vi.fn((type) => added.push(type)),
        removeEventListener: vi.fn((type) => removed.push(type)),
      });
      vi.stubGlobal('document', { visibilityState: 'visible' });
      return { added, removed };
    };

    const signInOk = async () => {
      const { signIn } = await import('@/utils/auth.js');
      signIn.mockResolvedValue({
        data: {
          user: { id: 'u1', email: 't@t.com', user_metadata: { username: 't' } },
          session: { user: { id: 'u1' } },
        },
        error: null,
      });
    };

    it('登出再登录后会重新绑定 visibilitychange / online', async () => {
      const { added, removed } = stubBrowserGlobals();
      await signInOk();

      const first = await store.login('testuser', 'pass', false);
      expect(first.success).toBe(true);
      expect(added).toEqual(expect.arrayContaining(['visibilitychange', 'online']));

      await store.resetState();
      expect(removed).toEqual(expect.arrayContaining(['visibilitychange', 'online']));

      // 第二次登录：修复前这里一个监听都不会加（added 为空）⇒ 本断言必红
      added.length = 0;
      const second = await store.login('testuser', 'pass', false);
      expect(second.success).toBe(true);
      expect(added).toEqual(expect.arrayContaining(['visibilitychange', 'online']));

      vi.unstubAllGlobals();
    });
  });

  // --- resetPassword ---
  describe('resetPassword', () => {
    it('handles API error', async () => {
      const { resetPassword: mockResetPassword } = await import('@/utils/auth.js');
      mockResetPassword.mockResolvedValue({
        data: null,
        error: { message: 'User not found' },
      });

      const result = await store.resetPassword('nobody@test.com');
      expect(result.success).toBe(false);
      expect(result.message).toBe('User not found');
    });

    it('returns success message', async () => {
      const { resetPassword: mockResetPassword } = await import('@/utils/auth.js');
      mockResetPassword.mockResolvedValue({
        data: {},
        error: null,
      });

      const result = await store.resetPassword('test@test.com');
      expect(result.success).toBe(true);
      expect(result.message).toContain('重置链接');
    });
  });

  // --- verifyPasswordRecovery ---
  describe('verifyPasswordRecovery', () => {
    it('handles invalid token', async () => {
      const { verifyPasswordRecovery: mockVerify } = await import('@/utils/auth.js');
      mockVerify.mockResolvedValue({
        data: null,
        error: { message: 'Invalid token' },
      });

      const result = await store.verifyPasswordRecovery('bad-token');
      expect(result.success).toBe(false);
      expect(result.message).toBe('Invalid token');
    });
  });

  // --- updatePassword ---
  describe('updatePassword', () => {
    it('returns success on password update', async () => {
      const { updatePassword: mockUpdatePass } = await import('@/utils/auth.js');
      mockUpdatePass.mockResolvedValue({
        data: {},
        error: null,
      });

      const result = await store.updatePassword('newpass123');
      expect(result.success).toBe(true);
      expect(result.message).toContain('密码更新成功');
    });
  });

  // --- logout ---
  describe('logout', () => {
    it('calls signOut and resets state', async () => {
      const { signOut: mockSignOut } = await import('@/utils/auth.js');
      mockSignOut.mockResolvedValue({ error: null });

      store.isLoggedIn = true;
      store.userInfo.id = 'user-123';
      store.userInfo.username = 'test';

      await store.logout();

      expect(mockSignOut).toHaveBeenCalled();
      expect(store.isLoggedIn).toBe(false);
      expect(store.userInfo.id).toBe('');
    });

    it('resets state even if signOut fails', async () => {
      const { signOut: mockSignOut } = await import('@/utils/auth.js');
      mockSignOut.mockRejectedValue(new Error('Network error'));

      store.isLoggedIn = true;
      store.userInfo.id = 'user-123';

      await store.logout();

      expect(store.isLoggedIn).toBe(false);
      expect(store.userInfo.id).toBe('');
    });
  });

  // --- ensureAdminAccess ---
  describe('ensureAdminAccess', () => {
    it('returns true immediately if already admin', async () => {
      store.isInitialized = true;
      store.userInfo.role = 'admin';
      const result = await store.ensureAdminAccess();
      expect(result).toBe(true);
    });

    it('returns false when user is not admin', async () => {
      mockSupabase.auth.getSession.mockResolvedValue({
        data: { session: null },
        error: null,
      });

      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: null,
      });

      store.userInfo.role = 'user';
      // 没有登录，refreshCurrentUserProfile 会清空状态
      const result = await store.ensureAdminAccess();
      // 因为用户未登录，updateLocalState(null) 会设置 role 为 'user'
      // 所以 ensureAdminAccess 刷新后还是会返回 false
      expect(result).toBe(false);
    });
  });

  // --- lastTokenRefresh ---
  describe('lastTokenRefresh', () => {
    it('is null initially', () => {
      expect(store.lastTokenRefresh).toBeNull();
    });
  });

  // --- showLoginModal ---
  describe('showLoginModal', () => {
    it('defaults to false', () => {
      expect(store.showLoginModal).toBe(false);
    });

    it('can be toggled', () => {
      store.showLoginModal = true;
      expect(store.showLoginModal).toBe(true);
    });
  });
});
// ============================================================
// loginWithPasskey（通行密钥登录）—— 行为级测试
// 关键不变量：成功路径必须经过 updateLocalState + checkBanAfterSignIn，
// 封禁用户拿到的 passkey 会话必须被立即登出（防早退绕过）。
// ============================================================

const PASSKEY_USER = {
  id: 'user-123',
  email: 'test@example.com',
  user_metadata: { username: 'TestUser' },
};

// 按查询形态路由：资料加载走 .maybeSingle()，封禁检查走 .single()。
// 不用 mockReturnValueOnce 顺序槽位 —— updateLocalState 内部还有其他 from() 查询，
// 顺序对位会被吃掉导致封禁检查落到空链（false 阴性）。
function installProfileRouting({ banned, banReason = null, bannedUntil = null }) {
  mockSupabase.from.mockImplementation(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id: 'user-123',
            username: 'TestUser',
            role: 'user',
            is_banned: banned,
            ban_reason: banReason,
            banned_until: bannedUntil,
          },
          error: null,
        }),
        single: vi.fn().mockResolvedValue({
          data: { is_banned: banned, ban_reason: banReason, banned_until: bannedUntil },
          error: null,
        }),
      })),
    })),
  }));
}

describe('auth store: loginWithPasskey', () => {
  let store;

  beforeEach(async () => {
    // mockReset（而非 clearAllMocks）：清掉早前测试遗留的 from() once 队列，
    // 否则旧队列会被本组用例的查询先消费，封禁检查拿到陈旧链路（false 阴性）。
    mockSupabase.from.mockReset();
    // 同理：logout 用例给 signOut 装过 mockRejectedValue('Network error')，
    // 其实现会穿透到本组（clearAllMocks 不清实现），必须显式复位为成功。
    const authApi = await import('@/utils/auth.js');
    authApi.signOut.mockReset();
    authApi.signOut.mockResolvedValue({ error: null });
    store = createStore();
  });

  it('成功路径：采纳会话 → 通过封禁检查 → 不登出', async () => {
    const authApi = await import('@/utils/auth.js');
    mockSignInWithPasskey.mockResolvedValue({
      data: { session: { user: PASSKEY_USER }, user: PASSKEY_USER },
      error: null,
    });
    installProfileRouting({ banned: false });

    const result = await store.loginWithPasskey();

    expect(result.success).toBe(true);
    expect(store.isLoggedIn).toBe(true);
    expect(mockSupabase.auth.signOut).not.toHaveBeenCalled();
    expect(authApi.signOut).not.toHaveBeenCalled();
  });

  it('复用本次已拉取的 profile 做封禁检查，不再发第二次资料查询', async () => {
    const authApi = await import('@/utils/auth.js');
    mockSignInWithPasskey.mockResolvedValue({
      data: { session: { user: PASSKEY_USER }, user: PASSKEY_USER },
      error: null,
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: 'user-123',
        username: 'TestUser',
        role: 'user',
        is_banned: false,
        ban_reason: null,
        banned_until: null,
      },
      error: null,
    });
    const single = vi.fn().mockResolvedValue({ data: null, error: null });
    mockSupabase.from.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ maybeSingle, single })),
      })),
    });

    const result = await store.loginWithPasskey();

    expect(result.success).toBe(true);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
    expect(single).not.toHaveBeenCalled();
    expect(authApi.signOut).not.toHaveBeenCalled();
  });

  it('复用 profile 时仍能立即拦截封禁用户', async () => {
    const authApi = await import('@/utils/auth.js');
    mockSignInWithPasskey.mockResolvedValue({
      data: { session: { user: PASSKEY_USER }, user: PASSKEY_USER },
      error: null,
    });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: 'user-123',
        username: 'TestUser',
        role: 'user',
        is_banned: true,
        ban_reason: '刷屏',
        banned_until: null,
      },
      error: null,
    });
    const single = vi.fn().mockResolvedValue({ data: null, error: null });
    mockSupabase.from.mockReturnValue({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ maybeSingle, single })),
      })),
    });

    const result = await store.loginWithPasskey();

    expect(result.success).toBe(false);
    expect(result.code).toBe('USER_BANNED');
    expect(result.message).toContain('刷屏');
    expect(single).not.toHaveBeenCalled();
    expect(authApi.signOut).toHaveBeenCalledTimes(1);
  });

  it('封禁用户：passkey 会话被立即登出并返回 USER_BANNED', async () => {
    const authApi = await import('@/utils/auth.js');
    mockSignInWithPasskey.mockResolvedValue({
      data: { session: { user: PASSKEY_USER }, user: PASSKEY_USER },
      error: null,
    });
    installProfileRouting({ banned: true, banReason: '刷屏', bannedUntil: null });

    const result = await store.loginWithPasskey();

    expect(result.success).toBe(false);
    expect(result.code).toBe('USER_BANNED');
    expect(result.message).toContain('刷屏');
    expect(authApi.signOut).toHaveBeenCalledTimes(1);
    expect(store.isLoggedIn).toBe(false);
  });

  it('浏览器失败（NotAllowedError）→ 首次使用引导文案，不建立会话', async () => {
    mockSignInWithPasskey.mockResolvedValue({
      data: null,
      error: {
        name: 'NotAllowedError',
        message: 'The operation either timed out or was not allowed.',
      },
    });

    const result = await store.loginWithPasskey();

    expect(result.success).toBe(false);
    expect(result.code).toBe('PASSKEY_LOGIN_FAILED');
    expect(result.message).toContain('账户安全');
    expect(store.isLoggedIn).toBe(false);
    expect(mockToPasskeyLoginMessage).toHaveBeenCalled();
  });
});

// ============================================================
// 登录跃迁写活跃时间（update_last_active_at）
// 背景：令牌登录走 verifyOtp({type:'recovery'})，supabase-js 只发
// PASSWORD_RECOVERY、不发 SIGNED_IN → 挂在 SIGNED_IN 上的 updateOnlineStatus
// 对令牌登录不生效，用户登录后最长约 2 分钟（首个心跳 tick 前）不显示在线。
// 修复：updateLocalState 内 isLoggedIn false→true 跃迁时兜底写活跃时间。
// ============================================================

const TOKEN_LOGIN_USER = {
  id: 'user-123',
  email: 'test@example.com',
  user_metadata: { username: 'TestUser' },
};

function installProfileOnlyRouting() {
  mockSupabase.from.mockImplementation(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id: 'user-123',
            username: 'TestUser',
            role: 'user',
            last_active_at: '2026-09-20T10:00:00Z',
          },
          error: null,
        }),
        single: vi.fn().mockResolvedValue({
          data: {
            id: 'user-123',
            username: 'TestUser',
            role: 'user',
            last_active_at: '2026-09-20T10:00:00Z',
          },
          error: null,
        }),
      })),
    })),
  }));
}

describe('auth store: 登录跃迁写活跃时间', () => {
  let store;

  beforeEach(() => {
    // 同步完成 mock 复位与装实现：不留 await 缝隙，避免上一个用例的
    // void 异步尾随插进 reset 与装实现之间踩出「无实现窗口」。
    mockSupabase.from.mockReset();
    mockSupabase.rpc.mockReset();
    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
    store = createStore();
  });

  const countUpdateCalls = () =>
    mockSupabase.rpc.mock.calls.filter((c) => c[0] === 'update_last_active_at').length;

  it('首次登录跃迁（false→true）立即写 last_active_at（令牌登录 PASSWORD_RECOVERY 兜底）', async () => {
    installProfileOnlyRouting();
    expect(mockSupabase.rpc).not.toHaveBeenCalled();

    // 模拟令牌登录的收尾链路：verifyOtp 建会话后页面直接调 updateLocalState
    await store.updateLocalState(TOKEN_LOGIN_USER, { force: true });

    expect(store.isLoggedIn).toBe(true);
    // updateOnlineStatus 是 void 异步调用（不 await），用条件等待而非固定 tick
    await vi.waitFor(
      () => {
        expect(mockSupabase.rpc).toHaveBeenCalledWith('update_last_active_at');
      },
      { timeout: 5000 },
    );
  });

  it('已登录态下常规刷新（TOKEN_REFRESHED/USER_UPDATED 场景）不重复写', async () => {
    installProfileOnlyRouting();

    await store.updateLocalState(TOKEN_LOGIN_USER, { force: true });
    await vi.waitFor(
      () => {
        expect(mockSupabase.rpc).toHaveBeenCalledWith('update_last_active_at');
      },
      { timeout: 5000 },
    );
    // 排空本用例异步尾随后按函数名取基准，避免把上一条用例的写入算进来。
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const updateCallsBefore = countUpdateCalls();

    // 已登录 → updateLocalState 只刷新本地态，跃迁写库不应再次触发
    await store.updateLocalState(TOKEN_LOGIN_USER, { force: true });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(countUpdateCalls()).toBe(updateCallsBefore);
  });

  it('登出后再登录，跃迁写库重新触发', async () => {
    installProfileOnlyRouting();

    await store.updateLocalState(TOKEN_LOGIN_USER, { force: true });
    await vi.waitFor(
      () => {
        expect(mockSupabase.rpc).toHaveBeenCalledWith('update_last_active_at');
      },
      { timeout: 5000 },
    );
    const updateCallsAfterFirstLogin = countUpdateCalls();

    await store.resetState();
    await new Promise((resolve) => setImmediate(resolve));

    await store.updateLocalState(TOKEN_LOGIN_USER, { force: true });
    await vi.waitFor(
      () => {
        return expect(countUpdateCalls()).toBeGreaterThan(updateCallsAfterFirstLogin);
      },
      { timeout: 5000 },
    );
  });
});
