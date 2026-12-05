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

import { checkSignupState } from '@/utils/api/auth-api.js';

const joinScript = scriptSection(
  readFileSync(resolve(import.meta.dirname, '../../src/views/Join/index.vue'), 'utf8'),
);
const functionBody = (name) => {
  const start = joinScript.indexOf(`const ${name} =`);
  expect(start, `${name} 应存在`).toBeGreaterThan(-1);
  const end = joinScript.indexOf('\nconst ', start + 1);
  const bodyStart = start + `const ${name} =`.length;
  const expression = squeezeSource(
    stripComments(joinScript.slice(bodyStart, end === -1 ? joinScript.length : end)),
  )
    .trim()
    .replace(/;$/, '');
  return `(${expression})`;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.profile.signup_completed_at = null;
  h.profile.username = 'signup_user';
  h.rpc.mockResolvedValue({ data: false, error: null });
  h.maybeSingle.mockImplementation(async () => ({ data: { ...h.profile }, error: null }));
});

describe('weekly auth regressions', () => {
  /* 2026-12-05 审计：仓库以为 2026112602 已经把「邮箱是否已注册」改成恒 false，
     但那条迁移被**原地改写后从未重放**（schema_migrations 已登记该版本，
     db push 跳过），线上函数实测仍是查 auth.users 的存在性 oracle，
     且 anon 有 EXECUTE。收口分三件：函数体恒 false + 撤权 + 前端不再调。
     这里锁后两件；迁移链那件在 db-review-regressions.test.js 里按「最终定义」验。 */
  it('邮箱枚举预检已从前端下线，第 ① 屏不再有无服务端依据的「可用」徽标', () => {
    const apiSource = readFileSync(
      resolve(import.meta.dirname, '../../src/utils/api/auth-api.js'),
      'utf8',
    );
    expect(apiSource).not.toMatch(/supabase\.rpc\(\s*'is_email_registered'/);
    // 断言打在**去注释**后的代码上：源码注释里会解释「emailState 三态已删」这件事，
    // 拿原文匹配等于让注释决定测试成败（本仓库为这类假红付过学费）。
    const joinCode = squeezeSource(stripComments(joinScript));
    expect(joinCode).not.toMatch(/isEmailRegistered/);
    // 徽标三态整体删除：只剩本机格式判定的「可用」= 当年要根除的假绿灯
    expect(joinCode).not.toMatch(/emailState/);
  });

  /* 会话桥接：已注册邮箱走的是 signInWithOtp 的登录语义，GoTrue 发的是
     magic_link 那封信（线上模板实测含 ConfirmationURL），用户手里只有链接、
     第 ② 屏却要 8 位数字。点链接后由 detectSessionInUrl 静默建会话 ——
     没有这段桥接，页面会停在向导上而人已经登进一个账号。 */
  it('第 ② 屏接住「点了邮件链接」这条路，并与输码共用同一个收口', () => {
    const verify = functionBody('verifyOtpAndContinue');
    const admit = functionBody('admitVerifiedSession');
    // 两条路汇到同一个函数，「挡回 + 登出」这段语义只有一份
    expect(verify).toContain('await admitVerifiedSession(email)');
    expect(admit).toContain('await checkSignupState()');
    expect(admit).toContain('state.ok && state.incomplete === false');
    // scope 必须是 global：这一刻确实拿到过老账号的会话，local 只清本机、
    // 服务端 refresh token 还活着
    expect(admit).toContain("signOut('global')");
    // 并且真的挂了 watch 去接住它（不是只写了个没人调的函数）
    expect(joinScript).toMatch(/watch\(\s*isLoggedIn\s*,/);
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

  it('注册页在预览退出时恢复真实表单', () => {
    // 老账号判定与登出的断言已移到「第 ② 屏接住点了邮件链接」那条，
    // 这里只管管理员预览的快照/恢复（2026-12-05 拆分：两件事挤在一条用例里，
    // 改收口判定时会连带把预览用例带红，反而看不出是谁坏的）。
    const formData = {
      email: 'real@example.com',
      account: 'real_id',
      password: 'real_password',
      birth_month: '11',
      birth_day: '29',
      avatarPreview: 'real-avatar',
      avatarBlob: { name: 'real.png' },
      website: '',
      agreedToTerms: true,
    };
    const original = { ...formData };
    const isAdminPreview = { value: false };
    const adminPreviewStep = { value: 3 };
    const currentStep = { value: 4 };
    const isDone = { value: true };
    const submitError = { value: 'preview error' };
    const createPreview = new Function(
      'isAdminPreview',
      'adminPreviewStep',
      'currentStep',
      'isDone',
      'submitError',
      'formData',
      'isAdminPreviewReady',
      'TOTAL_STEPS',
      'nextTick',
      'syncHeight',
      'mainRef',
      `const jump = ${functionBody('adminPreviewJump')};
       const exit = ${functionBody('adminPreviewExit')};
       let adminPreviewSnapshot = null;
       return { jump, exit };`,
    );
    const preview = createPreview(
      isAdminPreview,
      adminPreviewStep,
      currentStep,
      isDone,
      submitError,
      formData,
      { value: true },
      6,
      () => {},
      () => {},
      { value: null },
    );

    preview.jump(3);
    expect(formData).toMatchObject({
      email: 'real@example.com',
      account: 'real_id',
      password: 'real_password',
    });
    formData.email = 'preview@example.com';
    formData.account = 'preview_id';
    formData.password = 'preview_password';
    preview.jump(6);
    expect(currentStep.value).toBe(6);
    expect(isDone.value).toBe(false);
    preview.jump(0);
    expect(isDone.value).toBe(true);
    preview.exit();

    expect(isAdminPreview.value).toBe(false);
    expect(adminPreviewStep.value).toBe(0);
    expect(currentStep.value).toBe(4);
    expect(isDone.value).toBe(true);
    expect(formData).toEqual(original);
    expect(submitError.value).toBe('');
  });
});
