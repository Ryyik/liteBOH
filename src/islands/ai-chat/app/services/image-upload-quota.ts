/**
 * image-upload-quota.ts — 对话里上传图片的每日限额（客户端口径）。
 *
 * 口径（2026-12-19 用户决定）：
 *   · Standard（tier = free）：每天 4 张
 *   · Pro：30 张 · Max：100 张 · Ultra：不限量
 *   · guest：0 张（未登录不能用多模态模式）
 * 计数按北京时间自然日落在 localStorage（`boh-ai-chat:image-upload-quota`），
 * 只在图片成功加入草稿（=开始上传）时 +1；超出时由输入区往对话流插一张限额卡片。
 */
import { getAiQuotaStatus } from '@/utils/api/api-key-runtime-api.js';
import {
  PLAN_DISPLAY_NAMES,
  TIER_DISPLAY_LABELS,
  normalizeSubscriptionPlanCode,
} from '@/utils/subscription-benefits.js';
import { translate } from '../i18n/index.js';

export const DAILY_IMAGE_UPLOAD_LIMITS = {
  guest: 0,
  free: 4,
  pro: 30,
  max: 100,
  ultra: null,
} as const;

const STORAGE_KEY = 'boh-ai-chat:image-upload-quota';
const TIER_TTL_MS = 60_000;

export type ImageUploadPlan = {
  allowed: number;
  blocked: number;
  /** null = 不限量 */
  limit: number | null;
  used: number;
  tier: string;
};

export type UploadLimitCardPayload = {
  title: string;
  message: string;
  limit: number;
  used: number;
  tierLabel: string;
  action?: 'login';
};

const normalizeTier = (tier: string): string => {
  const code = normalizeSubscriptionPlanCode(String(tier || 'free')) || 'free';
  return Object.prototype.hasOwnProperty.call(DAILY_IMAGE_UPLOAD_LIMITS, code) ? code : 'free';
};

export const getImageUploadLimit = (tier: string): number | null => {
  const code = normalizeTier(tier);
  return DAILY_IMAGE_UPLOAD_LIMITS[code as keyof typeof DAILY_IMAGE_UPLOAD_LIMITS];
};

export const getTierDisplayName = (tier: string): string => {
  const code = normalizeTier(tier);
  return (
    PLAN_DISPLAY_NAMES[code as keyof typeof PLAN_DISPLAY_NAMES] ||
    TIER_DISPLAY_LABELS[code as keyof typeof TIER_DISPLAY_LABELS] ||
    'Standard'
  );
};

/** 北京时间自然日 key（`YYYY-MM-DD`；与额度 0:00 重置口径一致）。 */
export const beijingDateKey = (now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
};

export const readTodayImageUploadCount = (now: Date = new Date()): number => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || raw.date !== beijingDateKey(now)) return 0;
    return Math.max(0, Math.trunc(Number(raw.count) || 0));
  } catch {
    return 0;
  }
};

export const addTodayImageUploadCount = (delta: number, now: Date = new Date()): void => {
  if (!(delta > 0)) return;
  try {
    const date = beijingDateKey(now);
    const current = readTodayImageUploadCount(now);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ date, count: current + delta }));
  } catch {
    /* 存储不可用时只影响计数持久化，不阻塞上传 */
  }
};

export const planImageUpload = ({
  requested,
  tier,
  used,
}: {
  requested: number;
  tier: string;
  used: number;
}): ImageUploadPlan => {
  const count = Math.max(0, Math.trunc(Number(requested) || 0));
  const usedCount = Math.max(0, Math.trunc(Number(used) || 0));
  const limit = getImageUploadLimit(tier);
  if (limit === null) {
    return { allowed: count, blocked: 0, limit: null, used: usedCount, tier };
  }
  const remaining = Math.max(0, limit - usedCount);
  const allowed = Math.min(count, remaining);
  return { allowed, blocked: count - allowed, limit, used: usedCount, tier };
};

export const buildImageUploadLimitCard = (
  plan: ImageUploadPlan,
  usedAfter = plan.used,
): UploadLimitCardPayload => {
  const limit = plan.limit ?? 0;
  const tierLabel = getTierDisplayName(plan.tier);
  const used = Math.max(0, Math.trunc(Number(usedAfter) || 0));
  if (plan.tier === 'guest' || limit === 0) {
    return {
      title: translate('uploadLimitGuestTitle'),
      message: translate('uploadLimitGuestMessage'),
      limit: 0,
      used,
      tierLabel: TIER_DISPLAY_LABELS.guest || '未登录用户',
      action: 'login',
    };
  }
  const clampedUsed = Math.min(used, limit);
  return {
    title: translate('uploadLimitReachedTitle'),
    message: translate('uploadLimitReachedMessage', {
      tier: tierLabel,
      limit,
      used: clampedUsed,
      pro: DAILY_IMAGE_UPLOAD_LIMITS.pro,
      max: DAILY_IMAGE_UPLOAD_LIMITS.max,
    }),
    limit,
    used: clampedUsed,
    tierLabel,
  };
};

let tierPromise: Promise<string> | null = null;
let tierFetchedAt = 0;

/** 当前登录用户的订阅档位（quota-status；失败 / 未登录回落 free / guest）。 */
export const resolveImageUploadTier = async (): Promise<string> => {
  if (tierPromise && Date.now() - tierFetchedAt < TIER_TTL_MS) return tierPromise;
  tierFetchedAt = Date.now();
  tierPromise = Promise.resolve()
    .then(() => getAiQuotaStatus({ timeoutMs: 6000 }))
    .then((result: any) => normalizeTier(result?.ok ? String(result?.data?.tier || 'free') : 'free'))
    .catch(() => 'free');
  return tierPromise;
};

export const resetImageUploadTierCache = (): void => {
  tierPromise = null;
  tierFetchedAt = 0;
};

export const planImageUploadForCurrentTier = async (
  requested: number,
  now: Date = new Date(),
): Promise<ImageUploadPlan> => {
  const tier = await resolveImageUploadTier();
  return planImageUpload({ requested, tier, used: readTodayImageUploadCount(now) });
};
