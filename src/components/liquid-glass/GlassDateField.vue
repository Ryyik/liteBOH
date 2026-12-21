<template>
  <span ref="root" class="glass-date-field" :class="{ 'is-open': open, 'is-disabled': disabled }">
    <button
      type="button"
      class="glass-date-field__trigger"
      :disabled="disabled"
      :aria-expanded="open"
      :aria-label="ariaLabel || placeholder"
      @click="toggle"
    >
      <svg class="glass-date-field__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect
          x="3.5"
          y="5"
          width="17"
          height="15"
          rx="3"
          stroke="currentColor"
          stroke-width="1.7"
        />
        <path
          d="M3.5 9.5h17M8 3.5V6M16 3.5V6"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
        />
      </svg>
      <span class="glass-date-field__value" :class="{ 'is-placeholder': !modelValue }">{{
        display
      }}</span>
      <svg class="glass-date-field__chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M7 10l5 5 5-5"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>

    <BohModal
      :model-value="open"
      :title="title || placeholder"
      max-width="420px"
      @update:model-value="onOpenChange"
    >
      <div class="gdf-reel-wrap" :class="{ 'is-month-day': isMonthDay }">
        <GlassDateReel
          :key="reelMode + (isMonthDay ? '-month-day' : '')"
          v-model="draft"
          :mode="reelMode"
          :min="reelMin"
          :max="reelMax"
          :hour-cycle="hourCycle"
          :locale="locale"
          :minute-step="minuteStep"
          :intro="true"
          :aria-label="ariaLabel || placeholder"
        />
      </div>
      <template #footer>
        <button
          v-if="clearable"
          type="button"
          class="gdf-btn gdf-btn--ghost gdf-btn--clear"
          @click="clear"
        >
          清除
        </button>
        <button type="button" class="gdf-btn" @click="close">取消</button>
        <button type="button" class="gdf-btn gdf-btn--primary" @click="confirm">确定</button>
      </template>
    </BohModal>
  </span>
</template>

<script setup>
/**
 * 紧凑日期/时间选择字段：触发器 + BohModal 弹层 + 官方 GlassDateReel 滚轮。
 * 轮盘本体 242px 高，直接塞进表单会撑坏布局，所以在外层做弹层面板。
 */
import { computed, ref, watch } from 'vue';
import BohModal from '@/components/ui/BohModal.vue';
import GlassDateReel from '@/components/liquid-glass/GlassDateReel.vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  /** 'date' | 'datetime' | 'time'；'month-day' = 只要月/日（生日，对外值 MM-DD） */
  mode: { type: String, default: 'date' },
  placeholder: { type: String, default: '选择日期' },
  title: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  min: { type: String, default: '' },
  max: { type: String, default: '' },
  hourCycle: { type: Number, default: null },
  locale: { type: String, default: 'zh-CN' },
  minuteStep: { type: Number, default: 5 },
  disabled: { type: Boolean, default: false },
  clearable: { type: Boolean, default: true },
});
const emit = defineEmits(['update:modelValue', 'change']);

const open = ref(false);
/** 滚轮内部值（带年份的完整 ISO；month-day 模式用哨兵闰年承载，确认时再剥掉） */
const draft = ref('');

/* 月-日模式（生日）：官方滚轮没有「无年份」档，这里固定用闰年 2000（可选中 2 月 29 日）
   作为哨兵年，再经 CSS 隐藏年份列。对外值保持 MM-DD，不让哨兵年泄进调用方数据。 */
const MONTH_DAY_YEAR = '2000';
const isMonthDay = computed(() => props.mode === 'month-day');
const reelMode = computed(() => (isMonthDay.value ? 'date' : props.mode));
const reelMin = computed(() => (isMonthDay.value ? `${MONTH_DAY_YEAR}-01-01` : props.min));
const reelMax = computed(() => (isMonthDay.value ? `${MONTH_DAY_YEAR}-12-31` : props.max));

const pad = (n) => String(n).padStart(2, '0');

const splitMonthDay = (value) => {
  const parts = String(value || '').split('-');
  if (parts.length === 3) return { m: Number(parts[1]), d: Number(parts[2]) };
  if (parts.length === 2) return { m: Number(parts[0]), d: Number(parts[1]) };
  return { m: 0, d: 0 };
};

const toReelValue = (value) => {
  if (!isMonthDay.value) return value || '';
  const { m, d } = splitMonthDay(value);
  if (!m || !d) return '';
  return `${MONTH_DAY_YEAR}-${pad(m)}-${pad(d)}`;
};

const fromReelValue = (value) => {
  if (!isMonthDay.value) return value || '';
  const { m, d } = splitMonthDay(value);
  if (!m || !d) return '';
  return `${pad(m)}-${pad(d)}`;
};

const nowValue = () => {
  const d = new Date();
  if (props.mode === 'month-day') {
    return `${MONTH_DAY_YEAR}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  if (props.mode !== 'date') {
    const step = props.minuteStep || 1;
    d.setMinutes(Math.round(d.getMinutes() / step) * step, 0, 0);
  }
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (props.mode === 'date') return date;
  if (props.mode === 'time') return time;
  return `${date}T${time}`;
};

const format = (value) => {
  if (!value) return '';
  if (isMonthDay.value) {
    const { m, d } = splitMonthDay(value);
    return m && d ? `${m}月${d}日` : value;
  }
  if (props.mode === 'time') return value;
  const [datePart, timePart] = value.split('T');
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return value;
  const dateLabel = `${y}年${Number(m)}月${Number(d)}日`;
  return timePart ? `${dateLabel} ${timePart.slice(0, 5)}` : dateLabel;
};

const display = computed(() => format(props.modelValue) || props.placeholder);

const syncDraft = () => {
  draft.value = toReelValue(props.modelValue) || nowValue();
};

const toggle = () => {
  if (props.disabled) return;
  if (open.value) return close();
  syncDraft();
  open.value = true;
};

const close = () => {
  open.value = false;
};

const onOpenChange = (next) => {
  if (!next) close();
};

const confirm = () => {
  const next = fromReelValue(draft.value || '');
  emit('update:modelValue', next);
  emit('change', next);
  close();
};

const clear = () => {
  draft.value = '';
  emit('update:modelValue', '');
  emit('change', '');
  close();
};

watch(
  () => props.modelValue,
  () => {
    if (open.value) syncDraft();
  },
);
</script>

<style scoped>
.glass-date-field {
  display: block;
  width: 100%;
  min-width: 0;
}

.glass-date-field__trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid var(--liquid-border, rgba(60, 60, 67, 0.18));
  border-radius: 12px;
  background: var(--liquid-bg-strong, var(--boh-bg-primary, #fff));
  color: var(--liquid-text-primary, var(--apple-text, #1d1d1f));
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease;
}

.glass-date-field__trigger:hover:not(:disabled) {
  border-color: var(--boh-accent, #0071e3);
}

.glass-date-field__trigger:focus-visible {
  outline: none;
  border-color: var(--boh-accent, #0071e3);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--boh-accent, #0071e3) 18%, transparent);
}

.glass-date-field.is-disabled .glass-date-field__trigger {
  opacity: 0.55;
  cursor: not-allowed;
}

.glass-date-field__icon,
.glass-date-field__chevron {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--liquid-text-tertiary, #86868b);
}

.glass-date-field__value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.glass-date-field__value.is-placeholder {
  color: var(--liquid-text-tertiary, #86868b);
}

.glass-date-field__chevron {
  transition: transform 160ms ease;
}

.glass-date-field.is-open .glass-date-field__chevron {
  transform: rotate(180deg);
}

.gdf-reel-wrap {
  display: flex;
  justify-content: center;
  padding: 4px 0 8px;
}

/* 月-日模式：年份列整列隐藏（滚轮仍持有哨兵闰年 2000，只负责让 compose 产出合法日期）。
   选择器带父级 .gdf-reel-wrap 是因为弹层被 BohModal Teleport 到 body，不能依赖外层 scoped。 */
.gdf-reel-wrap.is-month-day :deep([data-reel='year']) {
  display: none;
}

.gdf-btn {
  min-height: 36px;
  padding: 0 16px;
  border: 1px solid var(--liquid-border, rgba(60, 60, 67, 0.16));
  border-radius: 999px;
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.72));
  color: var(--liquid-text-primary, #1d1d1f);
  font: inherit;
  font-size: 14px;
  font-weight: 550;
  cursor: pointer;
}

.gdf-btn--ghost {
  border-color: transparent;
  background: transparent;
  color: var(--liquid-text-secondary, #515154);
}

.gdf-btn--clear {
  margin-right: auto;
}

.gdf-btn--primary {
  border-color: transparent;
  background: var(--boh-accent, #0071e3);
  color: #fff;
}

@media (prefers-reduced-motion: reduce) {
  .glass-date-field__trigger,
  .glass-date-field__chevron {
    transition: none;
  }
}
</style>
