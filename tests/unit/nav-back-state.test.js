/**
 * 5 个页面的「返回」判据接线守卫（Lane 6 B1）。
 *
 * 旧实现用 `window.history.length > 1` 当「有站内来路」，会把外链/新标签也当站内。
 * 现在统一复用 `utils/profile-return-state.js` 的 `isInternalHistoryBack(window.history.state?.back)`，
 * 并保持每页原有的兜底落点不变。本文件直接执行各页处理器，撤掉任一处的修复即红。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isInternalHistoryBack } from '../../src/utils/profile-return-state.js';
import { extractArrowFn, scriptSection, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

const PAGES = [
  {
    file: 'src/views/Search/SearchPage.vue',
    handler: 'goBack',
    fallback: { type: 'push', arg: '/forum' },
  },
  {
    file: 'src/views/NewYear/index.vue',
    handler: 'goBack',
    fallback: { type: 'push', arg: '/' },
  },
  {
    file: 'src/views/YearReview/index.vue',
    handler: 'goBack',
    fallback: { type: 'push', arg: '/' },
  },
  {
    file: 'src/views/Shop/BagPage.vue',
    handler: 'goBack',
    fallback: { type: 'push', arg: '/shop' },
  },
  {
    file: 'src/views/DataManagement/DataAdmin.vue',
    handler: 'goBackToList',
    fallback: {
      type: 'replace',
      arg: { path: '/admin/data-management', query: { tab: 'recordTab' } },
    },
  },
];

/* NewYear 的 goBack 是 `function` 声明（不是箭头常量），补一段括号配对提取。 */
const extractHandler = (source, name) => {
  const script = stripComments(scriptSection(source));
  try {
    return extractArrowFn(script, name);
  } catch {
    const match = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`).exec(script);
    if (!match) throw new Error(`找不到处理器 ${name}`);
    let depth = 0;
    for (let i = match.index; i < script.length; i += 1) {
      if (script[i] === '{') depth += 1;
      else if (script[i] === '}') {
        depth -= 1;
        if (depth === 0) return script.slice(match.index, i + 1);
      }
    }
    throw new Error(`${name} 的定义没有闭合`);
  }
};

const setup = (code, handler, historyBack) => {
  const router = { back: vi.fn(), push: vi.fn(), replace: vi.fn() };
  const windowObj = {
    history: { state: historyBack === undefined ? null : { back: historyBack } },
  };
  const recordTab = { value: 'recordTab' };
  const fn = new Function(
    'router',
    'window',
    'isInternalHistoryBack',
    'recordTab',
    `${code}\nreturn ${handler};`,
  )(router, windowObj, isInternalHistoryBack, recordTab);
  return { fn, router };
};

describe.each(PAGES)('$file 的 $handler 判据接线', ({ file, handler, fallback }) => {
  const source = read(file);
  const script = stripComments(scriptSection(source));
  const code = extractHandler(source, handler);

  it('复用 profile-return-state 的 isInternalHistoryBack，且不再用 history.length', () => {
    expect(script).toMatch(
      /import\s*\{[^}]*\bisInternalHistoryBack\b[^}]*\}\s*from\s*'@\/utils\/profile-return-state\.js'/,
    );
    expect(script).toContain('isInternalHistoryBack(window.history.state?.back)');
    expect(script).not.toMatch(/history\.length/);
    expect(code).not.toMatch(/history\.length/);
  });

  it.each(['/', '/search?q=vue', '/user-space?tab=community', '/forum/post/abc'])(
    '有站内来路 %j → router.back()',
    (historyBack) => {
      const { fn, router } = setup(code, handler, historyBack);
      fn();
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.push).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
    },
  );

  it.each([null, undefined, 'https://example.com', '//evil.com', ''])(
    '无站内来路 %j → 保持原兜底落点',
    (historyBack) => {
      const { fn, router } = setup(code, handler, historyBack);
      fn();
      expect(router.back).not.toHaveBeenCalled();
      expect(router[fallback.type]).toHaveBeenCalledWith(fallback.arg);
      const other = fallback.type === 'push' ? 'replace' : 'push';
      expect(router[other]).not.toHaveBeenCalled();
    },
  );
});

describe('DataAdmin.goBackToRecordList 独立逻辑未被改动', () => {
  const code = extractHandler(read('src/views/DataManagement/DataAdmin.vue'), 'goBackToRecordList');

  it('仍是一律 replace 回列表，不走 back / 站内来路判据', () => {
    expect(code).not.toContain('router.back');
    expect(code).not.toContain('isInternalHistoryBack');
    expect(code).toContain("path: '/admin/data-management'");
    expect(code).toContain('query: { tab: recordTab.value }');
  });
});
