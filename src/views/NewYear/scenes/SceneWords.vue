<script setup>
/**
 * 第 7 幕 · 三个词：实心墨块 / 反色块 / 空心描边，三种 900 无衬线字态对照。
 * 入场：每行整块自下而上遮罩揭示（行间 90ms）+ 反色块横擦 + 描边字描线。
 */
import { WORDS } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
});
</script>

<template>
  <section
    class="ny-scene ny-scene--words ny-tone-blue"
    :class="{ 'is-active': active }"
    data-scene="words"
  >
    <span class="ny-index" aria-hidden="true">07</span>
    <div class="ny-inner ny-words">
      <p class="ny-eyebrow ny-rise" style="--d: 0">07 · 三个词</p>
      <p class="ny-words-lead ny-rise" style="--d: 60">给新的一年，留三个词。</p>

      <ul class="ny-word-list">
        <li
          v-for="(item, i) in WORDS"
          :key="item.word"
          class="ny-word-row"
          :class="`ny-word-row--${item.tone}`"
          :style="{ '--i': i }"
        >
          <span class="ny-word-mask">
            <span class="ny-word">{{ item.word }}</span>
          </span>
          <span class="ny-word-line ny-rise" :style="{ '--d': 380 + i * 110 }">
            {{ item.line }}
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>
