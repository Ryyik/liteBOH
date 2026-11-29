import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pushH = vi.hoisted(() => ({ subResult: { data: { id: 'sub-1' }, error: null } }));

vi.mock('@/utils/supabase-client.js', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ is: () => ({ maybeSingle: async () => pushH.subResult }) }) }),
      }),
    }),
  },
}));

// push-api 在模块顶层读取 import.meta.env 组装函数地址：先固定成可达地址，
// 这样配置失败路径走 fetch（被逐用例 mock），不会真的打网络。
vi.stubEnv('VITE_SUPABASE_URL', 'https://example.test');
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon');

const source = readFileSync(
  resolve(import.meta.dirname, '../../src/components/NotificationSettings/index.vue'),
  'utf8',
);

const subscription = {
  endpoint: 'https://push.example/abc',
  toJSON: () => ({ endpoint: 'https://push.example/abc' }),
};

const stubPushEnv = () => {
  vi.stubGlobal('window', {
    isSecureContext: true,
    PushManager: class {},
    Notification: { permission: 'granted' },
    matchMedia: () => ({ matches: false }),
  });
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)',
    maxTouchPoints: 0,
    serviceWorker: {
      ready: Promise.resolve({ pushManager: { getSubscription: async () => subscription } }),
    },
  });
  vi.stubGlobal('Notification', { permission: 'granted' });
};

let getPushStatus;
beforeEach(async () => {
  stubPushEnv();
  ({ getPushStatus } = await import('../../src/utils/api/push-api.js'));
});
afterEach(() => {
  vi.unstubAllGlobals();
  pushH.subResult = { data: { id: 'sub-1' }, error: null };
});

describe('push status error contract (behavior)', () => {
  it('surfaces a config read failure as a recognizable error (not "not configured")', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ message: 'boom' }) })),
    );
    const status = await getPushStatus('user-1', { force: true });
    expect(status.supported).toBe(true);
    expect(status.error).toBeTruthy();
    expect(status.enabled).toBe(false);
  });

  it('treats a reachable-but-not-configured service as no error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ enabled: false }) })),
    );
    const status = await getPushStatus('user-1', { force: true });
    expect(status.error).toBe('');
    expect(status.configured).toBe(false);
  });

  it('propagates a subscription query failure as a recognizable error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ enabled: true, vapidPublicKey: 'BPkey' }),
      })),
    );
    pushH.subResult = { data: null, error: { code: '500', message: 'boom' } };
    const status = await getPushStatus('user-1', { force: true });
    expect(status.error).toBe('订阅状态读取失败');
    expect(status.enabled).toBe(false);
  });

  it('happy path enables without error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ enabled: true, vapidPublicKey: 'BPkey' }),
      })),
    );
    pushH.subResult = { data: { id: 'sub-1' }, error: null };
    const status = await getPushStatus('user-1', { force: true });
    expect(status.error).toBe('');
    expect(status.enabled).toBe(true);
  });
});

describe('NotificationSettings wiring (guards)', () => {
  it('push read failure shows an unknown, retryable state instead of a disabled "off" switch', () => {
    expect(source).toContain('const pushLoadFailed = ref(false)');
    expect(source).toMatch(/v-if="pushLoadFailed"[\s\S]*?@click="loadPushStatus"/);
    expect(source).toMatch(/if \(status\.error\) pushLoadFailed\.value = true/);
    // 重试期间回到「正在检查」（未知态）
    expect(source).toMatch(/const loadPushStatus = async[\s\S]*?pushLoaded\.value = false/);
  });

  it.each([
    ['mail', 'loadMailSetting'],
    ['moderationMail', 'loadModerationMailSetting'],
    ['birthdayMail', 'loadBirthdayMailSetting'],
  ])('%s read failure leaves the switch unknown and disabled', (prefix, loader) => {
    expect(source).toContain(`const ${prefix}LoadFailed = ref(false)`);
    expect(source).toContain(`${prefix}Loaded.value = false`);
    expect(source).toMatch(new RegExp(`:disabled="[^"]*${prefix}LoadFailed`));
    expect(source).toContain(`${loader}()`);
  });

  it('does not invent an enabled birthday default after a failed read', () => {
    expect(source).not.toContain(
      'birthdayMailEnabled.value = true;\n    birthdayMailLoaded.value = true;',
    );
    expect(source).toContain('当前设置读取失败，请重试');
  });
});
