/**
 * user-space-stats — UserSpace 跨 tab 共享的展示态（2026-12-10 S6 收敛到 pinia）。
 *
 * 只装「数据」不装编排：5s 同步闸 / 重试计时 / 单飞 inflight / fetchToken 仍归
 * useUserSpaceStatsCloudData（它们依赖宿主注入的缓存与 abort 设施，且生命周期
 * 与页面实例绑定）。本 store 解决的是三份状态的所有权：
 *   · userStats       —— 空间身份卡、资产面板、积分同步三处消费者；
 *   · cloudPlusUsage  —— 设置页文案与 Cloud+ 用量条；
 *   · myCloudEntries  —— 作品格里的公开笔记（图片仍占 Cloud+ 配额）。
 *
 * 登出/换号：由宿主调 resetStats / resetCloudUsage（与旧版手动清字段等价）。
 */
import { shallowReactive, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { DEFAULT_CLOUD_IMAGE_LIMIT } from '@/utils/subscription-benefits.js';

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
    limit: DEFAULT_CLOUD_IMAGE_LIMIT,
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
    cloudPlusUsage.limit = DEFAULT_CLOUD_IMAGE_LIMIT;
  };

  return { userStats, cloudPlusUsage, myCloudEntries, resetStats, resetCloudUsage };
});
