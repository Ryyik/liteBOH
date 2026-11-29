import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readMock = vi.hoisted(() => vi.fn());
vi.mock('@/utils/request-core.js', () => ({ executeRead: readMock }));
vi.mock('@/utils/logger.js', () => ({ logger: { error: vi.fn() } }));

import {
  activitiesData,
  error as activitiesError,
  initActivities,
  sortedActivities,
} from '@/composables/useActivities.js';
import { error as newsError, initNews, sortedNews } from '@/composables/useNews.js';

const source = (path) => readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8');

beforeEach(() => {
  readMock.mockReset();
  activitiesData.value = [];
  sortedActivities.value = [];
  activitiesError.value = null;
  sortedNews.value = [];
  newsError.value = null;
});

describe('community request failures are not empty states', () => {
  it('新闻刷新失败保留上次成功数据并暴露错误', async () => {
    readMock.mockResolvedValueOnce({ data: [{ id: 'news-1', title: '上一条' }], error: null });
    await initNews();
    readMock.mockResolvedValueOnce({ data: null, error: new Error('news 500') });
    await initNews();
    expect(sortedNews.value).toEqual([{ id: 'news-1', title: '上一条' }]);
    expect(newsError.value).toBe('news 500');
  });

  it('活动刷新失败保留上次成功数据并暴露错误', async () => {
    readMock.mockResolvedValueOnce({
      data: [{ id: 'activity-1', title: '上一条', date: '2026-11-01' }],
      error: null,
    });
    await initActivities();
    readMock.mockResolvedValueOnce({ data: null, error: new Error('activities 500') });
    await initActivities();
    expect(activitiesData.value).toHaveLength(1);
    expect(sortedActivities.value).toHaveLength(1);
    expect(activitiesError.value).toBe('activities 500');
  });

  it('Profile 三个 tab 都有独立错误态与重试，不再落空态', () => {
    const code = source('src/views/Profile/ProfileMain.vue');
    expect(code).toMatch(
      /tabErrors\s*=\s*reactive\(\{[\s\S]*posts:[\s\S]*replies:[\s\S]*impressions:/,
    );
    expect(code).toContain('tabErrors.posts');
    expect(code).toContain('tabErrors.replies');
    expect(code).toContain('tabErrors.impressions');
    expect(code).toContain('加载失败，点击重试');
  });

  it('评论区分 loading/error/empty，真实总数下失败不显示暂无评论', () => {
    const code = source('src/views/PostDetail/components/CommentThread.vue');
    expect(code).toMatch(/error:\s*\{\s*type:\s*String/);
    expect(code).toContain("emit('retry')");
    expect(code).toMatch(/v-if="error"/);
    expect(code).toContain('评论加载失败');
    expect(code).toMatch(
      /v-else-if="\s*!error && !isLoading && comments.length === 0 && postCommentCount === 0\s*"/,
    );
  });

  it('报名区暴露错误态，活动筛选空态明确只描述往期', () => {
    const campaigns = source('src/composables/useCampaigns.js');
    expect(campaigns).toMatch(/const\s+error\s*=\s*ref/);
    expect(campaigns).toContain('error.value');
    const activities = source('src/views/activities/ActivitiesList.vue');
    expect(activities).toContain('往期活动无匹配');
    expect(activities).toContain('campaignError');
  });

  it('新闻详情 EmptyState 使用 action-text，搜索成员继续消费 strict 错误', () => {
    expect(source('src/views/Newsroom/NewsDetailPage.vue')).toContain('action-text=');
    expect(source('src/views/Newsroom/NewsDetailPage.vue')).not.toContain('action-label=');
    expect(source('src/views/Search/SearchPage.vue')).toContain('strict: true');
  });
});
