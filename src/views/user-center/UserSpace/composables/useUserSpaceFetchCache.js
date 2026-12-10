/**
 * useUserSpaceFetchCache — UserSpace 取数层的共享设施（P3 L1 从 UserSpaceMain 抽出）。
 *
 * cache（TTL 内存缓存）+ dataState（loading/error）+ abortControllers（请求取消）+ lastFetchTime。
 * 纯设施：返回的都是对象/函数，fetch 函数（仍留主文件）照常引用同名解构 → 零行为变化。
 * ⚠️ 竞态安全的 token/定时器（latestXxxFetchToken 等）**不在此层**——它们随各 fetch 走（L2/L3）。
 */
import { markRaw, reactive } from 'vue';
import { createMemoryTtlCache } from './useMemoryTtlCache.js';

export function useUserSpaceFetchCache() {
  // ✅ 性能优化：使用 markRaw 标记静态配置，避免不必要的响应式追踪
  const USERSPACE_CACHE_TTL = markRaw({
    stats: 60 * 1000,
    cloudUsage: 60 * 1000,
    profilePosts: 60 * 1000,
    // 热力图跨一年 371 天，服务端要扫 posts + comments 两张表；变化频率远低于
    // 计数类数据，独立放宽到 5 分钟，避免每次进「内容」tab 都重算一次全窗口聚合。
    heatmap: 5 * 60 * 1000,
  });
  const userSpaceMemoryCache = createMemoryTtlCache();
  const getUserSpaceCache = (key, ttlMs) => userSpaceMemoryCache.get(key, ttlMs);
  const setUserSpaceCache = (key, value) => userSpaceMemoryCache.set(key, value);

  // ✅ 性能优化：合并 loading/error 状态为单一对象，减少响应式开销
  const dataState = reactive({
    stats: { loading: false, error: null },
    cloud: { loading: false, error: null },
    profile: { loading: false, error: null },
    heatmap: { loading: false, error: null },
  });

  // ✅ 性能优化：添加 AbortController 管理，支持请求取消
  // 实现已收敛到 @/utils/request-core.js 的 createKeyedAbortController（单一真源）。
  const abortControllers = new Map();
  const cleanupAbortControllers = () => {
    abortControllers.forEach((controller) => controller.abort());
    abortControllers.clear();
  };

  // ✅ 性能优化：添加 lastFetchTime 记录，避免频繁重复请求
  const lastFetchTime = reactive({
    stats: 0,
    cloudUsage: 0,
    profilePosts: 0,
    heatmap: 0,
  });

  return {
    USERSPACE_CACHE_TTL,
    userSpaceMemoryCache,
    getUserSpaceCache,
    setUserSpaceCache,
    dataState,
    abortControllers,
    cleanupAbortControllers,
    lastFetchTime,
  };
}
