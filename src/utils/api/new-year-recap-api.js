/**
 * new-year-recap-api.js — 新年页「年度回顾」社区数据聚合（只读）
 *
 * 收口位置：UI 层（views/components/composables）不得直连 supabase，
 * 查询一律落在 utils/api/*（check:layering 棘轮）。
 *
 * 口径要点：
 * · 自然年按 Asia/Shanghai（+08:00）切边界，与 useYearReviewStats 的年度口径一致；
 * · 只统计未删除且审核通过的帖子（status is null 或 approved，与论坛列表一致）；
 * · 发帖数取 `count: 'exact'` 的总数（不是当前页条数）；分页只是为拿全量 like_count 求和；
 * · 点赞数 = 该年所有帖子**当前累计**的 like_count 之和 —— 不按点赞时间过滤：
 *   迁移 2026112712 之前 likes 没有时间戳，历史点赞统一回填为 1970-01-01，
 *   按点赞时间会把 2026-11-27 之前的所有旧赞漏掉（真实年份已不可还原）；
 * · 精选帖子 = 该年帖子按 like_count 降序（并列取更新的）前 3 条；
 * · monthlyPosts[0..11] 按 Asia/Shanghai 归月，供回顾页画十二个月柱状节奏。
 * · calendarEvents（2026-12-20 新增，供「方块之家年度日历」章节）：当年**全量**帖子按月-日排好——
 *   有图帖带 image（第一张已过审图，供贴纸）与 images（全部已过审图，供详情完整贴），无图帖 image=null；
 *   另带 content（去标题前缀后的完整正文）与 fullTitle（有【标题】时），供放大层展示完整贴；
 *   带 author（posts.author_username 去掉前导 @）与 likes；不抽样、不设上限
 *   （2026 真实体量 169 帖 / 93 个活跃日），展示层的截断与「+N」在 SceneCalendar 里做。
 *
 * ⚠️ supabase-js 查询失败**不会抛异常**，只在结果里返回 `{ error }`。
 *    每一页都必须检查 error 并返回 `{ ok: false, error }`，不能把失败静默成「一年 0 篇」。
 * ⚠️ 分页上限 maxPages（默认 12 × 1000 = 12,000 篇）是明账：超出部分不计入
 *    likesTotal / monthlyPosts；postsCount 仍取 exact 总数。
 */
import { supabase } from '../supabase-client.js';
import { logger } from '../logger.js';
import { excerptTitle } from './year-review-api.js';
import { normalizeForumImages } from './forum-format.js';
import { extractDisplayPostBody, extractDisplayPostTitle } from '../forum-post-format.js';

const CONTENT_STATUS_FILTER = 'status.is.null,status.eq.approved';
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 1000;
const DEFAULT_MAX_PAGES = 12;
const TOP_POST_LIMIT = 3;
const MONTHS = 12;

function dbErrorMessage(error) {
  if (!error) return '';
  if (typeof error === 'string') return error;
  return String(error.message || error.error_description || error.code || '年度回顾查询失败');
}

function emptyRecap(year, extra = {}) {
  return {
    year: Number(year) || 0,
    postsCount: 0,
    likesTotal: 0,
    monthlyPosts: Array(MONTHS).fill(0),
    topPosts: [],
    calendarEvents: [],
    ok: true,
    ...extra,
  };
}

/** 把 timestamptz 转成 Asia/Shanghai 的 { month(0-11), day(1-31) }；越界/非法返回 null */
function shanghaiDateParts(value, year) {
  const ms = Date.parse(String(value || ''));
  if (!Number.isFinite(ms)) return null;
  const shifted = new Date(ms + SHANGHAI_OFFSET_MS);
  if (shifted.getUTCFullYear() !== year) return null;
  return { month: shifted.getUTCMonth(), day: shifted.getUTCDate() };
}

/** 把 timestamptz 转成 Asia/Shanghai 的月份下标（0–11）；越界/非法返回 -1 */
function shanghaiMonthIndex(value, year) {
  const parts = shanghaiDateParts(value, year);
  return parts ? parts.month : -1;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** 帖子里全部已过审的图，归一成日历用的缩略 / 详情两档 URL（详情放大层展示完整贴全部图片） */
function calendarImages(row) {
  return normalizeForumImages(row.forum_post_images || [], { variant: 'detail' }).map((img) => ({
    url: img.url,
    thumbUrl: img.thumbUrl,
    detailUrl: img.detailUrl,
    originalUrl: img.originalUrl,
    width: img.width,
    height: img.height,
  }));
}

/**
 * 年度日历条目：**当年每一篇帖子都进日历**（不抽样、不按月限量）——
 * 有图帖带 image（照片贴纸），无图帖 image=null（文字便签）；
 * 同一天内排序：有图的在前 → 赞多的在前 → 先发的在前（展示层截断时优先露照片）。
 */
function buildCalendarEvents(rows, year) {
  const events = [];
  for (const row of rows) {
    const parts = shanghaiDateParts(row.created_at, year);
    if (!parts) continue;
    const id = String(row.id || '');
    if (!id) continue;
    const images = calendarImages(row);
    const image = images[0] || null;
    const createdMs = Date.parse(String(row.created_at || '')) || 0;
    const parsedTitle = extractDisplayPostTitle(row);
    const fullTitle = parsedTitle && parsedTitle !== '无标题' ? parsedTitle : '';
    const fullContent = extractDisplayPostBody(row) || String(row.content || '').trim();
    events.push({
      id,
      month: parts.month,
      day: parts.day,
      date: `${year}-${pad2(parts.month + 1)}-${pad2(parts.day)}`,
      title: excerptTitle(row.content),
      fullTitle,
      content: fullContent,
      author: String(row.author_username || '')
        .trim()
        .replace(/^@+/, ''),
      likes: toCount(row.like_count),
      image,
      images,
      createdMs,
    });
  }
  events.sort(
    (a, b) =>
      a.month - b.month ||
      a.day - b.day ||
      (a.image ? 0 : 1) - (b.image ? 0 : 1) ||
      b.likes - a.likes ||
      a.createdMs - b.createdMs ||
      String(a.id).localeCompare(String(b.id)),
  );
  for (const event of events) delete event.createdMs;
  return events;
}

function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * 拉取某自然年的社区回顾数据（发帖总数 / 点赞总数 / 月度分布 / 精选帖子）。
 * @param {number} [year] 自然年（如 2026）
 * @param {{ pageSize?: number, maxPages?: number }} [options] 测试可注入分页参数
 */
export async function fetchNewYearRecap(year = new Date().getFullYear(), options = {}) {
  const y = Number(year) || new Date().getFullYear();
  const pageSize = Math.max(1, Number(options.pageSize) || DEFAULT_PAGE_SIZE);
  const maxPages = Math.max(1, Number(options.maxPages) || DEFAULT_MAX_PAGES);
  const start = `${y}-01-01T00:00:00+08:00`;
  const end = `${y + 1}-01-01T00:00:00+08:00`;

  try {
    let rows = [];
    let total = 0;

    for (let page = 0; page < maxPages; page += 1) {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      const res = await supabase
        .from('posts')
        .select(
          'id, content, created_at, like_count, author_username, forum_post_images(id, url, public_id, width, height, format, sort_order, moderation_status)',
          page === 0 ? { count: 'exact' } : {},
        )
        .or(CONTENT_STATUS_FILTER)
        .gte('created_at', start)
        .lt('created_at', end)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);

      if (res.error) {
        logger.error('new-year-recap', '获取年度回顾帖子失败', res.error);
        return emptyRecap(y, { ok: false, error: dbErrorMessage(res.error) });
      }
      if (page === 0) {
        total = typeof res.count === 'number' ? res.count : 0;
      }
      const batch = Array.isArray(res.data) ? res.data : [];
      rows = rows.concat(batch);
      if (batch.length < pageSize) break;
      if (total && rows.length >= total) break;
    }

    const postsCount = Math.max(total, rows.length);
    const monthlyPosts = Array(MONTHS).fill(0);
    let likesTotal = 0;

    for (const row of rows) {
      const month = shanghaiMonthIndex(row.created_at, y);
      if (month >= 0) monthlyPosts[month] += 1;
      likesTotal += toCount(row.like_count);
    }

    const topPosts = rows
      .slice()
      .sort((a, b) => {
        const byLikes = toCount(b.like_count) - toCount(a.like_count);
        if (byLikes !== 0) return byLikes;
        return Date.parse(String(b.created_at || '')) - Date.parse(String(a.created_at || ''));
      })
      .slice(0, TOP_POST_LIMIT)
      .map((post) => ({
        id: post.id,
        title: excerptTitle(post.content),
        likes: toCount(post.like_count),
        date: String(post.created_at || '').slice(0, 10),
      }));

    return {
      year: y,
      postsCount,
      likesTotal,
      monthlyPosts,
      topPosts,
      calendarEvents: buildCalendarEvents(rows, y),
      ok: true,
    };
  } catch (err) {
    logger.error('new-year-recap', '获取年度回顾统计失败', err);
    return emptyRecap(y, { ok: false, error: dbErrorMessage(err) });
  }
}
