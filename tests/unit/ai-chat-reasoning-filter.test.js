import { describe, it, expect, vi } from 'vitest';
import {
  createAgentStreamState,
  applyAgentChunk,
  flushAgentStream,
  finalizeAgentStreamState,
} from '../../src/utils/ai/transport.ts';

const chunkOf = (content, extra = {}) => ({
  choices: [{ delta: { content, ...extra } }],
});

const handlers = () => ({
  onText: vi.fn(),
  onThinking: vi.fn(),
  onUsage: vi.fn(),
});

describe('GLM-Z1 系思考只在正文里（裸闭合 </think>）', () => {
  it('GLMZ1Flash：思考被分流进 thinking，正文不泄漏，且跨分块闭合标签能拼回', () => {
    const state = createAgentStreamState('boh:GLMZ1Flash GLMZ1Flash');
    const h = handlers();
    const chunks = ['我先想', '一想：用户问的是', '天气。', '\n</thi', 'nk>\n', '这是最终答案。'];
    for (const piece of chunks) applyAgentChunk(state, chunkOf(piece), h);
    flushAgentStream(state, h);
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('\n这是最终答案。');
    expect(result.thinking).toContain('我先想一想：用户问的是天气。');
    expect(result.text).not.toContain('想一想');
    expect(result.text).not.toContain('think');
    expect(h.onText.mock.calls.map(([t]) => t).join('')).toBe('\n这是最终答案。');
    expect(h.onThinking.mock.calls.map(([t]) => t).join('')).toContain('我先想');
  });

  it('无闭合标签时 flush 后放行为正文，不会把回答扣住', () => {
    const state = createAgentStreamState('boh:GLMZ1Flash');
    const h = handlers();
    applyAgentChunk(state, chunkOf('普通回答，没有思考标签'), h);
    flushAgentStream(state, h);
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('普通回答，没有思考标签');
    expect(result.thinking).toBe('');
  });

  it('有 reasoning_content 独立字段时 content 是干净正文，不进入前导暂存', () => {
    const state = createAgentStreamState('boh:GLMZ1Flash');
    const h = handlers();
    applyAgentChunk(state, chunkOf('', { reasoning_content: '思考内容' }), h);
    applyAgentChunk(state, chunkOf('正文'), h);
    flushAgentStream(state, h);
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('正文');
    expect(result.thinking).toBe('思考内容');
  });
});

describe('开标签 <think> 的模型', () => {
  it('成对标签（跨分块）进入 thinking，正文干净；普通 < 不被误吞', () => {
    const state = createAgentStreamState('boh:balance');
    const h = handlers();
    for (const piece of ['a < b ', '<thi', 'nk>推导', '过程</th', 'ink>', '答案']) {
      applyAgentChunk(state, chunkOf(piece), h);
    }
    flushAgentStream(state, h);
    const result = finalizeAgentStreamState(state);
    expect(result.text).toBe('a < b 答案');
    expect(result.thinking).toBe('推导过程');
    expect(h.onText.mock.calls.map(([t]) => t).join('')).toBe('a < b 答案');
  });
});
