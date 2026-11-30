import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flattenSource, scriptSection, stripComments } from '../helpers/source.js';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  mine: vi.fn(),
  signup: vi.fn(),
}));
const lifecycle = vi.hoisted(() => ({ mounted: null, unmounted: null }));
const auth = vi.hoisted(() => ({
  isLoggedIn: false,
  userInfo: { id: '', username: '' },
  showLoginModal: false,
}));

vi.mock('@/utils/api/activities-platform-api.js', () => ({
  listActivityCampaigns: api.list,
  getMyCampaignSignupIds: api.mine,
  signupCampaignEntry: api.signup,
}));
vi.mock('@/composables/useIsland.js', () => ({ showIsland: { notify: vi.fn() } }));
vi.mock('@/stores/auth', () => ({ useAuthStore: () => auth }));
vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal()),
  onMounted: (callback) => {
    lifecycle.mounted = callback;
  },
  onUnmounted: (callback) => {
    lifecycle.unmounted = callback;
  },
}));

import { useCampaigns } from '@/composables/useCampaigns.js';
import { LOGIN_INTENT_EVENT } from '@/utils/login-intent.js';

const source = (path) => readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8');
const campaign = () => ({ id: 'campaign-1', title: '测试活动', stage: 'signup' });

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

beforeEach(() => {
  api.list.mockReset().mockResolvedValue({ ok: true, data: [campaign()] });
  api.mine.mockReset().mockResolvedValue({ ok: true, data: new Set() });
  api.signup.mockReset().mockResolvedValue({ ok: true, data: { id: 'entry-1' } });
  lifecycle.mounted = null;
  lifecycle.unmounted = null;
  auth.isLoggedIn = false;
  auth.userInfo = { id: '', username: '' };
  auth.showLoginModal = false;
  globalThis.window = {
    sessionStorage: createStorage(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };
});

afterEach(() => {
  delete globalThis.window;
});

describe('guest flows preserve intent without fake actions', () => {
  it('活动游客动作记录一次性意图并打开登录，不直接写入报名', async () => {
    const flow = useCampaigns();
    lifecycle.mounted();
    await flow.loadOngoingCampaigns();
    const item = flow.campaigns.value[0];

    await flow.signupCampaign(item);

    expect(JSON.parse(window.sessionStorage.getItem('boh_login_intent_v1'))).toMatchObject({
      type: 'campaign',
      campaignId: 'campaign-1',
    });
    expect(auth.showLoginModal).toBe(true);
    expect(api.signup).not.toHaveBeenCalled();
    expect(item.signedUp).not.toBe(true);
    lifecycle.unmounted();
  });

  it('登录后回到确认报名步骤，用户确认后才写入', async () => {
    const flow = useCampaigns();
    lifecycle.mounted();
    await flow.loadOngoingCampaigns();
    const item = flow.campaigns.value[0];
    await flow.signupCampaign(item);

    auth.isLoggedIn = true;
    auth.userInfo = { id: 'user-1', username: 'member' };
    const registration = window.addEventListener.mock.calls.find(
      ([name]) => name === LOGIN_INTENT_EVENT,
    );
    // 真实链路：登录成功导航后 deliverLoginIntent 已消费存储再广播；此处模拟该时点。
    window.sessionStorage.removeItem('boh_login_intent_v1');
    registration[1]({ detail: { type: 'campaign', campaignId: 'campaign-1', id: 'intent-1' } });

    expect(item.needsConfirmation).toBe(true);
    expect(api.signup).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem('boh_login_intent_v1')).toBeNull();

    await flow.signupCampaign(item);
    expect(api.signup).toHaveBeenCalledOnce();
    expect(api.signup).toHaveBeenCalledWith('campaign-1', 'user-1');
    expect(item.signedUp).toBe(true);
    expect(item.needsConfirmation).toBe(false);
    lifecycle.unmounted();
  });

  it('报名区游客按钮显示去登录，并在登录后显示确认报名', () => {
    const code = flattenSource(
      stripComments(
        scriptSection(source('src/views/activities/components/ActivitySignupSection.vue')),
      ),
    );
    expect(code).toContain(flattenSource("if (!isLoggedIn) return '去登录'"));
    expect(code).toContain(flattenSource("if (camp?.needsConfirmation) return '确认报名'"));
  });

  it('Gift 是历史开奖记录，任何访客点击都不会进入假抽奖动画', () => {
    const whole = stripComments(source('src/views/Gift/index.vue'));
    const code = flattenSource(stripComments(scriptSection(whole)));
    expect(whole).toContain('历史开奖记录');
    expect(code).toContain(flattenSource('const showHistoricalResults = () =>'));
    expect(code).toContain(flattenSource("stage.value = 'result'"));
    expect(code).not.toContain(flattenSource("stage.value = 'animating'"));
    expect(whole).not.toContain('重播开奖动画');
  });
});
