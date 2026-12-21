<script setup>
/**
 * 第 10 幕 · 终章：整屏反色黑块（全页唯一一次反色重音）+ 新年快乐（遮罩揭示）。
 * 若在前面三个词幕选过「我的 2027 关键词」，这里把关键词回显并写进祝福。
 * 提供「再看一遍」「回到首页」「复制祝福」三个出口，落款为字体排站点字标。
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { NEW_YEAR, WORDMARK } from '../data/content.js';
import NyType from '../components/NyType.vue';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  keyword: { type: String, default: '' },
});

defineEmits(['replay', 'home']);

const blessing = computed(() => {
  const kw = String(props.keyword || '').trim();
  if (!kw) return '愿新的一年，每一块都落在喜欢的位置。';
  return `带着「${kw}」，愿新的一年，每一块都落在喜欢的位置。`;
});

const copied = ref(false);
let copyTimer = 0;

async function copyBlessing() {
  const text = `${blessing.value} ${NEW_YEAR}`;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('clipboard unavailable');
    }
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      /* 复制失败也不打断页面 */
    }
    ta.remove();
  }
  copied.value = true;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
  }, 1600);
}

onBeforeUnmount(() => clearTimeout(copyTimer));
</script>

<template>
  <section class="ny-scene ny-scene--finale" :class="{ 'is-active': active }" data-scene="finale">
    <span class="ny-index ny-index--dark" aria-hidden="true">10</span>
    <span class="ny-finale-ghost" aria-hidden="true">{{ NEW_YEAR }}</span>
    <div class="ny-inner ny-finale">
      <p class="ny-eyebrow ny-rise" style="--d: 0">10 · 终章</p>
      <p class="ny-finale-serif ny-rise" style="--d: 40" aria-hidden="true">Happy New Year</p>
      <h2 class="ny-finale-title ny-reveal"><span>新年快乐</span></h2>
      <p class="ny-finale-year ny-rise" style="--d: 520">{{ NEW_YEAR }}</p>
      <p v-if="keyword" class="ny-finale-pick ny-rise" style="--d: 600">
        <span class="ny-finale-pick-dot" aria-hidden="true"></span>你选的关键词 · {{ keyword }}
      </p>
      <p class="ny-finale-line">
        <NyType :text="blessing" :active="active" :reduce="reduce" :delay="700" :speed="105" />
      </p>
      <div class="ny-finale-actions ny-rise" style="--d: 760">
        <button type="button" class="ny-btn ny-btn--solid" @click="$emit('replay')">
          再看一遍
        </button>
        <button type="button" class="ny-btn ny-btn--line" @click="$emit('home')">回到首页</button>
        <button type="button" class="ny-btn ny-btn--line" @click="copyBlessing">
          {{ copied ? '已复制' : '复制祝福' }}
        </button>
      </div>
      <p class="ny-finale-next ny-rise" style="--d: 940">
        <span class="ny-finale-next-tag">NEXT · {{ NEW_YEAR }}</span>
        <span>下一期，{{ NEW_YEAR }} 见。</span>
      </p>
      <p class="ny-finale-sign ny-rise" style="--d: 1020">
        <span class="ny-sq" aria-hidden="true"></span>{{ WORDMARK }}
      </p>
    </div>
  </section>
</template>
