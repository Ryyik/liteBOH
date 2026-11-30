<script setup>
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { RouterView, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import LiteNav from './components/LiteNav.vue';
import LiteLoginModal from './components/LiteLoginModal.vue';

const authStore = useAuthStore();
const { showLoginModal } = storeToRefs(authStore);
const route = useRoute();

/* 交换礼物是全屏沉浸页，自带返回按钮，不叠站点导航 */
const showNav = computed(() => !route.meta.hideNav);
</script>

<template>
  <div class="lite-root" :class="{ 'is-immersive': !showNav }">
    <LiteNav v-if="showNav" />

    <main class="lite-main">
      <RouterView />
    </main>

    <LiteLoginModal :open="showLoginModal" @close="showLoginModal = false" />
  </div>
</template>

<style>
.lite-root {
  min-height: 100dvh;
}

.lite-main {
  padding-top: 56px;
}

.lite-root.is-immersive .lite-main {
  padding-top: 0;
}

@media (max-width: 720px) {
  .lite-main {
    padding-bottom: 24px;
  }
}
</style>
