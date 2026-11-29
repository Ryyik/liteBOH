/**
 * 履约动作错误的「脱敏分类」——纯函数，供 FulfillmentWorkbench 与单测共用。
 *
 * 为什么单独成模块：分类逻辑（401 / 403 / 5xx / 离线）如果埋在 .vue 的 <script setup> 里，
 * 就没法在 node 环境断言；而这条分类恰恰是「失败不能吞、也不能一律说成离线」的核心契约。
 *
 * 三条纪律：
 *   ① **绝不透出原始 message**：Supabase/网关的错误文案可能带内网细节（表名、策略名、
 *      函数名），只按 status / code 给固定的人话。
 *   ② **缺少 status 不得默认 OFFLINE**（2026-11-29 修）：旧实现把 `Number(undefined||…||0)=0`
 *      当成「离线」，导致所有没有 HTTP 状态的业务失败（例如 RPC 返回 ok:false）都被说成
 *      「网络连接失败」——用户按提示去查网络，实际是权限或业务拒绝。离线只能由
 *      真正的网络异常（TypeError）或显式 OFFLINE 码判定。
 *   ③ RLS 的 42501 归 FORBIDDEN（它是「没权限」不是「服务器坏了」）。
 */

/** @returns {{category: 'AUTH_EXPIRED'|'FORBIDDEN'|'OFFLINE'|'SERVER_ERROR'|'REQUEST_ERROR', message: string, code: string}} */
export const classifyFulfillmentError = (error) => {
  const statusValue = error?.status ?? error?.statusCode ?? null;
  const numericStatus =
    statusValue === null || statusValue === '' || Number.isNaN(Number(statusValue))
      ? null
      : Number(statusValue);
  const rawCode = String(error?.code ?? error?.error?.code ?? '').trim();
  // 展示用 code：优先保留看得懂的英文码；数字码（42501 等）原样保留，但不当成未知。
  const code = rawCode || 'UNKNOWN';

  if (
    numericStatus === 401 ||
    rawCode === 'AUTH_EXPIRED' ||
    rawCode === 'PGRST301' ||
    rawCode === 'PGRST302'
  ) {
    return { category: 'AUTH_EXPIRED', message: '登录已过期，请重新登录', code };
  }
  if (numericStatus === 403 || rawCode === 'FORBIDDEN' || rawCode === '42501') {
    return { category: 'FORBIDDEN', message: '当前账号无权执行此操作', code };
  }
  if (error?.name === 'TypeError' || rawCode === 'OFFLINE') {
    return { category: 'OFFLINE', message: '网络连接失败，请检查网络后重试', code };
  }
  if (numericStatus !== null && numericStatus >= 500) {
    return { category: 'SERVER_ERROR', message: '服务暂时不可用，请稍后重试', code };
  }
  // 有明确状态但既非鉴权也非 5xx（如 400/409）或完全没有状态：业务错误，默认文案
  return { category: 'REQUEST_ERROR', message: '', code };
};

/** 给操作者看的一行诊断：`类别 [code]：人话`。原始 message 永不出现。 */
export const fulfillmentErrorText = (error, fallback = '操作失败，请稍后再试') => {
  const { category, message, code } = classifyFulfillmentError(error);
  return `${category} [${code}]：${message || fallback}`;
};
