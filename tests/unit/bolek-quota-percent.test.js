import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAiQuotaDisplay } from '../../src/utils/ai-quota-display.js';
import { resolveTierQuotaPercent } from '../../src/utils/subscription-benefits.js';
import { squeezeSource } from '../helpers/source.js';

// ─────────────────────────────────────────────────────────────────────────────
// AI 额度**只显示百分比 + 主指标是剩余**（2026-10-08 用户口径 · 第二版）
//
//   「订阅页面、AI 页面统一不再展示额度，只用百分比显示，不再展示你还有多少 token；
//     若有附加包，则可以显示 150%，以此类推。」
//   →「还是显示用户当日剩余百分比额度比较好，Max 就显示剩余 625%。」
//
// **只有一把尺子**：最低付费档 Pro = 100% ⇒ Max 250% / Ultra 500%，
// 附加包在同一把尺子上相加。所以 Max 刚过 0 点、没消耗必然是「剩余 300%」。
//
// ⚠️ 2026-11-24（plans/046）：基准档从 `plus` 换成 `pro`（Plus 并入 Pro）⇒
//    所有百分比缩到原来的 40%（625→250、1250→500、13→5）。绝对 token 数一个没动。
//    本文件的数字全部按新尺子重算 —— 这不是"放宽断言"，是分母真的换了。
//
// ⚠️ 第一版把分母设成「自己档位的基础额度」（恒 100%），Max 用户看到「剩余 100%」、
//    连问两次「我是 Max，为什么显示 100%」⇒ 本文件的核心就是锁住「不许再有第二把尺子」。
//
// 这条口径有三个极易写错、且**看截图看不出来**的点，本文件逐个锁：
//   ① 尺子选错看不出来：同一个 Max 账号，「以自己额度为 100%」得 100%、
//      「Pro = 100%」得 250% —— 两个都是「合理的百分比」，只有断言能分辨。
//   ② 分母错了看不出来：已用百分比必须相对**档位基础额度**（250 × 55/250 万 = 55%），
//      相对「基础 + 包」算会得到另一个同样合理的 50%。
//   ③ 剩余是 250% 这种三位数，直接当进度条 width 会让条长到容器外 2.5 倍 ⇒
//      必须走归一后的 meterPercent（已用 ÷ 总额）。
// ─────────────────────────────────────────────────────────────────────────────

const read = (rel) => readFileSync(resolve(import.meta.dirname, '../..', rel), 'utf8');

const MAX_BASE = 3000000; // Max 档日额度（= Pro 的 300%）
const PACK_LITE = 250000; // Coding Lite 加成（= Pro 的 25%）

describe('resolveTierQuotaPercent：Pro = 100% 这把尺子的数值真源', () => {
  it('四档的百分比与订阅页对比表同一份（5/100/300/600）', () => {
    // 2026-11-24（plans/046）：分母从 plus(400000) 换成 pro(1000000)
    expect(resolveTierQuotaPercent('pro')).toBe(100);
    expect(resolveTierQuotaPercent('max')).toBe(300);
    expect(resolveTierQuotaPercent('ultra')).toBe(600);
    // 历史 plus 折到 pro ⇒ 拿到 100%（不是已下架的 100% 旧值 —— 它就是 pro 的值）
    expect(resolveTierQuotaPercent('plus')).toBe(100);
  });

  it('guest / 空值 / 未知档 ⇒ null（没有 token 额度或没有订阅，不许硬套一把尺子）', () => {
    // 2026-10-20（plans/030 §3.3）：free 额度 0 → 50000，它**不再是 null** ——
    // 注册用户现在真有每日额度。2026-11-24 分母换成 Pro 的 1000000 ⇒ 50000/1000000 = 5%。
    // guest 仍然 null：游客没有额度行以外的任何东西（且只走 0.0x 的 GLM4）。
    expect(resolveTierQuotaPercent('free')).toBe(5);
    expect(resolveTierQuotaPercent('guest')).toBeNull();
    expect(resolveTierQuotaPercent('')).toBeNull();
    expect(resolveTierQuotaPercent(undefined)).toBeNull();
    expect(resolveTierQuotaPercent('enterprise-unknown')).toBeNull();
  });

  it('别名与大小写走同一个归一（MAX / Max 都是 300）', () => {
    expect(resolveTierQuotaPercent('MAX')).toBe(300);
    expect(resolveTierQuotaPercent(' Max ')).toBe(300);
  });
});

describe('resolveAiQuotaDisplay：档位百分比 × 用量占比，主指标是剩余', () => {
  it('Max 无消耗 ⇒ 剩余 300%（Pro = 100% 尺子上的 Max 值）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 0,
      baseTokenLimit: MAX_BASE,
      tokenLimit: MAX_BASE,
    });
    expect(d.tierPercent).toBe(300);
    expect(d.remainingLabel).toBe('300%');
    expect(d.usedLabel).toBe('0%');
    expect(d.totalLabel).toBe('300%');
    expect(d.meterText).toBe('0%');
    expect(d.hasPack).toBe(false);
    expect(d.degraded).toBe(false);
  });

  it('Max 带附加包且已用 55 万：已用 55% / 总额 325% / 剩余 270% / 条宽 17%', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 550000,
      baseTokenLimit: MAX_BASE,
      bonusTokens: PACK_LITE,
      tokenLimit: MAX_BASE + PACK_LITE,
    });
    // 已用相对**基础额度**：300 × (55/300) = 55%（相对总量算会偏小）
    expect(d.usedLabel).toBe('55%');
    // 总额在同尺相加：300 + 25 = 325%
    expect(d.totalLabel).toBe('325%');
    expect(d.remainingLabel).toBe('270%');
    expect(d.packPercent).toBeCloseTo(25, 5);
    // 剩余 270% 若被当成 width 会撑破容器 ⇒ 条宽必须是 55/325 ≈ 17%
    expect(d.meterText).toBe('17%');
    expect(d.meterPercent).toBeCloseTo(16.923, 2);
    expect(d.hasPack).toBe(true);
  });

  it('吃进附加包 / 超额：已用百分比不封顶，条宽仍被归一', () => {
    const over = resolveAiQuotaDisplay({
      tier: 'pro',
      usedTokens: 1500000,
      baseTokenLimit: 1000000,
      tokenLimit: 1000000,
    });
    // 100 × 1.5 = 150% > 总额 100% —— 不许被 Math.min(100) 压平
    expect(over.usedLabel).toBe('150%');
    expect(over.totalLabel).toBe('100%');
    expect(over.remainingPercent).toBe(0);
    expect(over.remainingLabel).toBe('0%');
    expect(over.meterPercent).toBe(100);
  });

  it('老 EF 不返回基础额度 ⇒ 降级：总量当分母、包归零、尺子退回 100%', () => {
    const d = resolveAiQuotaDisplay({ tier: 'pro', usedTokens: 88000, tokenLimit: 100000 });
    expect(d.degraded).toBe(true);
    expect(d.hasPack).toBe(false);
    expect(d.usedLabel).toBe('88%');
    expect(d.totalLabel).toBe('100%');
    expect(d.remainingLabel).toBe('12%');
  });

  it('档位未知（guest 等）⇒ 降级成「相对自己额度」的 100% 尺子，不猜 Pro 基准', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'guest',
      usedTokens: 3000,
      baseTokenLimit: 30000,
      tokenLimit: 30000,
    });
    expect(d.tierPercent).toBeNull();
    expect(d.degraded).toBe(true);
    expect(d.totalLabel).toBe('100%');
    expect(d.usedLabel).toBe('10%');
    expect(d.remainingLabel).toBe('90%');
  });

  // 2026-10-20（plans/030 §3.3）：free 额度从 0 改成 50000 ⇒ 它不再走「基础额度为 0」这条
  // 降级分支。改用 guest：它没有 token 额度（`resolveTierQuotaPercent` ⇒ null），
  // 正是本用例要覆盖的「只有包/没有档位额度」形态。
  it('档位没有基础额度且有包 ⇒ 包即全部额度，量程回到 100%（不是 200%）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'guest',
      usedTokens: 25000,
      baseTokenLimit: 0,
      bonusTokens: PACK_LITE,
      tokenLimit: PACK_LITE,
    });
    expect(d.degraded).toBe(true);
    expect(d.hasPack).toBe(false);
    expect(d.totalLabel).toBe('100%');
    expect(d.usedLabel).toBe('10%');
    expect(d.remainingLabel).toBe('90%');
  });

  /* 2026-12-03（plans/047）：free 有 50000 额度，但**低于 Pro 基准档**，
     不能上跨档尺子 —— 否则满额时 remainingPercent = 5，显示「今日剩余 5.0%」。 */
  it('free 满额显示 100%（不参与 Pro 尺子）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'free',
      usedTokens: 0,
      baseTokenLimit: 50000,
      tokenLimit: 50000,
    });
    expect(d.degraded).toBe(true);
    expect(d.totalLabel).toBe('100%');
    expect(d.remainingLabel).toBe('100%');
  });

  it('付费档仍用 Pro 尺子：Max 满额剩余 300%', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 0,
      baseTokenLimit: 3000000,
      tokenLimit: 3000000,
    });
    expect(d.degraded).toBe(false);
    expect(d.remainingLabel).toBe('300%');
  });

  it('不限量（limit = -1）⇒ 主指标 ∞，不参与百分比运算', () => {
    const d = resolveAiQuotaDisplay({ tier: 'max', usedTokens: 0, tokenLimit: -1 });
    expect(d.isUnlimited).toBe(true);
    expect(d.remainingLabel).toBe('∞');
    // 「已用 ∞」会被读成「用了无穷多」⇒ 已用那一格给 —
    expect(d.usedLabel).toBe('—');
    expect(d.totalLabel).toBe('不限量');
  });

  it('空输入不炸（未登录 / 接口没回来时组件仍会渲染）', () => {
    const d = resolveAiQuotaDisplay();
    expect(d.isUnlimited).toBe(false);
    expect(d.degraded).toBe(true);
    expect(d.usedLabel).toBe('0%');
  });

  it('百分比文案分档：<1% 两位小数、<10% 一位小数、其余整数', () => {
    const mk = (used) =>
      resolveAiQuotaDisplay({
        tier: 'pro',
        usedTokens: used,
        baseTokenLimit: 1000000,
        tokenLimit: 1000000,
      });
    expect(mk(5000).usedLabel).toBe('0.50%');
    expect(mk(50000).usedLabel).toBe('5.0%');
    expect(mk(500000).usedLabel).toBe('50%');
  });

  it('tooltip 里保留「档位 + 附加包」明细，可见文案里只说含附加包（避免与订阅页口径打架）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 0,
      baseTokenLimit: MAX_BASE,
      bonusTokens: PACK_LITE,
      tokenLimit: MAX_BASE + PACK_LITE,
    });
    expect(d.packLabel).toBe('+25%');
    expect(d.titleLabel).toContain('+25%');
    expect(d.detailLabel).not.toContain('25%');
    expect(d.detailLabel).toContain('含附加包');
  });
});

describe('百分比口径的源码守卫：三个页面都不再自算 Token 数', () => {
  // Step 7：壳层逻辑（fetchTodayQuota / quotaDisplay 等）搬进
  // `composables/useBohShell.js` ⇒ 源码守卫改指新文件。
  const MAIN = 'src/views/Bolek/composables/useBohShell.js';
  const COMPOSER = 'src/views/Bolek/Bolek/components/BohComposer.vue';
  const SETTINGS = 'src/views/Bolek/Bolek/components/BolekSettingsPanel.vue';
  const SIDEBAR = 'src/views/Bolek/Bolek/components/BohSidebar.vue';
  const PLANS = 'src/components/SubscriptionPlans.vue';
  const VAULT = 'supabase/functions/api-key-vault/index.ts';

  it('壳层不再有 Token 数字格式化，且把 tier 一起交给口径函数（尺子就是按它选的）', () => {
    const src = squeezeSource(read(MAIN));
    expect(src).toContain("from '@/utils/ai-quota-display.js'");
    // 旧实现：formatTodayToken(used) / '还可使用 Z Tokens' —— 用户点名要去掉的就是这句
    expect(src).not.toContain('formatTodayToken');
    expect(src).not.toContain('还可使用');
    // 额度百分比不再被 Math.min(100) 封顶（超额时 percent 会超过总额）
    expect(src).not.toContain('(Number(usage.used || 0) / limit) * 100');
    // ⚠️ 少了这一行，尺子会退回「相对自己」的 100%，即第一版那个被用户否掉的口径
    expect(src).toContain('tier: String(result.data.tier');
  });

  it('输入区浮层抬头写「今日剩余」，条宽用归一值', () => {
    const src = squeezeSource(read(COMPOSER));
    expect(src).toContain('今日剩余');
    expect(src).toContain('usage.quotaRemainingText');
    expect(src).toContain('width: usage.quotaMeterText');
    // 剩余是 250% 这种三位数，绝不能直接当宽度
    expect(src).not.toContain('width: usage.quotaRemainingText');
  });

  it('设置页用量卡显示「今日剩余」，条宽与 aria 都按消耗归一', () => {
    const src = squeezeSource(read(SETTINGS));
    expect(src).toContain('今日剩余');
    expect(src).not.toContain('今日已用');
    expect(src).not.toContain('剩余 ${formatTokenCount(quotaRemaining)} Tokens');
    expect(src).not.toContain('总额 ${formatTokenCount(quotaLimit)}');
    expect(src).toContain('quotaMeterText');
    // 条宽用归一值（已用 ÷ 总额）；aria 量程固定 0–100，读屏不会把 625% 报成量程
    expect(src).toContain('quotaDisplay.meterPercent');
    expect(src).toContain('aria-valuemax="100"');
    // 积分余额是「余额」不是「日额度」，仍显示绝对值 —— 别被这轮口径一起改掉。
    // 2026-11-04 硬切审计 P1-11：模板侧改走 pointsBalanceDisplay（tween 展示值），
    // 但格式化真源仍是 formatTokenCount、数据真源仍是 pointsBalance，口径未变。
    expect(src).toContain('formatTokenCount(pointsBalanceShown');
    expect(src).toContain('pointsBalanceDisplay');
  });

  it('侧栏账号浮层写「今日剩余」并用归一后的条宽', () => {
    const src = squeezeSource(read(SIDEBAR));
    expect(src).toContain('今日剩余');
    expect(src).toContain('quota.meterPercent');
    expect(src).toContain('quota.remainingLabel');
    expect(src).not.toContain('quota.percent}%');
  });

  it('订阅页改用档位倍数，不再引用已删除的 PLAN_AI_TOKENS / 百分比', () => {
    const src = squeezeSource(read(PLANS));
    // 2026-12-03（plans/047）：卡片从「百分比」换成「倍数」——
    // 百分比只剩 AI 页那把尺子在用，订阅页改读 PLAN_AI_QUOTA_MULTIPLES。
    expect(src).toContain('PLAN_AI_QUOTA_MULTIPLES');
    expect(src).not.toContain('PLAN_AI_TOKEN_PERCENTS');
    expect(src).not.toContain('PLAN_AI_TOKENS');
    // 2026-10-20（plans/030 §5）：Coding 附加包下线 ⇒ 订阅页不再有包卡片，
    // 原先的 formatPackQuotaPercent / pack.tokenBonus 两条断言随源一起删除。
    // 恢复附加包时这两条必须一并恢复（它们锁的是"包文案不许自己算百分比"）。
    expect(src).not.toContain('formatPackQuotaPercent');
    expect(src).not.toContain('CODING_PACKS');
  });

  it('Edge Function 的 quota-status 返回基础额度与包加成两个分量', () => {
    // 本机到 *.supabase.co 间歇不通，端到端拉不到，所以先锁源码：
    // 少这两个字段，前端就只能降级成「量程永远 100%」，包区段永不显示。
    const src = squeezeSource(read(VAULT));
    expect(src).toContain('baseTokenLimit:');
    // 2026-10-20（plans/030 §5）：附加包下线后 bonusTokens 恒为 0，但**字段必须保留** ——
    // 前端 ai-quota-display.js 按「基础额度 + 加成」算百分比，删字段会让它读到 undefined。
    // 因此断言从 `let bonusTokens = 0;` 改成 `const bonusTokens = 0;`（声明方式随不可变性收窄）。
    expect(src).toContain('bonusTokens,');
    expect(src).toContain('const bonusTokens = 0;');
  });
});
