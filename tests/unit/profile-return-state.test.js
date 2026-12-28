import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  isInternalHistoryBack,
  isSearchHistoryBack,
  resolveProfileBack,
} from '../../src/utils/profile-return-state.js';
import {
  extractArrowFn,
  extractComputed,
  scriptSection,
  stripComments,
} from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

const COMMUNITY_FALLBACK = { type: 'replace', path: '/user-space', query: { tab: 'community' } };
const FORUM_FALLBACK = { type: 'replace', path: '/forum', query: {} };
/* goBack 里 router.replace 只拿得到 { path, query }（不含 type）。 */
const COMMUNITY_LOCATION = { path: '/user-space', query: { tab: 'community' } };
const FORUM_LOCATION = { path: '/forum', query: {} };

describe('isInternalHistoryBack（站内来路判据）', () => {
  it.each([
    ['/', true],
    ['/search?q=vue', true],
    ['/user-space?tab=community&view=members', true],
    ['/?view=members', true],
    ['/profile/alice?from=profile', true],
    ['/forum/post/abc', true],
    ['  /search?q=vue  ', true],
  ])('站内 fullPath %j → true', (value, expected) => {
    expect(isInternalHistoryBack(value)).toBe(expected);
  });

  it.each([
    ['https://example.com/search'],
    ['http://example.com'],
    ['javascript:alert(1)'],
    ['//evil.com'],
    ['//evil.com/search?q=x'],
    ['/\\evil.com'],
    [''],
    ['   '],
    ['search'],
    ['/user space'],
    ['/user-space?tab=community\nfoo'],
  ])('外部 URL / 协议相对 / 空白 / 空值 %j → false', (value) => {
    expect(isInternalHistoryBack(value)).toBe(false);
  });

  it.each([[null], [undefined], [0], [123], [{}], [['/search']]])(
    '非字符串 %j → false',
    (value) => {
      expect(isInternalHistoryBack(value)).toBe(false);
    },
  );

  it.each([
    ['/undefined'],
    ['/profile/undefined'],
    ['/profile/null?from=community'],
    ['/NaN'],
    ['/profile/[object Object]'],
    ['/undefined/'],
  ])('模板拼错留下的异常段 %j → false', (value) => {
    expect(isInternalHistoryBack(value)).toBe(false);
  });

  it('query 里出现 undefined 字样不误伤（只看 pathname）', () => {
    expect(isInternalHistoryBack('/search?q=undefined')).toBe(true);
    expect(isInternalHistoryBack('/profile/alice?from=community&note=null')).toBe(true);
  });
});

describe('isSearchHistoryBack（搜索页来路判据）', () => {
  it.each([
    ['/search'],
    ['/search?q=vue'],
    ['/search/'],
    ['/search/results?q=vue'],
    ['/search?q=vue#top'],
  ])('搜索页 %j → true', (value) => {
    expect(isSearchHistoryBack(value)).toBe(true);
  });

  it.each([
    ['/searching'],
    ['/search-2'],
    ['/search2'],
    ['/user-space/search?q=vue'],
    ['https://evil.com/search'],
    ['//evil.com/search'],
    ['/undefined'],
    [''],
    [null],
  ])('%j → false', (value) => {
    expect(isSearchHistoryBack(value)).toBe(false);
  });

  it('/searching 是站内路径但不是搜索页', () => {
    expect(isInternalHistoryBack('/searching')).toBe(true);
    expect(isSearchHistoryBack('/searching')).toBe(false);
  });
});

describe('resolveProfileBack · from=search', () => {
  it('上一条是搜索页（带 q）→ back', () => {
    expect(resolveProfileBack({ from: 'search', q: 'vue', historyBack: '/search?q=vue' })).toEqual({
      type: 'back',
    });
    expect(resolveProfileBack({ from: 'search', historyBack: '/search' })).toEqual({
      type: 'back',
    });
    expect(resolveProfileBack({ from: 'search', historyBack: '/search?q=vue#top' })).toEqual({
      type: 'back',
    });
  });

  it('上一条是 /searching 之类非搜索页 → replace 搜索页（不 back）', () => {
    expect(resolveProfileBack({ from: 'search', q: 'vue', historyBack: '/searching' })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
  });

  it('上一条是别的站内页（不是搜索页）→ replace 搜索页并保留 q', () => {
    expect(
      resolveProfileBack({ from: 'search', q: 'vue', historyBack: '/user-space?tab=community' }),
    ).toEqual({ type: 'replace', path: '/search', query: { q: 'vue' } });
  });

  it('无站内来路（直链/刷新后）→ replace 搜索页并保留 q', () => {
    expect(resolveProfileBack({ from: 'search', q: 'vue', historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
    expect(resolveProfileBack({ from: 'search', q: 'vue', historyBack: undefined })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
    expect(resolveProfileBack({ from: 'search', q: 'vue', historyBack: '' })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
  });

  it.each([
    ['https://example.com/search?q=vue'],
    ['//evil.com/search'],
    ['/undefined'],
    ['/\\evil.com'],
  ])('脏来路 %j → replace 搜索页并保留 q', (historyBack) => {
    expect(resolveProfileBack({ from: 'search', q: 'vue', historyBack })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
  });

  it('无 q / q 为空或纯空白 → replace /search 不带 query', () => {
    expect(resolveProfileBack({ from: 'search', historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: {},
    });
    expect(resolveProfileBack({ from: 'search', q: '', historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: {},
    });
    expect(resolveProfileBack({ from: 'search', q: '   ', historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: {},
    });
    expect(resolveProfileBack({ from: 'search', q: null, historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: {},
    });
  });

  it('q 去除首尾空白；数组形态取第一项', () => {
    expect(resolveProfileBack({ from: 'search', q: '  vue  ', historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
    expect(resolveProfileBack({ from: 'search', q: ['vue', 'react'], historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
    expect(resolveProfileBack({ from: 'search', q: ['  ', 'vue'], historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: {},
    });
  });

  it('query 里的 from 为数组或带空白时仍按搜索来路处理', () => {
    expect(
      resolveProfileBack({ from: ['search'], q: 'vue', historyBack: '/search?q=vue' }),
    ).toEqual({ type: 'back' });
    expect(resolveProfileBack({ from: ' search ', q: 'vue', historyBack: null })).toEqual({
      type: 'replace',
      path: '/search',
      query: { q: 'vue' },
    });
  });
});

describe('resolveProfileBack · community / forum / profile / post-detail / 空', () => {
  it('community 有站内来路（首页/空间成员页）→ back，不硬编码回 /user-space', () => {
    expect(
      resolveProfileBack({
        from: 'community',
        historyBack: '/user-space?tab=community&view=members',
      }),
    ).toEqual({ type: 'back' });
    expect(resolveProfileBack({ from: 'community', historyBack: '/?view=members' })).toEqual({
      type: 'back',
    });
    expect(
      resolveProfileBack({
        from: 'community',
        historyBack: '/user-space?tab=community&view=members&scroll=420',
      }),
    ).toEqual({ type: 'back' });
  });

  it('community 无站内来路 → replace /user-space?tab=community', () => {
    expect(resolveProfileBack({ from: 'community', historyBack: null })).toEqual(
      COMMUNITY_FALLBACK,
    );
    expect(resolveProfileBack({ from: 'community', historyBack: '' })).toEqual(COMMUNITY_FALLBACK);
    expect(resolveProfileBack({ from: 'community', historyBack: 'https://example.com' })).toEqual(
      COMMUNITY_FALLBACK,
    );
    expect(resolveProfileBack({ from: 'community', historyBack: '//evil.com' })).toEqual(
      COMMUNITY_FALLBACK,
    );
    expect(resolveProfileBack({ from: 'community', historyBack: '/undefined' })).toEqual(
      COMMUNITY_FALLBACK,
    );
  });

  it('forum 有站内来路（论坛各 view / 宿主）→ back，不 push /forum 丢 view', () => {
    expect(resolveProfileBack({ from: 'forum', historyBack: '/?view=latest' })).toEqual({
      type: 'back',
    });
    expect(resolveProfileBack({ from: 'forum', historyBack: '/user-space?tab=community' })).toEqual(
      { type: 'back' },
    );
    expect(
      resolveProfileBack({ from: 'forum', historyBack: '/forum?view=hot&section=tech' }),
    ).toEqual({ type: 'back' });
  });

  it('forum 无站内来路 → replace /forum（沿用原兜底）', () => {
    expect(resolveProfileBack({ from: 'forum', historyBack: null })).toEqual(FORUM_FALLBACK);
    expect(resolveProfileBack({ from: 'forum', historyBack: undefined })).toEqual(FORUM_FALLBACK);
    expect(resolveProfileBack({ from: 'forum', historyBack: 'https://example.com/forum' })).toEqual(
      FORUM_FALLBACK,
    );
    expect(resolveProfileBack({ from: 'forum', historyBack: '//evil.com' })).toEqual(
      FORUM_FALLBACK,
    );
  });

  it('profile（链式进他人空间）有来路 → back；无来路 → 兜底 /user-space?tab=community', () => {
    expect(resolveProfileBack({ from: 'profile', historyBack: '/profile/alice' })).toEqual({
      type: 'back',
    });
    expect(resolveProfileBack({ from: 'profile', historyBack: '/profile/undefined' })).toEqual(
      COMMUNITY_FALLBACK,
    );
    expect(resolveProfileBack({ from: 'profile', historyBack: null })).toEqual(COMMUNITY_FALLBACK);
  });

  it('post-detail 有来路 → back；无来路 → 兜底 /user-space?tab=community', () => {
    expect(
      resolveProfileBack({ from: 'post-detail', historyBack: '/forum/post/abc?from=search&q=x' }),
    ).toEqual({ type: 'back' });
    expect(resolveProfileBack({ from: 'post-detail', historyBack: null })).toEqual(
      COMMUNITY_FALLBACK,
    );
  });

  it('无 from（分享直链/裸链）：有站内来路 → back；没有才兜底 /user-space?tab=community', () => {
    expect(resolveProfileBack({ historyBack: '/' })).toEqual({ type: 'back' });
    expect(resolveProfileBack({ from: '', historyBack: '/search?q=vue' })).toEqual({
      type: 'back',
    });
    expect(resolveProfileBack({})).toEqual(COMMUNITY_FALLBACK);
    expect(resolveProfileBack({ from: '', historyBack: 'https://example.com/profile/x' })).toEqual(
      COMMUNITY_FALLBACK,
    );
    expect(resolveProfileBack({ from: '', historyBack: '//evil.com' })).toEqual(COMMUNITY_FALLBACK);
    expect(resolveProfileBack({ from: '', historyBack: '/undefined' })).toEqual(COMMUNITY_FALLBACK);
  });

  it('未知 from 与 community 同规则（有来路 back / 无来路回社区）', () => {
    expect(
      resolveProfileBack({ from: 'messages', historyBack: '/user-space?tab=messages' }),
    ).toEqual({ type: 'back' });
    expect(resolveProfileBack({ from: 'messages', historyBack: null })).toEqual(COMMUNITY_FALLBACK);
  });

  it('异常 historyBack（数组 / 数字 / 对象）一律当无来路兜底', () => {
    expect(resolveProfileBack({ from: 'community', historyBack: ['/search'] })).toEqual(
      COMMUNITY_FALLBACK,
    );
    expect(resolveProfileBack({ from: 'community', historyBack: 1 })).toEqual(COMMUNITY_FALLBACK);
    expect(resolveProfileBack({ from: 'forum', historyBack: { path: '/forum' } })).toEqual(
      FORUM_FALLBACK,
    );
  });

  it('兜底返回的是新对象（调用方改 query 不会污染下次结果）', () => {
    const first = resolveProfileBack({ from: 'community', historyBack: null });
    first.query.tab = 'hacked';
    expect(resolveProfileBack({ from: 'community', historyBack: null })).toEqual(
      COMMUNITY_FALLBACK,
    );
  });
});

/* ── 接线守卫：两个宿主真的把判据接上了（撤掉修复即红）────────────────── */

describe('ProfileMain.goBack 接线', () => {
  const code = extractArrowFn(
    stripComments(scriptSection(read('src/views/Profile/ProfileMain.vue'))),
    'goBack',
  );

  const setup = ({ query = {}, historyBack, withWindow = true } = {}) => {
    const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() };
    const route = { query };
    const windowObj = withWindow
      ? { history: { state: historyBack === undefined ? null : { back: historyBack }, length: 1 } }
      : undefined;
    const goBack = new Function(
      'router',
      'route',
      'resolveProfileBack',
      'window',
      `${code}\nreturn goBack;`,
    )(router, route, resolveProfileBack, windowObj);
    return { goBack, router };
  };

  it('from=search 且上一条是搜索页 → router.back()', () => {
    const { goBack, router } = setup({
      query: { from: 'search', q: 'vue' },
      historyBack: '/search?q=vue',
    });
    goBack();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('from=search 无搜索来路 → replace 回搜索页并带 q（不 push）', () => {
    const { goBack, router } = setup({ query: { from: 'search', q: 'vue' }, historyBack: null });
    goBack();
    expect(router.replace).toHaveBeenCalledWith({ path: '/search', query: { q: 'vue' } });
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('from=community 有站内来路（首页成员页）→ router.back() 回原页', () => {
    const { goBack, router } = setup({
      query: { from: 'community' },
      historyBack: '/?view=members',
    });
    goBack();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('from=community 无来路 → replace /user-space?tab=community（不 push 多压历史）', () => {
    const { goBack, router } = setup({ query: { from: 'community' }, historyBack: null });
    goBack();
    expect(router.replace).toHaveBeenCalledWith(COMMUNITY_LOCATION);
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('from=forum 无来路 → replace /forum', () => {
    const { goBack, router } = setup({
      query: { from: 'forum' },
      historyBack: 'https://example.com',
    });
    goBack();
    expect(router.replace).toHaveBeenCalledWith(FORUM_LOCATION);
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('无 window（SSR/异常环境）按无来路兜底，不抛错', () => {
    const { goBack, router } = setup({ query: { from: 'community' }, withWindow: false });
    expect(() => goBack()).not.toThrow();
    expect(router.replace).toHaveBeenCalledWith(COMMUNITY_LOCATION);
  });
});

describe('Subscription 页头返回钮入口判据', () => {
  const code = extractComputed(
    stripComments(scriptSection(read('src/views/user-center/Subscription/index.vue'))),
    'isFromUserSpace',
  );

  const readFlag = (from) => {
    const route = { query: from === undefined ? {} : { from } };
    const computed = (getter) => ({
      get value() {
        return getter();
      },
    });
    const state = new Function('computed', 'route', `${code}\nreturn isFromUserSpace;`)(
      computed,
      route,
    );
    return state.value;
  };

  it.each([['cloud-settings'], ['userspace'], ['userspace-settings'], ['userspace-data']])(
    'from=%s 渲染页头返回钮（同一 from 在 resolveSettingsBackLocation 有分支）',
    (from) => {
      expect(readFlag(from)).toBe(true);
    },
  );

  it.each([['search'], ['community'], [''], [undefined]])('from=%j 不渲染页头返回钮', (from) => {
    expect(readFlag(from)).toBe(false);
  });
});
