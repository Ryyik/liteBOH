import { supabase } from '../../supabase-client.js';
import { logger } from '../../logger.js';

/**
 * 发帖图片配额状态（plans/047）。
 *
 * 口径与服务端 `trg_forum_image_quota` **完全一致**：只数「已进帖子的图」
 * （私密 Cloud+ 不计），北京时间自然日，删帖不返还。返回：
 *   { ok, tier, postLimit, dailyLimit, usedToday, remainingToday, resetsAt }
 *
 * 这只是「提前提示 + 提前拦」，真正的守门在数据库触发器里 —— 前端拿不到结果
 * （离线 / 未登录 / RPC 失败）时返回 null，调用方必须退回「只按单帖上限拦」的旧行为，
 * 绝不能因为查不到就把日限额当成无限。
 */
export async function fetchImageQuotaStatus() {
  try {
    const { data, error } = await supabase.rpc('image_quota_status');
    if (error) {
      logger.debug('forum', '图片配额状态读取失败', error.message);
      return null;
    }
    if (!data || data.ok !== true) return null;
    return {
      tier: String(data.tier || ''),
      postLimit: Number(data.postLimit) || 0,
      dailyLimit: Number(data.dailyLimit) || 0,
      usedToday: Number(data.usedToday) || 0,
      remainingToday: Math.max(0, Number(data.remainingToday) || 0),
      resetsAt: data.resetsAt || '',
    };
  } catch (err) {
    logger.debug('forum', '图片配额状态异常', err?.message || err);
    return null;
  }
}
