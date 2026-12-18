// tests/unit/ai-card-builders.test.js
import { describe, it, expect } from 'vitest';
import {
  buildProductCard,
  buildProductCompareCard,
  buildNewsCard,
  buildActivityCard,
  buildForumPostCard,
} from '../../src/utils/ai/cards.ts';

describe('站内卡片 canonical 构建器', () => {
  it('商品卡字段来自 DB 行（价格分→整数，URL 固定 /shop）', () => {
    const c = buildProductCard({
      id: 7,
      title: '方块杯',
      category: '周边',
      description: 'x',
      image: 'https://img.example/a.png',
      stock: 3,
      points_cost: 500,
      rmb_price: 1990,
      payment_mode: 'both',
      is_purchasable: true,
    });
    expect(c).toMatchObject({
      kind: 'product',
      id: '7',
      title: '方块杯',
      pointsCost: 500,
      rmbPrice: 1990,
      stock: 3,
      url: '/shop',
    });
  });
  it('对比卡含维度列且每列长度等于 items 数', () => {
    const c = buildProductCompareCard([
      {
        id: 1,
        title: 'A',
        points_cost: 100,
        rmb_price: 1000,
        stock: 1,
        category: 'x',
        payment_mode: 'points',
        specifications: { 尺寸: '15cm' },
      },
      {
        id: 2,
        title: 'B',
        points_cost: 200,
        rmb_price: 2000,
        stock: 2,
        category: 'y',
        payment_mode: 'rmb',
        specifications: { 尺寸: '20cm' },
      },
    ]);
    expect(c.kind).toBe('product_compare');
    expect(c.items).toHaveLength(2);
    for (const dim of c.dimensions) expect(dim.values).toHaveLength(2);
    expect(c.dimensions.some((d) => d.key === 'price')).toBe(true);
  });
  it('新闻/活动/帖子链接与摘要', () => {
    expect(
      buildNewsCard({
        id: 3,
        title: '公告',
        excerpt: 'e',
        image: '',
        date: '2026-12-01',
        author: 'a',
        category: '新闻',
      }),
    ).toMatchObject({ kind: 'news', url: '/news/3', id: '3' });
    expect(
      buildActivityCard({ id: 5, title: '活动', image: '', date: '12-01', description: 'd' }),
    ).toMatchObject({ kind: 'activity', url: '/newsroom?tab=activities', id: '5' });
    const post = buildForumPostCard({
      id: 'p1',
      title: '帖',
      content: '<p>正文</p>',
      author_username: 'u',
      like_count: 3,
      comment_count: 2,
      created_at: '2026-12-01T00:00:00Z',
      tag: '日常',
      cover_image_url: '',
    });
    expect(post).toMatchObject({
      kind: 'forum_post',
      url: '/forum/post/p1',
      author: 'u',
      likeCount: 3,
      commentCount: 2,
    });
    expect(post.excerpt).not.toContain('<p>');
  });
});
