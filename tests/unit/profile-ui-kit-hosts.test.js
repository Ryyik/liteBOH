import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';
import { readAvatarImage } from '@/utils/avatar-file-read.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (relPath) => squeezeSource(stripComments(scriptSection(read(relPath))));

/* 可注入的 FileReader 假件：只实现本仓用到的三个回调 + readAsDataURL。
   行为断言走**真实被调用的生产函数**（readAvatarImage），不是读源码。 */
const makeReader = (readImpl) => ({
  onload: null,
  onerror: null,
  onabort: null,
  readAsDataURL: readImpl,
});

describe('avatar file read handoff', () => {
  it('读取成功时交付 dataURL', async () => {
    const file = { name: 'avatar.png' };
    const reader = makeReader(function (received) {
      expect(received).toBe(file);
      this.onload({ target: { result: 'data:image/png;base64,AAA' } });
    });
    await expect(readAvatarImage(file, { createReader: () => reader })).resolves.toEqual({
      ok: true,
      dataUrl: 'data:image/png;base64,AAA',
    });
  });

  it('读取失败时交付 error 原因而不是抛错', async () => {
    const reader = makeReader(function () {
      this.onerror(new Event('error'));
    });
    await expect(readAvatarImage({}, { createReader: () => reader })).resolves.toEqual({
      ok: false,
      reason: 'error',
    });
  });

  it('读取被中止时交付 abort 原因（与失败区分开）', async () => {
    const reader = makeReader(function () {
      this.onabort(new Event('abort'));
    });
    await expect(readAvatarImage({}, { createReader: () => reader })).resolves.toEqual({
      ok: false,
      reason: 'abort',
    });
  });

  it('readAsDataURL 同步抛错也走失败出口', async () => {
    const reader = makeReader(() => {
      throw new Error('boom');
    });
    await expect(readAvatarImage({}, { createReader: () => reader })).resolves.toEqual({
      ok: false,
      reason: 'error',
    });
  });

  it('同一 reader 的迟发事件不会覆盖已交付结果', async () => {
    let reader;
    const promise = readAvatarImage(
      {},
      {
        createReader: () =>
          (reader = makeReader(function () {
            this.onload({ target: { result: 'data:first' } });
            this.onerror(new Event('error')); // 迟发：不得二次交付 / 不得抛错
          })),
      },
    );
    await expect(promise).resolves.toEqual({ ok: true, dataUrl: 'data:first' });
    expect(typeof reader.onload).toBe('function');
  });
});

describe('profile avatar crop host', () => {
  it('选图时先关闭编辑层，裁切结束后恢复编辑层', () => {
    const code = scriptOf('src/views/Profile/ProfileMain.vue');
    expect(code).toContain('const resumeEditAfterCrop = ref(false)');
    const chooserBody = code.slice(
      code.indexOf('const handleAvatarFileChange ='),
      code.indexOf('const handleCropVisibilityChange ='),
    );
    expect(chooserBody).toContain('resumeEditAfterCrop.value = showEditModal.value');
    expect(chooserBody).toContain('showEditModal.value = false');
    const confirm = code.slice(code.indexOf('const handleCropConfirm ='));
    expect(confirm).toContain('finally {');
    expect(confirm).toContain('restoreEditAfterAvatarRead()');
    const whole = squeezeSource(read('src/views/Profile/ProfileMain.vue'));
    expect(whole).toContain('@update:visible="handleCropVisibilityChange"');
    expect(code).toContain('const handleCropVisibilityChange = (visible) => {');
  });

  it('恢复编辑层的动作是幂等的：只有存在待恢复意图时才重开', () => {
    const code = scriptOf('src/views/Profile/ProfileMain.vue');
    const restore = code.slice(
      code.indexOf('const restoreEditAfterAvatarRead ='),
      code.indexOf('const handleAvatarFileChange ='),
    );
    expect(restore).toContain('showCropModal.value = false');
    expect(restore).toContain('if (!resumeEditAfterCrop.value) return');
    expect(restore).toContain('showEditModal.value = true');
    expect(restore).toContain('resumeEditAfterCrop.value = false');
    // 不能把「已消费掉的意图」再赋回去（那会让迟到的第二次收尾把编辑层重新关掉）
    expect(restore).not.toContain('showEditModal.value = resumeEditAfterCrop.value');
  });

  it('图片读取失败或中止时恢复编辑层并显示可读反馈', () => {
    const code = scriptOf('src/views/Profile/ProfileMain.vue');
    const chooser = code.slice(
      code.indexOf('const handleAvatarFileChange ='),
      code.indexOf('const handleCropVisibilityChange ='),
    );
    expect(chooser).toContain('readAvatarImage(file)');
    expect(chooser).toContain('result.reason ===');
    expect(chooser).toContain('restoreEditAfterAvatarRead()');
    expect(chooser).toContain("showAlert('error', '图片读取失败'");
    expect(chooser).toContain("showAlert('warning', '已取消读取图片'");
    expect(code).toContain('const restoreEditAfterAvatarRead = () => {');
  });
});

/* hero 档位水印（2026-12-20）：用户空间「我的」与个人空间共用一套 CSS（profile-base.css），
   但两个宿主各自渲染 <section class="profile-hero-panel">。接线丢了不会报错，只是水印悄悄消失
   —— 探针无专属覆盖，所以用源码守卫锁住 data-tier 绑定与三档水印规则。 */
describe('hero 档位水印接线（我的空间 / 个人空间）', () => {
  it('两个宿主的 hero 都绑 data-tier = tierCode（free 兜底，无档位不出水印）', () => {
    const want = squeezeSource(
      '<section class="profile-hero-panel" :data-tier="tierCode || \'free\'">',
    );
    for (const relPath of [
      'src/views/user-center/UserSpace/components/ProfileHomePanel.vue',
      'src/views/Profile/ProfileMain.vue',
    ]) {
      const tpl = read(relPath).split('<script')[0];
      expect(squeezeSource(tpl)).toContain(want);
    }
  });

  it('共用 profile-base.css 里三档水印规则齐备且压在内容层之下', () => {
    const css = read('src/views/user-center/UserSpace/styles/profile-base.css');
    for (const tier of ['pro', 'max', 'ultra']) {
      expect(css).toContain(
        `.profile-hero-panel[data-tier='${tier}'] .profile-identity-stack::after`,
      );
    }
    expect(css).toContain("content: 'PRO'");
    expect(css).toContain("content: 'MAX'");
    expect(css).toContain("content: 'ULTRA'");
    expect(css).toContain('isolation: isolate');
    expect(css).toMatch(/z-index:\s*-1/);
    // free 档不能有水印规则（否则未订阅用户也会挂上墨印）
    expect(css).not.toContain(
      ".profile-hero-panel[data-tier='free'] .profile-identity-stack::after",
    );
  });
});
