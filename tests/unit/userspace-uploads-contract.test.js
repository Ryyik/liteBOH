import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const mainSource = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
const uploadsSource = read('src/views/user-center/UserSpace/composables/useUserSpaceUploads.js');

describe('useUserSpaceUploads 接线（2026-12-10 S0b）', () => {
  it('宿主不再自带裁剪/上传实现，只从 composable 解构', () => {
    expect(mainSource).toContain("from './composables/useUserSpaceUploads.js'");
    expect(mainSource).toMatch(/} = useUserSpaceUploads\(\{/);
    expect(mainSource).not.toContain('useUserSpaceCrop');
    expect(mainSource).not.toContain('useUserSpaceProfileMedia');
    expect(mainSource).not.toMatch(/const handleCropConfirm = async/);
    expect(mainSource).not.toContain('new FileReader()');
  });

  it('三个隐藏 input 与裁切浮层由壳承接（refs / 事件仍来自宿主 composable）', () => {
    for (const ref of ['avatarInputRef', 'profileBackgroundInputRef', 'pointsCardInputRef']) {
      expect(mainSource).toContain(`="${ref}"`);
    }
    expect(mainSource).toContain('@crop-confirm="handleCropConfirm"');
    expect(mainSource).toContain(':crop-image-src="cropImageSrc"');
    expect(mainSource).toContain('@avatar-file-change="handleAvatarFileChange"');
  });

  it('积分卡面复用模块级单例：登出时重置，不在宿主另起一份', () => {
    expect(uploadsSource).toContain('resetPointsCardState');
    expect(uploadsSource).toMatch(/if \(!loggedIn\) resetPointsCardState\(\)/);
    expect(mainSource).not.toContain('resetPointsCardState');
  });

  it('三档压缩参数不漂移（头像走 prepareAvatarUpload，背景 1800 / 卡面 1600 webp）', () => {
    expect(uploadsSource).toContain('prepareAvatarUpload(file)');
    expect(uploadsSource).toMatch(/maxWidthOrHeight: 1800/);
    expect(uploadsSource).toMatch(/maxWidthOrHeight: 1600/);
    expect(uploadsSource).toMatch(/fileType: 'image\/webp'/);
  });
});
