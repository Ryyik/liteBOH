<script setup>
/**
 * 第 2 幕 · 目录：独立 CONTENTS 屏。
 * 七条内容（03–09）带专色圆点、页码与一句导读，点击直接跳对应幕；
 * 宽屏右侧是本期封面缩略图与刊号信息。
 */
import { ISSUE_LABEL, RECAP_YEAR, REPORT_LABEL, SCENES } from '../data/content.js';
import coverImage from '@/assets/images/boh-journey/2025-museum.webp';

defineProps({
  active: { type: Boolean, default: false },
});

defineEmits(['jump']);

const toc = SCENES.slice(2).map((scene, i) => ({
  ...scene,
  page: String(i + 3).padStart(2, '0'),
}));
</script>

<template>
  <section
    class="ny-scene ny-scene--contents ny-tone-orange"
    :class="{ 'is-active': active }"
    data-scene="contents"
  >
    <span class="ny-index" aria-hidden="true">02</span>
    <div class="ny-inner ny-contents">
      <p class="ny-eyebrow ny-rise" style="--d: 0">02 · 目录 / CONTENTS</p>

      <div class="ny-contents-grid">
        <div class="ny-contents-main">
          <p class="ny-contents-serif ny-rise" style="--d: 40" aria-hidden="true">Contents</p>
          <h2 class="ny-contents-title ny-reveal" style="--d: 70"><span>本期目录</span></h2>

          <ol class="ny-toc-list">
            <li v-for="(item, i) in toc" :key="item.id">
              <button
                type="button"
                class="ny-toc-row ny-rise"
                :class="[`ny-toc-row--${item.accent}`, `ny-tone-${item.accent}`]"
                :style="{ '--d': 140 + i * 60 }"
                :data-toc-target="item.id"
                @click="$emit('jump', item.id)"
              >
                <span class="ny-toc-page">P.{{ item.page }}</span>
                <span class="ny-toc-dot" aria-hidden="true"></span>
                <span class="ny-toc-text">
                  <span class="ny-toc-title">{{ item.label }}</span>
                  <span class="ny-toc-blurb">{{ item.blurb }}</span>
                </span>
                <span class="ny-toc-arrow" aria-hidden="true">→</span>
              </button>
            </li>
          </ol>
        </div>

        <aside class="ny-contents-side ny-rise" style="--d: 320">
          <figure class="ny-toc-figure">
            <img
              :src="coverImage"
              alt="2026 年度特刊封面：博物馆合照"
              class="ny-toc-thumb"
              loading="lazy"
              decoding="async"
            />
            <figcaption>本期封面 · 博物馆里的旧世界</figcaption>
          </figure>
          <div class="ny-toc-meta">
            <p class="ny-toc-meta-title">{{ REPORT_LABEL }}</p>
            <p>{{ ISSUE_LABEL }} · 2026.12</p>
            <p>出品 · 方块之家 BOH</p>
            <p class="ny-toc-meta-year">{{ RECAP_YEAR }} 年度回顾</p>
          </div>
        </aside>
      </div>
    </div>
  </section>
</template>
