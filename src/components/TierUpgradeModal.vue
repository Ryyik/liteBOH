<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import BohModal from '@/components/ui/BohModal.vue';
import BohButton from '@/components/ui/BohButton.vue';
import TierUpgradeProfileCard from './TierUpgradeProfileCard.vue';
import {
  closeTierUpgradeCelebration,
  describeTierCelebration,
  useTierUpgradeCelebration,
} from '@/composables/useTierUpgradeCelebration.js';
import { useGlobalAiPreferences } from '@/composables/useGlobalAiPreferences.js';

const { state } = useTierUpgradeCelebration();
const { preferences } = useGlobalAiPreferences();
const prefersReduced = ref(false);
let mediaQuery = null;

function syncMediaQuery() {
  prefersReduced.value = Boolean(mediaQuery?.matches);
}

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  syncMediaQuery();
  mediaQuery.addEventListener?.('change', syncMediaQuery);
});

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener?.('change', syncMediaQuery);
});

const reduceMotion = computed(
  () => prefersReduced.value || preferences.animationsEnabled === false,
);
const copy = computed(() =>
  describeTierCelebration({
    tier: state.tier,
    source: state.source,
    expiresAt: state.expiresAt,
  }),
);

function handleModelUpdate(open) {
  if (!open) closeTierUpgradeCelebration();
}

function handleClose() {
  closeTierUpgradeCelebration();
}
</script>

<template>
  <BohModal
    :model-value="state.open"
    :title="copy.title"
    max-width="440px"
    max-height="min(90vh, 760px)"
    @update:model-value="handleModelUpdate"
    @close="handleClose"
  >
    <div class="tu-modal-body" data-testid="tier-upgrade-modal">
      <p class="tu-modal-subtitle">{{ copy.subtitle }}</p>
      <TierUpgradeProfileCard :tier="copy.tier" :reduce="reduceMotion" />
      <p v-if="copy.expiryText" class="tu-modal-expiry">{{ copy.expiryText }}</p>
    </div>
    <template #footer>
      <BohButton variant="primary" size="lg" block @click="handleClose">
        {{ copy.buttonText }}
      </BohButton>
    </template>
  </BohModal>
</template>

<style scoped>
.tu-modal-body {
  display: flex;
  flex-direction: column;
}
.tu-modal-subtitle {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--liquid-text-secondary);
}
.tu-modal-expiry {
  display: table;
  margin: 14px auto 4px;
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--liquid-bg-nested);
  color: var(--liquid-text-secondary);
  font-size: 12px;
  line-height: 1.6;
}
</style>
