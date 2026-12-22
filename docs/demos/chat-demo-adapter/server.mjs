#!/usr/bin/env node
/**
 * chat-demo × Bolek 适配服务（本地）
 *
 * 目的：让 deepseek-ai/chat-demo 的**原始前端**一行不改，直接跑在 OpenAI 兼容供应商上。
 * 协议：对外 Anthropic Messages（chat-demo 认的），对内 OpenAI chat/completions（你的代理认的）。
 *
 * 用法：
 *   MOCK=1 node server.mjs                        # 离线 mock，验证 UI 与协议链路
 *   UPSTREAM_API_KEY=sk-xxx node server.mjs       # 真上游（OpenAI 兼容）
 *   UPSTREAM=bolek BOLEK_SUPABASE_URL=... BOLEK_ANON_KEY=... \
 *     BOLEK_ACCESS_TOKEN=... node server.mjs      # 走博莱克 api-key-vault
 *
 * 环境变量：
 *   PORT=8100
 *   UPSTREAM=openai|bolek         默认 openai
 *   UPSTREAM_BASE_URL=https://api.siliconflow.cn/v1
 *   UPSTREAM_API_KEY=sk-...
 *   UPSTREAM_MODEL=deepseek-ai/DeepSeek-V3
 *   MOCK=1                        强制 mock（不请求上游）
 *   BOLEK_SUPABASE_URL / BOLEK_ANON_KEY / BOLEK_ACCESS_TOKEN
 *   BOLEK_MODE=balance            模型由服务端按 mode 路由
 *   BOLEK_PROVIDER=siliconflow
 *
 * 未实现（DeepSeek 服务端专属，供应商没有对应能力）：
 *   POST /anthropic/v1/files       附件解析（PDF/Word 版面识别）
 *   POST /v1/tools/asr             语音识别
 *   POST /v1/tools/tts             语音合成
 *   deepseek_web_search / read_url 服务端搜索与读链接
 * 这些入口会返回 501，UI 上表现为对应功能不可用，不影响纯文本对话。
 */

import http from 'node:http';

const PORT = Number(process.env.PORT || 8100);
const UPSTREAM_KIND = process.env.UPSTREAM === 'bolek' ? 'bolek' : 'openai';
const UPSTREAM_BASE_URL = (
  process.env.UPSTREAM_BASE_URL || 'https://api.siliconflow.cn/v1'
).replace(/\/+$/, '');
const UPSTREAM_API_KEY = process.env.UPSTREAM_API_KEY || '';
const UPSTREAM_MODEL = process.env.UPSTREAM_MODEL || 'deepseek-ai/DeepSeek-V3';
const FORCE_MOCK = process.env.MOCK === '1';

// 博莱克模型服务：api-key-vault 的 runtime-chat-stream，模型/参数由 mode 在服务端路由
const BOLEK_SUPABASE_URL = (process.env.BOLEK_SUPABASE_URL || '').replace(/\/+$/, '');
const BOLEK_ANON_KEY = process.env.BOLEK_ANON_KEY || '';
const BOLEK_ACCESS_TOKEN = process.env.BOLEK_ACCESS_TOKEN || '';
const BOLEK_MODE = process.env.BOLEK_MODE || 'balance';
const BOLEK_PROVIDER = process.env.BOLEK_PROVIDER || 'siliconflow';
const BOLEK_READY = Boolean(BOLEK_SUPABASE_URL && BOLEK_ANON_KEY);

const MOCK = FORCE_MOCK || (UPSTREAM_KIND === 'bolek' ? !BOLEK_READY : !UPSTREAM_API_KEY);

// 只允许本机来源跨域：适配服务持有上游 Key，不能给任意网页开放（否则可盗刷额度 / 读 /usage）
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const applyCorsHeaders = (req, res) => {
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'content-type,authorization,x-api-key,anthropic-beta',
  );
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
  const origin = String(req?.headers?.origin || '');
  if (LOOPBACK_ORIGIN_RE.test(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
};

const log = (...args) => console.log('[adapter]', ...args);

/* ───────────────────────────── 基础工具 ───────────────────────────── */

const readBody = (req, limit = 32 * 1024 * 1024) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const json = (res, status, payload) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
};

const notImplemented = (res, feature) =>
  json(res, 501, {
    error: {
      type: 'not_implemented',
      message: `${feature} 未在本适配器实现：DeepSeek 服务端专属能力，当前供应商没有对应接口。`,
    },
  });

/** Anthropic 内容块 → 纯文本（图片/文件块丢弃；思考块不回传，与 chat-demo 自身的历史策略一致） */
const blocksToText = (content) => {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
};

/** Anthropic 请求 → OpenAI 请求 */
const toOpenAiRequest = (body) => {
  const messages = [];
  if (body?.system) {
    messages.push({ role: 'system', content: String(body.system) });
  }
  for (const message of body?.messages || []) {
    // latest_reminder 是 DeepSeek 的服务端扩展角色，降级为普通系统提示
    if (message.role === 'latest_reminder') {
      if (message.content) messages.push({ role: 'system', content: String(message.content) });
      continue;
    }
    const role = message.role === 'assistant' ? 'assistant' : 'user';
    const content = blocksToText(message.content);
    if (!content) continue;
    messages.push({ role, content });
  }
  const requestedModel = typeof body?.model === 'string' ? body.model : '';
  return {
    model:
      requestedModel === 'deepseek-v4-pro'
        ? process.env.UPSTREAM_MODEL_PRO || UPSTREAM_MODEL
        : UPSTREAM_MODEL,
    messages,
    temperature: 0.2,
    stream: true,
    stream_options: { include_usage: true },
  };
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

/* ───────────────────────────── SSE 写出 ───────────────────────────── */

const createAnthropicStream = (res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event) => {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  return { send, end: () => res.end() };
};

/**
 * 把 OpenAI SSE 翻译成 Anthropic 事件序列。
 * 这是整个适配服务的核心：上层 chat-demo 只认 content_block_*，不关心上游是谁。
 */
async function translateOpenAiStream(upstreamBody, send, meta, signal) {
  const reader = upstreamBody.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let index = -1;
  let current = null;
  let finishReason = null;
  let usage = null;
  let blocks = 0;

  send({
    type: 'message_start',
    message: {
      id: `msg_${Math.random().toString(36).slice(2, 12)}`,
      model: meta.model,
      usage: { input_tokens: meta.inputTokens || 0, output_tokens: 0 },
    },
  });

  const openBlock = (type) => {
    if (current) {
      send({ type: 'content_block_stop', index: current.index });
    }
    index += 1;
    blocks += 1;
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

  try {
    while (true) {
      if (signal?.aborted) throw new Error('aborted');
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const raw = frame
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n');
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
        if (chunk?.error) {
          throw new Error(chunk.error.message || chunk.message || '上游返回错误');
        }
        // api-key-vault 的 event: error 形状是 { message, code, keyInfo }，没有 choices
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
        ...(meta.title ? { title: meta.title } : {}),
      },
      usage: {
        input_tokens: usage?.prompt_tokens ?? meta.inputTokens ?? 0,
        output_tokens: usage?.completion_tokens ?? 0,
      },
    });
    send({ type: 'message_stop' });
  } finally {
    reader.releaseLock?.();
  }
  return blocks;
}

/* ───────────────────────────── Mock 流 ───────────────────────────── */

const mockReply = (question) =>
  `### 适配结果\n\n` +
  `你刚刚这句话已经走完了整条链路：\n\n` +
  `1. chat-demo 发出 **Anthropic Messages** 请求（\`/anthropic/v1/messages\`）；\n` +
  `2. 本适配服务把它翻成 **OpenAI chat/completions**；\n` +
  `3. 上游如果是真 Key，走真实模型；现在是 mock，所以由服务端造流；\n` +
  `4. 回流时再把 \`choices[].delta\` 翻回 \`content_block_*\`。\n\n` +
  `> 当前问题：${question.slice(0, 120)}\n\n` +
  `要点：**UI 一行没改**。` +
  `\n\n\`\`\`js\n// 上游帧\n{ "choices": [{ "delta": { "content": "..." } }] }\n` +
  `// 下游事件\n{ "type": "content_block_delta", "delta": { "type": "text_delta" } }\n\`\`\`\n\n` +
  `附件、语音、联网搜索没有对应上游能力，会返回 501；纯文本对话不受影响。`;

async function streamMock(res, question, signal, title) {
  const { send, end } = createAnthropicStream(res);
  const thinking =
    `先确认这次请求的来源：chat-demo 发的是 Anthropic Messages，适配服务收到后转成 OpenAI。\n` +
    `上游未配置 Key，所以走 mock 分支；需要验证的是事件序列与 UI 消费，而不是回答质量。\n` +
    `正文按「结论 → 链路 → 注意点」组织，保持短。`;
  const answer = mockReply(question);
  const sleep = (ms) =>
    new Promise((resolve) => {
      let timer = 0;
      const finish = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      timer = setTimeout(finish, ms);
      if (signal?.aborted) finish();
      else signal?.addEventListener('abort', finish, { once: true });
    });

  send({
    type: 'message_start',
    message: {
      id: `msg_${Math.random().toString(36).slice(2, 12)}`,
      model: `mock:${UPSTREAM_MODEL}`,
      usage: { input_tokens: Math.round(question.length * 1.4), output_tokens: 0 },
    },
  });

  // 思考块
  send({
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'thinking', thinking: '', signature: '' },
  });
  for (let i = 0; i < thinking.length; i += 8) {
    if (signal?.aborted) break;
    send({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'thinking_delta', thinking: thinking.slice(i, i + 8) },
    });
    await sleep(14);
  }
  send({ type: 'content_block_stop', index: 0 });

  // 正文块
  send({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } });
  for (let i = 0; i < answer.length; i += 6) {
    if (signal?.aborted) break;
    send({
      type: 'content_block_delta',
      index: 1,
      delta: { type: 'text_delta', text: answer.slice(i, i + 6) },
    });
    await sleep(10);
  }
  send({ type: 'content_block_stop', index: 1 });

  send({
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null, ...(title ? { title } : {}) },
    usage: {
      input_tokens: Math.round(question.length * 1.4),
      output_tokens: Math.round((thinking.length + answer.length) / 2),
    },
  });
  send({ type: 'message_stop' });
  end();
}

/* ───────────────────────────── 真上游 ───────────────────────────── */

async function streamUpstream(res, body, signal) {
  const payload = toOpenAiRequest(body);
  const upstream = await fetch(`${UPSTREAM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${UPSTREAM_API_KEY}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => '');
    log('上游非 2xx', upstream.status, text.slice(0, 300));
    json(res, upstream.status, {
      error: { type: 'upstream_error', message: text.slice(0, 500) || upstream.statusText },
    });
    return;
  }

  const contentType = upstream.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    const text = await upstream.text().catch(() => '');
    json(res, 502, {
      error: {
        type: 'protocol',
        message: `上游没有返回 SSE（content-type: ${contentType || '空'}）：${text.slice(0, 200)}`,
      },
    });
    return;
  }

  const { send, end } = createAnthropicStream(res);
  const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === 'user');
  const title = body?.title?.enabled ? blocksToText(lastUser?.content).slice(0, 18) : '';
  await translateOpenAiStream(
    upstream.body,
    send,
    {
      model: UPSTREAM_MODEL,
      inputTokens: Math.round(blocksToText(lastUser?.content).length * 1.4),
      title,
    },
    signal,
  );
  end();
}

/* ─────────────────────── 博莱克模型服务（api-key-vault） ─────────────────────── */

async function streamBolek(res, body, signal) {
  const payload = toOpenAiRequest(body);
  // 模型与参数由服务端按 mode（bolek_model_configs）覆盖，这里传的只作兜底
  payload.model = UPSTREAM_MODEL;

  let upstream;
  try {
    upstream = await fetch(`${BOLEK_SUPABASE_URL}/functions/v1/api-key-vault`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${BOLEK_ACCESS_TOKEN || BOLEK_ANON_KEY}`,
        apikey: BOLEK_ANON_KEY,
      },
      body: JSON.stringify({
        action: 'runtime-chat-stream',
        provider: BOLEK_PROVIDER,
        purpose: 'chat',
        mode: BOLEK_MODE,
        payload,
        apiUrl: '',
        timeoutMs: 120000,
      }),
      signal,
    });
  } catch (error) {
    if (String(error?.message) === 'aborted') return;
    log('博莱克服务不可达', error);
    json(res, 502, {
      error: { type: 'upstream_unreachable', message: error?.message || '无法连接 api-key-vault' },
    });
    return;
  }

  const contentType = upstream.headers.get('content-type') || '';
  if (!upstream.ok || !contentType.includes('text/event-stream')) {
    const text = await upstream.text().catch(() => '');
    log('博莱克服务返回失败', upstream.status, text.slice(0, 300));
    let message = text.slice(0, 500) || upstream.statusText;
    try {
      message = JSON.parse(text)?.message || message;
    } catch {
      /* 保持原文 */
    }
    json(res, upstream.status === 200 ? 502 : upstream.status, {
      error: { type: 'bolek_error', message },
    });
    return;
  }

  const { send, end } = createAnthropicStream(res);
  const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === 'user');
  const question = blocksToText(lastUser?.content);
  const title = body?.title?.enabled ? question.slice(0, 18) : '';
  await translateOpenAiStream(
    upstream.body,
    send,
    {
      model: `bolek:${BOLEK_MODE}`,
      inputTokens: Math.round(question.length * 1.4),
      title,
    },
    signal,
  );
  end();
}

/* ───────────────────────────── 路由 ───────────────────────────── */

const server = http.createServer(async (req, res) => {
  applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  try {
    // 健康检查
    if (req.method === 'GET' && (path === '/health' || path === '/')) {
      json(res, 200, {
        ok: true,
        mock: MOCK,
        kind: UPSTREAM_KIND,
        upstream:
          UPSTREAM_KIND === 'bolek'
            ? `${BOLEK_SUPABASE_URL}/functions/v1/api-key-vault`
            : MOCK
              ? null
              : UPSTREAM_BASE_URL,
        mode: UPSTREAM_KIND === 'bolek' ? BOLEK_MODE : undefined,
        model: UPSTREAM_MODEL,
      });
      return;
    }

    // 用量：转发 api-key-vault 的 quota-status（mock 返回演示数据）
    if (req.method === 'GET' && path === '/usage') {
      if (MOCK) {
        json(res, 200, {
          ok: true,
          data: {
            tier: 'pro',
            usedTokens: 320000,
            tokenLimit: 1000000,
            baseTokenLimit: 1000000,
            bonusTokens: 0,
            webSearchUsed: 3,
            webSearchLimit: 50,
          },
        });
        return;
      }
      if (UPSTREAM_KIND !== 'bolek' || !BOLEK_READY) {
        json(res, 400, {
          ok: false,
          message: '用量需要博莱克服务（UPSTREAM=bolek + SUPABASE_URL/ANON_KEY/TOKEN）',
        });
        return;
      }
      const upstream = await fetch(`${BOLEK_SUPABASE_URL}/functions/v1/api-key-vault`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${BOLEK_ACCESS_TOKEN || BOLEK_ANON_KEY}`,
          apikey: BOLEK_ANON_KEY,
        },
        body: JSON.stringify({ action: 'quota-status', timeoutMs: 6000 }),
      });
      const text = await upstream.text().catch(() => '');
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch {
        /* 保持原文 */
      }
      if (!upstream.ok || !payload?.ok) {
        json(res, upstream.status || 502, {
          ok: false,
          message: payload?.message || text.slice(0, 200) || '用量服务返回失败',
        });
        return;
      }
      json(res, 200, { ok: true, data: payload.data });
      return;
    }

    // chat-demo 用 GET /models 校验 Key（不产生费用）
    if (req.method === 'GET' && path === '/models') {
      if (MOCK || UPSTREAM_KIND === 'bolek') {
        json(res, 200, {
          object: 'list',
          data: [
            {
              id: UPSTREAM_KIND === 'bolek' ? `bolek:${BOLEK_MODE}` : UPSTREAM_MODEL,
              object: 'model',
            },
          ],
        });
        return;
      }
      const upstream = await fetch(`${UPSTREAM_BASE_URL}/models`, {
        headers: { Authorization: `Bearer ${UPSTREAM_API_KEY}` },
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
      });
      res.end(text);
      return;
    }

    // 主对话
    if (req.method === 'POST' && path === '/anthropic/v1/messages') {
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        json(res, 400, { error: { type: 'invalid_request', message: '请求体不是合法 JSON' } });
        return;
      }
      const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === 'user');
      const question = blocksToText(lastUser?.content);

      const controller = new AbortController();
      res.on('close', () => controller.abort());

      if (MOCK) {
        const title = body?.title?.enabled ? question.slice(0, 18) : '';
        await streamMock(res, question, controller.signal, title);
        return;
      }
      if (UPSTREAM_KIND === 'bolek') {
        await streamBolek(res, body, controller.signal);
        return;
      }
      await streamUpstream(res, body, controller.signal);
      return;
    }

    // 附件：Files API（DeepSeek 专属）
    if (path.startsWith('/anthropic/v1/files')) {
      notImplemented(res, 'Files API（附件解析）');
      return;
    }

    // 语音：ASR / TTS（DeepSeek 专属）
    if (path.startsWith('/v1/tools/')) {
      notImplemented(res, '语音接口（ASR / TTS）');
      return;
    }

    json(res, 404, { error: { type: 'not_found', message: `未知路径：${path}` } });
  } catch (error) {
    if (String(error?.message) === 'aborted') return; // 客户端主动停止
    log('处理失败', error);
    if (!res.headersSent) {
      json(res, 500, {
        error: { type: 'adapter_error', message: error?.message || String(error) },
      });
    } else {
      try {
        res.write(
          `event: error\ndata: ${JSON.stringify({ error: { message: error?.message || String(error) } })}\n\n`,
        );
        res.end();
      } catch {
        /* 连接已断开 */
      }
    }
  }
});

server.on('error', (error) => {
  log('监听失败', error?.code || '', error?.message || String(error));
  process.exitCode = 1;
});

server.listen(PORT, '127.0.0.1', () => {
  log(`listening http://127.0.0.1:${PORT}`);
  log(
    MOCK
      ? '模式：Mock（未配置上游凭据）'
      : UPSTREAM_KIND === 'bolek'
        ? `模式：博莱克 api-key-vault · mode=${BOLEK_MODE} · ${BOLEK_ACCESS_TOKEN ? '用户 token' : '匿名 key'}`
        : `模式：真实上游 ${UPSTREAM_BASE_URL} · ${UPSTREAM_MODEL}`,
  );
  if (!MOCK) log('提示：真实模式需要上游允许跨域，或在本机直连；Key 只经本进程转发。');
});
