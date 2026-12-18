/**
 * memory_search — 查阅 Bolek 记忆 / 知识库
 *
 * 调用 `@/utils/api/treehole/knowledge-search-api.js` 的 `searchBolekKnowledgeForAI`
 * （边缘函数 boh-ai-retrieval 的向量检索）。`sources` 白名单与 API 模块的
 * `ALLOWED_KNOWLEDGE_SOURCE_TYPES` 同源口径（单测有一致性守卫，防漂移）。
 */
import type { AgentTool } from './registry.js';
import { searchBolekKnowledgeForAI } from '@/utils/api/treehole/knowledge-search-api.js';
import { truncate, errorMessage } from './web-search.js';

export const ALLOWED_MEMORY_SOURCES = [
  'core_memory',
  'shared_memory',
  'cloud_entry',
  'knowledge_base',
  'forum_memory',
  'site_news',
  'site_activity',
] as const;

export type MemorySource = (typeof ALLOWED_MEMORY_SOURCES)[number];

export type MemoryChunk = {
  title: string;
  content: string;
  source_type: string;
  source_id: string;
  similarity: number | null;
};

export const MEMORY_CHUNK_LIMIT = 6;
export const MEMORY_CHUNK_CONTENT_MAX = 260;

/** 只保留白名单内的合法来源（去重保序）；单个字符串也接受 */
export const normalizeMemorySources = (raw: unknown): string[] => {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const out: string[] = [];
  for (const item of list) {
    const value = String(item ?? '').trim();
    if (!value) continue;
    if (!(ALLOWED_MEMORY_SOURCES as readonly string[]).includes(value)) continue;
    if (!out.includes(value)) out.push(value);
  }
  return out;
};

/**
 * 归一 RPC `match_boh_ai_knowledge_chunks` 的 chunk 行：
 * 取 `{ title, content, source_type, source_id, similarity }`，content 每条截 260 字、
 * 最多 6 条；空内容 / 非对象行直接丢弃。
 */
export const normalizeMemoryChunks = (chunks: unknown): MemoryChunk[] => {
  const list = Array.isArray(chunks) ? chunks : [];
  const out: MemoryChunk[] = [];
  for (const raw of list) {
    if (out.length >= MEMORY_CHUNK_LIMIT) break;
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const content = truncate(row.content, MEMORY_CHUNK_CONTENT_MAX);
    if (!content) continue;
    const similarity = Number(row.similarity);
    out.push({
      title: String(row.title ?? '').trim(),
      content,
      source_type: String(row.source_type ?? '').trim(),
      source_id: String(row.source_id ?? '').trim(),
      similarity: Number.isFinite(similarity) ? similarity : null,
    });
  }
  return out;
};

type KnowledgeSearchResponse = {
  ok?: boolean;
  data?: { chunks?: unknown } | null;
  error?: { message?: string } | null;
};

const runSearch = (input: Record<string, unknown>): Promise<KnowledgeSearchResponse> =>
  searchBolekKnowledgeForAI(input) as Promise<KnowledgeSearchResponse>;

const fail = (message: string): { ok: false; content: string; summary: string } => ({
  ok: false,
  content: `工具失败：${message}`,
  summary: '查阅 Bolek 记忆失败',
});

export const memorySearchTool: AgentTool = {
  def: {
    name: 'memory_search',
    description:
      '查阅 Bolek 的记忆与知识库（核心记忆、共享记忆、个人 Cloud+ 云内容、知识库、论坛记忆、站内新闻与活动）。涉及用户个人内容或既往沉淀知识时调用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '要检索的关键词或问题' },
        sources: {
          type: 'array',
          items: { type: 'string', enum: [...ALLOWED_MEMORY_SOURCES] },
          description: '可选：限定来源类型；传 ["cloud_entry"] 只查个人 Cloud+ 云内容',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  execute: async (args) => {
    const query = String(args?.query ?? '').trim();
    if (!query) return fail('缺少检索关键词');
    const sources = normalizeMemorySources(args?.sources);
    try {
      const res = await runSearch({
        query,
        sourceTypes: sources.length ? sources : undefined,
        limit: MEMORY_CHUNK_LIMIT,
        ensureIndexed: true,
      });
      if (!res?.ok) {
        const message = String(res?.error?.message || '记忆检索暂时不可用');
        return fail(message);
      }
      const chunks = normalizeMemoryChunks(res?.data?.chunks);
      const content = chunks.length
        ? chunks
            .map((chunk, index) => {
              const title = chunk.title || '未命名记忆';
              const source = chunk.source_type ? `（${chunk.source_type}）` : '';
              return `[M${index + 1}] ${title}${source}\n${chunk.content}`;
            })
            .join('\n\n')
        : '没有查到相关记忆';
      return {
        content,
        summary: `查阅 Bolek 记忆（${chunks.length} 条）`,
      };
    } catch (error) {
      return fail(errorMessage(error));
    }
  },
};
