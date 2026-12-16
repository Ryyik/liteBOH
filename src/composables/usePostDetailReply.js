/**
 * 帖子详情「回复输入」—— 草稿上下文 / 冷却 / 发送。
 *
 * 2026-12-13 从 PostDetailMain.vue 原样搬出（P1 结构收敛），行为零改动：
 * 锚点（回复楼上某人 / 主帖）、@ 预填、禁言与限流提示、发送后的评论刷新全部保留。
 */
import { computed, ref } from 'vue';
import { createComment } from '@/utils/api/forum-api.js';
import { buildReplyDraft, shouldShowReplyTarget } from '@/utils/forum-helpers.js';
import { countStickerTokens } from '@/utils/sticker-token.js';
import { STICKER_PACK } from '@/config/sticker-pack.js';
import { triggerCatBurst } from '@/composables/useHomeCatBurst.js';
import { logger } from '@/utils/logger.js';

export function usePostDetailReply({
  post,
  isLoggedIn,
  requestLogin,
  isModalMode,
  focusModalReply,
  userInfo,
  showModal,
  isReplySubmitting,
  patchChildReplyState,
  loadChildReplies,
  loadTopComments,
  refreshPostStats,
  emitProfileSync,
}) {
  const replyContent = ref('');
  /* 冷却计时器必须是每实例一份：模块级共享会让第二个挂载的实例永远收不到 tick，
     且任一方 dispose 会清掉对方的 interval（2026-12-13 抽出 composable 时引入）。 */
  let cooldownTimer = null;
  /* ── 表情插入（2026-11-30）────────────────────────────────────────────
   光标由输入框自己管：面板打开时框已失焦，但浏览器保留上一次选区，
   所以「在句中插猫」照旧成立；取不到选区时组件退到末尾。 */
  const replyStickerAtLimit = computed(
    () => countStickerTokens(replyContent.value) >= STICKER_PACK.maxPerPost,
  );
  const activeReplyId = ref(null); // 当前正在回复的对象ID (postId 或 commentId)
  const replyToUser = ref(null); // 当前正在回复的用户名
  const activeReplyQuote = ref('');
  const cooldownNow = ref(Date.now());
  const replyCooldownUntil = ref(0);
  const isReplyExpanded = ref(false);

  const getCooldownSeconds = (until) =>
    Math.max(0, Math.ceil((Number(until || 0) - cooldownNow.value) / 1000));

  const replyCooldownSeconds = computed(() => getCooldownSeconds(replyCooldownUntil.value));

  const replySubmitLabel = computed(() =>
    replyCooldownSeconds.value > 0 ? `${replyCooldownSeconds.value}s 后发布` : '发布',
  );

  const ensureCooldownTimer = () => {
    if (cooldownTimer) return;
    cooldownTimer = setInterval(() => {
      cooldownNow.value = Date.now();
      if (replyCooldownSeconds.value <= 0) {
        clearInterval(cooldownTimer);
        cooldownTimer = null;
      }
    }, 1000);
  };

  const startReplyCooldown = (seconds) => {
    replyCooldownUntil.value = Date.now() + Math.max(1, Number(seconds || 10)) * 1000;
    cooldownNow.value = Date.now();
    ensureCooldownTimer();
  };

  const applyRateLimitCooldown = (error) => {
    if (error?.code !== 'FORUM_RATE_LIMIT') return false;
    const ruleCode = String(error.details || '').trim();
    startReplyCooldown(ruleCode === 'COMMENT_10M_LIMIT' ? 30 : 10);
    return true;
  };

  const resetReplyState = () => {
    activeReplyId.value = null;
    replyToUser.value = null;
    activeReplyQuote.value = '';
    replyContent.value = '';
    isReplyExpanded.value = false;
  };

  const disposeCooldown = () => {
    if (cooldownTimer) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  };

  const toggleReplyInput = (
    targetId = null,
    username = null,
    _quotedContent = '',
    rootAuthorUsername = null,
  ) => {
    if (!isLoggedIn.value) {
      requestLogin({ type: 'reply', postId: post.value?.id });
      return;
    }

    const replyTargetId = targetId || post.value.id;
    if (activeReplyId.value === replyTargetId) {
      activeReplyId.value = null;
      replyToUser.value = null;
      activeReplyQuote.value = '';
      replyContent.value = '';
      // 取消回复 = 还原单行紧凑态（弹窗模式随后会把焦点放回底栏，届时按聚焦规则再展开）
      isReplyExpanded.value = false;
      // 弹窗模式：取消回复后焦点回到底栏
      if (isModalMode()) focusModalReply();
    } else {
      activeReplyId.value = replyTargetId;
      replyToUser.value = username;
      activeReplyQuote.value = '';
      // 直接回复楼层根评论（发出这条评论的人）时不预填 @ —— 从属关系已由楼层表达；
      // 只有回复楼里其他子评论时才预填 @ 指明对象（与标签显示同一判据）。
      replyContent.value = shouldShowReplyTarget(username, rootAuthorUsername)
        ? buildReplyDraft(username)
        : '';

      // 弹窗模式：底栏是唯一输入框，聚焦并把上下文同步到底栏
      if (isModalMode()) {
        focusModalReply();
        return;
      }

      setTimeout(() => {
        const element = document.querySelector('.x-reply-box, .reply-section');
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const textarea = element.querySelector('textarea');
          if (textarea) textarea.focus();
        }
      }, 100);
    }
  };

  const submitReply = async () => {
    if (!isLoggedIn.value) {
      requestLogin({ type: 'reply', postId: post.value?.id });
      return;
    }

    // 检查用户禁言状态
    if (userInfo.isMuted) {
      // 判断禁言是否有效：永久禁言或临时禁言未过期
      const isPermanentMute = !userInfo.mutedUntil;
      const isTempMuteActive = userInfo.mutedUntil && new Date(userInfo.mutedUntil) > new Date();

      if (isPermanentMute || isTempMuteActive) {
        let muteMessage = '您已被禁言，无法发表评论。';
        if (userInfo.muteReason) {
          muteMessage += ` 原因：${userInfo.muteReason}`;
        }
        if (userInfo.mutedUntil) {
          const expiryDate = new Date(userInfo.mutedUntil);
          muteMessage += ` 解禁时间：${expiryDate.toLocaleDateString('zh-CN')}`;
        } else {
          muteMessage += '（永久禁言）';
        }
        showModal('warning', '禁言提示', muteMessage);
        return;
      }
      // 临时禁言已过期，允许操作
    }

    if (isReplySubmitting.value) return;
    if (replyCooldownSeconds.value > 0) {
      showModal('warning', '回复太频繁', `请 ${replyCooldownSeconds.value} 秒后再试`);
      return;
    }

    if (!replyContent.value.trim()) {
      showModal('warning', '提示', '回复内容不能为空');
      return;
    }

    isReplySubmitting.value = true;
    try {
      const commentStatus = 'approved';
      const isReplyToComment = activeReplyId.value !== post.value.id;
      const parentId = isReplyToComment ? activeReplyId.value : null;
      const replyToUsername = isReplyToComment ? replyToUser.value : null;

      const rawReplyContent = replyContent.value.trim();

      const { error } = await createComment(
        post.value.id,
        rawReplyContent,
        userInfo.id,
        userInfo.username,
        commentStatus,
        parentId,
        replyToUsername,
      );

      if (error) throw error;
      replyContent.value = '';
      activeReplyId.value = null;
      replyToUser.value = null;
      activeReplyQuote.value = '';
      // 发送成功 ⇒ 还原原始（单行紧凑）状态
      isReplyExpanded.value = false;

      if (parentId) {
        patchChildReplyState(parentId, { expanded: true });
        await loadChildReplies(parentId, { reset: true });
      } else {
        await loadTopComments({ reset: true });
      }

      await refreshPostStats();

      // 回复成功只给猫反馈：不再弹「回复成功」提示框 ——
      // 那个 AlertModal 是 Teleport 到 body 的，层级压过 #app 内的猫层，会把居中的大猫挡掉。
      triggerCatBurst('success');
      emitProfileSync({
        userId: userInfo.id,
        username: userInfo.username,
        reason: 'comment_created',
      });
    } catch (error) {
      logger.error('post-detail', '回复失败:', error);
      applyRateLimitCooldown(error);
      showModal('error', '发送失败', error?.message || '请稍后重试');
    } finally {
      setTimeout(() => {
        isReplySubmitting.value = false;
      }, 300);
    }
  };

  return {
    replyContent,
    replyStickerAtLimit,
    activeReplyId,
    replyToUser,
    activeReplyQuote,
    replyCooldownSeconds,
    replySubmitLabel,
    isReplyExpanded,
    toggleReplyInput,
    submitReply,
    resetReplyState,
    disposeCooldown,
  };
}
