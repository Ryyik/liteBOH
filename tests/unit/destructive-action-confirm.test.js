import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const userSpace = read('src/views/user-center/UserSpace/composables/usePointsCard.js');
const account = read('src/views/Shop/ShopAccountPanel.vue');
const composer = read('src/views/Forum/components/PostComposer.vue');
const ref = (value) => ({ value });

const compileHandler = (source, name, dependencies) => {
  const start = source.indexOf(`const ${name} = async`);
  if (start < 0) throw new Error(`missing handler: ${name}`);
  // 大括号配对找结束：deletePointsCardPreset 已抽进 composable（被缩进），不能再按列 0 的 \n}; 切。
  const braceStart = source.indexOf('{', source.indexOf('=>', start));
  let depth = 0;
  let end = braceStart;
  for (; end < source.length; end += 1) {
    if (source[end] === '{') depth += 1;
    else if (source[end] === '}') {
      depth -= 1;
      if (depth === 0) {
        end += 1;
        break;
      }
    }
  }
  const handler = `${source.slice(start, end)};`;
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

  it('预设删除确认能区分具体对象（序号 + 当前使用状态）', async () => {
    const confirm = vi.fn(async () => false);
    const presets = [
      { id: 'p1', imageUrl: 'u1', imagePublicId: 'pub1' },
      { id: 'p2', imageUrl: 'u2', imagePublicId: 'pub2' },
    ];
    const remove = compileHandler(userSpace, 'deletePointsCardPreset', {
      pointsCardPresets: ref(presets),
      dialog: { confirm },
      confirmDialog: { confirm },
      supabase: { rpc: vi.fn() },
      authStore: {
        userInfo: {
          pointsCardSkin: 'custom',
          pointsCardImagePublicId: 'pub2',
          pointsCardImageUrl: 'u2',
        },
      },
      logger: { error: vi.fn(), warn: vi.fn() },
      showTopNavStatus: vi.fn(),
      loadPointsCardPresetQuota: async () => {},
      extractCloudinaryPublicIdFromUrl: () => '',
      cleanupCloudinaryPointsCard: async () => ({ ok: true }),
    });

    await remove('p2');

    const message = confirm.mock.calls[0]?.[0]?.message || '';
    // 序号：能分辨删的是第几张（不是「这张」这种无法定位的说法）
    expect(message).toMatch(/第\s*2\s*张/);
    // 当前使用状态：按对象身份识别（publicId 命中，而不是同名/同图误判）
    expect(message).toMatch(/当前使用中/);
    // 非当前的那张不能被标成当前使用中
    expect(message).not.toMatch(/第\s*1\s*张[^\n]*当前使用中/);
  });

  it('确认后按对象 id 精确删除，不会串项', async () => {
    // 2026-12-22：RPC 已下沉到 points-card-api.js，handler 改为调用 removePointsCardPreset(presetId, supabase)
    const removePointsCardPreset = vi.fn(async () => ({
      data: { ok: true, was_current: false },
      error: null,
    }));
    const confirm = vi.fn(async () => true);
    const presets = [
      { id: 'p1', imageUrl: 'u1', imagePublicId: 'pub1' },
      { id: 'p2', imageUrl: 'u2', imagePublicId: 'pub2' },
    ];
    const remove = compileHandler(userSpace, 'deletePointsCardPreset', {
      pointsCardPresets: ref(presets),
      dialog: { confirm },
      confirmDialog: { confirm },
      supabase: {},
      removePointsCardPreset,
      authStore: { userInfo: {}, refreshCurrentUserProfile: async () => {} },
      logger: { error: vi.fn(), warn: vi.fn() },
      showTopNavStatus: vi.fn(),
      loadPointsCardPresetQuota: async () => {},
      extractCloudinaryPublicIdFromUrl: () => '',
      cleanupCloudinaryPointsCard: async () => ({ ok: true }),
    });

    await remove('p2');

    expect(removePointsCardPreset).toHaveBeenCalledWith('p2', expect.anything());
    // p1 不受影响（按 id，而不是同名/同图）
    expect(presets.some((p) => p.id === 'p1')).toBe(true);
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

  it('商城删除地址：取消确认时不删除，确认后才按 id 删除', async () => {
    const eq = vi.fn(async () => ({ error: null }));
    const del = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ delete: del }));
    const loadAddresses = vi.fn(async () => {});

    const cancelConfirmed = vi.fn(async () => false);
    const remove1 = compileHandler(account, 'deleteAddress', {
      saving: ref(false),
      dialog: { confirm: cancelConfirmed },
      confirmDialog: cancelConfirmed,
      addresses: ref([]),
      supabase: { from },
      loadAddresses,
      showToast: vi.fn(),
      logger: { error: vi.fn(), warn: vi.fn() },
    });
    await remove1({ id: 'addr-1', recipient: '张三', detail: '星湖街 1 号' });
    expect(from).not.toHaveBeenCalled();

    const okConfirmed = vi.fn(async () => true);
    const remove2 = compileHandler(account, 'deleteAddress', {
      saving: ref(false),
      dialog: { confirm: okConfirmed },
      confirmDialog: okConfirmed,
      addresses: ref([]),
      supabase: { from },
      loadAddresses,
      showToast: vi.fn(),
      logger: { error: vi.fn(), warn: vi.fn() },
    });
    await remove2({ id: 'addr-1', recipient: '张三', detail: '星湖街 1 号' });
    expect(from).toHaveBeenCalledWith('user_addresses');
    expect(eq).toHaveBeenCalledWith('id', 'addr-1');
  });

  it('发帖器清空图片先说明数量与保留策略，确认后才 emit', () => {
    expect(composer).toContain('@click="requestClearImages"');
    expect(composer).not.toContain('@click="emit(\'clear-images\', { cleanup: true })"');
    expect(composer).toContain('const requestClearImages = async () =>');
    // 保留标题与正文；影集/图文已移除，不再存在逐图配文
    expect(composer).toMatch(/标题和正文会保留/);
    expect(composer).not.toMatch(/图文配文/);
    expect(composer).toMatch(/无法恢复|不可撤销/);
  });
});
