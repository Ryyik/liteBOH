<script setup>
import { computed, useSlots } from 'vue';
import { ChevronRight } from 'lucide-vue-next';

/**
 * GroupedSettingList — 设置面板行列表的唯一实现（plans/045 C3a，2026-11-28）
 *
 * 收编 9 个设置面板各写一份的 `gs-group > gs-rows > gs-row` 手写列表
 * （ProfileSettingsPanel / AccountSecurityPanel / VersionPanel / ThemePanel /
 *   AvatarFramePanel / DataExportPanel / ShippingAddressPanel / NotificationSettings /
 *   AdminTabList 系）。
 *
 * ── 数据驱动 + 插槽逃生口 ──────────────────────────────────────────
 * 行 = { key, icon?, iconTone?, label, desc?, static?, value? }：
 *   · `icon` 传 lucide 组件引用（数据驱动不写字符串查表）；
 *   · `iconTone` 是 gs-icon 的色调档（blue / green / …，吃 settings-glass 既有变量）；
 *   · `static: true` 渲染为不可点的信息行（gs-row is-static，无 chevron）；
 *   · `danger: true` 注销级破坏行（gs-label-danger + gs-chevron-danger，settings-glass 既有档）；
 *   · 可点行的行尾 = `gs-side` 包 `#trailing` 插槽内容 + 内置 ChevronRight
 *     （账户/安全这类「点进去」行的统一尾件，settings-glass 的既有 anatomy）；
 *     静态行的 trailing 不包 gs-side（VersionPanel 的 vp-live 是裸元素）；
 *   · 行尾放开关 / 自定义控件 → 用 `#trailing="{ row }"` 作用域插槽
 *     （`v-if="row.key === 'xxx'"` 分支；开关继续用 SettingToggle，
 *      它的 click.stop 双触发坑已在自家文件头有实测注释）。
 *
 * ── 样式口径 ────────────────────────────────────────────────────────
 * 类名沿用 `gs-group / gs-rows / gs-row / gs-icon / gs-text / gs-label / gs-desc`
 * —— 视觉真源是 `UserSpace/styles/settings-glass.css`（九个面板全都加载它），
 * 本组件**不复制一份样式**，复制就是第二真源。非设置域要用请先评估是否该带那层。
 */
defineProps({
  /** [{ key, title?, rows: [{ key, icon?, iconTone?, label, desc?, static?, value? }] }] */
  groups: { type: Array, required: true },
});

const emit = defineEmits(['row-click']);

const slots = useSlots();
const hasTrailing = computed(() => Boolean(slots.trailing));

const rowTag = (row) => (row.static ? 'div' : 'button');
</script>

<template>
  <section v-for="group in groups" :key="group.key" class="gs-group">
    <h3 v-if="group.title" class="gs-group-title">{{ group.title }}</h3>
    <div class="gs-rows">
      <component
        :is="rowTag(row)"
        v-for="row in group.rows"
        :key="row.key"
        class="gs-row"
        :class="{ 'is-static': row.static }"
        :type="row.static ? undefined : 'button'"
        @click="!row.static && emit('row-click', row)"
      >
        <span v-if="row.icon" class="gs-icon" :class="row.iconTone ? `is-${row.iconTone}` : ''">
          <component :is="row.icon" :size="16" :stroke-width="2" aria-hidden="true" />
        </span>
        <span class="gs-text">
          <span class="gs-label" :class="{ 'gs-label-danger': row.danger }">{{ row.label }}</span>
          <span v-if="row.desc" class="gs-desc">{{ row.desc }}</span>
        </span>
        <span v-if="!row.static" class="gs-side">
          <slot v-if="hasTrailing" name="trailing" :row="row" />
          <ChevronRight
            class="gs-chevron"
            :class="{ 'gs-chevron-danger': row.danger }"
            :size="16"
            :stroke-width="2"
            aria-hidden="true"
          />
        </span>
        <slot v-else-if="hasTrailing" name="trailing" :row="row" />
      </component>
    </div>
  </section>
</template>

<style scoped>
/* 组件本身零视觉：gs-* 视觉真源在 UserSpace/styles/settings-glass.css，
   九个面板宿主全都加载它 —— 这里复制一份就是第二真源（禁止）。 */
/* 仅补一条本组件引入的结构类：组标题（旧面板各自手写 h3 的那行） */
.gs-group-title {
  margin: 0 0 8px;
  padding: 0 var(--gs-row-pad-x, 18px);
  font-size: 12px;
  font-weight: 700;
  color: var(--boh-text-tertiary, #86868b);
  letter-spacing: 0.02em;
}
</style>
