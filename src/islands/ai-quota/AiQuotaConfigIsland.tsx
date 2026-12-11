import { Switch } from '@/components/liquid-glass/controls/Switch';
import { useState } from 'react';

import './ai-quota.css';

/**
 * AI 额度控制台 · React 玻璃岛（整页局部岛，2026-12-11）
 *
 * 挂载方是 `src/views/DataManagement/components/AiQuotaConfigConsole.vue` 的薄壳：
 * Vue 仍持有全部业务状态（load / validate / save / reset + v-model 等价变更），
 * 本组件只做**受控视图** —— 与 GlassSwitch 的「Vue 壳 + React 控件」同一套规矩。
 *
 * 三条刻意取舍：
 * 1. 数据/校验不在这里重复实现：`bolek-model-quota-multiplier-zero.test.js` 锁的是
 *    Vue 侧 `?? 1` 的读回口径；把逻辑搬进岛会让唯一写入口脱离那条守卫。
 * 2. 不新增 `supabase.from/rpc`：所有读写都经 Vue 壳调用的 `utils/api/*`。
 * 3. 官方控件只接**自然**的那一个：积分计费开关 = `Switch`（controls/Switch.tsx）。
 *    弹层/菜单在这个密集的管理表单里没有落点，不为了展示而加。
 */

export type QuotaModeRow = {
  id: string | number;
  mode_id: string;
  display_name: string;
  model_id: string;
  status: string;
  /** 允许 `''`（输入过程中的空串），保存/校验口径沿用 Vue 侧 Number(...) */
  quota_multiplier: number | string;
};

export type QuotaTierRow = {
  tier: string;
  daily_token_limit: number | string;
  web_search_daily_limit: number | string;
  points_multiplier: number | string;
};

export type QuotaPricing = {
  enabled: boolean;
  rate_tokens_per_point: number | string;
  daily_points_burn_cap: number | string;
};

type TierField = 'daily_token_limit' | 'web_search_daily_limit' | 'points_multiplier';
type PricingField = 'rate_tokens_per_point' | 'daily_points_burn_cap';

export type AiQuotaConfigIslandProps = {
  modes: QuotaModeRow[];
  tiers: QuotaTierRow[];
  pricing: QuotaPricing;
  loading: boolean;
  saving: boolean;
  resetting: boolean;
  message: string;
  messageTone: string;
  theme: 'light' | 'dark';
  tierLabel: (tier: string) => string;
  onRefresh: () => void;
  onSave: () => void;
  onReset: () => void;
  onModeMultiplierChange: (id: string | number, value: number | string) => void;
  onTierChange: (tier: string, field: TierField, value: number | string) => void;
  onPricingChange: (field: PricingField, value: number | string) => void;
  onPricingEnabledChange: (enabled: boolean) => void;
};

const ICON_PROPS = {
  width: 15,
  height: 15,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const RefreshIcon = ({ className }: { className?: string }) => (
  <svg {...ICON_PROPS} className={className} aria-hidden="true">
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M8 16H3v5" />
  </svg>
);

const SaveIcon = () => (
  <svg {...ICON_PROPS} aria-hidden="true">
    <path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
    <path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" />
    <path d="M7 3v4a1 1 0 0 0 1 1h7" />
  </svg>
);

const ResetIcon = () => (
  <svg {...ICON_PROPS} aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

/** 与 Vue v-model.number 的 looseToNumber 等价：解析不了就原样保留（允许 ''）。 */
const looseToNumber = (raw: string): number | string => {
  const parsed = Number.parseFloat(raw);
  return Number.isNaN(parsed) ? raw : parsed;
};

type NumberFieldProps = {
  value: number | string;
  ariaLabel: string;
  className?: string;
  min?: number;
  max?: number;
  step?: number;
  onChange: (next: number | string) => void;
};

/**
 * 受控数字输入 + 本地下稿。
 *
 * 为什么需要这个小组件：值源在 Vue（v-model.number 会把 `0.` 读成 0），
 * 受控 input 若每键回写 Number，输入 "0." 时小数点会被当场吃掉（退化成 0），
 * 而倍率全部是小数（step 0.1）。所以聚焦期间显示自己的草稿串，失焦回落到外部值。
 */
function NumberField({ value, ariaLabel, className, min, max, step, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const external = value === null || value === undefined ? '' : String(value);

  return (
    <input
      type="number"
      className={className}
      value={draft ?? external}
      min={min}
      max={max}
      step={step}
      aria-label={ariaLabel}
      onFocus={() => setDraft(external)}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(looseToNumber(event.target.value));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export default function AiQuotaConfigIsland({
  modes,
  tiers,
  pricing,
  loading,
  saving,
  resetting,
  message,
  messageTone,
  theme,
  tierLabel,
  onRefresh,
  onSave,
  onReset,
  onModeMultiplierChange,
  onTierChange,
  onPricingChange,
  onPricingEnabledChange,
}: AiQuotaConfigIslandProps) {
  return (
    <div className="aq-page" data-ai-quota-island="">
      <header className="aq-hero">
        <div>
          <h2>AI 额度与计费</h2>
          <p>统一控制模型消耗倍率、每日 Token 和 Web Searching 次数。</p>
        </div>
        <div className="aq-hero-actions">
          <button className="aq-btn" type="button" disabled={loading || saving} onClick={onRefresh}>
            <RefreshIcon className={loading ? 'aq-rotate' : undefined} />
            刷新
          </button>
          <button
            className="aq-btn aq-btn-primary"
            type="button"
            disabled={loading || saving}
            onClick={onSave}
          >
            <SaveIcon />
            {saving ? '保存中…' : '保存配置'}
          </button>
        </div>
      </header>

      {message ? (
        <div className={`aq-notice aq-notice-${messageTone}`} role="status">
          {message}
        </div>
      ) : null}
      {loading ? <div className="aq-loading">正在读取额度策略…</div> : null}

      {!loading ? (
        <>
          <section className="aq-panel">
            <div className="aq-panel-heading">
              <div>
                <h3>模型计费倍率</h3>
                <p>
                  实际 Token × 倍率 = 今日额度消耗。设为 0 即免费模型（不扣额度不扣积分）。模式 ID
                  大小写不敏感。
                </p>
              </div>
              <span className="aq-panel-count">{modes.length} 个模式</span>
            </div>
            <div className="aq-table-wrap">
              <table className="aq-table">
                <thead>
                  <tr>
                    <th>模式</th>
                    <th>模式 ID</th>
                    <th>模型</th>
                    <th>状态</th>
                    <th>消耗倍率</th>
                  </tr>
                </thead>
                <tbody>
                  {modes.map((mode) => (
                    <tr key={mode.id}>
                      <td>
                        <strong>{mode.display_name}</strong>
                      </td>
                      <td>
                        <code>{mode.mode_id}</code>
                      </td>
                      <td className="aq-muted">{mode.model_id}</td>
                      <td>
                        <span
                          className={`aq-status-dot${mode.status === 'active' ? ' is-active' : ''}`}
                        />
                        {mode.status === 'active' ? '启用' : '停用'}
                      </td>
                      <td>
                        <span className="aq-multiplier">
                          <NumberField
                            value={mode.quota_multiplier}
                            min={0}
                            max={100}
                            step={0.1}
                            ariaLabel="额度消耗倍率"
                            onChange={(next) => onModeMultiplierChange(mode.id, next)}
                          />
                          <span>×</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="aq-panel">
            <div className="aq-panel-heading">
              <div>
                <h3>订阅每日限额与积分倍率</h3>
                <p>
                  Token 按北京时间每日 0:00 重置，-1 不限；0 =
                  纯积分模式（需开启下方积分计费）。积分倍率：超出额度后消耗积分的折扣，1.00
                  为原价。
                </p>
              </div>
            </div>
            <div className="aq-tier-grid">
              {tiers.map((tier) => (
                <article key={tier.tier} className="aq-tier-card">
                  <div className="aq-tier-card-title">
                    <strong>{tierLabel(tier.tier)}</strong>
                    <code>{tier.tier}</code>
                  </div>
                  <label>
                    <span>Token / 日</span>
                    <NumberField
                      value={tier.daily_token_limit}
                      min={-1}
                      step={1000}
                      ariaLabel={`${tierLabel(tier.tier)} 每日 Token 限额`}
                      onChange={(next) => onTierChange(tier.tier, 'daily_token_limit', next)}
                    />
                  </label>
                  <label>
                    <span>Web Searching / 日</span>
                    <NumberField
                      value={tier.web_search_daily_limit}
                      min={-1}
                      step={1}
                      ariaLabel={`${tierLabel(tier.tier)} 每日 Web Searching 限额`}
                      onChange={(next) => onTierChange(tier.tier, 'web_search_daily_limit', next)}
                    />
                  </label>
                  <label>
                    <span>积分倍率</span>
                    <NumberField
                      value={tier.points_multiplier}
                      min={0.1}
                      max={2}
                      step={0.05}
                      ariaLabel={`${tierLabel(tier.tier)} 积分倍率`}
                      onChange={(next) => onTierChange(tier.tier, 'points_multiplier', next)}
                    />
                  </label>
                </article>
              ))}
            </div>
          </section>

          <section className="aq-panel">
            <div className="aq-panel-heading">
              <div>
                <h3>积分计费</h3>
                <p>
                  额度不足 / 纯积分模式下，AI 用量按积分扣费：消耗积分 = 超额 Token × 档位倍率 ÷
                  汇率。失败请求不扣分。
                </p>
              </div>
              <span className="aq-pricing-toggle">
                <Switch
                  checked={pricing.enabled}
                  onChange={onPricingEnabledChange}
                  theme={theme}
                  size="sm"
                  label=""
                />
                <span>{pricing.enabled ? '已开启' : '已关闭'}</span>
              </span>
            </div>
            <div className="aq-pricing-grid">
              <label className="aq-pricing-field">
                <span>汇率（1 积分 = 多少 Token）</span>
                <NumberField
                  value={pricing.rate_tokens_per_point}
                  min={10000}
                  step={10000}
                  ariaLabel="汇率（1 积分 = 多少 Token）"
                  onChange={(next) => onPricingChange('rate_tokens_per_point', next)}
                />
                <small>建议 1000000（1 分 = 100 万 billed_tokens）</small>
              </label>
              <label className="aq-pricing-field">
                <span>单用户日消耗上限（积分）</span>
                <NumberField
                  value={pricing.daily_points_burn_cap}
                  min={1}
                  step={1}
                  ariaLabel="单用户日消耗上限（积分）"
                  onChange={(next) => onPricingChange('daily_points_burn_cap', next)}
                />
                <small>风控阀：含未结算预扣；-1 不限（不建议）</small>
              </label>
            </div>
          </section>

          {/* 2026-10-20：Coding 附加包价格面板下线（plans/030 §5）。恢复请从 git 历史取模板。 */}
          <section className="aq-danger">
            <div>
              <h3>重置所有用户额度</h3>
              <p>
                立即清除所有用户今天的 Token 用量、预占记录和 Web Searching
                计数。历史数据、配置与订阅不会改变。
              </p>
            </div>
            <button
              className="aq-btn aq-btn-danger"
              type="button"
              disabled={resetting}
              onClick={onReset}
            >
              <ResetIcon />
              {resetting ? '重置中…' : '一键重置全部额度'}
            </button>
          </section>
        </>
      ) : null}
    </div>
  );
}
