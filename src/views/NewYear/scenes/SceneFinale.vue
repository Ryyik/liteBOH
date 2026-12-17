<script setup>
/**
 * 第 8 幕 · 终章：整屏反色黑块（全页唯一一次反色重音）+ 新年快乐（字距收束入场）。
 * 提供「再看一遍」（回到封面并重播）与「回到首页」两个出口。
 */
import { NEW_YEAR } from '../data/content.js';
import NyType from '../components/NyType.vue';

defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
});

defineEmits(['replay', 'home']);
</script>

<template>
  <section class="ny-scene ny-scene--finale" :class="{ 'is-active': active }" data-scene="finale">
    <div class="ny-inner ny-finale">
      <p class="ny-eyebrow ny-rise" style="--d: 0">08 · 终章</p>
      <h2 class="ny-finale-title ny-reveal"><span>新年快乐</span></h2>
      <p class="ny-finale-year ny-rise" style="--d: 520">{{ NEW_YEAR }}</p>
      <p class="ny-finale-line">
        <NyType
          :text="'愿新的一年，每一块都落在喜欢的位置。'"
          :active="active"
          :reduce="reduce"
          :delay="700"
          :speed="105"
        />
      </p>
      <div class="ny-finale-actions ny-rise" style="--d: 760">
        <button type="button" class="ny-btn ny-btn--solid" @click="$emit('replay')">
          再看一遍
        </button>
        <button type="button" class="ny-btn ny-btn--line" @click="$emit('home')">回到首页</button>
      </div>
    </div>
  </section>
</template>
