<template>
  <BohModal :model-value="show" title="发布新动态" max-width="600px" @close="$emit('close')">
    <div class="post-create-body">
      <input
        v-model="postTitle"
        placeholder="输入标题 (可选)"
        class="post-title-input"
        maxlength="100"
      />
      <textarea
        v-model="postContent"
        placeholder="有什么新鲜事想分享？"
        rows="6"
        maxlength="1000"
        class="post-textarea-large"
      ></textarea>
      <div class="post-modal-footer">
        <span class="char-count">{{ postContent.length }}/1000</span>
      </div>
    </div>
    <template #footer>
      <BohButton
        variant="primary"
        :loading="submitting"
        :disabled="!postContent.trim() || submitting"
        @click="handleSubmit"
      >
        {{ submitting ? '发布中...' : '发布' }}
      </BohButton>
    </template>
  </BohModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import BohModal from '@/components/ui/BohModal.vue';
import BohButton from '@/components/ui/BohButton.vue';

const props = defineProps({
  show: {
    type: Boolean,
    default: false,
  },
  submitting: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['close', 'submit']);

const postTitle = ref('');
const postContent = ref('');

const handleSubmit = () => {
  if (!postContent.value.trim()) return;
  emit('submit', postTitle.value.trim(), postContent.value.trim());
};

// 弹窗关闭时清空表单
watch(
  () => props.show,
  (newVal) => {
    if (!newVal) {
      postTitle.value = '';
      postContent.value = '';
    }
  },
);
</script>

<style scoped>
/* 壳在 BohModal（遮罩/滚锁/Esc/焦点陷阱/Sheet 归壳），这里只留内容件 */
.post-create-body {
  padding: 4px 0 8px;
}

.post-title-input {
  width: 100%;
  padding: 12px 0;
  border: none;
  border-bottom: 1px solid var(--liquid-border-hairline, #eff3f4);
  font-size: 18px;
  font-weight: 700;
  outline: none;
  margin-bottom: 12px;
  background: transparent;
  color: var(--liquid-text-primary, #1d1d1f);
}

.post-title-input::placeholder {
  color: var(--liquid-text-tertiary, #536471);
  font-weight: 500;
}

.post-textarea-large {
  width: 100%;
  border: none;
  padding: 20px 0;
  font-size: 18px;
  line-height: 1.5;
  resize: none;
  outline: none;
  min-height: 200px;
  background: transparent;
  color: var(--liquid-text-primary, #1d1d1f);
}

.post-modal-footer {
  padding: 12px 0 0;
  border-top: 1px solid var(--liquid-border-hairline, #eff3f4);
  display: flex;
  justify-content: flex-end;
}

.char-count {
  text-align: right;
  font-size: 13px;
  color: var(--liquid-text-tertiary, #536471);
  margin-top: 2px;
}
</style>
