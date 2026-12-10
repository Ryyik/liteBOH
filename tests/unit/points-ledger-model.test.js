import { describe, expect, it } from 'vitest';
import {
  isDuplicateLedgerReason,
  normalizePointsTransactionRow,
} from '../../src/views/user-center/UserSpace/ledger-model.js';

describe('积分账本 reason 归一（2026-12-10）', () => {
  it('签到 / 下单继续排除（专用数据源已展示，防双记）', () => {
    expect(isDuplicateLedgerReason('weekly_checkin')).toBe(true);
    expect(isDuplicateLedgerReason('shop_order')).toBe(true);
    expect(isDuplicateLedgerReason('shop_refund')).toBe(false);
    expect(isDuplicateLedgerReason('post')).toBe(false);
  });

  it('已知 reason 保留原文案；退款 / 发帖等新纳入', () => {
    expect(normalizePointsTransactionRow({ reason: 'admin_grant', amount: 10 })).toMatchObject({
      title: '管理员发放',
      tone: 'blue',
      iconKey: 'send',
    });
    expect(normalizePointsTransactionRow({ reason: 'ai_usage', amount: -3 })).toMatchObject({
      title: '博莱克服务计费',
      tone: 'gray',
    });
    expect(normalizePointsTransactionRow({ reason: 'shop_refund', amount: 12 })).toMatchObject({
      title: '商城退款',
      tone: 'green',
    });
    expect(normalizePointsTransactionRow({ reason: 'post', amount: 2 }).title).toBe('发帖奖励');
  });

  it('未知 reason 不再被丢弃：归「积分变动」，tone 随正负', () => {
    expect(normalizePointsTransactionRow({ reason: 'mystery_reward', amount: 5 })).toMatchObject({
      title: '积分变动',
      tone: 'green',
      remark: '其他变动',
    });
    expect(normalizePointsTransactionRow({ reason: '', amount: -5 })).toMatchObject({
      title: '积分变动',
      tone: 'orange',
    });
  });

  it('remark 优先用流水自带文案，空则回退元数据', () => {
    expect(
      normalizePointsTransactionRow({ reason: 'admin_grant', amount: 1, remark: '周年活动' })
        .remark,
    ).toBe('周年活动');
    expect(
      normalizePointsTransactionRow({ reason: 'admin_grant', amount: 1, remark: '  ' }).remark,
    ).toBe('积分发放');
  });
});
