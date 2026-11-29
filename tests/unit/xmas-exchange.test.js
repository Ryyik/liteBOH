import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { effectScope } from 'vue';

const api = vi.hoisted(() => ({
  fetchXmasRoster: vi.fn(),
  fetchXmasMyResult: vi.fn(),
  joinXmas: vi.fn(),
  leaveXmas: vi.fn(),
}));

vi.mock('@/utils/api/xmas-exchange-api.js', () => ({
  XMAS_EVENT_FALLBACK: {
    title: '圣诞交换礼物',
    revealAt: '2026-12-20T20:00:00+08:00',
    signupDeadline: '2026-12-20T19:30:00+08:00',
    capacity: 20,
    status: 'open',
    isVisible: true,
  },
  fetchXmasRoster: api.fetchXmasRoster,
  fetchXmasMyResult: api.fetchXmasMyResult,
  joinXmas: api.joinXmas,
  leaveXmas: api.leaveXmas,
}));

import { useXmasExchange } from '@/views/ChristmasGiftTree/composables/useXmasExchange.js';

const event = {
  title: '圣诞交换礼物',
  revealAt: '2026-12-20T20:00:00+08:00',
  signupDeadline: '2026-12-20T19:30:00+08:00',
  capacity: 20,
  status: 'open',
  isVisible: true,
};
const roster = (overrides = {}) => ({
  ok: true,
  event,
  participants: [],
  slotCount: 0,
  me: null,
  ...overrides,
});
const mount = () => {
  const scope = effectScope();
  return { exchange: scope.run(() => useXmasExchange()), stop: () => scope.stop() };
};

describe('圣诞交换礼物失败恢复', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00+08:00'));
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it('普通网络失败不得进入本地假报名，并保留重试错误', async () => {
    const { exchange, stop } = mount();
    exchange.setViewer('user-a');
    api.fetchXmasRoster.mockResolvedValue({ ok: false, notReady: false, message: '网络不可用' });
    await exchange.refresh();

    expect(await exchange.join()).toEqual({ ok: false, reason: 'unavailable' });
    expect(exchange.phase.value).toBe('idle');
    expect(exchange.roster.value.some((person) => person.isSelf)).toBe(false);
    expect(exchange.error.value).toContain('网络不可用');
    expect(api.joinXmas).not.toHaveBeenCalled();
    stop();
  });

  it('只有后端未部署明确返回 notReady 时才允许演示报名', async () => {
    const { exchange, stop } = mount();
    api.fetchXmasRoster.mockResolvedValue({ ok: false, notReady: true });
    await exchange.refresh();
    const pending = exchange.join();
    await vi.advanceTimersByTimeAsync(300);
    expect((await pending).ok).toBe(true);
    expect(exchange.isSignedUp.value).toBe(true);
    stop();
  });

  it('隐藏后重新可见时按服务端参与状态恢复 idle', async () => {
    const { exchange, stop } = mount();
    api.fetchXmasRoster
      .mockResolvedValueOnce(roster({ event: { ...event, isVisible: false } }))
      .mockResolvedValueOnce(roster());
    await exchange.refresh();
    expect(exchange.phase.value).toBe('closed');
    await exchange.refresh();
    expect(exchange.phase.value).toBe('idle');
    expect(exchange.isSignedUp.value).toBe(false);
    stop();
  });

  it('揭晓失败保留 joined 与错误态，显式重试可恢复 revealed', async () => {
    const { exchange, stop } = mount();
    vi.setSystemTime(new Date('2026-12-21T20:00:00+08:00'));
    exchange.setViewer('user-a');
    api.fetchXmasRoster.mockResolvedValue(
      roster({
        event: { ...event, status: 'revealed' },
        me: { joined: true, slot: 0 },
        participants: [{ userId: 'user-a', name: 'A', slot: 0 }],
      }),
    );
    api.fetchXmasMyResult
      .mockResolvedValueOnce({ ok: false, code: 'NETWORK' })
      .mockResolvedValueOnce({
        ok: true,
        revealed: true,
        code: 'MATCH',
        partner: { userId: 'user-b', username: 'B' },
      });
    await exchange.refresh();
    expect(exchange.phase.value).toBe('joined');
    expect(exchange.isRevealed.value).toBe(false);
    expect(exchange.resultError.value).toContain('结果');

    expect(await exchange.retryResult()).toMatchObject({ ok: true, revealed: true });
    expect(exchange.phase.value).toBe('revealed');
    expect(exchange.resultError.value).toBe('');
    stop();
  });
});

describe('圣诞弹层可访问性接线', () => {
  const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');

  it.each(['JoinSheet.vue', 'AdminDock.vue'])('%s 复用滚锁并圈定 Tab 焦点', (file) => {
    const source = read(`src/views/ChristmasGiftTree/components/${file}`);
    expect(source).toContain('useBodyScrollLock');
    expect(source).toContain("event.key !== 'Tab'");
    expect(source).toContain('preventDefault()');
  });
});
