<template>
  <div class="bd-memory-grid">
    <article v-for="memory in memories" :key="memory.title" class="bd-memory-card">
      <figure class="bd-memory-figure">
        <img :src="getImageUrl(memory.image)" :alt="memory.title" loading="lazy" decoding="async" />
      </figure>
      <div class="bd-memory-info">
        <time>{{ memory.date }}</time>
        <h3>{{ memory.title }}</h3>
        <p>{{ memory.text }}</p>
      </div>
    </article>
  </div>
</template>

<script setup>
import { getImageUrl } from '@/utils/asset-helper.js';

const memories = [
  {
    title: '初次相遇',
    date: '2025.08',
    image: '26wanxia.webp',
    text: '一些后来会被反复想起的晚上，常常就是从普通的一次上线开始。',
  },
  {
    title: '秋千和地图',
    date: '2025.09',
    image: 'qiuqian.webp',
    text: '坐标、截图、聊天记录，都在替我们保存那段很轻松的时间。',
  },
  {
    title: '生日会现场',
    date: '2025.10',
    image: '2025-10-shengri.webp',
    text: '有人准备惊喜，有人负责热闹，有人负责把快乐记下来。',
  },
  {
    title: '冬眠生存',
    date: '2026.01',
    image: '26hezhao1.webp',
    text: '新的一岁，也会继续有新的服务器、新的朋友和新的故事。',
  },
];
</script>

<style scoped>
.bd-memory-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px;
}

.bd-memory-card {
  overflow: hidden;
  border-radius: var(--liquid-radius-lg);
  background: var(--liquid-bg);
  -webkit-backdrop-filter: var(--liquid-filter-lg);
  backdrop-filter: var(--liquid-filter-lg);
  box-shadow:
    var(--liquid-highlight),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow-sm);
  transition: transform var(--duration-fast) var(--ease-out);
}

@media (hover: hover) {
  .bd-memory-card:hover {
    transform: translateY(-2px);
  }
}

.bd-memory-figure {
  margin: 0;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  background: var(--boh-bg-secondary);
}

.bd-memory-figure img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.bd-memory-info {
  padding: 16px 18px 18px;
}

.bd-memory-info time {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--hero-text-muted);
}

.bd-memory-info h3 {
  margin: 6px 0 6px;
  font-size: 17px;
  font-weight: 700;
  color: var(--hero-text);
}

.bd-memory-info p {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--hero-text-secondary);
}
</style>
