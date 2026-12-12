<script setup>
/**
 * CommunityPanel — 方块（论坛）tab 的内容侧（2026-12-10 S2 从 UserSpaceMain 抽出）。
 *
 * 外层 .tab-page.community-shell 仍留宿主：它是 setTabPageRef('community') 的滚动容器，
 * v-show / is-leaving / community-tab-active 也都由宿主的 currentTab 派生。
 *
 * 发布会话闸门跟着面板走：composerOpen / dismissComposerSession 由本组件经
 * defineExpose 交给宿主（Nav 的 composer-open、左栏动作前的「先收再导航」）。
 * ⚠️ 会话状态真源在 ForumMain —— 这里只转发 composer-state，别自己推。
 */
import { ref } from 'vue';
import ForumSectionShell from './ForumSectionShell.vue';
import { useForumComposerSession } from '../composables/useForumComposerSession.js';
import { createPanelAsync } from '@/utils/async-component.js';

const props = defineProps({
  /** 当前分区（宿主 communitySection，URL ?view= 的镜像） */
  section: { type: String, default: 'latest' },
  /** 岛提示实现归宿主（showTopNavStatus 唯一一份） */
  notify: { type: Function, default: () => {} },
});

const emit = defineEmits(['update:section', 'switch-tab']);

// 官方分区舞台（英雄区 + 各周年弹窗）：只在切到「官方」时才请求，不进 UserSpace 主 chunk
const AsyncOfficialHeroStage = createPanelAsync(
  () => import('@/views/Home/components/OfficialHeroStage.vue'),
  { label: 'AsyncOfficialHeroStage' },
);

const shellRef = ref(null);
const { composerOpen, handleComposerState, dismissComposerSession } =
  useForumComposerSession(shellRef);

const waitForView = async (methodName, timeoutMs = 4000) => {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const view = shellRef.value;
    if (view && typeof view[methodName] === 'function') return view;
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  }
  return null;
};

const refreshEmbeddedScroll = () => shellRef.value?.refreshEmbeddedScroll?.();

const openComposer = async () => {
  const view = await waitForView('openComposer');
  view?.openComposer();
};

defineExpose({
  composerOpen,
  dismissComposerSession,
  refreshEmbeddedScroll,
  openComposer,
  waitForView,
});
</script>

<template>
  <ForumSectionShell
    ref="shellRef"
    :section="props.section"
    lens
    @update:section="emit('update:section', $event)"
    @island-message="props.notify"
    @composer-state="handleComposerState"
    @switch-tab="emit('switch-tab', $event)"
  >
    <template #official>
      <AsyncOfficialHeroStage />
    </template>
  </ForumSectionShell>
</template>
