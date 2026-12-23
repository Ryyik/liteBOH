/**
 * 订阅档位升级礼（全站唯一入口）：
 * · 年度特刊抽中 Max、订阅计划页新开通 / 升级 / 同档续费 / 试用转正共用同一状态与同一弹窗；
 * · 模块级 reactive 单例 + App.vue 懒加载宿主（createPanelAsync + silent: true），任何位置调 celebrateTierUpgrade 即可触发；
 * · 弹窗打开期间在 <html data-tier-upgrade-open="true"> 上打标，供 React 岛等外部动画避让（不叠整页扫波）。
 */
import { reactive } from 'vue';
import {
  normalizeSubscriptionPlanCode,
  PLAN_DISPLAY_NAMES,
  tierRank,
} from '@/utils/subscription-benefits.js';

export const TIER_WATERMARK_TEXT = Object.freeze({
  pro: 'PRO',
  max: 'MAX',
  ultra: 'ULTRA',
});

/* RPC subscribe_with_points 成功返回 action = new / upgrade / convert / renew；
   若 RPC 未回 action 则回退 plan.status（purchasable / upgradable）。 */
export const CELEBRATION_ACTIONS = Object.freeze([
  'new',
  'subscribe',
  'upgrade',
  'renew',
  'convert',
  'upgradable',
  'purchasable',
]);

const PAID_MIN_RANK = tierRank('pro');

function paidTierCode(value) {
  const code = normalizeSubscriptionPlanCode(value || '');
  return tierRank(code) >= PAID_MIN_RANK ? code : '';
}

export function tierWatermarkText(tierCode) {
  const code = normalizeSubscriptionPlanCode(tierCode || '');
  return TIER_WATERMARK_TEXT[code] || '';
}

export function shouldCelebrateSubscriptionAction(action, tierCode) {
  const normalized = String(action || '').trim();
  return CELEBRATION_ACTIONS.includes(normalized) && tierRank(tierCode) >= PAID_MIN_RANK;
}

export function shouldCelebrateLotteryPrize(prizeCode, { justDrawnNow = false } = {}) {
  return Boolean(justDrawnNow) && prizeCode === 'max_subscription';
}

export function formatCelebrationExpiry(value) {
  const ms = Date.parse(String(value || ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 8 * 60 * 60 * 1000);
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function describeTierCelebration({ tier, source = '', expiresAt = '' } = {}) {
  const code = paidTierCode(tier) || normalizeSubscriptionPlanCode(tier || '');
  const name = PLAN_DISPLAY_NAMES[code] || code || '会员';
  let title = `已开通 ${name}`;
  let subtitle = `${name} 权益即刻生效`;

  if (source === 'lottery') {
    title = `${name} 已到账`;
    subtitle = `新年礼物已自动到账，${name} 权益即刻生效`;
  } else if (source === 'renew') {
    title = `${name} 续费成功`;
    subtitle = '已为你顺延有效期，感谢继续同行';
  } else if (source === 'upgrade' || source === 'upgradable') {
    title = `已升级至 ${name}`;
    subtitle = '更高档位权益即刻生效';
  } else if (source === 'convert') {
    title = `已开通 ${name}`;
    subtitle = '试用已转为正式会员，权益即刻生效';
  }

  const dateText = formatCelebrationExpiry(expiresAt);
  return {
    tier: code,
    badgeText: name,
    displayName: name,
    watermarkText: tierWatermarkText(code),
    title,
    subtitle,
    buttonText: '收下',
    expiryText: dateText ? `有效期至 ${dateText}` : '',
  };
}

export function buildUpgradeCardModel(
  userInfo = {},
  { tier = '', profile = null, nicknameClass = '' } = {},
) {
  const code = paidTierCode(tier) || 'pro';
  const hasDb = Boolean(profile && typeof profile === 'object');
  // 快照到位后以服务端真值为准（空串=用户没填/没设背景，不回退旧缓存）；未到位才用 userInfo 预填
  const bioSource = hasDb ? profile.bio : userInfo?.bio;
  const username =
    String((hasDb ? profile.username : userInfo?.username) || '').trim() || '方块居民';
  return {
    username,
    initial: Array.from(username)[0] || '方',
    avatarUrl: String((hasDb ? profile.avatarUrl : userInfo?.avatarUrl) || '').trim(),
    coverUrl: String(
      (hasDb ? profile.profileBackgroundUrl : userInfo?.profileBackgroundUrl) || '',
    ).trim(),
    bio: String(bioSource || '').trim() || '这个人很认真地搭着自己的方块。',
    tier: code,
    displayName: PLAN_DISPLAY_NAMES[code] || code,
    watermarkText: tierWatermarkText(code),
    nicknameClass: String(nicknameClass || ''),
    stats:
      profile && typeof profile === 'object' && profile.followers !== undefined
        ? {
            followers: Number(profile.followers) || 0,
            following: Number(profile.following) || 0,
            posts: Number(profile.posts) || 0,
          }
        : null,
  };
}

const state = reactive({
  open: false,
  tier: '',
  source: '',
  expiresAt: '',
  previousTier: '',
  animationKey: 0,
});

let afterClose = null;

function setRootFlag(open) {
  if (typeof document === 'undefined' || !document.documentElement?.dataset) return;
  if (open) document.documentElement.dataset.tierUpgradeOpen = 'true';
  else delete document.documentElement.dataset.tierUpgradeOpen;
}

export function isTierUpgradeCelebrationOpen() {
  return state.open;
}

export function celebrateTierUpgrade({
  tier,
  source = 'subscribe',
  expiresAt = '',
  previousTier = '',
  onAfterClose,
} = {}) {
  const code = paidTierCode(tier);
  if (!code || state.open) return false;
  state.tier = code;
  state.source = String(source || 'subscribe');
  state.expiresAt = String(expiresAt || '');
  state.previousTier = String(previousTier || '');
  state.animationKey += 1;
  afterClose = typeof onAfterClose === 'function' ? onAfterClose : null;
  state.open = true;
  setRootFlag(true);
  return true;
}

export function closeTierUpgradeCelebration() {
  if (!state.open) return;
  state.open = false;
  setRootFlag(false);
  const cb = afterClose;
  afterClose = null;
  if (cb) {
    try {
      cb();
    } catch {
      /* 回调异常不影响弹窗关闭状态 */
    }
  }
}

export function useTierUpgradeCelebration() {
  return {
    state,
    celebrate: celebrateTierUpgrade,
    close: closeTierUpgradeCelebration,
  };
}
