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
