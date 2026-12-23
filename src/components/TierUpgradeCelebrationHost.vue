<script setup>
import { computed } from 'vue';
import TierUpgradeModal from './TierUpgradeModal.vue';
import { useTierUpgradeCelebration } from '@/composables/useTierUpgradeCelebration.js';

const { state } = useTierUpgradeCelebration();
/* 首次打开后再常驻实例，保证 state.open 置 false 时 BohModal 走完整退场过渡 */
const mounted = computed(() => state.open || state.animationKey > 0);
</script>

<template>
  <TierUpgradeModal v-if="mounted" :key="state.animationKey" />
</template>
