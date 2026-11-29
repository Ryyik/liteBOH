import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const source = readFileSync(
  resolve(import.meta.dirname, '../../src/views/user-center/Messages/index.vue'),
  'utf8',
);
const scriptOf = (text) => squeezeSource(stripComments(scriptSection(text)));
const templateOf = (text) => squeezeSource(text.slice(0, text.indexOf('<script setup>')));

describe('messages detail UX regressions', () => {
  it('查看原文先等待草稿确认，取消时不关闭详情或跳转', () => {
    const code = scriptOf(source);
    const start = code.indexOf('const viewOriginalPost =');
    const end = code.indexOf('const retryRejectedPostFromNotification =', start);
    const viewOriginal = code.slice(start, end);
    expect(viewOriginal).toMatch(/const viewOriginalPost = async \(\) =>/);
    expect(viewOriginal).toContain('await confirmDiscardReply()');
    expect(viewOriginal.indexOf('await confirmDiscardReply()')).toBeLessThan(
      viewOriginal.indexOf('closeDetail()'),
    );
    expect(viewOriginal.indexOf('await confirmDiscardReply()')).toBeLessThan(
      viewOriginal.indexOf('router.push('),
    );
    expect(viewOriginal).toMatch(/if \(!\(await confirmDiscardReply\(\)\)\) return;/);
  });

  it('详情打开时由 document 捕获 Teleport 下拉的 Tab', () => {
    const code = scriptOf(source);
    expect(code).toContain("document.addEventListener('keydown', trapDetailFocus)");
    expect(code).toContain("document.removeEventListener('keydown', trapDetailFocus)");
    expect(code).toContain('if (!panel || !selectedMessage.value || !showOverlay.value) return;');
    expect(templateOf(source)).toContain('@keydown.tab="trapDetailFocus"');
  });

  it('焦点陷阱把可见下拉面板纳入循环，而非只查询详情节点', () => {
    const code = scriptOf(source);
    const trap = code.slice(
      code.indexOf('const trapDetailFocus ='),
      code.indexOf('const closeDetail ='),
    );
    expect(trap).toContain('detailMoreOpen.value');
    expect(trap).toContain("'.boh-dropdown__panel'");
    expect(trap).toContain('document.querySelectorAll');
    expect(trap).toContain('panel.contains(document.activeElement)');
    expect(trap).toContain('dropdown.contains(document.activeElement)');
    expect(trap).toContain('event.preventDefault()');
    expect(trap).toContain('first.focus()');
    expect(trap).toContain('last.focus()');
  });
});
