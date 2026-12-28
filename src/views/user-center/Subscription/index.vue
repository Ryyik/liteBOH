<template>
  <div class="subscription-page" :style="{ '--user-center-nav-offset': '0px', paddingTop: '0px' }">
    <UserCenterPageHeader
      v-if="isFromUserSpace"
      title="订阅与积分"
      max-width="1200px"
      @back="goBack"
    />

    <!-- 路由宿主先行：扇形卡组走 React 玻璃岛（src/islands/subscription/）。
         内嵌宿主 AssetsHubPanel.vue 刻意不传 ⇒ 仍是 100% Vue。 -->
    <SubscriptionPlans react-stage />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import UserCenterPageHeader from '@/components/UserCenterPageHeader.vue';
import SubscriptionPlans from '@/components/SubscriptionPlans.vue';
import { resolveSettingsBackLocation } from '@/utils/user-space-navigation.js';

const router = useRouter();
const route = useRoute();
/* 判据与 resolveSettingsBackLocation 的 from 分支保持同源：除了 userspace* 来路，
   Cloud+ 设置页（createCloudSettingsSubscriptionLocation）也带 from=cloud-settings 进来，
   同样要渲染页头返回钮（否则 cloud-settings 分支永远不可达）。 */
const isFromUserSpace = computed(() => {
  const from = String(route.query.from || '');
  return from.startsWith('userspace') || from === 'cloud-settings';
});

const goBack = () => {
  router.push(resolveSettingsBackLocation(route));
};
</script>

<style scoped>
@import './style.scoped.css';
</style>
