<script setup>
/**
 * 帖子详情弹窗（横屏）— 全局唯一宿主，挂在 App.vue。
 *
 * - 本组件很轻，静态导入不增首屏负担；重的 PostDetailMain 走 defineAsyncComponent，
 *   与整页路由共享同一 chunk，首次打开弹窗时才加载。
 * - 开关状态与历史栈同步在 usePostDetailModal（单源），本组件只负责壳与视觉。
 * - 层级：overlay z-index 2147482400 —— 盖过 UserSpace bottom-nav(2147482200)/
 *   BolekSidebar 底层(2147482100/2200)，让位图片查看器(2147483000)与全局弹窗(2147483647)。
 *   编辑器等 fixed 子层在 panel 的 stacking context 内自然置顶，无需改其 z-index。
 */
import { computed, defineAsyncComponent, h, ref, watch } from 'vue';
import BohModal from '@/components/ui/BohModal.vue';
import GlassButton from '@/components/liquid-glass/GlassButton.vue';
import { useBohMorphSurface } from '@/composables/useBohMorphSurface.js';
import { usePostDetailModal, loadPostDetailPanel } from '@/composables/usePostDetailModal.js';
import { recoverDynamicImportFailure } from '@/utils/vite-preload-recovery.js';
import { forceCleanAndReload } from '@/utils/version-checker.js';

// runtime-only 构建不支持 template 选项，加载占位用 h() 渲染函数
const PdModalLoading = () =>
  h('div', { class: 'pd-modal-loading', 'aria-hidden': 'true' }, [
    h('span', { class: 'pd-modal-loading-dot' }),
    h('span', { class: 'pd-modal-loading-dot' }),
    h('span', { class: 'pd-modal-loading-dot' }),
  ]);

// 加载失败态：弹窗壳在、内容为空的「空白弹窗」事故（2026-10-02）——
// 部署窗口期旧入口 import 旧 hash chunk 404，若无 errorComponent 则渲染为空。
const PdModalError = {
  name: 'PdModalError',
  setup() {
    return () =>
      h('div', { class: 'pd-modal-error' }, [
        h('p', { class: 'pd-modal-error-text' }, '详情内容加载失败'),
        h(
          'button',
          {
            class: 'pd-modal-error-retry',
            type: 'button',
            onClick: () => void forceCleanAndReload(),
          },
          '刷新页面',
        ),
      ]);
  },
};

const PostDetailMain = defineAsyncComponent({
  // loader 单源在 usePostDetailModal（列表卡片的 pointerdown 预取共用它）
  loader: loadPostDetailPanel,
  delay: 200,
  loadingComponent: PdModalLoading,
  errorComponent: PdModalError,
  // 前 2 次失败自动重试（瞬时网络抖动 / dev server 重启大多能恢复）；
  // 重试耗尽 → 错误态兜底 + 生产环境发起 SW 感知的强刷（30s 冷却）。
  onError(error, retry, fail, attempts) {
    if (attempts <= 2) {
      setTimeout(() => retry(), attempts * 300);
      return;
    }
    fail(error);
    recoverDynamicImportFailure();
  },
});

const { isOpen, postId, initialEdit, close, open } = usePostDetailModal();

/* 关闭一律只调 close()，形变交给下面的 isOpen watcher —— 关闭有五条路径
   （遮罩 / 关闭钮 / 详情内 @close / Esc / 浏览器后退），只有前三条经过本组件，
   在 handleClose 里挂形变会让 Esc 与后退「只剩淡出」。 */
const handleClose = (options) => close(options);
const handleOpenPost = (id) => open(id, { replace: true });

/* ── 从卡片「推开」/ 收回（plans/035 §L4 P4 → plans/047 收口）──────────
   形变原语已抽成 useBohMorphSurface 唯一实现：五条实测坑（退场 ref 解绑 /
   transition-property 压制 / transform 钉平 / 透明度独立 linear 末帧 offset 1 /
   keepFinal）与「内容纵深」（原点取卡片中心）都收在那份实现里，宿主只声明
   「哪个元素动、来源 key 是什么」。壳走 BohModal 的 morph 口子：遮罩、滚锁、
   Esc、焦点陷阱、层级与「离场等满形变时长」全部归壳。
   进场仍不等图片比例：比例到达后面板走既有的 520ms 变宽过渡（口径不变）。 */
const panelRef = ref(null);
const panelOriginKey = () => `post-detail:${String(postId.value || '')}`;
const { play: playPanelMorph } = useBohMorphSurface({
  surfaceRef: panelRef,
  originKey: panelOriginKey,
  surfaceSelector: '.pd-modal-panel',
  depthSelector: '.pd-modal-scroll',
  fallbackRadius: 12,
});

watch(isOpen, (open) => {
  void playPanelMorph(open ? 'in' : 'out');
});

/* ── 左栏随图比例自适应（2026-10-22，用户定稿口径）────────────────────────
   口径（用户 2026-10-22 拍板）：
     · Q1 信息列固定 **460px**（文案与评论区宽度恒定，不随图抖动）；
     · Q2 宽图时**面板真的变宽**，上限维持 1120px；
     · Q3 多图切换时**实时变**，配「慢速优雅」过渡。

   几何推导（关键）：媒体列的高度是固定的（= 面板高 − 内衬），
   所以媒体列的宽度可以由图片比例直接反推：媒体列宽 = 媒体列高 × 图片宽高比。
   面板宽 = 媒体列宽 + 信息列 460 + 两侧内衬。

   三条夹紧，缺一不可：
   ① 媒体列下限 380px —— 再窄，左右导航箭头与底部圆点无处安放；
   ② 媒体列上限 = 面板上限 1120 − 信息列 460 = 660px ——
      横图时吃满后剩余交给 contain 成左右留白，这是**有意的**：
      面板再宽正文行长会失控；
   ③ 面板下限 760px —— 没有图 / 比例未知时的安全值。

   ⚠️ 比例未知（无图帖、或图还没量出来）时一律回落到 760px 的单栏形态，
   否则会按 media-ratio=null 算出个非法宽度，面板瞬间塌掉。 */
const PANEL_MIN = 760;
const INFO_COL = 540; // 2026-12-13 用户口径「评论区偏窄」：再宽 40px（内容区 ~492）
const MEDIA_MIN = 380;
/* 媒体列上限要按**视口**算，不能按面板上限算。
   实测教训（2026-10-22）：先写死 PANEL_MAX 1120 ⇒ MEDIA_MAX 660，
   而 130 张真实图的比例中位数是 0.75、p90 是 1.50，媒体列高约 850
   ⇒ 1:1 图需要 850px 宽，被 660 夹掉 190px，左右各留一条白边。
   也就是说「宽图左栏多长出来」的效果被上限吃掉了，与用户口径相反。
   改为：媒体列上限 = 视口可用宽 − 内衬 − 信息列，面板上限同步放到「视口可用宽」
   （见 panelMaxWidth）—— 两者必须同一来源，否则列宽相加会超过面板自身。 */
const PANEL_GUTTER = 48; // overlay 的 padding: 24px × 2
/* 面板绝对上限（2026-10-22 用户二次口径「不要太特别宽，比参考例图再宽一点点」）
   参考图实测：972 视口下面板 902.5px。这里取 1040 ≈ 比参考宽 15%，
   既兑现「比参考宽一点点」，又不会在大屏上撑成整屏。
   ⚠️ 与媒体列上限是同一来源：媒体列最多 = 1080 − 540 = 540。 */
const PANEL_HARD_MAX = 1080;

// null = 无图 / 未知比例 ⇒ 走单栏，不加宽
const mediaRatio = ref(null);

const handleMediaRatio = (ratio) => {
  mediaRatio.value = Number.isFinite(Number(ratio)) && Number(ratio) > 0 ? Number(ratio) : null;
};

// 视口可用宽（overlay 有 24px 内衬）—— 面板与媒体列的真实上限都从这里派生
// 同时受 PANEL_HARD_MAX（1080）与视口夹紧：小屏跟随屏宽，大屏不再无限变宽。
const panelMaxWidth = computed(() => {
  const available =
    typeof window === 'undefined' ? PANEL_HARD_MAX : window.innerWidth - PANEL_GUTTER;
  // 取「视口可用宽」与「硬上限 1040」的较小者，再保证不低于单栏最小宽
  return Math.max(PANEL_MIN, Math.min(PANEL_HARD_MAX, available));
});

// 媒体列高：与 .pd-modal-panel 的 height: min(880px, 100vh−48px) 保持一致地推算
const mediaColHeight = computed(() => {
  if (typeof window === 'undefined') return 850;
  return Math.max(320, Math.min(880, window.innerHeight - PANEL_GUTTER));
});

// 媒体列宽：比例 × 列高，夹在 [380, 视口可用宽 − 信息列]
const mediaColWidth = computed(() => {
  const r = mediaRatio.value;
  if (!r) return null;
  const maxCol = Math.max(MEDIA_MIN, panelMaxWidth.value - INFO_COL);
  return Math.round(Math.min(maxCol, Math.max(MEDIA_MIN, mediaColHeight.value * r)));
});

// 面板宽度 = 媒体列宽 + 信息列；无比例（无图/未知）时回落单栏最小宽
const panelWidth = computed(() => {
  const col = mediaColWidth.value;
  if (!col) return PANEL_MIN;
  return Math.min(panelMaxWidth.value, Math.max(PANEL_MIN, col + INFO_COL));
});
</script>

<template>
  <BohModal :model-value="isOpen" :morph="true" title="帖子详情" @close="handleClose()">
    <div
      ref="panelRef"
      class="pd-modal-panel"
      :class="{ 'is-ratio-adaptive': mediaRatio !== null }"
      :style="{
        '--pd-panel-width': panelWidth + 'px',
        '--pd-media-col': mediaColWidth ? mediaColWidth + 'px' : null,
        '--pd-info-col': INFO_COL + 'px',
      }"
    >
      <GlassButton class="pd-modal-close" aria-label="关闭" @click="handleClose()">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M6 6l12 12M18 6L6 18"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </GlassButton>
      <div class="pd-modal-scroll">
        <PostDetailMain
          :post-id-override="postId"
          :initial-edit="initialEdit"
          modal-mode
          @close="handleClose"
          @open-post="handleOpenPost"
          @media-ratio="handleMediaRatio"
        />
      </div>
    </div>
  </BohModal>
</template>

<style scoped>
/* 壳在 BohModal（遮罩/滚锁/Esc/焦点陷阱/层级归壳）；morph 模式下壳的 dialog
   是纯定位容器，可见体就是下面的 .pd-modal-panel。 */
.pd-modal-panel {
  position: relative;
  /* 宽度真源：由 JS（PostDetailModal 的 panelWidth）算出并写进 --pd-panel-width；
     回退值保持原行为 min(1120px, 100vw−48px)，所以 JS 没算出来时视觉不变。 */
  width: min(var(--pd-panel-width, 1120px), calc(100vw - 48px));
  /* 慢速优雅过渡（用户 2026-10-22 口径）：切图时面板/媒体列平滑改宽。
     只过渡 width 与 grid-template-columns —— 别写 all，否则背景/阴影也会跟着动。 */
  transition: width 520ms cubic-bezier(0.22, 1, 0.36, 1);
  height: min(880px, calc(100vh - 48px));
  display: flex;
  flex-direction: column;
  border-radius: var(--liquid-radius-lg, 28px);
  /* 2026-12-13：读面改近白 —— 0.84 玻璃叠在信息流上落屏发灰，正文读不清。
     玻璃留给 chrome（关闭钮 / 菜单 / 动作条），读面优先清晰。暗色由 token 接管。 */
  background: #fff;
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  box-shadow: var(--liquid-shadow-overlay, 0 24px 80px rgba(15, 23, 42, 0.14));
  overflow: hidden;
}

html[data-theme='dark'] .pd-modal-panel {
  background: var(--liquid-bg-strong, rgba(40, 40, 52, 0.84));
  backdrop-filter: var(--liquid-filter, blur(28px) saturate(180%));
  -webkit-backdrop-filter: var(--liquid-filter, blur(28px) saturate(180%));
}

.pd-modal-close {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: var(--liquid-radius-pill, 999px);
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
  color: var(--liquid-text-secondary, #6e6e73);
  cursor: pointer;
  backdrop-filter: var(--liquid-filter-sm, blur(18px) saturate(180%));
  -webkit-backdrop-filter: var(--liquid-filter-sm, blur(18px) saturate(180%));
  transition:
    background var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease,
    transform var(--duration-fast, 180ms) ease;
}

.pd-modal-close:hover {
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
  color: var(--liquid-text-primary, #1d1d1f);
}

.pd-modal-close:active {
  transform: scale(0.94);
}

.pd-modal-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}

.pd-modal-scroll::-webkit-scrollbar {
  display: none;
}

.pd-modal-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 200px;
}

.pd-modal-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  height: 240px;
  padding: 24px;
}

.pd-modal-error-text {
  margin: 0;
  color: var(--liquid-text-secondary, #6e6e73);
  font-size: 14px;
}

.pd-modal-error-retry {
  padding: 8px 22px;
  border: none;
  border-radius: var(--liquid-radius-pill, 999px);
  background: var(--liquid-text-primary, #1d1d1f);
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity var(--duration-fast, 180ms) ease;
}

.pd-modal-error-retry:hover {
  opacity: 0.88;
}

.pd-modal-loading-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--liquid-text-tertiary, #8b9098);
  opacity: 0.5;
  animation: pd-modal-dot-pulse 1.1s ease-in-out infinite;
}

.pd-modal-loading-dot:nth-child(2) {
  animation-delay: 0.15s;
}

.pd-modal-loading-dot:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes pd-modal-dot-pulse {
  0%,
  100% {
    opacity: 0.35;
    transform: scale(0.85);
  }
  50% {
    opacity: 0.9;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pd-modal-loading-dot {
    animation: none;
  }
}
</style>
