<script setup>
/**
 * MessagesPanel — 消息 tab 的内容侧（2026-12-10 S4 从 UserSpaceMain 抽出）。
 *
 * 外层 .tab-page.messages-tab 仍留宿主：setTabPageRef('messages') 是滚动容器，
 * v-show / is-leaving 与页级避让变量都由宿主派生。
 *
 * 内层 KeepAlive 保留：离开分区不销毁消息中心（实测「切回来」零请求、根节点不换新）。
 * v-if 仍由「active（当前或离场中）」驱动 —— 直接常驻会让离场期渲染两份。
 *
 * 建议岛（useMessagesSuggestIsland）把宿主 ref 绑在本组件上，经 defineExpose
 * 转发 markAllAsRead：这样消息中心实例的唯一持有者仍是面板，岛的 API 不变。
 */
import { ref } from 'vue';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import { AsyncMessages } from '../async-loaders.js';

const props = defineProps({
  /** currentTab === 'messages' || leavingTab === 'messages' */
  active: { type: Boolean, default: false },
  isHomeCatActive: { type: Boolean, default: false },
});

const innerRef = ref(null);

const markAllAsRead = (opts) => innerRef.value?.markAllAsRead?.(opts);

defineExpose({ markAllAsRead });
</script>

<template>
  <HomeCatMascot
    v-if="props.isHomeCatActive"
    class="messages-tab-cat"
    pool="background"
    seed="messages-tab"
    size="lg"
    decorative
  />
  <!-- 消息 tab：岛避让由页级 --userspace-messages-top-inset（实测岛高）负责，这里只留呼吸。
       2026-09-30（plans/022）：AI 段已移出消息 tab —— 底栏 AI 席直通全屏 /ai-chat，
       消息 tab 只剩通知收件箱，故段控与 ai-host 一并移除。 -->
  <div class="messages-host">
    <!-- KeepAlive 与社区论坛宿主同样处理：离开分区时不销毁消息中心，
         回来直接复用实例（实测「切回来」零数据请求、根节点不换新）。 -->
    <KeepAlive>
      <AsyncMessages ref="innerRef" v-if="props.active" :minimal="true" />
    </KeepAlive>
  </div>
</template>
