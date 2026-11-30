/**
 * 主站路由的最小替身。
 *
 * 为什么需要：官方英雄区里有个别内置组件（经 `useBohIsland`）会 `import router from '@/router'`
 * 做站内跳转。Lite 没有主站那套路由，如果直接打进真实 router，会把全部页面
 * （含后台控制台、论坛、商城）一起拉进产物，并且因为主站 public 资源缺失而构建失败。
 *
 * 这里只保留「把站内跳转送到主站」这一件事。
 */
const MAIN_SITE = 'https://www.blockofhome.cn';

const toUrl = (target) => {
  const path = typeof target === 'string' ? target : target?.fullPath || target?.path || '/';
  return `${MAIN_SITE}${path.startsWith('/') ? path : `/${path}`}`;
};

export default {
  push(target) {
    if (typeof window !== 'undefined') window.location.assign(toUrl(target));
    return Promise.resolve();
  },
  replace(target) {
    if (typeof window !== 'undefined') window.location.replace(toUrl(target));
    return Promise.resolve();
  },
  beforeEach() {},
  afterEach() {},
  resolve(path) {
    return { href: typeof path === 'string' ? path : path?.path || '/' };
  },
  currentRoute: {
    value: { path: '/', fullPath: '/', name: 'official', query: {}, params: {}, meta: {} },
  },
};
