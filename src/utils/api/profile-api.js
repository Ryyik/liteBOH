import { supabase } from '../supabase-client.js';
import { executeRead, normalizeDbError, invalidateByTags } from '../request-core.js';
import { CACHE_TTL_LEVELS } from '../cache-strategy.js';
import { logger } from '../logger.js';
import { getForumPostParts } from '../forum-post-format.js';
import { getCloudinaryTransformedUrl } from '../cloudinary-client.js';
import {
  UNIFIED_APPROVED_STATUS,
  UNIFIED_REJECTED_STATUS,
  runKeywordPrecheck,
  runAsyncRelaxedModeration,
  writeModerationAuditLog,
  isMissingDbColumnError,
} from '../unified-content-moderation.js';

const CONTENT_STATUS_FILTER = 'status.is.null,status.eq.approved';
const IMPRESSION_ASYNC_MODERATION_TIMEOUT_MS = 45000;
const PROFILE_POST_IMAGE_TRANSFORM = 'f_auto,q_auto:good,c_fill,w_720,h_540';

function normalizePageArgs(options = {}) {
  const hasPagingOption =
    Object.prototype.hasOwnProperty.call(options || {}, 'page') ||
    Object.prototype.hasOwnProperty.call(options || {}, 'pageSize');

  if (!hasPagingOption) {
    return { enabled: false, page: 1, pageSize: 20, from: 0, to: 19 };
  }

  const safePage = Number.isFinite(options.page) ? Math.max(1, Math.trunc(options.page)) : 1;
  const safePageSize = Number.isFinite(options.pageSize)
    ? Math.min(100, Math.max(1, Math.trunc(options.pageSize)))
    : 20;
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  return { enabled: true, page: safePage, pageSize: safePageSize, from, to };
}

function normalizeProfileCommentRows(rows = []) {
  return (Array.isArray(rows) ? rows : []).map((comment) => {
    const postParts = comment?.post ? getForumPostParts(comment.post) : { title: '', body: '' };
    return {
      ...comment,
      post: comment?.post
        ? {
            ...comment.post,
            title: postParts.title,
            content: postParts.body,
          }
        : comment?.post,
    };
  });
}

function normalizeProfilePostImages(images = []) {
  return (Array.isArray(images) ? images : [])
    .filter((image) => String(image?.moderation_status || 'approved') === UNIFIED_APPROVED_STATUS)
    .map((image) => {
      const originalUrl = String(image?.url || image?.original_url || '').trim();
      if (!originalUrl) return null;
      return {
        id: String(image?.id || '').trim(),
        url: getCloudinaryTransformedUrl(originalUrl, PROFILE_POST_IMAGE_TRANSFORM),
        originalUrl,
        publicId: String(image?.public_id || image?.publicId || '').trim(),
        width: Number(image?.width || 0),
        height: Number(image?.height || 0),
        format: String(image?.format || '').trim(),
        sortOrder: Number(image?.sort_order ?? image?.sortOrder ?? 0) || 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
}

function getProfilePostCoverFromImages(post = {}, images = []) {
  const firstImage = images[0] || null;
  if (firstImage?.url) return firstImage.url;

  const coverUrl = String(post.cover_image_url || '').trim();
  return coverUrl ? getCloudinaryTransformedUrl(coverUrl, PROFILE_POST_IMAGE_TRANSFORM) : '';
}

export async function getUserImpressions(targetId, options = {}) {
  const paging = normalizePageArgs(options);
  return executeRead(
    'impressions.getUserImpressions',
    { targetId, page: paging.page, pageSize: paging.pageSize, paging: paging.enabled },
    async () => {
      let query = supabase
        .from('user_impressions')
        .select(
          `
          id,
          content,
          created_at,
          author_id,
          target_id,
          moderation_status,
          moderation_reason,
          author:author_id(username, avatar_url)
        `,
        )
        .eq('target_id', targetId)
        .eq('moderation_status', UNIFIED_APPROVED_STATUS)
        .order('created_at', { ascending: false });

      if (paging.enabled) {
        query = query.range(paging.from, paging.to);
      }

      let result = await query;
      if (!result.error) return result;

      if (!isMissingDbColumnError(result.error, 'moderation_status')) {
        return result;
      }

      logger.warn('profile-api', 'user_impressions 缺少审核列，读取降级为旧版兼容', {
        error: result.error,
      });
      let fallbackQuery = supabase
        .from('user_impressions')
        .select(
          `
          id,
          content,
          created_at,
          author_id,
          target_id,
          author:author_id(username, avatar_url)
        `,
        )
        .eq('target_id', targetId)
        .order('created_at', { ascending: false });

      if (paging.enabled) {
        fallbackQuery = fallbackQuery.range(paging.from, paging.to);
      }

      result = await fallbackQuery;
      return result;
    },
    {
      ttlMs: CACHE_TTL_LEVELS.USER_DATA,
      tags: ['impressions', `impressions:target:${targetId}`],
      timeoutMs: 8000,
      retry: 1,
    },
  );
}

/**
 * 印象总数 —— 他人空间「印象」tab 上的数字。
 *
 * 与 getCommentsCountByUsername 同一个理由：tab 上原先显示 `impressions.length`，
 * 那是「已加载的那一页」，而 ensureActiveTabData() 只加载当前 tab ⇒ 不点开永远是 0。
 * 过滤链对齐 getUserImpressions：target_id + moderation_status=approved
 * （线上缺审核列时列表会降级为不过滤，此时计数按 approved 会偏小 —— 属已知降级，
 *  该列已由迁移补齐，这里不再复制整套降级逻辑）。
 */
export async function getUserImpressionsCount(targetId) {
  const safeTargetId = String(targetId || '').trim();
  if (!safeTargetId) return { count: 0, error: null };

  // 原始 error 对象要原样透传给调用方（签名/错误语义不变）；成功结果按
  // LIST_DATA 缓存，写入/删除印象走 invalidateByTags(['impressions']) 失效。
  let rawError = null;
  const result = await executeRead(
    'impressions.getUserImpressionsCount',
    { targetId: safeTargetId },
    async () => {
      const { count, error } = await supabase
        .from('user_impressions')
        .select('id', { count: 'exact', head: true })
        .eq('target_id', safeTargetId)
        .eq('moderation_status', UNIFIED_APPROVED_STATUS);
      rawError = error || null;
      if (error) return { data: null, error };
      return { data: { count: count ?? 0 }, error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: ['impressions', `impressions:target:${safeTargetId}`],
      timeoutMs: 8000,
      retry: 1,
    },
  );

  if (result.ok) return { count: result.data?.count ?? 0, error: null };
  return { count: null, error: rawError || result.error };
}

function buildImpressionModerationInput(content = '') {
  const safeContent = String(content || '').trim();
  return `正文：${safeContent}`;
}

async function updateImpressionModerationDecision(impressionId, status, reason = '') {
  const safeId = String(impressionId || '').trim();
  if (!safeId) return;
  const normalizedStatus =
    status === UNIFIED_REJECTED_STATUS ? UNIFIED_REJECTED_STATUS : UNIFIED_APPROVED_STATUS;
  const payload = {
    moderation_status: normalizedStatus,
    moderation_reason:
      normalizedStatus === UNIFIED_APPROVED_STATUS ? null : String(reason || '').trim() || null,
  };

  let result = await supabase
    .from('user_impressions')
    .update(payload)
    .eq('id', safeId)
    .eq('moderation_status', UNIFIED_APPROVED_STATUS);

  if (!result.error) return;
  if (!isMissingDbColumnError(result.error, 'moderation_status')) return;

  logger.warn('profile-api', 'user_impressions 缺少审核列，跳过异步回写', {
    error: result.error,
    impressionId: safeId,
  });
}

async function scheduleImpressionModeration(impression = {}) {
  const impressionId = String(impression?.id || '').trim();
  const authorId = String(impression?.author_id || '').trim();
  const content = String(impression?.content || '').trim();
  if (!impressionId || !authorId || !content) return;

  try {
    const moderationInput = buildImpressionModerationInput(content);
    const moderationResult = await runAsyncRelaxedModeration(moderationInput, {
      scene: 'user_impression',
      timeoutMs: IMPRESSION_ASYNC_MODERATION_TIMEOUT_MS,
    });

    await writeModerationAuditLog({
      targetId: impressionId,
      targetType: 'impression',
      result: moderationResult,
      moderatorId: null,
    });

    if (moderationResult.status !== UNIFIED_REJECTED_STATUS) return;

    await updateImpressionModerationDecision(
      impressionId,
      UNIFIED_REJECTED_STATUS,
      moderationResult.message || moderationResult.reason || '内容审查未通过',
    );
    invalidateByTags(['impressions', `impressions:target:${impression.target_id || ''}`]);
  } catch (error) {
    logger.warn('profile-api', '异步印象审查失败（不阻断）', { impressionId, authorId, error });
  }
}

export async function addUserImpression(authorId, targetId, content) {
  const safeContent = String(content || '').trim();
  const moderationInput = buildImpressionModerationInput(safeContent);
  const keywordCheckResult = runKeywordPrecheck(moderationInput, { scene: 'user_impression' });
  if (keywordCheckResult.status === UNIFIED_REJECTED_STATUS) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({
        code: 'LOCAL_KEYWORD_BLOCK',
        message: keywordCheckResult.message || '命中高风险违禁词，已拒绝发布',
      }),
    };
  }

  // 表有 UNIQUE (author_id, target_id)：一人对同一目标仅一条印象。
  // 重复填写 = 覆盖更新（upsert），并刷新 created_at 让新印象排序到最前；
  // 通知触发器为 AFTER INSERT，冲突走 UPDATE 路径不会重复发通知。
  const nowIso = new Date().toISOString();
  const enhancedPayload = [
    {
      author_id: authorId,
      target_id: targetId,
      content: safeContent,
      moderation_status: UNIFIED_APPROVED_STATUS,
      moderation_reason: null,
      created_at: nowIso,
    },
  ];
  const legacyPayload = [
    { author_id: authorId, target_id: targetId, content: safeContent, created_at: nowIso },
  ];

  let { data, error } = await supabase
    .from('user_impressions')
    .upsert(enhancedPayload, { onConflict: 'author_id,target_id' })
    .select();

  if (error && isMissingDbColumnError(error, 'moderation_status')) {
    logger.warn('profile-api', 'user_impressions 缺少审核列，写入降级为旧版兼容', { error });
    const fallbackResult = await supabase
      .from('user_impressions')
      .upsert(legacyPayload, { onConflict: 'author_id,target_id' })
      .select();
    data = fallbackResult.data;
    error = fallbackResult.error;
  }

  if (error) return { ok: false, data, error: normalizeDbError(error) };

  const inserted = Array.isArray(data) ? data[0] : null;
  const insertedImpressionId = String(inserted?.id || '').trim();
  if (insertedImpressionId) {
    void scheduleImpressionModeration({
      id: insertedImpressionId,
      author_id: authorId,
      target_id: targetId,
      content: safeContent,
    });
  }

  // 通知由数据库触发器 create_impression_notification() 自动创建（security definer 绕过 RLS）
  // 客户端无需再手动调用 createNotification

  invalidateByTags(['impressions', 'notifications']);
  return { ok: true, data, error: null };
}

export async function deleteUserImpression(impressionId, currentUserId) {
  const { data: impression, error: fetchError } = await supabase
    .from('user_impressions')
    .select('author_id, target_id')
    .eq('id', impressionId)
    .single();

  if (fetchError) {
    return { ok: false, error: normalizeDbError(fetchError) };
  }

  if (impression.author_id !== currentUserId && impression.target_id !== currentUserId) {
    return {
      ok: false,
      error: normalizeDbError({ message: '没有权限删除此印象', code: 'NO_PERMISSION' }),
    };
  }

  const { error } = await supabase.from('user_impressions').delete().eq('id', impressionId);

  if (!error) invalidateByTags(['impressions', 'notifications']);
  return { ok: !error, error: normalizeDbError(error) };
}

/**
 * 读取当前用户「资料卡」真实配置快照（升级礼弹窗用）：
 * 直查 profiles 最新一行（不走 executeRead 旧缓存，保证刚改的个签/背景/头像框立刻可见），
 * 并并行取粉丝/关注/发帖计数。失败由调用方回退 userInfo 缓存兜底。
 */
export async function getProfileCardSnapshot(userId) {
  const uid = String(userId || '').trim();
  if (!uid) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ message: '用户 ID 为空', code: 'INVALID_USER_ID' }),
    };
  }
  try {
    const [profileRes, followRes, postsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select(
          'id, username, bio, avatar_url, avatar_frame_url, profile_background_url, join_date, points, role',
        )
        .eq('id', uid)
        .maybeSingle(),
      getFollowCounts(uid),
      supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', uid),
    ]);
    if (profileRes.error || !profileRes.data) {
      return {
        ok: false,
        data: null,
        error: normalizeDbError(
          profileRes.error || { message: '用户资料不存在' },
          '资料卡加载失败',
        ),
      };
    }
    const row = profileRes.data;
    return {
      ok: true,
      data: {
        id: String(row.id || uid),
        username: String(row.username || ''),
        bio: String(row.bio || ''),
        avatarUrl: String(row.avatar_url || ''),
        avatarFrameUrl: String(row.avatar_frame_url || ''),
        profileBackgroundUrl: String(row.profile_background_url || ''),
        joinDate: row.join_date || '',
        role: String(row.role || 'user'),
        followers: Number(followRes?.data?.followersCount ?? 0),
        following: Number(followRes?.data?.followingCount ?? 0),
        posts: Number(postsRes?.count ?? 0),
      },
      error: null,
    };
  } catch (err) {
    logger.warn('profile', '读取资料卡快照异常', err);
    return { ok: false, data: null, error: normalizeDbError(err, '资料卡加载失败') };
  }
}

export async function getProfileByUsername(username) {
  return executeRead(
    'profiles.getProfileByUsername',
    { username },
    async () =>
      supabase
        .from('profiles')
        .select(
          `
        id,
        username,
        bio,
        avatar_url,
        avatar_frame_url,
        join_date,
        points,
        birth_month,
        birth_day,
        experience,
        tags,
        role,
        is_boh_creator,
        creator_platform_ids,
        creator_platform_visibility,
        creator_platform_order,
        showcase_post_ids,
        last_active_at,
        hide_online_status,
        hide_follow_data,
        profile_background_url,
        profile_background_public_id,
        points_card_skin,
        points_card_image_url,
        points_card_image_public_id
      `,
        )
        .eq('username', username)
        .single(),
    {
      ttlMs: CACHE_TTL_LEVELS.USER_DATA,
      tags: ['profiles', `profiles:username:${username}`],
      timeoutMs: 8000,
      retry: 1,
    },
  );
}

export async function getPostsByIds(postIds = [], options = {}) {
  const ids = Array.isArray(postIds)
    ? postIds.map((id) => String(id || '').trim()).filter(Boolean)
    : [];

  if (!ids.length) {
    return { ok: true, data: [], error: null };
  }

  return executeRead(
    'posts.getPostsByIds',
    { ids: ids.join(','), includeUnapprovedForAuthor: Boolean(options.includeUnapprovedForAuthor) },
    async () => {
      let query = supabase
        .from('posts')
        .select(
          `
          *,
          comments:comments(count),
          likes:likes(count)
        `,
        )
        .in('id', ids);

      if (!options.includeUnapprovedForAuthor) {
        query = query.or(CONTENT_STATUS_FILTER);
      }

      const { data, error } = await query;

      if (error) return { data: [], error };

      const postMap = new Map();
      for (const post of data || []) {
        const parsed = getForumPostParts(post);
        postMap.set(post.id, {
          ...post,
          title: parsed.title,
          content: parsed.body,
          comment_count: post.comments?.[0]?.count || 0,
          like_count: post.likes?.[0]?.count || 0,
        });
      }

      const ordered = ids.map((id) => postMap.get(id)).filter(Boolean);
      return { data: ordered, error: null };
    },
    { ttlMs: CACHE_TTL_LEVELS.LIST_DATA, tags: ['posts'], timeoutMs: 8000, retry: 1 },
  );
}

export async function getPostsByUsername(username, userId = null, options = {}) {
  const paging = normalizePageArgs(options);
  const includeUnapprovedForAuthor = Boolean(options.includeUnapprovedForAuthor);
  return executeRead(
    'posts.getPostsByUsername',
    {
      username,
      userId,
      page: paging.page,
      pageSize: paging.pageSize,
      paging: paging.enabled,
      includeUnapprovedForAuthor,
    },
    async () => {
      const safeUsername = String(username || '').trim();
      // 清理 username 中的 Supabase 过滤器特殊字符
      const filterSafeUsername = String(safeUsername).replace(/[,.\()']/g, '');

      const baseQuery = () =>
        supabase
          .from('posts')
          .select(
            `
          *,
          forum_post_images(id, url, public_id, width, height, format, sort_order, moderation_status),
          comments:comments(count),
          likes:likes(count)
        `,
          )
          .order('created_at', { ascending: false });

      const visibleQuery = () => {
        const query = baseQuery();
        return includeUnapprovedForAuthor ? query : query.or(CONTENT_STATUS_FILTER);
      };

      let data = [];
      let error = null;

      // 同时按 author_id 和 author_username 匹配，确保不会遗漏只有其中之一的帖子。
      if (userId && safeUsername) {
        let query = baseQuery().or(
          `author_id.eq.${userId},author_username.eq.${filterSafeUsername}`,
        );
        if (!includeUnapprovedForAuthor) {
          query = query.or(CONTENT_STATUS_FILTER);
        }
        if (paging.enabled) {
          query = query.range(paging.from, paging.to);
        }
        const result = await query;
        data = result.data || [];
        error = result.error;
      } else if (userId) {
        let byIdQuery = visibleQuery().eq('author_id', userId);
        if (paging.enabled) {
          byIdQuery = byIdQuery.range(paging.from, paging.to);
        }
        const byId = await byIdQuery;
        data = byId.data || [];
        error = byId.error;
      } else if (safeUsername) {
        let byUsernameQuery = visibleQuery().eq('author_username', safeUsername);
        if (paging.enabled) {
          byUsernameQuery = byUsernameQuery.range(paging.from, paging.to);
        }
        const byUsername = await byUsernameQuery;
        data = byUsername.data || [];
        error = byUsername.error;
      }

      if (error) return { data: [], error };

      const formattedData = (data || []).map((post) => {
        const parsed = getForumPostParts(post);
        const images = normalizeProfilePostImages(post.forum_post_images || post.images || []);

        return {
          ...post,
          title: parsed.title,
          content: parsed.body,
          body: parsed.body,
          cover_image_url: getProfilePostCoverFromImages(post, images),
          images,
          image_count: Math.max(Number(post.image_count || 0), images.length),
          comment_count: post.comments?.[0]?.count || 0,
          like_count: post.likes?.[0]?.count || 0,
        };
      });

      return { data: formattedData, error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: ['posts', `posts:username:${username}`, ...(userId ? [`posts:user:${userId}`] : [])],
      timeoutMs: 8000,
      retry: 1,
    },
  );
}

export async function getCommentsByUsername(username, userId = null, options = {}) {
  const paging = normalizePageArgs(options);
  return executeRead(
    'comments.getCommentsByUsername',
    { username, userId, page: paging.page, pageSize: paging.pageSize, paging: paging.enabled },
    async () => {
      const safeUsername = String(username || '').trim();
      // 清理 username 中的 Supabase 过滤器特殊字符
      const filterSafeUsername = String(safeUsername).replace(/[,.\()']/g, '');
      const baseQuery = () =>
        supabase
          .from('comments')
          .select(
            `
          id,
          post_id,
          content,
          created_at,
          author_id,
          author_username,
          status,
          author:author_id(username, avatar_url),
          post:posts(title, body, content, author_username)
        `,
          )
          .or(CONTENT_STATUS_FILTER)
          .order('created_at', { ascending: false });

      // 同时按 author_id 和 author_username 匹配，确保不会遗漏只有其中之一的回复。
      if (userId && safeUsername) {
        let query = supabase
          .from('comments')
          .select(
            `
            id,
            post_id,
            content,
            created_at,
            author_id,
            author_username,
            status,
            author:author_id(username, avatar_url),
            post:posts(title, body, content, author_username)
          `,
          )
          .or(`author_id.eq.${userId},author_username.eq.${filterSafeUsername}`)
          .or(CONTENT_STATUS_FILTER)
          .order('created_at', { ascending: false });

        if (paging.enabled) {
          query = query.range(paging.from, paging.to);
        }
        const result = await query;
        return { data: normalizeProfileCommentRows(result.data || []), error: result.error };
      }

      if (userId) {
        let byIdQuery = baseQuery().eq('author_id', userId);
        if (paging.enabled) {
          byIdQuery = byIdQuery.range(paging.from, paging.to);
        }
        const byId = await byIdQuery;
        if (byId.error) return byId;

        const byIdData = byId.data || [];
        if (byIdData.length > 0 || !safeUsername) {
          return { data: normalizeProfileCommentRows(byIdData), error: null };
        }

        let byUsernameQuery = baseQuery().eq('author_username', safeUsername);
        if (paging.enabled) {
          byUsernameQuery = byUsernameQuery.range(paging.from, paging.to);
        }
        const byUsername = await byUsernameQuery;
        return {
          data: normalizeProfileCommentRows(byUsername.data || []),
          error: byUsername.error,
        };
      }

      if (!safeUsername) {
        return { data: [], error: null };
      }

      let byUsernameQuery = baseQuery().eq('author_username', safeUsername);
      if (paging.enabled) {
        byUsernameQuery = byUsernameQuery.range(paging.from, paging.to);
      }
      const byUsername = await byUsernameQuery;
      return { data: normalizeProfileCommentRows(byUsername.data || []), error: byUsername.error };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: [
        'comments',
        `comments:username:${username}`,
        ...(userId ? [`comments:user:${userId}`] : []),
      ],
      timeoutMs: 8000,
      retry: 1,
    },
  );
}

/**
 * 回复总数 —— 他人空间「回复」tab 上的数字。
 *
 * 为什么必须单独查：tab 上原先显示 `comments.length`，那是「已加载的那一页」，
 * 而 ensureActiveTabData() 只加载当前 tab ⇒ 刚打开别人的空间时回复恒显示 0，
 * 点开 tab 后才变成首屏 20 条 —— 用户报障「回复数点了才有」，而且两个读数都不对。
 *
 * 过滤链必须与 getCommentsByUsername 逐条对齐（可见性口径是 status.is.null /
 * status.eq.approved，与帖子同一套），否则「总数」和列表条数对不上。
 * 走 head:true 只回 count，不拉行。
 */
export async function getCommentsCountByUsername(username, userId = null) {
  const safeUsername = String(username || '').trim();
  const filterSafeUsername = safeUsername.replace(/[,.\()']/g, '');
  if (!userId && !safeUsername) return { count: 0, error: null };

  const countBy = async (applyFilter) => {
    const { count, error } = await applyFilter(
      supabase.from('comments').select('id', { count: 'exact', head: true }),
    );
    return { count: error ? null : (count ?? 0), error: error || null };
  };

  // 与「回复列表」同一档新鲜度（LIST_DATA）+ 既有 'comments' 失效通道
  //（发/删评论都 invalidateByTags(['comments', ...])），签名与原始 error 对象不变。
  let rawError = null;
  const result = await executeRead(
    'comments.getCommentsCountByUsername',
    { username: filterSafeUsername, userId: userId || null, rawUsername: safeUsername },
    async () => {
      let payload;
      if (userId && filterSafeUsername) {
        payload = await countBy((query) =>
          query
            .or(`author_id.eq.${userId},author_username.eq.${filterSafeUsername}`)
            .or(CONTENT_STATUS_FILTER),
        );
      } else if (userId) {
        // ⚠️ 不要再写「按 author_id 数为 0 就回退按 username 数一次」：列表那边那段是
        //    不可达分支（进到 userId-only 的前提就是 username 为空），照抄过来只会多一次请求。
        payload = await countBy((query) => query.eq('author_id', userId).or(CONTENT_STATUS_FILTER));
      } else {
        payload = await countBy((query) =>
          query.eq('author_username', safeUsername).or(CONTENT_STATUS_FILTER),
        );
      }
      rawError = payload.error || null;
      if (payload.error) return { data: null, error: payload.error };
      return { data: payload, error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: [
        'comments',
        `comments:count:${userId || filterSafeUsername || safeUsername}`,
        ...(userId ? [`comments:user:${userId}`] : []),
      ],
      timeoutMs: 8000,
      retry: 1,
    },
  );

  if (result.ok) return { count: result.data?.count ?? 0, error: null };
  return { count: null, error: rawError || result.error };
}

const ALLOWED_PROFILE_FIELDS = new Set([
  'username',
  'bio',
  'avatar_url',
  'birth_month',
  'birth_day',
  'shipping_recipient',
  'shipping_phone',
  'shipping_address',
  'gift_status',
  'gift_content',
  'gift_no',
  'gift_price',
  'profile_background_url',
  'profile_background_public_id',
]);

export async function updateProfile(userId, updates) {
  if (!updates || typeof updates !== 'object') {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ message: '无效的更新数据', code: 'INVALID_INPUT' }),
    };
  }

  const safeUpdates = {};
  for (const key of Object.keys(updates)) {
    if (ALLOWED_PROFILE_FIELDS.has(key)) {
      safeUpdates[key] = updates[key];
    }
  }

  if (Object.keys(safeUpdates).length === 0) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ message: '没有可更新的字段', code: 'NO_ALLOWED_FIELDS' }),
    };
  }

  const { data, error } = await supabase
    .from('profiles')
    .update(safeUpdates)
    .eq('id', userId)
    // 必须显式列名：`.select()` 空参会 returning 全部列，而
    // shipping_* / pushplus_token 已从 authenticated 的 SELECT 授予中移除
    // （见 2026110308_profiles_restrict_authenticated_select.sql），
    // 空参会连写地址一起 403。调用方只判 ok，不消费返回值。
    .select('id');

  if (!error) invalidateByTags(['profiles', `profiles:user:${userId}`]);
  return { ok: !error, data, error: normalizeDbError(error) };
}

function normalizeShopOrderPayload(payload = {}) {
  const source = Array.isArray(payload) ? payload[0] : payload;
  const safe = source || {};

  return {
    ok: safe.ok !== false,
    message: String(safe.message || ''),
    orderId: safe.order_id || null,
    orderNo: safe.order_no || '',
    pointsDeducted: Number(safe.points_deducted || 0),
    currentPoints: Number(safe.current_points || 0),
    requiredPoints: Number(safe.required_points || 0),
    paymentMode: safe.payment_mode || 'points_only',
    rmbTotal: safe.rmb_total ? Number(safe.rmb_total) : null,
    items: Array.isArray(safe.items) ? safe.items : [],
  };
}

function normalizeShopItems(items = []) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      const id = Number(item?.id);
      const quantity = Number(item?.quantity);
      return {
        id: Number.isInteger(id) ? id : null,
        quantity: Number.isInteger(quantity) ? quantity : 0,
        selected_spec: String(item?.selectedSpec || item?.selected_spec || ''),
        selected_spec_label: String(item?.selectedSpecLabel || item?.selected_spec_label || ''),
      };
    })
    .filter(
      (item) =>
        Number.isInteger(item.id) &&
        item.id > 0 &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0,
    );
}

/* 数据库侧下单拒绝码 → 用户能看懂的话（2026-11-03 A3 新增两个码）
 * RATE_LIMITED：同一用户 5 单/小时；TOO_MANY_OPEN_ORDERS：已付未发货 ≥ 10。
 * 2026-11-04 新增 INSUFFICIENT_STOCK / INVALID_SHIPPING / INVALID_REMARK：
 * 库存改成服务端真实校验并扣减之后，"这件已经卖完了"会成为正常业务分支，
 * 必须有一句人话，而不是把业务码直接丢给用户。
 * 不在这张表里的码保持原样透传（沿用旧行为），避免新码悄悄变成英文。
 */
const SHOP_ORDER_REJECTION_TEXT = {
  RATE_LIMITED: '下单太频繁了，请稍后再试',
  TOO_MANY_OPEN_ORDERS: '你有太多还没发货的订单，等发货后再下单吧',
  INSUFFICIENT_STOCK: '有商品库存不足了，请回购物袋调整数量',
  INVALID_SHIPPING: '收货信息不完整，请检查收件人、电话与地址',
  INVALID_REMARK: '备注最多 200 字，请缩短后再提交',
};

/* 下单 RPC 签名缺失的判定：PostgREST 对"函数不存在/参数不匹配"报 PGRST202，
   部分版本会一并返回 'Could not find the function public.create_shop_order' 文案。 */
const isMissingShopOrderSignature = (error) => {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  if (code === 'PGRST202') return true;
  return /could not find the function/i.test(message) && /create_shop_order/i.test(message);
};

export async function createShopOrderWithPoints(payload = {}) {
  const { items = [], contactType = '', contactValue = '', shipping = null, remark = '' } = payload;

  const normalizedItems = normalizeShopItems(items);
  if (!normalizedItems.length) {
    return {
      ok: false,
      data: normalizeShopOrderPayload(),
      error: normalizeDbError({ message: '订单商品为空或格式错误', code: 'EMPTY_ITEMS' }),
    };
  }

  /* 收货快照与备注（2026-11-04）：地址必须随订单落库，不能靠 order_id 回读
     profiles —— 用户改了默认地址，历史订单就再也说不清当时寄给谁了。 */
  const normalizedShipping =
    shipping && typeof shipping === 'object'
      ? {
          recipient: String(shipping.recipient || '').trim(),
          phone: String(shipping.phone || '').trim(),
          address: String(shipping.address || '').trim(),
        }
      : null;

  const baseArgs = {
    p_items: normalizedItems,
    p_contact_type: String(contactType || '').trim(),
    p_contact_value: String(contactValue || '').trim(),
  };

  let { data, error } = await supabase.rpc('create_shop_order', {
    ...baseArgs,
    p_shipping: normalizedShipping,
    p_remark: String(remark || '')
      .trim()
      .slice(0, 200),
  });

  /* 库还没跑迁移 2026110412 时，函数签名仍是 3 参 ⇒ 带 p_shipping/p_remark 调用会
     报 PGRST202「Could not find the function ... in the schema cache」，下单直接失败。
     前端（Pages 自动部署）可能先于迁移上线，所以这里退一步：按旧签名再下一次，
     这一单没有地址快照与备注，但**用户能正常买到东西** —— 比"整站下不了单"好。
     迁移上线后第一次调用就命中新签名，不会多打这一次请求。 */
  if (error && isMissingShopOrderSignature(error)) {
    logger.warn('shop-order', '下单 RPC 仍是旧签名（迁移未执行），本单跳过地址快照与备注');
    ({ data, error } = await supabase.rpc('create_shop_order', baseArgs));
  }

  if (error) {
    return {
      ok: false,
      data: normalizeShopOrderPayload(),
      error: normalizeDbError(error),
    };
  }

  const normalized = normalizeShopOrderPayload(data);
  if (!normalized.ok) {
    const rejectionText = SHOP_ORDER_REJECTION_TEXT[normalized.message];
    return {
      ok: false,
      data: normalized,
      error: normalizeDbError(
        rejectionText
          ? { message: rejectionText, code: normalized.message }
          : {
              message: normalized.message || 'CREATE_ORDER_FAILED',
              code: 'CREATE_ORDER_FAILED',
            },
      ),
    };
  }

  invalidateByTags(['profiles', 'shop-points-orders']);
  return { ok: true, data: normalized, error: null };
}

export async function updateProfileBio(userId, bio) {
  return updateProfile(userId, { bio });
}

export async function updateProfileAvatar(userId, avatarUrl) {
  return updateProfile(userId, { avatar_url: avatarUrl });
}

export async function updateProfileBackground(userId, { url = '', publicId = '' } = {}) {
  return updateProfile(userId, {
    profile_background_url: url,
    profile_background_public_id: publicId,
  });
}

// ─── 关注 / 粉丝功能 ─────────────────────────────────────────────────────

export async function followUser(followerId, followingId) {
  if (!followerId || !followingId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ message: '参数错误', code: 'MISSING_PARAMS' }),
    };
  }
  if (followerId === followingId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ message: '不能关注自己', code: 'SELF_FOLLOW' }),
    };
  }

  const { data, error } = await supabase
    .from('user_follows')
    .insert({ follower_id: followerId, following_id: followingId })
    .select()
    .single();

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        data: null,
        error: normalizeDbError({ message: '已关注该用户', code: 'ALREADY_FOLLOWING' }),
      };
    }
    return { ok: false, data: null, error: normalizeDbError(error) };
  }

  invalidateByTags(['user_follows', `follows:user:${followingId}`]);

  // 通知由数据库触发器 create_follow_notification() 自动创建（security definer 绕过 RLS）
  // 客户端无需再手动调用 createNotification

  return { ok: true, data, error: null };
}

export async function unfollowUser(followerId, followingId) {
  if (!followerId || !followingId) {
    return {
      ok: false,
      data: null,
      error: normalizeDbError({ message: '参数错误', code: 'MISSING_PARAMS' }),
    };
  }

  const { data, error } = await supabase
    .from('user_follows')
    .delete()
    .eq('follower_id', followerId)
    .eq('following_id', followingId)
    .select()
    .single();

  if (error) {
    return { ok: false, data: null, error: normalizeDbError(error) };
  }

  invalidateByTags(['user_follows', `follows:user:${followingId}`]);
  return { ok: true, data, error: null };
}

export async function getFollowers(userId, options = {}) {
  const paging = normalizePageArgs(options);
  return executeRead(
    'follows.getFollowers',
    { userId, page: paging.page, pageSize: paging.pageSize, paging: paging.enabled },
    async () => {
      let query = supabase
        .from('user_follows')
        .select(
          `
          follower_id,
          created_at,
          follower:follower_id(id, username, avatar_url, last_active_at, hide_online_status)
        `,
        )
        .eq('following_id', userId)
        .order('created_at', { ascending: false });

      if (paging.enabled) {
        query = query.range(paging.from, paging.to);
      }

      const { data, error } = await query;
      if (error) return { data: [], error };

      const items = (data || []).map((row) => ({
        id: row.follower?.id,
        username: row.follower?.username,
        avatar_url: row.follower?.avatar_url,
        last_active_at: row.follower?.last_active_at,
        hide_online_status: row.follower?.hide_online_status,
        followed_at: row.created_at,
      }));

      return { data: items, error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.USER_DATA,
      tags: ['user_follows', `follows:user:${userId}`],
      timeoutMs: 8000,
      retry: 1,
    },
  );
}

export async function getFollowing(userId, options = {}) {
  const paging = normalizePageArgs(options);
  return executeRead(
    'follows.getFollowing',
    { userId, page: paging.page, pageSize: paging.pageSize, paging: paging.enabled },
    async () => {
      let query = supabase
        .from('user_follows')
        .select(
          `
          following_id,
          created_at,
          following:following_id(id, username, avatar_url, last_active_at, hide_online_status)
        `,
        )
        .eq('follower_id', userId)
        .order('created_at', { ascending: false });

      if (paging.enabled) {
        query = query.range(paging.from, paging.to);
      }

      const { data, error } = await query;
      if (error) return { data: [], error };

      const items = (data || []).map((row) => ({
        id: row.following?.id,
        username: row.following?.username,
        avatar_url: row.following?.avatar_url,
        last_active_at: row.following?.last_active_at,
        hide_online_status: row.following?.hide_online_status,
        followed_at: row.created_at,
      }));

      return { data: items, error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.USER_DATA,
      tags: ['user_follows', `follows:user:${userId}`],
      timeoutMs: 8000,
      retry: 1,
    },
  );
}

export async function isFollowing(followerId, followingId) {
  if (!followerId || !followingId) return false;

  return executeRead(
    'follows.isFollowing',
    { followerId, followingId },
    async () => {
      const { data, error } = await supabase
        .from('user_follows')
        .select('id')
        .eq('follower_id', followerId)
        .eq('following_id', followingId)
        .maybeSingle();

      if (error) return { data: false, error };
      return { data: Boolean(data), error: null };
    },
    { ttlMs: CACHE_TTL_LEVELS.USER_DATA, tags: ['user_follows'], timeoutMs: 5000, retry: 0 },
  );
}

export async function getFollowCounts(userId) {
  return executeRead(
    'follows.getFollowCounts',
    { userId },
    async () => {
      const [followersResult, followingResult] = await Promise.all([
        supabase
          .from('user_follows')
          .select('id', { count: 'exact', head: true })
          .eq('following_id', userId),
        supabase
          .from('user_follows')
          .select('id', { count: 'exact', head: true })
          .eq('follower_id', userId),
      ]);

      return {
        data: {
          followersCount: followersResult.count ?? 0,
          followingCount: followingResult.count ?? 0,
        },
        error: followersResult.error || followingResult.error,
      };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.USER_DATA,
      tags: ['user_follows', `follows:user:${userId}`],
      timeoutMs: 5000,
      retry: 1,
    },
  );
}

export async function getFollowCountsBatch(userIds) {
  const ids = Array.isArray(userIds) ? userIds.filter(Boolean) : [];
  if (!ids.length) return { ok: true, data: {} };

  return executeRead(
    'follows.getFollowCountsBatch',
    { ids: ids.join(',') },
    async () => {
      const [followersResult, followingResult] = await Promise.all([
        supabase.from('user_follows').select('following_id').in('following_id', ids),
        supabase.from('user_follows').select('follower_id').in('follower_id', ids),
      ]);

      if (followersResult.error || followingResult.error) {
        return { data: {}, error: followersResult.error || followingResult.error };
      }

      const followersMap = {};
      for (const row of followersResult.data || []) {
        followersMap[row.following_id] = (followersMap[row.following_id] || 0) + 1;
      }

      const followingMap = {};
      for (const row of followingResult.data || []) {
        followingMap[row.follower_id] = (followingMap[row.follower_id] || 0) + 1;
      }

      const result = {};
      for (const id of ids) {
        result[id] = {
          followersCount: followersMap[id] || 0,
          followingCount: followingMap[id] || 0,
        };
      }

      return { data: result, error: null };
    },
    { ttlMs: CACHE_TTL_LEVELS.USER_DATA, tags: ['user_follows'], timeoutMs: 8000, retry: 1 },
  );
}
