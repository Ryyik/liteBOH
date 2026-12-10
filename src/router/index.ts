import { createRouter, createWebHashHistory } from 'vue-router';
import type { RouteRecordRaw } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { notify } from '../utils/notify';
import {
  applyPendingUpdateBeforeNavigation,
  forceCleanAndReload,
} from '../utils/version-checker.js';
import { logger } from '../utils/logger.js';
import { reportUnknownRoute } from '../utils/monitoring.js';
import { recallRouteScroll, rememberRouteScroll } from '../utils/route-scroll-memory.js';
import { rememberLoginTarget } from '../utils/login-redirect.js';
import { adminRoutes } from './routes/admin';
import { communityRoutes } from './routes/community';
import { compatRoutes } from './routes/compat';
import { publicRoutes } from './routes/public';
import { userSpaceRoutes } from './routes/user-space';

let authStore: ReturnType<typeof useAuthStore> | null = null;

const initAuthStore = (): void => {
  if (!authStore) {
    authStore = useAuthStore();
  }
};

const routes: RouteRecordRaw[] = [
  ...publicRoutes,
  ...communityRoutes,
  ...adminRoutes,
  ...userSpaceRoutes,
  // 兼容重定向单一登记处（routes/compat.ts）：只含 redirect、无 component，政策见其文件头
  ...compatRoutes,
  {
    // 兜底：未知路径先记一笔 unknown_route（会话内按路径去重），再回首页。
    // 这是兼容层的「日落度量」——compat.ts 到期复核时按真实命中量决定旧链接的删/续，
    // 不再拍脑袋。上报走 utils/monitoring.js 的 sendBeacon 通道（未配端点时静默跳过）。
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    redirect: (to) => {
      reportUnknownRoute(to.fullPath);
      return '/';
    },
  },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (to.hash) {
      return { el: to.hash, top: 96, behavior: 'auto' };
    }

    if (savedPosition) {
      return savedPosition;
    }

    /* keepAlive 路由的「切回来还在原处」（2026-11-04）：底栏「图库」/「我」相邻，
       来回切时组件被缓存、内容没重建，但 Cloud+ 的滚动在 window 上，不补这一段就会
       一眼回顶 = 用户感知仍是「重挂」。记忆只收 keepAlive 路由，按 fullPath 分开记；
       捕获点在下面的 beforeEach（旧页面还没被换掉时读 window.scrollY）。 */
    const remembered = recallRouteScroll(to);
    if (remembered !== undefined) {
      return { top: remembered, behavior: 'auto' };
    }

    if (
      to.matched.length > 1 &&
      from.matched.length > 1 &&
      to.matched[0].path === from.matched[0].path
    ) {
      return false;
    }

    return { top: 0, behavior: 'auto' };
  },
});

const ROUTE_CHUNK_RELOAD_KEY = 'boh_route_chunk_reload_ts';
const ROUTE_CHUNK_RELOAD_COOLDOWN_MS = 30 * 1000;
const isDynamicModuleLoadError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error || '');
  return /failed to fetch dynamically imported module|importing a module script failed|loading chunk|error loading dynamically imported module|unable to preload css/i.test(
    message,
  );
};

// 部署刚完成时，旧入口引用的 hash chunk 可能已不存在。若路由组件加载失败，
// 直接恢复到最新构建，而不是只留下导航栏和空白 RouterView。
router.onError((error) => {
  if (!isDynamicModuleLoadError(error)) {
    logger.error('router', '路由导航失败', error);
    return;
  }

  const now = Date.now();
  const lastReloadAt = Number(sessionStorage.getItem(ROUTE_CHUNK_RELOAD_KEY) || 0);
  if (Number.isFinite(lastReloadAt) && now - lastReloadAt < ROUTE_CHUNK_RELOAD_COOLDOWN_MS) {
    logger.error('router', '动态模块加载失败，已在冷却期内，停止自动刷新', error);
    return;
  }

  sessionStorage.setItem(ROUTE_CHUNK_RELOAD_KEY, String(now));
  logger.warn('router', '动态模块加载失败，切换到最新构建', error);
  void forceCleanAndReload();
});

// 判断当前用户是否处于有效封禁状态（永久封禁或临时封禁未过期）
const isActiveBanned = (): boolean => {
  if (!authStore) return false;
  const { userInfo } = authStore;
  if (!userInfo?.isBanned) return false;
  if (!userInfo.bannedUntil) return true; // 永久封禁
  try {
    return new Date(userInfo.bannedUntil) > new Date();
  } catch {
    return true; // 日期解析失败时按封禁处理
  }
};

router.beforeEach(async (to, from, next) => {
  // 记下离开页面的滚动位置（只对 keepAlive 路由生效）：必须在任何 early return 之前，
  // 否则「待更新强制刷新」那条短路会让这一段永远跑不到。此时旧页面还在 DOM 上，
  // window.scrollY 读到的就是用户眼前的位置。见 utils/route-scroll-memory.js 的三条口径。
  if (typeof window !== 'undefined') rememberRouteScroll(from, window.scrollY);

  // 已知有新构建时，把「强制刷新」放在**用户本来就要换页的这一拍**再应用：
  // 他继续在旧构建上点的下一次导航，正好会去请求已被新部署删掉的 hash 资源
  // （实测：点底栏毫无反应 / 半样式，只能等恢复链整页兜）。同一目标 buildId 只试一次
  // （护栏复用 boh_version_reload_target），不会刷新循环。
  // 放在鉴权之前：既然马上要整页换构建，这次导航连带整个守卫链都不必跑完。
  if (applyPendingUpdateBeforeNavigation()) return next(false);

  initAuthStore();

  if (!authStore) return next();

  // ── 登录唯一化（2026-12-10）────────────────────────────────────────────
  // /login 不再是页面：到达它 = 「把登录岛弹出来」，然后回来源页（正在浏览的
  // 页面不丢）或首页（书签/直链冷启动）。页面模式已随 views/Login 的页面分支删除。
  // 封禁用户（强制登出的落点 next('/login')）只回首页 —— 给被封禁的人再弹一个
  // 登录岛没有意义，notify 的封禁文案已经说完了。
  if (to.name === 'Login') {
    if (authStore.isLoggedIn && isActiveBanned()) return next('/');
    authStore.showLoginModal = true;
    return from.name ? next(false) : next('/');
  }

  const requiresLogin = to.matched.some((record) => record.meta?.requiresLogin);
  const requiresAdmin = to.matched.some((record) => record.meta?.requiresAdmin);
  const requiresAuth = requiresLogin || requiresAdmin;

  // 恢复阻塞语义，但加超时兜底，避免远程会话同步慢导致长时间无响应。
  // commit d0e9e85 曾改为 fire-and-forget 异步，导致两个回归：
  //   B1: localStorage 中 isLoggedIn=true 但 session 已失效时，同步代码立即放行，
  //       用户短暂看到受保护页面后才被异步回调弹回（未授权访问窗口）。
  //   B4: localStorage 丢失但 session 仍有效时，同步代码立即弹回 /login，
  //       异步 init 完成后才发现 session 有效（错误弹回回归）。
  // 修复：await initLoginState 但用 Promise.race 加 3s 超时，超时后回落到
  // localStorage 持久化的 isLoggedIn 态进行同步判断；initLoginState 不取消，
  // 仍在后台完成，完成后由 syncAuthState 心跳纠正任何不一致状态。
  if (requiresAuth && !authStore.isInitialized && typeof authStore.initLoginState === 'function') {
    // 非对称超时（2026-10-05 提速批次，见 perf 报告 §10 P1-4）：
    //   · 持久化「已登录」1.2s 上限 —— 会话大概率有效（getSession 本地 + profiles 1 RTT）；
    //     真失效（B1 场景）本来就要弹回，1.2s 弹回严格优于 3s 弹回，不新增越权窗口之外的代价。
    //   · 持久化「未登录」维持 3s —— 提前放行/提前弹回会复现 B4 回归
    //     （localStorage 丢失但 session 有效的用户被误弹回 /login，后台校验才发现有效）。
    const INIT_TIMEOUT_MS = authStore.isLoggedIn ? 1200 : 3000;
    await Promise.race([
      authStore.initLoginState(),
      new Promise<void>((resolve) => setTimeout(resolve, INIT_TIMEOUT_MS)),
    ]);
  }

  const { isLoggedIn } = authStore;

  if (requiresLogin && !isLoggedIn) {
    // 受保护路由也使用全局登录灵动岛；保留当前页面，登录成功后用户无需重新寻找入口。
    // 同时记下目标地址：登录成功后由 views/Login 消费一次并回跳（2026-11-16 B3）。
    rememberLoginTarget(to.fullPath);
    authStore.showLoginModal = true;
    return from.name ? next(false) : next('/');
  }

  // 封禁用户禁止访问任何需要登录的路由（包括 UserSpace 空间）。
  // 触发强制登出由 syncAuthState 心跳处理，这里只做路由层拦截，避免在心跳间隔内访问受保护页面。
  if (requiresLogin && isLoggedIn && isActiveBanned()) {
    let banMessage = '您的账号已被封禁，无法访问该页面。';
    const { userInfo } = authStore;
    if (userInfo?.banReason) {
      banMessage += ` 原因：${userInfo.banReason}`;
    }
    notify(banMessage, 'error');
    // 触发异步强制登出（不阻塞路由跳转）
    if (typeof authStore.logout === 'function') {
      void authStore.logout();
    }
    return next('/login');
  }

  if (requiresAdmin) {
    if (!isLoggedIn) {
      rememberLoginTarget(to.fullPath);
      authStore.showLoginModal = true;
      return from.name ? next(false) : next('/');
    }

    const hasAdminAccess =
      authStore.isAdmin ||
      (typeof authStore.ensureAdminAccess === 'function' && (await authStore.ensureAdminAccess()));

    if (!hasAdminAccess) {
      notify('您没有权限访问该页面', 'error');
      return next('/');
    }
  }

  return next();
});

export default router;
