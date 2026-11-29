/**
 * 登录后续动作：只暂存白名单内的低风险意图，sessionStorage 一次性消费。
 * 支付、删除、举报等危险动作故意不在白名单内，也不能靠前端事件自动执行。
 */
const STORAGE_KEY = 'boh_login_intent_v1';
export const LOGIN_INTENT_EVENT = 'boh:login-intent';

const text = (value) => String(value || '').trim();

const normalizeIntent = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const type = text(value.type);
  if (type === 'like' && text(value.postId)) return { type, postId: text(value.postId) };
  if (type === 'follow' && text(value.postId) && text(value.authorId)) {
    return { type, postId: text(value.postId), authorId: text(value.authorId) };
  }
  if (type === 'reply' && text(value.postId)) return { type, postId: text(value.postId) };
  if (type === 'campaign' && text(value.campaignId)) {
    return { type, campaignId: text(value.campaignId) };
  }
  return null;
};

export const rememberLoginIntent = (intent) => {
  const normalized = normalizeIntent(intent);
  if (!normalized || typeof window === 'undefined') return false;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
};

export const consumeLoginIntent = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(STORAGE_KEY);
    return normalizeIntent(JSON.parse(raw));
  } catch {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* 隐私模式下存储可能完全不可用 */
    }
    return null;
  }
};

export const clearLoginIntent = () => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 无可用存储时无需阻断关闭登录框 */
  }
};

/** toggleLike 可能直接返回 normalizeDbError 对象，也可能被调用方包一层。 */
export const isAuthExpiredLikeError = (error) => {
  if (!error) return false;
  if (typeof error === 'string') {
    return /AUTH_EXPIRED|登录已过期|jwt expired|invalid jwt/i.test(error);
  }
  if (error.code === 'AUTH_EXPIRED' || Number(error.status) === 401) return true;
  if (/AUTH_EXPIRED|登录已过期|jwt expired|invalid jwt/i.test(String(error.message || ''))) {
    return true;
  }
  return Boolean(error.error) && isAuthExpiredLikeError(error.error);
};
