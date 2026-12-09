import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const readSource = (path) => readFileSync(resolve(import.meta.dirname, `../../${path}`), 'utf8');
const migration = readSource(
  'supabase/migrations/2026081601_points_card_public_id_and_delete_recovery.sql',
);
const userSpace = readSource('src/views/user-center/UserSpace/composables/usePointsCard.js');
const userSpaceCrop = readSource('src/views/user-center/UserSpace/composables/useUserSpaceCrop.js');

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
    const deletePreset =
      userSpace.match(
        /const deletePointsCardPreset = async \(presetId\) => \{[\s\S]*?\n  \};/,
      )?.[0] || '';
    expect(deletePreset.indexOf("supabase.rpc('delete_points_card_preset'")).toBeGreaterThan(-1);
    expect(deletePreset.indexOf("supabase.rpc('delete_points_card_preset'")).toBeLessThan(
      deletePreset.indexOf('void cleanupCloudinaryPointsCard'),
    );
  });

  it('uses a free-form crop frame for points card uploads', () => {
    // 空白宽容：prettier 会把三元拆行，只守卫「points-card 裁切框为自由比例（null）」语义
    // 2026-12-08 P3：裁切展示派生已抽到 useUserSpaceCrop，改读该文件。
    expect(userSpaceCrop).toMatch(/cropPurpose\.value === 'points-card'\s*\?\s*null\s*:\s*1/);
  });

  it('create/use RPC 已提交后 refresh 失败不得删除云端图或预设', async () => {
    const rpc = vi.fn(async (name) => {
      if (name === 'create_points_card_preset') return { data: { ok: true, preset }, error: null };
      if (name === 'use_points_card_preset') return { data: { ok: true }, error: null };
      throw new Error(`unexpected rollback RPC: ${name}`);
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
      supabase: { rpc },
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
    expect(rpc.mock.calls.some(([name]) => name === 'delete_points_card_preset')).toBe(false);
    expect(showAlert).not.toHaveBeenCalled();
    expect(pointsCardPresets.value).toEqual([preset]);
    expect(showTopNavStatus).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('刷新失败') }),
    );
  });

  it('应用预设 RPC 已提交后 refresh 失败仍保留成功态', async () => {
    const showTopNavStatus = vi.fn();
    const authStore = {
      userInfo: {},
      refreshCurrentUserProfile: async () => {
        throw new Error('refresh failed');
      },
    };
    const selectPreset = compileHandler('selectPointsCardPreset', {
      pointsCardPresets: ref([preset]),
      supabase: { rpc: async () => ({ data: { ok: true }, error: null }) },
      authStore,
      showTopNavStatus,
      logger: { warn: vi.fn() },
    });

    await expect(selectPreset(preset.id)).resolves.toBeUndefined();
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
    const redeem = compileHandler('redeemPointsCardCats', {
      isRedeemingPointsCardCats: ref(false),
      isPointsCardCatsUnlocked,
      setPointsCardSkin: vi.fn(),
      dialog: { confirm: async () => true },
      userInfo,
      supabase: {
        rpc: async () => ({
          data: { ok: true, already_unlocked: false, current_points: 7 },
          error: null,
        }),
      },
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
    expect(isPointsCardCatsUnlocked.value).toBe(true);
    expect(userInfo.value.points).toBe(7);
    expect(showAlert).not.toHaveBeenCalled();
    expect(showTopNavStatus).toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.stringContaining('刷新失败') }),
    );
  });
});
