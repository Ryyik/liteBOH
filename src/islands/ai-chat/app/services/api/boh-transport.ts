/**
 * boh-transport.ts — 把 chat-demo 的 Anthropic 风格请求接到主站既有的 AI 运行时。
 *
 * 为什么是这个形状：
 *   chat-demo 整条 UI/store 都按 Anthropic Messages 协议写（`content_block_*` 事件、
 *   `/anthropic/v1/files` 上传）。**协议层一行不改**是复用它 4 万行 UI 的前提，
 *   所以这里做的是「在浏览器里替代原来的 fetch」，而不是重写 store：
 *
 *     chat-demo  ──fetch──▶  bohFetch  ──▶  api-key-vault（runtime-chat-stream）
 *        ▲                                      │
 *        └──── Anthropic SSE（本文件翻译）◀──── OpenAI SSE
 *
 * 真源边界（不要在这里另立一份）：
 *   · 模型清单、厂商、上游地址 → `utils/api/bolek-model-config-api.js`（与博莱克同一份）；
 *   · 流式与鉴权 → `utils/api/api-key-runtime-api.js`；
 *   · 额度 → `getAiQuotaStatus()`，字段名与 `ai-quota-display.js` 的口径一致。
 *
 * 已知缺口（第一版故意留白，UI 会显示服务端原文，不假装成功）：
 *   · 附件上传（`/anthropic/v1/files`）没有对应上游能力；
 *   · 联网搜索 / 深度思考仍由模型自身行为决定，不再是 demo 的服务端工具。
 */

import {
  callVaultSiliconChatStream,
  getAiQuotaStatus,
} from '@/utils/api/api-key-runtime-api.js';
import {
  buildBolekRuntimeModels,
  listActiveBolekModelConfigs,
} from '@/utils/api/bolek-model-config-api.js';

/** 假源站：只用于给 chat-demo 的 URL 拼接一个可路由的前缀。 */
export const API_ORIGIN = 'https://boh-runtime.local';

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

const readRows = (result) => {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.data)) return result.data;
  if (Array.isArray(result?.data?.data)) return result.data.data;
  return [];
};

/** 运行时模型清单（与博莱克同源）：失败返回空数组，UI 侧退回原来的两个演示模型。 */
export const loadRuntimeModels = (): Promise<RuntimeModel[]> => {
  modelsPromise ??= listActiveBolekModelConfigs()
    .then((result) => {
      const { availableModels, chatModes } = buildBolekRuntimeModels(readRows(result));
      // 同一个 model id 可能被多个档位复用：按 mode.model 建索引，倍率/简介取该档位自己的值
      const modes = new Map((chatModes || []).map((mode) => [mode.model, mode]));
      return (availableModels || [])
        .filter((model) => model?.id)
        .map((model) => {
          const mode = modes.get(model.id);
          return {
            id: model.id,
            name: model.name || model.id,
            providerKey: model.providerKey,
            url: model.url || '',
            modeId: mode?.id || '',
            capability: mode?.capability || 'chat',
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

/* ─────────────────────────── Anthropic ↔ OpenAI 翻译 ─────────────────────────── */

const blocksToText = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
};

const STOP_REASON_MAP = {
  stop: 'end_turn',
  length: 'max_tokens',
  content_filter: 'refusal',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
};

const THINKING_KEYS = ['reasoning_content', 'reasoning', 'thinking', 'reasoning_text'];
const pickThinking = (delta) => {
  for (const key of THINKING_KEYS) {
    const value = delta?.[key];
    if (typeof value === 'string' && value) return value;
  }
  return '';
};

const toChatPayload = (body, model) => {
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
  upstreamBody,
  { send, close },
  meta: { model: string; inputTokens: number; signal?: AbortSignal; title?: string },
) => {
  const reader = upstreamBody.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = '';
  let index = -1;
  let current = null;
  let finishReason = null;
  let usage = null;

  send({
    type: 'message_start',
    message: {
      id: `msg_${Math.random().toString(36).slice(2, 12)}`,
      model: meta.model,
      usage: { input_tokens: meta.inputTokens || 0, output_tokens: 0 },
    },
  });

  const openBlock = (type) => {
    if (current) send({ type: 'content_block_stop', index: current.index });
    index += 1;
    current = { type, index };
    send({
      type: 'content_block_start',
      index,
      content_block:
        type === 'thinking'
          ? { type: 'thinking', thinking: '', signature: '' }
          : { type: 'text', text: '' },
    });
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
          const choice = chunk?.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta || {};
          const thinking = pickThinking(delta);
          const text = typeof delta.content === 'string' ? delta.content : '';
          if (thinking) {
            if (!current || current.type !== 'thinking') openBlock('thinking');
            send({
              type: 'content_block_delta',
              index: current.index,
              delta: { type: 'thinking_delta', thinking },
            });
          }
          if (text) {
            if (!current || current.type !== 'text') openBlock('text');
            send({
              type: 'content_block_delta',
              index: current.index,
              delta: { type: 'text_delta', text },
            });
          }
          if (choice.finish_reason) finishReason = choice.finish_reason;
        }
      }
      if (current) send({ type: 'content_block_stop', index: current.index });
      send({
        type: 'message_delta',
        delta: {
          stop_reason: STOP_REASON_MAP[finishReason] || 'end_turn',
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
        error: { type: 'upstream_error', message: error?.message || '生成失败' },
      });
    } finally {
      reader.releaseLock?.();
      close();
    }
  })();
};

const sseResponse = (run) => {
  const stream = new ReadableStream({
    start(controller) {
      const send = (event) => {
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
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

const jsonResponse = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const resolveModel = async (requestedId) => {
  const models = await loadRuntimeModels();
  if (!models.length) return { id: requestedId || '', providerKey: 'siliconflow', url: '' };
  return models.find((model) => model.id === requestedId) || models[0];
};

const unsupported = (feature) =>
  new Response(
    JSON.stringify({
      error: {
        type: 'not_supported',
        message: `${feature}暂未接入主站运行时：当前只接通纯文本对话与流式生成。`,
      },
    }),
    { status: 501, headers: { 'Content-Type': 'application/json' } },
  );

/**
 * chat-demo 的 `request()` 全部改走这里。
 * 路由按路径后缀匹配（前缀是假的 API_ORIGIN，不需要真实主机）。
 */
export const bohFetch = async (url, init = {}) => {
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
    const result = await getAiQuotaStatus({ timeoutMs: 8000 });
    if (!result?.ok) {
      return jsonResponse(
        { ok: false, message: result?.error?.message || '暂时读不到用量数据' },
        result?.status || 502,
      );
    }
    return jsonResponse({ ok: true, data: result.data });
  }

  if (path.includes('/anthropic/v1/files')) {
    return unsupported('附件上传');
  }

  if (path.includes('/anthropic/v1/messages') && method === 'POST') {
    const rawBody = typeof init.body === 'string' ? init.body : '{}';
    let body;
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

    const upstream = await callVaultSiliconChatStream({
      provider: model.providerKey || 'siliconflow',
      purpose: 'chat',
      // 服务端按 mode 路由模型 / 校验 min_tier / 计倍率（空 mode 会兜底到 'fast'），
      // 并且会用策略的 model_id 覆盖 payload.model —— 不传 mode 的话选模型只是 UI。
      mode: model.modeId || '',
      apiUrl: model.url || '',
      payload,
      timeoutMs: 120000,
      signal: init.signal,
    }).catch((error) => error);

    if (upstream instanceof Error) {
      return jsonResponse(
        {
          error: {
            type: 'upstream_error',
            message: upstream.message || '上游调用失败',
          },
        },
        upstream.status || 502,
      );
    }
    if (!upstream?.body) {
      return jsonResponse({ error: { type: 'protocol', message: '上游没有返回可读流' } }, 502);
    }

    return sseResponse((send, close) => {
      void anthropicStream(
        upstream.body,
        { send, close },
        { model: model.id || body?.model || '', inputTokens, signal: init.signal, title },
      );
    });
  }

  return new Response(
    JSON.stringify({ error: { type: 'not_found', message: `未适配的接口：${path}` } }),
    { status: 404, headers: { 'Content-Type': 'application/json' } },
  );
};
