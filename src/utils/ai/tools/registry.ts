/**
 * BOH AI V2 工具注册表
 *
 * 四个工具：web_search / memory_search / site_search / create_artifact。
 * 工具只做「取证 / 建产物」，不直接生成回答；卡片 payload 一律由
 * `@/utils/ai/cards.ts` 的构建器从 DB 行生成（工具参数不决定价格 / 图片 / URL 字段）。
 * 模型的工具调用完全由引擎自主决定 —— 没调工具就不会发起任何检索。
 */
import type { AgentToolDef, AgentToolResult } from '../types.js';
import { webSearchTool } from './web-search.js';
import { memorySearchTool } from './memory-search.js';
import { siteSearchTool } from './site-search.js';
import { createArtifactTool } from './create-artifact.js';

export type AgentTool = {
  def: AgentToolDef;
  execute: (
    args: Record<string, unknown>,
    ctx: { signal?: AbortSignal; surface: 'chat' | 'work' },
  ) => Promise<AgentToolResult & { ok?: boolean }>;
};

export const createToolRegistry = (): AgentTool[] => [
  webSearchTool,
  memorySearchTool,
  siteSearchTool,
  createArtifactTool,
];

/** 给模型看的工具定义清单；传 allow 时只保留名单内的工具（空数组 = 一个都不给） */
export const toolDefs = (tools: AgentTool[], allow?: string[]): AgentToolDef[] => {
  const list = Array.isArray(tools) ? tools : [];
  if (!Array.isArray(allow)) return list.map((tool) => tool.def);
  const allowed = new Set(allow);
  return list.filter((tool) => allowed.has(tool.def.name)).map((tool) => tool.def);
};

/**
 * 归一模型传入的工具参数：
 * 空串 / null / undefined / 非对象 JSON / JSON.parse 失败 / 数组等 → `{}`。
 * 失败不抛错：模型偶尔给出截断的 JSON，当作空参数由工具自己兜底。
 */
export const normalizeToolArgs = (raw: unknown): Record<string, unknown> => {
  if (raw === null || raw === undefined) return {};
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return {};
    } catch {
      // 非法 JSON：当作空参数（不自造字段，见上方归一约定）
      return {};
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  return {};
};
