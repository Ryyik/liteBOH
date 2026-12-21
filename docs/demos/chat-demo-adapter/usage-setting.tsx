import { useEffect, useState } from 'react';
import { API_ORIGIN } from '../../services/api/client.js';

/**
 * 设置里的「用量」卡（对标博莱克 BolekSettingsPanel 的用量分区）。
 *
 * 数据来自本地适配服务的 GET /usage，它在博莱克模式下转发 api-key-vault 的
 * `quota-status`；mock 模式返回一份演示数据。
 *
 * 口径与 src/utils/ai-quota-display.js 一致（那是主站单一真源，这里做等价实现）：
 *   · 尺子：Pro = 100% / Max = 250% / Ultra = 500%，低于 Pro 的档位退回「自己额度 = 100%」；
 *   · 主指标是**剩余**，进度条是**已用占比**；
 *   · 附加包在同一把尺子上相加，可见文案只说「含附加包」，不报绝对 token 数。
 */

type Quota = {
  tier?: string;
  usedTokens?: number;
  tokenLimit?: number;
  baseTokenLimit?: number;
  bonusTokens?: number;
  webSearchUsed?: number;
  webSearchLimit?: number;
};

const TIER_PERCENT: Record<string, number> = { pro: 100, max: 250, ultra: 500 };
const TIER_LABEL: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  max: 'Max',
  ultra: 'Ultra',
  guest: '游客',
};

const number = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const percent = (value: number) => {
  if (value <= 0) return '0';
  if (value < 1) return value.toFixed(2);
  if (value < 10) return value.toFixed(1);
  return String(Math.round(value));
};

const resolveDisplay = (quota: Quota) => {
  const totalTokenLimit = number(quota.tokenLimit);
  const usedTokens = Math.max(0, number(quota.usedTokens));

  if (totalTokenLimit === -1) {
    return {
      unlimited: true,
      remainingPercent: 0,
      meterPercent: 0,
      hasPack: false,
      totalPercent: 0,
      usedPercent: 0,
    };
  }

  let baseTokenLimit = number(quota.baseTokenLimit);
  let bonusTokens = Math.max(0, number(quota.bonusTokens));
  if (!(baseTokenLimit > 0)) {
    baseTokenLimit = totalTokenLimit > 0 ? totalTokenLimit : 0;
    bonusTokens = 0;
  }

  const tierPercent = TIER_PERCENT[String(quota.tier || '')];
  const anchored = typeof tierPercent === 'number' && tierPercent >= 100;
  const scale = anchored ? tierPercent : 100;

  const usedPercent = baseTokenLimit > 0 ? (usedTokens / baseTokenLimit) * scale : 0;
  const totalPercent =
    baseTokenLimit > 0 ? ((baseTokenLimit + bonusTokens) / baseTokenLimit) * scale : scale;
  const remainingPercent = Math.max(0, totalPercent - usedPercent);
  const meterPercent =
    totalPercent > 0 ? Math.max(0, Math.min(100, (usedPercent / totalPercent) * 100)) : 0;

  return {
    unlimited: false,
    usedPercent,
    totalPercent,
    remainingPercent,
    meterPercent,
    hasPack: bonusTokens > 0,
  };
};

const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
} as const;
const mutedStyle = { color: 'currentColor', opacity: 0.55, fontSize: 12 } as const;

export const UsageSetting = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quota, setQuota] = useState<Quota | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`${API_ORIGIN}/usage`)
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.ok || !payload?.data) {
          throw new Error(payload?.message || `用量服务返回失败 (${response.status})`);
        }
        if (!cancelled) setQuota(payload.data as Quota);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason?.message || '暂时读不到用量数据');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const display = quota ? resolveDisplay(quota) : null;
  const tierLabel = TIER_LABEL[String(quota?.tier || '')] || '未知';
  const barColor =
    display && !display.unlimited
      ? display.meterPercent >= 95
        ? '#ff453a'
        : display.meterPercent >= 80
          ? '#ff9f0a'
          : '#0a84ff'
      : '#0a84ff';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ ...rowStyle, fontSize: 15, fontWeight: 600 }}>
        用量
        <button
          type="button"
          onClick={() => setTick((value) => value + 1)}
          style={{
            border: 0,
            background: 'transparent',
            color: 'currentColor',
            opacity: 0.6,
            fontSize: 12,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          刷新
        </button>
      </div>

      {loading ? (
        <div style={mutedStyle}>正在读取用量…</div>
      ) : error ? (
        <div style={mutedStyle}>{error}</div>
      ) : quota && display ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={rowStyle}>
            <span style={mutedStyle}>
              当前方案 <b style={{ color: 'currentColor', opacity: 0.9 }}>{tierLabel}</b>
            </span>
            <span
              style={{
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 999,
                border: '1px solid rgba(127,127,127,.28)',
                opacity: 0.75,
              }}
            >
              {display.unlimited ? '不限量' : '每日额度'}
            </span>
          </div>

          {display.unlimited ? (
            <div style={{ fontSize: 22, fontWeight: 600 }}>不限用量</div>
          ) : (
            <>
              <div style={rowStyle}>
                <span style={{ fontSize: 13, opacity: 0.7 }}>今日剩余</span>
                <b style={{ fontSize: 22 }}>{percent(display.remainingPercent)}%</b>
              </div>
              <div style={{ display: 'flex', gap: 12, ...mutedStyle }}>
                <span>已用 {percent(display.usedPercent)}%</span>
                {display.hasPack ? (
                  <span>含附加包 · 总额 {percent(display.totalPercent)}%</span>
                ) : null}
              </div>
              <div
                role="progressbar"
                aria-label="今日额度已用比例"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Number(display.meterPercent.toFixed(2))}
                style={{
                  height: 6,
                  borderRadius: 999,
                  background: 'rgba(127,127,127,.22)',
                  overflow: 'hidden',
                }}
              >
                <span
                  style={{
                    display: 'block',
                    height: '100%',
                    width: `${display.meterPercent}%`,
                    background: barColor,
                    borderRadius: 999,
                    transition: 'width .3s ease',
                  }}
                />
              </div>
              <div style={{ ...rowStyle, ...mutedStyle }}>
                <span>每日 0:00 重置</span>
                <span>Pro = 100%</span>
              </div>
            </>
          )}

          {typeof quota.webSearchLimit === 'number' ? (
            <div
              style={{ ...rowStyle, paddingTop: 6, borderTop: '1px solid rgba(127,127,127,.18)' }}
            >
              <span style={mutedStyle}>
                <b style={{ color: 'currentColor', opacity: 0.9 }}>联网搜索</b> 今日剩余
              </span>
              <span style={{ fontSize: 13 }}>
                {quota.webSearchLimit === -1
                  ? '不限'
                  : `${Math.max(0, number(quota.webSearchLimit) - number(quota.webSearchUsed))} 次`}
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div style={mutedStyle}>暂无用量数据</div>
      )}
    </div>
  );
};
