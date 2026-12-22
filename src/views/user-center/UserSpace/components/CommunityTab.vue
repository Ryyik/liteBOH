<template>
  <!-- 2026-11-04 硬切审计：骨架⇄内容补内容侧淡入。template 分支挂不了 class，
       改为在网格容器上按加载完成条件挂（翻转那一刻动画恰好播一次） -->
  <div
    class="page-content community-page-grid"
    :class="{ 'content-swap-in-fade': hasLoadedCommunity }"
  >
    <div
      v-if="isLoadingCommunity && !hasLoadedCommunity"
      class="community-skeleton"
      aria-hidden="true"
    >
      <div
        v-for="group in 3"
        :key="`community-group-loading-${group}`"
        class="community-group skeleton"
      >
        <div class="group-header">
          <div class="group-info">
            <div class="skeleton-line community-skeleton-title"></div>
            <div class="skeleton-line community-skeleton-subtitle"></div>
          </div>
          <div class="skeleton-block community-skeleton-arrow"></div>
        </div>
      </div>
      <div class="community-users-list skeleton-users">
        <div v-for="user in 4" :key="`community-user-loading-${user}`" class="user-item">
          <div class="skeleton-block community-user-avatar-skeleton"></div>
          <div class="user-info">
            <div class="skeleton-line community-user-name"></div>
            <div class="skeleton-line community-user-bio"></div>
          </div>
        </div>
      </div>
    </div>

    <template v-else>
      <!-- 主列：社区伙伴 -->
      <section class="community-main-col">
        <div class="community-main-header">
          <div class="community-main-title">
            <h3 class="group-title">社区伙伴</h3>
            <span
              class="group-badge"
              :class="{ 'badge-loading': isLoadingCommunity && !hasLoadedCommunity }"
              >{{ isLoadingCommunity && !hasLoadedCommunity ? '' : displayCommunityCount }}</span
            >
          </div>
          <button
            v-if="isMobileLayout"
            type="button"
            class="community-birthday-trigger"
            @click="toggleBirthdaysExpand"
            :aria-expanded="isBirthdaysExpanded"
            :aria-label="`最近生日，${recentBirthdayUsers.length} 位伙伴`"
            :title="birthdayGroupSummary"
          >
            <Cake :size="17" :stroke-width="1.9" aria-hidden="true" />
            <span>{{ recentBirthdayUsers.length }}</span>
          </button>
        </div>

        <transition name="expand">
          <CommunityBirthdayList
            v-if="isMobileLayout && isBirthdaysExpanded"
            class="community-birthday-list"
            :users="recentBirthdayUsers"
            :is-loading="isLoadingBirthdays"
            :tier-map="birthdayTierMap"
            :format-birthday-distance="formatBirthdayDistance"
            @open-profile="goToProfile"
          />
        </transition>

        <div class="community-tools">
          <div class="community-search-bar-glass">
            <svg
              class="search-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              v-model="communitySearchQuery"
              type="text"
              placeholder="搜索社区伙伴..."
              class="community-search-input-glass"
            />
            <button
              v-if="communitySearchQuery"
              class="search-clear-btn"
              @click.stop="communitySearchQuery = ''"
              aria-label="清除搜索"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
            <span v-if="isSearching" class="search-loading-spinner" aria-hidden="true"></span>
          </div>

          <div class="community-filter-tabs" role="tablist" aria-label="社区伙伴筛选">
            <GlassLensSurface :value="communityFilter" />
            <button
              v-for="filter in communityFilters"
              :key="filter.id"
              type="button"
              role="tab"
              :aria-selected="communityFilter === filter.id"
              :class="{ active: communityFilter === filter.id }"
              @click="setCommunityFilter(filter.id)"
            >
              <!-- 官方透镜契约：选中项内部的这个元素 = 透镜的颜色与圆角（见 GlassLensSurface 文件头） -->
              <span
                v-if="communityFilter === filter.id"
                class="community-filter-tabs__highlight"
                data-glass-highlight
                aria-hidden="true"
              />
              <span class="community-filter-tabs__label">{{ filter.label }}</span>
            </button>
          </div>
        </div>

        <div class="community-users-list">
          <p
            v-if="isCommunityFilterPool && communityUsers.length >= 100"
            class="community-filter-hint"
          >
            当前筛选基于最近活跃的前
            {{ communityUsers.length }} 位成员，可能未覆盖全部社区伙伴
          </p>

          <EmptyState
            v-if="visibleCommunityUsers.length === 0 && !isLoadingCommunity"
            :icon="Users"
            title="还没有社区伙伴"
            :description="communityEmptyText"
            compact
          />

          <button
            v-for="(user, index) in visibleCommunityUsers"
            :key="user.id"
            type="button"
            class="user-item glass-user community-user-button"
            :style="{ '--item-index': index }"
            @click="goToProfile(user.username)"
          >
            <span class="boh-avatar-wrap">
              <div class="user-avatar">
                <img
                  v-if="user.avatar_url"
                  :src="user.avatar_url"
                  alt="用户头像"
                  class="avatar-image"
                  loading="lazy"
                  decoding="async"
                />
                <span v-else>{{
                  user.username ? user.username.charAt(0).toUpperCase() : 'U'
                }}</span>
                <span
                  v-if="isUserOnline(user, hideOnlineStatus)"
                  class="online-dot"
                  aria-label="在线"
                ></span>
              </div>
              <span
                v-if="memberFrame(user)"
                class="boh-avatar-frame"
                :style="{
                  '--boh-avatar-frame-url': `url(${memberFrame(user).url})`,
                  '--boh-avatar-frame-scale': String(memberFrame(user).scale || 1.24),
                }"
                aria-hidden="true"
              ></span>
            </span>
            <div class="user-info">
              <div class="user-name-row">
                <span class="user-name" :class="communityTierMap[user.id]"
                  >@{{ user.username }}</span
                >
                <span
                  v-if="formatUserOnlineStatus(user, hideOnlineStatus)"
                  class="user-status"
                  :class="{ 'status-online': isUserOnline(user, hideOnlineStatus) }"
                  :title="formatOnlineStatusTooltip(user, hideOnlineStatus)"
                  >{{ formatUserOnlineStatus(user, hideOnlineStatus) }}</span
                >
              </div>
              <p v-if="user.bio" class="user-bio">{{ user.bio }}</p>
            </div>
          </button>

          <nav
            v-if="!isMobileLayout && isPaginatedFilter(communityFilter) && totalCommunityPages > 1"
            class="community-pagination"
            aria-label="社区伙伴分页"
          >
            <button
              type="button"
              class="community-page-btn glass-page-btn"
              :disabled="isLoadingCommunity || currentCommunityPage === 1"
              @click="currentCommunityPage--"
              aria-label="上一页"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
            <span class="pagination-text" aria-live="polite"
              >第 {{ currentCommunityPage }} / {{ totalCommunityPages }} 页</span
            >
            <div class="page-dots" aria-label="页码">
              <button
                v-for="page in totalCommunityPages"
                :key="page"
                type="button"
                class="page-dot"
                :class="{ active: page === currentCommunityPage }"
                @click="currentCommunityPage = page"
                :aria-label="`第 ${page} 页`"
                :aria-current="page === currentCommunityPage ? 'page' : undefined"
              ></button>
            </div>
            <button
              type="button"
              class="community-page-btn glass-page-btn"
              :disabled="isLoadingCommunity || currentCommunityPage === totalCommunityPages"
              @click="currentCommunityPage++"
              aria-label="下一页"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </nav>

          <button
            v-if="
              isMobileLayout &&
              isPaginatedFilter(communityFilter) &&
              currentCommunityPage < totalCommunityPages
            "
            ref="communityLoadMoreRef"
            type="button"
            class="community-load-more"
            :disabled="isLoadingCommunity"
            aria-live="polite"
            @click="loadMoreCommunityUsers"
          >
            {{ isLoadingCommunity ? '加载中...' : '加载更多伙伴' }}
          </button>
        </div>
      </section>

      <!-- 侧栏：最近生日 -->
      <aside v-if="!isMobileLayout" class="community-side-col">
        <button
          type="button"
          class="community-group glass-group birthday-group-glass"
          @click="toggleBirthdaysExpand"
          :aria-expanded="isBirthdaysExpanded"
        >
          <HomeCatMascot
            v-if="isHomeCatActive"
            class="community-group-cat birthday-cat"
            pool="reaction"
            seed="community-birthday"
            size="sm"
            decorative
          />
          <div class="group-header">
            <div class="group-info">
              <h3 class="group-title">最近生日</h3>
              <p class="group-count">{{ birthdayGroupSummary }}</p>
            </div>
            <div class="expand-icon" :class="{ expanded: isBirthdaysExpanded }">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </div>
          </div>
        </button>

        <transition name="expand">
          <div v-if="isBirthdaysExpanded" class="expand-shell">
            <div class="expand-clip">
              <CommunityBirthdayList
                :users="recentBirthdayUsers"
                :is-loading="isLoadingBirthdays"
                :tier-map="birthdayTierMap"
                :format-birthday-distance="formatBirthdayDistance"
                @open-profile="goToProfile"
              />
            </div>
          </div>
        </transition>
      </aside>
    </template>
  </div>
</template>

<script setup>
import { useInfiniteScroll } from '@/composables/useInfiniteScroll.js';
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import { Users, Cake } from 'lucide-vue-next';
import EmptyState from '@/components/ui/EmptyState.vue';
import GlassLensSurface from '@/components/liquid-glass/GlassLensSurface.vue';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import CommunityBirthdayList from './CommunityBirthdayList.vue';
import { useAuthStore } from '@/stores/auth';
import { useUserOnlineStatus } from '../composables/useUserOnlineStatus.js';
import { createMemoryTtlCache } from '../composables/useMemoryTtlCache.js';
import { getProfilesPage, getRecentBirthdayProfiles } from '@/utils/api/auth-api.js';
import { getFollowing } from '@/utils/api/profile-api.js';
import { logger } from '@/utils/logger.js';
import { themeManager } from '@/utils/theme-manager.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';
import { useUserTier } from '@/composables/useUserTier.js';
import { useTierMap } from '@/composables/useTierMap.js';
import { resolveFrameForAuthor } from '@/composables/useAvatarFrame.js';

const router = useRouter();
const authStore = useAuthStore();
const { userInfo } = storeToRefs(authStore);

const currentTheme = ref(themeManager.getTheme());
const currentThemePreference = ref(themeManager.getPreference?.() || currentTheme.value);
const isHomeCatActive = computed(
  () => isHomeCatTheme(currentTheme.value) || isHomeCatTheme(currentThemePreference.value),
);

/* 宿主的 v-show 保活：切走时 active=false，暂停 30s 轮询；切回时恢复。
   成员面板首次访问后不再卸载，2 分钟 TTL 内切回直接复用内存列表。 */
const props = defineProps({
  active: { type: Boolean, default: true },
});

const { isUserOnline, formatUserOnlineStatus, formatOnlineStatusTooltip } = useUserOnlineStatus();

const hideOnlineStatus = computed(() => userInfo.value?.hideOnlineStatus ?? false);

const { fetchUserTier, fetchUserTiersBatch, getNicknameClass } = useUserTier();

const communityMemoryCache = createMemoryTtlCache();
const CACHE_TTL = {
  community: 2 * 60 * 1000,
  birthdays: 10 * 60 * 1000,
};
const COMMUNITY_REFRESH_INTERVAL_MS = 60 * 1000;

const isLoadingCommunity = ref(false);
const isLoadingBirthdays = ref(false);
const isBirthdaysExpanded = ref(false);
const communityUsers = ref([]);
const communityFilter = ref('all');
const followingIds = ref(new Set());

// 成员头像佩戴框：自己（列表含本人）走本地佩戴即换即见，他人走 avatar_frame_url 数据反查
const memberFrame = (user) =>
  user?.id ? resolveFrameForAuthor(user.avatar_frame_url, user.id) : null;
const isMobileLayout = ref(typeof window !== 'undefined' && window.innerWidth <= 768);
const recentBirthdayUsers = ref([]);
const communitySearchQuery = ref('');
const debouncedCommunitySearchQuery = ref('');
const currentCommunityPage = ref(1);
const totalCommunityUsers = ref(0);
const totalRecentActiveUsers = ref(0);
const COMMUNITY_PAGE_SIZE = 10;
const COMMUNITY_BIRTHDAY_LIMIT = 8;
const hasLoadedCommunity = ref(false);
const hasLoadedBirthdays = ref(false);
const isSearching = ref(false);
const communityLoadMoreRef = ref(null);
const communityFilters = [
  { id: 'all', label: '全部' },
  { id: 'active', label: '最近活跃' },
  { id: 'following', label: '我关注的' },
  { id: 'new', label: '新加入' },
];

let communityRefreshTimer = null;
let communitySearchDebounceTimer = null;
let latestCommunityFetchId = 0;
let latestBirthdayFetchId = 0;
const { observe: observeCommunityLoadMore, disconnect: disconnectCommunityLoadMore } =
  useInfiniteScroll(communityLoadMoreRef, () => loadMoreCommunityUsers(), {
    rootMargin: '160px 0px',
    enabled: () => isMobileLayout.value && isPaginatedFilter(communityFilter.value),
  });

const startCommunityRefreshTimer = () => {
  stopCommunityRefreshTimer();
  /* 30s → 60s：成员列表是浏览态，不是实时队列。原 30s force 刷新绕过 2 分钟 TTL，
     停在该 tab 时每分钟额外打两次请求；且页面隐藏/上一次请求未结束时不重复发。 */
  communityRefreshTimer = setInterval(() => {
    if (document.hidden || isLoadingCommunity.value) return;
    void fetchCommunityUsers({ force: true });
  }, COMMUNITY_REFRESH_INTERVAL_MS);
};

const stopCommunityRefreshTimer = () => {
  if (communityRefreshTimer) {
    clearInterval(communityRefreshTimer);
    communityRefreshTimer = null;
  }
};

const handleVisibilityChange = () => {
  if (document.hidden || !props.active) {
    stopCommunityRefreshTimer();
  } else {
    startCommunityRefreshTimer();
  }
};

const totalCommunityPages = computed(() => {
  const total =
    communityFilter.value === 'active' ? totalRecentActiveUsers.value : totalCommunityUsers.value;
  return Math.max(1, Math.ceil(total / COMMUNITY_PAGE_SIZE));
});
const isRecentlyJoined = (user = {}) => {
  const time = new Date(user.join_date || 0).getTime();
  return Number.isFinite(time) && time > 0 && Date.now() - time <= 30 * 24 * 60 * 60 * 1000;
};
const isPaginatedFilter = (filterId) => filterId === 'all' || filterId === 'active';
const visibleCommunityUsers = computed(() => {
  if (communityFilter.value === 'active') {
    // 最近活跃为服务端分页，已按 3 天过滤；若用户隐藏在线状态则不展示
    if (hideOnlineStatus.value) return [];
    // 服务端已过滤 3 天，客户端仅需过滤隐藏标记（hide_online_status）
    return communityUsers.value.filter(
      (user) => !user?.hide_online_status && !user?.hideOnlineStatus,
    );
  }
  if (communityFilter.value === 'following') {
    return communityUsers.value.filter((user) => followingIds.value.has(user.id));
  }
  if (communityFilter.value === 'new') {
    return communityUsers.value.filter(isRecentlyJoined);
  }
  return communityUsers.value;
});
const communityEmptyText = computed(() => {
  if (communitySearchQuery.value.trim()) return '没有找到匹配的社区伙伴';
  if (communityFilter.value === 'active') return '最近 3 天没有活跃的伙伴';
  if (communityFilter.value === 'following')
    return userInfo.value?.id ? '你关注的伙伴不在最近活跃的成员中' : '登录后查看你关注的伙伴';
  if (communityFilter.value === 'new') return '最近 30 天还没有新伙伴';
  return '暂无社区伙伴';
});
// 仅 following / new 为客户端过滤（上限 100 条）；all 与最近活跃为服务端分页，计数口径与全量 total 一致
const isCommunityFilterPool = computed(() => !isPaginatedFilter(communityFilter.value));
const displayCommunityCount = computed(() => {
  if (isCommunityFilterPool.value) return visibleCommunityUsers.value.length;
  if (communityFilter.value === 'active') {
    if (hideOnlineStatus.value) return 0;
    return totalRecentActiveUsers.value;
  }
  return totalCommunityUsers.value;
});

const birthdayGroupSummary = computed(() => {
  if (isLoadingBirthdays.value && recentBirthdayUsers.value.length === 0) {
    return '正在加载最近生日';
  }
  if (!recentBirthdayUsers.value.length) {
    return '查看即将过生日的伙伴';
  }
  const firstBirthday = recentBirthdayUsers.value[0];
  return `${recentBirthdayUsers.value.length} 位伙伴 · ${formatBirthdayDistance(firstBirthday)}`;
});

const formatBirthdayDistance = (user = {}) => {
  const daysUntil = Number(user.birthday_days_until);
  if (!Number.isFinite(daysUntil)) {
    return '生日即将到来';
  }
  if (daysUntil === 0) return '今天生日';
  if (daysUntil === 1) return '明天生日';
  return `${daysUntil} 天后生日`;
};

const setCommunityFilter = (filterId) => {
  if (!communityFilters.some((item) => item.id === filterId)) return;
  if (communityFilter.value === filterId) return;
  const wasFirstPage = currentCommunityPage.value === 1;
  communityFilter.value = filterId;
  currentCommunityPage.value = 1;
  communityUsers.value = [];
  if (wasFirstPage) void fetchCommunityUsers({ force: true });
};

const loadFollowingIds = async () => {
  const userId = String(userInfo.value?.id || '').trim();
  if (!userId) {
    followingIds.value = new Set();
    return;
  }
  const result = await getFollowing(userId, { page: 1, pageSize: 100 });
  if (!result.error)
    followingIds.value = new Set((result.data || []).map((user) => user.id).filter(Boolean));
};

const toggleBirthdaysExpand = () => {
  isBirthdaysExpanded.value = !isBirthdaysExpanded.value;
  if (isBirthdaysExpanded.value && !hasLoadedBirthdays.value && !isLoadingBirthdays.value) {
    fetchRecentBirthdays();
  }
};

const goToProfile = (usernameVal) => {
  const safeUsername = String(usernameVal || '').trim();
  if (!safeUsername) return;
  router.push(`/profile/${encodeURIComponent(safeUsername)}?from=community`);
};

const fetchCommunityUsers = async ({ force = false } = {}) => {
  const searchKey = String(debouncedCommunitySearchQuery.value || '')
    .trim()
    .toLowerCase();
  const isFilteredPool = !isPaginatedFilter(communityFilter.value);
  const isRecentActiveFilter = communityFilter.value === 'active';
  const requestPage = isFilteredPool ? 1 : currentCommunityPage.value;
  const requestPageSize = isFilteredPool ? 100 : COMMUNITY_PAGE_SIZE;
  const shouldAppend =
    isMobileLayout.value && isPaginatedFilter(communityFilter.value) && requestPage > 1;
  // 最近活跃为服务端分页，需在缓存键中区分
  const cacheKey = `community:${communityFilter.value}:${requestPage}:${requestPageSize}:${searchKey}:${isRecentActiveFilter ? 'recent' : 'all'}`;
  const cachedCommunity = communityMemoryCache.get(cacheKey, CACHE_TTL.community);
  if (!force) {
    if (cachedCommunity) {
      communityUsers.value = shouldAppend
        ? [
            ...communityUsers.value,
            ...(cachedCommunity.items || []).filter(
              (item) => !communityUsers.value.some((user) => user.id === item.id),
            ),
          ]
        : cachedCommunity.items || [];
      if (isRecentActiveFilter) totalRecentActiveUsers.value = cachedCommunity.total || 0;
      else totalCommunityUsers.value = cachedCommunity.total || 0;
      hasLoadedCommunity.value = true;
      isLoadingCommunity.value = false;
      isSearching.value = false;
      return;
    }
  } else if (cachedCommunity) {
    communityUsers.value = shouldAppend
      ? [
          ...communityUsers.value,
          ...(cachedCommunity.items || []).filter(
            (item) => !communityUsers.value.some((user) => user.id === item.id),
          ),
        ]
      : cachedCommunity.items || [];
    if (isRecentActiveFilter) totalRecentActiveUsers.value = cachedCommunity.total || 0;
    else totalCommunityUsers.value = cachedCommunity.total || 0;
    hasLoadedCommunity.value = true;
  }

  const fetchId = ++latestCommunityFetchId;
  isLoadingCommunity.value = true;

  try {
    const { data, error } = await getProfilesPage({
      page: requestPage,
      pageSize: requestPageSize,
      search: debouncedCommunitySearchQuery.value,
      countMode: 'planned',
      onlyRecentActive: isRecentActiveFilter,
    });

    if (fetchId !== latestCommunityFetchId) return;

    if (!error && data) {
      const currentUsername = userInfo.value.username;
      const nowISO = new Date().toISOString();
      const nextUsers = (data.items || [])
        .map((u) => (u.username === currentUsername ? { ...u, last_active_at: nowISO } : u))
        .sort((a, b) => {
          const ta = a.last_active_at ? new Date(a.last_active_at).getTime() : 0;
          const tb = b.last_active_at ? new Date(b.last_active_at).getTime() : 0;
          return tb - ta;
        });
      communityUsers.value = shouldAppend
        ? [
            ...communityUsers.value,
            ...nextUsers.filter(
              (item) => !communityUsers.value.some((user) => user.id === item.id),
            ),
          ]
        : nextUsers;
      if (isRecentActiveFilter) totalRecentActiveUsers.value = data.total || 0;
      else totalCommunityUsers.value = data.total || 0;
      hasLoadedCommunity.value = true;

      communityMemoryCache.set(cacheKey, {
        items: nextUsers,
        total: data.total || 0,
      });
    } else {
      // 刷新/加载失败时保留已加载数据，避免一次瞬时网络错误清空整个列表（含移动端已累积的多页）
      logger.error('community-tab', '获取社区用户失败:', error);
    }
  } catch (err) {
    if (fetchId !== latestCommunityFetchId) return;
    logger.error('community-tab', '加载社区用户异常:', err);
  } finally {
    if (fetchId === latestCommunityFetchId) {
      isLoadingCommunity.value = false;
      isSearching.value = false;
    }
  }
};

const fetchRecentBirthdays = async ({ force = false } = {}) => {
  const cacheKey = `birthdays:${COMMUNITY_BIRTHDAY_LIMIT}`;
  if (!force) {
    const cachedBirthdays = communityMemoryCache.get(cacheKey, CACHE_TTL.birthdays);
    if (cachedBirthdays) {
      recentBirthdayUsers.value = cachedBirthdays;
      hasLoadedBirthdays.value = true;
      isLoadingBirthdays.value = false;
      return;
    }
  }

  const fetchId = ++latestBirthdayFetchId;
  isLoadingBirthdays.value = true;

  try {
    const { data, error } = await getRecentBirthdayProfiles({
      limit: COMMUNITY_BIRTHDAY_LIMIT,
    });

    if (fetchId !== latestBirthdayFetchId) return;

    if (!error) {
      recentBirthdayUsers.value = data || [];
      hasLoadedBirthdays.value = true;
      communityMemoryCache.set(cacheKey, recentBirthdayUsers.value);
    } else {
      recentBirthdayUsers.value = [];
      logger.error('community-tab', '获取最近生日失败:', error);
    }
  } catch (err) {
    if (fetchId !== latestBirthdayFetchId) return;
    recentBirthdayUsers.value = [];
    logger.error('community-tab', '加载最近生日异常:', err);
  } finally {
    if (fetchId === latestBirthdayFetchId) {
      isLoadingBirthdays.value = false;
    }
  }
};

const fetchCommunityOverview = async () => {
  await Promise.all([
    fetchCommunityUsers(),
    hasLoadedBirthdays.value ? Promise.resolve() : fetchRecentBirthdays(),
    loadFollowingIds(),
  ]);
};

const loadMoreCommunityUsers = () => {
  if (isLoadingCommunity.value || currentCommunityPage.value >= totalCommunityPages.value) return;
  currentCommunityPage.value += 1;
};

// 无限滚动哨兵：真源在 composables/useInfiniteScroll.js（plans/045 B3 收编）；
// 桌面档 / 非分页筛选不挂（enabled 守卫），观测不到时静默，不视为错误
const setupCommunityLoadMoreObserver = async () => {
  await nextTick();
  observeCommunityLoadMore();
};

const handleCommunityResize = () => {
  isMobileLayout.value = window.innerWidth <= 768;
};

// --- 生命周期 ---

onMounted(() => {
  fetchCommunityOverview();
  if (props.active) startCommunityRefreshTimer();
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('resize', handleCommunityResize);
  void setupCommunityLoadMoreObserver();
});

watch(
  () => props.active,
  (isActive) => {
    if (isActive) {
      if (!document.hidden) startCommunityRefreshTimer();
    } else {
      stopCommunityRefreshTimer();
    }
  },
);

onUnmounted(() => {
  stopCommunityRefreshTimer();
  if (communitySearchDebounceTimer) {
    clearTimeout(communitySearchDebounceTimer);
    communitySearchDebounceTimer = null;
  }
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('resize', handleCommunityResize);
  disconnectCommunityLoadMore();
});

// --- 搜索防抖 ---

watch(communitySearchQuery, (value) => {
  if (communitySearchDebounceTimer) {
    clearTimeout(communitySearchDebounceTimer);
  }
  if (value) {
    isSearching.value = true;
  }
  communitySearchDebounceTimer = setTimeout(() => {
    debouncedCommunitySearchQuery.value = String(value || '').trim();
  }, 300);
});

watch(debouncedCommunitySearchQuery, () => {
  if (currentCommunityPage.value !== 1) {
    currentCommunityPage.value = 1;
    return;
  }
  isSearching.value = true;
  fetchCommunityUsers();
});

watch(currentCommunityPage, () => {
  fetchCommunityUsers();
});

watch(
  [isMobileLayout, communityFilter, currentCommunityPage, totalCommunityPages, isLoadingCommunity],
  () => {
    void setupCommunityLoadMoreObserver();
  },
);

const communityTierMap = useTierMap(
  () => {
    const ids = new Set();
    (communityUsers.value || []).forEach((u) => {
      if (u?.id) ids.add(u.id);
    });
    return [...ids];
  },
  getNicknameClass,
  fetchUserTier,
  fetchUserTiersBatch,
);

const birthdayTierMap = useTierMap(
  () => {
    const ids = new Set();
    (recentBirthdayUsers.value || []).forEach((u) => {
      if (u?.id) ids.add(u.id);
    });
    return [...ids];
  },
  getNicknameClass,
  fetchUserTier,
  fetchUserTiersBatch,
);
</script>
