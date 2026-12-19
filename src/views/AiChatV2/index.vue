<template>
  <div ref="host" class="boh-ai-root" />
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
 * 宿主 → 岛的桥接（岛暴露 mount / openSession / consumeHandoff；后两者 Task 14 补齐，
 * 这里一律可选链调用）：
 *   · `?surface=work`（route.query 或 hash query）→ 派发 `boh-ai:set-surface`（App.tsx 监听）；
 *   · pending 会话交接 → `consumeHandoff()` 取 id → `openSession(id)`；
 *   · route.query.session 变化 → `openSession(id)`（keepAlive 下切 query 不会重挂）。
 * 加载失败（动态 import / 挂载抛错）显示兜底 UI，重试重新 import 并挂载。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

defineOptions({ name: 'BolekChatPage' });

const SURFACE_EVENT = 'boh-ai:set-surface';

const host = ref(null);
const loadError = ref(false);
const route = useRoute();

/** 岛命名空间（`@/islands/ai-chat/index.tsx`）与卸载函数；加载失败时保持 null */
let island = null;
let dispose = null;

/** 只看当前 `#/ai-chat…` 的 hash query：显式 `surface=work` 才算 Work（App.tsx 首次挂载也读 hash）。 */
const hashSurfaceIsWork = () => {
  const hash = window.location.hash || '';
  const queryIndex = hash.indexOf('?');
  if (queryIndex === -1) return false;
  return new URLSearchParams(hash.slice(queryIndex + 1)).get('surface') === 'work';
};

const isChatRoute = () => route.name === 'AiChat';

/** 路由 query 或 hash query 指定了 Work 时，经事件通知岛内 App 切形态（App 自己也会读初始 hash）。 */
const applySurface = () => {
  if (!isChatRoute()) return;
  if (route.query.surface === 'work' || hashSurfaceIsWork()) {
    window.dispatchEvent(new CustomEvent(SURFACE_EVENT, { detail: 'work' }));
  }
};

const openSessionFromQuery = () => {
  if (!isChatRoute()) return;
  const id = route.query.session;
  if (typeof id === 'string' && id) {
    island?.openSession?.(id);
  }
};

const mount = async () => {
  loadError.value = false;
  try {
    island = await import('@/islands/ai-chat/index.tsx');
    if (!host.value) return;
    dispose = island.mount(host.value);
    applySurface();
    openSessionFromQuery();
    const pending = island.consumeHandoff?.();
    if (pending) {
      island.openSession?.(String(pending));
    }
  } catch (error) {
    island = null;
    dispose = null;
    loadError.value = true;
    if (import.meta.env.DEV) {
      console.warn('[ai-chat] React 岛加载失败', error);
    }
  }
};

onMounted(mount);
watch(() => route.query.surface, applySurface);
watch(() => route.query.session, openSessionFromQuery);

onBeforeUnmount(() => {
  dispose?.();
  dispose = null;
  island = null;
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
