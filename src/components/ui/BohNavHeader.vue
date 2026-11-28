<template>
  <header class="boh-nav-header" :class="{ 'boh-nav-header--embed': embed }">
    <div class="boh-nav-header-inner" :style="{ '--boh-nav-header-max-width': maxWidth }">
      <div v-if="showBack" class="boh-nav-header__back">
        <button
          class="boh-nav-header-back-btn"
          type="button"
          :aria-label="backLabel"
          @click="$emit('back', $event)"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            aria-hidden="true"
          >
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>
      </div>
      <h2 class="boh-nav-header__title">{{ title }}</h2>
      <div class="boh-nav-header__actions">
        <slot name="actions"></slot>
      </div>
    </div>
  </header>
</template>

<script setup>
/**
 * BohNavHeader — 全站唯一页头（plans/045 B2a，2026-11-28）
 *
 * 泛化自 UserCenterPageHeader（15 宿主的域组件）+ UserCenterBackButton（玻璃圆钮）。
 * 视觉逐项等值：CSS 变量钩子原样保留（--user-center-back-* / --user-center-page-header-height /
 * --boh-nav-header-max-width 兼容旧 --uch-max-width），宿主域既有的域级变量继续生效 ——
 * 域内宿主迁移是零视觉变化换名，域外宿主拿到同一套玻璃页头。
 *
 * `embed` 档：面板内嵌页头（56px / 44px 钮 / 17px 标题）——设置子页、抽屉、
 * portraitPage 弹层的头部条用它，与独立页面页头（76px）区分。
 *
 * ── 返程离场的职责划分（2026-11-28 定案，写死在这里防再争议）────────
 * 页面级返程已有唯一机制：plans/035 L3 的 `morph-layer.js` 克隆收缩（论坛 / 详情）
 * 与路由过渡（其余页面）。**本组件不再造第二套返程离场**——045 §0a 那行
 * 「返程离场（位移+淡出）」由上述页面级机制承担；组件只内置按压反馈
 * （下方 :active 的 translateX 位移，走 motion token）。morph 管理页接本组件
 * 时不会有任何双动画。
 */
defineProps({
  /** 页头标题（居中，与返回钮、动作区三栏网格） */
  title: { type: String, required: true },
  /** 返回钮无障碍名 */
  backLabel: { type: String, default: '返回' },
  showBack: { type: Boolean, default: true },
  /** 内容最大宽度；横屏 ≥900 全宽档与旧口径一致 */
  maxWidth: { type: String, default: '1400px' },
  /** 面板内嵌档（56px 紧凑条）：设置子页 / 抽屉 / 弹层头部用 */
  embed: { type: Boolean, default: false },
});

defineEmits(['back']);
</script>

<style scoped>
.boh-nav-header {
  position: relative;
  top: 0;
  width: 100%;
  min-height: var(--user-center-page-header-height, 76px);
  background: transparent;
}

.boh-nav-header--embed {
  min-height: 56px;
}

.boh-nav-header-inner {
  position: relative;
  z-index: 1;
  min-height: inherit;
  max-width: var(--boh-nav-header-max-width, 1400px);
  margin: 0 auto;
  padding: 0 clamp(18px, 4vw, 40px);
  display: grid;
  grid-template-columns: 52px 1fr 52px;
  align-items: center;
  box-sizing: border-box;
}

.boh-nav-header--embed .boh-nav-header-inner {
  grid-template-columns: 44px 1fr 44px;
  padding: 0 16px;
}

.boh-nav-header__back {
  justify-self: start;
  display: inline-flex;
  align-items: center;
}

.boh-nav-header__title {
  grid-column: 2;
  margin: 0;
  color: #08090b;
  font-size: clamp(18px, 2.3vw, 22px);
  line-height: 1.2;
  font-weight: 800;
  letter-spacing: 0;
  text-align: center;
  white-space: nowrap;
}

.boh-nav-header--embed .boh-nav-header__title {
  font-size: 17px;
}

.boh-nav-header__actions {
  justify-self: end;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

/* 玻璃圆返回钮：视觉与 UserCenterBackButton 逐项等值，变量钩子原样保留 */
.boh-nav-header-back-btn {
  width: var(--user-center-back-size, 48px);
  height: var(--user-center-back-size, 48px);
  padding: 0;
  border: 1px solid var(--user-center-back-border, rgba(255, 255, 255, 0.72));
  border-radius: 50%;
  background:
    radial-gradient(circle at 30% 22%, rgba(218, 255, 228, 0.82), transparent 34%),
    linear-gradient(145deg, rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.58));
  color: var(--user-center-back-color, #0f1419);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  box-shadow:
    0 18px 36px rgba(15, 23, 42, 0.1),
    0 8px 18px rgba(132, 204, 154, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  transition:
    box-shadow 0.2s ease,
    transform 0.2s ease,
    background 0.2s ease;
}

.boh-nav-header--embed .boh-nav-header-back-btn {
  width: 40px;
  height: 40px;
}

.boh-nav-header-back-btn:hover {
  transform: translateX(-1px) translateY(-1px);
  box-shadow:
    0 22px 42px rgba(15, 23, 42, 0.13),
    0 10px 22px rgba(132, 204, 154, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
}

/* 按压反馈：本组件唯一的「返程」相关动效（职责划分见文件头），位移向行进方向 */
.boh-nav-header-back-btn:active {
  transform: scale(0.94) translateX(-2px);
}

.boh-nav-header-back-btn:focus-visible {
  outline: 2px solid var(--user-center-back-focus-ring, rgba(0, 122, 255, 0.55));
  outline-offset: 2px;
}

.boh-nav-header-back-btn svg {
  width: 24px;
  height: 24px;
  filter: drop-shadow(0 1px 1px rgba(255, 255, 255, 0.45));
}

.boh-nav-header--embed .boh-nav-header-back-btn svg {
  width: 20px;
  height: 20px;
}

:global([data-theme='dark'] .boh-nav-header__title) {
  color: #ffffff;
}

:global([data-theme='dark'] .boh-nav-header-back-btn) {
  --user-center-back-color: #ffffff;
  --user-center-back-border: rgba(255, 255, 255, 0.14);
  --user-center-back-focus-ring: rgba(103, 162, 255, 0.7);
  background:
    radial-gradient(circle at 30% 22%, rgba(76, 125, 92, 0.45), transparent 34%),
    linear-gradient(145deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.68));
}

/* 横屏宽屏：取消窄屏 max-width，全宽布局（2026-09 IA 反馈） */
@media (orientation: landscape) and (min-width: 900px) {
  .boh-nav-header-inner {
    max-width: 100%;
  }
}

@media (max-width: 480px) {
  .boh-nav-header {
    top: 0;
    min-height: var(--user-center-page-header-height, 72px);
  }

  .boh-nav-header-inner {
    min-height: var(--user-center-page-header-height, 72px);
    padding: 0 20px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .boh-nav-header-back-btn {
    transition-duration: 0s;
  }
}
</style>
