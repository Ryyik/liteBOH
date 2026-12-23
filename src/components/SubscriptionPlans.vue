<template>
  <main ref="pageRoot" class="apple-pricing v2">
    <!-- 本页只保留卡片与问答：四档常显 + 扇形翻页 -->
    <section class="cards-wrap" aria-label="会员套餐">
      <div v-if="canShowTrial" class="trial-banner reveal">
        <div class="trial-text">
          <strong>免费试用 Pro 3 天</strong
          ><span>完整体验 Pro 档权益，每个账号限一次，无需付积分。</span>
        </div>
        <button
          class="trial-button"
          type="button"
          :disabled="isSubmitting || isLoadingSubscriptions"
          @click="handleStartTrial"
        >
          {{ isSubmitting ? '开启中…' : '免费试用' }}
        </button>
      </div>
      <div v-else-if="isTrialing" class="trial-banner trialing reveal">
        <div class="trial-text">
          <strong>正在试用 Pro（剩余 {{ trialRemainingDays }} 天）</strong
          ><span>试用权益已生效，升级正式版可享更长有效期。</span>
        </div>
        <button
          class="trial-button ghost"
          type="button"
          :disabled="isSubmitting || isLoadingSubscriptions"
          @click="handleTrialUpgrade"
        >
          升级正式版
        </button>
      </div>

      <!-- 2026-12-02 扇形翻页：四档常显，钉住滚动翻页（主卡立正、其余卡扇形退后）。
           横竖屏同一套效果；仅 reduced-motion 或过矮视口（横屏手机）退化为静态单列。 -->
      <!-- React 玻璃岛挂载点（src/islands/subscription/SubscriptionFanIsland.tsx）。
           路由宿主与内嵌宿主（AssetsHubPanel）都传 :react-stage="true"；?glass 开 +
           有 WebGL2 + 模块加载成功时出现；未就绪时下面是原版 Vue 模板（兜底）。
           Vue 仍持有钉住 / 翻页 / 状态，React 只画这一块受控视图。 -->
      <div v-show="islandReady" ref="islandAnchor" class="boh-island"></div>
      <div
        v-if="!islandReady"
        ref="fanPin"
        class="fan-pin"
        :class="{ 'is-static': fanStatic }"
        aria-label="会员套餐"
      >
        <div ref="fanSticky" class="fan-sticky">
          <div class="fan-head">
            <p class="fan-name">
              <span :key="fanActivePlan?.name || ''" class="fan-name-in">{{
                fanActivePlan?.name || ''
              }}</span>
            </p>
            <div class="fan-head-right">
              <span :key="fanActive" class="fan-counter-in fan-counter"
                >{{ String(fanActive + 1).padStart(2, '0') }} /
                {{ String(fanPlans.length).padStart(2, '0') }}</span
              >
              <span class="fan-dots" role="tablist" aria-label="计划切换">
                <button
                  v-for="(p, i) in fanPlans"
                  :key="p.code"
                  type="button"
                  role="tab"
                  :aria-selected="fanActive === i"
                  :aria-label="p.name"
                  :class="{ on: fanActive === i }"
                  @click="fanJumpTo(i)"
                />
              </span>
              <!-- 年付切换按钮并进卡区头部（原额度条已删） -->
              <button type="button" class="billing-toggle" @click="toggleBilling">
                <span>{{ billingCycle === BILLING_YEARLY ? '年付 · 省 17%' : '切换年付' }}</span>
                <ChevronDown :size="13" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div ref="fanStage" class="fan-stage">
            <article
              v-for="(plan, i) in fanPlans"
              :key="plan.code"
              class="plan-card fan-card"
              :class="{ 'is-active': fanActive === i }"
              :data-tier="plan.code"
              :data-fan-i="i"
              @click="onFanCardClick(i)"
            >
              <div class="plan-head">
                <h2>{{ plan.name }}</h2>
                <p v-if="plan.featured"><span class="rec-inline">最受欢迎</span></p>
              </div>
              <div class="price" aria-live="polite">
                <Transition :name="priceDir >= 0 ? 'num-next' : 'num-prev'" mode="out-in">
                  <strong :key="billingCycle + plan.code" class="price-num">{{
                    tweenedPrice(plan)
                  }}</strong>
                </Transition>
                <span class="price-per"
                  >积分 / {{ billingCycle === BILLING_YEARLY ? '年' : '月' }}</span
                >
              </div>
              <p class="price-note">
                <span v-if="plan.monthlyCost && billingCycle === BILLING_YEARLY"
                  >相当于 {{ Math.round(calculatePrice(plan) / 12) }} 积分 / 月 ·
                </span>
                <span
                  v-if="plan.monthlyCost && billingCycle === BILLING_YEARLY"
                  :key="billingCycle"
                  class="save-badge pop"
                  >省 {{ plan.monthlyCost * 2 }} 积分</span
                >
                <span v-else>&nbsp;</span>
              </p>
              <!-- 权益在上、订阅按钮在最下方 -->
              <ul class="benefits">
                <li v-for="item in plan.features" :key="item">
                  <span class="tick" aria-hidden="true"><Check :size="13" /></span>{{ item }}
                </li>
              </ul>
              <button
                class="subscribe"
                :class="{ active: plan.status === 'active', ghost: plan.status === 'blocked' }"
                :disabled="
                  plan.status === 'active' ||
                  plan.status === 'blocked' ||
                  isSubmitting ||
                  isLoadingSubscriptions
                "
                @click.stop="handleSubscribe(plan)"
              >
                {{ getButtonText(plan) }}
              </button>
            </article>
          </div>
          <button
            v-if="!fanStatic"
            type="button"
            class="fan-hint"
            :class="{ show: fanHintShow }"
            aria-label="向下滚动翻页，查看下一个档位"
            @click="fanJumpTo(1)"
          >
            <span>向下滚动 · 翻一页</span><ChevronDown :size="14" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>

    <!-- Coding 附加包（Token Plan 包）：与主订阅共存，积分购买 -->
    <!-- 2026-10-20：Coding 附加包区块整体下线（plans/030 §5）。
       恢复请从 git 历史取模板，不要凭记忆重写。 -->

    <!-- 问答：3D 竖向翻牌（钉住滚动，复用计划卡的零抖动原生 sticky；一次一张、一问一答全显） -->
    <section class="faq-deck" aria-labelledby="faq-title">
      <p class="kicker center reveal">问答</p>
      <h2 id="faq-title" class="section-title center reveal">常见问题</h2>
      <div ref="faqPin" class="faq-pin" :class="{ 'is-static': faqStatic }" aria-label="常见问题">
        <div ref="faqSticky" class="faq-sticky">
          <div class="faq-head">
            <p class="faq-name">
              <span>问答<small>上下滑动 · 翻看下一问</small></span>
            </p>
            <div class="faq-progress">
              <span class="faq-counter"
                >{{ String(faqActive + 1).padStart(2, '0') }} /
                {{ String(faqList.length).padStart(2, '0') }}</span
              >
              <span class="faq-dots" role="tablist" aria-label="问题切换">
                <button
                  v-for="(item, i) in faqList"
                  :key="item.q"
                  type="button"
                  role="tab"
                  :aria-selected="faqActive === i"
                  :aria-label="item.q"
                  :class="{ on: faqActive === i }"
                  @click="faqJumpTo(i)"
                />
              </span>
            </div>
          </div>
          <div ref="faqStage" class="faq-stage">
            <article
              v-for="(item, i) in faqList"
              :key="item.q"
              class="faq-card"
              :class="{ 'is-active': faqActive === i }"
              :data-faq-i="i"
            >
              <h3 class="faq-q">{{ item.q }}</h3>
              <div class="faq-a">
                <p v-for="paragraph in item.a" :key="paragraph">{{ paragraph }}</p>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>

    <Transition name="modal">
      <div
        v-if="showModal || showConfirmModal"
        class="modal-overlay liquid-glass--overlay"
        @click="closeAllModals"
      >
        <section
          class="payment-sheet liquid-glass--strong"
          role="dialog"
          aria-modal="true"
          @click.stop
        >
          <button class="close-button" type="button" aria-label="关闭" @click="closeAllModals">
            <X :size="19" />
          </button>
          <p class="section-kicker">BOH SUBSCRIPTION</p>
          <div class="payment-card-wrap">
            <PointsCard
              :points="currentPoints"
              :username="userInfo?.username || '未命名用户'"
              tier-label="BOH"
              :skin="userInfo?.pointsCardSkin || 'blank'"
              :image-url="userInfo?.pointsCardImageUrl || ''"
              compact
            />
          </div>
          <template v-if="showConfirmModal">
            <h2>确认订阅</h2>
            <p class="sheet-desc">请确认你选择的订阅计划与计费周期，确认后将扣除对应积分。</p>
          </template>
          <template v-else>
            <h2>积分不足</h2>
            <p class="sheet-desc">
              当前积分不足以{{ currentService?.status === 'upgradable' ? '升级至' : '订阅' }}
              {{ currentService?.name }}，请先补充积分后再试。
            </p>
          </template>
          <div v-if="showConfirmModal" class="summary-list">
            <div class="summary-row">
              <span>订阅计划</span><strong>{{ confirmPlan?.name }}</strong>
            </div>
            <div class="summary-row">
              <span>计费时长</span
              ><strong>{{ billingCycle === BILLING_YEARLY ? '单年 (12 个月)' : '单月' }}</strong>
            </div>
            <template v-if="confirmPlanPreview">
              <div class="summary-row">
                <span>当前订阅抵扣</span
                ><strong
                  >−{{ confirmPlanPreview.credit }} 积分（剩余
                  {{ confirmPlanPreview.remainingDays }} 天）</strong
                >
              </div>
            </template>
            <div v-else-if="confirmPlan?.status === 'renew'" class="summary-row">
              <span>生效方式</span><strong>当前订阅到期后顺延</strong>
            </div>
            <div class="summary-row accent">
              <span>需扣除积分</span><strong>{{ confirmDue }} 积分</strong>
            </div>
          </div>
          <div v-else class="summary-list">
            <div class="summary-row">
              <span>当前积分</span><strong>{{ currentPoints }} 积分</strong>
            </div>
            <div class="summary-row">
              <span>所需积分</span><strong>{{ requiredCostFor(currentService) }} 积分</strong>
            </div>
            <div class="summary-row accent shortage">
              <span>积分差额</span
              ><strong
                >{{ Math.max(0, requiredCostFor(currentService) - currentPoints) }} 积分</strong
              >
            </div>
          </div>
          <button
            v-if="showConfirmModal"
            class="checkout-button"
            type="button"
            @click="confirmSubscribe"
          >
            确认订阅
          </button>
          <button v-else class="checkout-button" type="button" @click="closeAllModals">
            我知道了
          </button>
        </section>
      </div>
    </Transition>
    <Teleport to="body">
      <Transition name="recharge-modal">
        <div
          v-if="showRechargeModal"
          class="recharge-overlay"
          @click.self="showRechargeModal = false"
        >
          <section
            class="recharge-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="subscription-recharge-title"
            @click.stop
          >
            <button
              ref="rechargeCloseRef"
              class="recharge-close"
              type="button"
              aria-label="关闭充值积分"
              @click="showRechargeModal = false"
            >
              <X :size="17" :stroke-width="2" />
            </button>
            <span class="recharge-kicker">积分服务</span>
            <h2 id="subscription-recharge-title">充值积分</h2>
            <p>扫描收款码并备注 UID，管理员确认后会为你补充积分。</p>
            <div class="recharge-qr-frame">
              <img :src="sponsorQrImage" alt="积分充值收款二维码" />
            </div>
            <span class="recharge-uid">UID · {{ String(userInfo?.id || '').slice(0, 8) }}</span>
          </section>
        </div>
      </Transition>
    </Teleport>
  </main>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { Check, ChevronDown, X } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import {
  getMySubscriptions,
  subscribeWithPoints,
  startSubscriptionTrial,
} from '@/utils/api/subscription-api.js';
import { clearUserTierCache } from '@/utils/api/api-key-runtime-api.js';
import { useUserTier } from '@/composables/useUserTier.js';
import {
  celebrateTierUpgrade,
  shouldCelebrateSubscriptionAction,
} from '@/composables/useTierUpgradeCelebration.js';
import { showIsland } from '@/composables/useIsland.js';
import SubscriptionNavIsland from '@/components/SubscriptionNavIsland.vue';
import PointsCard from '@/views/user-center/UserSpace/components/PointsCard.vue';
import { logger } from '@/utils/logger.js';
import {
  PLAN_AI_POINT_MULTIPLIERS,
  PLAN_AI_QUOTA_MULTIPLES,
  PLAN_BIRTHDAY_GIFTS,
  PLAN_CLOUD_STORAGE_LIMIT_BYTES,
  PLAN_DISPLAY_NAMES,
  PLAN_IMAGE_DAILY_LIMITS,
  PLAN_IMAGE_POST_LIMITS,
  PLAN_LOTTERY_PITY_THRESHOLDS,
  TIER_NICKNAME_COLORS,
  tierRank,
} from '@/utils/subscription-benefits.js';
import { formatCloudStorageSize } from '@/utils/cloud-storage-accounting.js';
import sponsorQrImage from '@/assets/images/qrcode.webp';

const BILLING_MONTHLY = 'monthly';
const BILLING_YEARLY = 'yearly';
/* reactStage：两个宿主都传（路由页 + AssetsHubPanel），React 岛只负责画卡组；
   钉住 / 翻页 / 静态降级仍由本组件计算。 */
const props = defineProps({
  reactStage: { type: Boolean, default: false },
});
const authStore = useAuthStore();
const { userInfo } = storeToRefs(authStore);
const { setTierCache } = useUserTier();
const billingCycle = ref(BILLING_MONTHLY);
const priceDir = ref(1);
const toolbarRef = ref(null);
const pointsBump = ref(false);
let bumpTimer = null;
let scrollTick = false;
const currentPoints = ref(0);
const subscriptions = ref([]);
const activeSubscriptions = ref({});
const isSubmitting = ref(false);
const isLoadingSubscriptions = ref(false);
const showModal = ref(false);
const showConfirmModal = ref(false);
const showRechargeModal = ref(false);
/** 充值弹窗关闭按钮：打开时焦点移入（role="dialog" + aria-modal 的语义要求） */
const rechargeCloseRef = ref(null);
let rechargePrevFocus = null;
/** 模态必须能键盘退出（2026-10-27 实测：Esc 原本无效）。遮罩已 Teleport 到 body，监听挂 document。 */
const handleRechargeKeydown = (event) => {
  if (event.key === 'Escape' && showRechargeModal.value) showRechargeModal.value = false;
};
watch(showRechargeModal, (open) => {
  if (open) {
    rechargePrevFocus = document.activeElement;
    document.addEventListener('keydown', handleRechargeKeydown);
    void nextTick(() => rechargeCloseRef.value?.focus?.());
    return;
  }
  document.removeEventListener('keydown', handleRechargeKeydown);
  if (rechargePrevFocus?.isConnected) rechargePrevFocus.focus?.();
  rechargePrevFocus = null;
});
onUnmounted(() => document.removeEventListener('keydown', handleRechargeKeydown));
const currentService = ref(null);
const confirmPlan = ref(null);
let revealObserver = null;

/* 价格数字滚动：rAF tween，只动展示。
   2026-11-04 实现抽为 utils/tween-number.js 单源（签到/钱包/积分共用），此处只导入。 */
import { tweenNumber } from '@/utils/tween-number.js';

const displayPrices = reactive({});
/** 计费周期切换次数：React 岛据此只在「切换后」播放价格入场（初次渲染不播）。 */
const priceTick = ref(0);
watch(billingCycle, (nv, ov) => {
  priceDir.value = nv === BILLING_YEARLY ? 1 : -1;
  if (!ov || nv === ov) return;
  priceTick.value += 1;
  fanPlans.value.forEach((p) => {
    const to = calculatePrice(p);
    const from = displayPrices[p.code] ?? to;
    tweenNumber(from, to, (v) => {
      displayPrices[p.code] = v;
    });
  });
});
const tweenedPrice = (plan) => displayPrices[plan.code] ?? calculatePrice(plan);

/* ===== 权益单源：卡片 features 由档位权益配置生成 =====
   数值全部来自 utils/subscription-benefits.js（与实际发放同源）：改一处，卡片同步。
   展示顺序（2026-12-16 定稿）：生日礼 → Bolek 调用额度 → 图片 → Cloud+ → 昵称 → 保底。
   为什么生日礼放第一行：它是四档里**唯一一眼能懂**的权益；AI 额度只是上限，
   实测线上最重一天只用 12.5 万 token，用户永远撞不到，放第一行等于浪费黄金位置。
   旧摄影集链路已整体退场（见 plans/047）；联网搜索次数不再单列，改成与「超额积分」
   同一句的「更多 Bolek 调用额度」。
   保底文案口径：连续未中奖场次累计、中奖清零、达标兑保底礼，避免「抽够 N 次必中」歧义；
   Free 可参与抽奖但不计保底（保底进度需订阅开启）。 */
const NICKNAME_LABELS = {
  'nickname-blue-soft': '淡蓝',
  'nickname-gold': '金色',
  'nickname-rainbow': '彩虹',
};
const nicknameText = (code) => NICKNAME_LABELS[TIER_NICKNAME_COLORS[code]] || null;
const pityThresholdText = (code) => {
  const threshold = PLAN_LOTTERY_PITY_THRESHOLDS[code];
  return threshold ? `连续 ${threshold} 场未中奖可兑保底礼` : '可参与抽奖（不计保底）';
};
const buildCardFeatures = (code) => {
  const nickname = nicknameText(code);
  const gift = PLAN_BIRTHDAY_GIFTS[code];
  const multiplier = PLAN_AI_POINT_MULTIPLIERS[code];
  const multiple = PLAN_AI_QUOTA_MULTIPLES[code];
  return [
    ...(gift ? [`生日礼 · ${gift}`] : []),
    /* 2026-10-08 口径：不展示绝对 Token 数。2026-12-03 起把「百分比」换成
       「倍数」—— 100% 没有锚点，3× 自带基准（Pro = 1×）。
       free 不参与倍数，只写「体验额度」，避免出现「5%」这种像打了 95% 折扣的读法。 */
    ...(code === 'free'
      ? ['每日体验额度 · 超出按积分']
      : [`更多 Bolek 调用额度 ${multiple} · 超额积分 ${Math.round(multiplier * 100) / 10} 折`]),
    `单帖 ${PLAN_IMAGE_POST_LIMITS[code]} 张 · 每日 ${PLAN_IMAGE_DAILY_LIMITS[code]} 张`,
    /* 2026-12-16：Cloud+ 配额口径从「张」改为字节，展示走统一格式化
       （500 MB / 1.5 GB / 3 GB / 6 GB）。 */
    `Cloud+ ${formatCloudStorageSize(PLAN_CLOUD_STORAGE_LIMIT_BYTES[code])}`,
    ...(nickname ? [`${nickname}昵称`] : []),
    pityThresholdText(code),
  ];
};
const plans = [
  {
    code: 'free',
    name: PLAN_DISPLAY_NAMES.free,
    monthlyCost: 0,
    featured: false,
    alwaysActive: true,
    features: buildCardFeatures('free'),
  },
  {
    code: 'pro',
    name: PLAN_DISPLAY_NAMES.pro,
    monthlyCost: 15,
    featured: true,
    features: buildCardFeatures('pro'),
  },
  {
    code: 'max',
    name: PLAN_DISPLAY_NAMES.max,
    monthlyCost: 40,
    featured: false,
    features: buildCardFeatures('max'),
  },
  {
    code: 'ultra',
    name: PLAN_DISPLAY_NAMES.ultra,
    monthlyCost: 70,
    featured: false,
    features: buildCardFeatures('ultra'),
  },
];
const planRank = (code) => {
  const rank = tierRank(code);
  return rank < 0 ? -1 : rank;
};
const fanPlans = computed(() => plans.map(withStatus));
const currentTopTierCode = computed(() => {
  const active = Object.values(activeSubscriptions.value).filter(
    (s) => s?.planCode && tierRank(s.planCode) >= 0,
  );
  if (!active.length) return '';
  return active.reduce(
    (top, sub) => (tierRank(sub.planCode) > tierRank(top) ? sub.planCode : top),
    active[0].planCode,
  );
});
const withStatus = (plan) => {
  if (plan.alwaysActive) return { ...plan, status: 'active', activeSubscription: null };
  const top = currentTopTierCode.value;
  const topRank = planRank(top);
  const rank = planRank(plan.code);
  const activeSubscription = activeSubscriptions.value[plan.code];
  if (top && rank < topRank) return { ...plan, status: 'blocked', activeSubscription };
  if (activeSubscription) {
    if (activeSubscription.status === 'trial')
      return { ...plan, status: 'convert', activeSubscription };
    return { ...plan, status: 'renew', activeSubscription };
  }
  if (top && rank > topRank) return { ...plan, status: 'upgradable', activeSubscription };
  return { ...plan, status: 'purchasable', activeSubscription };
};
const billingTabs = [
  { value: BILLING_MONTHLY, label: '单月' },
  { value: BILLING_YEARLY, label: '单年', discount: '省 17%' },
];
const faqList = [
  {
    q: '如何升级会员计划？',
    a: [
      '选择比当前更高级别的计划并点击“升级”，升级立即生效；已购订阅会按剩余天数折算成积分抵扣升级差额，不会浪费。',
    ],
  },
  {
    q: '订阅快到期了怎么续费？',
    a: [
      '在订阅页选择你当前的档位并点击“续费”，新周期会在当前订阅到期后自动顺延，无需等待到期重买。',
    ],
  },
  {
    q: '会员权益有效期多久？',
    a: ['单月订阅自开通日起 30 天有效；单年订阅自开通日起 365 天有效。'],
  },
  { q: '积分不够怎么办？', a: ['完成每周签到、参与社区活动，可获得额外积分奖励。'] },
  {
    q: '可以免费试用吗？',
    a: [
      '新用户可免费试用 Pro 3 天，每个账号限一次，无需消耗积分。试用期间享受 Pro 完整权益，到期前可随时升级为正式会员，升级后权益立即生效、无需等待试用结束。',
    ],
  },
];

/* 卡位（position）于 2026-12-03 整体删除：它是没有信息量的四字文案，
   且会挤占卡片头部。版面位置改由「生日礼」一行承担（见 buildCardFeatures）。 */
const calculatePrice = (plan) =>
  !plan ? 0 : billingCycle.value === BILLING_YEARLY ? plan.monthlyCost * 10 : plan.monthlyCost;
const formatDateText = (value) =>
  value ? new Intl.DateTimeFormat('zh-CN').format(new Date(value)) : '--';
const getButtonText = (plan) =>
  ({
    active: '正在生效',
    renew: '续费',
    convert: '升级正式版',
    upgradable: '升级',
    blocked: '已是更高级会员',
    purchasable: plan.monthlyCost ? '立即订阅' : '免费加入',
  })[plan.status] || '立即订阅';
const buildUpgradePreview = (plan, fullCost) => {
  if (!plan || plan.status !== 'upgradable') return null;
  const active = Object.values(activeSubscriptions.value).filter(
    (s) => s?.planCode && tierRank(s.planCode) >= 0,
  );
  if (!active.length) return null;
  const top = active.reduce((a, b) => (tierRank(b.planCode) > tierRank(a.planCode) ? b : a));
  const expiresAt = Date.parse(top.expiresAt || '');
  if (!Number.isFinite(expiresAt)) return null;
  const remainingDays = Math.max(0, Math.ceil((expiresAt - Date.now()) / 86400000));
  const totalDays = (top.durationMonths || 1) * 30;
  const daily = (Number(top.pointsCost) || 0) / totalDays;
  const credit = Math.round(daily * remainingDays);
  const due = Math.max(0, Number(fullCost || 0) - credit);
  return { credit, due, remainingDays, previousPlanCode: top.planCode };
};
const requiredCostFor = (plan) => {
  if (!plan) return 0;
  const full = calculatePrice(plan);
  const preview = buildUpgradePreview(plan, full);
  return preview ? preview.due : full;
};
const confirmPlanPreview = computed(() => {
  if (!confirmPlan.value) return null;
  return buildUpgradePreview(confirmPlan.value, calculatePrice(confirmPlan.value));
});
const confirmDue = computed(() => {
  if (!confirmPlan.value) return 0;
  const full = calculatePrice(confirmPlan.value);
  const preview = confirmPlanPreview.value;
  return preview ? preview.due : full;
});
const notify = (title, message = '', icon = 'success') => {
  showIsland.notify({ title, message, icon, durationMs: 2800 });
};
const toggleBilling = () => {
  billingCycle.value = billingCycle.value === BILLING_YEARLY ? BILLING_MONTHLY : BILLING_YEARLY;
};
watch(
  () => userInfo.value?.points,
  (value) => {
    currentPoints.value = Number(value || 0);
  },
  { immediate: true },
);
watch(currentPoints, () => {
  pointsBump.value = true;
  if (bumpTimer) clearTimeout(bumpTimer);
  bumpTimer = setTimeout(() => {
    pointsBump.value = false;
  }, 450);
});
watch(
  () => userInfo.value?.id,
  () => {
    void loadMySubscriptions();
  },
  { immediate: true },
);
function buildActiveSubscriptionMap(list) {
  const now = Date.now();
  activeSubscriptions.value = Object.fromEntries(
    (list || [])
      .filter(
        (item) =>
          (item?.status === 'active' || item?.status === 'trial') &&
          item.planCode &&
          Date.parse(item.expiresAt || '') > now,
      )
      .map((item) => [item.planCode, item]),
  );
}
async function loadMySubscriptions() {
  if (!userInfo.value?.id) {
    activeSubscriptions.value = {};
    return;
  }
  isLoadingSubscriptions.value = true;
  const result = await getMySubscriptions(userInfo.value.id, { includeExpired: true });
  isLoadingSubscriptions.value = false;
  if (!result.ok) {
    logger.error('subscription', '加载订阅记录失败:', result.error);
    return;
  }
  subscriptions.value = Array.isArray(result.data) ? result.data : [];
  buildActiveSubscriptionMap(subscriptions.value);
}
const highestActivePlan = computed(() => {
  const active = Object.values(activeSubscriptions.value);
  if (!active.length) return null;
  const current = active.sort(
    (a, b) =>
      plans.findIndex((p) => p.code === b.planCode) - plans.findIndex((p) => p.code === a.planCode),
  )[0];
  return {
    ...current,
    name: plans.find((p) => p.code === current.planCode)?.name || current.planCode,
  };
});
const topIsTrial = computed(() => highestActivePlan.value?.status === 'trial');

const trialSubscription = computed(() => {
  const now = Date.now();
  return (
    (subscriptions.value || []).find(
      (s) => s?.status === 'trial' && s.planCode && Date.parse(s.expiresAt || '') > now,
    ) || null
  );
});
const isTrialing = computed(() => !!trialSubscription.value);
const trialEverUsed = computed(() =>
  (subscriptions.value || []).some((s) => s?.metadata && s.metadata.source === 'trial'),
);
const canShowTrial = computed(
  () => !currentTopTierCode.value && !isTrialing.value && !trialEverUsed.value,
);
const trialRemainingDays = computed(() => {
  if (!trialSubscription.value) return 0;
  const expires = Date.parse(trialSubscription.value.expiresAt || '');
  if (!Number.isFinite(expires)) return 0;
  return Math.max(0, Math.ceil((expires - Date.now()) / 86400000));
});
const proPlan = computed(() => plans.find((p) => p.code === 'pro') || null);

const handleStartTrial = async () => {
  if (isSubmitting.value || isLoadingSubscriptions.value) return;
  if (!authStore.isLoggedIn || !userInfo.value?.id) {
    authStore.showLoginModal = true;
    return;
  }
  isSubmitting.value = true;
  try {
    const result = await startSubscriptionTrial({
      planCode: 'pro',
      durationDays: 3,
      metadata: { source: 'user-center/subscription' },
    });
    if (!result.ok) {
      const msg = result.error?.message || result.data?.message || '请稍后重试';
      notify('开启试用失败', msg, 'warning');
      return;
    }
    await loadMySubscriptions();
    clearUserTierCache().catch(() => undefined);
    notify('试用已开启！Pro 权益已生效，有效期 3 天', '', 'success');
  } catch (error) {
    logger.error('subscription', '开启试用失败:', error);
    notify('开启试用失败', '请稍后重试', 'warning');
  } finally {
    isSubmitting.value = false;
  }
};
const handleTrialUpgrade = () => {
  const plan = proPlan.value;
  if (plan) handleSubscribe(plan);
};
/* React 岛的官方 Action Button 需要真实的结果：确认扣款成功才落「已开通」，
   取消 / 积分不足 / 未登录都按「未完成」回落。Vue 模板的点击忽略返回值。 */
let pendingSubscribeResolve = null;
const settlePendingSubscribe = (ok) => {
  const resolve = pendingSubscribeResolve;
  pendingSubscribeResolve = null;
  resolve?.(ok);
};
const handleSubscribe = async (plan) => {
  if (
    plan.status === 'active' ||
    plan.status === 'blocked' ||
    isSubmitting.value ||
    isLoadingSubscriptions.value
  )
    return false;
  if (!authStore.isLoggedIn || !userInfo.value?.id) {
    authStore.showLoginModal = true;
    return false;
  }
  if (!plan.monthlyCost) {
    notify('免费权益无需扣除积分', '', 'success');
    return false;
  }
  if (currentPoints.value < requiredCostFor(plan)) {
    currentService.value = plan;
    showModal.value = true;
    return false;
  }
  confirmPlan.value = plan;
  showConfirmModal.value = true;
  settlePendingSubscribe(false);
  return new Promise((resolve) => {
    pendingSubscribeResolve = resolve;
  });
};
const confirmSubscribe = async () => {
  const plan = confirmPlan.value;
  if (!plan) {
    settlePendingSubscribe(false);
    return;
  }
  showConfirmModal.value = false;
  isSubmitting.value = true;
  currentService.value = plan;
  const price = calculatePrice(plan);
  try {
    const result = await subscribeWithPoints({
      planCode: plan.code,
      planName: plan.name,
      billingCycle: billingCycle.value,
      pointsCost: price,
      durationMonths: billingCycle.value === BILLING_YEARLY ? 12 : 1,
      metadata: { source: 'user-center/subscription', action: plan.status },
    });
    if (!result.ok) {
      notify('订阅失败', result.error?.message || result.data?.message || '请稍后重试', 'warning');
      return;
    }
    const deducted = Number(result.data?.pointsDeducted ?? price);
    const points = Number(result.data?.currentPoints ?? currentPoints.value - deducted);
    currentPoints.value = points;
    authStore.$patch({ userInfo: { ...authStore.userInfo, points } });
    await loadMySubscriptions();
    clearUserTierCache().catch(() => undefined);
    const action = result.data?.action || plan.status;
    setTierCache(userInfo.value?.id, plan.code);
    const celebrated = shouldCelebrateSubscriptionAction(action, plan.code)
      ? celebrateTierUpgrade({
          tier: plan.code,
          source: action,
          expiresAt: result.data?.expiresAt || '',
          previousTier: result.data?.previousPlanCode || '',
        })
      : false;
    if (!celebrated) {
      const credit = Number(result.data?.creditApplied || 0);
      if (action === 'upgrade') {
        notify(`已升级至 ${plan.name}`, credit > 0 ? `当前订阅抵扣 ${credit} 积分` : '', 'success');
      } else if (action === 'renew') {
        notify(`续费成功！${plan.name} 将在当前订阅到期后顺延生效`, '', 'success');
      } else if (action === 'convert') {
        notify(`试用已转为正式会员！${plan.name} 权益立即生效`, '', 'success');
      } else {
        notify(`订阅成功！已开通 ${plan.name}`, '', 'success');
      }
    }
    settlePendingSubscribe(true);
    if (celebrated) return;
  } catch (error) {
    logger.error('subscription', '订阅失败:', error);
    notify('订阅失败', '请稍后重试', 'warning');
  } finally {
    isSubmitting.value = false;
    currentService.value = null;
    confirmPlan.value = null;
    settlePendingSubscribe(false);
  }
};
const closeAllModals = () => {
  showModal.value = false;
  showConfirmModal.value = false;
  confirmPlan.value = null;
  settlePendingSubscribe(false);
};

/* 2026-10-20：Coding 附加包购买链路整体下线（plans/030 §5）。
   删除：codingPacks / submittingPack / activePackCodes / handleBuyPack。
   恢复请从 git 历史取实现，不要凭记忆重写。 */

/* ===== 吸顶条融入灵动导航栏 =====
   工具条不再自身 sticky：被导航栏吞没时，把「周期切换 + 当前订阅 + 积分/充值」
   挂成导航栏的自定义岛（showIsland.custom）；滚回来露出时卸载，归还给页面工具条。
   两阈值留滞回，避免在边界上自激抖动：
   - 收：工具条顶边 <= 胶囊静止底边（工具条开始没入导航栏）
   - 放：工具条顶边 >= 岛展开后的导航栏底边（工具条完整露在岛下方）
   两条线都实测自导航栏本体，不写死像素（桌面与竖屏 mini 形态的岛起点不同）：
   - 胶囊静止底边：岛关闭时 surface 的底边（此刻没有形态动画在跑，读数稳定）
   - 岛展开底边：surface 顶 + --global-nav-status-top + 岛高 + 底部留白
     岛高取 .sub-nav-island 实测高度 —— 它挂载即定值，不参与 surface 高度动画，读数稳定。 */
const NAV_REST_BOTTOM_FALLBACK = 68;

const navRestBottom = () => {
  const surface = document.querySelector('#unified-nav-container .unified-nav-surface');
  const rect = surface?.getBoundingClientRect?.();
  return rect && rect.height > 0 ? rect.bottom : NAV_REST_BOTTOM_FALLBACK;
};

const navIslandBottom = () => {
  const surface = document.querySelector('#unified-nav-container .unified-nav-surface');
  const island = document.querySelector('.sub-nav-island');
  if (!surface || !island) return null;
  const islandHeight = island.getBoundingClientRect().height;
  if (!(islandHeight > 0)) return null;
  const cs = getComputedStyle(surface);
  const statusTop = parseFloat(cs.getPropertyValue('--global-nav-status-top')) || 65;
  const bottomGap = parseFloat(cs.getPropertyValue('--global-nav-status-bottom-gap')) || 7;
  return surface.getBoundingClientRect().top + statusTop + islandHeight + bottomGap;
};

/* 工具条比导航 surface 宽（1160 vs 920），交接带里它的左右两端会露在胶囊两侧。
   故收岛时同步淡出页面工具条，做成一次干净的交叉过渡。 */
const toolbarAbsorbed = ref(false);
let subscriptionIslandHandle = null;

const subscriptionIslandProps = () => ({
  billingCycle: billingCycle.value,
  billingTabs,
  plan: highestActivePlan.value
    ? {
        name: highestActivePlan.value.name,
        expiresText: formatDateText(highestActivePlan.value.expiresAt),
      }
    : null,
  isTrial: topIsTrial.value,
  points: currentPoints.value,
  submitting: isSubmitting.value,
  onSwitchCycle: (value) => {
    billingCycle.value = value;
  },
  onRecharge: () => {
    showRechargeModal.value = true;
  },
});

const openSubscriptionIsland = () => {
  if (subscriptionIslandHandle) return;
  subscriptionIslandHandle = showIsland.custom(SubscriptionNavIsland, subscriptionIslandProps());
};

const closeSubscriptionIsland = () => {
  if (!subscriptionIslandHandle) return;
  subscriptionIslandHandle.close();
  subscriptionIslandHandle = null;
};

const syncSubscriptionIsland = () => {
  subscriptionIslandHandle?.update(subscriptionIslandProps());
};

const evaluateToolbarAbsorb = () => {
  const el = toolbarRef.value;
  if (!el) return;
  const top = el.getBoundingClientRect().top;
  if (!toolbarAbsorbed.value) {
    if (top <= navRestBottom()) {
      toolbarAbsorbed.value = true;
      openSubscriptionIsland();
    }
    return;
  }
  // 岛刚挂载、宿主还没渲染出来时读不到高度：本 tick 不做放行判定，避免自激抖动
  const islandBottom = navIslandBottom();
  if (islandBottom !== null && top >= islandBottom) {
    toolbarAbsorbed.value = false;
    closeSubscriptionIsland();
  }
};

/* 岛内展示的状态由宿主单一真相源驱动，任何一处变化都同步过去 */
watch(
  [billingCycle, currentPoints, highestActivePlan, topIsTrial, isSubmitting],
  syncSubscriptionIsland,
);

/* ===== 扇形翻页（2026-12-02）=====
   横竖屏同一套：区块钉住，滚动进度映射翻页数，主卡立正、其余卡按 9° 阶梯扇形退后。
   reduced-motion / 过矮视口才走 is-static 单列（探针 E1 锁竖屏走扇形、G3 锁横向手机退化）。
   翻页只写 transform/z-index（不写 left/top），与工具条收岛共用同一个 rAF。
   2026-12-20：翻页目标吸附到整数张（同问答翻牌口径），且卡面为实心不透明表面。 */
const FAN_STEP_DEG = 9;
const fanPin = ref(null);
const fanSticky = ref(null);
const fanStage = ref(null);
const fanStatic = ref(false);
const fanActive = ref(0);
const fanHintShow = ref(false);
const fanActivePlan = computed(() => fanPlans.value[fanActive.value] || fanPlans.value[0] || null);

/* 元素解析：Vue 兜底模板走模板 ref；React 玻璃岛接管后 ref 为 null，改为在岛挂载点
   里查询（类名双写，paintFan 依旧只认 .fan-pin / .fan-sticky / .fan-card）。
   岛只负责画，钉住与翻页仍由下面这些函数每帧写内联样式。 */
const fanPinEl = () => fanPin.value || islandAnchor.value?.querySelector('.fan-pin') || null;
const fanStickyEl = () =>
  fanSticky.value || islandAnchor.value?.querySelector('.fan-sticky') || null;
const fanStageEl = () => fanStage.value || islandAnchor.value?.querySelector('.fan-stage') || null;

/* 横竖屏同一套扇形效果；只有两种情形退化为静态单列：
   1) prefers-reduced-motion（无障碍）；
   2) 视口过矮（横屏手机 ≈390px 高，整张卡放不下，钉住必裁切）。 */
const FAN_SHORT_VH = 560;
const resolveFanStatic = () => {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const shortViewport = window.innerHeight < FAN_SHORT_VH;
  fanStatic.value = !!(reduce || shortViewport);
  return fanStatic.value;
};

/* 钉住几何冻结成像素：移动端地址栏收起/展开会改 innerHeight，若直接用 320vh 与 innerHeight
   现算，来回滚动时 travel 与卡组映射都会变，表现为整页上下跳。只在真 resize（转屏/改窗口）时重测。 */
const FAN_PIN_SCREENS = 3.2;
/* 翻到最后一张后再额外钉住一段（hold），需再滚这么多才释放进入问答 */
const FAN_HOLD_SCREENS = 0.8;
let fanVh = 0;
let fanTravel = 0;
let fanFlipTravel = 0;
let fanWidth = 0;
const syncFanMetrics = (force = false) => {
  const vh = window.innerHeight;
  const width = window.innerWidth;
  const drift = Math.abs(vh - fanVh) > 120;
  if (!force && fanVh && !drift && width === fanWidth) return;
  fanVh = vh;
  fanWidth = width;
  fanFlipTravel = Math.max(0, Math.round(vh * (FAN_PIN_SCREENS - 1)));
  const hold = Math.round(vh * FAN_HOLD_SCREENS);
  fanTravel = fanFlipTravel + hold;
  const pinEl = fanPinEl();
  const stickyEl = fanStickyEl();
  if (pinEl) pinEl.style.height = `${vh + fanTravel}px`;
  if (stickyEl) stickyEl.style.height = `${vh}px`;
};

/* --fan-r 只量一次并缓存：每帧 getComputedStyle 会触发样式重算，是滚动顿挫的隐性来源 */
let fanRadius = 0;
const measureFanRadius = () => {
  const stage = fanStageEl();
  if (!stage) return;
  fanRadius = parseFloat(getComputedStyle(stage).getPropertyValue('--fan-r')) || 780;
};

/* 翻页值用临界阻尼弹簧逼近目标（ω=7.5，≈0.9s 收到 99%，无回弹）：起速柔和、落位绵长，
   替代旧的每帧 0.16 指数 lerp（起步像硬拽、落位短促）。只平滑卡组内部的翻页值，
   钉住位移 pinY 必须 1:1 跟随滚动。 */
let fanTarget = 0;
let fanCurrent = 0;
let fanVelocity = 0;
let fanLastTime = 0;
let fanRaf = 0;

const renderFan = (f) => {
  const stage = fanStageEl();
  if (!stage) return;
  const cards = stage.querySelectorAll('.fan-card');
  const n = cards.length;
  if (!n) return;
  fanActive.value = Math.max(0, Math.min(n - 1, Math.round(f)));
  if (!fanRadius) measureFanRadius();
  cards.forEach((card, i) => {
    const deg = (i - f) * FAN_STEP_DEG;
    const rad = (deg * Math.PI) / 180;
    const abs = Math.abs(deg);
    const x = Math.sin(rad) * fanRadius;
    const lift = (1 - Math.cos(rad)) * 46;
    const scale = Math.max(0.84, 1 - abs * 0.006);
    const active = abs < FAN_STEP_DEG / 2;
    /* 聚焦抬升用连续权重而非二值开关：阈值处 8px 硬跳正是「滚动抽动」的主因 */
    const focus = Math.max(0, 1 - abs / (FAN_STEP_DEG * 1.6));
    /* 垂直 -50% 与 CSS 的 top:50% 配成「按自身高度居中」——卡片高度改由内容决定后
       （见 .fan-stage .fan-card），不再有固定高度可用来算 top。 */
    card.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${(lift - 8 * focus).toFixed(2)}px, 0) rotate(${deg.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
    /* 2026-12-20：不再写 opacity —— 后排卡是实心卡，不能透出身后叠着的卡面与文字 */
    card.style.zIndex = String(100 - Math.round(abs * 2));
    card.classList.toggle('is-active', active);
  });
};

/* 临界阻尼弹簧（ζ=1）：无回弹；按真实帧间隔积分并夹住 dt（切后台回来不炸）。
   reduced-motion 已被 fanStatic 拦在 paintFan 之外。 */
const FAN_SPRING_OMEGA = 7.5;
const FAN_SPRING_K = FAN_SPRING_OMEGA * FAN_SPRING_OMEGA;
const FAN_SPRING_C = 2 * FAN_SPRING_OMEGA;
const settleFan = (now) => {
  const dt = Math.min(0.05, Math.max(0, (now - fanLastTime) / 1000));
  fanLastTime = now;
  const diff = fanTarget - fanCurrent;
  if (Math.abs(diff) < 0.001) {
    fanCurrent = fanTarget;
    fanVelocity = 0;
    renderFan(fanCurrent);
    fanRaf = 0;
    return;
  }
  fanVelocity += (FAN_SPRING_K * diff - FAN_SPRING_C * fanVelocity) * dt;
  fanCurrent += fanVelocity * dt;
  renderFan(fanCurrent);
  fanRaf = requestAnimationFrame(settleFan);
};

/* 目标变化时启动/续跑弹簧；已落定时同步补画一次（首帧、岛挂载、resize、重渲染后都要） */
const kickFan = () => {
  if (fanRaf) return;
  if (Math.abs(fanTarget - fanCurrent) < 0.001) {
    fanCurrent = fanTarget;
    fanVelocity = 0;
    renderFan(fanCurrent);
    return;
  }
  fanLastTime = performance.now();
  fanRaf = requestAnimationFrame(settleFan);
};

const paintFan = () => {
  const stage = fanStageEl();
  const pinEl = fanPinEl();
  if (!stage || !pinEl) return;
  if (fanStatic.value) {
    /* 切静态（缩到窄屏 / 开 reduced-motion）时必须清掉内联样式，
       否则残留的 translate 会把单列整体顶偏 */
    const stickyEl = fanStickyEl();
    stickyEl?.style.removeProperty('transform');
    pinEl.style.removeProperty('height');
    stickyEl?.style.removeProperty('height');
    fanTravel = 0;
    fanVh = 0;
    stage.querySelectorAll('.fan-card').forEach((card) => {
      card.style.removeProperty('transform');
      card.style.removeProperty('opacity');
      card.style.removeProperty('z-index');
      card.classList.remove('is-active');
    });
    fanTarget = 0;
    fanCurrent = 0;
    fanVelocity = 0;
    fanRadius = 0;
    fanHintShow.value = false;
    if (fanRaf) {
      cancelAnimationFrame(fanRaf);
      fanRaf = 0;
    }
    return;
  }
  /* 钉住交给原生 position: sticky（.fan-sticky，浏览器在合成器上定位，零滞后）。
     本函数只负责「滚到哪 → 卡组翻到第几张」的旋转，**不再写任何 translate 模拟钉住**：
     旧实现每帧写 translate3d 会落后原生滚动一帧，翻页区整组卡片因此高频上下抖
     （2026-12-02 实测 pin 顶在 0～−17px 间、逐帧方向反转 97 次）。 */
  syncFanMetrics();
  const rect = pinEl.getBoundingClientRect();
  /* 翻页进度只算「翻转段」，最后的 hold 段里 f 恒为 n-1（停在最后一张）*/
  const flipProgress = fanFlipTravel > 0 ? Math.min(1, Math.max(0, -rect.top / fanFlipTravel)) : 0;
  /* 轻提示：只在钉住刚开始（还没翻页）时出现 */
  fanHintShow.value = rect.top <= 0 && -rect.top < 12;
  const n = stage.querySelectorAll('.fan-card').length;
  if (!n) return;
  /* 吸附到整张（与下方问答翻牌同一口径）：落点永远是整数 —— 卡片停住时必为「完全正对」
     的最清晰姿态；连续映射会让它停在两张卡之间的斜面（f=1.5 时四张卡都倾斜、没有一张
     主卡，用户报「切换没有滑动吸附」）。 */
  fanTarget = Math.round(flipProgress * (n - 1));
  kickFan();
};

const fanJumpTo = (i) => {
  const el = fanPinEl();
  if (!el) return;
  const n = fanPlans.value.length;
  syncFanMetrics(true);
  /* 跳到第 i 张只落在翻转段内（不跳到 hold 区）。
     2026-12-20：瞬时落位 + 弹簧一口气转到位 —— 翻转区由 sticky 铺满视口，滚位跳动
     本身不可见；不再走浏览器 smooth scroll 逐格跨过中间档（那会让卡组逐张停顿）。 */
  const span = fanFlipTravel;
  const docTop = el.getBoundingClientRect().top + window.scrollY;
  const top = docTop + (span * Math.max(0, Math.min(i, n - 1))) / Math.max(1, n - 1);
  window.scrollTo({ top, behavior: 'auto' });
  paintFan();
};

const onFanCardClick = (i) => {
  if (fanStatic.value || i === fanActive.value) return;
  fanJumpTo(i);
};

/* ===== 问答 3D 竖向翻牌（2026-12-02）=====
   与计划卡同一套「原生 sticky 钉住 + 滚动进度」的零抖动机制：一次一张、上下滑翻牌。
   本函数只写卡片的 transform/opacity（rotateX 翻转），主卡立正、邻卡后仰淡出；
   钉住交给 .faq-sticky 的原生 position: sticky（依赖挂载时给 <html> 加的 .sub-scroll-stage）。 */
const FAQ_STEP_SCREENS = 0.5;
const FAQ_SHORT_VH = 560;
const faqPin = ref(null);
const faqSticky = ref(null);
const faqStage = ref(null);
const faqStatic = ref(false);
const faqActive = ref(0);
let faqVh = 0;
let faqTravel = 0;
let faqWidth = 0;
let faqTarget = 0;
let faqCurrent = 0;
let faqVelocity = 0;
let faqLastTime = 0;
let faqRaf = 0;

const resolveFaqStatic = () => {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  faqStatic.value = !!(reduce || window.innerHeight < FAQ_SHORT_VH);
  return faqStatic.value;
};

/* 钉住几何冻结成像素（同 fan）：地址栏收放改 innerHeight 时只在真 resize 重测，避免整页跳 */
const syncFaqMetrics = (force = false) => {
  const vh = window.innerHeight;
  const width = window.innerWidth;
  const drift = Math.abs(vh - faqVh) > 120;
  if (!force && faqVh && !drift && width === faqWidth) return;
  faqVh = vh;
  faqWidth = width;
  const n = faqList.length;
  const pinH = Math.round(vh * (1 + Math.max(0, n - 1) * FAQ_STEP_SCREENS));
  faqTravel = Math.max(0, pinH - vh);
  if (faqPin.value) faqPin.value.style.height = `${pinH}px`;
  if (faqSticky.value) faqSticky.value.style.height = `${vh}px`;
};

const renderFaq = (f) => {
  const stage = faqStage.value;
  if (!stage) return;
  const cards = stage.querySelectorAll('.faq-card');
  const n = cards.length;
  if (!n) return;
  faqActive.value = Math.max(0, Math.min(n - 1, Math.round(f)));
  cards.forEach((card, i) => {
    const delta = i - f;
    const abs = Math.abs(delta);
    /* 只显示当前一张：邻卡整张隐藏，避免主卡背后多出一块大矩形背景 */
    if (abs >= 0.5) {
      card.style.visibility = 'hidden';
      card.style.opacity = '0';
      card.style.zIndex = '0';
      card.classList.remove('is-active');
      return;
    }
    const y = delta * 92;
    const z = -abs * 60;
    const rot = delta * -18;
    const scale = Math.max(0.82, 1 - abs * 0.07);
    const opacity = Math.max(0, 1 - abs * 0.5);
    card.style.visibility = 'visible';
    card.style.transform = `translate(-50%, -50%) translate3d(0, ${y.toFixed(2)}px, ${z.toFixed(1)}px) rotateX(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    card.style.opacity = opacity.toFixed(3);
    card.style.zIndex = String(100 - Math.round(abs * 10));
    card.classList.toggle('is-active', abs < 0.5);
  });
};

/* 与扇形卡组同一套临界阻尼弹簧（ζ=1，无回弹，≈0.9s 收到 99%） */
const FAQ_SPRING_OMEGA = 7.5;
const FAQ_SPRING_K = FAQ_SPRING_OMEGA * FAQ_SPRING_OMEGA;
const FAQ_SPRING_C = 2 * FAQ_SPRING_OMEGA;
const settleFaq = (now) => {
  const dt = Math.min(0.05, Math.max(0, (now - faqLastTime) / 1000));
  faqLastTime = now;
  const diff = faqTarget - faqCurrent;
  if (Math.abs(diff) < 0.001 && Math.abs(faqVelocity) < 0.001) {
    faqCurrent = faqTarget;
    faqVelocity = 0;
    renderFaq(faqCurrent);
    faqRaf = 0;
    return;
  }
  faqVelocity += (FAQ_SPRING_K * diff - FAQ_SPRING_C * faqVelocity) * dt;
  faqCurrent += faqVelocity * dt;
  renderFaq(faqCurrent);
  faqRaf = requestAnimationFrame(settleFaq);
};

const kickFaq = () => {
  if (faqRaf) return;
  if (Math.abs(faqTarget - faqCurrent) < 0.001 && Math.abs(faqVelocity) < 0.001) {
    faqCurrent = faqTarget;
    faqVelocity = 0;
    renderFaq(faqCurrent);
    return;
  }
  faqLastTime = performance.now();
  faqRaf = requestAnimationFrame(settleFaq);
};

const paintFaq = () => {
  const stage = faqStage.value;
  const pinEl = faqPin.value;
  if (!stage || !pinEl) return;
  if (faqStatic.value) {
    /* 切静态（reduced-motion / 过矮视口）时清掉内联，退回竖排全部展开 */
    pinEl.style.removeProperty('height');
    faqSticky.value?.style.removeProperty('height');
    faqTravel = 0;
    faqVh = 0;
    stage.querySelectorAll('.faq-card').forEach((card) => {
      card.style.removeProperty('transform');
      card.style.removeProperty('opacity');
      card.style.removeProperty('z-index');
      card.style.removeProperty('visibility');
      card.classList.remove('is-active');
    });
    faqTarget = 0;
    faqCurrent = 0;
    faqVelocity = 0;
    if (faqRaf) {
      cancelAnimationFrame(faqRaf);
      faqRaf = 0;
    }
    return;
  }
  syncFaqMetrics();
  const travel = faqTravel;
  const rect = pinEl.getBoundingClientRect();
  const progress = travel > 0 ? Math.min(1, Math.max(0, -rect.top / travel)) : 0;
  const n = stage.querySelectorAll('.faq-card').length;
  if (!n) return;
  /* 吸附到整张：落点永远是整数，卡片停住时必为「完全正对、不倾斜、不半透明」的
     最清晰姿态（连续映射会让它停在两张之间的斜面，用户报「翻不到看得最清的部分」）。 */
  faqTarget = Math.round(progress * (n - 1));
  kickFaq();
};

const faqJumpTo = (i) => {
  const el = faqPin.value;
  if (!el) return;
  const n = faqList.length;
  syncFaqMetrics(true);
  const span = el.offsetHeight - faqVh;
  const docTop = el.getBoundingClientRect().top + window.scrollY;
  const top = docTop + (span * Math.max(0, Math.min(i, n - 1))) / Math.max(1, n - 1);
  /* 同扇形卡组：瞬时落位 + 弹簧一口气翻到位（sticky 铺满视口，滚位跳动不可见） */
  window.scrollTo({ top, behavior: 'auto' });
  paintFaq();
};

/* 订阅数据异步到位 / 状态刷新会重渲染卡片；重渲染后内联 transform 可能被清掉 ⇒ 落定即重画 */
watch(fanPlans, () => nextTick(paintFan));

/* ===== React 玻璃岛（2026-12-11）=====
   挂载方是本组件的两个宿主：路由页 Subscription/index.vue 与资产页
   AssetsHubPanel.vue 都传 :react-stage="true"。规矩照抄 AiQuotaConfigConsole：
   ?glass=0 / 无 WebGL2 / 真·未布局 / 模块加载失败都安静回落到上面的 Vue 模板。
   状态与交互仍全在本组件（唯一真源）：翻页 / 计费周期 / 下单 / 价格 tween / 静态降级，
   React 只做受控视图（watch 下面这些状态 → 重新 render）。 */
const pageRoot = ref(null);
const islandAnchor = ref(null);
const islandReady = ref(false);
let islandReactRoot = null;
let islandElement = null;
let islandDisposed = false;
let islandLayoutObserver = null;

/* 岛的 props 都是**已格式化的展示值**：金额取 tween 当前值、按钮文案取 getButtonText，
   岛里不重复任何业务判断（否则就是第二份真源）。 */
const fanIslandPlans = computed(() =>
  fanPlans.value.map((plan, i) => ({
    code: plan.code,
    name: plan.name,
    featured: !!plan.featured,
    priceText: String(tweenedPrice(plan)),
    monthlyNote:
      plan.monthlyCost && billingCycle.value === BILLING_YEARLY
        ? `相当于 ${Math.round(calculatePrice(plan) / 12)} 积分 / 月 · `
        : '',
    saveText:
      plan.monthlyCost && billingCycle.value === BILLING_YEARLY
        ? `省 ${plan.monthlyCost * 2} 积分`
        : '',
    features: plan.features,
    buttonText: getButtonText(plan),
    isActiveStatus: plan.status === 'active',
    isBlocked: plan.status === 'blocked',
    disabled:
      plan.status === 'active' ||
      plan.status === 'blocked' ||
      isSubmitting.value ||
      isLoadingSubscriptions.value,
    active: fanActive.value === i,
  })),
);

const fanIslandProps = () => ({
  plans: fanIslandPlans.value,
  activeIndex: fanActive.value,
  activeName: fanActivePlan.value?.name || '',
  counter: `${String(fanActive.value + 1).padStart(2, '0')} / ${String(fanPlans.value.length).padStart(2, '0')}`,
  billingToggleLabel: billingCycle.value === BILLING_YEARLY ? '年付 · 省 17%' : '切换年付',
  perText: billingCycle.value === BILLING_YEARLY ? '积分 / 年' : '积分 / 月',
  priceDir: priceDir.value,
  priceTick: priceTick.value,
  billingCycle: billingCycle.value,
  fanStatic: fanStatic.value,
  hintShow: fanHintShow.value,
  onJump: fanJumpTo,
  onCardClick: onFanCardClick,
  onToggleBilling: toggleBilling,
  onSubscribe: (code) => {
    const plan = fanPlans.value.find((p) => p.code === code);
    return plan ? handleSubscribe(plan) : false;
  },
});

/** 无 WebGL2 时官方玻璃只剩 CSS 兜底，整块就不值得换壳 —— 保留 Vue 模板。 */
const hasWebGL2 = () => {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    // 探针用完立即释放上下文，避免占掉浏览器 16 个 WebGL 上下文名额之一
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
};

/** 把当前状态画进 React（同类型 element ⇒ reconcile，焦点/价格节点不重来）。 */
const renderIsland = () => {
  if (!islandReactRoot || !islandElement) return;
  const { createElement: h, Island } = islandElement;
  islandReactRoot.render(h(Island, fanIslandProps()));
};

/** 等 React 真正提交出卡组节点（createRoot 的提交是异步的）。 */
const waitForIslandDom = async () => {
  for (let i = 0; i < 40; i += 1) {
    if (islandDisposed) return false;
    if (islandAnchor.value?.querySelector('.fan-pin')) return true;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return false;
};

async function bootFanIsland() {
  if (!props.reactStage) return;
  if (new URLSearchParams(location.search).get('glass') === '0') return;
  if (!hasWebGL2()) return;
  const host = pageRoot.value;
  if (!host) return;

  const rect = host.getBoundingClientRect();
  if (!rect.width && !rect.height) {
    /* 真·未布局（宿主还在隐藏容器里）不加载；等它有尺寸再补挂，期间 Vue 模板照常。 */
    islandLayoutObserver = new ResizeObserver(() => {
      const next = pageRoot.value?.getBoundingClientRect();
      if (!next || (!next.width && !next.height)) return;
      islandLayoutObserver?.disconnect();
      islandLayoutObserver = null;
      void bootFanIsland();
    });
    islandLayoutObserver.observe(host);
    return;
  }

  try {
    const [React, mod, { createRoot }] = await Promise.all([
      import('react'),
      import('@/islands/subscription/SubscriptionFanIsland'),
      import('react-dom/client'),
    ]);
    if (islandDisposed || !islandAnchor.value) return;
    islandElement = { createElement: React.createElement, Island: mod.default };
    islandReactRoot = createRoot(islandAnchor.value);
    renderIsland();
    /* createRoot().render 是异步提交：等 React 真把 .fan-pin 画进挂载点再撤兜底，
       否则会出现一段「Vue 已卸载、React 还没提交」的空窗（探针也会读到未上变换的卡）。
       等不到就保持 Vue 模板，和模块加载失败同一处置。 */
    const committed = await waitForIslandDom();
    if (!committed || islandDisposed) return;
    islandReady.value = true;
    /* 岛就绪后卡组才真正存在：补一次 reveal 观察（静态降级的入场动画靠 is-visible），
       并让钉住几何立刻落到新节点上（镜像的旧节点可能已量过，必须作废重测）。 */
    await nextTick();
    observeReveals();
    fanVh = 0;
    fanWidth = 0;
    fanRadius = 0;
    paintFan();
  } catch (error) {
    /* 不报错、不占位：保留 Vue 模板（与 GlassSwitch / GlassSurface 一致） */
    if (import.meta.env.DEV) {
      console.warn('[subscription-fan-island] React 岛未启用，保留原 Vue 卡组', error);
    }
  }
}

/* flush 'post'：等 Vue 自己的一轮更新之后再把同一份状态交给 React，
   避免「Vue 先清内联、React 后画 DOM」的顺序把卡组钉住几何打回旧值。 */
watch(
  () => [
    fanIslandPlans.value,
    fanActive.value,
    fanStatic.value,
    fanHintShow.value,
    priceTick.value,
  ],
  () => renderIsland(),
  { deep: true, flush: 'post' },
);

onBeforeUnmount(() => {
  islandDisposed = true;
  islandLayoutObserver?.disconnect();
  islandLayoutObserver = null;
  islandReactRoot?.unmount();
  islandReactRoot = null;
  islandElement = null;
  islandReady.value = false;
});

/* reveal 观察器：Vue 模板与 React 岛共用。岛是异步挂载的，就绪后要补观察一次，
   否则 is-static 单列卡会停在 opacity:0（探针 G3 只量几何，量不到这个）。 */
const observeReveals = () => {
  const els = document.querySelectorAll('.apple-pricing.v2 .reveal, .apple-pricing.v2 .fan-card');
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-visible'));
    return;
  }
  revealObserver ||= new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('is-visible');
          revealObserver.unobserve(en.target);
        }
      });
    },
    { threshold: 0.1, rootMargin: '0px 0px -6% 0px' },
  );
  els.forEach((el) => revealObserver.observe(el));
};

onMounted(async () => {
  /* 解锁原生 position: sticky —— 把 body 从滚动容器降回普通块（见样式表顶部 :global 规则）。
     这是「零抖动钉住」的前提：JS 之后只驱动卡组旋转，不再每帧写 translate 模拟钉住。 */
  document.documentElement.classList.add('sub-scroll-stage');
  /* 首帧同步画一次：探针/首屏可能在下一个 rAF 之前就读几何 */
  resolveFanStatic();
  paintFan();
  resolveFaqStatic();
  paintFaq();
  await nextTick();
  /* 工具条收放判定（rAF 节流，滚动与尺寸变化共用） */
  const onScroll = () => {
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(() => {
      scrollTick = false;
      evaluateToolbarAbsorb();
      resolveFanStatic();
      paintFan();
      resolveFaqStatic();
      paintFaq();
    });
  };
  const onResize = () => {
    fanRadius = 0;
    onScroll();
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  onScroll();
  window.__subCleanup = () => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    if (fanRaf) {
      cancelAnimationFrame(fanRaf);
      fanRaf = 0;
    }
    fanVelocity = 0;
    if (faqRaf) {
      cancelAnimationFrame(faqRaf);
      faqRaf = 0;
    }
    faqVelocity = 0;
  };
  observeReveals();
  fanPlans.value.forEach((p) => {
    displayPrices[p.code] = calculatePrice(p);
  });
  resolveFanStatic();
  paintFan();
  resolveFaqStatic();
  paintFaq();
  void bootFanIsland();
});
onUnmounted(() => {
  document.documentElement.classList.remove('sub-scroll-stage');
  revealObserver?.disconnect();
  window.__subCleanup?.();
  // showIsland.custom 约定：宿主负责 close，否则离页后岛仍挂在导航栏
  toolbarAbsorbed.value = false;
  closeSubscriptionIsland();
  if (bumpTimer) clearTimeout(bumpTimer);
});
</script>

<style scoped>
/* 让本页「原生 position: sticky」生效：把 body 从滚动容器降回普通块。
   全局 style.css 里 body{overflow-x:hidden!important;overflow-y:visible!important}
   的计算值是 (hidden, auto) —— 一个轴不是 visible，body 就成了不滚动的滚动容器，
   页内 sticky 全部失效（照抄 useScrollStage.js 顶部的同一条复位口径）。
   只放开 body、不动 html：html 仍负责裁横向溢出，根元素滚动不影响 sticky。 */
:global(html.sub-scroll-stage body) {
  overflow: visible !important;
}
.apple-pricing.v2 {
  --ink: var(--liquid-text-primary, #1d1d1f);
  --muted: var(--liquid-text-secondary, #6e6e73);
  --subtle: var(--liquid-text-tertiary, #86868b);
  --blue: var(--boh-accent);
  --blue-hover: #0077ed;
  width: 100%;
  min-height: 100vh;
  box-sizing: border-box;
  background: #fbfbfd;
  color: var(--ink);
  font-family:
    -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'PingFang SC',
    'Helvetica Neue', sans-serif;
  padding-top: 0;
  position: relative;
  overflow: visible;
  -webkit-font-smoothing: antialiased;
}
.cards-wrap,
.faq-deck {
  /* 全尺寸：订阅区与问答区都铺到大屏宽，不再锁 1160 窄栏 */
  width: min(1400px, calc(100% - 48px));
  margin-left: auto;
  margin-right: auto;
  position: relative;
  z-index: 1;
}

/* reveal 下滑 */
.reveal {
  opacity: 0;
  transform: translateY(28px);
  transition:
    opacity 0.8s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.8s cubic-bezier(0.16, 1, 0.3, 1);
}
.reveal.is-visible {
  opacity: 1;
  transform: none;
}
.kicker {
  margin: 0;
  color: var(--blue);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.kicker.center {
  text-align: center;
}
.section-title {
  margin: 8px 0 0;
  font-size: clamp(30px, 4vw, 44px);
  line-height: 1.1;
  font-weight: 750;
  letter-spacing: -0.02em;
}
.section-title.center {
  text-align: center;
}
/* 计费切换：单按钮（替代原额度条） */
.billing-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(0, 113, 227, 0.28);
  background: rgba(0, 113, 227, 0.08);
  color: var(--blue);
  border-radius: 980px;
  padding: 9px 16px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition:
    background 0.2s,
    transform 0.15s;
}
.billing-toggle:hover {
  background: rgba(0, 113, 227, 0.14);
}
.billing-toggle:active {
  transform: scale(0.97);
}
.cards-wrap {
  padding-top: 0;
  scroll-margin-top: 88px;
}
/* 计费周期条：不再自身 sticky —— 滚出导航栏后由 SubscriptionNavIsland 承接（见 evaluateToolbarAbsorb）。
   被收走时淡出（工具条比导航 surface 宽，避免两端露在胶囊外），入场只做 opacity、不做 transform。 */
.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 22px;
  padding: 10px !important;
  border-radius: 22px !important;
  transition:
    box-shadow 0.35s,
    border-color 0.3s,
    opacity 0.26s ease;
}
.toolbar.absorbed {
  opacity: 0;
  pointer-events: none;
}
.toolbar-in {
  animation: toolbarIn 0.7s cubic-bezier(0.16, 1, 0.3, 1) backwards;
  animation-delay: 0.3s;
}
@keyframes toolbarIn {
  from {
    opacity: 0;
  }
}
.seg {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-width: 250px;
  padding: 4px;
  border-radius: 980px;
  background: rgba(120, 120, 128, 0.16);
}
.toolbar-divider {
  flex: none;
  width: 1px;
  align-self: stretch;
  margin: 6px 0;
  background: rgba(120, 120, 128, 0.22);
}
.toolbar-mid {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
}

.trial-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 20px;
  padding: 18px 22px;
  border-radius: 20px;
  background: rgba(0, 113, 227, 0.07);
  border: 1px solid rgba(0, 113, 227, 0.22);
}
.trial-banner.trialing {
  background: rgba(255, 255, 255, 0.8);
}
.trial-text {
  display: grid;
  gap: 4px;
}
.trial-text strong {
  font-size: 16px;
}
.trial-text span {
  font-size: 13px;
  color: var(--muted);
}
.trial-button {
  border: 0;
  border-radius: 980px;
  background: var(--blue);
  color: #fff;
  padding: 12px 28px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 113, 227, 0.28);
}
.trial-button.ghost {
  background: #1d1d1f;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);
}
.trial-button:disabled {
  opacity: 0.65;
}

/* 2026-12-02：三卡改为扇形翻页舞台（.fan-pin），原 .cards 网格退役。
   竖屏 / reduced-motion 走 is-static 单列，探针 E2 单列不变。 */

.plan-card {
  border-radius: 24px !important;
  /* 2026-12-03：上下内边距收紧（30/24 → 26/20）。七行权益 + 底部按钮在 720px 高的
     笔记本视口里原本会顶到卡片下沿（卡片 overflow:hidden ⇒ 按钮被切掉十几像素）。 */
  padding: 26px 24px 20px !important;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}
/* ===== 扇形翻页舞台（2026-12-02）===== */
.fan-pin {
  position: relative;
  height: 320vh;
  overflow-anchor: none;
  margin-top: 0;
}
/* 钉住用原生 position: sticky（浏览器合成器定位，零滞后）。
   ⚠️ body 的 overflow-x:hidden 会把 body 变成滚动容器、使 sticky 失效 ——
   由挂载时给 <html> 加 .sub-scroll-stage 并把 body overflow 复位成 visible 解除
   （见样式表顶部 :global(html.sub-scroll-stage body) 与 onMounted/onUnmounted）。
   ❌ 不要再改回「paintFan 每帧写 translate3d 模拟 sticky」：那样会落后原生滚动一帧，
   翻页区整组卡片高频上下抖（2026-12-02 实测 pin 顶在 0～−17px 间反向 97 次）。 */
.fan-sticky {
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-anchor: none;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.fan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  /* 顶部只留退让导航栏的安全区（128px ≈ 导航收条后底边），不多留空白；
     卡组本身已填满舞台高度，头部与卡片之间无额外空隙。 */
  padding: 72px 4px 0;
}
.fan-name {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}
.fan-name small {
  margin-left: 8px;
  font-size: 12.5px;
  font-weight: 400;
  color: var(--muted);
}
.fan-name span {
  display: inline-flex;
  align-items: baseline;
}
/* 档位名 / 计数切换：淡入上浮，与卡组弹簧（≈0.9s）同一口气收尾 */
.fan-name-in,
.fan-counter-in {
  animation: fanLabelIn 0.6s cubic-bezier(0.22, 0.61, 0.36, 1) both;
}
@keyframes fanLabelIn {
  from {
    opacity: 0;
    transform: translateY(7px);
  }
}
.fan-head-right {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--subtle);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.fan-dots {
  display: flex;
  gap: 6px;
}
.fan-dots button {
  width: 7px;
  height: 7px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  background: color-mix(in srgb, var(--ink) 22%, transparent);
  transition:
    transform 0.3s,
    background 0.3s;
}
.fan-dots button.on {
  background: var(--ink);
  transform: scale(1.35);
}
.fan-dots button:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 3px;
}
/* 轻提示：钉住刚进入时出现一行小字，滚动即隐；点击直接翻到下一档 */
.fan-hint {
  position: absolute;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  padding: 6px 10px;
  background: transparent;
  color: var(--subtle);
  font-size: 11.5px;
  letter-spacing: 2px;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.45s ease;
}
.fan-hint.show {
  opacity: 1;
  pointer-events: auto;
}
.fan-hint svg {
  animation: fan-hint-float 2.8s ease-in-out infinite;
}
@keyframes fan-hint-float {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(3px);
  }
}
.fan-hint:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 2px;
}
.fan-stage {
  flex: 1;
  position: relative;
  /* 弧半径随视口放大：全宽铺开后扇形能撑开、不挤在中间 */
  --fan-r: clamp(720px, 52vw, 1080px);
}
/* 双类选择器是为了压过 .plan-card 的 position: relative（同单类会按书写顺序胜出） */
.fan-stage .fan-card {
  position: absolute;
  left: 50%;
  /* 2026-12-13：改为「按内容定高 + 舞台垂直居中」。
     旧值 top:0 + height:calc(100% - 56px) 把卡片钉死成「舞台多高卡就多高」，
     而宽度被 clamp 在 420px ⇒ 27"（2560×1440）上量出 420×1265、高宽比 3.01，
     权益列表下面空掉 ~800px（内容自然高只有 459px，实测空置率 63%）。
     现在高度由内容决定，多出来的舞台空间留在卡片外，不再灌进卡里。 */
  top: 50%;
  width: clamp(300px, 23vw, 420px);
  height: auto;
  /* 四张卡等高：Standard 只有 5 行权益、其余三档 7 行，纯 auto 会让后排卡从主卡
     下沿露出半截按钮（实测差 72px）。这里用「七行权益卡的自然高」做下限，
     多出来的空间落在权益与 CTA 之间（CTA 本来就是 margin:auto 贴底）。 */
  min-height: min(532px, calc(100% - 32px));
  /* 视口极矮时兜底：宁可裁一点也不要顶出舞台 */
  max-height: calc(100% - 32px);
  box-sizing: border-box;
  margin: 0;
  transform-origin: 50% 120%;
  /* 实心卡面：亮 #fff / 暗 #0a0a0a（--boh-surface-card），不透明、不叠透明度 */
  background: var(--boh-surface-card, #fff);
  border: 1px solid rgba(0, 0, 0, 0.08);
  /* 水印用 z-index:-1 压到内容层之下（静态单列没有 transform 也要有层叠上下文） */
  isolation: isolate;
  will-change: transform;
  backface-visibility: hidden;
  cursor: pointer;
  transition:
    box-shadow 0.9s cubic-bezier(0.22, 0.61, 0.36, 1),
    border-color 0.5s ease;
}
.fan-card.is-active {
  box-shadow: 0 24px 50px rgba(0, 0, 0, 0.12);
  cursor: default;
}
/* 档位水印（2026-12-20）：右上角大号英文档位名，压在内容层下面、顶边略出血；
   材质按档位递进：Pro 墨色压印 → Max 淡金渐隐 → Ultra 淡彩全息。 */
.fan-stage .fan-card[data-tier='pro']::after,
.fan-stage .fan-card[data-tier='max']::after,
.fan-stage .fan-card[data-tier='ultra']::after {
  position: absolute;
  top: -14px;
  right: -4px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.05em;
  white-space: nowrap;
  pointer-events: none;
  user-select: none;
  z-index: -1;
}
.fan-stage .fan-card[data-tier='pro']::after {
  content: 'PRO';
  font-size: 92px;
  color: color-mix(in srgb, var(--ink) 6%, transparent);
}
.fan-stage .fan-card[data-tier='max']::after {
  content: 'MAX';
  font-size: 108px;
  background: var(--tier-wm-max-bg);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.fan-stage .fan-card[data-tier='ultra']::after {
  content: 'ULTRA';
  font-size: 126px;
  background: var(--tier-wm-ultra-bg);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  opacity: 0.24;
}
[data-theme='dark'] .fan-stage .fan-card {
  /* 底色交给 --boh-surface-card（暗色 #0a0a0a 纯黑表面层），不再用 8% 透明混合 */
  border-color: color-mix(in srgb, var(--ink) 14%, transparent);
}
/* 竖屏与横屏同一套扇形：只收小弧半径与左右留白，让两侧卡在窄视口里露出边缘 */
@media (max-width: 640px) {
  .fan-stage {
    --fan-r: 430px;
  }
  .fan-stage .fan-card {
    width: min(320px, 86vw);
    /* 竖屏卡片按内容高度、不再撑满整屏（原来太长） */
    height: auto;
    min-height: 460px;
  }
  /* 竖屏：压字号 + 按钮单行，避免文字/按钮换行 */
  .plan-head h2 {
    font-size: 18px;
  }
  .price-num {
    font-size: 38px;
  }
  .price-per {
    font-size: 13px;
  }
  .price-note {
    font-size: 11.5px;
  }
  .subscribe {
    font-size: 14px;
    white-space: nowrap;
  }
  .benefits {
    gap: 9px;
  }
  .benefits li {
    font-size: 12.5px;
    line-height: 1.45;
  }
  /* 窄屏头部整块换行（不拆字），避免“日常使用 / 01 04 / 切换年付”逐字换行 */
  .fan-head {
    flex-wrap: wrap;
    row-gap: 6px;
  }
  .fan-name span,
  .fan-counter,
  .billing-toggle {
    white-space: nowrap;
  }
  .fan-head-right {
    gap: 8px;
  }
  .billing-toggle {
    padding: 7px 12px;
    font-size: 12.5px;
  }
}
/* 矮视口（1280×720、1440×800 这类笔记本）：卡片高度 = 舞台高 − 56px，
   七行权益 + 底部按钮原来会顶出卡片下沿（overflow:hidden 把按钮切掉十几像素）。
   这里再收紧一档行距/字号，给按钮留出安全余量。 */
@media (min-width: 641px) and (max-height: 820px) {
  .plan-card {
    padding: 20px 22px 16px !important;
  }
  /* 同一档字号收紧后，等高下限也跟着收（七行权益卡的自然高 ≈ 480px） */
  .fan-stage .fan-card {
    min-height: min(486px, calc(100% - 32px));
  }
  .price {
    margin-top: 12px;
    min-height: 46px;
  }
  .price-num {
    font-size: 40px;
  }
  .benefits {
    gap: 8px;
    padding-top: 12px;
    margin: 8px 0 12px;
  }
  .benefits li {
    font-size: 13px;
    line-height: 1.45;
  }
  .subscribe {
    padding: 11px 16px;
    font-size: 14.5px;
  }
}
/* 大屏（27" 及以上：宽 ≥1600 且高 ≥900）：整组卡适当放大一档。
   不为「填满屏幕」而拉高——高度仍由内容决定，只把宽/字号/内距按比例放大，
   否则 2560 视口里 420px 的卡像贴了一张便签。 */
@media (min-width: 1600px) and (min-height: 900px) {
  .fan-stage .fan-card {
    width: 480px;
    /* 放大一档后七行权益卡的自然高 ≈ 560px */
    min-height: min(560px, calc(100% - 32px));
  }
  .plan-head h2 {
    font-size: 21px;
  }
  .price {
    margin-top: 20px;
    min-height: 56px;
  }
  .price-num {
    font-size: 50px;
  }
  .price-per {
    font-size: 15px;
  }
  .benefits {
    gap: 11px;
    margin: 12px 0 16px;
    padding-top: 16px;
  }
  .benefits li {
    font-size: 14.5px;
  }
  .subscribe {
    padding: 14px 18px;
    font-size: 15.5px;
  }
}
/* 静态降级：窄屏 / reduced-motion（JS 同步 is-static，CSS 兜底无 JS 场景） */
.fan-pin.is-static {
  height: auto;
  margin-top: 18px;
}
.fan-pin.is-static .fan-sticky {
  position: static;
  height: auto;
  overflow: visible;
}
.fan-pin.is-static .fan-head {
  display: none;
}
.fan-pin.is-static .fan-stage {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
}
.fan-pin.is-static .fan-card {
  position: static;
  width: auto;
  height: auto;
  margin: 0;
  cursor: default;
  /* 竖屏静态版的一次性入场（is-visible 由 revealObserver 加） */
  opacity: 0;
  transform: translateY(16px);
  transition:
    opacity 0.7s ease,
    transform 0.7s cubic-bezier(0.22, 0.8, 0.3, 1);
}
.fan-pin.is-static .fan-card:nth-child(2) {
  transition-delay: 0.08s;
}
.fan-pin.is-static .fan-card:nth-child(3) {
  transition-delay: 0.16s;
}
.fan-pin.is-static .fan-card:nth-child(4) {
  transition-delay: 0.24s;
}
.fan-pin.is-static .fan-card.is-visible {
  opacity: 1;
  transform: none;
}
@media (prefers-reduced-motion: reduce) {
  .fan-pin {
    height: auto;
  }
  .fan-pin .fan-sticky {
    position: static;
    height: auto;
    overflow: visible;
  }
  .fan-pin .fan-stage {
    display: grid;
    grid-template-columns: 1fr;
  }
  .fan-pin .fan-card {
    position: static;
    width: auto;
    height: auto;
    margin: 0;
    opacity: 1;
    transform: none;
    transition: none;
  }
}
/* 极简口径（2026-12-02）：推荐语并入档位副行，不再是绝对定位角标
   （扇形叠压时角标会被邻卡压住，实测 Pro 的角标会被中央卡遮掉一半） */
.rec-inline {
  color: var(--subtle);
  font-size: 12px;
  letter-spacing: 0.5px;
}
.plan-head h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
}
.plan-head p {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 13.5px;
}
.price {
  display: flex;
  align-items: baseline;
  gap: 3px;
  margin-top: 18px;
  min-height: 52px;
}
.price-num {
  display: inline-block;
  font-size: 46px;
  line-height: 1;
  font-weight: 600;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  min-width: 2ch;
}
.price-per {
  color: var(--muted);
  font-size: 14px;
}
.price-note {
  min-height: 20px;
  margin: 6px 0 0;
  color: var(--subtle);
  font-size: 12.5px;
}
.save-badge {
  padding: 3px 10px;
  border-radius: 980px;
  background: rgba(0, 113, 227, 0.12);
  color: var(--blue);
  font-size: 11.5px;
  font-weight: 700;
}
.subscribe {
  /* 按钮固定在卡片底部（权益列表在上） */
  margin: auto 0 0;
  width: 100%;
  border: 0;
  border-radius: 980px;
  background: #1d1d1f;
  color: #fff;
  padding: 13px 16px;
  font-size: 15px;
  font-weight: 650;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.16);
  transition:
    transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
    background 0.2s;
}
.subscribe:hover {
  transform: translateY(-1px);
}
.subscribe:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 2px;
}
.subscribe.active {
  background: rgba(120, 120, 128, 0.18);
  color: var(--muted);
  box-shadow: none;
  cursor: default;
}
.subscribe.ghost {
  background: rgba(120, 120, 128, 0.16);
  color: var(--muted);
  box-shadow: none;
}
.benefits {
  border-top: 1px solid rgba(0, 0, 0, 0.07);
  padding: 14px 0 0;
  margin: 10px 0 14px;
  list-style: none;
  display: grid;
  gap: 10px;
}
.benefits li {
  display: flex;
  gap: 10px;
  color: #3a3a3c;
  font-size: 13.5px;
  line-height: 1.55;
}
.tick {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(0, 113, 227, 0.12);
  color: var(--blue);
  display: grid;
  place-items: center;
  margin-top: 1px;
}

/* 价格数字滑动 */
.num-next-enter-active,
.num-next-leave-active,
.num-prev-enter-active,
.num-prev-leave-active {
  transition:
    opacity 0.28s cubic-bezier(0.16, 1, 0.3, 1),
    transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
}
.num-next-enter-from {
  opacity: 0;
  transform: translateY(14px);
}
.num-next-leave-to {
  opacity: 0;
  transform: translateY(-14px);
}
.num-prev-enter-from {
  opacity: 0;
  transform: translateY(-14px);
}
.num-prev-leave-to {
  opacity: 0;
  transform: translateY(14px);
}

/* ===== 问答：3D 竖向翻牌（2026-12-02）=====
   与计划卡同一套「原生 sticky 钉住 + 滚动进度」机制：一次一张、上下滑翻牌。
   只写 transform/opacity（rotateX 翻转），主卡立正、邻卡后仰淡出。 */
.faq-deck {
  margin-top: 80px;
  padding-bottom: 10px;
  /* 全尺寸：不再锁 780 窄列，横屏铺到大屏、竖屏铺满可用宽 */
  width: min(1400px, calc(100% - 48px));
  max-width: none;
}
.faq-pin {
  position: relative;
  margin-top: 28px;
  overflow-anchor: none;
}
.faq-sticky {
  position: sticky;
  top: 0;
  height: 100vh;
  overflow: hidden;
  overflow-anchor: none;
  display: flex;
  flex-direction: column;
}
.faq-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  /* 与 .fan-head 同口径：只留退让导航的安全区 */
  padding: 72px 4px 0;
}
.faq-name {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}
.faq-name small {
  margin-left: 8px;
  font-size: 12.5px;
  font-weight: 400;
  color: var(--muted);
}
.faq-name span {
  display: inline-flex;
  align-items: baseline;
}
.faq-progress {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--subtle);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.faq-dots {
  display: flex;
  gap: 6px;
}
.faq-dots button {
  width: 7px;
  height: 7px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
  background: color-mix(in srgb, var(--ink) 22%, transparent);
  transition:
    transform 0.3s,
    background 0.3s;
}
.faq-dots button.on {
  background: var(--ink);
  transform: scale(1.35);
}
.faq-dots button:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 3px;
}
.faq-stage {
  flex: 1;
  position: relative;
  perspective: 1500px;
  transform-style: preserve-3d;
}
.faq-card {
  position: absolute;
  left: 50%;
  top: 50%;
  /* 缩小：宽度收窄、高度按内容（居中显示，不再撑满整屏） */
  width: min(760px, 100%);
  max-width: none;
  height: auto;
  min-height: 240px;
  overflow: auto;
  box-sizing: border-box;
  margin: 0;
  padding: clamp(24px, 2.6vw, 40px);
  border-radius: 30px;
  background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.1);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 16px;
  /* 默认居中；JS 每帧覆盖成带 rotateX 的完整 transform */
  transform: translate(-50%, -50%);
  transform-origin: 50% 50%;
  will-change: transform, opacity;
  backface-visibility: hidden;
  transition:
    box-shadow 0.5s ease,
    border-color 0.5s ease;
}
.faq-card.is-active {
  box-shadow: 0 26px 60px rgba(15, 23, 42, 0.14);
}
.faq-q {
  margin: 0;
  font-size: clamp(20px, 2.1vw, 30px);
  font-weight: 700;
  line-height: 1.45;
  color: var(--ink);
}
.faq-q::before {
  content: 'Q';
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin-right: 10px;
  border-radius: 7px;
  background: rgba(0, 113, 227, 0.12);
  color: var(--blue);
  font-size: 12px;
  font-weight: 800;
  vertical-align: 2px;
}
.faq-a {
  /* 比 --muted 更深一档，保证白底上「看得最清楚」 */
  color: #3a3a3c;
  font-size: clamp(15px, 1.25vw, 19px);
  line-height: 1.8;
}
.faq-a p {
  margin: 0 0 12px;
}
.faq-a p:last-child {
  margin-bottom: 0;
}
[data-theme='dark'] .faq-card {
  background: color-mix(in srgb, var(--ink) 8%, transparent);
  border-color: color-mix(in srgb, var(--ink) 14%, transparent);
}
[data-theme='dark'] .faq-a {
  color: #cfcfd4;
}
/* 静态降级（reduced-motion / 极矮视口）：竖排全部展开 */
.faq-pin.is-static .faq-sticky {
  position: static;
  height: auto;
  overflow: visible;
}
.faq-pin.is-static .faq-head {
  display: none;
}
.faq-pin.is-static .faq-stage {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
  perspective: none;
}
.faq-pin.is-static .faq-card {
  position: static;
  width: auto;
  max-width: none;
  height: auto;
  min-height: 0;
  transform: none;
  opacity: 1;
}

/* 弹窗：overlay唯一blur，sheet强玻璃，内行实色 */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: grid;
  place-items: center;
  padding: 24px;
  background: color-mix(in srgb, var(--boh-bg-primary, #f8fafc) 60%, transparent);
  backdrop-filter: var(--liquid-filter);
  -webkit-backdrop-filter: var(--liquid-filter);
}
.payment-sheet {
  width: min(440px, 100%);
  position: relative;
  padding: 36px !important;
  box-sizing: border-box;
  border-radius: 28px !important;
  background: var(--liquid-bg-strong) !important;
  border: 1px solid var(--liquid-border) !important;
  backdrop-filter: var(--liquid-filter);
  -webkit-backdrop-filter: var(--liquid-filter);
  box-shadow: var(--liquid-shadow-overlay), var(--liquid-highlight-subtle) !important;
}
.payment-sheet > .close-button {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--liquid-border-hairline);
  background: var(--liquid-bg-nested);
  color: var(--liquid-text-secondary);
  cursor: pointer;
  display: grid;
  place-items: center;
}
.section-kicker {
  margin: 0 0 12px;
  color: var(--subtle);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
}
.payment-card-wrap {
  margin-bottom: 20px;
}
.payment-card-wrap .points-card {
  max-width: none;
}
.payment-sheet h2 {
  margin: 0;
  font-size: 26px;
  letter-spacing: -0.01em;
}
.sheet-desc {
  margin: 10px 0 18px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.6;
}
.summary-list {
  display: grid;
  gap: 8px;
}
.summary-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border-radius: 12px;
  background: var(--liquid-bg-nested);
  font-size: 14px;
}
.summary-row span {
  color: var(--muted);
}
.summary-row strong {
  font-weight: 650;
}
.summary-row.accent {
  background: rgba(0, 113, 227, 0.09);
}
.summary-row.accent strong {
  color: var(--blue);
}
.summary-row.shortage strong {
  color: #d70015;
}
.checkout-button {
  width: 100%;
  min-height: 48px;
  margin-top: 18px;
  border: 0;
  border-radius: 980px;
  background: #1d1d1f;
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
}
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}
.modal-enter-active .payment-sheet,
.modal-leave-active .payment-sheet {
  transition:
    transform 0.4s cubic-bezier(0.32, 0.72, 0, 1),
    opacity 0.3s;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from .payment-sheet {
  transform: scale(0.94) translateY(18px);
  opacity: 0;
}
.modal-leave-to .payment-sheet {
  transform: scale(0.96) translateY(10px);
  opacity: 0;
}

.recharge-overlay {
  position: fixed;
  /* 高于导航岛（#unified-nav-container = 9999），否则弹窗顶部被岛压住 */
  z-index: 10000;
  inset: 0;
  display: grid;
  /* ⚠️ longhand 而非 place-items:center：align-items:center 在内容高于容器时
     会顶出上边界（负 top），滚不到 ⇒ 上半截永久丢失。`safe center` 放不下时
     退化为 start，配合 overflow-y:auto 才滚得到全部。与资产页 .ah-qr-overlay 同口径。 */
  align-items: center;
  /* 旧引擎（Safari < 15.4）不认 safe 关键字会整条丢弃 ⇒ 先用普通 center 兜底 */
  align-items: safe center;
  justify-items: center;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 24px;
  /* 用户要求充值弹窗「不要有模糊」⇒ 与资产页那一份（AssetsHubPanel 的
     .ah-qr-overlay）保持同一口径：实色压暗，不用 backdrop-filter。 */
  background: rgba(15, 23, 42, 0.34);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
.recharge-sheet {
  position: relative;
  display: grid;
  justify-items: center;
  width: min(100%, 340px);
  padding: 28px 26px 24px;
  border-radius: 28px;
  /* 不透明底：0.88 白在深色正文上仍会透，且没有模糊掩盖就更容易看出叠影 */
  background: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.72);
  box-shadow:
    0 24px 65px rgba(31, 41, 55, 0.13),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  text-align: center;
}
.recharge-close {
  position: absolute;
  top: 12px;
  right: 13px;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.05);
  color: #64748b;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.recharge-kicker {
  color: #2563eb;
  font-size: 12px;
  font-weight: 800;
}
.recharge-sheet h2 {
  margin: 5px 0 7px;
  font-size: 21px;
}
.recharge-sheet p {
  max-width: 270px;
  margin: 0;
  /* ⚠️ 不能用 var(--muted)：弹窗被 Teleport 到 body，`--muted` 只声明在本组件
     根（.apple-pricing）上，脱离后解析失败 → color 变「无效值」→ 继承 body，
     浅色下就是纯黑正文。写死色值，暗色另有一条覆盖。 */
  color: #68727b;
  font-size: 12.5px;
  line-height: 1.6;
}
.recharge-qr-frame {
  margin: 16px 0 12px;
  padding: 10px;
  border-radius: 20px;
  background: #fff;
  box-shadow: 0 12px 28px rgba(31, 41, 55, 0.08);
}
.recharge-qr-frame img {
  display: block;
  width: 200px;
  height: 200px;
  border-radius: 12px;
}
.recharge-uid {
  color: #8e8e93;
  font:
    600 11px ui-monospace,
    Menlo,
    monospace;
  letter-spacing: 0.05em;
}
.recharge-modal-enter-active,
.recharge-modal-leave-active {
  transition: opacity 0.22s;
}
.recharge-modal-enter-active .recharge-sheet,
.recharge-modal-leave-active .recharge-sheet {
  transition:
    transform 0.3s cubic-bezier(0.32, 0.72, 0, 1),
    opacity 0.2s;
}
.recharge-modal-enter-from,
.recharge-modal-leave-to {
  opacity: 0;
}
.recharge-modal-enter-from .recharge-sheet,
.recharge-modal-leave-to .recharge-sheet {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}

/* 充值弹窗的暗色覆盖
   ⚠️ 前缀必须是 `html[data-theme='dark']` 而不是文件里其余那 30 多条裸
   `[data-theme='dark']` —— 这份弹窗是 `Teleport to="body"` 出去的，
   既不在 `.apple-pricing` 里（页级 token 全丢），也**不在** `.user-space-page`
   里，因此只能挂 html。同理这里全部写死色值，不引任何局部变量。 */
html[data-theme='dark'] .recharge-overlay {
  /* 暗底本身对比低，30% 的黑遮不住背后的卡片边界 */
  background: rgba(0, 0, 0, 0.62);
}
html[data-theme='dark'] .recharge-sheet {
  background: #1c1e24;
  border-color: rgba(255, 255, 255, 0.14);
  color: #f4f7f8;
}
html[data-theme='dark'] .recharge-sheet h2 {
  color: #f4f7f8;
}
html[data-theme='dark'] .recharge-sheet p {
  /* #68727b 在 #1c1e24 上约 3.1:1，正文读不清 */
  color: #a8b0bd;
}
html[data-theme='dark'] .recharge-kicker {
  /* #2563eb 在 #1c1e24 上不达标 */
  color: #6cb0ff;
}
html[data-theme='dark'] .recharge-uid {
  color: #9aa3ae;
}
html[data-theme='dark'] .recharge-close {
  background: rgba(255, 255, 255, 0.1);
  color: #c3c9d2;
}

/* 深色：新类全映射 */
[data-theme='dark'] .apple-pricing.v2 {
  background: #000;
  --ink: #f5f5f7;
  --muted: #a1a1a6;
  --subtle: #86868b;
}
[data-theme='dark'] .seg {
  background: rgba(255, 255, 255, 0.12);
}
[data-theme='dark'] .save-badge {
  background: rgba(108, 178, 255, 0.16);
  color: #6cb2ff;
}
[data-theme='dark'] .toolbar-divider {
  background: rgba(255, 255, 255, 0.14);
}
[data-theme='dark'] .trial-banner {
  background: rgba(0, 113, 227, 0.16);
  border-color: rgba(0, 113, 227, 0.4);
}
[data-theme='dark'] .trial-banner.trialing {
  background: rgba(255, 255, 255, 0.08);
}
[data-theme='dark'] .trial-text strong {
  color: #f5f5f7;
}
[data-theme='dark'] .benefits li {
  color: #d7d7db;
}
[data-theme='dark'] .benefits {
  border-color: rgba(255, 255, 255, 0.12);
}
[data-theme='dark'] .subscribe {
  background: #fff;
  color: #000;
}
[data-theme='dark'] .subscribe.active,
[data-theme='dark'] .subscribe.ghost {
  background: rgba(255, 255, 255, 0.14);
  color: #a1a1a6;
}
[data-theme='dark'] .faq-q::before {
  background: rgba(108, 178, 255, 0.18);
  color: #6cb2ff;
}
[data-theme='dark'] .checkout-button {
  background: #fff;
  color: #000;
}
[data-theme='dark'] .modal-overlay {
  background: rgba(10, 10, 14, 0.6);
}
[data-theme='dark'] .recharge-overlay {
  background: rgba(0, 0, 0, 0.62);
}
[data-theme='dark'] .recharge-sheet {
  /* 与资产页弹窗同口径：不透明深色（原 rgba(30,30,34,.92)） */
  background: #1e1e22;
  border-color: rgba(255, 255, 255, 0.12);
}
[data-theme='dark'] .recharge-qr-frame {
  background: #fff;
}

@media (max-width: 900px) {
  /* 计划卡区维持原窄栏；问答区单独走全宽（.faq-deck 自带 min(1400,100%-48)） */
  .cards-wrap {
    width: min(100% - 40px, 720px);
  }
}
@media (max-width: 620px) {
  .apple-pricing.v2 {
    padding-top: 0;
  }
  .toolbar {
    flex-direction: column;
    align-items: stretch;
  }
  .seg {
    min-width: 0;
    width: 100%;
  }
  .toolbar-divider {
    display: none;
  }
  .toolbar-mid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .trial-banner {
    flex-direction: column;
    align-items: stretch;
    text-align: center;
  }
  .trial-button {
    width: 100%;
  }
  .modal-overlay {
    padding: 0;
    align-items: end;
  }
  .payment-sheet {
    width: calc(100% - 16px);
    margin: 0 8px 8px;
  }
}
/* ===== 精致化 + 细节交互（v2.1 polish，不改布局逻辑） ===== */
::selection {
  background: rgba(0, 113, 227, 0.18);
}
button:focus-visible,
a:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 3px;
  border-radius: 12px;
}

/* 分段弹簧 + 积分数值 */
@keyframes pointsBump {
  30% {
    transform: translateY(-4px) scale(1.12);
    color: var(--blue);
  }
  100% {
    transform: none;
  }
}

/* 试用条微光 */
.trial-banner {
  position: relative;
  overflow: hidden;
}
.trial-banner::before {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  padding: 1px;
  background: linear-gradient(
    110deg,
    rgba(0, 113, 227, 0.45),
    rgba(66, 165, 245, 0.12) 40%,
    rgba(15, 138, 106, 0.35)
  );
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  opacity: 0.7;
  pointer-events: none;
}
.trial-button {
  transition:
    transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
    box-shadow 0.25s,
    background 0.2s;
}
.trial-button:hover {
  transform: translateY(-1px);
}
.trial-button:active {
  transform: scale(0.97);
}

/* 价格卡：档位色 + 光泽 + 倾斜 */
.plan-card {
  transform: perspective(900px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));
  transition:
    transform 0.35s cubic-bezier(0.16, 1, 0.3, 1),
    box-shadow 0.35s,
    border-color 0.3s;
}
.plan-card:hover {
  box-shadow: 0 22px 55px rgba(15, 23, 42, 0.13) !important;
  border-color: rgba(0, 0, 0, 0.14) !important;
}
@keyframes recPulse {
  50% {
    box-shadow: 0 0 0 5px rgba(74, 222, 128, 0.25);
  }
}
.price-num {
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.6);
}
.save-badge.pop {
  display: inline-block;
  animation: badgePop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes badgePop {
  from {
    transform: scale(0.6);
    opacity: 0;
  }
}
.subscribe:active {
  transform: scale(0.98);
}
.subscribe:disabled {
  cursor: default;
}
.benefits li {
  border-radius: 10px;
  padding: 2px 6px;
  margin: 0 -6px;
  transition:
    background 0.25s,
    transform 0.25s;
}
.benefits li:hover {
  background: rgba(0, 113, 227, 0.06);
  transform: translateX(2px);
}
.benefits li:hover .tick {
  transform: scale(1.15);
  background: var(--blue);
  color: #fff;
}
.tick {
  transition:
    transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1),
    background 0.25s,
    color 0.25s;
}
.is-visible.plan-card .benefits li {
  animation: tickIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) backwards;
}
.is-visible.plan-card .benefits li:nth-child(2) {
  animation-delay: 0.06s;
}
.is-visible.plan-card .benefits li:nth-child(3) {
  animation-delay: 0.12s;
}
.is-visible.plan-card .benefits li:nth-child(4) {
  animation-delay: 0.18s;
}
.is-visible.plan-card .benefits li:nth-child(5) {
  animation-delay: 0.24s;
}
.is-visible.plan-card .benefits li:nth-child(6) {
  animation-delay: 0.3s;
}
@keyframes tickIn {
  from {
    opacity: 0;
    transform: translateX(-8px);
  }
}

/* 问答样式已改为上方「3D 竖向翻牌」，旧的 .faq-item 手风琴规则已下线 */
.modal-enter-active .payment-sheet {
  /* 与上方（L2044）同选择器，靠书写顺序已能胜出，无需 !important（2026-12-02 顺手拆一处冗余债） */
  transition:
    transform 0.5s cubic-bezier(0.34, 1.3, 0.64, 1),
    opacity 0.3s;
}
.payment-sheet > .close-button {
  transition:
    transform 0.2s,
    background 0.2s,
    rotate 0.3s;
}
.payment-sheet > .close-button:hover {
  transform: scale(1.06);
  rotate: 90deg;
  background: var(--liquid-bg-strong);
}
.checkout-button {
  transition:
    transform 0.15s,
    background 0.2s,
    box-shadow 0.25s;
}
.checkout-button:hover {
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.25);
}
.checkout-button:active {
  transform: scale(0.98);
}
.summary-row {
  transition:
    transform 0.2s,
    background 0.25s;
}
.summary-row:hover {
  transform: translateX(2px);
}
.recharge-qr-frame {
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.recharge-qr-frame:hover {
  transform: scale(1.03);
}

[data-theme='dark'] .benefits li:hover {
  background: rgba(0, 113, 227, 0.14);
}

@media (prefers-reduced-motion: reduce) {
  .plan-card {
    transform: none !important;
  }
  .reveal {
    opacity: 1 !important;
    transform: none !important;
    animation: none !important;
    transition: none !important;
  }
  .num-next-enter-active,
  .num-prev-enter-active,
  .num-next-leave-active,
  .num-prev-leave-active {
    transition: none !important;
  }
  /* 问答翻牌在 reduced-motion 下退化为竖排全部展开（无 JS 时也兜底） */
  .faq-pin .faq-sticky {
    position: static;
    height: auto;
    overflow: visible;
  }
  .faq-pin .faq-head {
    display: none;
  }
  .faq-pin .faq-stage {
    display: grid;
    grid-template-columns: 1fr;
    gap: 16px;
    perspective: none;
  }
  .faq-pin .faq-card {
    position: static;
    width: auto;
    max-width: none;
    min-height: 0;
    transform: none;
    opacity: 1;
    transition: none;
  }
}
</style>
