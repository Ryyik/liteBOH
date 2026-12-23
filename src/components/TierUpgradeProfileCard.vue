<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useAuthStore } from '@/stores/auth';
import {
  loadAvatarFrameData,
  resolveFrameByUrl,
  useAvatarFrame,
} from '@/composables/useAvatarFrame.js';
import { useUserTier } from '@/composables/useUserTier.js';
import { buildUpgradeCardModel } from '@/composables/useTierUpgradeCelebration.js';
import { getProfileCardSnapshot } from '@/utils/api/profile-api.js';
import { getCloudinaryDisplayUrl } from '@/utils/cloudinary-client.js';

const props = defineProps({
  tier: { type: String, default: 'pro' },
  reduce: { type: Boolean, default: false },
});

const authStore = useAuthStore();
const { getNicknameClass, fetchUserTiersBatch } = useUserTier();
const avatarFailed = ref(false);
const coverFailed = ref(false);
/** 服务端 profiles 快照：未回来前为 null（先用 userInfo 预填不空屏），回来后以真实配置为准 */
const profileSnapshot = ref(null);
const statsReady = ref(false);
const nicknameClass = ref('');

const model = computed(() =>
  buildUpgradeCardModel(authStore.userInfo || {}, {
    tier: props.tier,
    profile: profileSnapshot.value,
    nicknameClass: nicknameClass.value,
  }),
);
const showAvatar = computed(() => Boolean(model.value.avatarUrl) && !avatarFailed.value);
const coverDisplayUrl = computed(() => getCloudinaryDisplayUrl(model.value.coverUrl));
const showCover = computed(() => Boolean(coverDisplayUrl.value) && !coverFailed.value);
const tierRef = computed(() => model.value.tier);
const { effectiveFrame, ownedIds } = useAvatarFrame(tierRef);

/* 头像框口径：快照回来后优先按服务端 profiles.avatar_frame_url 反查（含远端框与真实 scale）；
   服务端为空则跟本机佩戴态（兼容刚换上还没同步完）；快照未回来先用本机佩戴态兜底。 */
const displayFrame = computed(() => {
  if (!profileSnapshot.value) return effectiveFrame.value;
  const serverUrl = String(profileSnapshot.value.avatarFrameUrl || '').trim();
  if (!serverUrl) return effectiveFrame.value;
  const found = resolveFrameByUrl(serverUrl);
  if (!found || !found.url || !ownedIds.value.includes(found.id)) return null;
  return found;
});

const frameStyle = computed(() => {
  const frame = displayFrame.value;
  if (!frame?.url) return null;
  return {
    '--boh-avatar-frame-url': `url(${frame.url})`,
    '--boh-avatar-frame-scale': String(frame.scale || 1.24),
  };
});

let disposed = false;
async function loadRealProfile(userId) {
  if (!userId) return;
  const [snapshotResult] = await Promise.all([
    getProfileCardSnapshot(userId),
    loadAvatarFrameData(),
    fetchUserTiersBatch([userId]).catch(() => null),
  ]);
  if (disposed) return;
  nicknameClass.value = getNicknameClass(userId);
  if (snapshotResult?.ok && snapshotResult.data) {
    profileSnapshot.value = snapshotResult.data;
    statsReady.value = true;
    avatarFailed.value = false;
    coverFailed.value = false;
  }
}

onMounted(() => {
  void loadRealProfile(authStore.userInfo?.id);
});
onBeforeUnmount(() => {
  disposed = true;
});
</script>

<template>
  <article
    class="tu-card"
    :class="[`is-${model.tier}`, { 'is-reduce': reduce }]"
    :data-tier="model.tier"
    aria-label="订阅资料卡"
  >
    <div class="tu-card-cover">
      <img
        v-if="showCover"
        class="tu-card-cover-img"
        :src="coverDisplayUrl"
        alt=""
        @error="coverFailed = true"
      />
      <div v-if="showCover" class="tu-card-cover-scrim" aria-hidden="true"></div>
    </div>
    <span class="tu-card-sheen" aria-hidden="true"></span>

    <div class="tu-card-identity-stack">
      <span class="tu-card-watermark" aria-hidden="true">{{ model.watermarkText }}</span>
      <div class="tu-card-identity">
        <span class="boh-avatar-wrap tu-card-avatar-wrap">
          <span class="tu-card-avatar">
            <img
              v-if="showAvatar"
              class="tu-card-avatar-img"
              :src="model.avatarUrl"
              alt="头像"
              @error="avatarFailed = true"
            />
            <span v-else class="tu-card-avatar-initial">{{ model.initial }}</span>
          </span>
          <span
            v-if="frameStyle"
            class="boh-avatar-frame"
            :style="frameStyle"
            aria-hidden="true"
          ></span>
        </span>

        <div class="tu-card-copy">
          <div class="tu-card-name-row">
            <h3 class="tu-card-name" :class="model.nicknameClass">{{ model.username }}</h3>
            <span class="tu-card-badge" :class="`is-${model.tier}`">{{ model.displayName }}</span>
          </div>
          <p class="tu-card-bio">{{ model.bio }}</p>
          <div v-if="statsReady && model.stats" class="tu-card-stats">
            <span class="tu-stat"
              ><strong class="tu-stat-num">{{ model.stats.followers }}</strong
              ><span class="tu-stat-label">粉丝</span></span
            >
            <span class="tu-stat"
              ><strong class="tu-stat-num">{{ model.stats.following }}</strong
              ><span class="tu-stat-label">关注</span></span
            >
            <span class="tu-stat"
              ><strong class="tu-stat-num">{{ model.stats.posts }}</strong
              ><span class="tu-stat-label">发帖</span></span
            >
          </div>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.tu-card {
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: 20px;
  background: var(--boh-surface-card, #ffffff);
  border: 1px solid var(--liquid-border-strong);
  box-shadow: var(--liquid-shadow-overlay);
}

.tu-card-cover {
  position: relative;
  height: 104px;
  overflow: hidden;
}
.tu-card.is-pro .tu-card-cover {
  background: linear-gradient(135deg, #e8edf4 0%, #cfd9e6 58%, #f3f5f9 100%);
}
.tu-card.is-max .tu-card-cover {
  background: linear-gradient(135deg, #f8ecd2 0%, #e7c889 55%, #fcf6e8 100%);
}
.tu-card.is-ultra .tu-card-cover {
  background: linear-gradient(135deg, #efe9fc 0%, #d9e8fc 45%, #fce8f6 100%);
}
.tu-card-cover-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.tu-card-cover-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.24), rgba(15, 23, 42, 0.02));
  pointer-events: none;
}

.tu-card-sheen {
  position: absolute;
  top: -20%;
  bottom: -20%;
  left: 0;
  width: 36%;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.45) 50%,
    rgba(255, 255, 255, 0) 100%
  );
  pointer-events: none;
  transform: translateX(-150%) rotate(14deg);
  opacity: 0;
  animation: tu-sheen-pass calc(var(--duration-page) * 1.5) var(--ease-emphasized)
    var(--duration-base) both;
}

.tu-card-identity-stack {
  position: relative;
  isolation: isolate;
  padding: 0 20px 20px;
}

.tu-card-watermark {
  position: absolute;
  top: 28px;
  right: 18px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.05em;
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  z-index: -1;
  opacity: var(--tu-wm-opacity, 1);
  animation: tu-wm-reveal calc(var(--motion-morph-in) + var(--duration-base)) var(--ease-out)
    calc(var(--motion-stagger) * 2) both;
}
.tu-card.is-pro .tu-card-watermark {
  --tu-wm-opacity: 1;
  font-size: 92px;
  color: color-mix(in srgb, var(--liquid-text-primary) 7%, transparent);
}
.tu-card.is-max .tu-card-watermark {
  --tu-wm-opacity: 1;
  font-size: 104px;
  background: var(--tier-wm-max-bg);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.tu-card.is-ultra .tu-card-watermark {
  --tu-wm-opacity: 0.26;
  top: 34px;
  font-size: 78px;
  background: var(--tier-wm-ultra-bg);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.tu-card-identity {
  position: relative;
  z-index: 1;
  animation: tu-copy-enter var(--motion-enter) var(--ease-out) var(--motion-stagger) both;
}

.tu-card-avatar-wrap {
  display: block;
  width: 68px;
  height: 68px;
  margin-top: -34px;
}
.tu-card-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 68px;
  height: 68px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--boh-surface-card, #ffffff);
  box-shadow: 0 0 0 3px var(--boh-surface-card, #ffffff);
}
.tu-card-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.tu-card-avatar-initial {
  font-size: 24px;
  font-weight: 700;
  line-height: 1;
  color: var(--liquid-text-primary);
}

.tu-card-copy {
  margin-top: 12px;
}
.tu-card-name-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.tu-card-name {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--liquid-text-primary);
  word-break: break-word;
}
.tu-card-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  white-space: nowrap;
}
.tu-card-badge.is-pro {
  background: rgba(142, 154, 175, 0.1);
  color: #8e9aaf;
}
.tu-card-badge.is-max {
  background: rgba(184, 137, 11, 0.1);
  color: #b8860b;
}
.tu-card-badge.is-ultra {
  background: rgba(142, 68, 173, 0.1);
  color: #8e44ad;
}
.tu-card-bio {
  margin: 8px 0 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--liquid-text-secondary);
  overflow-wrap: break-word;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.tu-card-stats {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 10px;
}
.tu-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}
.tu-stat-num {
  font-size: 14px;
  font-weight: 700;
  color: var(--liquid-text-primary);
  font-variant-numeric: tabular-nums;
}
.tu-stat-label {
  font-size: 12px;
  color: var(--liquid-text-secondary);
}

.tu-card {
  animation: tu-card-enter var(--motion-morph-in-near) var(--ease-emphasized) both;
}

@keyframes tu-card-enter {
  from {
    opacity: 0;
    transform: translateY(18px) scale(0.975);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes tu-wm-reveal {
  from {
    opacity: 0;
    transform: translateY(12px) scale(1.05);
  }
  to {
    opacity: var(--tu-wm-opacity, 1);
    transform: translateY(0) scale(1);
  }
}

@keyframes tu-copy-enter {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes tu-sheen-pass {
  from {
    opacity: 0;
    transform: translateX(-150%) rotate(14deg);
  }
  25% {
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: translateX(360%) rotate(14deg);
  }
}

.tu-card.is-reduce,
.tu-card.is-reduce .tu-card-identity,
.tu-card.is-reduce .tu-card-watermark,
.tu-card.is-reduce .tu-card-sheen {
  animation: none;
}
.tu-card.is-reduce .tu-card-watermark {
  transform: none;
  opacity: var(--tu-wm-opacity, 1);
}
.tu-card.is-reduce .tu-card-sheen {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .tu-card,
  .tu-card-identity,
  .tu-card-watermark,
  .tu-card-sheen {
    animation: none;
  }
  .tu-card-watermark {
    transform: none;
    opacity: var(--tu-wm-opacity, 1);
  }
  .tu-card-sheen {
    display: none;
  }
}
</style>
