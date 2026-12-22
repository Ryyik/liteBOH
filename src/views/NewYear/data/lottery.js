/**
 * 2026 年度特刊 · 结算页新年抽奖的展示常量与纯函数（无 Vue / 无 IO）。
 *
 * 概率真源在数据库 RPC `draw_new_year_lottery`（Max 60% / 瑞幸咖啡券 30% / 神秘礼物 10%），
 * 服务端定结果、每人一次；本文件只管牌面文案，以及把中奖结果排到用户点开的那张牌上。
 * 牌面（封面）用社区历年活动地标照片：方块街 / 博物馆 / 新年游乐场（不是奖品实物图）。
 */
import streetCover from '@/assets/images/2024-1-fangkuai.webp';
import museumCover from '@/assets/images/boh-journey/2025-museum.webp';
import playgroundCover from '@/assets/images/boh-journey/2024-playground.webp';

export const LOTTERY_CARD_COUNT = 3;

export const LOTTERY_PRIZES = [
  {
    code: 'max_subscription',
    name: 'Max 订阅（1 个月）',
    tag: 'MAX',
    frontLabel: '方块街',
    frontEvent: '农夫乐事',
    backTitle: 'MAX 订阅',
    backLine: '1 个月 · 抽中自动到账',
    desc: '1 个月 · 抽中自动到账',
    cover: streetCover,
    imageAlt: '方块街 · 农夫乐事',
  },
  {
    code: 'luckin_coffee',
    name: '瑞幸咖啡券',
    tag: 'COFFEE',
    frontLabel: '博物馆',
    frontEvent: '博物馆与问答',
    backTitle: '瑞幸咖啡券',
    backLine: '中奖后由管理员联系发放',
    desc: '中奖后由管理员联系发放',
    cover: museumCover,
    imageAlt: '方块博物馆 · 2025',
  },
  {
    code: 'mystery_gift',
    name: '神秘随机礼物（新年公布）',
    tag: 'MYSTERY',
    frontLabel: '游乐场',
    frontEvent: '新年活动',
    backTitle: '神秘礼物',
    backLine: '随机礼物 · 新年公布',
    desc: '新年揭晓',
    cover: playgroundCover,
    imageAlt: '新年游乐场 · 2024',
  },
];

export const lotteryPrizeByCode = (code) =>
  LOTTERY_PRIZES.find((prize) => prize.code === code) || null;

/**
 * 把一次抽奖结果排成三张牌：中奖牌放在 draw.cardIndex，其余两奖按目录顺序填入其余牌位。
 * 未抽奖时（draw 为空）按目录顺序占位（牌面未翻开，仅用于 DOM 占位）。
 * @param {{ prizeCode?: string, prizeName?: string, cardIndex?: number } | null} draw
 * @returns {{ prize: object, isWinner: boolean }[]}
 */
export function buildLotterySlots(draw = null) {
  if (!draw || !draw.prizeCode) {
    return LOTTERY_PRIZES.slice(0, LOTTERY_CARD_COUNT).map((prize) => ({
      prize,
      isWinner: false,
    }));
  }
  const winner = lotteryPrizeByCode(draw.prizeCode) || {
    code: draw.prizeCode,
    name: draw.prizeName || draw.prizeCode,
    tag: 'GIFT',
    desc: '',
  };
  const others = LOTTERY_PRIZES.filter((prize) => prize.code !== winner.code);
  const winnerIndex = Math.min(2, Math.max(0, Number(draw.cardIndex) || 0));
  const slots = [];
  let otherCursor = 0;
  for (let i = 0; i < LOTTERY_CARD_COUNT; i += 1) {
    if (i === winnerIndex) {
      slots.push({ prize: winner, isWinner: true });
    } else {
      const prize = others[otherCursor] || LOTTERY_PRIZES[i];
      otherCursor += 1;
      slots.push({ prize, isWinner: false });
    }
  }
  return slots;
}
