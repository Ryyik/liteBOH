<script setup>
/**
 * UserSpaceShell — 页面根 + 公共导航 + 全局浮层 + 3 个隐藏文件输入（2026-12-10 S0b）。
 *
 * 职责边界（蓝图 §4）：
 *   · 根 `.user-space-page` 的 data-theme / tab-transition-* / tab-no-replay /
 *     community-tab-active 与 `--userspace-nav-h` 岛高实测归本组件；
 *   · 三个隐藏 input 与裁切 / alert 浮层跨 tab 唯一一份 —— 上传链在
 *     useUserSpaceUploads，本组件只承接 ref 绑定与事件出口；
 *   · 各 tab 页仍由宿主经默认插槽塞进来（滚动容器 / URL 层 / 切换编排都在宿主）。
 *
 * ⚠️ 根节点不能换成 fragment：21 条页级 CSS 与侧栏规则都挂在 .user-space-page 上。
 * ⚠️ data-theme 的唯一写入点就是这里的 `:data-theme` 绑定 —— 宿主曾有
 *    onMounted querySelector + setAttribute 的第二写手（2026-12-10 已删，两个真源）。
 */
import { nextTick, onMounted, onUnmounted, ref } from 'vue';
import UserSpaceNav from './UserSpaceNav.vue';
import CommonAlertModal from '@/components/CommonAlertModal.vue';
import { createPanelAsync } from '@/utils/async-component.js';

const AvatarCropModal = createPanelAsync(() => import('@/components/AvatarCropModal.vue'), {
  label: 'AvatarCropModal',
  silent: true,
});

const props = defineProps({
  currentTheme: { type: String, default: '' },
  tabTransitionDirection: { type: String, default: '' },
  tabNoReplay: { type: Boolean, default: false },
  communityTabActive: { type: Boolean, default: false },
  navItems: { type: Array, default: () => [] },
  activeBottomNavId: { type: String, default: '' },
  composerOpen: { type: Boolean, default: false },
  hasUnreadMessages: { type: Boolean, default: false },
  unreadCount: { type: Number, default: 0 },
  isLoggedIn: { type: Boolean, default: false },
  isBottomNavHidden: { type: Boolean, default: false },
  isAiOverlayOpen: { type: Boolean, default: false },
  navIndicatorStyle: { type: [Object, String], default: undefined },
  /* 三个隐藏 input 的赋值器（函数 ref）：宿主不能直接传 ref 对象 ——
     Vue 模板会把顶层 ref 自动解包成当前值（挂载时 null），壳的 :ref 就绑不上。 */
  setAvatarInputRef: { type: Function, default: null },
  setProfileBackgroundInputRef: { type: Function, default: null },
  setPointsCardInputRef: { type: Function, default: null },
  showCropModal: { type: Boolean, default: false },
  cropImageSrc: { type: String, default: '' },
  isProcessingCrop: { type: Boolean, default: false },
  cropModalTitle: { type: String, default: '' },
  cropModalHint: { type: String, default: '' },
  cropModalSubHint: { type: String, default: '' },
  cropModalAspectRatio: { type: [Number, String], default: undefined },
  cropModalShape: { type: String, default: '' },
  alertState: { type: Object, required: true },
});

const emit = defineEmits([
  'preload-tab',
  'nav-click',
  'rail-action',
  'expand-request',
  'avatar-file-change',
  'background-file-change',
  'points-card-file-change',
  'crop-confirm',
  'crop-visible',
  'alert-visible',
]);

const pageRootRef = ref(null);
let navIslandResizeObserver = null;

/**
 * 岛高 → --userspace-nav-h。
 * ⚠️ 只上报「收起态」高度（钳制到 container 的 min-height）：岛展开——不管
 * 状态卡还是全局搜索面板——都是悬浮层，页面内容不应为它让位。
 * 2026-09-27 用户实测：全局搜索一出结果，内容区被推下去 200px+。
 */
const syncUserspaceNavHeight = () => {
  const root = pageRootRef.value;
  if (!root) return;
  const island = document.getElementById('unified-nav-container');
  if (!island) return;
  const measured = Math.ceil(island.getBoundingClientRect().height);
  const restHeight = Number.parseFloat(getComputedStyle(island).minHeight) || 0;
  const h = restHeight > 0 ? Math.min(measured, Math.ceil(restHeight)) : measured;
  if (h > 0) root.style.setProperty('--userspace-nav-h', `${h}px`);
  if (h > 0) root.style.setProperty('--userspace-rail-top-h', `${h}px`);
};

onMounted(() => {
  void nextTick(syncUserspaceNavHeight);
  const islandEl = document.getElementById('unified-nav-container');
  if (islandEl && typeof ResizeObserver !== 'undefined') {
    navIslandResizeObserver = new ResizeObserver(syncUserspaceNavHeight);
    navIslandResizeObserver.observe(islandEl);
  }
});

onUnmounted(() => {
  if (navIslandResizeObserver) {
    navIslandResizeObserver.disconnect();
    navIslandResizeObserver = null;
  }
});
</script>

<template>
  <div
    ref="pageRootRef"
    class="user-space-page"
    :class="{
      'tab-transition-forward': props.tabTransitionDirection === 'forward',
      'tab-transition-back': props.tabTransitionDirection === 'back',
      'tab-no-replay': props.tabNoReplay,
      'community-tab-active': props.communityTabActive,
    }"
    :data-theme="props.currentTheme"
  >
    <input
      type="file"
      :ref="props.setAvatarInputRef"
      class="hidden-file-input"
      accept="image/*"
      @change="emit('avatar-file-change', $event)"
    />
    <input
      type="file"
      :ref="props.setProfileBackgroundInputRef"
      class="hidden-file-input"
      accept="image/*"
      @change="emit('background-file-change', $event)"
    />
    <input
      type="file"
      :ref="props.setPointsCardInputRef"
      class="hidden-file-input"
      accept="image/jpeg,image/png,image/webp"
      @change="emit('points-card-file-change', $event)"
    />

    <slot />

    <!-- 公共导航壳（S0a）：竖屏底栏 ⇄ 横屏左栏收成一个组件，多根 fragment 保持 DOM 同级。 -->
    <UserSpaceNav
      :nav-items="props.navItems"
      :active-bottom-nav-id="props.activeBottomNavId"
      :composer-open="props.composerOpen"
      :has-unread-messages="props.hasUnreadMessages"
      :unread-count="props.unreadCount"
      :current-theme="props.currentTheme"
      :is-logged-in="props.isLoggedIn"
      :is-bottom-nav-hidden="props.isBottomNavHidden"
      :is-ai-overlay-open="props.isAiOverlayOpen"
      :nav-indicator-style="props.navIndicatorStyle"
      @preload-tab="emit('preload-tab', $event)"
      @nav-click="emit('nav-click', $event)"
      @action="emit('rail-action', $event)"
      @expand-request="emit('expand-request')"
    />

    <CommonAlertModal
      :visible="props.alertState.visible"
      :type="props.alertState.type"
      :title="props.alertState.title"
      :message="props.alertState.message"
      @update:visible="emit('alert-visible', $event)"
    />

    <AvatarCropModal
      v-if="props.showCropModal"
      :visible="props.showCropModal"
      :image-src="props.cropImageSrc"
      :loading="props.isProcessingCrop"
      :title="props.cropModalTitle"
      :hint="props.cropModalHint"
      :sub-hint="props.cropModalSubHint"
      :aspect-ratio="props.cropModalAspectRatio"
      :shape="props.cropModalShape"
      @update:visible="emit('crop-visible', $event)"
      @confirm="emit('crop-confirm', $event)"
    />
  </div>
</template>

<style scoped>
/* 三个隐藏 input 随壳搬走 —— 规则必须跟着搬：宿主 scoped 的 [data-v] 不会落在
   壳渲染的节点上，留在原文件就失效（实测三个 input 变 30px 静态块把整页推下 91px）。 */
.hidden-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
  overflow: hidden;
}
</style>
