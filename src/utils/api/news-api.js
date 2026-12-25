import { supabase } from '../supabase-client.js';
import { executeRead } from '../request-core.js';
import { CACHE_TTL_LEVELS } from '../cache-strategy.js';
import { logger } from '../logger.js';

const NEWS_DETAIL_TIMEOUT_MS = 12000;

export const fetchNewsDetail = async (newsId, { signal = null } = {}) => {
  const { data, error } = await executeRead(
    'news.detail',
    { newsId: String(newsId) },
    async () => {
      const { data, error } = await supabase
        .from('news')
        .select('id, title, excerpt, date, author, image, category, content')
        .eq('id', newsId)
        .maybeSingle();
      return { data, error };
    },
    /* 新闻正文只在管理端编辑时变化，编辑成功会 invalidateByTags(['news'])（NewsEditor）；
       列表（useNews.initNews）本就挂 LIST_DATA + tags ['news']，详情对齐同一档 TTL，
       30s 内重开同一条不再重复付 RTT。 */
    {
      ttlMs: CACHE_TTL_LEVELS.LIST_DATA,
      tags: ['news'],
      timeoutMs: NEWS_DETAIL_TIMEOUT_MS,
      retry: 1,
      signal,
    },
  );

  if (error) {
    logger.error('news-api', '获取新闻详情失败', error);
    throw error;
  }
  return data || null;
};
