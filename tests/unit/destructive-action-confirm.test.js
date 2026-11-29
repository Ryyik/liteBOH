import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const userSpace = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
const account = read('src/views/Shop/ShopAccountPanel.vue');
const composer = read('src/views/Forum/components/PostComposer.vue');
const ref = (value) => ({ value });

const compileHandler = (source, name, dependencies) => {
  const start = source.indexOf(`const ${name} = async`);
  if (start < 0) throw new Error(`missing handler: ${name}`);
  const end = source.indexOf('\n};', start);
  const handler = source.slice(start, end + 3);
  return new Function(...Object.keys(dependencies), `${handler}\nreturn ${name};`)(
    ...Object.values(dependencies),
  );
};

describe('破坏性操作确认', () => {
  it('删除积分卡面前必须确认对象与后果', async () => {
    const rpc = vi.fn();
    const confirm = vi.fn(async () => false);
    const remove = compileHandler(userSpace, 'deletePointsCardPreset', {
      pointsCardPresets: ref([{ id: 'preset-1', imageUrl: 'https://cdn.example/card.png' }]),
      dialog: { confirm },
      confirmDialog: { confirm },
      supabase: { rpc },
      authStore: {},
      logger: { error: vi.fn() },
      showTopNavStatus: vi.fn(),
      loadPointsCardPresetQuota: async () => {},
      extractCloudinaryPublicIdFromUrl: () => '',
      cleanupCloudinaryPointsCard: async () => ({ ok: true }),
    });

    await remove('preset-1');

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('卡面'),
        message: expect.stringMatching(/无法恢复|不可恢复/),
        tone: 'danger',
      }),
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('商城删除地址前必须确认对象与后果', async () => {
    const rpc = vi.fn();
    const confirm = vi.fn(async () => false);
    const remove = compileHandler(account, 'deleteAddress', {
      saving: ref(false),
      dialog: { confirm },
      confirmDialog: confirm,
      addresses: ref([{ id: 'addr-1', recipient: '张三', detail: '星湖街 1 号' }]),
      supabase: { rpc },
      loadAddresses: async () => {},
      showToast: vi.fn(),
      logger: { error: vi.fn(), warn: vi.fn() },
    });

    await remove({ id: 'addr-1', recipient: '张三', detail: '星湖街 1 号' });

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('地址'),
        message: expect.stringMatching(/张三[\s\S]*星湖街/),
        tone: 'danger',
      }),
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('发帖器清空图片先说明数量与保留策略，确认后才 emit', () => {
    expect(composer).toContain('@click="requestClearImages"');
    expect(composer).not.toContain('@click="emit(\'clear-images\', { cleanup: true })"');
    expect(composer).toContain('const requestClearImages = async () =>');
    expect(composer).toMatch(/标题、正文和图文配文会保留/);
    expect(composer).toMatch(/无法恢复|不可撤销/);
  });
});
