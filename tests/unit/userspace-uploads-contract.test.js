import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ref } from 'vue';
import { useUserSpaceCrop } from '../../src/views/user-center/UserSpace/composables/useUserSpaceCrop.js';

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
    for (const setter of [
      'setAvatarInputRef',
      'setProfileBackgroundInputRef',
      'setPointsCardInputRef',
    ]) {
      expect(mainSource).toContain(`="${setter}"`);
    }
    expect(mainSource).toContain('@crop-confirm="handleCropConfirm"');
    expect(mainSource).toContain(':crop-image-src="cropImageSrc"');
    expect(mainSource).toContain('@avatar-file-change="handleAvatarFileChange"');
  });

  it('函数 ref 赋值器把隐藏 input 写回 ref（点换头像 / 背景 / 积分卡面才有反应）', () => {
    const {
      avatarInputRef,
      profileBackgroundInputRef,
      pointsCardInputRef,
      setAvatarInputRef,
      setProfileBackgroundInputRef,
      setPointsCardInputRef,
    } = useUserSpaceCrop({ profileBackgroundUrl: ref('') });
    const avatarClick = vi.fn();
    const backgroundClick = vi.fn();
    const pointsCardClick = vi.fn();
    setAvatarInputRef({ click: avatarClick });
    setProfileBackgroundInputRef({ click: backgroundClick });
    setPointsCardInputRef({ click: pointsCardClick });
    avatarInputRef.value.click();
    profileBackgroundInputRef.value.click();
    pointsCardInputRef.value.click();
    expect(avatarClick).toHaveBeenCalledTimes(1);
    expect(backgroundClick).toHaveBeenCalledTimes(1);
    expect(pointsCardClick).toHaveBeenCalledTimes(1);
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
