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
import { computed, onActivated, onMounted, reactive, watch } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { User } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';
import { isSettingsPage, settingsPageTitle } from '@/config/settings-pages.js';
import { createPanelAsync } from '@/utils/async-component.js';
import CommonAlertModal from '@/components/CommonAlertModal.vue';
import { useFollowMailPrefs } from './composables/useFollowMailPrefs.js';
import { useEditProfileForm } from './composables/useEditProfileForm.js';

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
  /** 岛提示的实现归宿主（showTopNavStatus 唯一一份）；面板只发意图 */
  notifyStatus: { type: Function, default: () => {} },
});

const authStore = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(authStore);
const router = useRouter();

const isAdmin = computed(() => userInfo.value?.role === 'admin');

const notifyStatus = (payload) => props.notifyStatus(payload);

/* 个人信息表单的校验失败/保存失败走本面板自己的 alert（原来是宿主 CommonAlertModal） */
const alertState = reactive({ visible: false, type: 'success', title: '', message: '' });
const showAlert = (type, title, message) => {
  alertState.type = type;
  alertState.title = title;
  alertState.message = message;
  alertState.visible = true;
};

const editProfile = useEditProfileForm({
  notifyStatus,
  showAlert,
  onClose: () => emit('close-page'),
});
watch(
  () => props.page,
  (page) => {
    if (page === 'edit-profile') editProfile.prepare();
  },
  { immediate: true },
);

/* ?view 子页的深链跳转（数据与隐私 → 共享回忆 / 后台数据管理） */
const handlePanelNavigate = (target) => {
  if (target === 'shared-memories') {
    router.push('/user-space/shared-memories?from=userspace-data');
  } else if (target === 'admin') {
    router.push('/admin/data-management');
  }
};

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

const inlinePanel = computed(() =>
  isSettingsPage(props.page) && props.page !== 'home' && props.page !== 'edit-profile'
    ? props.page
    : '',
);
const inlinePanelTitle = computed(() =>
  inlinePanel.value ? settingsPageTitle(inlinePanel.value, props.securityPanel) : '',
);

const emit = defineEmits([
  'back',
  'close-page',
  /** (pageId, opts?) —— opts.securityPanel 仅 account-security 使用 */
  'open-page',
  'open-group',
  'close-group',
  'change-avatar',
  'theme-change',
  'logout',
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
const EditProfilePanel = createPanelAsync(() => import('./components/EditProfilePanel.vue'), {
  label: 'EditProfilePanel',
});

/* 子页 id → 组件。assets 不在表内（走 slot，与 assets tab 共享状态）。
   ⚠️ 不要包 KeepAlive/v-show：DataExportPanel 靠 v-if 卸载停导出轮询。 */
const SETTINGS_PAGE_COMPONENTS = {
  'account-security': AccountSecurityPanel,
  'data-management': DataPrivacyPanel,
  'data-export': DataExportPanel,
  'avatar-frame': AvatarFramePanel,
  'notification-settings': NotificationSettingsInline,
  theme: ThemePanel,
  version: VersionPanel,
  'shipping-address': ShippingAddressPanel,
  'photo-albums': PhotoAlbumsPanel,
  'cloud-plus': CloudPlusPanel,
};
const pageProps = computed(() => ({
  inline: true,
  isAdmin: isAdmin.value,
  initialPanel: props.securityPanel,
  avatarUrl: avatarUrl.value,
  currentThemePreference: props.currentThemePreference,
}));

const openPage = (pageId, opts = {}) => emit('open-page', pageId, opts);
</script>

<template>
  <div v-if="!isLoggedIn" class="login-prompt">
    <User class="login-prompt-icon" :size="34" :stroke-width="1.7" aria-hidden="true" />
    <h3 class="login-prompt-title">登录以查看我的</h3>
    <p class="login-prompt-desc">登录后可以访问我的空间和更多功能</p>
    <button class="login-prompt-btn" @click="authStore.showLoginModal = true">立即登录</button>
  </div>
  <!-- 2026-11-04 硬切审计 P1-5：登录成功后内容侧补淡入 -->
  <div v-else class="profile-page-content content-swap-in-fade">
    <CommonAlertModal
      v-model:visible="alertState.visible"
      :type="alertState.type"
      :title="alertState.title"
      :message="alertState.message"
    />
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
        <!-- 个人信息：表单状态已内化（P6），宿主只负责把 URL 切到 ?view=edit-profile -->
        <template #inline-edit>
          <EditProfilePanel
            inline
            :avatar-url="avatarUrl"
            :username="editProfile.form.username"
            :bio="editProfile.form.bio"
            :join-year="editProfile.form.joinYear"
            :join-month="editProfile.form.joinMonth"
            :join-day="editProfile.form.joinDay"
            :birth-month="editProfile.form.birthMonth"
            :birth-day="editProfile.form.birthDay"
            :birthday-updated-at="userInfo?.birthdayUpdatedAt || ''"
            :join-date-years="editProfile.joinDateYears"
            :months="editProfile.months"
            :days-for-edit-join-date="editProfile.daysForEditJoinDate.value"
            :days-for-edit-profile="editProfile.daysForEditProfile.value"
            :is-submitting-profile-edit="editProfile.isSubmitting.value"
            @close="emit('close-page')"
            @avatar-click="emit('change-avatar')"
            @open-avatar-frames="openPage('avatar-frame')"
            @save="editProfile.submit"
            @update-username="editProfile.form.username = $event"
            @update-bio="editProfile.form.bio = $event"
            @update-join-year="editProfile.form.joinYear = $event"
            @update-join-month="editProfile.form.joinMonth = $event"
            @update-join-day="editProfile.form.joinDay = $event"
            @update-birth-month="editProfile.form.birthMonth = $event"
            @update-birth-day="editProfile.form.birthDay = $event"
          />
        </template>

        <!-- 子页：v-if 保留 —— DataExportPanel 有导出进度轮询，常驻会变后台轮询 -->
        <template #inline-panel>
          <component
            :is="SETTINGS_PAGE_COMPONENTS[page]"
            v-if="SETTINGS_PAGE_COMPONENTS[page]"
            v-bind="pageProps"
            @back="emit('close-page')"
            @close="emit('close-page')"
            @navigate="handlePanelNavigate"
            @select="emit('theme-change', $event)"
          />
          <!-- 资产：与 assets tab 同一份面板；状态共享（积分卡 props/事件在宿主）→ slot -->
          <slot v-else-if="page === 'assets'" name="assets" />
        </template>
      </ProfileSettingsPanel>
    </transition>
  </div>
</template>
