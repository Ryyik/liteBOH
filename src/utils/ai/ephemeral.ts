/**
 * ephemeral.ts — 一次性问答（全局 AI 岛 / 论坛内联卡）的 V2 AgentEngine 薄封装。
 *
 * 与 V2 会话流（`islands/ai-chat/app/services/chat/store.ts`）共用同一套
 * `runAgentTurn` / `buildSystemPrompt` / 工具注册表，差别只在「不落库、不起标题」：
 *   · 工具：web_search / memory_search / site_search；`create_artifact` 强制禁用
 *     （一次性问答没有产物工作台，避免模型生成无法落地/查看的产物）；
 *   · 证据（论坛检索到的帖子）走 system prompt 的 `<evidence>` 段，用户消息保持干净原句；
 *   · 不走 IndexedDB 会话存储；是否落成可续聊的 V2 会话由调用方在「查看完整回答」
 *     时经 `islands/ai-chat/boh/handoff.ts` 决定；
 *   · AbortSignal 透传；所有错误收敛到 `{ ok: false, error }`，不向调用方抛错。
 */
import { runAgentTurn } from './agent-engine.js';
import { buildSystemPrompt } from './context-builder.js';
import { createToolRegistry, toolDefs } from './tools/registry.js';
import type { AgentTransport } from './transport.js';
import type { AgentEvent, AgentMessage } from './types.js';
import type { SiteCard } from './cards.js';

export type EphemeralSource = { title: string; url: string };

export type EphemeralStep = {
  name: string;
  status: 'running' | 'done' | 'error';
  summary: string;
  callId?: string;
};

export type EphemeralAskOptions = {
  question: string;
  surface: 'island' | 'forum';
  signal?: AbortSignal;
  evidenceBlock?: string;
  /** 之前的轮次（user / assistant 纯文本），可选；当前问题不进 history */
  history?: AgentMessage[];
  onDelta?: (text: string) => void;
  onStep?: (step: EphemeralStep) => void;
  onSources?: (sources: EphemeralSource[]) => void;
  onCards?: (cards: SiteCard[]) => void;
  /** 测试注入用；缺省走 defaultAgentTransport */
  transport?: AgentTransport;
};

export type EphemeralAskResult = {
  ok: boolean;
  text: string;
  sources: EphemeralSource[];
  cards: SiteCard[];
  error?: { message: string };
};

/** 一次性问答没有产物能力：即使注册表里有也不交给模型、引擎层再禁一次 */
const DISABLED_TOOLS = ['create_artifact'];

const sourceKey = (source: EphemeralSource) => `${source.url}\n${source.title}`;

const mergeSources = (base: EphemeralSource[], extra: EphemeralSource[]): EphemeralSource[] => {
  const out = [...base];
  const seen = new Set(out.map(sourceKey));
  for (const source of extra) {
    if (!source?.url) continue;
    const key = sourceKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: source.title || source.url, url: source.url });
  }
  return out;
};

const isAbortError = (error: unknown, signal?: AbortSignal): boolean => {
  if (signal?.aborted) return true;
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'AbortError';
};

const errorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message;
  const text = String(error ?? '').trim();
  return text || '生成失败，请稍后重试';
};

export const askBolekEphemeral = async (opts: EphemeralAskOptions): Promise<EphemeralAskResult> => {
  const question = String(opts.question ?? '').trim();
  const cards: SiteCard[] = [];
  let sources: EphemeralSource[] = [];
  /** 经 onDelta 已交给调用方的文本（用于补齐不逐段回调的测试替身） */
  let streamedText = '';

  const emitDelta = (text: string) => {
    if (!text) return;
    streamedText += text;
    opts.onDelta?.(text);
  };

  const collectSources = (rows: EphemeralSource[] | undefined) => {
    const next = mergeSources(sources, Array.isArray(rows) ? rows : []);
    if (next.length === sources.length) return;
    sources = next;
    opts.onSources?.([...sources]);
  };

  if (opts.signal?.aborted) {
    return { ok: false, text: '', sources: [], cards: [], error: { message: '已取消' } };
  }

  const tools = createToolRegistry().filter((tool) => !DISABLED_TOOLS.includes(tool.def.name));
  const basePrompt = buildSystemPrompt({ surface: 'chat', tools: toolDefs(tools) });
  const systemPrompt = opts.evidenceBlock
    ? `${basePrompt}\n\n<evidence>\n${opts.evidenceBlock}\n</evidence>`
    : basePrompt;

  try {
    const result = await runAgentTurn(
      {
        modeId: 'balance',
        modelId: 'boh:balance',
        systemPrompt,
        history: opts.history ?? [],
        userMessage: { role: 'user', content: question },
        tools,
        override: { disable: DISABLED_TOOLS },
        surface: 'chat',
        signal: opts.signal,
        transport: opts.transport,
      },
      (event: AgentEvent) => {
        if (event.type === 'text_delta') {
          emitDelta(event.text);
        } else if (event.type === 'tool_start') {
          opts.onStep?.({
            name: event.name,
            status: 'running',
            summary: '',
            callId: event.callId,
          });
        } else if (event.type === 'tool_end') {
          opts.onStep?.({
            name: event.name,
            status: event.ok ? 'done' : 'error',
            summary: event.summary,
            callId: event.callId,
          });
          if (Array.isArray(event.cards) && event.cards.length) {
            cards.push(...event.cards);
            opts.onCards?.([...cards]);
          }
          collectSources(event.sources);
        }
      },
    );
    const finalText = result.text || streamedText;
    // 测试替身可能只返回结果文本、不逐段回调 onText：把尾部差量补给调用方，
    // 保证 onDelta 累积出来的内容与最终文本一致。
    if (finalText.length > streamedText.length && finalText.startsWith(streamedText)) {
      emitDelta(finalText.slice(streamedText.length));
    }
    collectSources(result.sources ?? []);
    return { ok: true, text: finalText || streamedText, sources, cards };
  } catch (error) {
    if (isAbortError(error, opts.signal)) {
      return {
        ok: false,
        text: streamedText,
        sources,
        cards,
        error: { message: '已取消' },
      };
    }
    return {
      ok: false,
      text: streamedText,
      sources,
      cards,
      error: { message: errorMessage(error) },
    };
  }
};
