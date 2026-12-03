<template>
  <div
    ref="pageRootRef"
    class="user-space-page"
    :class="{
      'tab-transition-forward': tabTransitionDirection === 'forward',
      'tab-transition-back': tabTransitionDirection === 'back',
      // 切回已显示过的 tab：跳过入场动画（否则每次切回来都从 opacity 0 重放一遍 = 闪白）
      'tab-no-replay': tabNoReplay,
      'community-tab-active': currentTab === 'community' && !isForumFeedSection(communitySection),
    }"
    :data-theme="currentTheme"
  >
    <input
      type="file"
      ref="avatarInputRef"
      class="hidden-file-input"
      accept="image/*"
      @change="handleAvatarFileChange"
    />
    <input
      type="file"
      ref="profileBackgroundInputRef"
      class="hidden-file-input"
      accept="image/*"
      @change="handleProfileBackgroundFileChange"
    />
    <input
      type="file"
      ref="pointsCardInputRef"
      class="hidden-file-input"
      accept="image/jpeg,image/png,image/webp"
      @change="handlePointsCardFileChange"
    />

    <!-- 方块（论坛）：官方 / 最新 / 关注 / 新闻 / 活动 / 成员 / 印象
         分区壳 ForumSectionShell 与首页 `/` 的下滑直达共用同一份（2026-09-23 单源）。
         默认落点仍是「最新」，「官方」只在切到它时才挂载英雄区渲染层。 -->
    <div
      v-show="currentTab === 'community' || leavingTab === 'community'"
      :ref="(el) => setTabPageRef('community', el)"
      class="tab-page community-shell"
      :class="{ 'is-leaving': leavingTab === 'community' }"
    >
      <ForumSectionShell
        ref="communityShellRef"
        v-model:section="communitySection"
        @island-message="showTopNavStatus"
        @composer-state="handleComposerState"
        @switch-tab="handleCommunitySwitchTab"
        @open-follow-modal="openUserFollowModal"
      >
        <template #official>
          <AsyncOfficialHeroStage />
        </template>
      </ForumSectionShell>
    </div>

    <!-- 我页（2026-10-26 结构合并 · 段控退场）
         ⚠️ 这里**没有段控**了：原来的「空间 | 资产 | 印象」三档已拆解 ——
           · 空间 = 本页全部内容（身份卡 + 热力图 + 积分卡 + 资产入口 + 内容面板）
           · 资产 = 提升为独立 tab（currentTab === 'assets'，见 messages 页之前）
           · 印象 = 空间页内容面板的第三个 tab（作品 / 回复 / 印象）
         依据：同一屏里三层导航（底栏 → 段控 → 内容 tab）是这次精简的主要病灶，
         参考小红书个人主页只保留一层文字页签。 -->
    <div
      v-show="currentTab === 'posts' || leavingTab === 'posts'"
      :ref="(el) => setTabPageRef('posts', el)"
      class="tab-page content-shell"
      :class="{ 'is-leaving': leavingTab === 'posts' }"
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
              @sponsor="openSponsorPage"
              @data-management="openProfileDataManagement"
              @cloud-plus="openCloudPlusArea"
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
         内层档位（AssetsHubPanel ↔ SponsorPanel）用裸 v-if 直接切换 ——
         **不要**再包 <transition mode="out-in">：离场元素移除后 isLeaving 不复位，
         之后只渲染注释节点，内容区一片空白（浅色下就是整页纯白）。 -->
    <div
      v-if="mountedTabs.assets"
      v-show="currentTab === 'assets' || leavingTab === 'assets'"
      :ref="(el) => setTabPageRef('assets', el)"
      class="tab-page profile-tab assets-shell content-assets-host"
      :class="{ 'is-leaving': leavingTab === 'assets' }"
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
        <!-- ⚠️ 内层档位（hub ↔ sponsor）**刻意不用 `<transition mode="out-in">`**。
             2026-10-26 实测：out-in 在这里会永久卡死 —— 离场元素
             （AssetsHubPanel 的 `.ah-page`）从 DOM 移除后 `isLeaving` 不复位，
             新分支（SponsorPanel）永远只渲染一个注释节点。用户表现是「点
             『赞助方块之家』后内容区一片纯白」（报障原话「赞助页面是纯白的」），
             而直接把 assetsSection 初值设成 sponsor 冷加载却完全正常 ——
             所以别去查 SponsorPanel 自己的样式，问题在切换机制。
             已排除：`:duration`、离场元素自身的入场 animation、异步组件挂载失败
             （模块 41ms 就能 import）。
             入场动效由 `.profile-subpage-shell` 自带的 `userspace-subpage-in`
             负责：两个面板都带这个类，切来切去都有 260ms 淡入，不缺动效。 -->
        <AssetsHubPanel
          v-if="assetsSection === 'hub'"
          key="assets-hub"
          :initial-view="assetsInitialView"
          :points-card-presets="pointsCardPresets"
          :is-points-card-presets-loading="isPointsCardPresetsLoading"
          :points-card-preset-capacity="pointsCardPresetQuota.capacity"
          :is-points-card-preset-quota-loading="isPointsCardPresetQuotaLoading"
          :points-card-cats-unlocked="isPointsCardCatsUnlocked"
          :is-redeeming-points-card-cats="isRedeemingPointsCardCats"
          @upload-points-card="handlePointsCardClick"
          @set-points-card-skin="setPointsCardSkin"
          @select-points-card-preset="selectPointsCardPreset"
          @delete-points-card-preset="deletePointsCardPreset"
          @redeem-points-card-cats="redeemPointsCardCats"
          @load-points-card-data="loadPointsCardData"
          @sponsor="openSponsorPage"
          @view-change="handleAssetsViewChange"
        />
        <SponsorPanel
          v-else
          key="assets-sponsor"
          :is-home-cat-active="isHomeCatActive"
          :sponsor-methods="sponsorMethods"
          :sponsor-method="sponsorMethod"
          :sponsor-status-text="sponsorStatusText"
          :sponsor-qr-visible="sponsorQrVisible"
          :sponsor-qr-load-failed="sponsorQrLoadFailed"
          :sponsor-qr-loading="sponsorQrLoading"
          :sponsor-qr-image-url="sponsorQrImageUrl"
          :sponsor-cat-burst-key="sponsorCatBurstKey"
          @back="backToAssetsHub"
          @start-flow="startSponsorFlow"
          @select-method="selectSponsorMethod"
          @show-qr="showSponsorQr"
          @qr-load="handleSponsorQrLoad"
          @qr-error="handleSponsorQrError"
        />
      </div>
    </div>

    <!-- 消息：消息中心 + AI 助手（2026-09 IA） -->
    <div
      v-show="currentTab === 'messages' || leavingTab === 'messages'"
      :ref="(el) => setTabPageRef('messages', el)"
      class="tab-page messages-tab"
      :class="{ 'is-leaving': leavingTab === 'messages' }"
    >
      <HomeCatMascot
        v-if="isHomeCatActive"
        class="messages-tab-cat"
        pool="background"
        seed="messages-tab"
        size="lg"
        decorative
      />
      <!-- 消息 tab：岛避让由页级 --userspace-messages-top-inset（实测岛高）负责，这里只留呼吸。
           2026-09-30（plans/022）：AI 段已移出消息 tab —— 底栏 AI 席直通全屏 /ai-chat，
           消息 tab 只剩通知收件箱，故段控与 ai-host 一并移除。 -->
      <div class="messages-host">
        <!-- KeepAlive 与上方社区论坛宿主同样处理：离开分区时不销毁消息中心，
             回来直接复用实例（实测「切回来」零数据请求、根节点不换新）。 -->
        <KeepAlive>
          <AsyncMessages
            ref="messagesHostRef"
            v-if="currentTab === 'messages' || leavingTab === 'messages'"
            :minimal="true"
          />
        </KeepAlive>
      </div>
    </div>

    <!-- 设置：偏好 + 资料编辑 + 数据管理/导出（2026-09 IA）
         同上：mountedTabs 闩锁 + v-show，切回设置零重建。
         内层档位（主页 / 编辑资料 / 数据导出 / 数据与隐私）**保持 v-if 不动** ——
         DataExportPanel 内有 pollTimer 轮询导出进度，常驻会变成后台轮询；
         由 v-if 在离开档位时卸载，轮询随之停止。 -->
    <div
      v-if="currentTab === 'settings' || leavingTab === 'settings' || mountedTabs.settings"
      v-show="currentTab === 'settings' || leavingTab === 'settings'"
      :ref="(el) => setTabPageRef('settings', el)"
      class="tab-page profile-tab settings-shell"
      :class="{ 'is-leaving': leavingTab === 'settings' }"
    >
      <div v-if="!isLoggedIn" class="login-prompt">
        <User class="login-prompt-icon" :size="34" :stroke-width="1.7" aria-hidden="true" />
        <h3 class="login-prompt-title">登录以查看我的</h3>
        <p class="login-prompt-desc">登录后可以访问我的空间和更多功能</p>
        <button class="login-prompt-btn" @click="showLoginModal = true">立即登录</button>
      </div>
      <!-- 2026-11-04 硬切审计 P1-5：登录成功后内容侧补淡入 -->
      <div v-else class="profile-page-content content-swap-in-fade">
        <transition name="profile-panel-fade" mode="out-in">
          <!-- 设置主页与「个人信息」**共用同一个面板实例**（2026-10-26 用户纠偏：
               「不单独开一页，还是在右栏变换」）：
               面板内部的右栏有三态（编辑 / 搜索 / 分组），个人信息由 #inline-edit 插槽塞进去，
               于是两栏下左目录始终在、搜索框不下线，切分类即离开编辑态。
               key 固定 —— 换 key 会重建面板，左栏分类选中态与搜索词都会丢。 -->
          <!-- 设置壳只有一份，右栏换内容（2026-10-26 二次改造「所有子页都用左右栏」）：
               主页 / 个人信息 / 导出我的数据 / 数据与隐私 / 账户安全表单
               全在这一个面板的右栏里切换，左目录常驻、不再整页替换、不再另开路由页。
               面板内部右栏四态（编辑 / 搜索 / 子页 / 分组），个人信息与子页各走一个插槽。
               key 固定 —— 换 key 会重建面板，左栏分类选中态与搜索词都会丢。 -->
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
            :two-pane="isSettingsTwoPane"
            :avatar-url="avatarUrl"
            :username="userInfo?.username || ''"
            :bio="userInfo?.bio || ''"
            :edit-open="settingsSection === 'edit-profile'"
            :inline-panel="settingsInlinePanel"
            :inline-panel-title="settingsInlinePanelTitle"
            :active-group="settingsGroupId"
            @back="switchTab('posts')"
            @close-panel="backToProfileSettings"
            @open-group="openSettingsGroup"
            @close-group="closeSettingsGroup"
            @change-avatar="handleAvatarClick"
            @open-avatar-frames="openAvatarFramePanel"
            @open-edit-profile="openEditProfileModal"
            @close-edit="closeEditProfileModal"
            @open-theme="openThemePanel"
            @choose-theme="setThemePreference"
            @open-assets="openAssetsPanel()"
            @open-address="openShippingAddressPanel"
            @open-photo-albums="openPhotoAlbumsPanel"
            @open-cloud="openCloudPlusPanel"
            @open-notification-settings="jumpWithSection('settings', 'notification-settings')"
            @open-security="openAccountSecurityPanel"
            @open-version-settings="openVersionPanel"
            @open-data="openProfileDataManagement"
            @open-data-management="openProfileDataManagement"
            @open-data-export="openProfileDataExport"
            @logout="handleLogout"
            @toggle-hide-online="toggleHideOnlineStatus"
            @toggle-hide-follow-data="toggleHideFollowData"
            @toggle-follow-mail="toggleFollowMailSetting"
            @choose-mail-window="chooseFollowMailWindow"
            @choose-mail-digest="chooseFollowMailDigest"
          >
            <!-- 个人信息：右栏内就地展开（不再整页替换，所以不套 v-memo —— 头像缩略图、
                 昵称、简介都要实时跟 props 走） -->
            <template #inline-edit>
              <EditProfilePanel
                inline
                :avatar-url="avatarUrl"
                :username="editProfileForm.username"
                :bio="editProfileForm.bio"
                :join-year="editProfileForm.joinYear"
                :join-month="editProfileForm.joinMonth"
                :join-day="editProfileForm.joinDay"
                :birth-month="editProfileForm.birthMonth"
                :birth-day="editProfileForm.birthDay"
                :birthday-updated-at="userInfo?.birthdayUpdatedAt || ''"
                :join-date-years="joinDateYears"
                :months="months"
                :days-for-edit-join-date="daysForEditJoinDate"
                :days-for-edit-profile="daysForEditProfile"
                :is-submitting-profile-edit="isSubmittingProfileEdit"
                @close="closeEditProfileModal"
                @avatar-click="handleAvatarClick"
                @open-avatar-frames="openAvatarFramePanel"
                @save="submitEditProfile"
                @update-username="editProfileForm.username = $event"
                @update-bio="editProfileForm.bio = $event"
                @update-join-year="editProfileForm.joinYear = $event"
                @update-join-month="editProfileForm.joinMonth = $event"
                @update-join-day="editProfileForm.joinDay = $event"
                @update-birth-month="editProfileForm.birthMonth = $event"
                @update-birth-day="editProfileForm.birthDay = $event"
              />
            </template>

            <!-- 子页（2026-10-26）：导出 / 数据与隐私 / 账户安全表单都在右栏，
                 左目录常驻、不再整页替换。v-if 保留 —— DataExportPanel 里有
                 导出进度轮询，常驻会变成后台轮询。 -->
            <template #inline-panel>
              <DataExportPanel
                v-if="settingsSection === 'data-export'"
                inline
                @back="backToProfileSettings"
              />
              <DataPrivacyPanel
                v-else-if="settingsSection === 'data-management'"
                inline
                :is-admin="isAdmin"
                @back="backToProfileSettings"
                @navigate="handleDataPrivacyNavigate"
              />
              <AccountSecurityPanel
                v-else-if="settingsSection === 'account-security'"
                inline
                :initial-panel="settingsSecurityPanel"
                @back="backToProfileSettings"
              />
              <AvatarFramePanel
                v-else-if="settingsSection === 'avatar-frame'"
                :avatar-url="avatarUrl"
                @close="backToProfileSettings"
              />
              <NotificationSettingsInline v-else-if="settingsSection === 'notification-settings'" />
              <!-- 2026-11-10 第四批：主题 / 版本 / 收货地址 / 摄影集也走右栏。
                   四者都是「原来会离开设置壳」的入口（弹层 / 独立路由 / 跳商城）。 -->
              <ThemePanel
                v-else-if="settingsSection === 'theme'"
                :current-theme-preference="currentThemePreference"
                @select="setThemePreference"
                @close="backToProfileSettings"
              />
              <VersionPanel v-else-if="settingsSection === 'version'" />
              <ShippingAddressPanel v-else-if="settingsSection === 'shipping-address'" />
              <PhotoAlbumsPanel v-else-if="settingsSection === 'photo-albums'" />
              <CloudPlusPanel v-else-if="settingsSection === 'cloud-plus'" />
              <!-- 资产：与 assets tab 同一份面板，只是外壳换成设置右栏（横屏）/ 整页（竖屏） -->
              <AssetsHubPanel
                v-else-if="settingsSection === 'assets'"
                class="assets-inline"
                :initial-view="assetsInitialView"
                :points-card-presets="pointsCardPresets"
                :is-points-card-presets-loading="isPointsCardPresetsLoading"
                :points-card-preset-capacity="pointsCardPresetQuota.capacity"
                :is-points-card-preset-quota-loading="isPointsCardPresetQuotaLoading"
                :points-card-cats-unlocked="isPointsCardCatsUnlocked"
                :is-redeeming-points-card-cats="isRedeemingPointsCardCats"
                @upload-points-card="handlePointsCardClick"
                @set-points-card-skin="setPointsCardSkin"
                @select-points-card-preset="selectPointsCardPreset"
                @delete-points-card-preset="deletePointsCardPreset"
                @redeem-points-card-cats="redeemPointsCardCats"
                @load-points-card-data="loadPointsCardData"
                @sponsor="openSponsorPage"
                @view-change="handleAssetsViewChange"
              />
            </template>
          </ProfileSettingsPanel>
        </transition>
      </div>
    </div>

    <!-- 横屏左栏（电脑 + 平板横屏）：主导航与底栏共用同一份 navItems / 点击处理，
         便捷与工具区统一走 handleRailAction 分发到已有 handler。
         可见性由 side-rail.css 的媒体查询决定，竖屏 / 手机横屏下不渲染 -->
    <UserSpaceSideRail
      :nav-items="navItems"
      :current-tab="activeBottomNavId"
      :active-action="composerOpen ? 'compose' : ''"
      :has-unread-messages="hasUnreadMessages"
      :unread-count="unreadCount"
      :current-theme="currentTheme"
      :is-logged-in="isLoggedIn"
      @preload-tab="preloadUserSpaceTab"
      @nav-click="handleBottomNavClick"
      @action="handleRailAction"
    />

    <!-- 底栏：个人信息已经不占整页（改成设置页右栏内就地展开），
         原先「编辑资料时隐藏底栏」的条件随之失效 —— 留着会把底栏从竖屏设置页抽走。 -->
    <UserSpaceBottomNav
      :hidden="isBottomNavHidden"
      :ai-overlay-open="isAiOverlayOpen"
      :nav-items="navItems"
      :current-tab="activeBottomNavId"
      :nav-indicator-style="bottomNavIndicatorStyle"
      :has-unread-messages="hasUnreadMessages"
      :unread-count="unreadCount"
      @preload-tab="preloadUserSpaceTab"
      @nav-click="handleBottomNavClick"
      @expand-request="resetBottomNavAutoHide"
    />

    <!-- 主题已改为设置三级页（ThemePanel），这里不再挂弹层：
         弹层在横屏两栏里会把左目录一起压暗，与「所有子页都用左右栏」的口径冲突。 -->

    <CommonAlertModal
      v-model:visible="alertState.visible"
      :type="alertState.type"
      :title="alertState.title"
      :message="alertState.message"
    />

    <AvatarCropModal
      v-if="showCropModal"
      v-model:visible="showCropModal"
      :image-src="cropImageSrc"
      :loading="isProcessingCrop"
      :title="cropModalTitle"
      :hint="cropModalHint"
      :sub-hint="cropModalSubHint"
      :aspect-ratio="cropModalAspectRatio"
      :shape="cropModalShape"
      @confirm="handleCropConfirm"
    />

    <FollowListModal
      :show="followListModal.show"
      :title="followListModal.type === 'followers' ? '粉丝' : '关注'"
      :users="followListModal.users"
      :loading="followListModal.loading"
      :loading-more="followListModal.loadingMore"
      :has-more="followListModal.hasMore"
      :empty-text="followListModal.type === 'followers' ? '暂无粉丝' : '暂未关注任何人'"
      @close="followListModal.show = false"
      @load-more="handleFollowListLoadMore"
    />
  </div>
</template>

<script setup>
/* 横屏左栏的页面级规则（body.page-userspace 段）。与 Home / 博莱克 / Cloud+ / Shop /
   Profile 共用同一份真源，断点与栏宽档位只在那里改。
   ⚠️ 必须用 JS import，不能写 `<style src>`：同一份 CSS 只要同时存在「JS import」
   与「<style src>」两种引入形态，CSS 去重后 vite-plugin-pwa 的 buildEnd 会拿到
   undefined descriptor（`reading 'scoped'`）随机崩构建 —— 2026-11-17 CI run 44039482216 复现。
   ⚠️ 非 scoped 是必须的：规则按 body 级 page class 命中，scoped 的 data-v 会把它废掉。 */
import '@/views/user-center/UserSpace/styles/landscape-rail.css';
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
  shallowReactive,
  markRaw,
} from 'vue';
/* 未登录占位图标（方块 / 我的 / 设置三个 tab 的 login-prompt 都用它）。
   2026-09-24 修：此前模板写了 <User> 但从未导入 —— Vue 解析失败退化为原生元素，
   图标渲染不出来，控制台刷「Failed to resolve component: User」。 */
import { User } from 'lucide-vue-next';
import { createPanelAsync } from '@/utils/async-component.js';
import { logoutAndReload } from '@/utils/logout-and-reload.js';
import { useRouter, useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import CommonAlertModal from '@/components/CommonAlertModal.vue';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import { useBohIsland } from '@/composables/useBohIsland.js';
import { useConfirmDialog, isDialogBusy } from '@/composables/useConfirmDialog.js';
import {
  prepareAvatarUpload,
  uploadAvatarFile,
  removeAvatarByUrl,
} from '@/utils/api/avatar-storage.js';
import UserSpaceBottomNav from './components/UserSpaceBottomNav.vue';
import UserSpaceSideRail from './components/UserSpaceSideRail.vue';
// 方块（论坛）分区壳：与首页 `/` 下滑直达共用同一份（2026-09-23 单源）
import ForumSectionShell from './components/ForumSectionShell.vue';
// 发布会话闸门（左栏切落点前先收会话 + 「发布」选中态）：与首页 `/` 共用一份实现
import { useForumComposerSession } from './composables/useForumComposerSession.js';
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
// 弹窗型浮层（头像裁剪 / 头像框选择）：失败静默（silent），不在文档流留「正在加载…」
// 占位 —— 恢复链强刷是出口；与 App.vue 四个浮层同一纪律（2026-10-29 加载块报障）。
const AvatarCropModal = createPanelAsync(() => import('@/components/AvatarCropModal.vue'), {
  label: 'AvatarCropModal',
  silent: true,
});
// 官方分区舞台（英雄区 + 各周年弹窗）：只在切到「官方」时才请求，不进 UserSpace 主 chunk
const AsyncOfficialHeroStage = createPanelAsync(
  () => import('@/views/Home/components/OfficialHeroStage.vue'),
  { label: 'AsyncOfficialHeroStage' },
);
const ProfileSettingsPanel = createPanelAsync(
  () => import('./components/ProfileSettingsPanel.vue'),
  { label: 'ProfileSettingsPanel' },
);
const EditProfilePanel = createPanelAsync(() => import('./components/EditProfilePanel.vue'), {
  label: 'EditProfilePanel',
});
const AvatarFramePanel = createPanelAsync(() => import('./components/AvatarFramePanel.vue'), {
  label: 'AvatarFramePanel',
  silent: true,
});
const NotificationSettingsInline = createPanelAsync(
  () => import('@/components/NotificationSettings/index.vue'),
  { label: 'NotificationSettings', silent: true },
);
const SponsorPanel = createPanelAsync(() => import('./components/SponsorPanel.vue'), {
  label: 'SponsorPanel',
});
const DataPrivacyPanel = createPanelAsync(() => import('./components/DataPrivacyPanel.vue'), {
  label: 'DataPrivacyPanel',
});
const DataExportPanel = createPanelAsync(() => import('./components/DataExportPanel.vue'), {
  label: 'DataExportPanel',
});
// 2026-10-26：账户安全从独立路由页收进设置壳的右栏（不单独另开一页），
// 表单实现仍是同一个组件，独立路由已改为重定向到设置页。
const AccountSecurityPanel = createPanelAsync(
  () => import('./components/AccountSecurityPanel.vue'),
  { label: 'AccountSecurityPanel' },
);
const AssetsHubPanel = createPanelAsync(() => import('./components/AssetsHubPanel.vue'), {
  label: 'AssetsHubPanel',
});
/* 2026-11-10：剩下几个「跳独立路由 / 弹层」的设置入口一并收进右栏 ——
   主题（原 ThemeModal 弹层）、版本（原 /user-space/settings/version 整页）、
   收货地址（原跳 /shop?tab=address）、摄影集（原跳 /user-space/albums）。
   口径与资产/头像框一致：横屏出右栏、竖屏整页，返回条只有一个。 */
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
// 2026-10-26：ProfileImpressionsSection 不再由本层异步挂载 —— 印象降为空间页内容面板的
// 一个 tab，由 ProfileHomePanel 静态引入（同 chunk，少一次动态请求）。
import NotificationSuggestIsland from '@/components/UnifiedNavbar/NotificationSuggestIsland.vue';
import { showIsland, islandTaskView } from '@/composables/useIsland.js';
import { buildUnreadDigest, UNREAD_DIGEST_MIN } from '@/utils/notification-digest.js';
import {
  getUserNotifications,
  filterSelfActionNotifications,
} from '@/utils/api/notifications-api.js';
import { isForumLandscape } from '@/utils/forum-viewport.js';
import { openForumPost } from '@/composables/usePostDetailModal.js';
import { createMemoryTtlCache } from './composables/useMemoryTtlCache.js';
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
import { useImageCompressionLoader } from './composables/useImageCompressionLoader.js';
import {
  AsyncMessages,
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
import {
  normalizeAccountSecurityPanel,
  resolveAccountSecurityPanelTitle,
} from '@/config/account-security-panels.js';
import { supabase } from '@/utils/supabase-client.js';
import {
  getPostsByUsername,
  updateProfileAvatar,
  getFollowers,
  getFollowing,
} from '@/utils/api/profile-api.js';
import FollowListModal from '@/components/FollowListModal.vue';
// 关注的人邮件通知（2026-10-29）：开关真源是 profiles.follow_mail_enabled。
// 不走 authStore.updateUserProfile —— 那是字段白名单式的，为一个开关去改 store 不划算。
// 窗口与实时权益走 RPC（boh_get_follow_mail_prefs / boh_set_follow_mail_window）：
// 实时档（15min）是 Max+ 订阅权益，服务端强校验，前端不自己判。
import {
  getFollowMailPrefs,
  toggleFollowMail as saveFollowMailSetting,
  saveFollowMailWindow as saveFollowMailWindowApi,
  saveFollowMailDigest as saveFollowMailDigestApi,
} from '@/utils/api/mail-notify-api.js';
import { getMySubscriptions } from '@/utils/api/subscription-api.js';
import { getMyUserSpaceSummary } from '@/utils/api/user-space-api.js';
import { logger } from '@/utils/logger.js';
import { createKeyedAbortController } from '@/utils/request-core.js';
import { listMyCloudEntries, setMyCloudEntryVisibility } from '@/utils/api/boh-cloud-api.js';
import { deleteCloudEntryWithAssets } from '@/utils/cloud-entry-maintenance.js';
import { isPublicCloudEntry } from '@/utils/cloud-storage-accounting.js';
import {
  CLOUD_UPLOAD_MAX_IMAGE_SIZE_BYTES,
  deleteCloudinaryAssetsByPublicIds,
  extractCloudinaryPublicIdFromUrl,
  getCloudinaryDisplayUrl,
  markCloudinaryUploadsClaimed,
  uploadImageToCloudinary,
} from '@/utils/cloudinary-client.js';
import sponsorQrImage from '@/assets/images/qrcode.webp';
import { useAuthStore } from '@/stores/auth';
import { ensureNotificationStore, getNotificationStoreRef } from '@/stores/notification-loader';
import { themeManager } from '@/utils/theme-manager.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';
import {
  DEFAULT_CLOUD_IMAGE_LIMIT,
  resolveCloudBenefitFromSubscriptions,
} from '@/utils/subscription-benefits.js';
// 作品卡「⋯」→ 删除（2026-11-05）：与详情页共用同一个接口，权限判据（作者/管理员）在接口内
import { deletePost } from '@/utils/api/forum-api.js';

const { loadImageCompression } = useImageCompressionLoader();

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
// openAssetsHub 显式跳转的意图闩锁（null = 无意图）：URL 写入是异步的，落段 watch
// 若立刻回读 URL 会被「尚未落地」的旧值覆盖（服务行直达被冲回概览的成因）。
// 消费顺序：下次 contentSection 落 'assets' 时优先采信本值，随后置空。
let pendingAssetsView = null;
const TAB_LEAVE_CLEAR_DELAY_MS = 340;
let userSpaceWarmupTimeoutId = null;
// ✅ 性能优化：使用 markRaw 标记静态配置，避免不必要的响应式追踪
const USERSPACE_CACHE_TTL = markRaw({
  stats: 60 * 1000,
  cloudUsage: 60 * 1000,
  profilePosts: 60 * 1000,
  // 热力图跨一年 371 天，服务端要扫 posts + comments 两张表；变化频率远低于
  // 计数类数据，独立放宽到 5 分钟，避免每次进「内容」tab 都重算一次全窗口聚合。
  heatmap: 5 * 60 * 1000,
});
const userSpaceMemoryCache = createMemoryTtlCache();
const getUserSpaceCache = (key, ttlMs) => userSpaceMemoryCache.get(key, ttlMs);
const setUserSpaceCache = (key, value) => userSpaceMemoryCache.set(key, value);

// ✅ 性能优化：合并 loading/error 状态为单一对象，减少响应式开销
const dataState = reactive({
  stats: { loading: false, error: null },
  cloud: { loading: false, error: null },
  profile: { loading: false, error: null },
  heatmap: { loading: false, error: null },
});

// ✅ 性能优化：添加 AbortController 管理，支持请求取消
// 实现已收敛到 @/utils/request-core.js 的 createKeyedAbortController（单一真源）。
const abortControllers = new Map();
const cleanupAbortControllers = () => {
  abortControllers.forEach((controller) => controller.abort());
  abortControllers.clear();
};

// ✅ 性能优化：添加 lastFetchTime 记录，避免频繁重复请求
const lastFetchTime = reactive({
  stats: 0,
  cloudUsage: 0,
  profilePosts: 0,
  heatmap: 0,
});

// ✅ 性能优化：使用 shallowRef 优化非关键大数据
const profilePosts = shallowRef([]);

const hideOnlineStatus = computed(() => userInfo.value?.hideOnlineStatus ?? false);
const hideFollowData = computed(() => userInfo.value?.hideFollowData ?? false);
// 方块（论坛）分区壳实例：内嵌论坛的滚动刷新与发布/搜索意图都经它转发
const communityShellRef = ref(null);

/* 横屏左栏的「发布会话」闸门（与首页 `/` 共用同一份实现，见
   composables/useForumComposerSession.js）。会话状态真源在 ForumMain，
   经 ForumSectionShell 的 composer-state 事件透传上来 —— 本文件只转发，别自己推。 */
const { composerOpen, handleComposerState, dismissComposerSession } =
  useForumComposerSession(communityShellRef);
const tabPageRefs = new Map();
const tabScrollPositions = reactive(
  Object.fromEntries(USER_SPACE_VALID_TABS.map((tab) => [tab, 0])),
);
let clearLeavingTabTimer = null;
let userSpacePageEl = null;

let latestTabScrollRestoreToken = 0;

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
const pageRootRef = ref(null);
// 方块（论坛）分区：六席（官方/最新/关注/新闻/活动/成员）单源在
// @/config/forum-sections，默认落点仍是「最新」；分区壳本体见 ForumSectionShell.vue
const communitySection = ref(FORUM_DEFAULT_SECTION);
const messagesSection = ref('inbox');
const settingsSection = ref('home');
const assetsSection = ref('hub');
const MESSAGES_SECTIONS = ['inbox'];
const SETTINGS_SECTIONS = [
  'home',
  'edit-profile',
  'data-management',
  'data-export',
  'account-security',
  /* 2026-11-10：头像框从「弹层」改为设置三级页（横屏右栏 / 竖屏整页） */
  'avatar-frame',
  /* 2026-11-10：通知设置从独立路由页改为设置子页（用户报障「没有适配左右栏」）。
     独立路由 /user-space/pushplus-settings 仍保留给历史邮件直链（页脚「去关闭」）。 */
  'notification-settings',
  /* 2026-11-10：资产从「切到 assets tab」改为设置子页（用户报障「资产页面又变成单独的了」）。
     assets tab 仍保留（底栏 / 我页积分卡仍会进它），这里是设置里那条入口的新落点。 */
  'assets',
  /* 2026-11-10 第四批：主题 / 版本 / 收货地址 / 摄影集 / Cloud+ 也进右栏（原来分别是
     弹层、独立路由页、跳商城、跳独立页、跳图库 tab）。
     注意 Cloud+ 只有「设置里那一条」改成内嵌；底栏/左栏的「图库」席与「我」页用量卡
     仍是独立 tab（openCloudPlusArea），两者不要混。 */
  'theme',
  'version',
  'shipping-address',
  'photo-albums',
  'cloud-plus',
];
/** 账户与隐私的子面板（2026-10-26 起全部在设置页右栏内展开，不再跳独立路由页）。
 *  2026-11-26：**改由 URL `?panel=` 承载**（原先只存内存 ⇒ 在「通行密钥」页刷新，
 *  回来永远是默认的「更换邮箱」，用户报了这条）。
 *  ⚠️ 与资产页共用 `?panel=` 是刻意的：两者互斥（`panel` 只在对应 tab 下有效，
 *     切 tab 时由 applyAssetsViewToQuery / withSectionQuery 各自清理）。
 *     不要再起第三个参数名 —— 同一语义两个名字是这仓库反复踩的坑。 */
const settingsSecurityPanel = ref('email');
/** 二级组页 id（2026-11-26）：`?group=` 的真值镜像。空串 = 一级首页。 */
const settingsGroupId = ref('');
/** 右栏子页 id（空 = 分组列表）；标题与归属分类见下面两个 computed */
const settingsInlinePanel = computed(() =>
  [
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
  ].includes(settingsSection.value)
    ? settingsSection.value
    : '',
);
const SETTINGS_INLINE_TITLES = {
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
const settingsInlinePanelTitle = computed(() => {
  if (!settingsInlinePanel.value) return '';
  if (settingsInlinePanel.value === 'account-security') {
    return resolveAccountSecurityPanelTitle(settingsSecurityPanel.value);
  }
  return SETTINGS_INLINE_TITLES[settingsInlinePanel.value] || '';
});
/**
 * 空间页内容面板的当前 tab（作品 / 回复 / 印象）。
 * 受控 prop 传进 ProfileHomePanel —— 印象不再是独立分段/页，而是这一层的 tab，
 * 所以「跳转到印象」必须能跨组件驱动它（旧深链 ?view=impressions、其他入口都走这里）。
 */
const profileContentTab = ref('posts');
const SECTION_DEFAULTS = {
  community: 'latest',
  messages: 'inbox',
  settings: 'home',
};
let pendingSectionTab = null;
const tabTransitionDirection = ref('');
const leavingTab = ref(null);
const { currentTab, navIndicatorStyle, ensureTabMounted, mountedTabs } = useUserSpaceTabs(
  navItems,
  initialUserSpaceTab,
);

/* ── 「切 tab 不重播入场」（2026-10-31）──────────────────────────────────
   用户报障：「底部导航栏来回切的时候会有闪白，或看起来像刷新了一下」。
   实测（390×844，CDP screencast 逐帧）：从「我」切到「内容」后约 200ms 内
   near-white 像素占比 39% → 95%，之后才回落。白的是**内容，不是背景**：
   `.tab-page` 淡入 240ms（opacity 0→1）、帖子卡 forumPostCardEnter 420ms
   交错（同样从 0 起），叠在纯白页底上就是一段空屏。
   判据：**入场动画属于「挂载」，不属于「显示」**。
     · 目标 tab 已经挂载过（v-show 的三个主 tab 恒真）= 这次只是显示，
       跳过入场，切过去就是「已经在那儿」；
     · 资产 / 设置是 v-if 懒挂载，首次打开仍保留入场 —— 那一次确实是新内容进场；
     · 整个页面是会话内第二次进入（底栏「内容 / 我 / 图库」是三个独立路由，
       来回切等于整页重挂）时，挂载那一刻的入场也一并跳过。
       闩锁挂 window 而不是模块变量（与底栏入场闩锁同一套口径：dev 下同一组件
       可能被两条 import 路径解析成两个模块实例，模块变量各记各的等于没锁）。
   命中后页根**永久**挂 `.tab-no-replay`（直到本页实例卸载），CSS 见
   styles/shell-community.css 同名段落。
   ⚠️ 别做成「挂 640ms 后摘」：摘掉的那一刻动画会被重新创建、从 opacity 0 重播，
   实测 500ms 处卡片又掉回 0.86 —— 白帧没消掉，只是往后挪了。
   ⚠️ 也别改成 `.tab-no-replay * { animation: none }`：会把消息 tab 的加载态
   和胶囊指示器一起掐掉，切过去直接停在空白，比原问题更糟。 */
const tabNoReplay = ref(false);
const armTabNoReplay = () => {
  tabNoReplay.value = true;
};

if (typeof window !== 'undefined') {
  if (window.__bohUserSpaceTabReplayed === true) armTabNoReplay();
  window.__bohUserSpaceTabReplayed = true;
  /* 会话内**第一次**进 user-space 也要分两种（2026-10-31 用户报障「切到我的页面
     还是白屏」实测补的洞）：底栏切过来属于应用内导航（history.state.back 有值，
     因为「内容 / 我 / 图库」是独立路由，切换等于整页重挂），入场动画在白底上
     从 opacity 0 重播一遍，观感就是白屏 —— 跳过；只有冷加载（直接刷新 /
     首次打开落在 user-space，back 为 null）才保留入场，那一次才是真正意义的
     「页面进场」。必须放在 setup 同步执行：晚一个 tick 类名就和首帧错开。 */
  if (window.history?.state?.back) armTabNoReplay();
}

const getTabOrderIndex = (tabId) => {
  const index = navItems.findIndex((item) => item.id === tabId);
  if (index >= 0) return index;
  return validTabs.indexOf(tabId);
};

const updateTabTransitionDirection = (nextTab, previousTab = currentTab.value) => {
  const nextIndex = getTabOrderIndex(nextTab);
  const previousIndex = getTabOrderIndex(previousTab);
  if (nextIndex < 0 || previousIndex < 0 || nextIndex === previousIndex) return;
  tabTransitionDirection.value = nextIndex > previousIndex ? 'forward' : 'back';
};

const setTabPageRef = (tabId, el) => {
  if (!tabId) return;
  if (el) {
    tabPageRefs.set(tabId, el);
  } else {
    tabPageRefs.delete(tabId);
  }
};

const getTabPageEl = (tabId) => tabPageRefs.get(tabId) || null;

const saveTabScrollPosition = (tabId = currentTab.value) => {
  const safeTab = String(tabId || '');
  const tabEl = getTabPageEl(safeTab);
  if (!tabEl) return;
  tabScrollPositions[safeTab] = Math.max(0, Number(tabEl.scrollTop || 0));
};

const restoreTabScrollPosition = async (tabId = currentTab.value) => {
  const safeTab = String(tabId || '');
  const restoreToken = ++latestTabScrollRestoreToken;
  await nextTick();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (restoreToken !== latestTabScrollRestoreToken) return;
      const tabEl = getTabPageEl(safeTab);
      if (!tabEl) return;
      tabEl.scrollTop = Math.max(0, Number(tabScrollPositions[safeTab] || 0));
      if (safeTab === 'community' && isForumFeedSection(communitySection.value)) {
        communityShellRef.value?.refreshEmbeddedScroll?.();
      }
    });
  });
};

const isAdmin = computed(() => userInfo.value.role === 'admin');

const sponsorMethod = ref('wechat');
const sponsorQrVisible = ref(false);
const sponsorQrLoading = ref(false);
const sponsorQrLoadFailed = ref(false);
const sponsorCatBurstKey = ref(0);
const sponsorQrImageUrl = sponsorQrImage;
const sponsorMethods = [
  {
    id: 'wechat',
    label: 'VX',
    desc: '微信赞赏码扫码',
    icon: 'VX',
    disabled: false,
  },
  {
    id: 'alipay',
    label: '支付宝',
    desc: '暂不支持',
    icon: 'AL',
    disabled: true,
  },
];
const sponsorStatusText = computed(() => (sponsorMethod.value === 'wechat' ? '可用' : '暂不支持'));

const resolveSectionFromRoute = () => {
  // URL 还停在旧 tab 时（jumpWithSection 后 router.replace 尚未落地 / watch(currentTab) 先烧），
  // 按「无 view」重算分区会把刚设好的分区冲成默认值 —— 此时 URL 不代表当前 tab，直接不采信。
  const routeTab = LEGACY_TAB_MAP[route.query.tab] || String(route.query.tab || '');
  if (routeTab && validTabs.includes(routeTab) && routeTab !== currentTab.value) return;
  const requestedView = String(route.query.view || '').trim();
  if (currentTab.value === 'community') {
    if (isForumSection(requestedView)) communitySection.value = requestedView;
  } else if (currentTab.value === 'posts') {
    // 2026-10-26：空间页不再有分段，旧链接全部按「新落点」兜住 ——
    //   · ?tab=assets / ?view=assets  → 资产已是独立 tab，直接切过去
    //   · ?view=impressions            → 空间页内容面板的印象 tab
    if (requestedView === 'assets' || (!requestedView && rawRequestedTab === 'assets')) {
      switchTab('assets');
      return;
    }
    if (requestedView === 'impressions') profileContentTab.value = 'impressions';
  } else if (currentTab.value === 'assets') {
    // ?panel= → 资产内层面板（覆盖「同 tab URL 变化」：前进/后退、深链直达）
    syncAssetsViewFromRoute();
  } else if (currentTab.value === 'messages') {
    if (MESSAGES_SECTIONS.includes(requestedView)) messagesSection.value = requestedView;
  } else if (currentTab.value === 'settings') {
    if (SETTINGS_SECTIONS.includes(requestedView)) {
      settingsSection.value = requestedView;
    } else {
      settingsSection.value = 'home';
    }
    if (settingsSection.value === 'home') {
      void fetchCloudPlusUsage();
    }
    if (settingsSection.value === 'edit-profile') {
      prepareEditProfileForm();
    }
    /* 2026-11-26：`?view=account-security` 只是「打开账户与隐私子页」的深链，
       具体开哪一屏（email / password / passkey / sessions / delete）由 `?panel=` 给。
       这就是「在通行密钥页刷新却回到更换邮箱」的修复点：刷新后 panel 从 URL 读回来，
       不再回落到默认 'email'。 */
    syncSettingsLayersFromRoute();
  }
};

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
const SECTION_REFS = {
  community: communitySection,
  messages: messagesSection,
  settings: settingsSection,
};

/* ---------- 资产内层视图（?panel=，2026-10-15；2026-10-26 重做为四视图）----------
   资产页的内层 = AssetsHubPanel 的 home / decor / orders / points 四个视图。
   值域真源在 AssetsHubPanel 的 VIEW_IDS + LEGACY_VIEW_MAP（含旧值映射与非法回落），
   宿主只负责 URL 搬运：写入从 assetsInitialView（视图镜像）读，
   读取落回 assetsInitialView（经 initial-view 传组件）。
   `panel` 仅在 `?tab=assets` 下有效；其余 tab 一律清除（不产生悬挂参数）。 */

/** 内存视图 → query.panel（默认档 home 省略；非资产页一律清除） */
const applyAssetsViewToQuery = (nextQuery) => {
  const isAssets = nextQuery.tab === 'assets';
  const panel = isAssets ? String(assetsInitialView.value || '').trim() : '';
  if (panel && panel !== 'home') nextQuery.panel = panel;
  else delete nextQuery.panel;
  return nextQuery;
};

/** URL ?panel= → 内存视图镜像（仅在资产页生效；无值即归默认）。 */
const syncAssetsViewFromRoute = () => {
  if (currentTab.value !== 'assets') return;
  assetsInitialView.value = String(route.query.panel || '').trim();
};

/** 内层视图切换 → 写 URL（组件 view-change 的唯一响应点；非资产页 / 同值不写）。 */
const handleAssetsViewChange = (view) => {
  const next = String(view || '').trim();
  assetsInitialView.value = next === 'home' ? '' : next;
  if (currentTab.value !== 'assets') return;
  const nextQuery = applyAssetsViewToQuery({ ...route.query, tab: 'assets' });
  if (String(nextQuery.panel || '') === String(route.query.panel || '')) return;
  router.replace({ query: nextQuery });
};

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

/** 内存层级 → query（`group` / `panel`；非设置页一律清除，不留悬挂参数） */
const applySettingsLayersToQuery = (nextQuery) => {
  const isSettings = nextQuery.tab === 'settings';
  if (!isSettings) {
    delete nextQuery.group;
    delete nextQuery.panel;
    return nextQuery;
  }
  const group = String(settingsGroupId.value || '').trim();
  if (group) nextQuery.group = group;
  else delete nextQuery.group;

  /* panel 只在「账户与隐私」这一屏有意义；其余设置分区带着它就是脏参 */
  const panel =
    nextQuery.view === 'account-security'
      ? normalizeAccountSecurityPanel(settingsSecurityPanel.value) || 'email'
      : '';
  if (panel) nextQuery.panel = panel;
  else delete nextQuery.panel;
  return nextQuery;
};

/** URL → 内存层级（仅在设置页生效）。写在 resolveSectionFromRoute 之前/之后都可以，
    这里只做纯搬运：值域归一交给 config/account-security-panels.js。 */
const syncSettingsLayersFromRoute = () => {
  if (currentTab.value !== 'settings') {
    settingsGroupId.value = '';
    return;
  }
  settingsGroupId.value = String(route.query.group || '').trim();
  if (settingsSection.value === 'account-security') {
    settingsSecurityPanel.value =
      normalizeAccountSecurityPanel(route.query.panel) ||
      normalizeAccountSecurityPanel(settingsSecurityPanel.value) ||
      'email';
  }
};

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

/** 把某 tab 的当前分区按统一口径写进 query：等于默认值则删 view，否则写 view */
const withSectionQuery = (baseQuery, tabId) => {
  const nextQuery = { ...baseQuery };
  const section = SECTION_REFS[tabId]?.value || '';
  if (!section || section === SECTION_DEFAULTS[tabId]) delete nextQuery.view;
  else nextQuery.view = section;
  return nextQuery;
};

const setSectionRoute = (tabId, section) => {
  const nextQuery = { ...route.query, tab: tabId };
  if (!section || section === SECTION_DEFAULTS[tabId]) {
    delete nextQuery.view;
    delete nextQuery.setting;
  } else {
    nextQuery.view = section;
  }
  /* 2026-11-26：换一级分区 = 离开当前二级层，旧 group/panel 必须一起清
     （否则从「账户与安全 → 通行密钥」跳到「数据」后，URL 里还挂着 panel=passkey） */
  const leavingNested = String(nextQuery.view || '') !== String(route.query.view || '');
  if (leavingNested) delete nextQuery.group;
  router.replace({ query: applySettingsLayersToQuery(applyAssetsViewToQuery(nextQuery)) });
};

const jumpWithSection = (tabId, section) => {
  // posts 没有分区了（2026-10-26）：传进来的 section 直接忽略，只负责切 tab
  if (tabId === 'community') communitySection.value = section;
  else if (tabId === 'messages') messagesSection.value = section;
  else if (tabId === 'settings') settingsSection.value = section;
  pendingSectionTab = tabId;
  if (currentTab.value !== tabId) {
    switchTab(tabId);
  } else {
    setSectionRoute(tabId, section);
  }
};

const handleCommunitySwitchTab = (tabId) => {
  // shows 段已并入内容页签重构（空间/Cloud+），节目中心落点回「我的 · 空间」
  if (tabId === 'shows') {
    jumpWithSection('posts', 'home');
    return;
  }
  switchTab(tabId);
};

// ---- 分区段控的切换动效与取数都在 ForumSectionShell 内（2026-09-23 单源） ----
// 抖音式文字页签（SegmentTabs）：v-model 绑当前档，切换动效 = 指示条滑动 + 内容 fade-up

// keepAlive 二次进入：无 view 参数时方块（论坛）回到默认落点「最新」
onActivated(() => {
  if (!route.query.view && currentTab.value === 'community') {
    communitySection.value = FORUM_DEFAULT_SECTION;
  }
});

const userBirthday = computed(() => {
  if (userInfo.value.birthMonth && userInfo.value.birthDay) {
    return {
      month: userInfo.value.birthMonth,
      day: userInfo.value.birthDay,
    };
  }
  return null;
});

const avatarUrl = computed(() => userInfo.value.avatarUrl || '');
const profileBackgroundUrl = computed(() => userInfo.value.profileBackgroundUrl || '');
const profileBackgroundPublicId = computed(() => userInfo.value.profileBackgroundPublicId || '');

const joinDate = computed(() => userInfo.value.joinDate || '');
const isProfileBasicsComplete = computed(() => Boolean(joinDate.value && userBirthday.value));
const avatarInputRef = ref(null);
const profileBackgroundInputRef = ref(null);
const pointsCardInputRef = ref(null);
const showCropModal = ref(false);
const cropImageSrc = ref('');
const cropPurpose = ref('avatar');
const isProcessingCrop = ref(false);
const isUploadingProfileBackground = ref(false);
const isUploadingPointsCard = ref(false);
const isRedeemingPointsCardCats = ref(false);
const isPointsCardCatsUnlocked = ref(false);
const pointsCardPresets = ref([]);
const isPointsCardPresetsLoading = ref(false);
const pointsCardPresetQuota = ref({ capacity: 3, currentCount: 0, tierCode: 'free', canAdd: true });
const isPointsCardPresetQuotaLoading = ref(false);
const BACKGROUND_CROP_ASPECT_RATIO = 3;
const cropModalAspectRatio = computed(() =>
  cropPurpose.value === 'profile-background'
    ? BACKGROUND_CROP_ASPECT_RATIO
    : cropPurpose.value === 'points-card'
      ? null
      : 1,
);
const cropModalShape = computed(() =>
  ['profile-background', 'points-card'].includes(cropPurpose.value) ? 'rectangle' : 'circle',
);
const cropModalTitle = computed(() =>
  cropPurpose.value === 'profile-background'
    ? '裁切背景'
    : cropPurpose.value === 'points-card'
      ? '裁切积分卡面'
      : '裁切头像',
);
const cropModalHint = computed(() =>
  cropPurpose.value === 'profile-background'
    ? '拖动图片来选择个人卡片背景的显示范围'
    : cropPurpose.value === 'points-card'
      ? '拖动图片，并按需调整裁切框的宽高和显示范围'
      : '拖动以调整位置，缩放以改变大小',
);
const cropModalSubHint = computed(() =>
  cropPurpose.value === 'profile-background'
    ? '裁切后的横幅会作为个人卡片背景'
    : cropPurpose.value === 'points-card'
      ? '积分卡会自动适配你的自定义卡面'
      : '裁切后的效果将作为您的新头像',
);

const escapeCssUrl = (url = '') =>
  String(url || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
const profileCoverStyle = computed(() => {
  const displayUrl = getCloudinaryDisplayUrl(profileBackgroundUrl.value);
  if (!displayUrl) return {};

  return {
    backgroundImage: [
      'linear-gradient(180deg, rgba(15, 23, 42, 0.24), rgba(15, 23, 42, 0.02))',
      `url("${escapeCssUrl(displayUrl)}")`,
    ].join(', '),
  };
});

// ✅ 性能优化：使用 shallowReactive 优化统计数据，减少深层响应式追踪
const userStats = shallowReactive({
  posts: 0,
  points: 0,
  rank: 0,
  followers: 0,
  following: 0,
});
let latestUserStatsFetchToken = 0;
let userStatsRetryTimerId = null;
/**
 * fetchUserStats 的「最近一次尝试」时刻（**进入函数时同步写入**，不是成功后才写）。
 * 与 lastFetchTime.stats 的区别：后者用于缓存回填（成功才更新），
 * 前者用于拦住并发/近邻的重复调用 —— 见 fetchUserStats 顶部的同步闸注释。
 */
let lastStatsAttemptAt = 0;

const PROFILE_POSTS_PAGE_SIZE = 15;
const hasMoreProfilePosts = ref(true);
const profilePostsPage = ref(1);
const isLoadingMoreProfilePosts = ref(false);
let latestProfileContentFetchToken = 0;

const normalizeStatInt = (value, fallback = 0) => {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) return fallback;
  return Math.max(0, Math.trunc(normalized));
};

const resetUserStats = () => {
  userStats.posts = 0;
  userStats.points = 0;
  userStats.rank = 0;
};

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
const deleteProfilePost = async (postId) => {
  const safePostId = String(postId || '').trim();
  const userId = String(userInfo.value.id || '').trim();
  if (!safePostId || !userId) return;

  let confirmed = false;
  try {
    confirmed = await dialog.confirm({
      title: '删除帖子',
      message: '帖子和评论将一并删除，且无法恢复。确定继续吗？',
      tone: 'danger',
      confirmText: '删除',
    });
  } catch (err) {
    if (!isDialogBusy(err)) logger.warn('user-space', '删除确认弹窗打开失败', err);
    return;
  }
  if (!confirmed) return;

  try {
    const { success, error } = await deletePost(safePostId, userId, userInfo.value.role);
    if (!success) {
      showAlert('error', '删除失败', error || '请稍后重试');
      return;
    }
    profilePosts.value = (profilePosts.value || []).filter(
      (item) => String(item?.id) !== safePostId,
    );
    // 论坛流 / 详情页的本地快照都靠这个事件失效，否则返回列表还能看到已删的帖子
    window.dispatchEvent(
      new CustomEvent('boh:forum-post-deleted', { detail: { postId: safePostId } }),
    );
    void fetchProfileContent({ force: true });
  } catch (err) {
    logger.error('user-space', '删除帖子失败:', err);
    showAlert('error', '删除失败', err?.message || '请稍后重试');
  }
};

// ✅ 性能优化：使用 AbortController 和 lastFetchTime 优化请求管理
const fetchProfileContent = async ({ force = false, reset = false } = {}) => {
  if (!isLoggedIn.value || !userInfo.value.id) {
    profilePosts.value = [];
    return;
  }

  const safeUsername = String(userInfo.value.username || '').trim();
  const userId = String(userInfo.value.id || '').trim();
  const cacheKey = `profile-posts:${userId}:${safeUsername}`;

  // ✅ 检查 lastFetchTime，避免频繁重复请求
  const now = Date.now();
  if (!force && !reset && now - lastFetchTime.profilePosts < 5000) {
    const cachedPosts = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.profilePosts);
    if (cachedPosts) {
      profilePosts.value = cachedPosts;
      dataState.profile.loading = false;
      return;
    }
  }

  if (reset) {
    hasMoreProfilePosts.value = true;
    profilePostsPage.value = 1;
  }

  if (!force && !reset) {
    const cachedPosts = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.profilePosts);
    if (cachedPosts) {
      profilePosts.value = cachedPosts;
      dataState.profile.loading = false;
      return;
    }
  }

  const fetchToken = ++latestProfileContentFetchToken;
  const abortController = createKeyedAbortController(abortControllers, 'profile-posts');
  const shouldShowGlobalLoading = reset || profilePosts.value.length === 0;
  if (shouldShowGlobalLoading) {
    dataState.profile.loading = true;
  }

  try {
    const pageToLoad = reset ? 1 : profilePostsPage.value;
    const result = await getPostsByUsername(safeUsername, userId, {
      page: pageToLoad,
      pageSize: PROFILE_POSTS_PAGE_SIZE,
      includeUnapprovedForAuthor: true,
      signal: abortController.signal,
    });
    if (fetchToken !== latestProfileContentFetchToken || abortController.signal.aborted) return;
    if (result.error) {
      logger.warn('user-space', '读取我的发帖失败:', result.error);
      dataState.profile.error = result.error;
      if (reset) profilePosts.value = [];
      return;
    }
    const incoming = result.data || [];
    if (reset) {
      profilePosts.value = incoming;
    } else {
      const seen = new Set(profilePosts.value.map((p) => p.id));
      const newPosts = incoming.filter((p) => !seen.has(p.id));
      profilePosts.value = [...profilePosts.value, ...newPosts];
    }
    hasMoreProfilePosts.value = incoming.length === PROFILE_POSTS_PAGE_SIZE;
    profilePostsPage.value = pageToLoad + 1;
    setUserSpaceCache(cacheKey, profilePosts.value);
    lastFetchTime.profilePosts = now;
    dataState.profile.error = null;
  } catch (error) {
    if (error.name === 'AbortError') return;
    logger.warn('user-space', '读取我的内容失败:', error);
    dataState.profile.error = error;
    if (reset) {
      profilePosts.value = [];
    }
  } finally {
    if (fetchToken === latestProfileContentFetchToken) {
      dataState.profile.loading = false;
    }
  }
};

const loadMoreProfilePosts = async () => {
  if (isLoadingMoreProfilePosts.value || !hasMoreProfilePosts.value) return;
  isLoadingMoreProfilePosts.value = true;
  try {
    await fetchProfileContent({ force: true, reset: false });
  } finally {
    isLoadingMoreProfilePosts.value = false;
  }
};

// ✅ 性能优化：使用 AbortController 和 lastFetchTime 优化请求管理
const fetchUserStats = async ({ retryCount = 0, force = false } = {}) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!isLoggedIn.value || !userId) return;

  // ⚠️ 这一道是**同步闸**，必须放在所有 await 之前。
  // 两个来源会几乎同时进来：onMounted 的 runProfileCriticalFetches、以及
  // scheduleUserSpaceWarmup 的 900ms 定时器 / onActivated 回访直调的 fetchUserStats。
  // 它们在任何 await 之前就判断，所以用「成功后才写」的 lastFetchTime.stats 拦不住 ——
  // 实测 2026-11-16：posts 计数 / points / 关注数三对查询在**同一毫秒**各发两遍。
  // 语义：5s 内只放行第一次；force（换账号等）与 retryCount>0（失败重试）不受影响。
  const now = Date.now();
  if (!force && retryCount === 0 && now - lastStatsAttemptAt < 5000) return;
  lastStatsAttemptAt = now;

  if (await fetchAggregatedUserSpaceSummary({ force })) return;

  const safeUsername = String(userInfo.value.username || '').trim();
  const cacheKey = `stats:${userId}:${safeUsername}`;

  // ✅ 检查 lastFetchTime，避免频繁重复请求
  if (!force && retryCount === 0 && now - lastFetchTime.stats < 5000) {
    const cachedStats = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.stats);
    if (cachedStats) {
      userStats.posts = normalizeStatInt(cachedStats.posts, 0);
      userStats.points = normalizeStatInt(cachedStats.points, 0);
      userStats.rank = normalizeStatInt(cachedStats.rank, 0);
      dataState.stats.loading = false;
      return;
    }
  }

  if (!force && retryCount === 0) {
    const cachedStats = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.stats);
    if (cachedStats) {
      userStats.posts = normalizeStatInt(cachedStats.posts, 0);
      userStats.points = normalizeStatInt(cachedStats.points, 0);
      userStats.rank = normalizeStatInt(cachedStats.rank, 0);
      dataState.stats.loading = false;
      return;
    }
  }

  const fetchToken = ++latestUserStatsFetchToken;
  const abortController = createKeyedAbortController(abortControllers, 'user-stats');
  dataState.stats.loading = true;
  const fallbackPoints = normalizeStatInt(userInfo.value.points, userStats.points);
  userStats.points = fallbackPoints;

  try {
    const [postsResult, pointsResult, followersResult, followingResult] = await Promise.all([
      supabase
        .from('posts')
        .select('id', { count: 'exact', head: true })
        .or(`author_id.eq.${userId}${safeUsername ? `,author_username.eq.${safeUsername}` : ''}`),
      supabase.from('profiles').select('points').eq('id', userId).maybeSingle(),
      supabase
        .from('user_follows')
        .select('id', { count: 'exact', head: true })
        .eq('following_id', userId),
      supabase
        .from('user_follows')
        .select('id', { count: 'exact', head: true })
        .eq('follower_id', userId),
    ]);

    if (fetchToken !== latestUserStatsFetchToken || abortController.signal.aborted) return;

    let hasQueryError = Boolean(postsResult.error || pointsResult.error);

    if (!postsResult.error) {
      userStats.posts = normalizeStatInt(postsResult.count, 0);
    } else {
      logger.warn('user-space', '获取用户帖子数失败:', postsResult.error);
      dataState.stats.error = postsResult.error;
    }

    if (!pointsResult.error && pointsResult.data) {
      userStats.points = normalizeStatInt(pointsResult.data.points, fallbackPoints);
    } else if (pointsResult.error) {
      logger.warn('user-space', '获取用户积分失败:', pointsResult.error);
      dataState.stats.error = pointsResult.error;
    }

    // 获取排名（基于积分）
    const { count: higherRankCount, error: rankError } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .gt('points', userStats.points);

    if (fetchToken !== latestUserStatsFetchToken || abortController.signal.aborted) return;

    if (!rankError) {
      userStats.rank = normalizeStatInt(higherRankCount, 0) + 1;
    } else {
      hasQueryError = true;
      logger.warn('user-space', '获取用户排名失败:', rankError);
      dataState.stats.error = rankError;
    }

    if (!followersResult.error) {
      userStats.followers = normalizeStatInt(followersResult.count, 0);
    }
    if (!followingResult.error) {
      userStats.following = normalizeStatInt(followingResult.count, 0);
    }

    setUserSpaceCache(cacheKey, {
      posts: userStats.posts,
      points: userStats.points,
      rank: userStats.rank,
      followers: userStats.followers,
      following: userStats.following,
    });
    lastFetchTime.stats = now;
    dataState.stats.error = null;

    if (hasQueryError && retryCount < 1) {
      userStatsRetryTimerId = setTimeout(() => {
        userStatsRetryTimerId = null;
        if (!isLoggedIn.value || !String(userInfo.value.id || '').trim()) return;
        void fetchUserStats({ retryCount: retryCount + 1 });
      }, 900);
    }
  } catch (error) {
    if (error.name === 'AbortError') return;
    logger.warn('user-space', '获取用户统计数据失败:', error);
    dataState.stats.error = error;
  } finally {
    if (fetchToken === latestUserStatsFetchToken) {
      dataState.stats.loading = false;
    }
  }
};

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
const HEATMAP_WINDOW_DAYS = 371; // 53 周 + 当天，与 GitHub 口径一致
const activityHeatmap = shallowRef(null);
let latestHeatmapFetchToken = 0;

const fetchActivityHeatmap = async ({ force = false } = {}) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!isLoggedIn.value || !userId) return;

  const cacheKey = `heatmap:${userId}:${HEATMAP_WINDOW_DAYS}`;
  if (!force) {
    const cached = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.heatmap);
    if (cached) {
      activityHeatmap.value = cached;
      dataState.heatmap.loading = false;
      return;
    }
    if (Date.now() - lastFetchTime.heatmap < 5000) return;
  }

  const fetchToken = ++latestHeatmapFetchToken;
  const now = Date.now();
  dataState.heatmap.loading = true;

  try {
    const { data, error } = await supabase.rpc('get_user_activity_heatmap', {
      p_user_id: userId,
      p_days: HEATMAP_WINDOW_DAYS,
    });
    if (fetchToken !== latestHeatmapFetchToken) return;
    if (error) throw error;

    const payload = data && typeof data === 'object' ? data : null;
    activityHeatmap.value = payload;
    if (payload) setUserSpaceCache(cacheKey, payload);
    lastFetchTime.heatmap = now;
    dataState.heatmap.error = null;
  } catch (error) {
    logger.warn('user-space', '活跃热力图加载失败:', error);
    if (fetchToken === latestHeatmapFetchToken) {
      dataState.heatmap.error = error;
      // RPC 缺失（迁移未上线）时保持 null，ActivityHeatmap 会退化为空态，不会白屏
      activityHeatmap.value = null;
    }
  } finally {
    if (fetchToken === latestHeatmapFetchToken) {
      dataState.heatmap.loading = false;
    }
  }
};

const isSubmittingProfileEdit = ref(false);
const editProfileForm = reactive({
  username: '',
  bio: '',
  joinDate: '',
  joinYear: '',
  joinMonth: '',
  joinDay: '',
  birthMonth: '',
  birthDay: '',
});
const AVATAR_MAX_FILE_SIZE_BYTES = 12 * 1024 * 1024;
const SUPPORTED_AVATAR_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const PROFILE_BACKGROUND_MAX_FILE_SIZE_BYTES = CLOUD_UPLOAD_MAX_IMAGE_SIZE_BYTES;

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
/* 主题行尾的显示文案。
   ⚠️ 2026-11-24 C 层：用词必须与 `THEME_CHOICES`（ProfileSettingsPanel）**逐字一致** ——
      同一行里「行尾值」和「展开后的选项」是同一个概念，出现「浅色模式 / 浅色」
      「八周年 MC 限定 / 八周年」两种叫法会让人以为它们不是一回事（实测截图确认）。
      改这里的任意一个词，必须同步 `THEME_CHOICES` 的 label。
   ⚠️ 「跟随系统」额外带解析结果（跟随系统：深色）：这是**有用的补充**，
      不是重复 —— 用户选了跟随系统后，需要知道此刻实际是什么色。 */
const themeDisplayText = computed(() => {
  if (currentThemePreference.value === 'anniversary-mc') {
    return '八周年';
  }
  if (currentThemePreference.value === 'home-cat') {
    return '方块小窝';
  }
  if (currentThemePreference.value === 'system') {
    return currentTheme.value === 'dark' ? '跟随系统 · 深色' : '跟随系统 · 浅色';
  }
  return currentTheme.value === 'dark' ? '深色' : '浅色';
});
const dataPrivacyStatusText = computed(() =>
  isProfileBasicsComplete.value ? '资料已完善' : '待补充资料',
);
// ✅ 性能优化：使用 shallowReactive 优化 Cloud+ 使用情况数据
const cloudPlusUsage = shallowReactive({
  loaded: false,
  used: 0,
  limit: DEFAULT_CLOUD_IMAGE_LIMIT,
});
// 自己的全部 Cloud+ 条目（含公开笔记）：公开笔记进作品格展示，图片仍占 Cloud+ 配额。
// fetchCloudPlusUsage 的回退路径与 fetchCloudEntriesForWorks 都喂这份数据。
const myCloudEntries = shallowRef([]);
const publicCloudNotes = computed(() =>
  myCloudEntries.value.filter((entry) => isPublicCloudEntry(entry)),
);
const cloudPlusUsageText = computed(() => {
  if (dataState.cloud.loading) return '读取中';
  if (!cloudPlusUsage.loaded) return '未检查';
  return `已使用 ${cloudPlusUsage.used}/${cloudPlusUsage.limit}`;
});
// 2026-10-26：cloudPlusUsageMeterStyle 随主页「服务」段一起删掉了 ——
// 用量条现在只在 Cloud+ 页与设置页出现，主页不再有它的消费点。
let userSpaceSummaryInflight = null;
let summaryRpcUnavailable = false;

const applyUserSpaceSummary = (summary = {}) => {
  userStats.posts = normalizeStatInt(summary.posts, userStats.posts);
  userStats.points = normalizeStatInt(summary.points, userStats.points);
  userStats.rank = normalizeStatInt(summary.rank, userStats.rank);
  userStats.followers = normalizeStatInt(summary.followers, userStats.followers);
  userStats.following = normalizeStatInt(summary.following, userStats.following);
  cloudPlusUsage.used = normalizeStatInt(summary.cloud_image_used, cloudPlusUsage.used);
  cloudPlusUsage.limit = Math.max(
    DEFAULT_CLOUD_IMAGE_LIMIT,
    normalizeStatInt(summary.cloud_image_limit, cloudPlusUsage.limit),
  );
  cloudPlusUsage.loaded = true;
  dataState.stats.loading = false;
  dataState.cloud.loading = false;
  dataState.stats.error = null;
  dataState.cloud.error = null;
};

const fetchAggregatedUserSpaceSummary = async ({ force = false } = {}) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!isLoggedIn.value || !userId || summaryRpcUnavailable) return false;
  const cacheKey = `summary:${userId}`;
  if (!force) {
    const cached = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.stats);
    if (cached) {
      applyUserSpaceSummary(cached);
      return true;
    }
  }

  if (!userSpaceSummaryInflight) {
    dataState.stats.loading = true;
    dataState.cloud.loading = true;
    userSpaceSummaryInflight = getMyUserSpaceSummary()
      .then((result) => {
        if (result.unsupported) summaryRpcUnavailable = true;
        if (!result.ok || !result.data) return false;
        setUserSpaceCache(cacheKey, result.data);
        applyUserSpaceSummary(result.data);
        const now = Date.now();
        lastFetchTime.stats = now;
        lastFetchTime.cloudUsage = now;
        return true;
      })
      .catch((error) => {
        logger.warn('user-space', '聚合摘要加载失败，回退旧查询:', error);
        return false;
      })
      .finally(() => {
        userSpaceSummaryInflight = null;
      });
  }

  const loaded = await userSpaceSummaryInflight;
  if (!loaded) {
    dataState.stats.loading = false;
    dataState.cloud.loading = false;
  }
  return loaded;
};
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
const fetchCloudPlusUsage = async ({ force = false } = {}) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!userId) return;

  if (await fetchAggregatedUserSpaceSummary({ force })) return;
  if (dataState.cloud.loading) return;

  const cacheKey = `cloud-usage:${userId}`;
  const now = Date.now();

  // ✅ 检查 lastFetchTime，避免频繁重复请求
  if (!force && now - lastFetchTime.cloudUsage < 5000) {
    const cachedUsage = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.cloudUsage);
    if (cachedUsage) {
      cloudPlusUsage.loaded = true;
      cloudPlusUsage.used = Number(cachedUsage.used || 0);
      cloudPlusUsage.limit = Number(cachedUsage.limit || DEFAULT_CLOUD_IMAGE_LIMIT);
      return;
    }
  }

  if (!force) {
    const cachedUsage = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.cloudUsage);
    if (cachedUsage) {
      cloudPlusUsage.loaded = true;
      cloudPlusUsage.used = Number(cachedUsage.used || 0);
      cloudPlusUsage.limit = Number(cachedUsage.limit || DEFAULT_CLOUD_IMAGE_LIMIT);
      return;
    }
  }

  const abortController = createKeyedAbortController(abortControllers, 'cloud-usage');
  dataState.cloud.loading = true;
  try {
    const [subscriptionsResult, cloudEntriesResult] = await Promise.all([
      getMySubscriptions(userId, { includeExpired: true, signal: abortController.signal }),
      listMyCloudEntries({ userId, limit: 500, signal: abortController.signal }),
    ]);

    if (abortController.signal.aborted) return;

    const subscriptions =
      subscriptionsResult.ok && Array.isArray(subscriptionsResult.data)
        ? subscriptionsResult.data
        : [];
    const benefit = resolveCloudBenefitFromSubscriptions(subscriptions);
    cloudPlusUsage.limit = Number(benefit.cloudImageLimit || DEFAULT_CLOUD_IMAGE_LIMIT);

    if (cloudEntriesResult.ok && Array.isArray(cloudEntriesResult.data)) {
      myCloudEntries.value = cloudEntriesResult.data;
      cloudPlusUsage.used = cloudEntriesResult.data.reduce(
        (sum, entry) =>
          sum +
          (Array.isArray(entry?.contentBlocks)
            ? entry.contentBlocks.filter((block) => block?.type === 'image').length
            : 0),
        0,
      );
    } else {
      cloudPlusUsage.used = 0;
    }

    cloudPlusUsage.loaded = true;
    setUserSpaceCache(cacheKey, {
      used: cloudPlusUsage.used,
      limit: cloudPlusUsage.limit,
    });
    lastFetchTime.cloudUsage = now;
    dataState.cloud.error = null;
  } catch (error) {
    if (error.name === 'AbortError') return;
    logger.warn('user-space', '获取 Cloud+ 使用情况失败:', error);
    cloudPlusUsage.loaded = true;
    cloudPlusUsage.used = 0;
    cloudPlusUsage.limit = DEFAULT_CLOUD_IMAGE_LIMIT;
    dataState.cloud.error = error;
  } finally {
    dataState.cloud.loading = false;
  }
};

/**
 * 拉自己的 Cloud+ 条目喂「作品格」的公开笔记。
 * 聚合摘要 RPC 只给 used/limit 数值、不给条目，作品格必须另拉一次列表；
 * 两条路径都写 myCloudEntries，公开笔记与用量口径同源。
 */
const fetchCloudEntriesForWorks = async ({ force = false } = {}) => {
  const userId = String(userInfo.value.id || '').trim();
  if (!isLoggedIn.value || !userId) {
    myCloudEntries.value = [];
    return;
  }
  if (!force && myCloudEntries.value.length > 0) return;

  const result = await listMyCloudEntries({ userId, limit: 500 });
  if (result.ok && Array.isArray(result.data)) {
    myCloudEntries.value = result.data;
    cloudPlusUsage.used = result.data.reduce(
      (sum, entry) =>
        sum +
        (Array.isArray(entry?.contentBlocks)
          ? entry.contentBlocks.filter((block) => block?.type === 'image').length
          : 0),
      0,
    );
    cloudPlusUsage.loaded = true;
  } else if (result.error) {
    logger.warn('user-space', '读取 Cloud+ 条目（作品格）失败:', result.error);
  }
};

/** 作品格管理动作后刷新：条目列表 + 用量缓存一起重取（用量缓存按 key 覆写）。 */
const refreshCloudEntriesForWorks = async () => {
  const userId = String(userInfo.value.id || '').trim();
  await fetchCloudEntriesForWorks({ force: true });
  if (userId) {
    setUserSpaceCache(`cloud-usage:${userId}`, {
      used: cloudPlusUsage.used,
      limit: cloudPlusUsage.limit,
    });
    lastFetchTime.cloudUsage = Date.now();
  }
};

// 主题变化监听函数
const handleThemeChange = (theme, preference = themeManager.getPreference?.() || theme) => {
  currentTheme.value = theme;
  currentThemePreference.value = preference;
  // 同步更新页面的 data-theme 属性
  if (userSpacePageEl) {
    userSpacePageEl.setAttribute('data-theme', theme);
  }
};

/* 2026-11-10：主题从弹层改为设置三级页（ThemeModal 在「我」页已退场）。
   保留同名别名给历史调用点（深链 ?setting=theme、左栏「更多 → 主题」），
   语义从「开弹窗」变成「切到设置的主题档」。 */
const openThemeModal = () => {
  openThemePanel();
};

const activateForumTab = async () => {
  await nextTick();
  communityShellRef.value?.refreshEmbeddedScroll?.();
};

const setThemePreference = (preference) => {
  if (preference === 'system') {
    themeManager.resetToSystem();
  } else {
    themeManager.setTheme(preference);
  }
  currentTheme.value = themeManager.getTheme();
  currentThemePreference.value = themeManager.getPreference?.() || preference;
  // 更新当前页面的 data-theme 属性
  if (userSpacePageEl) {
    userSpacePageEl.setAttribute('data-theme', currentTheme.value);
  }
};

const openProfileSettings = () => {
  void fetchCloudPlusUsage();
  jumpWithSection('settings', 'home');
};

const openSponsorPage = () => {
  sponsorMethod.value = 'wechat';
  sponsorQrVisible.value = false;
  sponsorQrLoadFailed.value = false;
  sponsorQrLoading.value = false;
  sponsorCatBurstKey.value += 1;
  // 赞助是「资产」页的外层档位（hub ↔ sponsor，纯内存态不入 URL）：先落到资产页再切外层。
  // 进入时不动 ?panel=（保留 hub 的记忆），SponsorPanel 返回时据此恢复离开前的内层面板。
  assetsSection.value = 'sponsor';
  switchTab('assets');
};

/** 摄影集（2026-11-10 起不再整页跳转）：设置里点它开在右栏三级页，
    独立路由 /user-space/albums 仍保留（图库底栏 / 分享链 / 历史直链会用）。 */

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
  pendingAssetsView = panel;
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
const openPhotoAlbumsPanel = () => {
  jumpWithSection('settings', 'photo-albums');
};
/* Cloud+ 也进右栏（2026-11-10）：它自己那四个视图档位在内嵌时改走组件内存态，
   所以这里只切设置分区，不再 push /user-space/note（独立 tab 仍从底栏/左栏进）。 */
const openCloudPlusPanel = () => {
  jumpWithSection('settings', 'cloud-plus');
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

const handleDataPrivacyNavigate = (route) => {
  if (route === 'shared-memories') {
    router.push('/user-space/shared-memories?from=userspace-data');
  } else if (route === 'admin') {
    router.push('/admin/data-management');
  }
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

const selectSponsorMethod = (methodId) => {
  sponsorMethod.value = methodId;
  if (methodId === 'alipay') {
    showAlert('info', '暂不支持', '支付宝赞助暂未开放，当前仅支持微信方式。');
  }
};

const startSponsorFlow = () => {
  if (sponsorMethod.value !== 'wechat') {
    showAlert('info', '暂不支持', '请选择微信方式查看赞赏码。');
    return;
  }
  showSponsorQr();
};

let sponsorQrTimer = null;

const showSponsorQr = () => {
  if (sponsorMethod.value !== 'wechat') return;
  sponsorCatBurstKey.value += 1;
  if (sponsorQrVisible.value && !sponsorQrLoadFailed.value) {
    sponsorQrLoading.value = false;
    return;
  }
  sponsorQrVisible.value = true;
  sponsorQrLoadFailed.value = false;
  sponsorQrLoading.value = true;
  clearTimeout(sponsorQrTimer);
  sponsorQrTimer = setTimeout(() => {
    if (sponsorQrLoading.value) {
      sponsorQrLoading.value = false;
      sponsorQrLoadFailed.value = true;
    }
  }, 8000);
};

const handleSponsorQrLoad = () => {
  sponsorQrLoading.value = false;
  sponsorQrLoadFailed.value = false;
};

const handleSponsorQrError = () => {
  sponsorQrLoading.value = false;
  sponsorQrLoadFailed.value = true;
};

const alertState = reactive({
  visible: false,
  type: 'success',
  title: '',
  message: '',
});

const months = Array.from({ length: 12 }, (_, i) => i + 1);
const currentYear = new Date().getFullYear();
const joinDateYears = Array.from(
  { length: Math.max(1, currentYear - 2014 + 1) },
  (_, i) => currentYear - i,
);

const daysForEditProfile = computed(() => {
  const month = Number(editProfileForm.birthMonth || 0);
  if (!month) return Array.from({ length: 31 }, (_, i) => i + 1);
  const days = new Date(2024, month, 0).getDate();
  return Array.from({ length: days }, (_, i) => i + 1);
});

const daysForEditJoinDate = computed(() => {
  const year = Number(editProfileForm.joinYear || currentYear);
  const month = Number(editProfileForm.joinMonth || 0);
  if (!month) return Array.from({ length: 31 }, (_, i) => i + 1);
  const days = new Date(year, month, 0).getDate();
  return Array.from({ length: days }, (_, i) => i + 1);
});

const composeDateValue = (year, month, day) => {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const hasAnyDatePart = (...parts) => parts.some((part) => String(part || '').trim());
const hasCompleteDateParts = (...parts) => parts.every((part) => String(part || '').trim());

const splitDateValue = (dateValue) => {
  const match = String(dateValue || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) {
    return { year: '', month: '', day: '' };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
};

const normalizeEditProfileBirthdayDay = () => {
  if (!editProfileForm.birthDay) return;
  const maxDay = daysForEditProfile.value.length;
  const safeDay = Number(editProfileForm.birthDay);
  if (!Number.isFinite(safeDay) || safeDay < 1) {
    editProfileForm.birthDay = '';
    return;
  }
  if (safeDay > maxDay) {
    editProfileForm.birthDay = maxDay;
  }
};

const normalizeEditJoinDay = () => {
  if (!editProfileForm.joinDay) return;
  const maxDay = daysForEditJoinDate.value.length;
  const safeDay = Number(editProfileForm.joinDay);
  if (!Number.isFinite(safeDay) || safeDay < 1) {
    editProfileForm.joinDay = '';
    return;
  }
  if (safeDay > maxDay) {
    editProfileForm.joinDay = maxDay;
  }
};

const showAlert = (type, title, message) => {
  alertState.type = type;
  alertState.title = title;
  alertState.message = message;
  alertState.visible = true;
};

const formatBirthday = (b) => {
  if (!b) return '';
  const m = String(b.month).padStart(2, '0');
  const d = String(b.day).padStart(2, '0');
  return `${m}/${d}`;
};

const prepareEditProfileForm = () => {
  const parsedJoinDate = splitDateValue(joinDate.value || '');
  editProfileForm.username = String(userInfo.value.username || '');
  editProfileForm.bio = String(userInfo.value.bio || '');
  editProfileForm.joinDate = joinDate.value || '';
  editProfileForm.joinYear = parsedJoinDate.year;
  editProfileForm.joinMonth = parsedJoinDate.month;
  editProfileForm.joinDay = parsedJoinDate.day;
  editProfileForm.birthMonth = userBirthday.value?.month || '';
  editProfileForm.birthDay = userBirthday.value?.day || '';
};

const openEditProfileModal = () => {
  prepareEditProfileForm();
  jumpWithSection('settings', 'edit-profile');
};

const closeEditProfileModal = () => {
  settingsSection.value = 'home';
  setSectionRoute('settings', 'home');
};

const submitEditProfile = async () => {
  normalizeEditJoinDay();
  normalizeEditProfileBirthdayDay();

  // 验证昵称
  const newUsername = String(editProfileForm.username || '').trim();
  if (!newUsername) {
    showAlert('warning', '提示', '昵称不能为空');
    return;
  }
  if (newUsername.length > 20) {
    showAlert('warning', '提示', '昵称最多 20 个字符');
    return;
  }
  // 禁止昵称中包含特殊字符
  const usernamePattern = /^[\u4e00-\u9fa5a-zA-Z0-9_-]+$/;
  if (!usernamePattern.test(newUsername)) {
    showAlert('warning', '提示', '昵称只能包含中文、英文、数字、下划线和减号');
    return;
  }

  const hasAnyJoinDatePart = hasAnyDatePart(
    editProfileForm.joinYear,
    editProfileForm.joinMonth,
    editProfileForm.joinDay,
  );
  const hasCompleteJoinDate = hasCompleteDateParts(
    editProfileForm.joinYear,
    editProfileForm.joinMonth,
    editProfileForm.joinDay,
  );
  if (hasAnyJoinDatePart && !hasCompleteJoinDate) {
    showAlert('warning', '提示', '请完整选择入群时间');
    return;
  }
  const nextJoinDate = hasCompleteJoinDate
    ? composeDateValue(editProfileForm.joinYear, editProfileForm.joinMonth, editProfileForm.joinDay)
    : null;
  if (nextJoinDate && nextJoinDate > getTodayDate()) {
    showAlert('warning', '提示', '入群时间不能晚于今天');
    return;
  }
  const hasAnyBirthdayPart = hasAnyDatePart(editProfileForm.birthMonth, editProfileForm.birthDay);
  const hasCompleteBirthday = hasCompleteDateParts(
    editProfileForm.birthMonth,
    editProfileForm.birthDay,
  );
  if (hasAnyBirthdayPart && !hasCompleteBirthday) {
    showAlert('warning', '提示', '请完整选择生日月份和日期');
    return;
  }

  isSubmittingProfileEdit.value = true;
  try {
    const updates = {
      username: newUsername,
      bio: String(editProfileForm.bio || '')
        .trim()
        .slice(0, 160),
      join_date: nextJoinDate,
      birth_month: hasCompleteBirthday ? String(editProfileForm.birthMonth) : null,
      birth_day: hasCompleteBirthday ? String(editProfileForm.birthDay) : null,
    };
    const result = await authStore.updateUserProfile(updates);
    if (!result.success) {
      throw new Error(result.message || '更新失败');
    }
    showTopNavStatus({
      title: '个人资料已保存',
      message: '你的资料更新已同步',
      icon: 'success',
      type: 'success',
      actionLabel: '查看',
      actionTab: 'posts',
      durationMs: 4200,
    });
    closeEditProfileModal();
  } catch (error) {
    logger.error('user-space', '编辑资料失败:', error);
    showAlert('error', '保存失败', `错误: ${error.message || '未知错误'}`);
  } finally {
    isSubmittingProfileEdit.value = false;
  }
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

const getTodayDate = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Community data now managed by CommunityTab.vue

// Follow List Modal (社区列表)
const followListModal = reactive({
  show: false,
  type: 'followers',
  targetUser: null,
  users: [],
  loading: false,
  loadingMore: false,
  hasMore: false,
  page: 1,
});

const openUserFollowModal = async (user, type) => {
  if (!user?.id) return;
  followListModal.show = true;
  followListModal.type = type;
  followListModal.targetUser = user;
  followListModal.users = [];
  followListModal.page = 1;
  followListModal.hasMore = false;
  await loadCommunityFollowListPage({ reset: true });
};

const loadCommunityFollowListPage = async ({ reset = false } = {}) => {
  const targetId = followListModal.targetUser?.id;
  if (!targetId) return;
  if (reset) followListModal.loading = true;
  else followListModal.loadingMore = true;
  try {
    const pageToLoad = reset ? 1 : followListModal.page;
    const loadFn = followListModal.type === 'followers' ? getFollowers : getFollowing;
    const res = await loadFn(targetId, { page: pageToLoad, pageSize: 20 });
    const incoming = res.error ? [] : res.data || [];
    followListModal.users = reset ? incoming : [...followListModal.users, ...incoming];
    followListModal.hasMore = incoming.length === 20;
    followListModal.page = pageToLoad + 1;
  } catch {
    if (reset) followListModal.users = [];
  } finally {
    followListModal.loading = false;
    followListModal.loadingMore = false;
  }
};

const handleFollowListLoadMore = () => {
  loadCommunityFollowListPage();
};

const preloadUserSpaceTab = (tabId) => {
  const safeTab = String(tabId || '');
  if (!validTabs.includes(safeTab)) return;
  if (safeTab === 'community') {
    scheduleIdleTask('tab:community', () => void preloadForumComponent());
  } else if (safeTab === 'posts' && isLoggedIn.value) {
    scheduleIdleTask(
      'tab:posts',
      () => {
        void preloadProfileStyles();
        scheduleUserSpaceWarmup();
      },
      { timeout: 2400, fallbackDelay: 420 },
    );
  } else if (safeTab === 'messages' && isLoggedIn.value) {
    // ✅ 性能优化 P0-1：hover/idle 预载只拉消息中心。
    // 2026-09-30（plans/022）：BOH AI 已移出消息 tab（底栏 AI 席直通全屏 /ai-chat），
    // 其全依赖图（dev 实测 69 模块、~12MB 堆）由 /ai-chat 路由自己按需加载，
    // 不再需要消息 tab 内的按需预载闩锁。
    scheduleIdleTask('tab:messages', () => void preloadMessagesComponent());
  } else if (safeTab === 'assets' && isLoggedIn.value) {
    scheduleIdleTask('tab:assets', () => void preloadProfileStyles(), {
      timeout: 2400,
      fallbackDelay: 420,
    });
  } else if (safeTab === 'settings' && isLoggedIn.value) {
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

const syncUserSpaceTabRoute = (tabId) => {
  // 分区必须随 tab 一起落到 URL：jumpWithSection('settings','edit-profile') 这类
  // 「切 tab + 带分区」的跳转，若 URL 只写 tab，随后 watch(currentTab) 的
  // resolveSectionFromRoute() 会按「无 view」把分区回落成默认值（编辑资料跳转踩过）。
  const nextQuery = withSectionQuery({ ...route.query, tab: tabId }, tabId);
  if (tabId !== 'messages') {
    delete nextQuery.section;
    delete nextQuery.to;
  } else {
    delete nextQuery.to;
    nextQuery.section = 'notifications';
  }
  // 资产段内层面板：仅在「posts + view=assets」保留，其余一并清除
  applyAssetsViewToQuery(nextQuery);

  /* 设置层级（2026-11-26）：`group` / `panel` 只在 tab=settings 下保留；
     本函数是「切 tab 后重写 URL」的收口，所以清理必须挂在这里 ——
     否则从「设置/通行密钥」切到「内容」，URL 会留着 `?group=&panel=passkey`。 */
  applySettingsLayersToQuery(nextQuery);

  const currentRouteTab = String(route.query.tab || '');
  const currentSection = String(route.query.section || '');
  const nextSection = String(nextQuery.section || '');
  const currentView = String(route.query.view || '');
  const nextView = String(nextQuery.view || '');
  const currentPanel = String(route.query.panel || '');
  const nextPanel = String(nextQuery.panel || '');
  const currentGroup = String(route.query.group || '');
  const nextGroup = String(nextQuery.group || '');
  if (
    currentRouteTab === tabId &&
    currentSection === nextSection &&
    currentView === nextView &&
    currentPanel === nextPanel &&
    currentGroup === nextGroup
  )
    return;

  router.replace({ path: '/user-space', query: nextQuery });
};

const handleBottomNavClick = (tabId) => {
  closeGlobalAi();
  // 「AI」席是跨模块全屏落点（/ai-chat），不是 UserSpace 的 tab ——
  // 走 switchTab 会被 resolveAccessibleTab 拦成 no-op，必须直接跳路由。
  const item = navItems.find((entry) => entry.id === tabId);
  if (item?.fullPage) {
    void dismissComposerSession().then(() => router.push(item.route));
    return;
  }
  void dismissComposerSession().then(() => switchTab(tabId));
};

const switchTab = (tabId) => {
  const nextTab = resolveAccessibleTab(tabId, { promptLogin: true });
  if (nextTab !== tabId) return;

  // 已在目标 tab：资产页还要处理「同一页再点某个内层入口」（如「积分明细」）——
  // 只应用面板意图，不走切页动画。
  if (currentTab.value === tabId) {
    if (tabId === 'assets' && pendingAssetsView !== null) {
      assetsSection.value = 'hub';
      assetsInitialView.value = pendingAssetsView;
      pendingAssetsView = null;
    }
    return;
  }

  updateTabTransitionDirection(tabId);

  /* 判据：目标 tab 已经挂载过 ⇒ 这次只是「显示」，不是「挂载」——跳过入场。
     community / posts / messages 三个主 tab 是 v-show 常驻（mountedTabs 只反映
     assets / settings 这两个 v-if 懒挂载位），页面加载时它们的入场动画已经
     在隐藏状态里「播」过一遍了，切过来再看一遍纯属闪白。
     必须写在 `currentTab.value = tabId` 之前：类名要和 v-show 的显隐在同一帧
     落到 DOM 上，晚一帧入场动画就先跑起来了（实测白帧依旧）。
     详见上方 armTabNoReplay 的注释。 */
  const isLazyMountTab = tabId === 'assets' || tabId === 'settings';
  if (!isLazyMountTab || mountedTabs[tabId]) armTabNoReplay();

  // ⚠️ 资产内层面板必须在 ensureTabMounted **之前**归位：
  // AssetsHubPanel 在挂载时读一次 initial-view，晚于挂载设置会拿到上一轮的旧值 ——
  // 2026-10-26 实测表现就是「?tab=assets&panel=decor 冷加载落到首页」。
  if (tabId === 'assets') {
    if (pendingAssetsView !== null) {
      assetsInitialView.value = pendingAssetsView;
      pendingAssetsView = null;
    } else {
      syncAssetsViewFromRoute();
    }
  }

  ensureTabMounted(tabId);
  const previousTab = currentTab.value;
  saveTabScrollPosition(previousTab);
  if (pendingSectionTab !== tabId) {
    communitySection.value = SECTION_DEFAULTS.community;
    // 内容面板的 tab 也是纯内存态：切走再回来回「作品」
    profileContentTab.value = 'posts';
    messagesSection.value = SECTION_DEFAULTS.messages;
    // 资产的内层档位（hub / sponsor）是纯内存态，回默认值即可，没有 SECTION_DEFAULTS 条目
    assetsSection.value = 'hub';
    settingsSection.value = SECTION_DEFAULTS.settings;
    /* 2026-11-26：设置的两层钻取也回默认 —— 否则「切到别的 tab 再切回来」会停在
       上次的二级页（而 URL 已被 syncUserSpaceTabRoute 写成无 group，两边不一致）。 */
    settingsGroupId.value = '';
    settingsSecurityPanel.value = 'email';
  }
  pendingSectionTab = null;
  if (tabId === 'posts') {
    void preloadProfileStyles();
    runProfileCriticalFetches();
  }
  if (tabId === 'settings') {
    // 进入设置即开始预热内部档位面板：用户点「数据导出 / 数据与隐私」时通常已经到位
    void preloadSettingsSubPanels();
  }
  if (clearLeavingTabTimer) {
    clearTimeout(clearLeavingTabTimer);
  }
  leavingTab.value = previousTab;
  currentTab.value = tabId;
  syncUserSpaceTabRoute(tabId);
  void restoreTabScrollPosition(tabId);
  clearLeavingTabTimer = setTimeout(() => {
    if (leavingTab.value === previousTab) {
      leavingTab.value = null;
    }
    tabTransitionDirection.value = '';
    clearLeavingTabTimer = null;
  }, TAB_LEAVE_CLEAR_DELAY_MS);
  if (tabId === 'community') {
    void preloadForumComponent();
    void activateForumTab();
  }
};

const handleLogout = async () => {
  // 不再「先 push('/') 再等 logout」：那样可能在状态清完前就渲染首页；
  // 统一由 helper 等 logout 落定后整页重载，保证游客视角干净。
  await logoutAndReload(authStore);
};

/* ---------- 横屏左栏动作分发（2026-09-15；2026-09-23 分区壳单源后调整） ----------
   发布 / 搜索落在方块（论坛）分区的 ForumMain 上，而它只在分区壳挂载时存在
   （模板 v-show="currentTab === 'community' || leavingTab === 'community'"）：
   先切回方块，再等分区壳就绪后调用它透传出去的 ForumMain 方法。
   其余动作全部复用已有 handler，不新增业务分支。 */
const waitForForumView = async (methodName, timeoutMs = 4000) => {
  if (currentTab.value !== 'community') switchTab('community');
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const view = communityShellRef.value;
    if (view && typeof view[methodName] === 'function') return view;
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  }
  return null;
};

/* 发布会话（.mobile-composer-overlay）在横屏下只覆盖右区、且被 Teleport 到 body，
   切 tab 不会自动收起它，会一直盖住新页面 → 任何导航动作前先请求关闭
   （dismissComposerSession 来自 composables/useForumComposerSession.js，与首页共用）。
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
onDeactivated(() => {
  document.body.classList.remove('is-rail-compact');
});

onActivated(() => {
  document.body.classList.toggle('is-rail-compact', isSettingsTwoPane.value);
  // 邮件偏好（开关 + 窗口 + 实时权益）真源在服务端，每次激活重读一次；
  // 一条 RPC，代价远小于「显示成旧状态」。
  loadFollowMailPrefs();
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

const toggleHideOnlineStatus = async () => {
  const { success } = await authStore.updateUserProfile({
    hide_online_status: !userInfo.value.hideOnlineStatus,
  });
  if (!success) {
    showTopNavStatus({ title: '更新失败，请重试', icon: 'warning' });
  }
};

const toggleHideFollowData = async () => {
  const { success } = await authStore.updateUserProfile({
    hide_follow_data: !userInfo.value.hideFollowData,
  });
  if (!success) {
    showTopNavStatus({ title: '更新失败，请重试', icon: 'warning' });
  }
};

/* ── 关注的人邮件通知（2026-10-29）────────────────────────────────
   与 hide-online / hide-follow 的区别：那两个走 authStore.updateUserProfile，
   而它是**字段白名单式**的（逐个 if 检查），里面没有 follow_mail_enabled。
   为一个开关去扩 store 的映射面不划算，且邮件偏好将来会长（聚合频率、免打扰时段），
   所以走独立 API 层（mail-notify-api.js），状态存本地 ref。

   成功不弹提示：开关自身的视觉变化就是反馈，多一个 toast 反而吵。
   失败必须弹 —— 否则又是「点了没反应」那种报障。 */
const followMailEnabled = ref(false);
const followMailWindow = ref(60);
const followMailCanRealtime = ref(false);
const followMailDigest = ref(false);

/* 一次 RPC 拿全：开关 + 窗口 + 实时权益 + 投递方式（boh_get_follow_mail_prefs）。
   ⚠️ 未登录必须直接返回：RPC 的 execute 只授给 authenticated（anon 被显式 revoke，
      匿名不该读到任何偏好），不判就调会报 42501。 */
const loadFollowMailPrefs = async () => {
  if (!userInfo.value?.id) return;
  try {
    const { enabled, windowMinutes, canRealtime, digest } = await getFollowMailPrefs();
    followMailEnabled.value = enabled;
    followMailWindow.value = windowMinutes;
    followMailCanRealtime.value = canRealtime;
    followMailDigest.value = digest;
  } catch (_error) {
    // 读失败保持默认值
  }
};

/* 选择提醒频率。权益校验在服务端：无 Max+ 选 15 会收到 MAX_ONLY_REQUIRED，
   这里转成「提示 + 跳订阅页」的引导（对订阅转化比单纯置灰更好）。 */
const chooseFollowMailWindow = async (windowMinutes) => {
  if (windowMinutes === followMailWindow.value) return;
  const result = await saveFollowMailWindowApi(windowMinutes);
  if (result.success) {
    followMailWindow.value = result.windowMinutes || windowMinutes;
    // 保存 15 成功 = 服务端确认了权益（本地权益缓存可能过期，以服务端为准）
    if (windowMinutes === 15) followMailCanRealtime.value = true;
    return;
  }
  if (result.maxOnlyRequired) {
    showTopNavStatus({ title: '实时提醒需要 Max 订阅', icon: 'warning' });
    router.push('/user-space/subscriptions');
    return;
  }
  showTopNavStatus({ title: result.message || '更新失败，请重试', icon: 'warning' });
};

/* 投递方式（及时 / 聚合）无权益门槛，直接保存。 */
const chooseFollowMailDigest = async (digest) => {
  if (digest === followMailDigest.value) return;
  const result = await saveFollowMailDigestApi(digest);
  if (result.success) {
    followMailDigest.value = Boolean(result.digest);
    return;
  }
  showTopNavStatus({ title: result.message || '更新失败，请重试', icon: 'warning' });
};

const toggleFollowMailSetting = async () => {
  const uid = userInfo.value?.id;
  if (!uid) {
    showTopNavStatus({ title: '请先登录', icon: 'warning' });
    return;
  }
  const next = !followMailEnabled.value;
  const result = await saveFollowMailSetting(uid, next);
  if (result.success) {
    followMailEnabled.value = next;
  } else {
    showTopNavStatus({ title: result.message || '更新失败，请重试', icon: 'warning' });
  }
};

const handleProfileBackgroundClick = () => {
  if (isUploadingProfileBackground.value) return;
  profileBackgroundInputRef.value?.click();
};

const cleanupCloudinaryProfileBackground = async (publicId, fallbackUrl = '') => {
  const safePublicId = String(publicId || extractCloudinaryPublicIdFromUrl(fallbackUrl)).trim();
  if (!safePublicId) return { ok: true };

  return deleteCloudinaryAssetsByPublicIds([safePublicId]);
};

const handleProfileBackgroundFileChange = async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!SUPPORTED_AVATAR_TYPES.has(file.type)) {
    showAlert('warning', '格式不支持', '请选择 JPG、PNG、WebP 或 GIF 图片');
    event.target.value = '';
    return;
  }

  if (file.size > PROFILE_BACKGROUND_MAX_FILE_SIZE_BYTES) {
    showAlert('warning', '图片过大', '请选择不超过 10MB 的图片');
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    cropPurpose.value = 'profile-background';
    cropImageSrc.value = e.target.result;
    showCropModal.value = true;
  };
  reader.onerror = () => {
    showAlert('error', '读取失败', '图片读取失败，请重新选择');
  };
  reader.readAsDataURL(file);

  event.target.value = '';
};

const uploadProfileBackgroundFile = async (file) => {
  const oldBackgroundUrl = profileBackgroundUrl.value;
  const oldBackgroundPublicId = profileBackgroundPublicId.value;
  let uploaded = null;
  isUploadingProfileBackground.value = true;

  try {
    uploaded = await uploadImageToCloudinary(file);
    const result = await authStore.updateUserProfile({
      profile_background_url: uploaded.url,
      profile_background_public_id: uploaded.publicId,
    });

    if (!result.success) {
      throw new Error(result.message || '保存背景失败');
    }

    const oldPublicId = String(
      oldBackgroundPublicId || extractCloudinaryPublicIdFromUrl(oldBackgroundUrl),
    ).trim();
    const newPublicId = String(uploaded.publicId || '').trim();
    if (oldPublicId && oldPublicId !== newPublicId) {
      const cleanupResult = await cleanupCloudinaryProfileBackground(oldPublicId, oldBackgroundUrl);
      if (!cleanupResult.ok) {
        logger.warn('user-space', '清理旧个人卡片背景失败:', cleanupResult.error);
        showAlert(
          'warning',
          '背景已更新',
          cleanupResult.error?.message || '旧背景图云端清理失败，请稍后重试',
        );
        return true;
      }
    }

    showTopNavStatus({
      title: '背景已更新',
      message: '个人卡片背景已更换',
      icon: 'success',
      type: 'success',
      actionLabel: '查看',
      actionTab: 'posts',
      durationMs: 4200,
    });
    return true;
  } catch (error) {
    logger.error('user-space', '个人卡片背景上传失败:', error);
    if (uploaded?.publicId) {
      const cleanupResult = await cleanupCloudinaryProfileBackground(
        uploaded.publicId,
        uploaded.url,
      );
      if (!cleanupResult.ok) {
        logger.warn('user-space', '清理未保存的新背景失败:', cleanupResult.error);
      }
    }
    showAlert('error', '上传失败', error.message || '背景上传过程出错');
    return false;
  } finally {
    isUploadingProfileBackground.value = false;
  }
};

const handlePointsCardClick = () => {
  if (isUploadingPointsCard.value) return;
  if (!isPointsCardPresetQuotaLoading.value && !pointsCardPresetQuota.value.canAdd) {
    showTopNavStatus({
      title: '卡面已达上限',
      message: `当前会员最多保存 ${pointsCardPresetQuota.value.capacity} 张自定义卡面`,
      icon: 'warning',
      type: 'warning',
      durationMs: 3600,
    });
    return;
  }
  pointsCardInputRef.value?.click();
};

const handlePointsCardFileChange = (event) => {
  const file = event.target.files?.[0];
  if (!file) return;

  const supportedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  if (!supportedTypes.has(file.type)) {
    showAlert('warning', '格式不支持', '请选择 JPG、PNG 或 WebP 图片');
    event.target.value = '';
    return;
  }
  if (file.size > PROFILE_BACKGROUND_MAX_FILE_SIZE_BYTES) {
    showAlert('warning', '图片过大', '请选择不超过 10MB 的图片');
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    cropPurpose.value = 'points-card';
    cropImageSrc.value = e.target.result;
    showCropModal.value = true;
  };
  reader.onerror = () => showAlert('error', '读取失败', '图片读取失败，请重新选择');
  reader.readAsDataURL(file);
  event.target.value = '';
};

const cleanupCloudinaryPointsCard = async (publicId, fallbackUrl = '') => {
  const safePublicId = String(publicId || extractCloudinaryPublicIdFromUrl(fallbackUrl)).trim();
  if (!safePublicId) return { ok: true };
  return deleteCloudinaryAssetsByPublicIds([safePublicId]);
};

const normalizePointsCardPreset = (preset = {}) => ({
  id: String(preset.id || '').trim(),
  imageUrl: String(preset.image_url || preset.imageUrl || '').trim(),
  imagePublicId: String(preset.image_public_id || preset.imagePublicId || '').trim(),
  createdAt: String(preset.created_at || preset.createdAt || ''),
  lastUsedAt: String(preset.last_used_at || preset.lastUsedAt || ''),
});

const normalizePointsCardPresetQuota = (quota = {}) => ({
  capacity: Math.max(3, Number(quota.capacity || 3) || 3),
  currentCount: Math.max(0, Number(quota.current_count ?? quota.currentCount ?? 0) || 0),
  tierCode:
    String(quota.tier_code || quota.tierCode || 'free')
      .trim()
      .toLowerCase() || 'free',
  canAdd: Boolean(quota.can_add ?? quota.canAdd),
});

const loadPointsCardPresetQuota = async () => {
  if (!userInfo.value?.id || isPointsCardPresetQuotaLoading.value)
    return pointsCardPresetQuota.value;
  isPointsCardPresetQuotaLoading.value = true;
  try {
    const { data, error } = await supabase.rpc('get_points_card_preset_quota');
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.message || '读取卡面容量失败');
    pointsCardPresetQuota.value = normalizePointsCardPresetQuota(data);
    return pointsCardPresetQuota.value;
  } catch (error) {
    logger.error('user-space', '加载积分卡面容量失败:', error);
    return pointsCardPresetQuota.value;
  } finally {
    isPointsCardPresetQuotaLoading.value = false;
  }
};

const loadPointsCardPresets = async () => {
  if (!userInfo.value?.id || isPointsCardPresetsLoading.value) return;
  isPointsCardPresetsLoading.value = true;
  try {
    const { data, error } = await supabase
      .from('points_card_presets')
      .select('id, image_url, image_public_id, created_at, last_used_at')
      .eq('user_id', userInfo.value.id)
      .eq('purge_state', 'active')
      .order('created_at', { ascending: false });
    if (error) throw error;
    pointsCardPresets.value = (data || [])
      .map(normalizePointsCardPreset)
      .filter((preset) => preset.id && preset.imageUrl);
  } catch (error) {
    logger.error('user-space', '加载积分卡面预设失败:', error);
    pointsCardPresets.value = [];
  } finally {
    isPointsCardPresetsLoading.value = false;
  }
};

const loadPointsCardCatsUnlock = async () => {
  if (!userInfo.value?.id) return;
  try {
    const { data, error } = await supabase
      .from('points_card_cats_unlocks')
      .select('user_id')
      .eq('user_id', userInfo.value.id)
      .maybeSingle();
    if (error) throw error;
    isPointsCardCatsUnlocked.value = Boolean(data?.user_id);
  } catch (error) {
    logger.error('user-space', '加载小猫卡面兑换状态失败:', error);
    isPointsCardCatsUnlocked.value = false;
  }
};

const loadPointsCardData = () => {
  void loadPointsCardPresets();
  void loadPointsCardPresetQuota();
  void loadPointsCardCatsUnlock();
};

const uploadPointsCardFile = async (file) => {
  let uploaded = null;
  let createdPreset = null;
  let committed = false;
  isUploadingPointsCard.value = true;
  try {
    const quota = await loadPointsCardPresetQuota();
    if (!quota.canAdd) {
      showTopNavStatus({
        title: '卡面已达上限',
        message: `当前会员最多保存 ${quota.capacity} 张自定义卡面`,
        icon: 'warning',
        type: 'warning',
        durationMs: 3600,
      });
      return false;
    }

    uploaded = await uploadImageToCloudinary(file, {
      pendingSource: 'points-card',
      folder: 'boh-points-cards',
    });
    const { data, error } = await supabase.rpc('create_points_card_preset', {
      p_image_url: uploaded.url,
      p_image_public_id: uploaded.publicId || null,
    });
    if (error) throw error;
    if (!data?.ok) {
      if (data?.message === 'PRESET_CAPACITY_REACHED') {
        await loadPointsCardPresetQuota();
      }
      throw new Error(
        data?.message === 'PRESET_CAPACITY_REACHED'
          ? `当前会员最多保存 ${pointsCardPresetQuota.value.capacity} 张自定义卡面`
          : data?.message || '保存卡面失败',
      );
    }
    createdPreset = normalizePointsCardPreset(data.preset || {});

    const { data: useResult, error: useError } = await supabase.rpc('use_points_card_preset', {
      p_preset_id: createdPreset.id,
    });
    if (useError) throw useError;
    if (!useResult?.ok) throw new Error(useResult?.message || '应用卡面失败');

    // 两个写 RPC 都已成功即提交完成；后续刷新/台账失败不能回滚云端事实。
    committed = true;
    Object.assign(authStore.userInfo, {
      pointsCardSkin: 'custom',
      pointsCardImageUrl: createdPreset.imageUrl,
      pointsCardImagePublicId: createdPreset.imagePublicId,
    });
    pointsCardPresets.value = [
      createdPreset,
      ...pointsCardPresets.value.filter((preset) => preset.id !== createdPreset.id),
    ];
    await markCloudinaryUploadsClaimed([uploaded.publicId]);
    await authStore.refreshCurrentUserProfile({ force: true });
    await loadPointsCardPresetQuota();
    showTopNavStatus({
      title: '卡面已添加',
      message: '已保存为自定义卡面预设',
      icon: 'success',
      type: 'success',
      durationMs: 3600,
    });
    return true;
  } catch (error) {
    logger.error('user-space', '积分卡面上传失败:', error);
    if (committed) {
      showTopNavStatus({
        title: '已保存，刷新失败',
        message: '云端卡面已更新，请稍后重试刷新',
        icon: 'warning',
        type: 'warning',
        durationMs: 4200,
      });
      return true;
    }
    if (uploaded?.publicId) await cleanupCloudinaryPointsCard(uploaded.publicId, uploaded.url);
    if (createdPreset?.id) {
      await supabase.rpc('delete_points_card_preset', { p_preset_id: createdPreset.id });
    }
    showAlert('error', '上传失败', error.message || '卡面上传过程出错');
    return false;
  } finally {
    isUploadingPointsCard.value = false;
  }
};

const selectPointsCardPreset = async (presetId) => {
  const preset = pointsCardPresets.value.find((item) => item.id === String(presetId || ''));
  if (!preset) return;
  const { data, error } = await supabase.rpc('use_points_card_preset', { p_preset_id: preset.id });
  if (error || !data?.ok) {
    showTopNavStatus({ title: '切换自定义卡面失败，请重试', icon: 'warning' });
    return;
  }
  Object.assign(authStore.userInfo, {
    pointsCardSkin: 'custom',
    pointsCardImageUrl: preset.imageUrl,
    pointsCardImagePublicId: preset.imagePublicId,
  });
  preset.lastUsedAt = new Date().toISOString();
  try {
    await authStore.refreshCurrentUserProfile({ force: true });
  } catch (error) {
    logger.warn('user-space', '卡面已应用但资料刷新失败:', error);
    showTopNavStatus({
      title: '已应用，刷新失败',
      message: '所选卡面已在云端生效，请稍后重试刷新',
      icon: 'warning',
      type: 'warning',
      durationMs: 4200,
    });
    return;
  }
  showTopNavStatus({
    title: '卡面已应用',
    message: '已切换到所选自定义卡面',
    icon: 'success',
    type: 'success',
    durationMs: 2800,
  });
};

const setPointsCardSkin = async (skin) => {
  if (!['blank', 'cats'].includes(String(skin))) return;
  if (skin === 'cats' && !isPointsCardCatsUnlocked.value) {
    await redeemPointsCardCats();
    return;
  }
  const result = await authStore.updateUserProfile({ points_card_skin: skin });
  if (!result.success) {
    showTopNavStatus({ title: '卡片皮肤更新失败，请重试', icon: 'warning' });
    return;
  }
  showTopNavStatus({
    title: '皮肤已应用',
    message: skin === 'cats' ? '小猫卡面已启用' : '已切换为空白卡',
    icon: 'success',
    type: 'success',
    durationMs: 2800,
  });
};

const redeemPointsCardCats = async () => {
  if (isRedeemingPointsCardCats.value) return;
  if (isPointsCardCatsUnlocked.value) {
    await setPointsCardSkin('cats');
    return;
  }

  let confirmed = false;
  try {
    confirmed = await dialog.confirm({
      title: '兑换全员小猫卡面',
      message: `将扣除 3 积分（当前 ${Math.max(0, Number(userInfo.value.points) || 0)} 积分）。兑换后会永久同步到你的账户，是否确认兑换？`,
      tone: 'default',
      confirmText: '确认兑换',
      cancelText: '暂不兑换',
    });
  } catch (error) {
    logger.warn('user-space', '积分卡兑换确认弹窗未打开:', error);
    showTopNavStatus({ title: '请先完成当前操作后再兑换卡面', icon: 'warning' });
    return;
  }
  if (!confirmed) return;

  isRedeemingPointsCardCats.value = true;
  let committed = false;
  try {
    const { data, error } = await supabase.rpc('redeem_points_card_cats');
    if (error) throw error;
    if (!data?.ok) {
      if (data?.message === 'INSUFFICIENT_POINTS') {
        showTopNavStatus({
          title: '积分不足',
          message: `兑换全员小猫还需 ${Math.max(0, Number(data.required_points || 3) - Number(data.current_points || 0))} 积分`,
          icon: 'warning',
          type: 'warning',
          durationMs: 3600,
        });
        return;
      }
      throw new Error(data?.message || '兑换失败');
    }

    committed = true;
    userInfo.value.points = Number(data.current_points ?? userInfo.value.points) || 0;
    authStore.userInfo.pointsCardSkin = 'cats';
    userStats.points = userInfo.value.points;
    isPointsCardCatsUnlocked.value = true;
    try {
      await authStore.refreshCurrentUserProfile({ force: true });
    } catch (refreshError) {
      logger.warn('user-space', '小猫卡面已兑换但资料刷新失败:', refreshError);
      showTopNavStatus({
        title: '兑换成功，刷新失败',
        message: '权益与积分已在云端更新，请稍后重试刷新',
        icon: 'warning',
        type: 'warning',
        durationMs: 4200,
      });
      return;
    }
    showTopNavStatus({
      title: data.already_unlocked ? '小猫卡面已启用' : '兑换成功',
      message: data.already_unlocked ? '全员小猫卡面已应用' : '已扣除 3 积分并同步到云端',
      icon: 'success',
      type: 'success',
      durationMs: 3600,
    });
  } catch (error) {
    logger.error('user-space', '兑换全员小猫卡面失败:', error);
    if (committed) {
      showTopNavStatus({
        title: '兑换成功，刷新失败',
        message: '权益与积分已在云端更新，请稍后重试刷新',
        icon: 'warning',
        type: 'warning',
        durationMs: 4200,
      });
      return;
    }
    showAlert('error', '兑换失败', error.message || '暂时无法兑换小猫卡面，请稍后重试');
  } finally {
    isRedeemingPointsCardCats.value = false;
  }
};

const deletePointsCardPreset = async (presetId) => {
  // 按对象 id 定位（不是按图片/同名）：同图或同名预设不能串项。
  const presetIndex = pointsCardPresets.value.findIndex(
    (item) => item.id === String(presetId || ''),
  );
  if (presetIndex < 0) return;
  const preset = pointsCardPresets.value[presetIndex];
  // 当前使用状态按对象身份判定：优先比 imagePublicId（同一张图多次上传也不同），
  // 缺 publicId 时再退回比 imageUrl，避免「图一样的两张预设都显示在用」。
  const current = authStore.userInfo || {};
  const isCurrentPreset =
    current.pointsCardSkin === 'custom' &&
    (preset.imagePublicId
      ? current.pointsCardImagePublicId === preset.imagePublicId
      : current.pointsCardImageUrl === preset.imageUrl);
  const presetLabel = `第 ${presetIndex + 1} 张自定义卡面${isCurrentPreset ? '（当前使用中）' : ''}`;
  const confirmed = await dialog
    .confirm({
      title: '删除自定义卡面',
      message: `确认删除${presetLabel}？删除后无法恢复；${isCurrentPreset ? '当前卡面将切回空白卡，' : ''}云端图片也会清理。`,
      tone: 'danger',
      confirmText: '确认删除',
      cancelText: '保留卡面',
    })
    .catch(() => false);
  if (!confirmed) return;

  const { data, error } = await supabase.rpc('delete_points_card_preset', {
    p_preset_id: preset.id,
  });
  if (error || !data?.ok) {
    logger.error('user-space', '删除积分卡面预设失败:', error || data?.message);
    showTopNavStatus({ title: '删除自定义卡面失败，请重试', icon: 'warning' });
    return;
  }
  await authStore.refreshCurrentUserProfile({ force: true });
  pointsCardPresets.value = pointsCardPresets.value.filter((item) => item.id !== preset.id);
  await loadPointsCardPresetQuota();

  const publicId = String(
    data?.image_public_id ||
      preset.imagePublicId ||
      extractCloudinaryPublicIdFromUrl(data?.image_url || preset.imageUrl),
  ).trim();
  const imageUrl = String(data?.image_url || preset.imageUrl || '').trim();
  // The database has recorded ownership before removing the preset, so a
  // transient cleanup failure cannot block the user's delete action.
  void cleanupCloudinaryPointsCard(publicId, imageUrl).then((cleanupResult) => {
    if (!cleanupResult.ok) {
      logger.warn('user-space', '积分卡面已删除，但云端素材清理稍后重试:', cleanupResult.error);
    }
  });

  showTopNavStatus({
    title: data.was_current ? '当前卡面已删除' : '卡面预设已删除',
    message: data.was_current ? '已切换为空白卡' : '其余预设不受影响',
    icon: 'success',
    type: 'success',
    durationMs: 2800,
  });
};

watch(
  [assetsSection, isLoggedIn],
  ([, loggedIn]) => {
    if (!loggedIn) {
      pointsCardPresets.value = [];
      pointsCardPresetQuota.value = {
        capacity: 3,
        currentCount: 0,
        tierCode: 'free',
        canAdd: true,
      };
      isPointsCardCatsUnlocked.value = false;
    }
  },
  { immediate: true },
);

const handleAvatarClick = () => {
  avatarInputRef.value?.click();
};

const handleAvatarFileChange = (event) => {
  const file = event.target.files[0];
  if (!file) return;

  if (!SUPPORTED_AVATAR_TYPES.has(file.type)) {
    showAlert('warning', '格式不支持', '请选择 JPG、PNG、WebP 或 GIF 图片');
    event.target.value = '';
    return;
  }

  if (file.size > AVATAR_MAX_FILE_SIZE_BYTES) {
    showAlert('warning', '图片过大', '请选择不超过 12MB 的图片');
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    cropPurpose.value = 'avatar';
    cropImageSrc.value = e.target.result;
    showCropModal.value = true;
  };
  reader.onerror = () => {
    showAlert('error', '读取失败', '图片读取失败，请重新选择');
  };
  reader.readAsDataURL(file);

  event.target.value = '';
};

const handleCropConfirm = async (blob) => {
  isProcessingCrop.value = true;
  try {
    if (cropPurpose.value === 'profile-background') {
      const file = new File([blob], 'profile-background.png', { type: 'image/png' });
      const imageCompression = await loadImageCompression();
      const compressedFile = await imageCompression(file, {
        maxSizeMB: 1.2,
        maxWidthOrHeight: 1800,
        useWebWorker: true,
        fileType: 'image/webp',
      });

      const ok = await uploadProfileBackgroundFile(compressedFile);
      if (ok) {
        showCropModal.value = false;
      }
      return;
    }

    if (cropPurpose.value === 'points-card') {
      const file = new File([blob], 'points-card.png', { type: 'image/png' });
      const imageCompression = await loadImageCompression();
      const compressedFile = await imageCompression(file, {
        maxSizeMB: 1.2,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
        fileType: 'image/webp',
      });
      const ok = await uploadPointsCardFile(compressedFile);
      if (ok) showCropModal.value = false;
      return;
    }

    const file = new File([blob], 'avatar.png', { type: 'image/png' });
    // 头像档位（512px webp）与背景/卡面档位不同源，见 utils/api/avatar-storage.js
    const compressedFile = await prepareAvatarUpload(file);

    await uploadToSupabase(compressedFile);
    showCropModal.value = false;
  } catch (error) {
    logger.error('user-space', '裁切处理失败:', error);
    const targetLabel =
      cropPurpose.value === 'profile-background'
        ? '背景'
        : cropPurpose.value === 'points-card'
          ? '积分卡面'
          : '头像';
    showAlert('error', '处理失败', `${targetLabel}裁切出错，请重试`);
  } finally {
    isProcessingCrop.value = false;
  }
};

const uploadToSupabase = async (file) => {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      showAlert('error', '上传失败', '请先登录');
      return;
    }

    const oldAvatarUrl = avatarUrl.value;

    // 上传新头像（路径 / 破缓存参数 / bucket 约定见 utils/api/avatar-storage.js）
    const { url: finalUrl, filePath } = await uploadAvatarFile(file, user.id);
    await updateProfileAvatar(user.id, finalUrl);

    // 清理旧头像文件（非致命：失败只告警，不影响本次更新）
    const cleanupError = await removeAvatarByUrl(oldAvatarUrl, { exclude: filePath });
    if (cleanupError) logger.warn('user-space', '清理旧头像失败 (非致命错误):', cleanupError);

    await authStore.updateUserProfile({ avatar_url: finalUrl });

    showTopNavStatus({
      title: '头像已更新',
      message: '新的头像已经同步',
      icon: 'success',
      type: 'success',
      actionLabel: '查看',
      actionTab: 'posts',
      durationMs: 4200,
    });
  } catch (error) {
    logger.error('user-space', '上传到 Supabase 失败:', error);
    showAlert('error', '上传失败', error.message || '上传过程出错');
  }
};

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

// ✅ 性能优化：合并分散的 watch 为单个 watch，减少 Vue 内部开销
watch(
  () => ({
    userId: userInfo.value.id,
    isReady: isInitialized.value,
    points: userInfo.value.points,
    birthMonth: editProfileForm.birthMonth,
    joinYear: editProfileForm.joinYear,
    joinMonth: editProfileForm.joinMonth,
  }),
  async (newVal, oldVal) => {
    const { userId, isReady, points, birthMonth, joinYear, joinMonth } = newVal;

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
        latestUserStatsFetchToken += 1;
        latestHeatmapFetchToken += 1;
        dataState.stats.loading = false;
        dataState.heatmap.loading = false;
        activityHeatmap.value = null;
        dataState.heatmap.error = null;
        resetUserStats();
        cloudPlusUsage.loaded = false;
        cloudPlusUsage.used = 0;
        cloudPlusUsage.limit = DEFAULT_CLOUD_IMAGE_LIMIT;
        latestProfileContentFetchToken += 1;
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

    // 处理编辑表单变化
    if (birthMonth !== oldVal?.birthMonth) {
      normalizeEditProfileBirthdayDay();
    }
    if (joinYear !== oldVal?.joinYear || joinMonth !== oldVal?.joinMonth) {
      normalizeEditJoinDay();
    }
  },
  { immediate: true },
);

/* ---------- 导航岛实测高度 → --userspace-nav-h ----------
   SegmentTabs 顶部避让消费该变量（Newsroom --nav-h 先例）。
   岛含状态卡时高度会变（78↔130+），静态 inset 必然一头空一头盖。
   左栏另有 --userspace-rail-top-h：只避让导航胶囊本体。AI 岛展开面板是
   surface 内的浮层、不与左侧栏重叠，展开期间顶隙冻结在展开前高度，
   收场等 surface 500ms 高度过渡走完再恢复跟随（避免回落中间值写进去）。 */
let navIslandResizeObserver = null;

const syncUserspaceNavHeight = () => {
  const root = pageRootRef.value;
  if (!root) return;
  const island = document.getElementById('unified-nav-container');
  if (!island) return;
  /* ⚠️ 只上报「收起态」高度（钳制到 container 的 min-height）：岛展开——不管
     状态卡还是全局搜索面板——都是悬浮层，页面内容不应为它让位。
     2026-09-27 用户实测：全局搜索一出结果，内容区被推下去 200px+。
     （AI 岛已迁 App 级 BohIsland，原先针对它的 railNavSync 冻结逻辑随之删除。） */
  const measured = Math.ceil(island.getBoundingClientRect().height);
  const restHeight = Number.parseFloat(getComputedStyle(island).minHeight) || 0;
  const h = restHeight > 0 ? Math.min(measured, Math.ceil(restHeight)) : measured;
  if (h > 0) root.style.setProperty('--userspace-nav-h', `${h}px`);
  if (h > 0) root.style.setProperty('--userspace-rail-top-h', `${h}px`);
};

onMounted(() => {
  void nextTick(syncUserspaceNavHeight);
  // 佩戴框云同步已上移到全局唯一注册点 initAvatarFrameSync（src/main.js 启动时调用），
  // 这里不再单独同步 —— 否则「新设备不进我的页就拉不到框」的时机依赖又会长回来。
  const islandEl = document.getElementById('unified-nav-container');
  if (islandEl && typeof ResizeObserver !== 'undefined') {
    navIslandResizeObserver = new ResizeObserver(syncUserspaceNavHeight);
    navIslandResizeObserver.observe(islandEl);
  }
  setUserSpaceMountedForPreload(true);
  document.body.classList.add('is-loaded');
  /* 设置页两栏的断点监听已挪进 useSettingsChrome（App 级导航判据也要读它，
     两边各听一份会让断点瞬间出现「一边两栏一边单栏」）。这里只补一次当前值：
     单例的初始值在模块加载时算过一次，但那是 App 启动时的视口。 */
  isSettingsWideViewport.value = settingsWideMq ? settingsWideMq.matches : false;
  // 初始化主题
  const initialTheme = themeManager.getTheme();
  userSpacePageEl = document.querySelector('.user-space-page');
  if (userSpacePageEl) {
    userSpacePageEl.setAttribute('data-theme', initialTheme);
  }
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
    if (clearLeavingTabTimer) {
      clearTimeout(clearLeavingTabTimer);
    }
    leavingTab.value = previousTab;
    currentTab.value = nextTab;
    void restoreTabScrollPosition(nextTab);
    clearLeavingTabTimer = setTimeout(() => {
      if (leavingTab.value === previousTab) {
        leavingTab.value = null;
      }
      clearLeavingTabTimer = null;
    }, 170);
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
  if (navIslandResizeObserver) {
    navIslandResizeObserver.disconnect();
    navIslandResizeObserver = null;
  }
  // ✅ 性能优化：取消所有未完成的请求
  cleanupAbortControllers();
  latestUserStatsFetchToken += 1;
  clearScheduledForumPreload();
  clearIdlePreloadTasks();
  clearUserSpaceWarmup();
  userSpaceMemoryCache.clear();
  if (userStatsRetryTimerId) {
    clearTimeout(userStatsRetryTimerId);
    userStatsRetryTimerId = null;
  }
  window.removeEventListener('boh_unread_refresh', handleUnreadRefresh);
  if (clearLeavingTabTimer) {
    clearTimeout(clearLeavingTabTimer);
    clearLeavingTabTimer = null;
  }
  // ⚠️ 这里原本清 `replayGuardTimer`，但守卫已改成「永久挂载直到本页卸载」
  // （见 tabNoReplay 注释：定时摘类会让动画从 0 重播），故不再有计时器可清。
  // 移除主题变化监听
  themeManager.removeListener(handleThemeChange);
});

const handleUnreadRefresh = (event) => {
  const detail = event?.detail || {};
  void (async () => {
    await refreshUnreadCount();
    await showUnreadTopNavStatus(detail);
  })();
};

// ===== 消息中心智能建议岛：进入「消息 tab · 收件箱」且有未读时，导航岛自动弹「一键全部已读」 =====
// actions 数组即「智能操作预测」插槽：本期只放 mark-all-read，后续动作往数组追加即可，卡片与调度不动。
const SUGGEST_DISMISS_KEY = 'boh_notif_suggest_dismissed';
const messagesHostRef = ref(null);
let suggestIslandHandle = null;
let suggestCloseTimer = null;

const closeSuggestIsland = () => {
  if (suggestCloseTimer) {
    clearTimeout(suggestCloseTimer);
    suggestCloseTimer = null;
  }
  if (suggestIslandHandle) {
    suggestIslandHandle.close();
    suggestIslandHandle = null;
  }
};

let suggestActionRunning = false;
const handleSuggestAction = async (actionId) => {
  if (actionId !== 'mark-all-read' || !suggestIslandHandle) return;
  suggestActionRunning = true;
  suggestIslandHandle.update({ busy: true });
  try {
    // 走 Messages 组件内完整闭环：RPC + 本地列表翻转 + triggerUnreadRefresh
    // silent 让成功反馈只由本岛的 done 态呈现，页面内不再弹同义 toast（避免同一结果两处提示）
    await messagesHostRef.value?.markAllAsRead?.({ silent: true });
  } finally {
    suggestActionRunning = false;
    if (!suggestIslandHandle) return;
    if (unreadCount.value === 0) {
      // 成功态：卡片变「已全部标记为已读」，短暂停留后收起
      suggestIslandHandle.update({ busy: false, done: true });
      suggestCloseTimer = setTimeout(closeSuggestIsland, 1400);
    } else {
      // 未清零（请求失败等）：还原可点，等待重试或倒计时自动收
      suggestIslandHandle.update({ busy: false });
    }
  }
};

const presentSuggestIsland = async () => {
  closeSuggestIsland();
  // 2026-10-15 拍板：未读 ≤3 条不弹岛（少量未读用户扫一眼列表即可），≥4 条才弹
  if (!isLoggedIn.value || unreadCount.value < UNREAD_DIGEST_MIN) return;
  // 同批次（未读数未增长）已被用户 × 掉过则不再打扰；未读有新增重新解锁
  const dismissedAtCount = Number(sessionStorage.getItem(SUGGEST_DISMISS_KEY) || 0);
  if (unreadCount.value <= dismissedAtCount) return;
  // 任务岛（发帖/上传进度）在展示时让位，不抢导航 surface
  if (islandTaskView.value) return;
  // 聚合文案是增强不是依赖：拉取失败/明细不足 4 条时 digest 留空，退回默认「N 条未读消息」
  let digest = '';
  const userId = String(userInfo.value.id || '').trim();
  if (userId) {
    try {
      const { data } = await getUserNotifications(userId, { limit: 30 });
      digest =
        buildUnreadDigest(filterSelfActionNotifications(data || []), {
          totalCount: unreadCount.value,
        }) || '';
    } catch {
      digest = '';
    }
  }
  // 拉取期间状态可能已变：登出 / 未读跌破阈值 / **用户已切离收件箱**（async 化引入的
  // 时序窗口——同步版不存在此问题）——三道都过才出卡，否则拉取结果直接丢弃。
  if (!isLoggedIn.value || unreadCount.value < UNREAD_DIGEST_MIN) return;
  if (!isMessagesInboxActive.value) return;
  suggestIslandHandle = showIsland.custom(NotificationSuggestIsland, {
    unreadCount: unreadCount.value,
    digest,
    busy: false,
    done: false,
    actions: [{ id: 'mark-all-read', label: '全部已读' }],
    lingerMs: 12000,
    onAction: handleSuggestAction,
    onDismiss: () => {
      // × 掉或超时：记住当前未读批次，同批次本会话不再弹
      sessionStorage.setItem(SUGGEST_DISMISS_KEY, String(unreadCount.value));
      closeSuggestIsland();
    },
  });
};

// 用户「来看消息」= 消息 tab 且停在收件箱分区；切走 tab / 切到 AI 分区即收
// ⚠️ 2026-11-04 keepAlive：本页被缓存后，导航离开时 currentTab 不再变（route.query 的
// tab 参数会变成目标页的、已被上面的闸门挡掉）⇒ 只看内存态的话，「一键全部已读」建议岛
// 会继续挂在**别的页面**的导航槽位上（它渲染在全局导航区，不在本页 DOM 里）。
// 因此判据补一条「当前路由就是本页」——离开即 false，返回再按未读数重新弹。
const isMessagesInboxActive = computed(
  () =>
    currentTab.value === 'messages' &&
    messagesSection.value === 'inbox' &&
    route.name === 'UserSpace',
);
// 直达 ?tab=messages 时 notificationStoreRef 是 setup 期的 null 快照（mount 逻辑只在不为 messages
// 的 tab 刷未读数），unreadCount computed 会恒 0 —— 建议岛不弹、底部导航徽标也丢。先确保 store 就位。
void ensureNotificationStore();
watch(
  isMessagesInboxActive,
  (active) => {
    if (active) void presentSuggestIsland();
    else closeSuggestIsland();
  },
  { immediate: true },
);

// 未读数变化跟随刷新卡片文案；清零即收（覆盖列表内手动点已读的路径）。
// 计数是异步到达的（直达 ?tab=messages 时 watch 首值可能仍是 0）：岛未展示且收件箱激活时补弹。
// CTA 执行期间清零不立即收——把节奏让给 handleSuggestAction 展示成功态。
watch(unreadCount, (count) => {
  if (suggestIslandHandle) {
    if (count <= 0) {
      if (!suggestActionRunning) closeSuggestIsland();
      return;
    }
    suggestIslandHandle.update({ unreadCount: count });
    return;
  }
  if (isMessagesInboxActive.value && count >= UNREAD_DIGEST_MIN) void presentSuggestIsland();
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

.hidden-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
  overflow: hidden;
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
