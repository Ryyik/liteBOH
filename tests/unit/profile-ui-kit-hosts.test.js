import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (relPath) => squeezeSource(stripComments(scriptSection(read(relPath))));

describe('profile avatar crop host', () => {
  it('选图时先关闭编辑层，裁切结束后恢复编辑层', () => {
    const code = scriptOf('src/views/Profile/ProfileMain.vue');
    expect(code).toContain('const resumeEditAfterCrop = ref(false)');
    const chooser = code.slice(code.indexOf('const handleAvatarFileChange ='));
    expect(chooser.slice(0, chooser.indexOf('const handleCropConfirm ='))).toContain(
      'resumeEditAfterCrop.value = showEditModal.value',
    );
    expect(chooser.slice(0, chooser.indexOf('const handleCropConfirm ='))).toContain(
      'showEditModal.value = false',
    );
    const confirm = code.slice(code.indexOf('const handleCropConfirm ='));
    expect(confirm).toContain('finally {');
    expect(confirm).toContain('showCropModal.value = false');
    expect(confirm).toContain('showEditModal.value = resumeEditAfterCrop.value');
    expect(confirm).toContain('resumeEditAfterCrop.value = false');
    const whole = squeezeSource(read('src/views/Profile/ProfileMain.vue'));
    expect(whole).toContain('@update:visible="handleCropVisibilityChange"');
    expect(code).toContain('const handleCropVisibilityChange = (visible) => {');
  });
});
