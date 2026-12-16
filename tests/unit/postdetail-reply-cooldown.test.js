/**
 * postdetail-reply-cooldown.test.js —— 回复冷却计时器必须每实例一份
 *
 * 2026-12-13 把回复输入抽成 usePostDetailReply 时 cooldownTimer 落在了模块级：
 * 第二个挂载实例的 cooldownNow 永远不被 tick（按钮一直停在初始倒计时），
 * 且任一方 disposeCooldown() 会清掉对方的 interval。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const apiMocks = vi.hoisted(() => ({
  createComment: vi.fn(),
}));

vi.mock('@/utils/api/forum-api.js', () => apiMocks);
vi.mock('@/utils/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/composables/useHomeCatBurst.js', () => ({ triggerCatBurst: vi.fn() }));

import { usePostDetailReply } from '@/composables/usePostDetailReply.js';

const makeReply = () => {
  const showModal = vi.fn();
  const post = ref({ id: 'p1' });
  const reply = usePostDetailReply({
    post,
    isLoggedIn: ref(true),
    requestLogin: vi.fn(),
    isModalMode: () => false,
    focusModalReply: vi.fn(),
    userInfo: { id: 'u1', username: 'tester' },
    showModal,
    isReplySubmitting: ref(false),
    patchChildReplyState: vi.fn(),
    loadChildReplies: vi.fn(async () => {}),
    loadTopComments: vi.fn(async () => {}),
    refreshPostStats: vi.fn(async () => {}),
    emitProfileSync: vi.fn(),
  });
  return { reply, showModal };
};

const triggerRateLimit = async (reply) => {
  reply.replyContent.value = 'hello';
  await reply.submitReply();
};

describe('usePostDetailReply 冷却计时器按实例隔离', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
    apiMocks.createComment.mockReset();
    apiMocks.createComment.mockResolvedValue({
      error: { code: 'FORUM_RATE_LIMIT', details: '', message: 'too fast' },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('两个挂载实例各自倒计时，互不干扰；dispose 只清自己', async () => {
    const a = makeReply();
    const b = makeReply();

    await triggerRateLimit(a.reply);
    await triggerRateLimit(b.reply);
    expect(a.reply.replyCooldownSeconds.value).toBe(10);
    expect(b.reply.replyCooldownSeconds.value).toBe(10);

    await vi.advanceTimersByTimeAsync(2000);
    expect(a.reply.replyCooldownSeconds.value).toBe(8);
    expect(b.reply.replyCooldownSeconds.value).toBe(8);

    // 释放 B 不得停掉 A 的 interval
    b.reply.disposeCooldown();
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.reply.replyCooldownSeconds.value).toBe(7);

    a.reply.disposeCooldown();
    await vi.advanceTimersByTimeAsync(3000);
    expect(a.reply.replyCooldownSeconds.value).toBe(7);
  });
});
