import { getLocalDayKey } from '@/utils/local-day-key.js';
import { BIRTHDAY_CAMPAIGN, resolveBirthdayPromoWindow } from '@/config/birthday-campaign.js';

export const FORUM_PROMO_DISMISS_PREFIX = 'boh-forum-promo-dismissed';
export const FORUM_CHECKIN_DISMISS_KEY = 'boh-forum-checkin-card-dismissed-week';

const BUILTIN_PROMO_COPY = {
  'new-year-2026': {
    eyebrow: '年度特刊',
    title: '2026 年度特刊',
    subtitle: '把方块之家的这一年，装订成一册。',
    ctaText: '翻开年度特刊',
    to: '/new-year',
    icon: 'book',
  },
  // 圣诞英雄区仍保留在首页；某套环境的 forum_card_items 若仍指向它，卡面不能是空 CTA
  'christmas-xmas': {
    eyebrow: '圣诞活动',
    title: '圣诞交换礼物',
    subtitle: '挂上头像，随机配对。',
    ctaText: '立即参与',
    to: '/xmas',
    icon: 'sparkles',
  },
};

export const getLocalWeekStartKey = (date = new Date()) => {
  const source = date instanceof Date ? date : new Date(date);
  if (!(source instanceof Date) || Number.isNaN(source.getTime())) return '';
  const copy = new Date(source.getFullYear(), source.getMonth(), source.getDate());
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
  return getLocalDayKey(copy);
};

export const getForumPromoDismissKey = (card) =>
  `${String(card?.id || '')}:${Math.max(1, Number(card?.version) || 1)}`;

export function buildForumPromoCard(item, heroes = []) {
  if (!item || item.kind !== 'hero' || !item.hero_id) return null;
  const hero = heroes.find((candidate) => candidate.id === item.hero_id);
  if (!hero) return null;

  const builtinCopy = hero.builtin_key ? BUILTIN_PROMO_COPY[hero.builtin_key] : null;
  const link = Array.isArray(hero.links) ? hero.links[0] : null;
  const ctaText = builtinCopy?.ctaText || link?.text || '';
  const to = builtinCopy?.to || link?.to || '';
  const href = builtinCopy?.href || link?.href || '';
  // 无 CTA 的宣传卡只剩空壳，还会挡住后面的 item —— 不渲染
  if (!ctaText || (!to && !href)) return null;
  return {
    key: `promo:${item.id}`,
    id: item.id,
    type: 'promo',
    version: item.version,
    eyebrow: builtinCopy?.eyebrow || hero.eyebrow || item.label || '方块活动',
    title: builtinCopy?.title || hero.title || item.label || '方块活动',
    subtitle: builtinCopy?.subtitle || hero.subtitle || '',
    ctaText,
    to,
    href,
    icon: builtinCopy?.icon || 'sparkles',
    dismissible: true,
  };
}

/**
 * 「近期生日会」宣传卡（论坛顶部独立席位）
 *
 * 与运营卡（hero 宣传卡）的区别：**不依赖 `forum_card_items` / hero 配置**，只靠
 * `config/birthday-campaign.js` 的日期窗口。活动期一过自己就不出现了，
 * 不用再去后台删一行数据；文案改了把 `promoVersion` +1 即可重新露出。
 *
 * @param {Date} [now]
 * @returns {object|null}
 */
export function buildForumBirthdayCard(now = new Date()) {
  const window = resolveBirthdayPromoWindow(now);
  if (!window) return null;
  const { honoree, celebrationDate, roomPath, promoVersion } = BIRTHDAY_CAMPAIGN;
  const monthDay = `${Number(celebrationDate.slice(5, 7))}.${Number(celebrationDate.slice(8, 10))}`;
  /* ⚠️ 不要写「就是今天」：卡片会被缓存 / 活动当天之后还有人翻到，
     一律用不依赖「此刻」的说法。 */
  const subtitle =
    window.daysUntil > 0
      ? `${monthDay} 生日会 · 还有 ${window.daysUntil} 天，先去小房间留句话。`
      : `${monthDay} 生日会 · 小房间里点着蜡烛，去留句话吧。`;
  return {
    key: `birthday:${celebrationDate}`,
    id: 'birthday-room',
    type: 'promo',
    version: promoVersion,
    eyebrow: '近期生日会',
    title: `${honoree} 生日会`,
    subtitle,
    ctaText: '进入生日小房间',
    to: roomPath,
    href: '',
    icon: 'cake',
    dismissible: true,
  };
}

export function buildForumCheckinCard({ weekStart } = {}) {
  const weekKey = String(weekStart || '').trim();
  if (!weekKey) return null;
  return {
    key: `checkin:${weekKey}`,
    type: 'checkin',
    eyebrow: '方块积分',
    title: '每周签到',
    subtitle: '本周还没签到，签到可得积分。',
    ctaText: '签到',
    icon: 'calendar',
    dismissible: true,
    weekKey,
  };
}
