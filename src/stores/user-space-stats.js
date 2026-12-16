/**
 * user-space-stats — UserSpace 跨 tab 共享的展示态（2026-12-10 S6 收敛到 pinia）。
 *
 * 只装「数据」不装编排：5s 同步闸 / 重试计时 / 单飞 inflight / fetchToken 仍归
 * useUserSpaceStatsCloudData（它们依赖宿主注入的缓存与 abort 设施，且生命周期
 * 与页面实例绑定）。本 store 解决的是三份状态的所有权：
 *   · userStats       —— 空间身份卡、资产面板、积分同步三处消费者；
 *   · cloudPlusUsage  —— 设置页文案与 Cloud+ 用量条；`used` / `limit` 单位均为**字节**
 *     （2026-12-16 起配额从「图片张数」改为「图片字节大小」，私密/公开/论坛共用池）。
 *   · myCloudEntries  —— 作品格里的公开笔记（图片仍占 Cloud+ 配额）。
 *
 * 登出/换号：由宿主调 resetStats / resetCloudUsage；**软登出**（authStore.resetState，
 *   不再整页 reload）必须调 resetAll —— 这个 store 常驻 pinia，不随页面卸载清空。
 *   ⚠️ 2026-12-10：`myCloudEntries` / followers / following 原先没有任何登录态清理点，
 *   换号后会留在下一个账号的作品格里（`fetchCloudEntriesForWorks` 见非空即短路，不回源）。
 */
import { shallowReactive, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { DEFAULT_CLOUD_STORAGE_LIMIT_BYTES } from '@/utils/subscription-benefits.js';

export const useUserSpaceStatsStore = defineStore('userSpaceStats', () => {
  const userStats = shallowReactive({
    posts: 0,
    points: 0,
    rank: 0,
    followers: 0,
    following: 0,
  });

  const cloudPlusUsage = shallowReactive({
    loaded: false,
    used: 0,
    limit: DEFAULT_CLOUD_STORAGE_LIMIT_BYTES,
  });

  const myCloudEntries = shallowRef([]);

  const resetStats = () => {
    userStats.posts = 0;
    userStats.points = 0;
    userStats.rank = 0;
  };

  const resetCloudUsage = () => {
    cloudPlusUsage.loaded = false;
    cloudPlusUsage.used = 0;
    cloudPlusUsage.limit = DEFAULT_CLOUD_STORAGE_LIMIT_BYTES;
  };

  /** 登出 / 换号的**完整**清理：页面内两个状态一起回默认，并丢掉上一个账号的公开笔记。 */
  const resetAll = () => {
    resetStats();
    userStats.followers = 0;
    userStats.following = 0;
    resetCloudUsage();
    myCloudEntries.value = [];
  };

  return { userStats, cloudPlusUsage, myCloudEntries, resetStats, resetCloudUsage, resetAll };
});
