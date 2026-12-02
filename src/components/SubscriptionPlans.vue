<template>
  <main class="apple-pricing v2">
    <!-- 本页只保留卡片与问答：四档常显 + 扇形翻页 -->
    <section class="cards-wrap" aria-label="会员套餐">
      <!-- 计费周期条：滚出导航栏后由本组件收进灵动导航栏（见 evaluateToolbarAbsorb），
           故自身不再 sticky；去 reveal（transform 会破坏入场），只做 opacity 入场 -->
      <div
        ref="toolbarRef"
        class="liquid-glass toolbar toolbar-in"
        :class="{ absorbed: toolbarAbsorbed }"
      >
        <div class="seg" role="tablist" aria-label="计费周期">
          <span
            class="seg-thumb"
            aria-hidden="true"
            :style="{
              left: `calc(${(billingCycle === BILLING_YEARLY ? 1 : 0) * 50}% + 4px)`,
              width: 'calc(50% - 8px)',
            }"
          />
          <button
            v-for="tab in billingTabs"
            :key="tab.value"
            type="button"
            role="tab"
            class="seg-btn"
            :class="{ active: billingCycle === tab.value }"
            :aria-selected="billingCycle === tab.value"
            @click="handleTabClick(tab)"
          >
            {{ tab.label }}<em v-if="tab.discount">{{ tab.discount }}</em>
          </button>
        </div>
        <span class="toolbar-divider" aria-hidden="true" />
        <div class="toolbar-mid">
          <div v-if="highestActivePlan" class="sub-pill" :class="{ trial: topIsTrial }">
            <span class="sub-icon"><Crown :size="15" aria-hidden="true" /></span>
            <span class="sub-text"
              ><b>{{ topIsTrial ? '试用中' : '当前订阅' }} · {{ highestActivePlan.name }}</b
              ><small>至 {{ formatDateText(highestActivePlan.expiresAt) }}</small></span
            >
          </div>
          <div v-else class="sub-pill none">
            <span class="sub-icon dim"><Sparkles :size="15" aria-hidden="true" /></span>
            <span class="sub-text"><b>尚未订阅</b><small>试用或选个档位开始</small></span>
          </div>
          <!-- 积分 + 充值合一：整颗液态玻璃 pill 可点 -->
          <button
            type="button"
            class="liquid-glass--subtle points-recharge"
            aria-live="polite"
            aria-label="当前积分，点击充值"
            @click="showRechargeModal = true"
          >
            <span class="points-coin"
              ><Coins :size="16" :stroke-width="1.9" aria-hidden="true"
            /></span>
            <span class="points-text"
              ><small>当前积分</small
              ><strong :key="currentPoints" class="points-num" :class="{ bump: pointsBump }">{{
                currentPoints
              }}</strong></span
            >
            <span class="recharge-sep" aria-hidden="true" />
            <span class="recharge-go"
              ><b>充值</b><ChevronRight :size="14" aria-hidden="true"
            /></span>
          </button>
        </div>
      </div>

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
      <div ref="fanPin" class="fan-pin" :class="{ 'is-static': fanStatic }" aria-label="会员套餐">
        <div ref="fanSticky" class="fan-sticky">
          <div class="fan-head">
            <p class="fan-name">
              <span
                >{{ fanActivePlan?.name || ''
                }}<small>{{ resolvePlanPosition(fanActivePlan?.code || '') }}</small></span
              >
            </p>
            <div class="fan-progress">
              <span class="fan-counter"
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
            </div>
          </div>
          <div ref="fanStage" class="fan-stage">
            <article
              v-for="(plan, i) in fanPlans"
              :key="plan.code"
              class="plan-card fan-card"
              :class="{ featured: plan.featured, 'is-active': fanActive === i }"
              :data-fan-i="i"
              @click="onFanCardClick(i)"
            >
              <div class="plan-head">
                <h2>
                  <span
                    class="tier-dot"
                    :style="{ '--tier-hue': tierDotColor(plan.code) }"
                    aria-hidden="true"
                  />{{ plan.name }}
                </h2>
                <p>
                  {{ resolvePlanPosition(plan.code)
                  }}<span v-if="plan.featured" class="rec-inline"> · 最受欢迎</span>
                </p>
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
              <ul class="benefits">
                <li v-for="item in plan.features" :key="item">
                  <span class="tick" aria-hidden="true"><Check :size="13" /></span>{{ item }}
                </li>
              </ul>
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

    <!-- FAQ：高度手风琴 -->
    <section class="faq" aria-labelledby="faq-title">
      <p class="kicker center reveal">问答</p>
      <h2 id="faq-title" class="section-title center reveal">常见问题</h2>
      <div class="faq-list reveal">
        <div
          v-for="(item, index) in faqList"
          :key="item.q"
          class="faq-item"
          :class="{ open: openFaqIndex === index }"
        >
          <button type="button" :aria-expanded="openFaqIndex === index" @click="toggleFaq(index)">
            <span>{{ item.q }}</span
            ><ChevronDown :size="16" />
          </button>
          <div class="faq-answer" aria-hidden="false">
            <div class="faq-inner">
              <p v-for="paragraph in item.a" :key="paragraph">{{ paragraph }}</p>
            </div>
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
              <span>订阅计划</span
              ><strong
                >{{ confirmPlan?.name }} ·
                {{ resolvePlanPosition(confirmPlan?.code || '') }}</strong
              >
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
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { Check, ChevronDown, X, Coins, ChevronRight, Crown, Sparkles } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import {
  getMySubscriptions,
  subscribeWithPoints,
  startSubscriptionTrial,
} from '@/utils/api/subscription-api.js';
import { clearUserTierCache } from '@/utils/api/api-key-runtime-api.js';
import { showIsland } from '@/composables/useIsland.js';
import SubscriptionNavIsland from '@/components/SubscriptionNavIsland.vue';
import PointsCard from '@/views/user-center/UserSpace/components/PointsCard.vue';
import { logger } from '@/utils/logger.js';
import {
  PLAN_AI_POINT_MULTIPLIERS,
  PLAN_AI_TOKEN_LIMITS,
  PLAN_AI_TOKEN_PERCENTS,
  PLAN_CLOUD_IMAGE_LIMITS,
  PLAN_DISPLAY_NAMES,
  PLAN_LOTTERY_PITY_THRESHOLDS,
  PLAN_PHOTO_ALBUM_COUNTS,
  PLAN_PHOTO_ALBUM_PHOTOS,
  TIER_NICKNAME_COLORS,
  tierRank,
} from '@/utils/subscription-benefits.js';
import sponsorQrImage from '@/assets/images/qrcode.webp';

const BILLING_MONTHLY = 'monthly';
const BILLING_YEARLY = 'yearly';
const authStore = useAuthStore();
const { userInfo } = storeToRefs(authStore);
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
const openFaqIndex = ref(0);
let revealObserver = null;

/* 价格数字滚动：rAF tween，只动展示。
   2026-11-04 实现抽为 utils/tween-number.js 单源（签到/钱包/积分共用），此处只导入。 */
import { tweenNumber } from '@/utils/tween-number.js';

const displayPrices = reactive({});
watch(billingCycle, (nv, ov) => {
  priceDir.value = nv === BILLING_YEARLY ? 1 : -1;
  if (!ov || nv === ov) return;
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
   展示顺序：AI 额度 → 云盘 → 摄影集 → 昵称 → 抽奖保底。（实验室权益 2026-10-19 退场删除）
   本组件只负责「数值 → 文案」的格式化，不再持有任何权益数值。
   保底文案口径：连续未中奖场次累计、中奖清零、达标兑保底礼，避免「抽够 N 次必中」歧义；
   Free 可参与抽奖但不计保底（保底进度需订阅开启）。
   摄影集数值口径：utils/photo-albums/quota.js 三张 enforcement MAP（展示口径见单源注释）。 */
const NICKNAME_LABELS = {
  'nickname-silver': '银色',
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
  const multiplier = PLAN_AI_POINT_MULTIPLIERS[code];
  return [
    // 2026-10-08 口径：不再写绝对 Token 数（'40 万 Token / 天'），
    // 改成相对基准档的百分比 —— 基准 = 最低付费档 **Pro** = 100%（plans/046 起；
    // 旧基准是 Plus），见 PLAN_AI_TOKEN_PERCENTS。
    ...(multiplier && multiplier < 1 && PLAN_AI_TOKEN_LIMITS[code] > 0
      ? [
          `BOH AI 额度 ${PLAN_AI_TOKEN_PERCENTS[code]} · 积分 ${Math.round(multiplier * 100) / 100} 折`,
        ]
      : ['AI 对话按积分计费 · 注册送体验积分']),
    `Cloud+ ${PLAN_CLOUD_IMAGE_LIMITS[code]} 张`,
    `摄影集 ${PLAN_PHOTO_ALBUM_COUNTS[code]} · 单集 ${PLAN_PHOTO_ALBUM_PHOTOS[code]}`,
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
    position: '日常使用',
    features: buildCardFeatures('free'),
  },
  {
    code: 'pro',
    name: PLAN_DISPLAY_NAMES.pro,
    monthlyCost: 15,
    featured: true,
    position: '专业创作',
    features: buildCardFeatures('pro'),
  },
  {
    code: 'max',
    name: PLAN_DISPLAY_NAMES.max,
    monthlyCost: 40,
    featured: false,
    position: '全能尊享',
    features: buildCardFeatures('max'),
  },
  {
    code: 'ultra',
    name: PLAN_DISPLAY_NAMES.ultra,
    monthlyCost: 70,
    featured: false,
    position: '研究级无限',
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

const resolvePlanPosition = (code) => plans.find((p) => p.code === code)?.position || '';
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
const handleTabClick = (tab) => {
  billingCycle.value = tab.value;
};
const toggleFaq = (index) => {
  openFaqIndex.value = openFaqIndex.value === index ? null : index;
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
const handleSubscribe = async (plan) => {
  if (
    plan.status === 'active' ||
    plan.status === 'blocked' ||
    isSubmitting.value ||
    isLoadingSubscriptions.value
  )
    return;
  if (!authStore.isLoggedIn || !userInfo.value?.id) {
    authStore.showLoginModal = true;
    return;
  }
  if (!plan.monthlyCost) {
    notify('免费权益无需扣除积分', '', 'success');
    return;
  }
  if (currentPoints.value < requiredCostFor(plan)) {
    currentService.value = plan;
    showModal.value = true;
    return;
  }
  confirmPlan.value = plan;
  showConfirmModal.value = true;
};
const confirmSubscribe = async () => {
  const plan = confirmPlan.value;
  if (!plan) return;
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
  } catch (error) {
    logger.error('subscription', '订阅失败:', error);
    notify('订阅失败', '请稍后重试', 'warning');
  } finally {
    isSubmitting.value = false;
    currentService.value = null;
    confirmPlan.value = null;
  }
};
const closeAllModals = () => {
  showModal.value = false;
  showConfirmModal.value = false;
  confirmPlan.value = null;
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
   翻页只写 transform/opacity（不写 left/top），与工具条收岛共用同一个 rAF。 */
const FAN_STEP_DEG = 9;
const TIER_DOT_COLORS = { pro: '#4fb6c6', max: '#d9a43f', ultra: '#8365d1' };
const fanPin = ref(null);
const fanSticky = ref(null);
const fanStage = ref(null);
const fanStatic = ref(false);
const fanActive = ref(0);
const fanHintShow = ref(false);
const fanActivePlan = computed(() => fanPlans.value[fanActive.value] || fanPlans.value[0] || null);
const tierDotColor = (code) => TIER_DOT_COLORS[code] || 'var(--muted)';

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
let fanVh = 0;
let fanTravel = 0;
let fanWidth = 0;
const syncFanMetrics = (force = false) => {
  const vh = window.innerHeight;
  const width = window.innerWidth;
  const drift = Math.abs(vh - fanVh) > 120;
  if (!force && fanVh && !drift && width === fanWidth) return;
  fanVh = vh;
  fanWidth = width;
  fanTravel = Math.max(0, Math.round(vh * (FAN_PIN_SCREENS - 1)));
  if (fanPin.value) fanPin.value.style.height = `${Math.round(vh * FAN_PIN_SCREENS)}px`;
  if (fanSticky.value) fanSticky.value.style.height = `${vh}px`;
};

/* --fan-r 只量一次并缓存：每帧 getComputedStyle 会触发样式重算，是滚动顿挫的隐性来源 */
let fanRadius = 0;
const measureFanRadius = () => {
  const stage = fanStage.value;
  if (!stage) return;
  fanRadius = parseFloat(getComputedStyle(stage).getPropertyValue('--fan-r')) || 780;
};

/* 翻页值用指数平滑逼近目标（0.16/帧 ≈ 150ms 落定）：滚轮/触控板的顿挫被抹平，
   卡组带着轻微滞后滑到位——只平滑卡组内部的翻页值，钉住位移 pinY 必须 1:1 跟随滚动。 */
let fanTarget = 0;
let fanCurrent = 0;
let fanRaf = 0;

const renderFan = (f) => {
  const stage = fanStage.value;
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
    const dim = Math.min(0.55, abs * 0.014);
    const active = abs < FAN_STEP_DEG / 2;
    /* 聚焦抬升用连续权重而非二值开关：阈值处 8px 硬跳正是「滚动抽动」的主因 */
    const focus = Math.max(0, 1 - abs / (FAN_STEP_DEG * 1.6));
    card.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${(lift - 8 * focus).toFixed(2)}px, 0) rotate(${deg.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
    card.style.opacity = String((1 - dim).toFixed(3));
    card.style.zIndex = String(100 - Math.round(abs * 2));
    card.classList.toggle('is-active', active);
  });
};

/* reduced-motion 已被 fanStatic 拦在 paintFan 之外，这里固定用平滑系数 */
const FAN_EASE = 0.16;
const settleFan = () => {
  const diff = fanTarget - fanCurrent;
  const ease = FAN_EASE;
  if (Math.abs(diff) < 0.001) {
    fanCurrent = fanTarget;
    renderFan(fanCurrent);
    fanRaf = 0;
    return;
  }
  fanCurrent += diff * ease;
  renderFan(fanCurrent);
  fanRaf = requestAnimationFrame(settleFan);
};

const paintFan = () => {
  const stage = fanStage.value;
  const pinEl = fanPin.value;
  if (!stage || !pinEl) return;
  if (fanStatic.value) {
    /* 切静态（缩到窄屏 / 开 reduced-motion）时必须清掉内联样式，
       否则残留的 translate 会把单列整体顶偏 */
    fanSticky.value?.style.removeProperty('transform');
    pinEl.style.removeProperty('height');
    fanSticky.value?.style.removeProperty('height');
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
    fanRadius = 0;
    fanHintShow.value = false;
    if (fanRaf) {
      cancelAnimationFrame(fanRaf);
      fanRaf = 0;
    }
    return;
  }
  /* ⚠️ 不能用 position: sticky —— 全局 style.css 给 body 设了 overflow-x: hidden，
     按规范另一轴 visible 会被算成 auto，body 成了不滚动的滚动容器，页内 sticky 全部失效
     （实测：滚动到翻页区画面全空，而探针读 DOM 全绿）。故钉住改由本函数写 transform。 */
  syncFanMetrics();
  const travel = fanTravel;
  const rect = pinEl.getBoundingClientRect();
  const pinY = Math.min(Math.max(0, -rect.top), travel);
  if (fanSticky.value) {
    fanSticky.value.style.transform = `translate3d(0, ${pinY.toFixed(2)}px, 0)`;
  }
  /* 轻提示：只在钉住刚开始（还没翻页）时出现 */
  fanHintShow.value = rect.top <= 0 && pinY < 12;
  const n = stage.querySelectorAll('.fan-card').length;
  if (!n) return;
  fanTarget = (travel > 0 ? Math.min(1, Math.max(0, -rect.top / travel)) : 0) * (n - 1);
  if (!fanRaf) settleFan();
};

const fanJumpTo = (i) => {
  const el = fanPin.value;
  if (!el) return;
  const n = fanPlans.value.length;
  syncFanMetrics(true);
  const span = el.offsetHeight - fanVh;
  const docTop = el.getBoundingClientRect().top + window.scrollY;
  const top = docTop + (span * Math.max(0, Math.min(i, n - 1))) / Math.max(1, n - 1);
  window.scrollTo({ top, behavior: fanStatic.value ? 'auto' : 'smooth' });
};

const onFanCardClick = (i) => {
  if (fanStatic.value || i === fanActive.value) return;
  fanJumpTo(i);
};

/* 订阅数据异步到位 / 状态刷新会重渲染卡片；重渲染后内联 transform 可能被清掉 ⇒ 落定即重画 */
watch(fanPlans, () => nextTick(paintFan));

onMounted(async () => {
  /* 首帧同步画一次：探针/首屏可能在下一个 rAF 之前就读几何 */
  resolveFanStatic();
  paintFan();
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
  };
  const els = document.querySelectorAll('.apple-pricing.v2 .reveal, .apple-pricing.v2 .fan-card');
  if (!('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-visible'));
  } else {
    revealObserver = new IntersectionObserver(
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
  }
  fanPlans.value.forEach((p) => {
    displayPrices[p.code] = calculatePrice(p);
  });
  resolveFanStatic();
  paintFan();
});
onUnmounted(() => {
  revealObserver?.disconnect();
  window.__subCleanup?.();
  // showIsland.custom 约定：宿主负责 close，否则离页后岛仍挂在导航栏
  toolbarAbsorbed.value = false;
  closeSubscriptionIsland();
  if (bumpTimer) clearTimeout(bumpTimer);
});
</script>

<style scoped>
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
  padding-top: 40px;
  position: relative;
  overflow: visible;
  -webkit-font-smoothing: antialiased;
}
.cards-wrap,
.faq {
  width: min(1160px, calc(100% - 48px));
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
.cards-wrap {
  padding-top: 56px;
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
.seg-thumb {
  position: absolute;
  top: 4px;
  bottom: 4px;
  border-radius: 980px;
  background: #fff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.14);
  transition: left 0.45s cubic-bezier(0.32, 0.72, 0, 1);
}
.seg-btn {
  position: relative;
  z-index: 1;
  border: 0;
  background: transparent;
  border-radius: 980px;
  min-height: 40px;
  padding: 0 20px;
  color: var(--muted);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.seg-btn.active {
  color: var(--ink);
}
.seg-btn em {
  font-style: normal;
  margin-left: 6px;
  font-size: 12px;
  color: var(--blue);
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
.sub-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 7px 14px 7px 8px;
  border-radius: 16px;
  background: rgba(0, 113, 227, 0.08);
  border: 1px solid rgba(0, 113, 227, 0.16);
}
.sub-pill.none {
  background: rgba(120, 120, 128, 0.1);
  border-color: rgba(120, 120, 128, 0.18);
}
.sub-icon {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--boh-accent), #42a5f5);
  color: #fff;
}
.sub-icon.dim {
  background: rgba(120, 120, 128, 0.2);
  color: var(--muted);
}
.sub-text {
  display: grid;
  gap: 1px;
  line-height: 1.25;
  min-width: 0;
}
.sub-text b {
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}
.sub-text small {
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
}
.sub-pill.trial .sub-icon {
  background: linear-gradient(135deg, #0f8a6a, #34d399);
}
.points-recharge {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 7px 14px 7px 8px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.65);
  cursor: pointer;
  color: var(--ink);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.7),
    0 6px 18px rgba(15, 23, 42, 0.07);
  transition:
    transform 0.2s cubic-bezier(0.16, 1, 0.3, 1),
    box-shadow 0.25s,
    border-color 0.25s;
}
.points-recharge:hover {
  transform: translateY(-1px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.8),
    0 10px 26px rgba(0, 113, 227, 0.14);
  border-color: rgba(0, 113, 227, 0.3);
}
.points-recharge:active {
  transform: scale(0.97);
}
.points-coin {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: rgba(0, 113, 227, 0.12);
  color: var(--blue);
}
.points-text {
  display: grid;
  gap: 1px;
  line-height: 1.2;
  text-align: left;
  white-space: nowrap;
}
.points-text small {
  font-size: 10.5px;
  color: var(--muted);
}
.points-num {
  font-size: 19px;
  font-weight: 750;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}
.recharge-sep {
  flex: none;
  width: 1px;
  align-self: stretch;
  margin: 4px 0;
  background: rgba(120, 120, 128, 0.25);
}
.recharge-go {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--blue);
  font-size: 13px;
  font-weight: 700;
}
.recharge-go b {
  font-weight: 700;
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
  padding: 30px 24px 24px !important;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}
.plan-card.featured {
  border: 1.5px solid var(--blue) !important;
  box-shadow:
    0 14px 40px rgba(0, 113, 227, 0.16),
    var(--liquid-shadow, 0 20px 60px rgba(15, 23, 42, 0.07)) !important;
}
/* ===== 扇形翻页舞台（2026-12-02）===== */
.fan-pin {
  position: relative;
  height: 320vh;
  overflow-anchor: none;
  margin-top: 26px;
}
/* 钉住由 paintFan 写 translate3d 实现（body 有 overflow-x:hidden，sticky 会失效） */
.fan-sticky {
  position: relative;
  top: 0;
  height: 100vh;
  overflow-anchor: none;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  will-change: transform;
}
.fan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  /* 128px = 全局导航收下计费条后的 bottom（实测 unified-nav 112px）+ 净空：
     钉住时 fan-head 会顶到视口顶部，不留这一截就和悬浮导航/收费条叠字
     （2026-12-02 竖屏截图实测）。 */
  padding: 128px 4px 0;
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
.fan-progress {
  display: flex;
  align-items: center;
  gap: 10px;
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
  --fan-r: 780px;
}
/* 双类选择器是为了压过 .plan-card 的 position: relative（同单类会按书写顺序胜出） */
.fan-stage .fan-card {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 300px;
  min-height: 470px;
  margin: 0;
  transform-origin: 50% 120%;
  background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08);
  will-change: transform, opacity;
  backface-visibility: hidden;
  cursor: pointer;
  transition:
    box-shadow 0.5s ease,
    border-color 0.5s ease;
}
.fan-card.is-active {
  box-shadow: 0 24px 50px rgba(0, 0, 0, 0.12);
  cursor: default;
}
.tier-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 10px;
  border-radius: 50%;
  background: var(--tier-hue, #9aa39d);
  vertical-align: 1px;
}
[data-theme='dark'] .fan-stage .fan-card {
  background: color-mix(in srgb, var(--ink) 8%, transparent);
  border-color: color-mix(in srgb, var(--ink) 14%, transparent);
}
/* 竖屏与横屏同一套扇形：只收小弧半径与左右留白，让两侧卡在窄视口里露出边缘 */
@media (max-width: 640px) {
  .fan-stage {
    --fan-r: 430px;
  }
  .fan-stage .fan-card {
    width: min(300px, 78vw);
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
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 13.5px;
}
.price {
  display: flex;
  align-items: baseline;
  gap: 3px;
  margin-top: 26px;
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
  min-height: 22px;
  margin: 8px 0 0;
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
  margin: 20px 0;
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
  padding: 18px 0 0;
  margin: auto 0 0;
  list-style: none;
  display: grid;
  gap: 12px;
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

.faq {
  margin-top: 80px;
  padding-bottom: 10px;
  max-width: 780px;
}
.faq-list {
  margin-top: 28px;
  border-top: 1px solid rgba(0, 0, 0, 0.09);
}
.faq-item {
  border-bottom: 1px solid rgba(0, 0, 0, 0.09);
}
.faq-item > button {
  width: 100%;
  min-height: 56px;
  border: 0;
  background: transparent;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 18px 0;
  color: var(--ink);
  font-size: 16.5px;
  font-weight: 650;
  text-align: left;
  cursor: pointer;
}
.faq-item > button svg {
  flex: none;
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  color: var(--subtle);
}
.faq-item.open > button svg {
  transform: rotate(180deg);
}
.faq-answer {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 0.38s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.3s;
}
.faq-item.open .faq-answer {
  grid-template-rows: 1fr;
  opacity: 1;
}
.faq-inner {
  overflow: hidden;
}
.faq-inner p {
  margin: 0 0 18px;
  padding-right: 32px;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.75;
}

/* 弹窗：overlay唯一blur，sheet强玻璃，内行实色 */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(248, 250, 252, 0.6);
  backdrop-filter: var(--liquid-filter);
  -webkit-backdrop-filter: var(--liquid-filter);
}
.payment-sheet {
  width: min(440px, 100%);
  position: relative;
  padding: 36px !important;
  box-sizing: border-box;
  border-radius: 28px !important;
  background: rgba(255, 255, 255, 0.86) !important;
  border: 1px solid rgba(255, 255, 255, 0.7) !important;
  backdrop-filter: var(--liquid-filter);
  -webkit-backdrop-filter: var(--liquid-filter);
  box-shadow:
    0 24px 64px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.9) !important;
}
.payment-sheet > .close-button {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.06);
  background: #fff;
  color: #5d6269;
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
  background: #f5f5f7;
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
[data-theme='dark'] .seg-thumb {
  background: #2c2c2e;
}
[data-theme='dark'] .seg-btn em {
  color: #6cb2ff;
}
[data-theme='dark'] .save-badge {
  background: rgba(108, 178, 255, 0.16);
  color: #6cb2ff;
}
[data-theme='dark'] .seg-btn.active {
  color: #fff;
}
[data-theme='dark'] .toolbar-divider {
  background: rgba(255, 255, 255, 0.14);
}
[data-theme='dark'] .sub-pill {
  background: rgba(0, 113, 227, 0.18);
  border-color: rgba(0, 113, 227, 0.4);
}
[data-theme='dark'] .sub-pill.none {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.14);
}
[data-theme='dark'] .sub-text small {
  color: #a1a1a6;
}
[data-theme='dark'] .recharge-sep {
  background: rgba(255, 255, 255, 0.16);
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
[data-theme='dark'] .faq-list,
[data-theme='dark'] .faq-item {
  border-color: rgba(255, 255, 255, 0.14);
}
[data-theme='dark'] .summary-row {
  background: #1c1c1e;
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
  .cards-wrap,
  .faq {
    width: min(100% - 40px, 720px);
  }
}
@media (max-width: 620px) {
  .apple-pricing.v2 {
    padding-top: 20px;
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
  .sub-pill,
  .points-recharge {
    justify-content: flex-start;
    min-width: 0;
  }
  .sub-pill .sub-text {
    overflow: hidden;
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
.seg-thumb {
  transition: left 0.5s cubic-bezier(0.34, 1.3, 0.64, 1);
}
.seg-btn {
  transition:
    color 0.25s,
    transform 0.15s;
}
.seg-btn:active {
  transform: scale(0.96);
}
.points-num {
  display: inline-block;
}
.points-num.bump {
  animation: pointsBump 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
}
@keyframes pointsBump {
  30% {
    transform: translateY(-4px) scale(1.12);
    color: var(--blue);
  }
  100% {
    transform: none;
  }
}
.points-recharge:active {
  transform: scale(0.97);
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
.plan-card.featured:hover {
  box-shadow:
    0 22px 60px rgba(0, 113, 227, 0.22),
    var(--liquid-shadow) !important;
}
.recommended {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.rec-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #4ade80;
  animation: recPulse 2s ease-in-out infinite;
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

/* FAQ 更细 */
.faq-item {
  border-radius: 14px;
  padding: 0 16px;
  margin: 0 -16px;
  transition: background 0.3s;
}
.faq-item:hover {
  background: rgba(120, 120, 128, 0.08);
}
.faq-item.open {
  background: rgba(255, 255, 255, 0.7);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
}
.faq-item > button svg {
  width: 30px;
  height: 30px;
  padding: 7px;
  border-radius: 50%;
  background: rgba(120, 120, 128, 0.12);
  transition:
    transform 0.4s cubic-bezier(0.34, 1.3, 0.64, 1),
    background 0.3s,
    color 0.3s;
}
.faq-item.open > button svg {
  background: var(--blue);
  color: #fff;
}
.faq-answer {
  transition:
    grid-template-rows 0.45s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.35s;
}

.modal-enter-active .payment-sheet {
  transition:
    transform 0.5s cubic-bezier(0.34, 1.3, 0.64, 1),
    opacity 0.3s !important;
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
  background: #fff;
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

[data-theme='dark'] .faq-item.open {
  background: rgba(255, 255, 255, 0.07);
}
[data-theme='dark'] .faq-item:hover {
  background: rgba(255, 255, 255, 0.05);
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
  .seg-thumb {
    transition: none;
  }
  .num-next-enter-active,
  .num-prev-enter-active,
  .num-next-leave-active,
  .num-prev-leave-active,
  .faq-answer {
    transition: none !important;
  }
}
</style>
