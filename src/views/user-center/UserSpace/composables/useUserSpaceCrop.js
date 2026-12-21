/**
 * useUserSpaceCrop — 头像 / 个人卡片背景 / 积分卡面 的「裁剪态 + 展示派生」。
 *
 * 从 UserSpaceMain 抽出的**纯 state / 纯派生**子集（无上传副作用）：
 *   · 三个隐藏 file input 的 ref、裁切浮层的状态 ref；
 *   · 裁切浮层按 cropPurpose 派生的标题/形状/比例/提示；
 *   · profileCoverStyle（个人卡片背景 CSS）+ escapeCssUrl。
 *
 * 真正的上传链（cloudinary / authStore / points-card）**仍留在 UserSpaceMain**，
 * 它们通过本 composable 返回的同名 ref 工作（cropPurpose / isProcessingCrop / inputs 等）。
 * 抽出后 God 组件少 ~70 行纯逻辑，模板与交互处理器靠同名解构保持不变。
 */
import { computed, ref } from 'vue';
import { getCloudinaryDisplayUrl } from '@/utils/cloudinary-client.js';

const BACKGROUND_CROP_ASPECT_RATIO = 3;

export function useUserSpaceCrop({ profileBackgroundUrl }) {
  const avatarInputRef = ref(null);
  const profileBackgroundInputRef = ref(null);
  const pointsCardInputRef = ref(null);
  const showCropModal = ref(false);
  const cropImageSrc = ref('');
  const cropPurpose = ref('avatar');
  const isProcessingCrop = ref(false);
  const isUploadingProfileBackground = ref(false);

  const cropModalAspectRatio = computed(() =>
    cropPurpose.value === 'profile-background'
      ? BACKGROUND_CROP_ASPECT_RATIO
      : cropPurpose.value === 'points-card'
        ? null
        : 1,
  );
  const cropModalShape = computed(() =>
    ['profile-background', 'points-card'].includes(cropPurpose.value) ? 'rectangle' : 'circle',
  );
  const cropModalTitle = computed(() =>
    cropPurpose.value === 'profile-background'
      ? '裁切背景'
      : cropPurpose.value === 'points-card'
        ? '裁切积分卡面'
        : '裁切头像',
  );
  const cropModalHint = computed(() =>
    cropPurpose.value === 'profile-background'
      ? '拖动图片来选择个人卡片背景的显示范围'
      : cropPurpose.value === 'points-card'
        ? '拖动图片，并按需调整裁切框的宽高和显示范围'
        : '拖动以调整位置，缩放以改变大小',
  );
  const cropModalSubHint = computed(() =>
    cropPurpose.value === 'profile-background'
      ? '裁切后的横幅会作为个人卡片背景'
      : cropPurpose.value === 'points-card'
        ? '积分卡会自动适配你的自定义卡面'
        : '裁切后的效果将作为您的新头像',
  );

  const escapeCssUrl = (url = '') =>
    String(url || '')
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');

  const profileCoverStyle = computed(() => {
    const displayUrl = getCloudinaryDisplayUrl(profileBackgroundUrl.value);
    if (!displayUrl) return {};
    return {
      backgroundImage: [
        'linear-gradient(180deg, rgba(15, 23, 42, 0.24), rgba(15, 23, 42, 0.02))',
        `url("${escapeCssUrl(displayUrl)}")`,
      ].join(', '),
    };
  });

  /* ⚠️ Vue 模板会自动解包顶层 ref：`:avatar-input-ref="avatarInputRef"` 传过去的是
     当前元素（挂载时为 null），不是 ref 对象 —— 壳里的 `:ref` 拿到 null 就永远绑不上
     隐藏 input（2026-12-18 报障「设置里点换头像没反应」的根因）。函数 ref 不过模板
     解包，壳以 `:ref="props.setAvatarInputRef"` 调用即可把元素写回这里的 ref。 */
  const bindRef = (target) => (el) => {
    target.value = el;
  };

  return {
    avatarInputRef,
    profileBackgroundInputRef,
    pointsCardInputRef,
    setAvatarInputRef: bindRef(avatarInputRef),
    setProfileBackgroundInputRef: bindRef(profileBackgroundInputRef),
    setPointsCardInputRef: bindRef(pointsCardInputRef),
    showCropModal,
    cropImageSrc,
    cropPurpose,
    isProcessingCrop,
    isUploadingProfileBackground,
    cropModalAspectRatio,
    cropModalShape,
    cropModalTitle,
    cropModalHint,
    cropModalSubHint,
    profileCoverStyle,
  };
}
