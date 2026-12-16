<template>
  <span ref="root" class="glass-segmented" :class="{ 'is-ready': ready }">
    <!-- 兜底形态：玻璃没起来（?glass=0 / 无 WebGL2 / 模块加载失败）时，宿主原来的
         自绘分段（滑动 thumb）原样渲染 —— 那段测量代码是它的，不是这里的职责 -->
    <slot v-if="!ready" />
    <span ref="anchor" class="glass-segmented__mount" />
  </span>
</template>

<script setup>
/**
 * 官方液态玻璃分段（GlassButtonGroup 当分段用，MIT 逐字节原版）的 Vue 挂载壳。
 *
 * 两条与 GlassActionsMenu / GlassSwitch 相同的规矩：React 只在真要用时才加载；
 * 失败静默回落到插槽里的原实现。
 *
 * ⚠️ 官方 GlassButtonGroup 本体是**工具栏**（一排动作，没有选中态）—— 这里把它当
 * 分段控件用：选中项由本壳加 `.boh-seg-active` 类并翻 aria-pressed，样式由本壳的
 * scoped 规则给出（utilities 在 layer 里，未分层规则天然压得过）。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  /**
   * [{ key | id, label }] —— 本仓的选项数组惯用 `{ id, label }`（Download.segments 等），
   * 这里两者都收：`o.key ?? o.id`。
   */
  options: { type: Array, required: true },
  modelValue: { type: String, default: '' },
  /** 官方档位：32 / 40 / 48px 高 */
  size: { type: String, default: 'md' },
  ariaLabel: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

const keyOf = (option) => option.key ?? option.id;

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, Group, Item } = element;
  const items = props.options.map((option) =>
    h(
      Item,
      {
        key: keyOf(option),
        className: ['segment-tab', keyOf(option) === props.modelValue ? 'boh-seg-active' : '']
          .filter(Boolean)
          .join(' '),
        'aria-pressed': String(keyOf(option) === props.modelValue),
        onClick: () => emit('update:modelValue', keyOf(option)),
      },
      option.label,
    ),
  );
  /* material='clear'：白底页面上 tinted（白玻璃）会隐形，clear 自带发丝线 + 磨砂，
     与原 `.liquid-glass--pill` 的观感衔接。 */
  reactRoot.render(
    h(
      Group,
      { size: props.size, material: 'clear', 'aria-label': props.ariaLabel || undefined },
      items,
    ),
  );
};

async function boot() {
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  const host = anchor.value;
  if (!host) return;
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) return; // 真·未布局（隐藏面板）不加载

  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/glass-button-group'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = {
      createElement: React.createElement,
      Group: mod.GlassButtonGroup,
      Item: mod.GlassButtonGroupItem,
    };
    host.style.display = 'inline-flex';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassSegmented = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[glass-segmented] 官方分段未启用，保留原实现', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [props.modelValue, props.options, props.size, themeRef.value],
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
.glass-segmented {
  display: inline-flex;
}

/* 全局 `button { background:none; border:none }`（src/style.css，未分层）会压掉
   utilities 里的内距 —— 官方 items 的 px-3.5 在白底上实测被清成 0，两个标签挤在一起。
   utilities 在 layer 里赢不了未分层规则，所以这里按官方 md 档的值显式还原（14px / 8px）。 */
.glass-segmented :deep(button) {
  padding: 0 14px;
  gap: 8px;
}

/* 选中项：工具栏本身没有选中态，这里给一层玻璃底上的反白。
   官方 items 自带 rounded-full + 半透明高亮，这里只补「选中」这一层。 */
.glass-segmented :deep(.boh-seg-active) {
  background: color-mix(in srgb, var(--boh-accent, #0071e3) 14%, transparent);
  color: var(--boh-accent, #0071e3);
  font-weight: 700;
}
</style>
