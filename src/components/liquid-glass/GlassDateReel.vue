<template>
  <span ref="root" class="glass-date-reel" :class="{ 'is-ready': ready }">
    <!-- 兜底：?glass=0 / 未加载完成 / 无 WebGL2 时保留原生日期输入 -->
    <slot v-if="!ready">
      <input
        class="glass-date-reel__fallback"
        :type="nativeType"
        :value="modelValue ?? ''"
        :min="min || undefined"
        :max="max || undefined"
        :disabled="disabled"
        :readonly="readOnly"
        :required="required"
        :name="name || undefined"
        @input="onFallbackInput"
      />
    </slot>
    <span ref="anchor" class="glass-date-reel__mount" />
  </span>
</template>

<script setup>
/**
 * 官方液态玻璃日期滚轮（glass-date-reel.tsx，MIT 逐字节原版）的 Vue 挂载壳。
 * 官方组件依赖 React + @ui-sdk/react/date-input + time-input，这里按需动态加载；
 * 失败或 ?glass=0 时静默回落到原生 input。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  mode: { type: String, default: 'date' },
  modelValue: { type: String, default: '' },
  defaultValue: { type: String, default: null },
  min: { type: String, default: '' },
  max: { type: String, default: '' },
  hourCycle: { type: Number, default: null },
  locale: { type: String, default: '' },
  minuteStep: { type: Number, default: 1 },
  intro: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  required: { type: Boolean, default: false },
  name: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  ariaLabelledby: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'change']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

const nativeType = () => {
  if (props.mode === 'datetime') return 'datetime-local';
  if (props.mode === 'time') return 'time';
  return 'date';
};

const normalize = (value) => (value === undefined || value === null || value === '' ? null : value);

const onFallbackInput = (event) => {
  const next = event.target.value || '';
  emit('update:modelValue', next);
  emit('change', next);
};

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Reel } = element;
  const value = normalize(props.modelValue);
  reactRoot.render(
    h(Reel, {
      mode: props.mode,
      value,
      defaultValue: props.defaultValue ?? undefined,
      min: props.min || undefined,
      max: props.max || undefined,
      hourCycle: props.hourCycle ?? undefined,
      locale: props.locale || undefined,
      minuteStep: props.minuteStep,
      intro: props.intro,
      disabled: props.disabled,
      readOnly: props.readOnly,
      required: props.required,
      name: props.name || undefined,
      'aria-label': props.ariaLabel || undefined,
      'aria-labelledby': props.ariaLabelledby || undefined,
      onValueChange: (next) => {
        const normalized = next ?? '';
        emit('update:modelValue', normalized);
        emit('change', normalized);
      },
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
      import('@/components/liquid-glass/glass-date-reel'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = {
      createElement: React.createElement,
      Reel: mod.GlassDateReel,
    };
    host.style.display = 'inline-flex';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassDateReel = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV)
      console.warn('[glass-date-reel] 官方日期滚轮未启用，保留原生输入', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [
    props.mode,
    props.modelValue,
    props.min,
    props.max,
    props.hourCycle,
    props.locale,
    props.minuteStep,
    props.intro,
    props.disabled,
    props.readOnly,
    props.required,
    props.name,
    props.ariaLabel,
    props.ariaLabelledby,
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
.glass-date-reel {
  display: inline-flex;
  min-width: 0;
}

.glass-date-reel__mount {
  display: inline-flex;
  line-height: 0;
}

.glass-date-reel__fallback {
  width: 100%;
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid var(--liquid-border, rgba(60, 60, 67, 0.18));
  border-radius: 10px;
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
  color: var(--apple-text, #1d1d1f);
  font: inherit;
  color-scheme: light dark;
}

.glass-date-reel :deep([data-reel]) {
  color: var(--apple-text, #1d1d1f);
}
</style>
