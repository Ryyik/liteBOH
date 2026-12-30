/**
 * Lane 6 B6–B10 的返回接线守卫：
 *   · PostDetail from=profile 缺/脏 username 防御（不得拼 /profile/undefined）
 *   · PostDetail from=ai-chat 兜底回 AI 对话页
 *   · NotificationSettingsPage / BetaPreviewMain 兜底回对应设置子页且不丢 view、不多压历史
 *   · AnniversaryCafe「返回网站首页」优先 back（上一条是首页）否则 replace('/')
 *   · AI 卡 ForumPostCard 进帖带 from=ai-chat（由 forum-return-state 单源改写）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  AI_CHAT_PATH,
  AI_CHAT_POST_SOURCE,
  getForumReturnKeyFromQuery,
  isSafePostDetailHistoryReturn,
  isSafePostDetailProfileUsername,
} from '../../src/utils/forum-return-state.js';
import { isInternalHistoryBack } from '../../src/utils/profile-return-state.js';
import { resolveSettingsBackLocation } from '../../src/utils/user-space-navigation.js';
import { extractArrowFn, scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

const extractFunctionDecl = (source, name) => {
  const match = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`).exec(source);
  if (!match) throw new Error(`找不到函数 ${name}`);
  let depth = 0;
  for (let i = match.index; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(match.index, i + 1);
    }
  }
  throw new Error(`${name} 的定义没有闭合`);
};

describe('PostDetailMain.goBack（from=profile username 防御 + ai-chat 来路）', () => {
  const source = read('src/views/PostDetail/PostDetailMain.vue');
  const script = stripComments(scriptSection(source));
  const getQueryStringCode = extractArrowFn(script, 'getQueryString');
  const createForumHomeLocationCode = extractArrowFn(script, 'createForumHomeLocation');
  const goBackCode = extractArrowFn(script, 'goBack');

  const setup = ({ query = {}, historyBack = null, modalMode = false } = {}) => {
    const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() };
    const emit = vi.fn();
    const route = { query };
    const windowObj = { history: { state: historyBack === null ? null : { back: historyBack } } };
    const fn = new Function(
      'props',
      'emit',
      'route',
      'router',
      'window',
      'getForumReturnKeyFromQuery',
      'isSafePostDetailHistoryReturn',
      'isSafePostDetailProfileUsername',
      'AI_CHAT_POST_SOURCE',
      'AI_CHAT_PATH',
      `${getQueryStringCode}\n${createForumHomeLocationCode}\n${goBackCode}\nreturn goBack;`,
    )(
      { modalMode },
      emit,
      route,
      router,
      windowObj,
      getForumReturnKeyFromQuery,
      isSafePostDetailHistoryReturn,
      isSafePostDetailProfileUsername,
      AI_CHAT_POST_SOURCE,
      AI_CHAT_PATH,
    );
    return { fn, router, emit };
  };

  it('源码接线：显式复用 forum-return-state 的 username 防御与 AI 来源常量', () => {
    expect(script).toMatch(
      /import\s*\{[^}]*\bisSafePostDetailProfileUsername\b[^}]*\}\s*from\s*'@\/utils\/forum-return-state\.js'/,
    );
    expect(script).toMatch(
      /import\s*\{[^}]*\bAI_CHAT_POST_SOURCE\b[^}]*\}\s*from\s*'@\/utils\/forum-return-state\.js'/,
    );
    expect(script).toMatch(
      /import\s*\{[^}]*\bAI_CHAT_PATH\b[^}]*\}\s*from\s*'@\/utils\/forum-return-state\.js'/,
    );
  });

  it.each([
    ['缺 username', { from: 'profile' }],
    ['字面量 undefined', { from: 'profile', username: 'undefined' }],
    ['字面量 null', { from: 'profile', username: 'null' }],
    ['字面量 NaN', { from: 'profile', username: 'NaN' }],
    ['[object Object]', { from: 'profile', username: '[object Object]' }],
    ['含路径分隔符', { from: 'profile', username: 'a/b' }],
    ['数组包裹脏值', { from: 'profile', username: ['[object Object]'] }],
  ])('from=profile 且 %s 时不得跳 /profile/*，退回社区安全兜底', (_label, query) => {
    const { fn, router } = setup({ query });
    fn();
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith({
      path: '/user-space',
      query: { tab: 'community' },
    });
    const serialized = JSON.stringify(router.replace.mock.calls);
    expect(serialized).not.toContain('/profile/undefined');
    expect(serialized).not.toContain('/profile/null');
    expect(serialized).not.toContain('/profile/[object');
    expect(serialized).not.toContain('/profile/');
  });

  it('from=profile 且有合法 username 时按原逻辑 replace 回作者主页（保留 origin）', () => {
    const { fn, router } = setup({
      query: { from: 'profile', username: 'alice', origin: 'community' },
    });
    fn();
    expect(router.replace).toHaveBeenCalledWith('/profile/alice?from=community');
    expect(router.back).not.toHaveBeenCalled();

    const second = setup({ query: { from: 'profile', username: '方块小明' } });
    second.fn();
    expect(second.router.replace).toHaveBeenCalledWith(
      `/profile/${encodeURIComponent('方块小明')}`,
    );
  });

  it('from=profile 且历史里确实是作者主页时优先 router.back()', () => {
    const { fn, router } = setup({
      query: { from: 'profile', username: 'alice' },
      historyBack: '/profile/alice?from=community',
    });
    fn();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('from=ai-chat 且上一条是对话页时 router.back()；无站内来路时 replace 回 /ai-chat', () => {
    const withHistory = setup({
      query: { from: 'ai-chat' },
      historyBack: '/ai-chat?surface=work',
    });
    withHistory.fn();
    expect(withHistory.router.back).toHaveBeenCalledTimes(1);
    expect(withHistory.router.replace).not.toHaveBeenCalled();

    const withoutHistory = setup({ query: { from: 'ai-chat' } });
    withoutHistory.fn();
    expect(withoutHistory.router.back).not.toHaveBeenCalled();
    expect(withoutHistory.router.replace).toHaveBeenCalledWith({ path: '/ai-chat' });

    // 全站 AI 岛 / 论坛内联回答的宿主不是对话页：有站内上一页就原路 back，不得硬送 /ai-chat
    for (const historyBack of ['/', '/forum', '/search?q=关键词', '/user-space?tab=community']) {
      const hostBack = setup({ query: { from: 'ai-chat' }, historyBack });
      hostBack.fn();
      expect(hostBack.router.back).toHaveBeenCalledTimes(1);
      expect(hostBack.router.replace).not.toHaveBeenCalled();
    }
  });
});

describe('NotificationSettingsPage.goBack（兜底回设置子页、不丢 view、不多压历史）', () => {
  const source = read('src/views/user-center/NotificationSettingsPage.vue');
  const script = stripComments(scriptSection(source));
  const goBackCode = extractArrowFn(script, 'goBack');
  const fallbackCode = /const NOTIFICATION_SETTINGS_FALLBACK = \{[\s\S]*?\};/.exec(script)?.[0];
  const sourceFallback = fallbackCode
    ? new Function(`${fallbackCode}\nreturn NOTIFICATION_SETTINGS_FALLBACK;`)()
    : null;

  const setup = ({ query = {}, historyBack = null } = {}) => {
    const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() };
    const route = { query };
    const windowObj = { history: { state: historyBack === null ? null : { back: historyBack } } };
    const fn = new Function(
      'router',
      'route',
      'window',
      'isInternalHistoryBack',
      'resolveSettingsBackLocation',
      'NOTIFICATION_SETTINGS_FALLBACK',
      `${goBackCode}\nreturn goBack;`,
    )(router, route, windowObj, isInternalHistoryBack, resolveSettingsBackLocation, sourceFallback);
    return { fn, router };
  };

  it('源码接线：复用 profile-return-state 的 isInternalHistoryBack，且不再用 push 多压历史', () => {
    expect(script).toMatch(
      /import\s*\{[^}]*\bisInternalHistoryBack\b[^}]*\}\s*from\s*'@\/utils\/profile-return-state\.js'/,
    );
    expect(script).not.toMatch(/router\.push\(/);
    expect(sourceFallback).toEqual({
      path: '/user-space',
      query: { tab: 'settings', view: 'notification-settings' },
    });
  });

  it('有站内来路时 router.back()，不 replace / push', () => {
    const { fn, router } = setup({
      historyBack: '/user-space?tab=settings&view=notification-settings',
    });
    fn();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('邮件直链/新标签等无站内来路时 replace 到「设置 → 通知设置」子页（保留 view）', () => {
    for (const historyBack of [null, '', 'https://example.com/mail']) {
      const { fn, router } = setup({ historyBack });
      fn();
      expect(router.back).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
      expect(router.replace).toHaveBeenCalledWith({
        path: '/user-space',
        query: { tab: 'settings', view: 'notification-settings' },
      });
    }
  });

  it('显式 from 分支仍走 resolveSettingsBackLocation（userspace / cloud-settings）', () => {
    const fromUserSpace = setup({ query: { from: 'userspace' } });
    fromUserSpace.fn();
    expect(fromUserSpace.router.replace).toHaveBeenCalledWith({
      path: '/user-space',
      query: { tab: 'posts' },
    });

    const fromCloud = setup({ query: { from: 'cloud-settings' } });
    fromCloud.fn();
    expect(fromCloud.router.replace).toHaveBeenCalledWith({
      path: '/user-space/note',
      query: { view: 'settings', from: 'userspace' },
    });
  });

  it('旧设置入口 from=userspace-settings 无站内来路时也回「通知设置」子页（不丢 view）', () => {
    const { fn, router } = setup({ query: { from: 'userspace-settings' } });
    fn();
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith({
      path: '/user-space',
      query: { tab: 'settings', view: 'notification-settings' },
    });
  });
});

describe('BetaPreviewMain.backToSettings（兜底回设置 → 版本子页，不丢 view）', () => {
  const source = read('src/views/user-center/BetaPreview/BetaPreviewMain.vue');
  const script = stripComments(scriptSection(source));
  const backCode = extractArrowFn(script, 'backToSettings');
  const settingsShellBackCode = extractArrowFn(script, 'isSettingsShellHistoryBack');

  const setup = ({ historyBack = null } = {}) => {
    const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() };
    const windowObj = { history: { state: historyBack === null ? null : { back: historyBack } } };
    const fn = new Function(
      'router',
      'window',
      'isInternalHistoryBack',
      `${settingsShellBackCode}\n${backCode}\nreturn backToSettings;`,
    )(router, windowObj, isInternalHistoryBack);
    return { fn, router };
  };

  it('源码接线：复用 isInternalHistoryBack，不再用 push', () => {
    expect(script).toMatch(
      /import\s*\{[^}]*\bisInternalHistoryBack\b[^}]*\}\s*from\s*'@\/utils\/profile-return-state\.js'/,
    );
    expect(script).not.toMatch(/router\.push\(/);
  });

  it('站内用户空间设置壳来路时 router.back()', () => {
    for (const historyBack of [
      '/user-space?tab=settings&view=version',
      '/user-space?tab=settings',
      '/user-space/?tab=settings&group=g-general',
    ]) {
      const { fn, router } = setup({ historyBack });
      fn();
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.replace).not.toHaveBeenCalled();
    }
  });

  it('无站内来路 / 来路不是用户空间设置壳时 replace 到「设置 → 版本」子页（保留 view）', () => {
    for (const historyBack of [
      null,
      '',
      'https://example.com',
      '/',
      '/forum',
      '/user-space?tab=community',
      '/user-space?tab=posts',
      '/user-space/note?view=settings&from=userspace',
      '/user-spacex?tab=settings',
    ]) {
      const { fn, router } = setup({ historyBack });
      fn();
      expect(router.back).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
      expect(router.replace).toHaveBeenCalledWith({
        path: '/user-space',
        query: { tab: 'settings', view: 'version' },
      });
    }
  });
});

describe('AnniversaryCafe 返回网站首页（优先 back 回首页，否则 replace 不压历史）', () => {
  const source = read('src/views/AnniversaryCafe/index.vue');
  const script = stripComments(scriptSection(source));
  const exitToHomeCode = extractFunctionDecl(script, 'exitToHome');
  const requestExitCode = extractFunctionDecl(script, 'requestExit');
  const confirmExitCode = extractFunctionDecl(script, 'confirmExit');

  const setupExitToHome = (historyBack = null) => {
    const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() };
    const windowObj = { history: { state: historyBack === null ? null : { back: historyBack } } };
    const fn = new Function(
      'router',
      'window',
      'isInternalHistoryBack',
      `${exitToHomeCode}\nreturn exitToHome;`,
    )(router, windowObj, isInternalHistoryBack);
    return { fn, router };
  };

  it('源码接线：复用 isInternalHistoryBack，且不再用 push("/") 堆积历史', () => {
    expect(script).toMatch(
      /import\s*\{[^}]*\bisInternalHistoryBack\b[^}]*\}\s*from\s*'@\/utils\/profile-return-state\.js'/,
    );
    expect(script).not.toMatch(/router\.push\(\s*['"]\/['"]\s*\)/);
  });

  it('上一条历史本来就是首页（/ 或 /?…）时 router.back()', () => {
    for (const historyBack of ['/', '/?view=latest']) {
      const { fn, router } = setupExitToHome(historyBack);
      fn();
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.replace).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
    }
  });

  it('无站内来路或来路不是首页时 replace("/")（保持「回首页」语义且不新增历史）', () => {
    for (const historyBack of [null, '', 'https://example.com', '//evil.com', '/forum']) {
      const { fn, router } = setupExitToHome(historyBack);
      fn();
      expect(router.back).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
      expect(router.replace).toHaveBeenCalledWith('/');
    }
  });

  it('requestExit 非进行中时 target=home 走 exitToHome；confirmExit 先 clearTimers 再 exitToHome', () => {
    const phase = { value: 'intro' };
    const exitToHome = vi.fn();
    const returnToIntro = vi.fn();
    const requestExit = new Function(
      'phase',
      'exitToHome',
      'returnToIntro',
      `${requestExitCode}\nreturn requestExit;`,
    )(phase, exitToHome, returnToIntro);
    requestExit('home');
    expect(exitToHome).toHaveBeenCalledTimes(1);
    expect(returnToIntro).not.toHaveBeenCalled();
    requestExit('intro');
    expect(returnToIntro).toHaveBeenCalledTimes(1);

    const exitTarget = { value: 'home' };
    const showExitConfirm = { value: true };
    const clearTimers = vi.fn();
    const homeSpy = vi.fn();
    const introSpy = vi.fn();
    const confirmExit = new Function(
      'exitTarget',
      'showExitConfirm',
      'clearTimers',
      'exitToHome',
      'returnToIntro',
      `${confirmExitCode}\nreturn confirmExit;`,
    )(exitTarget, showExitConfirm, clearTimers, homeSpy, introSpy);
    confirmExit();
    expect(showExitConfirm.value).toBe(false);
    expect(clearTimers).toHaveBeenCalledTimes(1);
    expect(homeSpy).toHaveBeenCalledTimes(1);
    expect(clearTimers.mock.invocationCallOrder[0]).toBeLessThan(
      homeSpy.mock.invocationCallOrder[0],
    );
    expect(introSpy).not.toHaveBeenCalled();
  });
});

describe('AI 卡 ForumPostCard 进帖带 from=ai-chat', () => {
  const source = read('src/islands/ai-chat/boh/cards/ForumPostCard.tsx');

  it('复用 forum-return-state 的单源改写器，而不是手拼第二份 from 口径', () => {
    expect(source).toMatch(
      /import\s*\{[^}]*\bappendAiChatPostSource\b[^}]*\}\s*from\s*'@\/utils\/forum-return-state\.js'/,
    );
    expect(squeezeSource(source)).toContain(
      squeezeSource('href={`#${appendAiChatPostSource(card.url)}`}'),
    );
    expect(stripComments(source)).not.toContain('from=ai-chat');
  });

  it('卡片保持纯展示（不直接 import Vue router / openForumPost），避免改动首屏分块依赖图', () => {
    expect(source).not.toMatch(/from\s+'@\/router'/);
    expect(source).not.toMatch(/usePostDetailModal/);
    expect(source).not.toContain('onClick={');
  });
});

describe('AI 卡宿主事件委托（BolekSiteCards / AiChatV2 宿主）', () => {
  const siteCardsSource = read('src/components/BolekSiteCards.vue');
  const aiChatSource = read('src/views/AiChatV2/index.vue');

  it('两个宿主都只拦截普通左键、解析 #/forum/post/:id、保留 query 并走 openForumPost', () => {
    for (const [name, src] of [
      ['BolekSiteCards.vue', siteCardsSource],
      ['AiChatV2/index.vue', aiChatSource],
    ]) {
      expect(name).toBeTruthy();
      expect(src).toMatch(
        /import\s*\{[^}]*\bopenForumPost\b[^}]*\}\s*from\s*'@\/composables\/usePostDetailModal\.js'/,
      );
      expect(src).toMatch(/import\s*\{[^}]*\buseRouter\b[^}]*\}\s*from\s*'vue-router'/);
      expect(src).toContain('const router = useRouter();');
      expect(src).toContain('@click="onForumCardClick"');
      expect(squeezeSource(src)).toContain(
        squeezeSource("const anchor = event.target?.closest?.('a.boh-card-forum');"),
      );
      expect(squeezeSource(src)).toContain(
        squeezeSource('const match = /^#\\/forum\\/post\\/([^/?#]+)(?:\\?([^#]*))?/.exec('),
      );
      expect(squeezeSource(src)).toContain(squeezeSource('event.preventDefault();'));
      expect(squeezeSource(src)).toContain(
        squeezeSource(
          "const query = Object.fromEntries(new URLSearchParams(match[2] || ''));\n  openForumPost({ router, postId: match[1], query });",
        ),
      );
      for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
        expect(src).toContain(`event.${key}`);
      }
    }
  });
});
