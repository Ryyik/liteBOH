<script setup>
import { storeToRefs } from 'pinia';
import LotterySection from '@lite/sections/LotterySection.vue';
import { useAuthStore } from '@/stores/auth';

const authStore = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(authStore);

function openLogin() {
  authStore.showLoginModal = true;
}
</script>

<template>
  <div class="lottery-page">
    <LotterySection :logged-in="isLoggedIn" :user-id="userInfo.id" @require-login="openLogin()" />
  </div>
</template>

<style scoped>
.lottery-page {
  min-height: calc(100dvh - 72px);
  background: var(--lite-bg);
}

@media (max-width: 768px) {
  .lottery-page {
    min-height: calc(100dvh - 56px);
  }
}
</style>
