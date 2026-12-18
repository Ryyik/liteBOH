/**
 * agent-engine.ts — 框架无关的 tool loop 编排：
 *   build messages → transport.chat →（tool_calls? 执行工具 → tool_result 回填 → 续流）→ 收尾。
 * 不持久化、不碰 UI；V2 store / 岛 / 论坛内联卡共用。
 */
import type { AgentEvent, AgentMessage, AgentToolResult } from './types.js';
import type { AgentTool } from './tools/registry.js';
import { normalizeToolArgs, toolDefs } from './tools/registry.js';
import type { AgentChatRequest, AgentChatResult, AgentTransport } from './transport.js';
import { defaultAgentTransport } from './transport.js';

export type ToolOverride = {
  force?: Array<{ name: string; args?: Record<string, unknown> }>;
  disable?: string[];
};

export type AgentUsage = { inputTokens?: number; outputTokens?: number };

export type RunAgentTurnOptions = {
  modeId: string;
  modelId: string;
  systemPrompt: string;
  /** 不含 system 的历史消息（OpenAI 角色形状） */
  history: AgentMessage[];
  userMessage: AgentMessage;
  tools: AgentTool[];
  override?: ToolOverride;
  surface: 'chat' | 'work';
  signal?: AbortSignal;
  title?: boolean;
  transport?: AgentTransport;
  maxToolRounds?: number;
  onToolCallStart?: (call: { callId: string; name: string }) => void;
};

export type RunAgentTurnResult = {
  text: string;
  thinking: string;
  usage?: AgentUsage;
  title?: string;
  rounds: number;
  sources: Array<{ title: string; url: string }>;
};

type RawUsage = { promptTokens?: number; completionTokens?: number };

const safeJsonParse = (raw: string): unknown => {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
};

const toUsage = (usage?: RawUsage): AgentUsage | undefined => {
  if (!usage) return undefined;
  const inputTokens = typeof usage.promptTokens === 'number' ? usage.promptTokens : undefined;
  const outputTokens =
    typeof usage.completionTokens === 'number' ? usage.completionTokens : undefined;
  if (inputTokens === undefined && outputTokens === undefined) return undefined;
  return { inputTokens, outputTokens };
};

const isToolsUnsupportedError = (error: unknown): boolean => {
  const err = error as { status?: number; message?: string; code?: string } | null;
  const status = Number(err?.status || 0);
  if (status !== 400 && status !== 422) return false;
  const message = String(err?.message || err?.code || '');
  return /tool|function/i.test(message);
};

const failure = (content: string, summary: string): AgentToolResult => ({
  ok: false,
  content,
  summary,
});

const sourceKey = (source: { title: string; url: string }) => `${source.url}\n${source.title}`;

export const runAgentTurn = async (
  opts: RunAgentTurnOptions,
  emit: (event: AgentEvent) => void,
): Promise<RunAgentTurnResult> => {
  const transport = opts.transport ?? defaultAgentTransport;
  const maxRounds = opts.maxToolRounds ?? 4;
  const disabled = new Set(opts.override?.disable ?? []);
  let activeTools = opts.tools.filter((tool) => !disabled.has(tool.def.name));
  const forced = opts.override?.force ?? [];
  let toolChoice: AgentChatRequest['toolChoice'] = 'auto';
  if (forced.length) {
    const firstName = forced[0].name;
    if (activeTools.some((tool) => tool.def.name === firstName)) {
      toolChoice = { type: 'function', function: { name: firstName } };
    }
  }

  const messages: AgentMessage[] = [
    { role: 'system', content: opts.systemPrompt },
    ...opts.history,
    opts.userMessage,
  ];
  const sources: Array<{ title: string; url: string }> = [];
  const seenSources = new Set<string>();
  const pushSources = (list?: Array<{ title: string; url: string }>) => {
    for (const source of list ?? []) {
      if (!source?.url) continue;
      const key = sourceKey(source);
      if (seenSources.has(key)) continue;
      seenSources.add(key);
      sources.push({ title: source.title || source.url, url: source.url });
    }
  };

  let fullText = '';
  let fullThinking = '';
  let rawUsage: RawUsage | undefined;
  let title: string | undefined;
  let retriedWithoutTools = false;

  const callChat = async (
    tools: AgentTool[] | undefined,
    choice: AgentChatRequest['toolChoice'],
  ): Promise<AgentChatResult> => {
    let streamedText = '';
    let streamedThinking = '';
    const result = await transport.chat(
      {
        modeId: opts.modeId,
        modelId: opts.modelId,
        messages,
        ...(tools?.length ? { tools: toolDefs(tools), toolChoice: choice } : {}),
        signal: opts.signal,
        title: opts.title,
      },
      {
        onText: (delta) => {
          streamedText += delta;
          emit({ type: 'text_delta', text: delta });
        },
        onThinking: (delta) => {
          streamedThinking += delta;
          emit({ type: 'thinking_delta', thinking: delta });
        },
        onUsage: (usage) => {
          rawUsage = usage;
        },
      },
    );
    fullText += result.text || streamedText;
    fullThinking += result.thinking || streamedThinking;
    if (result.usage) rawUsage = result.usage;
    if (result.title) title = result.title;
    return result;
  };

  for (let round = 0; round < maxRounds; round += 1) {
    let result: AgentChatResult;
    try {
      result = await callChat(activeTools.length ? activeTools : undefined, toolChoice);
    } catch (error) {
      if (
        round === 0 &&
        activeTools.length &&
        !retriedWithoutTools &&
        isToolsUnsupportedError(error)
      ) {
        retriedWithoutTools = true;
        activeTools = [];
        toolChoice = 'auto';
        round -= 1;
        continue;
      }
      throw error;
    }

    if (!result.toolCalls.length) {
      const usage = toUsage(rawUsage);
      if (usage)
        emit({ type: 'usage', inputTokens: usage.inputTokens, outputTokens: usage.outputTokens });
      return { text: fullText, thinking: fullThinking, usage, title, rounds: round + 1, sources };
    }

    messages.push({
      role: 'assistant',
      content: result.text || '',
      tool_calls: result.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.args || '{}' },
      })),
    });

    for (const call of result.toolCalls) {
      const tool = activeTools.find((item) => item.def.name === call.name);
      emit({
        type: 'tool_start',
        callId: call.id,
        name: call.name,
        input: safeJsonParse(call.args),
      });
      opts.onToolCallStart?.({ callId: call.id, name: call.name });
      const forcedArgs = forced.find((item) => item.name === call.name)?.args ?? {};
      let res: AgentToolResult;
      if (!tool) {
        res = failure(`工具失败：未知工具 ${call.name}`, `未知工具 ${call.name}`);
      } else {
        try {
          const args = { ...forcedArgs, ...normalizeToolArgs(call.args) };
          res = await tool.execute(args, { signal: opts.signal, surface: opts.surface });
        } catch (error) {
          res = failure(
            `工具失败：${String((error as Error)?.message || error)}`,
            `${call.name} 失败`,
          );
        }
      }
      const ok = res.ok !== false;
      pushSources(res.sources);
      emit({
        type: 'tool_end',
        callId: call.id,
        name: call.name,
        ok,
        summary: res.summary,
        ...(res.cards ? { cards: res.cards } : {}),
        ...(res.artifact ? { artifact: res.artifact } : {}),
        ...(res.sources ? { sources: res.sources } : {}),
      });
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: res.content,
      });
    }
    toolChoice = 'auto';
  }

  // 轮次用尽：最后一次不带工具的请求收尾
  const finalResult = await callChat(undefined, 'auto');
  const usage = toUsage(rawUsage);
  if (usage)
    emit({ type: 'usage', inputTokens: usage.inputTokens, outputTokens: usage.outputTokens });
  return {
    text: fullText,
    thinking: fullThinking,
    usage,
    title,
    rounds: maxRounds + (finalResult ? 1 : 0),
    sources,
  };
};
