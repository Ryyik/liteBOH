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
 *
 * 派生字段（2026-12-18 新增，供第 05 幕「博莱克 · 年度回放机」访谈使用，不新增查询）：
 * · monthlyPosts[0..11] 按 Asia/Shanghai 归月的个人发帖数；mostActiveMonth 为其中最多的月份
 *   （0–11，并列取较早的；全年 0 帖为 -1）；
 * · firstPostAt / lastPostAt / lastPostHour：年度最早、最晚一篇的发帖时间（原始时间串 + 东八区小时）；
 * · lateNightCount：东八区 00:00–04:59 发帖的篇数；
 * · totalChars / longestPost：正文去 markdown 图片与标记后的字数（不计空白）合计、最长一篇；
 * · favoritePost：按帖子 like_count 取最高的一篇（并列取更新的）—— 与 likesReceived 同口径；
 * · avgLikes：likesReceived / postsCount，保留 1 位小数；
 * · checkinStreak：签到日期集合里最长的一段「连续周」（相邻打卡日间隔 ≤ 8 天算连续）。
 * · activeDays（2026-12-20 新增，供开场「回访频率」反应）：今年有发帖或评论的天数。
 *   复用现成的 get_user_activity_heatmap RPC（只读、按 Asia/Shanghai 自然日聚合）；
 *   窗口最长 371 天且截止今天 —— 若窗口起点晚于当年 1 月 1 日（跨年后盖不住全年），
 *   记 null（未知），不给不完整的天数；RPC 失败不拖垮整张成绩单，同样降级为 null。
 * · firstPostTitle / lastPostTitle：年度最早/最晚一篇的标题摘要（供「第一篇/最晚一篇」台词）；
 * · imagePostsCount：正文带 markdown 图片的篇数；zeroLikePostsCount：当前 0 赞的篇数；
 * · busiestDay：同一天发帖 ≥2 篇里最多的那天（并列取更早的一天；不足 2 篇为 null）；
 * · latestClockPost：「最晚的一篇」= 一天里时钟时刻（时:分）最晚的那篇（不是按日期最后一条），
 *   含 title / month / day / hour / minute；同分取更晚的那天；无帖子为 null。
 */
import { supabase } from '../supabase-client.js';
import { logger } from '../logger.js';

const CONTENT_STATUS_FILTER = 'status.is.null,status.eq.approved';
const HOT_MIN_LIKES = 5;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MONTHS = 12;

function emptyStats(year, extra = {}) {
  return {
    year: Number(year) || 0,
    postsCount: 0,
    commentsCount: 0,
    likesReceived: 0,
    likesGiven: 0,
    checkinWeeks: 0,
    checkinStreak: 0,
    hotPost: null,
    monthlyPosts: Array(MONTHS).fill(0),
    mostActiveMonth: -1,
    mostActiveMonthPosts: 0,
    firstPostAt: '',
    firstPostId: '',
    firstPostTitle: '',
    lastPostAt: '',
    lastPostTitle: '',
    lastPostHour: null,
    lateNightCount: 0,
    totalChars: 0,
    longestPost: null,
    favoritePost: null,
    avgLikes: 0,
    activeDays: 0,
    imagePostsCount: 0,
    zeroLikePostsCount: 0,
    busiestDay: null,
    latestClockPost: null,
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

/** 正文去 markdown 后的纯文字（保留段落间空白） */
function plainText(content) {
  return String(content || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`_~\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 正文字数：不计空白（与界面「一共写了多少字」口径一致） */
function countChars(content) {
  return plainText(content).replace(/\s+/g, '').length;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** 把时间串转成 Asia/Shanghai 的月/日/时/分（返回 null 表示时间不可解析） */
function shanghaiParts(value) {
  const ms = Date.parse(String(value || ''));
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + SHANGHAI_OFFSET_MS);
  return {
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** 签到行 → 最长连续周（相邻打卡日间隔 ≤ 8 天算连续，同一天去重） */
function computeCheckinStreak(rows) {
  const days = new Set();
  for (const row of rows || []) {
    const ms = Date.parse(String(row?.signed_at || ''));
    if (!Number.isFinite(ms)) continue;
    days.add(Math.floor((ms + SHANGHAI_OFFSET_MS) / 86400000));
  }
  const sorted = [...days].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of sorted) {
    if (prev !== null && day > prev && day - prev <= 8) run += 1;
    else run = 1;
    if (run > best) best = run;
    prev = day;
  }
  return best;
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
        .select('signed_at')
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
    const checkinRows = Array.isArray(checkinRes.data) ? checkinRes.data : [];
    const postsCount = posts.length;
    const likesReceived = posts.reduce((sum, post) => sum + toCount(post.like_count), 0);
    const commentsCount = commentsRes.count || 0;
    const likesGiven = likesRes.count || 0;
    const checkinWeeks = checkinRows.length;
    const checkinStreak = computeCheckinStreak(checkinRows);

    const monthlyPosts = Array(MONTHS).fill(0);
    let totalChars = 0;
    let longestPost = null;
    let firstPostAt = '';
    let firstPostId = '';
    let firstPostTitle = '';
    let firstPostMs = Infinity;
    let lastPostAt = '';
    let lastPostTitle = '';
    let lastPostMs = -Infinity;
    let lastPostHour = null;
    let latestClockPost = null;
    let lateNightCount = 0;
    let favoritePost = null;
    let imagePostsCount = 0;
    let zeroLikePostsCount = 0;
    const dayCounts = new Map();

    for (const post of posts) {
      const parts = shanghaiParts(post.created_at);
      if (parts) {
        monthlyPosts[parts.month] += 1;
        if (parts.hour < 5) lateNightCount += 1;
        const dayKey = `${parts.month + 1}-${parts.day}`;
        dayCounts.set(dayKey, (dayCounts.get(dayKey) || 0) + 1);
        // 「最晚的一篇」按时钟时刻取最晚（一天里的时:分，不是按日期）；
        // 同分取更晚的那一天（「最近一次这么晚」）。
        const clock = parts.hour * 60 + parts.minute;
        const atMs = Date.parse(String(post.created_at || ''));
        if (
          !latestClockPost ||
          clock > latestClockPost.clock ||
          (clock === latestClockPost.clock && Number.isFinite(atMs) && atMs > latestClockPost.atMs)
        ) {
          latestClockPost = {
            id: post.id,
            title: excerptTitle(post.content),
            month: parts.month + 1,
            day: parts.day,
            hour: parts.hour,
            minute: parts.minute,
            clock,
            atMs: Number.isFinite(atMs) ? atMs : -Infinity,
          };
        }
      }
      const chars = countChars(post.content);
      totalChars += chars;
      if (/!\[[^\]]*\]\([^)]*\)/.test(String(post.content || ''))) imagePostsCount += 1;
      if (!longestPost || chars > longestPost.chars) {
        longestPost = { id: post.id, title: excerptTitle(post.content), chars };
      }
      const ms = Date.parse(String(post.created_at || ''));
      if (Number.isFinite(ms)) {
        if (ms < firstPostMs) {
          firstPostMs = ms;
          firstPostAt = String(post.created_at);
          firstPostId = post.id;
          firstPostTitle = excerptTitle(post.content);
        }
        if (ms > lastPostMs) {
          lastPostMs = ms;
          lastPostAt = String(post.created_at);
          lastPostHour = parts ? parts.hour : null;
          lastPostTitle = excerptTitle(post.content);
        }
      }
      const likes = toCount(post.like_count);
      if (likes === 0) zeroLikePostsCount += 1;
      if (
        !favoritePost ||
        likes > favoritePost.likes ||
        (likes === favoritePost.likes && ms > favoritePost.ms)
      ) {
        favoritePost = {
          id: post.id,
          title: excerptTitle(post.content),
          likes,
          date: parts ? `${y}-${pad2(parts.month + 1)}-${pad2(parts.day)}` : '',
          ms: Number.isFinite(ms) ? ms : -Infinity,
        };
      }
    }

    if (favoritePost) delete favoritePost.ms;
    if (latestClockPost) {
      delete latestClockPost.clock;
      delete latestClockPost.atMs;
    }

    let busiestDay = null;
    for (const [key, count] of dayCounts) {
      if (count < 2) continue;
      const [month, day] = key.split('-').map(Number);
      if (
        !busiestDay ||
        count > busiestDay.count ||
        (count === busiestDay.count &&
          (month < busiestDay.month || (month === busiestDay.month && day < busiestDay.day)))
      ) {
        busiestDay = { month, day, count };
      }
    }

    let mostActiveMonth = -1;
    let mostActiveMonthPosts = 0;
    for (let i = 0; i < MONTHS; i += 1) {
      if (monthlyPosts[i] > mostActiveMonthPosts) {
        mostActiveMonthPosts = monthlyPosts[i];
        mostActiveMonth = i;
      }
    }

    const avgLikes = postsCount ? Math.round((likesReceived / postsCount) * 10) / 10 : 0;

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

    const activeDays = await fetchActiveDays(uid, y);

    return {
      year: y,
      postsCount,
      commentsCount,
      likesReceived,
      likesGiven,
      checkinWeeks,
      checkinStreak,
      hotPost,
      monthlyPosts,
      mostActiveMonth,
      mostActiveMonthPosts,
      firstPostAt,
      firstPostId,
      firstPostTitle,
      lastPostAt,
      lastPostTitle,
      lastPostHour,
      lateNightCount,
      totalChars,
      longestPost,
      favoritePost,
      avgLikes,
      activeDays,
      imagePostsCount,
      zeroLikePostsCount,
      busiestDay,
      latestClockPost,
      ok: true,
    };
  } catch (err) {
    logger.error('year-review', '获取年度回顾统计失败', err);
    return emptyStats(y, { ok: false, error: dbErrorMessage(err) });
  }
}

/**
 * 今年活跃天数（有发帖或评论的 Asia/Shanghai 自然日数）。
 * 复用 get_user_activity_heatmap RPC（窗口最长 371 天、截止今天）：
 * · 窗口起点 ≤ 当年 1 月 1 日 → 可完整数出当年天数；
 * · 窗口盖不住全年 / RPC 缺失 / 返回 error → null（调用方按「未知」降级，不给假数）。
 */
async function fetchActiveDays(userId, year) {
  try {
    if (typeof supabase.rpc !== 'function') return null;
    const { data, error } = await supabase.rpc('get_user_activity_heatmap', {
      p_user_id: userId,
      p_days: 371,
    });
    if (error || !data || typeof data !== 'object' || Array.isArray(data)) return null;
    const start = String(data.start_date || '');
    if (!start || start > `${year}-01-01`) return null;
    const days = Array.isArray(data.days) ? data.days : [];
    const prefix = `${year}-`;
    return days.filter((day) => String(day?.d || '').startsWith(prefix)).length;
  } catch {
    return null;
  }
}
