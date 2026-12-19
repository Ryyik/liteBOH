import { describe, it, expect, vi } from 'vitest';
import {
  createAgentStreamState,
  applyAgentChunk,
  finalizeAgentStreamState,
  parseDsmlToolCalls,
} from '../../src/utils/ai/transport.ts';

const chunkOf = (content, extra = {}) => ({
  choices: [{ delta: { content, ...extra } }],
});

describe('DeepSeek DSML tool calls（文本流里的工具调用）', () => {
  it('全角/空格式 DSML 被剥离：正文不显示、解析为 tool_calls 且参数类型正确', () => {
    const state = createAgentStreamState();
    const onText = vi.fn();
    const onThinking = vi.fn();
    const onUsage = vi.fn();
    const handlers = { onText, onThinking, onUsage };
    const raw =
      '我先查一下。< | DSML | calls>\n< | DSML | invoke name="site_search">\n' +
      '< | DSML | parameter name="kind" string="true">product</ | DSML | parameter>\n' +
      '< | DSML | parameter name="query" string="true">T恤 卫衣 帽子 背包</ | DSML | parameter>\n' +
      '< | DSML | parameter name="view" string="true">shop</ | DSML | parameter>\n' +
      '</ | DSML | invoke>\n</ | DSML | calls>';
    for (let i = 0; i < raw.length; i += 7) {
      applyAgentChunk(state, chunkOf(raw.slice(i, i + 7)), handlers);
    }
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('我先查一下。');
    expect(result.text).not.toContain('DSML');
    expect(onText.mock.calls.map(([t]) => t).join('')).toBe('我先查一下。');
    expect(result.toolCalls).toEqual([
      {
        id: 'call_dsml_0',
        name: 'site_search',
        args: JSON.stringify({ kind: 'product', query: 'T恤 卫衣 帽子 背包', view: 'shop' }),
      },
    ]);
    expect(result.finishReason).toBe('tool_calls');
  });

  it('原生 tool_calls 与 DSML 合并；普通文本里的 < 不被误吞', () => {
    const state = createAgentStreamState();
    const onText = vi.fn();
    const handlers = { onText, onThinking: () => {}, onUsage: () => {} };
    applyAgentChunk(state, chunkOf('a < b 与 <div>'), handlers);
    applyAgentChunk(
      state,
      chunkOf('', {
        tool_calls: [
          {
            index: 0,
            id: 'call_n',
            function: { name: 'web_search', arguments: '{"query":"x"}' },
          },
        ],
      }),
      handlers,
    );
    applyAgentChunk(
      state,
      chunkOf(
        '<｜DSML｜function_calls><｜DSML｜invoke name="memory_search"><｜DSML｜parameter name="query" string="true">记忆</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜function_calls>',
      ),
      handlers,
    );
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('a < b 与 <div>');
    expect(onText.mock.calls.map(([t]) => t).join('')).toBe('a < b 与 <div>');
    expect(result.toolCalls.map((c) => c.name)).toEqual(['web_search', 'memory_search']);
    expect(JSON.parse(result.toolCalls[1].args)).toEqual({ query: '记忆' });
  });

  it('parseDsmlToolCalls 保留非字符串参数并还原剩余正文', () => {
    const raw = [
      '<｜DSML｜function_calls>',
      '<｜DSML｜invoke name="site_search">',
      '<｜DSML｜parameter name="kind" string="true">news</｜DSML｜parameter>',
      '<｜DSML｜parameter name="limit">5</｜DSML｜parameter>',
      '<｜DSML｜parameter name="flag" string="false">true</｜DSML｜parameter>',
      '</｜DSML｜invoke>',
      '</｜DSML｜function_calls>',
      '后续说明',
    ].join('\n');
    const parsed = parseDsmlToolCalls(raw);
    expect(parsed.calls).toHaveLength(1);
    expect(parsed.calls[0].name).toBe('site_search');
    expect(JSON.parse(parsed.calls[0].args)).toEqual({ kind: 'news', limit: 5, flag: true });
    expect(parsed.rest).toBe('后续说明');
  });
});
