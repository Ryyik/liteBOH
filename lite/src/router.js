import { createRouter, createWebHashHistory } from 'vue-router';
import OfficialPage from './views/OfficialPage.vue';
import LotteryPage from './views/LotteryPage.vue';
import { APUS_BRAND } from './config/brand.js';
import { buildMainSiteUrl } from './utils/navigation.js';

/** 主站域名：本站没有对应页面的链接统一送回主站。 */
export const MAIN_SITE = APUS_BRAND.mainSiteUrl;

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'official', component: OfficialPage },
    // 本站抽奖页（导航「抽奖」直接进这里）
    { path: '/lotteries', name: 'lotteries', component: LotteryPage },
    { path: '/lottery', redirect: '/lotteries' },
    // 圣诞交换礼物：主站 /xmas 原样搬进 Lite，登录与参与都在站内完成
    {
      path: '/xmas',
      name: 'xmas',
      component: () => import('@/views/ChristmasGiftTree/index.vue'),
      meta: { hideNav: true },
    },
  ],
});

router.beforeEach((to) => {
  if (to.matched.length) return true;
  window.location.replace(buildMainSiteUrl(to.fullPath, MAIN_SITE));
  return false;
});

export default router;
