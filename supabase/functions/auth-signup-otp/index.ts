/**
 * 注册发码网关（2026-12-24）：注册第 ① 屏的「发 8 位验证码」/「重发验证邮件」
 * 统一走这里，再转发 GoTrue。
 *
 * 为什么需要它：注册链路此前由浏览器直接调 GoTrue `/auth/v1/otp`，只有 GoTrue
 * 自带的频控，没有任何人机校验。接入后：
 *   · 先按 IP 限流（独立桶，不与登录共享额度）；
 *   · 再按风控计数（auth_attempt_events.event_type='signup'）决定本次要不要 ALTCHA；
 *     正常新用户第一次发码不会看到验证码，只有同 IP 短时间多次请求 / 同邮箱反复请求
 *     才会被要求完成 ALTCHA（scope='signup'）；
 *   · 被要求时校验并一次性消费证明（auth_altcha_proofs 唯一约束防重放，见 _shared/altcha.ts）；
 *   · 最后由服务端匿名客户端转发 GoTrue，错误口径与前端旧的 sendSignupOtp /
 *     resendSignupConfirmation 保持一致（429 拆成 email 额度型与请求频率型）。
 *
 * ⚠️ 残余风险（写在这里免得下一个人以为它把门关死了）：GoTrue 的 `/auth/v1/otp`
 * 本身是公开端点（anon key 就在前端），绕过本 EF 直接打 GoTrue 仍可触发发信，
 * 那条路只有 GoTrue 自带频控能挡。要真正在 GoTrue 层封口只能启用 Supabase 原生
 * CAPTCHA（Turnstile / hCaptcha，会作用于全部认证邮件入口），或把注册验证码迁出
 * GoTrue 自建。本 EF 解决的是「页面/正常客户端入口有人机风控 + 有服务端记录」。
 *
 * 风控表复用说明：DDL 不动 —— auth_attempt_events 允许 event_type='signup'
 * （见 record_auth_attempt 的校验白名单），login_key 存邮箱哈希、不存明文。
 */
import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createAnonClient, createServiceClient } from '../_shared/supabase.ts';
import { validateEmail } from '../_shared/auth-validation.ts';
import { checkRateLimitDb } from '../_shared/rate-limiter.ts';
import { getClientIp } from '../_shared/client-ip.ts';
import { hashClientIp, hashLoginKey, recordLoginAttempt } from '../_shared/auth-attempt.ts';
import { verifyAndConsumeAltchaProof } from '../_shared/altcha.ts';

/** 与 src/utils/api/auth-api.js 的 TERMS_VERSION 对齐（升版时两处一起改） */
const TERMS_VERSION = '2026-11';

/** 每 IP 每分钟最多打几次本网关（与 auth-login 的 10 次/分分开计） */
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 8;

/** 风控窗口与阈值：正常注册（1 次发码 + 偶尔 1 次重发）永远落不到 requireAltcha 里 */
const WINDOW_1M_MS = 60_000;
const WINDOW_15M_MS = 15 * 60_000;
const IP_BURST_BLOCK_THRESHOLD = 10; // 1 分钟内同 IP 请求 ≥10：直接拦（429）
const IP_VOLUME_ALTCHA_THRESHOLD = 4; // 15 分钟内同 IP 请求 ≥4：要 ALTCHA
const EMAIL_REPEAT_ALTCHA_THRESHOLD = 3; // 15 分钟内同邮箱请求 ≥3：要 ALTCHA

type SignupGate = {
  ok: boolean;
  requireAltcha: boolean;
  blocked: boolean;
  reason?: string;
  retryAfterSeconds?: number;
};

/**
 * 读风控决策。查询失败 fail-open（放行 + 留日志）：注册是核心链路，
 * 一次 DB 抖动不该让所有人注册不了；它前面还有 IP 限流兜底。
 */
const evaluateSignupGate = async (
  serviceClient: ReturnType<typeof createServiceClient>,
  { loginKey, ipHash }: { loginKey: string; ipHash: string },
): Promise<SignupGate> => {
  try {
    const now = Date.now();
    const since1m = new Date(now - WINDOW_1M_MS).toISOString();
    const since15m = new Date(now - WINDOW_15M_MS).toISOString();

    const [ipBurstRes, ipVolumeRes, emailRepeatRes] = await Promise.all([
      serviceClient
        .from('auth_attempt_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_type', 'signup')
        .eq('ip_hash', ipHash)
        .gte('created_at', since1m),
      serviceClient
        .from('auth_attempt_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_type', 'signup')
        .eq('ip_hash', ipHash)
        .gte('created_at', since15m),
      serviceClient
        .from('auth_attempt_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_type', 'signup')
        .eq('login_key', loginKey)
        .gte('created_at', since15m),
    ]);

    if (ipBurstRes.error || ipVolumeRes.error || emailRepeatRes.error) {
      const message =
        ipBurstRes.error?.message ||
        ipVolumeRes.error?.message ||
        emailRepeatRes.error?.message ||
        'unknown';
      console.error('[auth-signup-otp] 风控计数查询失败，本次放行:', message);
      return { ok: false, requireAltcha: false, blocked: false, reason: 'GATE_UNAVAILABLE' };
    }

    const ipBurst = Number(ipBurstRes.count) || 0;
    const ipVolume = Number(ipVolumeRes.count) || 0;
    const emailRepeat = Number(emailRepeatRes.count) || 0;

    if (ipBurst >= IP_BURST_BLOCK_THRESHOLD) {
      return {
        ok: true,
        requireAltcha: true,
        blocked: true,
        reason: 'SIGNUP_IP_BURST_LIMIT',
        retryAfterSeconds: 60,
      };
    }
    if (ipVolume >= IP_VOLUME_ALTCHA_THRESHOLD) {
      return { ok: true, requireAltcha: true, blocked: false, reason: 'SIGNUP_IP_VOLUME' };
    }
    if (emailRepeat >= EMAIL_REPEAT_ALTCHA_THRESHOLD) {
      return { ok: true, requireAltcha: true, blocked: false, reason: 'SIGNUP_EMAIL_REPEAT' };
    }
    return { ok: true, requireAltcha: false, blocked: false, reason: 'SIGNUP_LOW_RISK' };
  } catch (error) {
    console.error(
      '[auth-signup-otp] 风控判定异常，本次放行:',
      error instanceof Error ? error.message : 'unknown',
    );
    return { ok: false, requireAltcha: false, blocked: false, reason: 'GATE_UNAVAILABLE' };
  }
};

/** 把 GoTrue 的 429 拆成「整站邮件额度」与「请求频率」，口径与前端原实现一致 */
const mapGoTrueRateLimit = (error: { message?: string; code?: string; status?: number } | null) => {
  const normalized = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '').toLowerCase();
  const matched = normalized.match(/after\s+(\d+)\s+seconds?/i);
  const isEmailQuota =
    code === 'over_email_send_rate_limit' ||
    normalized.includes('email rate limit') ||
    normalized.includes('over_email_send_rate_limit');
  const isRequestLimit = code === 'over_request_rate_limit' || normalized.includes('rate limit');
  if (!(isEmailQuota || isRequestLimit || Number(error?.status) === 429)) return null;
  const retryAfterSeconds = Number(matched?.[1] || 0) || (isEmailQuota ? 3600 : 60);
  return {
    code: isEmailQuota ? 'EMAIL_QUOTA_EXCEEDED' : 'EMAIL_RATE_LIMIT',
    message: isEmailQuota
      ? `发信额度已用完，请 ${Math.ceil(retryAfterSeconds / 60)} 分钟后再试。`
      : `请求过于频繁，请 ${retryAfterSeconds} 秒后再试。`,
    retryAfterSeconds,
  };
};

Deno.serve(async (request) => {
  const origin = request.headers.get('origin');

  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(origin) });
  }

  if (request.method !== 'POST') {
    return jsonResponse(
      { ok: false, code: 'METHOD_NOT_ALLOWED', message: '仅支持 POST 请求。' },
      405,
      origin,
    );
  }

  // 独立限流桶：和 auth-login 共用裸 IP 会互相吃掉额度
  const clientIp = getClientIp(request);
  const rateCheck = await checkRateLimitDb(
    `auth-signup-otp:${clientIp}`,
    RATE_LIMIT_MAX_REQUESTS,
    RATE_LIMIT_WINDOW_MS,
  );
  if (!rateCheck.ok) {
    return jsonResponse(
      {
        ok: false,
        code: 'RATE_LIMITED',
        message: `请求过于频繁，请在 ${rateCheck.retryAfter} 秒后重试。`,
        retryAfterSeconds: rateCheck.retryAfter,
      },
      429,
      origin,
    );
  }

  try {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        { ok: false, code: 'INVALID_BODY', message: '请求格式不正确。' },
        400,
        origin,
      );
    }

    const action =
      String(body?.action || 'send')
        .trim()
        .toLowerCase() === 'resend'
        ? 'resend'
        : 'send';
    const email = String(body?.email || '')
      .trim()
      .toLowerCase();
    const altchaPayload = String(body?.altchaPayload || '').trim();
    const deviceIdHash = String(body?.deviceIdHash || '')
      .trim()
      .slice(0, 128);
    const userAgent = request.headers.get('user-agent') || '';

    if (!email) {
      return jsonResponse(
        { ok: false, code: 'INVALID_INPUT', message: '请填写邮箱地址。' },
        400,
        origin,
      );
    }
    const emailValidationMessage = validateEmail(email);
    if (emailValidationMessage) {
      return jsonResponse(
        { ok: false, code: 'INVALID_EMAIL', message: emailValidationMessage },
        400,
        origin,
      );
    }

    const serviceClient = createServiceClient();
    const loginKey = await hashLoginKey(email);
    const ipHash = await hashClientIp(clientIp);

    const recordAttempt = async (
      succeeded: boolean,
      usedAltcha: boolean,
      failureCode: string | null,
    ) => {
      const prefix = action === 'resend' ? 'RESEND_' : '';
      await recordLoginAttempt(serviceClient, {
        loginKey,
        ipHash,
        deviceIdHash,
        succeeded,
        usedAltcha,
        failureCode: failureCode ? `${prefix}${failureCode}` : null,
        userAgent,
      });
    };

    // ── 闸门：只有「首次/重新发注册验证码」需要人机；重发邮件只吃 IP 限流与 GoTrue 频控，
    //    因为第 ② 屏 UI 没有可展示验证码的位置（要展示得再加一套状态机，先不做）。
    //    重发仍会记进 signup 计数，反复重发会抬高同 IP/同邮箱后续发码的风险分。 ──
    let altchaVerified = false;
    if (action === 'send') {
      const gate = await evaluateSignupGate(serviceClient, { loginKey, ipHash });

      if (gate.blocked) {
        const retryAfter = gate.retryAfterSeconds || 60;
        await recordAttempt(false, false, gate.reason || 'SIGNUP_BLOCKED');
        return jsonResponse(
          {
            ok: false,
            code: 'ACCOUNT_THROTTLED',
            message: `尝试过于频繁，请在 ${retryAfter} 秒后重试。`,
            requireCaptcha: true,
            retryAfterSeconds: retryAfter,
          },
          429,
          origin,
        );
      }

      if (gate.requireAltcha) {
        const verifyResult = await verifyAndConsumeAltchaProof(serviceClient, {
          payload: altchaPayload,
          scope: 'signup',
          loginKey,
          deviceIdHash,
        });
        if (!verifyResult.ok) {
          await recordAttempt(false, Boolean(altchaPayload), verifyResult.code || 'ALTCHA_FAILED');
          return jsonResponse(
            {
              ok: false,
              code: verifyResult.code || 'ALTCHA_REQUIRED',
              message: verifyResult.message || '请先完成人机验证。',
              requireCaptcha: true,
            },
            400,
            origin,
          );
        }
        altchaVerified = true;
      }
    }

    const anonClient = createAnonClient();

    // GoTrue 的条款字段：时间取服务端 now（不信任客户端回填的旧时间），版本与本仓常量对齐
    const { data, error } =
      action === 'resend'
        ? await anonClient.auth.resend({ type: 'signup', email })
        : await anonClient.auth.signInWithOtp({
            email,
            options: {
              // 第 ① 屏本来就是要「建号」
              shouldCreateUser: true,
              data: {
                terms_accepted_at: new Date().toISOString(),
                terms_version: TERMS_VERSION,
              },
            },
          });

    if (!error) {
      await recordAttempt(true, altchaVerified, null);
      return jsonResponse({ ok: true, data: data ?? null, requireCaptcha: false }, 200, origin);
    }

    const rateLimited = mapGoTrueRateLimit({
      message: error.message,
      code: String((error as { code?: string }).code || ''),
      status: Number((error as { status?: number }).status) || 0,
    });

    if (rateLimited) {
      await recordAttempt(false, altchaVerified, rateLimited.code);
      return jsonResponse(
        {
          ok: false,
          code: rateLimited.code,
          message: rateLimited.message,
          retryAfterSeconds: rateLimited.retryAfterSeconds,
        },
        429,
        origin,
      );
    }

    await recordAttempt(false, altchaVerified, 'OTP_SEND_FAILED');
    return jsonResponse(
      {
        ok: false,
        code: 'OTP_SEND_FAILED',
        message: '发送失败，请稍后重试。',
      },
      400,
      origin,
    );
  } catch (error) {
    console.error(
      '[auth-signup-otp] 未捕获异常:',
      error instanceof Error ? error.message : 'unknown',
    );
    return jsonResponse(
      { ok: false, code: 'SIGNUP_OTP_FAILED', message: '发送失败，请稍后重试。' },
      500,
      origin,
    );
  }
});
