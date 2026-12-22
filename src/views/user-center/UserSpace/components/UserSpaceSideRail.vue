<template>
  <aside
    ref="railRootRef"
    class="userspace-rail liquid-glass"
    :class="{ 'is-more-open': moreOpen }"
    aria-label="用户空间导航"
  >
    <!-- 品牌位：胶囊顶部一枚圆角方块（Qoder 式整体胶囊里的首块）。 -->
    <div class="userspace-rail-brand" aria-hidden="true">
      <img class="userspace-rail-brand-mark" :src="brandMarkUrl" alt="" width="26" height="26" />
      <span class="userspace-rail-brand-name">方块之家</span>
    </div>

    <!-- 整个主导航 = 官方 GlassTabs（onemorethink，https://liquidglass.onemorethink.dev）：
         vertical / lg 档的原生结构（轨道 / 高亮 / 透镜 / 键盘与 ARIA 全由官方组件接管）。
         兜底（?glass=0 / 无 WebGL2 / 加载失败）才渲染插槽里的旧按钮。 -->
    <GlassTabs
      class="userspace-rail-tabs"
      orientation="vertical"
      size="lg"
      :options="railTabOptions"
      :model-value="displayTab"
      aria-label="主导航"
      @update:model-value="handleNavClick"
      @ready="handleTabsReady"
      @pointerover="handleTabPreloadEvent"
      @pointerdown="handleTabPreloadEvent"
      @focusin="handleTabPreloadEvent"
      @click.capture="handleTabsClickCapture"
    >
      <nav
        class="userspace-rail-group"
        role="tablist"
        aria-label="主导航"
        aria-orientation="vertical"
      >
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          role="tab"
          class="userspace-rail-item"
          :class="{ active: currentTab === item.id }"
          :aria-selected="currentTab === item.id"
          :aria-current="currentTab === item.id ? 'page' : undefined"
          :aria-label="item.label"
          :title="item.label"
          :data-tab="item.id"
          @click.stop="handleNavClick(item.id)"
        >
          <component
            :is="item.icon"
            class="userspace-rail-icon"
            :size="22"
            :stroke-width="1.9"
            aria-hidden="true"
          />
          <span class="userspace-rail-label">{{ item.label }}</span>
        </button>
      </nav>
    </GlassTabs>

    <!-- 未读徽标：官方条目没有插槽，单独悬浮在「消息」席位上（位置按实测 rect 对齐）。 -->
    <span
      v-if="hasUnreadMessages && badgeStyle"
      class="userspace-rail-badge userspace-rail-badge--overlay"
      :style="badgeStyle"
      aria-hidden="true"
    >
      {{ unreadCount > 99 ? '99+' : unreadCount }}
    </span>

    <!-- 发布：独立导航按钮（不再藏在「更多」菜单里） -->
    <button
      type="button"
      class="userspace-rail-item userspace-rail-compose"
      :class="{ active: activeAction === 'compose' }"
      data-rail-action="compose"
      aria-label="发布"
      title="发布"
      @click.stop="pickAction('compose')"
    >
      <PenLine :size="21" :stroke-width="1.9" aria-hidden="true" />
      <span class="userspace-rail-label">发布</span>
    </button>

    <!-- 分隔线（Qoder 式胶囊内分区） -->
    <div class="userspace-rail-divider" aria-hidden="true"></div>

    <!-- 账户头像（新增席，不替换「我」图标）：像 Qoder 的「N」，点开账户/更多菜单
         （资产 / 首页 / 主题 / 退出登录）。 -->
    <div ref="moreWrapRef" class="userspace-rail-more-wrap">
      <button
        ref="moreBtnRef"
        type="button"
        class="userspace-rail-item userspace-rail-more"
        :class="{ active: moreOpen }"
        data-rail-action="more"
        :aria-expanded="moreOpen ? 'true' : 'false'"
        aria-haspopup="menu"
        :aria-label="accountLabel"
        :title="accountLabel"
        @click.stop="toggleMore"
      >
        <span class="userspace-rail-avatar-tile" aria-hidden="true">
          <img
            v-if="avatarUrl && !avatarFailed"
            class="userspace-rail-avatar-img"
            :src="avatarUrl"
            alt=""
            draggable="false"
            @error="avatarFailed = true"
          />
          <span v-else class="userspace-rail-avatar-initial">{{ avatarInitial }}</span>
        </span>
        <span class="userspace-rail-label">{{ accountLabel }}</span>
      </button>
      <div v-if="moreOpen" class="userspace-rail-menu" role="menu">
        <div class="userspace-rail-account-card" role="presentation">
          <div class="userspace-rail-account-head">
            <span class="userspace-rail-account-name">{{ displayName || '未登录' }}</span>
            <span v-if="planLabel" class="userspace-rail-account-plan">{{ planLabel }}</span>
          </div>
          <div class="userspace-rail-account-stat">
            <span>Bolek 额度</span>
            <strong>{{ quotaText }}</strong>
          </div>
          <div
            v-if="quotaMeterPercent !== null"
            class="userspace-rail-account-meter"
            aria-hidden="true"
          >
            <i :style="{ width: `${quotaMeterPercent}%` }"></i>
          </div>
          <div class="userspace-rail-account-stat">
            <span>积分余额</span>
            <strong>{{ pointsText }}</strong>
          </div>
        </div>
        <div class="userspace-rail-menu-divider" aria-hidden="true"></div>
        <button
          type="button"
          role="menuitem"
          class="userspace-rail-menu-item"
          data-rail-action="assets"
          @click.stop="pickAction('assets')"
        >
          <Wallet :size="16" :stroke-width="1.9" aria-hidden="true" />
          <span>资产</span>
        </button>
        <button
          type="button"
          role="menuitem"
          class="userspace-rail-menu-item"
          data-rail-action="home"
          @click.stop="pickAction('home')"
        >
          <House :size="16" :stroke-width="1.9" aria-hidden="true" />
          <span>首页</span>
        </button>
        <div class="userspace-rail-menu-divider" aria-hidden="true"></div>
        <button
          type="button"
          role="menuitem"
          class="userspace-rail-menu-item"
          data-rail-action="theme"
          @click.stop="pickAction('theme')"
        >
          <component
            :is="currentTheme === 'dark' ? Sun : Moon"
            :size="16"
            :stroke-width="1.9"
            aria-hidden="true"
          />
          <span>{{ currentTheme === 'dark' ? '浅色模式' : '深色模式' }}</span>
        </button>
        <button
          v-if="isLoggedIn"
          type="button"
          role="menuitem"
          class="userspace-rail-menu-item is-danger"
          data-rail-action="logout"
          @click.stop="pickAction('logout')"
        >
          <LogOut :size="16" :stroke-width="1.9" aria-hidden="true" />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  </aside>
</template>

<script setup>
// 横屏左栏（电脑 + 平板横屏）。纯展示：
// · 主导航沿用 UserSpaceBottomNav 的同一份 navItems 与同一套点击事件
// · 便捷/工具区的动作统一走 action 事件，由 UserSpaceMain 分发到已有 handler
// 可见性由 side-rail.css 的媒体查询决定（默认 display:none），不新增任何状态或请求
//
// 官方液态玻璃参考：https://liquidglass.onemorethink.dev （组件清单见 ./liquid-glass/UPSTREAM.md）
import { House, LogOut, Moon, PenLine, Sun, Wallet } from 'lucide-vue-next';
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
/* 品牌位那枚 26px 图标：改用打包进产物的 64px webp（872 B，小于 4096 的内联阈值
   ⇒ 直接内联进本 chunk，**零额外请求**），不再指向 public/favicon.png
   （8.2 KiB 的 1024px 大图；它在 index.html 里曾同时被 4 条 icon 声明引用，
   浏览器软导航时会反复重取，见性能勘察 §4.1）。2026-11-14。 */
import brandMarkUrl from '@/assets/images/brand-mark-64.webp';
import GlassTabs from '@/components/liquid-glass/GlassTabs.vue';
import { getBottomNavIconSvg } from '@/config/bottom-nav';
import { useAuthStore } from '@/stores/auth';
import { getAiQuotaStatus } from '@/utils/api/api-key-runtime-api.js';
import { resolveAiQuotaDisplay } from '@/utils/ai-quota-display.js';
import { prefetchRoute } from '@/utils/route-prefetch.js';
import {
  beginRailNavHandoff,
  consumeRailNavHandoff,
  refreshRailNavHandoff,
} from '@/views/user-center/UserSpace/composables/bottom-nav-motion.js';

/**
 * 便捷 / 工具入口（发布 / 资产 / 首页）已收进「更多」菜单（2026-11-26）：
 * 左栏只保留 5 席主导航 + 更多，宽度从 240/88 收成 60 的竖排胶囊。
 * 这些入口仍走 `action` 事件，由宿主分发到已有 handler。
 */
const emit = defineEmits(['preload-tab', 'nav-click', 'action']);

const props = defineProps({
  navItems: {
    type: Array,
    required: true,
  },
  currentTab: {
    type: String,
    required: true,
  },
  /**
   * 便捷区（发布 / 搜索）里当前处于「已打开会话」的那一项 id，没有则空串。
   * 与 currentTab 分开是有意的：会话是浮层、页面仍是内容页，两者语义不同层级。
   * 状态真源在 ForumMain（composer-state 事件），本组件只做展示。
   */
  activeAction: {
    type: String,
    default: '',
  },
  hasUnreadMessages: {
    type: Boolean,
    default: false,
  },
  unreadCount: {
    type: Number,
    default: 0,
  },
  currentTheme: {
    type: String,
    default: 'light',
  },
  isLoggedIn: {
    type: Boolean,
    default: false,
  },
});

const authStore = useAuthStore();
const avatarUrl = computed(() => authStore.userInfo?.avatarUrl || '');
const avatarFailed = ref(false);
watch(avatarUrl, () => {
  avatarFailed.value = false;
});
const displayName = computed(
  () => authStore.userInfo?.username || authStore.userInfo?.nickname || '',
);
const avatarInitial = computed(() => {
  const name = String(displayName.value || '').trim();
  return name ? name.slice(0, 1).toUpperCase() : '我';
});
const accountLabel = computed(() => (displayName.value ? `账户：${displayName.value}` : '更多'));

/* ── 账户浮层里的 Bolek 额度 / 积分余额 ─────────────────────────────── */
const route = useRoute();
const router = useRouter();
const quotaData = ref(null);
const quotaLoading = ref(false);
const quotaError = ref(false);
let quotaLoadingAt = 0;
const quotaDisplay = computed(() => resolveAiQuotaDisplay(quotaData.value || {}));
const quotaText = computed(() => {
  if (!props.isLoggedIn) return '登录后查看';
  if (!quotaData.value) return quotaLoading.value ? '读取中…' : '—';
  if (quotaError.value && !quotaData.value) return '—';
  const d = quotaDisplay.value;
  return d.isUnlimited ? '不限量' : `剩余 ${d.remainingLabel}`;
});
const quotaMeterPercent = computed(() => {
  if (!props.isLoggedIn || !quotaData.value) return null;
  const d = quotaDisplay.value;
  if (d.isUnlimited) return null;
  return Math.max(0, Math.min(100, Math.floor(d.meterPercent)));
});
const pointsText = computed(() => {
  if (!props.isLoggedIn) return '—';
  const value = Number(authStore.userInfo?.points || 0);
  return value.toLocaleString('zh-CN');
});
const planLabel = computed(() => {
  const raw = String(authStore.userInfo?.tier || authStore.userInfo?.plan || '').trim();
  return raw ? raw.slice(0, 1).toUpperCase() + raw.slice(1) : '';
});

const loadAccountSnapshot = async () => {
  if (!props.isLoggedIn) return;
  const now = Date.now();
  if (quotaLoading.value && now - quotaLoadingAt < 4000) return;
  quotaLoading.value = true;
  quotaLoadingAt = now;
  try {
    const result = await getAiQuotaStatus({ timeoutMs: 5000 });
    if (result?.ok && result.data) {
      quotaData.value = {
        used: Math.max(0, Number(result.data.usedTokens ?? result.data.used ?? 0)),
        limit: Number(result.data.tokenLimit ?? result.data.limit ?? 0),
        baseTokenLimit: Number(result.data.baseTokenLimit ?? 0),
        bonusTokens: Math.max(0, Number(result.data.bonusTokens ?? 0)),
        tier: String(result.data.tier || ''),
      };
      quotaError.value = false;
    } else {
      quotaError.value = true;
    }
  } catch {
    quotaError.value = true;
  } finally {
    quotaLoading.value = false;
  }
  // 积分余额顺手从服务端刷新一次（失败不影响已展示的本地值）
  void authStore.refreshCurrentUserProfile?.({ force: true }).catch(() => {});
};

/* ── 跨页选中态接力：官方 GlassTabs 在新页面挂载时先从旧席渲染一帧，再滑到当前席。
   否则跨路由点击时整个左栏重挂载，官方透镜没有起点（表现为「切换时透镜失效」）。 */
const RAIL_MQ = '(orientation: landscape) and (min-width: 1024px) and (min-height: 600px)';
const railViewportMatches = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(RAIL_MQ).matches;

const initialRailHandoff = railViewportMatches()
  ? consumeRailNavHandoff({ toId: props.currentTab, navCount: props.navItems.length })
  : null;
const displayTab = ref(
  initialRailHandoff
    ? props.navItems[initialRailHandoff.fromIndex]?.id || props.currentTab
    : props.currentTab,
);
let railHandoffPending = Boolean(initialRailHandoff);
let railHandoffRaf = 0;

const cancelRailHandoffRaf = () => {
  if (railHandoffRaf) {
    cancelAnimationFrame(railHandoffRaf);
    railHandoffRaf = 0;
  }
};

const flushRailHandoff = () => {
  if (!railHandoffPending) return;
  railHandoffPending = false;
  cancelRailHandoffRaf();
  if (typeof requestAnimationFrame !== 'function') {
    displayTab.value = props.currentTab;
    return;
  }
  railHandoffRaf = requestAnimationFrame(() => {
    railHandoffRaf = requestAnimationFrame(() => {
      railHandoffRaf = 0;
      displayTab.value = props.currentTab;
    });
  });
};

watch(
  () => props.currentTab,
  (next) => {
    if (railHandoffPending) {
      railHandoffPending = false;
      cancelRailHandoffRaf();
      displayTab.value = next;
      return;
    }
    displayTab.value = next;
  },
);

onActivated(() => {
  if (!props.navItems?.length || !railViewportMatches()) return;
  const handoff = consumeRailNavHandoff({
    toId: props.currentTab,
    navCount: props.navItems.length,
  });
  if (!handoff || handoff.fromIndex < 0) return;
  const fromItem = props.navItems[handoff.fromIndex];
  if (!fromItem || fromItem.id === props.currentTab) return;
  cancelRailHandoffRaf();
  displayTab.value = fromItem.id;
  railHandoffPending = true;
  if (typeof requestAnimationFrame === 'function') {
    railHandoffRaf = requestAnimationFrame(() => {
      railHandoffRaf = requestAnimationFrame(() => {
        railHandoffRaf = 0;
        flushRailHandoff();
      });
    });
  } else {
    flushRailHandoff();
  }
});

onDeactivated(() => {
  cancelRailHandoffRaf();
});

/* 官方 GlassTabs 的 options：value/modelValue 用导航 id，label 留空（左栏只显示图标），
   无障碍名走 aria-label；图标从 config/bottom-nav 的同一份 Vue 图标定义序列化而来。
   （账户头像在下方单独的按钮里，不替换「我」席图标。） */
const railTabOptions = computed(() =>
  props.navItems.map((item) => ({
    value: String(item.id),
    label: '',
    'aria-label': item.label,
    iconSvg: getBottomNavIconSvg(item.icon),
  })),
);

/* 「更多」菜单（主题 / 退出登录）。
   outside-click 判定用**外层容器**而不是按钮本身：菜单也挂在容器内，
   否则 pointerdown 会先于 click 关掉菜单，菜单项永远点不到。 */
const moreWrapRef = ref(null);
const moreBtnRef = ref(null);
const moreOpen = ref(false);

const toggleMore = () => {
  moreOpen.value = !moreOpen.value;
  if (moreOpen.value) void loadAccountSnapshot();
};

const pickAction = (actionId) => {
  moreOpen.value = false;
  emit('action', actionId);
};

const onDocPointerDown = (event) => {
  if (!moreOpen.value) return;
  const root = moreWrapRef.value;
  if (root && event.target && root.contains(event.target)) return;
  moreOpen.value = false;
};

const onDocKeydown = (event) => {
  if (event.key === 'Escape' && moreOpen.value) moreOpen.value = false;
};

const handleNavClick = (itemId) => {
  const fromId = props.currentTab;
  const item = props.navItems.find((entry) => entry.id === itemId);
  if (item && fromId && fromId !== itemId) {
    const targetPath = String(item.route || '').split('?')[0];
    /* 仅跨路由时记接力；同页 tab 切换由同一个官方组件自己播透镜动画。 */
    if (targetPath && targetPath !== route.path) {
      const fromIndex = props.navItems.findIndex((entry) => entry.id === fromId);
      if (fromIndex >= 0) {
        beginRailNavHandoff({
          fromId,
          toId: itemId,
          fromIndex,
          navCount: props.navItems.length,
        });
      }
    }
  }
  emit('nav-click', itemId);
};

/* ── 官方条目的事件委托（React 岛渲染的 DOM 上没有 Vue 监听器）────────── */
const resolveTabItem = (target) => {
  if (!(target instanceof Element)) return null;
  const tabEl = target.closest(
    '.userspace-rail-tabs [role="radio"], .userspace-rail-tabs [data-tab]',
  );
  if (!tabEl) return null;
  const host = tabEl.closest('.userspace-rail-tabs');
  if (!host) return null;
  const tabs = [...host.querySelectorAll('[role="radio"], [data-tab]')];
  const index = tabs.indexOf(tabEl);
  return index >= 0 ? props.navItems[index] || null : null;
};

const handleTabPreloadEvent = (event) => {
  const item = resolveTabItem(event.target);
  if (!item) return;
  emit('preload-tab', item.id);
  /* 悬停 / 按下即预取目标路由 chunk（比 click 早 80-120ms；Home/Shop/Profile/Bolek
     的宿主不接 preload-tab 事件，所以在侧栏内直接做，保证所有宿主一致）。 */
  if (item.route) void prefetchRoute(router, item.route);
};

/* 再点当前席：官方组件只在值变化时回调 onValueChange，这里补发一次 nav-click
   （宿主用同一个 handler 做「切到当前 tab 回顶」）。 */
const handleTabsClickCapture = (event) => {
  const item = resolveTabItem(event.target);
  if (item && item.id === props.currentTab) emit('nav-click', item.id);
};

/* ── 未读徽标悬浮定位：跟着官方条目（或兜底按钮）的实测 rect ────────────── */
const railRootRef = ref(null);
const badgeStyle = ref(null);
let badgeSyncRaf = 0;
let railResizeObserver = null;

const syncBadgePosition = () => {
  if (!props.hasUnreadMessages || !railRootRef.value) {
    badgeStyle.value = null;
    return;
  }
  const root = railRootRef.value;
  const msgIndex = props.navItems.findIndex((item) => item.id === 'messages');
  let target = root.querySelector('.userspace-rail-tabs [data-tab="messages"]');
  if (!target && msgIndex >= 0) {
    target = root.querySelectorAll('.userspace-rail-tabs [role="radio"]')[msgIndex] || null;
  }
  if (!target) {
    badgeStyle.value = null;
    return;
  }
  const railRect = root.getBoundingClientRect();
  const itemRect = target.getBoundingClientRect();
  if (!itemRect.width || !itemRect.height) return;
  badgeStyle.value = {
    top: `${Math.max(0, Math.round(itemRect.top - railRect.top + 2))}px`,
    right: `${Math.max(2, Math.round(railRect.right - itemRect.right + 1))}px`,
  };
};

const scheduleBadgeSync = () => {
  if (typeof requestAnimationFrame !== 'function') {
    syncBadgePosition();
    return;
  }
  if (badgeSyncRaf) cancelAnimationFrame(badgeSyncRaf);
  badgeSyncRaf = requestAnimationFrame(() => {
    badgeSyncRaf = 0;
    syncBadgePosition();
  });
};

const handleTabsReady = () => {
  void nextTick(scheduleBadgeSync);
  flushRailHandoff();
};

watch(
  () => [props.hasUnreadMessages, props.unreadCount, props.navItems],
  () => {
    void nextTick(scheduleBadgeSync);
  },
  { deep: false },
);

onMounted(() => {
  // 捕获阶段监听：即便菜单项自身 stop 了冒泡，也能拿到最外层的 pointerdown
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('keydown', onDocKeydown);
  void nextTick(scheduleBadgeSync);
  if (typeof ResizeObserver === 'function' && railRootRef.value) {
    railResizeObserver = new ResizeObserver(scheduleBadgeSync);
    railResizeObserver.observe(railRootRef.value);
  }
});

onBeforeUnmount(() => {
  cancelRailHandoffRaf();
  refreshRailNavHandoff({ fromId: props.currentTab });
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  document.removeEventListener('keydown', onDocKeydown);
  railResizeObserver?.disconnect();
  railResizeObserver = null;
  if (badgeSyncRaf) cancelAnimationFrame(badgeSyncRaf);
  badgeSyncRaf = 0;
});
</script>

<style src="./side-rail.css"></style>
