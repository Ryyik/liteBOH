<script setup>
/**
 * 第 6 幕 · 三个词：粗黑 / 细衬线 / 空心描边 + 黄色高亮，三行宣言式排版。
 */
import { WORDS } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
});
</script>

<template>
  <section class="ny-scene ny-scene--words" :class="{ 'is-active': active }" data-scene="words">
    <div class="ny-inner ny-words">
      <p class="ny-eyebrow ny-rise" style="--d: 0">06 · 三个词</p>
      <p class="ny-words-lead ny-rise" style="--d: 80">给新的一年，留三个词。</p>

      <ul class="ny-word-list">
        <li
          v-for="(item, i) in WORDS"
          :key="item.word"
          class="ny-word-row"
          :class="`ny-word-row--${item.style}`"
          :style="{ '--i': i }"
        >
          <span class="ny-word-mask">
            <span class="ny-word">{{ item.word }}</span>
            <i v-if="item.style === 'outline'" class="ny-word-mark" aria-hidden="true"></i>
          </span>
          <span class="ny-word-line ny-rise" :style="{ '--d': 360 + i * 170 }">
            {{ item.line }}
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>
