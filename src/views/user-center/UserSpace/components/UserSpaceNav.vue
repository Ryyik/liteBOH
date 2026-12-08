<!--
  UserSpaceNav — UserSpace 公共导航壳（S0a 抽离）

  竖屏渲染底部胶囊（UserSpaceBottomNav），横屏渲染左侧竖栏（UserSpaceSideRail），
  二者共用同一份 navItems 与同一套事件，各自可见性仍由子组件内 CSS 媒体查询决定。

  本组件只是把两套导航收成一个「公共件」：故意用 **多根 fragment**（无包裹元素），
  因此渲染出来的 DOM 仍是 .user-space-page 的直接子节点，布局/选择器关系与抽离前完全一致。
-->
<template>
  <UserSpaceSideRail
    :nav-items="navItems"
    :current-tab="activeBottomNavId"
    :active-action="composerOpen ? 'compose' : ''"
    :has-unread-messages="hasUnreadMessages"
    :unread-count="unreadCount"
    :current-theme="currentTheme"
    :is-logged-in="isLoggedIn"
    @preload-tab="$emit('preload-tab', $event)"
    @nav-click="$emit('nav-click', $event)"
    @action="$emit('action', $event)"
  />
  <UserSpaceBottomNav
    :hidden="isBottomNavHidden"
    :ai-overlay-open="isAiOverlayOpen"
    :nav-items="navItems"
    :current-tab="activeBottomNavId"
    :nav-indicator-style="navIndicatorStyle"
    :has-unread-messages="hasUnreadMessages"
    :unread-count="unreadCount"
    @preload-tab="$emit('preload-tab', $event)"
    @nav-click="$emit('nav-click', $event)"
    @expand-request="$emit('expand-request')"
  />
</template>

<script setup>
import UserSpaceSideRail from './UserSpaceSideRail.vue';
import UserSpaceBottomNav from './UserSpaceBottomNav.vue';

defineOptions({ name: 'UserSpaceNav' });

defineProps({
  navItems: { type: Array, required: true },
  activeBottomNavId: { type: String, required: true },
  composerOpen: { type: Boolean, default: false },
  hasUnreadMessages: { type: Boolean, default: false },
  unreadCount: { type: Number, default: 0 },
  currentTheme: { type: String, default: 'light' },
  isLoggedIn: { type: Boolean, default: false },
  isBottomNavHidden: { type: Boolean, default: false },
  isAiOverlayOpen: { type: Boolean, default: false },
  navIndicatorStyle: { type: Object, default: () => ({}) },
});

defineEmits(['preload-tab', 'nav-click', 'action', 'expand-request']);
</script>
