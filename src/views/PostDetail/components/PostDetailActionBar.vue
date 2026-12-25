<script setup>
/**
 * 帖子详情底部动作条（弹窗内嵌 + 整页 fixed 共用）。
 *
 * 抽出的动因：同一套「表情 / 输入 / 发送 / 点赞·评论·分享」在两棵模板里各写了一遍，
 * 改一处漏一处。这里保留原类名（.pd-actionbar / .pd-actionbar--page / .pd-reply-*），
 * 探针与暗色主题的全局选择器继续有效；形态差异收进 `mode`（modal / page）。
 */
import { computed, ref } from 'vue';
import { Heart, MessageCircle } from 'lucide-vue-next';
import StickerPicker from '@/components/forum/StickerPicker.vue';
import StickerRichInput from '@/components/forum/StickerRichInput.vue';
import GlassSurface from '@/components/liquid-glass/GlassSurface.vue';

const props = defineProps({
  mode: { type: String, default: 'modal' },
  isLoggedIn: Boolean,
  isReplySubmitting: Boolean,
  replyStickerAtLimit: Boolean,
  replyContent: { type: String, default: '' },
  replyToUser: { type: String, default: null },
  replyCooldownSeconds: { type: Number, default: 0 },
  isLikeSubmitting: Boolean,
  isLiked: Boolean,
  likeCount: { type: [Number, String], default: 0 },
  commentCount: { type: [Number, String], default: 0 },
  isExpanded: Boolean,
});

const emit = defineEmits([
  'update:replyContent',
  'enter',
  'focus',
  'blur',
  'request-login',
  'submit',
  'toggle-like',
  'comment-focus',
]);

const inputRef = ref(null);
const insertSticker = (id) => inputRef.value?.insertSticker?.(id);
const focus = () => inputRef.value?.focus?.();
defineExpose({ insertSticker, focus });

const rootClass = computed(() => ({
  'pd-actionbar': true,
  'pd-actionbar--page': props.mode === 'page',
  'is-modal': props.mode === 'modal',
  'is-page': props.mode === 'page',
  'is-expanded': props.isExpanded,
  'has-sticker': props.isLoggedIn,
}));
</script>

<template>
  <div :class="rootClass">
    <!-- 官方液态玻璃表面：宿主 CSS 是兜底，玻璃接管后由全局 [data-glass-ready] 让位 -->
    <GlassSurface material="clear" />
    <!-- 表情按钮**绝对定位在输入框胶囊内**，不占 flex 行：
         这一行在 390 宽下已经挤着 输入框 + 发送 + 点赞/评论，
         再塞一个 30px 的 flex 项会把输入框压到 70px 出头（探针 D 会红）。 -->
    <div class="pd-reply-field">
      <StickerPicker
        v-if="isLoggedIn"
        class="pd-reply-sticker"
        :disabled="isReplySubmitting"
        :at-limit="replyStickerAtLimit"
        :icon-size="17"
        placement="top-start"
        @insert="insertSticker"
      />
      <StickerRichInput
        v-if="isLoggedIn"
        ref="inputRef"
        class="pd-reply-input"
        :model-value="replyContent"
        :placeholder="replyToUser ? `回复 @${replyToUser}` : '说点什么'"
        :aria-label="replyToUser ? `回复 ${replyToUser}` : '说点什么'"
        :newline-on-enter="false"
        @update:model-value="emit('update:replyContent', $event)"
        @enter="emit('enter')"
        @focus="emit('focus')"
        @blur="emit('blur')"
      />
      <button
        v-else
        type="button"
        class="pd-reply-input pd-reply-input--guest"
        @click="emit('request-login')"
      >
        说点什么...
      </button>
    </div>
    <button
      v-if="isLoggedIn"
      type="button"
      class="pd-reply-send"
      :disabled="isReplySubmitting || replyCooldownSeconds > 0 || !replyContent.trim()"
      @click="emit('submit')"
    >
      {{ isReplySubmitting ? '发送中' : '发送' }}
    </button>
    <div class="pd-action-group">
      <button
        class="pd-action-btn"
        :class="{ 'is-liked': isLiked }"
        :disabled="isLikeSubmitting"
        :aria-label="isLiked ? '取消点赞' : '点赞'"
        @click="emit('toggle-like')"
      >
        <Heart
          class="action-svg"
          :size="20"
          :stroke-width="1.8"
          :fill="isLiked ? 'currentColor' : 'none'"
          aria-hidden="true"
        />
        <span class="pd-action-count">{{ likeCount }}</span>
      </button>
      <button class="pd-action-btn" aria-label="写评论" @click="emit('comment-focus')">
        <MessageCircle class="action-svg" :size="20" :stroke-width="1.8" aria-hidden="true" />
        <span class="pd-action-count">{{ commentCount }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* ── 基础形态（两种 mode 共用） ── */
.pd-actionbar {
  /* 表情按钮是绝对定位的子项（见下），需要一个定位上下文 */
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
}

/* 输入胶囊的定位上下文：表情固定在第一行左侧，与占位文字同一水平线。
   2026-12-13：原先相对整条动作栏定位（top: 6px），弹窗档栏顶有 12px padding，
   实测图标比输入框高 6px、看起来「浮在胶囊上沿」。 */
.pd-reply-field {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
}

.pd-reply-sticker {
  --sticker-ghost-size: 28px;
  position: absolute;
  left: 8px;
  top: 6px;
  z-index: 3;
}

.pd-actionbar.has-sticker .pd-reply-input {
  padding-left: 42px;
}

/* 弹窗形态：悬浮玻璃胶囊，压在评论区之上（评论从其下方滚过）。
   ⚠️ 不再参与纵向 flex 布局 —— 宿主 .pd-modal-info 是定位上下文，
   信息列底部预留 padding-bottom 给这条浮条。 */
.pd-actionbar.is-modal {
  flex: none;
  position: absolute;
  left: 24px;
  right: 24px;
  bottom: 14px;
  z-index: 5;
  padding: 8px;
  border: none;
  border-radius: var(--liquid-radius-lg, 24px);
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
  box-shadow:
    0 10px 30px rgba(15, 23, 42, 0.1),
    0 1px 0 rgba(255, 255, 255, 0.55) inset;
  backdrop-filter: var(
    --liquid-filter-sm,
    blur(var(--liquid-blur-sm)) saturate(var(--liquid-saturate))
  );
  -webkit-backdrop-filter: var(
    --liquid-filter-sm,
    blur(var(--liquid-blur-sm)) saturate(var(--liquid-saturate))
  );
}

/* 整页固定浮条：键盘弹出时以 --pd-dock-inset 抬升到键盘上沿。
   与弹窗档同一形态（悬浮胶囊、无顶边线），左右留 12px 让评论区透出来。 */
.pd-actionbar.is-page {
  position: fixed;
  left: 12px;
  right: 12px;
  bottom: calc(var(--pd-dock-inset, 0px) + 10px + env(safe-area-inset-bottom, 0px));
  z-index: 2147481200;
  align-items: center;
  padding: 8px;
  border: none;
  border-radius: var(--liquid-radius-lg, 24px);
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
  box-shadow:
    0 10px 30px rgba(15, 23, 42, 0.1),
    0 1px 0 rgba(255, 255, 255, 0.55) inset;
  backdrop-filter: var(
    --liquid-filter-sm,
    blur(var(--liquid-blur-sm)) saturate(var(--liquid-saturate))
  );
  -webkit-backdrop-filter: var(
    --liquid-filter-sm,
    blur(var(--liquid-blur-sm)) saturate(var(--liquid-saturate))
  );
}

/* 官方玻璃接管后宿主让位：本组件 scoped 的 `.pd-actionbar.is-modal/.is-page` 特异性
   是 (0,3,0)（编译后还带 [data-v]），会压过全局 `html [data-glass-engine='1'][data-glass-ready]`
   的 (0,2,1)，导致兜底白底/边框/阴影/模糊仍盖在玻璃画布上。这里用更高特异性显式让位，
   玻璃未就绪（无 data-glass-ready）时仍保留上面的 CSS 兜底。 */
html [data-glass-engine='1'][data-glass-ready].pd-actionbar.is-modal,
html [data-glass-engine='1'][data-glass-ready].pd-actionbar.is-page {
  background: transparent;
  border-color: transparent;
  box-shadow:
    0 8px 26px rgba(15, 23, 42, 0.13),
    inset 0 1px 0 rgba(255, 255, 255, 0.62);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

/* 评论输入框：高度契约见 useAutoGrowTextarea —— 上限只声明在 max-height */
.pd-reply-input {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  max-height: 132px;
  box-sizing: border-box;
  padding: 8px 16px;
  border: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
  border-radius: 20px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  color: var(--liquid-text-primary, #1d1d1f);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  display: block;
  resize: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  outline: none;
  /* ⚠️ 禁止给 min-height / height 加过渡：scrollHeight 会算上当前高度，
     过渡中途被 useAutoGrowTextarea 写回，框会永久停在半途高度。 */
  transition:
    border-color var(--duration-fast, 180ms) ease,
    background var(--duration-fast, 180ms) ease,
    border-radius var(--duration-fast, 180ms) ease;
}

.pd-reply-input:focus {
  border-color: var(--liquid-border-strong, rgba(255, 255, 255, 0.18));
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
}

.pd-reply-input--guest {
  cursor: pointer;
  text-align: left;
  font-family: inherit;
  display: flex;
  align-items: center;
}

/* 发送不给 GlassButton：官方玻璃件内部自带浅色字，压在浅玻璃上读不清。
   这里用同族配色的实心/描边胶囊，文字始终是深色。 */
.pd-reply-send {
  flex: none;
  padding: 0 16px;
  height: 40px;
  border: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.08));
  border-radius: var(--liquid-radius-pill, 999px);
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
  color: var(--liquid-text-primary, #1d1d1f);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease;
}

.pd-reply-send:hover:not(:disabled) {
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.86));
}

.pd-reply-send:disabled {
  color: color-mix(in srgb, var(--liquid-text-primary, #1d1d1f) 55%, transparent);
  cursor: default;
}

.pd-action-group {
  display: flex;
  align-items: center;
  gap: 2px;
}

.pd-action-btn {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 52px;
  padding: 4px 6px;
  border: none;
  border-radius: var(--liquid-radius-md, 16px);
  background: transparent;
  color: var(--liquid-text-primary, #1d1d1f);
  cursor: pointer;
  transition:
    color var(--duration-fast, 180ms) ease,
    background var(--duration-fast, 180ms) ease;
}

.action-svg {
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
  stroke: currentColor;
}

/* 弹窗态：图标与数字同一行（对齐小红书；原 column 实测行心差 17.6px） */
.pd-actionbar.is-modal .pd-action-btn {
  flex-direction: row;
  gap: 5px;
  min-width: 0;
  padding: 6px 8px;
}

.pd-actionbar.is-modal .pd-action-btn .action-svg {
  flex: none;
  width: 20px;
  height: 20px;
}

/* 竖屏整页底栏：图标+文字横排（Threads 式） */
@media (max-width: 1024px) {
  .pd-actionbar.is-page .pd-action-btn {
    flex-direction: row;
    gap: 6px;
    min-width: 0;
    padding: 6px 10px;
  }
}

.pd-action-btn:hover:not(:disabled) {
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  color: var(--liquid-text-primary, #1d1d1f);
}

.pd-action-btn:disabled {
  cursor: default;
}

.pd-action-btn.is-liked {
  color: #e0483f;
}

.pd-action-count {
  font-size: 11px;
  line-height: 1.2;
  max-width: 64px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 窄横屏（高度紧张）时压缩输入区 */
@media (orientation: landscape) and (min-width: 1024px) and (max-height: 700px) {
  .pd-actionbar.is-modal .pd-reply-input,
  .pd-actionbar.is-modal .pd-reply-send {
    height: 34px;
  }
}

/* 竖屏「聚焦即展开」：状态真源在宿主（isReplyExpanded），这里只消费 */
.pd-actionbar.is-expanded {
  flex-wrap: wrap;
  align-items: flex-end;
}

/* 输入框独占一行：输入框在 .pd-reply-field 内，只给它 flex-basis:100% 只会在
   字段内部占满，字段本身仍与发送按钮同行（2026-12-13 包一层定位表情后回归）。
   字段也必须整行，发送按钮才会换行靠右，符合「聚焦即展开」布局。 */
.pd-actionbar.is-expanded .pd-reply-field {
  flex: 1 0 100%;
}

.pd-actionbar.is-expanded .pd-reply-input {
  flex: 1 0 100%;
  min-height: 80px;
  border-radius: 16px;
}

.pd-actionbar.is-expanded .pd-action-group {
  display: none;
}

.pd-actionbar.is-expanded .pd-reply-send {
  margin-left: auto;
}

/* 纪念版皮肤：原规则挂在 .post-detail-page[data-anniversary-skin] 上，
   组件化后祖先选择器仍可匹配（scoped 只给最后一段加属性） */
[data-anniversary-skin='active'] .action-svg {
  width: 16px;
  height: 16px;
  filter: drop-shadow(1px 1px 0 rgba(255, 255, 255, 0.48));
  shape-rendering: crispEdges;
}
</style>
