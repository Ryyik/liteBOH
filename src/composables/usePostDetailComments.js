/**
 * 帖子详情「评论区」—— 顶层分页 / 楼中楼 / 点赞 / 深链定位。
 *
 * 2026-12-13 从 PostDetailMain.vue 原样搬出（P1 结构收敛），行为零改动：
 * 宿主传入 refs 与回调，模板与 fetchPostDetail 的绑定名保持不变。
 */
import { ref, nextTick } from 'vue';
import {
  getComments,
  getCommentThreadReplies,
  getCommentThreadPreviewsBatch,
  getCommentAncestors,
  getCommentGuardRow,
  toggleCommentLike,
  getLikedCommentIds,
  deleteComment,
} from '@/utils/api/forum-api.js';
import { logger } from '@/utils/logger.js';
import { triggerCatBurst } from '@/composables/useHomeCatBurst.js';

export function usePostDetailComments({
  post,
  isLoggedIn,
  showLoginModal,
  userInfo,
  getCurrentUserId,
  isModalMode,
  route,
  requestConfirm,
  showModal,
  emitProfileSync,
  refreshPostStats,
}) {
  const topComments = ref([]);
  const topCommentsPage = ref(1);
  const hasMoreTopComments = ref(false);
  const isTopCommentsLoading = ref(false);
  const topCommentsError = ref('');
  const childRepliesMap = ref({});
  const highlightedCommentId = ref('');

  const commentSortMode = ref('desc');

  const TOP_LEVEL_PAGE_SIZE = 20;
  const CHILD_REPLY_PAGE_SIZE = 5;
  const resetCommentState = () => {
    topComments.value = [];
    topCommentsError.value = '';
    topCommentsPage.value = 1;
    hasMoreTopComments.value = false;
    childRepliesMap.value = {};
    highlightedCommentId.value = '';
  };

  // ─── 评论点赞（comment_likes + toggle_forum_comment_like） ───
  const markItemsLikeState = (items, likedIds) =>
    (items || []).map((item) =>
      toIdKey(item.id) && likedIds.has(toIdKey(item.id)) && !item.isLiked
        ? { ...item, isLiked: true }
        : item,
    );

  const hydrateCommentLikeState = async () => {
    if (!isLoggedIn.value || !getCurrentUserId()) return;
    const childItems = Object.values(childRepliesMap.value).flatMap((state) => state?.items || []);
    const ids = [...topComments.value, ...childItems]
      .map((item) => toIdKey(item.id))
      .filter(Boolean);
    if (!ids.length) return;
    const likedIds = await getLikedCommentIds(ids, getCurrentUserId());
    topComments.value = markItemsLikeState(topComments.value, likedIds);
    const nextMap = {};
    for (const [key, state] of Object.entries(childRepliesMap.value)) {
      nextMap[key] = { ...state, items: markItemsLikeState(state?.items || [], likedIds) };
    }
    childRepliesMap.value = nextMap;
  };

  const handleToggleCommentLike = async ({ comment, parentId } = {}) => {
    if (!isLoggedIn.value) {
      showLoginModal.value = true;
      return;
    }
    if (!comment?.id || comment.isLikeSubmitting) return;

    const applyLikePatch = (item) =>
      toIdKey(item.id) === toIdKey(comment.id) ? { ...item, ...comment._likePatch } : item;

    // 乐观更新（本地翻转），失败回滚
    const optimistic = {
      isLiked: !comment.isLiked,
      like_count: Math.max(0, Number(comment.like_count || 0) + (comment.isLiked ? -1 : 1)),
      isLikeSubmitting: true,
    };
    comment._likePatch = optimistic;
    topComments.value = topComments.value.map(applyLikePatch);
    if (parentId) {
      const state = getChildReplyState(parentId);
      patchChildReplyState(parentId, { items: (state.items || []).map(applyLikePatch) });
    }
    // 小猫主题：评论点赞同样是居中大图（取消赞不弹）
    if (optimistic.isLiked) triggerCatBurst('like');

    try {
      const result = await toggleCommentLike(comment.id, getCurrentUserId());
      const finalPatch = result?.ok
        ? {
            isLiked: Boolean(result.data?.isLiked),
            like_count: Number(result.data?.likeCount ?? optimistic.like_count),
            isLikeSubmitting: false,
          }
        : {
            isLiked: comment.isLiked,
            like_count: Number(comment.like_count || 0),
            isLikeSubmitting: false,
          };
      comment._likePatch = finalPatch;
      topComments.value = topComments.value.map(applyLikePatch);
      if (parentId) {
        const state = getChildReplyState(parentId);
        patchChildReplyState(parentId, { items: (state.items || []).map(applyLikePatch) });
      }
      if (!result?.ok) {
        showModal('error', '操作失败', result?.error?.message || '请稍后重试');
      }
    } catch (error) {
      logger.error('post-detail', '评论点赞失败:', error);
      comment._likePatch = {
        isLiked: comment.isLiked,
        like_count: Number(comment.like_count || 0),
        isLikeSubmitting: false,
      };
      topComments.value = topComments.value.map(applyLikePatch);
      if (parentId) {
        const state = getChildReplyState(parentId);
        patchChildReplyState(parentId, { items: (state.items || []).map(applyLikePatch) });
      }
      showModal('error', '操作失败', '请稍后重试');
    } finally {
      delete comment._likePatch;
    }
  };

  /* 把一批顶层评论写回状态（2026-11-20 抽出）。
   抽出原因：首屏这批评论现在与帖子查询**并发**发出（见 fetchPostDetail），
   拿到结果时帖子可能刚落地、也可能还在路上 —— 应用结果这一步必须能被
   「预取路径」和「翻页/重排路径」共用，否则会写出第二份合并逻辑。 */
  const applyTopLevelComments = async (result, { reset = false, page = 1 } = {}) => {
    if (result?.error) throw result.error;
    const incoming = Array.isArray(result?.data) ? result.data : [];
    if (reset) {
      topComments.value = incoming;
      childRepliesMap.value = {};
      await preloadChildReplyPreviews(incoming);
    } else {
      const existing = new Set(topComments.value.map((item) => item.id));
      const merged = incoming.filter((item) => !existing.has(item.id));
      topComments.value = [...topComments.value, ...merged];
      await preloadChildReplyPreviews(merged);
    }

    hasMoreTopComments.value = Boolean(result?.hasMore);
    topCommentsPage.value = page + 1;
    void hydrateCommentLikeState();
  };

  const loadTopComments = async ({ reset = false } = {}) => {
    if (!post.value?.id) return;
    if (isTopCommentsLoading.value) return;
    if (!reset && !hasMoreTopComments.value) return;

    isTopCommentsLoading.value = true;
    topCommentsError.value = '';
    const pageToLoad = reset ? 1 : topCommentsPage.value;

    try {
      const result = await getComments(post.value.id, getCurrentUserId(), {
        topLevelOnly: true,
        page: pageToLoad,
        pageSize: TOP_LEVEL_PAGE_SIZE,
        order: commentSortMode.value,
      });

      await applyTopLevelComments(result, { reset, page: pageToLoad });
    } catch (error) {
      topCommentsError.value = error?.message || '评论加载失败';
      logger.error('post-detail', '加载顶层评论失败:', error);
    } finally {
      isTopCommentsLoading.value = false;
    }
  };

  const toIdKey = (value) => String(value || '').trim();

  const getChildReplyState = (parentId) => {
    const key = String(parentId || '');
    return (
      childRepliesMap.value[key] || {
        items: [],
        totalCount: 0,
        fullLoaded: false,
        page: 1,
        hasMore: false,
        isLoading: false,
        expanded: false,
      }
    );
  };

  const patchChildReplyState = (parentId, patch) => {
    const key = String(parentId || '');
    const current = getChildReplyState(key);
    childRepliesMap.value = {
      ...childRepliesMap.value,
      [key]: {
        ...current,
        ...patch,
      },
    };
  };

  const loadChildReplyPreview = async (parentId) => {
    if (!post.value?.id || !parentId) return;
    const rootId = toIdKey(parentId);
    const state = getChildReplyState(rootId);
    if (state.isLoading || state.fullLoaded || Number(state.totalCount || 0) > 0) return;

    patchChildReplyState(rootId, { isLoading: true });
    try {
      const { data, error, hasMore } = await getCommentThreadReplies(
        post.value.id,
        rootId,
        getCurrentUserId(),
        {
          page: 1,
          pageSize: 1,
        },
      );

      if (error) throw error;
      const previewRows = Array.isArray(data) ? data.slice(0, 1) : [];

      patchChildReplyState(rootId, {
        items: previewRows,
        totalCount: previewRows.length,
        fullLoaded: !Boolean(hasMore),
        hasMore: Boolean(hasMore),
        page: 1,
        isLoading: false,
        expanded: false,
      });
    } catch (error) {
      logger.error('post-detail', '加载楼中楼预览失败:', error);
      patchChildReplyState(rootId, { isLoading: false, fullLoaded: true });
    }
  };

  const preloadChildReplyPreviews = async (comments = []) => {
    const safeComments = Array.isArray(comments) ? comments : [];
    if (safeComments.length === 0) return;

    const commentIds = safeComments.map((c) => c?.id).filter(Boolean);
    if (commentIds.length === 0) return;

    const postId = String(post.value?.id || '').trim();
    if (!postId) return;

    // RPC 路径：批量获取所有顶层评论的子回复预览
    try {
      const result = await getCommentThreadPreviewsBatch(postId, commentIds);
      if (!result?.error && !result?.fallback && Array.isArray(result?.data)) {
        const previewMap = new Map();
        for (const row of result.data) {
          if (row?.root_comment_id) {
            previewMap.set(String(row.root_comment_id), row);
          }
        }

        for (const id of commentIds) {
          const rootId = toIdKey(id);
          const state = getChildReplyState(rootId);
          if (state.isLoading || state.fullLoaded || Number(state.totalCount || 0) > 0) continue;

          const preview = previewMap.get(String(id));
          if (preview) {
            const previewRows = [preview];
            patchChildReplyState(rootId, {
              items: previewRows,
              totalCount: previewRows.length,
              fullLoaded: !Boolean(preview.has_more),
              hasMore: Boolean(preview.has_more),
              page: 1,
              isLoading: false,
              expanded: false,
            });
          } else {
            patchChildReplyState(rootId, {
              items: [],
              totalCount: 0,
              fullLoaded: true,
              hasMore: false,
              page: 1,
              isLoading: false,
              expanded: false,
            });
          }
        }
        return;
      }
    } catch (err) {
      logger.warn('post-detail', 'get_comment_thread_previews RPC 失败，降级到逐条加载', err);
    }

    // Fallback：原逐条并行加载（RPC 失败或不存在时降级）
    await Promise.allSettled(
      safeComments
        .filter((comment) => comment?.id)
        .map((comment) => loadChildReplyPreview(comment.id)),
    );
  };

  const loadChildReplies = async (parentId, { reset = false, expand = false } = {}) => {
    if (!post.value?.id || !parentId) return;
    const rootId = toIdKey(parentId);
    const state = getChildReplyState(rootId);
    if (state.isLoading) return;
    if (!reset && state.fullLoaded) return;
    patchChildReplyState(rootId, { isLoading: true });

    try {
      const { data, error, hasMore } = await getCommentThreadReplies(
        post.value.id,
        rootId,
        getCurrentUserId(),
        {
          page: reset ? 1 : state.page,
          pageSize: CHILD_REPLY_PAGE_SIZE,
        },
      );

      if (error) throw error;

      const incoming = Array.isArray(data) ? data : [];
      const existingItems = reset ? [] : state.items || [];
      const existingIds = new Set(existingItems.map((item) => String(item.id)));
      const threadReplies = [
        ...existingItems,
        ...incoming.filter((item) => !existingIds.has(String(item.id))),
      ];

      patchChildReplyState(rootId, {
        items: threadReplies,
        totalCount: threadReplies.length,
        fullLoaded: !Boolean(hasMore),
        hasMore: Boolean(hasMore),
        page: (reset ? 1 : state.page) + 1,
        isLoading: false,
        expanded: Boolean(expand || state.expanded) && threadReplies.length > 0,
      });
      void hydrateCommentLikeState();
    } catch (error) {
      logger.error('post-detail', '加载楼中楼评论失败:', error);
      patchChildReplyState(rootId, { isLoading: false });
    }
  };

  const toggleChildReplies = async (parentComment) => {
    if (!parentComment?.id) return;
    const state = getChildReplyState(parentComment.id);
    const hasLoadedPreview = Number(state.totalCount || 0) > 0;

    if (state.expanded) {
      patchChildReplyState(parentComment.id, { expanded: false });
      return;
    }

    if (!hasLoadedPreview && !state.fullLoaded) {
      await loadChildReplies(parentComment.id, { reset: true, expand: true });
      return;
    }

    if (hasLoadedPreview && !state.fullLoaded) {
      await loadChildReplies(parentComment.id, { reset: true, expand: true });
      return;
    }

    const nextState = getChildReplyState(parentComment.id);
    patchChildReplyState(parentComment.id, {
      expanded: Number(nextState.totalCount || 0) > 1,
      totalCount: Number(nextState.totalCount || 0),
    });
  };

  const scrollToComment = async (commentId) => {
    await nextTick();
    const el = document.getElementById(`comment-${commentId}`);
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    highlightedCommentId.value = String(commentId || '');
    window.setTimeout(() => {
      if (highlightedCommentId.value === String(commentId || '')) {
        highlightedCommentId.value = '';
      }
    }, 2200);
    return true;
  };

  const ensureTopCommentLoaded = async (targetCommentId) => {
    const targetId = String(targetCommentId || '').trim();
    if (!targetId) return false;
    if (topComments.value.some((item) => String(item.id) === targetId)) return true;

    while (hasMoreTopComments.value) {
      await loadTopComments({ reset: false });
      if (topComments.value.some((item) => String(item.id) === targetId)) return true;
    }

    return false;
  };

  const ensureChildCommentLoaded = async (parentId, targetCommentId) => {
    const targetId = String(targetCommentId || '').trim();
    if (!targetId) return false;

    let state = getChildReplyState(parentId);
    if (!state.fullLoaded) {
      await loadChildReplies(parentId, { reset: true });
      state = getChildReplyState(parentId);
    }

    if ((state.items || []).some((item) => String(item.id) === targetId)) {
      return true;
    }

    while (state.hasMore) {
      await loadChildReplies(parentId, { reset: false });
      state = getChildReplyState(parentId);
      if ((state.items || []).some((item) => String(item.id) === targetId)) {
        return true;
      }
    }

    return false;
  };

  const resolveRootCommentId = async (comment) => {
    const commentId = String(comment?.id || '').trim();
    const postId = String(post.value?.id || '').trim();

    // RPC 路径：一次性获取祖先链
    if (commentId && postId) {
      try {
        const result = await getCommentAncestors(commentId, postId);
        if (
          !result?.error &&
          !result?.fallback &&
          Array.isArray(result?.data) &&
          result.data.length > 0
        ) {
          const ancestors = result.data;
          for (const ancestor of ancestors) {
            const depth = Number(ancestor?.depth ?? 0);
            if (depth === 0) continue;

            const status = String(ancestor?.status || 'approved')
              .trim()
              .toLowerCase();
            if (status !== 'approved') {
              return String(ancestor?.id || '').trim();
            }
            if (!ancestor?.parent_id) {
              return String(ancestor?.id || '').trim();
            }
          }
          const last = ancestors[ancestors.length - 1];
          return String(last?.parent_id || last?.id || '').trim();
        }
      } catch (err) {
        logger.warn('post-detail', 'get_comment_ancestors RPC 失败，降级到循环查询', err);
      }
    }

    // Fallback：原循环逻辑（RPC 失败或不存在时降级）
    let current = comment;
    const visited = new Set();

    for (let depth = 0; depth < 12; depth += 1) {
      const currentId = String(current?.id || '').trim();
      const parentId = String(current?.parent_id || '').trim();
      if (!currentId || !parentId || visited.has(currentId)) {
        return currentId;
      }

      visited.add(currentId);
      const { data: parentComment, error } = await getCommentGuardRow(parentId, post.value.id);

      const parentStatus = String(parentComment?.status || 'approved')
        .trim()
        .toLowerCase();
      if (error || !parentComment || parentStatus !== 'approved') {
        return parentId;
      }

      if (!parentComment.parent_id) {
        return parentComment.id;
      }
      current = parentComment;
    }

    return String(current?.parent_id || current?.id || '').trim();
  };

  const handleCommentDeepLink = async () => {
    /* 横屏弹窗也可能由路由接管（直链 / 站内跳转 / 刷新），此时 URL 上的 ?comment= 深链
       仍需定位；普通列表点开的弹窗路由不是 PostDetail，不采信残留 query。
       引用帖原位切换后路由可能还停在旧 post id，同样跳过。 */
    if (isModalMode()) {
      if (route.name !== 'PostDetail') return;
      const routePostId = String(route.params?.id || '').trim();
      if (routePostId && routePostId !== String(post.value?.id || '')) return;
    }
    const targetCommentId = String(route.query.comment || '').trim();
    if (!targetCommentId || !post.value?.id) return;

    const { data: targetComment, error } = await getCommentGuardRow(targetCommentId, post.value.id);

    const targetStatus = String(targetComment?.status || 'approved')
      .trim()
      .toLowerCase();
    if (error || !targetComment || targetStatus !== 'approved') {
      return;
    }

    if (!targetComment.parent_id) {
      const loaded = await ensureTopCommentLoaded(targetComment.id);
      if (loaded) {
        await scrollToComment(targetComment.id);
      }
      return;
    }

    const rootCommentId = await resolveRootCommentId(targetComment);
    const parentLoaded = await ensureTopCommentLoaded(rootCommentId);
    if (!parentLoaded) return;

    patchChildReplyState(rootCommentId, { expanded: true });
    const childLoaded = await ensureChildCommentLoaded(rootCommentId, targetComment.id);
    if (childLoaded) {
      await scrollToComment(targetComment.id);
    }
  };

  const handleDeleteComment = async (comment, parentId = null) => {
    if (!comment?.id) return;
    const confirmed = await requestConfirm({
      title: '删除评论',
      message: '这条评论删除后无法恢复，确定继续吗？',
      confirmText: '删除',
    });
    if (!confirmed) return;

    try {
      const { success, error } = await deleteComment(comment.id, userInfo.id, userInfo.role);
      if (!success) {
        showModal('error', '删除失败', error || '请稍后重试');
        return;
      }

      emitProfileSync({
        userId: comment.author_id,
        username: comment.author_username,
        reason: 'comment_deleted',
      });

      if (parentId) {
        await loadChildReplies(parentId, { reset: true });
      } else {
        await loadTopComments({ reset: true });
      }
      await refreshPostStats();
    } catch (error) {
      logger.error('post-detail', '删除评论失败:', error);
      showModal('error', '删除失败', error?.message || '请稍后重试');
    }
  };

  return {
    topComments,
    topCommentsPage,
    hasMoreTopComments,
    isTopCommentsLoading,
    topCommentsError,
    childRepliesMap,
    highlightedCommentId,
    commentSortMode,
    TOP_LEVEL_PAGE_SIZE,
    resetCommentState,
    hydrateCommentLikeState,
    handleToggleCommentLike,
    applyTopLevelComments,
    loadTopComments,
    loadChildReplies,
    toggleChildReplies,
    patchChildReplyState,
    handleCommentDeepLink,
    scrollToComment,
    handleDeleteComment,
  };
}
