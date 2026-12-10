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
import { computed, onActivated, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { User } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';
import { resolveAccountSecurityPanelTitle } from '@/config/account-security-panels.js';
import { createPanelAsync } from '@/utils/async-component.js';
import { useFollowMailPrefs } from './composables/useFollowMailPrefs.js';

const props = defineProps({
  cloudPlusUsageText: { type: String, default: '' },
  currentTheme: { type: String, default: '' },
  currentThemePreference: { type: String, default: '' },
  twoPane: { type: Boolean, default: false },
  /** ?view= 的镜像（白名单归一见宿主） */
  page: { type: String, default: 'home' },
  /** ?group= 的镜像（左目录组页） */
  group: { type: String, default: '' },
  /** ?panel= 的镜像（仅 account-security 有意义） */
  securityPanel: { type: String, default: 'email' },
  isAdmin: { type: Boolean, default: false },
  /** 岛提示的实现归宿主（showTopNavStatus 唯一一份）；面板只发意图 */
  notifyStatus: { type: Function, default: () => {} },
});

const authStore = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(authStore);
const router = useRouter();

const notifyStatus = (payload) => props.notifyStatus(payload);

const {
  followMailEnabled,
  followMailWindow,
  followMailCanRealtime,
  followMailDigest,
  loadFollowMailPrefs,
  chooseFollowMailWindow,
  chooseFollowMailDigest,
  toggleFollowMailSetting,
} = useFollowMailPrefs({ authStore, router, notifyStatus });

const toggleHideOnlineStatus = async () => {
  const { success } = await authStore.updateUserProfile({
    hide_online_status: !userInfo.value.hideOnlineStatus,
  });
  if (!success) notifyStatus({ title: '更新失败，请重试', icon: 'warning' });
};

const toggleHideFollowData = async () => {
  const { success } = await authStore.updateUserProfile({
    hide_follow_data: !userInfo.value.hideFollowData,
  });
  if (!success) notifyStatus({ title: '更新失败，请重试', icon: 'warning' });
};

onMounted(() => {
  void loadFollowMailPrefs();
});
// 与宿主 onActivated 同时机：缓存页重新激活时重读一次（真源在服务端）
onActivated(() => {
  void loadFollowMailPrefs();
});

const avatarUrl = computed(() => userInfo.value?.avatarUrl || '');
const hideOnlineStatus = computed(() => userInfo.value?.hideOnlineStatus ?? false);
const hideFollowData = computed(() => userInfo.value?.hideFollowData ?? false);
const isHomeCatActive = computed(
  () => isHomeCatTheme(props.currentTheme) || isHomeCatTheme(props.currentThemePreference),
);
/* 主题行尾文案：用词必须与 ProfileSettingsPanel 的 THEME_CHOICES 逐字一致。 */
const themeDisplayText = computed(() => {
  if (props.currentThemePreference === 'anniversary-mc') return '八周年';
  if (props.currentThemePreference === 'home-cat') return '方块小窝';
  if (props.currentThemePreference === 'system') {
    return props.currentTheme === 'dark' ? '跟随系统 · 深色' : '跟随系统 · 浅色';
  }
  return props.currentTheme === 'dark' ? '深色' : '浅色';
});
const dataPrivacyStatusText = computed(() =>
  userInfo.value?.joinDate && userInfo.value?.birthMonth && userInfo.value?.birthDay
    ? '资料已完善'
    : '待补充资料',
);

const INLINE_PANEL_IDS = [
  'data-export',
  'data-management',
  'account-security',
  'avatar-frame',
  'notification-settings',
  'assets',
  'theme',
  'version',
  'shipping-address',
  'photo-albums',
  'cloud-plus',
];
const INLINE_PANEL_TITLES = {
  'data-export': '导出我的数据',
  'data-management': '数据与隐私',
  'avatar-frame': '头像框',
  'notification-settings': '通知设置',
  assets: '资产',
  theme: '主题设置',
  version: '版本',
  'shipping-address': '收货地址',
  'photo-albums': '图文',
  'cloud-plus': 'Cloud+',
};
const inlinePanel = computed(() => (INLINE_PANEL_IDS.includes(props.page) ? props.page : ''));
const inlinePanelTitle = computed(() => {
  if (!inlinePanel.value) return '';
  if (inlinePanel.value === 'account-security') {
    return resolveAccountSecurityPanelTitle(props.securityPanel);
  }
  return INLINE_PANEL_TITLES[inlinePanel.value] || '';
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
        @toggle-hide-online="toggleHideOnlineStatus"
        @toggle-hide-follow-data="toggleHideFollowData"
        @toggle-follow-mail="toggleFollowMailSetting"
        @choose-mail-window="chooseFollowMailWindow($event)"
        @choose-mail-digest="chooseFollowMailDigest($event)"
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
