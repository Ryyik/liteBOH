<template>
  <UserSpaceShell
    :current-theme="currentTheme"
    :tab-transition-direction="tabTransitionDirection"
    :tab-no-replay="tabNoReplay"
    :community-tab-active="currentTab === 'community' && !isForumFeedSection(communitySection)"
    :nav-items="navItems"
    :active-bottom-nav-id="activeBottomNavId"
    :composer-open="composerOpen"
    :has-unread-messages="hasUnreadMessages"
    :unread-count="unreadCount"
    :is-logged-in="isLoggedIn"
    :is-bottom-nav-hidden="isBottomNavHidden"
    :is-ai-overlay-open="isAiOverlayOpen"
    :nav-indicator-style="bottomNavIndicatorStyle"
    :set-avatar-input-ref="setAvatarInputRef"
    :set-profile-background-input-ref="setProfileBackgroundInputRef"
    :set-points-card-input-ref="setPointsCardInputRef"
    :show-crop-modal="showCropModal"
    :crop-image-src="cropImageSrc"
    :is-processing-crop="isProcessingCrop"
    :crop-modal-title="cropModalTitle"
    :crop-modal-hint="cropModalHint"
    :crop-modal-sub-hint="cropModalSubHint"
    :crop-modal-aspect-ratio="cropModalAspectRatio"
    :crop-modal-shape="cropModalShape"
    :alert-state="alertState"
    @preload-tab="preloadUserSpaceTab"
    @nav-click="handleBottomNavClick"
    @rail-action="handleRailAction"
    @expand-request="resetBottomNavAutoHide"
    @avatar-file-change="handleAvatarFileChange"
    @background-file-change="handleProfileBackgroundFileChange"
    @points-card-file-change="handlePointsCardFileChange"
    @crop-confirm="handleCropConfirm"
    @crop-visible="showCropModal = $event"
    @alert-visible="alertState.visible = $event"
  >
    <!-- 方块（论坛）：官方 / 最新 / 关注 / 新闻 / 活动 / 成员 / 印象
         分区壳 ForumSectionShell 与首页 `/` 的下滑直达共用同一份（2026-09-23 单源）。
         默认落点仍是「最新」，「官方」只在切到它时才挂载英雄区渲染层。 -->
    <!-- ⚠️ 访问过才挂载（与资产/设置同一套 mountedTabs 闩锁）：底栏「我」落点 ?tab=posts，
         不能因为 v-show 常驻把整个论坛（ForumMain chunk + 首屏 feed/签到/顶部卡请求）也挂起来。
         挂载后仍用 v-show 保活：切走再回来不重建 ForumMain、不重拉 feed。 -->
    <div
      v-if="mountedTabs.community"
      v-show="isTabVisible('community')"
      :ref="(el) => setTabPageRef('community', el)"
      class="tab-page community-shell"
      :class="{ 'is-leaving': isTabLeaving('community') }"
    >
      <CommunityPanel
        ref="communityPanelRef"
        :section="communitySection"
        :notify="showTopNavStatus"
        @update:section="communitySection = $event"
        @switch-tab="handleCommunitySwitchTab"
      />
    </div>

    <!-- 我页（2026-10-26 结构合并 · 段控退场）
         ⚠️ 这里**没有段控**了：原来的「空间 | 资产 | 印象」三档已拆解 ——
           · 空间 = 本页全部内容（身份卡 + 热力图 + 积分卡 + 资产入口 + 内容面板）
           · 资产 = 提升为独立 tab（currentTab === 'assets'，见 messages 页之前）
           · 印象 = 空间页内容面板的第三个 tab（作品 / 回复 / 印象）
         依据：同一屏里三层导航（底栏 → 段控 → 内容 tab）是这次精简的主要病灶，
         参考小红书个人主页只保留一层文字页签。 -->
    <div
      v-show="isTabVisible('posts')"
      :ref="(el) => setTabPageRef('posts', el)"
      class="tab-page content-shell"
      :class="{ 'is-leaving': isTabLeaving('posts') }"
    >
      <div
        class="profile-tab profile-home-active content-home-host"
        :data-styles-ready="profileStylesReady ? 'true' : 'false'"
      >
        <div class="profile-page-content">
          <div v-if="!isLoggedIn" class="login-prompt">
            <User class="login-prompt-icon" :size="34" :stroke-width="1.7" aria-hidden="true" />
            <h3 class="login-prompt-title">登录以查看我的</h3>
            <p class="login-prompt-desc">登录后可以访问我的空间和更多功能</p>
            <button class="login-prompt-btn" @click="showLoginModal = true">立即登录</button>
          </div>
          <template v-else>
            <!-- 就绪门（profileStylesReady）期间面板本体被外层 .content-home-host 的
                 visibility:hidden 盖住（无需再挂 v-show：外层已负责隐藏，实测给
                 异步组件挂 v-show 会在一来一回切底栏时抛 insertBefore 空指针，
                 probe-user-space-ia 直接 125→117）。骨架不依赖那三份 profile 样式
                 （scoped 自洽），由文件尾一条 CSS 显式翻回 visible 先亮给用户 ——
                 此前连骨架一起藏掉，冷缓存下用户看到的就是一块纯白。
                 面板 chunk 由 createPanelAsync 自己的 loadingComponent（同一张骨架）接力。 -->
            <ProfileHomePanel
              key="content-home"
              :profile="userInfo"
              :avatar-url="avatarUrl"
              :profile-background-url="profileBackgroundUrl"
              :profile-cover-style="profileCoverStyle"
              :is-uploading-profile-background="isUploadingProfileBackground"
              :stats="userStats"
              :is-stats-loading="dataState.stats.loading"
              :heatmap="activityHeatmap"
              :is-heatmap-loading="dataState.heatmap.loading"
              :impressions="profileImpressions"
              :impressions-loading="impressionsLoading"
              :impressions-has-more="impressionsHasMore"
              :is-loading-more-impressions="isLoadingMoreImpressions"
              :requested-content-tab="profileContentTab"
              :content-error="dataState.profile.error || ''"
              :impressions-error="impressionsError"
              @retry="
                $event === 'impressions'
                  ? fetchImpressions({ force: true })
                  : fetchProfileContent({ force: true })
              "
              :is-content-loading="dataState.profile.loading"
              :posts="profilePosts"
              :public-notes="publicCloudNotes"
              :has-more-posts="hasMoreProfilePosts"
              :is-loading-more="isLoadingMoreProfilePosts"
              @edit-profile="openEditProfileModal"
              @settings="openProfileSettings"
              @avatar-click="handleAvatarClick"
              @background-click="handleProfileBackgroundClick"
              @compose="openProfileComposer"
              @open-assets="openAssetsHub"
              @post-click="openProfilePost"
              @post-edit="editProfilePost"
              @post-delete="deleteProfilePost"
              @switch-tab="switchTab"
              @load-more="loadMoreProfilePosts"
              @note-open="openProfileCloudNote"
              @note-set-private="setProfileCloudNotePrivate"
              @note-delete="deleteProfileCloudNote"
              @delete-impression="handleDeleteImpression"
              @load-more-impressions="loadMoreImpressions"
              @content-tab-change="profileContentTab = $event"
            />
            <ProfileHomeSkeleton v-if="!profileStylesReady" />
          </template>
        </div>
      </div>
    </div>

    <!-- 资产（2026-10-26：从「我」页的分段提升为**独立 tab**）
         为什么不留在主页：主页已经有「空间」的全部内容，再叠一个资产分段就等于
         同一屏里两层页签（底栏 → 段控 → 内容 tab）；小红书式个人主页只留一层。
         现在「我」页 = 纯个人主页，资产是它旁边的一页，从主页「资产 ›」一行进入。
         ⚠️ 挂载闩锁仍走 mountedTabs.assets（useUserSpaceTabs 的 ensureTabMounted 提供）——
         不要改成裸 v-show：那会让 AssetsHubPanel 在进入 UserSpace 时就挂载并跑
         onMounted 取数（fetchUserTier / products / 抽奖 / 订阅）。
         内层档位切换已收进 AssetsPanel（宿主只写 section）——
         **不要**在面板内包 <transition mode="out-in">：离场元素移除后 isLeaving 不复位，
         之后只渲染注释节点，内容区一片空白（浅色下就是整页纯白）。 -->
    <div
      v-if="mountedTabs.assets"
      v-show="isTabVisible('assets')"
      :ref="(el) => setTabPageRef('assets', el)"
      class="tab-page profile-tab assets-shell content-assets-host"
      :class="{ 'is-leaving': isTabLeaving('assets') }"
    >
      <div v-if="!isLoggedIn" class="login-prompt">
        <User class="login-prompt-icon" :size="34" :stroke-width="1.7" aria-hidden="true" />
        <h3 class="login-prompt-title">登录以查看我的</h3>
        <p class="login-prompt-desc">登录后可以访问我的空间和更多功能</p>
        <button class="login-prompt-btn" @click="showLoginModal = true">立即登录</button>
      </div>
      <!-- 2026-11-04 硬切审计 P1-5：登录成功后内容侧补淡入（login-prompt ⇄ 面板瞬替） -->
      <div
        v-else
        class="profile-page-content content-swap-in-fade"
        :class="{ 'assets-active': assetsSection === 'hub' }"
      >
        <!-- 内层档位（hub ↔ sponsor）与 sponsor 状态已收进 AssetsPanel（裸 v-if，
             **禁 transition out-in** 的成因见该组件头注释）。 -->
        <AssetsPanel
          :initial-view="assetsInitialView"
          :section="assetsSection"
          :user-stats="userStats"
          :is-home-cat-active="isHomeCatActive"
          @view-change="handleAssetsViewChange"
          @sponsor="openSponsorPage"
          @back="backToAssetsHub"
          @pick-points-card-file="pointsCardInputRef?.click()"
          @alert="showAlert"
        />
      </div>
    </div>

    <!-- 消息：消息中心 + AI 助手（2026-09 IA） -->
    <div
      v-show="isTabVisible('messages')"
      :ref="(el) => setTabPageRef('messages', el)"
      class="tab-page messages-tab"
      :class="{ 'is-leaving': isTabLeaving('messages') }"
    >
      <!-- 内容侧（建议岛 ref 绑在面板上，markAllAsRead 经 defineExpose 转发） -->
      <MessagesPanel
        ref="messagesHostRef"
        :active="isTabVisible('messages')"
        :is-home-cat-active="isHomeCatActive"
      />
    </div>

    <!-- 设置：偏好 + 资料编辑 + 数据管理/导出（2026-09 IA）
         同上：mountedTabs 闩锁 + v-show，切回设置零重建。
         内层档位（主页 / 编辑资料 / 数据导出 / 数据与隐私）**保持 v-if 不动** ——
         DataExportPanel 内有 pollTimer 轮询导出进度，常驻会变成后台轮询；
         由 v-if 在离开档位时卸载，轮询随之停止。 -->
    <div
      v-if="isTabVisible('settings') || mountedTabs.settings"
      v-show="isTabVisible('settings')"
      :ref="(el) => setTabPageRef('settings', el)"
      class="tab-page profile-tab settings-shell"
      :class="{ 'is-leaving': isTabLeaving('settings') }"
    >
      <SettingsPanel
        :active="isTabVisible('settings')"
        :cloud-plus-usage-text="cloudPlusUsageText"
        :current-theme="currentTheme"
        :current-theme-preference="currentThemePreference"
        :two-pane="isSettingsTwoPane"
        :page="settingsSection"
        :group="settingsGroupId"
        :security-panel="settingsSecurityPanel"
        :notify-status="showTopNavStatus"
        @back="switchTab('posts')"
        @close-page="backToProfileSettings"
        @open-page="handleSettingsOpenPage"
        @open-group="openSettingsGroup"
        @close-group="closeSettingsGroup"
        @change-avatar="handleAvatarClick"
        @theme-change="setThemePreference"
        @logout="handleLogout"
      >
        <template #assets>
          <AssetsPanel
            class="assets-inline"
            :initial-view="assetsInitialView"
            :show-sponsor="false"
            :user-stats="userStats"
            @view-change="handleAssetsViewChange"
            @sponsor="openSponsorPage"
            @pick-points-card-file="pointsCardInputRef?.click()"
            @alert="showAlert"
          />
        </template>
      </SettingsPanel>
    </div>

    <!-- 公共导航 / 全局浮层 / 隐藏 input 已收进 UserSpaceShell（S0b） -->
  </UserSpaceShell>
</template>

<script setup>
/* 横屏左栏的页面级规则（body.page-userspace 段）。与 Home / 博莱克 / Cloud+ / Shop /
   Profile 共用同一份真源，断点与栏宽档位只在那里改。
   ⚠️ 必须用 JS import，不能写 `<style src>`：同一份 CSS 只要同时存在「JS import」
   与「<style src>」两种引入形态，CSS 去重后 vite-plugin-pwa 的 buildEnd 会拿到
   undefined descriptor（`reading 'scoped'`）随机崩构建 —— 2026-11-17 CI run 44039482216 复现。
   ⚠️ 非 scoped 是必须的：规则按 body 级 page class 命中，scoped 的 data-v 会把它废掉。 */
import '@/views/user-center/UserSpace/styles/landscape-rail.css';
/* 设置玻璃单源（2026-12-11 批 4）：13 个设置面板不再各自 scoped @import，
   由本宿主 static import 一次；类名全在 settings-* / gs-* 命名空间内。 */
import '@/views/user-center/UserSpace/styles/settings-glass.css';
import {
  ref,
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  reactive,
  watch,
  shallowRef,
} from 'vue';
/* 未登录占位图标（方块 / 我的 / 设置三个 tab 的 login-prompt 都用它）。
   2026-09-24 修：此前模板写了 <User> 但从未导入 —— Vue 解析失败退化为原生元素，
   图标渲染不出来，控制台刷「Failed to resolve component: User」。 */
import { User } from 'lucide-vue-next';
import { createPanelAsync, AsyncPanelQuiet } from '@/utils/async-component.js';
import { logoutAndReload } from '@/utils/logout-and-reload.js';
import { useRouter, useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useBohIsland } from '@/composables/useBohIsland.js';
import { useConfirmDialog, isDialogBusy } from '@/composables/useConfirmDialog.js';
// 页面根 + 公共导航 + 全局浮层 + 隐藏 input（S0b 抽出）
import UserSpaceShell from './components/UserSpaceShell.vue';
// 方块（论坛）tab 内容侧：分区壳 + 官方舞台 + 发布会话闸门（S2 抽出）
// 异步加载：它静态引入 ForumSectionShell / prepaid feed / 周签到 / 顶部卡，
// 不能再随 UserSpace 入口闭包首帧下载；只有真正切到社区 tab（或在预载时）才拉。
const CommunityPanel = createPanelAsync(() => import('./components/CommunityPanel.vue'), {
  label: 'CommunityPanel',
  loadingComponent: AsyncPanelQuiet,
});
// 消息 tab 内容侧（KeepAlive + 建议岛转发）
import MessagesPanel from './components/MessagesPanel.vue';
// 身份卡骨架（2026-10-22）：ProfileHomePanel 是异步 chunk，此前没有 loadingComponent ——
// 首次从图库点「我」时，分段 tab 在、下面一片白。骨架按真卡结构占位，完成时不重排。
import ProfileHomeSkeleton from './components/ProfileHomeSkeleton.vue';
const ProfileHomePanel = createPanelAsync(() => import('./components/ProfileHomePanel.vue'), {
  label: 'ProfileHomePanel',
  loadingComponent: ProfileHomeSkeleton,
  /* delay 归零：这一块此前是「无声空白」的重灾区（用户报障「点我一片白」），
     骨架闪几帧远好于空白 —— 默认的 120ms 延迟是为「大概率瞬间就绪」的面板设计的，
     身份卡 chunk + 三份 profile 样式在冷路径上明显超过 120ms。 */
  delay: 0,
});
// 弹窗型浮层（头像裁剪）随 UserSpaceShell 一起懒加载，见该组件。
// 官方分区舞台（英雄区 + 各周年弹窗）随 CommunityPanel 一起懒加载，见该组件。
// 2026-10-26：ProfileImpressionsSection 不再由本层异步挂载 —— 印象降为空间页内容面板的
// 一个 tab，由 ProfileHomePanel 静态引入（同 chunk，少一次动态请求）。
// 设置壳同样异步：未进过设置的用户不再为它（catalog / 表单 / 邮件偏好 composable）付费。
const SettingsPanel = createPanelAsync(() => import('./SettingsPanel.vue'), {
  label: 'SettingsPanel',
  loadingComponent: AsyncPanelQuiet,
});
import { showIsland } from '@/composables/useIsland.js';
import { isForumLandscape } from '@/utils/forum-viewport.js';
import { openForumPost } from '@/composables/usePostDetailModal.js';
// 印象数据单源（2026-10-26 IA 融合第二刀：实例上提到本层，摘要行与分段共用）
import { useProfileImpressions } from './composables/useProfileImpressions.js';
import { useScrollDirectionHide } from './composables/useScrollDirectionHide.js';
import {
  USER_SPACE_VALID_TABS,
  useUserSpaceTabs,
  userSpaceNavItems,
} from './composables/useUserSpaceTabs.js';
// 2026-09-30 底栏收为四席后，assets / settings 不再是底栏项 —— 高亮要经映射落到「我」
import { resolveBottomNavIdForUserSpaceTab } from '@/config/bottom-nav';
import { settingsWideViewport } from '@/composables/useSettingsChrome.js';
import {
  areProfileStylesApplied,
  clearIdlePreloadTasks,
  clearScheduledForumPreload,
  preloadForumComponent,
  preloadMessagesComponent,
  preloadProfileStyles,
  preloadSettingsSubPanels,
  scheduleForumPreload,
  scheduleIdleTask,
  setUserSpaceMountedForPreload,
  waitForProfileStyles,
} from './async-loaders.js';
import { FORUM_DEFAULT_SECTION, isForumFeedSection, isForumSection } from '@/config/forum-sections';
import { isSettingsPage } from '@/config/settings-pages.js';
import { normalizeAccountSecurityPanel } from '@/config/account-security-panels.js';
import { supabase } from '@/utils/supabase-client.js';
import { getPostsByUsername } from '@/utils/api/profile-api.js';
import { logger } from '@/utils/logger.js';
import { createKeyedAbortController } from '@/utils/request-core.js';
import { setMyCloudEntryVisibility } from '@/utils/api/boh-cloud-api.js';
import { deleteCloudEntryWithAssets } from '@/utils/cloud-entry-maintenance.js';
import { formatCloudStorageSize, isPublicCloudEntry } from '@/utils/cloud-storage-accounting.js';
import { useUserSpaceUploads } from './composables/useUserSpaceUploads.js';
import { useUserSpaceTabTransition } from './composables/useUserSpaceTabTransition.js';
import { useUserSpaceController } from './composables/useUserSpaceController.js';
import { useMessagesSuggestIsland } from './composables/useMessagesSuggestIsland.js';
import { useUserSpaceFetchCache } from './composables/useUserSpaceFetchCache.js';
import { useUserSpacePostsData } from './composables/useUserSpacePostsData.js';
import { useUserSpaceStatsCloudData } from './composables/useUserSpaceStatsCloudData.js';
// 资产面板异步：它引 usePointsCard（直连 supabase RPC 的模块级单例）与资产 CSS，
// 未进资产 tab 时不该进入口 chunk。
const AssetsPanel = createPanelAsync(() => import('./components/AssetsPanel.vue'), {
  label: 'AssetsPanel',
  loadingComponent: AsyncPanelQuiet,
});
import { useAuthStore } from '@/stores/auth';
import { useUserSpaceStatsStore } from '@/stores/user-space-stats.js';
import { ensureNotificationStore, getNotificationStoreRef } from '@/stores/notification-loader';
import { themeManager } from '@/utils/theme-manager.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';

const router = useRouter();
const route = useRoute();
const dialog = useConfirmDialog();
const authStore = useAuthStore();
const { isLoggedIn, isInitialized, userInfo, showLoginModal } = storeToRefs(authStore);
const notificationStoreRef = getNotificationStoreRef();
const unreadCount = computed(() => notificationStoreRef.value?.unreadCount || 0);
const hasUnreadMessages = computed(() => unreadCount.value > 0);
const refreshUnreadCount = async () => {
  const notificationStore = await ensureNotificationStore();
  await notificationStore.refreshUnreadCount();
};

// 资产段内层视图的「内存镜像」：真源是 URL ?panel=，这里同时是向 AssetsHubPanel
// 传 initial-view 的通道（组件侧有 normalize，值域单一真源在组件）。
// ⚠️ 必须以 route 的当前值作为**初值**：面板只在挂载时读一次 props，
// 若像早先那样从 '' 起步、等 switchTab 再回读 URL，组件会先按 home 挂载并 emit
// 「home」，宿主随即把 panel 从 URL 里删掉 —— 实测表现就是「?panel=decor 冷加载落首页」。
const assetsInitialView = ref(String(route.query.panel || '').trim());
// openAssetsHub 的显式意图闩锁已随切页编排移入 useUserSpaceController（setPendingAssetsView）。
let userSpaceWarmupTimeoutId = null;
const {
  USERSPACE_CACHE_TTL,
  userSpaceMemoryCache,
  getUserSpaceCache,
  setUserSpaceCache,
  dataState,
  abortControllers,
  cleanupAbortControllers,
  lastFetchTime,
} = useUserSpaceFetchCache();

// ✅ 性能优化：使用 shallowRef 优化非关键大数据
const profilePosts = shallowRef([]);

// 方块（论坛）tab 实例：滚动刷新 / 发布会话闸门 / 发布意图都经它转发
const communityPanelRef = ref(null);
/* 横屏左栏的「发布会话」闸门：composerOpen / dismissComposerSession 由 CommunityPanel
   经 defineExpose 提供（会话状态真源仍在 ForumMain，本文件只转发）。 */
const composerOpen = computed(() => communityPanelRef.value?.composerOpen ?? false);
const dismissComposerSession = () =>
  communityPanelRef.value?.dismissComposerSession?.() ?? Promise.resolve();
const refreshCommunityScroll = () => communityPanelRef.value?.refreshEmbeddedScroll?.();

const navItems = userSpaceNavItems;
// 底栏高亮口径：assets / settings 已下沉进「我」页，两者都高亮「我」（见 @/config/bottom-nav 映射表）
const activeBottomNavId = computed(
  () => resolveBottomNavIdForUserSpaceTab(currentTab.value) || currentTab.value,
);
// plans/038 P3：AI 岛统一为 App 级 BohIsland —— 本页只消费 isOpen 做底栏联动（ai 项高亮 +
// 底栏不滚隐藏），边缘滑动手势已退场（两种手势并存用户学不会，竖屏入口 = 常驻胶囊）。
const { isOpen: isAiOverlayOpen, open: openGlobalAi, close: closeGlobalAi } = useBohIsland();

const bottomNavIndicatorStyle = computed(() => navIndicatorStyle.value);
const validTabs = USER_SPACE_VALID_TABS;
// 旧 tab 语义映射（profile=我的→内容、ai→消息、shows→内容）
// ⚠️ 2026-10-26：**`assets` 必须从这里删掉** —— 它已经重新成为合法 tab（独立资产页）。
// 留着它会把 `?tab=assets` 映射回 `posts`，表现为「点资产进不去 / 闪回主页」：
// switchTab('assets') 写完 URL 后，route watch 又按映射把 tab 判成 posts 弹回去。
// 现存映射只剩三个真正的旧值：profile / ai / shows。
const LEGACY_TAB_MAP = { profile: 'posts', ai: 'messages', shows: 'posts' };

/**
 * 旧 tab 值 → 现行 tab 值。**三个入口必须走同一份**：
 *   ① `initialUserSpaceTab`（首帧） ② `onMounted` 的 URL 同步 ③ `watch(route.query.tab)`
 *
 * ⚠️ 2026-10-01 修的 bug：原先 ② 直接用**未映射**的 `route.query.tab`，
 * 于是 `?tab=assets` 会把 currentTab 设成 `assets` —— 而 `assets` 已从「独立 tab」
 * 降为「我」页的分段，没有任何 tab-page 认领它，结果**整页白屏**（实测三块 tab-page
 * 全是 display:none）。只要某个旧 tab 值失去自己的页面，这处不一致就会露出来，
 * 所以在入口收敛比在三处各补一次映射更稳。
 */
const resolveRequestedUserSpaceTab = (rawTab) => {
  const raw = String(rawTab || '');
  const mapped = LEGACY_TAB_MAP[raw] || raw;
  return validTabs.includes(mapped) ? mapped : 'community';
};
const rawRequestedTab = String(route.query.tab || '');
const initialUserSpaceTab = resolveRequestedUserSpaceTab(rawRequestedTab);

/* 冷启动直达 posts 的「就绪门」：profile 三样式就位前先不亮内容（模板 data-styles-ready），
   避免「先裸后穿」。只有 posts 分区有这层壳；assets/settings 维持原样。
   ⚠️ 超时兜底（FALLBACK_MS）不能省：样式真失败时宁可退化成「半样式可见」（现状），
      也不能给用户一块永久空白 —— 同一个函数在 switchTab 切回 posts 时也会走。
   ⚠️ 2026-11-01 保持 1000ms：门开着已不再白屏（骨架显式放行），没必要拉长等待；
      改大会把「慢网下先看骨架」的时间拖长，也会让依赖 1s 就绪的探针/断言失配。 */
const PROFILE_STYLES_READY_FALLBACK_MS = 1000;
const profileStylesReady = ref(false);
let profileStylesReadyFallbackTimer = null;

const markProfileStylesReady = () => {
  profileStylesReady.value = true;
  if (profileStylesReadyFallbackTimer !== null) {
    window.clearTimeout(profileStylesReadyFallbackTimer);
    profileStylesReadyFallbackTimer = null;
  }
};

const gateProfileContentUntilStylesReady = () => {
  if (profileStylesReady.value) return;
  if (profileStylesReadyFallbackTimer === null) {
    profileStylesReadyFallbackTimer = window.setTimeout(
      markProfileStylesReady,
      PROFILE_STYLES_READY_FALLBACK_MS,
    );
  }
  void waitForProfileStyles().then((ready) => {
    if (ready || areProfileStylesApplied()) markProfileStylesReady();
  });
};

if (initialUserSpaceTab === 'assets' || initialUserSpaceTab === 'settings') {
  void preloadProfileStyles();
}
if (initialUserSpaceTab === 'posts') {
  // 就绪门内部会发起 preloadProfileStyles，不必重复调用
  gateProfileContentUntilStylesReady();
}
// tab 内段控 section（2026-09 IA：原 profile 二级面板拆平到各 tab）
// 方块（论坛）分区：六席（官方/最新/关注/新闻/活动/成员）单源在
// @/config/forum-sections，默认落点仍是「最新」；分区壳本体见 ForumSectionShell.vue
const communitySection = ref(FORUM_DEFAULT_SECTION);
const messagesSection = ref('inbox');
const settingsSection = ref('home');
const assetsSection = ref('hub');
const MESSAGES_SECTIONS = ['inbox'];
/** 账户与隐私的子面板（2026-10-26 起全部在设置页右栏内展开，不再跳独立路由页）。
 *  2026-11-26：**改由 URL `?panel=` 承载**（原先只存内存 ⇒ 在「通行密钥」页刷新，
 *  回来永远是默认的「更换邮箱」，用户报了这条）。
 *  ⚠️ 与资产页共用 `?panel=` 是刻意的：两者互斥（`panel` 只在对应 tab 下有效，
 *     切 tab 时由 applyAssetsViewToQuery / withSectionQuery 各自清理）。
 *     不要再起第三个参数名 —— 同一语义两个名字是这仓库反复踩的坑。 */
const settingsSecurityPanel = ref('email');
/** 二级组页 id（2026-11-26）：`?group=` 的真值镜像。空串 = 一级首页。 */
const settingsGroupId = ref('');
/**
 * 空间页内容面板的当前 tab（作品 / 回复 / 印象）。
 * 受控 prop 传进 ProfileHomePanel —— 印象不再是独立分段/页，而是这一层的 tab，
 * 所以「跳转到印象」必须能跨组件驱动它（旧深链 ?view=impressions、其他入口都走这里）。
 */
const profileContentTab = ref('posts');

const { currentTab, navIndicatorStyle, ensureTabMounted, mountedTabs } = useUserSpaceTabs(
  navItems,
  initialUserSpaceTab,
);

/* ── 转场 / 离场 / 滚动记忆（S1a，2026-12-10）
   引擎已抽到 composables/useUserSpaceTabTransition.js：转场方向、`.tab-no-replay` 会话闩、
   每个 tab 的滚动位置与双 rAF 还原、以及 340ms 离场清理（点击路径与路由路径共用一份）。
   ⚠️ 两条切页路径的调用顺序仍由本文件决定（既有行为，别顺手合并）：
      · switchTab：先 ensureTabMounted/分区复位 → 设 currentTab → 再 startLeaveClear；
      · route.query.tab watch：先 startLeaveClear 前设好 leavingTab/currentTab，再 resolveSectionFromRoute。
   ⚠️ `.tab-no-replay` 的完整缘由（入场动画属于「挂载」而非「显示」、不能定时摘、
      不能 `* { animation:none }`）见该 composable 的注释与 styles/shell-community.css。 */
const {
  tabTransitionDirection,
  leavingTab,
  tabNoReplay,
  armTabNoReplay,
  updateTabTransitionDirection,
  setTabPageRef,
  isTabLeaving,
  isTabVisible,
  saveTabScrollPosition,
  restoreTabScrollPosition,
  scrollTabToTop,
  clearLeavingTimer,
  startLeaveClear,
  disposeTransitions,
} = useUserSpaceTabTransition({
  currentTab,
  navItems,
  validTabs,
  communitySection,
  isForumFeedSection,
  refreshCommunityScroll,
});

const openSettingsPanelFromRoute = async () => {
  if (currentTab.value !== 'settings' || settingsSection.value !== 'home') return;
  if (String(route.query.setting || '').trim() !== 'theme') return;

  await nextTick();
  openThemeModal();
};

/** tab → 分区内存单源：URL 的 view 一律由这里推导，别再各写一套。
    ⚠️ 2026-10-26 起 `posts` 不在表里（空间页已无分段）。
    `assets` 是**独立 tab**而不是分段：hub 内的视图（home/decor/orders/points）走 URL
    `?panel=`（见 applyAssetsViewToQuery）；外层档位（hub ↔ sponsor）仍是纯内存态
    （`assetsSection`），不入 URL —— 参数另起 `panel` 名的原因就在这里。 */

/* ---------- 资产内层视图（?panel=，2026-10-15；2026-10-26 重做为四视图）----------
   资产页的内层 = AssetsHubPanel 的 home / decor / orders / points 四个视图。
   值域真源在 AssetsHubPanel 的 VIEW_IDS + LEGACY_VIEW_MAP（含旧值映射与非法回落），
   宿主只负责 URL 搬运：写入从 assetsInitialView（视图镜像）读，
   读取落回 assetsInitialView（经 initial-view 传组件）。
   `panel` 仅在 `?tab=assets` 下有效；其余 tab 一律清除（不产生悬挂参数）。 */

/* ---------- 设置层级（`?group=` / `?panel=`，2026-11-26）----------
   背景：用户报「在通行密钥页刷新，回来却是更换邮箱」。根因是这两层**全在内存**——
   刷新等于把内存清空，于是回落到 settingsSection 的初值（account-security + email）。
   现在把它们搬进 URL，四条路径（点击 / 刷新 / 前进后退 / 深链）走同一份真源。

   参数分工（不要再起新名字）：
     · `?view=`    → 一级分区（home / edit-profile / data-export / account-security …）
     · `?group=`   → 二级组页 id（g-security 这种；空 = 一级首页）
     · `?panel=`   → 账户与隐私里具体开哪一屏（email / password / passkey / sessions / delete）
    ⚠️ `panel` 与资产页共用语义：只在 `tab=settings` 或 `tab=assets` 下有意义，
       另一侧的参数由 applyAssetsViewToQuery / applySettingsLayersToQuery 互相清理。 */

/** URL → 内存层级（仅在设置页生效）。写在 resolveSectionFromRoute 之前/之后都可以，
    这里只做纯搬运：值域归一交给 config/account-security-panels.js。 */

/** 进 / 出二级组页的唯一写入口（面板 emit → 这里落 URL，再流回 props） */
const openSettingsGroup = (groupId) => {
  const next = String(groupId || '').trim();
  if (!next) return;
  settingsGroupId.value = next;
  settingsSection.value = 'home';
  settingsSecurityPanel.value = '';
  const nextQuery = applySettingsLayersToQuery({ ...route.query, tab: 'settings' });
  delete nextQuery.view;
  delete nextQuery.panel;
  delete nextQuery.setting;
  const hasStaleLayers = ['view', 'panel', 'setting'].some(
    (key) => route.query[key] !== undefined && route.query[key] !== '',
  );
  if (String(nextQuery.group || '') === String(route.query.group || '') && !hasStaleLayers) return;
  router.replace({ query: nextQuery });
};

const closeSettingsGroup = () => {
  settingsGroupId.value = '';
  const nextQuery = { ...route.query };
  if (!nextQuery.group) return;
  delete nextQuery.group;
  router.replace({ query: nextQuery });
};

// ---- 分区段控的切换动效与取数都在 ForumSectionShell 内（2026-09-23 单源） ----
// 抖音式文字页签（SegmentTabs）：v-model 绑当前档，切换动效 = 指示条滑动 + 内容 fade-up

// keepAlive 二次进入：无 view 参数时方块（论坛）回到默认落点「最新」
onActivated(() => {
  if (!route.query.view && currentTab.value === 'community') {
    communitySection.value = FORUM_DEFAULT_SECTION;
  }
});

// ✅ 跨 tab 共享的展示态收敛到 pinia（S6）：stats / cloud 用量 / 公开笔记
const userSpaceStatsStore = useUserSpaceStatsStore();
const userStats = userSpaceStatsStore.userStats;
/**
 * fetchUserStats 的「最近一次尝试」时刻（**进入函数时同步写入**，不是成功后才写）。
 * 与 lastFetchTime.stats 的区别：后者用于缓存回填（成功才更新），
 * 前者用于拦住并发/近邻的重复调用 —— 见 fetchUserStats 顶部的同步闸注释。
 */

const hasMoreProfilePosts = ref(true);
const profilePostsPage = ref(1);
const isLoadingMoreProfilePosts = ref(false);

const openProfilePost = (postId) => {
  const safePostId = String(postId || '').trim();
  if (!safePostId) return;
  // 横屏（含桌面）：进详情弹窗；竖屏保持整页路由
  if (isForumLandscape()) {
    openForumPost({ router, postId: safePostId });
    return;
  }
  router.push({
    name: 'PostDetail',
    params: { id: safePostId },
    query: { from: 'user-space', tab: 'posts' },
  });
};

/** 作品卡「⋯」→ 编辑（2026-11-05）。
 *  编辑态只有详情页有（含图片增删、排序、标签），所以这里只负责把「打开即编辑」
 *  这个意图交过去，由详情页自己展开编辑器 —— 主页再实现一套编辑表单就是第二份口径。
 *  ⚠️ 必须走 openForumPost（而不是直接 router.push）：横屏下详情是**弹窗**，
 *  直接 push 会把整个页面顶进整页详情，顶栏/评论栏一起带进来。 */
const editProfilePost = (postId) => {
  const safePostId = String(postId || '').trim();
  if (!safePostId) return;
  openForumPost({
    router,
    postId: safePostId,
    query: { from: 'user-space', tab: 'posts' },
    edit: true,
  });
};

/** 作品卡「⋯」→ 删除（2026-11-05）：确认 → 接口 → 本地摘掉 → 后台刷新统计。
 *  先本地摘掉是为了「点完立刻消失」；统计（发帖数）由 fetchProfileContent 重新拉。 */

// ✅ 性能优化：使用 AbortController 和 lastFetchTime 优化请求管理

// ✅ 性能优化：使用 AbortController 和 lastFetchTime 优化请求管理

/**
 * 活跃热力图 —— 服务端算，前端只负责铺格子。
 *
 * 为什么必须走 RPC（supabase/migrations/2026091501_user_activity_heatmap.sql）：
 * PostgREST 表达不了「按自然日分组」的聚合，前端拉全量 posts/comments 自己 group by
 * 则要付出全表扫描 + 全量传输的代价。RPC 按 Asia/Shanghai 分桶，一次往返即可。
 *
 * 注意这里没有用 createKeyedAbortController：supabase-js 的 rpc() 不透传 signal，
 * 所以并发竞争一律靠 fetchToken 判定（与 fetchUserStats 同构）。
 */
const activityHeatmap = shallowRef(null);

// 主题设置（2026-11-10：弹层已退场，主题改成设置三级页，见 openThemePanel）
/* 头像框（2026-11-10 去弹窗）：改成一个设置三级页，走与「数据导出 / 账户安全」同一条链路。
   佩戴状态仍是 useAvatarFrame 单例，进页即生效，不需要「完成」才写回。 */
const openAvatarFramePanel = () => {
  jumpWithSection('settings', 'avatar-frame');
};
const currentTheme = ref(themeManager.getTheme());
const currentThemePreference = ref(themeManager.getPreference?.() || currentTheme.value);
const isHomeCatActive = computed(
  () => isHomeCatTheme(currentTheme.value) || isHomeCatTheme(currentThemePreference.value),
);
// Cloud+ 使用情况 / 自己的全部条目（含公开笔记）都在 pinia store 里（S6）
const cloudPlusUsage = userSpaceStatsStore.cloudPlusUsage;
// 自己的全部 Cloud+ 条目（含公开笔记）：公开笔记进作品格展示，图片仍占 Cloud+ 配额。
// fetchCloudPlusUsage 的回退路径与 fetchCloudEntriesForWorks 都喂这份数据。
const { myCloudEntries } = storeToRefs(userSpaceStatsStore);
const publicCloudNotes = computed(() =>
  myCloudEntries.value.filter((entry) => isPublicCloudEntry(entry)),
);
const cloudPlusUsageText = computed(() => {
  if (dataState.cloud.loading) return '读取中';
  if (!cloudPlusUsage.loaded) return '未检查';
  // 2026-12-16：used / limit 单位均为字节，展示走统一格式化（500 MB / 1.5 GB）。
  return `已使用 ${formatCloudStorageSize(cloudPlusUsage.used)}/${formatCloudStorageSize(cloudPlusUsage.limit)}`;
});
// 2026-10-26：cloudPlusUsageMeterStyle 随主页「服务」段一起删掉了 ——
// 用量条现在只在 Cloud+ 页与设置页出现，主页不再有它的消费点。
const {
  fetchUserStats,
  fetchCloudPlusUsage,
  fetchCloudEntriesForWorks,
  refreshCloudEntriesForWorks,
  resetUserStats,
  normalizeStatInt,
  bumpStatsToken,
  disposeStatsRetry,
} = useUserSpaceStatsCloudData({
  isLoggedIn,
  userInfo,
  userStats,
  cloudPlusUsage,
  myCloudEntries,
  dataState,
  getUserSpaceCache,
  setUserSpaceCache,
  USERSPACE_CACHE_TTL,
  lastFetchTime,
  abortControllers,
  createKeyedAbortController,
  supabase,
  logger,
});

// 2026-10-26：subscriptionSummaryText 已删除 —— 它是「Cloud 额度 N」那行文案的唯一来源，
// 随主页资产行一起退场（用户要求额度不显示在主页）。额度口径现在只在
// 设置页的 cloudPlusUsageText 与 Cloud+ 页出现。
let latestUnreadNavStatusAt = 0;

const showTopNavStatus = (payload = {}) => {
  const actionTab = String(payload.actionTab || '').trim();
  return showIsland.notify({
    ...payload,
    onAction: actionTab && validTabs.includes(actionTab) ? () => switchTab(actionTab) : undefined,
  });
};

/* 原先「编辑资料页强制显示底栏」的口径随内联编辑一起作废（见模板注释）：
   现在只剩 AI 浮层需要强制底栏在场。 */
const isBottomNavForceVisible = computed(() => isAiOverlayOpen.value);
const { hidden: isBottomNavHidden, reset: resetBottomNavAutoHide } = useScrollDirectionHide({
  forceVisible: isBottomNavForceVisible,
});

/* 2026-10-31 下线：顶部动态导航引导（「顶部动态导航已启用」卡）连同
   getGlobalNavOnboardingNoticeKey / hasSeen / markSeen / maybeShow 四个函数一起删除。
   它按 `boh-global-nav-onboarding-v2-<uid>` 永久去重，但升一次版本号就全员重弹；
   且把导航岛从 78px 撑到 130px（390×844 下「空间」tab 整块落进岛内）。
   岛本身会被真实通知（未读、发帖进度）带出来，不需要一条教学卡。 */

const buildUnreadIslandMessage = (_detail = {}) => {
  const totalUnread = Number(unreadCount.value) || 0;
  return {
    title: '有新通知',
    message: totalUnread > 0 ? `当前共有 ${totalUnread} 条未读` : '你有新的站内通知',
    icon: 'notification',
    durationMs: 6200,
  };
};

const showUnreadTopNavStatus = async (detail = {}) => {
  if (!isLoggedIn.value) return;
  if (String(detail.source || '') !== 'realtime') return;
  const now = Date.now();
  if (now - latestUnreadNavStatusAt < 900) return;
  latestUnreadNavStatusAt = now;

  showTopNavStatus(buildUnreadIslandMessage(detail));
};

// ✅ 性能优化：使用 AbortController 和 lastFetchTime 优化请求管理

/**
 * 拉自己的 Cloud+ 条目喂「作品格」的公开笔记。
 * 聚合摘要 RPC 只给 used/limit 数值、不给条目，作品格必须另拉一次列表；
 * 两条路径都写 myCloudEntries，公开笔记与用量口径同源。
 */

/** 作品格管理动作后刷新：条目列表 + 用量缓存一起重取（用量缓存按 key 覆写）。 */

// 主题变化监听函数
const handleThemeChange = (theme, preference = themeManager.getPreference?.() || theme) => {
  currentTheme.value = theme;
  currentThemePreference.value = preference;
};

/* 2026-11-10：主题从弹层改为设置三级页（ThemeModal 在「我」页已退场）。
   保留同名别名给历史调用点（深链 ?setting=theme、左栏「更多 → 主题」），
   语义从「开弹窗」变成「切到设置的主题档」。 */
const openThemeModal = () => {
  openThemePanel();
};

const activateForumTab = async () => {
  await nextTick();
  refreshCommunityScroll();
};

const setThemePreference = (preference) => {
  if (preference === 'system') {
    themeManager.resetToSystem();
  } else {
    themeManager.setTheme(preference);
  }
  currentTheme.value = themeManager.getTheme();
  currentThemePreference.value = themeManager.getPreference?.() || preference;
};

const openProfileSettings = () => {
  void fetchCloudPlusUsage();
  jumpWithSection('settings', 'home');
};

const openSponsorPage = () => {
  // sponsor 态由 AssetsPanel 在 section 落到 sponsor 时自重置，这里只定档 + 切页。
  // 赞助是「资产」页的外层档位（hub ↔ sponsor，纯内存态不入 URL）：先落到资产页再切外层。
  // 进入时不动 ?panel=（保留 hub 的记忆），SponsorPanel 返回时据此恢复离开前的内层面板。
  assetsSection.value = 'sponsor';
  switchTab('assets');
};

/** 收货地址（2026-11-02 从资产页搬进设置）。2026-11-10 起不再跳商城：
    设置里点它直接开在右栏的三级页（ShippingAddressPanel），
    商城「地址」分区仍是同一个 AddressManager 的另一处常驻位置。 */

/** 资产页入口（2026-10-26：资产从「我」页分段提升为独立 tab）。
    值域归一交给 AssetsHubPanel 的 normalizeView（单一真源，含旧值映射与非法回落）：
    home / decor / orders / points 之外的值，以及 overview / cards / gifts 等旧值都在组件侧归一。
    显式意图走 pendingAssetsView 闩锁，避免切页时回读未落地的 URL 把意图冲掉。
    ⚠️ 三个入口共用本函数：设置页「资产」行、我页积分卡本身、我页「设置卡面」。
    后两者 emit('open-assets', 'cards')，`cards → decor` 由面板侧归一 ——
    2026-10-26 提升 tab 时漏了宿主这条监听，两个按钮静默变成死键（点击无任何反馈）。 */
const openAssetsHub = (initialView = '') => {
  const raw = String(initialView || '').trim();
  const panel = raw === 'home' ? '' : raw;
  assetsSection.value = 'hub';
  assetsInitialView.value = panel;
  setPendingAssetsView(panel);
  switchTab('assets');
};

/** 设置页「资产」行：就地开在设置右栏（横屏）/ 整页（竖屏），不再切 assets tab。
    ⚠️ 只改设置页那条入口；底栏与「我页积分卡」仍走 openAssetsHub（独立 tab 语义不变）。 */
const openAssetsPanel = () => {
  assetsInitialView.value = '';
  jumpWithSection('settings', 'assets');
};

/* 2026-11-10 第四批：以下四个入口原来都会离开设置壳（弹层 / 独立路由 / 跳商城），
   现在统一落成设置三级页。函数只负责「切到哪一档」，页面实现各自还在原组件里。 */
const openThemePanel = () => {
  jumpWithSection('settings', 'theme');
};
const openVersionPanel = () => {
  jumpWithSection('settings', 'version');
};
const openShippingAddressPanel = () => {
  jumpWithSection('settings', 'shipping-address');
};
/* Cloud+ 也进右栏（2026-11-10）：它自己那四个视图档位在内嵌时改走组件内存态，
   所以这里只切设置分区，不再 push /user-space/note（独立 tab 仍从底栏/左栏进）。 */
const openCloudPlusPanel = () => {
  jumpWithSection('settings', 'cloud-plus');
};

/** SettingsPanel 的统一出口：page id → 宿主既有入口（语义与本页 URL 层一一对应）。
    account-security 带第三层 panel；其余全部落到 ?view=。 */
const handleSettingsOpenPage = (pageId, opts = {}) => {
  switch (pageId) {
    case 'edit-profile':
      openEditProfileModal();
      break;
    case 'avatar-frame':
      openAvatarFramePanel();
      break;
    case 'account-security':
      openAccountSecurityPanel(opts?.securityPanel || 'email');
      break;
    case 'data-management':
      openProfileDataManagement();
      break;
    case 'data-export':
      openProfileDataExport();
      break;
    case 'theme':
      openThemePanel();
      break;
    case 'version':
      openVersionPanel();
      break;
    case 'shipping-address':
      openShippingAddressPanel();
      break;
    case 'cloud-plus':
      openCloudPlusPanel();
      break;
    case 'assets':
      openAssetsPanel();
      break;
    case 'notification-settings':
      jumpWithSection('settings', 'notification-settings');
      break;
    default:
      if (pageId) jumpWithSection('settings', pageId);
  }
};

const backToAssetsHub = () => {
  assetsSection.value = 'hub';
  // 回到进入外层前的内层视图（URL ?panel= 是记忆源）；无 panel 即归默认。
  // SponsorPanel 期间 AssetsHubPanel 被 v-if 卸载，重挂载时按本值归一（normalize 在组件侧）。
  assetsInitialView.value = String(route.query.panel || '').trim();
};

const openProfileDataManagement = () => {
  jumpWithSection('settings', 'data-management');
};

/**
 * 账户与隐私表单的唯一入口（2026-10-26）。
 *
 * 设置页把原「账户安全」子页的四项（更换邮箱 / 修改密码 / 通行密钥 / 注销账号）拆成了行，
 * 点击直接落在设置壳**右栏**的表单上 —— 不再跳 `/user-space/account-security` 独立页
 * （「所有子页都用左右栏，不单独另开一页」）。表单实现仍只有 AccountSecurityPanel 一份，
 * 这里只负责记下「开哪一屏」并切到 account-security 子页。
 * panel 走白名单归一，未知值回落「更换邮箱」。
 *
 * ⚠️ 2026-11-26：`panel` 必须落到 URL（原来只写内存 ⇒ 在「通行密钥」页一刷新，
 *    内存清空回落到默认 'email'，用户看到的是「更换邮箱」页）。
 *    `jumpWithSection` 内部的 setSectionRoute 会经 applySettingsLayersToQuery 把它带进
 *    query —— 所以这里**先写内存、再跳分区**的顺序不能反。
 */
const openAccountSecurityPanel = (panel) => {
  settingsSecurityPanel.value = normalizeAccountSecurityPanel(panel) || 'email';
  jumpWithSection('settings', 'account-security');
};

const openProfileDataExport = () => {
  jumpWithSection('settings', 'data-export');
};

const backToProfileSettings = () => {
  settingsSection.value = 'home';
  setSectionRoute('settings', 'home');
  void fetchCloudPlusUsage();
};

/**
 * 「去发帖」类 CTA 的唯一真源：复用横屏左栏「发布」那条链路（等分区壳就绪再开会话）。
 *
 * 2026-10-26 之前，主页三处空态 CTA（热力图 / 作品 / 草稿）都是 emit('switch-tab','posts')，
 * 而它们本来就渲染在 posts 页内部、父层接的 switchTab 首句 `if (currentTab === tabId) return`
 * 恒成立 ⇒ 三处全是死按钮。现在统一走这里，全页只留热力图空态一处 CTA。
 */
const openProfileComposer = () => {
  void handleRailAction('compose');
};

/**
 * 「我」页印象数据：唯一实例由本层持有（2026-10-26 IA 融合 · 第二刀）。
 *
 * 之前取数在 ProfileImpressionsSection 内部（组件自持）；主页加了印象摘要行后
 * 出现两个消费方，而 useProfileImpressions 的缓存/节流是**实例级**的 ——
 * 两边各调一次就是同一屏两次请求。故上提到本层：分段与摘要行都从这儿取，
 * 数据层单源仍是 composables/useProfileImpressions.js。
 */
const {
  profileImpressions,
  impressionsLoading,
  impressionsError,
  impressionsHasMore,
  isLoadingMoreImpressions,
  fetchImpressions,
  loadMoreImpressions,
  handleDeleteImpression,
  dispose: disposeImpressions,
} = useProfileImpressions({
  notify: (type, title, message) => showAlert(type, title, message),
});

// 进「我」页就把印象取回来（摘要行要显示条数）。composable 自带 60s TTL 缓存与
// 5s 重入节流，重复触发不会变成重复请求。
watch(
  () => currentTab.value,
  (tab) => {
    if (tab === 'posts') void fetchImpressions();
  },
  { immediate: true },
);

const alertState = reactive({
  visible: false,
  type: 'success',
  title: '',
  message: '',
});

const showAlert = (type, title, message) => {
  alertState.type = type;
  alertState.title = title;
  alertState.message = message;
  alertState.visible = true;
};
/* 作品卡删除才需要论坛写接口。静态 import '@/utils/api/forum-api.js'（桶文件）会把
   整条 post-api / forum-format / 内容审核链拖进 UserSpace 入口闭包 —— 改成点击时
   再动态加载（权限判据仍在接口内，行为不变）。 */
const deletePostLazy = async (...args) => {
  const mod = await import('@/utils/api/forum/post-api.js');
  return mod.deletePost(...args);
};
const {
  fetchProfileContent,
  loadMoreProfilePosts,
  deleteProfilePost,
  fetchActivityHeatmap,
  bumpHeatmapToken,
  bumpProfileContentToken,
} = useUserSpacePostsData({
  isLoggedIn,
  userInfo,
  profilePosts,
  hasMoreProfilePosts,
  profilePostsPage,
  isLoadingMoreProfilePosts,
  activityHeatmap,
  dataState,
  getUserSpaceCache,
  setUserSpaceCache,
  USERSPACE_CACHE_TTL,
  lastFetchTime,
  abortControllers,
  createKeyedAbortController,
  supabase,
  getPostsByUsername,
  deletePost: deletePostLazy,
  dialog,
  isDialogBusy,
  logger,
  showAlert,
});

/** 个人信息表单已内化到 SettingsPanel（P6）；宿主只负责把 URL 切到该三级页。 */
const openEditProfileModal = () => {
  jumpWithSection('settings', 'edit-profile');
};

const openCloudPlusArea = (view = 'content', extraQuery = {}) => {
  const safeView = ['content', 'settings'].includes(String(view)) ? String(view) : 'content';
  const returnOrigin = currentTab.value === 'settings' ? 'userspace-settings' : 'userspace';
  router.push({
    path: '/user-space/note',
    query: {
      view: safeView,
      from: returnOrigin,
      ...extraQuery,
    },
  });
};

// —— 作品格里的公开笔记（Cloud+ entries）：管理唯一落点（2026-09-29 拍板） ——
const openProfileCloudNote = (entry) => {
  if (!entry?.id) return;
  openCloudPlusArea('content', { entry: String(entry.id) });
};

const setProfileCloudNotePrivate = async (entry) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!isLoggedIn.value || !userId || !entry?.id) return;
  try {
    const result = await setMyCloudEntryVisibility(userId, entry.id, 'private');
    if (!result.ok) {
      showAlert('error', '设为私密失败', result.error?.message || '请稍后重试');
      return;
    }
    showTopNavStatus({
      title: '已设为私密',
      message: '这条笔记已从作品格收回，仅你自己可见',
      icon: 'success',
      type: 'success',
    });
    await refreshCloudEntriesForWorks();
  } catch (error) {
    logger.error('user-space', '公开笔记设为私密失败:', error);
  }
};

const deleteProfileCloudNote = async (entry) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!isLoggedIn.value || !userId || !entry?.id) return;

  if (
    !(await dialog.confirm({
      title: '删除公开笔记',
      message: '删除后会同时清理笔记里的云端图片，并释放对应 Cloud+ 额度。确定删除吗？',
      tone: 'danger',
      confirmText: '删除',
    }))
  )
    return;

  try {
    const result = await deleteCloudEntryWithAssets(userId, entry);
    if (!result.ok) {
      showAlert('error', '删除失败', result.error?.message || '请稍后重试');
      return;
    }
    showTopNavStatus({
      title: '笔记已删除',
      message: '公开笔记与其图片已清理',
      icon: 'success',
      type: 'success',
    });
    await refreshCloudEntriesForWorks();
  } catch (error) {
    logger.error('user-space', '公开笔记删除失败:', error);
  }
};

// Community data now managed by CommunityTab.vue

/* 面板 chunk 立即预取：hover / focus / pointerdown 都发生在 click 之前，
   但触屏没有 hover —— pointerdown 是点击前唯一能提前约 80–120ms 的时机，
   再叠 idle 调度(on touch 上 pointerenter≈touchstart，idle 往往晚于 click)就白预载了。
   预取只是下载并求值模块，不挂载组件、不发业务请求。 */
const prefetchPanelChunk = (tabId) => {
  switch (tabId) {
    case 'community':
      // CommunityPanel 只有 1.3KB；真正的重头是 ForumMain（静态 import 才会下载）
      void import('./components/CommunityPanel.vue').catch(() => {});
      void preloadForumComponent();
      return;
    case 'posts':
      void import('./components/ProfileHomePanel.vue').catch(() => {});
      return;
    case 'assets':
      void import('./components/AssetsPanel.vue').catch(() => {});
      return;
    case 'settings':
      void import('./SettingsPanel.vue').catch(() => {});
      return;
    case 'messages':
      void preloadMessagesComponent();
      return;
    default:
      return;
  }
};

/** 省流 / 2G 下不主动预热（与 async-loaders 的论坛预载网络判据同口径） */
const canWarmPanelChunks = () => {
  if (typeof navigator === 'undefined') return true;
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!connection) return true;
  if (connection.saveData) return false;
  return !/^(slow-2g|2g)$/.test(String(connection.effectiveType || '').toLowerCase());
};

/** 首次空闲后把常用面板 chunk 预热一遍（纯静态下载，不挂载、不取数） */
const schedulePanelChunkWarmup = () => {
  scheduleIdleTask(
    'tab:panels',
    () => {
      if (!isLoggedIn.value || !canWarmPanelChunks()) return;
      prefetchPanelChunk('posts');
      prefetchPanelChunk('assets');
      prefetchPanelChunk('settings');
      prefetchPanelChunk('messages');
      prefetchPanelChunk('community');
    },
    { timeout: 3200, fallbackDelay: 1800 },
  );
};

const preloadUserSpaceTab = (tabId) => {
  const safeTab = String(tabId || '');
  if (!validTabs.includes(safeTab)) return;
  if (safeTab === 'community') {
    prefetchPanelChunk('community');
    return;
  }
  if (!isLoggedIn.value) return;
  if (safeTab === 'posts') {
    prefetchPanelChunk('posts');
    scheduleIdleTask(
      'tab:posts',
      () => {
        void preloadProfileStyles();
        scheduleUserSpaceWarmup();
      },
      { timeout: 2400, fallbackDelay: 420 },
    );
  } else if (safeTab === 'messages') {
    // ✅ 性能优化 P0-1：hover/idle 预载只拉消息中心。
    // 2026-09-30（plans/022）：BOH AI 已移出消息 tab（底栏 AI 席直通全屏 /ai-chat），
    // 其全依赖图（dev 实测 69 模块、~12MB 堆）由 /ai-chat 路由自己按需加载，
    // 不再需要消息 tab 内的按需预载闩锁。
    prefetchPanelChunk('messages');
  } else if (safeTab === 'assets') {
    prefetchPanelChunk('assets');
    scheduleIdleTask('tab:assets', () => void preloadProfileStyles(), {
      timeout: 2400,
      fallbackDelay: 420,
    });
  } else if (safeTab === 'settings') {
    prefetchPanelChunk('settings');
    // 设置额外预载内部档位的面板 chunk：首次换档实测 291~313ms，其中一部分是 chunk 往返
    scheduleIdleTask(
      'tab:settings',
      () => {
        void preloadProfileStyles();
        void preloadSettingsSubPanels();
      },
      { timeout: 2400, fallbackDelay: 420 },
    );
  }
};

const resolveAccessibleTab = (tabId) => {
  return validTabs.includes(tabId) ? tabId : 'posts';
};

const handleBottomNavClick = (tabId) => {
  closeGlobalAi();
  // 「AI」席是跨模块全屏落点（/ai-chat），不是 UserSpace 的 tab ——
  // 走 switchTab 会被 resolveAccessibleTab 拦成 no-op，必须直接跳路由。
  const item = navItems.find((entry) => entry.id === tabId);
  const run = () => {
    if (item?.fullPage) {
      void router.push(item.route);
      return;
    }
    // 再点一次当前 tab：原生约定回到内容顶部（别因为 switchTab 同 tab 早退而毫无反应）
    if (currentTab.value === tabId) {
      scrollTabToTop(tabId);
      return;
    }
    switchTab(tabId);
  };
  /* 无发布会话时同步切页：官方 GlassTabs / 底栏透镜都是受控组件，若固定套一层
     dismissComposerSession().then(...)（哪怕没有会话也晚一个 microtask），
     选中态会先乐观亮起再被旧 prop 弹回 ⇒ 用户看到的「闪一下 / 透镜时有时无」。 */
  if (!composerOpen.value) {
    run();
    return;
  }
  void dismissComposerSession().then(run);
};

const handleLogout = async () => {
  // 不再「先 push('/') 再等 logout」：那样可能在状态清完前就渲染首页；
  // 统一由 helper 等 logout 落定后整页重载，保证游客视角干净。
  await logoutAndReload(authStore);
};

/* ---------- 横屏左栏动作分发（2026-09-15；2026-09-23 分区壳单源后调整） ----------
   发布 / 搜索落在方块（论坛）分区的 ForumMain 上，而它只在分区壳挂载时存在
   （模板 v-show="isTabVisible('community')"）：
   先切回方块，再等分区壳就绪后调用它透传出去的 ForumMain 方法。
   其余动作全部复用已有 handler，不新增业务分支。 */
const waitForForumView = async (methodName, timeoutMs = 4000) => {
  if (currentTab.value !== 'community') switchTab('community');
  /* CommunityPanel 现在是异步组件：切 tab 当帧 ref 仍为 null，必须轮询到它挂载后
     再转交它内部的 waitForView（ForumMain 自己也是异步的，仍由它等 chunk + expose）。 */
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const panel = communityPanelRef.value;
    if (panel && typeof panel.waitForView === 'function') {
      const view = await panel.waitForView(methodName, Math.max(0, deadline - Date.now()));
      if (view) return view;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  }
  return null;
};

/* 发布会话（.mobile-composer-overlay）在横屏下只覆盖右区、且被 Teleport 到 body，
   切 tab 不会自动收起它，会一直盖住新页面 → 任何导航动作前先请求关闭
   （dismissComposerSession 由 CommunityPanel 提供，闸门实现与首页共用）。
   无改动内容时直接关；有内容时由论坛弹「保存草稿」确认，用户选完再继续。 */

/* ---------- 设置页横屏两栏（2026-10-26） ----------
   断点与左栏自己的可见性**同一条件**（side-rail.css 首个 @media）：
   landscape + ≥1024 + 高 ≥600。两件事共用这一个布尔：
     · 设置面板切左右两栏（左目录 + 右详情）
     · 左导航栏切缩小态（88px 图标栏，body 上挂 .is-rail-compact）
   为什么两件事必须同时发生：1280 屏上 240px 宽栏 + 208px 目录后，详情只剩 800
   出头，行内「标签 + 描述 + 值」会挤成两行；左栏一收窄，右区多出 152px。
   ⚠️ body class 而不是页面元素 class：--userspace-rail-w 挂在 body 上，
   而它的消费方有 .tab-page（left/width）、.unified-nav-surface（居中偏移）等，
   都在页面根之外 —— 挂 .user-space-page 它们一个都收不到。 */
const settingsWideMq =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(orientation: landscape) and (min-width: 1024px) and (min-height: 600px)')
    : null;
/* ⚠️ 2026-11-24：这个 ref 也被 `useSettingsChrome` 持有（导航岛判据要用它决定
   「横屏不隐藏」）。两边**必须同一份** —— 各建一个 ref 各听一次 change，
   断点一改就会一边两栏一边单栏。所以这里直接引用单例，不再自己 new。 */
const isSettingsWideViewport = settingsWideViewport;
const isSettingsTwoPane = computed(
  () => isSettingsWideViewport.value && currentTab.value === 'settings',
);

watch(
  isSettingsTwoPane,
  (next) => {
    document.body.classList.toggle('is-rail-compact', next);
    /* 2026-11-26：横竖切换清掉二级层（原来由 ProfileSettingsPanel 自己清
       activeEntryId，现在层级住 URL ⇒ 必须由持有 URL 的宿主来清）。
       竖屏没有「右栏详情」，留着会在转回横屏时莫名其妙地打开一组。 */
    if (!next && settingsGroupId.value) {
      settingsGroupId.value = '';
      const nextQuery = { ...route.query };
      delete nextQuery.group;
      void router.replace({ query: nextQuery });
    }
  },
  { immediate: true },
);

/* ⚠️ 这个页面可能被 keep-alive 缓存（见下方 onActivated）：缓存后导航离开**不会**触发
   onUnmounted，body 上的 .is-rail-compact 会留在首页 / 他人空间上，把它们的 240px 宽栏
   一起压成 88px。所以离开（deactivated）要摘、回来（activated）要按当前 tab 重挂。
   为什么不能只靠 onUnmounted：那只在真正销毁时跑。 */
let userSpaceDeactivated = false;
onDeactivated(() => {
  userSpaceDeactivated = true;
  // 离开路由（详情 / 图库 / 首页）前同步记下当前 tab 的真实滚动位置：
  // 竖屏滚动在 window 上、桌面滚动在 .tab-page 里，保存口径统一在转场引擎内。
  saveTabScrollPosition(currentTab.value);
  document.body.classList.remove('is-rail-compact');
});

onActivated(() => {
  document.body.classList.toggle('is-rail-compact', isSettingsTwoPane.value);
  if (userSpaceDeactivated) {
    userSpaceDeactivated = false;
    // KeepAlive 返回：桌面端 .tab-page 内部滚动容器不在 router 恢复范围内；
    // 竖屏窗口滚动也可能被 fullPath 维度旧记忆覆盖 —— 以 tab 维度记忆为准补一次。
    void restoreTabScrollPosition(currentTab.value);
  }
});

/**
 * 横屏左栏的便捷区已收敛到组件内的单源（发布 / 资产，2026-10-26 用户口径：
 * 「为啥我有时候还是会看到搜索，点击别的之后就会变成资产」）——
 * 这里不再传 `quick-actions`，避免同一条左栏在不同页面显示不同入口。
 */
const handleRailAction = async (actionId) => {
  // 「发布」本身就是打开这个会话，其余动作都先收掉它
  if (actionId !== 'compose') await dismissComposerSession();
  switch (actionId) {
    case 'compose': {
      const view = await waitForForumView('openComposer');
      view?.openComposer();
      break;
    }
    case 'assets':
      // 资产页从「我」页的分段提升为独立 tab（2026-10-26）——这里与设置页入口同一条路
      openAssetsHub();
      break;
    case 'theme':
      // 主题弹窗的 .modal-overlay / .modal-card 样式来自 profile-panels.css，
      // 而它是按需动态加载的（初始 tab 为 posts/assets/settings 才预载）。
      // 左栏按钮能在社区 tab 直接点开弹窗 → 先确保样式就绪，否则弹窗会裸奔
      await preloadProfileStyles();
      openThemeModal();
      break;
    case 'home':
      router.push('/');
      break;
    case 'logout':
      handleLogout();
      break;
    default:
      break;
  }
};

/* 上传链（头像 / 主页背景 / 积分卡面）统一在 useUserSpaceUploads：
   裁剪状态、隐藏 input refs、三个入口与裁切确认都在那边；本文件只保留转发。 */
const {
  avatarUrl,
  profileBackgroundUrl,
  isUploadingProfileBackground,
  pointsCardInputRef,
  setAvatarInputRef,
  setProfileBackgroundInputRef,
  setPointsCardInputRef,
  showCropModal,
  cropImageSrc,
  isProcessingCrop,
  cropModalAspectRatio,
  cropModalShape,
  cropModalTitle,
  cropModalHint,
  cropModalSubHint,
  profileCoverStyle,
  handleAvatarClick,
  handleProfileBackgroundClick,
  handleAvatarFileChange,
  handleProfileBackgroundFileChange,
  handlePointsCardFileChange,
  handleCropConfirm,
} = useUserSpaceUploads({ userStats, dialog, showAlert, showTopNavStatus, logger });

const initUserData = async () => {
  if (isLoggedIn.value && userInfo.value.id) {
    await authStore.updateLocalState({
      id: userInfo.value.id,
      email: userInfo.value.email,
      user_metadata: { username: userInfo.value.username },
    });
  }
};

const clearUserSpaceWarmup = () => {
  if (userSpaceWarmupTimeoutId !== null && typeof window !== 'undefined') {
    window.clearTimeout(userSpaceWarmupTimeoutId);
    userSpaceWarmupTimeoutId = null;
  }
};

// ✅ 性能优化 P0-3：switchTab 直调与 route.query.tab watcher(flush:'sync') 会在同一次
// 导航内先后各触发一次关键拉取（实测聚合 RPC ×2 + 2 个 in-flight 计数查询被 abort）。
// 这里加 5s 合并窗口：窗口内的非 force 调用直接短路；force（如 userId 变化）不受影响。
const PROFILE_CRITICAL_FETCH_DEDUPE_MS = 5000;
let profileCriticalFetchesAt = 0;
const runProfileCriticalFetches = ({ force = false } = {}) => {
  const now = Date.now();
  if (!force && now - profileCriticalFetchesAt < PROFILE_CRITICAL_FETCH_DEDUPE_MS) return;
  profileCriticalFetchesAt = now;
  void fetchUserStats({ force });
  void fetchCloudPlusUsage({ force });
  void fetchCloudEntriesForWorks({ force });
  void fetchProfileContent({ force, reset: force });
  void fetchActivityHeatmap({ force });
};

const scheduleUserSpaceWarmup = ({ force = false } = {}) => {
  if (!isLoggedIn.value || !userInfo.value.id || typeof window === 'undefined') return;
  clearUserSpaceWarmup();
  userSpaceWarmupTimeoutId = window.setTimeout(
    () => {
      userSpaceWarmupTimeoutId = null;
      if (!isLoggedIn.value || !userInfo.value.id) return;
      if (currentTab.value === 'posts') {
        // ✅ 性能优化 P0-3：posts tab 数据统一收口到 runProfileCriticalFetches（带 5s
        // 合并窗口）。hover 预载也会走到这里，定时器晚于关键拉取触发时若再直拉会
        // 重复请求（实测聚合 RPC ×2 + 计数 HEAD 被后到者 abort）。
        runProfileCriticalFetches();
        return;
      }
      void fetchUserStats({ force });
    },
    currentTab.value === 'posts' ? 120 : 900,
  );
};

/* ── 切页编排 + URL 层级（S1b）：switchTab / jumpWithSection / 三层 query 读写
   统一在 useUserSpaceController。宿主只注入业务动作（预热 / 取数 / 论坛激活）。 */
const {
  switchTab,
  jumpWithSection,
  setSectionRoute,
  syncUserSpaceTabRoute,
  resolveSectionFromRoute,
  handleCommunitySwitchTab,
  handleAssetsViewChange,
  applySettingsLayersToQuery,
  setPendingAssetsView,
} = useUserSpaceController({
  router,
  route,
  currentTab,
  ensureTabMounted,
  mountedTabs,
  sections: {
    communitySection,
    profileContentTab,
    messagesSection,
    assetsSection,
    settingsSection,
    settingsGroupId,
    settingsSecurityPanel,
    assetsInitialView,
  },
  validTabs,
  messagesSections: MESSAGES_SECTIONS,
  isForumSection,
  isSettingsPage,
  resolveAccessibleTab,
  rawRequestedTab,
  legacyTabMap: LEGACY_TAB_MAP,
  transition: {
    updateTabTransitionDirection,
    armTabNoReplay,
    saveTabScrollPosition,
    restoreTabScrollPosition,
    clearLeavingTimer,
    startLeaveClear,
    leavingTab,
  },
  ensureProfileContentReady: gateProfileContentUntilStylesReady,
  runProfileCriticalFetches,
  preloadSettingsSubPanels,
  preloadForumComponent,
  activateForumTab,
  fetchCloudPlusUsage,
});

// ✅ 性能优化：合并分散的 watch 为单个 watch，减少 Vue 内部开销
watch(
  () => ({
    userId: userInfo.value.id,
    isReady: isInitialized.value,
    points: userInfo.value.points,
  }),
  async (newVal, oldVal) => {
    const { userId, isReady, points } = newVal;

    // 处理用户 ID 变化
    //
    // ⚠️ 必须排除「首轮」：本 watch 是 `immediate: true`，首次同步执行时 oldVal 为 undefined，
    // `userId !== oldVal?.userId` 恒为 true —— 于是「首次挂载」被误判成「userId 变了」，
    // 而在挂载链路里 onMounted（见下方 `void initUserData()` 那段）**已经做过同样的事**。
    // 后果实测（2026-11-16，登录态 + Slow 4G，/user-space 首访 25 个数据请求）：
    //   · 同一毫秒发出两份 `profiles` 全字段查询（两边各调一次 initUserData）；
    //   · 这里走的是 `scheduleUserSpaceWarmup({ force: true })`，900ms 后定时器带着
    //     force:true 再跑一次 fetchUserStats —— force 同时绕过 5s 合并窗口与 stats 缓存，
    //     于是 posts 计数 / points / 排名 / 关注数 / 聚合 RPC 整套又发一遍（+901ms 实证）。
    // 首轮跳过不影响任何初始化：onMounted 那条路径是 force:false，本来就是正确入口；
    // 真正的「换账号」发生时 oldVal 一定存在，仍会走该分支。
    if (oldVal && userId !== oldVal.userId) {
      if (userId) {
        await initUserData();
        if (currentTab.value === 'posts') {
          runProfileCriticalFetches({ force: true });
        } else {
          scheduleUserSpaceWarmup({ force: true });
        }
        if (currentTab.value === 'settings' && settingsSection.value === 'home') {
          void fetchCloudPlusUsage({ force: true });
        }
      } else {
        clearUserSpaceWarmup();
        bumpStatsToken();
        bumpHeatmapToken();
        dataState.stats.loading = false;
        dataState.heatmap.loading = false;
        activityHeatmap.value = null;
        resetUserStats();
        userSpaceStatsStore.resetCloudUsage();
        bumpProfileContentToken();
        dataState.profile.loading = false;
        profilePosts.value = [];
      }
    }

    // 处理初始化完成
    if (isReady && !oldVal?.isReady) {
      if (isLoggedIn.value && userId) {
        void fetchUserStats();
      }
    }

    // 处理积分变化
    if (points !== oldVal?.points && isLoggedIn.value) {
      userStats.points = normalizeStatInt(points, userStats.points);
    }
  },
  { immediate: true },
);

onMounted(() => {
  // 佩戴框云同步已上移到全局唯一注册点 initAvatarFrameSync（src/main.js 启动时调用），
  // 这里不再单独同步 —— 否则「新设备不进我的页就拉不到框」的时机依赖又会长回来。
  setUserSpaceMountedForPreload(true);
  document.body.classList.add('is-loaded');
  /* 设置页两栏的断点监听已挪进 useSettingsChrome（App 级导航判据也要读它，
     两边各听一份会让断点瞬间出现「一边两栏一边单栏」）。这里只补一次当前值：
     单例的初始值在模块加载时算过一次，但那是 App 启动时的视口。 */
  isSettingsWideViewport.value = settingsWideMq ? settingsWideMq.matches : false;
  // 初始化主题（data-theme 唯一写入点是 UserSpaceShell 的 :data-theme 绑定）
  const initialTheme = themeManager.getTheme();
  currentTheme.value = initialTheme;
  currentThemePreference.value = themeManager.getPreference?.() || initialTheme;
  if (route.query.tab && validTabs.includes(route.query.tab)) {
    // 必须过 resolveRequestedUserSpaceTab：这里曾经直接用 route.query.tab，
    // 旧值（如 assets）一旦不再拥有自己的 tab-page 就会白屏，见该函数注释。
    currentTab.value = resolveAccessibleTab(resolveRequestedUserSpaceTab(route.query.tab), {
      promptLogin: true,
    });
  }
  resolveSectionFromRoute();
  void openSettingsPanelFromRoute();
  ensureTabMounted(currentTab.value);
  // 确保 URL 与当前 tab 同步，否则论坛嵌入式组件的 FAB 按钮检查 route.query.tab 会失败
  if (!route.query.tab || !validTabs.includes(route.query.tab)) {
    syncUserSpaceTabRoute(currentTab.value);
  }
  if (currentTab.value === 'community') {
    scheduleForumPreload(currentTab.value);
  }
  schedulePanelChunkWarmup();
  void restoreTabScrollPosition(currentTab.value);
  if (isLoggedIn.value) {
    void initUserData();
    if (currentTab.value === 'posts') {
      runProfileCriticalFetches();
    } else {
      scheduleUserSpaceWarmup();
    }
    if (currentTab.value === 'settings' && settingsSection.value === 'home') {
      void fetchCloudPlusUsage();
    }
  }
  // 消息页自身会在加载列表后同步未读数，避免首屏并发重复读取 notifications。
  if (isLoggedIn.value && currentTab.value !== 'messages') {
    void refreshUnreadCount();
  }
  window.addEventListener('boh_unread_refresh', handleUnreadRefresh);
  // 添加主题变化监听
  themeManager.addListener(handleThemeChange);
});

watch(
  () => route.query.tab,
  (newTab) => {
    /* keepAlive 闸门（2026-11-04）：本页被缓存后，离开期间 `route.query` 是**目标页**的
       （`/user-space/note` 没有 tab 参数）⇒ 不设闸的话，缓存实例会在后台把 currentTab
       悄悄切回 community，返回「我」时再播一次 community→posts 的切换动画与滚动复位，
       用户看到内容平白滑一下 = 仍像「重挂」。判据是「当前路由是不是本页」。
       ⚠️ 返回那一次不会漏：route.name 在导航确认时就已是 UserSpace，watch 跑在新路由上。 */
    if (route.name !== 'UserSpace') return;
    const nextTab = resolveAccessibleTab(resolveRequestedUserSpaceTab(newTab), {
      promptLogin: true,
    });
    if (currentTab.value === nextTab) return;
    updateTabTransitionDirection(nextTab);
    ensureTabMounted(nextTab);
    const previousTab = currentTab.value;
    saveTabScrollPosition(previousTab);
    clearLeavingTimer();
    leavingTab.value = previousTab;
    currentTab.value = nextTab;
    void restoreTabScrollPosition(nextTab);
    // S1a：与 switchTab 共用同一份离场清理（时长 + 清方向）；
    // 路由路径以前是 170ms 且不清方向，会让下一轮转场方向判断用错。
    startLeaveClear(previousTab);
    resolveSectionFromRoute();
    if (nextTab === 'community') {
      scheduleForumPreload(currentTab.value);
      void activateForumTab();
    }
    if (nextTab === 'posts') {
      // 切回 posts 也走就绪门：样式已就绪时它是零成本空转（函数首行即 return）
      gateProfileContentUntilStylesReady();
      runProfileCriticalFetches();
    }
    if (nextTab === 'settings') {
      void preloadSettingsSubPanels();
      void openSettingsPanelFromRoute();
    }
  },
  { flush: 'sync' },
);

watch(
  () => route.query.assistant,
  (mode) => {
    if (mode === 'quick') {
      openGlobalAi();
    } else if (isAiOverlayOpen.value) {
      closeGlobalAi();
    }
  },
  { immediate: true },
);

watch(isAiOverlayOpen, (open) => {
  if (open || route.query.assistant !== 'quick') return;
  const nextQuery = { ...route.query };
  delete nextQuery.assistant;
  void router.replace({ path: '/user-space', query: nextQuery });
});

watch(
  () => route.query.view,
  () => {
    // 同 tab 闸门：缓存实例不再采信「别的路由」的 query（见 route.query.tab 那条注释）
    if (route.name !== 'UserSpace') return;
    resolveSectionFromRoute();
    void openSettingsPanelFromRoute();
  },
);

// 资产段内层面板：view 不变的纯 panel 变化（前进/后退、同页改 URL）也要同步到组件；
// view 同时变化的情形已由上面一条 watch 覆盖（resolveSectionFromRoute 内含面板同步）。
// ⚠️ 2026-11-26：`panel` 现在也承载「账户与隐私开哪一屏」——
//    resolveSectionFromRoute 内部调 syncSettingsLayersFromRoute 一并同步，
//    所以这条不需要为设置页再写一份。
watch(
  () => route.query.panel,
  () => {
    if (route.name !== 'UserSpace') return;
    resolveSectionFromRoute();
  },
);

/* 二级组页（`?group=`）：**只在这一层变化时同步** —— view 不变，
   resolveSectionFromRoute 的 view watch 抓不到（前进/后退、深链、手改 URL 都要靠这条）。
   ⚠️ resolveSectionFromRoute 里有「URL 的 tab 与当前 tab 不一致就不采信」的闸门，
      正好挡住「切 tab 途中 URL 还没落地」的那一帧，这里直接复用。 */
watch(
  () => route.query.group,
  () => {
    if (route.name !== 'UserSpace') return;
    resolveSectionFromRoute();
  },
);

watch(
  () => route.query.setting,
  () => {
    if (route.name !== 'UserSpace') return;
    void openSettingsPanelFromRoute();
  },
);

watch(currentTab, (newTab, oldTab) => {
  resetBottomNavAutoHide();
  resolveSectionFromRoute();
  if (oldTab === 'posts') {
    scheduleUserSpaceWarmup();
  }
});

onUnmounted(() => {
  closeSuggestIsland(); // 建议岛是全局导航槽位，页面卸载必须收（项目规则）
  /* 断点监听归 useSettingsChrome 的模块级单例持有（App 生命周期内常驻），
     这里**不要**摘 —— 摘了会让导航判据在下次进「我」页前读到过期值。 */
  // body 级 class 必须在这里摘：它改的是全局 --userspace-rail-w，
  // 留着会让首页 / 他人空间的左栏也停在缩小态
  document.body.classList.remove('is-rail-compact');
  disposeImpressions(); // 印象实例的 AbortController / 缓存（2026-10-26 上提到本层）
  saveTabScrollPosition(currentTab.value);
  setUserSpaceMountedForPreload(false);
  // ✅ 性能优化：取消所有未完成的请求
  cleanupAbortControllers();
  bumpStatsToken();
  clearScheduledForumPreload();
  clearIdlePreloadTasks();
  clearUserSpaceWarmup();
  userSpaceMemoryCache.clear();
  disposeStatsRetry();
  window.removeEventListener('boh_unread_refresh', handleUnreadRefresh);
  disposeTransitions();
  // ⚠️ 这里原本清 `replayGuardTimer`，但守卫已改成「永久挂载直到本页卸载」
  // （见 tabNoReplay 注释：定时摘类会让动画从 0 重播），故不再有计时器可清。
  // 移除主题变化监听
  themeManager.removeListener(handleThemeChange);
});

const handleUnreadRefresh = (event) => {
  const detail = event?.detail || {};
  void (async () => {
    if (!detail.storeRefreshed) await refreshUnreadCount();
    await showUnreadTopNavStatus(detail);
  })();
};

const { messagesHostRef, closeSuggestIsland } = useMessagesSuggestIsland({
  isLoggedIn,
  unreadCount,
  userInfo,
  currentTab,
  messagesSection,
  route,
});
</script>

<style src="./styles/shell-community.css"></style>

<style scoped>
/* 资产内嵌进设置右栏（2026-11-10）：它自己的 .ah-page 顶部避让是为独立 tab 写的，
   嵌进设置壳后外壳已经有返回条，再补 78px 就是第二道空档。 */
.assets-inline {
  padding-top: 0;
}

/* 冷启动直达 posts 的「就绪门」：profile 三样式就位前先不亮内容，避免「先裸后穿」。
   用 visibility 而不是 display —— 保留盒模型，内容已在 DOM 里（高度算得出来），
   切换时不会因「从 0 高度长出来」再抖一下。
   ⚠️ 放行有两条：script 侧超时兜底，或 areProfileStylesApplied() 为真。
      样式真失败时走超时分支 ⇒ 退化成「半样式可见」（现状），不会永久空白。
   ⚠️ 2026-11-01：门开着不再等于「整块纯白」。冷缓存下三份样式要走一次真实网络
      往返，此前连骨架一起藏掉，用户看到的就是白屏一整块（报障「清缓存后切我页
      白屏」）。骨架（.profile-home-skeleton，scoped 自洽不依赖那三份样式）和
      游客态的 .login-prompt 现在显式放行 —— visibility 可被子元素单独翻回 visible。 */
.content-home-host[data-styles-ready='false'] {
  visibility: hidden;
}

.content-home-host[data-styles-ready='false'] .profile-home-skeleton,
.content-home-host[data-styles-ready='false'] .login-prompt {
  visibility: visible;
}

/* 骨架必须钉在**顶部**：面板虽然 visibility:hidden，仍占着整页高度（实测 5k），
   按原 DOM 顺序骨架会被排到页面底部（y=5045）—— 用户看到的还是白屏。
   绝对定位到宿主顶端，放行期间盖住隐藏面板、就绪后移除，无布局跳动。 */
.content-home-host {
  position: relative;
}

.content-home-host[data-styles-ready='false'] .profile-home-skeleton {
  position: absolute;
  inset: 0 0 auto 0;
  z-index: 2;
}

/* 边缘滑动提示线 */
.edge-swipe-indicator {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 2px;
  background: linear-gradient(
    180deg,
    rgba(16, 163, 127, 0.1) 0%,
    rgba(16, 163, 127, 0.3) 20%,
    rgba(16, 163, 127, 0.5) 50%,
    rgba(16, 163, 127, 0.3) 80%,
    rgba(16, 163, 127, 0.1) 100%
  );
  z-index: 2147481600;
  pointer-events: none;
  animation: edgeIndicatorPulse 1.2s ease-in-out infinite;
}

@keyframes edgeIndicatorPulse {
  0%,
  100% {
    opacity: 0.6;
    width: 2px;
  }

  50% {
    opacity: 1;
    width: 3px;
  }
}

/* 暗色主题下的提示线 */
.user-space-page[data-theme='dark'] .edge-swipe-indicator {
  background: linear-gradient(
    180deg,
    rgba(80, 200, 255, 0.1) 0%,
    rgba(80, 200, 255, 0.3) 20%,
    rgba(80, 200, 255, 0.5) 50%,
    rgba(80, 200, 255, 0.3) 80%,
    rgba(80, 200, 255, 0.1) 100%
  );
}

/* 边缘滑动提示线进出场（从右缘生长） */
.edge-ind-enter-active {
  transition:
    opacity 200ms ease-out,
    transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
}

.edge-ind-leave-active {
  transition: opacity 240ms ease-out;
}

.edge-ind-enter-from {
  opacity: 0;
  transform: translateX(10px);
}

.edge-ind-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .edge-swipe-indicator {
    animation: none;
  }

  .edge-ind-enter-active,
  .edge-ind-leave-active {
    transition-duration: 1ms;
  }
}
</style>
