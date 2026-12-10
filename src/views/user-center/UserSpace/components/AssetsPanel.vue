<script setup>
/**
 * AssetsPanel — 资产面板容器（P3-S3 从 UserSpaceMain 抽出）。
 *
 * 承载「资产」档位：hub（AssetsHubPanel）⇄ sponsor（SponsorPanel），
 * 供**两处宿主**共用：资产 tab（section 随 assetsSection）与设置右栏（showSponsor=false，永远 hub）。
 *
 * 关键约束（均有实测记录）：
 * · hub ⇄ sponsor **禁 <transition mode="out-in">**：离场元素移除后 isLeaving 不复位，新分支只渲染
 *   注释节点 → 内容区纯白（2026-10-26 实测）。入场动效由 .profile-subpage-shell 自带的
 *   userspace-subpage-in 负责（两个子面板都带该类）。保持裸 v-if / v-else。
 * · 根是 fragment（两条分支）→ 必须 inheritAttrs:false + 两条分支都 v-bind="$attrs"，
 *   否则 class="assets-inline" 落到 fragment 会出 Vue warn 且丢样式。
 * · 积分卡 7 refs 读 usePointsCard 的**模块级单例**（宿主与右栏两实例共用同一份真源）；
 *   裁剪浮层与卡面上传(crop→uploadPointsCardFile)仍留宿主，面板只 emit('pick-points-card-file')。
 * · sponsor 状态在本面板自持；进入 sponsor 档时自重置（宿主的 openSponsorPage 只负责切 tab + 定档）。
 */
import { computed, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';
import { showIsland } from '@/composables/useIsland.js';
import { createPanelAsync } from '@/utils/async-component.js';
import { logger } from '@/utils/logger.js';
import { supabase } from '@/utils/supabase-client.js';
import sponsorQrImage from '@/assets/images/qrcode.webp';
import { usePointsCard } from '../composables/usePointsCard.js';

defineOptions({ inheritAttrs: false });

const props = defineProps({
  initialView: { type: String, default: '' },
  /** 'hub' | 'sponsor'（单向：宿主是唯一写入方） */
  section: { type: String, default: 'hub' },
  /** 设置右栏传 false —— 永不进 sponsor 档 */
  showSponsor: { type: Boolean, default: true },
  /** 与宿主同一个 shallowReactive（usePointsCard 的 redeem 依赖） */
  userStats: { type: Object, default: null },
  isHomeCatActive: { type: Boolean, default: false },
});
const emit = defineEmits(['view-change', 'sponsor', 'back', 'pick-points-card-file', 'alert']);

const AssetsHubPanel = createPanelAsync(() => import('./AssetsHubPanel.vue'), {
  label: 'AssetsHubPanel',
});
const SponsorPanel = createPanelAsync(() => import('./SponsorPanel.vue'), {
  label: 'SponsorPanel',
});

const authStore = useAuthStore();
const { userInfo } = storeToRefs(authStore);
const dialog = useConfirmDialog();

const showAlert = (type, title, message) => emit('alert', type, title, message);
const showTopNavStatus = (payload) => showIsland.notify(payload);

const {
  selectPointsCardPreset,
  setPointsCardSkin,
  redeemPointsCardCats,
  deletePointsCardPreset,
  loadPointsCardData,
  pointsCardPresets,
  pointsCardPresetQuota,
  isPointsCardPresetsLoading,
  isPointsCardPresetQuotaLoading,
  isPointsCardCatsUnlocked,
  isRedeemingPointsCardCats,
  isUploadingPointsCard,
} = usePointsCard({
  supabase,
  authStore,
  userInfo,
  userStats: props.userStats,
  dialog,
  showTopNavStatus,
  showAlert,
  logger,
});

/** 配额守卫在面板内做；真正点隐藏 input 仍归宿主（与头像/背景共用裁剪浮层） */
const handlePointsCardClick = () => {
  if (isUploadingPointsCard.value) return;
  if (!isPointsCardPresetQuotaLoading.value && !pointsCardPresetQuota.value.canAdd) {
    showTopNavStatus({
      title: '卡面已达上限',
      message: `当前会员最多保存 ${pointsCardPresetQuota.value.capacity} 张自定义卡面`,
      icon: 'warning',
      type: 'warning',
      durationMs: 3600,
    });
    return;
  }
  emit('pick-points-card-file');
};

// ── 赞助档：状态自持 ────────────────────────────────────────────────
const sponsorMethod = ref('wechat');
const sponsorQrVisible = ref(false);
const sponsorQrLoading = ref(false);
const sponsorQrLoadFailed = ref(false);
const sponsorCatBurstKey = ref(0);
const sponsorQrImageUrl = sponsorQrImage;
const sponsorMethods = [
  { id: 'wechat', label: 'VX', desc: '微信赞赏码扫码', icon: 'VX', disabled: false },
  { id: 'alipay', label: '支付宝', desc: '暂不支持', icon: 'AL', disabled: true },
];
const sponsorStatusText = computed(() => (sponsorMethod.value === 'wechat' ? '可用' : '暂不支持'));

const selectSponsorMethod = (methodId) => {
  sponsorMethod.value = methodId;
  if (methodId === 'alipay') {
    showAlert('info', '暂不支持', '支付宝赞助暂未开放，当前仅支持微信方式。');
  }
};

const startSponsorFlow = () => {
  if (sponsorMethod.value !== 'wechat') {
    showAlert('info', '暂不支持', '请选择微信方式查看赞赏码。');
    return;
  }
  showSponsorQr();
};

let sponsorQrTimer = null;

const showSponsorQr = () => {
  if (sponsorMethod.value !== 'wechat') return;
  sponsorCatBurstKey.value += 1;
  if (sponsorQrVisible.value && !sponsorQrLoadFailed.value) {
    sponsorQrLoading.value = false;
    return;
  }
  sponsorQrVisible.value = true;
  sponsorQrLoadFailed.value = false;
  sponsorQrLoading.value = true;
  clearTimeout(sponsorQrTimer);
  sponsorQrTimer = setTimeout(() => {
    if (sponsorQrLoading.value) {
      sponsorQrLoading.value = false;
      sponsorQrLoadFailed.value = true;
    }
  }, 8000);
};

const handleSponsorQrLoad = () => {
  sponsorQrLoading.value = false;
  sponsorQrLoadFailed.value = false;
};

const handleSponsorQrError = () => {
  sponsorQrLoading.value = false;
  sponsorQrLoadFailed.value = true;
};

/* 进入 sponsor 档时自重置（宿主的 openSponsorPage 只切 tab + 定档，不再碰 sponsor 态；
   这样两实例各自持有自己的 sponsor 态、互不串）。 */
watch(
  () => props.section,
  (next) => {
    if (next === 'sponsor') {
      sponsorMethod.value = 'wechat';
      sponsorQrVisible.value = false;
      sponsorQrLoading.value = false;
      sponsorQrLoadFailed.value = false;
    }
  },
);
</script>

<template>
  <!-- ⚠️ hub ↔ sponsor 刻意不用 <transition mode="out-in">：离场元素移除后 isLeaving 不复位，
       新分支只渲染注释节点 → 内容区纯白（2026-10-26 实测）。入场动效由 .profile-subpage-shell
       自带的 userspace-subpage-in 负责：两个面板都带这个类，切来切去都有 260ms 淡入。 -->
  <AssetsHubPanel
    v-if="section !== 'sponsor' || !showSponsor"
    key="assets-hub"
    v-bind="$attrs"
    :initial-view="initialView"
    :points-card-presets="pointsCardPresets"
    :is-points-card-presets-loading="isPointsCardPresetsLoading"
    :points-card-preset-capacity="pointsCardPresetQuota.capacity"
    :is-points-card-preset-quota-loading="isPointsCardPresetQuotaLoading"
    :points-card-cats-unlocked="isPointsCardCatsUnlocked"
    :is-redeeming-points-card-cats="isRedeemingPointsCardCats"
    @upload-points-card="handlePointsCardClick"
    @set-points-card-skin="setPointsCardSkin"
    @select-points-card-preset="selectPointsCardPreset"
    @delete-points-card-preset="deletePointsCardPreset"
    @redeem-points-card-cats="redeemPointsCardCats"
    @load-points-card-data="loadPointsCardData"
    @sponsor="emit('sponsor')"
    @view-change="(v) => emit('view-change', v)"
  />
  <SponsorPanel
    v-else
    key="assets-sponsor"
    v-bind="$attrs"
    :is-home-cat-active="isHomeCatActive"
    :sponsor-methods="sponsorMethods"
    :sponsor-method="sponsorMethod"
    :sponsor-status-text="sponsorStatusText"
    :sponsor-qr-visible="sponsorQrVisible"
    :sponsor-qr-load-failed="sponsorQrLoadFailed"
    :sponsor-qr-loading="sponsorQrLoading"
    :sponsor-qr-image-url="sponsorQrImageUrl"
    :sponsor-cat-burst-key="sponsorCatBurstKey"
    @back="emit('back')"
    @start-flow="startSponsorFlow"
    @select-method="selectSponsorMethod"
    @show-qr="showSponsorQr"
    @qr-load="handleSponsorQrLoad"
    @qr-error="handleSponsorQrError"
  />
</template>
