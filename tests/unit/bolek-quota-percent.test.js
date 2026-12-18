import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAiQuotaDisplay } from '../../src/utils/ai-quota-display.js';
import { resolveTierQuotaPercent } from '../../src/utils/subscription-benefits.js';
import { squeezeSource, stripComments } from '../helpers/source.js';

// ─────────────────────────────────────────────────────────────────────────────
// AI 额度**只显示百分比 + 主指标是剩余 + 每档与自己比**（2026-12-18 用户口径 · 第三版）
//
//   「每档与自己比：满额都是 100%（Pro 1,000,000 / Max 3,000,000 / Ultra 6,000,000 /
//     free 50,000 各自 100%），最多两位小数。」
//
// 每个档位一把**自己的尺子**：基础额度 = 100%，附加包在同一把尺子上相加；
// 主指标是**剩余**（剩余 = 总额 − 已用，下限 0）。
//
// ⚠️ 2026-12-18（plans/053）：此前（2026-11-24 plans/046 起）沿用跨档尺子
//    「Pro = 100% ⇒ Max 300% / Ultra 600%」；第三版改回「每档自有 100%」——
//    本文件原先锁「Max 满额 = 300%」的断言整组按新刻度重算，不是放宽断言。
//    `resolveTierQuotaPercent` 仍留在 subscription-benefits.js（订阅页用），
//    但 `ai-quota-display.js` **不再引用它**（下方 source 断言 ∩ 单测）。
//
// 这条口径有三个极易写错、且**看截图看不出来**的点，本文件逐个锁：
//   ① 尺子选错看不出来：同一笔「用掉一半」，Pro/Max 都必须显示 50%，
//      跨档尺子会给 Max 150% —— 两个都是「合理的百分比」，只有断言能分辨。
//   ② 分母错了看不出来：已用百分比必须相对**档位基础额度**（55 万 ÷ 300 万 = 18.33%），
//      相对「基础 + 包」算会得到另一个同样合理的 17.0%。
//   ③ 剩余是三位数时直接当进度条 width 会让条长到容器外 ⇒
//      必须走归一后的 meterPercent（已用 ÷ 总额）。
// ─────────────────────────────────────────────────────────────────────────────

const read = (rel) => readFileSync(resolve(import.meta.dirname, '../..', rel), 'utf8');

const MAX_BASE = 3000000; // Max 档日额度（自有刻度 100%）
const PACK_LITE = 250000; // 附加包加成（base 的 8.33%）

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

describe('resolveAiQuotaDisplay：每档自有 100% 刻度，主指标是剩余', () => {
  it('Max 无消耗 ⇒ 剩余 100%（自有刻度，不再有跨档百分比）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 0,
      baseTokenLimit: MAX_BASE,
      tokenLimit: MAX_BASE,
    });
    expect(d.tierPercent).toBeNull();
    expect(d.remainingLabel).toBe('100%');
    expect(d.usedLabel).toBe('0%');
    expect(d.totalLabel).toBe('100%');
    expect(d.meterText).toBe('0%');
    expect(d.hasPack).toBe(false);
    expect(d.degraded).toBe(false);
  });

  it('Max 带附加包且已用 55 万：已用 18.33% / 总额 108.33% / 剩余 90% / 条宽 16.92%', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 550000,
      baseTokenLimit: MAX_BASE,
      bonusTokens: PACK_LITE,
      tokenLimit: MAX_BASE + PACK_LITE,
    });
    // 已用相对**基础额度**：55/300 = 18.33%（相对总量算会偏小）
    expect(d.usedLabel).toBe('18.33%');
    // 总额在同尺相加：100 + 8.33 = 108.33%
    expect(d.totalLabel).toBe('108.33%');
    expect(d.packLabel).toBe('+8.33%');
    expect(d.remainingLabel).toBe('90%');
    expect(d.packPercent).toBeCloseTo(8.3333, 3);
    // 剩余 90% 若被当成 width 会撑破容器 ⇒ 条宽必须是 18.33/108.33 ≈ 16.92%
    expect(d.meterText).toBe('16.92%');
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
    // 相对基础额度 150% > 总额 100% —— 不许被 Math.min(100) 压平
    expect(over.usedLabel).toBe('150%');
    expect(over.totalLabel).toBe('100%');
    expect(over.remainingPercent).toBe(0);
    expect(over.remainingLabel).toBe('0%');
    expect(over.meterPercent).toBe(100);
  });

  it('老 EF 不返回基础额度 ⇒ 降级：总量当分母、包归零，量程回到 100%', () => {
    const d = resolveAiQuotaDisplay({ tier: 'pro', usedTokens: 88000, tokenLimit: 100000 });
    expect(d.degraded).toBe(true);
    expect(d.hasPack).toBe(false);
    expect(d.usedLabel).toBe('88%');
    expect(d.totalLabel).toBe('100%');
    expect(d.remainingLabel).toBe('12%');
  });

  it('档位未知（guest 等）不再影响刻度：base 有效就不降级，tierPercent 恒为 null', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'guest',
      usedTokens: 3000,
      baseTokenLimit: 30000,
      tokenLimit: 30000,
    });
    expect(d.tierPercent).toBeNull();
    expect(d.degraded).toBe(false);
    expect(d.totalLabel).toBe('100%');
    expect(d.usedLabel).toBe('10%');
    expect(d.remainingLabel).toBe('90%');
  });

  // 基础额度缺失/为 0 且带包：降级把包归零（总量已含包，再加一遍会算成 200%）。
  it('基础额度为 0 且有包 ⇒ 包即全部额度，量程回到 100%（不是 200%）', () => {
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

  it('free 满额显示 100%（以自己 50,000 为 100%）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'free',
      usedTokens: 0,
      baseTokenLimit: 50000,
      tokenLimit: 50000,
    });
    expect(d.tierPercent).toBeNull();
    expect(d.degraded).toBe(false);
    expect(d.totalLabel).toBe('100%');
    expect(d.remainingLabel).toBe('100%');
  });

  it('付费档自有刻度：Max 满额剩余 100%（不再有跨档百分比）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 0,
      baseTokenLimit: 3000000,
      tokenLimit: 3000000,
    });
    expect(d.tierPercent).toBeNull();
    expect(d.degraded).toBe(false);
    expect(d.remainingLabel).toBe('100%');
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

  it('百分比文案：最多两位小数并去尾零（不再按 <1%/<10% 分档）', () => {
    const mk = (used) =>
      resolveAiQuotaDisplay({
        tier: 'pro',
        usedTokens: used,
        baseTokenLimit: 1000000,
        tokenLimit: 1000000,
      });
    expect(mk(5000).usedLabel).toBe('0.5%');
    expect(mk(50000).usedLabel).toBe('5%');
    expect(mk(500000).usedLabel).toBe('50%');
  });

  it('tooltip 里保留「总额 + 附加包」明细，可见文案里只说含附加包（避免与订阅页口径打架）', () => {
    const d = resolveAiQuotaDisplay({
      tier: 'max',
      usedTokens: 0,
      baseTokenLimit: MAX_BASE,
      bonusTokens: PACK_LITE,
      tokenLimit: MAX_BASE + PACK_LITE,
    });
    expect(d.packLabel).toBe('+8.33%');
    expect(d.titleLabel).toContain('+8.33%');
    expect(d.detailLabel).not.toContain('8.33%');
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
    // ⚠️ 2026-12-18 起 tier 只是兼容入参（每档自有刻度不再按档位缩放），但仍须透传，
    //    否则 EF 旧字段回填会静默丢档位。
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

  // 2026-12-18（plans/053）：新口径是「每档与自己比」⇒ ai-quota-display.js 不得再引用
  // 跨档尺子 `resolveTierQuotaPercent` / `PLAN_AI_TOKEN_PERCENTS`，否则 Max 满额又会
  // 回到 300% 的三位数（口径单源必须只有一把尺子）。
  it('ai-quota-display.js 不再引用跨档尺子（resolveTierQuotaPercent / PLAN_AI_TOKEN_PERCENTS）', () => {
    // 注释里合法地会复述旧口径名 ⇒ 先剥注释再做否定断言（否则假红）。
    const src = squeezeSource(stripComments(read('src/utils/ai-quota-display.js')));
    expect(src).not.toContain('resolveTierQuotaPercent');
    expect(src).not.toContain('PLAN_AI_TOKEN_PERCENTS');
    expect(src).toContain('formatQuotaPercent');
    expect(src).toContain('resolveAiQuotaDisplay');
  });
});
