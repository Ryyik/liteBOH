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

const DEFAULT_MAX_TOOL_ROUNDS = 10;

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

const TOOL_TIMEOUT_MS = 20_000;

/** 参数键序归一：同一组参数不同键序也命中缓存，避免重复调用。 */
const stableArgsKey = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableArgsKey).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableArgsKey(obj[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
};

/** 单次工具执行护栏：20s 超时 + 用户停止立即返回失败，避免网络工具把整轮卡死。 */
const executeToolWithGuard = async (
  tool: AgentTool,
  args: Record<string, unknown>,
  name: string,
  opts: Pick<RunAgentTurnOptions, 'signal' | 'surface'>,
): Promise<AgentToolResult> => {
  if (opts.signal?.aborted) {
    return failure('工具已取消', `${name} 已取消`);
  }
  const controller = new AbortController();
  let timedOut = false;
  const onOuterAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TOOL_TIMEOUT_MS);
  const abortPromise = new Promise<AgentToolResult>((resolve) => {
    controller.signal.addEventListener(
      'abort',
      () => {
        resolve(
          timedOut
            ? failure(`工具执行超时（${TOOL_TIMEOUT_MS / 1000} 秒）`, `${name} 超时`)
            : failure('工具已取消', `${name} 已取消`),
        );
      },
      { once: true },
    );
  });
  try {
    const execPromise = tool
      .execute(args, { signal: controller.signal, surface: opts.surface })
      .catch((error) =>
        failure(`工具失败：${String((error as Error)?.message || error)}`, `${name} 失败`),
      );
    return await Promise.race([execPromise, abortPromise]);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onOuterAbort);
  }
};

const hasToolProtocol = (messages: AgentMessage[]): boolean =>
  messages.some((message) => message.role === 'tool' || Boolean(message.tool_calls?.length));

/**
 * 部分渠道不支持 OpenAI 原生 tool 协议（只认 content 文本）：把历史里的
 * assistant.tool_calls + tool 消息摊平成普通对话，让模型仍能基于真实结果继续回答。
 * 原位替换保持顺序（assistant 文本 + 合并后的 tool 结果 user 消息）。
 */
const flattenToolProtocolMessages = (messages: AgentMessage[]): AgentMessage[] => {
  const flat: AgentMessage[] = [];
  const callNames = new Map<string, string>();
  let pendingResults: string[] = [];
  const flushResults = () => {
    if (!pendingResults.length) return;
    flat.push({
      role: 'user',
      content: `工具执行结果：\n\n${pendingResults.join('\n\n')}\n\n请基于以上真实结果继续回答，不要重复调用同一工具。`,
    });
    pendingResults = [];
  };
  const resultOf = (message: AgentMessage) => {
    const name = callNames.get(message.tool_call_id || '') || message.name || '工具';
    const content = typeof message.content === 'string' ? message.content : '';
    pendingResults.push(`【${name}】\n${content}`);
  };
  for (const message of messages) {
    if (message.role === 'tool') {
      resultOf(message);
      continue;
    }
    flushResults();
    if (message.role === 'assistant' && message.tool_calls?.length) {
      for (const call of message.tool_calls) {
        if (call?.id && call?.function?.name) callNames.set(call.id, call.function.name);
      }
      const { tool_calls: _calls, ...rest } = message;
      flat.push(rest);
      continue;
    }
    flat.push(message);
  }
  flushResults();
  messages.splice(0, messages.length, ...flat);
  return messages;
};

export const runAgentTurn = async (
  opts: RunAgentTurnOptions,
  emit: (event: AgentEvent) => void,
): Promise<RunAgentTurnResult> => {
  const transport = opts.transport ?? defaultAgentTransport;
  const maxRounds = opts.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS;
  const disabled = new Set(opts.override?.disable ?? []);
  const activeTools = opts.tools.filter((tool) => !disabled.has(tool.def.name));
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
  let nativeToolsEnabled = true;
  let toolsFallbackStage = 0;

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

  const executedCalls = new Map<string, AgentToolResult>();
  const seenCallIds = new Set<string>();

  for (let round = 0; round < maxRounds; round += 1) {
    let result: AgentChatResult;
    try {
      result = await callChat(
        nativeToolsEnabled && activeTools.length ? activeTools : undefined,
        nativeToolsEnabled ? toolChoice : 'auto',
      );
    } catch (error) {
      if (activeTools.length && nativeToolsEnabled && isToolsUnsupportedError(error)) {
        // 第一层：历史里已有 tool_calls / tool 消息被渠道拒绝 → 摊平成普通对话再试一次。
        if (toolsFallbackStage === 0 && hasToolProtocol(messages)) {
          flattenToolProtocolMessages(messages);
          toolsFallbackStage = 1;
          toolChoice = 'auto';
          round -= 1;
          continue;
        }
        // 第二层：渠道本身不接受 tools 参数 → 不再下发 tools，但保留 activeTools 供 DSML 文本调用执行。
        if (toolsFallbackStage < 2) {
          nativeToolsEnabled = false;
          toolsFallbackStage = 2;
          toolChoice = 'auto';
          if (hasToolProtocol(messages)) flattenToolProtocolMessages(messages);
          round -= 1;
          continue;
        }
      }
      throw error;
    }

    if (!result.toolCalls.length) {
      const usage = toUsage(rawUsage);
      if (usage)
        emit({ type: 'usage', inputTokens: usage.inputTokens, outputTokens: usage.outputTokens });
      return { text: fullText, thinking: fullThinking, usage, title, rounds: round + 1, sources };
    }

    // 工具调用 id 全轮唯一：DSML 解析出的 id 每轮都从 0 开始，不重命名会让
    // 多轮历史出现重复 tool_call_id（上游 400 + 前端 tool_end 错配）。
    const calls = result.toolCalls.map((call, index) => {
      const base = call.id || `call_${round}_${index}`;
      let id = base;
      let seq = 1;
      while (seenCallIds.has(id)) {
        id = `${base}_r${round + 1}_${index + 1}${seq > 1 ? `_${seq}` : ''}`;
        seq += 1;
      }
      seenCallIds.add(id);
      return { ...call, id };
    });
    const hasDsmlCalls = calls.some((call) => call.id.startsWith('call_dsml_'));
    const useNativeToolMessages = nativeToolsEnabled && !hasDsmlCalls;

    messages.push(
      useNativeToolMessages
        ? {
            role: 'assistant',
            content: result.text || '',
            tool_calls: calls.map((call) => ({
              id: call.id,
              type: 'function',
              function: { name: call.name, arguments: call.args || '{}' },
            })),
          }
        : {
            role: 'assistant',
            content: result.text || `[调用工具：${calls.map((call) => call.name).join('、')}]`,
          },
    );

    const roundKeys = new Set<string>();
    const slots = calls.map((call) => {
      const tool = activeTools.find((item) => item.def.name === call.name);
      const forcedArgs = forced.find((item) => item.name === call.name)?.args ?? {};
      const args = { ...forcedArgs, ...normalizeToolArgs(call.args) };
      const key = `${call.name}:${stableArgsKey(args)}`;
      const cached = executedCalls.get(key);
      const duplicate = !cached && roundKeys.has(key);
      if (!cached && !duplicate) roundKeys.add(key);
      return {
        call,
        tool,
        args,
        key,
        cached,
        duplicate,
        res: undefined as AgentToolResult | undefined,
      };
    });
    for (const slot of slots) {
      if (slot.cached) continue;
      emit({
        type: 'tool_start',
        callId: slot.call.id,
        name: slot.call.name,
        input: safeJsonParse(slot.call.args),
      });
      opts.onToolCallStart?.({ callId: slot.call.id, name: slot.call.name });
    }
    // 同一轮里的多个工具调用并行执行；重复参数直接复用结果，不重复打网络。
    await Promise.all(
      slots
        .filter((slot) => !slot.cached && !slot.duplicate)
        .map(async (slot) => {
          if (!slot.tool) {
            slot.res = failure(
              `工具失败：未知工具 ${slot.call.name}`,
              `未知工具 ${slot.call.name}`,
            );
            return;
          }
          slot.res = await executeToolWithGuard(slot.tool, slot.args, slot.call.name, opts);
        }),
    );
    if (opts.signal?.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }

    const flattenedResults: string[] = [];
    for (const slot of slots) {
      const { call } = slot;
      const cached = slot.cached ?? (slot.duplicate ? executedCalls.get(slot.key) : undefined);
      if (cached) {
        if (useNativeToolMessages) {
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: `${cached.content}\n（同一工具/参数本轮已执行过，请直接基于已有结果回答，不要重复调用。）`,
          });
        } else {
          flattenedResults.push(
            `【${call.name}】参数：${call.args || '{}'}\n结果：${cached.content}\n（重复调用已跳过，复用上次结果）`,
          );
        }
        emit({
          type: 'tool_end',
          callId: call.id,
          name: call.name,
          ok: true,
          summary: '重复调用已跳过（复用上次结果）',
        });
        continue;
      }
      const res = slot.res ?? failure('工具失败：无结果', `${call.name} 失败`);
      if (res.ok !== false) executedCalls.set(slot.key, res);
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
      if (useNativeToolMessages) {
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: res.content,
        });
      } else {
        flattenedResults.push(`【${call.name}】参数：${call.args || '{}'}\n结果：${res.content}`);
      }
    }
    if (!useNativeToolMessages && flattenedResults.length) {
      messages.push({
        role: 'user',
        content: `工具执行结果：\n\n${flattenedResults.join('\n\n')}\n\n请基于以上真实结果继续回答，不要重复调用同一工具。`,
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
