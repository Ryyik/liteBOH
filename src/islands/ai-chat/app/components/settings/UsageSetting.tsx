import { useEffect, useState } from 'react';
import { API_ORIGIN } from '../../services/api/client.js';
import { bohFetch } from '../../services/api/boh-transport.js';
import { Button } from '../base/Button.js';
import { openSiteLogin } from '../../../boh/site-bridge.js';
import { resolveAiQuotaDisplay } from '@/utils/ai-quota-display.js';

/**
 * 设置里的「用量」卡（对标博莱克 BolekSettingsPanel 的用量分区）。
 *
 * 数据来自本地适配服务的 GET /usage，它在博莱克模式下转发 api-key-vault 的
 * `quota-status`；mock 模式返回一份演示数据。
 *
 * 口径**全部**来自单一真源 `src/utils/ai-quota-display.js`（`resolveAiQuotaDisplay`）：
 *   · 每档与自己比：满额都是 100%（Pro 1,000,000 / Max 3,000,000 / Ultra 6,000,000 /
 *     free 50,000 各自 100%），最多两位小数，不再有本文件自带的副本；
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

const TIER_LABEL: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  max: 'Max',
  ultra: 'Ultra',
  guest: '游客',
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
    bohFetch(`${API_ORIGIN}/usage`)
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

  const display = quota
    ? resolveAiQuotaDisplay({
        tier: quota.tier ?? '',
        usedTokens: quota.usedTokens,
        tokenLimit: quota.tokenLimit,
        baseTokenLimit: quota.baseTokenLimit,
        bonusTokens: quota.bonusTokens,
      })
    : null;
  const tierLabel = TIER_LABEL[String(quota?.tier || '')] || '未知';
  const barColor =
    display && !display.isUnlimited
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
      ) : error || !quota ? (
        /* 主站口径：网络 / 读取失败给固定文案与刷新入口，不把上游报错原文
           （「Failed to fetch」之类）摆到设置面板里。 */
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={mutedStyle}>暂时读不到用量数据</div>
          <Button variant="outlined" size="s" onClick={() => setTick((value) => value + 1)}>
            刷新
          </Button>
        </div>
      ) : quota.tier === 'guest' ? (
        /* 游客 / 未登录：只给登录引导。 */
        <div style={{ ...rowStyle, gap: 8 }}>
          <div style={mutedStyle}>登录后使用更强的 Bolek</div>
          <Button variant="outlined" size="s" onClick={() => void openSiteLogin()}>
            去登录
          </Button>
        </div>
      ) : !display ? (
        <div style={mutedStyle}>暂时读不到用量数据</div>
      ) : (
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
              {display.isUnlimited ? '不限量' : '每日额度'}
            </span>
          </div>

          {display.isUnlimited ? (
            <div style={{ fontSize: 22, fontWeight: 600 }}>不限用量</div>
          ) : (
            <>
              <div style={rowStyle}>
                <span style={{ fontSize: 13, opacity: 0.7 }}>今日剩余</span>
                <b style={{ fontSize: 22 }}>{display.remainingLabel}</b>
              </div>
              <div style={{ display: 'flex', gap: 12, ...mutedStyle }}>
                <span>已用 {display.usedLabel}</span>
                {display.hasPack ? (
                  <span>含附加包 · 总额 {display.totalLabel}</span>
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
                  : `${Math.max(
                      0,
                      (Number(quota.webSearchLimit) || 0) - (Number(quota.webSearchUsed) || 0),
                    )} 次`}
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
