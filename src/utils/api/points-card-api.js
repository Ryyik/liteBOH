/**
 * points-card-api — 积分卡面（自定义卡面预设 / 小猫卡面）数据访问层。
 *
 * 2026-12-22 从 `usePointsCard.js` 下沉：表名与 RPC 名只在本文件出现，
 * composable 只做编排与状态。7 个 RPC 一一对应：
 *   get_points_card_preset_quota / create_points_card_preset / use_points_card_preset
 *   / delete_points_card_preset / redeem_points_card_cats。
 *
 * 所有函数原样返回 supabase 的 `{ data, error }`（不吞错、不改写业务错误分支），
 * `data.ok` / `data.message` 的判定与抛错语义仍由调用方处理，与下沉前逐字一致。
 * `client` 可选（默认共享客户端），便于调用方注入替身。
 */
import { supabase } from '../supabase-client.js';

const resolveClient = (client) => client || supabase;

export async function fetchPointsCardPresets(userId, client) {
  return resolveClient(client)
    .from('points_card_presets')
    .select('id, image_url, image_public_id, created_at, last_used_at')
    .eq('user_id', userId)
    .eq('purge_state', 'active')
    .order('created_at', { ascending: false });
}

export async function fetchPointsCardCatsUnlocked(userId, client) {
  return resolveClient(client)
    .from('points_card_cats_unlocks')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();
}

export async function fetchPointsCardPresetQuota(client) {
  return resolveClient(client).rpc('get_points_card_preset_quota');
}

export async function createPointsCardPreset({ imageUrl, imagePublicId } = {}, client) {
  return resolveClient(client).rpc('create_points_card_preset', {
    p_image_url: imageUrl,
    p_image_public_id: imagePublicId || null,
  });
}

export async function applyPointsCardPreset(presetId, client) {
  return resolveClient(client).rpc('use_points_card_preset', {
    p_preset_id: presetId,
  });
}

export async function removePointsCardPreset(presetId, client) {
  return resolveClient(client).rpc('delete_points_card_preset', {
    p_preset_id: presetId,
  });
}

export async function redeemCatsPointsCard(client) {
  return resolveClient(client).rpc('redeem_points_card_cats');
}
