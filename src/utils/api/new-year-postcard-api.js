/**
 * new-year-postcard-api.js — 2026 结算明信片的「用户选择」落库（upsert，每人一行）。
 *
 * 只记录将来管理员重出图所需的最小参数：选的 2027 关键词 + 选的背景标识（bg_key）。
 * 用户在明信片弹窗点「保存图片」即视为确认；未登录直接跳过（明信片不参与抽奖发奖链路）。
 * 写失败只记日志、不抛错——本机保存图片不应被云端归档失败阻断。
 */
import { supabase } from '../supabase-client.js';
import { logger } from '../logger.js';

/** 保存（或覆盖）当前用户的明信片选择；返回 { ok, error }，失败不抛异常 */
export async function saveNewYearPostcardChoice({
  userId = '',
  word = '',
  bgKey = '',
  bgTitle = '',
} = {}) {
  try {
    /* 调用方通常已持有 userInfo.id（与 fetchMyNewYearLotteryDraw 同口径）；
       没传时退回 supabase 会话取 uid，两处都拿不到即视为未登录。 */
    let uid = String(userId || '').trim();
    if (!uid) {
      const { data: authData } = await supabase.auth.getUser();
      uid = String(authData?.user?.id || '').trim();
    }
    if (!uid) {
      return { ok: false, error: 'not-logged-in' };
    }
    const payload = {
      user_id: uid,
      word: String(word || '').trim(),
      bg_key: String(bgKey || '').trim(),
      bg_title: String(bgTitle || '').trim(),
    };
    const { error } = await supabase
      .from('new_year_postcard_choices')
      .upsert(payload, { onConflict: 'user_id' });
    if (error) {
      logger.warn('new-year-postcard', '保存明信片选择失败', error);
      return { ok: false, error: String(error.message || error.code || 'save-failed') };
    }
    return { ok: true, error: '' };
  } catch (err) {
    logger.warn('new-year-postcard', '保存明信片选择异常', err);
    return { ok: false, error: String(err?.message || err || 'save-failed') };
  }
}
