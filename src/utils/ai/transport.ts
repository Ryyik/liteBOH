/**
 * transport.ts — V2 传输层（自 `islands/ai-chat/app/services/api/boh-transport.ts` 迁入）。
 *
 * 两条能力共用同一把传输：
 *   1. 旧 `bohFetch`：chat-demo 的 Anthropic 风格请求接到主站运行时（附件/语音已下线；
 *      本任务保留 `/anthropic/v1/messages` 兼容路径直到 store 切走）。
 *   2. `agentChat`：OpenAI 兼容 tool calling 循环的流式请求（`tools`/`tool_choice` 透传，
 *      上游 `tool_calls` 增量累积后返回）。EF `runtime-chat-stream` 原样转发 SSE 字节。
 *
 * 真源边界：模型清单 → `bolek-model-config-api`；流式与鉴权 → `api-key-runtime-api`；
 * 模型路由仍由 EF 按 `mode` 决定（payload.model 仅占位）。
 */

import type { AgentMessage, AgentToolDef } from './types.js';
import { callVaultSiliconChatStream, getAiQuotaStatus } from '@/utils/api/api-key-runtime-api.js';
import {
  buildBolekRuntimeModels,
  listActiveBolekModelConfigs,
} from '@/utils/api/bolek-model-config-api.js';
import {
  createReasoningFilterState,
  feedReasoningChunk,
  flushReasoningFilter,
  noteReasoningPayload,
} from './reasoning-filter.js';
import type { ReasoningFilterState } from './reasoning-filter.js';

/** 假源站：只用于给 chat-demo 的 URL 拼接一个可路由的前缀。 */
export const API_ORIGIN = 'https://boh-runtime.local';

/* ─────────────────────────── Agent transport（tool calling）─────────────────────────── */

export type AgentChatRequest = {
  modeId: string;
  modelId: string;
  messages: AgentMessage[];
  tools?: AgentToolDef[];
  toolChoice?: 'auto' | 'required' | { type: 'function'; function: { name: string } };
  signal?: AbortSignal;
  title?: boolean;
};

export type AgentChatHandlers = {
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  onUsage: (usage: { promptTokens?: number; completionTokens?: number }) => void;
};

export type AgentChatResult = {
  text: string;
  thinking: string;
  toolCalls: Array<{ id: string; name: string; args: string }>;
  finishReason: string;
  title?: string;
  usage?: { promptTokens?: number; completionTokens?: number };
};

export type AgentTransport = {
  chat: (req: AgentChatRequest, handlers: AgentChatHandlers) => Promise<AgentChatResult>;
};

/** 组 OpenAI 兼容的流式请求体；无 tools 时不带 tools / tool_choice 字段。 */
export const buildAgentRequestPayload = (req: AgentChatRequest): Record<string, unknown> => {
  const payload: Record<string, unknown> = {
    model: `boh:${req.modeId}`,
    messages: req.messages,
    stream: true,
    temperature: 0.7,
    max_tokens: 4096,
  };
  if (req.tools?.length) {
    payload.tools = req.tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
    payload.tool_choice = req.toolChoice ?? 'auto';
  }
  return payload;
};

/** 流式增量累积状态（纯数据；便于单测 tool_calls/thinking/usage 解析）。 */
export type AgentStreamState = {
  text: string;
  thinking: string;
  toolCalls: Map<number, { id: string; name: string; args: string }>;
  finishReason: string;
  title: string;
  usage?: { promptTokens?: number; completionTokens?: number };
  /** 可能是 DSML 工具调用起点的尾部文本（<、<｜D… 等），等下一片再判定 */
  pendingText: string;
  /** 收到 DSML 起点后，后续文本不再当正文流式展示，统一攒到这里解析工具调用 */
  dsmlMode: boolean;
  dsmlText: string;
  /** 模型把思考写进 content（GLM-Z1 裸闭合等）时的流式分流状态 */
  reasoning: ReasoningFilterState;
  /** 模型把思考写进独立字段（如 reasoning_content）时的分流状态：默认已在思考态，
      遇到 `</think>` 后把余下文本归正文（兼容渠道把整段输出塞进 reasoning 字段） */
  thinkingField: ReasoningFilterState;
};

export const createAgentStreamState = (modelHint = ''): AgentStreamState => ({
  text: '',
  thinking: '',
  toolCalls: new Map(),
  finishReason: '',
  title: '',
  usage: undefined,
  pendingText: '',
  dsmlMode: false,
  dsmlText: '',
  reasoning: createReasoningFilterState(modelHint),
  thinkingField: { ...createReasoningFilterState(''), inThinkingBlock: true },
});

/**
 * DeepSeek 部分模型/网关会把工具调用写成 DSML 文本（而不是 OpenAI `tool_calls` 字段）：
 *   <｜DSML｜function_calls><｜DSML｜invoke name="site_search">
 *   <｜DSML｜parameter name="kind" string="true">product</｜DSML｜parameter>…
 *   </｜DSML｜invoke></｜DSML｜function_calls>
 * 这里把这类文本从可见正文中剥离并解析成工具调用，避免界面出现原始标记、且工具能真正执行。
 */
const DSML_START_RE = /<[\s]*[｜|][\s]*DSML[\s]*[｜|]/i;
const DSML_INVOKE_RE =
  /<[\s]*[｜|][\s]*DSML[\s]*[｜|][\s]*invoke\s+name=["']([^"']+)["'][^>]*>([\s\S]*?)<\s*\/[\s]*[｜|][\s]*DSML[\s]*[｜|][\s]*invoke\s*>/gi;
const DSML_PARAM_RE =
  /<[\s]*[｜|][\s]*DSML[\s]*[｜|][\s]*parameter\s+name=["']([^"']+)["']([^>]*)>([\s\S]*?)<\s*\/[\s]*[｜|][\s]*DSML[\s]*[｜|][\s]*parameter\s*>/gi;
const DSML_TAG_RE = /<[\s]*\/?[\s]*[｜|][\s]*DSML[\s]*[｜|][^>]*>/gi;

const couldBeDsmlPrefix = (tail: string): boolean =>
  tail.length <= 28 && tail.startsWith('<') && /^<[\s｜|DSML]*$/i.test(tail);

export const parseDsmlToolCalls = (
  raw: string,
): { calls: Array<{ id: string; name: string; args: string }>; rest: string } => {
  const text = String(raw || '');
  const calls: Array<{ id: string; name: string; args: string }> = [];
  let match: RegExpExecArray | null;
  DSML_INVOKE_RE.lastIndex = 0;
  while ((match = DSML_INVOKE_RE.exec(text)) !== null) {
    const name = String(match[1] || '').trim();
    if (!name) continue;
    const params: Record<string, unknown> = {};
    let param: RegExpExecArray | null;
    DSML_PARAM_RE.lastIndex = 0;
    while ((param = DSML_PARAM_RE.exec(match[2] || '')) !== null) {
      const key = String(param[1] || '').trim();
      if (!key) continue;
      const attrs = String(param[2] || '');
      const value = String(param[3] ?? '').trim();
      const isString = /string\s*=\s*["']?true["']?/i.test(attrs);
      if (isString) {
        params[key] = value;
      } else {
        try {
          params[key] = JSON.parse(value);
        } catch {
          params[key] = value;
        }
      }
    }
    calls.push({
      id: `call_dsml_${calls.length}`,
      name,
      args: JSON.stringify(params),
    });
  }
  const rest = text.replace(DSML_INVOKE_RE, '').replace(DSML_TAG_RE, '').trim();
  return { calls, rest };
};

const appendContentText = (
  state: AgentStreamState,
  text: string,
  handlers: Pick<AgentChatHandlers, 'onText'>,
): void => {
  if (!text) return;
  state.pendingText = '';
  state.text += text;
  handlers.onText(text);
};

export const queueContentText = (
  state: AgentStreamState,
  rawText: string,
  handlers: Pick<AgentChatHandlers, 'onText'>,
): void => {
  if (!rawText) return;
  if (state.dsmlMode) {
    state.dsmlText += rawText;
    return;
  }
  const combined = state.pendingText + rawText;
  const marker = DSML_START_RE.exec(combined);
  if (marker) {
    if (marker.index > 0) appendContentText(state, combined.slice(0, marker.index), handlers);
    state.pendingText = '';
    state.dsmlMode = true;
    state.dsmlText = combined.slice(marker.index);
    return;
  }
  const lt = combined.lastIndexOf('<');
  if (lt >= 0 && couldBeDsmlPrefix(combined.slice(lt))) {
    const safe = combined.slice(0, lt);
    if (safe) appendContentText(state, safe, handlers);
    state.pendingText = combined.slice(lt);
    return;
  }
  appendContentText(state, combined, handlers);
};

export const flushAgentContent = (
  state: AgentStreamState,
  handlers: Pick<AgentChatHandlers, 'onText'>,
): void => {
  if (!state.pendingText) return;
  const pending = state.pendingText;
  state.pendingText = '';
  if (state.dsmlMode) {
    state.dsmlText += pending;
  } else {
    state.text += pending;
    handlers.onText(pending);
  }
};

export const applyAgentChunk = (
  state: AgentStreamState,
  chunk: unknown,
  handlers: Pick<AgentChatHandlers, 'onText' | 'onThinking' | 'onUsage'>,
): void => {
  const data = (chunk || {}) as Record<string, any>;
  if (data.usage && typeof data.usage === 'object') {
    const usage = {
      promptTokens:
        typeof data.usage.prompt_tokens === 'number' ? data.usage.prompt_tokens : undefined,
      completionTokens:
        typeof data.usage.completion_tokens === 'number' ? data.usage.completion_tokens : undefined,
    };
    state.usage = usage;
    handlers.onUsage(usage);
  }
  if (typeof data.title === 'string' && data.title) {
    state.title = data.title;
  }
  noteReasoningPayload(state.reasoning, data);
  const choice = data.choices?.[0];
  if (!choice) return;
  const delta = choice.delta || {};
  const thinking = pickThinking(delta);
  const text = typeof delta.content === 'string' ? delta.content : '';
  if (thinking) {
    const split = feedReasoningChunk(state.thinkingField, thinking);
    if (split.reasoning) {
      state.thinking += split.reasoning;
      handlers.onThinking(split.reasoning);
    }
    if (split.visible) {
      const filtered = feedReasoningChunk(state.reasoning, split.visible);
      if (filtered.reasoning) {
        state.thinking += filtered.reasoning;
        handlers.onThinking(filtered.reasoning);
      }
      if (filtered.visible) {
        queueContentText(state, filtered.visible, handlers);
      }
    }
  }
  if (text) {
    const filtered = feedReasoningChunk(state.reasoning, text);
    if (filtered.reasoning) {
      state.thinking += filtered.reasoning;
      handlers.onThinking(filtered.reasoning);
    }
    if (filtered.visible) {
      queueContentText(state, filtered.visible, handlers);
    }
  }
  if (Array.isArray(delta.tool_calls)) {
    for (const rawCall of delta.tool_calls) {
      const index = typeof rawCall?.index === 'number' ? rawCall.index : 0;
      const previous = state.toolCalls.get(index) || { id: '', name: '', args: '' };
      const fn = rawCall?.function || {};
      state.toolCalls.set(index, {
        id: rawCall?.id || previous.id || `call_${index}`,
        name: fn.name || previous.name,
        args: previous.args + (typeof fn.arguments === 'string' ? fn.arguments : ''),
      });
    }
  }
  if (choice.finish_reason) state.finishReason = String(choice.finish_reason);
};

/** 收尾：把思考过滤器里悬着的尾巴（前导暂存 / 半截标签）分流后刷出去。 */
export const flushAgentStream = (
  state: AgentStreamState,
  handlers: Pick<AgentChatHandlers, 'onText' | 'onThinking'>,
): void => {
  const fieldTail = flushReasoningFilter(state.thinkingField);
  if (fieldTail.reasoning) {
    state.thinking += fieldTail.reasoning;
    handlers.onThinking(fieldTail.reasoning);
  }
  if (fieldTail.visible) {
    const filtered = feedReasoningChunk(state.reasoning, fieldTail.visible);
    if (filtered.reasoning) {
      state.thinking += filtered.reasoning;
      handlers.onThinking(filtered.reasoning);
    }
    if (filtered.visible) queueContentText(state, filtered.visible, handlers);
  }
  const tail = flushReasoningFilter(state.reasoning);
  if (tail.reasoning) {
    state.thinking += tail.reasoning;
    handlers.onThinking(tail.reasoning);
  }
  if (tail.visible) {
    queueContentText(state, tail.visible, handlers);
  }
  flushAgentContent(state, handlers);
};

export const finalizeAgentStreamState = (state: AgentStreamState): AgentChatResult => {
  const fieldTail = flushReasoningFilter(state.thinkingField);
  if (fieldTail.reasoning) state.thinking += fieldTail.reasoning;
  if (fieldTail.visible) {
    const filtered = feedReasoningChunk(state.reasoning, fieldTail.visible);
    if (filtered.reasoning) state.thinking += filtered.reasoning;
    if (filtered.visible) queueContentText(state, filtered.visible, { onText: () => {} });
  }
  const reasoningTail = flushReasoningFilter(state.reasoning);
  if (reasoningTail.reasoning) state.thinking += reasoningTail.reasoning;
  if (reasoningTail.visible) {
    queueContentText(state, reasoningTail.visible, { onText: () => {} });
  }
  const pending = state.pendingText || '';
  if (pending) {
    state.pendingText = '';
    if (state.dsmlMode) state.dsmlText += pending;
    else state.text += pending;
  }
  const nativeCalls = [...state.toolCalls.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, call]) => ({
      id: call.id || `call_${index}`,
      name: call.name,
      args: call.args,
    }));
  let dsmlCalls: Array<{ id: string; name: string; args: string }> = [];
  if (state.dsmlText) {
    const parsed = parseDsmlToolCalls(state.dsmlText);
    dsmlCalls = parsed.calls;
    if (parsed.rest) {
      state.text += state.text && parsed.rest ? `\n${parsed.rest}` : parsed.rest;
    }
  }
  const toolCalls = [...nativeCalls, ...dsmlCalls];
  const finishReason =
    dsmlCalls.length && (!state.finishReason || state.finishReason === 'stop')
      ? 'tool_calls'
      : state.finishReason || 'stop';
  return {
    text: state.text,
    thinking: state.thinking,
    toolCalls,
    finishReason,
    ...(state.title ? { title: state.title } : {}),
    ...(state.usage ? { usage: state.usage } : {}),
  };
};

const abortError = (signal?: AbortSignal): Error => {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  return new DOMException('The operation was aborted', 'AbortError');
};

export const agentChat = async (
  req: AgentChatRequest,
  handlers: AgentChatHandlers,
): Promise<AgentChatResult> => {
  const response = (await callVaultSiliconChatStream({
    provider: 'boh',
    purpose: 'chat',
    mode: req.modeId,
    apiUrl: '',
    payload: buildAgentRequestPayload(req),
    timeoutMs: 120000,
    signal: req.signal,
  } as any)) as Response;
  const body = response?.body;
  if (!body) throw new Error('上游没有返回可读流');
  const reader = body.getReader();
  const decoder = new TextDecoder();
  // 模型提示要含展示名：GLMZ1Flash 的 mode_id 是 `Code`，只拼 id/mode 命中不了 z1 启发式。
  // 只读已解析缓存（store 发送前已 resolveAgentModel 拉过清单），不为提示额外打一次 RPC。
  const modelName = getCachedRuntimeModelName(req.modelId);
  const state = createAgentStreamState(`${modelName} ${req.modelId || ''} ${req.modeId || ''}`);
  let buffer = '';
  let eventName = '';
  try {
    for (;;) {
      if (req.signal?.aborted) throw abortError(req.signal);
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || '';
      for (const frame of frames) {
        const lines = frame.split(/\r?\n/);
        let raw = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const piece = line.slice(5).trim();
            if (piece) raw = raw ? `${raw}\n${piece}` : piece;
          }
        }
        if (!raw) continue;
        if (raw === '[DONE]') continue;
        let chunk: any;
        try {
          chunk = JSON.parse(raw);
        } catch {
          continue;
        }
        if (eventName === 'error' || chunk?.error) {
          const error = new Error(
            chunk?.error?.message || chunk?.message || '上游返回错误',
          ) as Error & { status?: number };
          if (typeof chunk?.status === 'number') error.status = chunk.status;
          throw error;
        }
        eventName = '';
        if (!chunk?.choices && (chunk?.message || chunk?.code)) {
          const error = new Error(chunk.message || String(chunk.code)) as Error & {
            status?: number;
          };
          if (typeof chunk?.status === 'number') error.status = chunk.status;
          throw error;
        }
        applyAgentChunk(state, chunk, handlers);
      }
    }
    flushAgentStream(state, handlers);
    return finalizeAgentStreamState(state);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* 已释放 */
    }
  }
};

export const defaultAgentTransport: AgentTransport = { chat: agentChat };

/* ─────────────────────────── RuntimeModel 类型 ─────────────────────────── */

export type RuntimeModel = {
  id: string;
  name: string;
  providerKey: string;
  url: string;
  /** 运行时模式 ID（`bolek_model_configs.mode_id`）：服务端按它路由模型 / 校验档位 / 计倍率 */
  modeId: string;
  /** 模型能力（`bolek_model_configs.capability`）：chat | multimodal …；只有 multimodal 才开放图片附件 */
  capability: string;
  /** 额度倍率（`chat_modes.quota_multiplier`）：1.05 = 同一句话按 1.05 倍扣额度 */
  quotaMultiplier: number | null;
  /** 一句话简介（档位说明，选择器里当副标题） */
  tagline: string;
  /** 最低可用档位（free / pro / max …） */
  minTier: string;
};

let modelsPromise: Promise<RuntimeModel[]> | null = null;
/** 已解析的模型 id→展示名缓存（供 agentChat 同步拼思考模型提示，不额外发请求） */
const cachedRuntimeModelNames = new Map<string, string>();

export const getCachedRuntimeModelName = (modelId: string): string =>
  cachedRuntimeModelNames.get(String(modelId || '')) || '';

/** 迁移 2026121901 应用前的多模态兜底（DB capability 尚未改写时也按多模态处理）。 */
const MULTIMODAL_MODE_FALLBACK = new Set(['deepseek', 'gemini', '38Flash', 'intelligence']);

const readRows = (result: any): any[] => {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.data)) return result.data;
  if (Array.isArray(result?.data?.data)) return result.data.data;
  return [];
};

/** 运行时模型清单（与博莱克同源）：失败返回空数组，UI 侧退回原来的两个演示模型。 */
export const loadRuntimeModels = (): Promise<RuntimeModel[]> => {
  modelsPromise ??= listActiveBolekModelConfigs()
    .then((result: any) => {
      const { availableModels, chatModes } = buildBolekRuntimeModels(readRows(result));
      // 同一个 model id 可能被多个档位复用：按 mode.model 建索引，倍率/简介取该档位自己的值
      const modes = new Map((chatModes || []).map((mode: any) => [mode.model, mode]));
      return (availableModels || [])
        .filter((model: any) => model?.id)
        .map((model: any) => {
          const mode = modes.get(model.id);
          const name = model.name || model.id;
          cachedRuntimeModelNames.set(model.id, name);
          return {
            id: model.id,
            name,
            providerKey: model.providerKey,
            url: model.url || '',
            modeId: mode?.id || '',
            capability: MULTIMODAL_MODE_FALLBACK.has(String(mode?.id || ''))
              ? 'multimodal'
              : mode?.capability || 'chat',
            quotaMultiplier:
              typeof mode?.quotaMultiplier === 'number' ? mode.quotaMultiplier : null,
            tagline: mode?.tagline || '',
            minTier: mode?.minTier || '',
          };
        });
    })
    .catch(() => []);
  return modelsPromise;
};

/** 当前模型的能力（`bolek_model_configs.capability`；缺省 chat）。 */
export const getRuntimeModelCapability = async (modelId: string): Promise<string> => {
  const models = await loadRuntimeModels();
  return models.find((model) => model.id === modelId)?.capability || 'chat';
};

/* ─────────────────────────── Anthropic ↔ OpenAI 翻译 ─────────────────────────── */

const blocksToText = (content: any): string => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
};

const STOP_REASON_MAP: Record<string, string> = {
  stop: 'end_turn',
  length: 'max_tokens',
  content_filter: 'refusal',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
};

const THINKING_KEYS = ['reasoning_content', 'reasoning', 'thinking', 'reasoning_text'];
const pickThinking = (delta: Record<string, any> | undefined): string => {
  for (const key of THINKING_KEYS) {
    const value = delta?.[key];
    if (typeof value === 'string' && value) return value;
  }
  return '';
};

const toChatPayload = (body: any, model: { id?: string }) => {
  const messages = [];
  if (body?.system) messages.push({ role: 'system', content: String(body.system) });
  for (const message of body?.messages || []) {
    // chat-demo 的 latest_reminder 是它自己的服务端扩展角色，降级成普通系统提示
    if (message.role === 'latest_reminder') {
      if (message.content) messages.push({ role: 'system', content: String(message.content) });
      continue;
    }
    const role = message.role === 'assistant' ? 'assistant' : 'user';
    const content = blocksToText(message.content);
    if (!content) continue;
    messages.push({ role, content });
  }
  return {
    model: model?.id || body?.model || '',
    messages,
    stream: true,
    temperature: typeof body?.temperature === 'number' ? body.temperature : 0.7,
    max_tokens: typeof body?.max_tokens === 'number' ? body.max_tokens : 4096,
  };
};

const encoder = new TextEncoder();

const anthropicStream = (
  upstreamBody: ReadableStream<Uint8Array>,
  { send, close }: { send: (event: any) => void; close: () => void },
  meta: { model: string; inputTokens: number; signal?: AbortSignal; title?: string },
) => {
  const reader = upstreamBody.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = '';
  let index = -1;
  let current: { type: string; index: number } | null = null;
  let finishReason: string | null = null;
  let usage: any = null;
  const reasoningFilter = createReasoningFilterState(meta.model || '');

  send({
    type: 'message_start',
    message: {
      id: `msg_${Math.random().toString(36).slice(2, 12)}`,
      model: meta.model,
      usage: { input_tokens: meta.inputTokens || 0, output_tokens: 0 },
    },
  });

  const openBlock = (type: string): { type: string; index: number } => {
    if (current) send({ type: 'content_block_stop', index: current.index });
    index += 1;
    const block = { type, index };
    current = block;
    send({
      type: 'content_block_start',
      index,
      content_block:
        type === 'thinking'
          ? { type: 'thinking', thinking: '', signature: '' }
          : { type: 'text', text: '' },
    });
    return block;
  };
  const ensureBlock = (type: string): { type: string; index: number } => {
    const active: { type: string; index: number } | null = current;
    if (!active || active.type !== type) return openBlock(type);
    return active;
  };

  return (async () => {
    try {
      while (true) {
        if (meta.signal?.aborted) break;
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        for (const frame of frames) {
          const lines = frame.split(/\r?\n/);
          let raw = '';
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              const piece = line.slice(5).trim();
              if (piece) raw = raw ? `${raw}\n${piece}` : piece;
            }
          }
          if (!raw) continue;
          if (raw === '[DONE]') {
            buffer = '';
            break;
          }
          let chunk;
          try {
            chunk = JSON.parse(raw);
          } catch {
            continue;
          }
          if (eventName === 'error' || chunk?.error) {
            throw new Error(chunk?.error?.message || chunk?.message || '上游返回错误');
          }
          eventName = '';
          if (!chunk?.choices && (chunk?.message || chunk?.code)) {
            throw new Error(chunk.message || chunk.code);
          }
          if (chunk?.usage) usage = chunk.usage;
          noteReasoningPayload(reasoningFilter, chunk);
          const choice = chunk?.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta || {};
          const thinking = pickThinking(delta);
          const text = typeof delta.content === 'string' ? delta.content : '';
          const emitThinking = (value: string) => {
            if (!value) return;
            const block = ensureBlock('thinking');
            send({
              type: 'content_block_delta',
              index: block.index,
              delta: { type: 'thinking_delta', thinking: value },
            });
          };
          const emitText = (value: string) => {
            if (!value) return;
            const block = ensureBlock('text');
            send({
              type: 'content_block_delta',
              index: block.index,
              delta: { type: 'text_delta', text: value },
            });
          };
          if (thinking) emitThinking(thinking);
          if (text) {
            const filtered = feedReasoningChunk(reasoningFilter, text);
            if (filtered.reasoning) emitThinking(filtered.reasoning);
            if (filtered.visible) emitText(filtered.visible);
          }
          if (choice.finish_reason) finishReason = choice.finish_reason;
        }
      }
      const tail = flushReasoningFilter(reasoningFilter);
      if (tail.reasoning) {
        const block = ensureBlock('thinking');
        send({
          type: 'content_block_delta',
          index: block.index,
          delta: { type: 'thinking_delta', thinking: tail.reasoning },
        });
      }
      if (tail.visible) {
        const block = ensureBlock('text');
        send({
          type: 'content_block_delta',
          index: block.index,
          delta: { type: 'text_delta', text: tail.visible },
        });
      }
      const finalBlock = current as { type: string; index: number } | null;
      if (finalBlock) send({ type: 'content_block_stop', index: finalBlock.index });
      send({
        type: 'message_delta',
        delta: {
          stop_reason: STOP_REASON_MAP[finishReason || ''] || 'end_turn',
          stop_sequence: null,
          // chat-demo 用这一条给会话起标题（原版是服务端生成），不传就永远是「新对话」
          ...(meta.title ? { title: meta.title } : {}),
        },
        usage: {
          input_tokens: usage?.prompt_tokens ?? meta.inputTokens ?? 0,
          output_tokens: usage?.completion_tokens ?? 0,
        },
      });
      send({ type: 'message_stop' });
    } catch (error) {
      send({
        type: 'error',
        error: { type: 'upstream_error', message: (error as any)?.message || '生成失败' },
      });
    } finally {
      reader.releaseLock?.();
      close();
    }
  })();
};

const sseResponse = (run: (send: (event: any) => void, close: () => void) => void) => {
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: any) => {
        controller.enqueue(
          encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
        );
      };
      const close = () => {
        try {
          controller.close();
        } catch (_closedError) {
          // 已经关过（上游报错后再关一次），忽略。
        }
      };
      run(send, close);
    },
    cancel() {
      // 由 meta.signal 负责中断上游；这里只标记不再写入。
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
};

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const resolveModel = async (requestedId: string) => {
  const models = await loadRuntimeModels();
  if (!models.length) {
    return {
      id: requestedId || '',
      name: requestedId || '',
      providerKey: 'siliconflow',
      url: '',
      modeId: '',
      capability: 'chat',
      quotaMultiplier: null,
      tagline: '',
      minTier: '',
    };
  }
  return models.find((model) => model.id === requestedId) || models[0];
};

/**
 * chat-demo 的 `request()` 全部改走这里。
 * 路由按路径后缀匹配（前缀是假的 API_ORIGIN，不需要真实主机）。
 */
export const bohFetch = async (url: string, init: RequestInit = {}) => {
  const path = String(url).replace(API_ORIGIN, '');
  const method = (init.method || 'GET').toUpperCase();

  if (path.endsWith('/models') && method === 'GET') {
    const models = await loadRuntimeModels();
    return jsonResponse({
      object: 'list',
      data: models.map((model) => ({ id: model.id, display_name: model.name })),
    });
  }

  if (path.endsWith('/usage') && method === 'GET') {
    const result = (await getAiQuotaStatus({ timeoutMs: 8000 })) as any;
    if (!result?.ok) {
      return jsonResponse(
        { ok: false, message: result?.error?.message || '暂时读不到用量数据' },
        result?.status || 502,
      );
    }
    return jsonResponse({ ok: true, data: result.data });
  }

  if (path.includes('/anthropic/v1/messages') && method === 'POST') {
    const rawBody = typeof init.body === 'string' ? init.body : '{}';
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch (_parseError) {
      return jsonResponse({ error: { type: 'invalid_request', message: '请求体不是 JSON' } }, 400);
    }
    const model = await resolveModel(body?.model);
    const payload = toChatPayload(body, model);
    const lastUser = [...payload.messages].reverse().find((message) => message.role === 'user');
    const title = body?.title?.enabled ? String(lastUser?.content || '').slice(0, 18) : '';
    const inputTokens = Math.round(
      payload.messages.reduce((sum, message) => sum + String(message.content).length, 0) * 1.4,
    );

    const upstream: any = await callVaultSiliconChatStream({
      provider: model.providerKey || 'siliconflow',
      purpose: 'chat',
      // 服务端按 mode 路由模型 / 校验 min_tier / 计倍率（空 mode 会兜底到 'fast'），
      // 并且会用策略的 model_id 覆盖 payload.model —— 不传 mode 的话选模型只是 UI。
      mode: model.modeId || '',
      apiUrl: model.url || '',
      payload,
      timeoutMs: 120000,
      signal: init.signal ?? undefined,
    } as any).catch((error: unknown) => error);

    if (upstream instanceof Error) {
      return jsonResponse(
        {
          error: {
            type: 'upstream_error',
            message: upstream.message || '上游调用失败',
          },
        },
        (upstream as any).status || 502,
      );
    }
    if (!upstream?.body) {
      return jsonResponse({ error: { type: 'protocol', message: '上游没有返回可读流' } }, 502);
    }

    return sseResponse((send, close) => {
      void anthropicStream(
        upstream.body,
        { send, close },
        {
          model: model.id || body?.model || '',
          inputTokens,
          signal: init.signal ?? undefined,
          title,
        },
      );
    });
  }

  return new Response(
    JSON.stringify({ error: { type: 'not_found', message: `未适配的接口：${path}` } }),
    { status: 404, headers: { 'Content-Type': 'application/json' } },
  );
};
