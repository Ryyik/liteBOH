<template>
  <span
    ref="root"
    class="glass-select"
    :class="{ 'is-ready': ready, 'is-disabled': disabled }"
    @click="onRootClick"
  >
    <slot v-if="!ready">
      <select
        class="glass-select__fallback"
        :value="modelValue"
        :disabled="disabled"
        :aria-label="ariaLabel || label || undefined"
        :name="name || undefined"
        @change="onFallbackChange"
      >
        <option v-if="placeholder" value="" disabled>{{ placeholder }}</option>
        <option
          v-for="option in options"
          :key="String(option.value)"
          :value="option.value"
          :disabled="!!option.disabled"
        >
          {{ option.label }}
        </option>
      </select>
    </slot>
    <span ref="anchor" class="glass-select__mount" />
  </span>
</template>

<script setup>
/**
 * 官方 GlassSelect（液态玻璃下拉选择）的 Vue 挂载壳。
 * 回退：?glass=0 / 加载失败时渲染原生 select，值格式与各调用方保持一致。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  options: { type: Array, required: true },
  label: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  placeholder: { type: String, default: '请选择' },
  disabled: { type: Boolean, default: false },
  name: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'change']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

/* 弹层节点渲染在 React 根内；宿主常把控件包在 <label class="field"> 里，
   点击选项会触发 label 的原生转发点击、重新点开触发器（列表永远关不掉）。
   官方组件处理完事件后在这里拦下 label 激活。 */
const onRootClick = (event) => {
  if (!ready.value) return;
  event.stopPropagation();
  event.preventDefault();
};

const onFallbackChange = (event) => {
  const next = event.target.value;
  emit('update:modelValue', next);
  emit('change', next);
};

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Select } = element;
  const value =
    props.modelValue === '' || props.modelValue === undefined ? null : String(props.modelValue);
  reactRoot.render(
    h(Select, {
      label: props.label || '',
      options: props.options.map((option) => ({
        value: String(option.value),
        label: option.label,
        disabled: !!option.disabled,
      })),
      value,
      onValueChange: (next) => {
        const out = next ?? '';
        emit('update:modelValue', out);
        emit('change', out);
      },
      placeholder: props.placeholder || undefined,
      disabled: props.disabled,
      name: props.name || undefined,
      className: 'boh-glass-select',
    }),
  );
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
      import('@/components/liquid-glass/glass-select'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = { createElement: React.createElement, Select: mod.GlassSelect };
    host.style.display = 'block';
    host.style.width = '100%';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassSelect = '';
    mountEl.style.display = 'block';
    mountEl.style.width = '100%';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV)
      console.warn('[glass-select] 官方选择框未启用，保留原生 select', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [
    props.modelValue,
    props.options,
    props.label,
    props.placeholder,
    props.disabled,
    themeRef.value,
  ],
  () => render(),
  { deep: true },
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
.glass-select {
  display: block;
  width: 100%;
  min-width: 0;
}

.glass-select__mount {
  display: block;
  width: 100%;
  line-height: 0;
}

.glass-select :deep(.boh-glass-select) {
  width: 100%;
  gap: 0;
}

/* 宿主表单已有自己的 label，内层官方 label 不再重复占位 */
.glass-select :deep(.boh-glass-select > label) {
  display: none;
}

.glass-select :deep(.boh-glass-select button) {
  min-height: 40px;
  height: 40px;
  padding: 0 12px;
  border-radius: 12px;
  font-size: 14px;
}

.glass-select__fallback {
  width: 100%;
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid var(--liquid-border);
  border-radius: 12px;
  background: var(--liquid-bg-strong);
  color: var(--liquid-text-primary);
  font: inherit;
  font-size: 14px;
  box-sizing: border-box;
}

.glass-select.is-disabled .glass-select__fallback {
  opacity: 0.55;
}
</style>
