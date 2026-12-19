import { describe, it, expect, beforeEach } from 'vitest';
import { describeReply } from '../../src/islands/ai-chat/app/services/chat/describe.ts';
import { useSettings } from '../../src/islands/ai-chat/app/services/settings.ts';

beforeEach(() => {
  useSettings.setState({ locale: 'zh-CN' });
});

const makeReply = (error, extra = {}) => ({
  id: 'm1',
  role: 'assistant',
  createdAt: 1,
  model: 'x',
  prefix: false,
  status: 'error',
  blocks: [],
  error,
  ...extra,
});

describe('describeReply 错误提示口径（V2 鉴权在 Edge Function）', () => {
  it('401 引导登录而不是换 API Key', () => {
    const notice = describeReply(makeReply({ kind: 'http', status: 401, message: 'Unauthorized' }));
    expect(notice.action).toBe('login');
    expect(notice.text).toContain('登录');
    expect(notice.text).not.toContain('API Key');
  });

  it('402 不再引导充值', () => {
    const notice = describeReply(makeReply({ kind: 'http', status: 402, message: 'no balance' }));
    expect(notice.action).toBeUndefined();
    expect(notice.text).toContain('服务额度');
    expect(notice.text).not.toContain('充值');
  });

  it('429 按 code 区分游客上限/积分不足/积分燃烧上限/普通限流', () => {
    const guest = describeReply(
      makeReply({ kind: 'http', status: 429, code: 'GUEST_DAILY_LIMIT', message: 'x' }),
    );
    expect(guest.action).toBe('login');
    expect(guest.text).toContain('游客');

    const points = describeReply(
      makeReply({ kind: 'http', status: 429, code: 'INSUFFICIENT_POINTS', message: 'x' }),
    );
    expect(points.text).toContain('积分');

    const cap = describeReply(
      makeReply({ kind: 'http', status: 429, code: 'POINTS_BURN_CAP', message: 'x' }),
    );
    expect(cap.text).toContain('积分');

    const plain = describeReply(makeReply({ kind: 'http', status: 429, message: 'x' }));
    expect(plain.action).toBe('retry');
  });

  it('默认分支隐藏内部原文（如 上游没有返回可读流 / 未适配的接口），给固定文案 + 重试', () => {
    const notice = describeReply(
      makeReply({ kind: 'http', status: 400, message: '上游没有返回可读流' }),
    );
    expect(notice.text).not.toContain('上游');
    expect(notice.text).toContain('稍后重试');
    expect(notice.action).toBe('retry');
  });

  it('interrupted 空 message 不再静默结束，网络错误带重试', () => {
    const interrupted = describeReply(makeReply({ kind: 'interrupted', message: '' }));
    expect(interrupted).not.toBeNull();
    expect(interrupted.action).toBe('retry');

    const network = describeReply(makeReply({ kind: 'network', message: 'Failed to fetch' }));
    expect(network.action).toBe('retry');
  });

  it('旧版归档里能识别的 localMessage 仍按翻译渲染', () => {
    const notice = describeReply(
      makeReply({
        kind: 'http',
        status: 400,
        message: 'whatever',
        localMessage: { key: 'replyRateLimited' },
      }),
    );
    expect(notice.text).toContain('频繁');
    expect(notice.action).toBe('retry');
  });
});
