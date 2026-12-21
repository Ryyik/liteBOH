<template>
  <div key="profile-home" class="profile-home-shell">
    <section class="profile-hero-panel" :data-tier="tierCode || 'free'">
      <button
        type="button"
        class="profile-cover-band"
        :class="{
          'has-background-image': Boolean(profileBackgroundUrl),
          'is-uploading': isUploadingProfileBackground,
        }"
        :style="profileCoverStyle"
        :disabled="isUploadingProfileBackground"
        :aria-label="isUploadingProfileBackground ? '正在上传个人卡片背景' : '更换个人卡片背景'"
        title="更换背景"
        @click="$emit('background-click')"
      >
        <span class="profile-cover-glass" aria-hidden="true"></span>
        <span class="profile-cover-action" aria-hidden="true">
          {{ isUploadingProfileBackground ? '上传中' : '更换背景' }}
        </span>
      </button>
      <button
        type="button"
        class="profile-settings-btn"
        @click="$emit('settings')"
        aria-label="设置"
        title="设置"
      >
        设置
      </button>

      <div class="profile-identity-stack">
        <div class="profile-hero-body">
          <span class="boh-avatar-wrap">
            <div
              class="apple-avatar-wrapper profile-hero-avatar clickable"
              @click="$emit('avatar-click')"
            >
              <div v-if="avatarUrl" class="apple-avatar has-avatar">
                <img :src="avatarUrl" alt="头像" class="avatar-img" loading="lazy" />
              </div>
              <div v-else class="apple-avatar">{{ displayInitial }}</div>
              <div class="avatar-edit-overlay">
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
            </div>
            <span
              v-if="heroFrame?.url"
              class="boh-avatar-frame"
              :style="{
                '--boh-avatar-frame-url': `url(${heroFrame.url})`,
                '--boh-avatar-frame-scale': String(heroFrame.scale || 1.24),
              }"
              aria-hidden="true"
            ></span>
          </span>

          <div class="profile-hero-copy">
            <div class="name-row profile-hero-name-row">
              <h1 class="profile-name" :class="nicknameClass">{{ displayName }}</h1>
              <span v-if="isAdmin" class="admin-badge">ADMIN</span>
              <span
                v-if="tierCode && tierCode !== 'free'"
                class="tier-badge"
                :class="`tier-${tierCode}`"
                >{{ tierDisplayName }}</span
              >
            </div>
            <!-- 2026-10-26：`@昵称` 行删除 —— 它和上一行的昵称完全重复（BOH 没有独立 handle），
                 既占一行高度又是技术味最重的一行。 -->
            <div class="profile-bio-wrap">
              <p
                ref="bioRef"
                class="profile-bio"
                :class="{ clamped: !bioExpanded, expanded: bioExpanded }"
              >
                {{ profileBio }}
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
            <div
              class="profile-stats profile-hero-stats profile-stats-compact"
              :class="{ 'is-loading': isStatsLoading }"
            >
              <template v-if="isStatsLoading">
                <span class="stat-skeleton stat-skeleton-line"></span>
              </template>
              <template v-else>
                <!-- 2026-10-26（参考小红书的纯数据流）：三个统计是一行**无分隔**的纯文本 ——
                   不再有圆点、边框、胶囊底。数字加粗、标签灰、紧邻排列。
                   顺序按参考产品的习惯：关注 → 粉丝 → 发帖。 -->
                <button type="button" class="stat-text" @click="openFollowList('followers')">
                  <strong class="stat-text-num">{{ stats.followers || 0 }}</strong>
                  <span class="stat-text-label">粉丝</span>
                </button>
                <button type="button" class="stat-text" @click="openFollowList('following')">
                  <strong class="stat-text-num">{{ stats.following || 0 }}</strong>
                  <span class="stat-text-label">关注</span>
                </button>
                <button
                  type="button"
                  class="stat-text"
                  @click="$emit('content-tab-change', 'posts')"
                >
                  <strong class="stat-text-num">{{ stats.posts || 0 }}</strong>
                  <span class="stat-text-label">发帖</span>
                </button>
              </template>
            </div>
            <!-- 主操作行（2026-10-27 定稿）：编辑资料 + 活跃轨迹，并排两枚胶囊。
                 · 编辑资料是**实心主按钮** —— 原来是无底浅灰胶囊，用户反馈「不明显不清晰」；
                 · 活跃轨迹原来在资料卡下面独占一条 48px 通栏，现在收成这里的一枚次按钮胶囊，
                   同时省掉资料卡与积分卡之间的那一整行。
                 · flex-wrap 必须留：390 屏文案列只有 256px，两枚胶囊并排 ≈ 221px；
                   320 屏（186px）会折行，折行比被压扁/竖排字可读。
                 2026-10-27 第二次抽：胶囊 + 弹窗收进 ActivityHeatmapLauncher ——
                 他人空间要把同一套入口同步过去，两处各写一份弹窗等于留两份会漂的副本。 -->
            <div class="profile-hero-actions">
              <button type="button" class="profile-edit-btn" @click="$emit('edit-profile')">
                编辑资料
              </button>
              <ActivityHeatmapLauncher
                :payload="heatmap"
                :loading="isHeatmapLoading"
                :is-owner="true"
                @compose="$emit('compose')"
              />
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 2026-10-26 结构合并：印象摘要行整块移除。
         印象已成为下方内容面板的一个 tab（作品 / 回复 / 印象），
         保留摘要行就是同一目的地的第二个入口 —— 与「一个目的地一个入口」冲突。
         社交证明的内容价值由 tab 上的计数承担，点开即完整网格。 -->

    <!-- 方块积分卡（2026-10-26 做小）：
         原来是一张 200px+ 的大卡面 + 标题行 + 一行操作说明。做小三件事：
         ① 传 compact（PointsCard 内置变体：2.08 aspect、26px 数字）；
         ② 删卡面下方的操作说明（点卡即设置，说明是常驻噪音）；
         ③ 删标题行里的 tier 角标 —— Hero 的 tier-badge 已显示同一个档位。
         卡面本身保留：它是玩家向的「门面资产」，只是不再吃半屏。
         2026-10-27（用户定稿，第二次收）：**外壳与标题行整条去掉** ——
         原来是一张白色圆角壳（边框 + 20px 圆角 + 16px 内边距）套着卡面，
         再配「方块积分卡 / 设置卡面 ›」一行标题，等于三层框套一个卡。
         现在只留卡面本身：白壳撤掉（透明、无边框、无圆角、无内边距），
         标题行也撤掉（卡面自己就写着「方块积分」）；
         「设置卡面」那个按钮一并删除 —— 整张卡面就是入口，点哪都能进设置
         （见下方 PointsCard 的 interactive + @click，title 与 aria-label 都写明了）。 -->
    <section class="profile-points-card-section is-own" aria-label="方块积分卡">
      <div class="profile-points-card-wrap">
        <PointsCard
          :points="pointsCardPoints"
          :username="displayName"
          :tier-label="tierDisplayName || 'BOH'"
          :skin="pointsCardSkin"
          :image-url="pointsCardImageUrl"
          compact
          interactive
          title="点击设置卡面"
          @click="handlePointsCardClick"
        />
      </div>
    </section>

    <!-- 2026-10-26（用户定稿）：资产入口收进**设置页**，主页不再保留这一块。
         至此主页只剩四块：身份卡 / 活跃轨迹 / 积分卡 / 内容面板。
         理由：它是月频以下的工具型入口，放在个人主页等于用主页空间做导航；
         资产页本身仍是独立 tab（从设置的「资产」行进入，内层七个 tab 一个不少）。 -->

    <!-- 2026-10-26 结构合并：原「服务」段（Cloud+ 等入口）整段移除。
         Cloud+ 的底栏已有「图库」席（bottom-nav.ts 的 /user-space/note）；
         为一个单行的列表单开一段标题是纯层级浪费。 -->

    <PostsPanel
      :content-error="contentError"
      :impressions-error="impressionsError"
      @retry="$emit('retry', $event)"
      :profile="profile"
      :stats="stats"
      :is-stats-loading="isStatsLoading"
      :posts="posts"
      :public-notes="publicNotes"
      :is-content-loading="isContentLoading"
      :has-more-posts="hasMorePosts"
      :is-loading-more="isLoadingMore"
      :requested-content-tab="requestedContentTab"
      :impressions="impressions"
      :impressions-loading="impressionsLoading"
      :impressions-has-more="impressionsHasMore"
      :is-loading-more-impressions="isLoadingMoreImpressions"
      @content-tab-change="$emit('content-tab-change', $event)"
      @post-click="$emit('post-click', $event)"
      @post-edit="$emit('post-edit', $event)"
      @post-delete="$emit('post-delete', $event)"
      @load-more="$emit('load-more')"
      @note-open="$emit('note-open', $event)"
      @note-set-private="$emit('note-set-private', $event)"
      @note-delete="$emit('note-delete', $event)"
      @delete-impression="$emit('delete-impression', $event)"
      @load-more-impressions="$emit('load-more-impressions')"
      @compose="$emit('compose')"
      @switch-tab="$emit('switch-tab', $event)"
    />

    <FollowListModal
      :show="followModal.show"
      :title="followModal.type === 'followers' ? '粉丝' : '关注'"
      :users="followModal.users"
      :loading="followModal.loading"
      :loading-more="followModal.loadingMore"
      :has-more="followModal.hasMore"
      :empty-text="followModal.type === 'followers' ? '暂无粉丝' : '暂未关注任何人'"
      :show-unfollow="followModal.type === 'following'"
      @close="closeFollowList"
      @load-more="loadFollowListMore"
      @unfollow="handleUnfollow"
    />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import FollowListModal from '@/components/FollowListModal.vue';
import PointsCard from './PointsCard.vue';
import ActivityHeatmapLauncher from './ActivityHeatmapLauncher.vue';
import { getFollowers, getFollowing, unfollowUser } from '@/utils/api/profile-api.js';
import PostsPanel from './PostsPanel.vue';
import { useUserTier } from '@/composables/useUserTier.js';
import { useAvatarFrame } from '@/composables/useAvatarFrame.js';
import { PLAN_DISPLAY_NAMES } from '@/utils/subscription-benefits.js';

const followModal = reactive({
  show: false,
  type: 'followers',
  users: [],
  loading: false,
  loadingMore: false,
  hasMore: false,
  currentPage: 1,
});
const FOLLOW_PAGE_SIZE = 20;

const openFollowList = async (type) => {
  followModal.type = type;
  followModal.show = true;
  followModal.users = [];
  followModal.currentPage = 1;
  followModal.hasMore = false;
  followModal.loading = true;
  await loadFollowListPage(type, 1);
  followModal.loading = false;
};

const loadFollowListPage = async (type, page) => {
  const userId = props.profile.id;
  if (!userId) return;
  const fetchFn = type === 'followers' ? getFollowers : getFollowing;
  const res = await fetchFn(userId, { page, pageSize: FOLLOW_PAGE_SIZE });
  if (!res.error && Array.isArray(res.data)) {
    if (page === 1) {
      followModal.users = res.data;
    } else {
      const existingIds = new Set(followModal.users.map((u) => u.id));
      const newItems = res.data.filter((u) => !existingIds.has(u.id));
      followModal.users = [...followModal.users, ...newItems];
    }
    followModal.hasMore = res.data.length >= FOLLOW_PAGE_SIZE;
  }
};

const loadFollowListMore = async () => {
  if (followModal.loadingMore || !followModal.hasMore) return;
  followModal.loadingMore = true;
  const nextPage = followModal.currentPage + 1;
  await loadFollowListPage(followModal.type, nextPage);
  followModal.currentPage = nextPage;
  followModal.loadingMore = false;
};

const closeFollowList = () => {
  followModal.show = false;
};

const handleUnfollow = async (user) => {
  if (user._unfollowing) return;
  user._unfollowing = true;
  const res = await unfollowUser(props.profile.id, user.id);
  if (!res.error) {
    followModal.users = followModal.users.filter((u) => u.id !== user.id);
  }
  user._unfollowing = false;
};

const props = defineProps({
  contentError: { type: String, default: '' },
  impressionsError: { type: String, default: '' },
  profile: {
    type: Object,
    default: () => ({}),
  },
  avatarUrl: {
    type: String,
    default: '',
  },
  profileBackgroundUrl: {
    type: String,
    default: '',
  },
  profileCoverStyle: {
    type: Object,
    default: () => ({}),
  },
  isUploadingProfileBackground: {
    type: Boolean,
    default: false,
  },
  stats: {
    type: Object,
    default: () => ({ posts: 0, points: 0, rank: 0 }),
  },
  isStatsLoading: {
    type: Boolean,
    default: false,
  },
  /** 活跃热力图：get_user_activity_heatmap RPC 的原始返回值，未就绪传 null */
  heatmap: {
    type: Object,
    default: null,
  },
  /** 热力图首次加载中（骨架态） */
  isHeatmapLoading: {
    type: Boolean,
    default: false,
  },
  /** 印象列表（2026-10-26：父层持有的唯一实例，印象 tab 直接消费） */
  impressions: {
    type: Array,
    default: () => [],
  },
  impressionsLoading: {
    type: Boolean,
    default: false,
  },
  /** 印象 tab：还有更多可增量加载（父层 useProfileImpressions 的状态） */
  impressionsHasMore: {
    type: Boolean,
    default: false,
  },
  /** 印象 tab：增量加载中 */
  isLoadingMoreImpressions: {
    type: Boolean,
    default: false,
  },
  /**
   * 受控的内容面板 tab（'posts' | 'replies' | 'impressions'）。
   * 2026-10-26：印象从「分段」降为「tab」后，跨组件驱动它的唯一通道就是这个 prop
   * （旧深链 ?view=impressions 走这儿）。配合 content-tab-change 事件做双向同步，
   * 否则用户手动切走之后，父层再设同一个值不会触发 watch（值未变）。
   */
  requestedContentTab: {
    type: String,
    default: 'posts',
  },
  isContentLoading: {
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
  hasMorePosts: {
    type: Boolean,
    default: false,
  },
  isLoadingMore: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits([
  'retry',
  'edit-profile',
  'settings',
  'avatar-click',
  'background-click',
  /** 打开发帖编辑器（2026-10-26：原先三处空态 emit('switch-tab','posts')，
   *  而父子关系是「已在 posts 页内」，switchTab 首句就 return ⇒ 点了没反应。
   *  改为直接请求父层打开发帖会话。 */
  'compose',
  /** 打开资产面板的某个子页（'points' / 'subscription' / 'fulfillment' / 'lottery' / 'sponsor'）。
   *  2026-10-26：原先是 emit('assets') 无参数直落积分面板，现由「资产入口卡」按入口分流。 */
  'open-assets',
  'post-click',
  /** 作品卡「⋯」菜单里的编辑 / 删除（2026-11-05）。
   *  本组件只负责把动作抛出去：编辑要带 `?edit=1` 跳详情，删除要过确认弹窗 +
   *  调 deletePost + 刷新列表，这些都属于页面级职责（宿主 UserSpaceMain 已有
   *  dialog / showAlert / 列表状态），组件里再做一遍只会出现第二套口径。 */
  'post-edit',
  'post-delete',
  'switch-tab',
  'load-more',
  'note-open',
  'note-set-private',
  'note-delete',
  /** 印象 tab 的删除 / 增量加载，由父层唯一实例执行（同 props 的 impressions） */
  'delete-impression',
  'load-more-impressions',
  /** 内容面板 tab 变化 → 父层同步 profileContentTab（受控 prop 的双向通道） */
  'content-tab-change',
]);

const displayName = computed(() => props.profile.username || '未登录');

/* 活跃轨迹的按钮 + 弹窗逻辑（2026-10-27）已收进 ActivityHeatmapLauncher：
   —— 他人空间要把同一套入口同步过去，弹窗的焦点管理 / 滚动锁 / 暗色桥接
   两处各写一份，就是给未来留两份会漂的副本。这里只负责把 payload 传下去。 */

const profileId = computed(() => props.profile.id || '');
const { fetchUserTier, getNicknameClass, getUserTierCode } = useUserTier();
const nicknameClass = ref('');
const tierCode = ref('');
const tierDisplayName = computed(() => PLAN_DISPLAY_NAMES[tierCode.value] || '');
// 主页大头像佩戴框：自己=本地佩戴状态（即换即见），tier 跟昵称徽章同源
const { effectiveFrame: heroFrame } = useAvatarFrame(tierCode);
watch(
  profileId,
  async (id) => {
    if (id) {
      await fetchUserTier(id);
      nicknameClass.value = getNicknameClass(id);
      tierCode.value = getUserTierCode(id);
    }
  },
  { immediate: true },
);
const displayInitial = computed(() => (props.profile.username || 'U').charAt(0).toUpperCase());
const isAdmin = computed(() => props.profile.role === 'admin');

const pointsCardPoints = computed(() => Number(props.profile.points ?? props.stats?.points ?? 0));
const pointsCardSkin = computed(() => {
  const raw = props.profile.pointsCardSkin ?? props.profile.points_card_skin ?? 'blank';
  return ['blank', 'cats', 'custom'].includes(String(raw)) ? String(raw) : 'blank';
});
const pointsCardImageUrl = computed(() =>
  String(props.profile.pointsCardImageUrl ?? props.profile.points_card_image_url ?? '').trim(),
);
const handlePointsCardClick = () => {
  // 2026-10-26 修：原先是 emit('assets', 'cards') —— 父层只监听 @open-assets，
  // 这个事件名从未有人接，「设置卡面」在主页是死按钮（点了什么都不发生）。
  // 'cards' 由 AssetsHubPanel.normalizeInitialTab 兼容映射到「装扮」tab（:998-1000）。
  emit('open-assets', 'cards');
};

const profileBio = computed(() => {
  const bio = String(props.profile.bio || '').trim();
  return bio ? bio : '这个人很认真地搭着自己的方块。';
});

const bioRef = ref(null);
const bioExpanded = ref(false);
const bioHasOverflow = ref(false);

const toggleBio = () => {
  bioExpanded.value = !bioExpanded.value;
};

const measureBio = async () => {
  await nextTick();
  const el = bioRef.value;
  if (!el) return;
  el.classList.add('clamped');
  el.classList.remove('expanded');
  bioHasOverflow.value = el.scrollHeight > el.clientHeight;
  el.classList.toggle('clamped', !bioExpanded.value);
  el.classList.toggle('expanded', bioExpanded.value);
};
watch(
  profileBio,
  () => {
    bioExpanded.value = false;
    void measureBio();
  },
  { flush: 'post' },
);
let bioObserver;
onMounted(() => {
  void measureBio();
  bioObserver = new ResizeObserver(() => void measureBio());
  if (bioRef.value) bioObserver.observe(bioRef.value);
});
onBeforeUnmount(() => bioObserver?.disconnect());
</script>

<style scoped>
.profile-home-shell {
  /* 2026-10-26 横屏全宽：不再压在 980px ——
     参考产品的个人主页是「内容区吃满可用宽度」，980 在 1440 上会留出两条大空白。 */
  width: 100%;
  max-width: none;
  margin: 0 auto;
  padding: 0 0 calc(var(--userspace-bottom-nav-offset, 80px) + 28px);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 横屏（≥768）单独顶部栏位（2026-10-26 用户要求）：
   内容从导航岛下方开始，不与岛重叠 —— 与竖屏「封面贴顶、岛浮在上面」相反。
   两种取向并存是有意的：竖屏靠沉浸感，横屏靠可读性与左右分栏。 */
@media (min-width: 768px) {
  .profile-home-shell {
    padding-top: calc(var(--userspace-nav-h, 78px) + 12px);
  }
}

/* 2026-10-26：原「服务」段（Cloud+ / 摄影集两行）已删除 —— Cloud+ 由底栏「图库」进入。
   Cloud+ 由底栏「图库」席与设置页承担。对应的 .profile-service* 样式整块移除。 */

.profile-section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 8px;
}

.profile-section-heading span {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 900;
}

.profile-section-heading small {
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 700;
}

.profile-action-chevron {
  color: var(--text-secondary);
  font-size: 24px;
  line-height: 1;
  font-weight: 300;
  flex: 0 0 auto;
  transition:
    transform 160ms var(--ease-out),
    color 160ms ease;
}

.user-space-page[data-theme='dark'] .profile-settings-btn {
  background: rgba(24, 24, 27, 0.82);
  color: #f8fafc;
}

@media (orientation: landscape) {
  .profile-points-card-section {
    width: min(100%, 430px);
    align-self: center;
    box-sizing: border-box;
  }
}

/* 宽屏：活跃轨迹与积分卡并排，内容区继续占满整行 */
@media (min-width: 768px) and (orientation: landscape) {
  .profile-home-shell {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    /* 2026-10-26：从 start 改 stretch —— 用 start 时两列各按自身内容高度，
       活跃轨迹（内容少）比积分卡矮一截，底边参差不齐。stretch 让两卡等高，
       热力图内部靠 heatmap-foot 的 margin-top:auto 把图例压到底部（见组件样式）。 */
    align-items: stretch;
    gap: 18px;
  }

  /* 2026-10-27：活跃轨迹（48px 通栏）与积分卡并排的那一版已经作废 ——
     活跃轨迹收进资料卡成为胶囊，这里只剩 hero 与内容面板需要通栏。
     积分卡外壳撤掉后只剩一张卡面，独占半列会留下另一半空洞 ⇒ 同样通栏，
     卡面本身靠左（见 `.profile-points-card-wrap`）。 */
  .profile-home-shell > .profile-hero-panel,
  .profile-home-shell > .profile-content-panel {
    grid-column: 1 / -1;
  }

  .profile-home-shell > .profile-points-card-section {
    grid-column: 1 / -1;
    width: 100%;
    max-width: none;
    align-self: start;
    box-sizing: border-box;
  }

  /* 宽屏卡面放大（2026-10-27）：368px 放在 1130px 的通栏行里实测「一张小卡浮在中间」，
     两侧各空 380px。卡面本身是玩家向的门面资产，宽屏下值得有存在感 ——
     上限提到 520（比例不变，仍居中）。 */
  .profile-home-shell .profile-points-card-wrap .points-card.is-compact {
    max-width: 520px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .profile-hero-panel {
    animation-duration: 1ms;
    animation-delay: 0ms;
  }

  .profile-bio.expanded,
  .profile-bio.clamped {
    animation: none;
  }
}

/* 竖屏内容面板贴边（2026-11-05：身份卡规则提到 profile-base.css 之后补的一条）。
   ⚠️ 为什么它必须留在组件里：全局那条 `.profile-home-shell > .profile-content-panel`
   与本文件的基础 `.profile-content-panel` 特异性相同（0,2,0），而组件 scoped 样式
   在全局样式之后注入 ⇒ 不加这条，页签卡在竖屏会重新长出 20px 圆角和投影。 */
@media (max-width: 767px) {
  .profile-home-shell > .profile-content-panel {
    border-radius: 0;
    border-left-width: 0;
    border-right-width: 0;
    box-shadow: none;
  }
}
</style>
