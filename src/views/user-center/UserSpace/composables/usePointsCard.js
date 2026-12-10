/**
 * usePointsCard — 积分卡面预设/兑换的全套逻辑（P3 从 UserSpaceMain 抽出）。
 * 采用「refs 留在主文件、只抽函数」：composable 收 refs+依赖作入参，返回函数，避免 ref 位移/TDZ。
 * 函数体逐字照搬（含写库→回滚/补偿→刷新失败的既有编排）；核心三条由
 * tests/unit/points-card-preset-regression.test.js 的 compileHandler 锁定。
 */
import { ref } from 'vue';

import {
  uploadImageToCloudinary,
  markCloudinaryUploadsClaimed,
  deleteCloudinaryAssetsByPublicIds,
  extractCloudinaryPublicIdFromUrl,
} from '@/utils/cloudinary-client.js';

const pointsCardState = {
  isUploadingPointsCard: ref(false),
  isRedeemingPointsCardCats: ref(false),
  isPointsCardCatsUnlocked: ref(false),
  pointsCardPresets: ref([]),
  isPointsCardPresetsLoading: ref(false),
  pointsCardPresetQuota: ref({ capacity: 3, currentCount: 0, tierCode: 'free', canAdd: true }),
  isPointsCardPresetQuotaLoading: ref(false),
};

export function usePointsCard({
  supabase,
  authStore,
  userInfo,
  userStats,
  dialog,
  showTopNavStatus,
  showAlert,
  logger,
}) {
  const {
    isUploadingPointsCard,
    isRedeemingPointsCardCats,
    isPointsCardCatsUnlocked,
    pointsCardPresets,
    isPointsCardPresetsLoading,
    pointsCardPresetQuota,
    isPointsCardPresetQuotaLoading,
  } = pointsCardState;
  const cleanupCloudinaryPointsCard = async (publicId, fallbackUrl = '') => {
    const safePublicId = String(publicId || extractCloudinaryPublicIdFromUrl(fallbackUrl)).trim();
    if (!safePublicId) return { ok: true };
    return deleteCloudinaryAssetsByPublicIds([safePublicId]);
  };

  const normalizePointsCardPreset = (preset = {}) => ({
    id: String(preset.id || '').trim(),
    imageUrl: String(preset.image_url || preset.imageUrl || '').trim(),
    imagePublicId: String(preset.image_public_id || preset.imagePublicId || '').trim(),
    createdAt: String(preset.created_at || preset.createdAt || ''),
    lastUsedAt: String(preset.last_used_at || preset.lastUsedAt || ''),
  });

  const normalizePointsCardPresetQuota = (quota = {}) => ({
    capacity: Math.max(3, Number(quota.capacity || 3) || 3),
    currentCount: Math.max(0, Number(quota.current_count ?? quota.currentCount ?? 0) || 0),
    tierCode:
      String(quota.tier_code || quota.tierCode || 'free')
        .trim()
        .toLowerCase() || 'free',
    canAdd: Boolean(quota.can_add ?? quota.canAdd),
  });

  const loadPointsCardPresetQuota = async () => {
    if (!userInfo.value?.id || isPointsCardPresetQuotaLoading.value)
      return pointsCardPresetQuota.value;
    isPointsCardPresetQuotaLoading.value = true;
    try {
      const { data, error } = await supabase.rpc('get_points_card_preset_quota');
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.message || '读取卡面容量失败');
      pointsCardPresetQuota.value = normalizePointsCardPresetQuota(data);
      return pointsCardPresetQuota.value;
    } catch (error) {
      logger.error('user-space', '加载积分卡面容量失败:', error);
      return pointsCardPresetQuota.value;
    } finally {
      isPointsCardPresetQuotaLoading.value = false;
    }
  };

  const loadPointsCardPresets = async () => {
    if (!userInfo.value?.id || isPointsCardPresetsLoading.value) return;
    isPointsCardPresetsLoading.value = true;
    try {
      const { data, error } = await supabase
        .from('points_card_presets')
        .select('id, image_url, image_public_id, created_at, last_used_at')
        .eq('user_id', userInfo.value.id)
        .eq('purge_state', 'active')
        .order('created_at', { ascending: false });
      if (error) throw error;
      pointsCardPresets.value = (data || [])
        .map(normalizePointsCardPreset)
        .filter((preset) => preset.id && preset.imageUrl);
    } catch (error) {
      logger.error('user-space', '加载积分卡面预设失败:', error);
      pointsCardPresets.value = [];
    } finally {
      isPointsCardPresetsLoading.value = false;
    }
  };

  const loadPointsCardCatsUnlock = async () => {
    if (!userInfo.value?.id) return;
    try {
      const { data, error } = await supabase
        .from('points_card_cats_unlocks')
        .select('user_id')
        .eq('user_id', userInfo.value.id)
        .maybeSingle();
      if (error) throw error;
      isPointsCardCatsUnlocked.value = Boolean(data?.user_id);
    } catch (error) {
      logger.error('user-space', '加载小猫卡面兑换状态失败:', error);
      isPointsCardCatsUnlocked.value = false;
    }
  };

  const loadPointsCardData = () => {
    void loadPointsCardPresets();
    void loadPointsCardPresetQuota();
    void loadPointsCardCatsUnlock();
  };

  const uploadPointsCardFile = async (file) => {
    let uploaded = null;
    let createdPreset = null;
    let committed = false;
    isUploadingPointsCard.value = true;
    try {
      const quota = await loadPointsCardPresetQuota();
      if (!quota.canAdd) {
        showTopNavStatus({
          title: '卡面已达上限',
          message: `当前会员最多保存 ${quota.capacity} 张自定义卡面`,
          icon: 'warning',
          type: 'warning',
          durationMs: 3600,
        });
        return false;
      }

      uploaded = await uploadImageToCloudinary(file, {
        pendingSource: 'points-card',
        folder: 'boh-points-cards',
      });
      const { data, error } = await supabase.rpc('create_points_card_preset', {
        p_image_url: uploaded.url,
        p_image_public_id: uploaded.publicId || null,
      });
      if (error) throw error;
      if (!data?.ok) {
        if (data?.message === 'PRESET_CAPACITY_REACHED') {
          await loadPointsCardPresetQuota();
        }
        throw new Error(
          data?.message === 'PRESET_CAPACITY_REACHED'
            ? `当前会员最多保存 ${pointsCardPresetQuota.value.capacity} 张自定义卡面`
            : data?.message || '保存卡面失败',
        );
      }
      createdPreset = normalizePointsCardPreset(data.preset || {});

      const { data: useResult, error: useError } = await supabase.rpc('use_points_card_preset', {
        p_preset_id: createdPreset.id,
      });
      if (useError) throw useError;
      if (!useResult?.ok) throw new Error(useResult?.message || '应用卡面失败');

      // 两个写 RPC 都已成功即提交完成；后续刷新/台账失败不能回滚云端事实。
      committed = true;
      Object.assign(authStore.userInfo, {
        pointsCardSkin: 'custom',
        pointsCardImageUrl: createdPreset.imageUrl,
        pointsCardImagePublicId: createdPreset.imagePublicId,
      });
      pointsCardPresets.value = [
        createdPreset,
        ...pointsCardPresets.value.filter((preset) => preset.id !== createdPreset.id),
      ];
      await markCloudinaryUploadsClaimed([uploaded.publicId]);
      await authStore.refreshCurrentUserProfile({ force: true });
      await loadPointsCardPresetQuota();
      showTopNavStatus({
        title: '卡面已添加',
        message: '已保存为自定义卡面预设',
        icon: 'success',
        type: 'success',
        durationMs: 3600,
      });
      return true;
    } catch (error) {
      logger.error('user-space', '积分卡面上传失败:', error);
      if (committed) {
        showTopNavStatus({
          title: '已保存，刷新失败',
          message: '云端卡面已更新，请稍后重试刷新',
          icon: 'warning',
          type: 'warning',
          durationMs: 4200,
        });
        return true;
      }
      if (uploaded?.publicId) await cleanupCloudinaryPointsCard(uploaded.publicId, uploaded.url);
      if (createdPreset?.id) {
        await supabase.rpc('delete_points_card_preset', { p_preset_id: createdPreset.id });
      }
      showAlert('error', '上传失败', error.message || '卡面上传过程出错');
      return false;
    } finally {
      isUploadingPointsCard.value = false;
    }
  };

  const selectPointsCardPreset = async (presetId) => {
    const preset = pointsCardPresets.value.find((item) => item.id === String(presetId || ''));
    if (!preset) return;
    const { data, error } = await supabase.rpc('use_points_card_preset', {
      p_preset_id: preset.id,
    });
    if (error || !data?.ok) {
      showTopNavStatus({ title: '切换自定义卡面失败，请重试', icon: 'warning' });
      return;
    }
    Object.assign(authStore.userInfo, {
      pointsCardSkin: 'custom',
      pointsCardImageUrl: preset.imageUrl,
      pointsCardImagePublicId: preset.imagePublicId,
    });
    preset.lastUsedAt = new Date().toISOString();
    try {
      await authStore.refreshCurrentUserProfile({ force: true });
    } catch (error) {
      logger.warn('user-space', '卡面已应用但资料刷新失败:', error);
      showTopNavStatus({
        title: '已应用，刷新失败',
        message: '所选卡面已在云端生效，请稍后重试刷新',
        icon: 'warning',
        type: 'warning',
        durationMs: 4200,
      });
      return;
    }
    showTopNavStatus({
      title: '卡面已应用',
      message: '已切换到所选自定义卡面',
      icon: 'success',
      type: 'success',
      durationMs: 2800,
    });
  };

  const setPointsCardSkin = async (skin) => {
    if (!['blank', 'cats'].includes(String(skin))) return;
    if (skin === 'cats' && !isPointsCardCatsUnlocked.value) {
      await redeemPointsCardCats();
      return;
    }
    const result = await authStore.updateUserProfile({ points_card_skin: skin });
    if (!result.success) {
      showTopNavStatus({ title: '卡片皮肤更新失败，请重试', icon: 'warning' });
      return;
    }
    showTopNavStatus({
      title: '皮肤已应用',
      message: skin === 'cats' ? '小猫卡面已启用' : '已切换为空白卡',
      icon: 'success',
      type: 'success',
      durationMs: 2800,
    });
  };

  const redeemPointsCardCats = async () => {
    if (isRedeemingPointsCardCats.value) return;
    if (isPointsCardCatsUnlocked.value) {
      await setPointsCardSkin('cats');
      return;
    }

    let confirmed = false;
    try {
      confirmed = await dialog.confirm({
        title: '兑换全员小猫卡面',
        message: `将扣除 3 积分（当前 ${Math.max(0, Number(userInfo.value.points) || 0)} 积分）。兑换后会永久同步到你的账户，是否确认兑换？`,
        tone: 'default',
        confirmText: '确认兑换',
        cancelText: '暂不兑换',
      });
    } catch (error) {
      logger.warn('user-space', '积分卡兑换确认弹窗未打开:', error);
      showTopNavStatus({ title: '请先完成当前操作后再兑换卡面', icon: 'warning' });
      return;
    }
    if (!confirmed) return;

    isRedeemingPointsCardCats.value = true;
    let committed = false;
    try {
      const { data, error } = await supabase.rpc('redeem_points_card_cats');
      if (error) throw error;
      if (!data?.ok) {
        if (data?.message === 'INSUFFICIENT_POINTS') {
          showTopNavStatus({
            title: '积分不足',
            message: `兑换全员小猫还需 ${Math.max(0, Number(data.required_points || 3) - Number(data.current_points || 0))} 积分`,
            icon: 'warning',
            type: 'warning',
            durationMs: 3600,
          });
          return;
        }
        throw new Error(data?.message || '兑换失败');
      }

      committed = true;
      userInfo.value.points = Number(data.current_points ?? userInfo.value.points) || 0;
      authStore.userInfo.pointsCardSkin = 'cats';
      userStats.points = userInfo.value.points;
      isPointsCardCatsUnlocked.value = true;
      try {
        await authStore.refreshCurrentUserProfile({ force: true });
      } catch (refreshError) {
        logger.warn('user-space', '小猫卡面已兑换但资料刷新失败:', refreshError);
        showTopNavStatus({
          title: '兑换成功，刷新失败',
          message: '权益与积分已在云端更新，请稍后重试刷新',
          icon: 'warning',
          type: 'warning',
          durationMs: 4200,
        });
        return;
      }
      showTopNavStatus({
        title: data.already_unlocked ? '小猫卡面已启用' : '兑换成功',
        message: data.already_unlocked ? '全员小猫卡面已应用' : '已扣除 3 积分并同步到云端',
        icon: 'success',
        type: 'success',
        durationMs: 3600,
      });
    } catch (error) {
      logger.error('user-space', '兑换全员小猫卡面失败:', error);
      if (committed) {
        showTopNavStatus({
          title: '兑换成功，刷新失败',
          message: '权益与积分已在云端更新，请稍后重试刷新',
          icon: 'warning',
          type: 'warning',
          durationMs: 4200,
        });
        return;
      }
      showAlert('error', '兑换失败', error.message || '暂时无法兑换小猫卡面，请稍后重试');
    } finally {
      isRedeemingPointsCardCats.value = false;
    }
  };

  const deletePointsCardPreset = async (presetId) => {
    // 按对象 id 定位（不是按图片/同名）：同图或同名预设不能串项。
    const presetIndex = pointsCardPresets.value.findIndex(
      (item) => item.id === String(presetId || ''),
    );
    if (presetIndex < 0) return;
    const preset = pointsCardPresets.value[presetIndex];
    // 当前使用状态按对象身份判定：优先比 imagePublicId（同一张图多次上传也不同），
    // 缺 publicId 时再退回比 imageUrl，避免「图一样的两张预设都显示在用」。
    const current = authStore.userInfo || {};
    const isCurrentPreset =
      current.pointsCardSkin === 'custom' &&
      (preset.imagePublicId
        ? current.pointsCardImagePublicId === preset.imagePublicId
        : current.pointsCardImageUrl === preset.imageUrl);
    const presetLabel = `第 ${presetIndex + 1} 张自定义卡面${isCurrentPreset ? '（当前使用中）' : ''}`;
    const confirmed = await dialog
      .confirm({
        title: '删除自定义卡面',
        message: `确认删除${presetLabel}？删除后无法恢复；${isCurrentPreset ? '当前卡面将切回空白卡，' : ''}云端图片也会清理。`,
        tone: 'danger',
        confirmText: '确认删除',
        cancelText: '保留卡面',
      })
      .catch(() => false);
    if (!confirmed) return;

    const { data, error } = await supabase.rpc('delete_points_card_preset', {
      p_preset_id: preset.id,
    });
    if (error || !data?.ok) {
      logger.error('user-space', '删除积分卡面预设失败:', error || data?.message);
      showTopNavStatus({ title: '删除自定义卡面失败，请重试', icon: 'warning' });
      return;
    }
    await authStore.refreshCurrentUserProfile({ force: true });
    pointsCardPresets.value = pointsCardPresets.value.filter((item) => item.id !== preset.id);
    await loadPointsCardPresetQuota();

    const publicId = String(
      data?.image_public_id ||
        preset.imagePublicId ||
        extractCloudinaryPublicIdFromUrl(data?.image_url || preset.imageUrl),
    ).trim();
    const imageUrl = String(data?.image_url || preset.imageUrl || '').trim();
    // The database has recorded ownership before removing the preset, so a
    // transient cleanup failure cannot block the user's delete action.
    void cleanupCloudinaryPointsCard(publicId, imageUrl).then((cleanupResult) => {
      if (!cleanupResult.ok) {
        logger.warn('user-space', '积分卡面已删除，但云端素材清理稍后重试:', cleanupResult.error);
      }
    });

    showTopNavStatus({
      title: data.was_current ? '当前卡面已删除' : '卡面预设已删除',
      message: data.was_current ? '已切换为空白卡' : '其余预设不受影响',
      icon: 'success',
      type: 'success',
      durationMs: 2800,
    });
  };

  const resetPointsCardState = () => {
    pointsCardPresetQuota.value = { capacity: 3, currentCount: 0, tierCode: 'free', canAdd: true };
    pointsCardPresets.value = [];
    isPointsCardCatsUnlocked.value = false;
    isPointsCardPresetsLoading.value = false;
    isPointsCardPresetQuotaLoading.value = false;
    isRedeemingPointsCardCats.value = false;
    isUploadingPointsCard.value = false;
  };

  return {
    uploadPointsCardFile,
    selectPointsCardPreset,
    setPointsCardSkin,
    redeemPointsCardCats,
    deletePointsCardPreset,
    loadPointsCardData,
    resetPointsCardState,
    isUploadingPointsCard,
    isRedeemingPointsCardCats,
    isPointsCardCatsUnlocked,
    pointsCardPresets,
    isPointsCardPresetsLoading,
    pointsCardPresetQuota,
    isPointsCardPresetQuotaLoading,
  };
}
