import { defineStore } from 'pinia';
import { computed, ref, reactive } from 'vue';
import { logger } from '@/utils/logger.js';
import { validateCurrentPassword } from '@/utils/auth-validation.js';
import { notify } from '@/utils/notify.js';
import type { UserInfo, LoginResult, AsyncOpResult } from '@/types';
import type * as AuthModule from '@/utils/auth.js';

const CREATOR_PLATFORM_KEYS = ['bilibili', 'xiaohongshu', 'douyin'];
const CREATOR_VISIBILITY_VALUES = new Set(['public', 'private']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_REFRESH_THRESHOLD_MS = 5 * 60 * 1000;
const SESSION_HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000;
// 离开可见（切走/最小化/关闭前）时立即补写 last_active_at 的去抖窗口，
// 防 hide/show 快速乒乓；RPC 恒写 now、幂等，重复写无害（在线时间准确性专项 2026-09-29）
const ACTIVE_WRITE_DEBOUNCE_MS = 30 * 1000;
// 「上次在线」锚点的**重取**阈值（2026-10-05）：
// 锚点原先是「每个实例只取一次」，而长生命周期实例（PWA / 从不刷新的标签页）实测能挂两周以上，
const AUTH_SESSION_MISSING_ERROR_CODE = 'AUTH_SESSION_MISSING';

interface CreatorPlatformIds {
  [key: string]: string;
}

type CreatorPlatformVisibility = Record<string, string>;

const normalizeCreatorPlatformIds = (raw: unknown): CreatorPlatformIds => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const normalized: CreatorPlatformIds = {};
  for (const key of CREATOR_PLATFORM_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    normalized[key] = trimmed.slice(0, 64);
  }
  return normalized;
};

const normalizeCreatorPlatformVisibility = (
  raw: unknown,
  availableKeys: string[] = CREATOR_PLATFORM_KEYS,
): CreatorPlatformVisibility => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const normalized: CreatorPlatformVisibility = {};
  const keySet = new Set(availableKeys);
  for (const key of CREATOR_PLATFORM_KEYS) {
    if (!keySet.has(key)) continue;
    const value = String((raw as Record<string, unknown>)[key] || '')
      .trim()
      .toLowerCase();
    normalized[key] = CREATOR_VISIBILITY_VALUES.has(value) ? value : 'public';
  }
  return normalized;
};

const normalizeCreatorPlatformOrder = (
  raw: unknown,
  availableKeys: string[] = CREATOR_PLATFORM_KEYS,
): string[] => {
  const base = Array.isArray(raw) ? (raw as string[]) : [];
  const keySet = new Set(availableKeys);
  const seen = new Set<string>();
  const order: string[] = [];

  for (const key of base) {
    const safeKey = String(key || '').trim();
    if (!CREATOR_PLATFORM_KEYS.includes(safeKey)) continue;
    if (!keySet.has(safeKey) || seen.has(safeKey)) continue;
    seen.add(safeKey);
    order.push(safeKey);
  }

  for (const key of CREATOR_PLATFORM_KEYS) {
    if (!keySet.has(key) || seen.has(key)) continue;
    seen.add(key);
    order.push(key);
  }
  return order;
};

const normalizeShowcasePostIds = (raw: unknown): string[] => {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of list) {
    const id = String(item || '').trim();
    if (!id || seen.has(id) || !UUID_REGEX.test(id)) continue;
    seen.add(id);
    normalized.push(id);
    if (normalized.length >= 3) break;
  }
  return normalized;
};

let authApiPromise: Promise<typeof AuthModule> | null = null;
const loadAuthApi = async (): Promise<typeof AuthModule> => {
  if (!authApiPromise) {
    authApiPromise = import('@/utils/auth.js');
  }
  return authApiPromise;
};

let resetStoresPromise: Promise<any[]> | null = null;
const loadResetStores = async () => {
  if (!resetStoresPromise) {
    resetStoresPromise = Promise.all([
      import('@/stores/notifications'),
      import('@/stores/bag'),
      import('@/stores/products'),
      import('@/stores/homeHeroes'),
      /* 2026-12-10：user-space-stats 也是常驻 pinia 的账号态（统计 / Cloud+ 用量 / 公开笔记），
         漏掉它会让上一个账号的数字与笔记活到下一个账号的页面上（软登出不 reload）。 */
      import('@/stores/user-space-stats.js'),
    ]);
  }
  return resetStoresPromise;
};

interface ProfileCacheMeta {
  userId: string;
  fetchedAt: number;
}

interface AuthError {
  code?: string;
  name?: string;
  message?: string;
}

interface SessionLike {
  expires_at?: number;
  user?: unknown;
}

export const useAuthStore = defineStore(
  'auth',
  () => {
    const isLoggedIn = ref(false);
    const sessionExpired = ref(false);
    const sessionExpiryVersion = ref(0);
    const isInitialized = ref(false);
    const showLoginModal = ref(false);
    const isRefreshingToken = ref(false);
    const lastTokenRefresh = ref<number | null>(null);
    const userInfo = reactive<UserInfo>({
      id: '',
      username: '',
      email: '',
      role: 'user',
      points: 0,
      joinDate: '',
      tags: [],
      birthMonth: '',
      birthDay: '',
      birthdayUpdatedAt: '',
      avatarUrl: '',
      profileBackgroundUrl: '',
      profileBackgroundPublicId: '',
      pointsCardSkin: 'blank',
      pointsCardImageUrl: '',
      pointsCardImagePublicId: '',
      bio: '',
      experience: 0,
      isBohCreator: false,
      creatorPlatformIds: {},
      creatorPlatformVisibility: {},
      creatorPlatformOrder: [],
      showcasePostIds: [],
      lastActiveAt: null,
      hideOnlineStatus: false,
      hideFollowData: false,
      // 封禁/禁言状态
      isBanned: false,
      isMuted: false,
      banReason: null,
      muteReason: null,
      bannedUntil: null,
      mutedUntil: null,
    });
    // 在写 last_active_at 之前快照「上一段连续在线的结束时刻」，供论坛「上次看到这里」分隔线使用。
    // 不持久化（persist paths 只含 isLoggedIn/userInfo）。
    // ⚠️ 不能只在实例首次加载时取一次（2026-10-05 修）：长生命周期实例（PWA / 从不刷新的标签页）
    // 能挂两周以上，只取一次会让锚点永远停在实例启动那一刻的旧值。跨过「一次访问」边界要重取，

    const isAdmin = computed(() => {
      if (!isInitialized.value) return false;
      return String(userInfo.role || '').trim() === 'admin';
    });
    const AUTH_TIMEOUT_MS = 10000;
    // 180s > 心跳 120s：TTL 才能真正挡掉一次重复的 30 列 profile 重拉（60s 时永不可能命中，
    // 每次心跳都白拉一遍 —— 加载评测报告 P1-6，2026-09-29 落地）。
    // 代价：封禁标记随 profile 刷新的检测窗口从 ≤2min 放宽到 ≤4min。
    // 注意：update_last_active_at 的在线写库不经此 TTL（独立 RPC，心跳/可见性都会触发），
    // 在线时间精度不受本常量影响。
    const PROFILE_REFRESH_TTL_MS = 180000;

    const PROFILE_SELECT_COLUMNS = `
  id,
  username,
  role,
  points,
  join_date,
  birth_month,
  birth_day,
  birthday_updated_at,
  avatar_url,
  profile_background_url,
  profile_background_public_id,
  points_card_skin,
  points_card_image_url,
  points_card_image_public_id,
  tags,
  bio,
  experience,
  is_boh_creator,
  creator_platform_ids,
  creator_platform_visibility,
  creator_platform_order,
  showcase_post_ids,
  last_active_at,
  hide_online_status,
  hide_follow_data,
  is_banned,
  is_muted,
  ban_reason,
  mute_reason,
  banned_until,
  muted_until
`;
    let authStateSubscription: any = null;
    let sessionHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let authSyncInFlight: Promise<any> | null = null;
    let initInFlight: Promise<any> | null = null;
    let browserLifecycleBound = false;
    let browserLifecycleHandlers: Record<string, any> | null = null;
    let lastActiveWriteAt = 0;
    const profileCacheMeta = reactive<ProfileCacheMeta>({
      userId: '',
      fetchedAt: 0,
    });

    const withTimeout = <T>(
      promise: PromiseLike<T>,
      timeoutMs = AUTH_TIMEOUT_MS,
      message = '请求超时',
    ): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
        Promise.resolve(promise)
          .then((result) => {
            clearTimeout(timer);
            resolve(result);
          })
          .catch((error) => {
            clearTimeout(timer);
            reject(error);
          });
      });

    const clearSessionHeartbeat = (): void => {
      if (sessionHeartbeatTimer !== null) {
        clearInterval(sessionHeartbeatTimer);
        sessionHeartbeatTimer = null;
      }
    };

    const shouldRefreshSoon = (session: SessionLike | null | undefined): boolean => {
      const expiresAtSeconds = Number(session?.expires_at || 0);
      if (!Number.isFinite(expiresAtSeconds) || expiresAtSeconds <= 0) return false;
      const remainingMs = expiresAtSeconds * 1000 - Date.now();
      return remainingMs > 0 && remainingMs <= SESSION_REFRESH_THRESHOLD_MS;
    };

    const isAuthSessionMissingError = (error: AuthError | null | undefined): boolean => {
      const code = String(error?.code || '')
        .trim()
        .toUpperCase();
      const name = String(error?.name || '').trim();
      const message = String(error?.message || '').toLowerCase();
      return (
        code === AUTH_SESSION_MISSING_ERROR_CODE ||
        name === 'AuthSessionMissingError' ||
        message.includes('auth session missing')
      );
    };

    const resolveSessionUser = async (reason = 'manual') => {
      const { supabase } = await loadAuthApi();
      const { data: sessionData, error: sessionError } = await withTimeout(
        supabase.auth.getSession(),
        AUTH_TIMEOUT_MS,
        '获取登录状态超时',
      );
      if (sessionError) {
        throw sessionError;
      }

      let session = sessionData?.session || null;

      if (!session && isLoggedIn.value) {
        const { data: refreshedData, error: refreshedError } = await withTimeout(
          supabase.auth.refreshSession(),
          AUTH_TIMEOUT_MS,
          '恢复登录状态超时',
        );
        if (!refreshedError) {
          session = refreshedData?.session || null;
        } else {
          logger.warn('auth-store', `会话恢复失败(${reason})`, refreshedError);
          if (isAuthSessionMissingError(refreshedError)) {
            throw refreshedError;
          }
        }
      } else if (session && shouldRefreshSoon(session)) {
        const { data: refreshedData, error: refreshedError } = await withTimeout(
          supabase.auth.refreshSession(),
          AUTH_TIMEOUT_MS,
          '刷新登录状态超时',
        );
        if (!refreshedError) {
          session = refreshedData?.session || session;
        } else {
          logger.warn('auth-store', `会话续期失败(${reason})`, refreshedError);
        }
      }

      if (session?.user) {
        return session.user;
      }

      const { data: authData, error: userError } = await withTimeout(
        supabase.auth.getUser(),
        AUTH_TIMEOUT_MS,
        '获取当前用户超时',
      );
      if (userError) {
        throw userError;
      }
      return authData?.user || null;
    };

    const ensureBrowserLifecycleSync = (): void => {
      if (browserLifecycleBound || typeof window === 'undefined') return;
      browserLifecycleBound = true;

      const handleVisibilityChange = () => {
        if (!isLoggedIn.value) return;
        if (document.visibilityState === 'visible') {
          void syncAuthState({ reason: 'visibility', force: false });
          void updateOnlineStatus();
          return;
        }
        // 离开可见（切走 / 最小化 / 关闭前）：立即把 last_active_at 顶到 now，
        // 收掉 120s 心跳的尾巴 ——「上次在线」精确到离开瞬间（在线时间准确性专项 2026-09-29）。
        // 关闭标签前 visibilitychange 必先于 pagehide 触发，此刻文档仍存活、请求链路完整，
        // 不需要 unload 专用的 keepalive 手法。30s 去抖防 hide/show 快速乒乓。
        if (Date.now() - lastActiveWriteAt > ACTIVE_WRITE_DEBOUNCE_MS) {
          void updateOnlineStatus();
        }
      };

      const handleOnline = () => {
        if (!isLoggedIn.value) return;
        void syncAuthState({ reason: 'online', force: false });
        void updateOnlineStatus();
      };

      window.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('online', handleOnline);

      browserLifecycleHandlers = { handleVisibilityChange, handleOnline };
    };

    const clearBrowserLifecycleSync = (): void => {
      if (!browserLifecycleHandlers) return;
      window.removeEventListener(
        'visibilitychange',
        browserLifecycleHandlers.handleVisibilityChange,
      );
      window.removeEventListener('online', browserLifecycleHandlers.handleOnline);
      browserLifecycleHandlers = null;
      browserLifecycleBound = false;
    };

    const ensureSessionHeartbeat = (): void => {
      if (sessionHeartbeatTimer !== null) return;
      if (typeof window === 'undefined') return;

      sessionHeartbeatTimer = setInterval(async () => {
        if (!isLoggedIn.value) return;
        // 页面隐藏时挂起（2026-11-16）：后台标签每 2 分钟一次 getSession + profiles
        // （30 列）+ 每日签到状态 RPC，纯浪费流量和电量，浏览器的后台节流也让它
        // 变成「随机延迟的请求」。切回可见时 handleVisibilityChange 已经会立刻补跑
        // 一次 syncAuthState + updateOnlineStatus（见 ensureBrowserLifecycleSync），
        // 且「离开时把 last_active_at 顶到 now」是另一条独立逻辑，不受这里影响。
        if (document.visibilityState === 'hidden') return;
        void syncAuthState({ reason: 'heartbeat', force: false });
        void updateOnlineStatus();
      }, SESSION_HEARTBEAT_INTERVAL_MS);
    };

    const syncAuthState = async ({ reason = 'manual', force = false } = {}) => {
      if (authSyncInFlight) {
        return authSyncInFlight;
      }

      authSyncInFlight = (async () => {
        try {
          const user = await resolveSessionUser(reason);
          await updateLocalState(user, { force });

          // 中途封禁检测：心跳/可见性/网络恢复等场景下，若发现当前用户已被封禁，
          // 立即强制登出并提示。login() 流程不走 syncAuthState，有自己的封禁检查，不会冲突。
          if (user && userInfo.isBanned) {
            const isPermanentBan = !userInfo.bannedUntil;
            const isTempBanActive =
              userInfo.bannedUntil && new Date(userInfo.bannedUntil) > new Date();
            if (isPermanentBan || isTempBanActive) {
              let banMessage = '您的账号已被封禁，已自动退出登录。';
              if (userInfo.banReason) {
                banMessage += ` 原因：${userInfo.banReason}`;
              }
              if (userInfo.bannedUntil) {
                try {
                  const expiryDate = new Date(userInfo.bannedUntil).toLocaleDateString('zh-CN');
                  banMessage += ` 解封时间：${expiryDate}`;
                } catch {
                  // 日期解析失败时忽略
                }
              } else {
                banMessage += '（永久封禁）';
              }
              logger.warn('auth-store', `检测到封禁状态，强制登出(${reason})`, {
                userId: userInfo.id,
                banReason: userInfo.banReason,
                bannedUntil: userInfo.bannedUntil,
              });
              notify(banMessage, 'error');
              const { signOut } = await loadAuthApi();
              await signOut();
              await resetState();
              return;
            }
          }

          if (user) {
            ensureSessionHeartbeat();
          } else {
            clearSessionHeartbeat();
          }
        } catch (error) {
          // 未登录态下会话不存在是预期，不打印警告避免噪音
          // 仅在已登录态或会话明确失效时才 warn
          const isLoggedInBefore = isLoggedIn.value;
          if (!isLoggedInBefore && reason === 'init') {
            // init 时未登录是正常状态，静默处理
            if (isAuthSessionMissingError(error as AuthError)) {
              isInitialized.value = true;
              return;
            }
            // 其他错误在未登录 init 时也不应噪音化
            logger.debug('auth-store', `init 未登录态同步跳过(${reason})`, error);
            isInitialized.value = true;
            return;
          }
          logger.warn('auth-store', `同步登录状态失败(${reason})`, error);
          if (isAuthSessionMissingError(error as AuthError)) {
            // 会话明确失效时，立即清理持久化登录态，避免使用过期 userInfo 继续请求受保护资源。
            await expireSession();
            isInitialized.value = true;
            return;
          }
          // 保护已登录用户：网络抖动时不立即清空本地登录态，稍后自动重试。
          if (!isLoggedIn.value) {
            await updateLocalState(null);
          } else {
            isInitialized.value = true;
          }
        } finally {
          authSyncInFlight = null;
        }
      })();

      return authSyncInFlight;
    };

    const resolveFallbackUsername = (
      fallbackUser: Record<string, unknown> | null = null,
    ): string => {
      const safeUser = fallbackUser || {};
      const fromMeta = String(
        (safeUser.user_metadata as Record<string, unknown> | undefined)?.username || '',
      ).trim();
      if (fromMeta) return fromMeta;

      const email = String(safeUser.email || '').trim();
      if (email.includes('@')) {
        return email.split('@')[0];
      }
      return userInfo.username || '';
    };

    const applyProfileToUserInfo = (
      data: Record<string, unknown> = {},
      fallbackUser: Record<string, unknown> | null = null,
    ): void => {
      const fallbackUsername = resolveFallbackUsername(fallbackUser);
      userInfo.points = (data.points as number) || 0;
      userInfo.role = (data.role as string) || 'user';
      userInfo.username = (data.username as string) || fallbackUsername;
      userInfo.joinDate = (data.join_date as string) || '';
      userInfo.birthMonth = (data.birth_month as string) || '';
      userInfo.birthDay = (data.birth_day as string) || '';
      userInfo.birthdayUpdatedAt = (data.birthday_updated_at as string) || '';
      userInfo.avatarUrl = (data.avatar_url as string) || '';
      userInfo.profileBackgroundUrl = (data.profile_background_url as string) || '';
      userInfo.profileBackgroundPublicId = (data.profile_background_public_id as string) || '';
      userInfo.pointsCardSkin = (data.points_card_skin as string) || 'blank';
      userInfo.pointsCardImageUrl = (data.points_card_image_url as string) || '';
      userInfo.pointsCardImagePublicId = (data.points_card_image_public_id as string) || '';
      userInfo.tags = (data.tags as string[]) || [];
      userInfo.bio = (data.bio as string) || '';
      userInfo.experience = (data.experience as number) || 0;
      const normalizedCreatorIds = normalizeCreatorPlatformIds(data.creator_platform_ids);
      userInfo.isBohCreator = Boolean(data.is_boh_creator);
      userInfo.creatorPlatformIds = normalizedCreatorIds;
      userInfo.creatorPlatformVisibility = normalizeCreatorPlatformVisibility(
        data.creator_platform_visibility,
        Object.keys(normalizedCreatorIds),
      );
      userInfo.creatorPlatformOrder = normalizeCreatorPlatformOrder(
        data.creator_platform_order,
        Object.keys(normalizedCreatorIds),
      );
      userInfo.showcasePostIds = normalizeShowcasePostIds(data.showcase_post_ids);
      userInfo.lastActiveAt = (data.last_active_at as string) || null;
      userInfo.hideOnlineStatus = Boolean(data.hide_online_status);
      userInfo.hideFollowData = Boolean(data.hide_follow_data);
      // 封禁/禁言状态
      userInfo.isBanned = Boolean(data.is_banned);
      userInfo.isMuted = Boolean(data.is_muted);
      userInfo.banReason = (data.ban_reason as string) || null;
      userInfo.muteReason = (data.mute_reason as string) || null;
      userInfo.bannedUntil = (data.banned_until as string) || null;
      userInfo.mutedUntil = (data.muted_until as string) || null;
    };

    const refreshCurrentUserProfile = async ({ force = true } = {}) => {
      const { supabase } = await loadAuthApi();
      const {
        data: { session },
        error: sessionError,
      } = await withTimeout(supabase.auth.getSession(), AUTH_TIMEOUT_MS, '确认登录状态超时');
      if (sessionError) throw sessionError;

      const sessionUser = session?.user || null;
      if (!sessionUser) {
        if (isLoggedIn.value || userInfo.id) await expireSession();
        else await updateLocalState(null);
        return null;
      }

      await updateLocalState(sessionUser, { force });
      return sessionUser;
    };

    const ensureAdminAccess = async (): Promise<boolean> => {
      if (isAdmin.value) return true;

      try {
        await refreshCurrentUserProfile({ force: true });
        return isAdmin.value;
      } catch (error) {
        logger.warn('auth-store', '确认管理员权限失败', error);
        return false;
      }
    };

    const resetUserInfo = (): void => {
      Object.assign(userInfo, {
        id: '',
        username: '',
        email: '',
        role: 'user',
        points: 0,
        joinDate: '',
        tags: [],
        birthMonth: '',
        birthDay: '',
        avatarUrl: '',
        profileBackgroundUrl: '',
        profileBackgroundPublicId: '',
        pointsCardSkin: 'blank',
        pointsCardImageUrl: '',
        pointsCardImagePublicId: '',
        bio: '',
        experience: 0,
        isBohCreator: false,
        creatorPlatformIds: {},
        creatorPlatformVisibility: {},
        creatorPlatformOrder: [],
        showcasePostIds: [],
        lastActiveAt: null,
        hideOnlineStatus: false,
        hideFollowData: false,
        // 封禁/禁言字段一并复位：此前漏清会随 persist 写入 localStorage，
        // 登出后同设备下一位用户会读到脏封禁状态
        isBanned: false,
        isMuted: false,
        banReason: null,
        muteReason: null,
        bannedUntil: null,
        mutedUntil: null,
      });
    };

    const updateLocalState = async (
      user: unknown,
      options: { force?: boolean; skipProfileFetch?: boolean; loginIntent?: boolean } = {},
    ) => {
      const { force = false, skipProfileFetch = false, loginIntent = false } = options || {};
      let resolvedProfile: Record<string, unknown> | null = null;
      try {
        const { supabase } = await loadAuthApi();
        if (typeof user === 'undefined') {
          const {
            data: { session },
          } = await withTimeout(supabase.auth.getSession(), AUTH_TIMEOUT_MS, '获取登录状态超时');
          user = session?.user || null;
        }

        const u = user as Record<string, unknown> | null;
        if (u) {
          sessionExpired.value = false;
          // 登录跃迁检测（false→true = 新登录，而非已登录态的常规刷新）：
          // 令牌登录走 verifyOtp({type:'recovery'})，supabase-js 只发 PASSWORD_RECOVERY、
          // 不发 SIGNED_IN → 挂在 SIGNED_IN 上的 updateOnlineStatus 不会触发，用户登录后
          // 最长约 2 分钟（首个心跳 tick 前）不显示在线。在此统一兜底：所有登录入口
          // 跃迁即写活跃时间。update_last_active_at 恒写 now，与 SIGNED_IN 路径重复调用幂等。
          const wasLoggedIn = isLoggedIn.value;
          isLoggedIn.value = true;
          userInfo.id = String(u.id || '');
          userInfo.email = String(u.email || '');
          ensureSessionHeartbeat();
          /* 2026-10-17（全面审查 P2-9）：**所有**「会话被采纳」的路径都要重绑浏览器生命周期监听。
             报障：同标签页「登出 → 再登录」后，visibilitychange / online 监听永久丢失
             —— `resetState()` 会 removeEventListener 并复位 `browserLifecycleBound`，而此前只有
             `initLoginState`（启动时跑一次）会绑定，login / loginWithPasskey 都不重绑。
             后果静默：切走页面不再立即补写 last_active_at（只剩 2min 心跳）、断网恢复不同步。
             放在这里而不是两个 login 里各写一遍：令牌登录（verifyOtp/recovery）、OAuth 回跳、
             初始化恢复会话都会经过 updateLocalState ⇒ 一处覆盖全部入口；函数自带
             `browserLifecycleBound` 幂等守卫，重复调用无副作用。 */
          ensureBrowserLifecycleSync();

          // 注销冷静期：只有**真实登录**（密码 / 通行密钥 / 令牌或重置链接）才撤销未到期申请。
          // 心跳 / 可见性 / TOKEN_REFRESHED / 初始化恢复会话也会走这里 —— 别的设备上
          // 仍握有有效 access token 的会话绝不能把注销申请悄悄取消（2026-12-16 修正）。
          if (loginIntent) void maybeCancelPendingAccountDeletion(String(u.id || ''));

          if (!userInfo.username) {
            const meta = u.user_metadata as Record<string, unknown> | undefined;
            userInfo.username = (meta?.username as string) || String(u.email || '').split('@')[0];
          }

          lastTokenRefresh.value = Date.now();

          if (skipProfileFetch) {
            // 快速路径：登录后先建立本地会话态，详细资料后台再拉取。
            profileCacheMeta.userId = String(u.id || '');
            profileCacheMeta.fetchedAt = 0;
            if (!wasLoggedIn) void updateOnlineStatus();
            return null;
          }

          try {
            const now = Date.now();
            const shouldSkipProfileFetch =
              !force &&
              profileCacheMeta.userId === String(u.id || '') &&
              profileCacheMeta.fetchedAt > 0 &&
              now - profileCacheMeta.fetchedAt < PROFILE_REFRESH_TTL_MS;

            if (shouldSkipProfileFetch) {
              return null;
            }

            const { data: fetchedProfile, error: fetchProfileError } = await withTimeout(
              supabase.from('profiles').select(PROFILE_SELECT_COLUMNS).eq('id', u.id).maybeSingle(),
              AUTH_TIMEOUT_MS,
              '加载用户资料超时',
            );

            if (fetchProfileError) {
              throw fetchProfileError;
            }

            let profileData = fetchedProfile as Record<string, unknown> | null;

            // 注册后资料未落库时，在首次登录阶段进行一次自愈补建。
            if (!profileData) {
              const fallbackUsername = resolveFallbackUsername(u);
              // 安全加固（2026090803）：email 只存 auth.users，profiles 已 drop 该列
              const bootstrapProfile = {
                id: u.id,
                username: fallbackUsername || String(u.id).slice(0, 8),
                join_date: new Date().toISOString().split('T')[0],
              };

              const { error: bootstrapError } = await withTimeout(
                supabase.from('profiles').insert([bootstrapProfile]),
                AUTH_TIMEOUT_MS,
                '初始化用户资料超时',
              );

              if (bootstrapError && bootstrapError.code !== '23505') {
                throw bootstrapError;
              }

              const { data: refetchedProfile, error: refetchError } = await withTimeout(
                supabase
                  .from('profiles')
                  .select(PROFILE_SELECT_COLUMNS)
                  .eq('id', u.id)
                  .maybeSingle(),
                AUTH_TIMEOUT_MS,
                '刷新用户资料超时',
              );

              if (refetchError) {
                throw refetchError;
              }

              profileData = refetchedProfile as Record<string, unknown> | null;
            }

            if (profileData) {
              resolvedProfile = profileData;
              applyProfileToUserInfo(profileData, u);
              profileCacheMeta.userId = String(u.id || '');
              profileCacheMeta.fetchedAt = Date.now();
            }
          } catch (err) {
            logger.warn('auth-store', '无法获取用户详细配置', err);
          }

          // 登录跃迁兜底：放在 profile 拉取之后，保证 updateOnlineStatus 的离线锚点
          // 能读到 DB 旧 last_active_at（与 SIGNED_IN 事件路径的触发时序一致）。
          if (!wasLoggedIn) void updateOnlineStatus();
          return resolvedProfile;
        } else {
          isLoggedIn.value = false;
          clearSessionHeartbeat();
          resetUserInfo();
          profileCacheMeta.userId = '';
          profileCacheMeta.fetchedAt = 0;
        }
        return null;
      } catch (error) {
        logger.error('auth-store', '更新本地状态失败', error);
        return null;
      } finally {
        isInitialized.value = true;
      }
    };

    /**
     * 登录后的封禁检查（login / loginWithPasskey 共用）：
     * 永久封禁或临时封禁未过期 → 立即登出并返回封禁文案；检查失败不阻止登录。
     */
    const checkBanAfterSignIn = async (
      fetchedProfile?: Record<string, unknown> | null,
    ): Promise<{ banned: boolean; message: string }> => {
      const userId = userInfo.id;
      if (!userId) return { banned: false, message: '' };
      try {
        let profile = fetchedProfile;
        if (!profile) {
          const { supabase } = await loadAuthApi();
          const { data, error } = await supabase
            .from('profiles')
            .select('is_banned, ban_reason, banned_until')
            .eq('id', userId)
            .single();
          if (error) return { banned: false, message: '' };
          profile = data;
        }

        if (!profile || profile.is_banned !== true) {
          return { banned: false, message: '' };
        }

        const bannedUntil = profile.banned_until ? String(profile.banned_until) : null;
        const banReason = profile.ban_reason ? String(profile.ban_reason) : '';
        const isPermanentBan = !bannedUntil;
        const isTempBanActive = bannedUntil && new Date(bannedUntil) > new Date();

        if (!isPermanentBan && !isTempBanActive) {
          // 临时封禁已过期，允许登录（后续会由cleanup函数清理数据库状态）
          return { banned: false, message: '' };
        }

        // 用户确实被封禁（永久或临时封禁未过期），立即退出
        const { signOut } = await loadAuthApi();
        await signOut();
        await resetState();

        let banMessage = '您的账号已被封禁，无法登录。';
        if (banReason) {
          banMessage += ` 原因：${banReason}`;
        }
        if (bannedUntil) {
          const expiryDate = new Date(bannedUntil);
          banMessage += ` 解封时间：${expiryDate.toLocaleDateString('zh-CN')}`;
        } else {
          banMessage += '（永久封禁）';
        }

        return { banned: true, message: banMessage };
      } catch (banCheckError) {
        logger.warn('auth-store', '检查封禁状态失败', banCheckError);
        // 封禁检查失败不阻止登录，继续流程
        return { banned: false, message: '' };
      }
    };

    const login = async (
      loginId: string,
      password: string,
      rememberMe = false,
      // 风控上下文：服务端只在判定需要时才校验 altchaPayload，
      // 恒传不会造成额外拦截（见 supabase/functions/auth-login/index.ts 闸门②）
      security: { altchaPayload?: string; deviceIdHash?: string } = {},
    ): Promise<LoginResult> => {
      const { signIn: loginWithEdgeGateway } = await loadAuthApi();
      const normalizedLoginId = String(loginId || '').trim();
      if (!normalizedLoginId) {
        return { success: false, message: '登录失败：请输入方块 ID 或邮箱地址。' };
      }

      const { data, error } = await loginWithEdgeGateway(normalizedLoginId, password, security);

      if (error) {
        return {
          success: false,
          message: error.message || '登录失败，请重试',
          code: error.code || 'LOGIN_FAILED',
          requireCaptcha: Boolean((data as Record<string, unknown>)?.requireCaptcha),
        };
      }

      if (rememberMe) {
        localStorage.setItem('boh_remember_email', normalizedLoginId);
      } else {
        localStorage.removeItem('boh_remember_email');
      }

      const authUser = data?.user || data?.session?.user || null;
      const profile = await updateLocalState(authUser, { force: true, loginIntent: true });

      const ban = await checkBanAfterSignIn(profile);
      if (ban.banned) {
        return { success: false, message: ban.message, code: 'USER_BANNED' };
      }

      return { success: true, message: '登录成功' };
    };

    /**
     * 通行密钥（指纹/面容）登录：supabase-js 托管完整 WebAuthn 仪式，成功即得 session。
     * 会话采纳、本地状态与封禁检查与密码登录（login）完全一致 —— 封禁用户拿到
     * passkey 会话也会在这里被立即登出（服务端 RLS 写保护是第二道兜底）。
     */
    const loginWithPasskey = async (): Promise<LoginResult> => {
      const { signInWithPasskey, toPasskeyLoginMessage } = await loadAuthApi();
      const { data, error } = await signInWithPasskey();

      if (error) {
        return {
          success: false,
          message: toPasskeyLoginMessage(error),
          code: 'PASSKEY_LOGIN_FAILED',
        };
      }

      const authUser = data?.user || data?.session?.user || null;
      const profile = await updateLocalState(authUser, { force: true, loginIntent: true });

      const ban = await checkBanAfterSignIn(profile);
      if (ban.banned) {
        return { success: false, message: ban.message, code: 'USER_BANNED' };
      }

      return { success: true, message: '登录成功' };
    };

    // 第三方 OAuth 登录已整体移除（2026-11-16）：理由与将来启用前置条件写在
    // `utils/api/auth-api.js` 的 signInWithOAuth 原位置注释里。别在这里恢复包装层。

    const resetPassword = async (email: string): Promise<AsyncOpResult> => {
      const { resetPassword: supabaseResetPassword } = await loadAuthApi();
      // retryAfterSeconds 必须透传：登录页据此做「N 秒后可重试」倒计时，
      // 否则用户只会对着同一句 429 提示反复点。
      const { error, retryAfterSeconds } = await supabaseResetPassword(email);
      if (error) {
        return {
          success: false,
          message: error.message,
          code: error.code,
          retryAfterSeconds,
        };
      }
      return { success: true, message: '重置链接已发送到您的邮箱' };
    };

    const verifyPasswordRecovery = async (tokenHash: string): Promise<AsyncOpResult> => {
      const { verifyPasswordRecovery: supabaseVerifyPasswordRecovery, supabase } =
        await loadAuthApi();
      const { error } = await supabaseVerifyPasswordRecovery(tokenHash);
      if (error) return { success: false, message: error.message };
      // 令牌 / 重置链接验证成功即真实登录（verifyOtp 已建立会话）：
      // 冷静期内应在此撤销注销申请。不能等页面 updateLocalState ——
      // 令牌登录面板跳 /reset-password 后走的是「已有会话」分支，不带 loginIntent。
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const verifiedUserId = String(session?.user?.id || '');
        if (verifiedUserId) void maybeCancelPendingAccountDeletion(verifiedUserId);
      } catch (sessionReadError) {
        logger.warn('auth-store', '读取恢复登录会话失败', sessionReadError);
      }
      return { success: true, message: '' };
    };

    const updatePassword = async (
      newPassword: string,
      currentPassword = '',
    ): Promise<AsyncOpResult> => {
      const { updatePassword: supabaseUpdatePassword } = await loadAuthApi();
      const { error } = await supabaseUpdatePassword(newPassword, currentPassword);
      // code 必须透传：`/reset-password` 要据 SAME_PASSWORD 给出
      // 「你其实记得密码，直接用这个登录」的专门引导，而不是干巴巴一句报错。
      if (error) return { success: false, message: error.message, code: error.code };
      return { success: true, message: '密码更新成功' };
    };

    const deleteAccount = async (password: string): Promise<AsyncOpResult> => {
      const safePassword = String(password || '');
      // 便宜的前置拦截，避免拿明显不合法的输入去打网络；口径取自共用校验（原先硬编码 6）。
      // ⚠️ 这里刻意用「当前密码」的下限，而不是新密码下限 —— 历史 6~7 位密码的老用户
      //    必须还能注销账号，强度策略不能变成锁死策略。
      const currentPasswordMessage = validateCurrentPassword(safePassword);
      if (currentPasswordMessage) {
        return { success: false, message: currentPasswordMessage };
      }

      try {
        const { deleteMyAccount: supabaseDeleteMyAccount } = await loadAuthApi();
        const { ok, error, data } = await supabaseDeleteMyAccount(safePassword);

        if (!ok) {
          return {
            success: false,
            message: error?.message || data?.message || '注销失败，请稍后重试',
            code: error?.code || data?.code || 'ACCOUNT_DELETE_FAILED',
          };
        }

        await resetState();
        return { success: true, message: data?.message || '账号已注销' };
      } catch (error) {
        logger.error('auth-store', '注销账号失败', error);
        return { success: false, message: (error as Error)?.message || '注销失败，请稍后重试' };
      }
    };

    /**
     * 申请注销账号（14 天冷静期）。
     *
     * 与 deleteAccount 的区别：不立即删除，只登记申请并退出登录；
     * 冷静期内再次登录会由 maybeCancelPendingAccountDeletion 自动撤销。
     */
    const requestAccountDeletion = async (
      password: string,
      reason = '',
    ): Promise<AsyncOpResult & { scheduledAt?: string }> => {
      const safePassword = String(password || '');
      const currentPasswordMessage = validateCurrentPassword(safePassword);
      if (currentPasswordMessage) {
        return { success: false, message: currentPasswordMessage };
      }

      try {
        const { requestMyAccountDeletion } = await loadAuthApi();
        const { ok, error, data } = await requestMyAccountDeletion(safePassword, reason);

        if (!ok) {
          return {
            success: false,
            message: error?.message || data?.message || '提交注销申请失败，请稍后重试',
            code: error?.code || data?.code || 'ACCOUNT_DELETION_REQUEST_FAILED',
          };
        }

        await resetState();
        resetPendingDeletionCheck();
        return {
          success: true,
          message: data?.message || '注销申请已提交',
          scheduledAt: String(data?.scheduled_at || ''),
        };
      } catch (error) {
        logger.error('auth-store', '提交注销申请失败', error);
        return {
          success: false,
          message: (error as Error)?.message || '提交注销申请失败，请稍后重试',
        };
      }
    };

    /**
     * 冷静期内真实登录 → 自动取消注销申请。
     *
     * 调用点只限真实登录路径：密码登录 / 通行密钥登录传 `loginIntent: true`，
     * 令牌与重置链接登录在 verifyPasswordRecovery 成功时触发；`/reset-password`
     * 走恢复链接时也传 `loginIntent: true`。心跳、可见性、TOKEN_REFRESHED、
     * 启动恢复会话等常规会话刷新**不得**调用 —— 否则另一台还握着有效 access token
     * 的设备会把注销申请悄悄取消（2026-12-16 修正）。
     * 按用户 + 10 分钟节流，且节流状态在登出 / 提交注销申请时清零，
     * 服务端失败时不占用节流窗（下次真实登录可立即重试）。
     * ⚠️ 失败只 warn 不打断登录：取消是「补救」而不是登录的前置条件。
     */
    const pendingDeletionCheck = { userId: '', checkedAt: 0 };
    const PENDING_DELETION_CHECK_TTL_MS = 10 * 60 * 1000;
    const resetPendingDeletionCheck = (): void => {
      pendingDeletionCheck.userId = '';
      pendingDeletionCheck.checkedAt = 0;
    };
    const maybeCancelPendingAccountDeletion = async (userId: string): Promise<void> => {
      if (!userId) return;
      const now = Date.now();
      if (
        pendingDeletionCheck.userId === userId &&
        now - pendingDeletionCheck.checkedAt < PENDING_DELETION_CHECK_TTL_MS
      ) {
        return;
      }
      pendingDeletionCheck.userId = userId;
      pendingDeletionCheck.checkedAt = now;
      let settled = false;

      try {
        const { cancelMyAccountDeletion } = await loadAuthApi();
        if (typeof cancelMyAccountDeletion !== 'function') return;
        const { ok, data } = await cancelMyAccountDeletion();
        settled = Boolean(ok && data);
        if (!ok || !data) return;

        if (data.cancelled) {
          notify('检测到你重新登录，注销申请已自动取消。', 'success');
        } else if (data.expired) {
          notify('你的注销申请已过 14 天冷静期，账号即将被永久删除。', 'warning');
        }
      } catch (error) {
        logger.warn('auth-store', '自动取消注销申请失败', error);
      } finally {
        // 没拿到服务端明确应答（异常 / 网络失败）不占节流窗，下一次真实登录立即重试
        if (!settled) pendingDeletionCheck.checkedAt = 0;
      }
    };

    /**
     * 退出登录。
     *
     * @param {{ reset?: boolean }} [options]
     *   `reset=false` 只在「反正马上整页重载、由 reload 重建 pinia」时成立。
     *   ⚠️ 2026-11-16 C1 起 `utils/logout-and-reload.js` 已改为**软重置**（不再 reload），
     *   它必须传 `true` —— 否则上一个账号的 store 会活在下一个访客的页面上。
     *   不重载的退出（如路由守卫里那次）本来就是默认 true。
     */
    const logout = async ({
      reset = true,
      relatedStores = 'full',
    }: { reset?: boolean; relatedStores?: 'full' | 'lite' } = {}): Promise<void> => {
      try {
        const { signOut: supabaseSignOut } = await loadAuthApi();
        const { error } = await supabaseSignOut();
        if (error) throw error;
      } catch (error) {
        logger.error('auth-store', '退出登录失败', error);
      } finally {
        // 成败都要收尾（原实现两条分支各 await 一次 resetState，这里收成一处）
        if (reset) await resetState({ relatedStores });
      }
    };

    const updateOnlineStatus = async () => {
      try {
        const { supabase } = await loadAuthApi();
        // ⚠️ supabase-js 的 rpc() 在服务端报错时**不会抛异常**，而是 resolve 出 { error }：
        // 不判 error 就会把它当成功 —— 本地 lastActiveAt 被顶成「刚刚」、lastActiveWriteAt 也前进，
        // 于是 DB 一直陈旧却完全无声（2026-10-05：这正是「天天上线、上次在线却停在三周前」的另一条腿）。
        const { error: activeError } = await supabase.rpc('update_last_active_at');
        if (activeError) {
          throw activeError;
        }
        userInfo.lastActiveAt = new Date().toISOString();
        lastActiveWriteAt = Date.now();
      } catch (error) {
        // 非关键功能，不中断会话，但不能无声：写库静默失败会让 DB 的 last_active_at
        // 整段会话陈旧，成员页的在线状态就会失真（在线时间准确性专项 2026-09-29）。
        // RPC 恒写 now、幂等 —— 心跳 / 可见性 / 网络恢复的下一次调用天然就是补写。
        logger.warn(
          'auth-store',
          'update_last_active_at 写库失败，待下次心跳/可见性/网络恢复补写',
          error,
        );
      }
    };

    const initLoginState = async () => {
      if (initInFlight) return initInFlight;

      initInFlight = (async () => {
        try {
          ensureBrowserLifecycleSync();
          await syncAuthState({ reason: 'init', force: true });

          if (isLoggedIn.value) {
            void updateOnlineStatus();
          }

          const { supabase } = await loadAuthApi();
          if (!authStateSubscription) {
            const { data } = supabase.auth.onAuthStateChange(
              async (event: string, session: any) => {
                logger.debug('auth-store', `Auth state changed: ${event}`);

                if (
                  event === 'SIGNED_IN' ||
                  event === 'TOKEN_REFRESHED' ||
                  event === 'USER_UPDATED'
                ) {
                  if (session?.user) {
                    await updateLocalState(session.user, { force: event !== 'TOKEN_REFRESHED' });
                    if (event === 'SIGNED_IN') {
                      void updateOnlineStatus();
                    }
                  } else {
                    await syncAuthState({ reason: `event:${event}`, force: false });
                  }
                  return;
                }

                if (event === 'SIGNED_OUT') {
                  clearSessionHeartbeat();
                  // 显式登出必须独立发布过期信号（force）：即使本地认证已被
                  // logout() 提前清空也要通知受保护页面；随后 await 重置完成，
                  // 保证调用方在回调结束后读到「确定已清干净」的 store。
                  await expireSession({ force: true });
                  await updateLocalState(null);
                }
              },
            );
            authStateSubscription = data?.subscription || null;
          }
        } catch (error) {
          logger.error('auth-store', '初始化登录状态失败', error);
          isInitialized.value = true;
        } finally {
          initInFlight = null;
        }
      })();

      return initInFlight;
    };

    const deductPoints = (amount: number): boolean => {
      if (userInfo.points >= amount) {
        userInfo.points -= amount;
        return true;
      }
      return false;
    };

    /**
     * 发布「会话已过期」信号并清空本地登录态。
     *
     * - `force`（显式登出的 SIGNED_OUT）：即使本地认证已被 logout() 清空
     *   （isLoggedIn=false 且 userInfo.id=''）也必须发布 —— 否则「本地先被清、随后
     *   SIGNED_OUT 才到」的时序会让受保护页面漏清理。旧实现用 early-return 挡掉了
     *   这条路径，是评审指出的「显式登出不发信号」缺陷。
     * - 同一段过期重复触发（心跳 / 可见性竞态）默认幂等：已过期且未 force 时直接返回，
     *   不重复 +1，避免受保护页面被清两次、也避免消费者收到假的新过期事件。
     * - 返回值是 resetState 的 Promise：调用方可 `await` 到「确定清干净」为止
     *   （信号在函数开头同步发布，重置随后 await 完成 —— 满足「reset 在同步信号后 await」）。
     */
    const expireSession = ({ force = false }: { force?: boolean } = {}): Promise<void> => {
      if (sessionExpired.value && !force) return Promise.resolve();
      if (!force && !isLoggedIn.value && !userInfo.id) return Promise.resolve();
      sessionExpired.value = true;
      sessionExpiryVersion.value += 1;
      return resetState();
    };

    const resetState = async ({
      relatedStores = 'full',
    }: { relatedStores?: 'full' | 'lite' } = {}): Promise<void> => {
      isLoggedIn.value = false;
      clearSessionHeartbeat();
      clearBrowserLifecycleSync();
      authStateSubscription?.unsubscribe?.();
      authStateSubscription = null;
      resetUserInfo();
      profileCacheMeta.userId = '';
      profileCacheMeta.fetchedAt = 0;
      // 登出 / 申请注销后的复位：节流窗必须一起清，否则同一用户 10 分钟内
      // 重新真实登录会被误节流，注销申请不会被取消（2026-12-16 修正）。
      resetPendingDeletionCheck();

      // 同步清理其他会话相关 store，避免退出后残留旧状态。
      // ⚠️ 2026-11-16 起退出走「软重置」（不再整页 reload），这些 store 不会被
      //   reload 顺手清掉 —— 漏一个就会让上一个账号的数据活在下一个访客的页面上。
      //   homeHeroes 原先有 resetState 却没人调用，是软重置引入后必须补上的一个。
      try {
        if (relatedStores === 'lite') {
          const { useHomeHeroesStore } = await import('@/stores/homeHeroes');
          await useHomeHeroesStore().resetState();
        } else {
          const [
            notificationStoreModule,
            bagStoreModule,
            productsStoreModule,
            homeHeroesStoreModule,
            userSpaceStatsStoreModule,
          ] = await loadResetStores();
          await Promise.all([
            notificationStoreModule.useNotificationStore().resetState(),
            bagStoreModule.useBagStore().resetState(),
            productsStoreModule.useProductsStore().resetState(),
            homeHeroesStoreModule.useHomeHeroesStore().resetState(),
            userSpaceStatsStoreModule.useUserSpaceStatsStore().resetAll(),
          ]);
        }
      } catch (error) {
        logger.warn('auth-store', '清理关联状态失败', error);
      }
    };

    const updateUserProfile = async (updates: Record<string, unknown>): Promise<AsyncOpResult> => {
      if (!userInfo.id) {
        return { success: false, message: '用户未登录' };
      }

      try {
        const { supabase } = await loadAuthApi();
        const dbUpdates: Record<string, unknown> = {};
        if (updates.username !== undefined) dbUpdates.username = updates.username;
        if (updates.bio !== undefined) dbUpdates.bio = updates.bio;
        if (updates.join_date !== undefined) dbUpdates.join_date = updates.join_date;
        if (updates.birth_month !== undefined) dbUpdates.birth_month = updates.birth_month;
        if (updates.birth_day !== undefined) dbUpdates.birth_day = updates.birth_day;
        if (updates.avatar_url !== undefined) dbUpdates.avatar_url = updates.avatar_url;
        if (updates.profile_background_url !== undefined)
          dbUpdates.profile_background_url = updates.profile_background_url;
        if (updates.profile_background_public_id !== undefined)
          dbUpdates.profile_background_public_id = updates.profile_background_public_id;
        if (updates.points_card_skin !== undefined)
          dbUpdates.points_card_skin = updates.points_card_skin;
        if (updates.points_card_image_url !== undefined)
          dbUpdates.points_card_image_url = updates.points_card_image_url;
        if (updates.points_card_image_public_id !== undefined)
          dbUpdates.points_card_image_public_id = updates.points_card_image_public_id;
        if (updates.is_boh_creator !== undefined)
          dbUpdates.is_boh_creator = Boolean(updates.is_boh_creator);
        if (updates.creator_platform_ids !== undefined) {
          dbUpdates.creator_platform_ids = normalizeCreatorPlatformIds(
            updates.creator_platform_ids,
          );
        }
        if (updates.creator_platform_visibility !== undefined) {
          dbUpdates.creator_platform_visibility = normalizeCreatorPlatformVisibility(
            updates.creator_platform_visibility,
          );
        }
        if (updates.creator_platform_order !== undefined) {
          dbUpdates.creator_platform_order = normalizeCreatorPlatformOrder(
            updates.creator_platform_order,
          );
        }
        if (updates.showcase_post_ids !== undefined) {
          dbUpdates.showcase_post_ids = normalizeShowcasePostIds(updates.showcase_post_ids);
        }
        if (updates.hide_follow_data !== undefined) {
          dbUpdates.hide_follow_data = Boolean(updates.hide_follow_data);
        }
        /* 隐藏在线状态走 self-only RPC：列级直更权会让管理员绕过 admin_update_user_profile 的审计。 */

        if (Object.keys(dbUpdates).length > 0) {
          const { error } = await supabase.from('profiles').update(dbUpdates).eq('id', userInfo.id);

          if (error) {
            /* 2026-10-17（全面审查 P3-9）：postgrest 的 error.message 可能携带约束名 /
               schema 细节（如 `duplicate key value violates unique constraint
               "profiles_username_key"`），此前原样进 toast 给用户看。归一化成
               用户能懂的话，原文进 logger（保留可诊断性），code 照旧透传给调用方分支。 */
            logger.warn('auth-store', '更新资料失败', error);
            /* 生日锁（plans/047）：触发器把「下次可改日期」写进 message 冒号后的部分，
               直接透给用户，比「资料保存失败」有用得多。 */
            const rawMessage = String(error.message || '');
            if (rawMessage.includes('BIRTHDAY:CHANGE_LIMIT:')) {
              return {
                success: false,
                message:
                  rawMessage.split('BIRTHDAY:CHANGE_LIMIT:')[1]?.trim() || '生日一年只能修改一次。',
                code: error.code,
              };
            }
            const friendlyMessages: Record<string, string> = {
              '23505': '这个用户名已经被占用，换一个试试。',
              '23514': '提交的内容不符合要求，请检查后重试。',
              '22P02': '提交的内容格式不正确，请检查后重试。',
              '42501': '没有权限执行该操作，请重新登录后再试。',
            };
            return {
              success: false,
              message:
                friendlyMessages[String(error.code || '').toUpperCase()] ||
                '资料保存失败，请稍后重试。',
              code: error.code,
            };
          }
        }

        if (updates.hide_online_status !== undefined) {
          const { error: privacyError } = await supabase.rpc('update_my_hide_online_status', {
            p_hidden: Boolean(updates.hide_online_status),
          });
          if (privacyError) {
            logger.warn('auth-store', '更新隐藏在线状态失败', privacyError);
            return {
              success: false,
              message: '隐私设置保存失败，请稍后重试。',
              code: privacyError.code,
            };
          }
        }

        const { data: refreshedProfile, error: refreshError } = await supabase
          .from('profiles')
          .select(PROFILE_SELECT_COLUMNS)
          .eq('id', userInfo.id)
          .single();

        if (!refreshError && refreshedProfile) {
          applyProfileToUserInfo(refreshedProfile as Record<string, unknown>, {
            email: userInfo.email,
            user_metadata: { username: userInfo.username },
          });
          profileCacheMeta.userId = userInfo.id;
          profileCacheMeta.fetchedAt = Date.now();
        } else {
          if (updates.username !== undefined) userInfo.username = updates.username as string;
          if (updates.bio !== undefined) userInfo.bio = updates.bio as string;
          if (updates.join_date !== undefined)
            userInfo.joinDate = (updates.join_date as string) || '';
          if (updates.birth_month !== undefined)
            userInfo.birthMonth = (updates.birth_month as string) || '';
          if (updates.birth_day !== undefined)
            userInfo.birthDay = (updates.birth_day as string) || '';
          if (updates.avatar_url !== undefined) userInfo.avatarUrl = updates.avatar_url as string;
          if (updates.profile_background_url !== undefined)
            userInfo.profileBackgroundUrl = updates.profile_background_url as string;
          if (updates.profile_background_public_id !== undefined)
            userInfo.profileBackgroundPublicId = updates.profile_background_public_id as string;
          if (updates.points_card_skin !== undefined)
            userInfo.pointsCardSkin = (updates.points_card_skin as string) || 'blank';
          if (updates.points_card_image_url !== undefined)
            userInfo.pointsCardImageUrl = (updates.points_card_image_url as string) || '';
          if (updates.points_card_image_public_id !== undefined)
            userInfo.pointsCardImagePublicId =
              (updates.points_card_image_public_id as string) || '';
          if (updates.is_boh_creator !== undefined)
            userInfo.isBohCreator = Boolean(updates.is_boh_creator);
          if (updates.creator_platform_ids !== undefined) {
            const normalizedCreatorIds = normalizeCreatorPlatformIds(updates.creator_platform_ids);
            userInfo.creatorPlatformIds = normalizedCreatorIds;
            const availableKeys = Object.keys(normalizedCreatorIds);
            userInfo.creatorPlatformVisibility = normalizeCreatorPlatformVisibility(
              userInfo.creatorPlatformVisibility,
              availableKeys,
            );
            userInfo.creatorPlatformOrder = normalizeCreatorPlatformOrder(
              userInfo.creatorPlatformOrder,
              availableKeys,
            );
            if (updates.is_boh_creator === undefined) {
              userInfo.isBohCreator = Object.keys(normalizedCreatorIds).length > 0;
            }
          }
          if (updates.creator_platform_visibility !== undefined) {
            userInfo.creatorPlatformVisibility = normalizeCreatorPlatformVisibility(
              updates.creator_platform_visibility,
              Object.keys(userInfo.creatorPlatformIds || {}),
            );
          }
          if (updates.creator_platform_order !== undefined) {
            userInfo.creatorPlatformOrder = normalizeCreatorPlatformOrder(
              updates.creator_platform_order,
              Object.keys(userInfo.creatorPlatformIds || {}),
            );
          }
          if (updates.showcase_post_ids !== undefined) {
            userInfo.showcasePostIds = normalizeShowcasePostIds(updates.showcase_post_ids);
          }
          if (updates.hide_follow_data !== undefined) {
            userInfo.hideFollowData = Boolean(updates.hide_follow_data);
          }
          /* 回读失败时的本地兜底 —— 与上面各列同一套写法。
             2026-11-26 补：漏了这一列会让开关在「回读失败」时纹丝不动。 */
          if (updates.hide_online_status !== undefined) {
            userInfo.hideOnlineStatus = Boolean(updates.hide_online_status);
          }
        }

        if (userInfo.username) {
          localStorage.setItem('username', userInfo.username);
        }

        return { success: true, message: '' };
      } catch (err) {
        return { success: false, message: (err as Error).message || '更新失败' };
      }
    };

    return {
      isLoggedIn,
      sessionExpired,
      sessionExpiryVersion,
      expireSession,
      isInitialized,
      showLoginModal,
      isAdmin,
      userInfo,
      lastTokenRefresh,
      isRefreshingToken,
      updateLocalState,
      login,
      loginWithPasskey,
      resetPassword,
      verifyPasswordRecovery,
      updatePassword,
      deleteAccount,
      requestAccountDeletion,
      logout,
      initLoginState,
      refreshCurrentUserProfile,
      ensureAdminAccess,
      deductPoints,
      resetState,
      updateUserProfile,
      syncAuthState,
    };
  },
  {
    persist: {
      key: 'boh_auth',
      paths: ['isLoggedIn', 'userInfo'],
      storage: localStorage,
    },
  },
);
