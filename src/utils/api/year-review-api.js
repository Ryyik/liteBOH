/**
 * year-review-api.js — 年度回顾数据聚合（只读）
 *
 * 收口位置：本项目规定 UI 层（views/components/composables）不得直连 supabase，
 * 查询一律落在 utils/api/*（check:layering 棘轮）。供 useYearReviewStats 调用。
 *
 * 口径要点：
 * · 时间窗按 Asia/Shanghai 自然年，用带 +08:00 偏移的 ISO 串交给 timestamptz 比较，
 *   避免直接比 UTC 半夜漏掉东八区凌晨的数据；
 * · 发的帖子/评论只算「未删除且通过」（status is null 或 approved，与论坛口径一致）；
 * · 点赞表 likes 在迁移 2026112712_likes_created_at.sql 之前没有时间戳；该迁移补了
 *   created_at，并把历史点赞统一回填为 1970-01-01（真实年份已不可还原），因此按自然年
 *   过滤会漏掉全部历史赞 —— 本模块仍只取**累计**送出数（UI 标注“累计”）；
 * · 最热帖 = 我本年度帖子中点赞数最高者，且赞数 ≥ HOT_MIN_LIKES 才算“火热”；
 * · supabase-js 查询失败（RLS / 表缺失 / 权限等）**不会抛异常**，只是在结果里回
 *   `{ error }`。每一处查询都必须检查 error 并返回 `{ ok: false, error }`，
 *   不能把失败静默成「一年 0 篇」。
 */
import { supabase } from '../supabase-client.js';
import { logger } from '../logger.js';

const CONTENT_STATUS_FILTER = 'status.is.null,status.eq.approved';
const HOT_MIN_LIKES = 5;

function emptyStats(year, extra = {}) {
  return {
    year: Number(year) || 0,
    postsCount: 0,
    commentsCount: 0,
    likesReceived: 0,
    likesGiven: 0,
    checkinWeeks: 0,
    hotPost: null,
    ok: true,
    ...extra,
  };
}

function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function dbErrorMessage(error) {
  if (!error) return '';
  if (typeof error === 'string') return error;
  return String(error.message || error.error_description || error.code || '年度数据查询失败');
}

export function excerptTitle(content) {
  const text = String(content || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // 去掉 markdown 图片
    .replace(/[#>*`_~\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '一条帖子';
  return text.length > 18 ? `${text.slice(0, 18)}…` : text;
}

/**
 * 拉取某用户某自然年的年度回顾统计。
 * @param {string} userId profiles.id
 * @param {number} year 自然年（如 2026）
 */
export async function fetchYearReviewStats(userId, year) {
  const uid = String(userId || '').trim();
  const y = Number(year) || new Date().getFullYear();
  if (!uid) return emptyStats(y);

  const start = `${y}-01-01T00:00:00+08:00`;
  const end = `${y + 1}-01-01T00:00:00+08:00`;

  try {
    const [postsRes, commentsRes, likesRes, checkinRes] = await Promise.all([
      supabase
        .from('posts')
        .select('id, content, created_at, like_count')
        .eq('author_id', uid)
        .or(CONTENT_STATUS_FILTER)
        .gte('created_at', start)
        .lt('created_at', end),
      supabase
        .from('comments')
        .select('id', { count: 'exact', head: true })
        .eq('author_id', uid)
        .or(CONTENT_STATUS_FILTER)
        .gte('created_at', start)
        .lt('created_at', end),
      supabase.from('likes').select('id', { count: 'exact', head: true }).eq('user_id', uid),
      supabase
        .from('forum_weekly_checkins')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', uid)
        .gte('signed_at', start)
        .lt('signed_at', end),
    ]);

    const queryError =
      postsRes.error || commentsRes.error || likesRes.error || checkinRes.error || null;
    if (queryError) {
      logger.error('year-review', '获取年度回顾统计失败', queryError);
      return emptyStats(y, { ok: false, error: dbErrorMessage(queryError) });
    }

    const posts = Array.isArray(postsRes.data) ? postsRes.data : [];
    const postsCount = posts.length;
    const likesReceived = posts.reduce((sum, post) => sum + toCount(post.like_count), 0);
    const commentsCount = commentsRes.count || 0;
    const likesGiven = likesRes.count || 0;
    const checkinWeeks = checkinRes.count || 0;

    let hotPost = null;
    if (posts.length) {
      const ids = posts.map((p) => p.id);
      const { data: likeRows, error: likeError } = await supabase
        .from('likes')
        .select('post_id')
        .in('post_id', ids);
      if (likeError) {
        logger.error('year-review', '获取年度回顾最热帖点赞失败', likeError);
        return emptyStats(y, { ok: false, error: dbErrorMessage(likeError) });
      }
      const tally = new Map();
      for (const row of likeRows || []) {
        tally.set(row.post_id, (tally.get(row.post_id) || 0) + 1);
      }
      let best = null;
      for (const post of posts) {
        const likes = tally.get(post.id) || 0;
        if (!best || likes > best.likes) best = { post, likes };
      }
      if (best && best.likes >= HOT_MIN_LIKES) {
        hotPost = { id: best.post.id, title: excerptTitle(best.post.content), likes: best.likes };
      }
    }

    return {
      year: y,
      postsCount,
      commentsCount,
      likesReceived,
      likesGiven,
      checkinWeeks,
      hotPost,
      ok: true,
    };
  } catch (err) {
    logger.error('year-review', '获取年度回顾统计失败', err);
    return emptyStats(y, { ok: false, error: dbErrorMessage(err) });
  }
}
