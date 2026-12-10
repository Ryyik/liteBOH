<template>
  <!--
    一行「内容 + 开关」。这里原来在 BolekSettingsPanel 里被复制了 12 遍（每份 23 行、
    三份 keydown 重复），而且每一份都是 `<div role="switch">` + 里面一枚**纯装饰**的 span ——
    行是交互元素、内部却画着一个长得像开关但不是开关的东西：读屏念两次、焦点只落在整行、
    真开关点不到。现在只有内层那一颗能交互。

    行**只负责**「布局 + 点击转发 + 开关」，左侧文案由调用方通过默认插槽给：
    面板的行文字类（标题 / 描述）是 scoped 样式，只作用于面板自己模板里的元素；插槽内容
    正好编译在面板作用域里 —— 换成 prop 传进来就会丢样式（2026-12-10 实测：标题与描述
    挤成一行、开关压字）。
  -->
  <div class="ai-settings-row clickable" :class="{ disabled }" @click="onRowClick">
    <slot />
    <div class="ai-settings-row-right" @click.stop>
      <GlassSwitch
        :checked="modelValue"
        :label="label"
        :disabled="disabled"
        :theme="theme"
        size="md"
        @change="onChange"
      >
        <!-- 玻璃没起来（?glass=0 / 无 WebGL2 / 加载失败）时的兜底：与原来同一颗 CSS 开关 -->
        <button
          type="button"
          class="ai-settings-switch"
          :class="{ enabled: modelValue }"
          role="switch"
          :aria-checked="modelValue"
          :aria-label="label"
          :disabled="disabled"
          @click="onChange(!modelValue)"
        />
      </GlassSwitch>
    </div>
  </div>
</template>

<script setup>
/**
 * BolekSettingsPanel 的开关行（12 处共用）。
 *
 * 三条纪律：
 * 1. **行不是交互元素**：`role="switch"` 只挂在里面那颗真开关上。行保留点击（命中区大），
 *    但只是 `click` 转发；右侧容器 `.stop`，否则点开关会「切两次、互相抵消」。
 * 2. 兜底必须是真 `<button role="switch">`，不能是装饰 span —— 玻璃没起来时它得能点。
 * 3. 文案走默认插槽（见上方注释）：组件不复制宿主的设计变量，也不接管行文字排版。
 */
import GlassSwitch from '@/components/liquid-glass/GlassSwitch.vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** 只作可访问名（视觉上由插槽里的行文字承担） */
  label: { type: String, required: true },
  /** 保存中：开关看起来不可用，行也不响应 */
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);

/* 12 行共用同一个单例观察器（composable 内部就是单例，不是每行一个 MutationObserver） */
const theme = useGlassControlTheme();

const onChange = (next) => {
  if (props.disabled) return;
  emit('update:modelValue', next);
};

const onRowClick = () => {
  if (props.disabled) return;
  emit('update:modelValue', !props.modelValue);
};
</script>

<style scoped>
.ai-settings-row-right {
  display: flex;
  align-items: center;
  flex: none;
}

/* 官方 Switch 自己的可见 label 由行文字承担：视觉隐藏但保留可访问名 */
.ai-settings-row-right :deep(.glass-switch label) {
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

/* 隐藏 label 后官方控件残留的 gap 会多出 12px —— 收掉 */
.ai-settings-row-right :deep(.glass-switch div) {
  gap: 0;
}

/* 兜底开关（仅玻璃不可用时出现） */
.ai-settings-switch {
  position: relative;
  display: inline-block;
  flex: none;
  width: 42px;
  height: 25px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: var(--ai-bg-active);
  cursor: pointer;
  transition: background var(--boh-dur-fast) var(--boh-ease);
}

.ai-settings-switch::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--ai-bg);
  box-shadow: 0 1px 2px var(--boh-a-light-active);
  transition: transform var(--boh-dur-fast) var(--boh-ease);
}

.ai-settings-switch.enabled {
  background: var(--ai-accent);
}

.ai-settings-switch.enabled::after {
  transform: translateX(17px);
}

.ai-settings-switch:disabled {
  cursor: progress;
  opacity: 0.55;
}
</style>
