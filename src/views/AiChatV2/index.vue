<template>
  <div ref="host" class="boh-ai-root" @click="onForumCardClick" />
  <div v-if="loadError" class="boh-ai-error" role="alert">
    <span>AI 加载失败，请检查网络后重试</span>
    <button type="button" class="boh-ai-error-retry" @click="mount">重试</button>
  </div>
</template>

<script setup>
/**
 * /ai-chat —— Bolek 对话整页（V2 React 岛宿主，2026-12-19 原地替换 V1，plans/053 Task 13）
 *
 * 形态：整页 React 岛。Vue 只负责「给一个占满视口的容器 + 卸载时收拾干净 +
 * 把宿主路由的 query / 会话交接转发给岛」，界面本体、会话状态、流式渲染全在
 * `src/islands/ai-chat/` 里。
 *
 * 路由：`/ai-chat` meta 带 `keepAlive`（切页不销毁），组件名必须与路由的
 * `keepAliveName` 逐字一致 —— `BolekChatPage`（tests/unit/keep-alive-names.test.js 会拦；
 * 不一致不会报错，只会静默不缓存）。
 *
 * KeepAlive：切走是 deactivate 而非 unmount（流继续、岛不拆），宿主侧必须：
 *   · `onDeactivated` → `island.setActive(false)`：撤掉 `boh-ai-active` / 主题监听 / 激活态 /
 *     移动端滚锁，否则这些全站副作用会泄漏到其他路由；
 *   · `onActivated`（以及首次 `onMounted`，两者首次都会跑、靠 `mounting` 去重）→ 重放
 *     激活桥接：`setActive(true)`、surface、route.query.session、消费 pending 会话交接。
 *     交接是读后即清的单例，只在 mount 里消费的话 KeepAlive 复活会扑空。
 *
 * 宿主 → 岛的显式契约（plans/054 · Lane B，取代 CustomEvent + 模块单例）：
 *   · `mount(host, { surface, sessionId })`：`?surface=work`（route.query 或 hash query）
 *     直接作为参数传给岛（岛内 `applySurface` 写 settings 真源 + 同步 hash）；
 *   · `?session=` → `island.openSession(id)`（与 handoff 同一条路）；
 *   · pending 会话交接 → `island.consumeHandoff()` 取 id → `island.openSession(id)`；
 *   · route.query.surface 变化 → `island.setSurface(surface)`（keepAlive 下切 query 不会重挂）；
 *   · route.query.session 变化 → `island.openSession(id)`。
 * 加载失败（动态 import / 挂载抛错）显示兜底 UI，重试重新 import 并挂载（重复挂载先拆旧 root）。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { openForumPost } from '@/composables/usePostDetailModal.js';

defineOptions({ name: 'BolekChatPage' });

const host = ref(null);
const router = useRouter();
/* 同 BolekSiteCards：论坛帖卡由 Vue 宿主事件委托，普通左键走 openForumPost。 */
const onForumCardClick = (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  const anchor = event.target?.closest?.('a.boh-card-forum');
  if (!anchor || !host.value?.contains(anchor)) return;
  const match = /^#\/forum\/post\/([^/?#]+)(?:\?([^#]*))?/.exec(anchor.getAttribute('href') || '');
  if (!match) return;
  event.preventDefault();
  const query = Object.fromEntries(new URLSearchParams(match[2] || ''));
  openForumPost({ router, postId: match[1], query });
};
const loadError = ref(false);
const route = useRoute();

/** 岛命名空间（`@/islands/ai-chat/index.tsx`）与卸载函数；加载失败时保持 null */
let island = null;
let dispose = null;
/** 进行中的挂载（并发 onMounted/onActivated/重试共享同一个 promise，避免重复 createRoot） */
let mounting = null;
/** KeepAlive 失活标记：挂载异步落定时若已切走，不能把全局副作用留在别的页面 */
let deactivated = false;

/** 只看当前 `#/ai-chat…` 的 hash query：显式 `surface=work` 才算 Work（岛首次挂载也读 hash）。 */
const hashSurfaceIsWork = () => {
  const hash = window.location.hash || '';
  const queryIndex = hash.indexOf('?');
  if (queryIndex === -1) return false;
  return new URLSearchParams(hash.slice(queryIndex + 1)).get('surface') === 'work';
};

const isChatRoute = () => route.name === 'AiChat';

/**
 * 宿主解析出的 surface：route.query 优先，其次 hash query；都没有返回 undefined（岛内按现有设置）。
 * 无显式 query 时**不能**猜成 chat：settings.surface（localStorage `boh-ai:surface`）是持久化真源，
 * 猜 chat 会把用户上次选的 Work 覆盖掉（离开再经无 query 入口回来会被打回 chat，hash 的 surface=work 也被删）。
 */
const resolveSurface = () => {
  if (!isChatRoute()) return undefined;
  const explicit = route.query.surface;
  if (explicit === 'work' || explicit === 'chat') return explicit;
  if (hashSurfaceIsWork()) return 'work';
  return undefined;
};

const openSessionFromQuery = () => {
  if (!isChatRoute()) return;
  const id = route.query.session;
  if (typeof id === 'string' && id) {
    island?.openSession?.(id);
  }
};

/** 激活期的宿主→岛桥接（首次挂载与 KeepAlive 复活共用，幂等）。 */
const wireActivation = () => {
  if (!island || !dispose) return;
  island.setActive?.(true);
  const surface = resolveSurface();
  if (surface) island.setSurface?.(surface);
  openSessionFromQuery();
  // 交接是读后即清的单例：KeepAlive 复活不会再走 mount，必须在这里也消费
  const pending = island.consumeHandoff?.();
  if (pending) {
    island.openSession?.(String(pending));
  }
};

const mount = () => {
  if (mounting) return mounting;
  mounting = (async () => {
    loadError.value = false;
    try {
      const mod = await import('@/islands/ai-chat/index.tsx');
      if (!host.value) return;
      // 重试/重复挂载：先拆旧 root，避免同一容器重复 createRoot（React 告警 + 泄漏）
      if (dispose) {
        dispose();
        dispose = null;
      }
      dispose = mod.mount(host.value, { surface: resolveSurface() });
      island = mod;
      if (deactivated) {
        island.setActive?.(false);
      } else {
        wireActivation();
      }
    } catch (error) {
      island = null;
      dispose = null;
      loadError.value = true;
      if (import.meta.env.DEV) {
        console.warn('[ai-chat] React 岛加载失败', error);
      }
    } finally {
      mounting = null;
    }
  })();
  return mounting;
};

/** 激活入口：已挂载（KeepAlive 复活）直接重放桥接，尚未挂载（首次 / 重试）先挂载。 */
const activate = () => {
  deactivated = false;
  if (island && dispose) {
    wireActivation();
    return;
  }
  void mount();
};

onMounted(() => {
  activate();
});
// KeepAlive：首次挂载时 onActivated 也会触发（靠 mounting 去重）；之后每次切回重放 surface / 交接
onActivated(() => {
  activate();
});
onDeactivated(() => {
  deactivated = true;
  island?.setActive?.(false);
});
watch(
  () => route.query.surface,
  () => {
    const surface = resolveSurface();
    if (surface) island?.setSurface?.(surface);
  },
);
watch(() => route.query.session, openSessionFromQuery);

onBeforeUnmount(() => {
  deactivated = true;
  dispose?.();
  dispose = null;
  island = null;
  mounting = null;
});
</script>

<style scoped>
.boh-ai-error {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  background-color: var(--boh-bg-primary);
  color: var(--boh-text-secondary);
  font-size: 14px;
  line-height: 20px;
  text-align: center;
}

.boh-ai-error-retry {
  padding: 8px 20px;
  border: 1px solid var(--boh-border-primary);
  border-radius: 999px;
  background-color: var(--boh-bg-secondary);
  color: var(--boh-text-primary);
  font-size: 14px;
  line-height: 20px;
  cursor: pointer;
}

.boh-ai-error-retry:hover {
  background-color: var(--boh-bg-tertiary);
}
</style>
