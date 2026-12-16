<template>
  <Teleport to="body">
    <!-- 2026-11-04 硬切审计 P1-10：侧栏本体挂卸原先瞬现瞬失（open 滑入是挂载后的
         transform 过渡，管不了挂/卸那一帧），补 opacity 根过渡 -->
    <Transition name="boh-sb-root">
      <aside
        v-if="visible"
        class="boh-sidebar"
        :class="{ 'is-open': open, 'is-standalone': standalone }"
        aria-label="会话列表"
      >
        <div class="boh-sb-head">
          <button
            type="button"
            class="boh-surface-switch"
            aria-haspopup="menu"
            :aria-expanded="surfaceMenuOpen"
            @click.stop="surfaceMenuOpen = !surfaceMenuOpen"
          >
            <BohLogo />
            <span>{{ surfaceLabel }}</span>
            <ChevronDown :size="14" aria-hidden="true" />
          </button>
          <span class="boh-sb-head-spacer"></span>
          <button
            type="button"
            class="boh-icon-btn"
            title="搜索会话"
            aria-label="搜索会话"
            @click="toggleSearch"
          >
            <Search :size="16" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="boh-icon-btn boh-sb-close"
            title="收起侧栏"
            aria-label="收起侧栏"
            @click="close"
          >
            <X :size="16" aria-hidden="true" />
          </button>

          <!-- 2026-11-04 硬切审计 P1-10：大模式切换下拉补显隐过渡 -->
          <Transition name="boh-sb-pop">
            <nav v-if="surfaceMenuOpen" class="boh-surface-menu" aria-label="大模式">
              <button
                v-for="option in SURFACE_OPTIONS"
                :key="option.id"
                type="button"
                class="boh-sm-item"
                :class="{ 'is-on': surface === option.id }"
                @click.stop="setSurface(option.id)"
              >
                <span>
                  <b>{{ option.label }}</b>
                  <small>{{ option.tagline }}</small>
                </span>
                <Check class="boh-sm-check" :size="15" aria-hidden="true" />
              </button>
            </nav>
          </Transition>
        </div>

        <button type="button" class="boh-new-chat" @click="emit('new-chat')">
          <Plus :size="16" aria-hidden="true" />新对话
        </button>

        <!-- 2026-11-04 硬切审计 P1-10：搜索框补显隐过渡 -->
        <Transition name="boh-sb-pop">
          <label v-if="searchOpen" class="boh-sb-search">
            <Search :size="15" aria-hidden="true" />
            <input
              v-model="query"
              type="text"
              placeholder="搜索会话"
              @keydown.escape="closeSearch"
            />
          </label>
        </Transition>

        <nav class="boh-sb-groups">
          <template v-for="group in filteredGroups" :key="group.id">
            <!-- 分组头：整行可点 = 折叠/展开（2026-11-05 用户口径「在搜索里问过支持折叠」）。
                 折叠状态记在 localStorage，跨会话保持；搜索时强制展开 ——
                 否则命中项藏在收起的组里，看起来像「没搜到」。 -->
            <div class="boh-sb-ghead" :class="{ 'is-collapsed': isGroupCollapsed(group.id) }">
              <button
                type="button"
                class="boh-sb-glabel"
                :aria-expanded="!isGroupCollapsed(group.id)"
                @click="toggleGroup(group.id)"
              >
                <ChevronDown class="boh-sb-gchev" :size="12" aria-hidden="true" />
                <span class="boh-sb-gtext">{{ group.label }}</span>
                <span class="boh-sb-gcount">{{ group.items.length }}</span>
              </button>
              <!-- 一键清理：只给「在搜索里问过」—— 这是唯一会无限堆积的分组
                   （每次关岛重开都是一条新快速会话）。确认与落账都由壳做。 -->
              <button
                v-if="group.id === 'quickAsk'"
                type="button"
                class="boh-sb-gclear"
                title="清空「在搜索里问过」"
                aria-label="清空在搜索里问过"
                @click.stop="requestClearQuickAsk"
              >
                清理
              </button>
            </div>
            <div class="boh-sb-gbody" :class="{ 'is-collapsed': isGroupCollapsed(group.id) }">
              <div class="boh-sb-gbody-inner">
                <TransitionGroup name="boh-sb">
                  <div
                    v-for="item in group.items"
                    :key="item.session.timestamp || item.index"
                    class="boh-sb-item"
                    :class="{ 'is-active': item.index === currentIndex }"
                    :data-session-index="item.index"
                    @click="selectSession(item.index)"
                  >
                    <Pin
                      v-if="item.session.pinned"
                      class="boh-sb-pin"
                      :size="12"
                      aria-hidden="true"
                    />
                    <input
                      v-if="renamingIndex === item.index"
                      ref="renameInput"
                      v-model="renameValue"
                      class="boh-sb-rename"
                      maxlength="48"
                      @click.stop
                      @keydown.enter.stop="commitRename(item.index)"
                      @keydown.escape.stop="cancelRename"
                      @blur="commitRename(item.index)"
                    />
                    <span v-else class="boh-sb-title-wrap">
                      <span class="boh-sb-title">{{ item.session.title || '新对话' }}</span>
                      <small v-if="query && matchPreview(item.session)">{{
                        matchPreview(item.session)
                      }}</small>
                    </span>
                    <span v-if="item.session.temporary" class="boh-sb-badge">临时</span>
                    <span v-else-if="item.session.origin === 'quick-ask'" class="boh-sb-badge"
                      >问一句</span
                    >
                    <button
                      v-if="renamingIndex !== item.index"
                      type="button"
                      class="boh-sb-more"
                      title="更多操作"
                      aria-label="更多操作"
                      @click.stop="toggleMenu(item.index, $event)"
                    >
                      <MoreHorizontal :size="15" aria-hidden="true" />
                    </button>
                  </div>
                </TransitionGroup>
              </div>
            </div>
          </template>
          <div v-if="filteredGroups.length === 0" class="boh-sb-empty">没有匹配的对话</div>
        </nav>

        <!-- 左下角账号入口（2026-10-08 用户口径）：显示头像 + 名称，hover 或点击都弹出
           额度 / 订阅计划浮层（形态参考 WorkBuddy 的账号菜单）。
           原「设置」行与「今日额度」行一起收进浮层 —— 底部只留这一个入口，避免三行堆叠。 -->
        <div class="boh-sb-foot" @mouseenter="openAccountPop" @mouseleave="scheduleCloseAccountPop">
          <button
            type="button"
            class="boh-sb-foot-row boh-account-btn"
            :aria-expanded="accountPopOpen"
            aria-haspopup="dialog"
            aria-label="账号、额度与订阅"
            @click.stop="handleAccountClick"
          >
            <img
              v-if="account.avatarUrl"
              class="boh-account-avatar"
              :src="account.avatarUrl"
              alt=""
              aria-hidden="true"
            />
            <span v-else class="boh-account-avatar is-fallback" aria-hidden="true">
              {{ account.initial }}
            </span>
            <span class="boh-account-name">{{ account.name }}</span>
            <ChevronUp :size="15" aria-hidden="true" />
          </button>

          <!-- 2026-11-04 硬切审计 P1-10：账号气泡补显隐过渡（v-show 与 Transition 兼容） -->
          <Transition name="boh-sb-pop">
            <div
              v-show="accountPopOpen"
              class="boh-account-pop"
              role="dialog"
              aria-label="账号、额度与订阅"
              @click.stop
            >
              <div class="boh-account-pop-head">
                <img
                  v-if="account.avatarUrl"
                  class="boh-account-avatar is-lg"
                  :src="account.avatarUrl"
                  alt=""
                  aria-hidden="true"
                />
                <span v-else class="boh-account-avatar is-lg is-fallback" aria-hidden="true">
                  {{ account.initial }}
                </span>
                <span class="boh-account-pop-id">
                  <strong>{{ account.name }}</strong>
                  <small>{{ plan.label || '未登录用户' }}</small>
                </span>
              </div>

              <!-- 额度：今日**剩余**（数据源与输入区用量圆钮、设置页用量卡同源，都由壳传入） -->
              <!-- 2026-10-08 用户口径第二版：主指标是剩余、尺子是「Pro = 100%」
               （plans/046 起；旧基准是 Plus）⇒ Max 没消耗就显示 剩余 250%
               （不再显示那个恒为 100% 的「相对自己」口径）。
               进度条宽度走 meterPercent（已用 ÷ 总额）—— 直接把 250% 当 width 会撑破 track。 -->
              <div class="boh-account-quota">
                <div class="boh-account-quota-head" :title="quota ? quota.title : ''">
                  <span>今日剩余</span>
                  <b>{{ quota ? quota.remainingLabel : '—' }}</b>
                </div>
                <div class="boh-account-quota-track" aria-hidden="true">
                  <i :style="{ width: `${quota ? quota.meterPercent : 0}%` }"></i>
                </div>
                <p class="boh-account-quota-foot">{{ quota ? quota.detail : '暂无用量数据' }}</p>
              </div>

              <div class="boh-account-plan-row">
                <span class="boh-account-plan-label">订阅计划</span>
                <strong>{{ plan.label || '未登录用户' }}</strong>
              </div>

              <div class="boh-account-actions">
                <button type="button" class="is-primary" @click.stop="emit('upgrade')">
                  升级套餐
                </button>
                <button type="button" @click.stop="emit('open-settings')">
                  <Settings :size="14" aria-hidden="true" />设置
                </button>
              </div>
            </div>
          </Transition>
        </div>
      </aside>
    </Transition>
    <!-- 三个点的菜单：Teleport 到 body + fixed 定位（2026-11-22 用户报障「点三个点不显示」）。
       旧实现挂在条目内部、absolute 向下弹 —— 被两层祖先裁剪：
       ① .boh-sb-gbody-inner 的 overflow: hidden（0fr↔1fr 折叠动画的承重墙，不能删）
       ② .boh-sb-groups 的 overflow-y: auto（滚动边界）
       组内最后一条的菜单几乎整块被吃掉。Teleport + 按钮矩形定位对两层裁剪免疫。
       ⚠️ Teleport 到 body 后脱离 .bolek-page 的 var 作用域 ⇒ 颜色走内联常量
       （明暗两套，开菜单时按侧栏文字亮度选档），不写裸色进 CSS（dark-tokens 棘轮）。 -->
    <Teleport to="body">
      <div
        v-if="menuIndex !== null && menuItem"
        class="boh-sb-menu"
        :style="menuStyle"
        @click.stop
        @pointerdown.stop
      >
        <button type="button" @click="beginRename(menuItem)">
          <Pencil :size="14" aria-hidden="true" />重命名
        </button>
        <button type="button" @click="togglePin(menuIndex)">
          <Pin :size="14" aria-hidden="true" />{{ menuItem.session.pinned ? '取消置顶' : '置顶' }}
        </button>
        <!-- plans/038 §3.4：快速会话可提升为主会话（清 origin，回到常规时间分组） -->
        <button
          v-if="menuItem.session.origin === 'quick-ask'"
          type="button"
          @click="promoteSession(menuIndex)"
        >
          <ArrowUpRight :size="14" aria-hidden="true" />提升为主会话
        </button>
        <button
          v-if="sessions.length > 1"
          type="button"
          class="is-danger"
          @click="requestDelete(menuIndex)"
        >
          <Trash2 :size="14" aria-hidden="true" />删除
        </button>
      </div>
    </Teleport>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-vue-next';
import BohLogo from './BohLogo.vue';

/**
 * BohSidebar.vue — 会话侧栏（plans/025 v2 · Step 6-2）
 *
 * 口径真源：`output/boh-ui-demo/index.html` 的 `.boh-sidebar` 区块 + `docs/guides/DESIGN-Bolek.md`
 * §4（布局矩阵）/ §5（`Boh*` 命名契约）/ §7.1（形态切换器）/ §9 #2（Teleport + 杠杆）。
 *
 * 能力全部沿用旧 `BolekSidebar.vue`（搜索 / 新对话 / 临时对话 / 分组 / 置顶 / 重命名 /
 * 删除 / 设置入口），**只重绘视觉**，并新增两件 Demo 要求的东西：
 *   · 左上角 **大模式切换器**（Chat / Work，Codex 式）；
 *   · 底部 **今日额度**（与设置面板「用量」卡同源，由壳传入）。
 *
 * ⚠️ 两条契约（不许改）：
 *   1. **Teleport 到 body** —— 它的 `left` 由 `var(--bolek-sidebar-left)` 驱动
 *      （只有 `body.page-aichat` 在横屏 ≥1024×600 置位为 88px，见 `landscape-rail.css`）。
 *      **改既有值，不新增第二处**（DESIGN §9 #2）。
 *   2. **旧类名不做迁移** —— 旧 `.sidebar` / `.session-item` 一族随旧 DOM 一起死。
 *
 * ⚠️ 断点与基座同文件（`components/styles/boh-sidebar.css`）—— 理由见 `styles/layout.css` 头。
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  sessions: { type: Array, default: () => [] },
  currentIndex: { type: Number, default: 0 },
  standalone: { type: Boolean, default: false },
  /**
   * 宿主是否可见。侧栏 **Teleport 到 body** ⇒ 父容器 `display:none` 管不到它，
   * 必须由壳把「页面根元素有高度」的结果传进来，否则切走的 tab 上会浮着一条侧栏。
   */
  visible: { type: Boolean, default: true },
  /** 大模式（Chat / Work） */
  surface: { type: String, default: 'chat' },
  /** 今日额度展示：`{ used, limit, percent, title }`；不传则浮层里显示「暂无用量数据」 */
  quota: { type: Object, default: null },
  /** 左下角账号：`{ name, avatarUrl, initial }` —— 由壳从 auth store 取，本组件不发网络请求 */
  account: { type: Object, default: () => ({ name: '', avatarUrl: '', initial: '' }) },
  /** 订阅计划文案：`{ tier, label, isFree }` —— 由壳解析（含未登录的 guest 档） */
  plan: { type: Object, default: () => ({ tier: '', label: '', isFree: true }) },
});

const emit = defineEmits([
  'update:open',
  'new-chat',
  'switch-session',
  'delete-session',
  'rename-session',
  'toggle-pin',
  'promote-session',
  'clear-quick-asks',
  'open-settings',
  'upgrade',
  'update:surface',
]);

const SURFACE_OPTIONS = [
  { id: 'chat', label: 'Chat', tagline: '创作、学习与探索' },
  { id: 'work', label: 'Work', tagline: '构建、交付与执行' },
];

const surfaceLabel = computed(
  () => SURFACE_OPTIONS.find((option) => option.id === props.surface)?.label || 'Chat',
);

const surfaceMenuOpen = ref(false);
const searchOpen = ref(false);
const query = ref('');
const menuIndex = ref(null);
/* Teleport 菜单的宿主条目 / 定位 / 明暗档（2026-11-22 裁剪修复，见模板处注释） */
const menuItem = ref(null);
const menuPos = ref({ x: 0, y: 0 });
const menuDark = ref(false);
const renamingIndex = ref(null);
const renameValue = ref('');
const renameInput = ref(null);

const close = () => emit('update:open', false);

const setSurface = (id) => {
  surfaceMenuOpen.value = false;
  if (id !== props.surface) emit('update:surface', id);
};

const toggleSearch = () => {
  searchOpen.value = !searchOpen.value;
  if (!searchOpen.value) query.value = '';
};

const closeSearch = () => {
  searchOpen.value = false;
  query.value = '';
};

const selectSession = (index) => {
  emit('switch-session', index);
  if (props.standalone && typeof window !== 'undefined' && window.innerWidth < 1024) {
    close();
  }
};

const toggleMenu = (index, evt) => {
  if (menuIndex.value === index) {
    menuIndex.value = null;
    menuItem.value = null;
    return;
  }
  menuIndex.value = index;
  menuItem.value =
    filteredGroups.value.flatMap((grp) => grp.items).find((it) => it.index === index) || null;
  /* 定位：按钮矩形 → fixed；近视口底部向上翻；横向收进视口内 */
  const rect = evt?.currentTarget?.getBoundingClientRect?.();
  const menuH = 150;
  const menuW = 132;
  if (rect) {
    let x = Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8));
    let y = rect.bottom + 6;
    if (y + menuH > window.innerHeight - 8) y = Math.max(8, rect.top - menuH - 6);
    menuPos.value = { x: Math.round(x), y: Math.round(y) };
  }
  /* 明暗档：按侧栏文字亮度判（主题无关的可靠探针） */
  const sidebarEl = document.querySelector('.boh-sidebar');
  const col = sidebarEl ? getComputedStyle(sidebarEl).color : '';
  const m2 = col.match(/(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  const lum = m2 ? Number(m2[1]) * 0.299 + Number(m2[2]) * 0.587 + Number(m2[3]) * 0.114 : 0;
  menuDark.value = lum > 128;
};

/* 外点关闭：Teleport 后菜单不在侧栏 DOM 里，靠 document 捕获相位
   （pointerdown 先于 click —— 自己按钮的 pointerdown 放行，交给 toggleMenu 翻转） */
const onDocPointerDown = (e) => {
  if (menuIndex.value === null) return;
  const t = e.target;
  if (t.closest?.('.boh-sb-menu') || t.closest?.('.boh-sb-more')) return;
  menuIndex.value = null;
  menuItem.value = null;
};
/* 侧栏滚动即关（fixed 菜单不跟随滚动，断开比错位好） */
const onDocScroll = (e) => {
  if (menuIndex.value === null) return;
  if (e.target.closest?.('.boh-sb-groups')) {
    menuIndex.value = null;
    menuItem.value = null;
  }
};
onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('scroll', onDocScroll, true);
});
onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  document.removeEventListener('scroll', onDocScroll, true);
});

const menuStyle = computed(() => {
  const dark = menuDark.value;
  /* Teleport 到 body 的 fixed 菜单脱离 .bolek-page / body > .boh-sidebar 的 var 作用域
     （--boh-radius-md 等在那里定义），故颜色/圆角全部走内联自定义属性注入，
     CSS 侧只读 var(--menu-*)，不写裸色（dark-tokens 棘轮）。 */
  return {
    left: `${menuPos.value.x}px`,
    top: `${menuPos.value.y}px`,
    '--menu-bg': dark ? '#2c2c2e' : '#ffffff',
    '--menu-fg': dark ? '#f5f5f7' : '#1d1d1f',
    '--menu-border': dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.1)',
    '--menu-shadow': dark ? '0 8px 24px rgba(0, 0, 0, 0.45)' : '0 8px 24px rgba(0, 0, 0, 0.14)',
    /* 圆角 = tokens.css 的 --boh-radius-md（Teleport 后不继承，只能内联注入） */
    '--menu-radius': '10px',
    '--menu-danger': '#e5484d',
  };
});

const togglePin = (index) => {
  menuIndex.value = null;
  emit('toggle-pin', index);
};

const requestDelete = (index) => {
  menuIndex.value = null;
  emit('delete-session', index);
};

/** 快速会话 → 主会话（plans/038 §3.4）：清 origin，由壳落账 */
const promoteSession = (index) => {
  menuIndex.value = null;
  emit('promote-session', index);
};

const beginRename = (item) => {
  menuIndex.value = null;
  renamingIndex.value = item.index;
  renameValue.value = String(item.session?.title || '新对话');
  nextTick(() => {
    const el = Array.isArray(renameInput.value) ? renameInput.value[0] : renameInput.value;
    el?.focus?.();
    el?.select?.();
  });
};

const cancelRename = () => {
  renamingIndex.value = null;
  renameValue.value = '';
};

const commitRename = (index) => {
  if (renamingIndex.value !== index) return;
  const title = renameValue.value.trim();
  if (title) emit('rename-session', { index, title });
  cancelRename();
};

// ── 会话分组（口径沿用旧实现：置顶 / 在搜索里问过 / 今天 / 昨天 / 本周 / 本月 / 更早） ──
// plans/038 §3.4：origin==='quick-ask' 的会话单独成组（不参与时间分组），可「提升为主会话」。
const getSessionGroupId = (timestamp) => {
  const value = Number(timestamp || Date.now());
  const date = Number.isFinite(value) ? new Date(value) : new Date();
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.floor((startOfToday - startOfTarget) / 86400000);

  if (dayDiff === 0) return 'today';
  if (dayDiff === 1) return 'yesterday';
  if (dayDiff < 7) return 'thisWeek';
  if (dayDiff < 30) return 'thisMonth';
  return 'earlier';
};

const groupedSessions = computed(() => {
  const groups = [
    { id: 'pinned', label: '置顶', items: [] },
    { id: 'quickAsk', label: '在搜索里问过', items: [] },
    { id: 'today', label: '今天', items: [] },
    { id: 'yesterday', label: '昨天', items: [] },
    { id: 'thisWeek', label: '本周', items: [] },
    { id: 'thisMonth', label: '本月', items: [] },
    { id: 'earlier', label: '更早', items: [] },
  ];
  const groupMap = Object.fromEntries(groups.map((group) => [group.id, group]));
  props.sessions.forEach((session, index) => {
    const group = session?.pinned
      ? groupMap.pinned
      : session?.origin === 'quick-ask'
        ? groupMap.quickAsk
        : groupMap[getSessionGroupId(session?.timestamp)] || groupMap.earlier;
    group.items.push({ session, index });
  });
  groups.forEach((group) =>
    group.items.sort(
      (a, b) => Number(Boolean(b.session?.pinned)) - Number(Boolean(a.session?.pinned)),
    ),
  );
  return groups.filter((group) => group.items.length > 0);
});

const filteredGroups = computed(() => {
  const keyword = String(query.value || '')
    .trim()
    .toLowerCase();
  if (!keyword) return groupedSessions.value;
  return groupedSessions.value
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        const title = String(item.session?.title || '').toLowerCase();
        if (title.includes(keyword)) return true;
        const messages = Array.isArray(item.session?.messages) ? item.session.messages : [];
        return messages.some((message) =>
          String(message?.content || message?.text || '')
            .toLowerCase()
            .includes(keyword),
        );
      }),
    }))
    .filter((group) => group.items.length > 0);
});

const matchPreview = (session) => {
  const keyword = String(query.value || '')
    .trim()
    .toLowerCase();
  if (!keyword) return '';
  const matched = (Array.isArray(session?.messages) ? session.messages : []).find((message) =>
    String(message?.content || '')
      .toLowerCase()
      .includes(keyword),
  );
  return String(matched?.content || '')
    .replace(/\s+/g, ' ')
    .slice(0, 62);
};

/* ── 分组折叠 + 一键清理（2026-11-05 用户口径）─────────────────────────────
   · 折叠：整行分组头是按钮，点一下收起/展开；状态落 localStorage（跨会话保持）。
   · 清理：只给 quickAsk 分组。落在壳里（那里有会话数组与确认弹层），
     本组件只发一个信号 —— 不在这里碰数据。
   ⚠️ 搜索中强制展开：`filteredGroups` 已经把空组滤掉，若折叠态还生效，
      命中项会被藏在一个「收起的组」里，用户会读成「没搜到」。 */

const COLLAPSED_GROUPS_KEY = 'boh_sidebar_collapsed_groups';

const readCollapsedGroups = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const collapsedGroups = ref(readCollapsedGroups());

const isGroupCollapsed = (id) => {
  if (String(query.value || '').trim()) return false;
  return collapsedGroups.value.includes(id);
};

const toggleGroup = (id) => {
  // 搜索中折叠被强制展开 ⇒ 此时点分组头没有视觉反馈，就不要再偷偷改持久化状态
  // （否则「搜索时点了一下」会在下次清空搜索后莫名生效）。
  if (String(query.value || '').trim()) return;
  const next = new Set(collapsedGroups.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsedGroups.value = [...next];
  try {
    localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(collapsedGroups.value));
  } catch {
    // 隐私模式/配额满：折叠状态只是记忆，写不进去不影响本次交互
  }
};

const requestClearQuickAsk = () => {
  menuIndex.value = null;
  emit('clear-quick-asks');
};

/* 会话切换 / 侧栏开合时，关掉临时的浮层状态 */
watch([() => props.currentIndex, () => props.open], () => {
  menuIndex.value = null;
  surfaceMenuOpen.value = false;
});

/* 侧栏收起（移动端）时，把重命名与搜索一起收掉，避免下次打开残留 */
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      cancelRename();
      closeSearch();
    }
  },
);

/* ── 左下角账号浮层（hover 打开 + 点击切换）──
   与输入区用量浮层同一套手感：鼠标离开延迟 180ms 再关，给「抖出边界又抖回来」留余量。
   ⚠️ 触发按钮与浮层本体的 click 都 stopPropagation（模板里已加）：否则同一次点击会先 toggle、
   再被下面的 document 监听关掉 —— 表现是「点了没反应」。 */
const accountPopOpen = ref(false);
let accountPopCloseTimer = null;

const openAccountPop = () => {
  if (accountPopCloseTimer) {
    clearTimeout(accountPopCloseTimer);
    accountPopCloseTimer = null;
  }
  accountPopOpen.value = true;
};

const scheduleCloseAccountPop = () => {
  if (accountPopCloseTimer) clearTimeout(accountPopCloseTimer);
  accountPopCloseTimer = setTimeout(() => {
    accountPopCloseTimer = null;
    accountPopOpen.value = false;
  }, 180);
};

/* ⚠️ 点击的语义是「打开并保持」，**不是 toggle**。
   2026-10-08 实测踩到：鼠标要点到按钮，必然先经过一次 hover，而那已经把浮层打开了；
   再翻转一次就变成「点一下反而关掉」，看起来像按钮坏了。
   所以关闭只走三条路：移开（延迟）、点外部、Esc。 */
const handleAccountClick = () => {
  if (accountPopCloseTimer) {
    clearTimeout(accountPopCloseTimer);
    accountPopCloseTimer = null;
  }
  accountPopOpen.value = true;
};

const onDocKeydown = (event) => {
  if (event.key === 'Escape' && accountPopOpen.value) accountPopOpen.value = false;
};

/* 外点关闭浮层：挂在 document 上（面板是 Teleport 到 body 的，组件根不是共同祖先） */
const onDocumentClick = () => {
  surfaceMenuOpen.value = false;
  menuIndex.value = null;
  accountPopOpen.value = false;
};

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onDocKeydown);
});
onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onDocKeydown);
  if (accountPopCloseTimer) clearTimeout(accountPopCloseTimer);
});
</script>

<style scoped src="./styles/boh-sidebar.css"></style>
