<template>
  <!--
    消息中心首屏骨架（2026-12-22）。
    AsyncMessages 之前没有 loadingComponent：chunk 拉取期间（delay 120ms + 网络）
    消息 tab 渲染成「无声空白」—— 桌面从其他页面切进「消息」时整块白。
    骨架按消息中心的真实结构画：页头 chips 行 + 列表行（头像 + 两行字 + 时间格），
    占位高度与真实条目一致，加载完成时不重排。

    ⚠️ 裸 div.boh-skeleton 必须显式 import 全局 skeleton.css（同 ProfileHomeSkeleton），
       否则占位块透明、兜底仍是纯白。
  -->
  <div class="messages-skeleton" aria-hidden="true">
    <div class="msk-chips">
      <span
        v-for="i in 4"
        :key="`msk-chip-${i}`"
        class="msk-chip boh-skeleton"
        :class="{ 'msk-chip--narrow': i % 2 === 0 }"
      ></span>
    </div>
    <div class="msk-list">
      <div v-for="i in 6" :key="`msk-row-${i}`" class="msk-row">
        <div class="msk-avatar boh-skeleton"></div>
        <div class="msk-lines">
          <div class="msk-line msk-line--title boh-skeleton"></div>
          <div class="msk-line msk-line--text boh-skeleton"></div>
        </div>
        <div class="msk-line msk-line--meta boh-skeleton"></div>
      </div>
    </div>
  </div>
</template>

<script setup>
import '@/components/ui/skeleton.css';
</script>

<style scoped>
.messages-skeleton {
  width: 100%;
  padding: 18px 16px 28px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.msk-chips {
  display: flex;
  align-items: center;
  gap: 8px;
}

.msk-chip {
  width: 64px;
  height: 30px;
  border-radius: 999px;
}

.msk-chip--narrow {
  width: 48px;
}

.msk-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.msk-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 14px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--liquid-text-primary) 3%, transparent);
}

.msk-avatar {
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  border-radius: 50%;
}

.msk-lines {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.msk-line {
  height: 12px;
  border-radius: 6px;
}

.msk-line--title {
  width: 46%;
}

.msk-line--text {
  width: 72%;
  opacity: 0.7;
}

.msk-line--meta {
  width: 40px;
  flex: 0 0 auto;
  opacity: 0.6;
}
</style>
