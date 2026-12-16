<template>
  <article
    class="journal-card no-press"
    role="button"
    tabindex="0"
    :data-entry-id="entry.id"
    @click="handleOpen"
    @keydown.enter.prevent="handleOpen"
    @keydown.space.prevent="handleOpen"
  >
    <header v-if="resolvedDateLabel || hasMood" class="journal-card-head">
      <span v-if="resolvedDateLabel" class="journal-card-date">{{ resolvedDateLabel }}</span>
      <span v-if="hasMood" class="journal-card-mood" :title="moodMeta.hint || undefined">
        <span v-if="moodMeta.icon" class="journal-card-mood-icon" aria-hidden="true">{{
          moodMeta.icon
        }}</span>
        <span class="journal-card-mood-value">{{ moodMeta.value }}</span>
      </span>
    </header>

    <h3 class="journal-card-title">{{ entry.title || defaultTitle }}</h3>

    <p v-if="previewText" class="journal-card-text">{{ previewText }}</p>

    <div
      v-if="visibleImages.length"
      class="journal-card-media"
      :class="`is-count-${visibleImages.length}`"
    >
      <div
        v-for="(image, index) in visibleImages"
        :key="`${entry.id}::${index}`"
        class="journal-card-photo"
      >
        <img
          :src="image"
          :alt="photoAlt(index)"
          class="journal-card-photo-img"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
        />
        <span v-if="isFourthWithOverflow(index)" class="journal-card-more">
          +{{ overflowCount }}
        </span>
      </div>
    </div>
  </article>
</template>

<script setup>
/**
 * Cloud+「手记」卡片（Apple Journal 风格）。
 *
 * 口径（2026-12-16）：Cloud+ = 帖子图片（公开）+ 手记（私密）。
 * 本组件只负责一条手记的卡片呈现，不做数据解析：
 *   · dateLabel —— 父组件已格式化好的日期文案（为空时退回 entry.entryDate）
 *   · images —— 父组件已解析好的可展示图片 URL 列表（最多展示 4 张）
 *   · moodMeta —— 形如 { value, icon, hint } 或 null
 * 点击卡片或键盘 Enter/Space 时向父组件 emit('open', entry)。
 *
 * 暗色：只依赖 .cloud-page 已重映射的 --apple-* 变量 + color-mix 派生，
 * 组件内不写任何裸色值，也不写 [data-theme='dark'] 覆盖块（check:dark-tokens:strict）。
 */
import { computed } from 'vue';

const props = defineProps({
  entry: {
    type: Object,
    required: true,
  },
  dateLabel: {
    type: String,
    default: '',
  },
  images: {
    type: Array,
    default: () => [],
  },
  moodMeta: {
    type: Object,
    default: null,
  },
});

const emit = defineEmits(['open']);

const MAX_VISIBLE_IMAGES = 4;
const defaultTitle = '未命名手记';

const resolvedDateLabel = computed(() => {
  const label = String(props.dateLabel || '').trim();
  if (label) return label;
  return String(props.entry?.entryDate || '').trim();
});

const hasMood = computed(() => {
  const mood = props.moodMeta;
  if (!mood) return false;
  return Boolean(mood.icon || mood.value);
});

const previewText = computed(() => String(props.entry?.previewText || '').trim());

const allImages = computed(() => {
  if (!Array.isArray(props.images)) return [];
  return props.images.map((url) => String(url || '').trim()).filter(Boolean);
});

const visibleImages = computed(() => allImages.value.slice(0, MAX_VISIBLE_IMAGES));

const overflowCount = computed(() => Math.max(allImages.value.length - MAX_VISIBLE_IMAGES, 0));

function isFourthWithOverflow(index) {
  return index === MAX_VISIBLE_IMAGES - 1 && overflowCount.value > 0;
}

function photoAlt(index) {
  const title = String(props.entry?.title || '').trim() || '手记';
  if (isFourthWithOverflow(index)) {
    return `${title} 照片 ${index + 1}，另有 ${overflowCount.value} 张`;
  }
  return `${title} 照片 ${index + 1}`;
}

function handleOpen() {
  emit('open', props.entry);
}
</script>

<style scoped>
/* `.no-press` 是全局按压反馈（animations.css 的 [role='button']:active scale(.97)）的
   官方退出开关；本卡片的按压态按契约自定义为 scale(.99)，避免被全局规则覆盖。 */
.journal-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 22px 22px 24px;
  margin: 0;
  border-radius: 24px;
  border: 1px solid var(--apple-border);
  background: var(--apple-bg);
  color: var(--apple-text);
  box-shadow:
    0 1px 2px color-mix(in srgb, var(--apple-text) 5%, transparent),
    0 12px 28px -20px color-mix(in srgb, var(--apple-text) 24%, transparent);
  cursor: pointer;
  outline: none;
  -webkit-tap-highlight-color: transparent;
  transition:
    transform 220ms cubic-bezier(0.23, 1, 0.32, 1),
    box-shadow 220ms cubic-bezier(0.23, 1, 0.32, 1),
    border-color 220ms cubic-bezier(0.23, 1, 0.32, 1);
}

@media (hover: hover) {
  .journal-card:hover {
    transform: translateY(-2px);
    border-color: color-mix(in srgb, var(--apple-text) 14%, transparent);
    box-shadow:
      0 2px 4px color-mix(in srgb, var(--apple-text) 7%, transparent),
      0 22px 40px -22px color-mix(in srgb, var(--apple-text) 34%, transparent);
  }
}

.journal-card:active {
  transform: scale(0.99);
}

.journal-card:focus-visible {
  outline: 2px solid var(--apple-blue);
  outline-offset: 2px;
}

.journal-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 24px;
}

.journal-card-date {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.06em;
  color: var(--apple-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.journal-card-mood {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  max-width: 55%;
  padding: 4px 10px 4px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--apple-text) 6%, transparent);
  background: color-mix(in srgb, var(--apple-text) 7%, transparent);
  color: var(--apple-text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
}

.journal-card-mood-icon {
  font-size: 13px;
  line-height: 1;
}

.journal-card-mood-value {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.journal-card-title {
  margin: 0;
  font-size: 20px;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--apple-text);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.journal-card-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--apple-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.journal-card-media {
  display: grid;
  gap: 8px;
  margin-top: 2px;
}

.journal-card-media.is-count-1 {
  grid-template-columns: minmax(0, 1fr);
}

.journal-card-media.is-count-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.journal-card-media.is-count-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.journal-card-media.is-count-4 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.journal-card-photo {
  position: relative;
  overflow: hidden;
  aspect-ratio: 1 / 1;
  border-radius: 14px;
  background: var(--apple-bg-secondary);
}

.journal-card-media.is-count-1 .journal-card-photo {
  aspect-ratio: 4 / 3;
  border-radius: 18px;
}

.journal-card-photo-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.journal-card-more {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--apple-text) 52%, transparent);
  color: var(--apple-bg);
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.01em;
  backdrop-filter: blur(1px);
  -webkit-backdrop-filter: blur(1px);
}

@media (max-width: 640px) {
  .journal-card {
    gap: 10px;
    padding: 16px 16px 18px;
    border-radius: 20px;
  }

  .journal-card-title {
    font-size: 18px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .journal-card {
    transition: none;
  }

  .journal-card:hover,
  .journal-card:active {
    transform: none;
  }
}
</style>
