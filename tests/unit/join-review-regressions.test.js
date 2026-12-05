import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const source = readFileSync(resolve(import.meta.dirname, '../../src/views/Join/index.vue'), 'utf8');
const rawScript = scriptSection(source);
const code = squeezeSource(stripComments(rawScript));
const bodyOf = (name) => {
  const start = rawScript.indexOf(`const ${name} =`);
  expect(start, `${name} 应存在`).toBeGreaterThan(-1);
  const next = rawScript.indexOf('\nconst ', start + 1);
  return squeezeSource(
    stripComments(rawScript.slice(start, next === -1 ? rawScript.length : next)),
  );
};

describe('join review regressions', () => {
  it('管理员预览激活后，所有真实写处理器都必须短路', () => {
    for (const name of [
      'handleNext',
      'handleSkip',
      'flushPendingAvatar',
      'flushBirth',
      'completeIdentity',
    ]) {
      expect(bodyOf(name), name).toContain('if (isAdminPreview.value) return');
    }
    expect(bodyOf('adminPreviewJump')).toContain('isAdminPreview.value = true');
  });

  it('验证码请求绑定邮箱快照，返回时邮箱或步骤已变就丢弃结果', () => {
    const body = bodyOf('verifyOtpAndContinue');
    expect(body).toContain('const email = normalizeEmail(formData.email)');
    expect(body).toContain('verifySignupOtp(email, code)');
    expect(body).toMatch(
      /currentStep\.value\s*!==\s*2\s*\|\|\s*normalizeEmail\(formData\.email\)\s*!==\s*email/,
    );
  });

  it('发码请求绑定邮箱快照，返回时邮箱已变就丢弃结果', () => {
    const body = bodyOf('sendOtpForSignup');
    expect(body).toContain('const normalizedEmail = normalizeEmail(formData.email)');
    expect(body).toMatch(
      /currentStep\.value\s*!==\s*1\s*\|\|\s*normalizeEmail\(formData\.email\)\s*!==\s*normalizedEmail/,
    );
  });

  it('重发验证码绑定邮箱/步骤/序号，重发期间禁止返回', () => {
    const body = bodyOf('handleResendOtp');
    expect(body).toContain('const email = normalizeEmail(formData.email)');
    expect(body).toContain('resendSignupConfirmation(email)');
    expect(body).toMatch(
      /currentStep\.value\s*!==\s*2\s*\|\|\s*normalizeEmail\(formData\.email\)\s*!==\s*email/,
    );
    expect(bodyOf('canGoBack')).toContain('!isResending.value');
  });

  it('管理员预览提供退出入口并恢复真实表单', () => {
    expect(source).toContain('@click="adminPreviewExit"');
    expect(bodyOf('adminPreviewExit')).toContain('isAdminPreview.value = false');
  });

  /* 第 ① 屏不再有「服务端说已注册」这一档 —— 那条 RPC 是匿名可打的邮箱枚举面，
     已随迁移 2026120501 关闭（详见 auth-weekly-regressions.test.js 里那条）。
     所以这里锁两件事：ID 占用的禁用逻辑必须留着；邮箱那侧不许再靠服务端结论拦人。 */
  it('ID 已被占用时主按钮禁用，邮箱步骤不再依赖服务端预检', () => {
    const body = bodyOf('canAdvance');
    expect(body).toContain("accountState.value !== 'err'");
    expect(body).not.toContain('emailState');
  });

  it('身份取 authStore，视图层不直连 supabase SDK', () => {
    // AGENTS.md §3「状态/数据」：会话内省一律从 authStore 取，不在组件里复制。
    // 原来有三处 await supabase.auth.getUser()（管理员探测 / 头像补传 / 收尾）。
    expect(code).not.toContain('supabase.auth.getUser()');
    expect(source).not.toContain('@/utils/supabase-client.js');
    expect(code).toContain('useAuthStore');
  });

  it('生日只有一个写者，且离开第 ④ 屏就落库（弃用不再丢）', () => {
    expect(bodyOf('flushBirth')).toContain('updateProfileFields');
    expect(bodyOf('handleNext')).toContain('await flushBirth()');
    expect(bodyOf('finishAfterVerification')).toContain('await flushBirth()');
    // 第 ③ 屏不许再顺手写生日：那是第二个写者，且此刻用户还没填（第 ④ 屏在后面）
    expect(bodyOf('completeIdentity')).not.toMatch(/birthMonth|birthDay/);
  });

  it('明文密码在收尾与离开页面时清掉', () => {
    expect(bodyOf('finishAfterVerification')).toContain("formData.password = ''");
    expect(rawScript).toMatch(/onUnmounted\(\(\) => \{[\s\S]*?formData\.password = ''/);
  });

  it('收尾会话失效时错误写到当前验证码屏，并清掉旧发码记录', () => {
    const body = bodyOf('finishAfterVerification');
    expect(body).toContain("otpError.value = '登录状态已失效，请重新验证。'");
    expect(body).toContain('otpSentAt.value = 0');
    expect(body).toContain("otpSentTo.value = ''");
  });

  it('头像上传有互斥锁，成功后清 blob 避免完成态重复上传', () => {
    const body = bodyOf('flushPendingAvatar');
    expect(body).toContain('isAvatarUploading.value');
    expect(body).toContain('formData.avatarBlob = null');
    expect(bodyOf('handleSkip')).toContain('isAvatarUploading.value');
  });
});
