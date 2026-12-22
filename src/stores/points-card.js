/**
 * points-card — 积分卡面预设 / 小猫卡面兑换的共享状态（2026-12-22 从 usePointsCard 的模块级单例迁入 pinia）。
 *
 * 所有权：AssetsPanel 两实例（资产 tab + 设置右栏）与 useUserSpaceUploads 的登出重置
 * 共用同一份状态 —— 以前是 `usePointsCard.js` 里的模块级可变 `pointsCardState` 对象，
 * 现在归 pinia setup store 管理，重置仍是 `resetPointsCardState`。
 *
 * SSR / 单测容错：composable 可能在未激活 pinia 的测试里被直接调用。
 * `usePointsCardState()` 取不到 active pinia 时退回模块级 fallback（字段与 reset
 * 行为与 store 相同，沿用旧的模块级单例语义），不会抛「no active Pinia」。
 */
import { ref } from 'vue';
import { defineStore, storeToRefs } from 'pinia';

export const createDefaultPointsCardQuota = () => ({
  capacity: 3,
  currentCount: 0,
  tierCode: 'free',
  canAdd: true,
});

const createPointsCardState = () => {
  const isUploadingPointsCard = ref(false);
  const isRedeemingPointsCardCats = ref(false);
  const isPointsCardCatsUnlocked = ref(false);
  const pointsCardPresets = ref([]);
  const isPointsCardPresetsLoading = ref(false);
  const pointsCardPresetQuota = ref(createDefaultPointsCardQuota());
  const isPointsCardPresetQuotaLoading = ref(false);

  const resetPointsCardState = () => {
    pointsCardPresetQuota.value = createDefaultPointsCardQuota();
    pointsCardPresets.value = [];
    isPointsCardCatsUnlocked.value = false;
    isPointsCardPresetsLoading.value = false;
    isPointsCardPresetQuotaLoading.value = false;
    isRedeemingPointsCardCats.value = false;
    isUploadingPointsCard.value = false;
  };

  return {
    isUploadingPointsCard,
    isRedeemingPointsCardCats,
    isPointsCardCatsUnlocked,
    pointsCardPresets,
    isPointsCardPresetsLoading,
    pointsCardPresetQuota,
    isPointsCardPresetQuotaLoading,
    resetPointsCardState,
  };
};

export const usePointsCardStore = defineStore('pointsCard', createPointsCardState);

let fallbackState = null;

// 未激活 pinia 的报错（dev：显式 "no active Pinia"；prod：activePinia 为空时的 TypeError）。
// 只吞这两类，store setup 内部的其他异常照常抛出。
const isMissingPiniaError = (error) =>
  /no active Pinia|getActivePinia|reading '_s'/.test(String(error?.message || ''));

/**
 * 解析共享状态：有 active pinia 用 store（state 经 storeToRefs 解包成可写 ref），
 * 否则退回模块级 fallback。两种路径返回同样形状：7 个 ref + resetPointsCardState。
 */
export function usePointsCardState() {
  try {
    const store = usePointsCardStore();
    return {
      ...storeToRefs(store),
      resetPointsCardState: store.resetPointsCardState,
    };
  } catch (error) {
    if (!isMissingPiniaError(error)) throw error;
  }
  if (!fallbackState) fallbackState = createPointsCardState();
  return fallbackState;
}
