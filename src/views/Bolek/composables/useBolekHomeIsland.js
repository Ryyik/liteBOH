/**
 * useBolekHomeIsland.js — `/ai-chat` 空态 React 岛的挂载与生命周期（2026-12-13）
 *
 * 挂载方：`useBohShell`（壳把 anchor ref / 可见性 / 发送闸门一起交给模板）。
 * 岛本体：`src/islands/bolek/BolekHomeIsland.tsx`（头像 + 液态玻璃输入框）。
 *
 * 四条口径（与 `AiQuotaConfigConsole` 的 React 岛同一套规矩）：
 *   1. **模板节点常驻**：anchor 用 `visibility/opacity` 切换可见性、不用 `v-show`
 *      （`display:none` 会让 `getBoundingClientRect()` 归零，挂载前就量不到尺寸）；
 *   2. **失败安静回落**：无 WebGL2、模块加载失败、显式 `?bohHome=0` —— 一律保持原
 *      Vue 空态（虚影字 + Vue 输入框），不报错、不占位；
 *   3. **发送走壳的唯一闸门**：本文件只把整段文本交给 `onSend`（壳里是 `handleSend`），
 *      斜杠命令解析、模式校验、清空输入都不在这里重复；
 *   4. **KeepAlive 停 rAF**：路由失活时把 `paused` 传给岛，头像不动画（后台不空转）。
 *
 * ⚠️ 默认开（2026-12-13 用户口径：「为啥不直接做这个页面」）—— 空态就是这页的正式形态。
 * 运行时想退回老空态用 `?bohHome=0`（与玻璃的 `?glass=0` 同口径）。
 */

import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';

/** 无 WebGL2 时不启岛：后续折射级玻璃依赖它，现在也用它当「性能/能力」的统一闸门。 */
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

/**
 * @param {object} options
 * @param {import('vue').Ref<HTMLElement|null>} options.rootRef  页面根（`.bolek-page`），岛在其内部查锚点
 * @param {import('vue').ComputedRef<boolean>} options.enabled  宿主形态允许（standalone）
 * @param {import('vue').ComputedRef<boolean>} options.active   空态会话（无消息）
 * @param {import('vue').ComputedRef<string>} options.placeholder
 * @param {import('vue').ComputedRef<boolean>} options.disabled
 * @param {import('vue').ComputedRef<boolean>} options.reduced
 * @param {import('vue').ComputedRef<boolean>} [options.enterToSend] 全局 AI 偏好：Enter 发送
 * @param {import('vue').ComputedRef<boolean>} [options.coarsePointer] 触屏/粗指针：Enter 固定换行
 * @param {(text: string) => void} options.onSend
 */
export function useBolekHomeIsland({
  rootRef,
  enabled,
  active,
  placeholder,
  disabled,
  reduced,
  enterToSend,
  coarsePointer,
  onSend,
}) {
  /** 岛真的挂上了（React 已 render 过一帧）。 */
  const ready = ref(false);
  /** 路由失活（KeepAlive）时暂停头像动画。 */
  const deactivated = ref(false);

  let reactRoot = null;
  let islandElement = null;
  let disposed = false;
  let booted = false;
  let resizeObserver = null;

  /* 锚点由模板的 `data-boh-home-anchor` 标记、在页面根内查（不用模板 ref：
     BolekMain 有 400 行薄壳阈值，能不加绑定就不加）。 */
  const resolveHost = () => rootRef.value?.querySelector?.('[data-boh-home-anchor]') || null;

  /** 岛此刻是否该盖在页面最上层：挂载成功 ∧ 当前是空态 ∧ 宿主允许。 */
  const isHomeIslandActive = computed(() => ready.value && enabled.value && active.value);

  const renderIsland = () => {
    if (!reactRoot || !islandElement) return;
    const { createElement: h, Island } = islandElement;
    reactRoot.render(
      h(Island, {
        placeholder: placeholder.value,
        disabled: disabled.value,
        reduced: reduced.value,
        paused: deactivated.value || !isHomeIslandActive.value,
        enterToSend: enterToSend ? Boolean(enterToSend.value) : true,
        coarsePointer: coarsePointer ? Boolean(coarsePointer.value) : false,
        onSend: (text) => onSend(text),
      }),
    );
  };

  /** 聚焦岛内可见输入框（⌘K 二次触发 / 壳的 focusComposer）；岛未接管时返回 false。 */
  const focusInput = () => {
    if (!isHomeIslandActive.value) return false;
    const input = rootRef.value?.querySelector?.('.bohx-input') || null;
    if (!input) return false;
    input.focus();
    return true;
  };

  async function boot() {
    if (booted || disposed) return;
    if (!enabled.value) return;
    /* 默认开；`?bohHome=0` 退出（hash 路由下 query 可能写在 hash 里，两处都认）。 */
    const hashQuery = location.hash.split('?')[1] || '';
    const flag =
      new URLSearchParams(location.search).get('bohHome') ||
      new URLSearchParams(hashQuery).get('bohHome');
    if (flag === '0') return;
    if (!hasWebGL2()) return;

    const host = resolveHost();
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      // 真·未布局（后台页签被隐藏）不加载；等它获得尺寸再补挂，期间 Vue 空态照常。
      resizeObserver = new ResizeObserver(() => {
        const next = resolveHost()?.getBoundingClientRect();
        if (!next || (!next.width && !next.height)) return;
        resizeObserver?.disconnect();
        resizeObserver = null;
        void boot();
      });
      resizeObserver.observe(host);
      return;
    }

    booted = true;
    try {
      const [React, mod, { createRoot }] = await Promise.all([
        import('react'),
        import('@/islands/bolek/BolekHomeIsland'),
        import('react-dom/client'),
      ]);
      const anchor = resolveHost();
      if (disposed || !anchor) return;
      islandElement = { createElement: React.createElement, Island: mod.default };
      reactRoot = createRoot(anchor);
      renderIsland();
      ready.value = true;
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn('[bolek-home-island] React 空态未启用，保留原 Vue 空态', error);
      }
    }
  }

  onMounted(() => {
    void boot();
  });

  watch(
    () => [
      placeholder.value,
      disabled.value,
      reduced.value,
      isHomeIslandActive.value,
      enterToSend?.value,
      coarsePointer?.value,
    ],
    () => renderIsland(),
  );

  onDeactivated(() => {
    deactivated.value = true;
    renderIsland();
  });

  onActivated(() => {
    deactivated.value = false;
    renderIsland();
  });

  onBeforeUnmount(() => {
    disposed = true;
    resizeObserver?.disconnect();
    resizeObserver = null;
    reactRoot?.unmount();
    reactRoot = null;
    islandElement = null;
    ready.value = false;
  });

  return { isHomeIslandActive, focusInput };
}
