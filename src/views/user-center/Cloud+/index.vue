<script setup>
/**
 * Cloud+ 页面入口 — 异步懒加载，减少首屏 JS 体积。
 *
 * ⚠️ `defineOptions({ name })` 不能删：App.vue 的 <KeepAlive :include> 按**组件名**
 * 放行缓存，本名必须与路由表 `/user-space/note` 的 `meta.keepAliveName` 逐字一致，
 * 否则「图库」会静默退回每次重挂（2026-11-05 的整页重载就是这条断的）。
 *
 * ⚠️ 2026-12-22：**不再包 <Suspense>**。路由 loader（routes/user-space.ts 的
 * loadCloudPlusPage）已经把壳与 CloudPlusMain 一起 await —— 到达这里时模块必然
 * 在缓存里；createPanelAsync 包一层只是再等一个 microtask。之前外面还套
 * Suspense fallback，实测桌面切「图库」时会先闪一帧 `cp-suspense` 骨架再换真页面
 * （屏内文字骤降到 ~19 字）—— 白屏感就来自它。现在直接渲染面板：
 * loader 等待期间屏幕停在旧页（vue-router 原子导航），没有任何中间帧。
 */
import { createPanelAsync } from '@/utils/async-component.js';

defineOptions({ name: 'CloudPlusPage' });

const CloudPlusMain = createPanelAsync(() => import('./CloudPlusMain.vue'), {
  label: 'CloudPlusMain',
});
</script>

<template>
  <CloudPlusMain v-bind="$attrs" />
</template>
