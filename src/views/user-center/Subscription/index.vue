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
const isFromUserSpace = computed(() => String(route.query.from || '').startsWith('userspace'));

const goBack = () => {
  router.push(resolveSettingsBackLocation(route));
};
</script>

<style scoped>
@import './style.scoped.css';
</style>
