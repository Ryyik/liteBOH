import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  loggerWarn: vi.fn(),
}));

vi.mock('../../src/utils/supabase-client.js', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

vi.mock('../../src/utils/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: mocks.loggerWarn,
    error: vi.fn(),
  },
}));

import {
  drawNewYearLottery,
  fetchMyNewYearLotteryDraw,
} from '../../src/utils/api/new-year-lottery-api.js';

const ROW = {
  id: 'draw-1',
  prize_code: 'luckin_coffee',
  prize_name: '瑞幸咖啡券',
  card_index: 1,
  fulfillment_status: 'pending',
  granted_expires_at: null,
  created_at: '2026-12-22T10:00:00+08:00',
  updated_at: '2026-12-22T10:00:00+08:00',
};

function chain(result) {
  const state = { cols: '', eq: null, limit: null };
  const query = {
    select(cols) {
      state.cols = cols;
      return query;
    },
    eq(col, val) {
      state.eq = [col, val];
      return query;
    },
    limit(n) {
      state.limit = n;
      return query;
    },
    then(resolve, reject) {
      Promise.resolve(result).then((r) => resolve({ ...r, state }), reject);
    },
  };
  query._state = state;
  return query;
}

describe('new-year-lottery-api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('读取个人记录：映射 snake_case 为 camelCase', async () => {
    mocks.from.mockImplementation((table) => {
      expect(table).toBe('new_year_lottery_draws');
      return chain({ data: [ROW], error: null });
    });

    const res = await fetchMyNewYearLotteryDraw('user-1');

    expect(mocks.from.mock.results.at(-1).value._state.eq).toEqual(['user_id', 'user-1']);
    expect(res.error).toBe('');
    expect(res.draw).toEqual({
      id: 'draw-1',
      prizeCode: 'luckin_coffee',
      prizeName: '瑞幸咖啡券',
      cardIndex: 1,
      fulfillmentStatus: 'pending',
      grantedExpiresAt: '',
      createdAt: '2026-12-22T10:00:00+08:00',
    });
  });

  it('未抽过返回 draw:null 且无错误', async () => {
    mocks.from.mockReturnValue(chain({ data: [], error: null }));
    const res = await fetchMyNewYearLotteryDraw('user-1');
    expect(res).toEqual({ draw: null, error: '' });
  });

  it('必须按 user_id 过滤（管理员 RLS 可见全表，不能读到别人的记录）', async () => {
    mocks.from.mockReturnValue(chain({ data: [], error: null }));
    const res = await fetchMyNewYearLotteryDraw('user-42');
    expect(res).toEqual({ draw: null, error: '' });
    const query = mocks.from.mock.results.at(-1).value;
    expect(query._state.eq).toEqual(['user_id', 'user-42']);
  });

  it('缺 userId 时不打数据库，直接返回空记录', async () => {
    const res = await fetchMyNewYearLotteryDraw('');
    expect(res).toEqual({ draw: null, error: '' });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('读取失败返回错误文案，不抛异常', async () => {
    mocks.from.mockReturnValue(
      chain({
        data: null,
        error: { message: 'permission denied for table new_year_lottery_draws' },
      }),
    );
    const res = await fetchMyNewYearLotteryDraw('user-1');
    expect(res.draw).toBeNull();
    expect(res.error).toContain('permission denied');
    expect(mocks.loggerWarn).toHaveBeenCalled();
  });

  it('抽奖：传 p_card_index 并映射返回结果', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        ok: true,
        already_drawn: false,
        draw: {
          ...ROW,
          prize_code: 'max_subscription',
          prize_name: 'Max 订阅（1 个月）',
          card_index: 2,
          fulfillment_status: 'fulfilled',
          granted_expires_at: '2027-01-22T10:00:00+08:00',
        },
      },
      error: null,
    });

    const res = await drawNewYearLottery(2);

    expect(mocks.rpc).toHaveBeenCalledWith('draw_new_year_lottery', { p_card_index: 2 });
    expect(res.error).toBe('');
    expect(res.alreadyDrawn).toBe(false);
    expect(res.draw).toMatchObject({
      prizeCode: 'max_subscription',
      cardIndex: 2,
      fulfillmentStatus: 'fulfilled',
      grantedExpiresAt: '2027-01-22T10:00:00+08:00',
    });
  });

  it('重复抽奖返回 already_drawn 与既有结果', async () => {
    mocks.rpc.mockResolvedValue({
      data: { ok: true, already_drawn: true, draw: ROW },
      error: null,
    });
    const res = await drawNewYearLottery(5);
    expect(mocks.rpc).toHaveBeenCalledWith('draw_new_year_lottery', { p_card_index: 2 });
    expect(res.alreadyDrawn).toBe(true);
    expect(res.draw.prizeCode).toBe('luckin_coffee');
  });

  it('业务失败（ok:false）与 RPC 报错都转成可读错误', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { ok: false, message: '请先登录后再抽奖' },
      error: null,
    });
    const notLogged = await drawNewYearLottery(0);
    expect(notLogged.draw).toBeNull();
    expect(notLogged.error).toBe('请先登录后再抽奖');

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'function draw_new_year_lottery does not exist' },
    });
    const missing = await drawNewYearLottery(0);
    expect(missing.draw).toBeNull();
    expect(missing.error).toContain('does not exist');
  });

  it('网络异常不抛到 UI', async () => {
    mocks.rpc.mockRejectedValue(new Error('network down'));
    const res = await drawNewYearLottery(1);
    expect(res).toMatchObject({ draw: null, alreadyDrawn: false });
    expect(res.error).toBe('network down');
  });
});
