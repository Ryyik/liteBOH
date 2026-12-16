import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computed, reactive, ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import {
  extractArrowFn,
  extractComputed,
  flattenSource,
  scriptSection,
  squeezeSource,
  stripComments,
} from '../helpers/source.js';

/**
 * AvatarCropModal 的浮层壳接线与关闭语义（2026-12-16 迁 BohModal）。
 *
 * 本仓没有 jsdom / @vue/test-utils，组件挂不起来（见 tests/unit/scroll-stage.test.js）：
 *   · 行为：从 `<script setup>` 抽出 `requestClose` / `confirmCrop`，用依赖注入跑真实逻辑
 *     （loading / 导出中一律不关、不重复导出；confirm 仍发 blob 且带 outputType/Quality）；
 *   · 接线：Teleport / 滚锁 / 焦点陷阱 / role+aria / Esc 全归 BohModal，本组件不得再手写第二份；
 *     确认钮走 BohButton（可访问名称与 loading aria-busy 由组件提供）。
 */

const read = (path) => readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8');
const source = read('src/components/AvatarCropModal.vue');
const modalSource = read('src/components/ui/BohModal.vue');

const script = stripComments(scriptSection(source));
const code = () => squeezeSource(script);
const markup = () => flattenSource(stripComments(source));
const modalMarkup = () => flattenSource(stripComments(modalSource));
const flat = (snippet) => flattenSource(snippet);

const buildApi = ({ loading = false, outputType = 'image/webp', outputQuality = 0.92 } = {}) => {
  const props = reactive({ loading, outputType, outputQuality });
  const emit = vi.fn();
  const cropperRef = ref(null);
  const isExporting = ref(false);
  const isBusy = new Function(
    'computed',
    'props',
    'isExporting',
    `${extractComputed(script, 'isBusy')}\nreturn isBusy;`,
  )(computed, props, isExporting);
  const definitions = ['confirmCrop', 'requestClose']
    .map((name) => extractArrowFn(script, name))
    .join('\n');
  const api = new Function(
    'props',
    'emit',
    'cropperRef',
    'isExporting',
    'isBusy',
    `${definitions}\nreturn { confirmCrop, requestClose };`,
  )(props, emit, cropperRef, isExporting, isBusy);
  return { ...api, props, emit, cropperRef, isExporting, isBusy };
};

describe('AvatarCropModal · 关闭语义（行为）', () => {
  it('非 busy：先同步 visible，再发 cancel（与迁前两段式一致）', () => {
    const { requestClose, emit } = buildApi();
    requestClose();
    expect(emit.mock.calls).toEqual([['update:visible', false], ['cancel']]);
  });

  it('loading 时 Esc / 遮罩 / 关闭钮共用的 requestClose 一律不关（不丢半截上传）', () => {
    const { requestClose, emit } = buildApi({ loading: true });
    requestClose();
    expect(emit).not.toHaveBeenCalled();
  });

  it('导出窗口（toBlob 未回调）期间同样拦住关闭与重复导出', () => {
    const api = buildApi();
    let finish;
    const toBlob = vi.fn((callback) => {
      finish = callback;
    });
    const blob = { size: 128 };
    api.cropperRef.value = {
      getResult: vi.fn(() => ({ canvas: { toBlob } })),
    };

    api.confirmCrop();
    expect(api.isBusy.value).toBe(true);
    api.requestClose();
    api.confirmCrop(); // 第二次点击不得再触发 getResult
    expect(api.cropperRef.value.getResult).toHaveBeenCalledTimes(1);
    expect(api.emit).not.toHaveBeenCalled();

    finish(blob);
    expect(api.isExporting.value).toBe(false);
    expect(api.emit.mock.calls).toEqual([['confirm', blob]]);
  });

  it('confirmCrop 用 props 的 outputType / outputQuality 导出并吐出 blob', () => {
    const api = buildApi({ outputType: 'image/png', outputQuality: 0.5 });
    const blob = { size: 64 };
    const toBlob = vi.fn((callback) => callback(blob));
    api.cropperRef.value = {
      getResult: vi.fn(() => ({ canvas: { toBlob } })),
    };
    api.confirmCrop();
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png', 0.5);
    expect(api.emit.mock.calls).toEqual([['confirm', blob]]);
  });

  it('loading 时 confirmCrop 直接短路（不读 cropper、不发 confirm）', () => {
    const api = buildApi({ loading: true });
    const getResult = vi.fn(() => ({ canvas: { toBlob: vi.fn() } }));
    api.cropperRef.value = { getResult };
    api.confirmCrop();
    expect(getResult).not.toHaveBeenCalled();
    expect(api.emit).not.toHaveBeenCalled();
  });

  it('拿不到 canvas / blob 时不发 confirm（失败走 console.error）', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const noCanvas = buildApi();
      noCanvas.cropperRef.value = { getResult: () => ({ canvas: null }) };
      noCanvas.confirmCrop();
      expect(noCanvas.emit).not.toHaveBeenCalled();
      expect(noCanvas.isExporting.value).toBe(false);

      const noBlob = buildApi();
      noBlob.cropperRef.value = {
        getResult: () => ({ canvas: { toBlob: (callback) => callback(null) } }),
      };
      noBlob.confirmCrop();
      expect(noBlob.emit).not.toHaveBeenCalled();
      expect(noBlob.isExporting.value).toBe(false);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('AvatarCropModal · 浮层壳与可访问性接线（源码守卫）', () => {
  it('走 BohModal（Teleport / 滚锁 / 焦点陷阱 / Esc 归壳），不手写第二份浮层', () => {
    const flatMarkup = markup();
    expect(flatMarkup).toContain(flat('<BohModal'));
    expect(flatMarkup).toContain(flat(':model-value="visible"'));
    expect(flatMarkup).toContain(flat(':title="title"'));
    expect(flatMarkup).toContain(flat(':max-width="modalMaxWidth"'));
    expect(flatMarkup).toContain(flat('@close="requestClose"'));
    expect(code()).toContain(squeezeSource("import BohModal from '@/components/ui/BohModal.vue'"));

    // 手写壳的反向守卫：Teleport / 旧遮罩类 / 直写滚锁 / 第二份焦点陷阱与 Esc
    expect(flatMarkup).not.toContain(flat('<Teleport'));
    expect(flatMarkup).not.toContain(flat('glass-modal-overlay'));
    expect(flatMarkup).not.toContain(flat('glass-container-heavy'));
    expect(flatMarkup).not.toContain(flat('document.body.style.overflow'));
    expect(flatMarkup).not.toContain(flat('document.body.style.touchAction'));
    expect(flatMarkup).not.toContain(flat('@keydown.esc'));
    expect(code()).not.toContain('createDialogFocusTrapDirective');
    expect(code()).not.toContain('useBodyScrollLock');
  });

  it('dialog 语义由 BohModal 提供，标题就是 aria-label', () => {
    const flatModal = modalMarkup();
    expect(flatModal).toContain(flat('role="dialog"'));
    expect(flatModal).toContain(flat('aria-modal="true"'));
    expect(flatModal).toContain(flat(':aria-label="title || \'对话框\'"'));
    expect(flatModal).toContain(flat('aria-label="关闭"'));
  });

  it('确认钮走 BohButton：loading 绑 isBusy、重复点击阻断，可访问名称来自按钮文字', () => {
    const flatMarkup = markup();
    expect(flatMarkup).toContain(flat('<BohButton'));
    expect(flatMarkup).toContain(flat(':loading="isBusy"'));
    expect(flatMarkup).toContain(flat('@click="confirmCrop"'));
    expect(flatMarkup).toContain(flat("{{ isBusy ? '处理中...' : '确定' }}"));
    // loading 用 aria-busy + 点击闸门，不把焦点钉死在 disabled 上（避免焦点掉出弹层）
    expect(flatMarkup).not.toContain(flat(':disabled="isBusy"'));
  });

  it('公共 API 不变：props / emits 与迁前逐项一致', () => {
    const js = code();
    for (const prop of [
      'visible',
      'imageSrc',
      'loading',
      'title',
      'hint',
      'subHint',
      'aspectRatio',
      'shape',
      'outputType',
      'outputQuality',
    ]) {
      expect(js).toContain(prop);
    }
    expect(js).toContain(squeezeSource("defineEmits(['update:visible', 'confirm', 'cancel'])"));
    expect(js).toContain(squeezeSource("isWideCrop.value ? '760px' : '480px'"));
  });

  it('清掉死代码与噪声：无 console.log、无 !important、样式改读主题 token', () => {
    const full = stripComments(source);
    expect(full).not.toMatch(/console\.log\s*\(/);
    expect(full).not.toContain('!important');
    expect(full).not.toContain('@import');
    expect(full).toContain('var(--liquid-text-primary)');
    expect(full).toContain('var(--liquid-text-secondary)');
    expect(full).toContain('var(--boh-media-stage-bg)');
  });
});
