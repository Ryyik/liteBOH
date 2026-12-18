/**
 * AI 额度的**百分比口径单一真源**（2026-12-18 用户口径 · 第三版：每档与自己比）。
 *
 * 用户口径：
 *   「每档与自己比：满额都是 100%（Pro 1,000,000 / Max 3,000,000 / Ultra 6,000,000 /
 *     free 50,000 各自 100%），最多两位小数。」
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 每个档位一把「自己的尺子」：基础额度 = 100%
 *   · 满额（一分没用）⇒ 剩余 100% / 已用 0%；
 *   · 附加包在同一把尺子上相加（bonus / base × 100）⇒ 总额可超过 100%；
 *   · 主指标是**剩余**：剩余 = 总额 − 已用，下限 0（超额不显示负数）。
 * ══════════════════════════════════════════════════════════════════════════
 *
 * ⚠️ 历史（为什么不再是 Pro = 100% 的跨档尺子）：
 *   · 第一版是「以自己档位基础额度 = 100%」；2026-11-24（plans/046）被改成
 *     Pro = 100% ⇒ Max 250% / Ultra 500%（跨档尺子，见 `resolveTierQuotaPercent`）；
 *   · 2026-12-18（plans/053）用户拍板改回「每档与自己比、满额都是 100%」：
 *     跨档尺子会让 Max 用户看到「剩余 300%」这种三位数，且 300% 不能直接当进度条宽度。
 *     本文件**不再引用** `resolveTierQuotaPercent` / `PLAN_AI_TOKEN_PERCENTS` ——
 *     那条尺子留在 `subscription-benefits.js` 供订阅页使用，与本文件无关。
 *
 * 规则：
 *   1. `base = baseTokenLimit > 0 ? baseTokenLimit : totalTokenLimit`（老 EF 不返回
 *      baseTokenLimit 时降级：总量当分母，并置 `degraded: true`）。
 *   2. `totalPercent = (base + bonus) / base × 100`；`usedPercent = used / base × 100`。
 *   3. `remainingPercent = max(0, totalPercent − usedPercent)`。
 *   4. 文案 `formatQuotaPercent`：最多两位小数、去尾零（不用分档取整）；剩余 > 0 但
 *      四舍五入到 100 时显示 99.99%（否则看起来像一分没用）。
 *   5. 进度条宽度 `meterPercent` = 已用 ÷ 总额，clamp 到 [0, 100]。它是**消耗量**，
 *      越满越危险，颜色阈值（80% 琥珀 / 95% 红）沿用旧语义。
 *   6. 不限量（`tokenLimit === -1`）⇒ 显示 ∞，不参与百分比运算。
 *   7. `tierPercent` 恒为 `null`（返回字段名保持兼容，不再有跨档百分比）。
 */

const toFiniteNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** 百分比文案：最多两位小数、去尾零（100 → '100'，99.5 → '99.5'，33.333 → '33.33'） */
export function formatQuotaPercent(value) {
  const n = toFiniteNumber(value);
  if (n <= 0) return '0';
  return String(Math.round(n * 100) / 100);
}

/** 剩余百分比文案：还有剩余却四舍五入成 100 时显示 99.99，避免看起来像没消耗过 */
const formatRemainingPercent = (value) => {
  const n = toFiniteNumber(value);
  const rounded = Math.round(n * 100) / 100;
  if (n > 0 && n < 100 && rounded >= 100) return '99.99';
  return formatQuotaPercent(rounded);
};

/** 不限量档的返回值（避免下面两个 return 各写一遍而漏字段） */
const unlimitedDisplay = () => ({
  isUnlimited: true,
  degraded: false,
  hasPack: false,
  tierPercent: null,
  usedTokens: 0,
  baseTokenLimit: -1,
  totalTokenLimit: -1,
  bonusTokens: 0,
  usedPercent: 0,
  // 不限量时「已用百分比」没有分母 ⇒ 用 — 而不是 ∞（「已用 ∞」会被读成「用了无穷多」）
  usedLabel: '—',
  totalPercent: 0,
  totalLabel: '不限量',
  packPercent: 0,
  packLabel: '',
  remainingPercent: 0,
  // 主指标：∞。**由口径函数定，不留调用方各自三元判断** —— 之前设置页写 ∞、
  // 侧栏浮层写「不限量」，同一次改动里同一个状态在三个界面出现两种说法。
  remainingLabel: '∞',
  meterPercent: 0,
  meterText: '100%',
  detailLabel: '当前订阅不限用量',
  titleLabel: '当前订阅不限用量',
});

/**
 * 把 `quota-status` 的原始字段折算成界面直接用的一组百分比。
 *
 * @param {object} input
 * @param {string} [input.tier]           订阅档位（只读入参保留兼容；新口径不再按档位缩放）
 * @param {number} input.used             已用（或 `usedTokens`）；口径 = 额度拦截用的计费量
 * @param {number} input.limit            总可用（含附加包；或 `tokenLimit`）；-1 = 不限量
 * @param {number} [input.baseTokenLimit] 档位基础额度（不含包）；缺省则降级
 * @param {number} [input.bonusTokens]    附加包加成 token；缺省按 0
 */
export function resolveAiQuotaDisplay(input = {}) {
  const totalTokenLimit = toFiniteNumber(input.tokenLimit ?? input.limit);
  const usedTokens = Math.max(0, toFiniteNumber(input.usedTokens ?? input.used));

  if (totalTokenLimit === -1) return unlimitedDisplay();

  let baseTokenLimit = toFiniteNumber(input.baseTokenLimit);
  let bonusTokens = Math.max(0, toFiniteNumber(input.bonusTokens));
  // 降级：老 EF 不返回 baseTokenLimit（字段缺失），或基础额度合法为 0 且买了包
  // （包就是它的全部额度）⇒ 用总量当分母、包归零，量程回到 100%（否则总量已含包，
  // 再把包加一遍会变成 200%）。
  let degraded = !(baseTokenLimit > 0);
  if (degraded) {
    baseTokenLimit = totalTokenLimit > 0 ? totalTokenLimit : 0;
    bonusTokens = 0;
  }

  // 每档与自己比：自己的基础额度就是 100%
  const totalPercent =
    baseTokenLimit > 0 ? ((baseTokenLimit + bonusTokens) / baseTokenLimit) * 100 : 100;
  const usedPercent = baseTokenLimit > 0 ? (usedTokens / baseTokenLimit) * 100 : 0;
  const packPercent = baseTokenLimit > 0 ? (bonusTokens / baseTokenLimit) * 100 : 0;
  const remainingPercent = Math.max(0, totalPercent - usedPercent);
  const meterPercent =
    totalPercent > 0 ? Math.max(0, Math.min(100, (usedPercent / totalPercent) * 100)) : 0;

  const usedLabel = `${formatQuotaPercent(usedPercent)}%`;
  const totalLabel = `${formatQuotaPercent(totalPercent)}%`;
  const remainingLabel = `${formatRemainingPercent(remainingPercent)}%`;
  const hasPack = bonusTokens > 0;
  // ⚠️ 包自己的百分比**只进 tooltip**，不进可见文案：订阅页把包按 5% 取整展示
  //    （'额度 +65%'，marketing 口径），AI 页这里是精确值。同一个包在同一屏
  //    出现两个数字会被当成 bug，所以可见处只说「含附加包」，总额里已经含了它。
  const packLabel = packPercent > 0 ? `+${formatQuotaPercent(packPercent)}%` : '';

  return {
    isUnlimited: false,
    degraded,
    hasPack,
    tierPercent: null,
    usedTokens,
    baseTokenLimit,
    totalTokenLimit,
    bonusTokens,
    usedPercent,
    usedLabel,
    totalPercent,
    totalLabel,
    packPercent,
    packLabel,
    remainingPercent,
    remainingLabel,
    meterPercent,
    meterText: `${formatQuotaPercent(meterPercent)}%`,
    detailLabel: hasPack
      ? `已用 ${usedLabel} · 含附加包 · 每日 0:00 重置`
      : `已用 ${usedLabel} · 每日 0:00 重置`,
    titleLabel: hasPack
      ? `今日剩余 ${remainingLabel}（总额 ${totalLabel}，含附加包 ${packLabel}）· 已用 ${usedLabel} · 北京时间 0:00 重置`
      : `今日剩余 ${remainingLabel} · 已用 ${usedLabel} · 北京时间 0:00 重置`,
  };
}
