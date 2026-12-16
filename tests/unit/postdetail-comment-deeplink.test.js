/**
 * postdetail-comment-deeplink.test.js —— 横屏「路由接管弹窗」也要支持 ?comment= 深链
 *
 * 2026-12-13 起横屏详情一律弹窗；消息中心「查看原帖」/ 站内跳转带 ?comment= 落在
 * PostDetail 路由并由 adoptDetailRoute 接管。旧实现以「弹窗模式无 URL query」为由
 * 直接跳过 handleCommentDeepLink，导致横屏点消息不再滚动/高亮目标评论。
 * 同时普通列表 open() 弹窗（路由不是 PostDetail）不能误读残留 query。
 */
import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const apiMocks = vi.hoisted(() => ({
  getComments: vi.fn(),
  getCommentThreadReplies: vi.fn(),
  getCommentThreadPreviewsBatch: vi.fn(),
  getCommentAncestors: vi.fn(),
  getCommentGuardRow: vi.fn(),
  toggleCommentLike: vi.fn(),
  getLikedCommentIds: vi.fn(),
  deleteComment: vi.fn(),
}));

vi.mock('@/utils/api/forum-api.js', () => apiMocks);
vi.mock('@/utils/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('@/composables/useHomeCatBurst.js', () => ({ triggerCatBurst: vi.fn() }));

import { usePostDetailComments } from '@/composables/usePostDetailComments.js';

const make = ({
  modal = true,
  routeName = 'PostDetail',
  routePostId = 'p1',
  comment = 'c1',
} = {}) => {
  const post = ref({ id: 'p1' });
  const route = {
    name: routeName,
    params: { id: routePostId },
    query: comment ? { comment } : {},
  };
  const comments = usePostDetailComments({
    post,
    isLoggedIn: ref(true),
    showLoginModal: ref(false),
    userInfo: { id: 'u1' },
    getCurrentUserId: () => 'u1',
    isModalMode: () => modal,
    route,
    requestConfirm: vi.fn(async () => true),
    showModal: vi.fn(),
    emitProfileSync: vi.fn(),
    refreshPostStats: vi.fn(async () => {}),
  });
  return { comments, route, post };
};

describe('handleCommentDeepLink × 弹窗模式', () => {
  it('路由接管弹窗（route.name=PostDetail 且 id 对得上）仍查询并定位目标评论', async () => {
    globalThis.document = { getElementById: () => null };
    apiMocks.getCommentGuardRow.mockReset();
    apiMocks.getCommentGuardRow.mockResolvedValue({
      data: { id: 'c1', parent_id: null, post_id: 'p1', status: 'approved' },
      error: null,
    });
    const { comments } = make();
    await comments.handleCommentDeepLink();
    expect(apiMocks.getCommentGuardRow).toHaveBeenCalledWith('c1', 'p1');
    globalThis.document = undefined;
  });

  it('普通列表 open() 弹窗（路由不是 PostDetail）不采信残留 query', async () => {
    globalThis.document = { getElementById: () => null };
    apiMocks.getCommentGuardRow.mockReset();
    const { comments } = make({ routeName: 'UserSpace' });
    await comments.handleCommentDeepLink();
    expect(apiMocks.getCommentGuardRow).not.toHaveBeenCalled();
    globalThis.document = undefined;
  });

  it('引用帖原位切换后路由仍停旧 post id：跳过，不误查旧评论', async () => {
    globalThis.document = { getElementById: () => null };
    apiMocks.getCommentGuardRow.mockReset();
    const { comments } = make({ routePostId: 'old-post' });
    await comments.handleCommentDeepLink();
    expect(apiMocks.getCommentGuardRow).not.toHaveBeenCalled();
    globalThis.document = undefined;
  });

  it('整页模式（非弹窗）照旧支持 ?comment= 深链', async () => {
    globalThis.document = { getElementById: () => null };
    apiMocks.getCommentGuardRow.mockReset();
    apiMocks.getCommentGuardRow.mockResolvedValue({
      data: { id: 'c1', parent_id: null, post_id: 'p1', status: 'approved' },
      error: null,
    });
    const { comments } = make({ modal: false, routeName: 'PostDetail' });
    await comments.handleCommentDeepLink();
    expect(apiMocks.getCommentGuardRow).toHaveBeenCalledWith('c1', 'p1');
    globalThis.document = undefined;
  });
});
