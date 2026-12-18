/**
 * BOH AI V2（框架无关）基础类型
 *
 * 后续任务（AgentEngine / 工具注册表 / 传输层 / 上下文构建 / React 岛与 Vue 岛）
 * 共用这里的同一套签名；改字段名要同步改所有消费方。
 */
import type { SiteCard } from './cards.js';

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export type AgentToolCall = { id: string; name: string; args: unknown };

export type AgentMessage = {
  role: ChatRole;
  content:
    | string
    | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
};

export type AgentToolDef = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AgentToolResult = {
  /** 工具是否成功（缺省视为成功；失败的工具显式设 false） */
  ok?: boolean;
  /** 给模型看的紧凑证据（≤ 约定字数） */
  content: string;
  /** 步骤时间线文案 */
  summary: string;
  cards?: SiteCard[];
  artifact?: WorkArtifact;
  sources?: Array<{ title: string; url: string }>;
};

export type AgentEvent =
  | { type: 'thinking_delta'; thinking: string }
  | { type: 'text_delta'; text: string }
  | { type: 'tool_start'; callId: string; name: string; input: unknown }
  | {
      type: 'tool_end';
      callId: string;
      name: string;
      ok: boolean;
      summary: string;
      cards?: SiteCard[];
      artifact?: WorkArtifact;
      sources?: Array<{ title: string; url: string }>;
    }
  | { type: 'usage'; inputTokens?: number; outputTokens?: number };

export type WorkArtifact = {
  id: string;
  kind: 'html' | 'markdown' | 'docx' | 'pptx' | 'csv';
  title: string;
  content: string;
};
