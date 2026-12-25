import { supabase } from '../supabase-client.js';
import { executeRead } from '../request-core.js';
import { CACHE_TTL_LEVELS } from '../cache-strategy.js';
import { logger } from '../logger.js';

const COLUMNS =
  'id,label,kind,hero_id,hero_ids,status,priority,starts_at,ends_at,version,updated_at';

/** 卡位清单的缓存 tag。运营端（DataManagement forumCards 写入）应 invalidateByTags([本 tag])。 */
export const FORUM_CARDS_CACHE_TAG = 'forum-cards';

const asTime = (value) => {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};

export const normalizeForumCardItem = (row = {}) => ({
  id: String(row.id || ''),
  label: String(row.label || '').trim(),
  kind: row.kind === 'carousel' ? 'carousel' : 'hero',
  hero_id: row.hero_id ? String(row.hero_id) : null,
  hero_ids: Array.isArray(row.hero_ids) ? row.hero_ids.map(String) : [],
  status: row.status === 'inactive' ? 'inactive' : 'active',
  enabled: row.status !== 'inactive',
  priority: Number(row.priority) || 100,
  starts_at: asTime(row.starts_at),
  ends_at: asTime(row.ends_at),
  version: Math.max(1, Number(row.version) || 1),
  updated_at: row.updated_at || null,
});

export const isForumCardInSchedule = (item, now = Date.now()) =>
  Boolean(item?.enabled) &&
  (!item.starts_at || item.starts_at <= now) &&
  (!item.ends_at || item.ends_at > now);

/* 公开只读数据（运营配置），同一会话内多处挂载（首页 / 社区分区壳）会各拉一遍 ——
   走 executeRead 的 LIST_DATA 缓存 + 在途去重。
   ⚠️ 排期过滤（isForumCardInSchedule）放在缓存**之后**、每次调用用当前时间重算，
   不能把「此刻是否在档期」连同原始行一起缓 30s（到点上下架会被冻结）。
   ✅ 失效通道（2026-12-25 已接）：DataAdmin 对 forum_card_items 保存/行内编辑/批量/
   删除/最近删除恢复成功后均调用 invalidateByTags([FORUM_CARDS_CACHE_TAG])；
   未覆盖到的未来新写入口仍需补同一失效调用，否则最长陈旧 30s。 */
export async function listForumCardItems() {
  const result = await executeRead(
    'forumCards.listItems',
    {},
    async () => {
      const { data, error } = await supabase
        .from('forum_card_items')
        .select(COLUMNS)
        .eq('status', 'active')
        .order('priority', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(10);
      if (error) return { data: [], error };
      return { data: data || [], error: null };
    },
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: [FORUM_CARDS_CACHE_TAG],
      timeoutMs: 8000,
      retry: 0,
    },
  );
  if (!result.ok) {
    logger.warn('forum-cards-api', '读取论坛卡位配置失败:', result.error);
    return [];
  }
  const now = Date.now();
  return (Array.isArray(result.data) ? result.data : [])
    .map((item) => normalizeForumCardItem(item))
    .filter((item) => isForumCardInSchedule(item, now));
}
