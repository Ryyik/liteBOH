<script setup>
/**
 * Cloud+ 页面入口 — 异步懒加载，减少首屏 JS 体积。
 *
 * ⚠️ `defineOptions({ name })` 不能删：App.vue 的 <KeepAlive :include> 按**组件名**
 * 放行缓存，本名必须与路由表 `/user-space/note` 的 `meta.keepAliveName` 逐字一致，
 * 否则「图库」会静默退回每次重挂（2026-11-05 的整页重载就是这条断的）。
 */
import { createPanelAsync } from '@/utils/async-component.js';

defineOptions({ name: 'CloudPlusPage' });

const CloudPlusMain = createPanelAsync(() => import('./CloudPlusMain.vue'), {
  label: 'CloudPlusMain',
});
</script>

<template>
  <Suspense>
    <template #default>
      <CloudPlusMain v-bind="$attrs" />
    </template>
    <template #fallback>
      <div class="cp-suspense" aria-hidden="true">
        <div class="cp-suspense-head">
          <div class="cp-suspense-title animate-skeleton-wave"></div>
          <div class="cp-suspense-action animate-skeleton-wave"></div>
        </div>
        <div class="cp-suspense-grid">
          <div
            v-for="i in 12"
            :key="`cp-suspense-tile-${i}`"
            class="cp-suspense-tile animate-skeleton-wave"
          ></div>
        </div>
      </div>
    </template>
  </Suspense>
</template>

<style scoped>
.cp-suspense {
  padding: 16px;
  max-width: 1200px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.cp-suspense-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.cp-suspense-title {
  width: 200px;
  height: 26px;
  border-radius: 8px;
}

.cp-suspense-action {
  width: 110px;
  height: 36px;
  border-radius: 10px;
}

.cp-suspense-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 2px;
}

.cp-suspense-tile {
  aspect-ratio: 1 / 1;
}

@media (max-width: 640px) {
  .cp-suspense-grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 1px;
  }
}
</style>
