import { describe, expect, it } from 'vitest';
import {
  LOTTERY_CARD_COUNT,
  LOTTERY_PRIZES,
  buildLotterySlots,
  lotteryPrizeByCode,
} from '../../src/views/NewYear/data/lottery.js';

describe('new-year lottery data', () => {
  it('三张牌对应三奖：Max 订阅 / 瑞幸咖啡券 / 神秘随机礼物', () => {
    expect(LOTTERY_CARD_COUNT).toBe(3);
    expect(LOTTERY_PRIZES.map((prize) => prize.code)).toEqual([
      'max_subscription',
      'luckin_coffee',
      'mystery_gift',
    ]);
    expect(LOTTERY_PRIZES[0].name).toContain('Max');
    expect(LOTTERY_PRIZES[1].name).toBe('瑞幸咖啡券');
    expect(LOTTERY_PRIZES[2].name).toContain('神秘随机礼物');
    expect(lotteryPrizeByCode('luckin_coffee')?.name).toBe('瑞幸咖啡券');
    expect(lotteryPrizeByCode('unknown')).toBeNull();
  });

  it('未抽奖时按目录顺序占位且无中奖牌', () => {
    const slots = buildLotterySlots(null);
    expect(slots).toHaveLength(3);
    expect(slots.map((slot) => slot.prize.code)).toEqual([
      'max_subscription',
      'luckin_coffee',
      'mystery_gift',
    ]);
    expect(slots.every((slot) => slot.isWinner === false)).toBe(true);
  });

  it('中奖牌放到用户点开的牌位，其余两奖不重复且都出现', () => {
    const slots = buildLotterySlots({
      prizeCode: 'luckin_coffee',
      prizeName: '瑞幸咖啡券',
      cardIndex: 1,
    });
    expect(slots.map((slot) => slot.prize.code)).toEqual([
      'max_subscription',
      'luckin_coffee',
      'mystery_gift',
    ]);
    expect(slots[1].isWinner).toBe(true);
    expect(slots.filter((slot) => slot.isWinner)).toHaveLength(1);

    const maxAtLast = buildLotterySlots({
      prizeCode: 'max_subscription',
      prizeName: 'Max 订阅（1 个月）',
      cardIndex: 2,
    });
    expect(maxAtLast[2].isWinner).toBe(true);
    expect(maxAtLast[2].prize.code).toBe('max_subscription');
    expect(maxAtLast.slice(0, 2).map((slot) => slot.prize.code)).toEqual([
      'luckin_coffee',
      'mystery_gift',
    ]);
  });

  it('未知奖品代码（以后新增）用服务端回传名称兜底', () => {
    const slots = buildLotterySlots({
      prizeCode: 'future_prize',
      prizeName: '未来新礼物',
      cardIndex: 0,
    });
    expect(slots[0]).toMatchObject({
      isWinner: true,
      prize: { code: 'future_prize', name: '未来新礼物' },
    });
  });
});
