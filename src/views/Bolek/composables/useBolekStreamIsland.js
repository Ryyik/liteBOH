/**
 * useBolekStreamIsland.js — 消息流 React 岛的挂载与生命周期（2026-12-13）
 *
 * 形态：Vue 壳（`BolekMain.vue`）在「有消息」时把消息流交给 React
 * （`src/islands/bolek/BolekStream.tsx`）；空态仍由 `useBolekHomeIsland` 的岛接管。
 *
 * 四条口径（与 `useBolekHomeIsland` 同一套规矩）：
 *   1. **DOM 契约不变**：React 渲染出与 `BohChatStream.vue` 完全相同的
 *      `.boh-stream` / `.boh-msg` / `data-message-index` 结构，探针选择器不用改；
 *   2. **状态只经快照**：本文件把 Vue 侧状态组装成普通值快照写进 `stream-store`，
 *      React 用 `useSyncExternalStore` 订阅；一帧最多通知一次（store 里 rAF 合并）；
 *   3. **失败安静回落**：无 WebGL2、模块加载失败、显式 `?boh=vue` —— 一律保持 Vue 消息流；
 *   4. **KeepAlive 暂停**：路由失活时快照带 `paused: true`（头像 rAF 停），不卸载节点。
 *
 * ⚠️ 模板闸门是 `streamIslandOn`（同步可算），锚点 `[data-boh-stream-anchor]`
 *    在消息流原来的位置；React 挂载成功前那块是空的（几十毫秒），失败则回落 Vue。
 */

import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  ref,
  watch,
  watchEffect,
} from 'vue';

import {
  publishStreamSnapshot,
  resetStreamStore,
  setStreamActions,
} from '@/islands/bolek/stream-store';

/** 无 WebGL2 时不启岛（与空态岛同一道能力闸门）。 */
const hasWebGL2 = () => {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
};

/** `?boh=vue` 显式回退（hash 路由下 query 可能写在 hash 里，两处都认）。 */
const isVueFallbackRequested = () => {
  try {
    const hashQuery = location.hash.split('?')[1] || '';
    const flag =
      new URLSearchParams(location.search).get('boh') || new URLSearchParams(hashQuery).get('boh');
    return flag === 'vue';
  } catch {
    return false;
  }
};

/**
 * @param {object} options
 * @param {import('vue').Ref<HTMLElement|null>} options.rootRef 页面根（`.bolek-page`）
 * @param {import('vue').ComputedRef<boolean>} options.active 有消息（空态由另一个岛接管）
 * @param {() => object} options.getState 组装快照（必须只返回普通值，且读到的响应式属性即依赖）
 * @param {object} options.actions 消息流事件（壳里的唯一处理函数，稳定引用）
 * @param {() => void} [options.onReady] 挂载成功后回调（壳用来贴底）
 * @param {import('vue').ComputedRef<boolean>} [options.fallback] 强制回落 Vue 消息流（如知识库变更单确认卡）
 */
export function useBolekStreamIsland({ rootRef, active, getState, actions, onReady, fallback }) {
  const supported = ref(hasWebGL2() && !isVueFallbackRequested());
  const failed = ref(false);
  const mounted = ref(false);
  const deactivated = ref(false);

  let reactRoot = null;
  let anchorEl = null;
  let booting = false;
  let disposed = false;

  const resolveAnchor = () => rootRef.value?.querySelector?.('[data-boh-stream-anchor]') || null;

  /** 某些消息内容（如 `<knowledge_patch>` 确认卡）React 侧还没迁移 ⇒ 回落 Vue 消息流。 */
  const isBlocked = () => Boolean(fallback?.value);

  /** 模板闸门：支持 ∧ 未失败 ∧ 有消息 ∧ 未被回落条件拦下。 */
  const streamIslandOn = computed(
    () => supported.value && !failed.value && active.value && !isBlocked(),
  );

  /** 壳的滚动容器：岛接管时用 React 渲染出来的那个 `.boh-stream`。 */
  const streamIslandEl = () => anchorEl?.querySelector?.('.boh-stream') || null;

  const teardown = () => {
    if (reactRoot) {
      reactRoot.unmount();
      reactRoot = null;
    }
    anchorEl = null;
    mounted.value = false;
    resetStreamStore();
  };

  async function boot() {
    if (reactRoot || booting || disposed || !supported.value) return;
    booting = true;
    try {
      const [React, mod, { createRoot }] = await Promise.all([
        import('react'),
        import('@/islands/bolek/BolekStream'),
        import('react-dom/client'),
      ]);
      await nextTick();
      const host = resolveAnchor();
      if (disposed || !host) throw new Error('stream anchor missing');
      // 异步加载期间状态可能已翻转（切空会话 / 出现需回落的内容）⇒ 不挂
      if (!active.value || isBlocked()) return;
      anchorEl = host;
      /* teardown() 会经 resetStreamStore() 把 actions 复位成 EMPTY_ACTIONS；
         每次重新 boot（切空会话/清空后再次发送）都必须重新武装，否则 React 能渲染
         但所有动作（复制/反馈/跳转/删除…）都是 noop。 */
      setStreamActions(actions);
      reactRoot = createRoot(host);
      reactRoot.render(React.createElement(mod.default));
      mounted.value = true;
      onReady?.();
    } catch (error) {
      failed.value = true;
      if (import.meta.env.DEV) {
        console.warn('[bolek-stream-island] React 消息流未启用，保留 Vue 消息流', error);
      }
    } finally {
      booting = false;
    }
  }

  watch(
    () => active.value && !failed.value && !isBlocked(),
    (on) => {
      if (on) void boot();
      else teardown();
    },
    { immediate: true, flush: 'post' },
  );

  /* 快照发布：读到的每个响应式属性都成为依赖；store 侧再按 rAF 合并通知。 */
  watchEffect(() => {
    if (!mounted.value) return;
    const state = getState() || {};
    publishStreamSnapshot({ ...state, paused: deactivated.value });
  });

  setStreamActions(actions);

  onDeactivated(() => {
    deactivated.value = true;
  });

  onActivated(() => {
    deactivated.value = false;
  });

  onBeforeUnmount(() => {
    disposed = true;
    teardown();
  });

  return {
    streamIslandOn,
    streamIslandEl,
    isStreamIslandActive: mounted,
  };
}
