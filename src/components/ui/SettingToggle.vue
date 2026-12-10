<template>
  <!--
    结构修正（2026-12-10）：这里原来就是一个 <button role="switch">，而设置页把它套在
    <button class="gs-row"> 里 —— **button 套 button 是非法 HTML**（内容模型不允许），
    解析树会被浏览器改写，「点一次切两次」正是这么来的；旧代码用 click.stop 压住的
    是症状，不是病因。现在外层是 <span>，内层只有一个交互元素；宿主行也已改成 <div>
    （ProfileSettingsPanel 的 rowTag），所以这里的 `.stop` 只是「别让整行也跟着切换」
    的意图表达。
  -->
  <span class="setting-toggle-host" @click.stop>
    <GlassSwitch
      :checked="modelValue"
      :disabled="disabled"
      :label="label"
      :theme="theme"
      size="md"
      @change="onChange"
    >
      <!-- 兜底：玻璃没起来（?glass=0 / 无 WebGL2 / 加载失败）时保持原来的 CSS 开关 -->
      <button
        type="button"
        class="setting-toggle"
        :class="{ on: modelValue }"
        role="switch"
        :aria-checked="modelValue ? 'true' : 'false'"
        :aria-label="label"
        :disabled="disabled"
        @click="onChange(!modelValue)"
      >
        <span class="setting-toggle-knob"></span>
      </button>
    </GlassSwitch>
  </span>
</template>

<script setup>
/**
 * 通用开关。
 *
 * ⚠️ 历史（2026-10-29）：设置主页把开关套在 `<button class="gs-row">` 里，且两者都绑了
 *    同一个切换动作 ⇒ 点一次触发两次、互相抵消，表现是「点了没反应」。当时用
 *    `click.stop` 压住。2026-12-10 把宿主行改成 <div>，从结构上修掉，`.stop` 只保留
 *    「阻止行点击」这一个正当职责。
 *
 * 玻璃形态：官方 controls/Switch.tsx（MIT 原版，逐字节）+ @ui-sdk 的 role/键盘/隐藏 input。
 * 它的 label 文本在本页由行文字承担，所以用视觉隐藏保留可访问名（见下方 :deep(label)）。
 */
import GlassSwitch from '@/components/liquid-glass/GlassSwitch.vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';

defineProps({
  modelValue: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  label: { type: String, default: '开关' },
});

const emit = defineEmits(['update:modelValue']);
const theme = useGlassControlTheme();

const onChange = (next) => emit('update:modelValue', next);
</script>

<style scoped>
.setting-toggle-host {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.setting-toggle {
  position: relative;
  width: 48px;
  height: 28px;
  border-radius: 999px;
  border: none;
  padding: 0;
  background: #cbd5e1;
  cursor: pointer;
  flex: 0 0 auto;
  display: inline-block;
  transition:
    background-color 180ms var(--ease-out, ease-out),
    transform 160ms var(--ease-out, ease-out);
  -webkit-tap-highlight-color: transparent;
}

.setting-toggle:active:not(:disabled) {
  transform: scale(0.96);
}

.setting-toggle-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.18);
  transition: transform 220ms cubic-bezier(0.34, 1.3, 0.64, 1);
}

.setting-toggle.on {
  background: #34c759;
}

.setting-toggle.on .setting-toggle-knob {
  transform: translateX(20px);
}

.setting-toggle:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

:global([data-theme='dark'] .setting-toggle:not(.on)) {
  background: rgba(255, 255, 255, 0.22);
}

:global([data-theme='dark'] .setting-toggle.on) {
  background: #30d158;
}

:global([data-theme='dark'] .setting-toggle-knob) {
  background: #ffffff;
}

/* 官方 Switch 的 label 文本由行文字承担：视觉隐藏，但保留可访问名（不是 display:none）。 */
.setting-toggle-host :deep(.glass-switch label) {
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

/* 官方控件自带的 gap-3 会在隐藏 label 后留下 12px 空隙 —— 收掉 */
.setting-toggle-host :deep(.glass-switch div) {
  gap: 0;
}

@media (prefers-reduced-motion: reduce) {
  .setting-toggle,
  .setting-toggle-knob {
    transition-duration: 1ms;
  }

  /* 必须与上面的按压规则同级（含 :not(:disabled)，特异性 0,3,0），
     否则 .setting-toggle:active（0,2,0）压不住 scale(0.96)，reduce 下按压位移仍在。 */
  .setting-toggle:active:not(:disabled) {
    transform: none;
  }
}
</style>
