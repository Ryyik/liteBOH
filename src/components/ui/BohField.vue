<script setup>
import { computed, ref, useAttrs } from 'vue';

/**
 * BohField — 全站唯一文本输入/文本域面（plans/045 C2a，2026-11-28）
 *
 * 收编五套字段组的公共视觉：玻璃底 + accent 聚焦环 + 错误态 + 禁用态。
 * `.gs-input`（settings-glass）是其中最完整的一版（图标槽 / 动作槽 / label），
 * 本组件把它的面统一成 token 驱动的 kit 档，`gs-*` 域内宿主继续吃域层。
 *
 * 形态一体：
 *   · 文本输入（默认）/ 多行文本域（`multiline` + rows）
 *   · `label` 在上、`error` 在下（错误态 = danger 边 + 字）
 *   · 图标与动作走插槽（#icon / #action），宽度由宿主布局管
 *
 * v-model 走 modelValue；默认档 class/style 留壳，其余 attrs 落原生 control；
 * preserve 档没有壳，全部 attrs 落原生根元素。
 */
defineOptions({ inheritAttrs: false });

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  /** 多行文本域（textarea） */
  multiline: { type: Boolean, default: false },
  /** 渐进迁移档：原生 input/textarea 直接做根，宿主 class/attrs 与视觉原样保留 */
  preserve: { type: Boolean, default: false },
  /** textarea 行数（仅 multiline） */
  rows: { type: Number, default: 4 },
  label: { type: String, default: '' },
  /** 错误文案：非空即错误态（danger 边 + 错误字） */
  error: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  /** 无障碍名（无 label 时必传） */
  ariaLabel: { type: String, default: '' },
});

const emit = defineEmits(['update:modelValue']);

const attrs = useAttrs();

/* ⚠️ 关闭隐式 attrs fallthrough，由模板显式绑定到原生根或默认壳；否则 preserve 根会
   在内部 handler 之后再触发一次宿主 onInput。onInput 从 v-bind 集合里剥出来，统一由
   内部 handler 手动转发；其余 attrs 按形态只落一个节点。 */
const passthroughAttrs = computed(() => {
  const { onInput: _hostInput, ...rest } = attrs;
  return rest;
});
const hostOnInput = attrs.onInput;

const rootAttrs = computed(() =>
  props.preserve ? passthroughAttrs.value : { class: attrs.class, style: attrs.style },
);

const controlAttrs = computed(() => {
  if (props.preserve) return {};
  const { class: _class, style: _style, ...rest } = passthroughAttrs.value;
  return rest;
});

/** 宿主需要聚焦/光标操作时拿真正的 input/textarea 元素（CheckoutSheet 粘贴流程） */
const controlRef = ref(null);
defineExpose({ controlRef });
const aria = computed(() => attrs['aria-label'] || props.ariaLabel || props.label || undefined);
const invalid = computed(() => Boolean(props.error));

const onInput = (event) => {
  // 先回写 v-model，宿主监听（如地址自动拆分）才能同步看到本次输入的新值。
  emit('update:modelValue', event.target.value);
  if (typeof hostOnInput === 'function') hostOnInput(event);
  else if (Array.isArray(hostOnInput)) hostOnInput.forEach((fn) => fn(event));
};
</script>

<template>
  <input
    v-if="preserve && !multiline"
    ref="controlRef"
    type="text"
    :value="String(modelValue)"
    :disabled="disabled"
    :aria-label="aria"
    :aria-invalid="invalid || undefined"
    v-bind="rootAttrs"
    @input="onInput"
  />
  <textarea
    v-else-if="preserve && multiline"
    ref="controlRef"
    :rows="rows"
    :value="String(modelValue)"
    :disabled="disabled"
    :aria-label="aria"
    :aria-invalid="invalid || undefined"
    v-bind="rootAttrs"
    @input="onInput"
  ></textarea>
  <label
    v-else
    class="boh-field"
    :class="{ 'is-invalid': invalid, 'is-disabled': disabled }"
    v-bind="rootAttrs"
  >
    <span v-if="label" class="boh-field__label">{{ label }}</span>
    <span class="boh-field__wrap">
      <span v-if="$slots.icon" class="boh-field__icon"><slot name="icon" /></span>
      <textarea
        v-if="multiline"
        ref="controlRef"
        class="boh-field__control boh-field__control--area"
        :rows="rows"
        :value="String(modelValue)"
        :disabled="disabled"
        :aria-label="aria"
        :aria-invalid="invalid || undefined"
        v-bind="controlAttrs"
        @input="onInput"
      ></textarea>
      <input
        v-else
        ref="controlRef"
        class="boh-field__control"
        type="text"
        :value="String(modelValue)"
        :disabled="disabled"
        :aria-label="aria"
        :aria-invalid="invalid || undefined"
        v-bind="controlAttrs"
        @input="onInput"
      />
      <span v-if="$slots.action" class="boh-field__action"><slot name="action" /></span>
    </span>
    <span v-if="error" class="boh-field__error">{{ error }}</span>
  </label>
</template>

<style scoped>
.boh-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.boh-field__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--boh-text-secondary, #6e6e73);
}

.boh-field__wrap {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
}

.boh-field__icon,
.boh-field__action {
  position: absolute;
  display: inline-flex;
  align-items: center;
  color: var(--boh-text-tertiary, #86868b);
  pointer-events: none;
}

.boh-field__icon {
  left: 12px;
}

.boh-field__action {
  right: 10px;
  pointer-events: auto;
}

.boh-field__control {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  border-radius: 12px;
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
  color: var(--liquid-text-primary, #1d1d1f);
  font: inherit;
  font-size: 14px;
  outline: none;
  transition:
    border-color var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-fast) var(--ease-out);
}

.boh-field__icon ~ .boh-field__control {
  padding-left: 36px;
}

.boh-field__control--area {
  resize: vertical;
  min-height: 88px;
  line-height: 1.55;
}

/* 聚焦环：accent（045 §2 口径「accent 聚焦环」） */
.boh-field__control:focus {
  border-color: var(--boh-accent);
  box-shadow: 0 0 0 3px var(--boh-accent-soft);
}

/* 错误态 */
.boh-field.is-invalid .boh-field__control {
  border-color: var(--boh-danger);
}

.boh-field.is-invalid .boh-field__control:focus {
  box-shadow: 0 0 0 3px var(--boh-danger-soft);
}

.boh-field__error {
  font-size: 12px;
  color: var(--boh-danger);
}

.boh-field.is-disabled .boh-field__control {
  opacity: 0.55;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .boh-field__control {
    transition-duration: 0s;
  }
}
</style>
