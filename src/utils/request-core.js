import { logger } from './logger.js';
import { CACHE_TTL_LEVELS } from './cache-strategy.js';

const requestInFlight = new Map();
const requestCache = new Map();
const MAX_CACHE_ENTRIES = 200;

// 缓存命中率统计
const cacheStats = {
  hits: 0,
  misses: 0,
};

// 请求超时分级配置
export const TIMEOUT_LEVELS = {
  CRITICAL: 5000, // 关键API: 5秒
  NORMAL: 8000, // 普通API: 8秒
};

// 请求优先级配置
const PRIORITY_LEVELS = {
  HIGH: 1,
  NORMAL: 5,
  LOW: 10,
};

// 请求队列管理器
class RequestQueue {
  constructor(maxConcurrent = 6) {
    this.queue = [];
    this.activeCount = 0;
    this.maxConcurrent = maxConcurrent;
    this.stats = {
      totalRequests: 0,
      queuedRequests: 0,
      completedRequests: 0,
      cancelledRequests: 0,
    };
  }

  enqueue(task, priority = PRIORITY_LEVELS.NORMAL, signal = null) {
    return new Promise((resolve, reject) => {
      const queueItem = {
        task,
        priority,
        signal,
        resolve,
        reject,
        id: Date.now() + Math.random(),
      };

      // 检查是否已被取消
      if (signal && signal.aborted) {
        this.stats.cancelledRequests++;
        reject(new Error('请求已被取消'));
        return;
      }

      this.stats.totalRequests++;
      this.stats.queuedRequests++;

      // 按优先级插入队列（数字越小优先级越高）
      let inserted = false;
      for (let i = 0; i < this.queue.length; i++) {
        if (priority < this.queue[i].priority) {
          this.queue.splice(i, 0, queueItem);
          inserted = true;
          break;
        }
      }
      if (!inserted) {
        this.queue.push(queueItem);
      }

      // 监听取消事件
      if (signal) {
        signal.addEventListener('abort', () => {
          const idx = this.queue.findIndex((item) => item.id === queueItem.id);
          if (idx !== -1) {
            this.queue.splice(idx, 1);
            this.stats.cancelledRequests++;
            this.stats.queuedRequests--;
            reject(new Error('请求已被取消'));
          }
        });
      }

      this.process();
    });
  }

  async process() {
    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const item = this.queue.shift();
      if (!item) continue;

      // 检查是否已被取消
      if (item.signal && item.signal.aborted) {
        this.stats.cancelledRequests++;
        this.stats.queuedRequests--;
        item.reject(new Error('请求已被取消'));
        continue;
      }

      this.activeCount++;
      this.stats.queuedRequests--;

      try {
        const result = await item.task();
        item.resolve(result);
      } catch (error) {
        item.reject(error);
      } finally {
        this.activeCount--;
        this.stats.completedRequests++;
        this.process();
      }
    }
  }

  getStats() {
    return {
      ...this.stats,
      queueLength: this.queue.length,
      activeCount: this.activeCount,
      maxConcurrent: this.maxConcurrent,
    };
  }

  clear() {
    this.queue.forEach((item) => {
      item.reject(new Error('队列已清空'));
    });
    this.queue = [];
    this.stats.queuedRequests = 0;
  }
}

const requestQueue = new RequestQueue();

function buildRequestKey(scope, params = {}) {
  const safeParams = Object.keys(params)
    .sort()
    .reduce((acc, key) => {
      acc[key] = params[key];
      return acc;
    }, {});
  try {
    return `${scope}:${JSON.stringify(safeParams)}`;
  } catch {
    return `${scope}:${Date.now()}`;
  }
}

// ============================================
// 取消（AbortController）语义
// 「被主动取消」不是失败：它必须与真实错误区分开，否则上游会把
// `AbortError: The operation was aborted` 当成加载失败渲染成红色错误态。
// 统一出口只有一个码：ABORT_ERROR_CODE。
// ============================================
export const ABORT_ERROR_CODE = 'ABORTED';

export function createAbortError(message = '请求已被取消') {
  const error = new Error(message);
  error.name = 'AbortError';
  error.code = ABORT_ERROR_CODE;
  error.aborted = true;
  return error;
}

// 取消的三种真实形态都要认得：
//   1. DOMException（原生 fetch 被 abort）—— name: 'AbortError'
//   2. postgrest-js 转义后的普通对象 —— { message: 'AbortError: signal is aborted without
//      reason' | 'The operation was aborted', code: '', hint: 'Request was aborted
//      (timeout or manual cancellation)' }，**没有 name 字段**，只认 message/hint；
//   3. 本模块内部文案 —— '请求已被取消'（withTimeout / 重试退避 / 队列取消）。
export function isAbortError(error) {
  if (!error) return false;
  if (typeof error === 'string') {
    return /请求已被取消|AbortError|aborted/i.test(error);
  }
  if (error.aborted) return true;
  if (error.name === 'AbortError') return true;
  if (error.code === ABORT_ERROR_CODE) return true;
  if (error.code === 20) return true; // DOMException.ABORT_ERR
  if (typeof error.hint === 'string' && /Request was aborted/i.test(error.hint)) return true;
  const message = String(error.message || '');
  return (
    /请求已被取消/.test(message) ||
    /^AbortError\b/.test(message) ||
    /operation was aborted/i.test(message) ||
    /signal is aborted/i.test(message) ||
    /aborted without reason/i.test(message)
  );
}

// 取消结果的统一形状：ok:false 但 aborted:true，调用方据此静默跳过
export function abortedResult(data = null) {
  return {
    ok: false,
    data,
    error: {
      message: '请求已取消',
      code: ABORT_ERROR_CODE,
      name: 'AbortError',
      aborted: true,
      details: null,
      hint: null,
    },
    aborted: true,
  };
}

export function normalizeDbError(error, fallbackMessage = '请求失败') {
  if (!error) return null;
  // 取消先于字符串分支判定：字符串形态的取消同样要保留 code
  if (isAbortError(error)) {
    return {
      message: '请求已取消',
      code: ABORT_ERROR_CODE,
      name: 'AbortError',
      aborted: true,
      details: null,
      hint: null,
    };
  }
  if (typeof error === 'string') {
    return { message: error, code: 'APP_ERROR', details: null, hint: null };
  }
  const rawMessage = String(error.message || fallbackMessage);
  const errorCode = String(error.code || '').toUpperCase();

  /* ── 会话过期先于 RLS 判定（2026-10-17 全面审查 P2-8）─────────────────────
     症状：受保护页面在未登录 / 会话过期时提示「您的账号已被封禁或禁言」。
     根因：会话失效时 PostgREST 也回 **42501**（匿名角色没有策略），旧代码把
     「42501 / row-level security」一律当成封禁 —— 真实用户被严重误导。
     判据：JWT 失效有自己的一组信号（PGRST301/PGRST302、401、jwt expired…），
     这些必须先判；**剩下的** 42501 才是普通权限拒绝，只有明确业务码才解释为处罚。
     ⚠️ 顺序不能反：先判 RLS 的话，会话过期永远进不到这一支。 */
  const isAuthExpired =
    errorCode === 'PGRST301' ||
    errorCode === 'PGRST302' ||
    Number(error.status) === 401 ||
    /jwt expired/i.test(rawMessage) ||
    /invalid jwt/i.test(rawMessage) ||
    /jwt is expired/i.test(rawMessage) ||
    /missing sub claim/i.test(rawMessage) ||
    /auth session missing/i.test(rawMessage);
  if (isAuthExpired) {
    return {
      message: '登录已过期，请重新登录。',
      code: 'AUTH_EXPIRED',
      details: null,
      hint: error.hint || null,
    };
  }

  // 42501 只说明 RLS 拒绝，不能据此推断封禁/禁言；处罚必须有明确业务码。
  const isRlsViolation =
    errorCode === '42501' ||
    /row-level security policy/i.test(rawMessage) ||
    /new row violates row-level security/i.test(rawMessage);
  const moderationCode = ['USER_BANNED', 'USER_MUTED'].includes(errorCode)
    ? errorCode
    : rawMessage.includes('USER_BANNED')
      ? 'USER_BANNED'
      : rawMessage.includes('USER_MUTED')
        ? 'USER_MUTED'
        : null;
  if (isRlsViolation || moderationCode) {
    return {
      message: moderationCode
        ? '您的账号已被封禁或禁言，无法执行此操作。'
        : '当前账号无权执行此操作',
      code: moderationCode || 'FORBIDDEN',
      details: null,
      hint: null,
    };
  }
  if (rawMessage.startsWith('FORUM_RATE_LIMIT:')) {
    const [, ruleCode, ...messageParts] = rawMessage.split(':');
    return {
      message: messageParts.join(':') || '发布太频繁了，请稍后再试',
      code: 'FORUM_RATE_LIMIT',
      details: ruleCode || null,
      hint: error.hint || null,
    };
  }
  if (rawMessage.startsWith('FORUM_IMAGE:')) {
    const [, ruleCode, ...messageParts] = rawMessage.split(':');
    return {
      message: messageParts.join(':') || '图片发布失败，请稍后再试',
      code: 'FORUM_IMAGE',
      details: ruleCode || null,
      hint: error.hint || null,
    };
  }
  if (rawMessage.startsWith('FORUM_LIKE:')) {
    const [, ruleCode, ...messageParts] = rawMessage.split(':');
    return {
      message: messageParts.join(':') || '点赞操作失败，请稍后再试',
      code: 'FORUM_LIKE',
      details: ruleCode || null,
      hint: error.hint || null,
    };
  }
  /* 上传限流：`assert_cloudinary_upload_allowed` 抛的是
     `CLOUDINARY_UPLOAD_RATE_LIMIT:<规则码>:<给人看的中文>`。
     不剥前缀的话，用户端会看到一整串冒号分隔的英文规则码 ——
     这正是「上传失败但不显示原因」的主要来源之一。 */
  if (rawMessage.startsWith('CLOUDINARY_UPLOAD_RATE_LIMIT:')) {
    const [, ruleCode, ...messageParts] = rawMessage.split(':');
    return {
      message: messageParts.join(':') || '图片上传过于频繁，请稍后再试',
      code: 'CLOUDINARY_UPLOAD_RATE_LIMIT',
      details: ruleCode || null,
      hint: error.hint || null,
    };
  }
  return {
    message: rawMessage,
    code: error.code || 'UNKNOWN',
    details: error.details || null,
    hint: error.hint || null,
  };
}

/**
 * 内部用：把错误归一成统一结果形状。
 * 刻意**不导出** —— 全仓无外部消费者，导出它只会让「自己拼结果对象」多一个入口，
 * 绕过 executeRead/executeWrite 的超时、重试与缓存。需要读数据请用 executeRead。
 */
function failResult(error, data = null, extras = {}) {
  return { ok: false, data, error: normalizeDbError(error), ...extras };
}

function setCache(key, payload, ttlMs, tags = []) {
  if (!ttlMs || ttlMs <= 0) return;

  // LRU 淘汰：超过上限时移除最旧的条目
  while (requestCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = requestCache.keys().next().value;
    requestCache.delete(oldestKey);
  }

  requestCache.set(key, {
    expireAt: Date.now() + ttlMs,
    payload,
    tags: new Set(tags),
  });
}

function getCache(key) {
  const cached = requestCache.get(key);
  if (!cached) {
    cacheStats.misses++;
    return null;
  }
  if (cached.expireAt <= Date.now()) {
    requestCache.delete(key);
    cacheStats.misses++;
    return null;
  }
  cacheStats.hits++;
  return cached.payload;
}

function withTimeout(promise, timeoutMs, signal = null) {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`请求超时(${timeoutMs}ms)`)), timeoutMs);

    // 监听取消信号
    let abortHandler = null;
    if (signal) {
      abortHandler = () => {
        clearTimeout(timer);
        reject(createAbortError());
      };
      signal.addEventListener('abort', abortHandler);
    }

    Promise.resolve(promise)
      .then((value) => {
        clearTimeout(timer);
        if (signal && abortHandler) {
          signal.removeEventListener('abort', abortHandler);
        }
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        if (signal && abortHandler) {
          signal.removeEventListener('abort', abortHandler);
        }
        reject(error);
      });
  });
}

async function runWithRetry(task, options = {}) {
  const {
    retry = 0,
    baseDelayMs = 300,
    maxDelayMs = 10000,
    jitter = true,
    signal = null,
  } = options;

  let attempt = 0;
  while (true) {
    // 检查是否被取消
    if (signal && signal.aborted) {
      throw createAbortError();
    }

    try {
      return await task();
    } catch (error) {
      // 主动取消必须立即冒泡，绝不进入重试：
      // 重试会拿同一个已 abort 的 signal 再发一次请求，底层 fetch 直接抛
      // `AbortError: The operation was aborted`，把「用户切页/重新加载」
      // 伪装成加载失败（论坛红色错误文案的根因）。
      if (isAbortError(error) || (signal && signal.aborted)) {
        throw createAbortError();
      }
      if (attempt >= retry) {
        throw error;
      }
      attempt += 1;

      // 指数退避计算：delay = baseDelay * 2^attempt
      let delayMs = baseDelayMs * Math.pow(2, attempt - 1);

      // 添加随机抖动避免惊群效应
      if (jitter) {
        delayMs = delayMs * (0.5 + Math.random() * 0.5);
      }

      // 不超过最大延迟
      delayMs = Math.min(delayMs, maxDelayMs);

      logger.debug('request-core', `重试第${attempt}次，等待${Math.round(delayMs)}ms`);

      // 退避等待前再确认一次：signal 在本次失败与等待之间被 abort 时，
      // 已 abort 的 signal 不会再触发下面的 once 监听，会白等满整个退避时长。
      if (signal && signal.aborted) {
        throw createAbortError();
      }

      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, delayMs);

        // 支持取消等待
        if (signal) {
          const abortHandler = () => {
            clearTimeout(timer);
            reject(createAbortError());
          };
          signal.addEventListener('abort', abortHandler, { once: true });
        }
      });
    }
  }
}

export function clearRequestCache() {
  requestCache.clear();
  cacheStats.hits = 0;
  cacheStats.misses = 0;
}

export function invalidateByTags(tags = []) {
  if (!tags.length) return;
  const patterns = tags.filter(Boolean);
  if (!patterns.length) return;

  for (const [key, entry] of requestCache.entries()) {
    const entryTags = Array.from(entry.tags || []);
    const matched = patterns.some((pattern) =>
      entryTags.some((tag) => tag === pattern || tag.startsWith(`${pattern}:`)),
    );
    if (matched) {
      requestCache.delete(key);
    }
  }
}

// 按 key 复用 AbortController：同一 key 再次发起请求时先 abort 上一次。
// store 传 Map 或普通对象都可以（两个调用方各用了一种形态）。
// 2026-10-04 收敛：此前 Messages/index.vue 与 UserSpace/UserSpaceMain.vue 各写了一份同构实现；
// 其中 Messages 那份定义了却从未被调用（该页的请求取消实际没有接线，已单独记录）。
export function createKeyedAbortController(store, key) {
  const previous = store instanceof Map ? store.get(key) : store[key];
  if (previous) previous.abort();
  const controller = new AbortController();
  if (store instanceof Map) store.set(key, controller);
  else store[key] = controller;
  return controller;
}

// 获取请求队列统计信息
export function getRequestQueueStats() {
  return requestQueue.getStats();
}

// 获取缓存统计信息
export function getCacheStats() {
  const total = cacheStats.hits + cacheStats.misses;
  const hitRate = total > 0 ? ((cacheStats.hits / total) * 100).toFixed(2) : '0.00';
  return {
    ...cacheStats,
    total,
    hitRate: `${hitRate}%`,
    cacheSize: requestCache.size,
    maxCacheSize: MAX_CACHE_ENTRIES,
  };
}

export async function executeRead(scope, params, fetcher, options = {}) {
  const {
    ttlMs = 0,
    tags = [],
    timeoutMs = TIMEOUT_LEVELS.NORMAL,
    timeoutLevel = null, // 可选：'CRITICAL' 或 'NORMAL'
    retry = 1,
    retryDelayMs = 300,
    baseDelayMs = 300, // 指数退避基础延迟
    maxDelayMs = 10000, // 指数退避最大延迟
    priority = PRIORITY_LEVELS.NORMAL,
    signal = null, // AbortController signal
  } = options;

  // 使用超时级别覆盖具体超时值
  const effectiveTimeoutMs =
    timeoutLevel && TIMEOUT_LEVELS[timeoutLevel] ? TIMEOUT_LEVELS[timeoutLevel] : timeoutMs;

  if (ttlMs > 0) {
    const validTTLs = Object.values(CACHE_TTL_LEVELS);
    const isValid = validTTLs.some((valid) => valid === ttlMs);
    if (!isValid) {
      logger.warn('request-core', `TTL ${ttlMs}ms 不符合统一缓存策略 (scope: ${scope})`);
    }
  }

  const key = buildRequestKey(scope, params);
  const cached = getCache(key);
  if (cached) return cached;

  if (requestInFlight.has(key)) {
    return requestInFlight.get(key);
  }

  const task = (async () => {
    try {
      const raw = await requestQueue.enqueue(
        () =>
          runWithRetry(() => withTimeout(fetcher(signal), effectiveTimeoutMs, signal), {
            retry,
            baseDelayMs: retryDelayMs || baseDelayMs,
            maxDelayMs,
            signal,
          }),
        priority,
        signal,
      );

      const extras =
        raw && typeof raw === 'object'
          ? Object.fromEntries(
              Object.entries(raw).filter(([key]) => key !== 'data' && key !== 'error'),
            )
          : {};

      const response = {
        ok: !raw?.error,
        data: raw?.data ?? null,
        error: normalizeDbError(raw?.error),
        ...extras,
      };

      // postgrest 把 abort 转义成普通 error 对象返回（不抛异常），
      // 这里统一补上 aborted 标记，调用方一次判断即可静默跳过
      if (response.error?.aborted) {
        response.ok = false;
        response.aborted = true;
        logger.debug('request-core', `请求已取消: ${scope}`);
        return response;
      }

      if (!response.error) {
        setCache(key, response, ttlMs, tags);
      }
      return response;
    } catch (error) {
      // 区分取消错误和其他错误：取消一律走 aborted 结果（ok:false + code ABORTED）
      // 且不写 warn —— 否则「切页 / 重新加载 / 换筛选」触发的 abort 会在 console
      // 留下 `AbortError: The operation was aborted`，被当成真的加载失败。
      if (isAbortError(error)) {
        logger.debug('request-core', `请求已取消: ${scope}`);
        return abortedResult();
      }
      logger.warn('request-core', `Read request failed: ${scope}`, error);
      return failResult(error);
    } finally {
      requestInFlight.delete(key);
    }
  })();

  requestInFlight.set(key, task);
  return task;
}

export const __cacheDebug = {
  size: () => requestCache.size,
  stats: getCacheStats,
  queueStats: getRequestQueueStats,
};
