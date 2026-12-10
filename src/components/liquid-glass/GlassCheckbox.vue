<template>
  <div
    ref="root"
    class="glass-checkbox"
    :class="{ 'is-ready': ready, 'is-disabled': disabled, 'is-aria-only': ariaOnly }"
  >
    <!--
      兜底形态：玻璃没起来（?glass=0 / 无 WebGL2 / 模块加载失败）。
      **输入框由本壳自己渲染**，调用方只提供文字（#label），所以不存在「兜底一套、
      玻璃一套」两份文案 —— 协议文案里有链接，重复一份迟早会漂。

      ⚠️ 这里刻意是 <span> 不是 <label>：登录/注册的宿主把整行已经写成了
      `<label class="agreement-checkbox">`，再嵌一层 <label> 就是非法嵌套
      （浏览器会提前闭合外层标签，命中区与转发行为都变得不可预测）。
      内层用 span 时，外层 label 的「点文字 → 转发给 input」照常生效，
      而宿主那边的行点击处理器会主动跳过（见 onCheckboxRowClick 的 input 守卫）。
    -->
    <span v-if="!ready" class="glass-checkbox__fallback">
      <input
        type="checkbox"
        class="glass-checkbox__input"
        :name="name"
        :checked="checked"
        :disabled="disabled"
        @change="onNativeChange"
      />
      <span v-if="$slots.label" class="glass-checkbox__text"><slot name="label" /></span>
    </span>

    <!-- 玻璃挂载点：空节点，永远 0×0，所以可见性按外层 root 量（同 GlassSwitch） -->
    <span ref="anchor" class="glass-checkbox__mount" aria-hidden="true" />

    <!-- 玻璃形态下文字由本壳渲染：点文字只切换勾选，点文字里的链接照常打开 -->
    <span v-if="ready && $slots.label" class="glass-checkbox__text" @click="onTextClick">
      <slot name="label" />
    </span>
  </div>
</template>

<script setup>
/**
 * 官方液态玻璃复选框（controls/Checkbox.tsx，MIT 逐字节原版）的 Vue 挂载壳。
 *
 * 与 GlassSwitch 同一套规矩：React 只在**真要用**时才加载；加载失败就静默回落到
 * 原生 `<input type="checkbox">`，语义与 v-model 都不变。
 *
 * 与 Switch 的一处刻意差别：`disabled` **不**阻止加载。开关的 disabled 形态在
 * 本仓只出现在「暂时点不了」的行，回落到 CSS 开关反而更一致；复选框的 disabled
 * 是官方支持的常态外观，跳过后会出现「同页两个灰掉的勾选框长得不一样」。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({
  checked: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  /**
   * 官方控件的配色档。**默认 light**：登录 / 注册两处宿主都是浅色卡，
   * 而官方 tokens 的主题判定是「最近一层 [data-theme]」，跟随页面会得到
   * 白底上的深色方块（2026-12-10 实测）。深色卡面请显式传 'dark'。
   */
  theme: { type: String, default: 'light' },
  size: { type: String, default: 'md' },
  shape: { type: String, default: 'rounded' },
  /** 勾选时的填充色（hex/rgb/色名，不能是 CSS 变量） */
  color: { type: String, default: undefined },
  /** 随表单提交的字段名 */
  name: { type: String, default: undefined },
  /** 给屏幕阅读器的名字；文案由调用方自己渲染时**必须**传，视觉上会隐藏 */
  label: { type: String, default: '' },
});
const emit = defineEmits(['change']);

const root = ref(null);
const anchor = ref(null);
const ready = ref(false);

/* label 只作可访问名：官方控件里它是**可见**文字，而本仓的文案（带链接）由调用方
   渲染在外层 —— 两处都可见就会重复一遍。所以有 label 时统一定义为「仅读屏」。 */
const ariaOnly = computed(() => !!props.label);

let host = null;
let reactRoot = null;
let element = null;
let disposed = false;

/** 把最新 props 画进 React（同类型 element ⇒ reconcile，动画不重来） */
const render = () => {
  if (!reactRoot || !element) return;
  const { createElement, Checkbox } = element;
  reactRoot.render(
    createElement(Checkbox, {
      checked: props.checked,
      disabled: props.disabled,
      theme: props.theme,
      size: props.size,
      shape: props.shape,
      color: props.color,
      name: props.name,
      label: props.label,
      onChange: (next) => emit('change', next),
    }),
  );
};

async function boot() {
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  host = anchor.value;
  if (!host) return;
  const rect = (root.value || host).getBoundingClientRect();
  if (!rect.width && !rect.height) return; // 真·未布局（隐藏 tab）不加载

  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/components/liquid-glass/controls/Checkbox'),
      import('react-dom/client'),
    ]);
    if (disposed) return;
    element = { createElement: React.createElement, Checkbox: mod.Checkbox };
    host.style.position = 'relative';
    const mountEl = document.createElement('span');
    mountEl.dataset.bohGlassCheckbox = '';
    mountEl.style.display = 'inline-flex';
    host.appendChild(mountEl);
    reactRoot = createRoot(mountEl);
    render();
    ready.value = true;
  } catch (error) {
    if (import.meta.env.DEV)
      console.warn('[glass-checkbox] 官方复选框未启用，保留原生勾选框', error);
  }
}

const toggle = () => {
  if (props.disabled) return;
  emit('change', !props.checked);
};

const onNativeChange = (event) => {
  emit('change', event.target.checked);
};

/** 点文字 = 切换；点文字里的链接/按钮 = 交给它们自己，不切换 */
const onTextClick = (event) => {
  if (event.target?.closest?.('a, button, input, select, textarea')) return;
  toggle();
};

onMounted(() => {
  void boot();
});

watch(
  () => [
    props.checked,
    props.disabled,
    props.size,
    props.shape,
    props.color,
    props.name,
    props.theme,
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
.glass-checkbox {
  display: inline-flex;
  align-items: flex-start;
  gap: 10px;
  flex-shrink: 0;
}

.glass-checkbox__mount {
  display: inline-flex;
  /* 官方 md 盒 22px，13px 文字首行盒 20.8px —— 各差 1px，视觉上对齐 */
  margin-top: -1px;
}

/* 盒高与官方 md（22px）对齐，文字基线才不会上下跳 */
.glass-checkbox__text {
  display: inline;
  cursor: pointer;
  user-select: none;
}

.glass-checkbox.is-disabled .glass-checkbox__text {
  cursor: not-allowed;
}

/* 兜底形态：原生勾选框对齐官方 22px 盒 */
.glass-checkbox__fallback {
  display: inline-flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
}

.glass-checkbox__input {
  width: 18px;
  height: 18px;
  margin: 1px 0 0;
  flex: 0 0 auto;
  accent-color: #3291ff;
  cursor: pointer;
}

.glass-checkbox__input:disabled {
  cursor: not-allowed;
}

/* 只作可访问名：视觉隐藏但保留在可访问树里（不是 display:none）。
   ⚠️ 必须限定在**官方控件那棵树**里（`[data-boh-glass-checkbox] label`）：
   兜底形态自己的根也是 <label class="glass-checkbox__fallback">，早年写成
   `:deep(label)` 会连它一起隐藏 ⇒ 根节点量出 0×0 ⇒ 可见性闸门判「未布局」
   ⇒ React 永远不加载（2026-12-10 实测：页面上的勾选框整颗消失）。 */
.glass-checkbox.is-aria-only :deep([data-boh-glass-checkbox] label) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
</style>
