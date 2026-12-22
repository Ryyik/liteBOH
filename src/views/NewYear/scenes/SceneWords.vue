<script setup>
/**
 * 第 8 幕 · 选一个词：实心墨块 / 满宽数据蓝墨条 / 空心描边，三种 900 无衬线字态、三种行版式。
 * 三选一：点选一个作为「我的 2027 关键词」，选中态整行点亮；点另一张即改选。
 * 入场：每行整块自下而上遮罩揭示（行间 90ms）+ 反色块横擦 + 描边字描线。
 */
import { NEW_YEAR, WORDS } from '../data/content.js';

defineProps({
  active: { type: Boolean, default: false },
  selected: { type: String, default: '' },
});

defineEmits(['select']);
</script>

<template>
  <section
    class="ny-scene ny-scene--words ny-tone-blue"
    :class="{ 'is-active': active }"
    data-scene="words"
  >
    <span class="ny-index" aria-hidden="true">08</span>
    <div class="ny-inner ny-words">
      <p class="ny-eyebrow ny-rise" style="--d: 0">08 · 选一个词</p>
      <p class="ny-words-lead ny-rise" style="--d: 60">给新的一年，选一个词。点一个，带走它。</p>

      <ul class="ny-word-list">
        <li
          v-for="(item, i) in WORDS"
          :key="item.word"
          class="ny-word-row"
          :class="[`ny-word-row--${item.tone}`, { 'is-selected': selected === item.word }]"
          :style="{ '--i': i }"
        >
          <button
            type="button"
            class="ny-word-btn"
            :aria-pressed="selected === item.word ? 'true' : 'false'"
            :aria-label="`把「${item.word}」选为我的 ${NEW_YEAR} 关键词：${item.line}${item.source ? `——${item.source}` : ''}`"
            @click="$emit('select', item.word)"
          >
            <span class="ny-word-mask">
              <span class="ny-word">{{ item.word }}</span>
            </span>
            <span class="ny-word-line ny-rise" :style="{ '--d': 380 + i * 110 }">
              {{ item.line }}
              <small v-if="item.source" class="ny-word-source">{{ item.source }}</small>
            </span>
            <span v-if="selected === item.word" class="ny-word-tag" aria-hidden="true">
              已选 · 我的 {{ NEW_YEAR }}
            </span>
          </button>
        </li>
      </ul>
    </div>
  </section>
</template>
