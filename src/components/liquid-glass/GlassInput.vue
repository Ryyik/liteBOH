<template>
  <span ref="root" class="glass-input" :class="{ 'is-ready': ready }">
    <slot v-if="!ready">
      <span class="glass-input__fallback">
        <svg
          v-if="icon === 'search'"
          class="glass-input__fallback-icon"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="1.8" />
          <path
            d="M20 20l-3.5-3.5"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
        <input
          class="glass-input__fallback-field"
          :type="type"
          :value="modelValue"
          :placeholder="placeholder"
          :aria-label="ariaLabel"
          :name="name || undefined"
          :maxlength="maxlength || undefined"
          :disabled="disabled"
          :readonly="readOnly"
          :required="required"
          :autocomplete="autocomplete || undefined"
          :inputmode="inputMode || undefined"
          :enterkeyhint="enterKeyHint || undefined"
          @input="onFallbackInput"
        />
        <button
          v-if="clearable && modelValue && !disabled && !readOnly"
          type="button"
          class="glass-input__fallback-clear"
          :aria-label="clearLabel"
          @click="clearFallback"
        >
          ×
        </button>
      </span>
    </slot>
    <span ref="anchor" class="glass-input__mount" />
  </span>
</template>

<script setup>
/**
 * 官方 GlassInput（液态玻璃输入框 + 液滴清除按钮）的 Vue 挂载壳。
 * 回退：?glass=0 / 加载失败时保留原生输入与清除按钮。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  modelValue: { type: String, default: '' },
  type: { type: String, default: 'text' },
  placeholder: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  icon: { type: String, default: '' },
  clearable: { type: Boolean, default: true },
  clearLabel: { type: String, default: '清除' },
  size: { type: String, default: 'md' },
  name: { type: String, default: '' },
  maxlength: { type: [String, Number], default: null },
  disabled: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  required: { type: Boolean, default: false },
  autocomplete: { type: String, default: '' },
  inputMode: { type: String, default: '' },
  enterKeyHint: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'change']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

const onFallbackInput = (event) => {
  const next = event.target.value;
  emit('update:modelValue', next);
  emit('change', next);
};

const clearFallback = () => {
  emit('update:modelValue', '');
  emit('change', '');
};

const searchIcon = (h) =>
  h(
    'svg',
    { viewBox: '0 0 24 24', fill: 'none', width: 16, height: 16, 'aria-hidden': true },
    h('circle', { cx: 11, cy: 11, r: 7, stroke: 'currentColor', strokeWidth: 1.8 }),
    h('path', {
      d: 'M20 20l-3.5-3.5',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
    }),
  );

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Input } = element;
  const nodeProps = {
    size: props.size,
    clearable: props.clearable,
    clearLabel: props.clearLabel,
    value: props.modelValue ?? '',
    onValueChange: (next) => {
      const value = next ?? '';
      emit('update:modelValue', value);
      emit('change', value);
    },
    type: props.type,
    placeholder: props.placeholder,
    disabled: props.disabled,
    readOnly: props.readOnly,
    required: props.required,
    name: props.name || undefined,
    maxLength: props.maxlength ?? undefined,
    autoComplete: props.autocomplete || undefined,
    inputMode: props.inputMode || undefined,
    enterKeyHint: props.enterKeyHint || undefined,
    'aria-label': props.ariaLabel || undefined,
    className: 'boh-glass-input',
  };
  if (props.icon === 'search') nodeProps.start = searchIcon(h);
  reactRoot.render(h(Input, nodeProps));
};

async function boot() {
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  const host = anchor.value;
  if (!host) return;
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/glass-input'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = { createElement: React.createElement, Input: mod.GlassInput };
    host.style.display = 'inline-flex';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassInput = '';
    mountEl.style.display = 'inline-flex';
    mountEl.style.width = '100%';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[glass-input] 官方输入框未启用，保留原生输入', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [
    props.modelValue,
    props.type,
    props.placeholder,
    props.ariaLabel,
    props.icon,
    props.clearable,
    props.clearLabel,
    props.disabled,
    props.readOnly,
    props.required,
    props.name,
    props.maxlength,
    props.autocomplete,
    props.inputMode,
    props.enterKeyHint,
    themeRef.value,
  ],
  () => render(),
);

onBeforeUnmount(() => {
  disposed = true;
  reactRoot?.unmount();
  reactRoot = null;
  element = null;
  ready.value = false;
});
</script>

<style scoped>
.glass-input {
  display: inline-flex;
  width: 100%;
  min-width: 0;
}

.glass-input__mount {
  display: inline-flex;
  width: 100%;
  line-height: 0;
}

.glass-input :deep(.boh-glass-input) {
  width: 100%;
  max-width: 100%;
}

.glass-input__fallback {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border: 1px solid var(--liquid-border);
  border-radius: 999px;
  background: var(--liquid-bg-strong);
  color: var(--liquid-text-primary);
  box-sizing: border-box;
}

.glass-input__fallback-icon {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--liquid-text-tertiary);
}

.glass-input__fallback-field {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
}

.glass-input__fallback-field::placeholder {
  color: var(--liquid-text-tertiary);
}

.glass-input__fallback-clear {
  width: 22px;
  height: 22px;
  flex: none;
  border: 0;
  border-radius: 50%;
  background: var(--liquid-bg-nested);
  color: var(--liquid-text-secondary);
  cursor: pointer;
}
</style>
