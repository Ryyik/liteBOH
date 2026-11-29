/**
 * 登录后续动作：只暂存白名单内的低风险意图，sessionStorage 一次性消费。
 * 支付、删除、举报等危险动作故意不在白名单内，也不能靠前端事件自动执行。
 *
 * 交付语义（返修 2026-11-29）：
 *   - 意图带唯一 id；Login 只负责「导航落定后再派发」，**不在导航前消费存储**。
 *   - 广播（LOGIN_INTENT_EVENT）只发**一次**；晚挂载的消费者在数据就绪后调用
 *     `peekPendingLoginIntent()` 主动拉取，再用 `claimLoginIntent(id)` 认领。
 *     这样既不会因轮询重播导致同一动作多次执行，也不会因消费者晚挂载而丢失。
 *   - `claimLoginIntent(id)` 是唯一的一次性闸门：同一 id 只有第一个调用者拿到 true。
 */
const STORAGE_KEY = 'boh_login_intent_v1';
const DELIVERY_STATUS_KEY = 'boh_login_intent_delivery_v1';
export const LOGIN_INTENT_EVENT = 'boh:login-intent';
export const LOGIN_INTENT_CLAIMED_EVENT = 'boh:login-intent-claimed';

const claimedIntentIds = new Set();
/** 已通过导航、正等待任一消费者认领的意图（进程内内存，不进 storage）。 */
let pendingIntent = null;

const text = (value) => String(value || '').trim();
const createIntentId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `login-intent-${Date.now()}-${Math.random().toString(36).slice(2)}`;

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

const withId = (normalized, rawId) => ({ ...normalized, id: text(rawId) || createIntentId() });

export const rememberLoginIntent = (intent) => {
  const normalized = normalizeIntent(intent);
  if (!normalized || typeof window === 'undefined') return false;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(withId(normalized)));
    window.sessionStorage.removeItem(DELIVERY_STATUS_KEY);
    // 新意图覆盖旧的待认领意图，避免陈旧安全动作在之后被意外消费。
    pendingIntent = null;
    return true;
  } catch {
    return false;
  }
};

/** 只读读取（不删除），供 Login 在导航前拿到意图，导航落定后再由 deliver 正式消费。 */
export const peekLoginIntent = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const normalized = normalizeIntent(parsed);
    return normalized ? withId(normalized, parsed.id) : null;
  } catch {
    return null;
  }
};

export const consumeLoginIntent = () => {
  const intent = peekLoginIntent();
  if (intent === null) {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        /* 隐私模式下存储可能完全不可用 */
      }
    }
    return null;
  }
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  return intent;
};

export const clearLoginIntent = () => {
  pendingIntent = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 无可用存储时无需阻断关闭登录框 */
  }
};

/** 只移除存储里「同一条」意图（id 不符时保留，避免误删别的意图）。 */
const consumeStoredIntentById = (id) => {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!text(id) || text(parsed?.id) === text(id)) window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
};

/**
 * window 广播会同步送达所有已挂载实例；id 认领必须发生在任何 await 之前，
 * 后到的同帖详情/活动实例只能看到 false，不能重复执行 like/follow/signup。
 */
export const claimLoginIntent = (id) => {
  const intentId = text(id);
  if (!intentId || claimedIntentIds.has(intentId)) return false;
  claimedIntentIds.add(intentId);
  if (pendingIntent && pendingIntent.id === intentId) pendingIntent = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOGIN_INTENT_CLAIMED_EVENT, { detail: { id: intentId } }));
  }
  return true;
};

/**
 * 晚挂载的消费者（例如活动列表要等 `loadOngoingCampaigns` 拉完数据）在就绪后
 * 主动读取「尚未被认领」的待派发意图。只读、不认领；认领仍走 `claimLoginIntent`，
 * 因此多个消费者 peek 到同一条也只会有一个成功执行。
 */
export const peekPendingLoginIntent = () => pendingIntent;

const diagnoseDelivery = (status, intent, error = '') => {
  const diagnostic = {
    status,
    id: intent.id,
    type: intent.type,
    at: new Date().toISOString(),
    ...(error ? { error: String(error) } : {}),
  };
  try {
    window.sessionStorage.setItem(DELIVERY_STATUS_KEY, JSON.stringify(diagnostic));
  } catch {
    /* 存储不可用时 console 仍留下原因 */
  }
  // 正常无消费者属于预期路径，只记 debug，避免生产环境每次登录都刷 warn 噪声；
  // 真正的异常（如导航失败）才 warn。
  if (status === 'navigation-failed') {
    console.warn('[login-intent]', diagnostic);
  } else {
    console.debug('[login-intent]', diagnostic);
  }
  return { status, id: intent.id };
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Login 的派发收口：**先完成导航**（含目标组件挂载），再消费存储、暴露为待认领、
 * 广播**一次**，然后等待任一消费者认领。消费者晚挂载时可在就绪后 pull；
 * 超时仍无人认领则留下可诊断状态并**保留**待认领意图，让更晚到的消费者仍能补跑，不静默丢失。
 */
export const deliverLoginIntent = async (
  value,
  { navigate = async () => {}, timeoutMs = 3000, retryMs = 50 } = {},
) => {
  const normalized = normalizeIntent(value);
  const id = text(value?.id);
  if (!normalized || !id || typeof window === 'undefined') {
    return { status: 'invalid', id };
  }
  const intent = { ...normalized, id };
  let claimed = false;
  const handleClaimed = (event) => {
    if (event?.detail?.id === id) claimed = true;
  };
  window.addEventListener(LOGIN_INTENT_CLAIMED_EVENT, handleClaimed);

  try {
    try {
      await navigate();
    } catch (error) {
      // 导航失败：保留存储，便于用户重试；不派发，避免在旧页面上误执行。
      return diagnoseDelivery('navigation-failed', intent, error);
    }

    // 导航已落定 —— 现在才正式消费这条意图（导航失败则不会走到这里）。
    consumeStoredIntentById(id);
    pendingIntent = intent;
    // 只广播一次：已挂载的消费者同步认领；晚挂载者在其后 pull。
    window.dispatchEvent(new CustomEvent(LOGIN_INTENT_EVENT, { detail: intent }));

    const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
    while (!claimed && Date.now() < deadline) {
      const remaining = deadline - Date.now();
      await delay(Math.min(Math.max(1, Number(retryMs) || 50), remaining));
    }

    if (claimed) return { status: 'delivered', id };
    // 超时无人认领：保留 pendingIntent（不清空），让晚于窗口挂载/拉到数据的消费者
    // 仍能在就绪后 peekPendingLoginIntent() + claimLoginIntent() 补跑一次，且仍是
    // 一次性（claim 闸门兜底）。它会在下一次 remember/claim/clear 时被清掉，不会残留。
    return diagnoseDelivery('no-consumer', intent);
  } finally {
    window.removeEventListener(LOGIN_INTENT_CLAIMED_EVENT, handleClaimed);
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
