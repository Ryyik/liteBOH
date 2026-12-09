/**
 * useUserSpaceProfileMedia — 头像 / 个人卡片背景 的上传编排（P3 从 UserSpaceMain 抽出）。
 *
 * 函数体**逐字照搬**自 UserSpaceMain（仅把闭包依赖改为入参），行为由
 * `tests/unit/userspace-upload-harness.test.js` 锁定（上传→写库→清旧图→提示/补偿）。
 *
 * 依赖：
 *   authStore（updateUserProfile）、showAlert、showTopNavStatus、logger；
 *   profileBackgroundUrl / profileBackgroundPublicId / avatarUrl（computed refs）；
 *   isUploadingProfileBackground（来自 useUserSpaceCrop 的 ref）。
 * 积分卡面上传（uploadPointsCardFile）仍留在 UserSpaceMain（与 assets/配额耦合），不入此处。
 *
 * ⚠️ 无头/假登录验不了「真上传成功」（需真 token + 真图；且会改真实头像/背景）——
 *    故真上传路径靠上面的单元 harness + 用户真机点校验，此处不做真会话直传。
 */
import {
  uploadImageToCloudinary,
  deleteCloudinaryAssetsByPublicIds,
  extractCloudinaryPublicIdFromUrl,
} from '@/utils/cloudinary-client.js';
import { uploadAvatarFile, removeAvatarByUrl } from '@/utils/api/avatar-storage.js';
import { updateProfileAvatar } from '@/utils/api/profile-api.js';
import { supabase } from '@/utils/supabase-client.js';

export function useUserSpaceProfileMedia({
  authStore,
  showAlert,
  showTopNavStatus,
  logger,
  profileBackgroundUrl,
  profileBackgroundPublicId,
  avatarUrl,
  isUploadingProfileBackground,
}) {
  const cleanupCloudinaryProfileBackground = async (publicId, fallbackUrl = '') => {
    const safePublicId = String(publicId || extractCloudinaryPublicIdFromUrl(fallbackUrl)).trim();
    if (!safePublicId) return { ok: true };

    return deleteCloudinaryAssetsByPublicIds([safePublicId]);
  };

  const uploadProfileBackgroundFile = async (file) => {
    const oldBackgroundUrl = profileBackgroundUrl.value;
    const oldBackgroundPublicId = profileBackgroundPublicId.value;
    let uploaded = null;
    isUploadingProfileBackground.value = true;

    try {
      uploaded = await uploadImageToCloudinary(file);
      const result = await authStore.updateUserProfile({
        profile_background_url: uploaded.url,
        profile_background_public_id: uploaded.publicId,
      });

      if (!result.success) {
        throw new Error(result.message || '保存背景失败');
      }

      const oldPublicId = String(
        oldBackgroundPublicId || extractCloudinaryPublicIdFromUrl(oldBackgroundUrl),
      ).trim();
      const newPublicId = String(uploaded.publicId || '').trim();
      if (oldPublicId && oldPublicId !== newPublicId) {
        const cleanupResult = await cleanupCloudinaryProfileBackground(
          oldPublicId,
          oldBackgroundUrl,
        );
        if (!cleanupResult.ok) {
          logger.warn('user-space', '清理旧个人卡片背景失败:', cleanupResult.error);
          showAlert(
            'warning',
            '背景已更新',
            cleanupResult.error?.message || '旧背景图云端清理失败，请稍后重试',
          );
          return true;
        }
      }

      showTopNavStatus({
        title: '背景已更新',
        message: '个人卡片背景已更换',
        icon: 'success',
        type: 'success',
        actionLabel: '查看',
        actionTab: 'posts',
        durationMs: 4200,
      });
      return true;
    } catch (error) {
      logger.error('user-space', '个人卡片背景上传失败:', error);
      if (uploaded?.publicId) {
        const cleanupResult = await cleanupCloudinaryProfileBackground(
          uploaded.publicId,
          uploaded.url,
        );
        if (!cleanupResult.ok) {
          logger.warn('user-space', '清理未保存的新背景失败:', cleanupResult.error);
        }
      }
      showAlert('error', '上传失败', error.message || '背景上传过程出错');
      return false;
    } finally {
      isUploadingProfileBackground.value = false;
    }
  };

  const uploadToSupabase = async (file) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        showAlert('error', '上传失败', '请先登录');
        return;
      }

      const oldAvatarUrl = avatarUrl.value;

      // 上传新头像（路径 / 破缓存参数 / bucket 约定见 utils/api/avatar-storage.js）
      const { url: finalUrl, filePath } = await uploadAvatarFile(file, user.id);
      await updateProfileAvatar(user.id, finalUrl);

      // 清理旧头像文件（非致命：失败只告警，不影响本次更新）
      const cleanupError = await removeAvatarByUrl(oldAvatarUrl, { exclude: filePath });
      if (cleanupError) logger.warn('user-space', '清理旧头像失败 (非致命错误):', cleanupError);

      await authStore.updateUserProfile({ avatar_url: finalUrl });

      showTopNavStatus({
        title: '头像已更新',
        message: '新的头像已经同步',
        icon: 'success',
        type: 'success',
        actionLabel: '查看',
        actionTab: 'posts',
        durationMs: 4200,
      });
    } catch (error) {
      logger.error('user-space', '上传到 Supabase 失败:', error);
      showAlert('error', '上传失败', error.message || '上传过程出错');
    }
  };

  return { uploadProfileBackgroundFile, uploadToSupabase };
}
