/**
 * BOH AI 站内内容数据层（卡片 / 站内检索）
 *
 * 唯一允许在本能力内碰 supabase 的文件（分层门禁：数据访问只在 `src/utils/api/`）。
 * 所有卡片的 canonical payload 都由 `src/utils/ai/cards.ts` 的构建器从 DB 行生成 ——
 * 本文件只负责「按工具参数取行」，不把任何模型输入写进价格 / 图片 / URL 字段。
 *
 * 查询口径要点：
 *   · `products` 必须显式 `.eq('is_active', true)`：线上并存
 *     `products_public_read using is_active=true` 与 `products_select_all using true`
 *     两条读策略（OR 关系），RLS 实际拦不住已下架商品（见 bolek-retrieval-api.js 注释）。
 *   · ILIKE 模式串复用 `site-search-api.ts` 的 `buildSearchPattern`（单一真源）：
 *     清掉会破坏 PostgREST `or=` 语法的 `,()`，并转义 `% _ \` 元字符。
 *   · 用户输入只用于「筛选条件」，永远不拼进卡片字段。
 */
import { supabase } from '@/utils/supabase-client.js';
import { logger } from '@/utils/logger.js';
import { buildSearchPattern } from '@/utils/api/site-search-api.ts';
import {
  buildProductCard,
  buildProductCompareCard,
  buildNewsCard,
  buildActivityCard,
  buildForumPostCard,
} from '@/utils/ai/cards.ts';
import { getPosts } from '@/utils/api/forum/post-api.js';

const PRODUCT_FIELDS =
  'id,category,title,description,stock,image,specifications,is_active,points_cost,is_purchasable,payment_mode,rmb_price,sort_order';

const NEWS_FIELDS = 'id,category,title,excerpt,date,author,image';
const ACTIVITY_FIELDS = 'id,title,date,image,description';

const TAG = 'ai-site-content';

/** limit 归一：非法/<=0 回落默认值，封顶防模型传入超大 limit */
const clampLimit = (value, fallback, max) => {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
};

/** 商品 id 归一：bigint 列只接受纯数字串（否则 PostgREST 会报 invalid input syntax） */
const normalizeProductIds = (ids, max) => {
  const source = Array.isArray(ids) ? ids : [];
  const out = [];
  for (const item of source) {
    const text = String(item ?? '').trim();
    if (!/^\d+$/.test(text)) continue;
    if (!out.includes(text)) out.push(text);
    if (out.length >= max) break;
  }
  return out;
};

const MAX_QUERY_TOKENS = 4;

/**
 * 多关键词查询串：按空白/逗号拆词，每个词各自拼 ILIKE 再用 OR 连接。
 * 模型常一次传「T恤 卫衣 帽子」这类多个词，只拼一个 `%整串%` 会一条都查不到。
 */
const buildQueryOr = (columns, query) => {
  const tokens = String(query || '')
    .split(/[\s,，()]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .slice(0, MAX_QUERY_TOKENS);
  const patterns = [];
  for (const token of tokens) {
    const pattern = buildSearchPattern(token);
    if (pattern && !patterns.includes(pattern)) patterns.push(pattern);
  }
  if (!patterns.length) return '';
  return patterns
    .flatMap((pattern) => columns.map((column) => `${column}.ilike.${pattern}`))
    .join(',');
};

/**
 * 取在售商品行（ids 优先；否则 query 命中标题/描述/分类；都没有则取在售列表）。
 * ids 给定且命中时按传入顺序返回（`.in()` 本身不保证顺序），最多 limit 条。
 */
const queryProducts = async ({ query = '', ids = [], limit = 6 } = {}) => {
  const safeLimit = clampLimit(limit, 6, 12);
  const idList = normalizeProductIds(ids, safeLimit);
  const take = idList.length || safeLimit;
  const queryOr = buildQueryOr(['title', 'description', 'category'], query);

  let request = supabase.from('products').select(PRODUCT_FIELDS).eq('is_active', true);

  if (idList.length) {
    request = request.in('id', idList);
  } else if (queryOr) {
    request = request.or(queryOr);
  }

  const { data, error } = await request
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
    .limit(take);

  if (error) {
    logger.warn(TAG, '查询商品失败', error);
    throw error;
  }

  const rows = Array.isArray(data) ? data : [];
  if (!idList.length) return rows.slice(0, safeLimit);

  const orderIndex = new Map(idList.map((id, index) => [id, index]));
  return rows
    .slice()
    .sort((a, b) => (orderIndex.get(String(a?.id)) ?? 0) - (orderIndex.get(String(b?.id)) ?? 0))
    .slice(0, safeLimit);
};

/** 商品检索 → ProductCardData[]（关键词零命中时回退在售热门列表，避免「0 项」空手而归） */
export const searchProductsForCards = async ({ query = '', ids = [], limit = 6 } = {}) => {
  const safeLimit = clampLimit(limit, 6, 12);
  let rows = await queryProducts({ query, ids, limit: safeLimit });
  const hasQuery = String(query || '').trim().length > 0;
  if (!rows.length && hasQuery && normalizeProductIds(ids, safeLimit).length === 0) {
    rows = await queryProducts({ limit: safeLimit });
  }
  return rows.map((row) => buildProductCard(row));
};

/** 商品对比 → ProductCompareCardData | null（无命中返回 null） */
export const compareProductsForCards = async ({ ids = [], query = '', limit = 4 } = {}) => {
  const rows = await queryProducts({ query, ids, limit: clampLimit(limit, 4, 6) });
  if (!rows.length) return null;
  return buildProductCompareCard(rows);
};

/** 新闻 / 公告检索 → NewsCardData[]（title/excerpt/category 命中，按 date 倒序） */
export const searchNewsForCards = async ({ query = '', limit = 5 } = {}) => {
  const safeLimit = clampLimit(limit, 5, 10);
  const queryOr = buildQueryOr(['title', 'excerpt', 'category'], query);

  let request = supabase.from('news').select(NEWS_FIELDS);
  if (queryOr) {
    request = request.or(queryOr);
  }

  const { data, error } = await request.order('date', { ascending: false }).limit(safeLimit);

  if (error) {
    logger.warn(TAG, '查询新闻失败', error);
    throw error;
  }

  return (Array.isArray(data) ? data : []).map((row) => buildNewsCard(row));
};

/** 活动检索 → ActivityCardData[]（title/description 命中，按 date 倒序） */
export const searchActivitiesForCards = async ({ query = '', limit = 5 } = {}) => {
  const safeLimit = clampLimit(limit, 5, 10);
  const queryOr = buildQueryOr(['title', 'description'], query);

  let request = supabase.from('activities').select(ACTIVITY_FIELDS);
  if (queryOr) {
    request = request.or(queryOr);
  }

  const { data, error } = await request.order('date', { ascending: false }).limit(safeLimit);

  if (error) {
    logger.warn(TAG, '查询活动失败', error);
    throw error;
  }

  return (Array.isArray(data) ? data : []).map((row) => buildActivityCard(row));
};

/** 论坛帖子检索 → ForumPostCardData[]（复用帖子列表的搜索链路，含 RPC 兜底与归一） */
export const searchPostsForCards = async ({ query = '', limit = 4 } = {}) => {
  const safeLimit = clampLimit(limit, 4, 8);
  // `getPosts` 只认 `latest` / `hottest`（`ALLOWED_SORT_MODE`），传 `relevance` 会被静默
  // 回落 `latest` —— 这里不传不支持的 sortMode，直接用搜索链路默认排序。
  const { data, error } = await getPosts(null, {
    searchQuery: String(query || '').trim(),
    pageSize: safeLimit,
  });

  if (error) {
    logger.warn(TAG, '查询帖子失败', error);
    throw error;
  }

  return (Array.isArray(data) ? data : [])
    .slice(0, safeLimit)
    .map((row) => buildForumPostCard(row));
};
