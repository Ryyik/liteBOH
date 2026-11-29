<template>
  <div class="activities-list-page">
    <!-- 页头（2026-10-20 内容页合并后：默认不再渲染 —— 页头由宿主 Newsroom 统一提供。
         保留 showHeader 开关是为了「将来若还有独立活动页」时能一处复用，而不是再抄一份页头。） -->
    <header v-if="showHeader" class="activities-header">
      <div class="activities-header-copy">
        <p class="page-kicker">方块之家 · BOH EVENTS</p>
        <h1 class="page-title-text">活动列表</h1>
        <p class="page-subtitle-text">报名中的活动在最上方，往期活动按月份回看</p>
      </div>
      <button
        v-if="isAdmin"
        type="button"
        class="activity-admin-publish-btn"
        @click="showPublishModal = true"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
        <span>投稿活动</span>
      </button>
    </header>

    <!-- 报名反馈的内联条（2026-10-20）：活动段常驻搜索岛，导航岛无法再插一次性通知
         （persistent 卡会让新通知永久排队）⇒ 反馈走页面内，3.2s 自动消失。 -->
    <Transition name="activity-feedback">
      <p
        v-if="signupFeedback"
        :key="signupFeedback.id"
        class="activities-feedback"
        :data-tone="signupFeedback.tone"
        role="status"
        aria-live="polite"
      >
        {{ signupFeedback.text }}
      </p>
    </Transition>

    <!-- ① 顶部活动报名卡（数据源 activity_campaigns，与下方历史区互不相干） -->
    <!-- 失败时：一条都没有才整页错误卡；已有报名卡则退化为提示条，不能把已渲染的卡吞掉 -->
    <EmptyState
      v-if="showCampaigns && campaignError && !campaigns.length"
      class="activities-request-error"
      variant="search"
      title="活动加载失败"
      :description="campaignError"
      action-text="重试"
      @action="loadOngoingCampaigns"
    />
    <div v-else-if="showCampaigns && campaignError" class="activities-request-banner" role="status">
      <span class="activities-request-banner__text">{{ campaignError }}</span>
      <button type="button" class="activities-request-banner__retry" @click="loadOngoingCampaigns">
        重试
      </button>
    </div>
    <ActivitySignupSection
      v-if="showCampaigns && (!campaignError || campaigns.length)"
      :campaigns="campaigns"
      :loading="campaignLoading"
      :is-logged-in="authStore.isLoggedIn"
      @signup="signupCampaign"
    />

    <!-- ② 按月份分组的历史活动，每月一条横向滚动轨道 -->
    <div v-if="showPast" class="activities-timeline">
      <!-- 刷新失败但轨道已渲染：加提示条，不撤掉月份轨道（brief Interfaces：保留上次成功数据） -->
      <div v-if="activitiesError && hasPastContent" class="activities-request-banner" role="status">
        <span class="activities-request-banner__text">{{ activitiesError }}</span>
        <button type="button" class="activities-request-banner__retry" @click="loadActivities">
          重试
        </button>
      </div>

      <!-- 骨架只在「还没有任何轨道」时占位：首次加载 / 重试加载都不把已渲染的轨道换成骨架 -->
      <div
        v-if="activitiesLoading && !hasPastContent"
        class="activities-skeleton"
        aria-hidden="true"
      >
        <div v-for="n in 3" :key="`sk-${n}`" class="activities-skeleton__group">
          <div class="activities-skeleton__head"></div>
          <div class="activities-skeleton__card"></div>
        </div>
      </div>

      <EmptyState
        v-else-if="activitiesError && !hasPastContent"
        variant="search"
        title="往期活动加载失败"
        :description="activitiesError"
        action-text="重试"
        @action="loadActivities"
      />

      <template v-else-if="hasPastContent">
        <ActivityMonthRail
          v-for="group in visibleGroups"
          :key="group.monthKey"
          :month-label="group.monthLabel"
          :month-key="group.monthKey"
          :items="group.items"
          @open="openDetail"
        />
        <!-- 日期无法解析的记录不丢弃，单独成组垫底 -->
        <ActivityMonthRail
          v-if="visibleUndated.length"
          month-label="未排期"
          month-key="undated"
          :items="visibleUndated"
          @open="openDetail"
        />
      </template>

      <EmptyState
        v-else
        variant="inbox"
        :title="searchQuery ? '往期活动无匹配' : '还没有活动记录'"
        :description="searchQuery ? '换个关键词试试。' : '往期活动会按月份归档在这里。'"
      />
    </div>

    <!-- 管理员投稿活动（可选「新建报名活动」或「新建活动」）
         2026-10-20 合并后按钮可能在宿主页头（Newsroom），但弹窗与发布链路只有这一处：
         宿主通过 ref 调 openPublish()，别在宿主里再写第二份。 -->
    <AdminContentPublishModal
      :visible="showPublishModal"
      type="activity"
      @close="showPublishModal = false"
      @published="onPublished"
    />
  </div>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { resolveDbDetailImage } from '@/utils/db-image-url.js';
import { formatActivityDate } from '@/utils/activity-date.js';
import {
  groupedActivities,
  undatedActivities,
  initActivities,
  loading as activitiesLoading,
  error as activitiesError,
} from '@/composables/useActivities';
import { useCampaigns } from '@/composables/useCampaigns.js';
import { useAuthStore } from '@/stores/auth';
import AdminContentPublishModal from '@/components/AdminContentPublishModal.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import ContentDetailIsland from '@/components/UnifiedNavbar/ContentDetailIsland.vue';
import { showIsland } from '@/composables/useIsland.js';
import ActivitySignupSection from './components/ActivitySignupSection.vue';
import ActivityMonthRail from './components/ActivityMonthRail.vue';

const props = defineProps({
  /** 是否渲染自身页头。2026-10-20 起宿主 Newsroom 统一提供页头 ⇒ 默认 false */
  showHeader: { type: Boolean, default: false },
  /** 筛选值域：all | campaign（只看报名中）| past（只看往期） */
  filter: { type: String, default: 'all' },
  /** 搜索词（筛选往期标题/描述；报名卡不参与搜索） */
  searchQuery: { type: String, default: '' },
});

const authStore = useAuthStore();
const { isAdmin } = storeToRefs(authStore);
const showPublishModal = ref(false);
const remountWallIsland = inject('remountWallIsland', null);

/** 供宿主页头的「投稿活动」按钮调用（发布链路只有本组件这一份） */
const openPublish = () => {
  showPublishModal.value = true;
};
defineExpose({ openPublish });

// ===== 报名区（activity_campaigns）=====
const {
  campaigns,
  loading: campaignLoading,
  error: campaignError,
  loadOngoingCampaigns,
  signupCampaign,
  signupFeedback,
} = useCampaigns();

// ===== 历史活动（activities，按月分组）=====
const groups = computed(() => groupedActivities.value);
const undated = computed(() => undatedActivities.value);

// ===== 两段的可见性由 filter 决定（filter 真源在宿主，经 query 派生）=====
const showCampaigns = computed(() => props.filter !== 'past');
const showPast = computed(() => props.filter !== 'campaign');

// 搜索与筛选叠加：搜索只作用于往期（报名卡是「有就显示」的一整块，无法逐条过滤）
const matchesQuery = (activity) => {
  const q = String(props.searchQuery || '')
    .trim()
    .toLowerCase();
  if (!q) return true;
  return [activity?.title, activity?.description, activity?.location]
    .filter(Boolean)
    .some((field) => String(field).toLowerCase().includes(q));
};

const visibleGroups = computed(() =>
  groups.value
    .map((group) => ({ ...group, items: group.items.filter(matchesQuery) }))
    .filter((group) => group.items.length),
);
const visibleUndated = computed(() => undated.value.filter(matchesQuery));

/* 「有没有已经渲染出来的月份轨道」——决定失败/加载是提示条还是整页占位。
   2026-11-29 Task 18 返修：旧实现里 `activitiesLoading` / `activitiesError` 各自
   直接顶替轨道区，一次刷新失败就把上次成功渲染的轨道（含用户正在看的位置）全撤掉。 */
const hasPastContent = computed(
  () => visibleGroups.value.length > 0 || visibleUndated.value.length > 0,
);

// 详情灵动岛：详情以导航栏延伸卡呈现（替代页面内模态框）
let detailIsland = null;

const openDetail = (activity) => {
  if (!activity) return;
  detailIsland?.close();
  detailIsland = showIsland.custom(ContentDetailIsland, {
    type: 'activity',
    title: String(activity.title || ''),
    // 详情卡走 formatActivityDate：缺「日」的记录显示「2025年10月」而不是原始 '2025/10'
    meta: formatActivityDate(activity.date),
    // 详情卡图与卡片图同源解析（Cloudinary 绝对地址需改写到自建 CDN，见 utils/db-image-url.js）
    image: resolveDbDetailImage(activity.image),
    paragraphs: String(activity.description || '')
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean),
    onClose: () => {
      // × / Esc 都走这里：必须真正清掉岛槽位，仅置空句柄岛不会消失
      detailIsland?.close();
      detailIsland = null;
      // 详情卡占用了活动墙常驻岛的槽位，关闭后让宿主重挂载
      remountWallIsland?.();
    },
  });
};

const loadActivities = async () => {
  await initActivities();
};

// 投稿弹窗的两种活动写的是两张不同的表：报名活动 → activity_campaigns，
// 往期活动 → activities。只刷新被写的那条链，不做无谓的全量重查。
const onPublished = (payload) => {
  if (payload?.kind === 'campaign') loadOngoingCampaigns();
  else loadActivities();
};

// 导航高度避让（2026-10-20 合并时收敛）：
// 本组件原先自己测一遍 --nav-h，而宿主 Newsroom 也测一遍 —— 同一件事测两遍。
// 现在由宿主（Newsroom 的 syncNavHeight）统一写 --nav-h，子面板一律读它；
// 仅当本组件脱离 Newsroom 独立挂载（showHeader=true，即未来若还有独立活动页）时才自测。
let navResizeObserver = null;
const syncNavHeight = () => {
  if (!props.showHeader) return;
  const nav = document.getElementById('unified-nav-container');
  const page = document.querySelector('.activities-list-page');
  if (!nav || !page) return;
  const h = nav.getBoundingClientRect().height;
  if (h > 0) page.style.setProperty('--nav-h', `${Math.ceil(h)}px`);
};

onMounted(async () => {
  syncNavHeight();
  if (props.showHeader) {
    const nav = document.getElementById('unified-nav-container');
    if (nav && typeof ResizeObserver !== 'undefined') {
      navResizeObserver = new ResizeObserver(syncNavHeight);
      navResizeObserver.observe(nav);
    }
  }
  await loadActivities();
  loadOngoingCampaigns();
});

onBeforeUnmount(() => {
  // 详情岛随页面卸载（showIsland.custom 约定：宿主必须负责 close）
  detailIsland?.close();
  detailIsland = null;
  navResizeObserver?.disconnect();
  navResizeObserver = null;
});
</script>

<style scoped>
/* 页头：对齐 Newsroom 设计语言（kicker + 左对齐大标题 + 右下角投稿按钮） */
.activities-header {
  max-width: 1180px;
  margin: 0 auto;
  padding: calc(var(--nav-h, 64px) + 78px) 32px 26px;
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 24px;
  text-align: left;
}
.activities-header-copy {
  min-width: 0;
}
.page-kicker {
  margin: 0 0 12px;
  color: #667085;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.activity-admin-publish-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 18px;
  flex-shrink: 0;
  border: 1px solid rgba(0, 113, 227, 0.35);
  border-radius: 999px;
  color: var(--boh-accent);
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  font: inherit;
  font-size: 13px;
  font-weight: 750;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 113, 227, 0.12);
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    transform 0.16s ease;
}
.activity-admin-publish-btn:hover {
  color: #ffffff;
  background: var(--boh-accent);
  transform: translateY(-1px);
}
.activity-admin-publish-btn:active {
  transform: scale(0.97);
}
html[data-theme='dark'] .activity-admin-publish-btn {
  color: #6cb2ff;
  background: rgba(28, 28, 30, 0.7);
  border-color: rgba(10, 132, 255, 0.45);
}
html[data-theme='dark'] .activity-admin-publish-btn:hover {
  color: #ffffff;
  background: var(--boh-accent);
}

/* 面板基础样式
   2026-10-20 合并：本组件现在是 Newsroom 里的**子面板**，不再是独立页面 ⇒
   · 去掉 `background: #ffffff` 与 `min-height: 100vh`（否则会在宿主页里刷出整屏白底、
     把 Newsroom 的页面背景盖掉）；
   · 不再自声明 `--nav-h`（由宿主统一写，见 script 里 syncNavHeight 的注释）；
   · 保留字体与文字色的兜底，因为它仍可能被别处单独引用。 */
.activities-list-page {
  width: 100%;
  font-family:
    'Inter',
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    Roboto,
    Helvetica,
    Arial,
    sans-serif;
  color: #1d1d1f;
}

.page-title-text {
  margin: 0 0 12px;
  font-size: clamp(34px, 5vw, 48px);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.08;
  color: var(--text-1, #1d1d1f);
}

.page-subtitle-text {
  margin: 0;
  font-size: 17px;
  color: #667085;
  font-weight: 400;
  line-height: 1.5;
  max-width: 600px;
}

/* 月份轨道区：--activity-rail-gutter 必须等于本容器的水平 padding，
   轨道靠它做负 margin 露边；两值不一致会让首卡与月份标题错位。 */
.activities-timeline {
  --activity-rail-gutter: 40px;
  max-width: 1320px;
  margin: 0 auto;
  padding: 0 40px;
}

/* ---- 加载骨架 ---- */
.activities-skeleton__group {
  margin-bottom: 34px;
}

.activities-skeleton__head {
  width: 108px;
  height: 18px;
  margin-bottom: 14px;
  border-radius: 8px;
  background: #edf0f4;
}

.activities-skeleton__card {
  width: clamp(230px, 27%, 300px);
  height: 218px;
  border-radius: 24px;
  background: #edf0f4;
}

/* ---- 请求失败提示条（2026-11-29 Task 18）----
   失败且已渲染内容时只加一条提示，不撤掉报名卡 / 月份轨道。 */
.activities-request-banner {
  max-width: 1320px;
  margin: 0 auto 18px;
  padding: 10px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-radius: var(--radius-chip, 999px);
  font-size: 13.5px;
  font-weight: 600;
  color: #8a4b00;
  background: var(--liquid-bg-strong);
  border: 1px solid var(--liquid-border-hairline);
  box-shadow: 0 6px 20px rgba(16, 24, 40, 0.1);
}
.activities-request-banner__text {
  min-width: 0;
  overflow-wrap: anywhere;
}
.activities-request-banner__retry {
  flex: none;
  border: none;
  border-radius: 999px;
  padding: 5px 14px;
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  color: #ffffff;
  background: var(--boh-accent);
  cursor: pointer;
}
.activities-request-banner__retry:hover {
  filter: brightness(1.08);
}
/* 暗色下提示文案退回 --text-1（随主题切换），别新增裸色值 */
html[data-theme='dark'] .activities-request-banner {
  color: var(--text-1);
}

/* ===== 响应式 ===== */
@media (max-width: 768px) {
  .activities-header {
    display: block;
    padding: calc(var(--nav-h, 64px) + 48px) 20px 20px;
  }

  /* 移动端投稿按钮回流到标题下方（镜像 Newsroom 移动端行为） */
  .activity-admin-publish-btn {
    margin-top: 16px;
  }

  .page-subtitle-text {
    font-size: 15px;
  }

  .activities-timeline {
    --activity-rail-gutter: 20px;
    padding: 0 20px;
  }
}

/* ---- 报名反馈内联条（2026-10-20）----
   不占导航槽位：导航岛在活动段被常驻搜索卡占着，一次性通知会被永久排队。 */
.activities-feedback {
  max-width: 1320px;
  margin: 0 auto 18px;
  padding: 10px 16px;
  width: fit-content;
  border-radius: var(--radius-chip, 999px);
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--text-1, #1d1d1f);
  /* 不写裸值：底色/边框都复用全站 token，明暗两套自带定义 */
  background: var(--liquid-bg-strong);
  border: 1px solid var(--liquid-border-hairline);
  box-shadow: 0 6px 20px rgba(16, 24, 40, 0.1);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
}
.activities-feedback[data-tone='success'] {
  color: #057857;
}
.activities-feedback[data-tone='warning'] {
  color: #b84212;
}
.activities-feedback[data-tone='info'] {
  color: #1d62d4;
}
/* 暗色下不再按 tone 分色：深蓝/深绿在深底上对比度不足，而为一条提示新增
   三个语义 token 不值得（token 块是全站共用的）。改用 --text-1 —— 它随主题切换，
   暗色下是近白，能保证可读；语义区分交给文案本身（「报名成功」/「报名失败」）。
   ⚠️ 不要在这里写新的裸色值：check:dark-tokens:strict 是只许降的棘轮。 */
html[data-theme='dark'] .activities-feedback {
  color: var(--text-1);
}

.activity-feedback-enter-active,
.activity-feedback-leave-active {
  transition:
    opacity 200ms var(--ease-out, ease-out),
    transform 200ms var(--ease-out, ease-out);
}
.activity-feedback-enter-from,
.activity-feedback-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
  .activity-feedback-enter-active,
  .activity-feedback-leave-active {
    transition-duration: 1ms;
  }
  .activity-feedback-enter-from,
  .activity-feedback-leave-to {
    transform: none;
  }
}

/* ---- 暗色主题 ---- */
/* 背景色随 2026-10-20 合并一起去掉：宿主 Newsroom 已有自己的暗色底，
   子面板再刷一层 #0d0f14 会把宿主的底色盖掉。 */
html[data-theme='dark'] .activities-list-page {
  color: #f5f5f7;
}
html[data-theme='dark'] .page-kicker {
  color: #8d99a8;
}
html[data-theme='dark'] .page-title-text {
  color: #f5f5f7;
}
html[data-theme='dark'] .page-subtitle-text {
  color: #a1a1a6;
}
html[data-theme='dark'] .activities-skeleton__head,
html[data-theme='dark'] .activities-skeleton__card {
  background: #1a1e26;
}
</style>
