<script setup>
/**
 * SettingsPanel — 设置屏内容侧（2026-12-10 P1 从 UserSpaceMain 抽出）。
 *
 * 只承接「login-prompt / 名牌面板 / 12 个三级子页」；URL 三层（?view/?group/?panel）、
 * 两栏断点（body.is-rail-compact）、上传裁剪与页根 data-theme **全部留宿主**：
 * · 外层 .tab-page.settings-shell 是滚动容器（setTabPageRef('settings')），不能搬；
 * · twoPane 只吃宿主 prop —— 不许在这里再写第二份 matchMedia（断点唯一真源）；
 * · 子页切换必须保持 v-if：DataExportPanel 有轮询，常驻会变后台轮询。
 *
 * P1 阶段仍是「机械镜像」：props/emits 原样透传，后续 P2/P3 再把派生与副作用内化。
 */
import { User } from 'lucide-vue-next';
import { createPanelAsync } from '@/utils/async-component.js';

defineProps({
  isLoggedIn: { type: Boolean, default: false },
  userInfo: { type: Object, default: () => ({}) },
  cloudPlusUsageText: { type: String, default: '' },
  dataPrivacyStatusText: { type: String, default: '' },
  themeDisplayText: { type: String, default: '' },
  isHomeCatActive: { type: Boolean, default: false },
  currentTheme: { type: String, default: '' },
  currentThemePreference: { type: String, default: '' },
  avatarUrl: { type: String, default: '' },
  hideOnlineStatus: { type: Boolean, default: false },
  hideFollowData: { type: Boolean, default: false },
  followMailEnabled: { type: Boolean, default: false },
  followMailWindow: { type: String, default: '' },
  followMailCanRealtime: { type: Boolean, default: false },
  followMailDigest: { type: String, default: '' },
  twoPane: { type: Boolean, default: false },
  /** ?view= 的镜像（白名单归一见宿主） */
  page: { type: String, default: 'home' },
  inlinePanel: { type: String, default: '' },
  inlinePanelTitle: { type: String, default: '' },
  /** ?group= 的镜像（左目录组页） */
  group: { type: String, default: '' },
  /** ?panel= 的镜像（仅 account-security 有意义） */
  securityPanel: { type: String, default: 'email' },
  isAdmin: { type: Boolean, default: false },
});

const emit = defineEmits([
  'login',
  'back',
  'close-page',
  /** (pageId, opts?) —— opts.securityPanel 仅 account-security 使用 */
  'open-page',
  'open-group',
  'close-group',
  'change-avatar',
  'theme-change',
  'logout',
  'data-navigate',
  'toggle-hide-online',
  'toggle-hide-follow-data',
  'toggle-follow-mail',
  'choose-mail-window',
  'choose-mail-digest',
]);

const ProfileSettingsPanel = createPanelAsync(
  () => import('./components/ProfileSettingsPanel.vue'),
  { label: 'ProfileSettingsPanel' },
);
const AvatarFramePanel = createPanelAsync(() => import('./components/AvatarFramePanel.vue'), {
  label: 'AvatarFramePanel',
  silent: true,
});
const NotificationSettingsInline = createPanelAsync(
  () => import('@/components/NotificationSettings/index.vue'),
  { label: 'NotificationSettings', silent: true },
);
const DataPrivacyPanel = createPanelAsync(() => import('./components/DataPrivacyPanel.vue'), {
  label: 'DataPrivacyPanel',
});
const DataExportPanel = createPanelAsync(() => import('./components/DataExportPanel.vue'), {
  label: 'DataExportPanel',
});
const AccountSecurityPanel = createPanelAsync(
  () => import('./components/AccountSecurityPanel.vue'),
  { label: 'AccountSecurityPanel' },
);
const ThemePanel = createPanelAsync(() => import('./components/ThemePanel.vue'), {
  label: 'ThemePanel',
  silent: true,
});
const VersionPanel = createPanelAsync(() => import('./components/VersionPanel.vue'), {
  label: 'VersionPanel',
  silent: true,
});
const ShippingAddressPanel = createPanelAsync(
  () => import('./components/ShippingAddressPanel.vue'),
  { label: 'ShippingAddressPanel' },
);
const PhotoAlbumsPanel = createPanelAsync(() => import('./components/PhotoAlbumsPanel.vue'), {
  label: 'PhotoAlbumsPanel',
});
const CloudPlusPanel = createPanelAsync(() => import('./components/CloudPlusPanel.vue'), {
  label: 'CloudPlusPanel',
});

const openPage = (pageId, opts = {}) => emit('open-page', pageId, opts);
</script>

<template>
  <div v-if="!isLoggedIn" class="login-prompt">
    <User class="login-prompt-icon" :size="34" :stroke-width="1.7" aria-hidden="true" />
    <h3 class="login-prompt-title">登录以查看我的</h3>
    <p class="login-prompt-desc">登录后可以访问我的空间和更多功能</p>
    <button class="login-prompt-btn" @click="emit('login')">立即登录</button>
  </div>
  <!-- 2026-11-04 硬切审计 P1-5：登录成功后内容侧补淡入 -->
  <div v-else class="profile-page-content content-swap-in-fade">
    <transition name="profile-panel-fade" mode="out-in">
      <!-- 设置壳只有一份，右栏换内容；key 固定 —— 换 key 会重建面板，
           左栏分类选中态与搜索词都会丢。 -->
      <ProfileSettingsPanel
        key="settings-shell"
        :show-back="true"
        :user-email="userInfo?.email || ''"
        :cloud-plus-usage-text="cloudPlusUsageText"
        :data-privacy-status-text="dataPrivacyStatusText"
        :theme-display-text="themeDisplayText"
        :is-home-cat-active="isHomeCatActive"
        :current-theme="currentTheme"
        :hide-online-status="hideOnlineStatus"
        :hide-follow-data="hideFollowData"
        :follow-mail-enabled="followMailEnabled"
        :follow-mail-window="followMailWindow"
        :follow-mail-can-realtime="followMailCanRealtime"
        :follow-mail-digest="followMailDigest"
        :two-pane="twoPane"
        :avatar-url="avatarUrl"
        :username="userInfo?.username || ''"
        :bio="userInfo?.bio || ''"
        :edit-open="page === 'edit-profile'"
        :inline-panel="inlinePanel"
        :inline-panel-title="inlinePanelTitle"
        :active-group="group"
        @back="emit('back')"
        @close-panel="emit('close-page')"
        @open-group="emit('open-group', $event)"
        @close-group="emit('close-group')"
        @change-avatar="emit('change-avatar')"
        @open-avatar-frames="openPage('avatar-frame')"
        @open-edit-profile="openPage('edit-profile')"
        @close-edit="emit('close-page')"
        @choose-theme="emit('theme-change', $event)"
        @open-assets="openPage('assets')"
        @open-address="openPage('shipping-address')"
        @open-photo-albums="openPage('photo-albums')"
        @open-cloud="openPage('cloud-plus')"
        @open-notification-settings="openPage('notification-settings')"
        @open-security="openPage('account-security', { securityPanel: $event })"
        @open-version-settings="openPage('version')"
        @open-data-management="openPage('data-management')"
        @open-data-export="openPage('data-export')"
        @logout="emit('logout')"
        @toggle-hide-online="emit('toggle-hide-online')"
        @toggle-hide-follow-data="emit('toggle-hide-follow-data')"
        @toggle-follow-mail="emit('toggle-follow-mail')"
        @choose-mail-window="emit('choose-mail-window', $event)"
        @choose-mail-digest="emit('choose-mail-digest', $event)"
      >
        <!-- 个人信息：右栏内就地展开（表单状态留宿主，见蓝图 §7-3 选项 B） -->
        <template #inline-edit>
          <slot name="inline-edit" />
        </template>

        <!-- 子页：v-if 保留 —— DataExportPanel 有导出进度轮询，常驻会变后台轮询 -->
        <template #inline-panel>
          <DataExportPanel v-if="page === 'data-export'" inline @back="emit('close-page')" />
          <DataPrivacyPanel
            v-else-if="page === 'data-management'"
            inline
            :is-admin="isAdmin"
            @back="emit('close-page')"
            @navigate="emit('data-navigate', $event)"
          />
          <AccountSecurityPanel
            v-else-if="page === 'account-security'"
            inline
            :initial-panel="securityPanel"
            @back="emit('close-page')"
          />
          <AvatarFramePanel
            v-else-if="page === 'avatar-frame'"
            :avatar-url="avatarUrl"
            @close="emit('close-page')"
          />
          <NotificationSettingsInline v-else-if="page === 'notification-settings'" />
          <!-- 2026-11-10 第四批：主题 / 版本 / 收货地址 / 摄影集也走右栏 -->
          <ThemePanel
            v-else-if="page === 'theme'"
            :current-theme-preference="currentThemePreference"
            @select="emit('theme-change', $event)"
            @close="emit('close-page')"
          />
          <VersionPanel v-else-if="page === 'version'" />
          <ShippingAddressPanel v-else-if="page === 'shipping-address'" />
          <PhotoAlbumsPanel v-else-if="page === 'photo-albums'" />
          <CloudPlusPanel v-else-if="page === 'cloud-plus'" />
          <!-- 资产：与 assets tab 同一份面板；状态共享（积分卡 props/事件在宿主）→ slot -->
          <slot v-else-if="page === 'assets'" name="assets" />
        </template>
      </ProfileSettingsPanel>
    </transition>
  </div>
</template>
