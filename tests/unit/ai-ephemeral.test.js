import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { squeezeSource, stripComments } from '../helpers/source.js';

/* V2 一次性问答（岛 / 论坛内联卡）与交接落库的行为 + 接线守卫。
   传输层与工具注册表都走 mock：不联网、不碰真实工具（web_search 会打 vault API）。 */

const mocks = vi.hoisted(() => ({
  chat: vi.fn(),
  saveSession: vi.fn(async () => {}),
  reportStorageError: vi.fn(() => () => {}),
  createId: vi.fn(),
}));

vi.mock('../../src/utils/ai/transport.ts', () => ({
  defaultAgentTransport: { chat: mocks.chat },
}));

vi.mock('../../src/utils/ai/tools/registry.ts', () => {
  const make = (name, result) => ({
    def: { name, description: `${name} 描述`, parameters: { type: 'object', properties: {} } },
    execute: vi.fn(async () => result),
  });
  const tools = [
    make('web_search', {
      ok: true,
      content: 'web 证据',
      summary: '联网检索 2 条',
      cards: [{ kind: 'news', id: 'n1', title: '公告', url: '/news/1' }],
      sources: [{ title: '来源 A', url: 'https://a.test' }],
    }),
    make('memory_search', { ok: true, content: 'm', summary: '检索记忆' }),
    make('site_search', { ok: true, content: 's', summary: '检索站内' }),
    make('create_artifact', { ok: true, content: 'a', summary: '生成产物' }),
  ];
  return {
    createToolRegistry: vi.fn(() => tools),
    toolDefs: (list) => (Array.isArray(list) ? list : []).map((tool) => tool.def),
    normalizeToolArgs: (raw) => {
      if (raw && typeof raw === 'object') return raw;
      try {
        const parsed = JSON.parse(String(raw || '{}'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    },
  };
});

vi.mock('../../src/islands/ai-chat/app/services/chat/db.js', () => ({
  saveSession: mocks.saveSession,
  migrateLegacyChatDb: async () => 0,
  reportStorageError: mocks.reportStorageError,
}));

vi.mock('../../src/islands/ai-chat/app/utils/id.js', () => ({
  createId: (...args) => mocks.createId(...args),
}));

import { askBolekEphemeral } from '../../src/utils/ai/ephemeral.ts';
import { persistEphemeralSession } from '../../src/islands/ai-chat/boh/handoff.ts';
import {
  describeEphemeralError,
  useBolekEphemeralEngine,
} from '../../src/composables/useBolekEphemeralEngine.js';
import { isGenerationErrorText } from '../../src/views/Bolek/utils/chatErrorMessages.js';

const okResult = (text) => ({ text, thinking: '', finishReason: 'stop', toolCalls: [] });

beforeEach(() => {
  mocks.chat.mockReset();
  mocks.chat.mockResolvedValue(okResult('岛回答'));
  mocks.saveSession.mockReset();
  mocks.saveSession.mockResolvedValue(undefined);
  mocks.reportStorageError.mockClear();
  let seq = 0;
  mocks.createId.mockReset();
  mocks.createId.mockImplementation(() => `id_${++seq}`);
});

describe('askBolekEphemeral：V2 AgentEngine 一次性问答', () => {
  it('流式回调 text 并返回结果；引擎参数与 create_artifact 禁用', async () => {
    const chunks = [];
    const res = await askBolekEphemeral({
      question: '你好',
      surface: 'island',
      onDelta: (t) => chunks.push(t),
    });
    expect(res).toMatchObject({ ok: true, text: '岛回答' });
    // 测试替身只返回文本、不逐段回调 onText —— askBolekEphemeral 负责补齐尾部差量
    expect(chunks.join('')).toBe('岛回答');
    expect(mocks.chat).toHaveBeenCalledOnce();
    const req = mocks.chat.mock.calls[0][0];
    expect(req.modeId).toBe('balance');
    expect(req.modelId).toBe('boh:balance');
    expect(req.tools.map((tool) => tool.name)).toEqual([
      'web_search',
      'memory_search',
      'site_search',
    ]);
    expect(req.messages[0]).toMatchObject({ role: 'system' });
    expect(req.messages[0].content).not.toContain('create_artifact');
    expect(req.messages.at(-1)).toEqual({ role: 'user', content: '你好' });
  });

  it('evidenceBlock 进 system prompt 的 <evidence> 段，用户消息保持原句；history 透传', async () => {
    await askBolekEphemeral({
      question: '八周年活动是什么',
      surface: 'forum',
      evidenceBlock: '相关帖子：1.《八周年》',
      history: [
        { role: 'user', content: '上一问' },
        { role: 'assistant', content: '上一答' },
      ],
    });
    const req = mocks.chat.mock.calls[0][0];
    expect(req.messages[0].content).toContain('<evidence>');
    expect(req.messages[0].content).toContain('相关帖子：1.《八周年》');
    expect(req.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(req.messages.at(-1)).toEqual({ role: 'user', content: '八周年活动是什么' });
  });

  it('工具循环：onStep running/done、来源与卡片回调、最终文本', async () => {
    mocks.chat
      .mockResolvedValueOnce({
        text: '',
        thinking: '',
        finishReason: 'tool_calls',
        toolCalls: [{ id: 'c1', name: 'web_search', args: '{"query":"八周年"}' }],
      })
      .mockResolvedValueOnce(okResult('最终回答'));
    const steps = [];
    const sources = [];
    const cards = [];
    const chunks = [];
    const res = await askBolekEphemeral({
      question: '八周年',
      surface: 'island',
      onDelta: (t) => chunks.push(t),
      onStep: (s) => steps.push(s),
      onSources: (rows) => sources.push(rows),
      onCards: (rows) => cards.push(rows),
    });
    expect(res.ok).toBe(true);
    expect(res.text).toBe('最终回答');
    expect(chunks.join('')).toBe('最终回答');
    expect(steps.map((s) => `${s.name}:${s.status}`)).toEqual([
      'web_search:running',
      'web_search:done',
    ]);
    expect(steps[1]).toMatchObject({
      name: 'web_search',
      status: 'done',
      summary: '联网检索 2 条',
      callId: 'c1',
    });
    expect(res.sources).toEqual([{ title: '来源 A', url: 'https://a.test' }]);
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0]).toMatchObject({ kind: 'news', id: 'n1' });
    expect(sources.at(-1)).toEqual([{ title: '来源 A', url: 'https://a.test' }]);
    expect(cards.at(-1)).toHaveLength(1);
    // 第二轮请求带回 tool 结果
    expect(mocks.chat.mock.calls[1][0].messages.at(-1)).toMatchObject({
      role: 'tool',
      tool_call_id: 'c1',
    });
  });

  it('transport 抛错 → ok:false 且收敛错误消息，不向外抛', async () => {
    mocks.chat.mockRejectedValueOnce(new Error('上游炸了'));
    const res = await askBolekEphemeral({ question: '会失败', surface: 'island' });
    expect(res.ok).toBe(false);
    expect(res.error?.message).toBe('上游炸了');
    expect(res.text).toBe('');
  });

  it('中止：AbortError 收敛为 ok:false「已取消」并保留已流出文本', async () => {
    mocks.chat.mockImplementationOnce(async (_req, handlers) => {
      handlers.onText('半句');
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    });
    const res = await askBolekEphemeral({ question: '中止', surface: 'island' });
    expect(res.ok).toBe(false);
    expect(res.error?.message).toBe('已取消');
    expect(res.text).toBe('半句');
  });

  it('已中止的 signal 直接返回 ok:false，不发请求', async () => {
    const controller = new AbortController();
    controller.abort();
    const res = await askBolekEphemeral({
      question: 'x',
      surface: 'island',
      signal: controller.signal,
    });
    expect(res.ok).toBe(false);
    expect(res.error?.message).toBe('已取消');
    expect(mocks.chat).not.toHaveBeenCalled();
  });
});

describe('describeEphemeralError：适配层失败文案决策（纯函数）', () => {
  it('非中止失败（无论是否已流出文本）都返回「请求失败：…」覆盖 partial', () => {
    expect(describeEphemeralError({ aborted: false, message: '上游炸了' })).toBe(
      '请求失败：上游炸了',
    );
    expect(describeEphemeralError({ aborted: false, message: '  ' })).toBe('请求失败：请稍后重试');
    expect(describeEphemeralError({ aborted: false })).toBe('请求失败：请稍后重试');
    // isGenerationErrorText 认此前缀 → 组件 isErrorReply 为真 → CTA / 落库被抑制
    expect(isGenerationErrorText(describeEphemeralError({ aborted: false, message: 'x' }))).toBe(
      true,
    );
  });

  it('中止保留 partial：返回 null（不写错误文案）', () => {
    expect(describeEphemeralError({ aborted: true, message: '已取消' })).toBeNull();
    expect(describeEphemeralError({ aborted: true })).toBeNull();
  });
});

describe('useBolekEphemeralEngine：失败处理（行为）', () => {
  it('流中非中止失败（已流出 partial）→ 用「请求失败：…」替换 partial，不再悄悄收尾', async () => {
    mocks.chat.mockImplementationOnce(async (_req, handlers) => {
      handlers.onText('半句');
      throw new Error('上游炸了');
    });
    const engine = useBolekEphemeralEngine({ surface: 'island' });
    engine.inputMessage.value = '会失败的问题';
    const result = await engine.sendMessage();
    expect(result.ok).toBe(false);
    const last = engine.messages.value.at(-1);
    expect(last.role).toBe('assistant');
    expect(last.content).toBe('请求失败：上游炸了');
    expect(last.content).not.toContain('半句');
    expect(isGenerationErrorText(last.content)).toBe(true);
    expect(engine.isLoading.value).toBe(false);
    expect(engine.isThinking.value).toBe(false);
  });

  it('未流出任何文本的非中止失败 → 写入「请求失败：…」', async () => {
    mocks.chat.mockRejectedValueOnce(new Error('网络断了'));
    const engine = useBolekEphemeralEngine({ surface: 'forum' });
    engine.inputMessage.value = '会失败的问题';
    await engine.sendMessage();
    expect(engine.messages.value.at(-1).content).toBe('请求失败：网络断了');
  });

  it('中止（停止生成）→ 保留已流出的 partial，不覆盖为错误文案', async () => {
    const engine = useBolekEphemeralEngine({ surface: 'island' });
    mocks.chat.mockImplementationOnce(async (_req, handlers) => {
      handlers.onText('半句');
      engine.stopGeneration();
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    });
    engine.inputMessage.value = '会被停止的问题';
    const result = await engine.sendMessage();
    expect(result.ok).toBe(false);
    expect(engine.messages.value.at(-1).content).toBe('半句');
    expect(isGenerationErrorText(engine.messages.value.at(-1).content)).toBe(false);
    expect(engine.isLoading.value).toBe(false);
  });
});

describe('persistEphemeralSession：一次性问答落 V2 会话', () => {
  it('写入线性 user→assistant 会话并返回 id', async () => {
    const question = '12345678901234567890';
    const id = await persistEphemeralSession({ question, answer: '答案' });
    expect(id).toBe('id_3');
    expect(mocks.saveSession).toHaveBeenCalledOnce();
    const session = mocks.saveSession.mock.calls[0][0];
    expect(session.id).toBe('id_3');
    expect(session.title).toBe('123456789012345678');
    expect(session.createdAt).toBe(session.updatedAt);
    expect(session.rootMessageId).toBe('id_1');
    expect(session.messages).toHaveLength(2);
    const [user, assistant] = session.messages;
    expect(user).toMatchObject({
      id: 'id_1',
      role: 'user',
      content: question,
      files: [],
      parentId: null,
      selectedChildId: 'id_2',
    });
    expect(assistant).toMatchObject({
      id: 'id_2',
      role: 'assistant',
      model: null,
      thinking: false,
      search: false,
      prefix: true,
      status: 'done',
      parentId: 'id_1',
      blocks: [{ type: 'text', text: '答案' }],
    });
    expect(typeof user.createdAt).toBe('number');
    expect(typeof assistant.createdAt).toBe('number');
  });

  it('工具检索到的站内卡片随回答落成 site_cards 块，不丢', async () => {
    const cards = [{ kind: 'news', id: 'n1', title: '公告', url: '/news/1' }];
    await persistEphemeralSession({ question: 'q', answer: 'a', cards });
    const session = mocks.saveSession.mock.calls[0][0];
    expect(session.messages[1].blocks).toEqual([
      { type: 'text', text: 'a' },
      { type: 'site_cards', cards },
    ]);
  });

  it('title 去空白为空时退回「新对话」', async () => {
    await persistEphemeralSession({ question: '', answer: '', title: '  ' });
    const session = mocks.saveSession.mock.calls[0][0];
    expect(session.title).toBe('新对话');
  });

  it('存储失败返回 null（调用方退化为裸跳）', async () => {
    mocks.saveSession.mockRejectedValueOnce(new Error('idb down'));
    const id = await persistEphemeralSession({ question: 'q', answer: 'a' });
    expect(id).toBeNull();
    expect(mocks.reportStorageError).toHaveBeenCalledWith('save ephemeral session');
  });
});

describe('接线守卫：岛 / 内联卡走 V2 ephemeral + 交接 sessionId', () => {
  const root = resolve(import.meta.dirname, '../..');
  const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
  const scriptOf = (rel) => {
    const src = read(rel);
    const open = src.indexOf('<script setup>');
    const start = open + '<script setup>'.length;
    const end = src.indexOf('</script>', start);
    return squeezeSource(stripComments(src.slice(start, end)));
  };

  it('BohIslandAnswer 用 useBolekEphemeralEngine，不再直接引 V1 useChatEngine', () => {
    const code = scriptOf('src/components/BohIslandAnswer.vue');
    expect(code).toMatch(/useBolekEphemeralEngine\(\{\s*surface:\s*'island'\s*\}\)/);
    expect(code).not.toContain('useChatEngine.js');
    expect(code).toContain('persistEphemeralSession(');
    expect(code).toContain('requestBolekSessionOpen(sessionId)');
    expect(code).toContain("router.push('/ai-chat')");
  });

  it('BohForumAnswerCard 用 useBolekEphemeralEngine（forum），证据走 evidenceBlock 不拼用户消息', () => {
    const code = scriptOf('src/views/Forum/components/BohForumAnswerCard.vue');
    expect(code).toMatch(/useBolekEphemeralEngine\(\{\s*surface:\s*'forum'\s*\}\)/);
    expect(code).not.toContain('useChatEngine.js');
    expect(code).toContain('engine.setAttachedContext({ evidenceBlock: buildEvidenceBlock');
    expect(code).toContain('engine.inputMessage.value = String(props.question');
  });

  it('只落库有效回答：空回答 / 失败提示（isErrorReply）不写 V2 会话（两组件同口径）', () => {
    const card = scriptOf('src/views/Forum/components/BohForumAnswerCard.vue');
    expect(card).toMatch(/if \(question && answer && !isErrorReply\.value\)/);
    expect(card).toMatch(
      /if \(question && answer && !isErrorReply\.value\) \{ const sessionId = await persistEphemeralSession\(/,
    );
    const island = scriptOf('src/components/BohIslandAnswer.vue');
    expect(island).toMatch(
      /if \(question && answer && !isErrorReply\.value && !pageLinks\.value\.length\)/,
    );
  });

  it('适配层非中止失败覆盖 partial：走 describeEphemeralError，不再只判 !streamed', () => {
    const code = squeezeSource(stripComments(read('src/composables/useBolekEphemeralEngine.js')));
    expect(code).toContain('export function describeEphemeralError');
    expect(code).toContain('describeEphemeralError({');
    expect(code).toContain('aborted: controller.signal.aborted');
    expect(code).not.toContain('!streamed && !controller.signal.aborted');
  });

  it('V2 岛入口导出 consumeHandoff / openSession（Task 13 宿主调用）', () => {
    const code = squeezeSource(stripComments(read('src/islands/ai-chat/index.tsx')));
    expect(code).toContain('export const consumeHandoff');
    expect(code).toContain('consumePendingBolekSessionOpen()');
    expect(code).toContain('export const openSession');
    expect(code).toContain('openSessionFromHandoff(id)');
  });
});
