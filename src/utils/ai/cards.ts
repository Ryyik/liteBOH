/**
 * 站内卡片 canonical 构建器（框架无关，React 岛 / Vue 岛 / 内联卡共用）
 *
 * 契约（Global Constraints）：卡片 payload **只能**由这里的构建器从 DB 行生成；
 * 模型输出 / 工具参数不得直接决定价格、图片、URL 字段 ——
 *   · 价格 / 积分 / 库存 / 可购状态全部来自 `products` 等表的真实行；
 *   · 图片统一经 `resolveDbCardImage`（`@/utils/db-image-url.js` 单一真源），
 *     避免 `@/assets/...` 别名与 Cloudinary 原始地址裂图；
 *   · URL 由固定路由前缀 + DB 主键拼出（`/shop`、`/news/:id`、
 *     `/newsroom?tab=activities`、`/forum/post/:id`），不接受模型传入的链接。
 */
import { resolveDbCardImage } from '@/utils/db-image-url.js';

export type ProductCardData = {
  kind: 'product';
  id: string;
  title: string;
  image: string;
  category: string;
  description: string;
  pointsCost: number | null;
  /** 单位：分（与 DB `products.rmb_price` 同口径；展示层自行 /100） */
  rmbPrice: number | null;
  paymentMode: string;
  stock: number;
  purchasable: boolean;
  url: string;
};

export type ProductCompareCardData = {
  kind: 'product_compare';
  title: string;
  items: ProductCardData[];
  dimensions: Array<{ key: string; label: string; values: string[] }>;
};

export type NewsCardData = {
  kind: 'news';
  id: string;
  title: string;
  excerpt: string;
  image: string;
  date: string;
  author: string;
  category: string;
  url: string;
};

export type ActivityCardData = {
  kind: 'activity';
  id: string;
  title: string;
  image: string;
  date: string;
  description: string;
  url: string;
};

export type ForumPostCardData = {
  kind: 'forum_post';
  id: string;
  title: string;
  excerpt: string;
  author: string;
  coverImage: string;
  likeCount: number;
  commentCount: number;
  createdAt: string;
  tag: string;
  url: string;
};

export type SiteCard =
  ProductCardData | ProductCompareCardData | NewsCardData | ActivityCardData | ForumPostCardData;

type Row = Record<string, any>;

const PRODUCT_URL = '/shop';
const NEWS_LIST_URL = '/newsroom';
const ACTIVITY_URL = '/newsroom?tab=activities';
const FORUM_LIST_URL = '/forum';
const MAX_SPEC_DIMENSIONS = 6;
const POST_EXCERPT_MAX_LENGTH = 120;

const PAYMENT_MODE_LABELS: Record<string, string> = {
  points_only: '仅积分',
  points: '仅积分',
  rmb_only: '仅人民币',
  rmb: '仅人民币',
  combined: '积分 + 人民币',
  both: '积分 + 人民币',
  lottery: '抽奖',
};

/** 任意值 → 去首尾空白的字符串（null/undefined → ''），不把 "undefined" 写进卡片 */
const toText = (value: unknown): string => String(value ?? '').trim();

/** 任意值 → 整数 | null（缺失 / 非数字 / 空串一律 null，不用 0 冒充真实值） */
const toNullableInt = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
};

const toInt = (value: unknown, fallback = 0): number => toNullableInt(value) ?? fallback;

/** 商品行 → canonical 商品卡（URL 固定 /shop，价格与状态全部来自 DB 行） */
export const buildProductCard = (row: Row): ProductCardData => {
  const stock = toInt(row?.stock, 0);
  return {
    kind: 'product',
    id: toText(row?.id),
    title: toText(row?.title),
    image: resolveDbCardImage(row?.image || ''),
    category: toText(row?.category),
    description: toText(row?.description),
    pointsCost: toNullableInt(row?.points_cost),
    rmbPrice: toNullableInt(row?.rmb_price),
    paymentMode: toText(row?.payment_mode),
    stock: stock > 0 ? stock : 0,
    purchasable: Boolean(row?.is_purchasable),
    url: PRODUCT_URL,
  };
};

/**
 * 把 DB 里的 `products.specifications` 归一成「规格名 → 规格值」映射。
 * 线上并存两种形态：对象映射（`{ 尺寸: '15cm' }`）与数组
 * （`[{ label, value }]` / 字符串数组 / JSON 字符串）—— 两种都接。
 */
const toSpecMap = (raw: unknown): Map<string, string> => {
  const map = new Map<string, string>();
  let source: unknown = raw;

  if (typeof source === 'string') {
    const text = source.trim();
    if (!text) return map;
    try {
      source = JSON.parse(text);
    } catch {
      // 非 JSON 的规格串没有可对比的键值结构，视为无规格（不是错误）
      return map;
    }
  }

  if (Array.isArray(source)) {
    for (const item of source) {
      if (typeof item === 'string') {
        const name = item.trim();
        if (name) map.set(name, name);
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const label = toText(record.label ?? record.name ?? record.key);
      const value = toText(record.value ?? label);
      const name = label || value;
      if (name) map.set(name, value || name);
    }
    return map;
  }

  if (source && typeof source === 'object') {
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
      const name = toText(key);
      if (!name) continue;
      let text = '';
      if (value !== null && typeof value === 'object') {
        try {
          text = JSON.stringify(value);
        } catch {
          text = '';
        }
      } else {
        text = toText(value);
      }
      map.set(name, text || '—');
    }
  }

  return map;
};

const formatPrice = (item: ProductCardData): string =>
  item.rmbPrice !== null && item.rmbPrice > 0 ? `¥${(item.rmbPrice / 100).toFixed(2)}` : '—';

const formatPoints = (item: ProductCardData): string =>
  item.pointsCost !== null && item.pointsCost > 0 ? `${item.pointsCost} 积分` : '—';

const formatStock = (item: ProductCardData): string =>
  item.stock > 0 ? `${item.stock} 件` : '缺货';

const formatPaymentMode = (mode: string): string => {
  const key = toText(mode).toLowerCase();
  if (!key) return '—';
  return PAYMENT_MODE_LABELS[key] || toText(mode);
};

/**
 * 多行商品 → 对比卡。维度 = 价格 / 积分 / 分类 / 库存 / 支付方式
 * + 各行 `specifications` 键的并集（最多 6 项，key 前缀 `spec:` 防撞固定维度）。
 * 每一维的 `values` 长度恒等于 `items.length`（UI 按列号取值的硬契约）。
 */
export const buildProductCompareCard = (
  rows: Row[],
  title = '商品对比',
): ProductCompareCardData => {
  const safeRows = Array.isArray(rows) ? rows : [];
  const items = safeRows.map((row) => buildProductCard(row));

  const dimensions: ProductCompareCardData['dimensions'] = [
    { key: 'price', label: '价格', values: items.map(formatPrice) },
    { key: 'points', label: '积分', values: items.map(formatPoints) },
    { key: 'category', label: '分类', values: items.map((item) => item.category || '—') },
    { key: 'stock', label: '库存', values: items.map(formatStock) },
    {
      key: 'paymentMode',
      label: '支付方式',
      values: items.map((item) => formatPaymentMode(item.paymentMode)),
    },
  ];

  const specMaps = safeRows.map((row) => toSpecMap(row?.specifications));
  const specNames: string[] = [];
  for (const specMap of specMaps) {
    for (const name of specMap.keys()) {
      if (specNames.length >= MAX_SPEC_DIMENSIONS) break;
      if (!specNames.includes(name)) specNames.push(name);
    }
    if (specNames.length >= MAX_SPEC_DIMENSIONS) break;
  }

  for (const name of specNames) {
    dimensions.push({
      key: `spec:${name}`,
      label: name,
      values: specMaps.map((specMap) => specMap.get(name) || '—'),
    });
  }

  return {
    kind: 'product_compare',
    title,
    items,
    dimensions,
  };
};

/** 新闻行 → 新闻卡（链接固定 `/news/:id`，无 id 时退到资讯列表） */
export const buildNewsCard = (row: Row): NewsCardData => {
  const id = toText(row?.id);
  return {
    kind: 'news',
    id,
    title: toText(row?.title),
    excerpt: toText(row?.excerpt),
    image: resolveDbCardImage(row?.image || ''),
    date: toText(row?.date),
    author: toText(row?.author),
    category: toText(row?.category),
    url: id ? `/news/${id}` : NEWS_LIST_URL,
  };
};

/** 活动行 → 活动卡（链接固定 `/newsroom?tab=activities`） */
export const buildActivityCard = (row: Row): ActivityCardData => ({
  kind: 'activity',
  id: toText(row?.id),
  title: toText(row?.title),
  image: resolveDbCardImage(row?.image || ''),
  date: toText(row?.date),
  description: toText(row?.description),
  url: ACTIVITY_URL,
});

/** 帖子正文去 HTML 标签 + 常见实体解码，折叠空白（excerpt 只放纯文本） */
const stripHtml = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();

const resolvePostAuthor = (row: Row): string => {
  const direct = toText(row?.author_username ?? row?.authorUsername ?? row?.author_name);
  if (direct) return direct;
  const author = row?.author;
  if (typeof author === 'string') return author.trim();
  if (author && typeof author === 'object') {
    return toText(author.username ?? author.name);
  }
  return '';
};

const resolvePostCover = (row: Row): string => {
  const raw =
    row?.cover_image_url ||
    row?.coverImageUrl ||
    row?.coverImage ||
    row?.images?.[0]?.url ||
    row?.forum_post_images?.[0]?.url ||
    '';
  return resolveDbCardImage(raw);
};

/**
 * 帖子行 → 论坛帖卡。兼容列表接口归一行（`author_username` / `like_count` /
 * `cover_image_url`，见 `post-api.js` 的 `formatPosts` + `normalizePostListRecord`）
 * 与直出 DB 行（`author` 对象等）；链接固定 `/forum/post/:id`。
 */
export const buildForumPostCard = (row: Row): ForumPostCardData => {
  const id = toText(row?.id);
  const rawContent = row?.content || row?.body || row?.search_excerpt || row?.title || '';
  return {
    kind: 'forum_post',
    id,
    title: toText(row?.title),
    excerpt: stripHtml(rawContent).slice(0, POST_EXCERPT_MAX_LENGTH),
    author: resolvePostAuthor(row),
    coverImage: resolvePostCover(row),
    likeCount: toInt(row?.like_count ?? row?.likeCount, 0),
    commentCount: toInt(row?.comment_count ?? row?.commentCount, 0),
    createdAt: toText(row?.created_at ?? row?.createdAt),
    tag: toText(row?.tag),
    url: id ? `/forum/post/${id}` : FORUM_LIST_URL,
  };
};
