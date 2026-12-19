import { describe, it, expect, vi } from 'vitest';
import { runAgentTurn } from '../../src/utils/ai/agent-engine.ts';
import { buildSystemPrompt } from '../../src/utils/ai/context-builder.ts';

const tool = (name, result) => ({
  def: { name, description: `${name} 描述`, parameters: { type: 'object', properties: {} } },
  execute: vi.fn(async () => result),
});

const base = (transport, extra = {}) => ({
  modeId: 'balance',
  modelId: 'boh:balance',
  systemPrompt: 'sys',
  history: [],
  userMessage: { role: 'user', content: 'hi' },
  tools: [],
  transport,
  ...extra,
});

describe('AgentEngine tool loop', () => {
  it('模型调用工具 → 回填 tool 结果 → 第二轮给最终文本与卡片', async () => {
    const site = tool('site_search', {
      content: 'ok',
      summary: '检索商品',
      cards: [{ kind: 'news', id: '1' }],
    });
    const calls = [];
    const transport = {
      chat: vi.fn(async (req) => {
        calls.push(structuredClone(req));
        if (calls.length === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c1', name: 'site_search', args: '{"kind":"news","query":"公告"}' }],
          };
        }
        return { text: '最终回答', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const events = [];
    const res = await runAgentTurn(base(transport, { tools: [site] }), (e) => events.push(e));
    expect(site.execute).toHaveBeenCalledOnce();
    expect(calls[0].tools.map((t) => t.name)).toEqual(['site_search']);
    expect(calls[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1' });
    expect(res.text).toBe('最终回答');
    expect(events.some((e) => e.type === 'tool_end' && e.cards?.[0]?.kind === 'news')).toBe(true);
  });

  it('override.disable 移除工具；force 设 tool_choice', async () => {
    const web = tool('web_search', { content: 'r', summary: 's' });
    const transport = {
      chat: vi.fn(async () => ({
        text: 'done',
        thinking: '',
        finishReason: 'stop',
        toolCalls: [],
      })),
    };
    await runAgentTurn(
      base(transport, { tools: [web], override: { force: [{ name: 'web_search' }] } }),
      () => {},
    );
    expect(transport.chat.mock.calls[0][0].toolChoice).toEqual({
      type: 'function',
      function: { name: 'web_search' },
    });
    await runAgentTurn(
      base(transport, { tools: [web], override: { disable: ['web_search'] } }),
      () => {},
    );
    expect(transport.chat.mock.calls[1][0].tools).toBeUndefined();
  });

  it('工具抛错不中断轮询，转成 tool 失败结果继续', async () => {
    const bad = tool('web_search', { content: '', summary: '' });
    bad.execute = vi.fn(async () => {
      throw new Error('boom');
    });
    let i = 0;
    const transport = {
      chat: vi.fn(async () => {
        i++;
        return i === 1
          ? {
              text: '',
              thinking: '',
              finishReason: 'tool_calls',
              toolCalls: [{ id: 'c1', name: 'web_search', args: '{"query":"x"}' }],
            }
          : { text: 'fallback ok', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const res = await runAgentTurn(base(transport, { tools: [bad] }), () => {});
    expect(res.text).toBe('fallback ok');
  });

  it('首次带 tools 的 400 且提示不支持工具 → 去掉 tools 重试一次', async () => {
    const web = tool('web_search', { content: 'r', summary: 's' });
    const calls = [];
    const transport = {
      chat: vi.fn(async (req) => {
        calls.push(structuredClone(req));
        if (calls.length === 1) {
          throw Object.assign(new Error('tools not supported'), { status: 400 });
        }
        return { text: 'ok after retry', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const res = await runAgentTurn(base(transport, { tools: [web] }), () => {});
    expect(transport.chat).toHaveBeenCalledTimes(2);
    expect(calls[0].tools.map((t) => t.name)).toEqual(['web_search']);
    expect(calls[1].tools).toBeUndefined();
    expect(res.text).toBe('ok after retry');
  });

  it('轮次用尽后发最后一次不带工具的请求收尾', async () => {
    const web = tool('web_search', { content: 'r', summary: 's' });
    const calls = [];
    const transport = {
      chat: vi.fn(async (req) => {
        calls.push(structuredClone(req));
        if (calls.length === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c1', name: 'web_search', args: '{"query":"x"}' }],
          };
        }
        return { text: 'final', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const res = await runAgentTurn(base(transport, { tools: [web], maxToolRounds: 1 }), () => {});
    expect(web.execute).toHaveBeenCalledOnce();
    expect(calls).toHaveLength(2);
    expect(calls[0].tools.map((t) => t.name)).toEqual(['web_search']);
    expect(calls[1].tools).toBeUndefined();
    expect(res.text).toBe('final');
    expect(res.rounds).toBe(2);
  });

  it('override.force 的 args 与模型参数合并后传给 execute', async () => {
    const web = tool('web_search', { content: 'r', summary: 's' });
    let i = 0;
    const transport = {
      chat: vi.fn(async () => {
        i++;
        return i === 1
          ? {
              text: '',
              thinking: '',
              finishReason: 'tool_calls',
              toolCalls: [{ id: 'c1', name: 'web_search', args: '{"query":"x"}' }],
            }
          : { text: 'done', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    await runAgentTurn(
      base(transport, {
        tools: [web],
        override: { force: [{ name: 'web_search', args: { sources: ['cloud_entry'] } }] },
      }),
      () => {},
    );
    expect(web.execute).toHaveBeenCalledOnce();
    expect(web.execute.mock.calls[0][0]).toEqual({ query: 'x', sources: ['cloud_entry'] });
  });

  it('sources 按 url+title 去重，tool_end 带 sources', async () => {
    const first = tool('site_search', {
      content: 'a',
      summary: 'a',
      sources: [
        { title: 'A', url: 'https://a' },
        { title: 'A2', url: 'https://b' },
      ],
    });
    const second = tool('web_search', {
      content: 'b',
      summary: 'b',
      sources: [
        { title: 'A', url: 'https://a' },
        { title: 'B', url: 'https://a' },
      ],
    });
    let i = 0;
    const transport = {
      chat: vi.fn(async () => {
        i++;
        if (i === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c1', name: 'site_search', args: '{}' }],
          };
        }
        if (i === 2) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c2', name: 'web_search', args: '{}' }],
          };
        }
        return { text: 'done', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const events = [];
    const res = await runAgentTurn(base(transport, { tools: [first, second] }), (e) =>
      events.push(e),
    );
    expect(res.sources).toEqual([
      { title: 'A', url: 'https://a' },
      { title: 'A2', url: 'https://b' },
      { title: 'B', url: 'https://a' },
    ]);
    const toolEnds = events.filter((e) => e.type === 'tool_end');
    expect(toolEnds).toHaveLength(2);
    expect(toolEnds[0].sources).toEqual([
      { title: 'A', url: 'https://a' },
      { title: 'A2', url: 'https://b' },
    ]);
    expect(toolEnds[1].sources).toEqual([
      { title: 'A', url: 'https://a' },
      { title: 'B', url: 'https://a' },
    ]);
  });
});

describe('AgentEngine 多轮工具健壮性', () => {
  it('tool 消息不带 name；多轮重复的工具调用 id 会被改写成全轮唯一', async () => {
    const site = tool('site_search', { content: 'r', summary: 's' });
    const calls = [];
    const transport = {
      chat: vi.fn(async (req) => {
        calls.push(structuredClone(req));
        if (calls.length === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c1', name: 'site_search', args: '{"kind":"product"}' }],
          };
        }
        if (calls.length === 2) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c1', name: 'site_search', args: '{"kind":"news"}' }],
          };
        }
        return { text: '最终回答', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const res = await runAgentTurn(base(transport, { tools: [site] }), () => {});
    expect(res.text).toBe('最终回答');
    expect(site.execute).toHaveBeenCalledTimes(2);

    const toolMsg = calls[1].messages.find((m) => m.role === 'tool');
    expect(toolMsg.tool_call_id).toBe('c1');
    expect('name' in toolMsg).toBe(false);

    const ids = calls[2].messages
      .filter((m) => m.role === 'assistant' && m.tool_calls)
      .flatMap((m) => m.tool_calls.map((c) => c.id));
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    const toolIds = calls[2].messages.filter((m) => m.role === 'tool').map((m) => m.tool_call_id);
    expect(toolIds).toEqual(ids);
  });

  it('同一轮里重复的同参数工具调用只执行一次，第二次复用结果', async () => {
    const site = tool('site_search', { content: 'r', summary: 's' });
    let i = 0;
    const transport = {
      chat: vi.fn(async () => {
        i += 1;
        if (i === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [
              { id: 'c1', name: 'site_search', args: '{"kind":"product"}' },
              { id: 'c2', name: 'site_search', args: '{"kind":"product"}' },
            ],
          };
        }
        return { text: 'done', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const events = [];
    await runAgentTurn(base(transport, { tools: [site] }), (e) => events.push(e));
    expect(site.execute).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.type === 'tool_end')).toHaveLength(2);
  });

  it('DSML 文本工具调用改用普通对话回填工具结果（不发伪造的 tool_calls/tool 协议）', async () => {
    const site = tool('site_search', { content: 'ok', summary: 's' });
    const calls = [];
    const transport = {
      chat: vi.fn(async (req) => {
        calls.push(structuredClone(req));
        if (calls.length === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'call_dsml_0', name: 'site_search', args: '{"kind":"product"}' }],
          };
        }
        return { text: 'done', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const res = await runAgentTurn(base(transport, { tools: [site] }), () => {});
    expect(res.text).toBe('done');
    expect(site.execute).toHaveBeenCalledOnce();
    const next = calls[1].messages;
    expect(next.some((m) => m.role === 'tool')).toBe(false);
    expect(next.some((m) => m.tool_calls)).toBe(false);
    expect(next.at(-1).role).toBe('user');
    expect(next.at(-1).content).toContain('site_search');
    expect(next.at(-1).content).toContain('ok');
  });

  it('后续轮次遇到 tool 协议 400 时摊平历史重试一次，不把整轮炸掉', async () => {
    const site = tool('site_search', { content: 'ok', summary: 's' });
    const calls = [];
    const transport = {
      chat: vi.fn(async (req) => {
        calls.push(structuredClone(req));
        if (calls.length === 1) {
          return {
            text: '',
            thinking: '',
            finishReason: 'tool_calls',
            toolCalls: [{ id: 'c1', name: 'site_search', args: '{"kind":"product"}' }],
          };
        }
        if (calls.length === 2) {
          throw Object.assign(new Error('messages with role tool must follow tool_calls'), {
            status: 400,
          });
        }
        return { text: '恢复成功', thinking: '', finishReason: 'stop', toolCalls: [] };
      }),
    };
    const res = await runAgentTurn(base(transport, { tools: [site] }), () => {});
    expect(transport.chat).toHaveBeenCalledTimes(3);
    expect(res.text).toBe('恢复成功');
    const retried = calls[2].messages;
    expect(retried.some((m) => m.role === 'tool')).toBe(false);
    expect(retried.some((m) => m.tool_calls)).toBe(false);
    expect(retried.at(-1).content).toContain('site_search');
  });
});

describe('context-builder', () => {
  it('包含身份、北京时间与工具清单（work 形态追加产物说明）', () => {
    const now = new Date('2026-12-18T04:05:00Z');
    const prompt = buildSystemPrompt({
      surface: 'work',
      tools: [{ name: 'web_search', description: '联网搜索', parameters: { type: 'object' } }],
      now,
    });
    expect(prompt).toContain('你是 Bolek');
    expect(prompt).toContain('2026-12-18 12:05');
    expect(prompt).toContain('- web_search：联网搜索');
    expect(prompt).toContain('create_artifact');
  });
});
