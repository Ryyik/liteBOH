<template>
  <div class="profile-page" :data-theme="currentTheme">
    <!-- 横屏左栏（电脑 + 平板横屏）：与我的空间共用同一组件与 navItems 单源，
         当前页无对应 tab → current-tab="others" 指示器隐藏；竖屏 / 手机横屏由
         side-rail.css 的媒体查询隐藏，不渲染任何可见内容 -->
    <UserSpaceSideRail
      :nav-items="userSpaceNavItems"
      current-tab="others"
      :has-unread-messages="railUnreadCount > 0"
      :unread-count="railUnreadCount"
      :current-theme="currentTheme"
      :is-logged-in="isLoggedIn"
      @nav-click="handleRailNavClick"
      @action="handleRailAction"
    />
    <UserCenterPageHeader title="" @back="goBack" />
    <input
      type="file"
      ref="avatarInputRef"
      class="hidden-file-input"
      accept="image/*"
      @change="handleAvatarFileChange"
    />

    <div v-if="loading" class="profile-skeleton-wrap" aria-hidden="true">
      <section class="profile-hero-panel" style="border-radius: 20px; overflow: hidden">
        <div
          class="profile-cover-band"
          style="
            height: 148px;
            background: linear-gradient(90deg, #eef2f7 25%, #e6ebf2 50%, #eef2f7 75%);
            background-size: 200% 100%;
          "
        ></div>
        <div class="profile-hero-body" style="padding: 0 24px 18px; margin-top: -44px">
          <div class="profile-hero-avatar">
            <div
              class="apple-avatar skeleton-item"
              style="width: 96px; height: 96px; border-radius: 50%"
            ></div>
          </div>
          <div class="profile-hero-copy" style="padding-top: 48px; gap: 10px">
            <div
              class="skeleton-title skeleton-item"
              style="width: 140px; height: 22px; border-radius: 8px"
            ></div>
            <div
              class="skeleton-line medium skeleton-item"
              style="width: 110px; height: 14px; border-radius: 999px"
            ></div>
            <div
              class="skeleton-line long skeleton-item"
              style="width: 240px; height: 14px; border-radius: 999px"
            ></div>
            <div
              class="skeleton-line short skeleton-item"
              style="width: 88px; height: 32px; border-radius: 999px; margin-top: 6px"
            ></div>
          </div>
        </div>
        <div
          style="
            margin: 0 24px 18px;
            padding-top: 16px;
            border-top: 1px solid rgba(15, 23, 42, 0.06);
            display: flex;
            gap: 12px;
            justify-content: center;
          "
        >
          <span
            class="skeleton-item"
            style="width: 64px; height: 14px; border-radius: 999px"
          ></span>
          <span
            class="skeleton-item"
            style="width: 64px; height: 14px; border-radius: 999px"
          ></span>
          <span
            class="skeleton-item"
            style="width: 64px; height: 14px; border-radius: 999px"
          ></span>
        </div>
      </section>
      <section class="profile-points-card-section" aria-hidden="true" style="opacity: 0.7">
        <div class="profile-points-card-head">
          <span
            class="skeleton-item"
            style="width: 88px; height: 14px; border-radius: 999px"
          ></span>
          <span
            class="skeleton-item"
            style="width: 72px; height: 28px; border-radius: 999px"
          ></span>
        </div>
        <div class="profile-points-card-wrap">
          <div
            class="points-card skeleton-item"
            style="width: 100%; max-width: 420px; aspect-ratio: 8/5; border-radius: 18px"
          ></div>
        </div>
      </section>
      <div class="profile-content-tabs" style="opacity: 0.6; pointer-events: none">
        <span class="profile-content-tab" style="background: var(--surface)"
          ><span
            class="skeleton-item"
            style="width: 40px; height: 12px; border-radius: 999px"
          ></span
        ></span>
        <span class="profile-content-tab" style="background: var(--surface)"
          ><span
            class="skeleton-item"
            style="width: 40px; height: 12px; border-radius: 999px"
          ></span
        ></span>
        <span class="profile-content-tab" style="background: var(--surface)"
          ><span
            class="skeleton-item"
            style="width: 40px; height: 12px; border-radius: 999px"
          ></span
        ></span>
      </div>
      <div class="profile-post-grid">
        <div
          v-for="item in 6"
          :key="`profile-page-loading-${item}`"
          class="profile-post-card skeleton-item"
          style="height: 220px; border-radius: 16px"
        ></div>
      </div>
    </div>

    <div v-else-if="!profile" class="profile-not-found">
      <h2>此账号不存在</h2>
      <p>请尝试搜索其他内容。</p>
    </div>

    <!-- 2026-11-04 硬切审计：整页骨架⇄内容补内容侧淡入 -->
    <div v-else class="profile-home-shell content-swap-in-fade">
      <section class="profile-hero-panel" :data-tier="tierCode || 'free'">
        <div
          class="profile-cover-band"
          :class="{ 'has-background-image': Boolean(profileBannerStyle?.backgroundImage) }"
          :style="profileBannerStyle"
        >
          <span class="profile-cover-glass" aria-hidden="true"></span>
        </div>
        <div class="profile-identity-stack">
          <div class="profile-hero-body">
            <span class="boh-avatar-wrap">
              <div
                class="apple-avatar-wrapper profile-hero-avatar"
                :class="{ clickable: isOwnProfile }"
                @click="isOwnProfile && handleAvatarClick()"
              >
                <div v-if="profile.avatar_url" class="apple-avatar has-avatar">
                  <img :src="profile.avatar_url" alt="头像" class="avatar-img" loading="lazy" />
                </div>
                <div v-else class="apple-avatar">
                  {{ profile.username?.charAt(0)?.toUpperCase?.() || 'U' }}
                </div>
                <div v-if="isOwnProfile && isUploadingAvatar" class="avatar-upload-spinner">
                  <div class="spinner-ring animate-upload-spin"></div>
                </div>
                <div v-if="isOwnProfile && showUploadSuccess" class="avatar-success-overlay">
                  <svg
                    class="success-icon"
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M20 6L9 17l-5-5"
                      stroke="currentColor"
                      stroke-width="3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </div>
                <div v-if="isOwnProfile" class="avatar-edit-overlay">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="white"
                    stroke-width="2"
                  >
                    <path
                      d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
                    />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                </div>
                <span
                  v-if="showProfileOnlineStatus"
                  class="avatar-online-indicator"
                  :class="{ online: isUserOnline(profile) }"
                  :title="formatOnlineStatusTooltip(profile)"
                  aria-hidden="true"
                ></span>
              </div>
              <span
                v-if="ownFrame"
                class="boh-avatar-frame"
                :style="{
                  '--boh-avatar-frame-url': `url(${ownFrame.url})`,
                  '--boh-avatar-frame-scale': String(ownFrame.scale),
                }"
                aria-hidden="true"
              ></span>
            </span>

            <div class="profile-hero-copy">
              <div class="name-row profile-hero-name-row">
                <h1 class="profile-name" :class="nicknameClass">{{ profile.username }}</h1>
                <span
                  v-if="tierCode && tierCode !== 'free'"
                  class="tier-badge"
                  :class="`tier-${tierCode}`"
                  >{{ tierDisplayName }}</span
                >
                <span class="level-badge" :title="`等级 ${levelInfo.level}`"
                  >Lv.{{ levelInfo.level }}</span
                >
              </div>
              <!-- 在线状态（2026-11-05 对齐「我的」：原「@昵称」行删除，
                   它和上一行昵称完全重复；在线状态改为这一行小字，仅访客可见） -->
              <p v-if="showProfileOnlineStatus" class="profile-meta-line">
                <span
                  class="profile-online-dot"
                  :class="{ online: isUserOnline(profile) }"
                  aria-hidden="true"
                ></span>
                <span class="profile-online-text" :class="{ online: isUserOnline(profile) }">{{
                  formatUserOnlineStatus(profile)
                }}</span>
              </p>
              <div class="profile-bio-wrap">
                <p
                  ref="bioRef"
                  class="profile-bio"
                  :class="{ clamped: !bioExpanded, expanded: bioExpanded }"
                >
                  {{
                    profile.bio ||
                    (isOwnProfile ? '点击编辑资料，向大家介绍一下自己吧。' : '还没有介绍。')
                  }}
                </p>
                <button
                  v-if="bioHasOverflow"
                  type="button"
                  class="profile-bio-toggle"
                  @click="toggleBio"
                >
                  {{ bioExpanded ? '收起' : '全文' }}
                </button>
              </div>
              <!-- 统计行（2026-11-05 对齐「我的」：三项纯文本、无圆点无胶囊，
                   顺序 粉丝 → 关注 → 发帖；「积分」删除 —— 积分卡已经承担那个数字） -->
              <div class="profile-stats profile-hero-stats profile-stats-compact">
                <button type="button" class="stat-text" @click="openFollowModal('followers')">
                  <strong class="stat-text-num">{{ followState.followersCount }}</strong>
                  <span class="stat-text-label">粉丝</span>
                </button>
                <button type="button" class="stat-text" @click="openFollowModal('following')">
                  <strong class="stat-text-num">{{ followState.followingCount }}</strong>
                  <span class="stat-text-label">关注</span>
                </button>
                <button type="button" class="stat-text" @click="setActiveTab('posts')">
                  <strong class="stat-text-num">{{ totalPostCount }}</strong>
                  <span class="stat-text-label">发帖</span>
                </button>
              </div>
              <div class="profile-hero-actions">
                <button
                  v-if="isOwnProfile"
                  class="profile-edit-btn profile-edit-btn--primary"
                  @click="openEditModal"
                >
                  编辑资料
                </button>
                <template v-else-if="isLoggedIn">
                  <button
                    class="profile-follow-btn"
                    :class="{
                      'is-following': followState.isFollowing,
                      'is-toggling': followState.toggling,
                    }"
                    :disabled="followState.toggling"
                    @click="handleToggleFollow"
                  >
                    <svg
                      v-if="!followState.isFollowing"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M20 8v6" />
                      <path d="M23 11v2" />
                      <path d="M17 11v2" />
                    </svg>
                    <svg
                      v-else
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                    {{
                      followState.toggling
                        ? '处理中...'
                        : followState.isFollowing
                          ? '已关注'
                          : '关注'
                    }}
                  </button>
                  <button class="profile-message-btn" @click="openImpressionModal">发印象</button>
                </template>
                <button
                  v-else
                  class="profile-follow-btn profile-follow-btn--ghost"
                  @click="authStore.showLoginModal = true"
                >
                  关注
                </button>
                <!-- 活跃轨迹（2026-10-27 与「我的」页同步）：
                     原来是资料卡下面一张常驻热力图卡（约 200px），现在收成这里的一枚
                     次按钮胶囊，完整点阵搬进弹窗。组件与「我的」页共用同一个
                     ActivityHeatmapLauncher —— 弹窗的焦点管理 / 滚动锁 / 暗色桥接只有一份。 -->
                <ActivityHeatmapLauncher
                  :payload="activityHeatmap"
                  :loading="isHeatmapLoading"
                  :is-owner="isOwnProfile"
                />
              </div>
              <!-- 元信息与平台主页（他人空间独有，2026-11-05 由「服务面板」4 行卡片压成两行）：
                   陌生人需要的是「这是谁」，不是一张可点的管理列表。 -->
              <p v-if="profileMetaText" class="profile-meta-line profile-meta-line--foot">
                {{ profileMetaText }}
              </p>
              <p
                v-if="creatorBindings.length"
                class="profile-meta-line profile-meta-line--foot profile-meta-links"
              >
                <button
                  v-for="binding in creatorBindings"
                  :key="binding.key"
                  type="button"
                  class="profile-meta-link"
                  @click="openCreatorBindingHomepage(binding)"
                >
                  {{ binding.label
                  }}<template v-if="isOwnProfile && binding.visibility === 'private'"
                    >（私密）</template
                  >
                </button>
              </p>
            </div>
          </div>
        </div>
      </section>

      <!-- 方块积分卡（2026-11-05 对齐「我的」）：撤白壳、撤标题行、撤说明，
           只留 compact 卡面。访客侧只读（!isOwnProfile 时 interactive 为 false）。 -->
      <section class="profile-points-card-section is-own" aria-label="方块积分卡">
        <div class="profile-points-card-wrap">
          <PointsCard
            :points="pointsCardPoints"
            :username="profile.username || '未命名用户'"
            :tier-label="tierDisplayName || 'BOH'"
            :skin="pointsCardSkin"
            :image-url="pointsCardImageUrl"
            compact
            :interactive="isOwnProfile"
            :title="isOwnProfile ? '点击设置卡面' : '方块积分卡'"
            @click="handlePointsCardClick"
          />
        </div>
      </section>

      <!-- 页签（2026-11-05 对齐「我的」）：无壳左对齐文字 + 计数气泡，
           替掉原来的白壳分段控件（那个样式在私有 CSS 里有三份互相覆盖的定义）。 -->
      <section class="profile-content-panel">
        <div class="profile-content-tabs" role="tablist" aria-label="内容分类">
          <button
            type="button"
            role="tab"
            class="profile-content-tab"
            :class="{ active: activeTab === 'posts' }"
            :aria-selected="activeTab === 'posts'"
            @click="setActiveTab('posts')"
          >
            作品 <span class="profile-content-count">{{ totalPostCount }}</span>
          </button>
          <button
            type="button"
            role="tab"
            class="profile-content-tab"
            :class="{ active: activeTab === 'replies' }"
            :aria-selected="activeTab === 'replies'"
            @click="setActiveTab('replies')"
          >
            回复 <span class="profile-content-count">{{ totalCommentCount ?? 0 }}</span>
          </button>
          <button
            type="button"
            role="tab"
            class="profile-content-tab"
            :class="{ active: activeTab === 'impressions' }"
            :aria-selected="activeTab === 'impressions'"
            @click="setActiveTab('impressions')"
          >
            印象 <span class="profile-content-count">{{ totalImpressionCount ?? 0 }}</span>
          </button>
        </div>

        <div class="tab-content-list">
          <!-- 请求失败的统一出口（2026-11-29 Task 18 返修）：
               ① 三个 tab 共用一份「失败」呈现，不再各抄一遍 EmptyState；
               ② 失败不能吞掉已加载数据 —— 有内容时退化为提示条，只有「这个 tab 一条都没有」
                  才整页空态（brief Interfaces：失败保留上次成功数据并显示重试）；
               ③ 错误卡必须与骨架/空态/内容同属一条分支链。旧写法是独立 `v-if` 插在骨架之后，
                  截断了下面的 `v-else-if` 链 ⇒ 冷加载时「骨架 + 暂无内容」同屏。 -->
          <EmptyState
            v-if="activeTabError && !activeTabHasData"
            class="empty-list-state"
            variant="search"
            :title="activeTabErrorTitle"
            :description="activeTabErrorDetail"
            action-text="重试"
            @action="retryActiveTab"
          />
          <div v-else-if="activeTabError" class="profile-tab-error-banner" role="status">
            <span class="profile-tab-error-banner__text">{{ activeTabErrorDetail }}</span>
            <button type="button" class="profile-tab-error-banner__retry" @click="retryActiveTab">
              重试
            </button>
          </div>

          <div v-if="activeTab === 'posts'" class="posts-list">
            <div
              v-if="isTabLoading.posts && posts.length === 0"
              class="profile-post-grid"
              aria-hidden="true"
            >
              <div
                v-for="item in 4"
                :key="`posts-loading-${item}`"
                class="profile-post-card"
                style="padding: 0; overflow: hidden"
              >
                <div
                  class="profile-skeleton-block"
                  style="height: 160px; background: #eef2f7"
                ></div>
                <div
                  style="padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 10px"
                >
                  <div
                    class="profile-skeleton-block"
                    style="height: 16px; width: 70%; border-radius: 999px"
                  ></div>
                  <div
                    class="profile-skeleton-block"
                    style="height: 12px; width: 90%; border-radius: 999px"
                  ></div>
                  <div
                    class="profile-skeleton-block"
                    style="height: 12px; width: 60%; border-radius: 999px"
                  ></div>
                </div>
              </div>
            </div>
            <EmptyState
              v-else-if="!tabErrors.posts && profileWorkItems.length === 0"
              class="empty-list-state"
              variant="inbox"
              title="暂无发布过的帖子"
              description="发布的帖子和公开的 Cloud+ 笔记会出现在这里。"
              :action-text="isOwnProfile ? '立即发帖' : '去方块社区看看'"
              @action="handleEmptyWorkAction"
            />
            <!-- 2026-11-04 硬切审计：骨架⇄帖子网格补内容侧淡入 -->
            <div v-else class="profile-post-grid content-swap-in">
              <template v-for="(item, index) in profileWorkItems" :key="item.key">
                <article
                  v-if="item.kind === 'note'"
                  class="profile-post-card profile-note-card"
                  :class="[
                    `note-cover-theme-${item.card.coverTheme}`,
                    {
                      'text-only': !item.card.coverImageUrl,
                      'image-post-card-v2': item.card.coverImageUrl,
                    },
                  ]"
                  :style="{ '--post-appear-delay': `${Math.min(index, 8) * 45}ms` }"
                >
                  <div class="profile-post-cover" v-if="item.card.coverImageUrl">
                    <img
                      :src="resolveDbCardImage(item.card.coverImageUrl)"
                      :alt="noteDisplayTitle(item.card)"
                      loading="lazy"
                      decoding="async"
                      :class="{ 'is-loading': !isImageLoaded(`pn-${item.key}`) }"
                      @load="markImageLoaded(`pn-${item.key}`)"
                    />
                  </div>
                  <div v-else class="profile-note-text-cover" aria-hidden="true">
                    <span class="profile-note-cover-kicker">Cloud+ 笔记</span>
                    <strong>{{ noteDisplayTitle(item.card) }}</strong>
                  </div>
                  <div class="profile-post-copy">
                    <h3>{{ noteDisplayTitle(item.card) }}</h3>
                    <p>{{ item.card.summary || '暂无文字预览' }}</p>
                    <div class="profile-post-meta">
                      <span>{{ formatProfilePostDate({ created_at: item.card.dateValue }) }}</span>
                      <span v-if="item.card.imageCount">{{ item.card.imageCount }} 图</span>
                      <span class="profile-note-public-badge">公开笔记</span>
                    </div>
                  </div>
                </article>
                <!-- ⚠️ 这一支的别名必须是 item.post。
                   profileWorkItems 的元素形如 { key, kind: 'post'|'note', date, post?, card? }：
                   kind==='note' 走上一支（item.card），kind==='post' 走这里（item.post）。
                   2026-10-03 之前这一支写的是裸 post 前缀（模板里根本没有 post 这个绑定，
                   唯一叫 post 的 v-for 在「代表作置顶」那段），编译成 _ctx.post 后是 undefined，
                   渲染时先求值 :class 里的 post 图片长度就抛
                   "undefined is not an object (evaluating 'e.post.images')"，
                   表现为打开他人主页整页报错（/profile/:username → ProfileMain）。 -->
                <article
                  v-else
                  class="profile-post-card"
                  :class="{
                    'text-only': !item.post.images?.length,
                    'image-post-card-v2': item.post.images?.length,
                    'has-pin': isShowcasedPost(item.post.id),
                    'has-menu': isOwnProfile,
                  }"
                  :style="{ '--post-appear-delay': `${Math.min(index, 8) * 45}ms` }"
                  @click="navigateToPost(item.post.id)"
                >
                  <!-- 置顶角标：只有被置顶的那几条才有。代表作不再是列表上方独立一栏，
                       就是这里的一张普通帖子卡，只是排在最前（见 profileWorkItems）。 -->
                  <span v-if="isShowcasedPost(item.post.id)" class="profile-post-pin-badge"
                    >置顶</span
                  >
                  <ProfilePostMenu
                    v-if="isOwnProfile"
                    :pinned="isShowcasedPost(item.post.id)"
                    :limit-reached="normalizedShowcaseIds.length >= 3"
                    @toggle="toggleShowcasePost(item.post)"
                    @edit="editPostFromCard(item.post)"
                    @delete="deletePostFromCard(item.post)"
                  />
                  <figure
                    v-if="isHomeCatActive"
                    class="post-card-theme-cat"
                    :class="getPostCardCatVariant(index)"
                    aria-hidden="true"
                  >
                    <img
                      :src="getPostCardCatSrc(item.post, index)"
                      alt=""
                      draggable="false"
                      loading="lazy"
                    />
                  </figure>
                  <figure
                    v-if="isHomeCatActive && shouldShowPostBackgroundCat(item.post, index)"
                    class="post-card-background-cat"
                    aria-hidden="true"
                  >
                    <img
                      :src="getPostBackgroundCatSrc(item.post, index)"
                      alt=""
                      draggable="false"
                      loading="lazy"
                    />
                  </figure>
                  <div class="profile-post-cover" v-if="getProfilePostCover(item.post)">
                    <img
                      :src="getProfilePostCover(item.post)"
                      :alt="item.post.title || '帖子封面'"
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <div class="profile-post-copy">
                    <h3>{{ item.post.title || '无标题' }}</h3>
                    <p>{{ getProfilePostSummary(item.post) }}</p>
                    <div class="profile-post-meta">
                      <span>{{ formatProfilePostDate(item.post) }}</span>
                      <span>{{ item.post.like_count || 0 }}赞</span>
                      <span>{{ item.post.comment_count || 0 }}评</span>
                    </div>
                  </div>
                </article>
              </template>
            </div>
            <div v-if="posts.length > 0 && hasMorePosts" class="list-load-more-wrap">
              <button class="load-more-btn" :disabled="isTabLoading.posts" @click="loadMorePosts">
                {{ isTabLoading.posts ? '加载中...' : '加载更多帖子' }}
              </button>
            </div>
          </div>

          <div v-if="activeTab === 'replies'" class="profile-replies-list">
            <div
              v-if="isTabLoading.replies && comments.length === 0"
              class="profile-feed-skeleton"
              aria-hidden="true"
            >
              <div
                v-for="item in 3"
                :key="`replies-loading-${item}`"
                class="profile-feed-skeleton-item"
              >
                <div class="profile-skeleton-block profile-feed-avatar"></div>
                <div class="profile-feed-skeleton-body">
                  <div class="profile-skeleton-block profile-feed-line name"></div>
                  <div class="profile-skeleton-block profile-feed-line title"></div>
                  <div class="profile-skeleton-block profile-feed-line text"></div>
                  <div class="profile-skeleton-block profile-feed-line short"></div>
                </div>
              </div>
            </div>
            <EmptyState
              v-else-if="!tabErrors.replies && comments.length === 0"
              class="empty-list-state"
              variant="inbox"
              title="暂无回复"
              description="对他人的回复会出现在这里。"
              action-text="去方块社区互动"
              @action="router.push('/user-space?tab=community')"
            />
            <!-- 2026-11-04 硬切审计：骨架⇄回复列表补内容侧淡入 -->
            <div v-else class="replies-list content-swap-in">
              <article v-for="comment in comments" :key="comment.id" class="feed-item reply-item">
                <div class="item-avatar">
                  <div class="avatar-mini">
                    <img
                      v-if="comment.author?.avatar_url"
                      :src="comment.author.avatar_url"
                      alt="avatar"
                      class="avatar-mini-img"
                      loading="lazy"
                      decoding="async"
                    />
                    <span v-else>{{
                      comment.author?.username?.charAt(0)?.toUpperCase?.() || 'U'
                    }}</span>
                  </div>
                </div>
                <div class="item-main">
                  <div class="item-header">
                    <span class="item-author" :class="commentTierMap[comment.author_id]">{{
                      comment.author?.username || '用户'
                    }}</span>
                    <span class="item-handle"
                      >@{{ comment.author?.username || '未知' }} ·
                      {{ formatTime(comment.created_at) }}</span
                    >
                  </div>
                  <div class="replying-to" v-if="comment.post">
                    回复
                    <span class="mention">@{{ comment.post?.author_username || '未知用户' }}</span>
                  </div>
                  <div class="item-text">{{ comment.content }}</div>
                  <div
                    class="quoted-post"
                    v-if="comment.post"
                    @click="navigateToPost(comment.post_id)"
                  >
                    <p class="quoted-text">{{ comment.post.content?.substring(0, 100) }}...</p>
                  </div>
                </div>
              </article>
            </div>
            <div v-if="comments.length > 0 && hasMoreComments" class="list-load-more-wrap">
              <button
                class="load-more-btn"
                :disabled="isTabLoading.replies"
                @click="loadMoreComments"
              >
                {{ isTabLoading.replies ? '加载中...' : '加载更多回复' }}
              </button>
            </div>
          </div>

          <div v-if="activeTab === 'impressions'" class="impressions-list-tab">
            <div
              v-if="isTabLoading.impressions && impressions.length === 0"
              class="profile-feed-skeleton"
              aria-hidden="true"
            >
              <div
                v-for="item in 3"
                :key="`impression-loading-${item}`"
                class="profile-feed-skeleton-item"
              >
                <div class="profile-skeleton-block profile-feed-line name"></div>
                <div class="profile-skeleton-block profile-feed-line text"></div>
                <div class="profile-skeleton-block profile-feed-line short"></div>
              </div>
            </div>
            <div v-if="!isOwnProfile && isLoggedIn" class="add-impression-section">
              <textarea
                v-model="newImpressionContent"
                placeholder="写下你对 TA 的印象..."
                rows="3"
                maxlength="100"
              ></textarea>
              <div class="add-imp-actions">
                <span class="char-hint">{{ newImpressionContent.length }}/100</span>
                <button
                  class="submit-imp-btn"
                  :disabled="!newImpressionContent.trim() || submittingImpression"
                  @click="handleSubmitImpression"
                >
                  {{ submittingImpression ? '发布中...' : '发布印象' }}
                </button>
              </div>
            </div>
            <!-- 失败呈现走 tab-content-list 顶部的统一出口；这里只保留空态，
                 并且必须同时带「不在加载 / 没有错误」守卫，避免与骨架或错误卡同屏 -->
            <EmptyState
              v-if="!isTabLoading.impressions && !tabErrors.impressions && impressions.length === 0"
              class="empty-list-state"
              variant="inbox"
              title="暂无他人印象"
              :description="`关于 ${profile.username} 的印象会出现在这里。`"
            />
            <div v-if="impressions.length > 0" class="impressions-wall-profile">
              <div
                v-for="(imp, index) in impressions"
                :key="imp.id"
                class="impression-card-profile"
                :style="{ '--stagger-delay': `${Math.min(index, 8) * 55}ms` }"
              >
                <span class="imp-quote-mark" aria-hidden="true">"</span>
                <p class="imp-text">{{ imp.content }}</p>
                <div class="imp-footer">
                  <span class="imp-author-chip" @click="goToProfileRoute(imp.author?.username)">
                    <span class="imp-avatar" aria-hidden="true">
                      <img
                        v-if="getAvatarUrl(imp.author?.avatar_url, 'sm')"
                        :src="getAvatarUrl(imp.author?.avatar_url, 'sm')"
                        :alt="`${imp.author?.username || '匿名'} 的头像`"
                        loading="lazy"
                        decoding="async"
                      />
                      <i v-else>{{ (imp.author?.username || '匿').charAt(0).toUpperCase() }}</i>
                    </span>
                    <span class="imp-author-meta">
                      <span class="imp-author" :class="impressionTierMap[imp.author_id]"
                        >@{{ imp.author?.username || '匿名' }}</span
                      >
                      <span class="imp-date">{{ formatTime(imp.created_at) }}</span>
                    </span>
                  </span>
                  <button
                    v-if="canDeleteImpression(imp)"
                    class="delete-imp-btn"
                    aria-label="删除这条印象"
                    @click="handleDeleteImpression(imp)"
                  >
                    <Trash2 :size="14" :stroke-width="2" />
                  </button>
                </div>
              </div>
            </div>
            <div v-if="impressions.length > 0 && hasMoreImpressions" class="list-load-more-wrap">
              <button
                class="load-more-btn"
                :disabled="isTabLoading.impressions"
                @click="loadMoreImpressions"
              >
                {{ isTabLoading.impressions ? '加载中...' : '加载更多印象' }}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <ProfileEditModal
      :show="showEditModal"
      :profile="profile"
      :saving="saving"
      @close="showEditModal = false"
      @save="handleSaveProfile"
      @avatar-click="handleAvatarClick"
      @show-alert="(type, title, message) => showAlert(type, title, message)"
    />

    <CommonAlertModal
      v-model:visible="alertState.visible"
      :type="alertState.type"
      :title="alertState.title"
      :message="alertState.message"
    />

    <AvatarCropModal
      v-model:visible="showCropModal"
      @update:visible="handleCropVisibilityChange"
      :image-src="cropImageSrc"
      :loading="isProcessingCrop"
      @confirm="handleCropConfirm"
    />

    <PostCreateModal
      :show="showPostModal"
      :submitting="isSubmittingPost"
      @close="showPostModal = false"
      @submit="handleCreatePost"
    />

    <FollowListModal
      :show="followModal.show"
      :title="followModal.type === 'followers' ? '粉丝' : '关注'"
      :users="followModal.users"
      :loading="followModal.loading"
      :loading-more="followModal.loadingMore"
      :has-more="followModal.hasMore"
      :empty-text="followModal.type === 'followers' ? '暂无粉丝' : '暂未关注任何人'"
      @close="followModal.show = false"
      @load-more="handleFollowListLoadMore"
    />
  </div>
</template>

<script setup>
/* 横屏左右分栏的页面级规则（他人空间段落，body.page-userprofile 前缀）。与
   UserSpaceMain / Home / 博莱克 / Cloud+ / Shop 共用同一份真源，判据单源。
   ⚠️ 必须用 JS import，不能写 `<style src>`：同一份 CSS 只要同时存在「JS import」
   与「<style src>」两种引入形态，CSS 去重后 vite-plugin-pwa 的 buildEnd 会拿到
   undefined descriptor（`reading 'scoped'`）随机崩构建 —— 2026-11-17 CI run 44039482216 复现。
   ⚠️ 非 scoped 是必须的：规则按 body 级 page class 命中，scoped 的 data-v 会把它废掉。 */
import '@/views/user-center/UserSpace/styles/landscape-rail.css';
import { ref, computed, onMounted, onUnmounted, reactive, watch, nextTick } from 'vue';
import { useImageLoaded } from '@/composables/useImageLoaded.js';

/* 笔记封面淡入记账（2026-11-04 硬切审计 P0-4，机制单源 useImageLoaded） */
const { isImageLoaded, markImageLoaded } = useImageLoaded();
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { logoutAndReload } from '@/utils/logout-and-reload.js';
import { storeToRefs } from 'pinia';
import { useUserTier } from '@/composables/useUserTier.js';
import { isForumLandscape } from '@/utils/forum-viewport.js';
import { openForumPost } from '@/composables/usePostDetailModal.js';
import { resolveFrameForAuthor } from '@/composables/useAvatarFrame.js';
import { useTierMap } from '@/composables/useTierMap.js';
import { PLAN_DISPLAY_NAMES } from '@/utils/subscription-benefits.js';
import UserSpaceSideRail from '@/views/user-center/UserSpace/components/UserSpaceSideRail.vue';
import { userSpaceNavItems } from '@/views/user-center/UserSpace/composables/useUserSpaceTabs.js';
import { ensureNotificationStore, getNotificationStoreRef } from '@/stores/notification-loader';

const authStore = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(authStore);
const { updateUserProfile } = authStore;
import UserCenterPageHeader from '@/components/UserCenterPageHeader.vue';
import CommonAlertModal from '@/components/CommonAlertModal.vue';
import AvatarCropModal from '@/components/AvatarCropModal.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import { Trash2 } from 'lucide-vue-next';
import { getAvatarUrl } from '@/utils/avatar.js';
import { readAvatarImage } from '@/utils/avatar-file-read.js';
import ProfileEditModal from './components/ProfileEditModal.vue';
import PostCreateModal from './components/PostCreateModal.vue';
import PointsCard from '@/views/user-center/UserSpace/components/PointsCard.vue';
import ProfilePostMenu from '@/views/user-center/UserSpace/components/ProfilePostMenu.vue';
import ActivityHeatmapLauncher from '@/views/user-center/UserSpace/components/ActivityHeatmapLauncher.vue';
import { supabase } from '@/utils/supabase-client.js';
import {
  prepareAvatarUpload,
  uploadAvatarFile,
  removeAvatarByUrl,
} from '@/utils/api/avatar-storage.js';
import {
  getProfileByUsername,
  getPostsByUsername,
  getPostsByIds,
  getCommentsByUsername,
  getCommentsCountByUsername,
  getUserImpressions,
  getUserImpressionsCount,
  addUserImpression,
  deleteUserImpression,
  updateProfileAvatar,
  followUser,
  unfollowUser,
  isFollowing,
  getFollowCounts,
  getFollowers,
  getFollowing,
} from '@/utils/api/profile-api.js';
import { createPost, deletePost } from '@/utils/api/forum-api.js';
import { getCloudinaryDisplayUrl } from '@/utils/cloudinary-client.js';
import { listUserPublicCloudEntries } from '@/utils/api/boh-cloud-api.js';
import { buildCloudNoteWorkCard } from '@/utils/cloud-note-cover.js';
import { cloudEntryDefaultTitle } from '@/utils/boh-cloud-content.js';
import { resolveDbCardImage } from '@/utils/db-image-url.js';
import { themeManager } from '@/utils/theme-manager.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';
import {
  getPostBackgroundCatSrc,
  getPostCardCatSrc,
  getPostCardCatVariant,
  shouldShowPostBackgroundCat,
} from '@/utils/home-cat-post.js';
import { formatSmartTime } from '@/utils/time.js';
import { getLevelInfo } from '@/utils/xp.js';
import { useUserOnlineStatus } from '@/views/user-center/UserSpace/composables/useUserOnlineStatus.js';
import {
  buildCreatorPlatformJumpUrl,
  CREATOR_PLATFORM_KEYS,
  creatorPlatformsMeta,
  normalizeCreatorPlatformIds,
} from './creatorPlatforms.js';
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';
import FollowListModal from '@/components/FollowListModal.vue';

const router = useRouter();
const route = useRoute();
const goBack = () => {
  const from = route.query.from;
  if (from === 'community') {
    router.push('/user-space?tab=community');
  } else if (from === 'forum') {
    router.push('/forum');
  } else if (from === 'profile' || from === 'post-detail') {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push('/user-space?tab=community');
    }
  } else {
    router.push('/user-space?tab=community');
  }
};
const dialog = useConfirmDialog();
const CREATOR_VISIBILITY_VALUES = new Set(['public', 'private']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const normalizeCreatorPlatformVisibility = (raw, availableKeys = CREATOR_PLATFORM_KEYS) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const normalized = {};
  const keySet = new Set(availableKeys);
  for (const key of CREATOR_PLATFORM_KEYS) {
    if (!keySet.has(key)) continue;
    const value = String(raw[key] || '')
      .trim()
      .toLowerCase();
    normalized[key] = CREATOR_VISIBILITY_VALUES.has(value) ? value : 'public';
  }
  return normalized;
};

const normalizeCreatorPlatformOrder = (raw, availableKeys = CREATOR_PLATFORM_KEYS) => {
  const list = Array.isArray(raw) ? raw : [];
  const keySet = new Set(availableKeys);
  const seen = new Set();
  const normalized = [];

  for (const item of list) {
    const key = String(item || '').trim();
    if (!CREATOR_PLATFORM_KEYS.includes(key)) continue;
    if (!keySet.has(key) || seen.has(key)) continue;
    seen.add(key);
    normalized.push(key);
  }

  for (const key of CREATOR_PLATFORM_KEYS) {
    if (!keySet.has(key) || seen.has(key)) continue;
    seen.add(key);
    normalized.push(key);
  }
  return normalized;
};

const normalizeShowcasePostIds = (raw) => {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const ids = [];
  for (const item of list) {
    const id = String(item || '').trim();
    if (!id || seen.has(id) || !UUID_REGEX.test(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= 3) break;
  }
  return ids;
};

const fetchedProfile = ref(null);
const ownProfileSnapshot = ref({
  username: '',
  bio: '',
  avatar_url: '',
  join_date: '',
  points: 0,
  birth_month: '',
  birth_day: '',
  experience: 0,
  tags: [],
  is_boh_creator: false,
  creator_platform_ids: {},
  creator_platform_visibility: {},
  creator_platform_order: [],
  showcase_post_ids: [],
  profile_background_url: '',
  id: '',
});
const profileFetchVersion = ref(0);
const PROFILE_PAGE_SIZE = 15;
const PROFILE_SYNC_MIN_INTERVAL_MS = 1200;
let lastProfileSyncAt = 0;
let profileFetchInflight = null;
let profileFetchInflightUsername = '';

const posts = ref([]);
const totalPostCount = ref(0);
/* 回复 / 印象的**服务端总数**（2026-11-15 修）。
   原先 tab 上显示的是 `comments.length` / `impressions.length` —— 那是「已加载的那一页」，
   而 ensureActiveTabData() 只加载当前 tab ⇒ 别人的空间刚打开时回复恒显示 0，
   点开回复 tab 后才变成 20（首屏 20 条），两个读数都不对。
   null = 还没取回来，模板按 0 渲染（面板整体在 loading 之后才挂载，实际看不到 0）。 */
const totalCommentCount = ref(null);
const totalImpressionCount = ref(null);
const comments = ref([]);
const impressions = ref([]);
const loading = ref(true);
const activeTab = ref('posts');
const isTabLoading = reactive({
  posts: false,
  replies: false,
  impressions: false,
});
const tabErrors = reactive({
  posts: '',
  replies: '',
  impressions: '',
});
const tabLoaded = reactive({
  posts: false,
  replies: false,
  impressions: false,
});
/** 活跃热力图原始 payload（RPC 返回值）；未就绪时保持 null，组件内部退化成空态 */
const activityHeatmap = ref(null);
const isHeatmapLoading = ref(false);
const postsPage = ref(1);
const commentsPage = ref(1);
const impressionsPage = ref(1);
const hasMorePosts = ref(true);
const hasMoreComments = ref(true);
const hasMoreImpressions = ref(true);

/* ===== 请求失败态的单一出口（2026-11-29 Task 18 返修）=====
   三个 tab 的失败呈现共用这三条 computed + 一个重试入口，避免「每个 tab 各写一份
   错误 EmptyState 且条件写法各不相同」。判据也收敛成一句话：
   「有数据」⇒ 内容照旧渲染（失败只加提示条）；「没数据且有错误」⇒ 整页错误卡；
   其余（加载中 / 真空）由各 tab 自己的骨架与空态分支负责。 */
const TAB_ERROR_TITLES = {
  posts: '作品加载失败',
  replies: '回复加载失败',
  impressions: '印象加载失败',
};

const activeTabHasData = computed(() => {
  // posts tab 的渲染源是 profileWorkItems（帖子 + 置顶补拉 + 公开 Cloud+ 笔记），
  // 判据必须比同一个源：只比 posts 会让「帖子请求失败(posts=0) 但云笔记还在」时
  // 整页「作品加载失败」卡与内容网格同屏。replies / impressions 各自的渲染源
  // 就是 comments / impressions，判据无需再转一层。
  if (activeTab.value === 'posts') return profileWorkItems.value.length > 0;
  if (activeTab.value === 'replies') return comments.value.length > 0;
  return impressions.value.length > 0;
});
const activeTabError = computed(() => tabErrors[activeTab.value] || '');
const activeTabErrorTitle = computed(() => TAB_ERROR_TITLES[activeTab.value] || '加载失败');
/* error.message 在这里落地消费（此前存了却没任何消费者）：
   有具体原因就显示原因，没有就退回通用文案。 */
const activeTabErrorDetail = computed(() => activeTabError.value || '加载失败，点击重试。');
const retryActiveTab = () => {
  if (activeTab.value === 'posts') return loadPostsPage({ reset: true });
  if (activeTab.value === 'replies') return loadCommentsPage({ reset: true });
  return loadImpressionsPage({ reset: true });
};

const isOwnProfile = computed(() => {
  return isLoggedIn.value && userInfo.value.username === route.params.username;
});

const profile = computed(() => {
  return isOwnProfile.value ? ownProfileSnapshot.value : fetchedProfile.value;
});

// 主页大头像佩戴框：自己走本地佩戴状态（即换即见）；他人走 profiles.avatar_frame_url 数据反查
const ownFrame = computed(() =>
  isOwnProfile.value
    ? resolveFrameForAuthor('', userInfo.value?.id)
    : resolveFrameForAuthor(profile.value?.avatar_frame_url, profile.value?.id),
);

const { fetchUserTier, fetchUserTiersBatch, getNicknameClass, getUserTierCode } = useUserTier();
const nicknameClass = ref('');
const tierCode = ref('');
const tierDisplayName = computed(() => PLAN_DISPLAY_NAMES[tierCode.value] || '');
const pointsCardPoints = computed(() =>
  isOwnProfile.value ? Number(userInfo.value.points || 0) : Number(profile.value?.points || 0),
);
const pointsCardSkin = computed(() => {
  const raw = isOwnProfile.value
    ? userInfo.value.pointsCardSkin
    : profile.value?.points_card_skin || profile.value?.pointsCardSkin;
  return ['blank', 'cats', 'custom'].includes(String(raw)) ? String(raw) : 'blank';
});
const pointsCardImageUrl = computed(() => {
  const raw = isOwnProfile.value
    ? userInfo.value.pointsCardImageUrl
    : profile.value?.points_card_image_url || profile.value?.pointsCardImageUrl;
  return String(raw || '').trim();
});
const handlePointsCardClick = () => {
  if (isOwnProfile.value) {
    router.push('/user-space?tab=assets');
  }
};
watch(
  () => profile.value?.id,
  async (id) => {
    if (id) {
      await fetchUserTier(id);
      nicknameClass.value = getNicknameClass(id);
      tierCode.value = getUserTierCode(id);
    } else {
      nicknameClass.value = '';
      tierCode.value = '';
    }
  },
  { immediate: true },
);

const commentTierMap = useTierMap(
  () => {
    const ids = new Set();
    (comments.value || []).forEach((c) => {
      if (c?.author_id) ids.add(c.author_id);
    });
    return [...ids];
  },
  getNicknameClass,
  fetchUserTier,
  fetchUserTiersBatch,
);

const impressionTierMap = useTierMap(
  () => {
    const ids = new Set();
    (impressions.value || []).forEach((imp) => {
      if (imp?.author_id) ids.add(imp.author_id);
    });
    return [...ids];
  },
  getNicknameClass,
  fetchUserTier,
  fetchUserTiersBatch,
);

const profileBannerStyle = computed(() => {
  const url = profile.value?.profile_background_url;
  if (!url) return {};
  const displayUrl = getCloudinaryDisplayUrl(url);
  if (!displayUrl) return {};
  return {
    backgroundImage: `url("${displayUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  };
});

const creatorBindings = computed(() => {
  const normalized = normalizeCreatorPlatformIds(profile.value?.creator_platform_ids);
  const normalizedVisibility = normalizeCreatorPlatformVisibility(
    profile.value?.creator_platform_visibility,
    Object.keys(normalized),
  );
  const normalizedOrder = normalizeCreatorPlatformOrder(
    profile.value?.creator_platform_order,
    Object.keys(normalized),
  );

  const ordered = normalizedOrder
    .map((key) => creatorPlatformsMeta.find((platform) => platform.key === key))
    .filter(Boolean);
  return creatorPlatformsMeta
    .filter((platform) => normalized[platform.key])
    .map((platform) => ({
      key: platform.key,
      label: platform.label,
      id: normalized[platform.key],
      visibility: normalizedVisibility[platform.key] || 'public',
    }))
    .sort((a, b) => {
      const indexA = ordered.findIndex((item) => item.key === a.key);
      const indexB = ordered.findIndex((item) => item.key === b.key);
      return indexA - indexB;
    })
    .filter((binding) => isOwnProfile.value || binding.visibility === 'public');
});

const formatTime = formatSmartTime;

const normalizeProfileText = (value, fallback = '') => {
  const safeValue = String(value || '').trim();
  return safeValue || fallback;
};

const getProfilePostCover = (post = {}) => {
  const cover = String(post.cover_image_url || '').trim();
  if (cover) return cover;
  const images = Array.isArray(post.images) ? post.images : [];
  const firstImage = images[0] || null;
  return String(firstImage?.url || firstImage?.originalUrl || '').trim();
};

const getProfilePostSummary = (post = {}) => {
  const body = normalizeProfileText(post.content || post.body, '');
  return body.length > 88 ? `${body.slice(0, 88)}...` : body || '暂无正文';
};

const formatProfilePostDate = (post = {}) => {
  const rawDate = post.created_at || post.createdAt || post.published_at || post.updated_at || '';
  if (!rawDate) return '刚刚';
  const date = new Date(rawDate);
  if (Number.isNaN(date.getTime())) return String(rawDate).slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}.${month}.${day}`;
};

// 等级信息计算
const levelInfo = computed(() => getLevelInfo(profile.value.experience || 0));

/* 副信息行（2026-11-05）：替代原「服务面板」那四行白色卡片。
   陌生人只想知道「这是谁」—— 加入时间 / 方块年龄 / 生日各取一段，用 · 连接；
   平台主页单独一行（可点，带私密标注），因为它是社交导流而不是身份信息。 */
const profileMetaText = computed(() => {
  const p = profile.value;
  if (!p) return '';
  const parts = [];
  if (p.join_date) {
    parts.push(`${formatDate(p.join_date)} 加入`);
    parts.push(`方块 ${calculateBlockAge(p.join_date)} 天`);
  }
  if (p.birth_month && p.birth_day) parts.push(`${p.birth_month}月${p.birth_day}日 生日`);
  return parts.join(' · ');
});

const normalizedShowcaseIds = computed(() =>
  normalizeShowcasePostIds(profile.value?.showcase_post_ids),
);
const showcasePostsById = computed(() => {
  const map = new Map();
  for (const post of showcasePostsFetched.value) {
    if (!post?.id) continue;
    map.set(post.id, post);
  }
  for (const post of posts.value) {
    if (!post?.id) continue;
    map.set(post.id, post);
  }
  return map;
});
const showcasePostsOrdered = computed(() =>
  normalizedShowcaseIds.value.map((id) => showcasePostsById.value.get(id)).filter(Boolean),
);
const showcasePosts = computed(() => showcasePostsOrdered.value);

const bioRef = ref(null);
const bioExpanded = ref(false);
const bioHasOverflow = ref(false);

const toggleBio = () => {
  bioExpanded.value = !bioExpanded.value;
};

// 印象墙相关
const newImpressionContent = ref('');
const submittingImpression = ref(false);

// 发帖相关
const showPostModal = ref(false);
const isSubmittingPost = ref(false);

const handleEmptyWorkAction = () => {
  if (isOwnProfile.value) showPostModal.value = true;
  else router.push('/user-space?tab=community');
};

const showEditModal = ref(false);
const showcasePostsFetched = ref([]);
const saving = ref(false);
const avatarInputRef = ref(null);
const showCropModal = ref(false);
const resumeEditAfterCrop = ref(false);
const cropImageSrc = ref('');
const isProcessingCrop = ref(false);
const isUploadingAvatar = ref(false);
const showUploadSuccess = ref(false);

const alertState = reactive({
  visible: false,
  type: 'success',
  title: '',
  message: '',
});

const currentTheme = ref(themeManager.getTheme());
const currentThemePreference = ref(themeManager.getPreference?.() || currentTheme.value);
const isHomeCatActive = computed(
  () => isHomeCatTheme(currentTheme.value) || isHomeCatTheme(currentThemePreference.value),
);

const onThemeChanged = (event) => {
  currentTheme.value = event.detail.theme;
  currentThemePreference.value = themeManager.getPreference?.() || currentTheme.value;
};

/* ---------- 横屏左栏（他人空间同体系分栏，2026-09-19） ----------
   复用 UserSpaceSideRail + landscape-rail.css 的同一套横屏档。
   当前页不属于五个 tab → current-tab 传 'others'，指示器自动隐藏（无高亮）。
   可见性仍由 side-rail.css 的媒体查询决定，竖屏 / 手机横屏零副作用。 */
const railNotificationStore = getNotificationStoreRef();
const railUnreadCount = computed(() => railNotificationStore.value?.unreadCount || 0);

const handleRailNavClick = (itemId) => {
  // 他人空间没有 tab 容器：左栏主导航语义 = 回到我的空间对应 tab。
  // 2026-09-22 起 items 来自全站单源（@/config/bottom-nav），其中「方块」是跨模块导航
  // （回首页论坛），不能再拼成 ?tab=blocks —— 一律按 item.route 跳。
  const item = userSpaceNavItems.find((entry) => entry.id === itemId);
  if (!item) return;
  router.push(item.route);
};

const handleRailAction = async (actionId) => {
  switch (actionId) {
    case 'compose':
      // 发布的宿主是论坛，而论坛 2026-09-22 起挂在首页 → 带意图跳到首页论坛区，
      // 由首页把 ?compose=1 转交给 ForumMain（他人空间没有论坛实例）
      router.push({ path: '/', query: { view: 'latest', [actionId]: '1' } });
      break;
    case 'assets':
      /* 2026-10-26：左栏便捷区全站收敛为「发布 / 资产」。他人空间没有资产页，
         资产是全局个人入口 ⇒ 直接跳「我」页的资产 tab（与其它宿主同一条落点）。 */
      router.push('/user-space?tab=assets');
      break;
    case 'theme':
      // applyTheme 内部派发 theme-changed，onThemeChanged 已监听并同步 ref
      themeManager.toggle();
      break;
    case 'home':
      router.push('/');
      break;
    case 'logout':
      // 等 logout 落定后整页重载（原实现 fire-and-forget + push，页面数据不重建）
      await logoutAndReload(authStore);
      break;
    default:
      break;
  }
};

const { isUserOnline, formatUserOnlineStatus, formatOnlineStatusTooltip } = useUserOnlineStatus();

/* 「隐藏在线状态」是**双向契约**（设置页文案：他人看不到你的，你也看不到他人的）。
   下面两处在线状态（头像指示点 / 昵称下小字）统一走这里：
   - 被查看者自己开了隐身 → 不展示；
   - 查看者自己开了隐身 → 同样不展示他人的在线状态。 */
const viewerHideOnlineStatus = computed(() => Boolean(authStore.userInfo?.hideOnlineStatus));
const showProfileOnlineStatus = computed(
  () =>
    !isOwnProfile.value &&
    Boolean(profile.value?.last_active_at) &&
    !profile.value?.hide_online_status &&
    !profile.value?.hideOnlineStatus &&
    !viewerHideOnlineStatus.value,
);

const followState = reactive({
  isFollowing: false,
  followersCount: 0,
  followingCount: 0,
  toggling: false,
  loaded: false,
});

const loadFollowState = async (profileUserId) => {
  if (!profileUserId) return;
  try {
    const countsRes = await getFollowCounts(profileUserId);
    if (countsRes.ok !== false) {
      followState.followersCount = countsRes.data?.followersCount ?? 0;
      followState.followingCount = countsRes.data?.followingCount ?? 0;
    }

    if (isLoggedIn.value && !isOwnProfile.value) {
      const following = await isFollowing(userInfo.value.id, profileUserId);
      followState.isFollowing = Boolean(following.data ?? following);
    }
    followState.loaded = true;
  } catch {
    followState.loaded = true;
  }
};

const handleToggleFollow = async () => {
  if (!isLoggedIn.value || !profile.value?.id || followState.toggling) return;
  followState.toggling = true;
  try {
    if (followState.isFollowing) {
      const res = await unfollowUser(userInfo.value.id, profile.value.id);
      if (res.ok) {
        followState.isFollowing = false;
        followState.followersCount = Math.max(0, followState.followersCount - 1);
      } else if (res.error?.code !== 'ALREADY_FOLLOWING') {
        showAlert('error', '取消失败', res.error?.message || '请稍后重试');
      }
    } else {
      const res = await followUser(userInfo.value.id, profile.value.id);
      if (res.ok) {
        followState.isFollowing = true;
        followState.followersCount += 1;
      } else if (res.error?.code !== 'ALREADY_FOLLOWING') {
        showAlert('error', '关注失败', res.error?.message || '请稍后重试');
      }
    }
  } catch {
    showAlert('error', '操作失败', '网络异常，请稍后重试');
  } finally {
    followState.toggling = false;
  }
};

// Follow List Modal
const followModal = reactive({
  show: false,
  type: 'followers',
  users: [],
  loading: false,
  loadingMore: false,
  hasMore: false,
  page: 1,
});

let shareCopyTimer = null;
let likePulseTimers = {};
let likeSubmitTimers = {};

const openFollowModal = async (type) => {
  const profileId = profile.value?.id;
  if (!profileId) return;
  followModal.type = type;
  followModal.show = true;
  followModal.users = [];
  followModal.page = 1;
  followModal.hasMore = false;
  await loadFollowListPage({ reset: true });
};

const loadFollowListPage = async ({ reset = false } = {}) => {
  const profileId = profile.value?.id;
  if (!profileId) return;
  if (reset) {
    followModal.loading = true;
  } else {
    followModal.loadingMore = true;
  }
  try {
    const pageToLoad = reset ? 1 : followModal.page;
    const loadFn = followModal.type === 'followers' ? getFollowers : getFollowing;
    const res = await loadFn(profileId, { page: pageToLoad, pageSize: 20 });
    const incoming = res.error ? [] : res.data || [];
    if (reset) {
      followModal.users = incoming;
    } else {
      followModal.users = [...followModal.users, ...incoming];
    }
    followModal.hasMore = incoming.length === 20;
    followModal.page = pageToLoad + 1;
  } catch {
    if (reset) followModal.users = [];
  } finally {
    followModal.loading = false;
    followModal.loadingMore = false;
  }
};

const handleFollowListLoadMore = () => {
  loadFollowListPage();
};

const syncOwnProfileSnapshot = () => {
  ownProfileSnapshot.value = {
    username: userInfo.value.username,
    bio: userInfo.value.bio || '',
    avatar_url: userInfo.value.avatarUrl || '',
    join_date: userInfo.value.joinDate || '',
    points: userInfo.value.points || 0,
    birth_month: userInfo.value.birthMonth || '',
    birth_day: userInfo.value.birthDay || '',
    experience: userInfo.value.experience || 0,
    tags: userInfo.value.tags || [],
    is_boh_creator: Boolean(userInfo.value.isBohCreator),
    creator_platform_ids: normalizeCreatorPlatformIds(userInfo.value.creatorPlatformIds),
    creator_platform_visibility: normalizeCreatorPlatformVisibility(
      userInfo.value.creatorPlatformVisibility,
      Object.keys(normalizeCreatorPlatformIds(userInfo.value.creatorPlatformIds)),
    ),
    creator_platform_order: normalizeCreatorPlatformOrder(
      userInfo.value.creatorPlatformOrder,
      Object.keys(normalizeCreatorPlatformIds(userInfo.value.creatorPlatformIds)),
    ),
    showcase_post_ids: normalizeShowcasePostIds(userInfo.value.showcasePostIds),
    profile_background_url: userInfo.value.profileBackgroundUrl || '',
    profile_background_public_id: userInfo.value.profileBackgroundPublicId || '',
    points_card_skin: userInfo.value.pointsCardSkin || 'blank',
    points_card_image_url: userInfo.value.pointsCardImageUrl || '',
    points_card_image_public_id: userInfo.value.pointsCardImagePublicId || '',
    id: userInfo.value.id,
  };
};

watch(
  () => [
    userInfo.value.id,
    userInfo.value.username,
    userInfo.value.bio,
    userInfo.value.avatarUrl,
    userInfo.value.joinDate,
    userInfo.value.points,
    userInfo.value.birthMonth,
    userInfo.value.birthDay,
    userInfo.value.experience,
    JSON.stringify(userInfo.value.tags || []),
    Boolean(userInfo.value.isBohCreator),
    JSON.stringify(userInfo.value.creatorPlatformIds || {}),
    JSON.stringify(userInfo.value.creatorPlatformVisibility || {}),
    JSON.stringify(userInfo.value.creatorPlatformOrder || []),
    JSON.stringify(userInfo.value.showcasePostIds || []),
    userInfo.value.profileBackgroundUrl,
    userInfo.value.pointsCardSkin,
    userInfo.value.pointsCardImageUrl,
    userInfo.value.pointsCardImagePublicId,
  ],
  syncOwnProfileSnapshot,
  { immediate: true },
);

const mergeUniqueById = (baseList, appendList) => {
  const seen = new Set();
  const merged = [];
  for (const item of [...baseList, ...appendList]) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
};

const resetPagingState = () => {
  postsPage.value = 1;
  commentsPage.value = 1;
  impressionsPage.value = 1;
  hasMorePosts.value = true;
  hasMoreComments.value = true;
  hasMoreImpressions.value = true;
  tabLoaded.posts = false;
  tabLoaded.replies = false;
  tabLoaded.impressions = false;
  isTabLoading.posts = false;
  isTabLoading.replies = false;
  isTabLoading.impressions = false;
  tabErrors.posts = '';
  tabErrors.replies = '';
  tabErrors.impressions = '';
};

const resetProfileCollections = () => {
  fetchedProfile.value = null;
  posts.value = [];
  comments.value = [];
  impressions.value = [];
  // 三个计数一并清空：否则从 A 的空间切到 B 的空间时，tab 上会短暂沿用 A 的数字
  totalPostCount.value = 0;
  totalCommentCount.value = null;
  totalImpressionCount.value = null;
  showcasePostsFetched.value = [];
  activityHeatmap.value = null;
  isHeatmapLoading.value = false;
  publicCloudNotes.value = [];
  resetPagingState();
};

/**
 * 公开笔记（Cloud+ entries, visibility='public'）：进主页作品流，访客可读。
 * 依赖 2026092901 迁移的公开读 RLS；未部署时访客查询被拒 → 按空列表降级。
 * 这里只做展示（管理唯一落点在「我」页作品格），所以不接管理动作。
 */
const publicCloudNotes = ref([]);

const loadPublicCloudNotes = async (targetUserId, fetchVersion = profileFetchVersion.value) => {
  const safeUserId = String(targetUserId || '').trim();
  if (!safeUserId) {
    if (fetchVersion === profileFetchVersion.value) publicCloudNotes.value = [];
    return;
  }

  const result = await listUserPublicCloudEntries(safeUserId, { limit: 120 });
  if (fetchVersion !== profileFetchVersion.value) return;
  publicCloudNotes.value = result.ok && Array.isArray(result.data) ? result.data : [];
};

const noteDisplayTitle = (card = {}) =>
  String(card.title || '').trim() || cloudEntryDefaultTitle(card.entry);

// 主页作品流 = 帖子 + 公开笔记，按时间混排（公开内容唯一出口：作品格）
const profileWorkItems = computed(() => {
  const postItems = (posts.value || []).map((post) => ({
    key: `post-${post.id}`,
    kind: 'post',
    date: String(post.created_at || post.published_at || post.updated_at || ''),
    post,
  }));

  // 置顶帖可能不在已加载的那一页：loadShowcasePostsForProfile 已按 id 补拉，
  // 这里把补拉到的对象并进列表 —— 否则「置顶」的帖子要翻到后面几页才看得见。
  const knownIds = new Set(postItems.map((item) => String(item.post.id)));
  for (const post of showcasePosts.value) {
    const id = String(post?.id ?? '');
    if (!id || knownIds.has(id)) continue;
    knownIds.add(id);
    postItems.push({
      key: `post-${id}`,
      kind: 'post',
      date: String(post.created_at || post.published_at || post.updated_at || ''),
      post,
    });
  }

  const noteItems = (publicCloudNotes.value || [])
    .map((entry) => buildCloudNoteWorkCard(entry))
    .filter(Boolean)
    .map((card) => ({
      key: `note-${card.id}`,
      kind: 'note',
      date: card.dateValue,
      card,
    }));

  // 置顶排最前（按 showcase 里的顺序），其余按时间倒序。
  const pinOrder = new Map(normalizedShowcaseIds.value.map((id, index) => [id, index]));
  const unpinned = Number.POSITIVE_INFINITY;
  const rankOf = (item) => {
    if (item.kind !== 'post') return unpinned;
    const index = pinOrder.get(String(item.post.id));
    return index === undefined ? unpinned : index;
  };
  const timeOf = (item) => new Date(item.date || 0).getTime() || 0;

  return [...postItems, ...noteItems].sort((a, b) => {
    const rankA = rankOf(a);
    const rankB = rankOf(b);
    if (rankA !== rankB) {
      if (rankA === unpinned) return 1;
      if (rankB === unpinned) return -1;
      return rankA - rankB;
    }
    return timeOf(b) - timeOf(a);
  });
});

/**
 * 活跃热力图：他人主页同样展示，因为是公开 participates 数据。
 * 之所以必须传 p_user_id 而不是让 RPC 走默认 auth.uid()：默认分支取的是「当前登录者」，
 * 在他人主页会渲染出访客自己的轨迹。
 */
const loadActivityHeatmap = async (targetUserId, fetchVersion = profileFetchVersion.value) => {
  const safeUserId = String(targetUserId || '').trim();
  if (!safeUserId) {
    if (fetchVersion === profileFetchVersion.value) {
      activityHeatmap.value = null;
      isHeatmapLoading.value = false;
    }
    return;
  }

  isHeatmapLoading.value = true;
  activityHeatmap.value = null;
  try {
    const { data, error } = await supabase.rpc('get_user_activity_heatmap', {
      p_user_id: safeUserId,
    });
    if (fetchVersion !== profileFetchVersion.value) return;
    activityHeatmap.value = error ? null : data || null;
  } catch (err) {
    if (fetchVersion === profileFetchVersion.value) {
      activityHeatmap.value = null;
    }
    console.error('加载活跃轨迹失败:', err);
  } finally {
    if (fetchVersion === profileFetchVersion.value) {
      isHeatmapLoading.value = false;
    }
  }
};

const resolveProfileQueryContext = () => {
  const safeUsername = String(route.params.username || '').trim();
  const resolvedUserId = String(profile.value?.id || fetchedProfile.value?.id || '').trim();
  return {
    username: safeUsername,
    userId: resolvedUserId || null,
  };
};

const refreshProfileSummary = async (username, fetchVersion = profileFetchVersion.value) => {
  const pRes = await getProfileByUsername(username);
  if (fetchVersion !== profileFetchVersion.value) return null;
  if (!pRes.error && pRes.data) {
    fetchedProfile.value = pRes.data;
    return pRes.data;
  }
  fetchedProfile.value = null;
  return null;
};

const loadShowcasePostsForProfile = async (
  profileData,
  fetchVersion = profileFetchVersion.value,
) => {
  const showcaseIds = normalizeShowcasePostIds(profileData?.showcase_post_ids);
  if (!showcaseIds.length) {
    showcasePostsFetched.value = [];
    return;
  }

  try {
    const postsRes = await getPostsByIds(showcaseIds, {
      includeUnapprovedForAuthor: isOwnProfile.value,
    });
    if (fetchVersion !== profileFetchVersion.value) return;
    if (!postsRes?.error && Array.isArray(postsRes.data)) {
      showcasePostsFetched.value = postsRes.data;
      return;
    }
    showcasePostsFetched.value = [];
  } catch (_err) {
    if (fetchVersion !== profileFetchVersion.value) return;
    showcasePostsFetched.value = [];
  }
};

const loadPostsPage = async ({ reset = false, fetchVersion = profileFetchVersion.value } = {}) => {
  if (isTabLoading.posts) return;
  if (!reset && !hasMorePosts.value) return;

  const { username, userId } = resolveProfileQueryContext();
  if (!username && !userId) return;

  isTabLoading.posts = true;
  tabErrors.posts = '';
  const pageToLoad = reset ? 1 : postsPage.value;
  try {
    const postsRes = await getPostsByUsername(username, userId, {
      page: pageToLoad,
      pageSize: PROFILE_PAGE_SIZE,
      includeUnapprovedForAuthor: isOwnProfile.value,
    });
    if (fetchVersion !== profileFetchVersion.value) return;
    if (postsRes.error) {
      tabErrors.posts = postsRes.error.message || '作品加载失败';
      return;
    }
    const incoming = postsRes.data || [];
    posts.value = reset ? incoming : mergeUniqueById(posts.value, incoming);
    hasMorePosts.value = incoming.length === PROFILE_PAGE_SIZE;
    postsPage.value = pageToLoad + 1;
    tabLoaded.posts = true;
  } catch (error) {
    if (fetchVersion === profileFetchVersion.value) {
      tabErrors.posts = error?.message || '作品加载失败';
    }
    console.error('加载帖子失败:', error);
  } finally {
    isTabLoading.posts = false;
  }
};

const fetchTotalPostCount = async (username, userId) => {
  try {
    let query = supabase.from('posts').select('id', { count: 'exact', head: true });

    if (userId && username) {
      query = query.or(`author_id.eq.${userId},author_username.eq.${username}`);
    } else if (userId) {
      query = query.eq('author_id', userId);
    } else if (username) {
      query = query.eq('author_username', username);
    }

    if (!isOwnProfile.value) {
      query = query.or('status.is.null,status.eq.approved');
    }

    const { count, error } = await query;
    if (!error) {
      totalPostCount.value = count ?? 0;
    }
  } catch (e) {
    console.error('获取总帖子数失败:', e);
  }
};

/* 回复 / 印象的真实总数（为什么需要：见 totalCommentCount 的声明处注释）。
   与 totalPostCount 同一套做法 —— head:true 只取 count，且刻意不进 request-core 缓存：
   计数开销很小，而「刚回复完回到空间页」必须立刻看到新数字。 */
const fetchTotalCommentCount = async (username, userId) => {
  try {
    const { count, error } = await getCommentsCountByUsername(username, userId);
    if (!error) totalCommentCount.value = count ?? 0;
  } catch (e) {
    console.error('获取回复总数失败:', e);
  }
};

const fetchTotalImpressionCount = async (userId) => {
  try {
    const { count, error } = await getUserImpressionsCount(userId);
    if (!error) totalImpressionCount.value = count ?? 0;
  } catch (e) {
    console.error('获取印象总数失败:', e);
  }
};

const loadCommentsPage = async ({
  reset = false,
  fetchVersion = profileFetchVersion.value,
} = {}) => {
  if (isTabLoading.replies) return;
  if (!reset && !hasMoreComments.value) return;

  const { username, userId } = resolveProfileQueryContext();
  if (!username && !userId) return;

  isTabLoading.replies = true;
  tabErrors.replies = '';
  const pageToLoad = reset ? 1 : commentsPage.value;
  try {
    const cRes = await getCommentsByUsername(username, userId, {
      page: pageToLoad,
      pageSize: PROFILE_PAGE_SIZE,
    });
    if (fetchVersion !== profileFetchVersion.value) return;
    if (cRes.error) {
      tabErrors.replies = cRes.error.message || '回复加载失败';
      return;
    }
    const incoming = cRes.data || [];
    comments.value = reset ? incoming : mergeUniqueById(comments.value, incoming);
    hasMoreComments.value = incoming.length === PROFILE_PAGE_SIZE;
    commentsPage.value = pageToLoad + 1;
    tabLoaded.replies = true;
  } catch (error) {
    if (fetchVersion === profileFetchVersion.value) {
      tabErrors.replies = error?.message || '回复加载失败';
    }
    console.error('加载回复失败:', error);
  } finally {
    isTabLoading.replies = false;
  }
};

const loadImpressionsPage = async ({
  reset = false,
  fetchVersion = profileFetchVersion.value,
} = {}) => {
  const { userId } = resolveProfileQueryContext();
  if (!userId) return;
  if (isTabLoading.impressions) return;
  if (!reset && !hasMoreImpressions.value) return;

  isTabLoading.impressions = true;
  tabErrors.impressions = '';
  const pageToLoad = reset ? 1 : impressionsPage.value;
  try {
    const impRes = await getUserImpressions(userId, {
      page: pageToLoad,
      pageSize: PROFILE_PAGE_SIZE,
    });
    if (fetchVersion !== profileFetchVersion.value) return;
    if (impRes.error) {
      tabErrors.impressions = impRes.error.message || '印象加载失败';
      return;
    }
    const incoming = impRes.data || [];
    impressions.value = reset ? incoming : mergeUniqueById(impressions.value, incoming);
    hasMoreImpressions.value = incoming.length === PROFILE_PAGE_SIZE;
    impressionsPage.value = pageToLoad + 1;
    tabLoaded.impressions = true;
  } catch (error) {
    if (fetchVersion === profileFetchVersion.value) {
      tabErrors.impressions = error?.message || '印象加载失败';
    }
    console.error('加载印象失败:', error);
  } finally {
    isTabLoading.impressions = false;
  }
};

const ensureActiveTabData = async ({
  reset = false,
  fetchVersion = profileFetchVersion.value,
} = {}) => {
  if (activeTab.value === 'posts') {
    if (reset || !tabLoaded.posts) await loadPostsPage({ reset: true, fetchVersion });
    return;
  }
  if (activeTab.value === 'replies') {
    if (reset || !tabLoaded.replies) await loadCommentsPage({ reset: true, fetchVersion });
    return;
  }
  if (activeTab.value === 'impressions') {
    if (reset || !tabLoaded.impressions) await loadImpressionsPage({ reset: true, fetchVersion });
  }
};

const fetchProfileData = async (username) => {
  const safeUsername = String(username || '').trim();
  if (!safeUsername) return;

  if (profileFetchInflight && profileFetchInflightUsername === safeUsername) {
    await profileFetchInflight;
    return;
  }

  const runner = (async () => {
    const fetchVersion = ++profileFetchVersion.value;
    loading.value = true;
    resetProfileCollections();

    try {
      const profileData = await refreshProfileSummary(safeUsername, fetchVersion);
      if (fetchVersion !== profileFetchVersion.value) return;

      if (!profileData) {
        resetProfileCollections();
        return;
      }

      await Promise.all([
        loadShowcasePostsForProfile(profileData, fetchVersion),
        ensureActiveTabData({ reset: true, fetchVersion }),
        loadPublicCloudNotes(profileData.id, fetchVersion),
        loadFollowState(profileData.id),
        fetchTotalPostCount(safeUsername, profileData.id),
        // 回复 / 印象的总数与当前 tab 无关：跟着资料一起取，tab 上的数字才「一打开就对」
        fetchTotalCommentCount(safeUsername, profileData.id),
        fetchTotalImpressionCount(profileData.id),
        loadActivityHeatmap(profileData.id, fetchVersion),
      ]);
    } catch (err) {
      if (fetchVersion !== profileFetchVersion.value) return;
      resetProfileCollections();
      console.error('加载空间数据失败:', err);
    } finally {
      if (fetchVersion === profileFetchVersion.value) {
        loading.value = false;
      }
    }
  })();

  profileFetchInflight = runner;
  profileFetchInflightUsername = safeUsername;

  try {
    await runner;
  } finally {
    if (profileFetchInflight === runner) {
      profileFetchInflight = null;
      profileFetchInflightUsername = '';
    }
  }
};

const setActiveTab = (tab) => {
  if (activeTab.value === tab) return;
  activeTab.value = tab;
  void ensureActiveTabData();
};

const loadMorePosts = async () => {
  await loadPostsPage();
};

const loadMoreComments = async () => {
  await loadCommentsPage();
};

const loadMoreImpressions = async () => {
  await loadImpressionsPage();
};

const isShowcasedPost = (postId) => {
  const id = String(postId || '').trim();
  if (!id) return false;
  return normalizedShowcaseIds.value.includes(id);
};

const toggleShowcasePost = async (post) => {
  if (!isOwnProfile.value || !post?.id) return;

  const postId = String(post.id || '').trim();
  if (!postId) return;

  const current = normalizeShowcasePostIds(profile.value?.showcase_post_ids);
  const exists = current.includes(postId);
  if (!exists && current.length >= 3) {
    showAlert('warning', '置顶已满', '最多只能置顶 3 条帖子');
    return;
  }

  const next = exists ? current.filter((id) => id !== postId) : [postId, ...current].slice(0, 3);
  const result = await updateUserProfile({ showcase_post_ids: next });
  if (!result.success) {
    showAlert('error', '操作失败', result.message || '置顶更新失败');
    return;
  }

  await loadShowcasePostsForProfile({ showcase_post_ids: next }, profileFetchVersion.value);
  showAlert(
    'success',
    exists ? '已取消置顶' : '已置顶',
    exists ? '帖子已从代表作移除' : '帖子已加入代表作',
  );
};

/** 作品卡「⋯」→ 编辑（2026-11-05）：编辑态在详情页，这里只把「打开即编辑」交过去。
 *  ⚠️ 走 openForumPost 而不是 router.push：横屏的详情是弹窗，push 会整页跳进详情。 */
const editPostFromCard = (post) => {
  const postId = String(post?.id || '').trim();
  if (!postId) return;
  const sourceUsername = String(profile.value?.username || route.params.username || '').trim();
  const origin = route.query.from || '';
  openForumPost({
    router,
    postId,
    query: sourceUsername ? { from: 'profile', username: sourceUsername, origin } : undefined,
    edit: true,
  });
};

/** 作品卡「⋯」→ 删除（2026-11-05）：确认 → 接口 → 本地摘掉 → 顺带清置顶位。 */
const deletePostFromCard = async (post) => {
  const postId = String(post?.id || '').trim();
  if (!postId || !isOwnProfile.value) return;

  let confirmed = false;
  try {
    confirmed = await dialog.confirm({
      title: '删除帖子',
      message: '帖子和评论将一并删除，且无法恢复。确定继续吗？',
      tone: 'danger',
      confirmText: '删除',
    });
  } catch (_err) {
    // 弹窗互斥（已经有一个开着）时视同「用户取消」，不冒泡成错误
    return;
  }
  if (!confirmed) return;

  try {
    const { success, error } = await deletePost(postId, userInfo.value.id, userInfo.value.role);
    if (!success) {
      showAlert('error', '删除失败', error || '请稍后重试');
      return;
    }

    posts.value = (posts.value || []).filter((item) => String(item?.id) !== postId);
    showcasePostsFetched.value = (showcasePostsFetched.value || []).filter(
      (item) => String(item?.id) !== postId,
    );

    // 置顶表里也要摘掉：不然一条已经不存在的帖子会一直占着「最多 3 条」的名额
    const current = normalizeShowcasePostIds(profile.value?.showcase_post_ids);
    if (current.includes(postId)) {
      const result = await updateUserProfile({
        showcase_post_ids: current.filter((id) => id !== postId),
      });
      if (!result?.success) {
        // 帖子已经删掉了，置顶清理失败不该拦住用户 —— 下次进页面会按 id 过滤掉
        console.warn('[profile] 清理已删除帖子的置顶位失败', result?.message);
      }
    }

    window.dispatchEvent(new CustomEvent('boh:forum-post-deleted', { detail: { postId } }));
    showAlert('success', '帖子已删除', '帖子及其评论已删除');
  } catch (err) {
    showAlert('error', '删除失败', err?.message || '请稍后重试');
  }
};

const handleProfileSync = (event) => {
  const detail = event?.detail || {};
  const currentUsername = String(route.params.username || '');
  if (!currentUsername) return;

  const detailUsername = String(detail.username || '');
  const detailUserId = String(detail.userId || '');
  const isCurrentProfile =
    (detailUsername && detailUsername === currentUsername) ||
    (profile.value?.id && detailUserId && detailUserId === profile.value.id);

  if (!isCurrentProfile) return;

  const now = Date.now();
  if (now - lastProfileSyncAt < PROFILE_SYNC_MIN_INTERVAL_MS) return;
  lastProfileSyncAt = now;

  const reason = String(detail.reason || '');
  if (reason.startsWith('post_') || reason.startsWith('weekly_checkin')) {
    void (async () => {
      const refreshed = await refreshProfileSummary(currentUsername);
      const ctx = resolveProfileQueryContext();
      await Promise.all([
        loadShowcasePostsForProfile(refreshed || profile.value),
        loadPostsPage({ reset: true }),
        fetchTotalPostCount(ctx.username, ctx.userId),
      ]);
    })();
    return;
  }

  if (reason.startsWith('comment_')) {
    void Promise.all([refreshProfileSummary(currentUsername), loadCommentsPage({ reset: true })]);
    return;
  }

  void fetchProfileData(currentUsername);
};

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
};

const calculateBlockAge = (dateStr) => {
  if (!dateStr) return 0;
  const joinDate = new Date(dateStr);
  const now = new Date();
  if (joinDate > now) return 0;
  return Math.ceil(Math.abs(now - joinDate) / (1000 * 60 * 60 * 24));
};

// formatTime 逻辑已由 formatSmartTime 提供

const navigateToPost = (postId) => {
  const safePostId = String(postId || '').trim();
  if (!safePostId) return;
  // 横屏（含桌面）：进详情弹窗；竖屏保持整页路由
  if (isForumLandscape()) {
    openForumPost({ router, postId: safePostId });
    return;
  }
  const sourceUsername = String(profile.value?.username || route.params.username || '').trim();
  const origin = route.query.from || '';
  const query = sourceUsername ? { from: 'profile', username: sourceUsername, origin } : undefined;

  router.push({
    name: 'PostDetail',
    params: { id: safePostId },
    query,
  });
};

const goToProfileRoute = (usernameVal) => {
  const safeUsername = String(usernameVal || '').trim();
  if (!safeUsername) return;
  router.push(`/profile/${encodeURIComponent(safeUsername)}?from=profile`);
};

const openImpressionModal = () => {
  setActiveTab('impressions');
  if (!isLoggedIn.value) {
    showAlert('info', '请先登录', '登录后才能添加印象');
    return;
  }

  requestAnimationFrame(() => {
    const inputEl = document.querySelector('.add-impression-section textarea');
    inputEl?.focus();
  });
};

const openCreatorBindingHomepage = (binding) => {
  if (!binding?.key) return;
  const url = buildCreatorPlatformJumpUrl(binding.key, binding.id);
  if (!url) {
    showAlert('error', '跳转失败', '暂不支持该平台的快捷跳转');
    return;
  }

  const newWindow = window.open(url, '_blank', 'noopener,noreferrer');
  if (!newWindow) {
    showAlert('warning', '跳转受限', '浏览器阻止了新窗口，请允许弹窗后重试');
  }
};

const openEditModal = () => {
  showEditModal.value = true;
};

const handleSaveProfile = async (updates) => {
  saving.value = true;
  try {
    const oldUsername = profile.value.username;
    const result = await updateUserProfile(updates);

    if (result.success) {
      showAlert('success', '保存成功', '个人资料已更新');
      showEditModal.value = false;

      if (oldUsername !== updates.username) {
        router.replace(`/profile/${encodeURIComponent(updates.username)}`);
      }
    } else {
      if (result.code === '23505') {
        showAlert('error', '保存失败', '该用户名已被占用，请尝试其他名称');
      } else {
        showAlert('error', '保存失败', result.message);
      }
    }
  } catch (_err) {
    showAlert('error', '异常', '网络错误');
  } finally {
    saving.value = false;
  }
};

const showAlert = (type, title, message) => {
  alertState.type = type;
  alertState.title = title;
  alertState.message = message;
  alertState.visible = true;
};

const handleAvatarClick = () => {
  avatarInputRef.value?.click();
};

/* 收尾是幂等的：裁切层关闭、确认、失败、读文件被中止都会走到这里，
   「待恢复意图」只能被消费一次 —— 否则第二次收尾会把刚恢复的编辑层又关掉。 */
const restoreEditAfterAvatarRead = () => {
  showCropModal.value = false;
  if (!resumeEditAfterCrop.value) return;
  showEditModal.value = true;
  resumeEditAfterCrop.value = false;
};

const handleAvatarFileChange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  // 编辑层与裁切层不可同时出现；无论裁切成功、取消或读取失败，都在收尾时恢复原状态。
  resumeEditAfterCrop.value = showEditModal.value;
  showEditModal.value = false;

  // 清空 input 方便下次选择同一张图（也避免重选同一文件不触发 change）
  event.target.value = '';

  const result = await readAvatarImage(file);
  if (result.ok) {
    cropImageSrc.value = result.dataUrl;
    showCropModal.value = true;
    return;
  }

  // 读文件失败/中止：必须把编辑层放回去（否则用户被丢在一个没有上下文的页面上），
  // 并给出与失败原因一致的提示 —— 这里不是裁切失败，别复用「裁切出错」的文案。
  restoreEditAfterAvatarRead();
  if (result.reason === 'abort') {
    showAlert('warning', '已取消读取图片', '图片读取已取消，请重新选择');
  } else {
    showAlert('error', '图片读取失败', '无法读取所选图片，请重新选择');
  }
};

const handleCropVisibilityChange = (visible) => {
  showCropModal.value = visible;
  if (!visible) restoreEditAfterAvatarRead();
};

const handleCropConfirm = async (blob) => {
  isProcessingCrop.value = true;
  try {
    // 将 blob 转为 file
    const file = new File([blob], 'avatar.png', { type: 'image/png' });

    // 头像档位（512px webp）唯一真源在 utils/api/avatar-storage.js
    const compressedFile = await prepareAvatarUpload(file);

    isUploadingAvatar.value = true;
    await uploadToSupabase(compressedFile);

    // 显示上传成功动画
    showUploadSuccess.value = true;
    setTimeout(() => {
      showUploadSuccess.value = false;
    }, 800);
  } catch (error) {
    console.error('裁切处理失败:', error);
    showAlert('error', '处理失败', '头像裁切出错，请重试');
  } finally {
    isProcessingCrop.value = false;
    isUploadingAvatar.value = false;
    restoreEditAfterAvatarRead();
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

    const oldAvatarUrl = profile.value.avatar_url;

    // 上传新头像（路径 / 破缓存参数 / bucket 约定见 utils/api/avatar-storage.js）
    const { url: finalUrl, filePath } = await uploadAvatarFile(file, user.id);
    await updateProfileAvatar(user.id, finalUrl);

    // 清理旧头像文件（非致命：失败只告警，不影响本次更新）
    const cleanupError = await removeAvatarByUrl(oldAvatarUrl, { exclude: filePath });
    if (cleanupError) console.warn('清理旧头像失败 (非致命错误):', cleanupError);

    await updateUserProfile({ avatar_url: finalUrl });

    showAlert('success', '上传成功', '头像已更新！');
  } catch (error) {
    console.error('上传到 Supabase 失败:', error);
    showAlert('error', '上传失败', error.message || '上传过程出错');
  }
};

const handleSubmitImpression = async () => {
  if (!newImpressionContent.value.trim() || !profile.value) return;

  submittingImpression.value = true;
  try {
    const content = newImpressionContent.value.trim();
    const { data, error } = await addUserImpression(userInfo.value.id, profile.value.id, content);

    if (!error) {
      const created = Array.isArray(data) ? data[0] : data;
      const optimisticImpression = {
        id: created?.id || `tmp-${Date.now()}`,
        content,
        created_at: created?.created_at || new Date().toISOString(),
        author_id: userInfo.value.id,
        target_id: profile.value.id,
        author: {
          username: userInfo.value.username,
          avatar_url: userInfo.value.avatarUrl || '',
        },
      };
      impressions.value = mergeUniqueById([optimisticImpression], impressions.value).slice(
        0,
        PROFILE_PAGE_SIZE,
      );
      tabLoaded.impressions = true;
      newImpressionContent.value = '';
      showAlert('success', '发布成功', '您的印象已墙上');
    } else {
      showAlert('error', '发布失败', error.message);
    }
  } catch (_err) {
    showAlert('error', '异常', '发布印象时出错');
  } finally {
    submittingImpression.value = false;
  }
};

const canDeleteImpression = (impression) => {
  if (!isLoggedIn.value || !userInfo.value?.id) return false;
  return impression.author_id === userInfo.value.id || impression.target_id === userInfo.value.id;
};

const handleDeleteImpression = async (impression) => {
  if (
    !(await dialog.confirm({
      title: '删除印象',
      message: '确定要删除这条印象吗？',
      tone: 'danger',
      confirmText: '删除',
    }))
  )
    return;

  try {
    const { error } = await deleteUserImpression(impression.id, userInfo.value.id);

    if (!error) {
      showAlert('success', '删除成功', '印象已删除');
      impressions.value = impressions.value.filter((item) => item.id !== impression.id);
    } else {
      showAlert('error', '删除失败', error.message);
    }
  } catch (_err) {
    showAlert('error', '异常', '删除印象时出错');
  }
};

const handleCreatePost = async (safeTitle, safeContent) => {
  if (!safeContent.trim()) return;

  isSubmittingPost.value = true;
  try {
    const { data, error } = await createPost(
      safeContent,
      userInfo.value.id,
      userInfo.value.username,
      'approved',
      safeTitle,
    );

    if (!error) {
      const created = Array.isArray(data) ? data[0] : data;
      const optimisticPost = {
        id: created?.id || `tmp-post-${Date.now()}`,
        title: safeTitle,
        content: safeContent,
        created_at: created?.created_at || new Date().toISOString(),
        author_id: userInfo.value.id,
        author_username: userInfo.value.username,
        comment_count: 0,
        like_count: 0,
      };
      posts.value = mergeUniqueById([optimisticPost], posts.value);
      totalPostCount.value += 1;
      tabLoaded.posts = true;
      // 重置分页状态，确保后续"加载更多"从正确页码开始
      postsPage.value = 2;
      hasMorePosts.value = true;
      showPostModal.value = false;
      showAlert('success', '发布成功', '您的新动态已同步至社区');
    } else {
      showAlert('error', '发布失败', error.message);
    }
  } catch (_err) {
    showAlert('error', '异常', '发布动态时出错');
  } finally {
    isSubmittingPost.value = false;
  }
};

watch(activeTab, () => {
  void ensureActiveTabData();
});

// 监听路由参数变化，处理不同用户的空间切换
watch(
  () => route.params.username,
  (newUsername) => {
    if (newUsername) {
      activeTab.value = 'posts';
      fetchProfileData(newUsername);
    }
  },
);

// 监听登录状态变化，动态刷新页面内容
watch(
  () => isLoggedIn.value,
  () => {
    if (route.params.username) {
      fetchProfileData(route.params.username);
    }
  },
);

// 监听 profile 加载后检查 bio 溢出
watch(
  () => profile.value?.bio,
  () => {
    nextTick(() => {
      if (bioRef.value) {
        bioHasOverflow.value = bioRef.value.scrollHeight > bioRef.value.clientHeight;
      }
    });
  },
  { flush: 'post' },
);

onMounted(() => {
  window.addEventListener('boh_profile_sync', handleProfileSync);
  window.addEventListener('theme-changed', onThemeChanged);
  if (route.params.username) {
    fetchProfileData(route.params.username);
  }
  // 横屏左栏消息角标：用 notification-loader 的**共享 ref**（2026-09-29 收敛）。
  // 此前这里是本仓库第 7 份局部副本：`ref(getNotificationStoreSync())` + 自己一份兜底 load。
  // 局部 ref 只在 setup 期取一次快照，于是「登出态挂载 → 之后登录且不重挂」这条路径上
  // 它永远是 null，横屏左栏消息角标恒空，而其它宿主预载的实例也照不进来。
  // 现在只负责「确保装载」：任一宿主加载成功，本页 computed 立刻可见。
  void ensureNotificationStore();
});

onUnmounted(() => {
  window.removeEventListener('boh_profile_sync', handleProfileSync);
  window.removeEventListener('theme-changed', onThemeChanged);
  clearTimeout(shareCopyTimer);
  Object.values(likePulseTimers).forEach(clearTimeout);
  Object.values(likeSubmitTimers).forEach(clearTimeout);
});
</script>

<style scoped>
@import './style.scoped.css';
@import '@/styles/helpers/function.css';
</style>
