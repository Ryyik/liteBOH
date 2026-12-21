<script setup>
/**
 * PostsPanel — 空间（posts）内容面板（2026-12-10 从 ProfileHomePanel 抽出）。
 *
 * 只做三件事：渲染 props、自持 UI 态（tab/回复/置顶/封面兜底）、把 12 个动作往上抛。
 * 取数仍归 UserSpaceMain：useUserSpacePostsData / useProfileImpressions 的缓存与登出作废
 * 都在父层单实例（见设计稿 §4.1），面板内再建一份会出现两套请求与两套缓存。
 *
 * 硬约束（都有实测记录）：
 * · 根必须是 <section class="profile-content-panel"> 且直接挂在 .profile-home-shell 下——
 *   profile-base.css 与 ProfileHomePanel 的 `> .profile-content-panel` 子选择器靠这层；
 *   多包 wrapper 会丢「网格通栏 / 竖屏贴边」。
 * · requestedContentTab 的 watch 必须 immediate：桌面深链 ?view=impressions 常在面板
 *   挂载前就写好目标值，缺 immediate 会回落「作品」且无提示。
 * · 内部点 tab 只 emit('content-tab-change')，不要把 activeContentTab 改成父层 v-model——
 *   父层 switchTab 的「切页重置」与「面板内点 tab」是两种语义。
 */
import { computed, reactive, ref, watch } from 'vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import GlassLensSurface from '@/components/liquid-glass/GlassLensSurface.vue';
import ProfileImpressionsSection from './ProfileImpressionsSection.vue';
import ProfilePostMenu from './ProfilePostMenu.vue';
import {
  getCommentsByUsername,
  getCommentsCountByUsername,
  getUserImpressionsCount,
  getPostsByIds,
} from '@/utils/api/profile-api.js';
import { fetchQuotedPostsByIds } from '@/utils/api/forum-api.js';
import { resolveStoredCoverUrl } from '@/utils/api/forum-format.js';
import { buildCloudNoteWorkCard } from '@/utils/cloud-note-cover.js';
import { cloudEntryDefaultTitle } from '@/utils/boh-cloud-content.js';
import BohModal from '@/components/ui/BohModal.vue';
import { resolveDbDetailImage, resolveDbCardImage } from '@/utils/db-image-url.js';
import { useAuthStore } from '@/stores/auth';

const props = defineProps({
  isOwner: { type: Boolean, default: true },
  replies: { type: Array, default: null },
  repliesTotal: { type: Number, default: null },
  repliesBusy: { type: Boolean, default: false },
  repliesHasMore: { type: Boolean, default: false },
  contentError: { type: String, default: '' },
  repliesError: { type: String, default: '' },
  impressionsError: { type: String, default: '' },
  impressionsTotal: { type: Number, default: null },
  canDeleteImpression: { type: Function, default: null },
  profile: {
    type: Object,
    default: () => ({}),
  },
  stats: {
    type: Object,
    default: () => ({ posts: 0, points: 0, rank: 0 }),
  },
  isStatsLoading: {
    type: Boolean,
    default: false,
  },
  posts: {
    type: Array,
    default: () => [],
  },
  /** 公开笔记（Cloud+ entries, visibility='public'）：计入作品格，管理动作由父层承接 */
  publicNotes: {
    type: Array,
    default: () => [],
  },
  isContentLoading: {
    type: Boolean,
    default: false,
  },
  hasMorePosts: {
    type: Boolean,
    default: false,
  },
  isLoadingMore: {
    type: Boolean,
    default: false,
  },
  /** 受控 tab（'posts' | 'replies' | 'impressions'）：父层深链入口驱动 */
  requestedContentTab: {
    type: String,
    default: 'posts',
  },
  /** 印象列表（父层 useProfileImpressions 单实例） */
  impressions: {
    type: Array,
    default: () => [],
  },
  impressionsLoading: {
    type: Boolean,
    default: false,
  },
  impressionsHasMore: {
    type: Boolean,
    default: false,
  },
  isLoadingMoreImpressions: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits([
  'retry',
  'load-more-replies',
  'content-tab-change',
  'post-click',
  'post-edit',
  'post-delete',
  'load-more',
  'note-open',
  'note-set-private',
  'note-delete',
  'delete-impression',
  'load-more-impressions',
  'compose',
  'switch-tab',
]);

const activeContentTab = ref('posts');
const ownReplies = ref([]);
const replies = computed(() => props.replies ?? ownReplies.value);
const ownRepliesTotal = ref(null);
const ownImpressionsTotal = ref(null);
const ownRepliesError = ref('');
const ownRepliesHasMore = ref(false);
const repliesPage = ref(1);
let repliesVersion = 0;
const selectedNote = ref(null);
const effectiveRepliesLoading = computed(() =>
  props.replies === null ? repliesLoading.value : props.repliesBusy,
);
const effectiveRepliesError = computed(() =>
  props.replies === null ? ownRepliesError.value : props.repliesError,
);
const effectiveRepliesHasMore = computed(() =>
  props.replies === null ? ownRepliesHasMore.value : props.repliesHasMore,
);
const activeHasData = computed(
  () =>
    ({
      posts: workItems.value.length,
      replies: replies.value.length,
      impressions: props.impressions.length,
    })[activeContentTab.value] > 0,
);
const activeError = computed(
  () =>
    ({
      posts: props.contentError,
      replies: effectiveRepliesError.value,
      impressions: props.impressionsError,
    })[activeContentTab.value],
);
const retry = () => {
  if (activeContentTab.value === 'replies' && props.replies === null)
    return loadReplies(!replies.value.length);
  emit('retry', activeContentTab.value);
};
const loadMoreReplies = () =>
  props.replies === null ? loadReplies(false) : emit('load-more-replies');
const repliesLoading = ref(false);
const repliesLoaded = ref(false);

const publicNotesCount = computed(() =>
  Array.isArray(props.publicNotes) ? props.publicNotes.length : 0,
);

const impressionCount = computed(() =>
  Array.isArray(props.impressions) ? props.impressions.length : 0,
);

const contentTabs = computed(() => {
  const hasValidStatsCount = Number.isFinite(props.stats?.posts);
  const postsLoading = hasValidStatsCount
    ? props.isStatsLoading
    : props.isStatsLoading || props.isContentLoading;
  const postsCount = postsLoading
    ? null
    : hasValidStatsCount
      ? props.stats.posts
      : props.posts.length;
  // 作品格 = 帖子 + 公开笔记（2026-09-29 拍板：公开笔记计入作品格，占用 Cloud+ 配额）
  const worksCount = postsLoading ? null : (postsCount ?? 0) + publicNotesCount.value;
  const repliesLoadingState =
    props.replies === null ? ownRepliesTotal.value === null : props.repliesTotal === null;
  const repliesCount = props.repliesTotal ?? ownRepliesTotal.value;
  return [
    { id: 'posts', label: '作品', count: worksCount, loading: postsLoading },
    { id: 'replies', label: '回复', count: repliesCount, loading: repliesLoadingState },
    {
      id: 'impressions',
      label: '印象',
      count: props.impressionsTotal ?? ownImpressionsTotal.value ?? impressionCount.value,
      loading: props.impressionsLoading,
    },
  ];
});

/* ── 代表作置顶（2026-11-05）───────────────────────────────────────────
   真源只有 profile.showcasePostIds（authStore.userInfo 映射自 showcase_post_ids），
   这里只负责读它 + 调 updateUserProfile 写它。 */
const MAX_SHOWCASE = 3;
const authStore = useAuthStore();
const showcasePosts = ref([]);
const showcaseSaving = ref(false);

const normalizeShowcaseIds = (raw) =>
  Array.isArray(raw)
    ? raw
        .filter(Boolean)
        .map((id) => String(id))
        .slice(0, MAX_SHOWCASE)
    : [];

const showcaseIds = computed(() =>
  normalizeShowcaseIds(props.profile?.showcasePostIds || props.profile?.showcase_post_ids),
);

const isShowcased = (postId) => showcaseIds.value.includes(String(postId));

/** 先用已加载的作品列表里的对象，缺的按 id 补拉 —— 置顶帖可能不在第一页 */
let showcaseVersion = 0;
const hydrateShowcase = async () => {
  const version = ++showcaseVersion;
  const ids = showcaseIds.value;
  if (!ids.length) {
    showcasePosts.value = [];
    return;
  }
  const byId = new Map();
  for (const post of props.posts || []) byId.set(String(post.id), post);
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) {
    try {
      const res = await getPostsByIds(missing);
      for (const post of res?.data || []) byId.set(String(post.id), post);
    } catch {
      /* 拉不到就只展示已在列表里的那几张，不阻塞主页 */
    }
  }
  if (version !== showcaseVersion) return;
  showcasePosts.value = ids.map((id) => byId.get(id)).filter(Boolean);
};

const toggleShowcase = async (post) => {
  if (!props.isOwner || showcaseSaving.value) return;
  const id = String(post.id);
  const current = showcaseIds.value;
  const exists = current.includes(id);
  if (!exists && current.length >= MAX_SHOWCASE) return;
  const next = exists
    ? current.filter((item) => item !== id)
    : [id, ...current].slice(0, MAX_SHOWCASE);

  showcaseSaving.value = true;
  try {
    const result = await authStore.updateUserProfile({ showcase_post_ids: next });
    if (!result?.success) return;
    await hydrateShowcase();
  } finally {
    showcaseSaving.value = false;
  }
};

watch(showcaseIds, () => hydrateShowcase(), { immediate: true });
watch(
  () => props.posts,
  () => hydrateShowcase(),
);

// 作品格合并流：帖子 + 公开笔记按时间混排（笔记折成统一卡片视图模型），
// 置顶帖排在最前（按 showcase 里的顺序），其余仍按时间倒序。
const workItems = computed(() => {
  const postItems = (Array.isArray(props.posts) ? props.posts : []).map((post) => ({
    key: `post-${post.id}`,
    kind: 'post',
    date: String(post.created_at || post.published_at || post.updated_at || ''),
    post,
  }));

  // 置顶帖可能不在已加载的那一页（首屏只有前 N 条），hydrateShowcase 会按 id 补拉；
  // 补拉到的对象在这里并进列表，否则「置顶」的帖子得翻到第 N 页才看得见。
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

  const noteItems = (Array.isArray(props.publicNotes) ? props.publicNotes : [])
    .map((entry) => buildCloudNoteWorkCard(entry))
    .filter(Boolean)
    .map((card) => ({
      key: `note-${card.id}`,
      kind: 'note',
      date: card.dateValue,
      card,
    }));

  const pinOrder = new Map(showcaseIds.value.map((id, index) => [id, index]));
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

const noteDisplayTitle = (card = {}) =>
  String(card.title || '').trim() || cloudEntryDefaultTitle(card.entry);

const profileId = computed(() => props.profile.id || '');

const normalizeProfileText = (value, fallback = '') => {
  const safeValue = String(value || '').trim();
  return safeValue || fallback;
};

// —— 转发帖引用回源（个人/他人空间的帖子网格） ——
// 转发帖只存转发留言，标题/封面/摘录取自被引用的原帖（批量回源 + 缓存在 _shared.js）
const quotedPostsMap = ref({});
let quotedVersion = 0;

watch(
  () => props.posts,
  async () => {
    const version = ++quotedVersion;
    quotedPostsMap.value = {};
    const posts = Array.isArray(props.posts) ? props.posts : [];
    const ids = posts
      .filter((p) => p?.post_kind === 'repost' && p?.repost_of_post_id)
      .map((p) => String(p.repost_of_post_id));
    if (!ids.length) return;
    const map = await fetchQuotedPostsByIds(ids);
    if (version !== quotedVersion || !map.size) return;
    quotedPostsMap.value = { ...quotedPostsMap.value, ...Object.fromEntries(map) };
  },
  { immediate: true },
);

const getQuotedPost = (post = {}) =>
  quotedPostsMap.value[String(post?.repost_of_post_id || '')] || null;

const getProfilePostTitle = (post = {}) => {
  // 注意：无条件先读 quoted（依赖收集），否则回源完成后引用了 quoted 的分支
  // 因 early return 不触发重渲染，网格卡永远停在兜底文案
  const quoted = getQuotedPost(post);
  // 转发帖：转发者附的话是主体（标题位），对方帖子内容以小字摘录跟在摘要位
  if (post.post_kind === 'repost') {
    const own = normalizeProfileText(post.body || post.content, '');
    if (own) return own.length > 30 ? `${own.slice(0, 30)}…` : own;
    return normalizeProfileText(quoted?.title, '转发动态');
  }
  return normalizeProfileText(post.title, '无标题');
};

// 2026-10-26：作品卡不显示摘要（图片卡的信息由封面承担），**纯文字帖例外** ——
// 只有标题的无图卡比图片卡矮一半，在四列纵向流里会露出一块空洞。
// 摘录截到 90 字（CSS 再按 3 行裁切），只服务无图卡，见模板里的 v-if。
const postExcerpt = (post = {}) => {
  const text = normalizeProfileText(post.content || post.body, '');
  if (!text) return '';
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
};

const getProfilePostCover = (post = {}) => {
  const images = Array.isArray(post.images) ? post.images : [];
  const firstImage = images[0] || null;
  // 2026-10-26：images 可能是「字符串数组」（老数据 / 详情页写回的形态），
  // 只读 firstImage.url 会得到 undefined ⇒ 封面静默丢失。两种形态都要认。
  const imageCover = String(
    typeof firstImage === 'string'
      ? firstImage
      : firstImage?.url || firstImage?.thumbUrl || firstImage?.originalUrl || '',
  ).trim();
  if (imageCover) return resolveDbCardImage(imageCover);
  // 老数据的 @/assets 引用要先解析，否则 <img src="@/assets/..."> 必裂
  const ownCover = String(post.cover_image_url || '').trim();
  if (ownCover) return resolveStoredCoverUrl(ownCover) || ownCover;
  // 转发帖本身无图：借用被引用原帖的封面（老数据 @/assets 引用先解析）
  if (post.post_kind === 'repost') {
    const quotedCover = String(getQuotedPost(post)?.cover_image_url || '').trim();
    if (quotedCover) return resolveStoredCoverUrl(quotedCover) || quotedCover;
  }
  return '';
};

/* 封面加载失败兜底（2026-10-26）
   失效 URL（云端图被删 / CDN 不可达 / 旧路径）进 brokenCovers，取值函数立刻返回空
   ⇒ 卡片当轮退回纯文字排版。Set 存 URL 而不是卡片 id：同一条坏链在多张卡间也能记住。 */
const brokenCovers = reactive(new Set());
const markCoverBroken = (url) => {
  if (url) brokenCovers.add(url);
};
const postCover = (post) => {
  const url = resolveDbCardImage(getProfilePostCover(post));
  return url && !brokenCovers.has(url) ? url : '';
};
const noteCover = (card = {}) => {
  const url = resolveDbCardImage(card.coverImageUrl) || '';
  return url && !brokenCovers.has(url) ? url : '';
};

/** 多图张数（2026-10-26）：兼容 images 是「对象数组」与「字符串数组」两种存量形态。 */
const postImageCount = (post = {}) => {
  const images = Array.isArray(post.images) ? post.images : [];
  if (images.length) return images.length;
  return Number(post.image_count || 0) || 0;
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

const getReplyPostTitle = (reply = {}) => normalizeProfileText(reply.post?.title, '帖子');
const getReplySummary = (reply = {}) => {
  const content = normalizeProfileText(reply.content, '暂无回复内容');
  return content.length > 80 ? `${content.slice(0, 80)}...` : content;
};

const loadReplies = async (reset = true) => {
  if (repliesLoading.value) return;
  const username = String(props.profile.username || '').trim();
  const userId = String(props.profile.id || '').trim();
  if (!username && !userId) return;
  const version = repliesVersion;
  const page = reset ? 1 : repliesPage.value;
  repliesLoading.value = true;
  ownRepliesError.value = '';
  try {
    const [result, count] = await Promise.all([
      getCommentsByUsername(username, userId, { page, pageSize: 20 }),
      getCommentsCountByUsername(username, userId).catch(() => ({ error: true })),
    ]);
    if (version !== repliesVersion) return;
    if (result.error) throw result.error;
    const incoming = result.data || [];
    const byId = new Map((reset ? [] : ownReplies.value).map((item) => [item.id, item]));
    incoming.forEach((item) => byId.set(item.id, item));
    ownReplies.value = [...byId.values()];
    ownRepliesHasMore.value = incoming.length === 20;
    repliesPage.value = page + 1;
    ownRepliesTotal.value = !count.error
      ? (count.count ?? ownReplies.value.length)
      : ownReplies.value.length;
    repliesLoaded.value = true;
  } catch (error) {
    if (version === repliesVersion) {
      ownRepliesError.value = error?.message || '回复加载失败，请重试';
      ownRepliesTotal.value ??= ownReplies.value.length;
    }
  } finally {
    if (version === repliesVersion) repliesLoading.value = false;
  }
};

watch(
  profileId,
  () => {
    repliesVersion += 1;
    ownReplies.value = [];
    ownRepliesTotal.value = null;
    ownRepliesError.value = '';
    ownRepliesHasMore.value = false;
    repliesPage.value = 1;
    repliesLoaded.value = false;
    repliesLoading.value = false;
    selectedNote.value = null;
    if (profileId.value && props.replies === null) void loadReplies();
  },
  { immediate: true },
);
watch(
  [profileId, () => props.impressions],
  async () => {
    const id = profileId.value;
    if (!id) ownImpressionsTotal.value = null;
    if (!id || props.impressionsTotal !== null) return;
    try {
      const result = await getUserImpressionsCount(id);
      if (id === profileId.value && !result.error) ownImpressionsTotal.value = result.count;
    } catch {
      /* 列表仍可阅读，计数保留已加载条数 */
    }
  },
  { immediate: true },
);

watch(activeContentTab, (tab) => {
  // 同步回父层：受控 prop 的值必须跟着实际 tab 走，否则「切走再从此入口进」不触发 watch
  emit('content-tab-change', tab);
  if (
    props.replies === null &&
    tab === 'replies' &&
    !repliesLoading.value &&
    !repliesLoaded.value
  ) {
    void loadReplies();
  }
});

/** 父层请求切 tab（旧深链 ?view=impressions / 其他入口）：单向驱动，不回声。
    必须 immediate —— 面板是异步 chunk，父层常在挂载前就把 requestedContentTab
    写成目标值；缺 immediate 时冷启动深链 ?view=impressions 会落回「作品」且无提示。 */
watch(
  () => props.requestedContentTab,
  (tab) => {
    if (!tab || tab === activeContentTab.value) return;
    activeContentTab.value = tab;
  },
  { immediate: true },
);
</script>

<template>
  <section class="profile-content-panel">
    <div class="profile-content-tabs" role="tablist" aria-label="空间内容">
      <!-- 官方液态玻璃透镜（glass-lens）：挂在 tablist 里，选中项变化时透镜滑过去。
           宿主自绘的选中底（.profile-content-tab-highlight）就是透镜色与圆角 ——
           无 WebGL2 / reduced-motion 时它原地跳，作为兜底选中态。 -->
      <GlassLensSurface :value="activeContentTab" />
      <button
        v-for="tab in contentTabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="profile-content-tab"
        :class="{ active: activeContentTab === tab.id }"
        :aria-selected="activeContentTab === tab.id"
        :aria-busy="tab.loading ? 'true' : 'false'"
        @click="activeContentTab = tab.id"
      >
        <span
          v-if="activeContentTab === tab.id"
          class="profile-content-tab-highlight"
          data-glass-highlight
          aria-hidden="true"
        ></span>
        <span class="profile-content-tab-label">{{ tab.label }}</span>
        <span v-if="tab.loading" class="profile-content-count is-loading" aria-hidden="true"
          ><span class="profile-content-count-skeleton"></span
        ></span>
        <span v-else class="profile-content-count">{{ tab.count ?? 0 }}</span>
      </button>
    </div>

    <div class="tab-content-list">
      <EmptyState
        v-if="activeError && !activeHasData"
        title="加载失败"
        :description="activeError"
        action-text="重试"
        @action="retry"
      />
      <div v-else>
        <div v-if="activeError" class="profile-content-feedback" role="status">
          <span>{{ activeError }}</span>
          <button type="button" class="profile-load-more-btn" @click="retry">重试</button>
        </div>
        <div
          v-if="activeContentTab === 'posts' && isContentLoading && !workItems.length"
          class="profile-forum-skeleton-feed"
          aria-hidden="true"
        >
          <div
            v-for="item in 3"
            :key="`my-post-skeleton-${item}`"
            class="profile-forum-skeleton-card"
          >
            <div class="profile-forum-skeleton-header">
              <div class="profile-forum-skeleton-avatar profile-forum-skeleton-item"></div>
              <div class="profile-forum-skeleton-headlines">
                <div class="profile-forum-skeleton-name profile-forum-skeleton-item"></div>
                <div class="profile-forum-skeleton-time profile-forum-skeleton-item"></div>
              </div>
            </div>
            <div class="profile-forum-skeleton-body">
              <div class="profile-forum-skeleton-title profile-forum-skeleton-item"></div>
              <div class="profile-forum-skeleton-line long profile-forum-skeleton-item"></div>
              <div class="profile-forum-skeleton-line medium profile-forum-skeleton-item"></div>
              <div class="profile-forum-skeleton-line short profile-forum-skeleton-item"></div>
            </div>
            <div class="profile-forum-skeleton-actions">
              <div class="profile-forum-skeleton-action profile-forum-skeleton-item"></div>
              <div class="profile-forum-skeleton-action profile-forum-skeleton-item"></div>
              <div class="profile-forum-skeleton-action profile-forum-skeleton-item"></div>
            </div>
          </div>
        </div>
        <div v-else-if="activeContentTab === 'posts' && workItems.length" class="profile-post-grid">
          <template v-for="item in workItems" :key="item.key">
            <article
              v-if="item.kind === 'post'"
              class="profile-post-card"
              :class="{
                'text-only': !postCover(item.post),
                'has-pin': isShowcased(item.post.id),
                'has-menu': isOwner,
              }"
              role="button"
              tabindex="0"
              @keydown.enter.self="$emit('post-click', item.post.id)"
              @keydown.space.prevent.self="$emit('post-click', item.post.id)"
              @click="$emit('post-click', item.post.id)"
            >
              <!-- 置顶角标（2026-11-05）：只有被置顶的那几条才带，普通作品不带。
               代表作不再是单独一栏，就是列表里的普通卡片，只是排在最前 + 这一枚角标。 -->
              <span v-if="isShowcased(item.post.id)" class="profile-post-pin-badge">置顶</span>
              <ProfilePostMenu
                v-if="isOwner"
                :pinned="isShowcased(item.post.id)"
                :limit-reached="showcaseIds.length >= MAX_SHOWCASE"
                @toggle="toggleShowcase(item.post)"
                @edit="$emit('post-edit', item.post.id)"
                @delete="$emit('post-delete', item.post.id)"
              />
              <div
                v-if="postCover(item.post)"
                class="profile-post-cover"
                :class="{ 'is-multi': postImageCount(item.post) > 1 }"
              >
                <!-- @error 兜底（2026-10-26 修「配图一直裂开」）：封面 URL 失效时
                 （云端图被删/过期/旧 @/assets 引用）把该 URL 记进 brokenCovers，
                 卡片当轮就退回纯文字排版 —— 不再留一个破图图标 + 一大块空白。 -->
                <img
                  :src="postCover(item.post)"
                  :alt="getProfilePostTitle(item.post)"
                  loading="lazy"
                  decoding="async"
                  @error="markCoverBroken(postCover(item.post))"
                />
                <!-- 多图角标：右下角「共 N 张」。叠层感由 .is-multi 的 box-shadow 造（见样式），
                 不额外画 DOM 图层 —— 多层缩略图要真实渲染就得复制 img，列表里不值。 -->
                <span v-if="postImageCount(item.post) > 1" class="profile-post-multi-count">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="7" y="3" width="14" height="14" rx="2" />
                    <path d="M3 7v12a2 2 0 0 0 2 2h12" />
                  </svg>
                  {{ postImageCount(item.post) }}
                </span>
              </div>
              <div class="profile-post-copy">
                <h3>{{ getProfilePostTitle(item.post) }}</h3>
                <!-- 纯文字帖补正文摘录（2026-10-26）：只有标题时这张卡比图片卡矮一半，
                 在四列纵向流里就是一块悬空的白色残片。三行摘录把它撑成正常卡片高度，
                 同时让人不必点进去就知道这条在讲什么。图片卡不加（会重复封面信息）。 -->
                <p v-if="!postCover(item.post)" class="profile-post-excerpt">
                  {{ postExcerpt(item.post) }}
                </p>
                <div class="profile-post-meta">
                  <span>{{ formatProfilePostDate(item.post) }}</span>
                  <span>{{ item.post.like_count || 0 }}赞</span>
                  <span>{{ item.post.comment_count || 0 }}评</span>
                </div>
              </div>
            </article>

            <article
              v-else
              class="profile-post-card profile-note-card"
              :class="[
                `note-cover-theme-${item.card.coverTheme}`,
                { 'text-only': !noteCover(item.card) },
              ]"
              role="button"
              tabindex="0"
              @keydown.enter.self="selectedNote = item.card.entry"
              @keydown.space.prevent.self="selectedNote = item.card.entry"
              @click="selectedNote = item.card.entry"
            >
              <div v-if="noteCover(item.card)" class="profile-post-cover">
                <img
                  :src="noteCover(item.card)"
                  :alt="noteDisplayTitle(item.card)"
                  loading="lazy"
                  decoding="async"
                  @error="markCoverBroken(noteCover(item.card))"
                />
              </div>
              <div v-else class="profile-note-text-cover" aria-hidden="true">
                <span class="profile-note-cover-kicker">Cloud+ 笔记</span>
                <strong>{{ noteDisplayTitle(item.card) }}</strong>
              </div>
              <div class="profile-post-copy">
                <h3>{{ noteDisplayTitle(item.card) }}</h3>
                <div class="profile-post-meta">
                  <span>{{ formatProfilePostDate({ created_at: item.card.dateValue }) }}</span>
                  <span v-if="item.card.imageCount">{{ item.card.imageCount }} 图</span>
                  <span class="profile-note-public-badge">公开</span>
                </div>
                <div v-if="isOwner" class="profile-note-actions">
                  <button
                    type="button"
                    class="profile-note-action-btn"
                    @click.stop="$emit('note-set-private', item.card.entry)"
                  >
                    设为私密
                  </button>
                  <button
                    type="button"
                    class="profile-note-action-btn danger"
                    @click.stop="$emit('note-delete', item.card.entry)"
                  >
                    删除
                  </button>
                </div>
              </div>
            </article>
          </template>
          <div v-if="hasMorePosts" class="profile-load-more-wrap">
            <button
              class="profile-load-more-btn"
              :disabled="isLoadingMore"
              @click.stop="$emit('load-more')"
            >
              {{ isLoadingMore ? '加载中...' : '加载更多帖子' }}
            </button>
          </div>
        </div>
        <EmptyState
          v-else-if="activeContentTab === 'posts'"
          :title="contentError ? '作品加载失败' : '还没有作品'"
          description="发布的帖子和公开的 Cloud+ 笔记都会出现在这里。"
          :action-text="isOwner ? '去发帖' : '去社区看看'"
          @action="isOwner ? $emit('compose') : $emit('switch-tab', 'community')"
          compact
        />

        <div
          v-else-if="activeContentTab === 'replies' && effectiveRepliesLoading && !replies.length"
          class="profile-forum-skeleton-feed"
          aria-hidden="true"
        >
          <div
            v-for="item in 3"
            :key="`reply-skeleton-${item}`"
            class="profile-forum-skeleton-card"
          >
            <div class="profile-forum-skeleton-line long profile-forum-skeleton-item"></div>
            <div class="profile-forum-skeleton-line medium profile-forum-skeleton-item"></div>
          </div>
        </div>
        <div
          v-else-if="activeContentTab === 'replies' && replies.length"
          class="profile-reply-list"
        >
          <button
            v-for="reply in replies"
            :key="reply.id"
            type="button"
            class="profile-reply-item"
            @click="$emit('post-click', reply.post_id)"
          >
            <span class="profile-reply-target">回复了《{{ getReplyPostTitle(reply) }}》</span>
            <strong>{{ getReplySummary(reply) }}</strong>
            <small>{{ formatProfilePostDate(reply) }}</small>
          </button>
          <div v-if="effectiveRepliesHasMore" class="profile-load-more-wrap">
            <button
              type="button"
              class="profile-load-more-btn"
              :disabled="effectiveRepliesLoading"
              @click="loadMoreReplies"
            >
              {{ effectiveRepliesLoading ? '加载中...' : '加载更多回复' }}
            </button>
          </div>
        </div>
        <EmptyState
          v-else-if="activeContentTab === 'replies' && !effectiveRepliesError"
          title="还没有回复"
          description="参与讨论后，回复会集中出现在这里。"
          action-text="去社区看看"
          @action="$emit('switch-tab', 'community')"
          compact
        />

        <!-- 印象（2026-10-26：接替原「草稿」席）。数据仍由父层唯一实例提供，
         本面板只透传 props / 事件。 -->
        <div v-else-if="activeContentTab === 'impressions'" class="profile-content-impressions">
          <slot name="impression-composer" />
          <ProfileImpressionsSection
            :total="impressionsTotal ?? ownImpressionsTotal"
            :is-owner="isOwner"
            :can-delete="canDeleteImpression"
            :impressions="impressions"
            :loading="impressionsLoading"
            :has-more="impressionsHasMore"
            :is-loading-more="isLoadingMoreImpressions"
            @delete-impression="$emit('delete-impression', $event)"
            @load-more-impressions="$emit('load-more-impressions')"
          />
        </div>
      </div>
    </div>
    <BohModal
      :model-value="Boolean(selectedNote)"
      @update:model-value="!$event && (selectedNote = null)"
      :title="selectedNote?.title || cloudEntryDefaultTitle(selectedNote || {})"
      max-width="720px"
      portrait-page
    >
      <div v-if="selectedNote" class="profile-note-reader">
        <template v-for="(block, index) in selectedNote.contentBlocks || []" :key="index">
          <p v-if="block.type === 'text'">{{ block.text }}</p>
          <img
            v-else-if="block.type === 'image'"
            :src="resolveDbDetailImage(block.url)"
            :alt="block.alt || '笔记图片'"
            loading="lazy"
          />
        </template>
      </div>
      <template v-if="isOwner" #footer>
        <button
          type="button"
          class="profile-load-more-btn"
          @click="
            $emit('note-open', selectedNote);
            selectedNote = null;
          "
        >
          管理笔记
        </button>
      </template>
    </BohModal>
  </section>
</template>

<style scoped>
.profile-content-feedback {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 24px;
  color: var(--text-secondary);
}
.profile-note-reader p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.8;
  color: var(--text-primary);
}
.profile-note-reader img {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: 12px;
}
.profile-post-card:focus-visible {
  outline: 2px solid var(--boh-accent);
  outline-offset: 3px;
}

.profile-content-panel {
  overflow: hidden;
  border: 1px solid var(--stroke);
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  animation: userspace-panel-in 280ms cubic-bezier(0.23, 1, 0.32, 1) 120ms both;
}

/* 作品网格（2026-10-26 参考个人主页的双列/多列）
   桌面：auto-fill 196px（980 宽容器约 4 列）；竖屏：固定 2 列，gap 收到 10px。
   封面统一 3:4 竖向 —— 图片是主体，标题只占两行。 */
.profile-post-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
  gap: 16px;
  /* 2026-10-26：横屏也要内边距 —— 之前卡片贴到内容区边缘，
     与上方页签、下方「加载更多」的缩进不一致，看着像溢出。 */
  padding-inline: 20px;
}

@media (max-width: 767px) {
  /* 竖屏单列（2026-10-26 定稿）。四列是**横屏**的要求 —— 竖屏保持单列多次确认过：
     双列/四列在 390 宽下每格只剩 87px 宽，标题必被截成两字加省略号。 */
  .profile-post-grid {
    grid-template-columns: minmax(0, 1fr);
    align-items: stretch;
    gap: 16px;
    /* 24px：单列时图片很容易「通栏糊满整屏」，收进来才有卡片感 */
    padding-inline: 24px;
  }

  .profile-post-copy {
    padding: 8px 2px 0;
  }

  .profile-post-copy h3 {
    font-size: 14px;
  }

  /* 竖屏页签：**不吸顶**（2026-10-26 撤回了当天上午的 sticky）。
     实测问题：sticky 条在滚动时把上下两张卡切成两半，条带两侧还露出卡片边角，
     看起来像布局错位。页签回到普通流，与内容一起滚动。左内边距与网格 24px 对齐。 */
  .profile-home-shell .profile-content-tabs {
    position: static;
    margin: 0 0 10px;
    padding: 8px 24px 10px;
    background: transparent;
  }

  /* 单列封面：横向 16:10 + 限高 220px（390 屏下 3:4 竖图会占掉大半屏）。
     ⚠️ 必须带 .profile-home-shell 前缀：基础 .profile-post-cover 在本文件**靠后**，
     scoped 后同特异性 ⇒ 源序在后的会赢（这条被压掉过一次）。 */
  .profile-home-shell .profile-post-cover {
    min-height: 0;
    max-height: 220px;
    aspect-ratio: 16 / 10;
  }
}

.profile-load-more-wrap {
  /* 2026-10-26：两处都必须跨列 —— 它在 .profile-post-grid（grid）里是**一个单元格**，
     只写 justify-content: center 会让按钮在那个格里居中（等于靠左偏一点），
     看起来就是「加载更多不居中」。 */
  grid-column: 1 / -1;
  column-span: all;
  display: flex;
  justify-content: center;
  width: 100%;
  padding: 18px 0 10px;
}

.profile-load-more-btn {
  padding: 8px 24px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.84);
  color: #475569;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.profile-load-more-btn:hover:not(:disabled) {
  background: #f1f5f9;
  border-color: rgba(15, 23, 42, 0.2);
  color: #1e293b;
}

.profile-load-more-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.profile-post-card {
  display: flex;
  flex-direction: column;
  width: 100%;
  margin: 0;
  overflow: hidden;
  /* 2026-10-26（极简 / 参考个人主页）：卡片壳退场 —— 不再有描边、圆角容器与投影，
     版权归属交给封面自己的圆角。文字直接落在页面底色上。
     这样整页只剩「图 + 两行字」两件事，也和「整页无卡片容器」的口径一致。
     ⚠️ 底色仍保留（--surface-elevated）—— 无图文字的卡片需要有底，否则
        暗色下标题会浮在页面底色上、与相邻卡片糊在一起。 */
  border: 0;
  border-radius: 0;
  background: transparent;
  cursor: pointer;
  transform: none;
  transition: opacity 0.16s ease;
  animation: profile-post-card-in 260ms ease-out both;
}

@keyframes profile-post-card-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* 2026-10-26：作品卡 hover 效果**整体移除**（用户定稿）。
   试过两版都不对：整卡 opacity（卡片无壳后是一个劣质方块闪动）、
   封面 img 缩放（大图在移动端本来就靠手势，hover 没有意义且会抖）。
   作品卡只保留 cursor: pointer。
   ⚠️ 但**光删本文件的 hover 不够**：profile-base.css 里还留着卡片壳时代的
   `.profile-post-card:hover { box-shadow; transform: translateY(-2px) }`，
   而本页的卡片壳已经退场（border:0 / background:transparent / border-radius:0）——
   阴影画在一个没有圆角的透明方框上，就是横屏看到的那块「很丑的矩形」
   （竖屏之所以没有，只是竖屏媒体块里顺带压了 box-shadow）。
   这条必须与全局规则对撞：scoped 后特异性 0,4,0 > 全局 0,2,0。 */
.profile-home-shell .profile-post-card:hover {
  border-color: transparent;
  box-shadow: none;
  transform: none;
}

.profile-post-card.text-only {
  min-height: auto;
  background: var(--surface-elevated);
  border-radius: 14px;
}

.profile-post-card.text-only .profile-post-copy {
  padding: 14px;
}

.profile-post-card.text-only .profile-post-copy h3 {
  font-size: 16px;
}

.profile-post-card.text-only .profile-post-copy p {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.profile-post-cover {
  position: relative;
  /* 3:4 竖向封面（2026-10-26）：图片是卡片主体，标题只占两行。
     圆角搬到这里 —— 卡片壳已去掉，视觉边界由封面自身承担。 */
  aspect-ratio: 3 / 4;
  border-radius: 12px;
  background: #eef2f7;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: 42px;
  font-weight: 900;
  overflow: hidden;
}

/* 多图卡片（2026-10-26）：右下偏移出两层「纸边」，看起来像压着好几张图。
   用 box-shadow 而不是真实图层：列表里复制缩略图不值，视觉暗示够了。
   同时留出 6px 右/下内边距，避免叠层被相邻卡片盖住。 */
.profile-post-cover.is-multi {
  margin-right: 6px;
  margin-bottom: 6px;
  box-shadow:
    3px 3px 0 0 rgba(15, 23, 42, 0.1),
    3px 3px 0 1px var(--surface-elevated, #fff),
    6px 6px 0 0 rgba(15, 23, 42, 0.05),
    6px 6px 0 1px var(--surface-elevated, #fff);
}

/* 多图张数角标（2026-11-05 移到底部）：原来贴 top-right，与作品卡右上角的「⋯」
   菜单按钮完全重合（同一个 right:8px / top:8px）—— 两个都是小药丸，叠在一起就废了。
   现在固定底部：右上角让给操作按钮，计数留在封面右下角（惯例位置）。 */
.profile-post-multi-count {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.42);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

.profile-post-multi-count svg {
  width: 11px;
  height: 11px;
}

.profile-post-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 1;
  transform: none;
  filter: none;
  backface-visibility: hidden;
}

.profile-post-cover.empty {
  background: linear-gradient(135deg, #eef2ff, #f8fafc);
}

.profile-post-copy {
  padding: 8px 2px 0;
}

/* 标题两行截断（2026-10-26）：参考产品的卡片标题最多两行，超出省略 ——
   卡片高度靠封面统一，文字区不再是「摘要 + 元信息」四行。 */
.profile-post-copy h3 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 0;
  color: var(--text-primary);
  font-size: 14px;
  line-height: 1.4;
  font-weight: 500;
}

.profile-post-copy p {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.45;
}

.profile-post-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
  color: var(--text-tertiary, #8a8a8a);
  font-size: 11.5px;
  font-weight: 500;
}

:is(.user-space-page, .profile-page)[data-theme='dark'] .profile-post-cover.empty {
  background: linear-gradient(135deg, rgba(49, 46, 129, 0.45), rgba(24, 24, 27, 0.92));
}

/* 封面比例的分工（2026-10-26 收口）：
   · 竖屏（≤767px，单列）→ 16:10 + 限高 220px，声明在文件上方「竖屏单列」那块；
   · 横屏 → 3:2（下面这条 `orientation: landscape`），四列墙上 200~280px 的格子
     配 3:2 的比例最整齐。
   原先这里还有一条 `@media (max-width:767px) and (orientation:portrait)` 把所有封面
   压成 3:2 —— 那是单列时代的规则，会和上面竖屏那块打架（同特异性、源序在后就赢），已删除。
   ⚠️ 竖屏的任何封面覆盖都要带 `.profile-home-shell` 前缀，否则会被本文件靠后的基础规则压掉。 */

@media (orientation: landscape) {
  .profile-post-cover,
  .profile-post-card:nth-child(3n + 1) .profile-post-cover,
  .profile-post-card:nth-child(4n + 2) .profile-post-cover,
  .profile-post-card:nth-child(5n + 3) .profile-post-cover {
    aspect-ratio: 3 / 2;
    min-height: 0;
  }
}

@media (min-width: 768px) and (orientation: landscape) {
  /* 横屏作品墙：四列，**按行读**（2026-10-26 定稿）。
     ⚠️ 曾试过 CSS columns 的纵向流（每列从上往下堆，短卡后面立刻接下一张）——
        洞确实没了，但日期顺序变成「先向下、再下一列」，用户明确说横着看更舒服 ⇒ 回退。
     现在用 grid，代价是「同一行里最矮的那张下方会留白」，用下面 .text-only 的
     `align-self: stretch` 补：纯文字卡撑满整行高度，白卡正好填住那块洞，
     行内仍是第 1/2/3/4 条，日期顺序从左到右。
     · 4 列；列距 14 / 行距 8（18→12→8 分三步收的）；
     · 错位（4n+2/3/4 = 14/28/8）保留：四列等高会像表格，轻微参差才有瀑布感；
     ⚠️ `align-items: start` 必须写：默认 stretch 会把 margin-top 的错位吃掉。 */
  .profile-home-shell .profile-post-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-items: start;
    gap: 8px 14px;
  }

  .profile-post-card:nth-child(4n + 2) {
    margin-top: 14px;
  }

  .profile-post-card:nth-child(4n + 3) {
    margin-top: 28px;
  }

  .profile-post-card:nth-child(4n + 4) {
    margin-top: 8px;
  }

  /* 纯文字卡：标题 + 三行正文 + 元信息贴底，卡片撑满整行高度。
     ① 撑满（align-self: stretch）—— 不撑的话它比图片卡矮 50~100px，
        同一行下方就是一块空洞，后面的图也顶不上来（grid 的行高由最高的那张决定）；
     ② 元信息 margin-top: auto —— 文字少时把「10-26 / 12赞 / 3评」压到卡底，
        与相邻图片卡的元信息大致同一水平线，看起来是一排而不是一堆。 */
  .profile-home-shell .profile-post-card.text-only {
    align-self: stretch;
    display: flex;
    flex-direction: column;
  }

  .profile-home-shell .profile-post-card.text-only .profile-post-copy {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 12px;
  }

  .profile-home-shell .profile-post-card.text-only .profile-post-copy h3 {
    font-size: 15px;
  }

  .profile-home-shell .profile-post-card.text-only .profile-post-copy p {
    margin: 6px 0 0;
    font-size: 12px;
    line-height: 1.5;
  }

  .profile-home-shell .profile-post-card.text-only .profile-post-meta {
    margin-top: auto;
    padding-top: 8px;
  }

  /* 页签左内边距与作品墙（20px）对齐：之前页签贴内容区左缘、墙缩进 20px，
     滚动时看起来像没对齐。 */
  .profile-home-shell .profile-content-tabs {
    padding-inline: 20px;
  }
}

.profile-content-count.is-loading {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 18px;
  margin-left: 5px;
  padding: 0;
  border-radius: 999px;
  background: transparent;
}

.profile-content-count-skeleton {
  display: inline-block;
  width: 22px;
  height: 10px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.28);
  position: relative;
  overflow: hidden;
}

.profile-content-count-skeleton::after {
  content: '';
  position: absolute;
  inset: 0;
  transform: translateX(-100%);
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0),
    rgba(255, 255, 255, 0.65),
    rgba(255, 255, 255, 0)
  );
  animation: userspace-stat-shimmer 1.15s linear infinite;
}

:is(.user-space-page, .profile-page)[data-theme='dark'] .profile-content-count-skeleton {
  background: rgba(71, 85, 105, 0.5);
}

:is(.user-space-page, .profile-page)[data-theme='dark'] .profile-content-count-skeleton::after {
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0),
    rgba(255, 255, 255, 0.18),
    rgba(255, 255, 255, 0)
  );
}

@media (prefers-reduced-motion: reduce) {
  .profile-content-panel {
    animation-duration: 1ms;
    animation-delay: 0ms;
  }

  .profile-content-count-skeleton::after {
    animation: none;
  }
}

/* 作品卡的置顶角标与「⋯」菜单位置由共享层（profile-base.css / ProfilePostMenu.vue）
   负责，两页同一套；这里只保留「我的」页独有的排版修正。 */

/* 纯文字作品卡：没有封面挡着，「置顶」角标和「⋯」会直接压在标题上（长标题更明显）。
   ⚠️ 为什么写在这里而不是 profile-base.css：组件 scoped 样式在全局样式之后注入，
   同特异性会把全局那条压掉（2026-11-05 实测全局 padding-top:34px 被本文件的 12/14px 覆盖）。 */
.profile-post-card.text-only.has-pin .profile-post-copy {
  padding-top: 34px;
}

.profile-post-card.text-only.has-menu .profile-post-copy h3 {
  padding-right: 26px;
}
</style>
