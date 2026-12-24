<template>
  <!-- 协议弹窗 — 复用注册流程的 AgreementModal -->
  <AgreementModal :visible="visible" :title="title" @update:visible="handleUpdateVisible">
    <div v-html="safeContent"></div>
  </AgreementModal>
</template>

<script setup>
import { computed } from 'vue';
import DOMPurify from '@/utils/dompurify.js';
import AgreementModal from '@/components/AgreementModal.vue';
import { userAgreementContent, privacyPolicyContent } from '@/data/agreementData.js';

const props = defineProps({
  visible: {
    type: Boolean,
    default: false,
  },
  title: {
    type: String,
    default: '用户协议',
  },
  agreementType: {
    type: String,
    default: 'user',
  },
});

const emit = defineEmits(['update:visible']);

const safeContent = computed(() => {
  const rawContent = props.agreementType === 'user' ? userAgreementContent : privacyPolicyContent;
  // 安全约束：v-html 内容必须经 DOMPurify 消毒
  return DOMPurify.sanitize(rawContent);
});

const handleUpdateVisible = (nextVisible) => {
  emit('update:visible', nextVisible);
};
</script>
