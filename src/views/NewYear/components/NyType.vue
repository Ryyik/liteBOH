<script setup>
/**
 * 打字机：激活时逐字敲出文本（位间 `speed` ms），带闪烁光标；离开复位可重播。
 * reduce-motion 直接给全文；`aria-label` 挂全文，逐字节点 aria-hidden 避免读屏逐字念。
 * 非激活态保持全文（基础样式 = 终态可见，不闪空）。
 */
import { onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps({
  text: { type: String, default: '' },
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  delay: { type: Number, default: 0 },
  speed: { type: Number, default: 150 },
});

const shown = ref(props.text || '');
let timer = 0;
let delayTimer = 0;

const stop = () => {
  clearTimeout(timer);
  clearTimeout(delayTimer);
};

function run() {
  stop();
  const full = props.text || '';
  if (props.reduce) {
    shown.value = full;
    return;
  }
  shown.value = '';
  let i = 0;
  const step = () => {
    i += 1;
    shown.value = full.slice(0, i);
    if (i < full.length) timer = setTimeout(step, props.speed);
  };
  delayTimer = setTimeout(step, Math.max(0, props.delay));
}

watch(
  () => [props.active, props.text],
  () => {
    if (props.active) {
      run();
      return;
    }
    stop();
    shown.value = props.text || '';
  },
  { immediate: true },
);

onBeforeUnmount(stop);
</script>

<template>
  <span class="ny-type" :aria-label="text"
    ><span aria-hidden="true">{{ shown }}</span
    ><span class="ny-type-caret" :class="{ 'is-idle': !active }" aria-hidden="true"></span
  ></span>
</template>
