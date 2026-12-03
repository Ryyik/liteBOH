import type { RouteRecordRaw } from 'vue-router';

// ⚠️ 兼容重定向（/activities、/forum、/block-wall 等）已全部收进 routes/compat.ts
// 单一登记处（2026-10-15 起）—— 本文件只放真页面，别再往回加 redirect。
export const communityRoutes: RouteRecordRaw[] = [
  {
    // 资讯页（2026-10-20 内容页合并）：新闻 + 节目混排（?tab=feed 默认）+ 活动（?tab=activities）。
    // 原 /activities-wall 独立页已收编进本页活动段，旧路径的重定向登记在 compat.ts。
    path: '/newsroom',
    name: 'Newsroom',
    component: () => import('../../views/Newsroom/index.vue'),
  },
  {
    // 新闻独立详情页（BETA 6 / S4）：真实 URL，可分享/刷新/前进后退 + OG meta。
    // news 表暂无 slug 列，参数用 id；将来加 slug 列后此参数天然兼容（按 id 查）。
    path: '/news/:id',
    name: 'NewsDetail',
    component: () => import('../../views/Newsroom/NewsDetailPage.vue'),
  },
  // ⚠️ /activities-wall 已于 2026-10-20「内容页合并」退场 → /newsroom?tab=activities。
  // 重定向**只能**登记在 routes/compat.ts：本文件只放真页面，
  // compat-routes.test.js 会断言「各真页面路由文件里不再有 redirect 条目」。
  // ⚠️ /lotteries 已于 2026-11-01「周边改版」退场 → /shop?tab=lottery。
  // 重定向登记在 routes/compat.ts（本文件只放真页面），命名路由 CommunityLotteries 也一并迁到那里。
  {
    // 社区图文（原「社区影集」）：一条图文帖一张卡。
    // 2026-12-03（plans/047）：老册子阅读页 `/albums/:id` 与六版式编辑器 `/studio/albums/:id`
    // 已退场，重定向登记在 routes/compat.ts。
    path: '/albums',
    name: 'CommunityAlbums',
    component: () => import('../../views/CommunityAlbums/index.vue'),
  },
  {
    path: '/forum/post/:id',
    name: 'PostDetail',
    meta: { hideNavbar: true },
    component: () => import('../../views/PostDetail/index.vue'),
  },
  {
    path: '/profile/:username',
    name: 'UserProfile',
    meta: { hideNavbar: true },
    component: () => import('../../views/Profile/index.vue'),
  },
];
