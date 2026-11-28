<template>
  <a
    :href="safeLinkUrl || undefined"
    :class="['post-card-v2', 'glass-panel', 'ad-slot', { 'ad-slot-fixed': hasFixedHeight }]"
    :style="heightVars"
    :aria-label="`广告：${ad.title || '推广内容'}`"
    @click.prevent="handleClick"
  >
    <div v-if="mediaUrl && !isFailed(mediaUrl)" class="ad-slot-media">
      <img :src="mediaUrl" :alt="ad.title || '广告'" loading="lazy" @error="markFailed(mediaUrl)" />
    </div>
    <div v-else class="ad-slot-placeholder">📢</div>
    <span class="ad-slot-tag">广告</span>
    <div class="ad-slot-body">
      <span class="ad-slot-title">{{ ad.title || '赞助内容' }}</span>
      <span class="ad-slot-cta">了解更多 →</span>
    </div>
  </a>
</template>

<script setup>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { supabase } from '../../../utils/supabase-client.js';
import { toSafeNavHref } from '../../../utils/external-link.js';
import { resolveDbAdImage } from '../../../utils/db-image-url.js';
import { useImageFailure } from '../../../composables/useImageFailure.js';

const props = defineProps({
  ad: { type: Object, required: true },
});

const router = useRouter();
// 失败标记按**图片 URL** 记账：换一条广告 / 重新上传后 URL 变了，占位自动让位给新图
// （此前是单个布尔 + watch 重置，两处状态容易不同步）
const { isFailed, markFailed } = useImageFailure();

/* 广告图也要过「数据库图片地址 → 可渲染 URL」这一层（2026-11-11 修）：
   `advertisements.image_url` 存的是上传返回的 **Cloudinary 原址**
   （`https://res.cloudinary.com/<cloud>/image/upload/...`），而该域名在中国大陆不可达
   （实测记录见 `utils/db-image-url.js` 头部）。此前模板直接绑 `ad.image_url`，
   大陆用户的表现是「图一直不落地、卡片只剩一块近白底」（`#f2f2f4`），
   且因为请求是**挂起**而非失败，`@error` 不触发 ⇒ 连 📢 占位都不出现，只剩白图。
   全站其它库图（帖子封面 / 活动 / 新闻 / 相册）都走 `resolveDbImageUrl`，只有这里漏了。 */
const mediaUrl = computed(() => resolveDbAdImage(props.ad?.image_url));

/* 落地地址过一遍协议闸门（2026-11-05 审查补）：
   原模板是 `:href="ad.link_url || 'javascript:;'"` —— 把伪协议当「空链接占位」用。
   左键被 @click.prevent 拦住，但中键 / Ctrl+点击会走浏览器默认行为，`javascript:`
   照样执行。现在非法值直接不出 href（<a> 变不可点，卡片仍可读）。 */
const safeLinkUrl = computed(() => toSafeNavHref(props.ad?.link_url));

// 「帖子大小」档位的内置高度：前台实测帖子卡片高度（横屏 ≈ 536px / 竖屏 ≈ 400px）
const POST_CARD_HEIGHT = { landscape: 520, portrait: 400 };

// 自定义像素值：0/空/非法时沿用「帖子大小」档
const resolveCustomHeight = (value, fallback) => {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

// card_size: 'post'（默认，帖子大小）/ 'custom'（自定义像素）/ 'auto'（跟随图片比例）
const hasFixedHeight = computed(() => String(props.ad?.card_size || 'post') !== 'auto');

const heightVars = computed(() => {
  if (!hasFixedHeight.value) return null;
  const isCustom = props.ad?.card_size === 'custom';
  const landscape = isCustom
    ? resolveCustomHeight(props.ad?.card_height_landscape, POST_CARD_HEIGHT.landscape)
    : POST_CARD_HEIGHT.landscape;
  const portrait = isCustom
    ? resolveCustomHeight(props.ad?.card_height_portrait, POST_CARD_HEIGHT.portrait)
    : POST_CARD_HEIGHT.portrait;
  return {
    '--ad-h-landscape': `${landscape}px`,
    '--ad-h-portrait': `${portrait}px`,
  };
});

const isExternal = (url) => /^https?:\/\//i.test(url || '') || url?.startsWith('//');

const handleClick = () => {
  if (props.ad?.id) {
    supabase
      .rpc('increment_ad_clicks', { target_id: props.ad.id })
      .then(() => {})
      .catch(() => {});
  }
  // 同 safeLinkUrl：只认 http(s) 或站内路径，其余当没配落地页
  const target = safeLinkUrl.value;
  if (!target) return;
  if (isExternal(target)) {
    window.open(target, '_blank', 'noopener,noreferrer');
  } else {
    router.push(target);
  }
};
</script>

<style scoped>
/* 复用 post-card-v2 容器样式，使广告卡片与帖子卡片同尺寸、同间距 */
.ad-slot {
  display: block;
  padding: 24px;
  text-decoration: none;
  position: relative;
}
/* 「帖子大小」/「自定义像素」档：卡片整体固定高度（横竖屏各取配置值，断点与
   src/utils/forum-viewport.js 的横屏判据同组），媒体区自动填充剩余空间。 */
.ad-slot-fixed {
  display: flex;
  flex-direction: column;
  height: var(--ad-h-portrait, auto);
}
@media (orientation: landscape) and (min-width: 1024px) and (min-height: 600px) {
  .ad-slot-fixed {
    height: var(--ad-h-landscape, auto);
  }
}
.ad-slot-fixed .ad-slot-media,
.ad-slot-fixed .ad-slot-placeholder {
  flex: 1 1 auto;
  min-height: 0;
  aspect-ratio: auto;
}
.ad-slot-fixed .ad-slot-media img {
  height: 100%;
}
.ad-slot-fixed .ad-slot-body {
  flex: 0 0 auto;
}
.ad-slot-media {
  width: 100%;
  overflow: hidden;
  border-radius: 14px;
  background: #f2f2f4;
}
.ad-slot-media img {
  display: block;
  width: 100%;
  height: auto;
  object-fit: cover;
}
.ad-slot-placeholder {
  width: 100%;
  aspect-ratio: 16 / 7;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 40px;
  background: rgba(15, 23, 42, 0.04);
  border-radius: 14px;
}
.ad-slot-tag {
  position: absolute;
  top: 18px;
  right: 18px;
  font-size: 11px;
  line-height: 1;
  padding: 5px 8px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.6);
  color: #fff;
  letter-spacing: 0.5px;
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.ad-slot-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
}
.ad-slot-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-strong, #111);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ad-slot-cta {
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--accent, var(--boh-accent));
}
/* 移动端缩小内边距，与帖子卡片在窄屏保持一致的观感 */
@media (max-width: 768px) {
  .ad-slot {
    padding: 16px;
  }
}
</style>
