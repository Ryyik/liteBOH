<script setup>
import { onMounted } from 'vue';
import { useHomeHeroesStore } from '@/stores/homeHeroes';
import OfficialHeroStage from '@/views/Home/components/OfficialHeroStage.vue';

/* 官方页 = 主站「官方」分区原样：OfficialHeroStage 内含英雄区渲染与全部弹窗
   （遇见福州 / 八周年信件 / Cloud+ / 纪念海报 / 生日），这些操作都在本站内完成。 */
const store = useHomeHeroesStore();

onMounted(() => {
  void store.fetchPublished();
});
</script>

<template>
  <div class="official-page">
    <OfficialHeroStage />
  </div>
</template>

<style scoped>
.official-page {
  width: 100%;
  min-height: calc(100dvh - 72px);
  padding: 12px 0 64px;
  background: var(--lite-bg);
}

@media (max-width: 768px) {
  .official-page {
    min-height: calc(100dvh - 56px);
  }
}
</style>
