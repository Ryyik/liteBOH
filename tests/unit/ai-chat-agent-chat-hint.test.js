import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

const mocks = vi.hoisted(() => ({
  stream: vi.fn(),
}));

vi.mock('@/utils/api/api-key-runtime-api.js', () => ({
  callVaultSiliconChatStream: mocks.stream,
  getAiQuotaStatus: vi.fn(async () => ({ ok: true, data: {} })),
}));

vi.mock('@/utils/api/bolek-model-config-api.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    listActiveBolekModelConfigs: vi.fn(async () => ({
      ok: true,
      data: [
        {
          id: 'row-code',
          mode_id: 'Code',
          model_id: 'boh:Code',
          display_name: 'GLMZ1Flash',
          tagline: '',
          capability: 'chat',
          min_tier: 'free',
          sort_order: 100,
          quota_multiplier: 1.5,
        },
      ],
    })),
  };
});

import { agentChat, loadRuntimeModels } from '../../src/utils/ai/transport.ts';

const sse = (chunks) =>
  new Response(
    [
      ...chunks.map(
        (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
      ),
      'data: [DONE]\n\n',
    ].join(''),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );

beforeEach(() => {
  mocks.stream.mockReset();
});

describe('agentChat：GLMZ1Flash（mode_id=Code）模型名进入思考判定', () => {
  it('content 里的裸闭合思考（无上游 model 字段）被分流为 thinking，正文只剩答案', async () => {
    mocks.stream.mockResolvedValue(
      sse(['好的，用户发来“你好”，这是常见的问候。', '\n</think>\n你好！有什么可以帮你的吗？']),
    );
    await loadRuntimeModels(); // 真实发送前 store.resolveAgentModel 已拉过清单（缓存 id→展示名）
    const text = [];
    const thinking = [];
    const result = await agentChat(
      {
        modeId: 'Code',
        modelId: 'boh:Code',
        messages: [{ role: 'user', content: '你好' }],
      },
      {
        onText: (delta) => text.push(delta),
        onThinking: (delta) => thinking.push(delta),
        onUsage: () => {},
      },
    );
    expect(result.text).not.toContain('好的');
    expect(result.text).not.toContain('</think>');
    expect(result.text).toContain('你好！有什么可以帮你的吗？');
    expect(result.thinking).toContain('好的，用户发来');
    expect(thinking.join('')).toContain('好的，用户发来');
    expect(text.join('')).toContain('你好！有什么可以帮你的吗？');
  });
});

describe('ReplyArea：思考过程默认折叠', () => {
  it('默认收起，且存在 thinking 步骤时显示可折叠标题（不依赖旧深度思考开关）', () => {
    const src = readFileSync('src/islands/ai-chat/app/components/messages/ReplyArea.tsx', 'utf8');
    expect(src).toMatch(/useState\(false\)/);
    expect(src).toMatch(/view\.steps\.some\(\(step\) => step\.type === 'thinking'\)/);
    expect(src).toContain('message.thinking ||');
  });
});
