import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * UserSpace 图片上传链的「编排」单元测试（mock 全部外部依赖，零副作用）。
 *
 * 目的（P3 上传链抽取前的验证 harness）：把 uploadProfileBackgroundFile / uploadToSupabase
 * 从 UserSpaceMain 源码里抠出来、配假依赖跑，锁死「上传→写库→清旧图→提示 / 失败补偿」的编排。
 * 以后把这两个函数搬进 composable 时，只要这套断言仍绿 = 行为没被抽坏。
 *
 * ⚠️ 为什么不用真会话点上传来验：那会**真改用户真实头像/背景**（账号副作用），不可接受。
 */

const SRC = readFileSync(
  resolve(
    import.meta.dirname,
    '../../src/views/user-center/UserSpace/composables/useUserSpaceProfileMedia.js',
  ),
  'utf8',
);

const ref = (value) => ({ value });

/** 从源码里按大括号配对抠出一个 `const NAME = async (file) => { ... };` 定义。 */
function extractAsyncFn(src, name) {
  const start = src.indexOf(`const ${name} = async`);
  if (start < 0) throw new Error(`missing ${name}`);
  const braceStart = src.indexOf('{', src.indexOf('=>', start));
  let depth = 0;
  let i = braceStart;
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        i += 1;
        break;
      }
    }
  }
  return `${src.slice(start, i)};`;
}

const compile = (name, deps) => {
  const body = `${extractAsyncFn(SRC, name)}\nreturn ${name};`;

  return new Function(...Object.keys(deps), body)(...Object.values(deps));
};

describe('UserSpace 图片上传编排（harness）', () => {
  it('背景上传成功：写库 + 清旧图 + 成功提示 + 复位上传态', async () => {
    const updateUserProfile = vi.fn(async () => ({ success: true }));
    const cleanup = vi.fn(async () => ({ ok: true }));
    const showAlert = vi.fn();
    const showTopNavStatus = vi.fn();
    const isUploadingProfileBackground = ref(false);

    const upload = compile('uploadProfileBackgroundFile', {
      profileBackgroundUrl: ref('https://old/bg.jpg'),
      profileBackgroundPublicId: ref('old-pid'),
      isUploadingProfileBackground,
      uploadImageToCloudinary: async () => ({ url: 'https://new/bg.jpg', publicId: 'new-pid' }),
      authStore: { updateUserProfile },
      extractCloudinaryPublicIdFromUrl: () => '',
      cleanupCloudinaryProfileBackground: cleanup,
      logger: { warn: vi.fn(), error: vi.fn() },
      showAlert,
      showTopNavStatus,
    });

    await expect(upload({ name: 'bg.png' })).resolves.toBe(true);
    expect(updateUserProfile).toHaveBeenCalledWith({
      profile_background_url: 'https://new/bg.jpg',
      profile_background_public_id: 'new-pid',
    });
    // 旧图被清、以「旧 publicId + 旧 url」为参
    expect(cleanup).toHaveBeenCalledWith('old-pid', 'https://old/bg.jpg');
    expect(showTopNavStatus).toHaveBeenCalledWith(expect.objectContaining({ title: '背景已更新' }));
    expect(showAlert).not.toHaveBeenCalled();
    expect(isUploadingProfileBackground.value).toBe(false);
  });

  it('背景上传写库失败：返回 false + 清掉刚传的新图 + 错误提示', async () => {
    const cleanup = vi.fn(async () => ({ ok: true }));
    const showAlert = vi.fn();

    const upload = compile('uploadProfileBackgroundFile', {
      profileBackgroundUrl: ref('https://old/bg.jpg'),
      profileBackgroundPublicId: ref('old-pid'),
      isUploadingProfileBackground: ref(false),
      uploadImageToCloudinary: async () => ({ url: 'https://new/bg.jpg', publicId: 'new-pid' }),
      authStore: { updateUserProfile: async () => ({ success: false, message: 'nope' }) },
      extractCloudinaryPublicIdFromUrl: () => '',
      cleanupCloudinaryProfileBackground: cleanup,
      logger: { warn: vi.fn(), error: vi.fn() },
      showAlert,
      showTopNavStatus: vi.fn(),
    });

    await expect(upload({ name: 'bg.png' })).resolves.toBe(false);
    // 未保存的新图要被清（以新 publicId 为参）
    expect(cleanup).toHaveBeenCalledWith('new-pid', 'https://new/bg.jpg');
    expect(showAlert).toHaveBeenCalledWith('error', '上传失败', expect.any(String));
  });

  it('头像上传成功：传文件 + 写头像 + 清旧头像 + 成功提示', async () => {
    const updateProfileAvatar = vi.fn(async () => {});
    const removeAvatarByUrl = vi.fn(async () => null);
    const updateUserProfile = vi.fn(async () => ({ success: true }));
    const showTopNavStatus = vi.fn();

    const upload = compile('uploadToSupabase', {
      supabase: { auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } },
      showAlert: vi.fn(),
      avatarUrl: ref('https://old/av.jpg'),
      uploadAvatarFile: async () => ({ url: 'https://new/av.jpg', filePath: 'path/new' }),
      updateProfileAvatar,
      removeAvatarByUrl,
      logger: { warn: vi.fn(), error: vi.fn() },
      authStore: { updateUserProfile },
      showTopNavStatus,
    });

    await expect(upload({ name: 'av.png' })).resolves.toBeUndefined();
    expect(updateProfileAvatar).toHaveBeenCalledWith('u1', 'https://new/av.jpg');
    expect(removeAvatarByUrl).toHaveBeenCalledWith('https://old/av.jpg', { exclude: 'path/new' });
    expect(updateUserProfile).toHaveBeenCalledWith({ avatar_url: 'https://new/av.jpg' });
    expect(showTopNavStatus).toHaveBeenCalledWith(expect.objectContaining({ title: '头像已更新' }));
  });

  it('头像上传未登录：不传文件、提示请先登录', async () => {
    const showAlert = vi.fn();
    const uploadAvatarFile = vi.fn();

    const upload = compile('uploadToSupabase', {
      supabase: { auth: { getUser: async () => ({ data: { user: null } }) } },
      showAlert,
      avatarUrl: ref(''),
      uploadAvatarFile,
      updateProfileAvatar: vi.fn(),
      removeAvatarByUrl: vi.fn(),
      logger: { warn: vi.fn(), error: vi.fn() },
      authStore: { updateUserProfile: vi.fn() },
      showTopNavStatus: vi.fn(),
    });

    await expect(upload({ name: 'av.png' })).resolves.toBeUndefined();
    expect(uploadAvatarFile).not.toHaveBeenCalled();
    expect(showAlert).toHaveBeenCalledWith('error', '上传失败', '请先登录');
  });
});
