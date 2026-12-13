<script setup>
/**
 * 帖子详情的评论区外壳（弹窗 / 整页共用）。
 *
 * 只做三件事：渲染「共 N 条评论」段头、把宿主传入的全部 props/事件透传给
 * CommentThread、按形态挂 layout 类。CommentThread 的入参契约原样保留 ——
 * 之前这份 50 多条 props 的绑定在弹窗与整页里各写了一遍，改一处漏一处。
 */
import CommentThread from './CommentThread.vue';

defineOptions({ inheritAttrs: false });

defineProps({
  count: { type: [Number, String], default: 0 },
  /** 'modal' | 'page' —— 只影响段头排版 */
  mode: { type: String, default: 'modal' },
});
</script>

<template>
  <div class="pd-comments-block" :class="`is-${mode}`">
    <div class="pd-comments-head" :class="{ 'pd-comments-head--page': mode === 'page' }">
      共 {{ count }} 条评论
    </div>
    <CommentThread class="pd-comment-thread" v-bind="$attrs" />
  </div>
</template>

<style scoped>
/* 弹窗段头口径（原 modal-layout.css）；整页 >1024 保持原样无样式 */
.pd-comments-block.is-modal .pd-comments-head {
  margin: 14px 0 8px;
  padding-top: 12px;
  border-top: 1px solid var(--detail-line, rgba(15, 23, 42, 0.07));
  font-size: 13px;
  color: var(--detail-muted, #687386);
}

/* ── 弹窗：CommentThread 融入右栏（原 modal-layout.css 的 :deep 规则） ──
   ⚠️ 评论区抽成组件后，宿主 PostDetailMain 的 `:deep()` 不再作用于 CommentThread
   （作用域属性落在本组件根上，不再落在 .x-side-content 上）。这些规则必须跟着搬进来。 */
.pd-comments-block.is-modal .pd-comment-thread.x-side-content.x-side-content {
  background: transparent;
  border: none;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  padding: 0;
}

.pd-comments-block.is-modal :deep(.section-header) {
  display: none;
}

.pd-comments-block.is-modal :deep(.no-comments-state) {
  background: transparent;
  border: none;
  box-shadow: none;
}

.pd-comments-block.is-modal :deep(.x-comments-section) {
  padding: 0;
}

.pd-comments-block.is-modal :deep(.comment-item-x) {
  padding: 14px 0;
}

.pd-comments-block.is-modal :deep(.comment-actions) {
  gap: 14px;
  margin-top: 0;
}

.pd-comments-block.is-modal :deep(.comment-like-btn),
.pd-comments-block.is-modal :deep(.comment-reply-btn-mini) {
  gap: 5px;
  font-size: 12px;
  padding: 0;
}

.pd-comments-block.is-modal :deep(.comment-action-label) {
  display: none;
}

.pd-comments-block.is-modal :deep(.comment-like-count),
.pd-comments-block.is-modal :deep(.comment-reply-count) {
  font-size: 12px;
  font-weight: 400;
  color: var(--detail-muted, #687386);
}

.pd-comments-block.is-modal :deep(.comment-reply-count) {
  display: inline;
}

.pd-comments-block.is-modal :deep(.child-reply-item) {
  grid-template-columns: 24px minmax(0, 1fr);
  gap: 10px;
}

.pd-comments-block.is-modal :deep(.child-reply-item .identity-avatar) {
  /* 2026-12-13：CommentThread 头像已换成 identity-avatar（旧的 .mini-avatar 不再存在） */
  width: 24px;
  height: 24px;
  font-size: 12px;
}

.pd-comments-block.is-modal :deep(.child-expand-link) {
  color: var(--detail-muted, #555);
  font-size: 13px;
  font-weight: 400;
}

.pd-comments-block.is-modal :deep(.child-reply-content) {
  font-size: 14px;
}

/* 整页竖屏口径（搬自 style.scoped.css 的 ≤1024 档） */
@media (max-width: 1024px) {
  .pd-comments-block.is-page .pd-comments-head {
    margin: 8px 20px;
    padding: 14px 0 8px;
    border-top: 1px solid var(--detail-line, rgba(15, 23, 42, 0.07));
    font-size: 13px;
    color: var(--detail-muted, #687386);
  }

  /* 竖屏：隐藏评论自带区块头（用「共 N 条评论」段头替代） */
  .pd-comments-block.is-page :deep(.section-header) {
    display: none;
  }

  /* CommentThread 根壳透明化，内衬由内容块自己承担 */
  .pd-comments-block.is-page .pd-comment-thread.x-side-content.x-side-content {
    background: transparent;
    border: none;
    box-shadow: none;
    border-radius: 0;
    padding: 20px 20px 0;
  }
}

@media (max-width: 480px) {
  .pd-comments-block.is-page .pd-comment-thread.x-side-content.x-side-content {
    padding-left: 12px;
    padding-right: 12px;
  }
}
</style>
