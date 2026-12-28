<script setup>
/* 信息流样式单源（全局一次加载；选择器以 .forum-page 前缀隔离，勿再在子组件 scoped @import） */
import './styles/feed.css';
import {
  ref,
  shallowRef,
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  watch,
  triggerRef,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useThemePreference } from '@/composables/useThemePreference.js';
import { useAutoGrowTextarea } from '@/composables/useAutoGrowTextarea.js';
import { invalidateByTags } from '@/utils/request-core.js';
import { runWhenIdle } from '@/utils/idle-task.js';
import { ArrowUpRight, CloudOff, Inbox, RotateCw } from 'lucide-vue-next';
import { createPanelAsync } from '@/utils/async-component.js';
import { getBolekModelStatus } from '@/utils/bolek-model-client.js';
import ForumToolbar from './components/ForumToolbar.vue';
import PostCard from './components/PostCard.vue';
import { resolveFrameForAuthor } from '@/composables/useAvatarFrame.js';
import ShareIsland from '@/components/UnifiedNavbar/ShareIsland.vue';
import GlassSurface from '@/components/liquid-glass/GlassSurface.vue';
import AdSlot from './components/AdSlot.vue';
import BohImageLightbox from '@/components/ui/BohImageLightbox.vue';
import { useForumPublishQueueStore } from '@/stores/forumPublishQueue.js';
import {
  useForumPostDraftStorage,
  FORUM_POST_DRAFT_CHANGE_EVENT,
  isDraftInSyncWithEditor,
} from './composables/useForumPostDraftStorage.js';
import { useForumVirtualFeed } from './composables/useForumVirtualFeed.js';
import { useForumPullToRefresh } from './composables/useForumPullToRefresh.js';
import { useForumDraftImagePipelines } from './composables/useForumDraftImagePipelines.js';
import { useForumFeedQuery } from './composables/useForumFeedQuery.js';
import { useForumPublishQueue } from './composables/useForumPublishQueue.js';
import { useActiveAds } from './composables/useActiveAds.js';
import { useUserTier } from '@/composables/useUserTier.js';
import { imageDailyLimitFor, imagePostLimitFor } from '@/utils/subscription-benefits.js';
import { triggerCatBurst } from '@/composables/useHomeCatBurst.js';
import { getAvatarUrl } from '@/utils/avatar.js';
import { getImageUrl } from '@/utils/asset-helper.js';
// 展示口径的标题/正文 + 内容类型派生（均单源；别名保持调用点不变）
import {
  deriveForumPostKind,
  extractDisplayPostBody as extractPostBody,
  extractDisplayPostTitle as extractPostTitle,
} from '@/utils/forum-post-format.js';
import { useAuthStore } from '@/stores/auth';
import { storeToRefs } from 'pinia';
import { ensureNotificationStore } from '@/stores/notification-loader';
import { isForumLandscape } from '@/utils/forum-viewport.js';
import { isForumFeedSection } from '@/config/forum-sections';
import { acquireBodyScrollLock } from '@/composables/useBodyScrollLock.js';
import { openForumPost, loadPostDetailPanel } from '@/composables/usePostDetailModal.js';
import { shouldSkipPrefetch } from '@/utils/route-prefetch.js';
import CommonAlertModal from '../../components/CommonAlertModal.vue';
import ReportPostModal from '@/components/forum/ReportPostModal.vue';
import { notify } from '@/utils/notify.js';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import {
  getPosts,
  getPostMetadataByIds,
  getComments,
  getCommentPreviewsForPosts,
  createComment,
  toggleLike,
  createQuoteRepost,
  getUserPosts,
  deleteComment,
  deletePost,
  reportPost,
  getPostEngagementStats,
  getForumPostDraft,
  upsertForumPostDraft,
  deleteForumPostDraft,
  preloadForumImageModeration,
  getForumPostImages,
  fetchQuotedPostsByIds,
  matchesForumContentKind,
} from '../../utils/api/forum-api.js';
import { fetchImageQuotaStatus } from '@/utils/api/forum/image-quota-api.js';
import { showIsland } from '@/composables/useIsland.js';
import { getCloudinaryTransformedUrl } from '@/utils/cloudinary-client.js';
// 发帖图压缩库按需加载：image-compression vendor（≈40KB gz）不进论坛首屏闭包
//（报告 §9.1；动态 import 的 chunk 在首次选图时才拉取）
import {
  loadOfficialDirectory,
  warmOfficialDirectory,
} from '@/utils/api/forum/official-directory.js';
import {
  clearForumReturnState,
  getForumReturnKeyFromQuery,
  readForumReturnState,
  saveForumReturnState,
} from '@/utils/forum-return-state.js';
import {
  buildForumFeedSnapshotKey,
  clearForumFeedSnapshots,
  readForumFeedSnapshot,
  writeForumFeedSnapshot,
} from '@/utils/forum-feed-cache.js';
import {
  buildReplyDraft,
  shouldShowReplyTarget,
  resolveReplyUsername,
  calculateOptimisticLikeCount,
  shouldFallbackReplyPreview,
  buildFallbackReplyPreviewOptions,
  getLikeErrorToast,
  getForumImageKey,
  shouldRefetchReplyPreview,
  markReplyPreviewSnapshot,
} from '@/utils/forum-helpers.js';
import { captureOrigin } from '@/utils/motion-origin.js';
import { capturePageSnapshot } from '@/utils/page-snapshot.js';
import { prefersReducedMotion } from '@/utils/motion.js';
import { supabase } from '../../utils/supabase-client.js';
import { themeManager } from '@/utils/theme-manager.js';
import { getHomeCatAsset, isHomeCatTheme } from '@/utils/home-cat-theme.js';
import anniversaryForumImage from '@/assets/images/blockschool.webp';
import { addExperience } from '../../utils/xp.js';
import { logger } from '@/utils/logger.js';
import { getFollowing } from '@/utils/api/profile-api.js';
import {
  FORUM_DETAIL_IMAGE_TRANSFORM,
  FORUM_LIST_IMAGE_TRANSFORM,
  FORUM_LIST_IMAGE_TRANSFORM_MD,
  FORUM_LIST_IMAGE_TRANSFORM_SM,
  FORUM_LIST_LQIP_TRANSFORM,
  FORUM_POST_DRAFT_PREFIX,
  FORUM_POST_IMAGE_MAX_COUNT,
  FORUM_TAG_MAP,
  FORUM_TAG_OPTIONS,
  LIST_REPLY_PREVIEW_COUNT,
  POSTS_PER_PAGE,
  buildForumFeedParams,
} from './forum-config.js';

import { useForumImageModerationPreload } from './composables/useForumImageModerationPreload.js';

// Props
const props = defineProps({
  showHeader: { type: Boolean, default: true },
  embedded: { type: Boolean, default: false },
  // 外部接管「最新/关注/新闻/活动」筛选（用户空间社区段控驱动）：非空时隐藏内部筛选钮并跟随
  externalFeed: { type: String, default: '' },
  /* 周签到：**唯一实例在 ForumSectionShell**（分区 tab 行左侧那颗签到按钮用它），
     本组件的工具栏只读这个状态、点击向上转发。
     ⚠️ 不要在这里再 useWeeklyCheckin() 一次 —— 两层各持一份 ref 会出现
     「shell 显示已签、工具栏还显示签到」的双状态（2026-11-26 踩过）。 */
  hasSignedThisWeek: { type: Boolean, default: false },
});
// composer-state：发布会话（.mobile-composer-overlay）开关状态外报。
// 它被 Teleport 到 body，横屏下会盖住右区，外层（首页 / UserSpace 的左栏）
// 必须知道它开没开 —— 一是切换落点前要先收掉，二是左栏「发布」项的选中态。
// 真源只有本文件的 isMobileComposerOpen，外层一律经 ForumSectionShell 透传，别自己推。
const emit = defineEmits(['island-message', 'composer-state', 'open-weekly-checkin']);

/* ── 发帖面板按需加载 ────────────────────────────────────────────────
   它只在 `isMobileComposerOpen` 为真时才渲染（模板里 <Transition> + v-if），
   但此前是静态 import —— 首屏因此要多下 forum-feed-cache 的 23KB JS
   + 13KB CSS（实测 36KB gzip / 约 180ms），而绝大多数访客只是来看帖子的。
   顺带兑现：ImageEditModal 上一轮已改异步，但两者被合并进同一个 chunk，
   只要本组件还是静态 import，那份异步就形同虚设。

   silent 兜底的原因：面板自己有顶栏（返回 / 标题 / 发布），
   chunk 失败时留在加载态会盖住整个视口，什么都不渲染反而能退回帖子流。
   ⚠️ 不能在外层再包一层 v-if 或换掉 <Transition> 的 name ——
   离场动画靠 `.mobile-composer-*` 那几个 class，改名即失效。 */
const PostComposer = createPanelAsync(() => import('./components/PostComposer.vue'), {
  label: 'forum-post-composer',
  silent: true,
});

/* 论坛「问博莱克」内联回答卡片：必须懒加载 ——
   它 import 了 boh-markdown（markdown-vendor + ui-sanitize），静态引入会把这两个
   chunk 拽进 ForumMain 图；首次「问博莱克」才下载。
   ⚠️ 2026-11-26 19:22 恢复：上一轮迁移时声明被连带删除，只剩模板引用。 */
const BohForumAnswerCard = createPanelAsync(() => import('./components/BohForumAnswerCard.vue'), {
  label: 'forum-bolek-answer-card',
});

/* 论坛「问博莱克」内联回答卡片（2026-11-22）：必须懒加载 ——
   它 import 了 boh-markdown（markdown-vendor + ui-sanitize），静态引入会把这两个
   chunk 拽进 ForumMain 图（BohIsland.vue 头注释的前车之鉴）；首次「问博莱克」才下载。 */
/* ── 底栏切回「内容」：整页重挂不重播入场（2026-10-31）────────────────
   底栏「内容 / 我 / 图库」是独立路由，来回切 = 本组件整页重挂，
   `.posts-feed` 的 fade-in-up（1s + inline delay 0.2s）和卡片入场从 opacity 0
   重播一遍 —— 与用户报障「切到我的页面还是白屏」（UserSpaceMain 的
   tab-no-replay）同因的对称面。判据与那边一致：`history.state.back` 有值
   = 应用内导航（底栏切换 / 详情返回），跳过入场；冷加载（back 为 null）
   保留首次进场。CSS 见 styles/feed.css 末尾 `data-boh-nav-returning` 段。
   ⚠️ 必须 setup 同步打标（类名要赶在首帧绘制前），onUnmounted 摘掉。 */
if (typeof window !== 'undefined' && window.history?.state?.back) {
  document.documentElement.dataset.bohNavReturning = '1';
}

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const { isLoggedIn, showLoginModal } = storeToRefs(authStore);
const { userInfo } = authStore;
/* ===== 发帖图片配额（2026-12-03，plans/047）=====
   档位只决定「发帖器最多能选几张」：Standard 6 / Pro 8 / Max 12 / Ultra 18，
   每日 6 / 16 / 32 / 64。服务端 RPC 会再按档校验一次，这里只负责提前拦住。
   取不到档位时按 Standard 兜底（与服务端 guest/free 同口径），绝不放开到天花板。 */
const { fetchUserTier: fetchMyImageTier } = useUserTier();
const imagePostLimit = ref(imagePostLimitFor('free'));
const imageDailyLimit = ref(imageDailyLimitFor('free'));
/* 今日剩余张数：null = 还没查到（此时只按单帖上限拦），0 = 今天用完了。 */
const imageQuota = ref(null);
const imageRemainingToday = computed(() => {
  const quota = imageQuota.value;
  return quota && Number.isFinite(quota.remainingToday) ? quota.remainingToday : null;
});
const applyImageQuotaStatus = (status) => {
  if (!status) return;
  imageQuota.value = status;
  // 档位以服务端为准：本地档位表只用于离线兜底，避免两边各说一套。
  if (status.postLimit > 0) imagePostLimit.value = status.postLimit;
  if (status.dailyLimit > 0) imageDailyLimit.value = status.dailyLimit;
};
const refreshImageQuota = async () => {
  if (!isLoggedIn.value) {
    imageQuota.value = null;
    return;
  }
  applyImageQuotaStatus(await fetchImageQuotaStatus());
};
watch(
  () => userInfo?.id,
  async (id) => {
    /* 档位（get_user_subscription_tier）与配额状态（image_quota_status）互不依赖：
       前者只给离线兜底上限，后者直接带回服务端档位上限，故并行发出（省一段 RTT）。
       落值顺序保持与旧串行一致：先本地档位、再被服务端配额覆盖（applyImageQuotaStatus）。 */
    const tierPromise = id ? fetchMyImageTier(id) : Promise.resolve('free');
    const quotaPromise = isLoggedIn.value ? fetchImageQuotaStatus() : Promise.resolve(null);
    const tier = await tierPromise;
    imagePostLimit.value = imagePostLimitFor(tier);
    imageDailyLimit.value = imageDailyLimitFor(tier);
    if (!isLoggedIn.value) {
      imageQuota.value = null;
      return;
    }
    applyImageQuotaStatus(await quotaPromise);
  },
  { immediate: true },
);
const readActiveForumTheme = () => {
  if (typeof document === 'undefined') return themeManager.getTheme();
  const selectors = ['.forum-page', '.user-space-page', 'html'];
  for (const selector of selectors) {
    const theme = document.querySelector(selector)?.getAttribute('data-theme');
    if (isHomeCatTheme(theme)) return theme;
  }
  return themeManager.getTheme();
};
/* 主题订阅统一走 useThemePreference：挂载时按 readActiveForumTheme 覆盖初始主题，
   后续由 themeManager listener 同步 currentTheme / currentUiStyle。 */
const {
  currentTheme,
  currentThemePreference,
  uiStyle: currentUiStyle,
} = useThemePreference({
  resolveInitialTheme: readActiveForumTheme,
});
const isAnniversaryMcTheme = computed(() => currentTheme.value === 'anniversary-mc');
const showAnniversaryBg = ref(false);
let anniversaryObserver = null;
const anniversaryForumStyle = computed(() =>
  isAnniversaryMcTheme.value && showAnniversaryBg.value
    ? { '--forum-anniversary-image': `url(${anniversaryForumImage})` }
    : undefined,
);

const refreshUnreadCount = async () => {
  const notificationStore = await ensureNotificationStore();
  await notificationStore.refreshUnreadCount();
};

// 论坛数据
const forumData = shallowRef([]);
const isLoading = ref(true);
const isLoadingMore = ref(false);
const hasMoreData = ref(true);
const forumLoadError = ref('');
const currentPage = ref(1);
const nextPageCursor = ref('');
const viewMode = ref('all'); // 'all' | 'my'
const sortMode = ref('latest'); // 'latest' | 'hottest'
const searchQuery = ref('');
const searchKeyword = ref('');
const selectedTagFilter = ref('');
const selectedContentType = ref('');
const showFollowingOnly = ref(false);
const feedMode = ref('posts');
const highlightedPostIds = ref(new Set());
const likePulsePostIds = ref(new Set());
const replySuccessPostIds = ref(new Set());
const shareCopiedPostIds = ref(new Set());
const loadedForumImageKeys = ref(new Set());
const loadMoreSentinelRef = ref(null);
const uiAnimationTimers = new Map();

/* ── 搜索结果的入场编排（plans/035 §L4 第 5/6 条）──
   现状是「提交后 forumData 直接换掉，没有任何过渡」—— 用户感觉是「搜完了没反应」。
   时序必须挂在**数据到位**那一刻，不能挂在关键词变化上：关键词一变就播，
   播的还是上一批结果的动画，然后内容才换，等于把两件事拆开了。
   所以：关键词变了只挂起一个待播标记，等 forumData 落地再播。

   ⚠️ 这个标记是「一次性许可」，必须保证三种情况下被撤掉，否则会挂到下一次列表赋值上
   （翻页追加 / 乐观插入 / 换排序），表现为「什么都没搜，整屏却又入场了一次」：
   ① 请求失败 —— 错误分支不写 forumData，标记会永远留着；
   ② 从详情返回 —— `applyForumReturnStateFilters` 也会写 searchKeyword，那不是搜索；
   ③ 请求被取消/超时 —— 干脆给一个安全窗口，超时即撤。 */
const FEED_SWAP_ARM_MS = 3000;
const feedEntering = ref(false);
let pendingFeedSwap = false;
let feedEnterTimer = null;
let feedSwapArmTimer = null;

const disarmFeedSwap = () => {
  pendingFeedSwap = false;
  if (feedSwapArmTimer) {
    clearTimeout(feedSwapArmTimer);
    feedSwapArmTimer = null;
  }
};

/* plans/052：搜索迁出全屏页后，原先「关键词一变就挂起入场动画」的触发源没了。
   等价触发源落在这里 —— 列表内容整体换掉时（换排序 / 换分区 / 换标签 / 关注流）
   照样播一次入场。恢复返回态不播（见 suppressFeedSwapArm）。 */
const armFeedSwap = () => {
  pendingFeedSwap = true;
  if (feedSwapArmTimer) clearTimeout(feedSwapArmTimer);
  // 安全窗口：足够慢网跑到数据落地，又短到不会误伤下一次翻页
  feedSwapArmTimer = setTimeout(disarmFeedSwap, FEED_SWAP_ARM_MS);
};

/** 恢复返回态时的筛选赋值不算「用户操作」，不挂起动画。 */
let suppressFeedSwapArm = false;

const playFeedSwap = () => {
  if (prefersReducedMotion()) return;
  if (feedEnterTimer) clearTimeout(feedEnterTimer);
  // 先摘再挂 + 强制一帧，才能重播同一个 animation（纯 toggle class 不会重播）
  feedEntering.value = false;
  requestAnimationFrame(() => {
    feedEntering.value = true;
    feedEnterTimer = setTimeout(() => {
      feedEntering.value = false;
      feedEnterTimer = null;
    }, 1200);
  });
};

/* 关键词一变就收卡 + 清 hint（2026-11-22 / 2026-11-26 恢复）：
   内联卡片回答的是「这一问」，换词 / 清词后留着就是张过期答案。
   详情返回恢复的是同一个词（watch 不触发），真变了就说明语境已经换了。 */
watch(searchKeyword, () => {
  dismissInlineAsk();
  aiSearchHint.value = '';
});

watch(forumData, () => {
  if (!pendingFeedSwap) return;
  disarmFeedSwap();
  playFeedSwap();
});
const forumPageRef = ref(null);
const forumContainerRef = ref(null);
const { clearForumImageModerationPreloadTask, scheduleForumImageModerationPreload } =
  useForumImageModerationPreload(preloadForumImageModeration);

// 批量预取帖子作者的订阅等级：把原先 PostCard 挂载时各自发起的单发
// get_user_subscription_tier RPC 合并为一次 get_user_subscription_tiers 批量请求。
// useUserTier 内部预注册 in-flight，PostCard 并发的 fetchUserTier 会命中而不再发 RPC。
const { fetchUserTiersBatch: prefetchPostAuthorTiers } = useUserTier();
const prefetchAuthorTiersFor = (rows) => {
  if (!Array.isArray(rows) || !rows.length) return;
  const authorIds = [...new Set(rows.map((p) => p?.author_id).filter(Boolean))];
  if (authorIds.length) void prefetchPostAuthorTiers(authorIds);
};

const normalizeForumTagValue = (tag = '') => {
  const safeTag = String(tag || '')
    .trim()
    .toLowerCase();
  return FORUM_TAG_MAP[safeTag] ? safeTag : '';
};
const getForumTagLabel = (tag = '') => FORUM_TAG_MAP[normalizeForumTagValue(tag)]?.label || '';
const normalizeForumSortMode = (mode = '', fallback = 'latest') => {
  const safeMode = String(mode || '')
    .trim()
    .toLowerCase();
  return ['latest', 'hottest'].includes(safeMode) ? safeMode : fallback;
};
const getQueryString = (value) =>
  String(Array.isArray(value) ? value[0] || '' : value || '').trim();
const getForumReturnKey = () =>
  getForumReturnKeyFromQuery(route.query, props.embedded ? 'user-space' : 'forum');
const isHistoryReturnFromPostDetail = () => {
  if (typeof window === 'undefined') return false;
  const forwardPath = getQueryString(window.history.state?.forward);
  return forwardPath.startsWith('/forum/post/');
};
const shouldRestoreForumReturnState = () => {
  if (getQueryString(route.query.restore) === '1') return true;
  if (!isHistoryReturnFromPostDetail()) return false;
  return Boolean(readForumReturnState(getForumReturnKey()));
};
const getForumScrollContainer = () => {
  if (typeof window === 'undefined') return null;
  if (!props.embedded) return window;
  const tabPage = forumPageRef.value?.closest?.('.tab-page.posts-tab');
  if (!tabPage) return window;

  // Phones use document scrolling because nested viewport-height scrollers are
  // unreliable in WebKit. IntersectionObserver must use the same scroll root.
  const overflowY = window.getComputedStyle(tabPage).overflowY;
  return ['auto', 'scroll', 'overlay'].includes(overflowY) ? tabPage : window;
};
/* 横屏判据的**响应式**版本（2026-10-31）：`isForumLandscape()` 是时点函数，
   直接塞进 computed 不会随旋屏 / 拖窗重算 —— FAB 就会在转回竖屏后仍然不出现。
   刷新点复用已有的 resize / orientationchange 通道（updateMobileStatus，同一帧内
   只跑一次 rAF），判据本身仍取自 forum-viewport.js 的单源 query，不另写 matchMedia。

   ⚠️ 声明位置（2026-11-26）：必须在 useForumVirtualFeed 调用**之前** ——
   横屏三栏要把 `disableVirtualization` 传进去，晚声明就是 TDZ
   （本文件头部对「先用后声明」有同款警告）。 */
const isLandscapeViewport = ref(isForumLandscape());

const {
  activeForumWindowIndex,
  visibleForumPosts,
  virtualFeedTopSpacerHeight,
  virtualFeedBottomSpacerHeight,
  getVisiblePostIndex,
  setupForumLoadMoreObserver,
  setupForumWindowObserver,
  setupForumWindowObserverOnce,
  cleanupForumLoadMoreObserver,
  cleanupForumWindowObserver,
  stop: stopForumVirtualFeed,
} = useForumVirtualFeed({
  feedMode,
  forumData,
  forumPageRef,
  loadMoreSentinelRef,
  isLoading,
  isLoadingMore,
  hasMoreData,
  getScrollContainer: getForumScrollContainer,
  onLoadMore: () => fetchForumData(true),
  /* 横屏三栏禁用虚拟化（多栏与虚拟化的两个前提都冲突，见 composable 里的长注释）。
     `isLandscapeViewport` 的声明已上提到本调用之前（见上）。 */
  disableVirtualization: isLandscapeViewport,
});

// ===== 广告：列表信息流（当前落地订阅计划广告）=====
const { ads: activeAds, load: loadActiveAds } = useActiveAds('list_feed');
/** 右栏周报 + 信息流广告的「延后取数」状态（见 startDeferredSidebarLoad） */
let cancelDeferredSidebarLoad = null;
let deferredSidebarFallbackTimer = null;
let stopDeferredSidebarWatch = null;
let deferredSidebarStarted = false;

// 在可见帖子流中按 feed_interval 间隔插入广告卡片；广告项不带 data-forum-virtual-index，
// 因此不影响虚拟滚动的窗口观测与滚动位置对齐
const feedWithAds = computed(() => {
  const posts = visibleForumPosts.value;
  const list = activeAds.value;
  if (!list.length) {
    return posts.map((post, visIndex) => ({ isAd: false, key: post.id, post, visIndex }));
  }
  const interval = Math.max(2, Number(list[0].feed_interval) || 5);
  const out = [];
  let adCursor = 0;
  posts.forEach((post, visIndex) => {
    out.push({ isAd: false, key: post.id, post, visIndex });
    if ((visIndex + 1) % interval === 0) {
      const ad = list[adCursor % list.length];
      out.push({ isAd: true, key: `ad-${ad.id}-${visIndex}`, ad });
      adCursor += 1;
    }
  });
  return out;
});

/* ══ 横屏三栏（用户构思图 · plans/052）══════════════════════════════
   草图：左侧导航条 + 顶部 tab 区 + 搜索框 + **三栏「轻微错位」帖子流**。
   错位不是瀑布流（同顶线、只底部不齐），而是**各列出发点就错开**：
   左栏贴顶、中栏下沉一档、右栏再略回收 —— 三列顶端呈台阶状。

   为什么不用 CSS `columns`：多列布局强制各列从同一顶线开始，
   做不出「起点参差」；且卡片跨列断行控制脆弱。这里改成
   **按索引取模分列 + 各列独立 padding-top**，卡片模板零改动。

   只在横屏生效；竖屏返回 null，模板走原来的单列扁平流（零行为变化）。 */
const FEED_COLUMN_COUNT = 3;

const feedColumns = computed(() => {
  if (!isLandscapeViewport.value) return null;
  /* 极简模式：桌面也保持「连续内容流」单列（时间序），不做三栏错位分列。 */
  if (currentThemePreference.value === 'minimal') return null;
  const columns = Array.from({ length: FEED_COLUMN_COUNT }, () => []);
  /* 🔴 必须用**绝对下标**（getVisiblePostIndex）分列，绝不能用遍历的相对下标。
     相对下标随虚拟窗口平移：窗口滑动一条，所有卡片的 `index % 3` 全部改值，
     同一张卡下一次渲染就换到另一列 —— 用户看到的就是「整屏内容在闪」。
     绝对下标由帖子在 forumData 里的位置决定，与窗口怎么滑都无关。
     广告没有 visIndex（不参与虚拟窗口），退化为按渲染序占位即可。 */
  feedWithAds.value.forEach((item, renderIndex) => {
    const absoluteIndex = item.isAd
      ? feedWithAds.value.length + renderIndex // 广告：稳定的兜底下标
      : getVisiblePostIndex(item.visIndex);
    columns[absoluteIndex % FEED_COLUMN_COUNT].push(item);
  });
  return columns;
});

const getForumScrollMetrics = () => {
  const scroller = getForumScrollContainer();
  if (scroller && scroller !== window) {
    return {
      scrollTop: scroller.scrollTop || 0,
      clientHeight: scroller.clientHeight || 0,
      scrollHeight: scroller.scrollHeight || 0,
    };
  }
  return {
    scrollTop: window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0,
    clientHeight: window.innerHeight || document.documentElement.clientHeight || 0,
    scrollHeight: Math.max(
      document.documentElement.scrollHeight || 0,
      document.body.scrollHeight || 0,
    ),
  };
};
const scrollForumTo = (top = 0) => {
  const scroller = getForumScrollContainer();
  if (scroller && scroller !== window) {
    scroller.scrollTo({ top, behavior: 'auto' });
    return;
  }
  window.scrollTo({ top, behavior: 'auto' });
};
const refreshEmbeddedScroll = async () => {
  if (!props.embedded) return;
  await nextTick();
  setupForumLoadMoreObserver();
};
defineExpose({
  refreshEmbeddedScroll,
  // 横屏左栏等外部入口：延迟到调用时求值 —— openMobileComposer / closeMobileComposer /
  // focusForumSearch 定义在本文件更靠后的位置，直接引用会撞 TDZ
  /* ⚠️ 外部入口（横屏左栏「发布」）保持「直接打开发帖器」的原语义 ——
     `probe-composer-session-gate` 的 26 条断言全部建立在这个瞬时行为上。
     「帖子 / 影集」选择球已于 2026-12-16 移除。 */
  openComposer: () => openMobileComposer(),
  closeComposer: () => closeMobileComposer(),
  focusSearch: () => focusForumSearch(),
});
const getCurrentPageScrollY = () => {
  if (typeof window === 'undefined') return 0;
  return getForumScrollMetrics().scrollTop;
};

const buildForumReturnState = (postId = '') => ({
  source: props.embedded ? 'user-space' : 'forum',
  postId: String(postId || '').trim(),
  scrollY: getCurrentPageScrollY(),
  viewMode: viewMode.value,
  sortMode: sortMode.value,
  selectedTagFilter: selectedTagFilter.value,
  selectedContentType: selectedContentType.value,
  feedMode: feedMode.value,
  currentPage: currentPage.value,
  hasMoreData: hasMoreData.value,
});

const applyForumReturnStateFilters = (state = {}) => {
  // 这一路上的筛选赋值是「恢复」，不是用户操作：不挂起结果入场动画，
  // 否则「带着筛选去详情再返回」会给整屏播一次入场（2026-10-31 复核发现）。
  suppressFeedSwapArm = true;
  viewMode.value = state.viewMode === 'my' ? 'my' : 'all';
  sortMode.value = normalizeForumSortMode(state.sortMode, 'latest');
  selectedTagFilter.value = normalizeForumTagValue(state.selectedTagFilter || '');
  const savedContentType = String(state.selectedContentType || '')
    .trim()
    .toLowerCase();
  // 'info' 也要收：资讯分区切走再回来时，快照里的 contentType 不能被打回 ''
  selectedContentType.value = ['info', 'news', 'activity', 'post'].includes(savedContentType)
    ? savedContentType
    : '';
  feedMode.value = 'posts';
  // watcher 走 pre 队列，在同一轮 flush 里就消费掉了；nextTick 必定晚于它
  void nextTick().then(() => {
    suppressFeedSwapArm = false;
  });
};

const restoreForumScrollPosition = async (state = {}) => {
  if (typeof window === 'undefined') return;
  const targetScrollY = Math.max(0, Number(state.scrollY || 0));
  const targetPostId = String(state.postId || '').trim();
  await nextTick();

  const runRestore = () => {
    if (targetScrollY > 0) {
      scrollForumTo(targetScrollY);
    }
    if (!targetPostId) return;
    window.requestAnimationFrame(() => {
      const escapedPostId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(targetPostId)
          : targetPostId.replace(/"/g, '\\"');
      const selector = `[data-forum-post-id="${escapedPostId}"]`;
      const postEl = document.querySelector(selector);
      if (!postEl) return;
      const rect = postEl.getBoundingClientRect();
      const isVisible = rect.top >= 80 && rect.top <= window.innerHeight * 0.72;
      if (!isVisible) {
        postEl.scrollIntoView({ block: 'center', behavior: 'auto' });
      }
    });
  };

  window.requestAnimationFrame(runRestore);
};

const initializeForumData = async () => {
  if (!shouldRestoreForumReturnState()) {
    const snapshot = readForumFeedSnapshot(getForumFeedSnapshotKey());
    if (snapshot?.posts?.length) {
      forumData.value = prepareForumPosts(snapshot.posts);
      currentPage.value = snapshot.currentPage;
      nextPageCursor.value = snapshot.nextPageCursor;
      hasMoreData.value = snapshot.hasMoreData;
      prefetchAuthorTiersFor(snapshot.posts);
      void ensureQuotedPostsForReposts();
      isLoading.value = false;
      void fetchForumData(false, { background: true });
      return;
    }
    await fetchForumData();
    return;
  }

  const returnKey = getForumReturnKey();
  const savedState = readForumReturnState(returnKey);
  if (!savedState) {
    await fetchForumData();
    return;
  }

  applyForumReturnStateFilters(savedState);

  // 快照直跳：会话快照（2min TTL）覆盖目标页且含滚动锚点时，免掉「拉第 1 页 +
  // 逐页回放」的串行链（keyset 游标链天生串行，最多 12 连发，报告 §10 P1-3）。
  // 快照最多存 40 帖，页数深到被截断时放弃直跳，走原回放保证滚动锚点能落地。
  const desiredPage = Math.max(1, Math.min(12, Number(savedState.currentPage || 1)));
  const snapshot = readForumFeedSnapshot(getForumFeedSnapshotKey());
  const anchorPostId = String(savedState.postId || '').trim();
  const snapshotCoversAnchor =
    !anchorPostId ||
    (snapshot?.posts || []).some((post) => String(post?.id || '') === anchorPostId);
  const snapshotUntruncated = (snapshot?.posts?.length || 0) >= (desiredPage - 1) * POSTS_PER_PAGE;
  if (
    snapshot?.posts?.length &&
    Number(snapshot.currentPage || 1) >= desiredPage &&
    snapshotUntruncated &&
    snapshotCoversAnchor
  ) {
    forumData.value = prepareForumPosts(snapshot.posts);
    currentPage.value = snapshot.currentPage;
    nextPageCursor.value = snapshot.nextPageCursor;
    hasMoreData.value = snapshot.hasMoreData;
    isLoading.value = false;
    prefetchAuthorTiersFor(snapshot.posts);
    void ensureQuotedPostsForReposts();
    await restoreForumScrollPosition(savedState);
    clearForumReturnState(returnKey);
    return;
  }

  await fetchForumData();

  while (currentPage.value < desiredPage && hasMoreData.value) {
    await fetchForumData(true);
  }

  await restoreForumScrollPosition(savedState);
  clearForumReturnState(returnKey);
};
const forumMentionUsers = computed(() => {
  const seen = new Set();
  const users = [];
  const MAX_USERS = 40;
  const addUser = (username) => {
    const safeUsername = String(username || '').trim();
    if (!safeUsername || seen.has(safeUsername)) return;
    seen.add(safeUsername);
    users.push({ username: safeUsername });
  };
  forumData.value.forEach((post) => {
    if (users.length >= MAX_USERS) return;
    addUser(post?.author_username);
    if (Array.isArray(post?.replies)) {
      for (const reply of post.replies) {
        if (users.length >= MAX_USERS) break;
        addUser(reply?.author_username);
      }
    }
  });
  if (users.length < MAX_USERS && userInfo.username) addUser(userInfo.username);
  return users;
});

/* 签到逻辑已迁 src/views/Forum/composables/useWeeklyCheckin.js（plans/052）。 */

const newPost = ref({ title: '', content: '' });
const selectedPostTag = ref('daily');
const isSubmitting = ref(false);
const postImages = ref([]);
const postLocation = ref(null);
const isUploadingPostImage = ref(false);
const postImageUploadStatus = ref('');
const createSubmissionId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `00000000-0000-4000-8000-${`${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.slice(-12).padStart(12, '0')}`;
// ===== 即发即走：后台发布队列（与灵动岛/顶部常驻条联动，简化进度不暴露压缩/检测细节） =====
const publishQueueStore = useForumPublishQueueStore();
// 状态机与 worker（入队消费 / 岛同步 / 重试·取消·编辑·移除违规图 / 三条恢复路径）
// 已外搬到 ./composables/useForumPublishQueue.js（2026-10-30，审查报告 P1-1 第 1 步）。
// 这里只留 store 实例：下面还有几处直接读队列做判断（重复指纹、草稿恢复）。
// Phase 4（plans/023）：Cloud+「转为帖子」的一次性预填（读后即删，抑制本次会话的草稿恢复）
const convertPrefillApplied = ref(false);

onMounted(() => {
  try {
    const raw = sessionStorage.getItem('boh-cloud-convert-draft');
    if (!raw) return;
    sessionStorage.removeItem('boh-cloud-convert-draft');
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object') return;
    const urls = (Array.isArray(draft.images) ? draft.images : [])
      .map((url) => String(url || '').trim())
      .filter(Boolean);
    newPost.value = {
      title: String(draft.title || '').slice(0, 120),
      content: String(draft.content || ''),
    };
    postImages.value = urls.map((url, i) => ({
      uploadId: `cloud-convert-${Date.now()}-${i}`,
      url,
      publicId: '',
      uploadStatus: 'approved',
      sortOrder: i,
      file: null,
      localPreviewUrl: url,
    }));
    convertPrefillApplied.value = true;
    logger.info('forum', '已从 Cloud+ 预填发帖内容（转为帖子）');
  } catch (error) {
    logger.warn('forum', 'Cloud+ 转为帖子预填失败:', error);
  }
});

const isForumImageViewerOpen = ref(false);
const forumImageViewerImages = ref([]);
const forumImageViewerIndex = ref(0);
// 发布会话是发帖唯一入口：横屏左栏「发布」、窄屏 FAB、帖子详情编辑复用同一套组件。
const isMobileComposerOpen = ref(false);
/* 竖屏发布会话的缩放起点：从 FAB 的真实中心出发，关闭时缩回同一点。
   CSS 只消费这个变量，不在样式里写死右下角坐标（安全区 / embedded 抬升 / 旋转都会变）。 */
const mobileComposerTransformOrigin = ref('100% 100%');
/** 把 DOMRect 归一成 CSS transform-origin；FAB 必须真实渲染过（宽高为 0 时放弃）。 */
const resolveFabTransformOrigin = (rect) => {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
  return `${rect.left + rect.width / 2}px ${rect.top + rect.height / 2}px`;
};

const captureMobileComposerOrigin = () => {
  if (typeof document === 'undefined') return;
  const fab = document.querySelector('.mobile-compose-fab');
  if (!fab) return;
  const origin = resolveFabTransformOrigin(fab.getBoundingClientRect());
  if (origin) mobileComposerTransformOrigin.value = origin;
};

const releaseMobileComposerOrigin = () => {
  mobileComposerTransformOrigin.value = '100% 100%';
};

const savedPostDraft = ref(null);
// 图片管线的云端删除幂等锁已随管线搬到 composables/useForumDraftImagePipelines.js
const cooldownNow = ref(Date.now());
const postCooldownUntil = ref(0);
const replyCooldownUntil = ref(0);
const imageUploadCooldownUntil = ref(0);
let cooldownTimer = null;
let forumFetchSeq = 0;
let forumFetchAbortController = null;
let postDraftSaveTimer = null;
let postDraftSyncQueue = Promise.resolve(null);
// 草稿没有固定的自动保存定时器：仅在打开会话时对账、关闭确认保存、发布后清理。
// let autoSaveDraftTimer = null;
let postDraftRestoreSeq = 0;
const {
  readDraftClearedAt,
  clearDraftClearedMarker,
  readDraftPendingPush,
  markDraftPendingPush,
  clearDraftPendingPush,
  readPostDraft,
  writeLocalPostDraft,
  readAutoSaveDraft,
  writeAutoSaveDraft,
} = useForumPostDraftStorage({
  getUserId: () => userInfo.id,
  normalizeTag: normalizeForumTagValue,
  prefix: FORUM_POST_DRAFT_PREFIX,
  logger,
});

/* ===== 草稿跨实例同步（2026-10-26）=====
   为什么需要：首页 `/` 没有 keepAlive（离开即销毁、回来重建），UserSpace 是 keepAlive
   路由且分区壳 v-show 常驻 ⇒ 同一时刻可能存在**两个** ForumMain 实例，共享同一个
   localStorage key，却各持一份 newPost 副本。没有同步通道时：
     · A 实例发布/清空后，B 实例的编辑器仍留着旧稿 ⇒ 切回去像"内容复活"，点「保存草稿」
       还会把旧稿写回去覆盖 A 的新草稿；
     · 反之 A 保存草稿后 B 也看不到。
   ⚠️ 不能用 `storage` 事件：同一标签页内的写入不触发自己的 storage 事件，而两个宿主
   实例恰好都在同一个 tab 里 ⇒ 必须走同标签页广播（事件名见 storage 模块）。 */
const draftHostId = `draft-host-${Math.random().toString(36).slice(2)}-${Date.now()}`;

/** 编辑器里**能写进草稿**的图片 = 已上传完成的持久 URL。
 *  只有 blob 预览的图刷新后必然失效，写进暂存只会让"恢复了"变成一张打不开的灰块。 */
const getEditorPersistableImageUrls = () =>
  postImages.value
    .map((img) => String(img?.uploadedUrl || '').trim())
    .filter(Boolean)
    .slice(0, FORUM_POST_IMAGE_MAX_COUNT);

/** 有图还在上传/检测中 ⇒ 刷新必丢，必须算「未保存」。 */
const hasUnpersistedPostImages = () =>
  postImages.value.some((img) => !String(img?.uploadedUrl || '').trim());

/** 编辑器内容是否与某份草稿一致（= 没有未保存的改动）。判据实现与测试在 storage 模块，
 *  这里只做「从响应式状态取值」的适配 —— 别在本文件再抄一份判断逻辑。 */
const draftMatchesEditor = (draft) => {
  if (hasUnpersistedPostImages()) return false;
  return isDraftInSyncWithEditor({
    draft,
    title: newPost.value.title,
    content: newPost.value.content,
    hasImages: postImages.value.length > 0,
    imageUrls: getEditorPersistableImageUrls(),
  });
};

/** 编辑器里有「刷新/离开会丢」的内容 —— 比 hasUnsavedChanges() 多一层「是否已落草稿」，
 *  发布会话与新帖宿主共用同一判据（见 handleBeforeUnload）。
 *  2026-10-29：实时暂存也算「已落盘」—— 它就是为了让刷新不丢，落进暂存后再弹
 *  「是否保存草稿」只会教用户无视提示（真正会丢的只剩"图还在上传中"那条）。 */
const isEditorDirty = () =>
  !draftMatchesEditor(savedPostDraft.value) && !draftMatchesEditor(readAutoSaveDraft());

const notifyDraftChange = (reason = 'save') => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(FORUM_POST_DRAFT_CHANGE_EVENT, {
      detail: { hostId: draftHostId, reason, draft: readPostDraft() },
    }),
  );
};

const applyExternalDraftChange = (event) => {
  const detail = event?.detail;
  if (!detail || detail.hostId === draftHostId) return;
  const incoming = detail.draft || null;
  /* 对方明确清空了草稿 ⇒ 本实例**在飞**的恢复请求必须立刻失效。否则它会把
     "删除前读到的 localDraft" 当成较新的一份回写云端，僵尸草稿正是这么复活的
     （2026-10-29 事故：删掉「啊」后 updated_at 每次都被刷新回同一段文字）。 */
  if (!incoming) {
    postDraftRestoreSeq += 1;
    /* 还要掐掉本实例**待写**的实时暂存：另一个实例已经清了草稿，本实例若还有
       400ms 防抖没触发，它会在删除之后把同一段内容写回暂存 key —— 下次打开
       编辑器又被"恢复"，用户看到的就是"删了又冒出来"。 */
    if (autoSaveDraftTimer) {
      clearTimeout(autoSaveDraftTimer);
      autoSaveDraftTimer = null;
    }
    autoSaveDraftSignature = '';
  }
  // 编辑中（内容已偏离上一份已知草稿）就**只刷新草稿快照**，不动编辑器 ——
  // 否则会把用户正在打的字清掉。
  const editorFollowingDraft = draftMatchesEditor(savedPostDraft.value);
  savedPostDraft.value = incoming;
  if (!editorFollowingDraft) return;
  newPost.value = { title: incoming?.title || '', content: incoming?.content || '' };
  selectedPostTag.value = incoming?.tag || 'daily';
};

const savePostDraftToDatabase = (draft) => {
  const userId = String(userInfo.id || '').trim();
  if (!isLoggedIn.value || !userId) return Promise.resolve(null);

  // 云端草稿写入必须串行。否则旧的 upsert 可能在后发的 delete 之后才落库，
  // 导致用户明明选了“不保存/清空”，旧字符却又被恢复成草稿。
  const syncTask = async () => {
    try {
      if (!draft) {
        const result = await deleteForumPostDraft(userId);
        if (!result.ok) throw result.error;
        /* 删除成功 ⇒ 本机不再有"待同步"的改动（本地副本已一起删掉）。
           不清这个标记，下次任何一次保存都会被误判成"本地领先云端"而继续回写。 */
        clearDraftPendingPush(userId);
        /* ⚠️ 删除成功后**不清**「已清空」墓碑（2026-10-29 僵尸草稿事故）。
           清了墓碑 = 忘了"用户明确删过"这件事，任何仍持旧副本的代码路径（典型：另一个
           宿主实例正在 await 的 restorePostDraft，读到的 localDraft 还是删除前的值）
           都能把同一段文字重新 upsert 回来，且每写一次都会刷新 updated_at —— 用户看到
           的就是"删了又回来、怎么删都删不掉"。
           墓碑只在新草稿真正写成功后清（见下面 upsert 分支），语义才闭合。 */
        return null;
      }
      /* 写入前的墓碑守卫 —— 全部云端写入的唯一出口就在这一处，所以只在这里判一次：
         比"用户最后一次明确清空"更旧的草稿是陈旧副本，不许复活。用户主动保存时
         savedAt = Date.now()，必然大于墓碑，不受影响。 */
      if (Number(draft.savedAt || 0) <= readDraftClearedAt(userId)) {
        logger.debug('forum', '跳过陈旧草稿的云端回写（用户已明确清空过）');
        return null;
      }
      const result = await upsertForumPostDraft(userId, draft);
      if (!result.ok) throw result.error;
      clearDraftClearedMarker(userId);
      // 本地改动已落到云端 ⇒ 不再"待同步"，这是唯一清标记的地方（下载成功即事实）
      clearDraftPendingPush(userId);
      return result.data;
    } catch (error) {
      logger.warn('forum', '同步发帖草稿失败:', error);
      return null;
    }
  };

  const result = postDraftSyncQueue.then(syncTask, syncTask);
  postDraftSyncQueue = result.catch(() => null);
  return result;
};

const clearPostDraftSaveTimer = () => {
  if (postDraftSaveTimer) {
    clearTimeout(postDraftSaveTimer);
    postDraftSaveTimer = null;
  }
};

const schedulePostDraftDatabaseSync = (draft) => {
  clearPostDraftSaveTimer();
  postDraftSaveTimer = setTimeout(() => {
    postDraftSaveTimer = null;
    void savePostDraftToDatabase(draft);
  }, 900);
};

/* ===== 实时暂存（2026-10-29）：刷新 / 崩溃 / 误关标签页不丢内容与图片 =====
   为什么需要：草稿只在「关闭时点保存」才落盘，编辑期间没有任何副本 ⇒ 手滑刷新、
   渲染进程崩溃、手机切后台被杀，写的字和已上传的图一起消失（用户报障）。
   做法：编辑器开着时把当前状态 debounce 写进本机 key（`<prefix>_<uid>_autosave`），
   恢复时与正式草稿取"较新的那份"，图片按**已上传的持久 URL** 一起回来。
   它**不是**第二份草稿：不进云端、不进任何"草稿列表"，用户明确删除草稿时一起清。
   ⚠️ 只在编辑器开着时写：两个宿主实例同时写同一个 key 会互相覆盖，而且编辑器关掉后
      内容应该已经"被用户处理过"（保存/丢弃/已发布），不该再留副本。 */
let autoSaveDraftTimer = null;
let autoSaveDraftSignature = '';

const getEditorAutoSaveSignature = () =>
  JSON.stringify([
    String(newPost.value.title || ''),
    String(newPost.value.content || ''),
    normalizeForumTagValue(selectedPostTag.value) || 'daily',
    getEditorPersistableImageUrls(),
  ]);

const buildEditorAutoSaveDraft = () => {
  const title = String(newPost.value.title || '');
  const content = String(newPost.value.content || '');
  const tag = normalizeForumTagValue(selectedPostTag.value) || 'daily';
  const images = getEditorPersistableImageUrls().map((url) => ({ url }));
  if (!title.trim() && !content.trim() && !images.length) return null;
  const savedAt = Date.now();
  return images.length
    ? { title, content, tag, savedAt, images }
    : { title, content, tag, savedAt };
};

const writeAutoSaveNow = () => {
  autoSaveDraftSignature = getEditorAutoSaveSignature();
  writeAutoSaveDraft(buildEditorAutoSaveDraft());
};

/** 同步落盘：pagehide / beforeunload 里调 —— 那里不允许 await，debounce 也来不及跑。 */
const flushAutoSaveDraft = () => {
  if (autoSaveDraftTimer) {
    clearTimeout(autoSaveDraftTimer);
    autoSaveDraftTimer = null;
  }
  writeAutoSaveNow();
};

const scheduleAutoSaveDraft = () => {
  if (autoSaveDraftTimer) clearTimeout(autoSaveDraftTimer);
  autoSaveDraftTimer = setTimeout(() => {
    autoSaveDraftTimer = null;
    // 签名没变就别重写：输入法把同一个字反复提交、或 watch 因图片状态抖动触发时，
    // 每次写都会 new Date() 换 savedAt，白白让后面"取较新一份"的判断失真。
    if (getEditorAutoSaveSignature() === autoSaveDraftSignature) return;
    writeAutoSaveNow();
  }, 400);
};

const clearAutoSaveDraft = () => {
  if (autoSaveDraftTimer) {
    clearTimeout(autoSaveDraftTimer);
    autoSaveDraftTimer = null;
  }
  autoSaveDraftSignature = '';
  writeAutoSaveDraft(null);
};

/** 把暂存里的图片回填进编辑器。只在编辑器**一张图都没有**时补 ——
 *  已有图 = 活会话（用户刚选的、或正在上传的），拿暂存去比对替换只会把新选的图洗掉，
 *  而暂存的图本来也只是"上次的内容"，用户的新选择永远优先。 */
const restoreDraftImages = (images) => {
  const urls = (Array.isArray(images) ? images : [])
    .map((image) => String(image?.url || '').trim())
    .filter(Boolean)
    .slice(0, FORUM_POST_IMAGE_MAX_COUNT);
  if (!urls.length || postImages.value.length) return;
  postImages.value = urls.map((url, index) => ({
    uploadId: `draft-recover-${index}`,
    url,
    uploadedUrl: url,
    uploadStatus: 'approved',
    uploadStatusLabel: '已就绪',
    localPreviewUrl: '',
    file: null,
    sortOrder: index,
  }));
};

const applyDraftToEditor = (draft, { withImages = false } = {}) => {
  if (!draft) return;
  newPost.value = { title: draft.title || '', content: draft.content || '' };
  selectedPostTag.value = draft.tag || 'daily';
  if (withImages) restoreDraftImages(draft.images);
};

const restorePostDraft = async ({ preserveLocalEdits = false } = {}) => {
  // Phase 4（plans/023）：Cloud+「转为帖子」预填期间跳过恢复 —— 否则旧草稿会把
  // 用户刚选好的图覆盖掉。预填是一次性的（读后即删），抑制只作用于当前会话。
  try {
    if (convertPrefillApplied.value) return;
  } catch {
    /* ignore */
  }
  const restoreSeq = ++postDraftRestoreSeq;
  const localDraft = readPostDraft();
  const autoSavedDraft = readAutoSaveDraft();
  const localClearedAt = readDraftClearedAt();
  /* preserveLocalEdits：KeepAlive 唤醒 / 重新打开编辑器时的恢复，**不得**覆盖用户尚未
     保存的输入（与下面远端分支的 editorSnapshot 校验同一语义）。挂载/换账号仍走默认
     的「本地草稿优先回填」，否则做不到"下次打开接着写"。 */
  const canOverwriteEditor = !preserveLocalEdits || draftMatchesEditor(savedPostDraft.value);
  /* 本机两份副本取**较新**的那份：实时暂存写得更频繁、还能带图 ⇒ 通常它就是用户最后
     看到的内容；正式草稿在此基础上兜跨设备。 */
  const localBest =
    autoSavedDraft &&
    (!localDraft || Number(autoSavedDraft.savedAt || 0) >= Number(localDraft.savedAt || 0))
      ? autoSavedDraft
      : localDraft;
  savedPostDraft.value = localDraft;
  if (localBest && canOverwriteEditor) applyDraftToEditor(localBest, { withImages: true });
  notifyDraftChange('restore');

  const editorSnapshot = {
    title: String(newPost.value.title || ''),
    content: String(newPost.value.content || ''),
    tag: normalizeForumTagValue(selectedPostTag.value) || 'daily',
  };

  const userId = String(userInfo.id || '').trim();
  if (!isLoggedIn.value || !userId) return;

  try {
    const result = await getForumPostDraft(userId);
    if (restoreSeq !== postDraftRestoreSeq) return;
    if (String(userInfo.id || '').trim() !== userId) return;
    if (
      String(newPost.value.title || '') !== editorSnapshot.title ||
      String(newPost.value.content || '') !== editorSnapshot.content ||
      (normalizeForumTagValue(selectedPostTag.value) || 'daily') !== editorSnapshot.tag
    )
      return;
    if (!result.ok) throw result.error;

    const remoteDraft = result.data;
    /* 「本机能不能覆盖云端」的唯一判据：本机是否真的有一份**没同步成功的**改动。
       以前是 s(savedAt) 比大小猜 —— 那只说明"本机这份看起来更新"，不说明"云端欠它一次写入"。
       猜错的代价就是僵尸草稿：云端被别的设备删掉后，任何一台还留着旧副本的设备都会在
       "云端查不到"这一支里把它推回去。 */
    const canPushLocal = readDraftPendingPush() > 0;
    if (!remoteDraft) {
      /* 云端没有草稿（要么从没有过，要么被别处删掉了）。
         只有本机确实有待同步改动时才回写 —— 否则云端是权威，本机这份只是历史遗迹，
         留在编辑器里给用户看即可，**不许**推上去复活它（2026-10-29 跨设备僵尸草稿）。 */
      if (
        canPushLocal &&
        localBest &&
        (String(localBest.title || '').trim() || String(localBest.content || '').trim())
      ) {
        void savePostDraftToDatabase(localBest);
      }
      return;
    }

    // 如果上次云端删除因断网失败，用本地清空标记拦截旧草稿，
    // 并在恢复网络后继续删除，不让那个旧字符再次回填。
    if (localClearedAt && Number(remoteDraft.savedAt || 0) <= localClearedAt) {
      void savePostDraftToDatabase(null);
      return;
    }

    if (localBest && Number(localBest.savedAt || 0) > Number(remoteDraft.savedAt || 0)) {
      /* 本机内容更新：编辑器在上面已经回填过本机那份，这里不动编辑器。
         只在「确实有待同步改动」时才推云端 —— 否则（典型：只是本机暂存比云端新）
         推上去等于用没被用户确认过的内容覆盖云端草稿。 */
      if (canPushLocal) void savePostDraftToDatabase(localBest);
      return;
    }

    savedPostDraft.value = remoteDraft;
    writeLocalPostDraft(remoteDraft);
    /* 云端草稿没有图片列 ⇒ 这里只回填文字，图片保留编辑器/暂存里已有的那些
       （否则刚恢复的图会被"云端没有图"清掉）。 */
    if (canOverwriteEditor) applyDraftToEditor(remoteDraft);
    notifyDraftChange('restore-remote');
  } catch (error) {
    logger.warn('forum', '恢复发帖草稿失败:', error);
  }
};

const persistPostDraft = () => {
  try {
    const title = String(newPost.value.title || '');
    const content = String(newPost.value.content || '');
    const tag = normalizeForumTagValue(selectedPostTag.value) || 'daily';
    const hasContent = Boolean(title.trim() || content.trim());
    if (!hasContent) {
      /* 草稿结构只有 title/content/tag，图片存不进去 ⇒ 「只有图片、没有文字」时
         **不能**把已有草稿清掉：此前这条分支会 writeLocalPostDraft(null)，表现为
         用户点「保存草稿」反而把草稿删了（按钮文案与行为完全相反）。
         保留原草稿并直接返回；发布/关闭确认链会给出对应提示。 */
      if (postImages.value.length) {
        logger.debug('forum', '仅有图片、无文字：草稿不可保存，保留已有草稿');
        return;
      }
      writeLocalPostDraft(null);
      savedPostDraft.value = null;
      clearAutoSaveDraft();
      schedulePostDraftDatabaseSync(null);
      notifyDraftChange('clear');
      return;
    }
    const draft = { title, content, tag, savedAt: Date.now() };
    writeLocalPostDraft(draft);
    /* 本地已领先云端 ⇒ 打上「待同步」标记。写盘和置标记都发生在**云端写成功之前**，
       所以哪怕页面在这一刻被关掉（900ms 防抖没跑完），下次打开也知道"这份本机内容
       欠云端一次写入"，该推就推；反之没有这个标记就永远不许推（见 restorePostDraft）。 */
    markDraftPendingPush();
    savedPostDraft.value = draft;
    schedulePostDraftDatabaseSync(draft);
    notifyDraftChange('save');
  } catch (error) {
    logger.warn('forum', '保存发帖草稿失败:', error);
  }
};

/* 发布会话不再在编辑器内部显示「已自动保存 HH:mm」—— 手动草稿面板已移除，
   保存反馈只来自关闭确认链的成功 toast，不再持有一份无人读取的时间状态。 */

// 固定间隔的自动保存定时器已移除；草稿只在明确的保存/清理路径落盘。
// const clearAutoSaveDraftTimer = () => { ... };
// const startAutoSaveDraftTimer = () => { ... };

// ✨ 新增：hasUnsavedChanges函数（判断是否有未保存的编辑内容）
const hasUnsavedChanges = () => {
  const hasTitle = Boolean(String(newPost.value.title || '').trim());
  const hasContent = Boolean(String(newPost.value.content || '').trim());
  const hasImages = postImages.value.length > 0;
  return hasTitle || hasContent || hasImages;
};

// ✨ 新增：beforeunload事件处理（刷新页面时提示保存草稿 + 队列发送中提示）
const handleBeforeUnload = (e) => {
  /* 先把最后一点输入同步落进本机暂存（debounce 可能还没到）。这一步没有任何
     网络请求，纯 localStorage 写入，可以在卸载钩子里安全执行。 */
  if (isMobileComposerOpen.value) flushAutoSaveDraft();
  const hasPendingPublish = publishQueueStore.items.some((i) =>
    ['queued', 'uploading', 'publishing'].includes(i.state),
  );
  if (hasPendingPublish) {
    e.preventDefault();
    e.returnValue = '有内容正在发送，离开将中断发送';
    return e.returnValue;
  }
  /* 判据是 isEditorDirty()（编辑器内容 ≠ 已保存草稿），**不**再短路在
     `!isMobileComposerOpen` 上：发布会话未打开时直接放行，此前永远拿不到刷新保护
     ⇒ 宽屏写半天一刷新全丢、连提示都没有。而"内容已落草稿"时它返回 false，
     不会出现"只是回填了草稿也弹提示"的误报。 */
  if (!isEditorDirty()) return;

  e.preventDefault();
  e.returnValue = '编辑内容尚未保存，是否保存为草稿？';

  return e.returnValue;
};

const clearPostDraft = () => {
  try {
    // 让已经发出、但尚未返回的恢复请求立即失效，避免远端旧草稿回填。
    postDraftRestoreSeq += 1;
    if (postDraftSaveTimer) {
      clearTimeout(postDraftSaveTimer);
      postDraftSaveTimer = null;
    }
    // ✨ 移除：clearAutoSaveDraftTimer()调用
    // clearAutoSaveDraftTimer();
    writeLocalPostDraft(null);
    savedPostDraft.value = null;
    /* 实时暂存跟着一起清（2026-10-29）：清草稿的语义是"这份内容我不要了"，只清正式
       草稿而留着暂存，下次打开编辑器又会被原样恢复回来 —— 用户看到的就是"删不掉"。 */
    clearAutoSaveDraft();
    notifyDraftChange('clear');
    return savePostDraftToDatabase(null);
  } catch (error) {
    logger.warn('forum', '清理发帖草稿失败:', error);
    return Promise.resolve(null);
  }
};

const getCooldownSeconds = (until) =>
  Math.max(0, Math.ceil((Number(until || 0) - cooldownNow.value) / 1000));

const postCooldownSeconds = computed(() => getCooldownSeconds(postCooldownUntil.value));
const replyCooldownSeconds = computed(() => getCooldownSeconds(replyCooldownUntil.value));
const imageUploadCooldownSeconds = computed(() =>
  getCooldownSeconds(imageUploadCooldownUntil.value),
);

const replySubmitLabel = computed(() =>
  replyCooldownSeconds.value > 0 ? `${replyCooldownSeconds.value}s 后发送` : '发送',
);
const imageUploadCooldownLabel = computed(() =>
  imageUploadCooldownSeconds.value > 0 ? `${imageUploadCooldownSeconds.value}s 后上传` : '',
);

const ensureCooldownTimer = () => {
  if (cooldownTimer) return;
  cooldownTimer = setInterval(() => {
    cooldownNow.value = Date.now();
    if (
      postCooldownSeconds.value <= 0 &&
      replyCooldownSeconds.value <= 0 &&
      imageUploadCooldownSeconds.value <= 0
    ) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }, 1000);
};

const startActionCooldown = (target, seconds) => {
  const safeSeconds = Math.max(1, Number(seconds || 0));
  if (target === 'post') {
    postCooldownUntil.value = Date.now() + safeSeconds * 1000;
  } else if (target === 'reply') {
    replyCooldownUntil.value = Date.now() + safeSeconds * 1000;
  } else if (target === 'imageUpload') {
    imageUploadCooldownUntil.value = Date.now() + safeSeconds * 1000;
  }
  cooldownNow.value = Date.now();
  ensureCooldownTimer();
};

const getRetryAfterSeconds = (error, fallbackSeconds) => {
  const hintedSeconds = Number(error?.hint || 0);
  if (Number.isFinite(hintedSeconds) && hintedSeconds > 0) return Math.ceil(hintedSeconds);
  return Math.max(1, Number(fallbackSeconds || 1));
};

const getSecondsUntilNextShanghaiDay = () => {
  const now = new Date();
  const shanghaiNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }));
  const nextDay = new Date(shanghaiNow);
  nextDay.setHours(24, 0, 0, 0);
  return Math.max(1, Math.ceil((nextDay.getTime() - shanghaiNow.getTime()) / 1000));
};

const applyRateLimitCooldown = (error, fallbackTarget = 'post') => {
  if (error?.code !== 'FORUM_RATE_LIMIT') return false;
  const ruleCode = String(error.details || '').trim();
  if (ruleCode === 'POST_COOLDOWN') {
    startActionCooldown('post', getRetryAfterSeconds(error, 30));
  } else if (ruleCode === 'IMAGE_POST_COOLDOWN') {
    startActionCooldown('post', getRetryAfterSeconds(error, 180));
  } else if (ruleCode === 'IMAGE_10M_LIMIT') {
    startActionCooldown('post', getRetryAfterSeconds(error, 120));
  } else if (ruleCode === 'DAILY_IMAGE_POST_LIMIT') {
    startActionCooldown('post', getRetryAfterSeconds(error, getSecondsUntilNextShanghaiDay()));
  } else if (ruleCode === 'COMMENT_COOLDOWN') {
    startActionCooldown('reply', getRetryAfterSeconds(error, 10));
  } else if (ruleCode.startsWith('POST_')) {
    startActionCooldown('post', getRetryAfterSeconds(error, 60));
  } else if (ruleCode.startsWith('COMMENT_')) {
    startActionCooldown('reply', getRetryAfterSeconds(error, 30));
  } else {
    startActionCooldown(fallbackTarget, fallbackTarget === 'reply' ? 10 : 30);
  }
  return true;
};

const applyImageUploadRateLimitCooldown = (error) => {
  if (error?.code !== 'CLOUDINARY_UPLOAD_RATE_LIMIT') return false;
  startActionCooldown('imageUpload', getRetryAfterSeconds(error, 600));
  return true;
};

// 移动端判断（窄屏档；竖屏编辑器形态由 forum-viewport 单源判据驱动，不在此处手算）
const MOBILE_BREAKPOINT = 768;
const isMobile = ref(
  typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false,
);
let resizeRafId = null;
const updateMobileStatus = () => {
  if (resizeRafId) return;
  resizeRafId = requestAnimationFrame(() => {
    resizeRafId = null;
    isMobile.value = window.innerWidth <= MOBILE_BREAKPOINT;
    isLandscapeViewport.value = isForumLandscape();
  });
};

if (typeof window !== 'undefined') {
  updateMobileStatus();
}

// KeepAlive 失活守卫：UserSpace 是 keepAlive 路由，切到底栏其它 tab 后本组件（连同
// Teleport 到 body 的 FAB）仍然存活 —— 失活实例绝不允许再露 FAB，否则回到首页会出现
// 两个重叠的 + 号（2026-10-05 实测往返切换后 count=2）。非 keepAlive 宿主（首页）这两个
// 钩子不会触发，ref 保持初始 true，行为不变。
const isRouteInstanceActive = ref(true);
onActivated(() => {
  isRouteInstanceActive.value = true;
  setupForumPullToRefresh();
});
onDeactivated(() => {
  isRouteInstanceActive.value = false;
  cleanupForumPullToRefresh();
});

/**
 * 当前落点是不是「内容流」——只有这两种路由允许挂发帖入口。
 * 拼成独立函数是为了让 FAB 判定**先判落点**：以前 `!props.embedded` 直接 return true，
 * 排在路由判断之前，任何保活/过渡期的实例都能把 + 号浮到无关页面上
 * （2026-12-05 用户报障：生日会 /birthday 页面上浮着一个发帖按钮）。
 */
const isContentFeedRoute = () => {
  if (route.path === '/user-space') {
    /* 无 tab 参数 = 默认进方块 tab（useUserSpaceTabs initialTab='community'），同样算可见。 */
    const tab = getQueryString(route.query.tab);
    return tab === '' || tab === 'community';
  }
  if (route.path !== '/') return false;
  const view = getQueryString(route.query.view);
  return view === '' || isForumFeedSection(view);
};

const isForumComposerFabVisible = computed(() => {
  /* FAB 只属于「内容」——首页 feed 分区与 UserSpace 的「内容」tab 都算内容流，
     官方/成员 tab 与底栏其它落点（我/消息/AI）一律不挂载。
     2026-10-26：内嵌发帖器已废弃，FAB 是窄屏 feed 页唯一常驻发帖入口。
     横屏分栏另有左栏「发布」；两者都打同一场发布会话，不产生两套编辑状态。 */
  if (!isRouteInstanceActive.value) return false;
  /* 横屏（landscape + ≥1024 + ≥600）不挂 FAB（2026-10-31 用户报障「横屏为什么挂了个发帖悬浮按钮」）。
     该档位有 UserSpaceSideRail 的「发布」项（与 FAB 同一场发布会话），
     右下角再浮一个 + 号在桌面版式里就是纯多余的移动端残留。
     ⚠️ 判据必须与左栏可见性**同一组**（side-rail.css 首个 @media，单源 utils/forum-viewport.js）：
     手机横屏 / 折叠屏展开（<1024）左栏是 display:none，那里 FAB 仍是唯一发帖入口，不能一起砍。 */
  if (isLandscapeViewport.value) return false;
  if (feedMode.value !== 'posts') return false;
  /* 先判落点：不是内容流就一律不挂（含非内嵌实例与保活中的残留实例）。 */
  return isContentFeedRoute();
});

const openMobileComposer = () => {
  feedMode.value = 'posts';
  // 先拍 FAB 中心，再开 v-if；overlay 的 transform-origin 才能锚定到触发按钮。
  captureMobileComposerOrigin();
  /* 打开编辑器时按最新草稿对一次账（兜住"另一个宿主刚保存/清空"的情况）。
     preserveLocalEdits：另一个标签页/实例可能已经改过草稿，不能覆盖当前内存稿。 */
  void restorePostDraft({ preserveLocalEdits: true });
  isMobileComposerOpen.value = true;
};

const focusForumSearch = () => {
  router.push('/search');
  return true;
};

// ✨ 新增：取消确认逻辑（询问是否保存草稿）
const closeMobileComposer = async () => {
  /* ⚠️ 会话没开时必须是纯 no-op（2026-10-18 用户报障：点左栏「内容」/底栏「我的」无故弹
     「保存草稿」，而编辑器从未打开）。
     真因：外层闸门 dismissComposerSession() 对**每一次导航**都无条件调本函数，而本函数只
     看 hasUnsavedChanges() —— 那是「编辑器里有没有字」，不是「有没有正在编辑的会话」。
     restorePostDraft() 在 mount / 登录 / 换账号时会把本地或云端草稿回填进 newPost（设计如此，
     好让下次打开编辑器接着写），于是**只要存过草稿，newPost 就长期非空** ⇒ 每次点导航都被
     当成「用户正在离开编辑器」而弹确认；选「保存」还会原样再存一次，永远解不掉。
     同一份语义在 handleBeforeUnload 里已经写对了（`!isMobileComposerOpen.value ||` 短路），
     这里补齐即可。会话状态真源仍是 isMobileComposerOpen，别改成看 newPost。 */
  if (!isMobileComposerOpen.value) return;
  // 检查是否有未保存的内容
  if (hasUnsavedChanges()) {
    // 弹出确认框询问是否保存草稿
    const shouldSave = await requestConfirm({
      title: '保存草稿',
      message: '是否将当前编辑内容保存为草稿？',
      confirmText: '保存',
      cancelText: '不保存',
    });

    if (shouldSave) {
      // 用户确认保存
      persistPostDraft();
      clearPostDraftSaveTimer();
      await savePostDraftToDatabase(savedPostDraft.value);
      logger.debug('forum', '用户选择保存草稿并关闭编辑器');
    } else {
      // “不保存”不仅要清空编辑器，也要删除本地和云端的旧草稿（含实时暂存 —— 见 clearPostDraft）。
      void clearPostDraft();
      newPost.value = { title: '', content: '' };
      selectedPostTag.value = 'daily';
      postLocation.value = null;
      clearPostImages({ cleanup: true });
      logger.debug('forum', '用户选择不保存草稿并关闭编辑器');
    }
  } else if (savedPostDraft.value || readAutoSaveDraft()) {
    /* 内容为空但仍有旧草稿 = 用户进编辑器后把字全删了再关。此前这里直接跳过整个
       分支，本地/云端草稿原样留着 ⇒ 下次挂载 restorePostDraft 又把它填回编辑器
       （用户："我明明删了，怎么又回来了"）。删除意图必须落盘。
       只清正式草稿会漏掉"只有暂存、没有草稿"的情形，所以两者都要看。 */
    void clearPostDraft();
    logger.debug('forum', '内容已清空：同步删除残留草稿');
  }

  // 关闭前重新量一次：确认弹窗期间可能旋转、FAB 的 embedded 抬升也可能变化。
  captureMobileComposerOrigin();
  isMobileComposerOpen.value = false;
};

// 处理刷新请求：重置状态并重新加载论坛数据
const handleForumRefreshRequest = async () => {
  if (!isRouteInstanceActive.value) return;
  // 重置页码和状态
  currentPage.value = 1;
  nextPageCursor.value = '';
  hasMoreData.value = true;
  forumLoadError.value = '';
  /* ⚠️ 必须先显式失效再取数（2026-11-15 修）。
     getPosts 走 executeRead，TTL = LIST_DATA(30s)，cache key 只由查询条件决定 ——
     查询条件没变就等于「同一个请求」。不失效的话，用户点「我的方块」刷新时
     30 秒内会直接吃旧缓存，表现为「点了刷新没反应 / 新帖不出现」 */
  invalidateByTags(['posts']);
  // 滚动到顶部
  scrollForumTo(0);
  await fetchForumData(false, { allowSnapshot: false });
};

const {
  isActive: isForumPullActive,
  isRefreshing: isForumPullRefreshing,
  attach: setupForumPullToRefresh,
  detach: cleanupForumPullToRefresh,
} = useForumPullToRefresh({
  contentRef: forumContainerRef,
  getScrollContainer: () => {
    const declared = getForumScrollContainer();
    if (declared && declared !== window) return declared;
    let element = forumContainerRef.value?.parentElement;
    while (element && element !== document.body) {
      const style = window.getComputedStyle(element);
      if (
        ['auto', 'scroll', 'overlay'].includes(style.overflowY) &&
        element.scrollHeight > element.clientHeight + 24
      ) {
        return element;
      }
      element = element.parentElement;
    }
    return window;
  },
  isEnabled: () =>
    isRouteInstanceActive.value &&
    !isMobileComposerOpen.value &&
    !!forumPageRef.value &&
    forumPageRef.value.offsetParent !== null,
  onRefresh: handleForumRefreshRequest,
});

const handleForumPostDeleted = (event) => {
  const postId = String(event?.detail?.postId || '').trim();
  if (!postId) return;

  const previousPosts = forumData.value;
  const remainingPosts = previousPosts.filter((post) => String(post?.id || '') !== postId);
  if (remainingPosts.length !== previousPosts.length) {
    forumData.value = remainingPosts;
    expandedPostIds.value.delete(postId);
    if (activeReplyTarget.value?.postId === postId) {
      activeReplyTarget.value = null;
      delete replyDrafts.value[postId];
    }
  }

  clearForumFeedSnapshots();
  persistForumFeedSnapshot();
};

// 弹窗模式下列表不卸载：详情内编辑/点赞/评论后经此事件原地 patch 卡片（不可变更新触发 shallowRef）
const handleForumPostUpdated = (event) => {
  const detail = event?.detail || {};
  const postId = String(detail.postId || '').trim();
  const updated = detail.post;
  if (!postId || !updated) return;

  let patched = false;
  const nextPosts = (forumData.value || []).map((item) => {
    if (String(item?.id || '') !== postId) return item;
    patched = true;
    return {
      ...item,
      title: updated.title ?? item.title,
      content: updated.content ?? item.content,
      body: updated.body ?? item.body,
      tag: updated.tag ?? item.tag,
      location_name: updated.location_name ?? item.location_name,
      status: updated.status ?? item.status,
      like_count: Number(updated.like_count ?? item.like_count ?? 0),
      comment_count: Number(updated.comment_count ?? item.comment_count ?? 0),
      updated_at: updated.updated_at ?? item.updated_at,
    };
  });

  if (patched) {
    forumData.value = nextPosts;
    persistForumFeedSnapshot();
  }
};

onMounted(() => {
  setupForumPullToRefresh();
  if (forumPageRef.value && typeof IntersectionObserver !== 'undefined') {
    anniversaryObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            showAnniversaryBg.value = true;
            anniversaryObserver?.disconnect();
            anniversaryObserver = null;
          }
        });
      },
      { rootMargin: '100px' },
    );
    anniversaryObserver.observe(forumPageRef.value);
  } else {
    showAnniversaryBg.value = true;
  }
  restorePostDraft();
  // 不再启动固定间隔的自动保存定时器；挂载时只恢复草稿。
  // startAutoSaveDraftTimer();
  window.addEventListener('resize', updateMobileStatus);
  window.addEventListener('orientationchange', updateMobileStatus);
  // 监听刷新请求事件（从导航栏点击"我的方块"时触发）
  window.addEventListener('boh_forum_refresh_request', handleForumRefreshRequest);
  window.addEventListener('boh:forum-post-deleted', handleForumPostDeleted);
  window.addEventListener('boh:forum-post-updated', handleForumPostUpdated);
  // ✨ 新增：beforeunload事件监听（刷新页面时提示保存草稿）
  window.addEventListener('beforeunload', handleBeforeUnload);
  // 刷新 / 关闭 / 切后台被杀：同步落一次实时暂存（beforeunload 在移动端不一定来）
  window.addEventListener('pagehide', handleComposerPageHide);
  // 草稿跨实例同步：另一个宿主实例保存/清空草稿时，本实例跟着收敛（见 draftHostId 区块）
  window.addEventListener(FORUM_POST_DRAFT_CHANGE_EVENT, applyExternalDraftChange);

  /* 信息流广告（第 5 条之后）不在首屏可见区，却原本和 feed 同一 tick 发请求。
     实测（2026-11-16，本地 dev 探针）：挂载后多条请求同时在空中，
     request-core 的并发槽被占满，紧随其后的 get_user_subscription_tiers 与
     comments 只能排队等槽位。
     ⇒ 改成「首屏 feed 落地（isLoading 由真变假）之后再取」。
       ⚠️ 只用 requestIdleCallback 不够：主线程空闲时它 5ms 就会触发，
         必须挂在「feed 落地」这个真实信号上。
       ⚠️ 必须先建 watch 再调 initializeForumData：命中会话快照的分支会**同步**把
         isLoading 置假，晚建 watch 就永远收不到这次状态变化（只剩 6s 兜底）。
     广告插在第 5 条帖子之后（feed_interval 默认 5，最少 2），落在首屏折叠线以下，
     晚到也不会顶动可见内容。
     （周报已于 2026-11-26 整体退场：改由博莱克发布并在那边查看，本页不再拉取。） */
  stopDeferredSidebarWatch = watch(isLoading, (loading) => {
    if (!loading) startDeferredSidebarLoad();
  });
  deferredSidebarFallbackTimer = window.setTimeout(startDeferredSidebarLoad, 6000);

  void initializeForumData();
  setupForumLoadMoreObserver();
  setupForumWindowObserver();
  if (isLoggedIn.value) {
    scheduleForumImageModerationPreload();
  }
});

onActivated(() => {
  if (!props.embedded) return;
  const savedReturnState = readForumReturnState(getForumReturnKey());
  if (savedReturnState) {
    scrollForumTo(Math.max(0, Number(savedReturnState.scrollY || 0)));
    clearForumReturnState(getForumReturnKey());
  }
  updateMobileStatus();
  /* KeepAlive 唤醒时补一次草稿对账：本实例可能是几分钟前的副本，期间首页实例或
     另一个宿主已经改过/清过草稿。preserveLocalEdits 保证不覆盖用户尚未保存的输入。 */
  void restorePostDraft({ preserveLocalEdits: true });
  setupForumLoadMoreObserver();
  setupForumWindowObserverOnce();
  if (
    postCooldownUntil.value > Date.now() ||
    replyCooldownUntil.value > Date.now() ||
    imageUploadCooldownUntil.value > Date.now()
  ) {
    ensureCooldownTimer();
  }
  if (isLoggedIn.value) {
    scheduleForumImageModerationPreload();
  }
});

// ⚠️ 定义必须放在 onDeactivated 之前：两处生命周期收尾都要调用它。
/* 发帖器会话期间的 body 滚动锁 —— 走引用计数单源（2026-10-30 P3-1）。
   此前这里直写 `document.body.style.overflow`，且 onDeactivated / onUnmounted /
   提交后关闭三处都**无条件清零**：只要论坛先离场，就会把还在场的浮层
   （图片查看器、别的弹窗）的锁一起清掉 ⇒ 蒙层背后能滚（滚动穿透）。
   现在改成「只释放自己那一把」，别人的锁由别人自己放。 */
let composerScrollLockRelease = null;
const releaseComposerScrollLock = () => {
  composerScrollLockRelease?.();
  composerScrollLockRelease = null;
};
const syncComposerScrollLock = (isOpen) => {
  if (isOpen) {
    composerScrollLockRelease ??= acquireBodyScrollLock('forum-composer');
  } else {
    releaseComposerScrollLock();
  }
};

onDeactivated(() => {
  if (!props.embedded) return;
  cancelIdleReplyPrefetch();
  cleanupForumLoadMoreObserver();
  cleanupForumWindowObserver();
  clearForumImageModerationPreloadTask();
  if (forumImageLazyObserver) {
    forumImageLazyObserver.disconnect();
    forumImageLazyObserver = null;
  }
  if (cooldownTimer) {
    clearInterval(cooldownTimer);
    cooldownTimer = null;
  }
  releaseComposerScrollLock();
});

onUnmounted(() => {
  cleanupForumPullToRefresh();
  cancelIdleReplyPrefetch();
  cancelDeferredSidebarLoad?.();
  cancelDeferredSidebarLoad = null;
  stopDeferredSidebarWatch?.();
  stopDeferredSidebarWatch = null;
  if (deferredSidebarFallbackTimer) {
    clearTimeout(deferredSidebarFallbackTimer);
    deferredSidebarFallbackTimer = null;
  }
  stopForumVirtualFeed();
  anniversaryObserver?.disconnect();
  anniversaryObserver = null;
  clearForumImageModerationPreloadTask();
  // 图片卡顿提示的定时器已随管线搬到 composable，由它自己的 onUnmounted 收尾
  // ✨ 移除：clearAutoSaveDraftTimer()调用（函数已不存在）
  // clearAutoSaveDraftTimer();
  forumFetchAbortController?.abort?.();
  forumFetchAbortController = null;
  window.removeEventListener('resize', updateMobileStatus);
  window.removeEventListener('orientationchange', updateMobileStatus);
  window.removeEventListener('boh_forum_refresh_request', handleForumRefreshRequest);
  window.removeEventListener('boh:forum-post-deleted', handleForumPostDeleted);
  window.removeEventListener('boh:forum-post-updated', handleForumPostUpdated);
  // ✨ 新增：移除beforeunload事件监听
  window.removeEventListener('beforeunload', handleBeforeUnload);
  window.removeEventListener('pagehide', handleComposerPageHide);
  window.removeEventListener(FORUM_POST_DRAFT_CHANGE_EVENT, applyExternalDraftChange);
  if (resizeRafId) {
    cancelAnimationFrame(resizeRafId);
    resizeRafId = null;
  }
  releaseComposerScrollLock();
  void discardDraftPostImages({ silent: true });
  // 摘掉 setup 里打的「应用内导航返回」标记（见上方 setup 注释），别泄漏给下一个页面
  delete document.documentElement.dataset.bohNavReturning;
  if (postDraftSaveTimer) {
    clearTimeout(postDraftSaveTimer);
    postDraftSaveTimer = null;
  }
  if (cooldownTimer) {
    clearInterval(cooldownTimer);
    cooldownTimer = null;
  }
  uiAnimationTimers.forEach((timer) => clearTimeout(timer));
  uiAnimationTimers.clear();
  if (forumImageLazyObserver) {
    forumImageLazyObserver.disconnect();
    forumImageLazyObserver = null;
  }
  closeConfirm(false);
});

watch(isMobileComposerOpen, (isOpen) => {
  syncComposerScrollLock(isOpen);
  // 用户打开编辑器即为发图意图信号，移动端此时才开始预载检测模型
  if (isOpen) scheduleForumImageModerationPreload({ immediate: true });
  // 会话开关外报：外层左栏据此做「发布」选中态 + 切落点前先收会话
  emit('composer-state', isOpen);
});

/* 实时暂存触发器（2026-10-29）：编辑器开着时把输入与**已上传**图片 debounce 写本机。
   ⚠️ 逐项 getter，别写 `() => [...]` 里塞对象/数组：那会每次求值都换引用，
   一次打字触发 N 次写盘（同 useForumVirtualFeed 那条注释的坑）。 */
watch(
  [
    () => String(newPost.value.title || ''),
    () => String(newPost.value.content || ''),
    () => normalizeForumTagValue(selectedPostTag.value) || 'daily',
    () => getEditorPersistableImageUrls().join('\u0000'),
  ],
  () => {
    if (!isMobileComposerOpen.value) return;
    scheduleAutoSaveDraft();
  },
);

/* pagehide 而不是只在 beforeunload：iOS Safari / 微信 WebView 常直接杀进程，
   beforeunload 不一定触发，pagehide 是这里唯一靠得住的时机。
   只 flush、不去动云端 —— 卸载阶段任何 await 都不会被等。 */
const handleComposerPageHide = () => {
  if (!isMobileComposerOpen.value) return;
  flushAutoSaveDraft();
};

/** 换账号 / 登出时清掉内存里的编辑器副本。
 *  ⚠️ 只清内存，**不**调 clearPostDraft —— 那会把上一个账号的云端草稿真删掉。
 *  为什么必须清：restorePostDraft 在新账号名下读不到草稿时**不覆盖** newPost
 *  （设计如此，否则"什么都没有"会把编辑器清空），于是上一个账号的草稿会留在编辑器里，
 *  被下一个账号看到、甚至以新账号身份发出去。 */
const resetComposerEditorForAccountSwitch = () => {
  postDraftRestoreSeq += 1; // 让在飞的恢复请求失效，别把旧账号的草稿回填进来
  clearPostDraftSaveTimer();
  newPost.value = { title: '', content: '' };
  selectedPostTag.value = 'daily';
  postLocation.value = null;
  postImages.value = [];
  postImageUploadStatus.value = '';
  savedPostDraft.value = null;
};

watch(isLoggedIn, (loggedIn) => {
  if (postDraftSaveTimer) {
    clearTimeout(postDraftSaveTimer);
    postDraftSaveTimer = null;
  }
  if (loggedIn) {
    restorePostDraft();
    scheduleForumImageModerationPreload();
    return;
  }
  void discardDraftPostImages({ silent: true });
  feedMode.value = 'posts';
  resetComposerEditorForAccountSwitch();
  restorePostDraft();
});

watch(
  () => userInfo.id,
  (userId, previousUserId) => {
    if (postDraftSaveTimer) {
      clearTimeout(postDraftSaveTimer);
      postDraftSaveTimer = null;
    }
    if (previousUserId && previousUserId !== userId) {
      void discardDraftPostImages({ silent: true });
      resetComposerEditorForAccountSwitch();
    }
    restorePostDraft();
  },
);

// 不再按输入 watch 自动保存草稿；恢复、关闭确认与发布清理是仅有的草稿路径。
// watch(
//   () => [newPost.value.title, newPost.value.content, selectedPostTag.value],
//   () => {
//     persistPostDraft();
//   }
// );

/* ⚠️ 必须逐项 watch，不能写 `() => [ ... ]`：getter 每次求值都返回新数组，
   依赖里又含 `forumData.value`（shallowRef）⇒ 发布进度每 300ms 换一次数组引用
   就会触发一次回调，把虚拟列表的 IntersectionObserver 重建一遍（详见
   useForumVirtualFeed 里 visibleForumPostSignature 的注释）。逐项 watch 之后，
   进度 tick 不改 length ⇒ 不再触发。 */
watch(
  [() => forumData.value.length, feedMode, hasMoreData, isLoading],
  () => {
    setupForumWindowObserverOnce();
  },
  { flush: 'post' },
);

// 外部 feed 接管（用户空间社区段控）：latest/following/news/activity → 关注态 + 内容类型一次同步（单次 fetch）
watch(
  () => props.externalFeed,
  (val, prev) => {
    const nextFollowing = val === 'following';
    /* 2026-10-22：论坛把「新闻」「活动」并成「资讯」一席 ⇒ news 分区现在要**同时**
       展示两类官方内容，所以映射到 kindFilter 'info'（= news + activity，
       见 post-api 的 normalizeForumKindFilter）。activity 分区保留原映射，
       让旧深链 `?view=activity` 仍可用。 */
    const nextKind = val === 'news' ? 'info' : val === 'activity' ? 'activity' : '';
    if (nextFollowing && !isLoggedIn.value) return; // 与 setFeedMode 一致：关注流需登录
    if (showFollowingOnly.value === nextFollowing && selectedContentType.value === nextKind) {
      return;
    }
    showFollowingOnly.value = nextFollowing;
    selectedContentType.value = nextKind;
    feedMode.value = 'posts';
    /* 分区互切不走「整屏播放入场」：外层已有轻量交叉淡入，这里再挂 is-feed-entering
       会和它叠成双层 opacity 动画（先暗再亮）。抑制标记同步置顶，nextTick 后放开。
       切到隐藏中的 feed（如官方/成员回落成 latest）时不动滚动位置。 */
    if (prev !== undefined) {
      suppressFeedSwapArm = true;
      void nextTick().then(() => {
        suppressFeedSwapArm = false;
      });
      if (forumPageRef.value?.offsetParent !== null) {
        /* 换分区一律回顶并重置虚拟窗口：否则从列表深处切过去会停在上一个分区的
           activeForumWindowIndex，新列表前面出现空白/错位。 */
        activeForumWindowIndex.value = 0;
        scrollForumTo(0);
      }
    }
    /* ⚠️ 必须延到本组件 setup 跑完之后再取数（微任务即可）：
     immediate 会在 setup 中途同步回调，而 fetchForumData 是下方才声明的 const
     —— 直接调用就是 TDZ ReferenceError（Cannot access 'fetchForumData' before initialization）。
     实测触发路径：点「关注 / 新闻 / 活动」→ 这里进不去前面的 early return → 整页被
     全局错误边界接管成「页面出了问题」。状态同步赋值保持同步（首帧样式不吃延迟）。 */
    void Promise.resolve().then(() => fetchForumData());
  },
  { immediate: true },
);

watch(showFollowingOnly, (val) => {
  if (val && viewMode.value === 'my') {
    viewMode.value = 'all';
  }
});

watch(
  () => [
    viewMode.value,
    sortMode.value,
    searchKeyword.value,
    selectedTagFilter.value,
    selectedContentType.value,
    showFollowingOnly.value,
  ],
  () => {
    if (viewMode.value === 'my') {
      showFollowingOnly.value = false;
    }
    activeForumWindowIndex.value = 0;
    if (!suppressFeedSwapArm) scrollForumTo(0);
  },
);

/* 列表整体换内容 → 播一次入场（旧实现在 searchKeyword watch 里，搜索迁出后搬到这里）。
   覆盖：换排序 / 换内容分区 / 换标签 / 关注流切换 / 搜索词经深链带入。 */
watch(
  () => [
    sortMode.value,
    selectedTagFilter.value,
    selectedContentType.value,
    showFollowingOnly.value,
    searchKeyword.value,
  ],
  (next, prev) => {
    if (!prev) return; // 首次求值不是用户操作
    if (suppressFeedSwapArm) return;
    armFeedSwap();
  },
);

// 帖子列表预览：保留用户原始排版，溢出交给 CSS 控制（5 行 max-height）。
// 「...」是否出现由 PostCard 实测（P2-4），这里不再做字数/行数估算。

/* 标题/正文提取：单源在 `@/utils/forum-post-format.js` 的 `extractDisplayPostTitle/Body`
   （2026-10-30 P2-3 收口；此前 ForumMain 与 PostDetailMain 各有一份逐字副本）。
   注意那是**展示口径**（宽松，任意位置 `【…】` 都算标题），与写库用的锚定契约不同，
   别拿 `splitForumPostContent` 替换。 */

/* `isBodyPreviewOverflowLikely` 已删除（2026-10-17 P2-4）：按字数/行数估算「会不会溢出」
   与 CSS 的 5 行 max-height 不同源，边界处文字被静默切断在句中、连省略号都没有。
   「...」的判定改在 PostCard 内实测 `scrollHeight > clientHeight`（与 CSS 同一条约束）。 */

const getPostImages = (post) => {
  const images = Array.isArray(post?.images) ? post.images.filter((image) => image?.url) : [];
  if (images.length) return images;

  const coverUrl = String(post?.cover_image_url || post?.coverImageUrl || '').trim();
  if (!coverUrl) return [];
  const rawCoverUrl = String(post?.cover_image_url_raw || coverUrl).trim();
  // 官方卡（新闻/活动镜像）的 cover_image_url 可能是新闻/活动库里的 Vite 资源引用
  // （如 @/assets/images/xxx.webp，老数据为 .png，同目录有同名 webp 兜底），
  // 必须经 getImageUrl 解析成打包 URL，否则 <img> 直接裂图；data:/http 原样直通。
  const resolvedCoverUrl = getImageUrl(coverUrl, { silent: true }) || coverUrl;
  const resolvedRawCoverUrl = getImageUrl(rawCoverUrl, { silent: true }) || rawCoverUrl;
  return [
    {
      id: `${String(post?.id || 'post').trim() || 'post'}-cover`,
      url: getCloudinaryTransformedUrl(resolvedCoverUrl, FORUM_LIST_IMAGE_TRANSFORM),
      originalUrl: resolvedRawCoverUrl,
      detailUrl: getCloudinaryTransformedUrl(resolvedRawCoverUrl, FORUM_DETAIL_IMAGE_TRANSFORM),
      srcset: [
        `${getCloudinaryTransformedUrl(resolvedRawCoverUrl, FORUM_LIST_IMAGE_TRANSFORM_SM)} 360w`,
        `${getCloudinaryTransformedUrl(resolvedRawCoverUrl, FORUM_LIST_IMAGE_TRANSFORM_MD)} 540w`,
        `${getCloudinaryTransformedUrl(resolvedRawCoverUrl, FORUM_LIST_IMAGE_TRANSFORM)} 720w`,
      ].join(', '),
      lqipUrl: getCloudinaryTransformedUrl(resolvedRawCoverUrl, FORUM_LIST_LQIP_TRANSFORM),
      width: Number(post?.cover_image_width || post?.coverImageWidth || 0),
      height: Number(post?.cover_image_height || post?.coverImageHeight || 0),
      sortOrder: 0,
    },
  ];
};

const FORUM_IMAGE_LAZY_ROOT_MARGIN = '300px 0px';
const FORUM_IMAGE_LAZY_THRESHOLD = 0.01;
let forumImageLazyObserver = null;

const getForumImageLazyObserver = () => {
  if (forumImageLazyObserver) return forumImageLazyObserver;
  if (typeof IntersectionObserver === 'undefined') return null;
  forumImageLazyObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const img = entry.target;
        const src = img.dataset.lazySrc;
        const srcset = img.dataset.lazySrcset;
        if (src) {
          img.src = src;
          delete img.dataset.lazySrc;
        }
        if (srcset) {
          img.srcset = srcset;
          delete img.dataset.lazySrcset;
        }
        forumImageLazyObserver.unobserve(img);
      }
    },
    { rootMargin: FORUM_IMAGE_LAZY_ROOT_MARGIN, threshold: FORUM_IMAGE_LAZY_THRESHOLD },
  );
  return forumImageLazyObserver;
};

const observeForumLazyImage = (el) => {
  if (!el || !el.dataset?.lazySrc) return;
  const observer = getForumImageLazyObserver();
  if (observer) {
    observer.observe(el);
  } else {
    el.src = el.dataset.lazySrc;
    if (el.dataset.lazySrcset) el.srcset = el.dataset.lazySrcset;
  }
};

const prepareForumPostForDisplay = (post, index = 0) => {
  const preparedPost = { ...post };
  /* 首屏前 2 张卡片的首图走 eager + fetchpriority=high（2026-11-14，性能勘察 §5 P0）。
   *
   * 为什么不是 1：列表数据回来时已经过了 6–8 s，那时真正落进视口的往往**不是第 1 帖**
   * （首帖可能是纯文字 / 官方新闻卡），LCP 元素实测就是 `img.image-post-thumb`，
   * 但它走的是 IO 懒加载通道 —— 要等 IO 回调才把 data-lazy-src 写进 src，
   * 等于把 LCP 的下载起点又推后一帧 + 一次调度。
   * 为什么不是 3：eager 会抢带宽，1.6 Mbps 下每多一张就多摊一份，收益迅速转负。
   *
   * CLS 不靠 width/height 属性兜：`.image-post-thumb-shell` 有 width + aspect-ratio（4/3，
   * 单图 16/9），图片没到时盒子已经定尺，所以这里的尺寸属性只作次要提示。 */
  const isEager = index < 2;
  // 全量图列表（单一来源）：列表 RPC 最多只回 4 张（SQL limit 4），横向图片条
  // 直接渲染它；滚近末尾/打开大图时经 ensureForumPostFullImages 按需补全剩余张数。
  // eager 只给首屏前 2 帖的首图（见上），首屏外开销仍由 LQIP+lazy 承担。
  const allImages = getPostImages(preparedPost).map((image, imageIndex) => ({
    ...image,
    eager: isEager && imageIndex === 0,
  }));
  const imageCount = Math.max(Number(preparedPost.image_count || 0), allImages.length);

  // 转发帖（post_kind=repost）只存转发留言，原帖经 repost_of_post_id 引用，
  // 由 ensureQuotedPostsForReposts 回源后在卡片引用框展示；标题先兜底避免"无标题"
  // （normalizePostListRecord 会把无【】的 content 拆出 title='无标题'，一并排除）
  const preparedTitle = String(preparedPost.title || '').trim();
  preparedPost.displayTitle =
    preparedPost.post_kind === 'repost' && (!preparedTitle || preparedTitle === '无标题')
      ? '转发动态'
      : extractPostTitle(preparedPost);
  preparedPost.displayBody = extractPostBody(preparedPost);
  // ⚠️ `isBodyOverflowLikely` 已删除（2026-10-17 P2-4）：「...」是否出现改由 PostCard
  // 实测 `scrollHeight > clientHeight`（与 CSS 的 5 行 max-height 同源）。
  // 这里的字数/行数估算会漏判 —— 估算说「不超」但实际折行更多时，文字被静默切断在句中。
  preparedPost.tag = normalizeForumTagValue(preparedPost.tag);
  preparedPost.tagLabel = ['news', 'activity'].includes(preparedPost.post_kind)
    ? ''
    : getForumTagLabel(preparedPost.tag);
  preparedPost.allImages = allImages;
  preparedPost.hasImages = allImages.length > 0;
  preparedPost.imageCount = imageCount;
  // hiddenImageCount = 尚未拉进 allImages 的张数（列表截断所致）；横条末尾"+N 张"占位卡用它
  preparedPost.hiddenImageCount = Math.max(0, imageCount - allImages.length);
  preparedPost.hasMultipleImages = imageCount > 1;
  preparedPost.imageLoading = isEager ? 'eager' : 'lazy';
  return preparedPost;
};

const prepareForumPosts = (posts = [], startIndex = 0) =>
  Array.isArray(posts)
    ? posts
        .filter((post) => {
          // 类型派生单源（P2-2）。视图层兜底是 'unknown'，与数据层的 'post' 不同 ——
          // 这是历史口径，别统一（matchesForumContentKind 把两者都归进「普通帖」）。
          const kind = deriveForumPostKind(post, { fallback: 'unknown' });
          /* 「论坛」= 普通帖 + 用户转发（repost）、「资讯」= 官方新闻 + 活动 ——
             口径统一在 post-api 的 matchesForumContentKind，别在这里再写一份
             （2026-10-22 就是这里只写了精确匹配，把资讯过滤成了空列表）。 */
          return matchesForumContentKind(kind, selectedContentType.value);
        })
        .map((post, index) => prepareForumPostForDisplay(post, startIndex + index))
    : [];

const hydrateOfficialPostKinds = async (posts = []) => {
  const safePosts = Array.isArray(posts) ? posts : [];
  const ids = safePosts.map((post) => post?.id).filter(Boolean);
  if (!ids.length) return safePosts;
  // 类型回源只补「行里没有 post_kind」的帖子：keyset 直查行自带 posts 表真值
  //（DB 零空值，2026-10-05 实测 145/145）；list_forum_posts RPC 24 列里没有
  // post_kind，搜索/排序/关注路径的行才需要回源 —— 官方帖类型历史事故守卫保留。
  const missingKindIds = [
    ...new Set(safePosts.filter((post) => post?.id && !post.post_kind).map((post) => post.id)),
  ];
  const metadata = new Map();
  if (missingKindIds.length) {
    // 数据层收口（2026-12-25）：原来这里直连 posts 表，绕过了 executeRead 的
    // 在途去重 / 超时 / 重试；现在走 post-api 的 getPostMetadataByIds（LIST_DATA + tag posts）。
    const { data } = await getPostMetadataByIds(missingKindIds);
    for (const row of Array.isArray(data) ? data : []) metadata.set(row.id, row);
  }
  // 目录（news/activities）只被「缺类型或缺封面」的帖子消费；5min memo 见 official-directory.js
  // 目录（news/activities）只被「缺类型」或「官方卡缺封面」的帖子消费。
  // ⚠️ 旧判据把「任何缺封面的帖子」都算成需要目录 —— 实测 66/162 帖是纯文字帖无封面，
  // 于是几乎每次进 feed 都要拉两张表。普通帖的封面缺失与目录无关（目录只提供官方配图）。
  const needsDirectory = safePosts.some((post) => {
    if (!post) return false;
    const meta = metadata.get(post.id);
    const kind = post.post_kind || meta?.post_kind || '';
    const cover = post.cover_image_url || meta?.cover_image_url || '';
    // 类型未定：目录的 titleIndex 仍要参与 deriveForumPostKind 的派生，必须拉
    if (!kind) return true;
    return !cover && (kind === 'news' || kind === 'activity');
  });
  const { newsByTitle, activityByTitle } = needsDirectory
    ? await loadOfficialDirectory()
    : { newsByTitle: new Map(), activityByTitle: new Map() };
  return safePosts.map((post) => ({
    ...post,
    post_kind:
      metadata.get(post.id)?.post_kind ||
      // 派生单源（P2-2）：这里比列表链路多一层「按标题去官方目录认」的兜底，
      // 通过 titleIndex 传入，而不是再写一份前缀判断。
      deriveForumPostKind(post, {
        fallback: 'unknown',
        titleIndex: { newsByTitle, activityByTitle },
      }),
    cover_image_url:
      post.cover_image_url ||
      metadata.get(post.id)?.cover_image_url ||
      newsByTitle.get(String(post.title || '').trim())?.image ||
      activityByTitle.get(String(post.title || '').trim())?.image ||
      '',
  }));
};

const getForumFeedSnapshotKey = () =>
  buildForumFeedSnapshotKey({
    userId: isLoggedIn.value ? userInfo.id : 'guest',
    viewMode: viewMode.value,
    sortMode: sortMode.value,
    searchKeyword: searchKeyword.value,
    tagFilter: selectedTagFilter.value,
    contentType: selectedContentType.value,
    followingOnly: showFollowingOnly.value,
  });

const persistForumFeedSnapshot = () => {
  if (feedMode.value !== 'posts' || forumLoadError.value) return;
  // 乐观帖不落快照，避免刷新后残留
  const snapshotPosts = forumData.value.filter((p) => !p._optimistic);
  writeForumFeedSnapshot(getForumFeedSnapshotKey(), {
    posts: snapshotPosts,
    currentPage: currentPage.value,
    nextPageCursor: nextPageCursor.value,
    hasMoreData: hasMoreData.value,
  });
};

// 大图浏览器图片匹配键：以原图 URL 为准（列表预览与按需补全的 transforms 不同）
const forumImageMatchKey = (image) => String(image?.originalUrl || image?.url || '').trim();

const resolveForumViewerStartIndex = (images, target) => {
  const wanted = forumImageMatchKey(target);
  if (!wanted) return 0;
  const at = images.findIndex((image) => forumImageMatchKey(image) === wanted);
  return at >= 0 ? at : 0;
};

// 按需补全帖子全量图片（唯一入口，横向图片条滚近末尾与大图打开共用）：
// 列表 RPC 只回 4 张，超过部分从 forum_post_images 表取。in-flight 去重防滚动抖动重复请求。
const forumFullImagesInFlight = new Set();
const ensureForumPostFullImages = async (post) => {
  if (!post?.id || post?._optimistic) return null;
  const loadedCount = Array.isArray(post?.allImages) ? post.allImages.length : 0;
  if (!loadedCount || Number(post?.imageCount || 0) <= loadedCount) return null;
  if (forumFullImagesInFlight.has(post.id)) return null;
  forumFullImagesInFlight.add(post.id);
  try {
    const result = await getForumPostImages(post.id);
    if (!result?.ok || !Array.isArray(result.data)) return null;
    const fullImages = result.data.filter((image) => image?.url);
    if (fullImages.length <= loadedCount) return null;
    patchPostImageStats(post, fullImages);
    return fullImages;
  } finally {
    forumFullImagesInFlight.delete(post.id);
  }
};

// 横向图片条滚近末尾：补全剩余图片，占位"+N 张"卡随 hiddenImageCount 归零消失
const handleStripLoadMore = (post) => {
  void ensureForumPostFullImages(post);
};

// 大图查看器的来源前缀（plans/035 §L1）：同一帖的多张图共用一个前缀，
// 关闭时若当前图已翻页（没有自己的 origin），仍能退回到「这一个帖子的某张缩略图」。
const forumImageViewerOriginKey = ref('');

const openForumImageViewer = (post, index = 0, event) => {
  const baseImages = (Array.isArray(post?.allImages) ? post.allImages : []).filter(
    (image) => image?.url,
  );
  if (!baseImages.length) return;
  const clickedImage =
    baseImages[Math.min(Math.max(Number(index || 0), 0), baseImages.length - 1)] || null;
  // 采集「从哪张缩略图点开的」：必须是真正被点的那个 shell 本身，
  // 不能取卡片（卡片跨多张图，用卡片矩形放大等于没有来处）
  const originPrefix = `forum-image:${post?.id || ''}`;
  forumImageViewerOriginKey.value = originPrefix;
  captureOrigin(`${originPrefix}:${clickedImage?.url || ''}`, event?.currentTarget, {
    radius: 12,
  });
  forumImageViewerImages.value = baseImages;
  forumImageViewerIndex.value = resolveForumViewerStartIndex(baseImages, clickedImage);
  isForumImageViewerOpen.value = true;

  // 打开时后台补全剩余图片（如有），保持当前查看的图片不动
  void (async () => {
    const fullImages = await ensureForumPostFullImages(post);
    if (!fullImages || !isForumImageViewerOpen.value) return;
    const current = forumImageViewerImages.value[forumImageViewerIndex.value] || null;
    forumImageViewerImages.value = fullImages;
    forumImageViewerIndex.value = resolveForumViewerStartIndex(fullImages, current);
  })();
};

// 回填卡片图片统计：forumData 是 shallowRef 且元素为普通对象，
// 原地改字段 + triggerRef 不会让持有同一引用的 PostCard 重渲染，
// 必须整体替换数组元素（与 updateOptimisticPost 同款模式）
const patchPostImageStats = (post, fullImages) => {
  if (!post?.id || !Array.isArray(fullImages) || !fullImages.length) return;
  const idx = forumData.value.findIndex((p) => p.id === post.id);
  if (idx < 0) return;
  const next = { ...forumData.value[idx] };
  next.allImages = fullImages;
  next.imageCount = Math.max(Number(next.imageCount || 0), fullImages.length);
  next.hiddenImageCount = Math.max(0, next.imageCount - next.allImages.length);
  const arr = [...forumData.value];
  arr[idx] = next;
  forumData.value = arr;
  triggerRef(forumData);
};

const closeForumImageViewer = () => {
  isForumImageViewerOpen.value = false;
};

// —— 转发帖引用回源 ——
// 转发帖只存转发留言，原帖靠 repost_of_post_id 引用；批量回源逻辑在
// forum/_shared.js 的 fetchQuotedPostsByIds（与个人空间帖子网格共用，真相源单一）。
// 这里只负责把回源结果 patch 进 forumData（shallowRef 须整体替换元素）。
const ensureQuotedPostsForReposts = async () => {
  const reposts = forumData.value.filter(
    (p) => p.post_kind === 'repost' && p.repost_of_post_id && !p.quotedPost,
  );
  if (!reposts.length) return;
  const map = await fetchQuotedPostsByIds(reposts.map((p) => p.repost_of_post_id));
  if (!map.size) return;

  let dirty = false;
  const arr = [...forumData.value];
  forumData.value.forEach((post, idx) => {
    if (post.post_kind === 'repost' && post.repost_of_post_id && !post.quotedPost) {
      const row = map.get(String(post.repost_of_post_id));
      if (row) {
        arr[idx] = { ...post, quotedPost: row };
        dirty = true;
      }
    }
  });
  if (dirty) {
    forumData.value = arr;
    triggerRef(forumData);
  }
};

/* 切换分区/筛选时先用当前筛选键的快照顶住列表（stale-while-revalidate）：
   命中快照就直接出内容、后台再拉真值覆盖，避免每次都整屏闪一次骨架屏。 */
const applyFeedSnapshotForCurrentFilters = () => {
  /* 从详情页返回/历史恢复：那条路径自己有「快照直跳 + 滚动锚点」逻辑（initializeForumData），
     这里再抢先套一层快照会把 currentPage/游标打乱、丢掉锚点还原。 */
  if (shouldRestoreForumReturnState()) return false;
  if (forumLoadError.value) return false;
  const snapshot = readForumFeedSnapshot(getForumFeedSnapshotKey());
  if (!snapshot?.posts?.length) return false;
  suppressFeedSwapArm = true;
  /* 快照直接换上 = 已是最新可见状态，不再补播入场动画（否则与切换淡入叠成两层）。 */
  disarmFeedSwap();
  forumData.value = prepareForumPosts(snapshot.posts);
  currentPage.value = snapshot.currentPage;
  nextPageCursor.value = snapshot.nextPageCursor;
  hasMoreData.value = snapshot.hasMoreData;
  isLoading.value = false;
  activeForumWindowIndex.value = 0;
  prefetchAuthorTiersFor(snapshot.posts);
  void ensureQuotedPostsForReposts();
  void nextTick().then(() => {
    suppressFeedSwapArm = false;
  });
  return true;
};

const fetchForumData = async (
  isLoadMore = false,
  { background = false, allowSnapshot = true } = {},
) => {
  const requestSeq = ++forumFetchSeq;
  if (!isLoadMore && forumFetchAbortController) {
    forumFetchAbortController.abort();
  }
  const abortController = new AbortController();
  forumFetchAbortController = abortController;
  let effectiveBackground = background;
  if (
    !isLoadMore &&
    !effectiveBackground &&
    allowSnapshot &&
    applyFeedSnapshotForCurrentFilters()
  ) {
    effectiveBackground = true;
  }
  if (isLoadMore) {
    isLoadingMore.value = true;
  } else if (!effectiveBackground) {
    isLoading.value = true;
    forumLoadError.value = '';
    hasMoreData.value = true;
    currentPage.value = 1;
    nextPageCursor.value = '';
  } else {
    forumLoadError.value = '';
  }

  try {
    let dataResult;
    /* 官方目录并行预热（2026-11-14）：必须在 getPosts 之前发。
       原来目录是在 `await hydrateOfficialPostKinds(...)` 里**串在 posts 之后**拉的，
       实测首帖时刻 1:1 跟着它走（定向延迟 1500ms → 首帖 +1484ms）。
       预热后两笔落在同一波，关键路径少一整段（实测 ≈576ms 桌面 / ≈1.3s 4G 档）。
       load-more 不预热：目录 memo 5 分钟，翻页时早就暖了。 */
    if (!isLoadMore) warmOfficialDirectory();
    const currentUserId = isLoggedIn.value ? userInfo.id : null;
    const pageToLoad = isLoadMore ? currentPage.value + 1 : 1;
    let followingUserIds;
    if (showFollowingOnly.value && isLoggedIn.value && viewMode.value !== 'my') {
      const followRes = await getFollowing(currentUserId);
      if (requestSeq !== forumFetchSeq) return;
      if (!followRes.error && Array.isArray(followRes.data)) {
        followingUserIds = followRes.data.map((f) => f.id).filter(Boolean);
      }
      if (!followingUserIds || !followingUserIds.length) {
        forumData.value = [];
        hasMoreData.value = false;
        currentPage.value = 1;
        nextPageCursor.value = '';
        isLoading.value = false;
        isLoadingMore.value = false;
        return;
      }
    }
    /* 参数走 buildForumFeedParams() 单源 —— 首页开场画期间的预发
       （views/Forum/forum-feed-prefetch.js）要靠**逐字一致**的 params 才能命中
       request-core 的在途去重。改这里的任何一项，预发那边会变成多发一笔请求。 */
    const pagination = buildForumFeedParams({
      page: pageToLoad,
      sortMode: sortMode.value,
      searchQuery: searchKeyword.value.trim(),
      tagFilter: selectedTagFilter.value,
      // 内容类型筛选下推服务端（list_forum_posts p_kind_filter），否则官方卡沉底导致筛选后空页
      kindFilter: selectedContentType.value,
      cursor: isLoadMore ? nextPageCursor.value : '',
      signal: abortController.signal,
      // 旧版降级查询会使用 overfetch 判断 hasMore；RPC 路径会忽略该值避免翻页错位。
      limit: POSTS_PER_PAGE + 1,
      includeUnapprovedForAuthor: viewMode.value === 'my',
      followingUserIds,
    });

    if (viewMode.value === 'my' && isLoggedIn.value) {
      dataResult = await getUserPosts(userInfo.id, currentUserId, pagination);
    } else {
      dataResult = await getPosts(currentUserId, pagination);
    }

    if (requestSeq !== forumFetchSeq) return;

    // 主动取消不是失败（request-core 归一为 aborted:true + code ABORTED）：
    // 静默返回，避免把 `The operation was aborted` 渲染成论坛加载错误文案。
    if (dataResult?.aborted || dataResult?.error?.code === 'ABORTED') return;

    if (!dataResult.error && dataResult.data) {
      let safeRows = Array.isArray(dataResult.data) ? dataResult.data : [];
      safeRows = await hydrateOfficialPostKinds(safeRows);
      const hasNextCursor = String(dataResult?.nextCursor || '').trim();
      const hasNextPage = hasNextCursor
        ? true
        : typeof dataResult.hasMore === 'boolean'
          ? dataResult.hasMore
          : safeRows.length >= POSTS_PER_PAGE;

      if (isLoadMore) {
        const existingIds = new Set(forumData.value.map((post) => post.id));
        const newPosts = safeRows.filter((post) => !existingIds.has(post.id));
        forumData.value = [
          ...forumData.value,
          ...prepareForumPosts(newPosts, forumData.value.length),
        ];
        currentPage.value = pageToLoad;
        prefetchAuthorTiersFor(newPosts);
        void ensureQuotedPostsForReposts();
      } else {
        // 保留乐观卡（正在后台发送的帖子）在列表顶部，避免刷新将其冲掉
        const optimisticPosts = forumData.value.filter((p) => p._optimistic);
        // 若处于搜索/标签筛选，非 all 视图下暂时隐藏乐观卡
        const shouldShowOptimistic =
          !searchKeyword.value.trim() &&
          !selectedTagFilter.value &&
          viewMode.value !== 'my' &&
          !showFollowingOnly.value;
        const basePosts = prepareForumPosts(safeRows);
        forumData.value = shouldShowOptimistic
          ? [
              ...optimisticPosts,
              ...basePosts.filter((p) => !optimisticPosts.some((o) => o.id === p.id)),
            ]
          : basePosts;
        currentPage.value = 1;
        prefetchAuthorTiersFor(safeRows);
        void ensureQuotedPostsForReposts();
      }
      nextPageCursor.value = hasNextCursor;
      forumLoadError.value = '';
      hasMoreData.value = hasNextPage;
      persistForumFeedSnapshot();
      // 列表落地后再排空闲预取，避免和首屏渲染抢主线程
      scheduleIdleReplyPrefetch();
    } else {
      const errorMessage = String(dataResult?.error?.message || '论坛数据加载失败，请稍后重试');
      forumLoadError.value = errorMessage;
      // 错误分支不写 forumData ⇒ 待播标记没人消费，撤掉，否则会挂到下一次翻页上
      disarmFeedSwap();
      logger.error('forum', '加载论坛数据返回错误:', dataResult?.error || dataResult);
      hasMoreData.value = false;
    }

    if (!isLoadMore && isLoggedIn.value && userInfo.id) {
      void refreshUnreadCount();
    }
  } catch (err) {
    // 取消语义兼容三种形态：DOMException(AbortError) / request-core 归一结果 / 旧文案
    if (
      err?.name === 'AbortError' ||
      err?.aborted ||
      err?.code === 'ABORTED' ||
      String(err?.message || '') === '请求已被取消'
    )
      return;
    if (requestSeq !== forumFetchSeq) return;
    logger.error('forum', '加载论坛数据失败:', err);
    forumLoadError.value = String(err?.message || '论坛数据加载失败，请稍后重试');
    disarmFeedSwap();
    hasMoreData.value = false;
  } finally {
    if (forumFetchAbortController === abortController) {
      forumFetchAbortController = null;
    }
    if (requestSeq === forumFetchSeq) {
      isLoading.value = false;
      isLoadingMore.value = false;
    }
  }
};

const cdnDeliveryBase = computed(() => {
  const envUrl = String(import.meta.env.VITE_CLOUDINARY_DELIVERY_BASE_URL || '').trim();
  if (envUrl) return envUrl;
  const cloudName = String(import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  return cloudName ? `https://res.cloudinary.com/${cloudName}` : '';
});

/**
 * 首屏 feed 落地后，再把右栏周报与信息流广告放进空闲队列取。
 * 幂等：watch(isLoading) 与 6s 兜底定时器都会调它，只会真正跑一次。
 */
const startDeferredSidebarLoad = () => {
  if (deferredSidebarStarted) return;
  deferredSidebarStarted = true;
  stopDeferredSidebarWatch?.();
  stopDeferredSidebarWatch = null;
  if (deferredSidebarFallbackTimer) {
    clearTimeout(deferredSidebarFallbackTimer);
    deferredSidebarFallbackTimer = null;
  }
  cancelDeferredSidebarLoad = runWhenIdle(
    () => {
      cancelDeferredSidebarLoad = null;
      /* 周报已整体退场（2026-11-26 用户口径 17:52：以后由博莱克发布并在那里查看）
         —— 这里只剩信息流广告。 */
      void loadActiveAds();
    },
    { timeout: 2000 },
  );
};

const modalState = ref({ show: false, type: 'success', title: '', message: '' });
const isHomeCatActive = computed(() => isHomeCatTheme(currentTheme.value));
const modalMascotSrc = computed(() => {
  if (!isHomeCatActive.value || !modalState.value.show) return '';
  if (modalState.value.type === 'success') return getHomeCatAsset('success');
  if (modalState.value.type === 'error' || modalState.value.type === 'warning')
    return getHomeCatAsset('failed');
  return getHomeCatAsset('decor');
});
const confirmState = ref({
  show: false,
  title: '',
  message: '',
  confirmText: '确定',
  cancelText: '取消',
  resolve: null,
});
const confirmMascotSrc = computed(() => {
  if (!isHomeCatActive.value || !confirmState.value.show) return '';
  const confirmText = String(confirmState.value.confirmText || '');
  const title = String(confirmState.value.title || '');
  return confirmText.includes('删除') || title.includes('删除') ? getHomeCatAsset('delete') : '';
});

const showModal = (type, title, message) => {
  modalState.value = { show: true, type, title, message };
};

const showEmbeddedSuccessIsland = (payload = {}) => {
  if (!props.embedded) return false;
  emit('island-message', payload);
  return true;
};

const closeConfirm = (confirmed = false) => {
  const resolver = confirmState.value.resolve;
  confirmState.value = {
    show: false,
    title: '',
    message: '',
    confirmText: '确定',
    cancelText: '取消',
    resolve: null,
  };
  if (typeof resolver === 'function') {
    resolver(Boolean(confirmed));
  }
};

const requestConfirm = ({ title, message, confirmText = '确定', cancelText = '取消' }) =>
  new Promise((resolve) => {
    confirmState.value = {
      show: true,
      title,
      message,
      confirmText,
      cancelText,
      resolve,
    };
  });

const goToProfile = (usernameVal) => {
  const safeUsername = String(usernameVal || '').trim();
  if (!safeUsername) return;
  router.push(`/profile/${encodeURIComponent(safeUsername)}?from=forum`);
};

const emitProfileSync = ({ userId, username, reason }) => {
  window.dispatchEvent(
    new CustomEvent('boh_profile_sync', {
      detail: {
        userId: userId || null,
        username: username || null,
        reason: reason || 'forum_update',
        at: Date.now(),
      },
    }),
  );
};

const addUiMarker = (markerRef, key, durationMs, timerPrefix) => {
  const safeKey = String(key || '').trim();
  if (!safeKey) return;

  markerRef.value = new Set([...markerRef.value, safeKey]);
  const timerKey = `${timerPrefix}:${safeKey}`;
  if (uiAnimationTimers.has(timerKey)) {
    clearTimeout(uiAnimationTimers.get(timerKey));
  }

  uiAnimationTimers.set(
    timerKey,
    setTimeout(() => {
      const next = new Set(markerRef.value);
      next.delete(safeKey);
      markerRef.value = next;
      uiAnimationTimers.delete(timerKey);
    }, durationMs),
  );
};

const hasUiMarker = (markerRef, key) => {
  const markerSet = markerRef?.value || markerRef;
  return markerSet instanceof Set && markerSet.has(String(key || '').trim());
};

const markForumImageLoaded = (postId, imageUrl) => {
  const key = getForumImageKey(postId, imageUrl);
  if (!key.includes(':') || key.endsWith(':')) return;
  loadedForumImageKeys.value = new Set([...loadedForumImageKeys.value, key]);
};

const isPostHighlighted = (postId) => hasUiMarker(highlightedPostIds, postId);
const isPostLikePulsing = (postId) => hasUiMarker(likePulsePostIds, postId);
const isPostShareCopied = (postId) => hasUiMarker(shareCopiedPostIds, postId);

const isLikelyNetworkError = (error) => {
  const message = String(error?.message || '').toLowerCase();
  const details = String(error?.details || '').toLowerCase();
  const text = `${message} ${details}`;

  return (
    text.includes('timeout') ||
    text.includes('超时') ||
    text.includes('network') ||
    text.includes('failed to fetch') ||
    text.includes('load failed') ||
    text.includes('请求失败')
  );
};

const shouldCleanupImagesAfterPostError = (error) => {
  const code = String(error?.code || '')
    .trim()
    .toUpperCase();
  return new Set([
    'EMPTY_POST_CONTENT',
    'LOCAL_KEYWORD_BLOCK',
    'SYNC_MODERATION_BLOCK',
    'NOT_AUTHENTICATED',
    'FORUM_IMAGE_LIMIT',
    'FORUM_IMAGE_MIGRATION_REQUIRED',
  ]).has(code);
};

const handlePost = async () => {
  if (!isLoggedIn.value) {
    showLoginModal.value = true;
    return;
  }
  if (userInfo.isBanned) {
    const isPermanentBan = !userInfo.bannedUntil;
    const isTempBanActive = userInfo.bannedUntil && new Date(userInfo.bannedUntil) > new Date();
    if (isPermanentBan || isTempBanActive) {
      let banMessage = '您的账号已被封禁，无法发布帖子。';
      if (userInfo.banReason) banMessage += ` 原因：${userInfo.banReason}`;
      if (userInfo.bannedUntil) {
        const expiryDate = new Date(userInfo.bannedUntil);
        banMessage += ` 解封时间：${expiryDate.toLocaleDateString('zh-CN')}`;
      } else banMessage += '（永久封禁）';
      showModal('warning', '封禁提示', banMessage);
      return;
    }
  }
  if (userInfo.isMuted) {
    const isPermanentMute = !userInfo.mutedUntil;
    const isTempMuteActive = userInfo.mutedUntil && new Date(userInfo.mutedUntil) > new Date();
    if (isPermanentMute || isTempMuteActive) {
      let muteMessage = '您已被禁言，无法发布帖子。';
      if (userInfo.muteReason) muteMessage += ` 原因：${userInfo.muteReason}`;
      if (userInfo.mutedUntil)
        muteMessage += ` 解禁时间：${new Date(userInfo.mutedUntil).toLocaleDateString('zh-CN')}`;
      else muteMessage += '（永久禁言）';
      showModal('warning', '禁言提示', muteMessage);
      return;
    }
  }
  /* 图文格式没有「本」：标题就是这一篇的标题（2026-11-16 降级）。
     所以不再建本、不再回写 profiles，直接走与常规帖相同的发布链路。 */
  if (!newPost.value.title.trim()) {
    showModal('warning', '提示', '请填写标题');
    return;
  }
  const imageLimit = imagePostLimit.value;
  if (postImages.value.length > imageLimit) {
    showModal('warning', '图片超限', `本帖最多发布 ${imageLimit} 张图片`);
    return;
  }
  /* 日限额提前拦（plans/047）：真正的守门在数据库触发器，这里只避免用户白等一次上传。
     拿不到配额状态（离线 / RPC 失败）就跳过 —— 绝不把「查不到」当「无限」。 */
  const remaining = imageRemainingToday.value;
  if (remaining !== null && postImages.value.length > remaining) {
    showModal(
      'warning',
      '今日图片额度不足',
      remaining > 0
        ? `今天还能发 ${remaining} 张图片，本帖有 ${postImages.value.length} 张，先删掉几张或明天再发。`
        : '今天的图片额度已用完，明天 0 点恢复；文字帖不受影响。',
    );
    return;
  }
  if (postCooldownSeconds.value > 0) {
    showModal('warning', '发布太频繁', `请 ${postCooldownSeconds.value} 秒后再试`);
    return;
  }
  // 捕获当前编辑快照（用于乐观卡与队列）
  const snapshotTitle = String(newPost.value.title || '');
  const snapshotBody = String(newPost.value.content || '');
  const snapshotTag = normalizeForumTagValue(selectedPostTag.value) || 'daily';
  const snapshotLocation = postLocation.value ? { ...postLocation.value } : null;
  const snapshotImages = [...postImages.value].map((img, idx) => ({
    ...img,
    // 保留 File 与本地预览，队列将接管上传
    file: img.file || null,
    localPreviewUrl: img.localPreviewUrl || img.url || '',
    // P1（不闪白）配套：预热管线完成后 url 仍是 blob（远端在 uploadedUrl），快照在此归一，
    // 否则 allApproved 分支会把 blob: 地址直接交给 createPost 落库。
    // 未上传完成的图 uploadedUrl 为空 → 保持原 url（blob），由队列 replaceUploadedImage 覆盖为远端。
    url: img.uploadedUrl || img.url || '',
    uploadStatus: img.uploadStatus || (img.file ? 'staged' : 'approved'),
    sortOrder: idx,
  }));
  const submissionId = createSubmissionId();
  const submissionFingerprint = JSON.stringify([
    snapshotTitle,
    snapshotBody,
    snapshotImages.map((i) => [
      i?.publicId || i?.public_id || '',
      i?.file?.name || '',
      i?.file?.size || 0,
    ]),
  ]);
  // 校验队列：避免重复指纹正在发送中
  const dup = publishQueueStore.items.find(
    (i) =>
      i.fingerprint === submissionFingerprint &&
      ['queued', 'uploading', 'publishing'].includes(i.state),
  );
  if (dup) {
    showModal('warning', '正在发送中', '相同内容的帖子正在发送，请稍候');
    return;
  }
  const queueId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const rawAvatar = String(userInfo.avatarUrl || userInfo.avatar_url || '').trim();
  const queueItemPayload = {
    id: queueId,
    title: snapshotTitle,
    body: snapshotBody,
    tag: snapshotTag,
    location: snapshotLocation,
    images: snapshotImages,
    authorId: userInfo.id,
    authorUsername: userInfo.username,
    authorAvatarUrl: rawAvatar,
    submissionId,
    fingerprint: submissionFingerprint,
  };
  const queueItem = publishQueueStore.enqueue(queueItemPayload);
  // 发布即入队：立刻按服务端口径刷新今日用量（失败时下次打开编辑器会再校准）
  void refreshImageQuota();
  // 插入乐观帖子到列表顶部（简化：不暴露压缩/检测阶段，只显示百分比）
  insertOptimisticPost(queueItem);
  // 立即清空编辑器并退出（即发即走）
  newPost.value.title = '';
  newPost.value.content = '';
  selectedPostTag.value = 'daily';
  postLocation.value = null;
  // 清理草稿但不清理已快照的图片（队列持有 file）
  postDraftRestoreSeq += 1;
  if (postDraftSaveTimer) {
    clearTimeout(postDraftSaveTimer);
    postDraftSaveTimer = null;
  }
  writeLocalPostDraft(null);
  savedPostDraft.value = null;
  // 已进入发布队列 ⇒ 实时暂存必须一起清：否则下次打开编辑器会把刚发出去的内容
  // 当成"未保存的稿"再恢复一遍（用户会以为发重了）。
  clearAutoSaveDraft();
  // 发布成功即清草稿：必须广播，否则另一个宿主实例的编辑器里还留着刚发出去的那篇
  notifyDraftChange('clear');
  void savePostDraftToDatabase(null);
  // 清空编辑器图片状态（不触发云端删除，因队列已接管；localPreviewUrl 留给队列）
  postImages.value = [];
  postImageUploadStatus.value = '';
  // 关闭移动端编辑器（无二次确认，因已入队）
  if (isMobileComposerOpen.value) {
    captureMobileComposerOrigin();
    isMobileComposerOpen.value = false;
    releaseComposerScrollLock();
  }
  await nextTick();
  // 即发即走：不走瞬时岛，靠统一任务岛常驻（Airdrop 同款，带堆叠缩略图直到成功）
  scrollForumTo(0);
  // 限流冷却仍需计时
  startActionCooldown('post', 8);
  // 启动后台队列
  void runPublishQueue();
};

const expandedPostIds = ref(new Set());
const activeReplyTarget = ref(null); // { postId, parentId, username }
const replyDrafts = ref({});
const isReplySubmitting = ref(false);

const toggleReplyInput = (
  postId,
  parentId = null,
  username = null,
  quotedContent = '',
  rootAuthorUsername = null,
) => {
  if (
    activeReplyTarget.value &&
    activeReplyTarget.value.postId === postId &&
    activeReplyTarget.value.parentId === parentId
  ) {
    activeReplyTarget.value = null;
    delete replyDrafts.value[postId];
  } else {
    activeReplyTarget.value = { postId, parentId, username, quotedContent };
    // 直接回复楼层根评论时不预填 @（与详情页同一判据）；回复楼里其他子评论才预填。
    replyDrafts.value[postId] = shouldShowReplyTarget(username, rootAuthorUsername)
      ? buildReplyDraft(username)
      : '';
  }
};

const handlePostCardToggleReplyInput = (
  postId,
  parentId,
  username,
  quotedContent,
  rootAuthorUsername,
) => {
  toggleReplyInput(
    postId,
    parentId ?? null,
    username ?? null,
    quotedContent ?? '',
    rootAuthorUsername ?? null,
  );
};

const handlePostCardClearReplyTarget = (postId) => {
  activeReplyTarget.value = { postId, parentId: null, username: null };
};

const handlePostCardCancelReply = () => {
  activeReplyTarget.value = null;
};

/* 把一批顶层评论写回帖子对象（单帖路径与批量预取共用）。
   写入字段与 loadPostReplyPreview 末尾保持一致：replies / replies_has_more /
   replies_preloaded / markReplyPreviewSnapshot —— 少一个都会让「展开评论区」二次回源。 */
const applyReplyPreview = (post, rows, hasMore) => {
  post.replies = Array.isArray(rows) ? rows : [];
  post.replies_has_more = Boolean(hasMore);
  post.replies_preloaded = true;
  markReplyPreviewSnapshot(post);
};

// 返回值语义：true = 已填充（含本就有数据/已预载），false = 本次加载失败。
// 无论成功空结果还是失败，调用方都保留展开态以维持常驻 Composer。
const loadPostReplyPreview = async (post, { force = false } = {}) => {
  if (!post?.id) return true;
  const existingReplies = Array.isArray(post.replies) ? post.replies : [];
  // ⚠️ 命中缓存的条件必须带「快照没过期」：只看 replies 非空 / replies_preloaded
  // 会让 RPC 列表带来的初始快照永久生效 —— 之后别人的新评论、自己刚发的评论
  // 都不再出现（计数涨了、评论看不到）。判定单源见 shouldRefetchReplyPreview。
  const canUseCachedSnapshot =
    !force &&
    (existingReplies.length > 0 || post.replies_preloaded) &&
    !shouldRefetchReplyPreview(post);
  if (canUseCachedSnapshot) {
    post.replies = existingReplies;
    post.replies_has_more = Boolean(
      post.replies_has_more || Number(post.comment_count || 0) > existingReplies.length,
    );
    return true;
  }

  const currentUserId = isLoggedIn.value ? userInfo.id : null;
  const first = await getComments(post.id, currentUserId, {
    topLevelOnly: true,
    page: 1,
    pageSize: LIST_REPLY_PREVIEW_COUNT,
    order: 'desc',
  });
  // 失败（含主动取消）：不写 replies_preloaded，下次点开还能重试
  if (first?.ok === false && first?.error) return false;
  let { data, hasMore } = first;

  if (shouldFallbackReplyPreview(data, post.comment_count)) {
    const fallbackOptions = buildFallbackReplyPreviewOptions({
      topLevelOnly: true,
      page: 1,
      pageSize: LIST_REPLY_PREVIEW_COUNT,
      order: 'desc',
    });
    const fallback = await getComments(post.id, currentUserId, fallbackOptions);
    if (fallback?.ok === false && fallback?.error) return false;
    data = fallback.data;
    hasMore = fallback.hasMore;
  }

  applyReplyPreview(post, data, hasMore);
  triggerRef(forumData);
  return true;
};
const refreshPostEngagementStats = async (post) => {
  if (!post?.id) return;
  const statsRes = await getPostEngagementStats(post.id);
  if (!statsRes.ok) return;
  post.comment_count = Number(statsRes.data?.commentCount || 0);
  post.like_count = Number(statsRes.data?.likeCount || 0);
  // ⚠️ 这里**不要** markReplyPreviewSnapshot：计数变了但 replies 仍是旧快照，
  // 标了就等于宣称「已同步」，下一次展开又会拿旧快照抵账。让快照计数保持旧值，
  // shouldRefetchReplyPreview 自然会判过期并重拉。
  triggerRef(forumData);
};

const toggleRepliesList = async (post) => {
  if (!post?.id) return;
  if (expandedPostIds.value.has(post.id)) {
    expandedPostIds.value.delete(post.id);
    return;
  }

  // 先展开再加载：点击瞬间即展开（PostCard 靠 is-expanded + _repliesLoading 渲染骨架）。
  // 空结果与失败都保留展开态，否则零评论帖的常驻 Composer 会随评论区一起消失。
  expandedPostIds.value.add(post.id);
  const hasCachedReplies = Array.isArray(post.replies) && post.replies.length > 0;
  // 快照新鲜且已有内容 ⇒ 直接展开现状；否则（从没拉过 / 期间有人评论过 / 自己刚发过）重拉
  if (!shouldRefetchReplyPreview(post)) return;

  if (!hasCachedReplies) {
    post._repliesLoading = true;
    triggerRef(forumData);
  }
  try {
    await loadPostReplyPreview(post, { force: true });
  } catch (error) {
    logger.warn('forum', '加载回复预览失败:', error);
  } finally {
    post._repliesLoading = false;
    triggerRef(forumData);
  }
};

// ============================================
// idle 预取未预载回复的帖子
// 列表落地后在空闲时段预载当前视口内「未预载 + 有评论」的帖子回复，
// 用户点开评论区时直接命中（loadPostReplyPreview 因 replies_preloaded 提前返回，
// 不会二次请求），把等待期从「骨架 → 数据」压成「直接就是数据」。
//
// 2026-11-14：**从「逐帖串行」改成「一条 in.(…) 批量」**。
// 原实现 `for..await loadPostReplyPreview()`，每条 = 1 GET + 1 OPTIONS 预检
//（预检缓存按 URL 分组，post_id 不同就不互通），实测节奏 550ms/条、4 条 8 个往返。
// 现在一次请求取全部目标帖的顶层预览，再按 post_id 分组写回。
// 注意：本段**不在首屏关键路径上**（定向延迟反证：延迟评论 1500ms，首帖 −24ms），
// 所以别把这里的优化算进「首帖变快」的账上。
// ============================================
const REPLY_PREFETCH_MAX_PER_PASS = 6;
let idleReplyPrefetchHandle = null;
let idleReplyPrefetchCancelled = false;

const cancelIdleReplyPrefetch = () => {
  idleReplyPrefetchCancelled = true;
  if (idleReplyPrefetchHandle === null) return;
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idleReplyPrefetchHandle);
  else clearTimeout(idleReplyPrefetchHandle);
  idleReplyPrefetchHandle = null;
};

const scheduleIdleReplyPrefetch = () => {
  cancelIdleReplyPrefetch();
  idleReplyPrefetchCancelled = false;
  const run = () => {
    idleReplyPrefetchHandle = null;
    if (idleReplyPrefetchCancelled) return;
    const targets = visibleForumPosts.value
      .filter(
        (post) =>
          post &&
          post.id &&
          !post._optimistic &&
          !post.replies_preloaded &&
          !(Array.isArray(post.replies) && post.replies.length) &&
          Number(post.comment_count || 0) > 0,
      )
      .slice(0, REPLY_PREFETCH_MAX_PER_PASS);
    if (!targets.length) return;
    void (async () => {
      const currentUserId = isLoggedIn.value ? userInfo.id : null;
      const result = await getCommentPreviewsForPosts(
        targets.map((post) => post.id),
        currentUserId,
        { perPost: LIST_REPLY_PREVIEW_COUNT },
      );
      // 失败 / 主动取消：一条都不写，用户展开时按单帖兜底（与 loadPostReplyPreview 同语义）
      if (idleReplyPrefetchCancelled || result?.ok === false || !result?.data) return;
      let patched = 0;
      for (const post of targets) {
        const group = result.data[post.id];
        // 空组 = 该帖被热帖挤掉了配额：不写 replies_preloaded，
        // 否则「展开却什么都没有」会被当成真的没有评论。
        if (!group || !group.rows.length) continue;
        applyReplyPreview(
          post,
          group.rows,
          group.truncated || Number(post.comment_count || 0) > group.rows.length,
        );
        patched += 1;
      }
      if (patched) triggerRef(forumData);
    })();
  };
  idleReplyPrefetchHandle =
    typeof requestIdleCallback === 'function'
      ? requestIdleCallback(run, { timeout: 2500 })
      : setTimeout(run, 1200);
};

const isLikeSubmitting = ref({});

const submitReply = async (post) => {
  if (!isLoggedIn.value) {
    showLoginModal.value = true;
    return;
  }

  // 优先检查封禁状态
  if (userInfo.isBanned) {
    const isPermanentBan = !userInfo.bannedUntil;
    const isTempBanActive = userInfo.bannedUntil && new Date(userInfo.bannedUntil) > new Date();
    if (isPermanentBan || isTempBanActive) {
      let banMessage = '您的账号已被封禁，无法回复。';
      if (userInfo.banReason) banMessage += ` 原因：${userInfo.banReason}`;
      if (userInfo.bannedUntil) {
        banMessage += ` 解封时间：${new Date(userInfo.bannedUntil).toLocaleDateString('zh-CN')}`;
      } else {
        banMessage += '（永久封禁）';
      }
      showModal('warning', '封禁提示', banMessage);
      return;
    }
  }

  // 检查禁言状态
  if (userInfo.isMuted) {
    const isPermanentMute = !userInfo.mutedUntil;
    const isTempMuteActive = userInfo.mutedUntil && new Date(userInfo.mutedUntil) > new Date();
    if (isPermanentMute || isTempMuteActive) {
      let muteMessage = '您已被禁言，无法回复。';
      if (userInfo.muteReason) muteMessage += ` 原因：${userInfo.muteReason}`;
      if (userInfo.mutedUntil) {
        muteMessage += ` 解禁时间：${new Date(userInfo.mutedUntil).toLocaleDateString('zh-CN')}`;
      } else {
        muteMessage += '（永久禁言）';
      }
      showModal('warning', '禁言提示', muteMessage);
      return;
    }
  }

  if (!String(replyDrafts.value[post.id] || '').trim()) return;
  if (isReplySubmitting.value) return;
  if (replyCooldownSeconds.value > 0) {
    showModal('warning', '回复太频繁', `请 ${replyCooldownSeconds.value} 秒后再试`);
    return;
  }

  isReplySubmitting.value = true;
  try {
    const commentStatus = 'approved';
    const activeTarget = activeReplyTarget.value;
    const parentId = activeTarget?.postId === post.id ? activeTarget.parentId : null;
    const replyToUsername = activeTarget?.postId === post.id ? activeTarget.username : null;
    const rawReplyContent = String(replyDrafts.value[post.id] || '');
    const safeUsername = resolveReplyUsername(userInfo);

    const { data: commentData, error } = await createComment(
      post.id,
      rawReplyContent,
      userInfo.id,
      safeUsername,
      commentStatus,
      parentId,
      replyToUsername,
    );

    if (error) throw error;
    delete replyDrafts.value[post.id];
    activeReplyTarget.value = null;
    // 刚写过评论（发送/删除）⇒ 必须绕过快照，否则卡片里看到的还是写之前的列表
    await loadPostReplyPreview(post, { force: true });
    await refreshPostEngagementStats(post);
    expandedPostIds.value.add(post.id);
    if (
      !showEmbeddedSuccessIsland({
        title: '评论成功',
        message: '你的回复已经发送啦',
        icon: 'comment',
        type: 'success',
        catSticker: 'success',
        catStickerMode: 'hero',
        forceCatSticker: true,
      })
    ) {
      showModal('success', '回复成功', '你的声音已被听到');
    }

    const commentId = Array.isArray(commentData) ? commentData[0]?.id : commentData?.id;
    if (commentId) addExperience(supabase, 'REPLY', commentId);
    addUiMarker(replySuccessPostIds, post.id, 1800, 'reply-success');
    // 小猫主题：回复成功在屏幕正中放大（主题没开时该调用直接 return，不发任何请求）
    triggerCatBurst('success');
    emitProfileSync({
      userId: userInfo.id,
      username: userInfo.username,
      reason: 'comment_created',
    });
  } catch (error) {
    logger.error('forum', '回复失败', error);
    applyRateLimitCooldown(error, 'reply');
    showModal('error', '发送失败', error?.message || '请稍后重试');
  } finally {
    setTimeout(() => {
      isReplySubmitting.value = false;
    }, 300);
  }
};

const handleToggleLike = async (post) => {
  if (!isLoggedIn.value) {
    showLoginModal.value = true;
    return;
  }
  if (!post || !post.id) {
    logger.error('forum', '无效的帖子数据');
    return;
  }
  // in-flight 去重：同一帖未落地前不接受重复提交（防重复 RPC 造成计数漂移）。
  // 这不是节流锁——请求一落地立即释放，不做 300ms 延迟，所以快速连点（赞↔取消）不会吞点击。
  if (isLikeSubmitting.value[post.id]) return;

  const prevLiked = Boolean(post.isLiked);
  const prevCount = Number(post.like_count || 0);
  const optimisticAction = prevLiked ? 'unliked' : 'liked';

  isLikeSubmitting.value[post.id] = true;
  // ① 乐观更新：点击瞬间翻转 isLiked、like_count±1 并触发心跳，感知延迟归零（不等 RPC）
  post.isLiked = !prevLiked;
  post.like_count = optimisticAction === 'liked' ? prevCount + 1 : Math.max(0, prevCount - 1);
  addUiMarker(likePulsePostIds, post.id, 1400, 'like-pulse');
  triggerRef(forumData);
  // ② 小猫主题：点赞瞬间在屏幕正中放大（取消赞不弹；主题没开时直接 return）
  if (optimisticAction === 'liked') triggerCatBurst('like');

  // 失败回滚：两个字段一起还原回点击前的值
  const rollback = () => {
    post.isLiked = prevLiked;
    post.like_count = prevCount;
    triggerRef(forumData);
  };

  try {
    const { action, data, error } = await toggleLike(post.id, userInfo.id);

    if (error) {
      rollback();
      logger.error('forum', '点赞失败:', error);
      const toast = getLikeErrorToast(error);
      showModal('warning', toast.title, toast.message);
      return;
    }

    // ② 校准：以点击前的计数为基数 → 服务端给了准确计数就用它，没给则等价于保留乐观值
    if (action === 'liked' || action === 'unliked') {
      post.like_count = calculateOptimisticLikeCount(prevCount, action, data?.likeCount);
      post.isLiked = action === 'liked';
      if (action === 'liked') {
        addExperience(supabase, 'LIKE', post.id);
      }
      triggerRef(forumData);

      emitProfileSync({
        userId: post.author_id,
        username: post.author_username,
        reason: action === 'liked' ? 'post_liked' : 'post_unliked',
      });
    }
  } catch (error) {
    rollback();
    logger.error('forum', '点赞异常', error);
    const toast = getLikeErrorToast(error);
    showModal('warning', toast.title, toast.message);
  } finally {
    isLikeSubmitting.value[post.id] = false;
  }
};

// ===== 查询条件层（外搬，见 composables/useForumFeedQuery.js）=====
// 就地挂载而不是挪到 setup 尾部：注入项（fetchForumData / focusForumSearch / isLoggedIn /
// 标签归一）都在本行之上声明完毕；挪到尾部会让下方 askBolek 里的 stripTagTokens 变成
// 「先用后声明」。状态 ref 仍归宿主（虚拟列表接线要先用到它们），这里只拿引用。
/* 搜索框留在论坛页（用户口径 18:08）⇒ 查询层的全部手柄都要用到：
   原地过滤 / 最近搜索 / 标签 chip / 排序切换都在 ForumToolbar 里接。 */
const {
  setSortMode,
  setTagFilter,
  clearTagFilter,
  emptyFilterTitle,
  emptyFilterDesc,
  searchHistory,
  showSearchHistory,
  onSearchFocus,
  onSearchBlur,
  applyHistoryKeyword,
  clearSearchHistory,
  handleSearch,
  clearSearchInput,
  stripTagTokens,
  deriveTagFilterFromInput,
  cancelPendingSearch,
} = useForumFeedQuery({
  searchQuery,
  searchKeyword,
  selectedTagFilter,
  selectedContentType,
  sortMode,
  feedMode,
  showFollowingOnly,
  isLoggedIn,
  fetchForumData,
  normalizeForumTagValue,
  getForumTagLabel,
  focusForumSearch,
});

/* ══════════════════════════════════════════════════════════════════════
   问博莱克（搜索框内入口）：先在论坛库检索相关内容，再交给结果区的
   BohForumAnswerCard 就地流式作答。
   ⚠️ 2026-11-26 19:22 恢复：上一轮做搜索页迁移时这段被连带删掉，
      留下模板里 `@ask-bolek="askBolek"` 指向一个不存在的函数 ——
      点击**完全无反应**（不报错、不提示，最难查的那种哑失败）。
      探针 probe-forum-toolbar-hero 的「问博莱克有响应」正是被这一条拖红的。
   ══════════════════════════════════════════════════════════════════════ */
const isAiSearchLoading = ref(false);
const aiSearchHint = ref('');

/* 内联回答卡片：nonce 参与卡片 :key —— 再次提问 = 新卡片实例 = 新会话，
   旧卡片随 key 变化卸载（其引擎经 onScopeDispose 自行中止流）。 */
const inlineAsk = ref(null);
let inlineAskNonce = 0;
let askSeq = 0;

const dismissInlineAsk = () => {
  askSeq += 1;
  isAiSearchLoading.value = false;
  inlineAsk.value = null;
};

const askBolek = async () => {
  if (isAiSearchLoading.value) return;
  const question = stripTagTokens(searchQuery.value);
  if (!question) {
    aiSearchHint.value = '先在搜索框输入你的问题，再问博莱克。';
    return;
  }
  if (!getBolekModelStatus().hasConfig) {
    aiSearchHint.value = '博莱克模型暂未配置，暂时无法回答。';
    return;
  }
  cancelPendingSearch();

  const askRequest = ++askSeq;
  isAiSearchLoading.value = true;
  aiSearchHint.value = '博莱克正在检索论坛相关内容...';

  try {
    const tagFromInput = deriveTagFilterFromInput(searchQuery.value);
    const { data: relatedPosts } = await getPosts(null, {
      page: 1,
      pageSize: 5,
      searchQuery: question,
      tagFilter: tagFromInput ?? selectedTagFilter.value ?? '',
      sortMode: 'hottest',
    });
    if (askRequest !== askSeq) return;
    const posts = (Array.isArray(relatedPosts) ? relatedPosts : []).slice(0, 5);
    // 交付即收 hint：等待动画 / 回答状态全部由卡片自己呈现
    aiSearchHint.value = '';
    inlineAsk.value = {
      nonce: (inlineAskNonce += 1),
      question,
      posts,
    };
  } catch (error) {
    if (askRequest !== askSeq) return;
    logger.warn('forum', '问博莱克失败:', error);
    aiSearchHint.value = '博莱克检索论坛内容失败，请稍后再试。';
  } finally {
    if (askRequest === askSeq) isAiSearchLoading.value = false;
  }
};

const handleDeleteComment = async (comment, post) => {
  if (!comment?.id || !post?.id) return;
  const confirmed = await requestConfirm({
    title: '删除评论',
    message: '这条评论删除后无法恢复，确定继续吗？',
    confirmText: '删除',
  });
  if (!confirmed) return;

  try {
    const { success, error } = await deleteComment(comment.id, userInfo.id, userInfo.role);
    if (!success) {
      showModal('error', '删除失败', error || '请稍后重试');
      return;
    }
    emitProfileSync({
      userId: comment.author_id,
      username: comment.author_username,
      reason: 'comment_deleted',
    });
    // 刚写过评论（发送/删除）⇒ 必须绕过快照，否则卡片里看到的还是写之前的列表
    await loadPostReplyPreview(post, { force: true });
    await refreshPostEngagementStats(post);
  } catch (error) {
    logger.error('forum', '删除评论失败:', error);
    showModal('error', '删除失败', error?.message || '请稍后重试');
  }
};

/* ── 卡片 ⋯ 菜单动作（plans/051 拍板 7：低频操作收口）────────────────── */
const copyPostLink = async (post) => {
  if (!post?.id) return;
  const url = `${window.location.origin}/#/forum/post/${post.id}`;
  try {
    await navigator.clipboard.writeText(url);
    notify('链接已复制', 'success');
    // 与分享岛共用同一「已复制」点亮通道（标准速 plans/035 §L5）
    addUiMarker(shareCopiedPostIds, post.id, 1600, 'share-copied');
  } catch {
    // 剪贴板被拒（HTTP / 权限）→ 退回分享岛，它有自己的降级路径
    sharePost(post);
  }
};

const cardReportState = ref({ open: false, post: null });
const isCardReportSubmitting = ref(false);

const openCardReportModal = (post) => {
  if (!isLoggedIn.value) {
    showLoginModal.value = true;
    return;
  }
  if (!post?.author_id) {
    showModal('warning', '无法举报', '官方发布的内容不支持举报');
    return;
  }
  if (String(post.author_id) === String(userInfo.id)) {
    showModal('warning', '无法举报', '不能举报自己的帖子');
    return;
  }
  cardReportState.value = { open: true, post };
};

const closeCardReportModal = () => {
  if (isCardReportSubmitting.value) return;
  cardReportState.value = { open: false, post: null };
};

const submitCardReport = async ({ reason, detail }) => {
  const post = cardReportState.value.post;
  if (!post?.id) return;
  isCardReportSubmitting.value = true;
  try {
    const result = await reportPost(post.id, reason, detail);
    if (!result.ok) {
      showModal('error', '举报失败', result.error?.message || '请稍后重试');
      return;
    }
    cardReportState.value = { open: false, post: null };
    showModal('success', '举报已提交', result.data?.message || '感谢你的反馈，我们会继续核查');
  } catch (error) {
    showModal('error', '举报失败', error?.message || '请稍后重试');
  } finally {
    isCardReportSubmitting.value = false;
  }
};

const handleCardDeletePost = async (post) => {
  if (!post?.id) return;
  const confirmed = await requestConfirm({
    title: '删除帖子',
    message: '帖子和评论将一并删除，且无法恢复，确定继续吗？',
    confirmText: '删除',
  });
  if (!confirmed) return;
  try {
    const { success, error } = await deletePost(post.id, userInfo.id, userInfo.role);
    if (!success) {
      showModal('error', '删除失败', error || '请稍后重试');
      return;
    }
    // 本地移除：虚拟流下一帧就不渲染（数据真源 forumData）
    forumData.value = forumData.value.filter((p) => String(p?.id) !== String(post.id));
    notify('帖子已删除', 'success');
  } catch (error) {
    showModal('error', '删除失败', error?.message || '请稍后重试');
  }
};

// 帖子分享：点击卡片分享按钮 → 顶部导航灵动岛弹出选择器（复制链接 / 站内转发）
const buildPostShareTarget = (post) => ({
  title: String(post?.displayTitle || post?.title || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80),
  summary: String(post?.displayBody || post?.body || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120),
  image: post?.allImages?.[0]?.url || post?.cover_image_url || '',
  path: `/forum/post/${post.id}`,
  forward: post?.id ? { postId: post.id } : null,
});

let shareIslandHandle = null;
const sharePost = (post) => {
  if (!post?.id) return;
  shareIslandHandle?.close();
  shareIslandHandle = showIsland.custom(ShareIsland, {
    target: buildPostShareTarget(post),
    isLoggedIn: isLoggedIn.value,
    requireLogin: () => {
      showLoginModal.value = true;
    },
    onCopied: () => {
      // 同步点亮卡片上的「已复制」状态。
      // 标准速（plans/035 §L5）：勾号描边 360ms，画完留一段"看得见"的停留，
      // 否则动画刚结束状态就消失了。
      addUiMarker(shareCopiedPostIds, post.id, 1600, 'share-copied');
    },
    onClose: () => {
      // × / Esc / 成功自动关闭都走这里：必须真正清掉岛槽位，仅置空句柄岛不会消失
      shareIslandHandle?.close();
      shareIslandHandle = null;
    },
  });
};

const quoteRepostState = ref({ show: false, post: null, commentary: '' });
// 引用转发弹窗评论框「多字扩展」：单一真源 composables/useAutoGrowTextarea.js。
// 弹窗是 v-if 出来的（打开才挂载、关闭即卸载），composable 内部 watch(textareaRef)
// 负责在元素出现/消失时挂卸监听；value 传 getter —— 切换转发目标 / 关闭都会由
// 父组件整体替换 quoteRepostState（commentary 归 ''），只绑 @input 的实现不会收缩。
// 上限 132px 只声明在下方 scoped CSS 的 `.quote-repost-commentary` 规则（max-height）里。
const { textareaRef: quoteRepostTextareaRef } = useAutoGrowTextarea({
  value: () => quoteRepostState.value.commentary,
});
const openQuoteRepost = (post) => {
  if (!isLoggedIn.value) {
    showLoginModal.value = true;
    return;
  }
  quoteRepostState.value = { show: true, post, commentary: '' };
};
const closeQuoteRepost = () => {
  quoteRepostState.value = { show: false, post: null, commentary: '' };
};
const submitQuoteRepost = async () => {
  const { post, commentary } = quoteRepostState.value;
  if (!post?.id || !String(commentary || '').trim()) return;
  const result = await createQuoteRepost(post.id, commentary, { senderId: userInfo.id });
  if (!result.ok) {
    showModal('error', '转发失败', result.error?.message || '请稍后重试');
    return;
  }
  closeQuoteRepost();
  showModal('success', '转发成功', '你的留言已生成一条新的论坛帖子');
  await fetchForumData(false, { background: true });
};

/* 按下卡片即预取详情面板 chunk（2026-11-20）。
 *
 * 详情面板（`views/PostDetail/PostDetailMain.vue`）不在首屏闭包里，点开才下载
 * ⇒ 首次打开要「先等下载，才开始取数」。这里在 pointerdown（比 click 早约
 * 80–120ms；移动端没有 hover，所以不用 pointerenter）就开拉，失败由 loader 自己忘掉。
 *
 * ⚠️ 刻意**不进 idle 批量预取队列**：仓库实测过慢网下批量预取会和首屏数据请求
 * 抢带宽（见 utils/route-prefetch.js 里 587ms → 947ms 的记录）。按下是用户已表达
 * 意图，把带宽花在他马上要用的地方；省流 / 2G 仍然跳过。
 * 已知代价：触屏「按下即开始滚动」也会触发一次（一次会话仅一次、25KB gzip，
 * 换来的是真正点开时零下载等待，划算；不要为此加延时/取消逻辑）。 */
const prefetchDetailPanel = () => {
  if (shouldSkipPrefetch()) return;
  void loadPostDetailPanel().catch(() => {});
};

const openPostDetail = (postId, event) => {
  // 采集「从哪张卡点开的」：详情页首屏主卡要从这个矩形长出来（plans/035 §L1）。
  // key 里必须带 postId —— 只存「最近一张卡」会让 A 卡点开、B 卡位置展开。
  captureOrigin(`post-detail:${postId}`, event?.currentTarget, { radius: 20 });
  // 横屏（含桌面）：单源分流进详情弹窗，列表原地保留，无需 return state
  if (isForumLandscape()) {
    openForumPost({ router, postId });
    return;
  }
  const returnKey = props.embedded ? 'user-space' : 'forum';
  saveForumReturnState(returnKey, buildForumReturnState(postId));
  /* 竖屏整页详情会**卸载列表**，返回时列表要重新挂载 + 取数，中间有一段
     「页头/底栏在、正文区全白」的空档（实测返回后 400ms 截图 feed 里 0 张卡）。
     这里趁列表还活着拍一张整页快照，返回时铺在收缩层下方把那段空档盖住 ——
     见 utils/page-snapshot.js。横屏走弹窗、列表原地保留，不需要快照。 */
  capturePageSnapshot();
  const query = props.embedded
    ? { from: 'user-space', tab: 'community', returnKey }
    : { from: 'forum', returnKey };

  router.push({
    name: 'PostDetail',
    params: { id: postId },
    query,
  });
};
// ===== 发帖图片管线（外搬，见 composables/useForumDraftImagePipelines.js）=====
// 同样挂在 setup 尾部：注入项里有 showModal 这类中段才声明的 const 箭头函数。
// 管线表（draftImagePipelines）必须**只取一次**再分别给模板与发布链路 ——
// 两处各建一份 Map 会让发布时看不到预热结果，表现为「点发布后重新压缩上传一遍」。
const {
  openPostImagePicker,
  openPostCamera,
  handlePostImageSelection,
  retryPostImageUpload,
  removePostImage,
  editPostImage,
  reorderPostImage,
  clearPostImages,
  discardDraftPostImages,
  draftImagePipelines,
  scheduleDraftImagePipeline,
  cancelDraftImagePipeline,
  normalizePostImageSortState,
  cleanupUploadedForumImage,
} = useForumDraftImagePipelines({
  postImages,
  postImageUploadStatus,
  isUploadingPostImage,
  isSubmitting,
  imageUploadCooldownSeconds,
  imageUploadCooldownLabel,
  showModal,
  applyImageUploadRateLimitCooldown,
  scheduleForumImageModerationPreload,
});
// ===== 发帖发布链路（外搬，见 composables/useForumPublishQueue.js）=====
// 必须挂在 setup 尾部：注入的依赖都是本文前面声明的 const 箭头函数，中途调用会 TDZ。
// 模板与 submitPost 只在运行时调用返回的动作，所以「声明在尾部」不影响它们。
const {
  insertOptimisticPost,
  runPublishQueue,
  retryPublish,
  cancelPublish,
  editFailedPublish,
  fixModerationPublish,
} = useForumPublishQueue({
  forumData,
  highlightedPostIds,
  userInfo,
  postImages,
  newPost,
  selectedPostTag,
  postLocation,
  postImageUploadStatus,
  draftImagePipelines,
  scheduleDraftImagePipeline,
  cancelDraftImagePipeline,
  prepareForumPostForDisplay,
  resolveFrameForAuthor,
  normalizePostImageSortState,
  cleanupUploadedForumImage,
  applyRateLimitCooldown,
  addUiMarker,
  emitProfileSync,
  isLikelyNetworkError,
  shouldCleanupImagesAfterPostError,
  persistForumFeedSnapshot,
  showEmbeddedSuccessIsland,
});
</script>

<template>
  <div
    ref="forumPageRef"
    class="forum-page"
    :class="{
      'embedded-mode': embedded,
      'is-pull-active': isForumPullActive,
      'is-refreshing': isForumPullRefreshing,
    }"
    :data-theme="currentTheme"
    :data-ui-style="currentUiStyle"
    :data-anniversary-skin="isAnniversaryMcTheme ? 'active' : 'off'"
    :style="anniversaryForumStyle"
  >
    <link rel="preconnect" :href="cdnDeliveryBase" crossorigin />
    <link rel="dns-prefetch" :href="cdnDeliveryBase" />

    <div v-if="isForumPullActive" class="forum-pull-indicator" aria-hidden="true">
      <RotateCw :size="20" :stroke-width="2.2" />
    </div>

    <div ref="forumContainerRef" class="forum-container" :class="{ 'no-header': !showHeader }">
      <!-- 头部区域 -->
      <header v-if="showHeader" class="forum-header fade-in-up">
        <div class="header-content">
          <span class="header-tag">{{
            isAnniversaryMcTheme ? 'BLOCK OF HOME · 2018—2026' : 'BOH COMMUNITY'
          }}</span>
          <h1 class="header-title">{{ isAnniversaryMcTheme ? '八周年方块社区' : '社区论坛' }}</h1>
          <p class="header-subtitle">
            {{
              isAnniversaryMcTheme
                ? '挖掘旧回忆，继续建造我们的第九年。'
                : '分享你的创意，连接方块世界。'
            }}
          </p>
        </div>
        <div v-if="isAnniversaryMcTheme" class="anniversary-seal" aria-hidden="true">
          <strong>8</strong><span>周年限定<br />方块主题</span>
        </div>
      </header>

      <!-- 主要内容区 -->
      <main class="forum-main-grid">
        <!-- 搜索框：**竖屏首屏不再渲染**（2026-11-26 21:45 用户线框图口径）
             线框：首屏「tab 区」最右一颗放大镜 → 点它进新的全屏搜索页；
             搜索框只存在于那个整页里。所以嵌入论坛（首页 / 用户空间）的竖屏下，
             这条搜索框是**重复入口**，整条隐藏 —— 入口唯一在
             ForumSectionShell 页签行的 `.section-search`。
             横屏保留这条细胶囊：那一档没有页签行（三栏布局），细条就是唯一入口。
             ⚠️ 判据用 isLandscapeViewport（forum-viewport 单源），不要用 innerWidth，
                否则「窄横屏」会跟着竖屏一起消失。 -->
        <ForumToolbar
          v-if="!props.embedded || isLandscapeViewport"
          v-model:search-query="searchQuery"
          :is-logged-in="isLoggedIn"
          :has-signed-this-week="hasSignedThisWeek"
          :sort-mode="sortMode"
          :selected-tag-filter="selectedTagFilter"
          :is-ai-search-loading="isAiSearchLoading"
          :ai-search-hint="aiSearchHint"
          :search-history="searchHistory"
          :show-search-history="showSearchHistory"
          @search-submit="handleSearch"
          @ask-bolek="askBolek"
          @clear-tag-filter="clearTagFilter"
          @clear-search="clearSearchInput"
          @search-focus="onSearchFocus"
          @search-blur="onSearchBlur"
          @apply-history-keyword="applyHistoryKeyword"
          @clear-search-history="clearSearchHistory"
          @open-weekly-checkin="emit('open-weekly-checkin')"
          @set-sort-mode="setSortMode"
          @set-tag-filter="setTagFilter"
        />

        <!-- 列表：发帖统一走发布会话（左栏「发布」/ FAB），页面内不再内嵌编辑器 -->
        <div class="forum-left-column">
          <!-- 发布进度：已迁移到统一任务岛（useIsland 调度中心 showIsland.task），由发布队列 watcher 驱动 -->

          <!-- 帖子列表 -->
          <!-- ⚠️ delay 走 CSS 变量而不是写死 0.2s（2026-10-31）：
               写死 inline 值时，返回 / tab 切换要跳过入场就必须用 !important
               才盖得住 inline（!important 棘轮门禁不许新增）。
               改成引用 feed-enter-delay 变量后，返回侧只需把变量设为 0s，
               靠继承生效 —— 零 !important。
               ⚠️ 注释里不能写连续两个短横线（HTML 注释的非法序列），
               会直接让本 SFC 编译 500，所以这里只写变量名不写 var() 写法。 -->
          <section
            class="posts-feed fade-in-up"
            :class="{ 'is-feed-entering': feedEntering }"
            style="animation-delay: var(--feed-enter-delay, 0.2s)"
          >
            <div
              v-if="$slots['top-cards']"
              class="forum-top-cards-slot"
              :class="{ 'is-multi': !!feedColumns }"
            >
              <slot name="top-cards" />
            </div>

            <!-- 结果计数：2026-10-22 按用户要求整条移除（理由见 script 里那段注释） -->

            <!-- 骨架屏加载状态：仅在还没有任何数据时整屏替换；
                 切换筛选/分区时保留旧列表（有快照则直接换上新快照），避免每次闪骨架 -->
            <div v-if="isLoading && forumData.length === 0" class="skeleton-feed">
              <div v-for="n in 5" :key="n" class="skeleton-post-card">
                <HomeCatMascot
                  v-if="isHomeCatActive && n === 1"
                  class="skeleton-thinking-cat"
                  pool="state"
                  seed="forum-skeleton-thinking"
                  size="md"
                  decorative
                />
                <div class="skeleton-header">
                  <div class="skeleton-avatar skeleton-item"></div>
                  <div class="skeleton-header-info">
                    <div class="skeleton-username skeleton-item"></div>
                    <div class="skeleton-time skeleton-item"></div>
                  </div>
                </div>
                <div class="skeleton-content">
                  <div class="skeleton-title skeleton-item"></div>
                  <div class="skeleton-line long skeleton-item"></div>
                  <div class="skeleton-line medium skeleton-item"></div>
                  <div class="skeleton-line short skeleton-item"></div>
                </div>
                <div class="skeleton-actions">
                  <div class="skeleton-action skeleton-item"></div>
                  <div class="skeleton-action skeleton-item"></div>
                  <div class="skeleton-action skeleton-item"></div>
                </div>
              </div>
            </div>

            <div v-else class="posts-list stagger-list">
              <div v-if="forumData.length === 0" class="empty-state glass-panel forum-empty">
                <!-- 2026-10-22 重做：原来是一个 emoji + 一句裸奔的 16px 正文（还被 emoji 挤到左对齐），
                     读起来像页面报错。现在统一成「图标砖 + 标题 + 说明 + 可选动作」的空态。 -->
                <div class="forum-empty-icon" :class="{ 'is-error': Boolean(forumLoadError) }">
                  <CloudOff
                    v-if="forumLoadError"
                    :size="23"
                    :stroke-width="1.7"
                    aria-hidden="true"
                  />
                  <Inbox v-else :size="23" :stroke-width="1.7" aria-hidden="true" />
                </div>

                <template v-if="forumLoadError">
                  <p class="forum-empty-title">内容没加载出来</p>
                  <p class="forum-empty-desc is-error">{{ forumLoadError }}</p>
                  <button
                    type="button"
                    class="empty-action-btn is-primary"
                    @click="fetchForumData()"
                  >
                    <RotateCw :size="14" :stroke-width="2.2" aria-hidden="true" />
                    <span>重试</span>
                  </button>
                </template>

                <template v-else-if="selectedTagFilter || selectedContentType">
                  <p class="forum-empty-title">{{ emptyFilterTitle }}</p>
                  <p class="forum-empty-desc">{{ emptyFilterDesc }}</p>
                </template>

                <template v-else>
                  <p class="forum-empty-title">这里还没有内容</p>
                  <p class="forum-empty-desc">发第一条动态，让这里热闹起来</p>
                  <button
                    type="button"
                    class="empty-action-btn is-primary"
                    @click="openMobileComposer()"
                  >
                    <span>去发帖</span>
                    <ArrowUpRight :size="14" :stroke-width="2.2" aria-hidden="true" />
                  </button>
                </template>
              </div>

              <!-- 问博莱克内联回答卡片：位置在空态之后、帖子之前 ——
                   有结果 = 帖子列表最前面一张卡；无结果 = 「没有找到」空态下方。
                   nonce 进 :key：再次提问 = 新实例 = 新快速会话。 -->
              <BohForumAnswerCard
                v-if="inlineAsk"
                :key="inlineAsk.nonce"
                class="posts-list-bolek-answer"
                :question="inlineAsk.question"
                :posts="inlineAsk.posts"
              />

              <div
                v-if="virtualFeedTopSpacerHeight > 0"
                class="forum-virtual-spacer"
                :style="{ height: `${virtualFeedTopSpacerHeight}px` }"
                aria-hidden="true"
              ></div>

              <!-- 竖屏：单列（feedColumns 为 null ⇒ 退回扁平 feedWithAds）；
                   横屏：三栏（feedColumns 驱动，各列起点阶梯错位，见样式） -->
              <div class="feed-columns" :class="{ 'is-multi': !!feedColumns }">
                <div
                  v-for="(column, columnIndex) in feedColumns || [feedWithAds]"
                  :key="columnIndex"
                  class="feed-column"
                  :class="`feed-column--${columnIndex}`"
                >
                  <template v-for="item in column" :key="item.key">
                    <AdSlot v-if="item.isAd" :ad="item.ad" />
                    <div
                      v-else
                      class="forum-virtual-post"
                      :data-forum-virtual-index="getVisiblePostIndex(item.visIndex)"
                    >
                      <article
                        v-if="item.post._optimistic"
                        class="post-card-v2 glass-panel optimistic-post-card"
                        :class="{
                          'is-failed': item.post._publishState === 'failed',
                          'is-moderation': item.post._failType === 'moderation',
                          'is-success': item.post._publishState === 'success',
                        }"
                        :data-forum-post-id="item.post.id"
                        @click.stop
                      >
                        <div class="post-header-v2">
                          <div class="post-author-section">
                            <div class="post-author-avatar">
                              <img
                                v-if="
                                  getAvatarUrl(
                                    item.post.author_avatar_url || userInfo.avatarUrl,
                                    'sm',
                                  )
                                "
                                :src="
                                  getAvatarUrl(
                                    item.post.author_avatar_url || userInfo.avatarUrl,
                                    'sm',
                                  )
                                "
                                class="avatar-image"
                                loading="eager"
                              />
                              <span v-else>{{
                                item.post.author_username
                                  ? item.post.author_username.charAt(0).toUpperCase()
                                  : 'U'
                              }}</span>
                            </div>
                            <div class="post-author-info">
                              <span class="post-author-v2">{{
                                '@' + item.post.author_username
                              }}</span>
                              <span class="post-date-v2"
                                >刚刚<span class="optimistic-vis">仅你可见</span></span
                              >
                            </div>
                          </div>
                        </div>
                        <div class="post-content-v2">
                          <h3 class="post-title-v2">{{ item.post.displayTitle }}</h3>
                          <div v-if="item.post.tagLabel" class="post-card-tags">
                            <span class="post-card-tag">{{ item.post.tagLabel }}</span>
                          </div>
                          <div
                            v-if="item.post.allImages && item.post.allImages.length"
                            class="image-post-strip"
                            :class="{ 'is-single': item.post.allImages.length === 1 }"
                          >
                            <div
                              v-for="(img, idx) in item.post.allImages"
                              :key="img.id || img.url"
                              class="image-post-thumb-shell is-loaded"
                              :class="{
                                'is-failed-mark':
                                  item.post._failedImageIndex === idx &&
                                  item.post._publishState === 'failed' &&
                                  item.post._failType === 'moderation',
                              }"
                            >
                              <img
                                :src="img.url"
                                :alt="`图片 ${idx + 1}`"
                                class="image-post-thumb is-loaded"
                                style="opacity: 0.92"
                              />
                              <span
                                v-if="
                                  item.post._failedImageIndex === idx &&
                                  item.post._publishState === 'failed' &&
                                  item.post._failType === 'moderation'
                                "
                                class="optimistic-fail-mark"
                                >审核未过</span
                              >
                            </div>
                          </div>
                          <p class="post-text-v2">{{ item.post.displayBody }}</p>
                        </div>

                        <!-- 发送中零状态 UI（无进度条/徽标/按钮）；只有出错才在底部浮出错误提示托盘 -->
                        <div
                          v-if="item.post._publishState === 'failed'"
                          class="optimistic-error"
                          :class="
                            item.post._failType === 'moderation' ? 'is-moderation' : 'is-network'
                          "
                        >
                          <div class="optimistic-error-msg">
                            <svg
                              v-if="item.post._failType === 'moderation'"
                              class="optimistic-error-icon"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="1.9"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M12 3.5l9.3 16.2H2.7L12 3.5z" />
                              <path d="M12 10v4.2" />
                              <circle cx="12" cy="17.1" r="0.9" fill="currentColor" stroke="none" />
                            </svg>
                            <svg
                              v-else
                              class="optimistic-error-icon"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="1.9"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                            >
                              <circle cx="12" cy="12" r="9" />
                              <path d="M12 7.5v5.5" />
                              <circle cx="12" cy="16.6" r="0.9" fill="currentColor" stroke="none" />
                            </svg>
                            <div class="optimistic-error-copy">
                              <b v-if="item.post._failMessage">{{ item.post._failMessage }}</b>
                              <b v-else-if="item.post._failType === 'moderation'"
                                >第
                                {{ (item.post._failedImageIndex || 0) + 1 }} 张图片未通过安全检测</b
                              >
                              <b v-else>网络异常，内容已保存在本地</b>
                              <span v-if="item.post._failType === 'moderation'"
                                >移除该图后可继续发布，其他内容不受影响。</span
                              >
                              <span v-else>检查网络后重试即可，不需要重新编辑。</span>
                            </div>
                          </div>
                          <div class="optimistic-error-actions">
                            <button
                              v-if="item.post._failType === 'moderation'"
                              type="button"
                              class="optimistic-btn fix"
                              @click="fixModerationPublish(item.post._queueId)"
                            >
                              移除该图并重试
                            </button>
                            <button
                              v-else
                              type="button"
                              class="optimistic-btn retry"
                              @click="retryPublish(item.post._queueId)"
                            >
                              重试
                            </button>
                            <button
                              type="button"
                              class="optimistic-btn ghost"
                              @click="editFailedPublish(item.post._queueId)"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              class="optimistic-btn text"
                              @click="cancelPublish(item.post._queueId)"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      </article>
                      <PostCard
                        v-else
                        :post="item.post"
                        :index="getVisiblePostIndex(item.visIndex)"
                        :is-home-cat-active="isHomeCatActive"
                        :is-expanded="expandedPostIds.has(item.post.id)"
                        :active-reply-target="
                          activeReplyTarget && activeReplyTarget.postId === item.post.id
                            ? activeReplyTarget
                            : null
                        "
                        :reply-content="replyDrafts[item.post.id] || ''"
                        :is-reply-submitting="isReplySubmitting"
                        :reply-cooldown-seconds="replyCooldownSeconds"
                        :reply-submit-label="replySubmitLabel"
                        :is-like-submitting="!!isLikeSubmitting[item.post.id]"
                        :is-liked-pulsing="isPostLikePulsing(item.post.id)"
                        :is-replies-loading="!!item.post._repliesLoading"
                        :is-share-copied="isPostShareCopied(item.post.id)"
                        :is-highlighted="isPostHighlighted(item.post.id)"
                        :is-reply-success="hasUiMarker(replySuccessPostIds, item.post.id)"
                        :is-logged-in="isLoggedIn"
                        :user-info="userInfo"
                        :loaded-image-keys="loadedForumImageKeys"
                        @pointerdown="prefetchDetailPanel"
                        @click="openPostDetail"
                        @go-to-profile="goToProfile"
                        @toggle-like="handleToggleLike"
                        @toggle-replies="toggleRepliesList"
                        @toggle-reply-input="handlePostCardToggleReplyInput"
                        @share="sharePost"
                        @copy-link="copyPostLink"
                        @report-post="openCardReportModal"
                        @delete-post="handleCardDeletePost"
                        @need-login="showLoginModal = true"
                        @quote-repost="openQuoteRepost"
                        @submit-reply="submitReply"
                        @delete-comment="handleDeleteComment"
                        @open-image-viewer="openForumImageViewer"
                        @update:reply-content="replyDrafts[item.post.id] = $event"
                        @clear-reply-target="handlePostCardClearReplyTarget"
                        @cancel-reply="handlePostCardCancelReply"
                        @image-loaded="markForumImageLoaded"
                        @lazy-image-observe="observeForumLazyImage"
                        @load-more-images="handleStripLoadMore"
                      />
                    </div>
                  </template>
                </div>
              </div>

              <div
                v-if="virtualFeedBottomSpacerHeight > 0"
                class="forum-virtual-spacer"
                :style="{ height: `${virtualFeedBottomSpacerHeight}px` }"
                aria-hidden="true"
              ></div>
            </div>

            <div
              v-if="feedMode === 'posts' && hasMoreData"
              ref="loadMoreSentinelRef"
              class="forum-load-more-sentinel"
              aria-hidden="true"
            ></div>

            <!-- 加载更多提示 -->
            <div v-if="feedMode === 'posts' && isLoadingMore" class="loading-more">
              <div class="loading-spinner small"></div>
              <p>正在加载更多帖子...</p>
            </div>

            <!-- 没有更多数据提示 -->
            <div
              v-else-if="feedMode === 'posts' && !hasMoreData && forumData.length > 0 && !isLoading"
              class="no-more-data"
            >
              <p>已经到底啦～</p>
            </div>
          </section>
        </div>
      </main>
    </div>

    <Teleport to="body">
      <!-- 2026-11-04 硬切审计 P0-5：FAB 随滚动生灭原先瞬跳，补缩放+淡入淡出
           （类真源 compose-fab.css 的 .compose-fab-pop-*）。
           2026-11-16：点 + **直接开编辑器**（旧「帖子 / 影集」选择球已于 2026-12-16 移除）
           格式在编辑器内一处切换（常规 ⇄ 图文）。 -->
      <Transition name="compose-fab-pop">
        <button
          v-if="isForumComposerFabVisible"
          type="button"
          class="mobile-compose-fab"
          :class="{ 'embedded-compose-fab': embedded }"
          aria-label="发布"
          @click="openMobileComposer()"
        >
          <!-- 液态玻璃实验（dev-only）：圆形 FAB 是最接近原版「按压鼓起 + 按住拖拽」的形态 -->
          <GlassSurface material="clear" :tint="0.5" :swell="true" />
          <span>+</span>
        </button>
      </Transition>
    </Teleport>

    <Teleport to="body"> </Teleport>

    <Teleport to="body">
      <Transition name="mobile-composer" @after-leave="releaseMobileComposerOrigin">
        <div
          v-if="isMobileComposerOpen"
          class="mobile-composer-overlay"
          :style="{ '--mobile-composer-origin': mobileComposerTransformOrigin }"
        >
          <div class="mobile-composer-bar">
            <button
              type="button"
              class="mobile-composer-back"
              aria-label="返回论坛"
              @click="closeMobileComposer"
            >
              取消
            </button>
            <span class="mobile-composer-title" aria-live="polite">写点东西</span>
            <button
              type="button"
              class="mobile-composer-submit"
              @click="handlePost()"
              :disabled="isSubmitting || isUploadingPostImage || postCooldownSeconds > 0"
            >
              <span class="mobile-composer-submit-label">{{
                postCooldownSeconds > 0 ? `${postCooldownSeconds}s` : '发布'
              }}</span>
            </button>
          </div>
          <div class="mobile-composer-scroll">
            <PostComposer
              v-model:new-post="newPost"
              v-model:selected-post-tag="selectedPostTag"
              v-model:post-location="postLocation"
              :is-logged-in="isLoggedIn"
              :user-info="userInfo"
              :post-images="postImages"
              :is-submitting="isSubmitting"
              :is-uploading-post-image="isUploadingPostImage"
              :post-image-upload-status="postImageUploadStatus"
              :post-cooldown-seconds="postCooldownSeconds"
              :forum-tag-options="FORUM_TAG_OPTIONS"
              :max-post-images="imagePostLimit"
              :daily-image-remaining="imageRemainingToday"
              :mention-users="forumMentionUsers"
              :is-home-cat-theme="isHomeCatActive"
              is-mobile-composer
              @submit="handlePost"
              @login="showLoginModal = true"
              @request-image-picker="openPostImagePicker"
              @request-camera="openPostCamera"
              @image-selection="handlePostImageSelection"
              @remove-image="removePostImage"
              @retry-image="retryPostImageUpload"
              @reorder-image="reorderPostImage"
              @clear-images="clearPostImages"
              @edit-image="editPostImage"
            />
          </div>
        </div>
      </Transition>
    </Teleport>

    <BohImageLightbox
      v-model:open="isForumImageViewerOpen"
      :images="forumImageViewerImages"
      :initial-index="forumImageViewerIndex"
      :origin-key="forumImageViewerOriginKey"
      @update:current-index="forumImageViewerIndex = $event"
      @close="closeForumImageViewer"
    />

    <Teleport to="body">
      <Transition name="forum-confirm-fade">
        <div
          v-if="confirmState.show"
          class="forum-confirm-overlay"
          @click.self="closeConfirm(false)"
        >
          <div
            class="forum-confirm-modal"
            role="dialog"
            aria-modal="true"
            :aria-label="confirmState.title"
          >
            <img
              v-if="isHomeCatActive && confirmMascotSrc"
              class="forum-confirm-cat-img"
              :src="confirmMascotSrc"
              alt=""
              draggable="false"
              loading="lazy"
            />
            <h3>{{ confirmState.title }}</h3>
            <p>{{ confirmState.message }}</p>
            <div class="forum-confirm-actions">
              <button type="button" class="forum-confirm-btn secondary" @click="closeConfirm(true)">
                {{ confirmState.confirmText }}
              </button>
              <button type="button" class="forum-confirm-btn danger" @click="closeConfirm(false)">
                {{ confirmState.cancelText }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 弹窗 -->
    <CommonAlertModal
      v-model:visible="modalState.show"
      :type="modalState.type"
      :title="modalState.title"
      :message="modalState.message"
      :mascot-src="modalMascotSrc"
      mascot-alt="方块小窝提示小猫"
    />

    <Teleport to="body">
      <!-- 2026-11-04 硬切审计 P0-5：同文件 4119 行的删除确认框有 forum-confirm-fade，
           这个同类弹窗此前漏包（进出场双硬切），补齐同一套过渡 -->
      <Transition name="forum-confirm-fade">
        <div
          v-if="quoteRepostState.show"
          class="forum-confirm-overlay"
          @click.self="closeQuoteRepost"
        >
          <section
            class="forum-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-label="引用转发"
          >
            <h3>引用转发</h3>
            <p class="quote-repost-source">
              {{ quoteRepostState.post?.displayTitle || quoteRepostState.post?.title }}
            </p>
            <textarea
              ref="quoteRepostTextareaRef"
              v-model="quoteRepostState.commentary"
              class="quote-repost-commentary"
              maxlength="2000"
              rows="4"
              placeholder="添加你的想法..."
            ></textarea>
            <div class="forum-confirm-actions">
              <button type="button" class="forum-confirm-btn secondary" @click="closeQuoteRepost">
                取消
              </button>
              <button
                type="button"
                class="forum-confirm-btn danger"
                :disabled="!quoteRepostState.commentary.trim()"
                @click="submitQuoteRepost"
              >
                转发
              </button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
  <!-- 卡片 ⋯ 菜单的举报弹层（plans/051 批 2；UI 单源 ReportPostModal，API 在 submitCardReport） -->
  <ReportPostModal
    :open="cardReportState.open"
    :submitting="isCardReportSubmitting"
    @close="closeCardReportModal"
    @confirm="submitCardReport"
  />
</template>

<style>
/* 论坛页壳层样式全局单源（非 scoped；base/replies 的选择器已按 .forum-page / 专属浮层根前缀隔离）。
   保留在这里（而非 script import）是为了保证与子组件私有样式的层叠顺序与原 scoped 时代一致。
   PostComposer 的编辑器样式由 composer.css 自带（PostDetail 独立宿主同样需要）。 */
@import './styles/base.css';
@import './styles/replies-responsive.css';
</style>
<style scoped>
@import '../../styles/common/compose-fab.css';
@import './styles/drawers-skeletons.css';
@import './styles/anniversary.css';
</style>
<style scoped>
/* 组件私有样式：仅 ForumMain 模板使用（乐观发帖卡片）。
   feed.css 由本文件 <script> 顶层、base.css / replies-responsive.css 由上方非 scoped <style> 全局单次加载
   （选择器以 .forum-page 等前缀隔离，见各文件头注释）；composer.css 由 PostComposer 自己加载。 */

/* 引用转发弹窗评论框（quoteRepostState.commentary）：高度由 useAutoGrowTextarea 写
   内联 px，上限**只**声明在这里的 max-height（132px，与论坛回复框 / 标题框同口径）。
   空态高度由 rows="4" 自然撑出；overflow-y: auto 让顶到上限后框内滚动而不是撑破弹窗。 */
.quote-repost-commentary {
  display: block;
  width: 100%;
  box-sizing: border-box;
  margin: 12px 0 0;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  border-radius: 10px;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 1.45;
  resize: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  max-height: 132px;
}

.forum-top-cards-slot {
  margin-bottom: 16px;
}

.forum-top-cards-slot.is-multi :deep(.forum-top-cards) {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

@media (min-width: 1024px) {
  .forum-main-grid:has(.forum-top-card) {
    row-gap: 12px;
  }

  .forum-main-grid:has(.forum-top-card) :deep(.forum-toolbar) {
    margin-bottom: 0;
  }

  .forum-main-grid:has(.forum-top-card) .posts-feed {
    margin-top: 0;
  }
}

/* ── 乐观卡（v4）：发送中整卡虚实呼吸（不透明度 1 ↔ 0.45 / 1.8s），零状态 UI；
   只有 _publishState==='failed' 才渲染底部错误提示托盘（网络失败 / 审核未过）。 ── */
.optimistic-post-card {
  position: relative;
  overflow: hidden;
  border-style: dashed;
  border-color: color-mix(in srgb, var(--boh-accent) 26%, transparent);
  box-shadow: 0 8px 30px color-mix(in srgb, var(--boh-accent) 10%, transparent);
  animation: optimisticCardBreathe 1.8s ease-in-out infinite;
}
@keyframes optimisticCardBreathe {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.45;
  }
}
.optimistic-post-card.is-failed,
.optimistic-post-card.is-success {
  animation: none;
  opacity: 1;
}
.optimistic-post-card.is-moderation {
  border-color: color-mix(in srgb, var(--boh-warning) 38%, transparent);
  box-shadow: 0 8px 30px color-mix(in srgb, var(--boh-warning) 12%, transparent);
}
.optimistic-post-card.is-failed:not(.is-moderation) {
  border-color: color-mix(in srgb, var(--boh-danger) 34%, transparent);
  box-shadow: 0 8px 30px color-mix(in srgb, var(--boh-danger) 12%, transparent);
}
.optimistic-vis {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--boh-accent-soft);
  color: var(--boh-accent-strong);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.55;
  vertical-align: middle;
}
/* 审核未过：只聚焦问题图，标题/正文/标签降权 */
.optimistic-post-card.is-moderation .post-title-v2,
.optimistic-post-card.is-moderation .post-text-v2,
.optimistic-post-card.is-moderation .post-card-tags {
  opacity: 0.58;
  transition: opacity 0.25s ease;
}
.optimistic-fail-mark {
  position: absolute;
  top: 6px;
  right: 6px;
  background: var(--boh-danger);
  color: var(--appl-card);
  font-size: 10px;
  font-weight: 800;
  padding: 3px 6px;
  border-radius: 999px;
}
.image-post-thumb-shell.is-failed-mark img {
  outline: 2px solid var(--boh-danger);
  outline-offset: 2px;
  opacity: 0.55 !important;
}
/* 错误托盘：只在 failed 时渲染 */
.optimistic-error {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--boh-danger) 18%, transparent);
  background: var(--boh-danger-soft);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.optimistic-error.is-moderation {
  border-color: color-mix(in srgb, var(--boh-warning) 18%, transparent);
  background: var(--boh-warning-soft);
}
.optimistic-error-msg {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}
.optimistic-error-icon {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  color: var(--boh-danger);
}
.optimistic-error.is-moderation .optimistic-error-icon {
  color: var(--boh-warning);
}
.optimistic-error-copy {
  min-width: 0;
}
.optimistic-error-copy b {
  display: block;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--boh-danger);
}
.optimistic-error.is-moderation .optimistic-error-copy b {
  color: var(--boh-warning);
}
.optimistic-error-copy span {
  display: block;
  margin-top: 1px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--appl-text-2);
}
.optimistic-error-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: wrap;
}
.optimistic-btn {
  appearance: none;
  min-height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  font-family: inherit;
  transition:
    transform 0.15s ease,
    background-color 0.18s ease,
    border-color 0.18s ease,
    filter 0.18s ease;
}
.optimistic-btn:active {
  transform: scale(0.97);
}
.optimistic-btn:focus-visible {
  outline: 2px solid var(--boh-accent-text);
  outline-offset: 2px;
}
.optimistic-btn.fix {
  background: var(--boh-warning);
  color: var(--appl-card);
}
.optimistic-btn.retry {
  background: var(--appl-text-1);
  color: var(--appl-card);
}
.optimistic-btn.ghost {
  background: var(--appl-card);
  border-color: var(--appl-hairline);
  color: var(--appl-text-1);
}
[data-theme='dark'] .optimistic-btn.ghost {
  background: var(--appl-subtle);
  border-color: var(--appl-hairline);
}
.optimistic-btn.text {
  background: transparent;
  color: var(--appl-text-3);
  padding: 0 8px;
}
.optimistic-btn:hover {
  filter: brightness(1.03);
}
.optimistic-btn.ghost:hover {
  background: var(--appl-subtle);
}
.optimistic-btn.text:hover {
  color: var(--appl-text-1);
}
[data-theme='dark'] .optimistic-post-card {
  box-shadow: 0 8px 30px color-mix(in srgb, var(--boh-accent) 22%, transparent);
}
</style>
