import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearLoginIntent,
  consumeLoginIntent,
  isAuthExpiredLikeError,
  rememberLoginIntent,
} from '@/utils/login-intent.js';

const createStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
};

beforeEach(() => {
  globalThis.window = { sessionStorage: createStorage() };
});

afterEach(() => {
  delete globalThis.window;
});

describe('login intent', () => {
  it('只消费一次白名单内的安全动作', () => {
    rememberLoginIntent({ type: 'like', postId: 'post-1' });
    expect(consumeLoginIntent()).toEqual({ type: 'like', postId: 'post-1' });
    expect(consumeLoginIntent()).toBeNull();
  });

  it.each([
    { type: 'follow', postId: 'post-1', authorId: 'author-1' },
    { type: 'reply', postId: 'post-1' },
    { type: 'campaign', campaignId: 'campaign-1' },
  ])('接受安全意图 $type', (intent) => {
    rememberLoginIntent(intent);
    expect(consumeLoginIntent()).toEqual(intent);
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
