<template>
  <!-- 通知设置页（2026-11-10 换新，2026-11-24 页头改极简）
       旧壳：居中大标题「通知设置」+ 副标题 + 顶部 72px 硬内边距 + 24px 容器内边距
       ⇒ 标题离屏幕顶部一大截（用户截图里的「顶部空隙过大」就是它）。
       新壳：与设置二级页**完全同构** —— SettingsSubpageHeader（圆形返回 + 居中标题）+ 卡片。
       进入时实测导航岛在不在：邮件直链进来时有岛（78px），没有就归零。
       2026-11-24：竖屏下本页也进入沉浸态（不挂导航岛、占满整屏），留白随之归零；
       横屏保留导航岛。 -->
  <div
    class="settings-page notification-settings-page"
    :style="{ '--userspace-nav-h': shellTop + 'px', paddingTop: shellTop + 'px' }"
  >
    <div class="ns-shell">
      <SettingsSubpageHeader title="通知设置" @back="goBack" />

      <NotificationSettings />
    </div>
  </div>
</template>

<script setup>
/**
 * 通知设置页。
 *
 * ⚠️ 路由路径仍是 `/user-space/pushplus-settings`（2026-11-10 删除 Pushplus 时刻意没改）：
 *    这个 slug 已经写进了**已发出的邮件**里（生日 / 关注动态 / 审核结果三封的页脚
 *    「去关闭」都指它），改路径会让历史邮件里的链接 404。
 *    对外名（页面标题、入口文案、组件名）已全部改成「通知设置」，路径属于兼容层，
 *    与 `router/routes/compat.ts` 里的 `/pushplus` 旧链同性质。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
/* 设置玻璃单源（2026-12-11 批 4）：本页是独立路由宿主，与 UserSpaceMain 各加载一次；
   面板组件自身不再 scoped @import。 */
import '@/views/user-center/UserSpace/styles/settings-glass.css';
import NotificationSettings from '@/components/NotificationSettings/index.vue';
import SettingsSubpageHeader from './UserSpace/components/SettingsSubpageHeader.vue';
import { resolveSettingsBackLocation } from '@/utils/user-space-navigation.js';
import { isInternalHistoryBack } from '@/utils/profile-return-state.js';
import { setSettingsImmersive, settingsWideViewport } from '@/composables/useSettingsChrome.js';

const router = useRouter();
const route = useRoute();

/* 顶部留白 = 导航岛实测高度；岛不渲染（深链 / 全屏子页）时归零，不留白档。 */
const navTopOffset = ref(78);
const syncNavTopOffset = () => {
  const el = document.getElementById('unified-nav-container');
  if (!el) {
    navTopOffset.value = 0;
    return;
  }
  const h = Math.round(el.getBoundingClientRect().height);
  const minH = Math.round(Number.parseFloat(getComputedStyle(el).minHeight) || 0);
  navTopOffset.value = minH > 0 ? Math.min(h, minH) : h;
};

/* 多媒体查询（竖屏）才沉浸：横屏照挂导航岛（用户口径「横屏还是挂导航栏的」）。
   ⚠️ 本页是**独立路由**（/user-space/pushplus-settings），路由判据里已经把它当子页隐藏了，
      但那条只管"有没有 view 参数"，横屏时同样会隐藏 —— 所以这里必须按视口自己判一次，
      与设置壳内那套（ProfileSettingsPanel 的 immersiveSubpage）同口径。 */
const immersive = computed(() => !settingsWideViewport.value);
const shellTop = computed(() => (immersive.value ? 0 : navTopOffset.value));

/* 沉浸态必须随视口翻转**实时**更新：
   · 只在 onMounted 设一次的话，竖屏 → 横屏后 settingsImmersive 会停在 true，
     而导航岛要重新出现（横屏规则放行），状态与屏幕对不上；
   · 横屏侧同一轮 resize 里量 navTopOffset 时，导航岛还没被 Vue 渲染出来 ⇒
     读不到元素记成 0，页头会被浮岛压住。所以等 nextTick 后再补量一次。
   immediate 保证深链直达时首帧就是正确档位，不会先挂一帧岛再消失。 */
watch(
  immersive,
  (value) => {
    setSettingsImmersive(value);
    void nextTick(syncNavTopOffset);
  },
  { immediate: true },
);

onMounted(() => {
  syncNavTopOffset();
  window.addEventListener('resize', syncNavTopOffset, { passive: true });
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', syncNavTopOffset);
  setSettingsImmersive(false);
});

/* 返回：站内有来路（从用户空间 / Cloud+ 设置等 push 进来）就回原处，不新增历史；
   邮件直链 / 新标签等无站内来路时才按 `from` 兜底 —— 且默认落到「设置 → 通知设置」
   子页（`?tab=settings&view=notification-settings`），不再丢 view 回「我」页作品分段。
   （view 取值登记在 config/settings-pages.js，与设置壳内联面板同一个 id。） */
const NOTIFICATION_SETTINGS_FALLBACK = {
  path: '/user-space',
  query: { tab: 'settings', view: 'notification-settings' },
};

const goBack = () => {
  const historyBack = typeof window !== 'undefined' ? window.history.state?.back : null;
  if (isInternalHistoryBack(historyBack)) {
    router.back();
    return;
  }
  /* 旧设置入口带 `?from=userspace-settings`：resolveSettingsBackLocation 只回设置
     首页（丢 view），本页对应的是「设置 → 通知设置」子页，直接回该子页。 */
  if (String(route?.query?.from || '').trim() === 'userspace-settings') {
    router.replace(NOTIFICATION_SETTINGS_FALLBACK);
    return;
  }
  router.replace(resolveSettingsBackLocation(route, NOTIFICATION_SETTINGS_FALLBACK));
};
</script>

<style scoped>
.notification-settings-page {
  /* 底色 / 暗色翻转由 .settings-page 提供（settings-glass.css 单一源） */
}

/* 与设置页右栏同宽同边距：卡片左边线在竖屏上与「设置」子页对齐 */
.ns-shell {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 680px;
  margin: 0 auto;
  padding: 8px 12px 60px;
  box-sizing: border-box;
}

@media (max-width: 767px) {
  .ns-shell {
    padding: 6px 16px 100px;
  }
}
</style>
