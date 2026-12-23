<script setup>
import { watch, onMounted, onUnmounted, ref, computed } from 'vue';
import { createPanelAsync, AsyncPanelNotice } from '@/utils/async-component.js';
import { useRoute, useRouter } from 'vue-router';
import { registerAuthSoftResetHandler } from '@/composables/use-auth-soft-reset.js';
import { isGlobalNavbarVisible } from '@/utils/global-navbar-visibility.js';
import { homeGateScreening } from '@/composables/useHomeGate.js';
import { settingsImmersive, settingsWideViewport } from '@/composables/useSettingsChrome.js';
import { shouldMarkBootReady } from '@/utils/boot-readiness.js';
import UnifiedNavbar from '@/components/UnifiedNavbar/index.vue';
import BohIsland from '@/components/BohIsland.vue';
import GlobalErrorBoundary from '@/components/GlobalErrorBoundary.vue';
import RouteProgressBar from '@/components/RouteProgressBar.vue';
import { scheduleBottomNavPrefetch } from '@/utils/route-prefetch.js';
import { useAuthStore } from '@/stores/auth';
import { storeToRefs } from 'pinia';
import { ensureNotificationStore, getNotificationStoreRef } from '@/stores/notification-loader';
import { logger } from '@/utils/logger.js';
import { recoverIfStaleBuild } from '@/utils/version-checker.js';
import { useBohIsland } from '@/composables/useBohIsland.js';
/* 下面三个都是「隐形直到被调用」的浮层：chunk 失败时**必须静默**
   （silent: true，什么都不渲染）—— 它们常驻模板，若走默认的 AsyncPanelQuiet，
   部署窗口期一失败就会在每页底部裸露三块「正在加载…」文档流占位
   （2026-10-29 用户报障「更新完第一次进网页很多加载中」的根因）。
   失败出口交给 onError 里的恢复链强刷，上报照常。 */
const AdminConfirmModal = createPanelAsync(() => import('@/components/AdminConfirmModal.vue'), {
  label: 'AdminConfirmModal',
  silent: true,
});
// 账户绑定引导（通行密钥 + 消息通知）：异步加载，不进首屏壳；自身判定何时该弹
const AccountBindPrompt = createPanelAsync(
  () => import('@/components/AccountBindPrompt/index.vue'),
  { label: 'AccountBindPrompt', silent: true },
);
/* 全局挂件「小方」（2026-11-22）：**必须懒加载**。
   它与 BohIsland 同属「隐形直到到岗」的浮层，但自身带着 723 行 canvas 渲染 +
   activity-avatar-engine（17.9KB）+ boh-pet-bus / boh-pet-acts。静态 import 会
   把这一整坨拖进入口 app.js ⇒ 首屏 gzip 从 12.0KB 涨到 29.3KB（CI 实测 +17.3KB），
   首屏预算 262.1KB > 上限 259.9KB，deploy 的 Build with Bundle Gate 直接红。
   口径同 vite.config.js 的 SHELL_CHUNKS 注释（第 224-228 行）：**修法是把组件改回
   懒加载，不是把它加进预缓存名单** —— 后者只让弱网不白屏，首屏仍要多下这十几 KB。
   silent: true 与上面三个浮层同理：挂件平时靠内部状态隐藏，chunk 失败时不能
   在页面角落裸露一块「正在加载…」占位；失败出口同样是恢复链强刷。 */
const BohPetBlock = createPanelAsync(() => import('@/components/BohPetBlock.vue'), {
  label: 'BohPetBlock',
  silent: true,
});
/* 订阅档位升级礼（抽奖 Max / 订阅新开通 / 升级 / 续费 / 转正共用）：隐形直到被调用，懒加载静默 */
const TierUpgradeCelebrationHost = createPanelAsync(
  () => import('@/components/TierUpgradeCelebrationHost.vue'),
  { label: 'TierUpgradeCelebrationHost', silent: true },
);
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';
import PostDetailModal from './views/PostDetail/PostDetailModal.vue';
// Boh UI Kit Toast 宿主（plans/045）：静态引入——壳极轻（TransitionGroup + 空列表零渲染）
import BohToastHost from '@/components/ui/BohToastHost.vue';
// 小猫主题的「居中大图」反馈层：静态引入（组件本身是空的，v-if 不成立时不产生任何 DOM）
import HomeCatBurst from '@/components/HomeCatBurst.vue';
import {
  adoptDetailRoute,
  bindPostDetailModalRouter,
  restorePostDetailModalFromHistory,
  usePostDetailModal,
} from './composables/usePostDetailModal.js';
import {
  useGlobalAiPreferences,
  matchesGlobalAiShortcut,
} from '@/composables/useGlobalAiPreferences.js';
import { consumeEmailConfirmationRedirect } from '@/composables/useSignupEmailConfirmation.js';
import { onForumLandscapeChange } from '@/utils/forum-viewport.js';

const route = useRoute();
const router = useRouter();
// 弹窗是否正在独占详情内容（刷新还原后为真）。见 usePostDetailModal 的注释：
// 此时路由名仍是 PostDetail，必须跳过整页详情组件，否则会渲染第二棵详情树。
bindPostDetailModalRouter(router);
const { isModalOwningDetail } = usePostDetailModal();
const authStore = useAuthStore();

// ============================================
// 路由级 KeepAlive 白名单（2026-11-05）
// 「哪些页面要缓存」的唯一真源是**路由表**的 `meta.keepAlive` + `meta.keepAliveName`，
// 这里只把它翻译成 <KeepAlive :include> 需要的名字数组 —— 别在模板里手写第二份清单。
// 组件侧 `defineOptions({ name })` 必须与 `keepAliveName` 逐字一致；漏写不会报错，
// 只会「默默不缓存」，所以由 tests/unit/keep-alive-names.test.js（路由表侧）+
// scripts/probes/probe-cloud-keepalive.mjs（端到端：DOM 是否复用）双重守。
// ============================================
const keepAliveNames = computed(() =>
  router
    .getRoutes()
    .filter((record) => record.meta?.keepAlive)
    .map((record) => String(record.meta?.keepAliveName || ''))
    .filter(Boolean),
);

// ============================================
// 首屏加载态
// 说明：RouterView 在首屏导航确认之前不会渲染任何东西，而 vue-router 是在
// 导航阶段就 await 懒加载组件的，所以 <Suspense> 的 fallback 永远不会进入
// pending（实测 0 次）——主体区在那段时间是纯空白。
// 这里改用 router.isReady() 显式描述这段窗口，并加超时出口。
// 纯前端状态，骨架样式复用 index.html 的内联定义，零额外请求。
// ============================================
// 首屏加载态的两道超时（两处文案/机制刻意保持一致，见下）：
// - index.html 内联脚本 12s：Vue 完全没挂载起来时的兜底（骨架还在 DOM 里）
// - 本文件 10s：Vue 已挂载但首屏路由 chunk 没到位（骨架已被 mount 清空）
// 两者不会同时生效：Vue 一挂载就清空 #app，内联定时器因 contains(boot) 为 false 失效。
// 超时后的 UI 是三态（加载中 / 更新中 / 报错），类名与文案定义在 index.html 的内联
// <style> 里，本文件直接复用 —— 改类名、文案或超时时长时务必同步另一处。
// 自动强刷只有本文件这一条路（recoverIfStaleBuild）；index.html 内联保持「哑屏」，
// 原因见其超时脚本注释。
const bootReady = ref(false);
const bootTimedOut = ref(false);
const bootRecovering = ref(false);
let bootTimeoutId = 0;
let bootRecoveryStarted = false;
/** 底栏 chunk 预取的取消函数（见 utils/route-prefetch.js） */
let cancelBottomNavPrefetch = () => {};

router
  .isReady()
  .then(() => {
    bootReady.value = true;
    window.clearTimeout(bootTimeoutId);
    /* 底栏五席的 chunk 预取（2026-11-16）：空闲逐席预热，切页时不再等下载。
       ⚠️ 只在**首屏就绪之后**排程 —— 首屏自己那条链上的 chunk 优先级更高，
       提前预取会跟它抢带宽（Slow 4G 下首屏会明显变慢）。 */
    cancelBottomNavPrefetch = scheduleBottomNavPrefetch(router);
  })
  .catch(() => {
    // 导航失败（如路由 chunk 拿不到）：保持加载态，交给下面的超时提示
  });

// 兜底：isReady() 只描述**首次**导航，且被 reject 后永不再 resolve。
// 首屏 chunk 一旦失败（部署窗口期旧 hash 404 最常见），后面哪怕用户再导航成功、
// 内容已经渲染出来，这块 60vh 的启动态也会一直挂着 —— 只能死等 10s 超时。
// 判据在 utils/boot-readiness.js（单一真源，含「必须判 failure」的理由）。
router.afterEach((to, from, failure) => {
  if (!shouldMarkBootReady(failure, bootReady.value)) return;
  bootReady.value = true;
  // 内容已经在下面了，「加载超时」这张卡此时是错的；一并撤掉
  bootTimedOut.value = false;
  window.clearTimeout(bootTimeoutId);
});

// 10s 超时先自救再报错：引导卡死最常见的原因是「本机旧构建撞上新部署」
// （旧 index.html 引用的 hash chunk 已被删除）。拉 version.json 就能判定 ——
// 确认线上有新构建就自动强刷（与启动 autoApply 同一套护栏，同一目标只试一次，
// 不会形成刷新循环）；拉不到或版本一致说明是真网络问题，维持报错态、不动用户缓存
// （强刷会清空预缓存，弱网下二次加载反而更慢）。自查 race 4s 上限，
// 避免报错态被一次慢版本请求拖到很晚才出现。
const handleBootTimeout = async () => {
  if (bootRecoveryStarted) return;
  bootRecoveryStarted = true;
  const recovery = recoverIfStaleBuild().catch(() => 'unreachable');
  let raceTimerId = 0;
  const raced = await Promise.race([
    recovery,
    new Promise((resolve) => {
      raceTimerId = window.setTimeout(() => resolve('slow'), 4000);
    }),
  ]).finally(() => window.clearTimeout(raceTimerId));
  if (raced === 'reloading') {
    bootRecovering.value = true;
    return;
  }
  bootTimedOut.value = true;
  // 自查慢于 4s 上限但最终确认有新构建：报错态翻转为「更新中」，强刷随后发生
  void recovery.then((outcome) => {
    if (outcome === 'reloading') {
      bootTimedOut.value = false;
      bootRecovering.value = true;
    }
  });
};

bootTimeoutId = window.setTimeout(() => {
  if (!bootReady.value) void handleBootTimeout();
}, 10000);

onUnmounted(() => {
  window.clearTimeout(bootTimeoutId);
  cancelBottomNavPrefetch();
});

// 邮箱验证回跳（?token_hash=...&type=signup|email_change）：在壳层一次性消费，
// 确认成功即建立会话 / 刷新邮箱字段，用户无感落在首页（详见 useSignupEmailConfirmation.js）
consumeEmailConfirmationRedirect();

// forceUpdate 会触发 index.html 内联脚本的 SW 注销 + 缓存清理流程
const reloadWithFreshBuild = () => {
  const url = new URL(window.location.href);
  url.searchParams.set('forceUpdate', 'true');
  window.location.replace(url.href);
};

// ============================================
// 全局渲染错误边界
// main.js 的 app.config.errorHandler 只负责「记录」：渲染管线抛错后组件树已经崩掉，
// 界面不会自愈，用户看到的是纯白页且没有任何出口。这里为 RouterView 提供兜底 UI。
//
// 「重置边界」与「重建页面树」是两件事，必须拆开：
// · 换页面时把 hasError 清掉 —— 否则一次错误会把后续每个页面都替换成提示卡；
// · 但**不重建页面树**，除非当前真的处于错误态。
// key 挂在包住整个 RouterView 的边界上，自增一次 = 整棵页面树销毁重建（连带
// 销毁路由级 <KeepAlive> 的缓存）。而「换页面」是最高频的操作 —— 每次重建等于让
// 目的页面连同它的全部缓存重新开始。
//
// 实测（scripts/probes/probe-userspace-pages.mjs，限速 1.2Mbps）：
//   从子页返回 /user-space 时，重建 vs 只清错误态 ——
//   页面根节点跨路由复用 0/9 → 9/9；返回期间数据请求 188 → 13（−93%）；
//   「数据就位」3240~4003ms → 579~1118ms（−72%~−82%）。
//
// ⚠️ 这里必须是 route.path，**不能是 route.fullPath**：fullPath 包含 query，
// UserSpace 的分区切换（?tab=…&view=…）、论坛筛选等「同页换参数」都会改 fullPath。
// 由 tests/unit/global-error-boundary.test.js 守两条不变量：粒度是 path、
// 且**只有处于错误态才自增 key**；scripts/probes/probe-route-switch.mjs 做端到端兜底。
// ============================================
const boundaryKey = ref(0);
// 「当前是否真的处于错误态」。换页面要不要重建树，取决于它，而不是取决于「换页了」这件事本身。
const boundaryErrored = ref(false);
watch(
  () => route.path,
  () => {
    if (!boundaryErrored.value) return;
    boundaryErrored.value = false;
    boundaryKey.value += 1;
  },
);

// 错误已由边界接管并渲染提示卡，这里只负责留痕并标记错误态（monitoring 上报链路建立后会自动收走）
const handleBoundaryError = ({ error, info } = {}) => {
  boundaryErrored.value = true;
  logger.error('app', `渲染错误已被全局边界捕获（${info || '未知来源'}）`, error);
};

// 用户选择重试/回首页后重建子树：不重建的话出错的组件实例可能仍处于 errored 状态
const handleBoundaryRecover = () => {
  boundaryErrored.value = false;
  boundaryKey.value += 1;
};

/**
 * 退出登录的软重置入口（2026-11-16 C1）
 *
 * `logoutAndReload` 清完 pinia 后不再 `location.reload()`，而是走到这里：
 * 把页面树整体重挂一次（连带销毁路由级 KeepAlive 缓存），再回到 `/`。
 * 组件因此以游客身份重新取数 —— 与整页刷新等价，但省掉 HTML/JS/CSS 的重新下载和白屏。
 *
 * 注意：**不需要**在这里清 request 缓存，`signOut()` 已经 `invalidateByTags` 了
 * auth/notifications/profiles/posts/comments/messages/weekly-checkin 七个 tag。
 */
registerAuthSoftResetHandler(({ redirect }) => {
  boundaryErrored.value = false;
  boundaryKey.value += 1;
  if (redirect && route.path !== redirect) void router.replace(redirect);
});
const { showLoginModal, isLoggedIn, isInitialized } = storeToRefs(authStore);
const userInfo = authStore.userInfo;
const notificationStoreRef = getNotificationStoreRef();
// 全局登录模态框：**应答型**浮层 —— 用户点了「登录」才出现，所以失败时不能静默
// （静默 = 点了没反应，30s 恢复冷却期内再点也没变化）。用固定定位的提示条，
// 既不进文档流（避免 2026-10-29 的「页面底部冒出加载块」），又给了可见反馈。
const LoginView = createPanelAsync(() => import('./views/Login/index.vue'), {
  label: 'LoginView',
  errorComponent: AsyncPanelNotice,
});
const showToast = computed(() => notificationStoreRef.value?.showToast || false);

// plans/038 P3：AI 岛统一为 App 级 BohIsland（旧 useGlobalAiOverlay/BolekIsland 已退场），
// ⌘K 快捷键经此改线到新岛（偏好里的 shortcutEnabled/shortcut 设置沿用）。
const bohIsland = useBohIsland();
const { preferences: globalAiPreferences } = useGlobalAiPreferences();
const toastTitle = computed(() => notificationStoreRef.value?.toastTitle || '');
const toastDesc = computed(() => notificationStoreRef.value?.toastDesc || '');
const toastIcon = computed(() => notificationStoreRef.value?.toastIcon || '🔔');
let activeListenerUserId = '';

const hideToast = () => {
  notificationStoreRef.value?.hideToast();
};

const startNotificationListener = async () => {
  if (!isInitialized.value || !isLoggedIn.value || !userInfo.id) {
    return;
  }

  if (activeListenerUserId === userInfo.id) {
    return;
  }

  const notificationStore = await ensureNotificationStore();
  logger.debug('app', '启动实时通知监听器', { userId: userInfo.id });
  await notificationStore.startNotificationListener(userInfo.id);
  activeListenerUserId = userInfo.id;
};

const checkAndStartListener = () => {
  if (isInitialized.value && isLoggedIn.value) {
    void startNotificationListener();
  }
};

// 根据当前路由为body添加对应的class
const updateBodyClass = () => {
  // 移除所有页面相关的class。
  // ⚠️ 字符类必须含 `-`（2026-10-17 全面审查 P3-8）：路由名可以是多段词
  // （如 `user-space` ⇒ `page-user-space`），旧正则 `/page-\w+/g` 只吃到 `page-user`，
  // 残留的 `-space` 会在每次切路由时累积成垃圾类名。
  document.body.className = document.body.className.replace(/page-[\w-]+/g, '');

  // 根据路由添加对应的class，确保route.name存在
  if (route.name) {
    /* `meta.bodyClass` 可覆盖默认的 `page-<name>`：后台「就地编辑」这类页面
       渲染的是**前台同一个页面组件**，必须继承前台的 body 级布局规则
       （如 body.page-shop 给左侧竖栏让出的 padding-left），否则同一个组件在
       两条路由下会长成两个宽度 —— 卡片尺寸、栏位让位全都不一样。 */
    const override = route.meta?.bodyClass;
    const pageClass =
      (typeof override === 'string' && override) || `page-${route.name.toLowerCase()}`;
    document.body.classList.add(pageClass);
  }
};

// 初始化
updateBodyClass();

onMounted(() => {
  window.scrollTo(0, 0);

  // 等待 auth store 初始化完成后再启动通知监听
  checkAndStartListener();
});

// 监听路由变化
watch(() => [route.name, route.meta?.bodyClass], updateBodyClass);

// 监听 notify 自定义事件（来自路由守卫等非组件上下文）
let notifyListener = null;
onMounted(() => {
  notifyListener = (event) => {
    const { message, type } = event.detail || {};
    if (message && notificationStoreRef.value) {
      const iconMap = { info: 'ℹ️', warning: '⚠️', error: '❌', success: '✅' };
      notificationStoreRef.value.displayToast(
        type === 'error' ? '操作受限' : type === 'warning' ? '提示' : '通知',
        message,
        iconMap[type] || 'ℹ️',
      );
    }
  };
  window.addEventListener('boh_notify', notifyListener);
});
onUnmounted(() => {
  if (notifyListener) {
    window.removeEventListener('boh_notify', notifyListener);
  }
  activeListenerUserId = '';
  notificationStoreRef.value?.stopNotificationListener();
});

// 全局 AI 岛：键盘快捷键 (Cmd+K / Ctrl+K) —— plans/038 P3 起直达 BohIsland
const handleGlobalAiKeydown = (e) => {
  if (
    globalAiPreferences.shortcutEnabled &&
    matchesGlobalAiShortcut(e, globalAiPreferences.shortcut)
  ) {
    // Lab 自带命令面板使用 Mod+K；保留该页面原有快捷键，用户仍可在设置中改为 Mod+J/Space。
    if (route.name === 'Lab' && globalAiPreferences.shortcut === 'mod+k') return;
    if (route.name === 'AiChat') return;
    e.preventDefault();
    if (bohIsland.isOpen.value) {
      window.dispatchEvent(new CustomEvent('boh-ai-focus-composer'));
    } else {
      bohIsland.open();
    }
  }
};

// 全局 confirm/prompt 弹窗 (替换 window.confirm / window.prompt)
const { state: confirmDialogState, close: closeConfirmDialog } = useConfirmDialog();

const handleConfirmDialogConfirm = (payload) => {
  // AdminConfirmModal 的 confirm 事件: prompt 模式返回输入值字符串, confirm/alert 模式返回 true
  if (!confirmDialogState.resolver) return;
  const resolver = confirmDialogState.resolver;
  confirmDialogState.resolver = null;
  // resolver('confirm') => 主按钮; resolver('tertiary') => 第三按钮; resolver(false) => cancel
  resolver(payload === true && confirmDialogState.kind !== 'alert' ? 'confirm' : payload);
  confirmDialogState.visible = false;
};

const handleConfirmDialogCancel = () => {
  if (!confirmDialogState.resolver) return;
  const resolver = confirmDialogState.resolver;
  confirmDialogState.resolver = null;
  resolver('cancel');
  confirmDialogState.visible = false;
};

const handleConfirmDialogTertiary = () => {
  if (!confirmDialogState.resolver) return;
  const resolver = confirmDialogState.resolver;
  confirmDialogState.resolver = null;
  resolver('tertiary');
  confirmDialogState.visible = false;
};

const handleConfirmDialogUpdateVisible = (v) => {
  if (!v) closeConfirmDialog(false);
  else confirmDialogState.visible = true;
};

let offDetailLandscape = null;

onMounted(() => {
  window.addEventListener('keydown', handleGlobalAiKeydown);
  // 刷新后还原帖子详情弹窗（2026-10-22）：横屏下按 F5 不再掉回旧版整页详情。
  // 判据与边界都收在 composable 里（唯一真源），这里只负责在壳挂载后触发一次。
  restorePostDetailModalFromHistory();
  // 横屏直链 / 刷新 / 旋转进横屏：详情一律接管成弹窗（2026-12-13 口径：不再做横屏整页）
  adoptDetailRoute(router, route);
  offDetailLandscape = onForumLandscapeChange((matches) => {
    if (matches) adoptDetailRoute(router, route);
  });
});

watch(
  () => [route.name, route.params?.id],
  () => {
    adoptDetailRoute(router, route);
  },
);

onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalAiKeydown);
  offDetailLandscape?.();
});

// 监听用户ID变化，开启通知监听
watch(
  () => userInfo.id,
  (newId) => {
    if (newId && isInitialized.value && isLoggedIn.value) {
      void startNotificationListener();
    } else {
      activeListenerUserId = '';
      notificationStoreRef.value?.stopNotificationListener();
    }
  },
  { immediate: true },
);

// 监听初始化状态
watch(isInitialized, (newVal) => {
  if (newVal) {
    checkAndStartListener();
  }
});

// 全局导航栏：隐藏在桌面嵌入模式、路由标记隐藏、UserSpace内部子页面、或个人资料子页面时
// ⚠️ 判据已抽到 utils/global-navbar-visibility.js（**单一真源**）：
//    AI 岛的 canOpen 必须用同一函数，否则会出现「导航栏已卸载但 canOpen 说能开」的静默失败。
// ⚠️ 后两个参数走**显式传入**而不是在判据里读全局（那边有单测，读全局会让用例互相污染）：
//    settingsImmersive —— 设置竖屏子页沉浸态，由 ProfileSettingsPanel 广播；
//    settingsWide      —— 是否处于设置两栏的宽视口（横屏），那边岛不挡内容、照挂。
const showGlobalNavbar = computed(() =>
  isGlobalNavbarVisible(
    route,
    homeGateScreening.value,
    settingsImmersive.value,
    settingsWideViewport.value,
  ),
);
</script>

<template>
  <!-- 路由切换的 2px 细进度条（2026-11-16）：底栏切页要等目标页 chunk，
       Slow 4G 实测 497ms 内屏幕上毫无变化，用户读成「点了没反应 / 卡一下」。
       这条只在导航超过 120ms 时才出现，快导航不留残影。 -->
  <RouteProgressBar />

  <!-- 2026-11-04 硬切审计 P1-1：hideNavbar 路由往返时导航条瞬现瞬失，补滑入滑出
       （过渡类在 UnifiedNavbar/style.scoped.css 的 .unified-nav-slide-*） -->
  <Transition name="unified-nav-slide">
    <UnifiedNavbar v-if="showGlobalNavbar" />
  </Transition>

  <!-- BohIsland（plans/038）：搜索 + 「问一句」的独立悬浮岛。Teleport 到 body、
       App 级常驻（壳同步渲染、内容懒加载）—— 不依赖导航栏存在，
       hideNavbar / user-space 子视图等路由照样可用；`/` 快捷键归它管。
       hideAmbient（2026-11-23）：活动沉浸页（圣诞树）把树本身当主体，岛退成悬浮球
       会压掉树冠，宠物还会飘出「我在。」台词 ⇒ 这类路由整层挂件退出。 -->
  <BohIsland v-if="!route.meta.hideAmbient" />
  <!-- 全局挂件「小方」：可用设置页 / 右键菜单关掉（偏好 petEnabled）。
       关掉时**连懒加载 chunk 都不下载** —— v-if 让 createPanelAsync 整个不实例化，
       比「渲染出来但隐藏」省一次请求与一整个 canvas 引擎。 -->
  <BohPetBlock
    v-if="globalAiPreferences.petEnabled && !route.meta.hideAmbient && !route.meta.hidePet"
  />

  <!-- 首屏加载态：路由就绪前替代主体空白（骨架样式来自 index.html 内联样式） -->
  <div
    v-if="!bootReady"
    class="boh-boot-body boh-boot-body--standalone"
    :class="{ 'is-error': bootTimedOut }"
    role="status"
    aria-live="polite"
  >
    <!-- 点只在加载态存在：离开加载态（→更新中 / →报错）经 Transition 淡出收场 180ms 后卸载，
         「更新中」不再有跳动点，只有文案 + 流光细线。离场类定义在 index.html 内联样式 -->
    <Transition name="boh-boot-dots">
      <div v-if="!bootTimedOut && !bootRecovering" class="boh-boot-dots" aria-hidden="true">
        <span></span><span></span><span></span>
      </div>
    </Transition>
    <p v-if="!bootTimedOut && !bootRecovering" class="boh-boot-text">正在加载…</p>
    <template v-else-if="bootRecovering">
      <p class="boh-boot-text">检测到新版本，正在更新…</p>
      <div class="boh-boot-progress" aria-hidden="true"></div>
    </template>
    <template v-else>
      <!-- 文案/类名与 index.html 内联的 12s 兜底保持一致：同一故障两种说法会让用户困惑 -->
      <div class="boh-boot-badge boh-boot-rise-1" aria-hidden="true">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <p class="boh-boot-text boh-boot-rise-2">
        <strong>加载超时</strong>
        可能是网络不稳定，或刚刚发布了新版本
      </p>
      <button
        class="boh-boot-retry boh-boot-retry--primary boh-boot-rise-3"
        type="button"
        @click="reloadWithFreshBuild"
      >
        重新加载
      </button>
      <p class="boh-boot-text boh-boot-hint boh-boot-rise-3">将清除旧缓存并获取最新版本</p>
    </template>
  </div>

  <!-- 渲染期抛错的兜底：包住 Suspense/RouterView，避免整树崩掉后只剩白屏 -->
  <GlobalErrorBoundary
    v-else
    :key="boundaryKey"
    @error="handleBoundaryError"
    @recover="handleBoundaryRecover"
  >
    <Suspense>
      <template #default>
        <RouterView v-slot="{ Component, route: activeRoute }">
          <!--
            ⚠️ 这里**刻意没有**路由级 <Transition>，不要凭直觉加回来。
            2026-09-20 试过一版「只做 enter、不做 leave」的实现（目的是避免 mode="out-in"
            给每次切换硬加一段等待），但实测过渡类名从未被加上：MutationObserver 与 rAF
            采样两种独立探测结论一致，且换最简结构（去掉 KeepAlive/key）同样不触发。
            注意生产构建会剥掉 Vue 的开发告警，「没有告警」不能作为「结构合法」的证据。
            剩下的怀疑点在外层 Suspense（它对 RouterView 的接管与 Transition 的解析顺序），
            需专门一轮验证；在验证通过之前不该把这个改动留在最关键的壳层文件里。

            ── 2026-11-04 硬切审计再试（P0-1，plans/005）──
            当年失败的另一个候选根因：RouterView 槽内是 **两个并列的条件分支**
            （KeepAlive 分支 + 普通分支），<Transition> 要求单根 —— 类名自然从未挂上。
            本版把两分支收成 **一棵常驻的 KeepAlive 子节点**（缓存与否交给 include，
            见下方注释），并**只做 enter、不定义 leave 类**（leave 无过渡时长 ⇒
            旧页立即卸载、新页 200ms 淡入，不会像 mode="out-in" 那样给每次切换硬加
            等待 —— 与 2026-09-20 的设计意图一致）。
            有效性由 scripts/probes/probe-route-switch.mjs 巡检（主内容可见、不卡
            opacity:0、无报错）；若过渡类名依旧不生效，表现等于原状（退回瞬切），
            不会更坏 —— 这是本改动被允许留下的前提。

            与此无关、且**已经生效**的是分区/档位级过渡：见 shell-community.css 的
            .tab-page / .is-leaving / .tab-transition-forward|back（280ms 进、250ms 出、
            方向感知、reduced-motion 齐备）。

            逐路由切换后的「主内容是否可见、是否卡在 opacity:0、有无报错」由
            scripts/probes/probe-route-switch.mjs 巡检。
          -->
          <!--
            ⚠️ 组件级 key 用 route.path，**不能用 fullPath、也不能用 name**：

            · 不能用 fullPath：它含 query，而「同页换参数」是高频动作 ——
              数据管理面板（?section=…&tab=…）、新闻列表（?q=…&filter=…）、
              首页（?view=…）都只改 query。用 fullPath 会让
              每次换参数都销毁重建整个路由组件：组件内状态（关键词/勾选/页码）归零，
              且 onMounted 会补发一次取数，把带条件的结果覆盖成全量
              （2026-09-25「抽奖名单」跳转失效的根因，实测切表列表请求 2 次 → 1 次）。

            · 不能用 name：/news/1 → /news/2 的 name 相同，而 NewsDetailPage 只靠
              onMounted 取数、没有 watch(params)，用 name 会在切换新闻时显示上一条。
              path 对 params 变化是敏感的，正好保住「换页面即重建」的原意。

            守：tests/unit/global-error-boundary.test.js（源码级不变量）+
                scripts/probes/probe-dm-lottery-entries-jump.mjs（切表只发 1 次列表请求）。
          -->
          <!--
            ⚠️ 2026-11-14 起这里**没有** <Transition name="route-fade"> 了，别再加回来。

            用户报障「底栏来回切换的时候整页会闪一下，非常难受」。实测（PerformanceObserver
            + 逐帧采样 .route-fade-enter-*）：每一次跨路由切换都会给**整页**加一次
            opacity 0 → 1 的 200ms 淡入。而缓存页（我 / 图库）的 DOM 其实是复用的
            （scripts/probes/probe-cloud-keepalive.mjs 实测 0 次数据请求），
            内容本来就是「瞬时就在」的 —— 再淡入一遍等于每次都主动闪一下：
            深色页上是从透明闪出底色，浅色页上是内容先消失再浮现。

            2026-11-04 那条注释已经写过「类名不生效时的最坏表现 = 退回瞬切（原状）」，
            即瞬切是更早的既定基线；本次就是回退到它。切换的「落定感」由分区分档级
            过渡（shell-community.css 的 .tab-page / .is-leaving）承担，不受影响。
          -->
          <!--
              ⚠️ KeepAlive **必须常驻**，不要再写回 `v-if="activeRoute.meta?.keepAlive"`。

              旧写法把「要不要缓存」挂在了**容器自身的有无**上：导航目标一旦是不缓存的页
              （首页 `/`、`/shop` —— 恰恰是最常去的两个落点），KeepAlive 整个被卸载，
              它缓存的「图库 / 我 / /ai-chat」跟着一起销毁。于是：
                · 我 ↔ 图库 来回切是好的（两个都 keepAlive，容器不重建，这一半 11-04 已经修好）；
                · 但只要中间经过「内容」或「周边」，再点图库就是一次完整重挂 ——
                  骨架 + 全量取数 + 回顶。用户原话「切换到图库还是会整页重载」。
                · /ai-chat 更严重：离开去首页会真的卸载，onScopeDispose 触发 abort，
                  正在生成的回答当场停住（2026-10-11「切页不再掐流」只在缓存页↔缓存页时成立）。
              2026-11-05 实测（scripts/probes/probe-cloud-keepalive.mjs）：首页→图库→首页→图库，
              第二次进图库是全新 DOM（埋点标记丢失、scrollY 归零、重新打请求）。

              现在的结构 = **容器常驻 + 白名单**：KeepAlive 一直在，`include` 只放行
              路由表里声明了 `meta.keepAlive` 的组件（名字取自 `meta.keepAliveName`）。
              不在白名单里的页面照旧不缓存（渲染完正常卸载，首页的开场画/取数不受影响），
              白名单里的实例在路过它们时只是 deactivated，缓存原样留着。

              ⚠️ 三个容易踩的点：
                · `include` 匹配的是**组件名**，不是路由名 ⇒ 每个 keepAlive 路由的组件
                  必须在 `<script setup>` 里 `defineOptions({ name: 'X' })`，且与路由表的
                  `keepAliveName` 逐字一致。漏写**不会报错**，只会「默默不缓存」——
                  与本 bug 的表现一模一样，所以这条由单测 + 探针双重守。
                · `:key` 必须按「缓存 / 不缓存」分开：缓存页用 name（同页换 query 不重建），
                  不缓存页用 path（/news/1 → /news/2 要重建，见下方长注释）。
                · `:max` 是兜底而不是策略：白名单现有 **6** 条（Home / Shop / BolekChat /
                  UserSpace / CloudPlus / BetaPreview），8 = 6 + 2 格余量。
                  ⚠️ 别把它调回 6：那就正好等于当前席位数，再加一页就会静默触发 LRU 淘汰
                  （被淘汰的页不再缓存，且没有任何报错）。
            -->
          <!--
              刷新还原弹窗时（isModalOwningDetail=true）跳过整页详情组件：
              路由名仍是 PostDetail，照渲染会得到「弹窗 + 整页详情」两棵树同时在跑
              （实测 pageCount=2），关掉弹窗后旧版整页详情会露出来 —— 就是用户报的
              「刷新后进了远古详情页」。跳过后只有弹窗那一棵，历史与深链不受影响。
              ⚠️ 这条 v-if 只能写在 KeepAlive 的**唯一子节点**上：<KeepAlive> 不接受
              两个子节点，dev 下 HTML 注释也算一个（会直接报
              「expects exactly one child component」），所以解释文字只能放在标签外面。
            -->
          <KeepAlive :include="keepAliveNames" :max="8">
            <component
              v-if="!(isModalOwningDetail && activeRoute.name === 'PostDetail')"
              :is="Component"
              :key="activeRoute.meta?.keepAlive ? activeRoute.name : activeRoute.path"
            />
          </KeepAlive>
        </RouterView>
      </template>
      <template #fallback>
        <div class="page-suspense-fallback">
          <div class="suspense-skeleton">
            <div class="suspense-skeleton-bar"></div>
            <div class="suspense-skeleton-content">
              <div class="suspense-skeleton-line w-60"></div>
              <div class="suspense-skeleton-line w-80"></div>
              <div class="suspense-skeleton-line w-40"></div>
            </div>
          </div>
        </div>
      </template>
    </Suspense>
  </GlobalErrorBoundary>

  <!-- 全局登录模态框（2026-11-04 硬切审计 P1-2：竖屏形态原先瞬现瞬失，
       补淡入淡出；横屏岛形动画在 Login 自身样式里，两层互不冲突） -->
  <Transition name="login-modal-fade">
    <!-- 登录唯一形态 = 弹窗岛（2026-12-10）：/login 页面模式已删，
         组件不再有 is-modal/show 两个 prop —— 外层 v-if 就是显隐的单一来源。 -->
    <LoginView v-if="showLoginModal" @close="showLoginModal = false" />
  </Transition>

  <!-- 帖子详情弹窗宿主（横屏）：壳很轻可常驻；重的 PostDetailMain 在弹窗内异步加载 -->
  <PostDetailModal />

  <!-- AI 边缘触发区已随 plans/038 P3 退场；竖屏常驻气泡也已于 2026-11-04 下线：
       竖屏唯一入口 = 抓导航栏胶囊往下拉（§2.9/§3.7，UnifiedNavbar 的 onPullTouch*）。 -->

  <!-- 首次进入提示 & 消息通知 -->
  <Transition name="toast">
    <div v-if="showToast" class="welcome-toast" @click="hideToast">
      <div class="toast-content">
        <div class="toast-icon">{{ toastIcon }}</div>
        <div class="toast-text">
          <div class="toast-title">{{ toastTitle }}</div>
          <div class="toast-desc">{{ toastDesc }}</div>
        </div>
        <button class="toast-close" @click.stop="hideToast">&times;</button>
      </div>
    </div>
  </Transition>

  <!-- Boh UI Kit Toast 宿主（plans/045 阶段 1）：全站唯一轻提示通道，
       业务侧 import { bohtoast } 调 bohtoast.show(type, message)。
       ⚠️ 旧 welcome-toast（boh_notify 事件通道）暂并存，收编完成后下线。 -->
  <BohToastHost />

  <!-- 账户绑定引导（底部弹窗）：未注册通行密钥时首次进站提示，可「不再提醒」 -->
  <AccountBindPrompt />

  <!-- 小猫主题：点赞 / 回复成功在屏幕正中放大反馈（App 根 fixed 层、pointer-events:none） -->
  <HomeCatBurst />

  <!-- 全局 confirm / prompt 弹窗 (供 useConfirmDialog 复用) -->
  <AdminConfirmModal
    :visible="confirmDialogState.visible"
    :title="confirmDialogState.title"
    :message="confirmDialogState.message"
    :kind="confirmDialogState.kind"
    :tone="confirmDialogState.tone"
    :confirm-text="confirmDialogState.confirmText"
    :cancel-text="confirmDialogState.cancelText"
    :tertiary-text="confirmDialogState.tertiaryText"
    :placeholder="confirmDialogState.placeholder"
    :default-value="confirmDialogState.defaultValue"
    @confirm="handleConfirmDialogConfirm"
    @cancel="handleConfirmDialogCancel"
    @tertiary="handleConfirmDialogTertiary"
    @update:visible="handleConfirmDialogUpdateVisible"
  />

  <!-- 订阅档位升级礼（Max / Pro / Ultra 资料卡 + 档位水印） -->
  <TierUpgradeCelebrationHost />
</template>

<style>
/* ... 现有样式保持不变 ... */
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family:
    -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    'Microsoft YaHei', '微软雅黑', sans-serif;
}

/* 移除全局平滑滚动，它会干扰路由跳转的回顶逻辑 */
html {
  scroll-behavior: auto !important;
}

/* 绿色玻璃效果消息提示窗 */
.welcome-toast {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 9999;
  cursor: pointer;
  pointer-events: auto;
}

.toast-content {
  background: rgba(34, 197, 94, 0.15);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  border: 1px solid rgba(34, 197, 94, 0.2);
  padding: 16px 20px;
  border-radius: 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  box-shadow:
    0 10px 30px rgba(0, 0, 0, 0.1),
    inset 0 0 20px rgba(34, 197, 94, 0.05);
  min-width: 300px;
}

.toast-icon {
  font-size: 24px;
}

.toast-text {
  flex: 1;
}

.toast-title {
  color: #15803d;
  font-weight: 700;
  font-size: 15px;
  margin-bottom: 2px;
}

.toast-desc {
  color: #166534;
  font-size: 13px;
  opacity: 0.9;
}

/* 暗色：绿色玻璃 toast 提亮（dark audit 2026-09-08） */
html[data-theme='dark'] .toast-content {
  background: rgba(52, 199, 89, 0.16);
  border-color: rgba(52, 199, 89, 0.3);
}

html[data-theme='dark'] .toast-title,
html[data-theme='dark'] .toast-close {
  color: #6ee7a0;
}

html[data-theme='dark'] .toast-desc {
  color: #b5f0c8;
}

.toast-close {
  background: none;
  border: none;
  color: #15803d;
  font-size: 20px;
  cursor: pointer;
  padding: 0 4px;
  opacity: 0.5;
  transition: opacity 0.2s;
}

.toast-close:hover {
  opacity: 1;
}

/* 动画效果 */
.toast-enter-active,
.toast-leave-active {
  transition: all 0.5s cubic-bezier(0.19, 1, 0.22, 1);
}

.toast-enter-from {
  transform: translateX(100px) scale(0.9);
  opacity: 0;
}

.toast-leave-to {
  transform: translateX(50px);
  opacity: 0;
}

/* 响应式调整：避免竖屏或窄屏遮挡导航栏 */
@media (max-width: 768px), (orientation: portrait) {
  .welcome-toast {
    top: 80px;
    /* 避开导航栏高度 */
    right: 16px;
    left: 16px;
    /* 在窄屏下左右边距一致 */
  }

  .toast-content {
    min-width: unset;
    width: 100%;
    justify-content: center;
  }
}

/* Suspense 路由切换骨架屏 */
.page-suspense-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
  padding: 40px 20px;
}

.suspense-skeleton {
  width: 100%;
  max-width: 600px;
}

.suspense-skeleton-bar {
  height: 180px;
  background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
  background-size: 200% 100%;
  animation: suspense-shimmer 1.5s infinite;
  border-radius: 12px;
  margin-bottom: 24px;
}

.suspense-skeleton-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 8px;
}

.suspense-skeleton-line {
  height: 16px;
  background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
  background-size: 200% 100%;
  animation: suspense-shimmer 1.5s infinite;
  border-radius: 8px;
}

.suspense-skeleton-line.w-60 {
  width: 60%;
}
.suspense-skeleton-line.w-80 {
  width: 80%;
}
.suspense-skeleton-line.w-40 {
  width: 40%;
}

@keyframes suspense-shimmer {
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
}
</style>
