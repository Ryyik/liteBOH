/**
 * useUserSpaceStatsCloudData — stats / cloud 共享取数（P3 L3 从 UserSpaceMain 抽出）。
 *
 * 8 个函数逐字照搬；竞态 token / inflight / 重试定时器归本 composable，宿主经
 * bumpStatsToken()（登出/换账号作废在途）与 disposeStatsRetry()（卸载清重试定时器）交互。
 * 跨 tab 共享 ref（userStats / cloudPlusUsage / myCloudEntries）留主文件、以入参传入。
 */
import { getMySubscriptions } from '@/utils/api/subscription-api.js';
import { getMyUserSpaceSummary } from '@/utils/api/user-space-api.js';
import { listMyCloudEntries } from '@/utils/api/boh-cloud-api.js';
import {
  DEFAULT_CLOUD_STORAGE_LIMIT_BYTES,
  resolveCloudBenefitFromSubscriptions,
} from '@/utils/subscription-benefits.js';
import { countCloudEntryBytes } from '@/utils/cloud-storage-accounting.js';

export function useUserSpaceStatsCloudData({
  isLoggedIn,
  userInfo,
  userStats,
  cloudPlusUsage,
  myCloudEntries,
  dataState,
  getUserSpaceCache,
  setUserSpaceCache,
  USERSPACE_CACHE_TTL,
  lastFetchTime,
  abortControllers,
  createKeyedAbortController,
  supabase,
  logger,
}) {
  let latestUserStatsFetchToken = 0;
  let userStatsRetryTimerId = null;
  let lastStatsAttemptAt = 0;
  let userSpaceSummaryInflight = null;
  let summaryRpcUnavailable = false;

  const normalizeStatInt = (value, fallback = 0) => {
    const normalized = Number(value);
    if (!Number.isFinite(normalized)) return fallback;
    return Math.max(0, Math.trunc(normalized));
  };

  const resetUserStats = () => {
    userStats.posts = 0;
    userStats.points = 0;
    userStats.rank = 0;
  };

  const fetchUserStats = async ({ retryCount = 0, force = false } = {}) => {
    const userId = String(userInfo.value.id || '').trim();
    if (!isLoggedIn.value || !userId) return;

    // ⚠️ 这一道是**同步闸**，必须放在所有 await 之前。
    // 两个来源会几乎同时进来：onMounted 的 runProfileCriticalFetches、以及
    // scheduleUserSpaceWarmup 的 900ms 定时器 / onActivated 回访直调的 fetchUserStats。
    // 它们在任何 await 之前就判断，所以用「成功后才写」的 lastFetchTime.stats 拦不住 ——
    // 实测 2026-11-16：posts 计数 / points / 关注数三对查询在**同一毫秒**各发两遍。
    // 语义：5s 内只放行第一次；force（换账号等）与 retryCount>0（失败重试）不受影响。
    const now = Date.now();
    if (!force && retryCount === 0 && now - lastStatsAttemptAt < 5000) return;
    lastStatsAttemptAt = now;

    if (await fetchAggregatedUserSpaceSummary({ force })) return;

    const safeUsername = String(userInfo.value.username || '').trim();
    const cacheKey = `stats:${userId}:${safeUsername}`;

    // ✅ 检查 lastFetchTime，避免频繁重复请求
    if (!force && retryCount === 0 && now - lastFetchTime.stats < 5000) {
      const cachedStats = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.stats);
      if (cachedStats) {
        userStats.posts = normalizeStatInt(cachedStats.posts, 0);
        userStats.points = normalizeStatInt(cachedStats.points, 0);
        userStats.rank = normalizeStatInt(cachedStats.rank, 0);
        dataState.stats.loading = false;
        return;
      }
    }

    if (!force && retryCount === 0) {
      const cachedStats = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.stats);
      if (cachedStats) {
        userStats.posts = normalizeStatInt(cachedStats.posts, 0);
        userStats.points = normalizeStatInt(cachedStats.points, 0);
        userStats.rank = normalizeStatInt(cachedStats.rank, 0);
        dataState.stats.loading = false;
        return;
      }
    }

    const fetchToken = ++latestUserStatsFetchToken;
    const abortController = createKeyedAbortController(abortControllers, 'user-stats');
    dataState.stats.loading = true;
    const fallbackPoints = normalizeStatInt(userInfo.value.points, userStats.points);
    userStats.points = fallbackPoints;

    try {
      const [postsResult, pointsResult, followersResult, followingResult] = await Promise.all([
        supabase
          .from('posts')
          .select('id', { count: 'exact', head: true })
          .or(`author_id.eq.${userId}${safeUsername ? `,author_username.eq.${safeUsername}` : ''}`)
          .abortSignal(abortController.signal),
        supabase
          .from('profiles')
          .select('points')
          .eq('id', userId)
          .abortSignal(abortController.signal)
          .maybeSingle(),
        supabase
          .from('user_follows')
          .select('id', { count: 'exact', head: true })
          .eq('following_id', userId)
          .abortSignal(abortController.signal),
        supabase
          .from('user_follows')
          .select('id', { count: 'exact', head: true })
          .eq('follower_id', userId)
          .abortSignal(abortController.signal),
      ]);

      if (fetchToken !== latestUserStatsFetchToken || abortController.signal.aborted) return;

      let hasQueryError = Boolean(postsResult.error || pointsResult.error);

      if (!postsResult.error) {
        userStats.posts = normalizeStatInt(postsResult.count, 0);
      } else {
        logger.warn('user-space', '获取用户帖子数失败:', postsResult.error);
      }

      if (!pointsResult.error && pointsResult.data) {
        userStats.points = normalizeStatInt(pointsResult.data.points, fallbackPoints);
      } else if (pointsResult.error) {
        logger.warn('user-space', '获取用户积分失败:', pointsResult.error);
      }

      // 获取排名（基于积分）
      const { count: higherRankCount, error: rankError } = await supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .gt('points', userStats.points)
        .abortSignal(abortController.signal);

      if (fetchToken !== latestUserStatsFetchToken || abortController.signal.aborted) return;

      if (!rankError) {
        userStats.rank = normalizeStatInt(higherRankCount, 0) + 1;
      } else {
        hasQueryError = true;
        logger.warn('user-space', '获取用户排名失败:', rankError);
      }

      if (!followersResult.error) {
        userStats.followers = normalizeStatInt(followersResult.count, 0);
      }
      if (!followingResult.error) {
        userStats.following = normalizeStatInt(followingResult.count, 0);
      }

      setUserSpaceCache(cacheKey, {
        posts: userStats.posts,
        points: userStats.points,
        rank: userStats.rank,
        followers: userStats.followers,
        following: userStats.following,
      });
      lastFetchTime.stats = now;

      if (hasQueryError && retryCount < 1) {
        userStatsRetryTimerId = setTimeout(() => {
          userStatsRetryTimerId = null;
          if (!isLoggedIn.value || !String(userInfo.value.id || '').trim()) return;
          void fetchUserStats({ retryCount: retryCount + 1 });
        }, 900);
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      logger.warn('user-space', '获取用户统计数据失败:', error);
    } finally {
      if (fetchToken === latestUserStatsFetchToken) {
        dataState.stats.loading = false;
      }
    }
  };

  const hasCloudStorageSummaryFields = (summary = {}) =>
    summary?.cloud_storage_used_bytes != null || summary?.cloud_storage_limit_bytes != null;

  const applyUserSpaceSummary = (summary = {}) => {
    userStats.posts = normalizeStatInt(summary.posts, userStats.posts);
    userStats.points = normalizeStatInt(summary.points, userStats.points);
    userStats.rank = normalizeStatInt(summary.rank, userStats.rank);
    userStats.followers = normalizeStatInt(summary.followers, userStats.followers);
    userStats.following = normalizeStatInt(summary.following, userStats.following);
    // 2026-12-16：Cloud+ 配额口径改为字节（私密/公开/论坛共用池）。服务端同时保留旧的
    // cloud_image_used / cloud_image_limit 张数字段给旧前端；新前端只认新字段，
    // 缺新字段时**不**把旧张数当字节（保持当前值 / 默认上限兜底）。
    const hasStorageFields = hasCloudStorageSummaryFields(summary);
    if (hasStorageFields) {
      cloudPlusUsage.used = normalizeStatInt(summary.cloud_storage_used_bytes, cloudPlusUsage.used);
      cloudPlusUsage.limit = Math.max(
        DEFAULT_CLOUD_STORAGE_LIMIT_BYTES,
        normalizeStatInt(summary.cloud_storage_limit_bytes, cloudPlusUsage.limit),
      );
      cloudPlusUsage.loaded = true;
      dataState.cloud.loading = false;
    }
    dataState.stats.loading = false;
    return hasStorageFields;
  };

  const fetchAggregatedUserSpaceSummary = async ({ force = false } = {}) => {
    const userId = String(userInfo.value.id || '').trim();
    if (!isLoggedIn.value || !userId || summaryRpcUnavailable) return false;
    const cacheKey = `summary:${userId}`;
    if (!force) {
      const cached = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.stats);
      if (cached && hasCloudStorageSummaryFields(cached)) {
        applyUserSpaceSummary(cached);
        return true;
      }
    }

    if (!userSpaceSummaryInflight) {
      /* 发起时的用户快照：软登出 / 换号后这条 in-flight 必须作废 ——
         S6 把它写进常驻 pinia store（不再是页面实例 ref），漏判就会让上一个账号的
         统计与用量活到下一个账号的卡片上。判据用「当前 userId 是否仍是请求发起者」，
         不用 fetchToken（那条 token 只管回退路径）。 */
      const requestedUserId = userId;
      dataState.stats.loading = true;
      dataState.cloud.loading = true;
      userSpaceSummaryInflight = getMyUserSpaceSummary()
        .then((result) => {
          if (result.unsupported) summaryRpcUnavailable = true;
          if (String(userInfo.value.id || '').trim() !== requestedUserId) return false;
          if (!result.ok || !result.data) return false;
          const hasStorageFields = applyUserSpaceSummary(result.data);
          if (!hasStorageFields) return false;
          setUserSpaceCache(cacheKey, result.data);
          const now = Date.now();
          lastFetchTime.stats = now;
          lastFetchTime.cloudUsage = now;
          return true;
        })
        .catch((error) => {
          logger.warn('user-space', '聚合摘要加载失败，回退旧查询:', error);
          return false;
        })
        .finally(() => {
          userSpaceSummaryInflight = null;
        });
    }

    const loaded = await userSpaceSummaryInflight;
    if (!loaded) {
      dataState.stats.loading = false;
      dataState.cloud.loading = false;
    }
    return loaded;
  };

  const fetchCloudPlusUsage = async ({ force = false } = {}) => {
    const userId = String(userInfo.value.id || '').trim();
    if (!userId) return;

    if (await fetchAggregatedUserSpaceSummary({ force })) return;
    if (dataState.cloud.loading) return;

    const cacheKey = `cloud-usage:${userId}`;
    const now = Date.now();

    // ✅ 检查 lastFetchTime，避免频繁重复请求
    if (!force && now - lastFetchTime.cloudUsage < 5000) {
      const cachedUsage = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.cloudUsage);
      if (cachedUsage) {
        cloudPlusUsage.loaded = true;
        cloudPlusUsage.used = Number(cachedUsage.used || 0);
        cloudPlusUsage.limit = Number(cachedUsage.limit || DEFAULT_CLOUD_STORAGE_LIMIT_BYTES);
        return;
      }
    }

    if (!force) {
      const cachedUsage = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.cloudUsage);
      if (cachedUsage) {
        cloudPlusUsage.loaded = true;
        cloudPlusUsage.used = Number(cachedUsage.used || 0);
        cloudPlusUsage.limit = Number(cachedUsage.limit || DEFAULT_CLOUD_STORAGE_LIMIT_BYTES);
        return;
      }
    }

    const abortController = createKeyedAbortController(abortControllers, 'cloud-usage');
    dataState.cloud.loading = true;
    try {
      const [subscriptionsResult, cloudEntriesResult] = await Promise.all([
        getMySubscriptions(userId, { includeExpired: true, signal: abortController.signal }),
        listMyCloudEntries({ userId, limit: 500, signal: abortController.signal }),
      ]);

      if (abortController.signal.aborted) return;
      /* 换号 / 软登出后这条回包属于上一个账号：不许写进 store（含公开笔记） */
      if (String(userInfo.value.id || '').trim() !== userId) return;

      const subscriptions =
        subscriptionsResult.ok && Array.isArray(subscriptionsResult.data)
          ? subscriptionsResult.data
          : [];
      const benefit = resolveCloudBenefitFromSubscriptions(subscriptions);
      cloudPlusUsage.limit = Number(
        benefit.cloudStorageLimitBytes || DEFAULT_CLOUD_STORAGE_LIMIT_BYTES,
      );

      if (cloudEntriesResult.ok && Array.isArray(cloudEntriesResult.data)) {
        myCloudEntries.value = cloudEntriesResult.data;
        cloudPlusUsage.used = cloudEntriesResult.data.reduce(
          (sum, entry) => sum + countCloudEntryBytes(entry),
          0,
        );
      } else {
        cloudPlusUsage.used = 0;
      }

      cloudPlusUsage.loaded = true;
      setUserSpaceCache(cacheKey, {
        used: cloudPlusUsage.used,
        limit: cloudPlusUsage.limit,
      });
      lastFetchTime.cloudUsage = now;
    } catch (error) {
      if (error.name === 'AbortError') return;
      logger.warn('user-space', '获取 Cloud+ 使用情况失败:', error);
      cloudPlusUsage.loaded = true;
      cloudPlusUsage.used = 0;
      cloudPlusUsage.limit = DEFAULT_CLOUD_STORAGE_LIMIT_BYTES;
    } finally {
      dataState.cloud.loading = false;
    }
  };

  const fetchCloudEntriesForWorks = async ({ force = false } = {}) => {
    const userId = String(userInfo.value.id || '').trim();
    if (!isLoggedIn.value || !userId) {
      myCloudEntries.value = [];
      return;
    }
    if (!force && myCloudEntries.value.length > 0) return;

    // 作品格这条也挂 keyed controller：卸载/换号能把网络请求真正 abort，而不是只丢回包
    const abortController = createKeyedAbortController(abortControllers, 'cloud-entries');
    const result = await listMyCloudEntries({
      userId,
      limit: 500,
      signal: abortController.signal,
    });
    if (abortController.signal.aborted) return;
    /* 换号 / 软登出后回包属于上一个账号：作品格不能拿它覆盖（这里是 myCloudEntries
       唯一的非 force 写入点，写错就会让别人的公开笔记挂在当前账号下）。 */
    if (String(userInfo.value.id || '').trim() !== userId) return;
    if (result.ok && Array.isArray(result.data)) {
      myCloudEntries.value = result.data;
      cloudPlusUsage.used = result.data.reduce(
        (sum, entry) => sum + countCloudEntryBytes(entry),
        0,
      );
      cloudPlusUsage.loaded = true;
    } else if (result.error) {
      logger.warn('user-space', '读取 Cloud+ 条目（作品格）失败:', result.error);
    }
  };

  const refreshCloudEntriesForWorks = async () => {
    const userId = String(userInfo.value.id || '').trim();
    await fetchCloudEntriesForWorks({ force: true });
    if (userId) {
      setUserSpaceCache(`cloud-usage:${userId}`, {
        used: cloudPlusUsage.used,
        limit: cloudPlusUsage.limit,
      });
      lastFetchTime.cloudUsage = Date.now();
    }
  };

  const bumpStatsToken = () => {
    latestUserStatsFetchToken += 1;
  };
  const disposeStatsRetry = () => {
    if (userStatsRetryTimerId) {
      clearTimeout(userStatsRetryTimerId);
      userStatsRetryTimerId = null;
    }
  };

  return {
    fetchUserStats,
    fetchCloudPlusUsage,
    fetchCloudEntriesForWorks,
    refreshCloudEntriesForWorks,
    resetUserStats,
    normalizeStatInt,
    bumpStatsToken,
    disposeStatsRetry,
  };
}
