/**
 * 积分账本的 reason 归一（2026-12-10 从 AssetsHubPanel 抽出）。
 *
 * 修复的病灶：旧实现用白名单 `['admin_grant','points_card_cats','ai_usage']` 过滤，
 * 其余流水**静默丢弃** —— 用户看到「明细对不上余额」却没有任何提示。
 *
 * 两类必须继续排除，因为账本已有专用数据源（否则会双记）：
 *   · weekly_checkin —— 来自 forum_weekly_checkins；
 *   · shop_order     —— 来自 shop_points_orders（下单扣分）。
 * 其余 reason（含未知值）一律进入账本；未知值归「积分变动 / 其他变动」，不再吞掉。
 */
export const LEDGER_DUPLICATE_REASONS = new Set(['weekly_checkin', 'shop_order']);

const REASON_META = {
  admin_grant: { icon: 'send', tone: 'blue', title: '管理员发放', remark: '积分发放' },
  admin_revoke: { icon: 'send', tone: 'gray', title: '管理员扣减', remark: '积分调整' },
  points_card_cats: {
    icon: 'coins',
    tone: 'orange',
    title: '兑换全员小猫卡面',
    remark: '小猫卡面',
  },
  ai_usage: { icon: 'sparkles', tone: 'gray', title: '博莱克服务计费', remark: 'AI 对话消耗' },
  post: { icon: 'send', tone: 'green', title: '发帖奖励', remark: '发帖奖励' },
  forum_post: { icon: 'send', tone: 'green', title: '发帖奖励', remark: '发帖奖励' },
  reply: { icon: 'send', tone: 'green', title: '回复奖励', remark: '回复奖励' },
  like: { icon: 'send', tone: 'green', title: '点赞奖励', remark: '点赞奖励' },
  be_liked: { icon: 'send', tone: 'green', title: '被点赞奖励', remark: '被点赞奖励' },
  signup_bonus: { icon: 'coins', tone: 'green', title: '注册奖励', remark: '新人积分' },
  shop_refund: { icon: 'shopping-bag', tone: 'green', title: '商城退款', remark: '订单退款' },
  pity_win: { icon: 'coins', tone: 'green', title: '抽奖奖励', remark: '抽奖所得' },
  subscription: { icon: 'coins', tone: 'blue', title: '订阅赠送', remark: '会员赠送积分' },
  other: { icon: 'coins', tone: 'gray', title: '积分变动', remark: '其他变动' },
};

export function isDuplicateLedgerReason(reason) {
  return LEDGER_DUPLICATE_REASONS.has(String(reason || '').trim());
}

/** 一条 points_transactions 流水 → 账本行（不含 key 的时间戳部分，由调用方拼 id）。 */
export function normalizePointsTransactionRow(row = {}) {
  const reason = String(row.reason || '').trim();
  const amount = Number(row.amount) || 0;
  const meta = REASON_META[reason] || {
    icon: 'coins',
    tone: amount >= 0 ? 'green' : 'orange',
    title: '积分变动',
    remark: '其他变动',
  };
  const remark = String(row.remark || '').trim() || meta.remark;
  return {
    iconKey: meta.icon,
    tone: meta.tone,
    title: meta.title,
    remark,
    amount,
    keyPrefix: reason || 'tx',
  };
}
