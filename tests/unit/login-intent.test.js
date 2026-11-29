import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as loginIntent from '@/utils/login-intent.js';
import {
  claimLoginIntent,
  clearLoginIntent,
  consumeLoginIntent,
  deliverLoginIntent,
  isAuthExpiredLikeError,
  peekLoginIntent,
  peekPendingLoginIntent,
  rememberLoginIntent,
} from '@/utils/login-intent.js';

const STORAGE_KEY = 'boh_login_intent_v1';

const createStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
};

beforeEach(() => {
  globalThis.window = Object.assign(new EventTarget(), { sessionStorage: createStorage() });
  // 模块级 pendingIntent 会跨用例残留，用 clearLoginIntent 归零，保证用例隔离。
  clearLoginIntent();
});

afterEach(() => {
  delete globalThis.window;
});

describe('login intent', () => {
  it('只消费一次白名单内的安全动作，并带唯一 id', () => {
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    const first = consumeLoginIntent();
    expect(first).toMatchObject({ type: 'like', postId: 'post-1' });
    expect(first.id).toEqual(expect.any(String));
    expect(first.id).not.toBe('');
    expect(consumeLoginIntent()).toBeNull();

    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    expect(consumeLoginIntent().id).not.toBe(first.id);
  });

  it.each([
    { type: 'follow', postId: 'post-1', authorId: 'author-1' },
    { type: 'reply', postId: 'post-1' },
    { type: 'campaign', campaignId: 'campaign-1' },
  ])('接受安全意图 $type', ({ id: _id, ...intent }) => {
    rememberLoginIntent(intent);
    expect(consumeLoginIntent()).toMatchObject(intent);
  });

  it('同一广播只允许一个实例认领，不同意图互不影响', () => {
    expect(loginIntent.claimLoginIntent('intent-1')).toBe(true);
    expect(loginIntent.claimLoginIntent('intent-1')).toBe(false);
    expect(loginIntent.claimLoginIntent('intent-2')).toBe(true);
    expect(loginIntent.claimLoginIntent('')).toBe(false);
  });

  it('导航落定后才消费存储：导航期间存储仍在，交付后清空', async () => {
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    const intent = peekLoginIntent();
    let duringNav = null;
    window.addEventListener(loginIntent.LOGIN_INTENT_EVENT, (event) => {
      if (event.detail.id === intent.id) claimLoginIntent(event.detail.id);
    });

    const result = await deliverLoginIntent(intent, {
      navigate: async () => {
        // 导航这一刻意图必须还在（未被提前消费）
        duringNav = window.sessionStorage.getItem(STORAGE_KEY);
      },
      timeoutMs: 200,
    });

    expect(duringNav).not.toBeNull();
    expect(result).toMatchObject({ status: 'delivered', id: intent.id });
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('广播只派发一次，不按重试轮询重复触发', async () => {
    let dispatches = 0;
    window.addEventListener(loginIntent.LOGIN_INTENT_EVENT, () => {
      dispatches += 1;
    });

    const result = await deliverLoginIntent(
      { id: 'once-intent', type: 'like', postId: 'post-1' },
      { navigate: async () => {}, timeoutMs: 160, retryMs: 20 },
    );

    expect(dispatches).toBe(1);
    expect(result.status).toBe('no-consumer');
  });

  it('晚挂载消费者在就绪后拉取待认领意图，且只消费一次', async () => {
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    const intent = peekLoginIntent();
    let actions = 0;

    const delivery = deliverLoginIntent(intent, {
      navigate: async () => {},
      timeoutMs: 500,
      retryMs: 20,
    });
    // 广播已发但此刻没有消费者挂载
    await vi.waitFor(() => {
      expect(peekPendingLoginIntent()).not.toBeNull();
    });
    const pending = peekPendingLoginIntent();
    expect(pending?.id).toBe(intent.id);
    if (pending && claimLoginIntent(pending.id)) actions += 1;

    // 认领后待派发队列清空，后到消费者拿不到
    expect(peekPendingLoginIntent()).toBeNull();
    const result = await delivery;
    expect(result.status).toBe('delivered');
    expect(actions).toBe(1);
    expect(consumeLoginIntent()).toBeNull();
  });

  it('超时窗口过后晚到的消费者仍能拉取并认领一次，安全动作不静默丢失', async () => {
    // 消费者数据晚于 deliver 的 timeoutMs 才就绪：deliver 会先返回 no-consumer，
    // 但 pendingIntent 必须保留，好让晚到消费者 peek + claim 补跑一次（仍一次性）。
    const result = await deliverLoginIntent(
      { id: 'late-intent', type: 'like', postId: 'post-1' },
      { navigate: async () => {}, timeoutMs: 20, retryMs: 5 },
    );
    expect(result.status).toBe('no-consumer');

    const pending = peekPendingLoginIntent();
    expect(pending?.id).toBe('late-intent');
    expect(claimLoginIntent(pending.id)).toBe(true);
    // 一次性：同一 id 再认领必失败，且待认领队列已清空
    expect(claimLoginIntent(pending.id)).toBe(false);
    expect(peekPendingLoginIntent()).toBeNull();
  });

  it('无消费者时清理并留下可诊断状态，不静默丢失', async () => {
    rememberLoginIntent({ type: 'campaign', campaignId: 'campaign-1' });
    const intent = consumeLoginIntent();
    await expect(
      loginIntent.deliverLoginIntent(intent, { navigate: async () => {}, timeoutMs: 20 }),
    ).resolves.toMatchObject({ status: 'no-consumer', id: intent.id });
    expect(consumeLoginIntent()).toBeNull();
    expect(JSON.parse(window.sessionStorage.getItem('boh_login_intent_delivery_v1'))).toMatchObject(
      {
        status: 'no-consumer',
        id: intent.id,
        type: 'campaign',
      },
    );
  });

  it('导航失败时保留意图，不在旧页面误派发', async () => {
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    const intent = peekLoginIntent();
    let dispatched = 0;
    window.addEventListener(loginIntent.LOGIN_INTENT_EVENT, () => {
      dispatched += 1;
    });

    const result = await deliverLoginIntent(intent, {
      navigate: async () => {
        throw new Error('route boom');
      },
      timeoutMs: 50,
    });

    expect(result.status).toBe('navigation-failed');
    expect(dispatched).toBe(0);
    expect(peekLoginIntent()).toMatchObject({ type: 'like', postId: 'post-1' });
  });

  it.each([
    { type: 'payment', amount: 100 },
    { type: 'delete', postId: 'post-1' },
    { type: 'report', postId: 'post-1' },
    { type: 'unknown' },
    { type: 'like' },
    { type: 'campaign' },
    null,
  ])('拒绝危险或不完整意图 %j', (intent) => {
    rememberLoginIntent(intent);
    expect(consumeLoginIntent()).toBeNull();
  });

  it('损坏存储按无意图处理，关闭登录框可清除', () => {
    window.sessionStorage.setItem('boh_login_intent_v1', '{broken');
    expect(consumeLoginIntent()).toBeNull();
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    clearLoginIntent();
    expect(consumeLoginIntent()).toBeNull();
  });

  it('识别 AUTH_EXPIRED 对象、消息与嵌套 error', () => {
    expect(isAuthExpiredLikeError({ code: 'AUTH_EXPIRED' })).toBe(true);
    expect(isAuthExpiredLikeError({ message: '登录已过期，请重新登录。' })).toBe(true);
    expect(isAuthExpiredLikeError({ error: { code: 'AUTH_EXPIRED' } })).toBe(true);
    expect(isAuthExpiredLikeError({ message: 'network failed' })).toBe(false);
  });
});

describe('集成：游客动作 → 登录 → 回跳 → 继续动作（一次性消费）', () => {
  const listenPostConsumer = (counter) => {
    const handler = (event) => {
      const detail = event?.detail;
      if (!detail?.id || detail.type !== 'like' || detail.postId !== 'post-1') return;
      if (claimLoginIntent(detail.id)) counter.count += 1;
    };
    window.addEventListener(loginIntent.LOGIN_INTENT_EVENT, handler);
    return handler;
  };

  it('游客点赞登录回跳后只恢复一次，两个同帖监听器不重复执行', async () => {
    // 1) 游客点赞：记住意图（真实路径 requestLogin → rememberLoginIntent）
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    // 2) 登录成功：finishLoginSuccess 先 peek（不消费），再交给 deliver
    const intent = peekLoginIntent();
    const counter = { count: 0 };
    listenPostConsumer(counter);
    listenPostConsumer(counter); // 同帖第二个实例

    const result = await deliverLoginIntent(intent, {
      navigate: async () => {
        /* router.replace(target) + nextTick */
      },
      timeoutMs: 200,
    });

    expect(result.status).toBe('delivered');
    expect(counter.count).toBe(1);
    expect(consumeLoginIntent()).toBeNull();

    // 浏览器重建后重复广播同一 detail，仍不会二次执行
    window.dispatchEvent(new CustomEvent(loginIntent.LOGIN_INTENT_EVENT, { detail: intent }));
    expect(counter.count).toBe(1);
  });

  it('活动报名意图在多个消费者下只执行一次', async () => {
    rememberLoginIntent({ type: 'campaign', campaignId: 'campaign-1' });
    const intent = peekLoginIntent();
    const counter = { count: 0 };
    // 两个**不同闭包**：同一函数引用二次注册会被 DOM 规范去重（空操作），
    // 只有不同闭包才能证明是 claim 闸门挡住了第二次执行。
    const makeHandler = () => (event) => {
      const detail = event?.detail;
      if (!detail?.id || detail.type !== 'campaign') return;
      if (claimLoginIntent(detail.id)) counter.count += 1;
    };
    window.addEventListener(loginIntent.LOGIN_INTENT_EVENT, makeHandler());
    window.addEventListener(loginIntent.LOGIN_INTENT_EVENT, makeHandler());

    const result = await deliverLoginIntent(intent, {
      navigate: async () => {},
      timeoutMs: 200,
    });

    expect(result.status).toBe('delivered');
    expect(counter.count).toBe(1);
  });
});
