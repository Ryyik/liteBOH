<template>
  <BohModal
    :model-value="visible"
    :title="title"
    :max-width="modalMaxWidth"
    max-height="90dvh"
    :close-on-backdrop="!isBusy"
    @close="requestClose"
  >
    <div class="crop-body">
      <div
        class="cropper-container"
        :class="{ 'free-crop': !aspectRatio }"
        :style="cropperContainerStyle"
        role="group"
        aria-label="裁切区域"
      >
        <Cropper
          ref="cropperRef"
          class="cropper"
          :src="imageSrc"
          :stencil-props="stencilProps"
          :stencil-component="stencilComponent"
          image-restriction="none"
        />
      </div>

      <div class="crop-hint">
        <p>{{ hint }}</p>
        <p class="sub-hint">{{ subHint }}</p>
      </div>
    </div>

    <template #footer>
      <BohButton variant="primary" :loading="isBusy" @click="confirmCrop">
        {{ isBusy ? '处理中...' : '确定' }}
      </BohButton>
    </template>
  </BohModal>
</template>

<script setup>
import { computed, ref } from 'vue';
import { Cropper, CircleStencil, RectangleStencil } from 'vue-advanced-cropper';
import 'vue-advanced-cropper/dist/style.css';
import BohModal from '@/components/ui/BohModal.vue';
import BohButton from '@/components/ui/BohButton.vue';

/**
 * 头像 / 封面 / 商品主图共用的裁切弹窗。
 *
 * 外壳交给全站唯一弹窗壳 BohModal（plans/045）：Teleport / 玻璃遮罩 / 滚锁 /
 * 焦点陷阱与归还 / Esc / 窄屏 Sheet 都由壳承担。本组件只保留裁切内容、导出与
 * 关闭语义；loading（含导出中的短暂窗口）期间所有关闭路径一律被 requestClose
 * 拦下，避免半截上传被踢出。
 */
const props = defineProps({
  visible: Boolean,
  imageSrc: String,
  loading: Boolean,
  title: {
    type: String,
    default: '裁切头像',
  },
  hint: {
    type: String,
    default: '拖动以调整位置，缩放以改变大小',
  },
  subHint: {
    type: String,
    default: '裁切后的效果将作为您的新头像',
  },
  aspectRatio: {
    type: Number,
    default: null,
  },
  shape: {
    type: String,
    default: 'circle',
  },
  outputType: {
    type: String,
    default: 'image/png',
  },
  outputQuality: {
    type: Number,
    default: 1,
  },
});

const emit = defineEmits(['update:visible', 'confirm', 'cancel']);

const cropperRef = ref(null);
const isExporting = ref(false);
const isBusy = computed(() => props.loading || isExporting.value);
const isCircleCrop = computed(() => props.shape === 'circle');
const isWideCrop = computed(() => Number(props.aspectRatio || 0) > 1.5);
const modalMaxWidth = computed(() => (isWideCrop.value ? '760px' : '480px'));
const stencilComponent = computed(() => (isCircleCrop.value ? CircleStencil : RectangleStencil));
const stencilClass = computed(() => (isCircleCrop.value ? 'circle-stencil' : 'rectangle-stencil'));

// 自由裁切时传 null 给 vue-advanced-cropper，裁切框宽高比不固定
const stencilProps = computed(() => ({
  aspectRatio: props.aspectRatio ?? null,
  class: stencilClass.value,
}));

// 裁切容器样式：固定比例时用 aspect-ratio，自由裁切时用固定高度
const cropperContainerStyle = computed(() => {
  if (props.aspectRatio) {
    return { '--cropper-aspect-ratio': String(props.aspectRatio) };
  }
  return {};
});

const confirmCrop = () => {
  if (isBusy.value) return;
  const cropper = cropperRef.value;
  if (!cropper) return;
  const result = cropper.getResult();
  const canvas = result?.canvas;
  if (!canvas) {
    console.error('裁切失败: 无法获取 canvas');
    return;
  }
  isExporting.value = true;
  canvas.toBlob(
    (blob) => {
      isExporting.value = false;
      if (blob) {
        emit('confirm', blob);
      } else {
        console.error('裁切失败: 无法生成 blob');
      }
    },
    props.outputType,
    props.outputQuality,
  );
};

const requestClose = () => {
  if (isBusy.value) return;
  emit('update:visible', false);
  emit('cancel');
};
</script>

<style scoped>
.crop-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 4px 0 8px;
}

.cropper-container {
  width: 100%;
  aspect-ratio: var(--cropper-aspect-ratio, 1);
  background: var(--boh-media-stage-bg);
  border-radius: var(--liquid-radius-md);
  overflow: hidden;
  margin-bottom: 16px;
  box-shadow: inset 0 0 20px rgba(0, 0, 0, 0.1);
  touch-action: none;
}

/* 自由裁切模式：不固定容器比例，给一个合理的固定高度 */
.cropper-container.free-crop {
  aspect-ratio: auto;
  height: clamp(320px, 56vh, 560px);
}

.cropper {
  width: 100%;
  height: 100%;
}

.crop-hint {
  text-align: center;
}

.crop-hint p {
  margin: 0;
  font-size: 15px;
  color: var(--liquid-text-primary);
  font-weight: 500;
}

.crop-hint .sub-hint {
  margin-top: 4px;
  font-size: 13px;
  color: var(--liquid-text-secondary);
  font-weight: 400;
}

/* 覆盖 vue-advanced-cropper 默认样式：照片上的白边 + 深色遮罩不随亮暗主题翻转 */
:deep(.circle-stencil) {
  border: 2px solid #fff;
  box-shadow: 0 0 0 1000px rgba(0, 0, 0, 0.6);
}

:deep(.rectangle-stencil) {
  border: 2px solid #fff;
  box-shadow: 0 0 0 1000px rgba(0, 0, 0, 0.58);
}
</style>
