<template>
  <div
    v-if="cards.length"
    ref="host"
    class="boh-ephemeral-cards"
    data-boh-ephemeral-cards
    @click="onForumCardClick"
  ></div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { openForumPost } from '@/composables/usePostDetailModal.js';

/**
 * 岛 / 论坛内联卡的站内卡片容器：复用 V2 `CardsBlock`（商品 / 对比 / 资讯 / 活动 / 帖子），
 * 不复制第二套卡片模板。React 与 CardsBlock 都按需动态加载，避免把 React 拽进首屏 chunk。
 */
const props = defineProps({
  cards: { type: Array, default: () => [] },
});

const host = ref(null);
const router = useRouter();
/* 普通左键点论坛帖卡走 openForumPost（横屏弹窗 / 竖屏路由 + 正确 history.state）；
   修饰键保留 <a> 新标签语义。React 卡片保持纯展示，不在卡片里 import Vue router。 */
const onForumCardClick = (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  const anchor = event.target?.closest?.('a.boh-card-forum');
  if (!anchor || !host.value?.contains(anchor)) return;
  const match = /^#\/forum\/post\/([^/?#]+)(?:\?([^#]*))?/.exec(anchor.getAttribute('href') || '');
  if (!match) return;
  event.preventDefault();
  const query = Object.fromEntries(new URLSearchParams(match[2] || ''));
  openForumPost({ router, postId: match[1], query });
};
let root = null;
let CardsBlock = null;
let renderSeq = 0;

const render = async () => {
  const cards = Array.isArray(props.cards) ? props.cards : [];
  if (!cards.length) {
    root?.render(null);
    return;
  }
  await nextTick();
  if (!host.value) return;
  const seq = ++renderSeq;
  if (!CardsBlock) {
    const mod = await import('@/islands/ai-chat/boh/cards/CardsBlock.tsx');
    CardsBlock = mod.CardsBlock;
  }
  if (!root) {
    const { createRoot } = await import('react-dom/client');
    root = createRoot(host.value);
  }
  if (seq !== renderSeq) return;
  const React = await import('react');
  root.render(React.createElement(CardsBlock, { cards }));
};

watch(
  () => props.cards,
  () => {
    void render();
  },
  { deep: true },
);

onMounted(() => {
  if (props.cards?.length) void render();
});

onBeforeUnmount(() => {
  renderSeq += 1;
  root?.unmount();
  root = null;
});
</script>

<style scoped>
/* V2 卡片 token 收在 body.boh-ai-active；岛 / 论坛页没有该作用域类，
   这里按液态玻璃站内 token 映射一份，亮暗随 --liquid-text-* 自动切换。 */
.boh-ephemeral-cards {
  --dsw-alias-bg-base: transparent;
  --dsw-alias-bg-layer-2: color-mix(in srgb, var(--liquid-text-primary, #1f2328) 4%, transparent);
  --dsw-alias-bg-layer-3: color-mix(in srgb, var(--liquid-text-primary, #1f2328) 7%, transparent);
  --dsw-alias-border-l1: color-mix(in srgb, var(--liquid-text-primary, #1f2328) 8%, transparent);
  --dsw-alias-border-l2: color-mix(in srgb, var(--liquid-text-primary, #1f2328) 13%, transparent);
  --dsw-alias-border-l3: color-mix(in srgb, var(--liquid-text-primary, #1f2328) 22%, transparent);
  --dsw-alias-brand-primary: var(--boh-accent, #3b82f6);
  --dsw-alias-brand-text: var(--boh-accent, #3b82f6);
  --dsw-alias-button-ghost-active-fill: color-mix(
    in srgb,
    var(--liquid-text-primary, #1f2328) 8%,
    transparent
  );
  --dsw-alias-interactive-bg-hover: color-mix(
    in srgb,
    var(--liquid-text-primary, #1f2328) 9%,
    transparent
  );
  --dsw-alias-label-primary: var(--liquid-text-primary, #1f2328);
  --dsw-alias-label-secondary: var(--liquid-text-secondary, #57606a);
  --dsw-alias-label-tertiary: var(--liquid-text-tertiary, #8c959f);
  --dsw-alias-markdown-tag: color-mix(in srgb, var(--liquid-text-primary, #1f2328) 7%, transparent);
  --dsw-alias-state-error-primary: #e5484d;
  --dsw-alias-state-error-secondary: #f2555a;
  max-width: 100%;
}
</style>
