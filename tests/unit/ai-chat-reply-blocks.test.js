import { describe, it, expect } from 'vitest';
import {
  applyEngineEvent,
  canContinueReply,
} from '../../src/islands/ai-chat/app/services/chat/reply.ts';
import {
  buildAgentHistory,
  buildUserAgentMessage,
} from '../../src/islands/ai-chat/app/services/chat/agent-bridge.ts';
import { buildReplyView } from '../../src/islands/ai-chat/app/services/chat/view.ts';

const emptyReply = () => ({
  id: 'm1',
  role: 'assistant',
  createdAt: 1,
  model: 'x',
  prefix: true,
  status: 'streaming',
  blocks: [],
});

describe('applyEngineEvent', () => {
  it('text / tool step / site_cards 顺序累积', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'text_delta', text: '先看' }, 10);
    r = applyEngineEvent(
      r,
      { type: 'tool_start', callId: 'c1', name: 'site_search', input: {} },
      11,
    );
    r = applyEngineEvent(
      r,
      {
        type: 'tool_end',
        callId: 'c1',
        name: 'site_search',
        ok: true,
        summary: '检索商品（2 项）',
        cards: [
          { kind: 'product', id: '1' },
          { kind: 'product', id: '2' },
        ],
      },
      12,
    );
    r = applyEngineEvent(r, { type: 'text_delta', text: '找到了' }, 13);
    const kinds = r.blocks.map((b) => b.type);
    expect(kinds).toEqual(['text', 'tool_step', 'site_cards', 'text']);
    const step = r.blocks.find((b) => b.type === 'tool_step');
    expect(step).toMatchObject({ callId: 'c1', status: 'done', summary: '检索商品（2 项）' });
    expect(
      r.blocks
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join(''),
    ).toBe('先看找到了');
  });
  it('tool_start 后 tool_end 失败改状态', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'tool_start', callId: 'c2', name: 'web_search', input: {} }, 1);
    r = applyEngineEvent(
      r,
      { type: 'tool_end', callId: 'c2', name: 'web_search', ok: false, summary: '联网检索失败' },
      2,
    );
    const step = r.blocks.find((b) => b.type === 'tool_step');
    expect(step.status).toBe('error');
    expect(step.summary).toBe('联网检索失败');
  });
  it('thinking 在切到正文时收尾', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'thinking_delta', thinking: '想一' }, 10);
    r = applyEngineEvent(r, { type: 'thinking_delta', thinking: '想二' }, 15);
    // 连续思考流保持打开
    expect(r.blocks[0]).toMatchObject({ type: 'thinking', startedAt: 10 });
    expect(r.blocks[0].endedAt).toBeUndefined();
    r = applyEngineEvent(r, { type: 'text_delta', text: '答案' }, 20);
    expect(r.blocks[0]).toMatchObject({
      type: 'thinking',
      thinking: '想一想二',
      startedAt: 10,
      endedAt: 20,
    });
    expect(r.blocks[1]).toEqual({ type: 'text', text: '答案' });
  });
  it('thinking 在切到工具调用时收尾', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'thinking_delta', thinking: '查一下' }, 10);
    r = applyEngineEvent(
      r,
      { type: 'tool_start', callId: 'c3', name: 'site_search', input: {} },
      25,
    );
    expect(r.blocks[0]).toMatchObject({ type: 'thinking', startedAt: 10, endedAt: 25 });
    expect(r.blocks[1]).toMatchObject({ type: 'tool_step', callId: 'c3', status: 'running' });
  });
  it('V2 回复不再提供继续生成', () => {
    const reply = {
      ...emptyReply(),
      status: 'stopped',
      blocks: [{ type: 'text', text: '说到一半' }],
    };
    expect(canContinueReply(reply)).toBe(false);
  });
});

const userMessage = (id, content) => ({
  id,
  role: 'user',
  content,
  files: [],
  createdAt: 1,
});

const assistantMessage = (id, blocks, extra = {}) => ({
  id,
  role: 'assistant',
  createdAt: 2,
  model: null,
  prefix: false,
  status: 'done',
  blocks,
  ...extra,
});

describe('agent-bridge', () => {
  it('用户消息转纯文本 AgentMessage', () => {
    expect(buildUserAgentMessage({ content: '你好' })).toEqual({ role: 'user', content: '你好' });
  });
  it('历史只带可用轮次的文本，思考/工具/卡片块不进上下文，失败回复跳过', () => {
    const history = [
      userMessage('u1', '第一问'),
      assistantMessage('a1', [
        { type: 'text', text: '先看' },
        {
          type: 'tool_step',
          callId: 'c1',
          name: 'site_search',
          status: 'done',
          summary: '检索商品（1 项）',
        },
        {
          type: 'site_cards',
          cards: [
            {
              kind: 'news',
              id: '1',
              title: 'n',
              excerpt: '',
              image: '',
              date: '',
              author: '',
              category: '',
              url: '/news/1',
            },
          ],
        },
        {
          type: 'artifact',
          artifact: { id: 'art', kind: 'markdown', title: 't', content: '# hi' },
        },
        { type: 'text', text: '找到了' },
      ]),
      userMessage('u2', '第二问'),
      assistantMessage('a2', [{ type: 'text', text: '' }], { status: 'error' }),
      userMessage('u3', '第三问'),
      assistantMessage('a3', [{ type: 'thinking', thinking: '只有思考' }]),
    ];
    expect(buildAgentHistory(history)).toEqual([
      { role: 'user', content: '第一问' },
      { role: 'assistant', content: '先看\n\n找到了' },
    ]);
  });
});

describe('buildReplyView 引擎块', () => {
  it('tool_end 携带 sources → 追加 sources 块，view.searchResults/sources 含该来源', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'tool_start', callId: 'c9', name: 'web_search', input: {} }, 1);
    r = applyEngineEvent(
      r,
      {
        type: 'tool_end',
        callId: 'c9',
        name: 'web_search',
        ok: true,
        summary: '联网检索「方块之家」（1 条）',
        sources: [{ title: '示例来源标题', url: 'https://example.com/source' }],
      },
      2,
    );
    r = applyEngineEvent(r, { type: 'text_delta', text: '联网查到了。' }, 3);
    expect(r.blocks.map((b) => b.type)).toEqual(['tool_step', 'sources', 'text']);
    const view = buildReplyView({ ...r, status: 'done' }, false);
    expect(view.searchResults).toHaveLength(1);
    expect(view.searchResults[0]).toMatchObject({
      title: '示例来源标题',
      url: 'https://example.com/source',
      siteName: 'example.com',
      index: 1,
    });
    expect(view.sources).toEqual(view.searchResults);
    // 来源块不进模型上下文
    expect(view.answer?.text).toBe('联网查到了。');
  });
  it('收集 cards / artifacts / toolSteps，tool_step 并入 steps 时间线', () => {
    const reply = {
      id: 'm1',
      role: 'assistant',
      createdAt: 1,
      model: 'x',
      prefix: true,
      status: 'done',
      blocks: [
        { type: 'text', text: '先看' },
        {
          type: 'tool_step',
          callId: 'c1',
          name: 'site_search',
          status: 'done',
          summary: '检索商品（2 项）',
        },
        { type: 'site_cards', cards: [{ kind: 'product', id: '1' }] },
        { type: 'artifact', artifact: { id: 'a1', kind: 'markdown', title: 't', content: '# hi' } },
        { type: 'text', text: '找到了' },
      ],
    };
    const view = buildReplyView(reply, false);
    expect(view.cards).toHaveLength(1);
    expect(view.artifacts).toHaveLength(1);
    expect(view.toolSteps).toEqual([
      { callId: 'c1', name: 'site_search', status: 'done', summary: '检索商品（2 项）' },
    ]);
    expect(view.steps.map((step) => step.type)).toEqual(['text', 'tool']);
    expect(view.answer?.text).toBe('找到了');
  });
});
