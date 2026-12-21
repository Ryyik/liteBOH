import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cloudMocks = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  authGetUserMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock('../../src/utils/supabase-client.js', () => ({
  supabase: {
    rpc: cloudMocks.rpcMock,
    auth: {
      getUser: cloudMocks.authGetUserMock,
    },
    from: cloudMocks.fromMock,
  },
}));

import { clearRequestCache } from '../../src/utils/request-core.js';
import { createMyCloudEntry, normalizeCloudEntryRow } from '../../src/utils/api/boh-cloud-api.js';

const USER_ID = '00ac36b4-6594-440f-a9c1-38b7bd47ee8b';

describe('boh-cloud-api', () => {
  beforeEach(() => {
    cloudMocks.rpcMock.mockReset();
    cloudMocks.authGetUserMock.mockReset();
    cloudMocks.fromMock.mockReset();
    clearRequestCache();
  });

  it('normalizes Cloud+ entry rows for gallery rendering', () => {
    const row = normalizeCloudEntryRow({
      id: 'entry-1',
      user_id: USER_ID,
      entry_date: '2026-12-18',
      title: '  海边  ',
      entry_type: 'image',
      visibility: 'private',
      content_text: '',
      content_blocks: [
        {
          type: 'image',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/cloud/a.jpg',
          alt: 'a',
          bytes: 2048,
        },
      ],
      cover_image_url: '',
      mood: '开心',
      source: 'forum',
      created_at: '2026-12-18T08:00:00Z',
      updated_at: '2026-12-18T08:00:00Z',
    });

    expect(row).toMatchObject({
      id: 'entry-1',
      userId: USER_ID,
      entryDate: '2026-12-18',
      title: '海边',
      entryType: 'image',
      visibility: 'private',
      mood: '开心',
      source: 'forum',
    });
    expect(row.coverImageUrl).toContain('/cloud/a.jpg');
    expect(row.contentBlocks[0]).toMatchObject({ type: 'image', bytes: 2048 });
  });

  it('rejects invalid user ids before touching Supabase', async () => {
    const result = await createMyCloudEntry('not-a-uuid', { contentText: 'hello' });

    expect(result.ok).toBe(false);
    expect(result.error?.message).toContain('请先登录');
    expect(cloudMocks.fromMock).not.toHaveBeenCalled();
  });

  it('rejects empty entries before insert', async () => {
    cloudMocks.authGetUserMock.mockResolvedValue({
      data: { user: { id: USER_ID } },
      error: null,
    });

    const result = await createMyCloudEntry(USER_ID, { contentText: '', contentBlocks: [] });

    expect(result.ok).toBe(false);
    expect(result.error?.message).toContain('至少添加文字或图片后再发布');
    expect(cloudMocks.fromMock).not.toHaveBeenCalled();
  });

  it('令牌分享链路已整体移除（API 与视图均无残留入口）', () => {
    const root = resolve(import.meta.dirname, '../..');
    const api = readFileSync(resolve(root, 'src/utils/api/boh-cloud-api.js'), 'utf8');
    expect(api).not.toMatch(
      /boh_cloud_share|share_token|normalizeCloudShare|ShareChannel|ShareViewers|ShareToken/,
    );

    const view = readFileSync(
      resolve(root, 'src/views/user-center/Cloud+/CloudPlusMain.vue'),
      'utf8',
    );
    for (const token of [
      "cloudTab === 'share'",
      "switchCloudTab('share')",
      'myShareChannel',
      'sharedChannel',
      '访问令牌',
      '令牌',
      'Share2',
    ]) {
      expect(view, `Cloud+ 视图不应再出现分享残留：${token}`).not.toContain(token);
    }
  });
});
