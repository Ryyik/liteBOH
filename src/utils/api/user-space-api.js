import { supabase } from '../supabase-client.js';
import { normalizeDbError } from '../request-core.js';

const isMissingSummaryRpc = (error) => {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    (message.includes('get_my_user_space_summary') &&
      (message.includes('not find') ||
        message.includes('does not exist') ||
        message.includes('schema cache')))
  );
};

const normalizePoints = (value, fallback = 0) => {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) return fallback;
  return Math.max(0, Math.trunc(normalized));
};

/**
 * User Space 统计回退查询（聚合摘要 RPC 不可用时的旧路径）。
 * 保持原查询语义：posts 计数（author_id / author_username）、profiles.points、
 * user_follows 关注/粉丝计数、profiles rank（points 大于当前分值的行数）。
 * 各结果原样返回，error 的 logger.warn 与 hasQueryError 判定由调用方负责。
 * isStale 用于在并行查询落定后、排名查询发出前复刻调用方的 token/abort 早退。
 */
export async function getUserSpaceStatsFallback({
  userId,
  username = '',
  fallbackPoints = 0,
  signal,
  isStale,
} = {}) {
  const safeUserId = String(userId || '').trim();
  const safeUsername = String(username || '').trim();

  const [postsResult, pointsResult, followersResult, followingResult] = await Promise.all([
    supabase
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .or(`author_id.eq.${safeUserId}${safeUsername ? `,author_username.eq.${safeUsername}` : ''}`)
      .abortSignal(signal),
    supabase
      .from('profiles')
      .select('points')
      .eq('id', safeUserId)
      .abortSignal(signal)
      .maybeSingle(),
    supabase
      .from('user_follows')
      .select('id', { count: 'exact', head: true })
      .eq('following_id', safeUserId)
      .abortSignal(signal),
    supabase
      .from('user_follows')
      .select('id', { count: 'exact', head: true })
      .eq('follower_id', safeUserId)
      .abortSignal(signal),
  ]);

  if (signal?.aborted || isStale?.()) {
    return {
      aborted: true,
      postsResult,
      pointsResult,
      followersResult,
      followingResult,
      rankResult: null,
    };
  }

  const pointsForRank =
    !pointsResult.error && pointsResult.data
      ? normalizePoints(pointsResult.data.points, fallbackPoints)
      : fallbackPoints;

  const rankResult = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .gt('points', pointsForRank)
    .abortSignal(signal);

  return {
    aborted: false,
    postsResult,
    pointsResult,
    followersResult,
    followingResult,
    rankResult,
  };
}

export async function getMyUserSpaceSummary() {
  try {
    const { data, error } = await supabase.rpc('get_my_user_space_summary');
    if (error) {
      return {
        ok: false,
        data: null,
        unsupported: isMissingSummaryRpc(error),
        error: normalizeDbError(error, 'User Space 摘要加载失败'),
      };
    }
    return { ok: true, data: data || {}, unsupported: false, error: null };
  } catch (error) {
    return {
      ok: false,
      data: null,
      unsupported: isMissingSummaryRpc(error),
      error: normalizeDbError(error, 'User Space 摘要加载失败'),
    };
  }
}
