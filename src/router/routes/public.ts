import type { RouteRecordRaw } from 'vue-router';

export const publicRoutes: RouteRecordRaw[] = [
  ...(import.meta.env.DEV
    ? [
        {
          path: '/__dev/motion',
          name: 'MotionLab',
          component: () => import('../../views/Dev/MotionLab.vue'),
        },
        {
          path: '/__dev/liquid-glass-nav',
          name: 'LiquidGlassNavDemo',
          component: () => import('../../views/Dev/LiquidGlassNavDemo.vue'),
          meta: { hideNavbar: true },
        },
        {
          path: '/__dev/glass-repro',
          name: 'GlassBackdropRepro',
          component: () => import('../../views/Dev/GlassBackdropRepro.vue'),
          meta: { hideNavbar: true },
        },
        {
          // 路由索引（DEV-only）：列出 getRoutes() 全量路由，点击任意一行新窗口打开。
          // 与上面三个 dev 页一致只在开发构建注册，生产产物零成本（死代码消除）。
          path: '/__dev/routes',
          name: 'RouteIndex',
          component: () => import('../../views/Dev/RouteIndex.vue'),
        },
      ]
    : []),
  {
    path: '/',
    name: 'Home',
    component: () => import('../../views/Home/index.vue'),
    /* keepAlive（2026-11-14）：底栏五席里有它一席，而「内容」也是从别处回到论坛的
       唯一入口 —— 不缓存时每次回来都是重挂 + 全量取数（probe-cloud-keepalive 实测 8 次
       请求），用户口径「底栏来回切换不要整页重载」。
       代价（已确认接受）：帖子流那套 30s 轮询在离开首页后仍在后台跑；回来看到的是
       缓存内容，不会因为「刚在别的页待了 10 分钟」而自动变新。
       ⚠️ 组件侧 Home/index.vue 必须有 defineOptions({ name: 'HomePage' })，由
          tests/unit/keep-alive-names.test.js 逐字校验。 */
    meta: { keepAlive: true, keepAliveName: 'HomePage' },
  },
  {
    path: '/shop',
    name: 'Shop',
    component: () => import('../../views/Shop/index.vue'),
    /* keepAlive（2026-11-14）：周边是底栏第五席，同样是高频来回的落点；
       列表与滚动位置都留在缓存里，回来不用再走一遍骨架 + 全量商品请求。
       ⚠️ 分区（?tab=）不在缓存里保留：底栏「周边」的落点是裸 `/shop`，
          handleNavClick 显式回「产品」—— 这是既有口径，本次没动。 */
    meta: { keepAlive: true, keepAliveName: 'ShopPage' },
  },
  {
    // 抽奖独立详情页（2026-11-20）：真实 URL，可分享 / 刷新 / 前进后退 + OG meta。
    // 与 /news/:id 同口径 —— 视觉与「周边页抽奖分区」的详情弹层完全一致（同一组件
    // LotteryDetailSheet 的 standalone 模式），只是不需要从卡片形变进来。
    // 不放 keepAlive：详情页数据少、且进来即应看到最新报名数，缓存反而会展示旧值。
    path: '/lottery/:id',
    name: 'LotteryDetail',
    component: () => import('../../views/Shop/LotteryDetailPage.vue'),
    /* bodyClass 复用 `page-shop`：独立页与周边页共用同一套左右栏让位/宽度规则，
       否则同一个详情在弹层里和独立页里会长成两个宽度。 */
    meta: { bodyClass: 'page-shop' },
  },
  {
    path: '/shop/account',
    name: 'ShopAccount',
    component: () => import('../../views/Shop/ShopAccountPage.vue'),
    meta: { requiresLogin: true },
  },
  {
    // 购物袋独立页（2026-11-01 周边商城改版）：同时是用户中心底栏第五席的落点。
    // 不挂 requiresLogin —— 未登录也能看购物车（本地存储）。
    path: '/shop/bag',
    name: 'ShopBag',
    component: () => import('../../views/Shop/BagPage.vue'),
    // 2026-11-02 订单提成商城一级分区（/shop?tab=order）后，本页只剩购物车。
    // 旧链接 ?view=orders（礼物中心退场时的落点、各处「查看订单」按钮）在**路由层**转走：
    // 放在组件 onMounted 里会先渲染一次空购物车再跳，闪一下没必要。
    beforeEnter: (to) =>
      String(to.query.view || '') === 'orders' ? { path: '/shop', query: { tab: 'order' } } : true,
  },
  {
    path: '/gift',
    name: 'Gift',
    component: () => import('../../views/Gift/index.vue'),
  },
  {
    // 登录唯一化（2026-12-10）：登录只发生在全局弹窗岛里，/login 不再是页面。
    // 守卫（router/index.ts）拦截 name==='Login'：弹登录岛 + 回来源页/首页。
    // 这条记录只为兜住外部书签 / AI 指路 / 旧邮件里的 /#/login 直链。
    // vue-router 的类型要求记录里有 component/redirect 之一 —— 给一个**永不渲染**的
    // 空组件即可（守卫在它出场景前就 next(false)/next('/') 了）；别给它挂 redirect，
    // redirect 会让守卫只看到目标路由，name==='Login' 的拦截分支就够不着了。
    path: '/login',
    name: 'Login',
    component: () => Promise.resolve({ render: () => null }),
  },
  {
    path: '/reset-password',
    name: 'ResetPassword',
    component: () => import('../../views/ResetPassword/index.vue'),
  },
  {
    path: '/history',
    name: 'History',
    component: () => import('../../views/History/index.vue'),
  },
  {
    // CELLINIA 生日会小房间（2026-12-05 上线，英雄区首位入口指向这里）。
    // 统一口径：/birthday 直接就是 Room 页；旧版生日祝福页（views/Birthday）已退役不再挂路由。
    // ⚠️ 节后随英雄区配置一起归档下线。
    path: '/birthday',
    name: 'BirthdayRoom',
    component: () => import('../../views/BirthdayRoom/index.vue'),
    meta: { hideNavbar: true, hideAmbient: true },
  },
  {
    path: '/about',
    name: 'About',
    component: () => import('../../views/AboutUs/index.vue'),
  },
  {
    path: '/join',
    name: 'Join',
    component: () => import('../../views/Join/index.vue'),
  },
  {
    path: '/download',
    name: 'Download',
    component: () => import('../../views/Download/index.vue'),
  },
  {
    path: '/app',
    name: 'BOHApp',
    component: () => import('../../views/BOHApp/index.vue'),
  },
  {
    // 全屏搜索页（plans/052）：论坛工具栏的搜索输入框升级为独立页面 ——
    // 首屏顶部只留一枚入口图标（ForumToolbar），点进来才见到完整搜索体验。
    // 分类 chips：帖子 / 博莱克 / 资讯 / 周边 / 活动（数据源见 SearchPage.vue 头注释）。
    path: '/search',
    name: 'Search',
    component: () => import('../../views/Search/SearchPage.vue'),
  },
  {
    path: '/character-book',
    name: 'CharacterBook',
    component: () => import('../../views/CharacterBook/index.vue'),
  },
  {
    path: '/ai-chat',
    name: 'AiChat',
    // 沉浸导航（2026-10-08 用户口径）：打开博莱克时顶部导航**收成一颗球**，
    // 落在横向左栏的品牌 logo 位上（页面因此顶到满屏）；点那颗球唤醒完整导航。
    // 复用阅读页/创作页已有的 `immersiveNav` 机制（含球 ↔ 胶囊 FLIP morph）。
    //
    // 原地换 V2（2026-12-19，plans/053 Task 13）：组件从 V1 博莱克整页换成 V2 React 岛宿主
    // （`views/AiChatV2/index.vue`）。`name` 仍保持 'AiChat' —— App.vue 快捷键 /
    // useBohIsland / BohPetBlock / useBohShell 四处按它判断，且 `body.page-aichat`
    // （导航球样式）也由它生成；KeepAlive 白名单看的是 keepAliveName（BolekChatPage）。
    //
    // keepAlive（2026-10-11）：**切页不掐流**。
    //   此前没有 meta.keepAlive ⇒ App.vue 走 `:key="route.path"` 那条分支，切页即
    //   **销毁**整棵组件树 ⇒ 正在生成的回答会当场停止（不是暂停）。
    //   进 KeepAlive 后切走只是 deactivated，回来沿用同一会话与页面状态。
    //   ⚠️ 组件侧 `defineOptions({ name: 'BolekChatPage' })` 必须与 keepAliveName 逐字一致
    //   （tests/unit/keep-alive-names.test.js 校验；不一致不会报错、只会静默不缓存）。
    // ⚠️ 代价：整页常驻内存（消息流 DOM + 会话数组），直到关标签页。
    meta: { immersiveNav: true, keepAlive: true, keepAliveName: 'BolekChatPage' },
    component: () => import('../../views/AiChatV2/index.vue'),
  },
  {
    // /ai-chat-v2 预览页退场（2026-12-19，plans/053 Task 13）：不再保留第二个页面路由，
    // 旧链接 / 书签一律落回 /ai-chat 并透传 query（如 ?surface=work）。
    // 刻意与 /ai-chat 成对留在本文件（唯一不登记在 compat.ts 的 redirect，
    // 守卫见 tests/unit/compat-routes.test.js）。
    path: '/ai-chat-v2',
    redirect: (to: any) => ({ path: '/ai-chat', query: to.query }),
  },
  {
    path: '/boh-8-years-journey',
    name: 'BOH8YearsJourney',
    component: () => import('../../views/BOH8YearsJourney/index.vue'),
  },
  {
    path: '/boh-8-years-journey/copy-editor',
    name: 'BOH8YearsJourneyCopyEditor',
    component: () => import('../../views/BOH8YearsJourney/CopyEditor.vue'),
    meta: { hideNavbar: true },
  },
  {
    // 年度回顾英雄页（/year-review）：多场景快切开场 + 年度历程时间线。
    // 沉浸全屏：隐藏导航/灵动岛与宠物，返回入口由页面左上角提供（同 /birthday 口径）。
    // ⚠️ 横竖屏都要铺满：开场 YearReviewHero 用 100dvh，历程区随文档正常滚动。
    path: '/year-review',
    name: 'YearReview',
    component: () => import('../../views/YearReview/index.vue'),
    meta: { hideNavbar: true, hideAmbient: true },
  },
  {
    // 新年页（/new-year）：2026 年度特刊 —— 十幕杂志特刊（首页英雄区 / 论坛宣传卡进入）。
    // 沉浸全屏：隐藏导航/灵动岛与宠物，返回入口由页面左上角提供（同 /year-review 口径）。
    path: '/new-year',
    name: 'NewYear',
    component: () => import('../../views/NewYear/index.vue'),
    meta: { hideNavbar: true, hideAmbient: true },
  },
  {
    path: '/anniversary-cafe',
    name: 'AnniversaryCafe',
    component: () => import('../../views/AnniversaryCafe/index.vue'),
    meta: { hideNavbar: true },
  },
  {
    /* 圣诞交换礼物（2026-11 新增）。
       全屏沉浸：树本身就是页面主体，留导航只会把「一棵树」压成一张配图。
       与周年咖啡厅同口径，返回入口由页面自带的左上角按钮提供。
       hideAmbient：灵动岛与宠物挂件也一并退出 —— 实测宠物会飘出「我在。」气泡
       压在树冠上，岛退成悬浮球同样挡树。
       不挂 keepAlive —— 活动页每次进入都该看到最新的参与者名单。 */
    path: '/xmas',
    name: 'ChristmasGiftTree',
    component: () => import('../../views/ChristmasGiftTree/index.vue'),
    meta: { hideNavbar: true, hideAmbient: true },
  },
];
