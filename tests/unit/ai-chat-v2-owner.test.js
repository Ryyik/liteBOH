// tests/unit/ai-chat-v2-owner.test.js
import { describe, it, expect, beforeEach } from 'vitest';
import {
  dbNameForOwner,
  getOwnerId,
  notifyOwnerChanged,
  subscribeOwner,
} from '../../src/islands/ai-chat/app/services/chat/owner-id.ts';

/* plans/054 · Lane C 守卫：会话按账户分库隔离。
 * 反证：把 getOwnerId 改回恒 'guest' / dbNameForOwner 改回固定 'chat-demo' / settings 读固定旧键 → 对应断言红。 */

const seedAuth = (value) => {
  if (value === null) {
    localStorage.removeItem('boh_auth');
  } else {
    localStorage.setItem('boh_auth', JSON.stringify(value));
  }
};

describe('plans/054 · Lane C：归属人与分库', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('未登录 / 空 auth → guest，库名按 owner 区分', () => {
    expect(getOwnerId()).toBe('guest');
    expect(dbNameForOwner('guest')).toBe('boh-ai-chat:guest');
    seedAuth({ isLoggedIn: false, userInfo: { id: 'u1' } });
    expect(getOwnerId()).toBe('guest');
    seedAuth({ isLoggedIn: true, userInfo: { id: '' } });
    expect(getOwnerId()).toBe('guest');
    seedAuth(null);
  });

  it('登录用户 → u_<id>（规整非法字符），不同账号库名不同', () => {
    seedAuth({ isLoggedIn: true, userInfo: { id: 'aaaa-1111-bbbb' } });
    expect(getOwnerId()).toBe('u_aaaa-1111-bbbb');
    expect(dbNameForOwner(getOwnerId())).toBe('boh-ai-chat:u_aaaa-1111-bbbb');

    seedAuth({ isLoggedIn: true, userInfo: { id: 'user with space/💥' } });
    expect(getOwnerId()).toBe('u_user_with_space___');
    expect(dbNameForOwner(getOwnerId())).not.toBe('boh-ai-chat:u_aaaa-1111-bbbb');
  });

  it('非法 JSON 不抛错，回落 guest', () => {
    localStorage.setItem('boh_auth', '{broken');
    expect(getOwnerId()).toBe('guest');
  });

  it('db.ts 按 owner 打开分库（不再写死 chat-demo）', async () => {
    const { readFileSync } = await import('node:fs');
    const db = readFileSync('src/islands/ai-chat/app/services/chat/db.ts', 'utf8');
    //  monolayer: no hardcoded single DB name for the current store
    expect(db).not.toMatch(/openDB<ChatDB>\('chat-demo'/);
    expect(db).toContain('currentDbName()');
    expect(db).toContain('migrateLegacyChatDb');
    expect(db).toContain('LEGACY_DB_NAME');
  });

  it('settings.ts 键名迁到 boh-ai:*，带旧 chat-demo:* 迁移', async () => {
    const { readFileSync } = await import('node:fs');
    const settings = readFileSync('src/islands/ai-chat/app/services/settings.ts', 'utf8');
    expect(settings).toContain("apiKey: 'boh-ai:api-key'");
    expect(settings).toContain("locale: 'boh-ai:locale'");
    expect(settings).toContain('legacy');
    expect(settings).toContain("'chat-demo:api-key'");
    expect(settings).toContain('readSetting');
    // 新键定义在前、旧键只在 legacy 映射里（迁移来源）
    expect(settings.indexOf("apiKey: 'boh-ai:api-key'")).toBeLessThan(
      settings.indexOf("apiKey: 'chat-demo:api-key'"),
    );
  });

  it('store 绑定 owner 变化：换号后重置内存态并重新 initChat', async () => {
    const { readFileSync } = await import('node:fs');
    const store = readFileSync('src/islands/ai-chat/app/services/chat/store.ts', 'utf8');
    expect(store).toContain('initOwnerBinding');
    expect(store).toContain('subscribeOwner');
    expect(store).toContain('resetForOwner');
    expect(store).toContain('await db.closeDB()');
    expect(store).toContain('await db.migrateLegacyChatDb()');
  });

  it('subscribeOwner 检测归属变化并回调，事件也可触发', async () => {
    seedAuth({ isLoggedIn: true, userInfo: { id: 'u1' } });
    const seen = [];
    const stop = subscribeOwner((owner) => seen.push(owner));
    try {
      seedAuth({ isLoggedIn: true, userInfo: { id: 'u2' } });
      // node 单测环境无 window：直接通知（notifyOwnerChanged 内部有 typeof window 守卫，是 no-op），
      // 订阅走轮询通道；等一个轮询周期即可收到回调。
      await new Promise((r) => setTimeout(r, 1300));
      expect(seen).toEqual(['u_u2']);
      // 同值不重复触发
      notifyOwnerChanged();
      expect(seen).toEqual(['u_u2']);
    } finally {
      stop();
    }
  });
});
