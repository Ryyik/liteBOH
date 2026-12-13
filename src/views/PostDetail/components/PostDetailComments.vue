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

/* 整页竖屏口径（搬自 style.scoped.css 的 ≤1024 档） */
@media (max-width: 1024px) {
  .pd-comments-block.is-page .pd-comments-head {
    margin: 8px 20px;
    padding: 14px 0 8px;
    border-top: 1px solid var(--detail-line, rgba(15, 23, 42, 0.07));
    font-size: 13px;
    color: var(--detail-muted, #687386);
  }
}
</style>
