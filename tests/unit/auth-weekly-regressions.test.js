import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const h = vi.hoisted(() => ({
  profile: { signup_completed_at: null, username: 'signup_user' },
  auth: {
    getUser: vi.fn(async () => ({ data: { user: { id: 'signup-user' } }, error: null })),
  },
  rpc: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock('@/utils/supabase-client.js', () => ({
  supabase: {
    auth: h.auth,
    rpc: h.rpc,
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: h.maybeSingle })) })),
    })),
  },
}));
vi.mock('@/utils/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { checkSignupState, isEmailRegistered } from '@/utils/api/auth-api.js';

const joinScript = scriptSection(
  readFileSync(resolve(import.meta.dirname, '../../src/views/Join/index.vue'), 'utf8'),
);
const functionBody = (name) => {
  const start = joinScript.indexOf(`const ${name} =`);
  expect(start, `${name} 应存在`).toBeGreaterThan(-1);
  const end = joinScript.indexOf('\nconst ', start + 1);
  return squeezeSource(
    stripComments(joinScript.slice(start, end === -1 ? joinScript.length : end)),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  h.profile.signup_completed_at = null;
  h.profile.username = 'signup_user';
  h.rpc.mockResolvedValue({ data: false, error: null });
  h.maybeSingle.mockImplementation(async () => ({ data: { ...h.profile }, error: null }));
});

describe('weekly auth regressions', () => {
  it('邮箱预检归一输入并接受服务端的稳定非 oracle 结果', async () => {
    await expect(isEmailRegistered('  Signup@Example.com ')).resolves.toEqual({
      ok: true,
      registered: false,
    });
    expect(h.rpc).toHaveBeenCalledWith('is_email_registered', {
      p_email: 'signup@example.com',
    });
  });

  it('半成品账号在 OTP 后判定为未完成，老账号判定为已完成', async () => {
    await expect(checkSignupState()).resolves.toMatchObject({
      ok: true,
      incomplete: true,
      username: 'signup_user',
    });

    h.profile.signup_completed_at = '2025-01-01T00:00:00Z';
    h.profile.username = 'old_id';
    await expect(checkSignupState()).resolves.toMatchObject({
      ok: true,
      incomplete: false,
      username: 'old_id',
    });
  });

  it('注册页把老账号判定放在 OTP 后，并在预览退出时只结束预览态', () => {
    const verify = functionBody('verifyOtpAndContinue');
    expect(verify).toContain('await checkSignupState()');
    expect(verify).toContain('state.ok && state.incomplete === false');
    expect(verify).toContain('await signOut()');

    const exit = functionBody('adminPreviewExit');
    const isAdminPreview = { value: true };
    const adminPreviewStep = { value: 3 };
    const submitError = { value: 'preview error' };
    const arrowBody = exit.slice(exit.indexOf('{') + 1, exit.lastIndexOf('}'));
    new Function('isAdminPreview', 'adminPreviewStep', 'submitError', arrowBody)(
      isAdminPreview,
      adminPreviewStep,
      submitError,
    );

    expect(isAdminPreview.value).toBe(false);
    expect(adminPreviewStep.value).toBe(0);
    expect(submitError.value).toBe('');
  });
});
