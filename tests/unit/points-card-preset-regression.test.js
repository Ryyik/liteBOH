import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const readSource = (path) => readFileSync(resolve(import.meta.dirname, `../../${path}`), 'utf8');
const migration = readSource(
  'supabase/migrations/2026081601_points_card_public_id_and_delete_recovery.sql',
);
const userSpace = readSource('src/views/user-center/UserSpace/composables/usePointsCard.js');
const userSpaceCrop = readSource('src/views/user-center/UserSpace/composables/useUserSpaceCrop.js');
const pointsCardApi = readSource('src/utils/api/points-card-api.js');

const compileHandler = (name, dependencies) => {
  const start = userSpace.indexOf(`const ${name} = async`);
  if (start < 0) throw new Error(`missing handler: ${name}`);
  // 大括号配对找函数结束：提取进 composable 后函数被缩进，不能再按「列 0 的 \n};」切。
  const braceStart = userSpace.indexOf('{', userSpace.indexOf('=>', start));
  let depth = 0;
  let end = braceStart;
  for (; end < userSpace.length; end += 1) {
    if (userSpace[end] === '{') depth += 1;
    else if (userSpace[end] === '}') {
      depth -= 1;
      if (depth === 0) {
        end += 1;
        break;
      }
    }
  }
  const source = `${userSpace.slice(start, end)};`;
  return new Function(...Object.keys(dependencies), `${source}\nreturn ${name};`)(
    ...Object.values(dependencies),
  );
};

const ref = (value) => ({ value });
const preset = {
  id: 'preset-1',
  imageUrl: 'https://cdn.example/card.png',
  imagePublicId: 'card-1',
};

describe('points card preset regressions', () => {
  it('keeps the full Cloudinary public_id when validating the URL suffix', () => {
    expect(migration).toContain('char_length(v_path) - char_length(v_ext)');
    expect(migration).not.toContain('char_length(v_path) - char_length(v_ext) - 1');
    expect(migration).toContain("concat('/', v_image_public_id)");
  });

  it('preserves asset ownership before deleting a preset record', () => {
    expect(migration.indexOf('insert into public.cloudinary_pending_uploads')).toBeGreaterThan(-1);
    expect(migration.indexOf('insert into public.cloudinary_pending_uploads')).toBeLessThan(
      migration.lastIndexOf('delete from public.points_card_presets'),
    );
  });

  it('removes the preset before starting non-blocking Cloudinary cleanup', () => {
    // RPC 已下沉到 points-card-api.js：RPC 名在 API 层，顺序断言仍看 composable 编排 —
    // 必须先删库记录（removePointsCardPreset）再清理 Cloudinary（void cleanupCloudinaryPointsCard）。
    expect(pointsCardApi).toContain("rpc('delete_points_card_preset'");
    const deletePreset =
      userSpace.match(
        /const deletePointsCardPreset = async \(presetId\) => \{[\s\S]*?\n  \};/,
      )?.[0] || '';
    const removeCall = deletePreset.indexOf('removePointsCardPreset(');
    expect(removeCall).toBeGreaterThan(-1);
    expect(removeCall).toBeLessThan(deletePreset.indexOf('void cleanupCloudinaryPointsCard'));
  });

  it('RPC/表访问收口在 points-card-api.js，usePointsCard 不直连 RPC', () => {
    for (const rpcName of [
      'get_points_card_preset_quota',
      'create_points_card_preset',
      'use_points_card_preset',
      'delete_points_card_preset',
      'redeem_points_card_cats',
    ]) {
      expect(pointsCardApi).toContain(`rpc('${rpcName}'`);
    }
    expect(userSpace).not.toContain('supabase.rpc');
  });

  it('uses a free-form crop frame for points card uploads', () => {
    // 空白宽容：prettier 会把三元拆行，只守卫「points-card 裁切框为自由比例（null）」语义
    // 2026-12-08 P3：裁切展示派生已抽到 useUserSpaceCrop，改读该文件。
    expect(userSpaceCrop).toMatch(/cropPurpose\.value === 'points-card'\s*\?\s*null\s*:\s*1/);
  });

  it('create/use RPC 已提交后 refresh 失败不得删除云端图或预设', async () => {
    const createPointsCardPreset = vi.fn(async () => ({
      data: { ok: true, preset },
      error: null,
    }));
    const applyPointsCardPreset = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const removePointsCardPreset = vi.fn(async () => {
      throw new Error('unexpected rollback RPC: delete_points_card_preset');
    });
    const cleanup = vi.fn();
    const showAlert = vi.fn();
    const showTopNavStatus = vi.fn();
    const pointsCardPresets = ref([]);
    const upload = compileHandler('uploadPointsCardFile', {
      isUploadingPointsCard: ref(false),
      loadPointsCardPresetQuota: async () => ({ canAdd: true, capacity: 3 }),
      showTopNavStatus,
      uploadImageToCloudinary: async () => ({
        url: preset.imageUrl,
        publicId: preset.imagePublicId,
      }),
      supabase: {},
      createPointsCardPreset,
      applyPointsCardPreset,
      removePointsCardPreset,
      normalizePointsCardPreset: (value) => value,
      markCloudinaryUploadsClaimed: async () => {},
      authStore: {
        userInfo: {},
        refreshCurrentUserProfile: async () => {
          throw new Error('refresh failed');
        },
      },
      pointsCardPresets,
      cleanupCloudinaryPointsCard: cleanup,
      showAlert,
      logger: { error: vi.fn() },
    });

    expect(await upload({ name: 'card.png' })).toBe(true);
    expect(cleanup).not.toHaveBeenCalled();
    expect(createPointsCardPreset).toHaveBeenCalledWith(
      { imageUrl: preset.imageUrl, imagePublicId: preset.imagePublicId },
      {},
    );
    expect(applyPointsCardPreset).toHaveBeenCalledWith(preset.id, {});
    expect(removePointsCardPreset).not.toHaveBeenCalled();
    expect(showAlert).not.toHaveBeenCalled();
    expect(pointsCardPresets.value).toEqual([preset]);
    expect(showTopNavStatus).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('刷新失败') }),
    );
  });

  it('应用预设 RPC 已提交后 refresh 失败仍保留成功态', async () => {
    const showTopNavStatus = vi.fn();
    const applyPointsCardPreset = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const authStore = {
      userInfo: {},
      refreshCurrentUserProfile: async () => {
        throw new Error('refresh failed');
      },
    };
    const selectPreset = compileHandler('selectPointsCardPreset', {
      pointsCardPresets: ref([preset]),
      supabase: {},
      applyPointsCardPreset,
      authStore,
      showTopNavStatus,
      logger: { warn: vi.fn() },
    });

    await expect(selectPreset(preset.id)).resolves.toBeUndefined();
    expect(applyPointsCardPreset).toHaveBeenCalledWith(preset.id, {});
    expect(authStore.userInfo).toMatchObject({
      pointsCardSkin: 'custom',
      pointsCardImageUrl: preset.imageUrl,
      pointsCardImagePublicId: preset.imagePublicId,
    });
    expect(showTopNavStatus).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('刷新失败') }),
    );
  });

  it('兑换 RPC 已提交后 refresh 失败不得进入兑换失败分支', async () => {
    const showAlert = vi.fn();
    const showTopNavStatus = vi.fn();
    const userInfo = ref({ points: 10 });
    const isPointsCardCatsUnlocked = ref(false);
    const redeemCatsPointsCard = vi.fn(async () => ({
      data: { ok: true, already_unlocked: false, current_points: 7 },
      error: null,
    }));
    const redeem = compileHandler('redeemPointsCardCats', {
      isRedeemingPointsCardCats: ref(false),
      isPointsCardCatsUnlocked,
      setPointsCardSkin: vi.fn(),
      dialog: { confirm: async () => true },
      userInfo,
      supabase: {},
      redeemCatsPointsCard,
      authStore: {
        userInfo,
        refreshCurrentUserProfile: async () => {
          throw new Error('refresh failed');
        },
      },
      userStats: { points: 10 },
      showTopNavStatus,
      showAlert,
      logger: { error: vi.fn(), warn: vi.fn() },
    });

    await expect(redeem()).resolves.toBeUndefined();
    expect(redeemCatsPointsCard).toHaveBeenCalledWith({});
    expect(isPointsCardCatsUnlocked.value).toBe(true);
    expect(userInfo.value.points).toBe(7);
    expect(showAlert).not.toHaveBeenCalled();
    expect(showTopNavStatus).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('刷新失败') }),
    );
  });

  it('无 active pinia 时 usePointsCard 可直接调用：共享状态与 resetPointsCardState 行为保持', async () => {
    const { usePointsCard } =
      await import('../../src/views/user-center/UserSpace/composables/usePointsCard.js');
    const args = {
      supabase: {},
      authStore: { userInfo: {} },
      userInfo: ref({}),
      userStats: {},
      dialog: { confirm: async () => false },
      showTopNavStatus: vi.fn(),
      showAlert: vi.fn(),
      logger: { error: vi.fn(), warn: vi.fn() },
    };
    const first = usePointsCard(args);
    const second = usePointsCard(args);

    first.isUploadingPointsCard.value = true;
    first.isRedeemingPointsCardCats.value = true;
    first.isPointsCardCatsUnlocked.value = true;
    first.pointsCardPresets.value = [preset];
    first.isPointsCardPresetsLoading.value = true;
    first.pointsCardPresetQuota.value = {
      capacity: 9,
      currentCount: 9,
      tierCode: 'pro',
      canAdd: false,
    };
    first.isPointsCardPresetQuotaLoading.value = true;

    // 两个实例仍共享同一份状态（原模块级单例语义）
    expect(second.isUploadingPointsCard.value).toBe(true);
    expect(second.pointsCardPresets.value).toEqual([preset]);

    second.resetPointsCardState();

    expect(first.isUploadingPointsCard.value).toBe(false);
    expect(first.isRedeemingPointsCardCats.value).toBe(false);
    expect(first.isPointsCardCatsUnlocked.value).toBe(false);
    expect(second.pointsCardPresets.value).toEqual([]);
    expect(second.isPointsCardPresetsLoading.value).toBe(false);
    expect(second.isPointsCardPresetQuotaLoading.value).toBe(false);
    expect(second.pointsCardPresetQuota.value).toEqual({
      capacity: 3,
      currentCount: 0,
      tierCode: 'free',
      canAdd: true,
    });
  });

  it('pinia 激活时状态归 usePointsCardStore（7 字段）且 resetPointsCardState 同步清空', async () => {
    const { createPinia, setActivePinia } = await import('pinia');
    const { usePointsCardStore, usePointsCardState } =
      await import('../../src/stores/points-card.js');
    setActivePinia(createPinia());
    const store = usePointsCardStore();
    expect(store.$id).toBe('pointsCard');

    const state = usePointsCardState();
    state.pointsCardPresets.value = [preset];
    state.isPointsCardCatsUnlocked.value = true;
    expect(store.pointsCardPresets).toEqual([preset]);
    expect(store.isPointsCardCatsUnlocked).toBe(true);

    state.resetPointsCardState();
    expect(store.pointsCardPresets).toEqual([]);
    expect(store.isPointsCardCatsUnlocked).toBe(false);
    expect(store.pointsCardPresetQuota).toEqual({
      capacity: 3,
      currentCount: 0,
      tierCode: 'free',
      canAdd: true,
    });
  });
});
