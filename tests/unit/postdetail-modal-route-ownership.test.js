/**
 * postdetail-modal-route-ownership.test.js —— 横屏详情弹窗的「路由所有权 / 历史栈」行为守卫
 *
 * 覆盖三条 2026-12-13/16 复查发现：
 *  1. 引用帖切换（open(id,{replace:true})）不能抹掉「路由接管/刷新还原」所有权，
 *     否则 App 会渲染第二棵整页详情树，且关闭时在被 replace 的条目上 history.back()
 *     把用户带出站点；
 *  2. 站内 router.push 进入详情（消息中心「查看原帖」/ 搜索结果）不是直链：
 *     关闭应 history.back() 回来源页，而不是 replace('/')；
 *  3. adoptDetailRoute 换 id 重复接管时监听器必须幂等（不叠 popstate/keydown、不泄漏横屏订阅）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  landscape: true,
  offs: [],
}));

vi.mock('@/utils/forum-viewport.js', () => ({
  isForumLandscape: () => hoisted.landscape,
  onForumLandscapeChange: vi.fn(() => {
    const off = vi.fn();
    hoisted.offs.push(off);
    return off;
  }),
}));

import {
  adoptDetailRoute,
  bindPostDetailModalRouter,
  usePostDetailModal,
} from '@/composables/usePostDetailModal.js';

const makeWindow = ({ state = null, hash = '#/forum/post/a' } = {}) => {
  const listeners = new Map();
  const keyOf = (type, capture) => `${type}:${capture ? 'c' : 'b'}`;
  const add = vi.fn((type, fn, capture = false) => {
    const key = keyOf(type, Boolean(capture));
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(fn);
  });
  const remove = vi.fn((type, fn, capture = false) => {
    listeners.get(keyOf(type, Boolean(capture)))?.delete(fn);
  });
  const history = {
    state,
    length: 2,
    pushState: vi.fn((next) => {
      history.state = next;
    }),
    replaceState: vi.fn((next) => {
      history.state = next;
    }),
    back: vi.fn(),
  };
  const win = {
    history,
    location: { href: `http://localhost/${hash}`, hash },
    addEventListener: add,
    removeEventListener: remove,
  };
  return { win, history, listeners, add, remove };
};

beforeEach(() => {
  hoisted.landscape = true;
  hoisted.offs = [];
  /* 若上个用例遗留开启态，先静默释放（模块级单例状态） */
  const { isOpen, close } = usePostDetailModal();
  if (isOpen.value) {
    // 先给 window 兜底再 close，避免 unbind/syncScrollLock 访问 undefined
    const { win } = makeWindow();
    globalThis.window = win;
    globalThis.document = { body: { style: {} } };
    close({ restoreHistory: false });
  }
});

afterEach(() => {
  const { isOpen, close } = usePostDetailModal();
  if (isOpen.value) close({ restoreHistory: false });
  globalThis.window = undefined;
  globalThis.document = undefined;
});

const setup = (opts) => {
  const env = makeWindow(opts);
  globalThis.window = env.win;
  globalThis.document = { body: { style: {} } };
  const router = {
    replace: vi.fn(),
    currentRoute: { value: { name: 'PostDetail', params: { id: 'a' } } },
  };
  bindPostDetailModalRouter(router);
  return { ...env, router };
};

const route = (id, query = {}) => ({
  name: 'PostDetail',
  params: { id },
  query,
});

describe('横屏弹窗：引用帖切换保留路由所有权', () => {
  it('直链接管 → 弹窗内 replace 切换引用帖：仍跳过整页、仍标记直链、关闭回首页', () => {
    const { history, router } = setup({ state: null });
    expect(adoptDetailRoute(router, route('a'))).toBe(true);
    const { isModalOwningDetail, open, close } = usePostDetailModal();
    expect(isModalOwningDetail.value).toBe(true);
    expect(history.state).toMatchObject({ bohPdModal: 'a', bohPdDirect: true });

    open('b', { replace: true });

    // 所有权必须保留：App 仍跳过整页详情（否则双树），状态标记随新帖更新
    expect(isModalOwningDetail.value).toBe(true);
    expect(history.state).toMatchObject({ bohPdModal: 'b', bohPdDirect: true });
    expect(history.replaceState).toHaveBeenCalled();

    close();
    // 直链没有本站来源：replace('/') 而不是 history.back()
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(history.back).not.toHaveBeenCalled();
  });

  it('站内 router.push 进入（history.state.back 有来源）→ 不是直链，关闭 history.back()', () => {
    const { history, router } = setup({
      state: {
        back: '/user-space?tab=messages',
        current: '/forum/post/a',
        forward: null,
        position: 3,
        scroll: null,
      },
    });
    expect(adoptDetailRoute(router, route('a', { comment: 'c1' }))).toBe(true);
    const { isOpen, isModalOwningDetail, close } = usePostDetailModal();
    expect(isOpen.value).toBe(true);
    expect(isModalOwningDetail.value).toBe(true);
    // 不写 bohPdDirect（刷新还原后仍按「非直链」处理）
    expect(history.state.bohPdDirect).toBeUndefined();
    expect(history.state.bohPdModal).toBe('a');

    close();
    expect(history.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('站内 router.push 进入后引用帖切换：关闭仍能退回来源页（state 标记跟随新 id）', () => {
    const { history, router } = setup({
      state: { back: '/search?q=x', current: '/forum/post/a', position: 4 },
    });
    adoptDetailRoute(router, route('a'));
    const { open, close } = usePostDetailModal();

    open('b', { replace: true });
    expect(history.state).toMatchObject({ bohPdModal: 'b' });
    expect(history.state.bohPdDirect).toBeUndefined();

    close();
    expect(history.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('普通列表 open() 弹窗（非路由接管）→ 引用帖切换后关闭仍 history.back() 回列表', () => {
    const { history, router } = setup({ state: { back: null, current: '/' } });
    const { open, close, isModalOwningDetail } = usePostDetailModal();
    open('a');
    open('b', { replace: true });
    expect(isModalOwningDetail.value).toBe(false);
    expect(history.state).toMatchObject({ bohPdModal: 'b' });
    close();
    expect(history.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('adoptDetailRoute：重复接管监听器幂等', () => {
  it('换 id 二次接管时先解绑旧监听与旧横屏订阅', () => {
    const { history, router, listeners } = setup({ state: { back: null } });
    adoptDetailRoute(router, route('a'));
    expect(hoisted.offs).toHaveLength(1);
    expect(listeners.get('popstate:b')?.size).toBe(1);
    expect(listeners.get('keydown:c')?.size).toBe(1);
    expect(history.state.bohPdModal).toBe('a');

    adoptDetailRoute(router, route('b'));

    expect(hoisted.offs).toHaveLength(2);
    expect(hoisted.offs[0]).toHaveBeenCalledTimes(1);
    expect(hoisted.offs[1]).not.toHaveBeenCalled();
    expect(listeners.get('popstate:b')?.size).toBe(1);
    expect(listeners.get('keydown:c')?.size).toBe(1);
    expect(history.state.bohPdModal).toBe('b');
    expect(history.state.bohPdDirect).toBe(true);
  });
});
