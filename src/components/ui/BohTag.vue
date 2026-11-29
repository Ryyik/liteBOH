<script setup>
import { computed } from 'vue';

/**
 * BohTag — 全站唯一语义标签/徽标/筛选胶囊（plans/045 C4a，2026-11-28）
 *
 * 收编的是各页 ≥9 套手写 tag/badge/chip（普查：header-tag / x-filter-chip /
 * unread-badge / tile-mood-badge / post-location-tag / filter-chip /
 * toolbar-tag-chip / tag-item / tag / search-history-chip / imgedit-chip …）。
 * 五类语义直接吃阶段 0 铺好的语义层（--boh-*-soft），**选中态走 accent**——
 * 那两层 token 当初就是为这个组件铺的（plans/045 阶段 0）。
 *
 * 三种形态一体：
 *   · 静态徽标（默认）—— `<BohTag tone="success">已寄出</BohTag>`
 *   · 可点筛选胶囊 —— `interactive` + `selected`（accent 实底，045 §2 口径）
 *   · 可关闭 —— `closable` + @close（搜索历史、已选筛选）
 *
 * ⚠️ 尚未全量迁宿主（C4b 按域分小批）；已收编的宿主见 tests/unit/boh-ui-kit.test.js
 *    的接线守卫，别在这里口头承诺。
 */
const props = defineProps({
  /** 语义五类（neutral = 无语义灰） */
  tone: {
    type: String,
    default: 'neutral',
    validator: (v) => ['neutral', 'success', 'warning', 'danger', 'info'].includes(v),
  },
  /** 可点筛选胶囊：点击切换 selected（accent 实底） */
  interactive: { type: Boolean, default: false },
  /** 选中态（interactive 时生效，accent 实底） */
  selected: { type: Boolean, default: false },
  /** 显示关闭钮（closable 时可点，emit close） */
  closable: { type: Boolean, default: false },
  /** md = 22px 胶囊（正文行内）；sm = 20px（徽标/计数） */
  size: { type: String, default: 'md', validator: (v) => ['sm', 'md'].includes(v) },
  label: { type: String, default: '' },
});

const emit = defineEmits(['click', 'close']);

const rootTag = computed(() => (props.interactive && !props.closable ? 'button' : 'span'));
</script>

<template>
  <component
    :is="rootTag"
    class="boh-tag"
    :class="[
      `boh-tag--${tone}`,
      `boh-tag--${size}`,
      { 'is-selected': interactive && selected, 'is-interactive': interactive },
    ]"
    :type="rootTag === 'button' ? 'button' : undefined"
    :aria-pressed="interactive && !closable ? String(selected) : undefined"
    @click="interactive && !closable && emit('click', $event)"
  >
    <button
      v-if="interactive && closable"
      type="button"
      class="boh-tag__action"
      :aria-pressed="String(selected)"
      @click="emit('click', $event)"
    >
      <span class="boh-tag__label"
        ><slot>{{ label }}</slot></span
      >
    </button>
    <span v-else class="boh-tag__label"
      ><slot>{{ label }}</slot></span
    >
    <button
      v-if="closable"
      type="button"
      class="boh-tag__close"
      aria-label="移除"
      @click.stop="emit('close', $event)"
    >
      <svg
        viewBox="0 0 24 24"
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  </component>
</template>

<style scoped>
.boh-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--liquid-radius-pill, 999px);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  line-height: 1;
  white-space: nowrap;
  cursor: default;
}

.boh-tag--sm {
  padding: 0 8px;
  font-size: 11px;
  gap: 4px;
}

/* closable + interactive：主操作与关闭钮是兄弟按钮，根只负责视觉壳。 */
.boh-tag__action {
  display: flex;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.boh-tag__label {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── 五类语义：soft 底 + 语义色字（阶段 0 语义层就是这个组件的料） ── */
.boh-tag--neutral {
  background: var(--boh-bg-secondary, #f5f5f7);
  color: var(--boh-text-secondary, #6e6e73);
}

.boh-tag--success {
  background: var(--boh-success-soft);
  color: var(--boh-success);
}

.boh-tag--warning {
  background: var(--boh-warning-soft);
  color: var(--boh-warning);
}

.boh-tag--danger {
  background: var(--boh-danger-soft);
  color: var(--boh-danger);
}

.boh-tag--info {
  background: var(--boh-info-soft);
  color: var(--boh-info);
}

/* ── 可点筛选胶囊：光标 + hover；选中走 accent 实底（045 §2 口径） ── */
.boh-tag.is-interactive {
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);
}

.boh-tag.is-interactive.is-selected {
  background: var(--boh-accent);
  color: #ffffff;
}

.boh-tag--sm.is-interactive.is-selected {
  color: #ffffff;
}

/* ── 关闭钮：命中区 16px 起（触屏下限），色随宿主 ── */
.boh-tag__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-right: -4px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.boh-tag__close:hover {
  background: color-mix(in srgb, currentColor 14%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  .boh-tag.is-interactive {
    transition-duration: 0s;
  }
}
</style>
