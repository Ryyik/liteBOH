import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const source = readFileSync(
  resolve(import.meta.dirname, '../../src/views/user-center/Messages/index.vue'),
  'utf8',
);
/* 2026-12-12 壳拆分：逻辑已搬进 useMessagesCenter.js —— 脚本断言读两份之和，
   模板断言仍只看 index.vue。 */
const logicSource = readFileSync(
  resolve(
    import.meta.dirname,
    '../../src/views/user-center/Messages/composables/useMessagesCenter.js',
  ),
  'utf8',
);
const dropdownSource = readFileSync(
  resolve(import.meta.dirname, '../../src/components/ui/BohDropdown.vue'),
  'utf8',
);
const scriptOf = (text) => squeezeSource(stripComments(scriptSection(text)));
const shellScript = squeezeSource(stripComments(scriptSection(source) + '\n' + logicSource));
const templateOf = (text) => squeezeSource(text.slice(0, text.indexOf('<script setup>')));

describe('messages detail UX regressions', () => {
  it('查看原文先等待草稿确认，取消时不关闭详情或跳转', () => {
    const code = shellScript;
    const start = code.indexOf('const viewOriginalPost =');
    const end = code.indexOf('const retryRejectedPostFromNotification =', start);
    const viewOriginal = code.slice(start, end);
    expect(viewOriginal).toMatch(/const viewOriginalPost = async \(\) =>/);
    expect(viewOriginal).toContain('await confirmDiscardReply()');
    // 2026-12-12：跳转必须立即关闭（immediate），否则竖屏离场动画会把遮罩留在新页面
    expect(viewOriginal.indexOf('await confirmDiscardReply()')).toBeLessThan(
      viewOriginal.indexOf('closeDetail('),
    );
    expect(viewOriginal).toMatch(/closeDetail\(\{\s*immediate:\s*true\s*\}\)/);
    expect(viewOriginal.indexOf('await confirmDiscardReply()')).toBeLessThan(
      viewOriginal.indexOf('router.push('),
    );
    expect(viewOriginal).toMatch(/if \(!\(await confirmDiscardReply\(\)\)\) return;/);
  });

  it('详情打开时由 document 捕获 Teleport 下拉的 Tab', () => {
    const code = shellScript;
    expect(code).toContain("document.addEventListener('keydown', trapDetailFocus)");
    expect(code).toContain("document.removeEventListener('keydown', trapDetailFocus)");
    expect(code).toContain('if (!panel || !selectedMessage.value || !showOverlay.value) return;');
    expect(templateOf(source)).toContain('@keydown.tab="trapDetailFocus"');
  });

  it('BohDropdown 暴露本实例面板 ref，供外层模态限定焦点范围', () => {
    const code = scriptOf(dropdownSource);
    expect(code).toContain('const panelRef = ref(null)');
    expect(code).toMatch(/defineExpose\(\{[^}]*\bpanelRef\b/s);
  });

  it('焦点陷阱只绑定详情更多下拉实例，不扫描页面其他下拉', () => {
    const code = shellScript;
    const template = templateOf(source);
    expect(code).toContain('const detailMoreDropdownRef = ref(null)');
    expect(template).toMatch(/<BohDropdown[^>]*\bref="detailMoreDropdownRef"[^>]*>/s);
    const trap = code.slice(
      code.indexOf('const trapDetailFocus ='),
      code.indexOf('const closeDetail ='),
    );
    expect(trap).toContain('detailMoreOpen.value');
    expect(trap).toContain("event.key !== 'Tab' || event.defaultPrevented");
    expect(trap).toContain('detailMoreDropdownRef.value?.panelRef');
    expect(trap).not.toContain('document.querySelectorAll');
    expect(trap).not.toContain("'.boh-dropdown__panel'");
    expect(trap).toContain('panel.contains(document.activeElement)');
    expect(trap).toContain('dropdown.contains(document.activeElement)');
    expect(trap).toContain('detailFocusables');
    expect(trap).toContain('dropdownFocusables');
    expect(trap).toContain('event.preventDefault()');
    expect(trap).toContain('first.focus()');
    expect(trap).toContain('last.focus()');
  });
});
