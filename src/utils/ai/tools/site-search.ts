/**
 * site_search — 站内真实内容检索并返回 canonical 卡片
 *
 * 卡片一律由 `@/utils/api/ai-site-content-api.js` 调用 `@/utils/ai/cards.ts` 的构建器
 * 从 DB 行生成；本文件只把工具参数映射为查询条件（kind / query / ids），不向卡片写入
 * 任何模型提供的字段（价格 / 图片 / URL 全部来自 DB 行与固定路由）。
 */
import type { SiteCard } from '../cards.js';
import type { AgentTool } from './registry.js';
import {
  searchProductsForCards,
  compareProductsForCards,
  searchNewsForCards,
  searchActivitiesForCards,
  searchPostsForCards,
} from '@/utils/api/ai-site-content-api.js';
import { truncate, errorMessage } from './web-search.js';

export const SITE_SEARCH_KINDS = ['product', 'news', 'activity', 'post', 'compare'] as const;
export type SiteSearchKind = (typeof SITE_SEARCH_KINDS)[number];

const KIND_LABELS: Record<SiteSearchKind, string> = {
  product: '商品',
  news: '新闻',
  activity: '活动',
  post: '帖子',
  compare: '商品对比',
};

const PRODUCT_LIMIT = 4;
const COMPARE_LIMIT = 4;
const NEWS_LIMIT = 5;
const ACTIVITY_LIMIT = 5;
const POST_LIMIT = 4;
const EVIDENCE_MAX = 500;
const EVIDENCE_LINE_MAX = 120;

/** 单张卡片 → 一行紧凑证据（对比卡没有 id，改带参与对比的商品名） */
export const formatSiteCardEvidence = (card: SiteCard): string => {
  if (card.kind === 'product_compare') {
    const names = card.items
      .map((item) => item.title)
      .filter(Boolean)
      .join(' / ');
    return `[卡片 ${card.kind}] ${card.title}${names ? `（${names}）` : ''}`;
  }
  return `[卡片 ${card.kind} #${card.id}] ${card.title}`;
};

/** 多张卡片 → 紧凑证据文本（每卡一行、总长 ≤ 500 字） */
export const buildSiteEvidence = (cards: SiteCard[]): string => {
  if (!Array.isArray(cards) || !cards.length) return '';
  const lines = cards.map((card) => truncate(formatSiteCardEvidence(card), EVIDENCE_LINE_MAX));
  return truncate(lines.join('\n'), EVIDENCE_MAX);
};

const emptyContent = (kind: SiteSearchKind): string =>
  kind === 'compare' ? '没有找到可对比的商品' : `没有找到相关${KIND_LABELS[kind]}`;

type SiteQueryInput = { query?: string; ids?: unknown[]; limit?: number };

// 数据层是 JS（checkJs:false），`ids = []` 会被推断成 never[]；这里按真实出口类型声明一次。
const queryProducts = searchProductsForCards as unknown as (
  input: SiteQueryInput,
) => Promise<SiteCard[]>;
const queryCompare = compareProductsForCards as unknown as (
  input: SiteQueryInput,
) => Promise<SiteCard | null>;
const queryNews = searchNewsForCards as unknown as (input: SiteQueryInput) => Promise<SiteCard[]>;
const queryActivities = searchActivitiesForCards as unknown as (
  input: SiteQueryInput,
) => Promise<SiteCard[]>;
const queryPosts = searchPostsForCards as unknown as (input: SiteQueryInput) => Promise<SiteCard[]>;

const fail = (message: string): { ok: false; content: string; summary: string } => ({
  ok: false,
  content: `工具失败：${message}`,
  summary: '站内检索失败',
});

export const siteSearchTool: AgentTool = {
  def: {
    name: 'site_search',
    description:
      '检索站内真实内容并返回站内卡片：商品 product、商品对比 compare、新闻 news、活动 activity、论坛帖子 post。涉及站内商品、资讯、活动或帖子时调用；价格、图片、链接以卡片为准，不要编造。',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...SITE_SEARCH_KINDS],
          description:
            '检索类型：product 商品 / compare 商品对比 / news 新闻 / activity 活动 / post 论坛帖子',
        },
        query: { type: 'string', description: '可选：检索关键词；不传时按默认列表返回' },
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：商品 ID 列表（product / compare 优先按 ids 精准取）',
        },
        view: {
          type: 'string',
          description:
            '可选：视图提示（如 shop / newsroom / forum），仅作检索上下文，不改变卡片字段',
        },
      },
      required: ['kind'],
      additionalProperties: false,
    },
  },
  execute: async (args) => {
    const rawKind = String(args?.kind ?? '').trim();
    if (!(SITE_SEARCH_KINDS as readonly string[]).includes(rawKind)) {
      return fail('不支持的站内检索类型');
    }
    const kind = rawKind as SiteSearchKind;
    const query = String(args?.query ?? '').trim();
    const ids = Array.isArray(args?.ids) ? args.ids : [];
    // view 只作上下文提示接受，不参与查询（卡片字段永远只来自 DB 行）
    try {
      let cards: SiteCard[];
      if (kind === 'product') {
        cards = (await queryProducts({ query, ids, limit: PRODUCT_LIMIT })) ?? [];
      } else if (kind === 'compare') {
        const card = await queryCompare({ query, ids, limit: COMPARE_LIMIT });
        cards = card ? [card] : [];
      } else if (kind === 'news') {
        cards = (await queryNews({ query, limit: NEWS_LIMIT })) ?? [];
      } else if (kind === 'activity') {
        cards = (await queryActivities({ query, limit: ACTIVITY_LIMIT })) ?? [];
      } else {
        cards = (await queryPosts({ query, limit: POST_LIMIT })) ?? [];
      }
      const evidence = buildSiteEvidence(cards);
      return {
        content: evidence || emptyContent(kind),
        summary: `检索站内${KIND_LABELS[kind]}（${cards.length} 项）`,
        ...(cards.length ? { cards } : {}),
      };
    } catch (error) {
      return fail(errorMessage(error));
    }
  },
};
