import { describe, it, expect, vi } from 'vitest';
import {
  buildAgentRequestPayload,
  createAgentStreamState,
  applyAgentChunk,
  finalizeAgentStreamState,
} from '../../src/utils/ai/transport.ts';

describe('transport 请求体', () => {
  it('tools 转成 OpenAI function 定义并带 tool_choice', () => {
    const payload = buildAgentRequestPayload({
      modeId: 'balance',
      modelId: 'boh:balance',
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u' },
      ],
      tools: [
        {
          name: 'web_search',
          description: 'd',
          parameters: { type: 'object', properties: {} },
        },
      ],
      toolChoice: 'auto',
    });
    expect(payload.model).toBe('boh:balance');
    expect(payload.tools[0]).toEqual({
      type: 'function',
      function: {
        name: 'web_search',
        description: 'd',
        parameters: { type: 'object', properties: {} },
      },
    });
    expect(payload.tool_choice).toBe('auto');
    expect(payload.messages[0]).toEqual({ role: 'system', content: 's' });
  });

  it('没有 tools 时不带 tools / tool_choice 字段', () => {
    const payload = buildAgentRequestPayload({
      modeId: 'balance',
      modelId: 'boh:balance',
      messages: [],
    });
    expect('tools' in payload).toBe(false);
    expect('tool_choice' in payload).toBe(false);
  });

  it('自定义 toolChoice 透传', () => {
    const payload = buildAgentRequestPayload({
      modeId: 'balance',
      modelId: 'boh:balance',
      messages: [],
      tools: [{ name: 'web_search', description: 'd', parameters: { type: 'object' } }],
      toolChoice: { type: 'function', function: { name: 'web_search' } },
    });
    expect(payload.tool_choice).toEqual({ type: 'function', function: { name: 'web_search' } });
  });
});

describe('agent SSE 增量累积', () => {
  it('工具调用被分片合并并保留 id/name，文本/思考/用量分别累计', () => {
    const state = createAgentStreamState();
    const onText = vi.fn();
    const onThinking = vi.fn();
    const onUsage = vi.fn();
    applyAgentChunk(
      state,
      { choices: [{ delta: { reasoning_content: '想' } }] },
      { onText, onThinking, onUsage },
    );
    applyAgentChunk(
      state,
      { choices: [{ delta: { content: '你' } }] },
      { onText, onThinking, onUsage },
    );
    applyAgentChunk(
      state,
      { choices: [{ delta: { content: '好' } }] },
      { onText, onThinking, onUsage },
    );
    applyAgentChunk(
      state,
      {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_a',
                  function: { name: 'site_search', arguments: '{"kind":' },
                },
              ],
            },
          },
        ],
      },
      { onText, onThinking, onUsage },
    );
    applyAgentChunk(
      state,
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"news"}' } }] } }] },
      { onText, onThinking, onUsage },
    );
    applyAgentChunk(
      state,
      {
        usage: { prompt_tokens: 12, completion_tokens: 3 },
        choices: [{ delta: {}, finish_reason: 'tool_calls' }],
      },
      { onText, onThinking, onUsage },
    );
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('你好');
    expect(result.thinking).toBe('想');
    expect(result.finishReason).toBe('tool_calls');
    expect(result.toolCalls).toEqual([
      { id: 'call_a', name: 'site_search', args: '{"kind":"news"}' },
    ]);
    expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 3 });
    expect(onText).toHaveBeenCalledTimes(2);
    expect(onThinking).toHaveBeenCalledWith('想');
    expect(onUsage).toHaveBeenCalledWith({ promptTokens: 12, completionTokens: 3 });
  });

  it('乱序 index 按 index 排序且缺 id 用 call_<index> 兜底', () => {
    const state = createAgentStreamState();
    const noop = { onText: () => {}, onThinking: () => {}, onUsage: () => {} };
    applyAgentChunk(
      state,
      {
        choices: [
          { delta: { tool_calls: [{ index: 1, function: { name: 'b', arguments: '{}' } }] } },
        ],
      },
      noop,
    );
    applyAgentChunk(
      state,
      {
        choices: [
          { delta: { tool_calls: [{ index: 0, function: { name: 'a', arguments: '{}' } }] } },
        ],
      },
      noop,
    );
    const result = finalizeAgentStreamState(state);
    expect(result.toolCalls.map((c) => c.name)).toEqual(['a', 'b']);
    expect(result.toolCalls.map((c) => c.id)).toEqual(['call_0', 'call_1']);
  });
});
