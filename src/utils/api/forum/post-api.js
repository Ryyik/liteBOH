import { supabase } from '../../supabase-client.js';
import {
  executeRead,
  normalizeDbError,
  invalidateByTags,
  createAbortError,
} from '../../request-core.js';
import { CACHE_TTL_LEVELS } from '../../cache-strategy.js';
import { logger } from '../../logger.js';
import { markCloudinaryUploadsClaimed } from '../../cloudinary-client.js';
import { deleteCloudinaryAssetsByPublicIds } from '../../cloudinary-client.js';
import {
  runKeywordPrecheck,
  runAsyncRelaxedModeration,
  runSyncStrictModeration,
} from '../../unified-content-moderation.js';
import { cleanupOrphanedUploads } from '../../cloud-upload-guard.js';
import {
  ALLOWED_CONTENT_STATUS,
  APPROVED_STATUS,
  FORUM_IMAGE_MAX_COUNT,
  REJECTED_STATUS,
  applyForumTagFilter,
  buildPostModerationInput,
  getEffectiveForumTag,
  matchesForumTagFilter,
  normalizeContentStatus,
  normalizeForumDraftRecord,
  normalizeForumImagePostError,
  normalizeForumImages,
  normalizeForumTag,
  normalizePostListRows,
  normalizePostRecord,
  splitPostContent,
  toForumImageRpcPayload,
} from '../forum-format.js';
// 内容类型派生单源（P2-2）
import { deriveForumPostKind } from '../../forum-post-format.js';
// 影集帖数据契约（单篇照片数上限 / entries 归一）—— 单源在 utils/forum-album.js
import {
  ALBUM_MAX_ENTRIES,
  toAlbumEntriesRpcPayload,
  validateAlbumDraft,
} from '../../forum-album.js';
import { getForumPostImages } from '../forum-images-api.js';
import {
  canMutateForumContent,
  isMissingColumnError,
  isMissingRpcFunctionError,
  resolveAuthoritativeForumActor,
  toNonNegativeNumber,
  toPositiveInt,
  writeAsyncModerationLog,
  ensureModerationNotification,
} from './_shared.js';

/* 降级路径（RPC 不可用 → 直连 posts 表）的搜索 or 表达式。
   返回 null 表示没有可用关键词（调用方直接跳过）。
   ⚠️ 与 status 过滤的关系：supabase-js 的 .or() 走 searchParams.append（追加，不是覆盖），
   所以可以再挂一个 .or() —— PostgREST 对重复的 or= 参数按 AND 组合，
   语义 = (status 合法) AND (标题或正文命中)。
   （项目里 cursor 分页分支早已是这么用的：.or(statusFilter) 之后再 .or(cursor 条件)。）
   ⚠️ 旧行为是降级路径**完全不传搜索词** —— 结果「搜了没反应、列表还是全部内容」。 */
const buildFallbackSearchOr = (rawKeyword) => {
  // PostgREST 的 ilike 模式里 * 是通配（等价 SQL 的 %），而 , ( ) 是语法分隔符 ——
  // 用户输入恰好含这些字符会把过滤表达式弄坏，先剔除再拼。
  const keyword = String(rawKeyword || '')
    .replace(/[,()*%_\\]/g, '')
    .trim();
  if (!keyword) return null;
  return `title.ilike.*${keyword}*,content.ilike.*${keyword}*`;
};
const FALLBACK_STATUS_FILTER = 'status.is.null,status.eq.approved';

/* 帖子列表查询的列串 —— 唯一真源。
   ⚠️ 这条串此前在 4 个分支里各有「有/无登录态」两份，共 8 处逐字重复；加一个字段要改 8 处，
   漏一处就是「列表有、用户主页没有」这类只在特定入口复现的 bug。
   ⚠️ 唯一差异是 `user_likes:likes!left(user_id)`：无登录态时不查（省一次 join）。
   守卫见 `tests/unit/forum-post-select-single-source.test.js`（只允许在本文件出现一次）。 */
const POST_LIST_SELECT_LIKES_FIELD = 'user_likes:likes!left(user_id)';
const POST_LIST_SELECT_FIELDS = [
  '*',
  'comments:comments(count)',
  'likes_count:likes(count)',
  POST_LIST_SELECT_LIKES_FIELD,
  'author:author_id(avatar_url, avatar_frame_url, is_banned)',
  'forum_post_images(id,url,public_id,width,height,format,sort_order,moderation_status)',
];
/** 有登录态时带点赞态字段，无登录态时剔除。 */
const postListSelect = (withLikes) =>
  POST_LIST_SELECT_FIELDS.filter(
    (field) => withLikes || field !== POST_LIST_SELECT_LIKES_FIELD,
  ).join(',');

const ALLOWED_SORT_MODE = new Set(['latest', 'hottest']);
const POST_ASYNC_MODERATION_TIMEOUT_MS = 45000;
const POST_REJECTED_NOTIFICATION_TYPE = 'post_rejected';

function normalizePagination(pagination = {}) {
  const page = toPositiveInt(pagination.page, 1);
  const pageSize = toPositiveInt(pagination.pageSize, 10);
  // offset 才是真正进 .range() 的参数：它同样会被 NaN 传染（Math.max(0, NaN) === NaN），
  // 非法时回落到「按页码算出来的偏移」，而不是 0（回 0 会静默变成第一页）。
  const offset = toNonNegativeNumber(
    pagination.offset !== undefined ? pagination.offset : (page - 1) * pageSize,
    (page - 1) * pageSize,
  );
  const limit = toPositiveInt(pagination.limit, pageSize);
  return { page, pageSize, offset, limit };
}

function encodePostCursor(payload = {}) {
  try {
    return btoa(JSON.stringify(payload));
  } catch (_error) {
    return '';
  }
}

function decodePostCursor(cursorToken = '') {
  const safeToken = String(cursorToken || '').trim();
  if (!safeToken) return null;

  try {
    const parsed = JSON.parse(atob(safeToken));
    const createdAt = String(parsed?.createdAt || parsed?.created_at || '').trim();
    const id = String(parsed?.id || '').trim();
    if (!createdAt || !id) return null;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(createdAt)) return null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
    return { createdAt, id };
  } catch (_error) {
    return null;
  }
}

function buildNextPostCursor(rows = [], hasMore = false) {
  if (!hasMore || !Array.isArray(rows) || rows.length === 0) return '';
  const last = rows[rows.length - 1];
  const createdAt = String(last?.created_at || '').trim();
  const id = String(last?.id || '').trim();
  if (!createdAt || !id) return '';
  return encodePostCursor({ createdAt, id });
}

function withAbortSignal(query, signal) {
  if (!signal || typeof query?.abortSignal !== 'function') return query;
  // 已取消的信号不再发起请求：否则底层 postgrest 会用已 abort 的 signal 发出请求并抛
  // `AbortError: The operation was aborted`，把「列表被新一轮加载取消」渲染成加载失败。
  // 这里直接以取消错误拒绝，由 executeRead 归一为 aborted 结果（ok:false + code ABORTED）。
  if (signal.aborted) return Promise.reject(createAbortError());
  return query.abortSignal(signal);
}

function resolveFallbackUsernameFromAuthUser(user = null) {
  const safeUser = user || {};
  const fromMeta = String(safeUser.user_metadata?.username || '').trim();
  if (fromMeta) return fromMeta;

  const email = String(safeUser.email || '').trim();
  if (email.includes('@')) {
    const account = String(email.split('@')[0] || '').trim();
    if (account) return account.slice(0, 40);
  }

  const userId = String(safeUser.id || '').trim();
  if (userId) {
    return `user_${userId.slice(0, 8)}`;
  }
  return '';
}

async function resolvePostAuthorIdentity(authorId, authorUsername) {
  let safeAuthorId = String(authorId || '').trim();
  let safeAuthorUsername = String(authorUsername || '').trim();

  try {
    // 用 getSession() 而不是 getUser()：getUser() **每次**都打一次 /auth/v1/user，
    // 而它位于发帖的关键路径上（insert/RPC 之前），弱网下白付 100~300ms。
    // getSession() 读本地会话即可拿到 user（仅 token 临近过期时才刷新一次）；
    // 真正的权限校验发生在服务端（RLS 认的是请求里的 JWT），两者取 userId 等价。
    const { data: sessionData } = await supabase.auth.getSession();
    const authUser = sessionData?.session?.user;
    if (authUser?.id) {
      const authUserId = String(authUser.id || '').trim();
      if (authUserId) {
        // 统一以当前会话用户为准，避免本地状态滞后导致 RLS 拒绝。
        safeAuthorId = authUserId;
      }
      if (!safeAuthorUsername) {
        safeAuthorUsername = resolveFallbackUsernameFromAuthUser(authUser);
      }
    }
  } catch (error) {
    logger.warn('forum-api', '解析当前登录用户失败，继续使用调用方参数', { error });
  }

  if (!safeAuthorUsername) {
    safeAuthorUsername = safeAuthorId ? `user_${safeAuthorId.slice(0, 8)}` : '';
  }

  return {
    authorId: safeAuthorId,
    authorUsername: safeAuthorUsername,
  };
}

async function schedulePostModeration(post = {}) {
  const postId = String(post.id || '').trim();
  const authorId = String(post.author_id || '').trim();
  const content = String(post.content || '').trim();
  if (!postId || !authorId || !content) return;

  // The durable enqueue is a short authenticated DB call. It happens before
  // the caller can leave the page; only waking the worker is fire-and-forget.
  try {
    const { data: jobId, error: enqueueError } = await supabase.rpc(
      'enqueue_forum_post_moderation',
      {
        p_post_id: postId,
      },
    );
    if (enqueueError) throw enqueueError;

    void supabase.functions
      .invoke('forum-async-worker', {
        body: { postId },
      })
      .catch((error) => {
        logger.warn('forum-api', '后台审核 worker 唤醒失败，等待 Cron 重试', {
          postId,
          jobId,
          error,
        });
      });
    logger.debug('forum-api', '帖子审核任务已入队', { postId, jobId });
    return;
  } catch (error) {
    logger.warn('forum-api', '后台审核任务入队失败，回退浏览器审核', { postId, error });
  }

  const MAX_RETRIES = 3;
  const BASE_DELAY_MS = 2000;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      // 发帖场景采用"先发后审"：创建成功后异步复审，避免审查服务波动阻断发布。
      const moderationInput = buildPostModerationInput(content);
      const moderationResult = await runAsyncRelaxedModeration(moderationInput, {
        scene: 'forum_post',
        timeoutMs: POST_ASYNC_MODERATION_TIMEOUT_MS,
      });
      await writeAsyncModerationLog(postId, 'post', moderationResult);

      if (moderationResult.status !== REJECTED_STATUS) {
        return;
      }

      const { error: updateError } = await supabase
        .from('posts')
        .update({
          status: REJECTED_STATUS,
          updated_at: new Date().toISOString(),
        })
        .eq('id', postId)
        .eq('author_id', authorId)
        .eq('status', APPROVED_STATUS);

      if (updateError) {
        logger.warn('forum-api', '异步发帖审查回写失败', {
          postId,
          authorId,
          attempt,
          error: updateError,
        });
        return;
      }

      await ensureModerationNotification({
        recipientId: authorId,
        type: POST_REJECTED_NOTIFICATION_TYPE,
        postId,
      });

      invalidateByTags(['posts', 'profiles', 'notifications']);
      return;
    } catch (error) {
      const isLastAttempt = attempt === MAX_RETRIES;
      logger.warn(
        'forum-api',
        `异步发帖审查失败（第${attempt}次，${isLastAttempt ? '已耗尽重试次数' : '即将重试'}）`,
        {
          postId,
          authorId,
          attempt,
          error,
        },
      );
      if (isLastAttempt) {
        logger.warn('forum-api', '异步发帖审查已耗尽所有重试次数，帖子保持当前状态', {
          postId,
          authorId,
        });
        return;
      }
      const delayMs = BASE_DELAY_MS * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function formatPosts(rawPosts = [], currentUserId = null) {
  return rawPosts.map((post) => {
    const { comments, likes, likes_count, author, user_likes, ...rest } = post;

    return {
      ...rest,
      comment_count: rest.comment_count ?? comments?.[0]?.count ?? 0,
      like_count: rest.like_count ?? likes_count?.[0]?.count ?? likes?.[0]?.count ?? 0,
      author_avatar_url: author?.avatar_url,
      author_avatar_frame_url: author?.avatar_frame_url || null,
      author_is_banned: Boolean(author?.is_banned),
      isLiked: currentUserId
        ? Boolean(user_likes?.some((like) => like.user_id === currentUserId))
        : false,
    };
  });
}

function hasRpcLikeState(row = {}) {
  return typeof row?.isLiked === 'boolean' || typeof row?.is_liked === 'boolean';
}

function normalizeRpcReplyPreview(replies = []) {
  const source = Array.isArray(replies) ? replies : [];
  return source.map((reply) => ({
    ...reply,
    author_avatar_url: reply?.author_avatar_url || reply?.author?.avatar_url || null,
    author_is_banned: Boolean(reply?.author_is_banned ?? reply?.author?.is_banned),
  }));
}

function normalizeSortMode(sortMode, fallback = 'latest') {
  const normalized = String(sortMode || '')
    .trim()
    .toLowerCase();
  return ALLOWED_SORT_MODE.has(normalized) ? normalized : fallback;
}

async function attachLikedFlags(posts = [], userId = null) {
  const safePosts = Array.isArray(posts) ? posts : [];
  if (safePosts.every(hasRpcLikeState)) {
    return safePosts.map((post) => ({
      ...post,
      isLiked: typeof post.isLiked === 'boolean' ? post.isLiked : Boolean(post.is_liked),
    }));
  }

  if (!userId || !Array.isArray(posts) || posts.length === 0) {
    return (posts || []).map((post) => ({ ...post, isLiked: false }));
  }

  const postIds = posts.map((post) => post.id).filter(Boolean);
  if (!postIds.length) {
    return posts.map((post) => ({ ...post, isLiked: false }));
  }

  const { data: likeRows, error } = await supabase
    .from('likes')
    .select('post_id')
    .eq('user_id', userId)
    .in('post_id', postIds);

  if (error) {
    logger.warn('forum-api', '批量查询点赞状态失败，降级为未点赞', {
      error,
      userId,
      postCount: postIds.length,
    });
    return posts.map((post) => ({ ...post, isLiked: false }));
  }

  const likedPostIdSet = new Set((likeRows || []).map((row) => row.post_id));
  return posts.map((post) => ({
    ...post,
    isLiked: likedPostIdSet.has(post.id),
  }));
}

/**
 * 上游字段 → number | null（缺失/非法一律 null，**不是 0**）。
 * 存在的理由：Number(null) === 0、Number('') === 0，而 Number(undefined) === NaN。
 * 「后端没给余额」与「余额确实是 0」必须能区分 —— 混为一谈会把界面余额清成 0（2026-09-29 事故）。
 */
function toNullableNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeWeeklyCheckinPayload(payload = {}) {
  const source = Array.isArray(payload) ? payload[0] : payload;
  const safe = source || {};
  const streakTotal = Number(safe.streak_total ?? safe.current_streak ?? 0);
  const cycleSize = Math.max(1, Number(safe.cycle_size || 4));
  const cycleProgress = Math.max(
    0,
    Number(safe.cycle_progress ?? (streakTotal === 0 ? 0 : ((streakTotal - 1) % cycleSize) + 1)),
  );
  const hasSignedThisWeek = Boolean(safe.has_signed_this_week);

  return {
    ok: safe.ok !== false,
    alreadySigned: Boolean(safe.already_signed),
    hasSignedThisWeek,
    streakTotal,
    currentStreak: streakTotal,
    cycleProgress,
    cycleSize,
    rewardCompletedThisWeek: Boolean(
      safe.reward_completed_this_week ??
      (hasSignedThisWeek && streakTotal > 0 && cycleProgress === cycleSize),
    ),
    pointsAwarded: Number(safe.points_awarded || 0),
    currentPoints: toNullableNumber(safe.current_points),
    nextRewardIn: Number(safe.next_reward_in || 4),
    currentWeekStart: safe.current_week_start || null,
    message: String(safe.message || ''),
  };
}

function isIsoDateString(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function getPreviousWeekDateString(isoDate) {
  if (!isIsoDateString(isoDate)) return null;
  const [year, month, day] = isoDate.split('-').map((part) => Number(part));
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utcDate.getTime())) return null;
  utcDate.setUTCDate(utcDate.getUTCDate() - 7);
  const y = utcDate.getUTCFullYear();
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function calcNextRewardIn(streak) {
  const normalizedStreak = Math.max(0, Number(streak || 0));
  const value = 4 - (normalizedStreak % 4);
  return value === 0 ? 4 : value;
}

function calcCycleProgress(streak) {
  const normalizedStreak = Math.max(0, Number(streak || 0));
  return normalizedStreak === 0 ? 0 : ((normalizedStreak - 1) % 4) + 1;
}

function computeStreakFromWeekSet(anchorWeek, weekSet) {
  if (!anchorWeek || !weekSet?.size) return 0;
  let targetWeek = anchorWeek;
  let streak = 0;

  while (targetWeek && weekSet.has(targetWeek)) {
    streak += 1;
    targetWeek = getPreviousWeekDateString(targetWeek);
  }

  return streak;
}

async function enrichWeeklyCheckinStatusFallback(status, userId = null) {
  if (!status || status.hasSignedThisWeek || Number(status.currentStreak || 0) > 0) {
    return status;
  }

  const safeUserId = String(userId || '').trim();
  if (!safeUserId) {
    return status;
  }

  const currentWeekStart = String(status.currentWeekStart || '').trim();
  if (!isIsoDateString(currentWeekStart)) {
    return status;
  }

  const anchorWeek = getPreviousWeekDateString(currentWeekStart);
  if (!anchorWeek) {
    return status;
  }

  const { data, error } = await supabase
    .from('forum_weekly_checkins')
    .select('week_start_date')
    .eq('user_id', safeUserId)
    .lte('week_start_date', anchorWeek)
    .order('week_start_date', { ascending: false })
    .limit(32);

  if (error || !Array.isArray(data) || data.length === 0) {
    return status;
  }

  const weekSet = new Set(
    data
      .map((item) => String(item?.week_start_date || '').trim())
      .filter((dateStr) => isIsoDateString(dateStr)),
  );

  const computedStreak = computeStreakFromWeekSet(anchorWeek, weekSet);
  if (computedStreak <= 0) {
    return status;
  }

  return {
    ...status,
    streakTotal: computedStreak,
    currentStreak: computedStreak,
    cycleProgress: calcCycleProgress(computedStreak),
    cycleSize: 4,
    rewardCompletedThisWeek: false,
    nextRewardIn: calcNextRewardIn(computedStreak),
  };
}

/* 一行内容属于哪类：单源在 `utils/forum-post-format.js` 的 deriveForumPostKind
   （2026-10-30 P2-2 收口；此前本文件内就有两份、全仓共 4 份，且兜底值已漂移）。
   数据层兜底是 'post'（视图层是 'unknown'，别统一 —— 见单源函数注释）。 */
const rowKind = (row) => deriveForumPostKind(row);

/* 行内容类型是否命中当前筛选（客户端二次过滤 / 展示层共用同一口径）。
   空 = 不过滤；'post' = 普通帖 + 转发 + 未知；'info' = 官方新闻 + 活动；
   其余按精确匹配。
   ⚠️ 2026-10-22 的事故：ForumMain 的 prepareForumPosts 只写了精确匹配，
   'info' 与 'news'/'activity' 都不相等 ⇒ **数据取回来 10 行、界面却显示空态**
   （取数、筛选、渲染三段各自都「看起来没问题」，只有拼起来才断）。
   抽成纯函数 + 单测是唯一能锁住它的办法。 */
export const matchesForumContentKind = (kind, selected) => {
  const k = String(kind || '').trim() || 'unknown';
  const s = String(selected || '')
    .trim()
    .toLowerCase();
  if (!s) return true;
  if (s === 'post') return k === 'post' || k === 'unknown' || k === 'repost';
  if (s === 'info') return k === 'news' || k === 'activity';
  return k === s;
};

// 内容类型筛选规范化：'' 全部；'post' 论坛（含转发）；'news' / 'activity' 官方卡；
// 'info' = 官方「资讯」，即 news + activity 两类一起（2026-10-22 论坛把两席并成一席）。
// 返回 { kindFilter: RPC 参数值, kindValues: post_kind IN 列表, clientOnly: 需在客户端补过滤 }。
export const normalizeForumKindFilter = (raw) => {
  const kind = String(raw || '')
    .trim()
    .toLowerCase();
  if (kind === 'news') return { kindFilter: 'news', kindValues: ['news'] };
  if (kind === 'activity') return { kindFilter: 'activity', kindValues: ['activity'] };
  if (kind === 'post') return { kindFilter: 'post', kindValues: ['post', 'repost'] };
  /* 'info' 没有对应的 RPC 参数值（`list_forum_posts.p_kind_filter` 是 text、只认单值），
     所以**不传服务端过滤**，改为拉回来后按 kindValues 在客户端筛。
     ⚠️ 代价：服务端按 p_limit 分页后再筛，单页会比别的分区少（见下方 overfetch 补偿）。 */
  if (kind === 'info') {
    return { kindFilter: null, kindValues: ['news', 'activity'], clientOnly: true };
  }
  return { kindFilter: null, kindValues: null };
};

export async function getPosts(userId = null, pagination = {}) {
  const { page, pageSize, offset, limit } = normalizePagination(pagination);
  const normalizedPageSize = Math.max(1, Number(pageSize || 10));
  const shouldOverfetch = Number(limit) > normalizedPageSize;
  const fallbackLimit = shouldOverfetch ? normalizedPageSize + 1 : normalizedPageSize;
  const sortMode = normalizeSortMode(pagination.sortMode || pagination.sort || 'latest');
  const searchQuery = String(pagination.searchQuery || '').trim();
  const tagFilter = normalizeForumTag(pagination.tag || pagination.tagFilter || '');
  const { kindFilter, kindValues, clientOnly } = normalizeForumKindFilter(
    pagination.kindFilter || pagination.contentType || '',
  );
  const includeUnapprovedForAuthor = Boolean(pagination.includeUnapprovedForAuthor);
  /* 影集视图（论坛「影集」分区 / 个人影集页）：只取 is_album 的帖子。
     用生成列过滤而不是比 JSONB 字面量（`album_entries=neq.[]` 的编码很容易出错）。 */
  const albumOnly = Boolean(pagination.albumOnly);
  const cursorMode = String(pagination.cursorMode || '')
    .trim()
    .toLowerCase();
  const cursorToken = String(pagination.cursor || '').trim();
  const abortSignal = pagination.signal;
  const followingUserIds = pagination.followingUserIds;
  const parsedCursor = decodePostCursor(cursorToken);
  const useCursorMode =
    (cursorMode === 'keyset' || Boolean(parsedCursor)) &&
    sortMode === 'latest' &&
    !searchQuery &&
    !(Array.isArray(followingUserIds) && followingUserIds.length);

  return executeRead(
    'posts.getPosts',
    {
      userId,
      page,
      pageSize: normalizedPageSize,
      offset,
      limit,
      sortMode,
      searchQuery,
      tagFilter,
      kindFilter,
      /* ⚠️ 影集与「资讯」必须各自独立成键（2026-11-15 修）。
         原先这两维都不在 key 里，后果是「切过去显示的不是那个分区的内容」：
           · albumOnly 缺失 ⇒ 30s 内从「最新」切到「影集」直接命中最新流的缓存，
             而 prepareForumPosts 对 selectedContentType==='' 不做补筛 ⇒ 影集里出现非影集帖；
           · 「资讯」的 kindFilter 归一后是 null（clientOnly，靠 fetcher 内补筛），与
             「全部」同键 ⇒ 命中缓存时那段补筛根本不执行，只剩 1~2 张官方卡。 */
      albumOnly,
      kindValues:
        Array.isArray(kindValues) && kindValues.length ? [...kindValues].sort().join(',') : null,
      includeUnapprovedForAuthor,
      cursorMode,
      cursorToken,
      followingUserIds: Array.isArray(followingUserIds) ? followingUserIds.sort().join(',') : null,
    },
    async () => {
      if (useCursorMode) {
        const statusFilter = 'status.is.null,status.eq.approved';
        let query = supabase.from('posts').select(postListSelect(Boolean(userId)));

        query = query
          .or(statusFilter)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(normalizedPageSize + 1);

        query = applyForumTagFilter(query, tagFilter);
        if (kindValues) query = query.in('post_kind', kindValues);
        if (albumOnly) query = query.eq('is_album', true);

        // 降级路径也要带搜索词（同上：追加的 .or 由 PostgREST 按 AND 组合）
        const cursorSearchOr = buildFallbackSearchOr(searchQuery);
        if (cursorSearchOr) query = query.or(cursorSearchOr);

        if (parsedCursor?.createdAt && parsedCursor?.id) {
          query = query.or(
            `created_at.lt.${parsedCursor.createdAt},and(created_at.eq.${parsedCursor.createdAt},id.lt.${parsedCursor.id})`,
          );
        }

        const { data, error } = await withAbortSignal(query, abortSignal);
        if (error) return { data: [], error };

        const formattedRows = normalizePostListRows(formatPosts(data || [], userId));
        const hasMore = formattedRows.length > normalizedPageSize;
        const pagedRows = formattedRows.slice(0, normalizedPageSize);
        const nextCursor = buildNextPostCursor(pagedRows, hasMore);
        return { data: pagedRows, error: null, hasMore, nextCursor };
      }

      /* 影集视图 + 有搜索词/关注等不进游标分支的情况：
         list_forum_posts 的返回体里没有 album_entries，走 RPC 会把影集帖退化成普通卡
         （卡片没照片数、点开不是阅读层）。影集量小，直接读表更简单也更准；
         搜索/标签复用同一套 applyForumTagFilter + buildFallbackSearchOr，与主链路同语义。 */
      if (albumOnly) {
        let albumQuery = supabase.from('posts').select(postListSelect(Boolean(userId)));
        albumQuery = albumQuery.or('status.is.null,status.eq.approved').eq('is_album', true);
        albumQuery = applyForumTagFilter(albumQuery, tagFilter);
        const albumSearchOr = buildFallbackSearchOr(searchQuery);
        if (albumSearchOr) albumQuery = albumQuery.or(albumSearchOr);

        const { data: albumData, error: albumError } = await withAbortSignal(
          albumQuery
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + fallbackLimit - 1),
          abortSignal,
        );
        if (albumError) return { data: [], error: albumError };

        const albumRows = normalizePostListRows(formatPosts(albumData || [], userId));
        const albumHasMore = shouldOverfetch
          ? albumRows.length > normalizedPageSize
          : albumRows.length >= normalizedPageSize;
        const albumPageRows = shouldOverfetch ? albumRows.slice(0, normalizedPageSize) : albumRows;
        return {
          data: albumPageRows,
          error: null,
          hasMore: albumHasMore,
          nextCursor: buildNextPostCursor(albumPageRows, albumHasMore),
        };
      }

      const rpcPage = page;
      // list_forum_posts 采用 page + page_size 计算 offset，不能传递 overfetch limit（会导致翻页错位漏帖）。
      const rpcPageSize = normalizedPageSize;

      const rpcPayload = {
        p_page: rpcPage,
        p_page_size: rpcPageSize,
        p_sort: sortMode,
        p_author_id: null,
        p_include_author_non_approved: includeUnapprovedForAuthor,
        p_search_query: searchQuery || null,
        p_tag_filter: tagFilter || null,
        p_following_user_ids:
          Array.isArray(followingUserIds) && followingUserIds.length ? followingUserIds : null,
        p_kind_filter: kindFilter || null,
      };

      let { data: rpcData, error: rpcError } = await withAbortSignal(
        supabase.rpc('list_forum_posts', rpcPayload),
        abortSignal,
      );
      if (rpcError && isMissingRpcFunctionError(rpcError, 'list_forum_posts')) {
        // 旧签名 RPC（无 p_kind_filter / p_tag_filter）降级：去掉新参数重试，
        // 并在客户端对结果补做内容类型过滤，保证筛选语义在旧库上不丢。
        const legacyPayload = { ...rpcPayload };
        delete legacyPayload.p_tag_filter;
        delete legacyPayload.p_kind_filter;
        const legacyResult = await withAbortSignal(
          supabase.rpc('list_forum_posts', legacyPayload),
          abortSignal,
        );
        let legacyRows = Array.isArray(legacyResult.data) ? legacyResult.data : [];
        if (tagFilter && Array.isArray(legacyRows)) {
          legacyRows = legacyRows.filter((row) => matchesForumTagFilter(row?.tag, tagFilter));
        }
        if (kindValues && Array.isArray(legacyRows)) {
          legacyRows = legacyRows.filter(
            (row) => rowKind(row) && kindValues.includes(rowKind(row)),
          );
        }
        rpcData = legacyRows;
        rpcError = legacyResult.error;
      }

      /* 'info'（资讯 = news + activity）在 RPC 侧没有单值参数 ⇒ 服务端不过滤，
         这里按 kindValues 补筛。代价是单页可能少于 p_limit：官方内容本身不多，
         实测可接受；若将来量大了，应该给 RPC 加「多值 kind」支持而不是放大 limit。 */
      if (clientOnly && Array.isArray(rpcData)) {
        rpcData = rpcData.filter((row) => kindValues.includes(rowKind(row)));
      }

      if (rpcError) {
        const fallbackReason = isMissingRpcFunctionError(rpcError, 'list_forum_posts')
          ? '缺少 list_forum_posts RPC，回退旧查询逻辑'
          : 'list_forum_posts RPC 调用失败，回退旧查询逻辑';
        logger.warn('forum-api', fallbackReason, rpcError);

        const statusFilter = 'status.is.null,status.eq.approved';
        let query = supabase.from('posts').select(postListSelect(Boolean(userId)));

        // 降级路径也要带上搜索词（旧行为：搜索被静默忽略 → 「搜了没反应」）
        query = query.or(statusFilter);
        const fallbackSearchOr = buildFallbackSearchOr(searchQuery);
        if (fallbackSearchOr) query = query.or(fallbackSearchOr);
        query = applyForumTagFilter(query, tagFilter);
        if (kindValues) query = query.in('post_kind', kindValues);
        if (Array.isArray(followingUserIds) && followingUserIds.length) {
          query = query.in('author_id', followingUserIds);
        }

        const { data, error } = await withAbortSignal(
          query.order('created_at', { ascending: false }).range(offset, offset + fallbackLimit - 1),
          abortSignal,
        );

        if (error) return { data: [], error };
        const formattedRows = normalizePostListRows(formatPosts(data || [], userId));
        const hasMore = shouldOverfetch
          ? formattedRows.length > normalizedPageSize
          : formattedRows.length >= normalizedPageSize;
        const pagedRows = shouldOverfetch
          ? formattedRows.slice(0, normalizedPageSize)
          : formattedRows;
        const nextCursor = buildNextPostCursor(pagedRows, hasMore);
        return { data: pagedRows, error: null, hasMore, nextCursor };
      }

      const safeRows = Array.isArray(rpcData) ? rpcData : [];
      const withLikeState = await attachLikedFlags(safeRows, userId);
      const normalizedRows = normalizePostListRows(
        withLikeState.slice(0, normalizedPageSize).map((row) => ({
          ...row,
          comment_count: Number(row.comment_count || 0),
          like_count: Number(row.like_count || 0),
          isLiked: typeof row.isLiked === 'boolean' ? row.isLiked : Boolean(row.is_liked),
          replies: normalizeRpcReplyPreview(row.replies),
          replies_has_more: Boolean(row.replies_has_more),
          replies_preloaded: Array.isArray(row.replies),
          // 快照与「当时的评论数」绑定：评论数变了就说明快照过期，卡片要重拉
          replies_snapshot_count: Number(row.comment_count || 0),
          search_excerpt: row.search_excerpt || null,
          hot_score: Number(row.hot_score || 0),
          search_rank: Number(row.search_rank || 0),
        })),
      );
      const rpcHasMore = safeRows.find((row) => typeof row?.has_more === 'boolean')?.has_more;
      const hasMore =
        typeof rpcHasMore === 'boolean' ? rpcHasMore : safeRows.length >= normalizedPageSize;
      const nextCursor = buildNextPostCursor(normalizedRows, hasMore);
      return { data: normalizedRows, error: null, hasMore, nextCursor };
    },
    // options.signal 交给 request-core：队列里未发出的请求可直接丢弃，
    // 重试前也会先判 signal.aborted（不拿已 abort 的 signal 再发一次）。
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: ['posts'],
      timeoutMs: 8000,
      retry: 1,
      signal: abortSignal,
    },
  );
}

/**
 * 单帖详情（详情页 / 横屏详情弹窗）。
 *
 * 2026-11-20：这条查询原先写在 `PostDetailMain.vue` 里直连 `posts`，绕过了
 * `executeRead` 的去重 / 超时 / 重试 —— 同一帖关掉再打开会各取一遍，
 * 而从列表点进来时列表那一行早在内存里。现在收口到这里。
 *
 * ⚠️ 缓存口径刻意是 **只做 in-flight 去重（`ttlMs` 不传 = 0）**：
 * 详情展示的点赞数 / 评论数是秒级会变的状态，挂 30s 的 `LIST_DATA`
 * 会让人看到过期计数，那属于数据新鲜度缺陷，不是提速。
 *
 * 可见性过滤与原实现逐字一致：普通用户看不到别人未过审的帖子，
 * 管理员不加过滤（保留审核入口）。
 */
export async function getPostDetail(postId, { currentUserId = null, isAdmin = false } = {}) {
  const safePostId = String(postId || '').trim();
  if (!safePostId) {
    return { ok: false, data: null, error: normalizeDbError({ message: '缺少帖子 ID' }) };
  }
  const viewerId = String(currentUserId || '').trim();
  const adminView = Boolean(isAdmin);

  return executeRead(
    'posts.getPostDetail',
    { postId: safePostId, viewerId, adminView },
    async () => {
      let query = supabase
        .from('posts')
        .select('*, author:author_id(avatar_url, avatar_frame_url)')
        .eq('id', safePostId);

      if (!adminView) {
        const statusFilter = viewerId
          ? `status.is.null,status.eq.approved,and(status.eq.limited,author_id.eq.${viewerId}),and(status.eq.rejected,author_id.eq.${viewerId})`
          : 'status.is.null,status.eq.approved';
        query = query.or(statusFilter);
      }

      const { data, error } = await query.single();
      return { data, error };
    },
    { timeoutMs: 8000, retry: 1 },
  );
}

export async function getForumTagStats() {
  const { data, error, ok } = await executeRead(
    'posts.getForumTagStats',
    {},
    async () => {
      const { data, error } = await supabase.rpc('get_forum_tag_stats');
      if (!error) return { data, error: null };

      if (!isMissingRpcFunctionError(error, 'get_forum_tag_stats')) {
        return { data: [], error };
      }

      const fallback = await supabase
        .from('posts')
        .select('tag')
        .eq('status', APPROVED_STATUS)
        .not('tag', 'is', null);
      if (fallback.error) return { data: [], error: fallback.error };

      const counts = new Map();
      for (const row of fallback.data || []) {
        const tag = normalizeForumTag(row?.tag);
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }

      return {
        data: [...counts.entries()].map(([tag, count]) => ({ tag, post_count: count })),
        error: null,
      };
    },
    { ttlMs: CACHE_TTL_LEVELS.STATIC_DATA, tags: ['posts'], timeoutMs: 8000, retry: 1 },
  );

  return { ok, data: Array.isArray(data) ? data : [], error: normalizeDbError(error) };
}

export async function getPostEngagementStats(postId) {
  const safePostId = String(postId || '').trim();
  if (!safePostId) {
    return {
      ok: false,
      data: { commentCount: 0, likeCount: 0 },
      error: normalizeDbError({ message: '缺少帖子 ID' }),
    };
  }

  const { data: counterRow, error: counterError } = await supabase
    .from('posts')
    .select('comment_count, like_count')
    .eq('id', safePostId)
    .single();

  if (!counterError && counterRow) {
    return {
      ok: true,
      data: {
        commentCount: Number(counterRow.comment_count || 0),
        likeCount: Number(counterRow.like_count || 0),
      },
      error: null,
    };
  }

  const [commentRes, likeRes] = await Promise.all([
    supabase
      .from('comments')
      .select('id', { count: 'exact', head: true })
      .eq('post_id', safePostId)
      .or('status.is.null,status.eq.approved'),
    supabase.from('likes').select('id', { count: 'exact', head: true }).eq('post_id', safePostId),
  ]);

  const error = commentRes.error || likeRes.error;
  return {
    ok: !error,
    data: {
      commentCount: Number(commentRes.count || 0),
      likeCount: Number(likeRes.count || 0),
    },
    error: normalizeDbError(error),
  };
}

export async function createPostWithImages(
  content,
  authorId,
  authorUsername,
  status = 'approved',
  title = '',
  images = [],
  tag = '',
  location = null,
  options = {},
) {
  /* 影集帖：同一条发帖链路，只多一份「每张照片的文字」（A 投影，图片仍是 forum_post_images）。
     两条 RPC 的差异只有「图数上限」与「album_entries 一列」，所以不另写一份函数 ——
     复制 150 行必然在标签回写 / 审核入队 / 孤儿清理这些边角上漂移。 */
  const albumEntries = Array.isArray(options?.albumEntries) ? options.albumEntries : [];
  const isAlbum = albumEntries.length > 0;
  /* 2026-12-03（plans/047）：上限按订阅档位由调用方传入（`options.maxImages`），
     这里只保证不超过平台天花板。不传时退回旧口径（图文=天花板、常规=Standard 的 6）。
     服务端 RPC 会再按档校验一次 —— 客户端这份只是提前给提示。 */
  const requestedMax = Number(options?.maxImages);
  const maxImages =
    requestedMax > 0
      ? Math.min(requestedMax, ALBUM_MAX_ENTRIES)
      : isAlbum
        ? ALBUM_MAX_ENTRIES
        : FORUM_IMAGE_MAX_COUNT;

  const safeImages = normalizeForumImages(images);
  const safeTag = normalizeForumTag(tag);
  if (safeImages.length > maxImages) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'FORUM_IMAGE_LIMIT',
        message: `本帖最多发布 ${maxImages} 张图片`,
      }),
    };
  }
  if (isAlbum) {
    const verdict = validateAlbumDraft({ entries: albumEntries, imageCount: safeImages.length });
    if (!verdict.ok) {
      return {
        ok: false,
        data: null,
        error: normalizeDbError({ code: verdict.code, message: verdict.message }),
      };
    }
  }

  const safeTitle = String(title || '').trim();
  const safeContent = String(content || '').trim();
  if (!safeTitle) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'EMPTY_POST_CONTENT',
        message: '请填写标题',
      }),
    };
  }

  const { authorId: resolvedAuthorId, authorUsername: resolvedAuthorUsername } =
    await resolvePostAuthorIdentity(authorId, authorUsername);

  if (!resolvedAuthorId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'NOT_AUTHENTICATED',
        message: '登录状态已失效，请重新登录后再发帖',
      }),
    };
  }

  const finalContent = `【${safeTitle}】\n${safeContent}`;
  const moderationInput = buildPostModerationInput(finalContent);
  const keywordModerationResult = runKeywordPrecheck(moderationInput, { scene: 'forum_post' });
  if (keywordModerationResult.status === REJECTED_STATUS) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'LOCAL_KEYWORD_BLOCK',
        message: keywordModerationResult.message || '命中高风险违禁词，已拒绝发布',
      }),
    };
  }

  const rpcPayload = {
    p_title: safeTitle,
    p_body: safeContent,
    p_author_username: resolvedAuthorUsername,
    p_images: toForumImageRpcPayload(safeImages),
    p_tag: safeTag || null,
    p_location_name: location?.name || null,
    p_location_lat: location?.lat ?? null,
    p_location_lng: location?.lng ?? null,
  };
  if (isAlbum) {
    rpcPayload.p_album_entries = toAlbumEntriesRpcPayload(albumEntries);
  }
  const submissionId = String(options?.submissionId || '').trim();
  const baseRpcName = isAlbum ? 'create_album_post_with_images' : 'create_forum_post_with_images';
  const rpcName = submissionId ? `${baseRpcName}_idempotent` : baseRpcName;
  const requestPayload = submissionId
    ? { ...rpcPayload, p_submission_id: submissionId }
    : rpcPayload;
  let { data, error } = await supabase.rpc(rpcName, requestPayload);
  /* 影集帖**不允许**降级成普通发帖：普通 RPC 单帖上限 6 张、也没有 album_entries，
     降级的结果是「10 张被打回」或「发出去变成普通帖、文字全丢」—— 两种都比报错更糟。
     所以这里只回报「需要执行迁移」，让用户去部署。 */
  if (isAlbum) {
    if (submissionId && error && isMissingRpcFunctionError(error, rpcName)) {
      ({ data, error } = await supabase.rpc(baseRpcName, rpcPayload));
    }
    if (error) {
      if (
        isMissingRpcFunctionError(error, baseRpcName) ||
        isMissingColumnError(error, 'album_entries')
      ) {
        return {
          ok: false,
          data: null,
          error: normalizeDbError({
            code: 'FORUM_ALBUM_MIGRATION_REQUIRED',
            message: '影集帖的数据库迁移尚未部署，请先执行最新 Supabase migration 后再试',
          }),
        };
      }
      return { ok: false, data: null, error: normalizeForumImagePostError(error) };
    }
  }
  if (!isAlbum && submissionId && error && isMissingRpcFunctionError(error, rpcName)) {
    // Deploy compatibility: existing installations still publish through the stable RPC.
    // 降级会失去幂等保护（网络超时重试可能重复发帖），必须留下可观测告警提醒尽快执行迁移
    logger.warn(
      'forum-api',
      '幂等发帖 RPC 未部署，已降级为普通 RPC（请尽快执行 2026081503 迁移）',
      {
        rpcName,
        submissionId,
      },
    );
    ({ data, error } = await supabase.rpc('create_forum_post_with_images', rpcPayload));
  }
  if (error && isMissingRpcFunctionError(error, 'create_forum_post_with_images')) {
    const legacyPayload = { ...rpcPayload };
    delete legacyPayload.p_tag;
    delete legacyPayload.p_location_name;
    delete legacyPayload.p_location_lat;
    delete legacyPayload.p_location_lng;
    const legacyResult = await supabase.rpc('create_forum_post_with_images', legacyPayload);
    data = legacyResult.data;
    error = legacyResult.error;
  }
  if (error) {
    if (isMissingRpcFunctionError(error, 'create_forum_post_with_images')) {
      return {
        ok: false,
        data: null,
        error: normalizeDbError({
          code: 'FORUM_IMAGE_MIGRATION_REQUIRED',
          message: '论坛图片发布功能的数据库迁移尚未部署，请先执行最新 Supabase migration 后再试',
        }),
      };
    }
    return { ok: false, data: null, error: normalizeForumImagePostError(error) };
  }

  const insertedPost = normalizePostRecord(data || {});
  const insertedPostId = String(insertedPost?.id || '').trim();
  if (!error && safeTag && insertedPostId && normalizeForumTag(insertedPost.tag) !== safeTag) {
    const { error: tagUpdateError } = await supabase
      .from('posts')
      .update({ tag: safeTag })
      .eq('id', insertedPostId)
      .eq('author_id', resolvedAuthorId);
    if (tagUpdateError) {
      logger.warn('forum-api', '图片帖标签回写失败', {
        postId: insertedPostId,
        tag: safeTag,
        error: tagUpdateError,
      });
    } else {
      insertedPost.tag = safeTag;
    }
  }

  invalidateByTags(['posts', 'profiles', 'boh-cloud']);
  // 发帖主流程仅等待核心 RPC；tag 回写、异步审核入队、pending 归属标记全部后台执行，
  // 减少 2~3 个串行 RTT，让「发帖成功」更快返回（失败均有日志/回退，不影响数据正确性）
  if (normalizeContentStatus(status) === APPROVED_STATUS && insertedPostId) {
    void schedulePostModeration({
      id: insertedPostId,
      author_id: resolvedAuthorId,
      content: finalContent,
    }).catch((err) =>
      logger.warn('forum-api', '帖子异步审核入队失败（后台重试由浏览器端兜底）', err),
    );
  }
  void markCloudinaryUploadsClaimed(safeImages)
    .then((claimResult) => {
      if (!claimResult.ok) {
        logger.warn('forum-api', '论坛图片 pending 归属标记失败', claimResult.error);
        const orphanPublicIds = cleanupOrphanedUploads(safeImages);
        if (orphanPublicIds.length > 0) {
          deleteCloudinaryAssetsByPublicIds(orphanPublicIds).then((cleanupResult) => {
            if (!cleanupResult.ok) {
              logger.warn('forum-api', '清理孤儿 Cloudinary 图片失败', cleanupResult.error);
            }
          });
        }
      }
    })
    .catch((err) => logger.warn('forum-api', '论坛图片 pending 归属标记异常', err));

  return { ok: true, data: [insertedPost], error: null };
}

/**
 * 创建影集帖。
 *
 * 与 `createPost` 的唯一差别是**带 `album_entries`**（篇内每张照片的标题/日期/地点/正文），
 * 实现复用同一条 `createPostWithImages` 链路 —— 图片上限、标签回写、异步审核、
 * Cloudinary pending 归属、孤儿清理全部共享，避免两套发帖路径在边角上漂移。
 *
 * `options.albumEntries` 形如 `[{ image_index, title, date, place, body }]`
 * （由 utils/forum-album.js 的 `toAlbumEntriesRpcPayload` 生成）。
 * 字体不参与发布：图文固定宋体（`ALBUM_FONT_STACK`），无可选项，也就没有要存的值。
 */
export async function createAlbumPost(
  content,
  authorId,
  authorUsername,
  status = 'approved',
  title = '',
  images = [],
  tag = '',
  location = null,
  options = {},
) {
  const albumEntries = Array.isArray(options?.albumEntries) ? options.albumEntries : [];
  /* 「每次发布可以写配文」⇒ 允许 entries 全空（只传图）。
     图是硬要求，由 validateAlbumDraft / 服务端 RPC 各自把关。 */
  if (!Array.isArray(images) || images.length < 1) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ code: 'NO_IMAGE', message: '影集至少需要一张照片' }),
    };
  }
  return createPostWithImages(
    content,
    authorId,
    authorUsername,
    status,
    title,
    images,
    tag,
    location,
    {
      ...options,
      albumEntries,
    },
  );
}

export async function createPost(
  content,
  authorId,
  authorUsername,
  status = 'approved',
  title = '',
  images = [],
  tag = '',
  location = null,
  options = {},
) {
  if (Array.isArray(images) && images.length > 0) {
    return createPostWithImages(
      content,
      authorId,
      authorUsername,
      status,
      title,
      images,
      tag,
      location,
      options,
    );
  }

  const safeTitle = String(title || '').trim();
  const safeContent = String(content || '').trim();
  const safeTag = normalizeForumTag(tag);
  const normalizedStatus = normalizeContentStatus(status);
  const finalContent =
    safeTitle && !/^【.*?】/.test(safeContent) ? `【${safeTitle}】\n${safeContent}` : safeContent;
  const postParts = splitPostContent(finalContent, safeTitle, safeTitle ? safeContent : '');

  if (!finalContent) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'EMPTY_POST_CONTENT',
        message: '帖子内容不能为空',
      }),
    };
  }

  const { authorId: resolvedAuthorId, authorUsername: resolvedAuthorUsername } =
    await resolvePostAuthorIdentity(authorId, authorUsername);

  if (!resolvedAuthorId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'NOT_AUTHENTICATED',
        message: '登录状态已失效，请重新登录后再发帖',
      }),
    };
  }

  const moderationInput = buildPostModerationInput(finalContent);
  const keywordModerationResult = runKeywordPrecheck(moderationInput, { scene: 'forum_post' });

  if (keywordModerationResult.status === REJECTED_STATUS) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'LOCAL_KEYWORD_BLOCK',
        message: keywordModerationResult.message || '命中高风险违禁词，已拒绝发布',
      }),
    };
  }

  const buildInsertPayload = (includeTag = true) => ({
    content: finalContent,
    title: postParts.title,
    body: postParts.body,
    author_id: resolvedAuthorId,
    author_username: resolvedAuthorUsername,
    status: normalizedStatus,
    ...(includeTag && safeTag ? { tag: safeTag } : {}),
    location_name: location?.name || null,
    location_lat: location?.lat ?? null,
    location_lng: location?.lng ?? null,
  });

  let { data, error } = await supabase
    .from('posts')
    .insert([buildInsertPayload(true)])
    .select();
  if (
    error &&
    safeTag &&
    /tag.+column|column.+tag|schema cache/i.test(String(error.message || ''))
  ) {
    const fallbackResult = await supabase
      .from('posts')
      .insert([buildInsertPayload(false)])
      .select();
    data = fallbackResult.data;
    error = fallbackResult.error;
  }
  const insertedPost = Array.isArray(data) ? data[0] : null;
  const insertedPostId = String(insertedPost?.id || '').trim();

  if (!error && Array.isArray(data) && data[0]?.id) {
    const inserted = data[0];
    const insertedStatus = String(inserted.status || '')
      .trim()
      .toLowerCase();
    if (!ALLOWED_CONTENT_STATUS.has(insertedStatus)) {
      const { error: normalizeError } = await supabase
        .from('posts')
        .update({ status: normalizedStatus })
        .eq('id', inserted.id)
        .eq('author_id', resolvedAuthorId);

      if (normalizeError) {
        logger.warn('forum-api', '帖子状态纠正失败', {
          postId: inserted.id,
          status: inserted.status,
          normalizeTo: normalizedStatus,
          error: normalizeError,
        });
      } else {
        inserted.status = normalizedStatus;
      }
    }
  }

  if (!error) {
    invalidateByTags(['posts', 'profiles']);
    if (normalizedStatus === APPROVED_STATUS && insertedPostId) {
      await schedulePostModeration({
        id: insertedPostId,
        author_id: resolvedAuthorId,
        content: finalContent,
      });
    }
  }
  return { ok: !error, data, error: normalizeDbError(error) };
}

export async function getForumPostDraft(userId) {
  const safeUserId = String(userId || '').trim();
  if (!safeUserId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'NOT_AUTHENTICATED',
        message: '登录后才能读取云端草稿',
      }),
    };
  }

  const { data, error } = await supabase
    .from('forum_post_drafts')
    .select('title, content, tag, updated_at')
    .eq('user_id', safeUserId)
    .maybeSingle();

  if (error) {
    return { ok: false, data: null, error: normalizeDbError(error) };
  }

  return { ok: true, data: normalizeForumDraftRecord(data), error: null };
}

export async function upsertForumPostDraft(userId, draft = {}) {
  const safeUserId = String(userId || '').trim();
  const title = String(draft.title || '');
  const content = String(draft.content || '');
  const tag = getEffectiveForumTag(draft.tag);

  if (!safeUserId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'NOT_AUTHENTICATED',
        message: '登录后才能保存云端草稿',
      }),
    };
  }

  if (!title.trim() && !content.trim()) {
    return deleteForumPostDraft(safeUserId);
  }

  const { data, error } = await supabase
    .from('forum_post_drafts')
    .upsert(
      {
        user_id: safeUserId,
        title,
        content,
        tag,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    .select('title, content, tag, updated_at')
    .single();

  if (error) {
    return { ok: false, data: null, error: normalizeDbError(error) };
  }

  return { ok: true, data: normalizeForumDraftRecord(data), error: null };
}

export async function deleteForumPostDraft(userId) {
  const safeUserId = String(userId || '').trim();
  if (!safeUserId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'NOT_AUTHENTICATED',
        message: '登录后才能删除云端草稿',
      }),
    };
  }

  /* 删除必须**核对影响行数**：PostgREST 的 delete 被 RLS 挡掉时**不报错**，只是
     0 行受影响 ⇒ 旧实现照样返回 ok:true，界面提示"已删除"，草稿却还在库里，
     下次打开原样回来（"删不掉的草稿"最隐蔽的一种形态）。 */
  const { data, error } = await supabase
    .from('forum_post_drafts')
    .delete()
    .eq('user_id', safeUserId)
    .select('user_id');

  if (error) {
    return { ok: false, data: null, error: normalizeDbError(error) };
  }

  if (Array.isArray(data) && data.length === 0) {
    // 0 行有两种可能：本来就没有草稿（正常），或行还在但被策略挡住（真失败）。
    // 只在后者报错，避免"没有草稿时删一次"被误判成失败。
    const { data: remaining, error: probeError } = await supabase
      .from('forum_post_drafts')
      .select('user_id')
      .eq('user_id', safeUserId)
      .maybeSingle();
    if (!probeError && remaining) {
      return {
        ok: false,
        data: null,
        error: normalizeDbError({
          code: 'DRAFT_DELETE_NO_ROWS',
          message: '草稿未能删除，请重试',
        }),
      };
    }
  }

  return { ok: true, data: null, error: null };
}

export async function deletePost(postId, userId, _userRole) {
  const safePostId = String(postId || '').trim();
  if (!safePostId) {
    return { ok: false, success: false, error: '帖子不存在' };
  }

  const [{ data: post, error: postError }, imageResult] = await Promise.all([
    supabase.from('posts').select('author_id').eq('id', safePostId).single(),
    getForumPostImages(safePostId),
  ]);

  if (postError) {
    return { ok: false, success: false, error: '帖子不存在' };
  }

  const actor = await resolveAuthoritativeForumActor(userId);
  if (!canMutateForumContent(actor, post.author_id)) {
    // roleResolved=false ⇒ 是「没查到身份」而不是「查到了但不够权限」。
    // 这时给「没有权限」是错层提示：管理员弱网下会被本地拦住却看到权限文案。
    return {
      ok: false,
      success: false,
      error: actor.roleResolved ? '没有权限删除此帖子' : '网络异常，暂时无法校验权限，请稍后重试',
    };
  }

  const { error: deleteError } = await supabase.from('posts').delete().eq('id', safePostId);
  if (deleteError) {
    const denied =
      deleteError.code === '42501' ||
      /permission|policy|authorized/i.test(String(deleteError.message || ''));
    return { ok: false, success: false, error: denied ? '没有权限删除此帖子' : '删除失败' };
  }

  const publicIds = (Array.isArray(imageResult?.data) ? imageResult.data : [])
    .map((image) => image.publicId)
    .filter(Boolean);
  if (publicIds.length > 0) {
    void deleteCloudinaryAssetsByPublicIds(publicIds).then((result) => {
      if (!result.ok) {
        logger.warn('forum-api', '删除帖子后清理 Cloudinary 图片失败（不阻断）', {
          postId: safePostId,
          error: result.error,
        });
      }
    });
  }

  invalidateByTags(['posts', 'comments', 'likes', 'notifications']);
  return { ok: true, success: true, error: null };
}

export async function getUserPosts(targetUserId, currentUserId = null, pagination = {}) {
  const { page, pageSize, offset, limit } = normalizePagination(pagination);
  const normalizedPageSize = Math.max(1, Number(pageSize || 10));
  const shouldOverfetch = Number(limit) > normalizedPageSize;
  const fallbackLimit = shouldOverfetch ? normalizedPageSize + 1 : normalizedPageSize;
  const sortMode = normalizeSortMode(pagination.sortMode || pagination.sort || 'latest');
  const searchQuery = String(pagination.searchQuery || '').trim();
  const tagFilter = normalizeForumTag(pagination.tag || pagination.tagFilter || '');
  const cursorMode = String(pagination.cursorMode || '')
    .trim()
    .toLowerCase();
  const cursorToken = String(pagination.cursor || '').trim();
  const abortSignal = pagination.signal;
  const parsedCursor = decodePostCursor(cursorToken);
  const useCursorMode =
    (cursorMode === 'keyset' || Boolean(parsedCursor)) && sortMode === 'latest' && !searchQuery;
  const includeUnapprovedForAuthor = Boolean(
    pagination.includeUnapprovedForAuthor !== undefined
      ? pagination.includeUnapprovedForAuthor
      : targetUserId && currentUserId && String(targetUserId) === String(currentUserId),
  );
  // 个人影集页：只要这个人的影集帖（is_album 生成列，见 2026111402 迁移）
  const albumOnly = Boolean(pagination.albumOnly);

  return executeRead(
    'posts.getUserPosts',
    {
      targetUserId,
      currentUserId,
      page,
      pageSize: normalizedPageSize,
      offset,
      limit,
      sortMode,
      searchQuery,
      tagFilter,
      includeUnapprovedForAuthor,
      cursorMode,
      cursorToken,
    },
    async () => {
      if (useCursorMode) {
        let query = supabase.from('posts').select(postListSelect(Boolean(currentUserId)));

        query = query
          .eq('author_id', targetUserId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(normalizedPageSize + 1);

        if (!(
          includeUnapprovedForAuthor && String(targetUserId || '') === String(currentUserId || '')
        )) {
          query = query.or('status.is.null,status.eq.approved');
        }

        query = applyForumTagFilter(query, tagFilter);
        if (albumOnly) query = query.eq('is_album', true);

        if (parsedCursor?.createdAt && parsedCursor?.id) {
          query = query.or(
            `created_at.lt.${parsedCursor.createdAt},and(created_at.eq.${parsedCursor.createdAt},id.lt.${parsedCursor.id})`,
          );
        }

        const { data, error } = await withAbortSignal(query, abortSignal);
        if (error) return { data: [], error };

        const formattedRows = normalizePostListRows(formatPosts(data || [], currentUserId));
        const hasMore = formattedRows.length > normalizedPageSize;
        const pagedRows = formattedRows.slice(0, normalizedPageSize);
        const nextCursor = buildNextPostCursor(pagedRows, hasMore);
        return { data: pagedRows, error: null, hasMore, nextCursor };
      }

      /* 个人影集 + 搜索：同 getPosts 的理由，RPC 返回体没有 album_entries，直接读表。 */
      if (albumOnly) {
        let albumQuery = supabase
          .from('posts')
          .select(postListSelect(Boolean(currentUserId)))
          .eq('author_id', targetUserId)
          .eq('is_album', true);
        if (!(
          includeUnapprovedForAuthor && String(targetUserId || '') === String(currentUserId || '')
        )) {
          albumQuery = albumQuery.or('status.is.null,status.eq.approved');
        }
        albumQuery = applyForumTagFilter(albumQuery, tagFilter);
        const albumSearchOr = buildFallbackSearchOr(searchQuery);
        if (albumSearchOr) albumQuery = albumQuery.or(albumSearchOr);

        const { data: albumData, error: albumError } = await withAbortSignal(
          albumQuery
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + fallbackLimit - 1),
          abortSignal,
        );
        if (albumError) return { data: [], error: albumError };

        const albumRows = normalizePostListRows(formatPosts(albumData || [], currentUserId));
        const albumHasMore = shouldOverfetch
          ? albumRows.length > normalizedPageSize
          : albumRows.length >= normalizedPageSize;
        const albumPageRows = shouldOverfetch ? albumRows.slice(0, normalizedPageSize) : albumRows;
        return {
          data: albumPageRows,
          error: null,
          hasMore: albumHasMore,
          nextCursor: buildNextPostCursor(albumPageRows, albumHasMore),
        };
      }

      const rpcPage = page;
      // list_forum_posts 采用 page + page_size 计算 offset，不能传递 overfetch limit（会导致翻页错位漏帖）。
      const rpcPageSize = normalizedPageSize;

      const rpcPayload = {
        p_page: rpcPage,
        p_page_size: rpcPageSize,
        p_sort: sortMode,
        p_author_id: targetUserId,
        p_include_author_non_approved: includeUnapprovedForAuthor,
        p_search_query: searchQuery || null,
        p_tag_filter: tagFilter || null,
      };

      let { data: rpcData, error: rpcError } = await withAbortSignal(
        supabase.rpc('list_forum_posts', rpcPayload),
        abortSignal,
      );
      if (rpcError && isMissingRpcFunctionError(rpcError, 'list_forum_posts')) {
        const legacyPayload = { ...rpcPayload };
        delete legacyPayload.p_tag_filter;
        const legacyResult = await withAbortSignal(
          supabase.rpc('list_forum_posts', legacyPayload),
          abortSignal,
        );
        rpcData =
          tagFilter && Array.isArray(legacyResult.data)
            ? legacyResult.data.filter((row) => matchesForumTagFilter(row?.tag, tagFilter))
            : legacyResult.data;
        rpcError = legacyResult.error;
      }
      if (rpcError) {
        const fallbackReason = isMissingRpcFunctionError(rpcError, 'list_forum_posts')
          ? '缺少 list_forum_posts RPC，用户帖子查询回退旧逻辑'
          : 'list_forum_posts RPC 调用失败，用户帖子查询回退旧逻辑';
        logger.warn('forum-api', fallbackReason, rpcError);

        let query = supabase.from('posts').select(postListSelect(Boolean(currentUserId)));

        /* 降级路径也要带搜索词（.or 是追加语义，两个条件由 PostgREST 按 AND 组合） */
        if (!(
          includeUnapprovedForAuthor && String(targetUserId || '') === String(currentUserId || '')
        )) {
          query = query.or(FALLBACK_STATUS_FILTER);
        }
        const fallbackSearchOr = buildFallbackSearchOr(searchQuery);
        if (fallbackSearchOr) query = query.or(fallbackSearchOr);
        query = applyForumTagFilter(query, tagFilter);

        const { data, error } = await withAbortSignal(
          query
            .eq('author_id', targetUserId)
            .order('created_at', { ascending: false })
            .range(offset, offset + fallbackLimit - 1),
          abortSignal,
        );

        if (error) return { data: [], error };
        const formattedRows = normalizePostListRows(formatPosts(data || [], currentUserId));
        const hasMore = shouldOverfetch
          ? formattedRows.length > normalizedPageSize
          : formattedRows.length >= normalizedPageSize;
        const pagedRows = shouldOverfetch
          ? formattedRows.slice(0, normalizedPageSize)
          : formattedRows;
        const nextCursor = buildNextPostCursor(pagedRows, hasMore);
        return { data: pagedRows, error: null, hasMore, nextCursor };
      }

      const safeRows = Array.isArray(rpcData) ? rpcData : [];
      const withLikeState = await attachLikedFlags(safeRows, currentUserId);
      const normalizedRows = normalizePostListRows(
        withLikeState.slice(0, normalizedPageSize).map((row) => ({
          ...row,
          comment_count: Number(row.comment_count || 0),
          like_count: Number(row.like_count || 0),
          isLiked: typeof row.isLiked === 'boolean' ? row.isLiked : Boolean(row.is_liked),
          replies: normalizeRpcReplyPreview(row.replies),
          replies_has_more: Boolean(row.replies_has_more),
          replies_preloaded: Array.isArray(row.replies),
          replies_snapshot_count: Number(row.comment_count || 0),
          search_excerpt: row.search_excerpt || null,
          hot_score: Number(row.hot_score || 0),
          search_rank: Number(row.search_rank || 0),
        })),
      );
      const rpcHasMore = safeRows.find((row) => typeof row?.has_more === 'boolean')?.has_more;
      const hasMore =
        typeof rpcHasMore === 'boolean' ? rpcHasMore : safeRows.length >= normalizedPageSize;
      const nextCursor = buildNextPostCursor(normalizedRows, hasMore);
      return { data: normalizedRows, error: null, hasMore, nextCursor };
    },
    // 同 getPosts：signal 交给 request-core 管队列与重试的取消
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: ['posts', `posts:user:${targetUserId}`],
      timeoutMs: 8000,
      retry: 1,
      signal: abortSignal,
    },
  );
}

export async function updatePost(postId, content, userId, _userRole, title = '') {
  const safeTitle = String(title || '').trim();
  const safeBody = String(content || '').trim();
  const safeContent = safeTitle ? `【${safeTitle}】\n${safeBody}` : safeBody;
  if (!safeTitle && !safeBody) {
    return { ok: false, success: false, error: '帖子内容不能为空' };
  }
  // 正文允许为空（与带图帖发布规则一致），仅要求标题或正文至少一项

  const { data: post, error: postError } = await supabase
    .from('posts')
    .select('author_id, status')
    .eq('id', postId)
    .single();

  if (postError) {
    return { ok: false, success: false, error: '帖子不存在' };
  }

  const actor = await resolveAuthoritativeForumActor(userId);
  if (!canMutateForumContent(actor, post.author_id)) {
    return {
      ok: false,
      success: false,
      error: actor.roleResolved ? '没有权限编辑此帖子' : '网络异常，暂时无法校验权限，请稍后重试',
    };
  }

  const moderationInput = buildPostModerationInput(safeContent);
  const keywordModerationResult = runKeywordPrecheck(moderationInput, { scene: 'forum_post' });
  if (keywordModerationResult.status === REJECTED_STATUS) {
    return {
      ok: false,
      success: false,
      error: keywordModerationResult.message || '命中高风险违禁词，已拒绝保存',
    };
  }

  const postParts = splitPostContent(safeContent, safeTitle, safeTitle ? safeBody : '');
  const currentStatus = normalizeContentStatus(post.status, APPROVED_STATUS);
  const now = new Date().toISOString();
  const updateData = {
    content: safeContent,
    title: postParts.title,
    body: postParts.body,
    // Client-provided roles must never promote content. Admin moderation uses
    // a server-side RPC; ordinary edits preserve the current status.
    status: currentStatus,
    updated_at: now,
    // 界面「已编辑 · 时间」的唯一数据源（2026-10-29）。
    // 与 updated_at 分开：updated_at 还会被状态流转/统计类更新改写，
    // 用它做「已编辑」标记会让大量从未编辑过的帖子也冒出编辑标记。
    edited_at: now,
  };
  let { error: updateError } = await supabase.from('posts').update(updateData).eq('id', postId);

  // 迁移 2026102908 未应用时 edited_at 列不存在（PostgREST 报 42703 / undefined_column）。
  // 前端是 CI 自动部署、迁移要人工 apply，顺序不可控 ⇒ **不能让编辑功能为此挂掉**。
  // 去掉该字段重试一次：编辑照常保存，只是这次没有「已编辑」标记。
  if (updateError && isMissingColumnError(updateError, 'edited_at')) {
    logger.warn(
      'forum-api',
      'posts.edited_at 列不存在，降级为不写编辑标记（请应用迁移 2026102908）',
    );
    const { edited_at: _ignored, ...fallbackData } = updateData;
    ({ error: updateError } = await supabase.from('posts').update(fallbackData).eq('id', postId));
  }

  if (updateError) {
    logger.error('forum-api', '更新帖子失败', updateError);
    const denied =
      updateError.code === '42501' ||
      /permission|policy|authorized/i.test(String(updateError.message || ''));
    return {
      ok: false,
      success: false,
      error: denied ? '没有权限编辑此帖子' : `更新失败: ${updateError.message}`,
    };
  }

  await schedulePostModeration({
    id: postId,
    author_id: post.author_id,
    content: safeContent,
  });

  invalidateByTags(['posts', 'comments', 'notifications']);
  return { ok: true, success: true, error: null };
}

/**
 * 帖子编辑：更新帖子的图片集合（删除被移除的旧图、插入新图、按传入顺序重排）。
 * images 元素格式：
 *  - 保留的旧图：{ id: '<forum_post_images.id>' }
 *  - 新图：{ url, publicId, width, height, format, moderationScore, moderationReason }
 * 通过 security definer RPC update_forum_post_images 完成（表级增删改仅 service_role 可用）。
 */
export async function updateForumPostImages(postId, images = []) {
  const safePostId = String(postId || '').trim();
  const safeImages = Array.isArray(images) ? images : [];
  if (!safePostId) {
    return { ok: false, data: null, error: normalizeDbError({ message: '缺少帖子 ID' }) };
  }

  try {
    const { data, error } = await supabase.rpc('update_forum_post_images', {
      p_post_id: safePostId,
      p_images: safeImages,
    });

    if (error) {
      logger.warn('forum-api', '更新帖子图片失败', { postId: safePostId, error });
      const message = String(error.message || '').trim();
      // RPC 未部署时给出可操作的降级提示
      if (isMissingRpcFunctionError(error, 'update_forum_post_images')) {
        return {
          ok: false,
          data: null,
          error: normalizeDbError({
            code: 'FORUM_IMAGE_MIGRATION_REQUIRED',
            message: '帖子图片编辑的数据库迁移尚未部署，请先执行最新 Supabase migration 后再试',
          }),
        };
      }
      // 拆出业务错误码与用户可读文案（RPC 内以 "CODE:message" 抛出）
      const colonIndex = message.indexOf(':');
      if (colonIndex > 0) {
        const code = message.slice(0, colonIndex).trim();
        return {
          ok: false,
          data: null,
          error: normalizeDbError({
            code,
            message: message.slice(colonIndex + 1).trim() || message,
          }),
        };
      }
      return { ok: false, data: null, error: normalizeDbError(error) };
    }

    invalidateByTags(['posts', 'comments', 'notifications', 'boh-cloud']);
    return { ok: true, data, error: null };
  } catch (error) {
    logger.error('forum-api', '更新帖子图片异常', error);
    return { ok: false, data: null, error: normalizeDbError(error) };
  }
}

/**
 * 标记「两级审核都没裁决就放行」的图片为待后台复审。
 *
 * 为什么单独一步而不是随发帖一起写：create_forum_post_with_images 以线上
 * pg_get_functiondef 为基线维护（300+ 行），为一个附加标记去重写它风险远大于收益。
 *
 * 调用时机：发帖/编辑成功后。失败不阻塞发布（图已经可见），只记日志。
 */
export async function markForumImagesPendingRecheck(postId, publicIds = []) {
  const safePostId = String(postId || '').trim();
  const ids = (Array.isArray(publicIds) ? publicIds : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean);
  if (!safePostId) return { ok: false, count: 0, error: null };

  try {
    const { data, error } = await supabase.rpc('mark_forum_images_pending_recheck', {
      p_post_id: safePostId,
      p_public_ids: ids,
    });
    if (error) {
      // 迁移未部署属于预期内的降级场景：不打扰用户，只是这次没有复审
      if (!isMissingRpcFunctionError(error, 'mark_forum_images_pending_recheck')) {
        logger.warn('forum-api', '标记图片待复审失败', { postId: safePostId, error });
      }
      return { ok: false, count: 0, error: normalizeDbError(error) };
    }
    return { ok: true, count: Number(data || 0), error: null };
  } catch (error) {
    logger.warn('forum-api', '标记图片待复审异常', { postId: safePostId, error });
    return { ok: false, count: 0, error: normalizeDbError(error) };
  }
}

/**
 * 入队图片异步复审（服务端 forum-async-worker 处理，约 6 分钟内给裁决）。
 *
 * 与 markForumImagesPendingRecheck 分开调用：标记是「哪些图要复审」，
 * 入队是「什么时候复审」。两者任一失败都不该阻断发布 —— 图片此刻已可见，
 * 最坏结果只是这张图这一轮没被复审。
 */
export async function enqueueForumImageRecheck(postId, delaySeconds = 30) {
  const safePostId = String(postId || '').trim();
  if (!safePostId) return { ok: false, jobId: null, error: null };
  try {
    const { data, error } = await supabase.rpc('enqueue_forum_image_recheck', {
      p_post_id: safePostId,
      p_delay_seconds: Math.max(0, Math.min(3600, Number(delaySeconds) || 0)),
    });
    if (error) {
      if (!isMissingRpcFunctionError(error, 'enqueue_forum_image_recheck')) {
        logger.warn('forum-api', '图片复审入队失败', { postId: safePostId, error });
      }
      return { ok: false, jobId: null, error: normalizeDbError(error) };
    }
    return { ok: true, jobId: data || null, error: null };
  } catch (error) {
    logger.warn('forum-api', '图片复审入队异常', { postId: safePostId, error });
    return { ok: false, jobId: null, error: normalizeDbError(error) };
  }
}

export async function retryPostModeration(postId, userId) {
  const safePostId = String(postId || '').trim();
  if (!safePostId || !userId) {
    return { ok: false, resultStatus: null, error: normalizeDbError({ message: '参数不完整' }) };
  }

  const { data: post, error: postError } = await supabase
    .from('posts')
    .select('id, content, author_id')
    .eq('id', safePostId)
    .single();

  if (postError || !post) {
    return {
      ok: false,
      resultStatus: null,
      error: normalizeDbError(postError || { message: '帖子不存在' }),
    };
  }

  // 与 deletePost / updatePost 一致：身份以服务端为准，不信调用方传的 userId。
  // ⚠️ 但这里**不能**用 canMutateForumContent（不认角色）：下面那次 update 仍然按
  // `.eq('author_id', userId)` 收口，把管理员放进来只会得到「更新 0 行 + 返回 ok:true」
  // 的假成功 —— 比直接拒绝更糟。要开管理员能力，得连 update 的收口一起改。
  const actor = await resolveAuthoritativeForumActor(userId);
  if (!actor.userId || String(post.author_id || '') !== actor.userId) {
    return {
      ok: false,
      resultStatus: null,
      error: normalizeDbError({ message: '没有权限重试该帖子', code: 'NO_PERMISSION' }),
    };
  }

  const moderationInput = buildPostModerationInput(post.content);
  const result = await runSyncStrictModeration(moderationInput, { scene: 'forum_post' });
  const nextStatus = result.status === 'approved' ? APPROVED_STATUS : REJECTED_STATUS;

  const { error: updateError } = await supabase
    .from('posts')
    .update({
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', safePostId)
    .eq('author_id', userId);

  if (updateError) {
    return { ok: false, resultStatus: null, error: normalizeDbError(updateError) };
  }

  invalidateByTags(['posts', 'comments', 'notifications']);
  return {
    ok: true,
    resultStatus: result.status === 'approved' ? 'approved' : 'rejected',
    data: { postId: safePostId, status: nextStatus },
    error: null,
  };
}

export async function getWeeklyCheckinStatus(userId = null) {
  let resolvedUserId = String(userId || '').trim();
  if (!resolvedUserId) {
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (!authError) {
        resolvedUserId = String(authData?.user?.id || '').trim();
      }
    } catch (_error) {
      resolvedUserId = '';
    }
  }

  const { data, error, ok } = await executeRead(
    'forum.getWeeklyCheckinStatus',
    { userId: resolvedUserId || 'anonymous' },
    async () => {
      const { data, error } = await supabase.rpc('get_weekly_checkin_status');
      if (error) return { data: null, error };
      const normalized = normalizeWeeklyCheckinPayload(data);
      const enriched = await enrichWeeklyCheckinStatusFallback(normalized, resolvedUserId);
      return { data: enriched, error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.REALTIME,
      tags: ['weekly-checkin', `weekly-checkin:user:${resolvedUserId || 'anonymous'}`, 'profiles'],
      timeoutMs: 8000,
      retry: 0,
    },
  );

  const normalized = data || normalizeWeeklyCheckinPayload();
  // RPC 传输成功 ≠ 业务成功：get_weekly_checkin_status 在未登录时返回
  // {ok:false, message:'NOT_AUTHENTICATED'}（HTTP 200、无 error）。若不把它反映到 ok，
  // 调用方的「失败就早退」守卫会失效，转而拿一份全默认值去覆盖本地状态 —— 余额因此被清零。
  const businessOk = normalized.ok !== false;

  return {
    ok: Boolean(ok) && businessOk,
    data: normalized,
    error: error
      ? normalizeDbError(error)
      : businessOk
        ? null
        : new Error(normalized.message || 'CHECKIN_STATUS_UNAVAILABLE'),
  };
}

export async function submitWeeklyCheckin() {
  const { data, error } = await supabase.rpc('submit_weekly_checkin');
  if (error) {
    return {
      ok: false,
      alreadySigned: false,
      data: normalizeWeeklyCheckinPayload(),
      error: normalizeDbError(error),
    };
  }

  const normalized = normalizeWeeklyCheckinPayload(data);

  // 传输成功 ≠ 签到成功：后端在「本周已签到」「未登录」时返回
  // {ok:false, message:'ALREADY_SIGNED_THIS_WEEK'|'NOT_AUTHENTICATED'}（HTTP 200、无 error）。
  // 旧实现只判 transport error，会把它当成功返回 —— 调用方于是弹「签到成功」，
  // 而 hasSignedThisWeek 仍是 false → 按钮永远可点（表现为「可以一直签到」）。
  if (!normalized.ok) {
    return {
      ok: false,
      alreadySigned: normalized.alreadySigned,
      data: normalized,
      error: new Error(normalized.message || 'CHECKIN_REJECTED'),
    };
  }

  invalidateByTags(['weekly-checkin', 'profiles']);
  return { ok: true, alreadySigned: false, data: normalized, error: null };
}

/**
 * 发帖有奖：帖子发布成功后调用，按“当前进行中”的活动发放积分。
 * 返回 { ok, awarded, currentPoints, alreadyClaimed, skipped, reason, message }
 * - 无进行中活动 / 已达上限 / 已领过：awarded=0，不影响发帖主流程
 * - 成功：awarded>0 且 currentPoints 为新余额
 */
export async function claimPostPublishReward(supabaseClient, postId) {
  const safePostId = String(postId || '').trim();
  if (!safePostId) {
    return { ok: false, awarded: 0, error: new Error('缺少帖子 ID') };
  }
  try {
    const { data, error } = await supabaseClient.rpc('grant_post_publish_reward', {
      p_post_id: safePostId,
    });
    if (error) {
      logger.warn('forum-api', '发帖奖励发放失败', { postId: safePostId, error });
      return { ok: false, awarded: 0, error: normalizeDbError(error) };
    }
    const safe = data && typeof data === 'object' ? data : {};
    return {
      ok: Boolean(safe.ok),
      awarded: Number(safe.awarded || 0),
      // 同 normalizeWeeklyCheckinPayload：缺字段时给 null，不要用 0 冒充真实余额。
      // 注意不能写成 Number.isFinite(Number(x))：Number(null) === 0 会让「缺失」蒙混过关。
      currentPoints: toNullableNumber(safe.current_points),
      alreadyClaimed: Boolean(safe.already_claimed),
      skipped: Boolean(safe.skipped),
      reason: safe.reason || '',
      campaignTitle: safe.campaign_title || '',
      message: safe.message || '',
    };
  } catch (err) {
    logger.error('forum-api', 'claimPostPublishReward 异常', err);
    return { ok: false, awarded: 0, error: err };
  }
}

/**
 * 查询当前进行中的“发帖有奖”活动，供论坛发帖区横幅展示。
 * 返回 { id, title, pointsPerPost, endAt } 或 null。
 */
export async function getActivePostReward(supabaseClient) {
  try {
    const { data, error } = await supabaseClient.rpc('get_active_post_reward');
    if (error) {
      logger.warn('forum-api', '查询进行中发帖活动失败', error);
      return null;
    }
    if (!data || typeof data !== 'object') return null;
    return {
      id: data.id,
      title: data.title || '',
      pointsPerPost: Number(data.pointsPerPost || 0),
      endAt: data.endAt || null,
    };
  } catch (err) {
    logger.error('forum-api', 'getActivePostReward 异常', err);
    return null;
  }
}

/**
 * 只回写帖子 tag（updatePost 不处理 tag）。
 * 权限靠 eq author_id 收口：非作者本人更新不到任何行。
 */
export async function updateForumPostTag(postId, authorId, tag) {
  const safeId = String(postId || '').trim();
  const safeAuthor = String(authorId || '').trim();
  const safeTag = String(tag || '').trim();
  if (!safeId || !safeAuthor || !safeTag) return { error: null };
  const { error } = await supabase
    .from('posts')
    .update({ tag: safeTag })
    .eq('id', safeId)
    .eq('author_id', safeAuthor);
  return { error };
}
