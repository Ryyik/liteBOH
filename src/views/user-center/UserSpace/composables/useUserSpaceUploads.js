/**
 * useUserSpaceUploads — 裁剪 + 头像 / 背景 / 积分卡面上传链（2026-12-10 S0b 抽出）。
 *
 * 三处入口共用同一条链：
 *   · 头像：PostsPanel / 设置 → 个人信息 的「换头像」→ handleAvatarClick；
 *   · 主页背景：空间身份卡 → handleProfileBackgroundClick；
 *   · 积分卡面：资产面板 → 宿主转发 pick-points-card-file → handlePointsCardFileChange。
 *
 * 行为逐字照搬自 UserSpaceMain（含 10MB/12MB 上限文案、contenteditable 与压缩档位），
 * 真上传路径仍由 `tests/unit/userspace-upload-harness.test.js` + 用户真机点校验覆盖 ——
 * 无头探针验不了「真上传成功」。
 *
 * ⚠️ 积分卡面的预设/猫解锁等状态在 usePointsCard 的模块级单例里（S3-P1），
 *    这里只取上传与重置两个动作，避免与 AssetsPanel 的第二实例互相踩。
 */
import { computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { supabase } from '@/utils/supabase-client.js';
import { prepareAvatarUpload } from '@/utils/api/avatar-storage.js';
import { CLOUD_UPLOAD_MAX_IMAGE_SIZE_BYTES } from '@/utils/cloudinary-client.js';
import { useUserSpaceCrop } from './useUserSpaceCrop.js';
import { useUserSpaceProfileMedia } from './useUserSpaceProfileMedia.js';
import { usePointsCard } from './usePointsCard.js';
import { useImageCompressionLoader } from './useImageCompressionLoader.js';

const AVATAR_MAX_FILE_SIZE_BYTES = 12 * 1024 * 1024;
const SUPPORTED_AVATAR_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const PROFILE_BACKGROUND_MAX_FILE_SIZE_BYTES = CLOUD_UPLOAD_MAX_IMAGE_SIZE_BYTES;

export function useUserSpaceUploads({ userStats, dialog, showAlert, showTopNavStatus, logger }) {
  const authStore = useAuthStore();
  const { isLoggedIn, userInfo } = storeToRefs(authStore);

  const avatarUrl = computed(() => userInfo.value.avatarUrl || '');
  const profileBackgroundUrl = computed(() => userInfo.value.profileBackgroundUrl || '');
  const profileBackgroundPublicId = computed(() => userInfo.value.profileBackgroundPublicId || '');

  const {
    avatarInputRef,
    profileBackgroundInputRef,
    pointsCardInputRef,
    setAvatarInputRef,
    setProfileBackgroundInputRef,
    setPointsCardInputRef,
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
  } = useUserSpaceCrop({ profileBackgroundUrl });

  const { loadImageCompression } = useImageCompressionLoader();

  const { uploadProfileBackgroundFile, uploadToSupabase } = useUserSpaceProfileMedia({
    authStore,
    showAlert,
    showTopNavStatus,
    logger,
    profileBackgroundUrl,
    profileBackgroundPublicId,
    avatarUrl,
    isUploadingProfileBackground,
  });

  const { uploadPointsCardFile, resetPointsCardState } = usePointsCard({
    supabase,
    authStore,
    userInfo,
    userStats,
    dialog,
    showTopNavStatus,
    showAlert,
    logger,
  });

  watch(
    isLoggedIn,
    (loggedIn) => {
      if (!loggedIn) resetPointsCardState();
    },
    { immediate: true },
  );

  const openCropperFor = (file) => {
    const reader = new FileReader();
    return new Promise((resolve) => {
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  };

  const handleAvatarClick = () => {
    avatarInputRef.value?.click();
  };

  const handleProfileBackgroundClick = () => {
    if (isUploadingProfileBackground.value) return;
    profileBackgroundInputRef.value?.click();
  };

  const startCrop = async (file, purpose) => {
    const src = await openCropperFor(file);
    if (!src) {
      showAlert('error', '读取失败', '图片读取失败，请重新选择');
      return;
    }
    cropPurpose.value = purpose;
    cropImageSrc.value = src;
    showCropModal.value = true;
  };

  const handleAvatarFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!SUPPORTED_AVATAR_TYPES.has(file.type)) {
      showAlert('warning', '格式不支持', '请选择 JPG、PNG、WebP 或 GIF 图片');
      event.target.value = '';
      return;
    }

    if (file.size > AVATAR_MAX_FILE_SIZE_BYTES) {
      showAlert('warning', '图片过大', '请选择不超过 12MB 的图片');
      event.target.value = '';
      return;
    }

    void startCrop(file, 'avatar');
    event.target.value = '';
  };

  const handleProfileBackgroundFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!SUPPORTED_AVATAR_TYPES.has(file.type)) {
      showAlert('warning', '格式不支持', '请选择 JPG、PNG、WebP 或 GIF 图片');
      event.target.value = '';
      return;
    }

    if (file.size > PROFILE_BACKGROUND_MAX_FILE_SIZE_BYTES) {
      showAlert('warning', '图片过大', '请选择不超过 10MB 的图片');
      event.target.value = '';
      return;
    }

    void startCrop(file, 'profile-background');
    event.target.value = '';
  };

  const handlePointsCardFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const supportedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    if (!supportedTypes.has(file.type)) {
      showAlert('warning', '格式不支持', '请选择 JPG、PNG 或 WebP 图片');
      event.target.value = '';
      return;
    }
    if (file.size > PROFILE_BACKGROUND_MAX_FILE_SIZE_BYTES) {
      showAlert('warning', '图片过大', '请选择不超过 10MB 的图片');
      event.target.value = '';
      return;
    }

    void startCrop(file, 'points-card');
    event.target.value = '';
  };

  const handleCropConfirm = async (blob) => {
    isProcessingCrop.value = true;
    try {
      if (cropPurpose.value === 'profile-background') {
        const file = new File([blob], 'profile-background.png', { type: 'image/png' });
        const imageCompression = await loadImageCompression();
        const compressedFile = await imageCompression(file, {
          maxSizeMB: 1.2,
          maxWidthOrHeight: 1800,
          useWebWorker: true,
          fileType: 'image/webp',
        });

        const ok = await uploadProfileBackgroundFile(compressedFile);
        if (ok) {
          showCropModal.value = false;
        }
        return;
      }

      if (cropPurpose.value === 'points-card') {
        const file = new File([blob], 'points-card.png', { type: 'image/png' });
        const imageCompression = await loadImageCompression();
        const compressedFile = await imageCompression(file, {
          maxSizeMB: 1.2,
          maxWidthOrHeight: 1600,
          useWebWorker: true,
          fileType: 'image/webp',
        });

        const ok = await uploadPointsCardFile(compressedFile);
        if (ok) showCropModal.value = false;
        return;
      }

      const file = new File([blob], 'avatar.png', { type: 'image/png' });
      // 头像档位（512px webp）与背景/卡面档位不同源，见 utils/api/avatar-storage.js
      const compressedFile = await prepareAvatarUpload(file);

      await uploadToSupabase(compressedFile);
      showCropModal.value = false;
    } catch (error) {
      logger.error('user-space', '裁切处理失败:', error);
      const targetLabel =
        cropPurpose.value === 'profile-background'
          ? '背景'
          : cropPurpose.value === 'points-card'
            ? '积分卡面'
            : '头像';
      showAlert('error', '处理失败', `${targetLabel}裁切出错，请重试`);
    } finally {
      isProcessingCrop.value = false;
    }
  };

  return {
    avatarUrl,
    profileBackgroundUrl,
    profileBackgroundPublicId,
    avatarInputRef,
    profileBackgroundInputRef,
    pointsCardInputRef,
    setAvatarInputRef,
    setProfileBackgroundInputRef,
    setPointsCardInputRef,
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
    handleAvatarClick,
    handleProfileBackgroundClick,
    handleAvatarFileChange,
    handleProfileBackgroundFileChange,
    handlePointsCardFileChange,
    handleCropConfirm,
  };
}
