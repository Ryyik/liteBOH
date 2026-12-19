import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { adminRoutes } from '../../src/router/routes/admin.js';
import { communityRoutes } from '../../src/router/routes/community.js';
import { compatRoutes } from '../../src/router/routes/compat.js';
import { publicRoutes } from '../../src/router/routes/public.js';
import { userSpaceRoutes } from '../../src/router/routes/user-space.js';

const findCompat = (path) => compatRoutes.find((route) => route.path === path);
const findPublic = (path) => publicRoutes.find((route) => route.path === path);
const userCenterFold = (rest) =>
  findCompat('/user-center/:rest(.*)').redirect({ query: {}, params: { rest } });

describe('compat route registry（兼容层唯一登记处）', () => {
  it('重定向只许住在 compat.ts（唯一例外 /ai-chat-v2 与 /ai-chat 成对留在 public.ts）', () => {
    const strays = [...publicRoutes, ...communityRoutes, ...userSpaceRoutes, ...adminRoutes]
      .filter((route) => route.redirect)
      .map((route) => route.path);

    // 唯一例外（plans/053 Task 13）：/ai-chat-v2 预览页原地退场，与 /ai-chat 成对留在
    // public.ts 里只做 redirect（不保留组件）；其余重定向仍必须登记在 compat.ts。
    expect(strays).toEqual(['/ai-chat-v2']);
  });

  it('/ai-chat-v2 预览页退场（2026-12-19）：只做 redirect 到 /ai-chat 并透传 query', () => {
    const legacy = findPublic('/ai-chat-v2');

    expect(legacy).toBeDefined();
    expect(legacy.component).toBeUndefined();
    expect(legacy.redirect).toBeTypeOf('function');
    expect(legacy.redirect({ query: { surface: 'work', from: 'bookmark' } })).toEqual({
      path: '/ai-chat',
      query: { surface: 'work', from: 'bookmark' },
    });
    expect(legacy.redirect({ query: {} })).toEqual({ path: '/ai-chat', query: {} });
  });

  it('已被删除的零引用路径不再存在', () => {
    const allPaths = compatRoutes.map((route) => route.path);

    for (const gone of [
      '/user-center-v2',
      '/creator-studio',
      '/user-space/settings/beta-preview',
    ]) {
      expect(allPaths).not.toContain(gone);
    }
  });

  it('/user-center 折叠保持 11 条原直条的逐条落点（折而不变）', () => {
    expect(userCenterFold('info')).toEqual({ path: '/user-space', query: { tab: 'posts' } });
    expect(userCenterFold('points')).toEqual({ path: '/user-space', query: { tab: 'assets' } });
    expect(userCenterFold('subscriptions')).toEqual({
      path: '/user-space',
      query: { tab: 'assets' },
    });
    expect(userCenterFold('address')).toEqual({ path: '/user-space', query: { tab: 'assets' } });
    expect(userCenterFold('messages')).toEqual({
      path: '/user-space',
      query: { tab: 'messages', section: 'notifications' },
    });
    expect(userCenterFold('tags-impressions')).toEqual({
      path: '/user-space',
      query: { tab: 'posts', view: 'impressions' },
    });
    expect(userCenterFold('partners')).toEqual({ path: '/', query: { view: 'members' } });
    expect(userCenterFold('pushplus')).toEqual({
      path: '/user-space/pushplus-settings',
      query: {},
    });
    expect(userCenterFold('pushplus-settings')).toEqual({
      path: '/user-space/pushplus-settings',
      query: {},
    });
    expect(userCenterFold('shared-memories')).toEqual({
      path: '/user-space/shared-memories',
      query: {},
    });
  });

  it('折叠透传 query；任意深度子路径落默认段而不是 404', () => {
    const fold = findCompat('/user-center/:rest(.*)');

    expect(fold.redirect({ query: { from: 'x' }, params: { rest: 'points/detail' } })).toEqual({
      path: '/user-space',
      query: { from: 'x', tab: 'assets' },
    });
    expect(fold.redirect({ query: {}, params: { rest: 'unknown-page/sub' } })).toEqual({
      path: '/user-space',
      query: { tab: 'posts' },
    });
  });

  it('/forum 落首页论坛分区（2026-10-15 修正：不再误落「我」页）', () => {
    const forum = findCompat('/forum');

    expect(forum.redirect({ query: {} })).toEqual({ path: '/', query: { view: 'latest' } });
    expect(forum.redirect({ query: { view: 'activity' } })).toEqual({
      path: '/',
      query: { view: 'activity' },
    });
    // 非法 view 回落默认分区（resolveForumSection 口径：旧 ?view=impressions 等不再 404）
    expect(forum.redirect({ query: { view: 'bogus' } })).toEqual({
      path: '/',
      query: { view: 'latest' },
    });
  });

  it('/user-space/partners 孤儿页收编 → 论坛「成员」分区（2026-10-19）', () => {
    const partners = findCompat('/user-space/partners');
    expect(partners.redirect({ query: {} })).toEqual({ path: '/', query: { view: 'members' } });
    // query 透传（与 /forum 同款口径）
    expect(partners.redirect({ query: { from: 'x' } })).toEqual({
      path: '/',
      query: { from: 'x', view: 'members' },
    });
  });

  it('user-space 旧 tab 深链保持原落点（posts ↔ community 是互换成对）', () => {
    expect(findCompat('/user-space/posts').redirect({ query: {} })).toEqual({
      path: '/user-space',
      query: { tab: 'community' },
    });
    expect(findCompat('/user-space/community').redirect({ query: {} })).toEqual({
      path: '/user-space',
      query: { tab: 'posts' },
    });
  });

  it('命名跳转保持：BlockWall / Activities 仍可按 name 解析（name 兜底保留）', () => {
    expect(findCompat('/block-wall').name).toBe('BlockWall');
    // 方块墙 2026-10-19 退场 → 活动段；2026-10-20 内容页合并后再落到资讯页的活动段
    expect(findCompat('/block-wall').redirect({ query: { tab: 'wall' } })).toEqual({
      path: '/newsroom',
      query: { tab: 'activities' },
    });
    expect(findCompat('/activities').name).toBe('Activities');
    expect(findCompat('/activities').children.map((child) => child.name)).toEqual([
      'ActivitiesPhotoWall',
      'ActivitiesList',
    ]);
  });

  it('内容页合并（2026-10-20）：活动与节目旧路径落「资讯」页对应段', () => {
    // /activities-wall 独立页退场 ⇒ 活动成为 /newsroom 的一段
    expect(findCompat('/activities-wall').redirect({ query: {} })).toEqual({
      path: '/newsroom',
      query: { tab: 'activities' },
    });
    // 旧活动深链（含子路径）同样落活动段，query 透传
    expect(findCompat('/activities').redirect({ query: { from: 'x' } })).toEqual({
      path: '/newsroom',
      query: { from: 'x', tab: 'activities' },
    });
    const activityChildren = findCompat('/activities').children;
    expect(
      activityChildren.find((c) => c.name === 'ActivitiesList').redirect({ query: {} }),
    ).toEqual({
      path: '/newsroom',
      query: { tab: 'activities' },
    });
    expect(
      activityChildren.find((c) => c.name === 'ActivitiesPhotoWall').redirect({ query: {} }),
    ).toEqual({ path: '/newsroom', query: { tab: 'activities' } });

    // /shows 退场 ⇒ 节目已在资讯流里，落到「只看节目」筛选态
    expect(findCompat('/shows').name).toBe('Shows');
    expect(findCompat('/shows').redirect({ query: {} })).toEqual({
      path: '/newsroom',
      query: { filter: 'show:all' },
    });
  });

  it('实验室退场：/lab 重定向到博莱克 Work（2026-10-19）', () => {
    expect(findCompat('/lab').name).toBe('Lab');
    // 字符串形式 redirect：route 记录上是属性不是函数
    expect(findCompat('/lab').redirect).toBe('/ai-chat?surface=work');
  });

  it('账户安全收进设置右栏（2026-10-26）：独立页退场 → 设置页的账户与隐私子页', () => {
    const security = findCompat('/user-space/account-security');
    // name 保留：历史命名跳转（含 docs 里的「设置 → 账户安全」引导）仍能解析
    expect(security.name).toBe('AccountSecurity');
    expect(security.redirect({ query: {} })).toEqual({
      path: '/user-space',
      query: { tab: 'settings', view: 'account-security' },
    });
    // query 透传：旧参数（from=userspace-settings / from=cloud-settings）不能丢
    expect(security.redirect({ query: { from: 'userspace-settings' } })).toEqual({
      path: '/user-space',
      query: { from: 'userspace-settings', tab: 'settings', view: 'account-security' },
    });
  });

  it('礼物中心退场（2026-11-02）：礼物/历史礼物落商城「订单」分区，收货地址落商城「地址」分区', () => {
    const gifts = findCompat('/user-space/gifts');
    // name 保留：八周年页与历史跳转仍按 name 解析
    expect(gifts.name).toBe('Gifts');

    // 设置页当年指过来的正是 ?tab=address ⇒ 必须落到正主（不是订单）
    expect(gifts.redirect({ query: { tab: 'address', from: 'userspace-settings' } })).toEqual({
      path: '/shop',
      query: { tab: 'address' },
    });

    // 其余（书签 / 八周年「地址管理」入口 / ?tab=history）⇒ 礼物记录所在的「订单」分区
    expect(gifts.redirect({ query: {} })).toEqual({ path: '/shop', query: { tab: 'order' } });
    expect(gifts.redirect({ query: { tab: 'history' } })).toEqual({
      path: '/shop',
      query: { tab: 'order' },
    });
    // 旧 query 不透传：`from=userspace-settings` 是那一页的返回栈语义，落商城后是脏参数
    expect(gifts.redirect({ query: { from: 'userspace-settings' } })).toEqual({
      path: '/shop',
      query: { tab: 'order' },
    });
  });

  it('孤儿页退场（2026-11-26）：AI 介绍页落博莱克对话，八周年活动落八周年旅程', () => {
    // 两页全站零 UI 入口但挂在 sitemap 里（外部索引存在）⇒ 按 /user-space/partners
    // 先例留重定向，靠 unknown_route 埋点量决定续或删。
    expect(findCompat('/ai-intro').redirect).toBe('/ai-chat');
    expect(findCompat('/boh-8-years-event').redirect).toBe('/boh-8-years-journey');
  });

  it('摄影集退场兼容（2026-12-03；2026-12-16 恢复）：旧相册/影集深链不再 404', async () => {
    const albumsSettings = findCompat('/user-space/albums');
    // 保持原落点（设置里的图文面板；2026-12-16 该面板已随影集退场，settings tab 仍有效）
    expect(albumsSettings.redirect({ query: {} })).toEqual({
      path: '/user-space',
      query: { tab: 'settings', panel: 'photo-albums' },
    });
    expect(albumsSettings.redirect({ query: { from: 'x' } })).toEqual({
      path: '/user-space',
      query: { from: 'x', tab: 'settings', panel: 'photo-albums' },
    });
    // /albums 真页面已随 677e5548 删除 ⇒ 旧列表深链落社区（论坛）tab，query 透传
    expect(findCompat('/albums').redirect({ query: { from: 'x' } })).toEqual({
      path: '/user-space',
      query: { from: 'x', tab: 'community' },
    });
    // 阅读页 / 编辑器保持旧目标 `/albums`（上面那条已给它有效落点）
    expect(findCompat('/albums/:id').redirect({ query: { from: 'x' } })).toEqual({
      path: '/albums',
      query: { from: 'x' },
    });
    expect(findCompat('/studio/albums/:id').redirect({ query: {} })).toEqual({
      path: '/albums',
      query: {},
    });

    // 二级重定向走真实 Router 解析：/studio/albums/42 → /albums → /user-space?tab=community
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [...compatRoutes, { path: '/user-space', component: {} }],
    });
    await router.push('/studio/albums/42?from=old');
    expect(router.currentRoute.value.path).toBe('/user-space');
    expect(router.currentRoute.value.query).toEqual({ from: 'old', tab: 'community' });
  });

  it('/shop/bag?view=orders 在路由层转去「订单」分区（订单已不是购物袋的第二段）', () => {
    const bag = findPublic('/shop/bag');
    expect(bag.beforeEnter).toBeTypeOf('function');
    expect(bag.beforeEnter({ query: { view: 'orders' } })).toEqual({
      path: '/shop',
      query: { tab: 'order' },
    });
    // 只是进购物车的老链接照旧放行（不制造一次多余跳转）
    expect(bag.beforeEnter({ query: {} })).toBe(true);
    expect(bag.beforeEnter({ query: { view: 'cart' } })).toBe(true);
  });
});
