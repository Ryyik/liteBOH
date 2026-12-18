/**
 * web_search — 联网检索（Tavily 通道优先，失败回落免费通道）
 *
 * 只调用 `@/utils/api/api-key-runtime-api.js` 的边缘函数包装（不引用 `src/views/Bolek/**`，
 * 那条旧链路属于视图层）。模型没调本工具就不会发起任何联网请求。
 */
import type { AgentTool } from './registry.js';
import { searchVaultTavily, searchVaultFree } from '@/utils/api/api-key-runtime-api.js';

const MAX_RESULTS = 5;
const RESULT_CONTENT_MAX = 300;
// 两条通道各自 12s：与 V1 联网搜索的通道超时一致，避免单次工具调用拖死整轮
const SEARCH_TIMEOUT_MS = 12_000;

/**
 * 按 Unicode 码点截断到不超过 max 个字符（含截断省略号 `…`）；空值 / 非正上限 → ''。
 * 保留原有换行（多行证据拼接依赖它）。
 */
export const truncate = (value: unknown, max: number): string => {
  const text = String(value ?? '').trim();
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (!limit) return '';
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  if (limit === 1) return '…';
  return `${chars.slice(0, limit - 1).join('')}…`;
};

/** 取异常文案（空文案回落「未知错误」，避免「工具失败：」后面什么都没有） */
export const errorMessage = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message.trim() || '未知错误';
};

type WebResultRow = { title?: unknown; url?: unknown; content?: unknown; snippet?: unknown };

type VaultSearchResponse = {
  ok?: boolean;
  data?: { results?: WebResultRow[]; answer?: string } | null;
  error?: { message?: string } | null;
};

const toResults = (response: VaultSearchResponse | null | undefined): WebResultRow[] => {
  const results = response?.data?.results;
  return Array.isArray(results) ? results : [];
};

type VaultSearchOptions = {
  payload: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
};

// JS 模块（checkJs:false）对解构参数的类型推断不含 `signal`（实际 invokeRuntime 会读它），
// 这里按真实调用约定显式声明一次，避免在下游写重复的 as 断言。
type VaultSearchInvoker = (options: VaultSearchOptions) => Promise<VaultSearchResponse>;

const callTavily = (payload: Record<string, unknown>, signal?: AbortSignal) =>
  (searchVaultTavily as unknown as VaultSearchInvoker)({
    payload,
    timeoutMs: SEARCH_TIMEOUT_MS,
    signal,
  });

const callFree = (payload: Record<string, unknown>, signal?: AbortSignal) =>
  (searchVaultFree as unknown as VaultSearchInvoker)({
    payload,
    timeoutMs: SEARCH_TIMEOUT_MS,
    signal,
  });

const fail = (
  message: string,
  summary = '联网检索失败',
): { ok: false; content: string; summary: string } => ({
  ok: false,
  content: `工具失败：${message}`,
  summary,
});

export const webSearchTool: AgentTool = {
  def: {
    name: 'web_search',
    description:
      '联网检索实时网页信息（新闻、资料、站外事实）。问题需要最新或站外信息时调用；站内商品、帖子、资讯请用 site_search。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词或问题' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  execute: async (args, ctx) => {
    const query = String(args?.query ?? '').trim();
    if (!query) return fail('缺少检索关键词');
    if (ctx?.signal?.aborted) return fail('联网检索已取消');

    const payload = { query, max_results: MAX_RESULTS, include_answer: false };
    try {
      let response = await callTavily(payload, ctx?.signal);
      if (!response?.ok) {
        // 外层已中断（用户取消 / 超时）：不再浪费一次兜底请求
        if (ctx?.signal?.aborted) return fail('联网检索已取消');
        response = await callFree(payload, ctx?.signal);
      }
      if (!response?.ok) {
        const message = String(response?.error?.message || '联网搜索暂时不可用');
        return fail(message);
      }

      const results = toResults(response);
      const top = results.slice(0, MAX_RESULTS);
      const lines = top.map((row, index) => {
        const title = String(row?.title ?? '').trim();
        const url = String(row?.url ?? '').trim();
        const body = truncate(row?.content ?? row?.snippet ?? '', RESULT_CONTENT_MAX);
        return `[W${index + 1}] ${title}\n${url}\n${body}`;
      });
      return {
        content: lines.length ? lines.join('\n\n') : '未找到相关网页结果',
        summary: `联网检索「${query}」（${results.length} 条）`,
        sources: top.map((row) => ({
          title: String(row?.title ?? '').trim(),
          url: String(row?.url ?? '').trim(),
        })),
      };
    } catch (error) {
      return fail(errorMessage(error));
    }
  },
};
