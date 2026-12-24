import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  signInWithOtp: vi.fn(),
  resend: vi.fn(),
}));

vi.mock('@/utils/supabase-client.js', () => ({
  supabase: {
    auth: {
      signInWithOtp: h.signInWithOtp,
      resend: h.resend,
    },
    functions: { invoke: h.invoke },
  },
}));
vi.mock('@/utils/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { resendSignupConfirmation, sendSignupOtp } from '@/utils/api/auth-api.js';

const root = resolve(import.meta.dirname, '../..');
const apiSource = readFileSync(resolve(root, 'src/utils/api/auth-api.js'), 'utf8');
const efSource = readFileSync(resolve(root, 'supabase/functions/auth-signup-otp/index.ts'), 'utf8');
const joinSource = readFileSync(resolve(root, 'src/views/Join/index.vue'), 'utf8');
const joinScript = scriptSection(joinSource);

/** EF 返回非 2xx 时 supabase.functions.invoke 抛出的错误形状（error.context 需可读 json） */
const edgeError = (status, payload) => ({
  context: {
    status,
    json: async () => payload,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('注册发码网关（auth-signup-otp）前端接线', () => {
  it('发码走 EF 且把 ALTCHA 证明带进 body', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true, data: null }, error: null });
    const result = await sendSignupOtp('User@Example.com ', { altchaPayload: 'proof-123' });
    expect(result).toMatchObject({ ok: true, error: null });
    expect(h.invoke).toHaveBeenCalledWith('auth-signup-otp', {
      body: { action: 'send', email: 'user@example.com', altchaPayload: 'proof-123' },
    });
    expect(h.signInWithOtp).not.toHaveBeenCalled();
  });

  it('服务端要求人机验证时透传 requireCaptcha，不回落直连', async () => {
    h.invoke.mockResolvedValue({
      data: null,
      error: edgeError(400, {
        ok: false,
        code: 'ALTCHA_REQUIRED',
        message: '请先完成人机验证。',
        requireCaptcha: true,
      }),
    });
    const result = await sendSignupOtp('user@example.com', {});
    expect(result).toMatchObject({ ok: false, requireCaptcha: true });
    expect(result.error?.message).toContain('人机验证');
    expect(h.signInWithOtp).not.toHaveBeenCalled();
  });

  it('EF 不可用（网络失败/超时）回落直连 GoTrue，注册不中断', async () => {
    h.invoke.mockRejectedValue(new Error('Failed to fetch'));
    h.signInWithOtp.mockResolvedValue({ data: { user: null, session: null }, error: null });
    const result = await sendSignupOtp('user@example.com', {});
    expect(result).toMatchObject({ ok: true });
    expect(h.signInWithOtp).toHaveBeenCalledTimes(1);
  });

  it('重发走 EF；429 保留服务端给的 retryAfterSeconds 与文案', async () => {
    h.invoke.mockResolvedValue({
      data: null,
      error: edgeError(429, {
        ok: false,
        code: 'EMAIL_QUOTA_EXCEEDED',
        message: '发信额度已用完，请 60 分钟后再试。',
        retryAfterSeconds: 3600,
      }),
    });
    const result = await resendSignupConfirmation('user@example.com');
    expect(h.invoke).toHaveBeenCalledWith('auth-signup-otp', {
      body: { action: 'resend', email: 'user@example.com' },
    });
    expect(result).toMatchObject({ ok: false, retryAfterSeconds: 3600 });
    expect(result.error?.message).toContain('发信额度');
    expect(h.resend).not.toHaveBeenCalled();
  });
});

describe('注册发码网关 / Join 源码守卫', () => {
  it('Join 第①屏按风控条件触发 ALTCHA，快照先于 await 取', () => {
    const code = squeezeSource(stripComments(joinScript));
    expect(code).toContain('canRenderAltcha');
    expect(code).toContain('shouldShowAltcha');
    expect(code).toContain('altchaPayloadSnapshot');
    expect(code).toContain('requireCaptcha');
    // 守卫必须在发送前拦住空证明
    expect(code).toMatch(/shouldShowAltcha\.value\s*&&\s*!altchaPayload\.value/);
    // 不允许把 ALTCHA 接线退回成「每次都渲染」（模板 v-if 必须同时带 shouldShowAltcha）
    expect(joinSource).toMatch(/v-if="altchaEnabled\s*&&\s*shouldShowAltcha"/);
  });

  it('EF 先过风控再用 scope=signup 校验消费证明，且不导入明文 IP 落表', () => {
    const code = stripComments(efSource);
    expect(code).toContain("scope: 'signup'");
    expect(code).toContain('verifyAndConsumeAltchaProof');
    expect(code).toContain('evaluateSignupGate');
    expect(code).toContain('hashLoginKey');
    expect(code).toContain('hashClientIp');
    expect(code).toContain("event_type', 'signup'");
    // 服务端不信任客户端回填的条款时间
    expect(code).toContain('terms_accepted_at: new Date().toISOString()');
  });

  it('auth-api 不再把发码错误吞成笼统失败：EF 失败码原样透传', () => {
    expect(apiSource).toContain("supabase.functions.invoke('auth-signup-otp'");
    expect(apiSource).toContain('normalizeSignupOtpEdgeFailure');
    expect(apiSource).toContain('requireCaptcha: payload?.requireCaptcha === true');
  });
});
