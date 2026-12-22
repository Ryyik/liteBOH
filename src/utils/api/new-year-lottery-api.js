/**
 * new-year-lottery-api.js — 2026 年度特刊结算页新年抽奖（只读查询 + 唯一写入口 RPC）。
 *
 * 收口位置：UI 层不得直连 supabase（check:layering 棘轮）。
 * 概率、防重抽与 Max 自动发放都在数据库 RPC `draw_new_year_lottery` 内完成，
 * 前端只负责传牌位 p_card_index 与展示返回结果。
 */
import { supabase } from '../supabase-client.js';
import { logger } from '../logger.js';

const DRAW_COLUMNS =
  'id, prize_code, prize_name, card_index, fulfillment_status, granted_expires_at, created_at, updated_at';

const clampCardIndex = (value) => {
  const n = Number(value);
  return Number.isInteger(n) ? Math.min(2, Math.max(0, n)) : 0;
};

const mapDraw = (row) => {
  if (!row || !row.prize_code) return null;
  return {
    id: String(row.id || ''),
    prizeCode: String(row.prize_code || ''),
    prizeName: String(row.prize_name || ''),
    cardIndex: clampCardIndex(row.card_index),
    fulfillmentStatus: String(row.fulfillment_status || 'pending'),
    grantedExpiresAt: row.granted_expires_at ? String(row.granted_expires_at) : '',
    createdAt: row.created_at ? String(row.created_at) : '',
  };
};

const errorText = (error, fallback) => {
  if (!error) return '';
  if (typeof error === 'string') return error;
  return String(error.message || error.error_description || error.code || fallback);
};

/** 读取当前登录用户的抽奖记录；未抽过返回 { draw: null, error: '' } */
export async function fetchMyNewYearLotteryDraw(userId) {
  const uid = String(userId || '').trim();
  /* RLS 对管理员放行了全表读：必须显式按 user_id 过滤，否则管理员进结算页会读到别人的记录 */
  if (!uid) return { draw: null, error: '' };
  try {
    const { data, error } = await supabase
      .from('new_year_lottery_draws')
      .select(DRAW_COLUMNS)
      .eq('user_id', uid)
      .limit(1);
    if (error) {
      logger.warn('new-year-lottery', '读取个人抽奖记录失败', error);
      return { draw: null, error: errorText(error, '抽奖记录加载失败') };
    }
    const row = Array.isArray(data) ? data[0] : data;
    return { draw: mapDraw(row), error: '' };
  } catch (err) {
    logger.warn('new-year-lottery', '读取个人抽奖记录异常', err);
    return { draw: null, error: errorText(err, '抽奖记录加载失败') };
  }
}

/** 抽奖（服务端幂等：同一账号重复调用返回同一中奖结果） */
export async function drawNewYearLottery(cardIndex = 0) {
  try {
    const { data, error } = await supabase.rpc('draw_new_year_lottery', {
      p_card_index: clampCardIndex(cardIndex),
    });
    if (error) {
      logger.warn('new-year-lottery', '抽奖请求失败', error);
      return { draw: null, alreadyDrawn: false, error: errorText(error, '抽奖失败，请稍后重试') };
    }
    if (!data || data.ok === false) {
      return {
        draw: null,
        alreadyDrawn: false,
        error: errorText(data, '抽奖失败，请稍后重试'),
      };
    }
    return {
      draw: mapDraw(data.draw),
      alreadyDrawn: Boolean(data.already_drawn),
      error: '',
    };
  } catch (err) {
    logger.warn('new-year-lottery', '抽奖请求异常', err);
    return { draw: null, alreadyDrawn: false, error: errorText(err, '抽奖失败，请稍后重试') };
  }
}
