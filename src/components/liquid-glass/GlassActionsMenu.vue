<template>
  <span ref="root" class="glass-actions-menu" :class="{ 'is-ready': ready }">
    <!-- 兜底形态：玻璃没起来（?glass=0 / 无 WebGL2 / 模块加载失败）时，宿主原来的
         「三点 + Teleport 面板」原样渲染 —— 定位/关闭逻辑照旧，不是这里的职责 -->
    <slot v-if="!ready" />
    <span ref="anchor" class="glass-actions-menu__mount" aria-hidden="true" />
  </span>
</template>

<script setup>
/**
 * 官方液态玻璃下拉菜单（glass-dropdown-menu.tsx，MIT 逐字节原版）的 Vue 挂载壳。
 *
 * 与 GlassSwitch / GlassLensSurface 同一套规矩：React 只在真要用时才加载；
 * 失败静默回落到插槽里的原实现。菜单条目由 `items` 描述（key / label / danger /
 * disabled），选中后 emit('select', key) —— 与 CardActionsMenu 的老契约完全一致，
 * 所以换内核不动任何调用方。
 *
 * 体积：新增的只有 glass-popup.tsx + glass-dropdown-menu.tsx 两个文件，
 * 且只在第一次真的打开菜单的页面上才加载（engine / dom-snapshot / glass-layer 已在仓）。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  /** [{ key, label, danger?, disabled? }] */
  items: { type: Array, required: true },
  /** 触发钮的可访问名（原实现的 aria-label） */
  triggerLabel: { type: String, default: '更多操作' },
});
const emit = defineEmits(['select']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);
const themeRef = useGlassControlTheme();

let reactRoot = null;
let element = null;
let disposed = false;

const render = () => {
  if (!reactRoot || !element) return;
  const { createElement: h, DropdownMenu } = element;
  const items = props.items.map((item) =>
    h(
      DropdownMenu.Item,
      {
        key: item.key,
        disabled: !!item.disabled,
        destructive: !!item.danger,
        onSelect: () => emit('select', item.key),
      },
      item.label,
    ),
  );
  reactRoot.render(
    h(
      DropdownMenu.Root,
      null,
      h(
        DropdownMenu.Trigger,
        { className: 'boh-glass-menu-trigger', 'aria-label': props.triggerLabel },
        '⋯',
      ),
      h(DropdownMenu.Content, { align: 'end' }, items),
    ),
  );
};

async function boot() {
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  const host = anchor.value;
  if (!host) return;
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) return; // 真·未布局（卡片不在视口/隐藏 tab）不加载

  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/glass-dropdown-menu'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = {
      createElement: React.createElement,
      DropdownMenu: {
        Root: mod.GlassDropdownMenu,
        Trigger: mod.GlassDropdownMenuTrigger,
        Content: mod.GlassDropdownMenuContent,
        Item: mod.GlassDropdownMenuItem,
      },
    };
    host.style.display = 'inline-flex';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassMenu = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[glass-actions-menu] 官方菜单未启用，保留原实现', error);
  }
}

onMounted(() => {
  void boot();
});

watch(
  () => [props.items, props.triggerLabel, themeRef.value],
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
.glass-actions-menu {
  display: inline-flex;
}

/* 卡片里的「⋯」：官方触发钮默认是 40px 高的胶囊，在卡底操作栏里太大。
   utilities 在 layer(utilities)，这里的未分层规则天然压得过它。
   2026-12-12：再压扁一档（30 → 26）—— 玻璃画布 bleed 会让它看起来像一颗球，
   在卡底一排图标里偏重；扁一点后更接近旁边的操作图标重量。 */
.glass-actions-menu :deep(.boh-glass-menu-trigger) {
  height: 26px;
  padding: 0 10px;
  border: none;
  background: none;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 1px;
  color: var(--appl-text-3);
}

.glass-actions-menu :deep(.boh-glass-menu-trigger:hover) {
  background: var(--appl-subtle);
}
</style>
