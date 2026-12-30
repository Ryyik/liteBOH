import { describe, it, expect, beforeEach, vi } from 'vitest';

// Need to mock window.sessionStorage before importing the module
const sessionStorageMock = (() => {
  let store = {};
  return {
    getItem: vi.fn((key) => store[key] ?? null),
    setItem: vi.fn((key, value) => {
      store[key] = String(value);
    }),
    removeItem: vi.fn((key) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

// Stub global window with sessionStorage
vi.stubGlobal('window', {
  sessionStorage: sessionStorageMock,
});

import {
  saveForumReturnState,
  readForumReturnState,
  clearForumReturnState,
  getForumReturnKeyFromQuery,
  isSafePostDetailHistoryReturn,
  isSafePostDetailProfileUsername,
  appendAiChatPostSource,
} from '../../src/utils/forum-return-state.js';

describe('forum-return-state', () => {
  beforeEach(() => {
    sessionStorageMock.clear();
    vi.clearAllMocks();
  });

  describe('saveForumReturnState', () => {
    it('saves state to sessionStorage', () => {
      const result = saveForumReturnState('forum', { scrollY: 500, tab: 'latest' });
      expect(result).toBe(true);
      const key = 'boh_forum_return_state:forum';
      expect(sessionStorageMock.setItem).toHaveBeenCalledWith(
        key,
        expect.stringContaining('"scrollY":500'),
      );
    });

    it('normalizes key to lowercase', () => {
      saveForumReturnState('FORUM', { scrollY: 100 });
      const key = 'boh_forum_return_state:forum';
      expect(sessionStorageMock.setItem).toHaveBeenCalledWith(key, expect.any(String));
    });

    it('maps user-space key correctly', () => {
      saveForumReturnState('user-space', { scrollY: 100 });
      expect(sessionStorageMock.setItem).toHaveBeenCalledWith(
        'boh_forum_return_state:user-space',
        expect.any(String),
      );
    });
  });

  describe('readForumReturnState', () => {
    it('reads saved state', () => {
      saveForumReturnState('forum', { scrollY: 500 });
      const state = readForumReturnState('forum');
      expect(state).toBeDefined();
      expect(state.scrollY).toBe(500);
      expect(state.key).toBe('forum');
    });

    it('returns null for expired state', () => {
      const expiredPayload = JSON.stringify({
        scrollY: 500,
        key: 'forum',
        savedAt: Date.now() - 31 * 60 * 1000, // 31 minutes ago
      });
      sessionStorageMock.setItem('boh_forum_return_state:forum', expiredPayload);

      const state = readForumReturnState('forum');
      expect(state).toBeNull();
    });

    it('returns null for non-existent key', () => {
      expect(readForumReturnState('forum')).toBeNull();
    });

    it('returns null for invalid JSON', () => {
      sessionStorageMock.setItem('boh_forum_return_state:forum', 'not-json');
      expect(readForumReturnState('forum')).toBeNull();
    });
  });

  describe('clearForumReturnState', () => {
    it('clears state from sessionStorage', () => {
      saveForumReturnState('forum', { scrollY: 500 });
      clearForumReturnState('forum');
      const key = 'boh_forum_return_state:forum';
      expect(sessionStorageMock.removeItem).toHaveBeenCalledWith(key);
    });
  });

  describe('getForumReturnKeyFromQuery', () => {
    it('returns normalized key from query', () => {
      expect(getForumReturnKeyFromQuery({ returnKey: 'user-space' })).toBe('user-space');
      expect(getForumReturnKeyFromQuery({ returnKey: 'forum' })).toBe('forum');
    });

    it('returns fallback when no returnKey', () => {
      expect(getForumReturnKeyFromQuery({}, 'forum')).toBe('forum');
    });

    it('handles array returnKey', () => {
      expect(getForumReturnKeyFromQuery({ returnKey: ['user-space'] })).toBe('user-space');
    });
  });

  describe('isSafePostDetailHistoryReturn', () => {
    it('accepts the matching forum and user-space history entries', () => {
      expect(isSafePostDetailHistoryReturn('/user-space?tab=posts', 'user-space')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/forum?restore=1', 'forum')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/user-space?tab=posts', 'forum')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/?view=latest', 'user-space')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/', 'user-space')).toBe(true);
      expect(
        isSafePostDetailHistoryReturn('/user-space?tab=messages&section=notifications', 'messages'),
      ).toBe(true);
      expect(isSafePostDetailHistoryReturn('/user-space?tab=messages', 'messages')).toBe(true);
    });

    it('rejects unrelated or mismatched history entries', () => {
      expect(isSafePostDetailHistoryReturn('/', 'forum')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/user-space?tab=posts', 'profile')).toBe(false);
      expect(isSafePostDetailHistoryReturn('', 'user-space')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/home-x', 'user-space')).toBe(false);
      expect(isSafePostDetailHistoryReturn('//evil.example', 'user-space')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/search?q=x', 'messages')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/forum?q=x', 'messages')).toBe(false);
    });

    it('accepts the search results history entry for the search source', () => {
      expect(isSafePostDetailHistoryReturn('/search?q=关键词', 'search')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/search', 'search')).toBe(true);
    });

    it('rejects non-search paths or other sources for the search source', () => {
      expect(isSafePostDetailHistoryReturn('/forum?q=x', 'search')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/searching?q=x', 'search')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/user-space?tab=posts', 'search')).toBe(false);
      expect(isSafePostDetailHistoryReturn('https://evil.example/search', 'search')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/search?q=x', 'forum')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/search?q=x', '')).toBe(false);
    });

    it('accepts internal history entries for the ai-chat source', () => {
      expect(isSafePostDetailHistoryReturn('/ai-chat', 'ai-chat')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/ai-chat?surface=work', 'ai-chat')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/ai-chat/session/1', 'ai-chat')).toBe(true);
      // AI 卡还会出现在全站 AI 岛 / 论坛内联回答里，宿主可能是任意站内页面
      expect(isSafePostDetailHistoryReturn('/', 'ai-chat')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/forum', 'ai-chat')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/search?q=关键词', 'ai-chat')).toBe(true);
      expect(isSafePostDetailHistoryReturn('/user-space?tab=community', 'ai-chat')).toBe(true);
    });

    it('rejects external / dirty paths or other sources for the ai-chat source', () => {
      expect(isSafePostDetailHistoryReturn('https://evil.example/ai-chat', 'ai-chat')).toBe(false);
      expect(isSafePostDetailHistoryReturn('//evil.example/ai-chat', 'ai-chat')).toBe(false);
      expect(isSafePostDetailHistoryReturn('', 'ai-chat')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/undefined', 'ai-chat')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/profile/undefined', 'ai-chat')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/search?q=a b', 'ai-chat')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/ai-chat', 'user-space')).toBe(false);
      expect(isSafePostDetailHistoryReturn('/ai-chat?surface=work', 'forum')).toBe(false);
    });
  });

  describe('isSafePostDetailProfileUsername', () => {
    it('accepts normal usernames (with surrounding whitespace trimmed)', () => {
      expect(isSafePostDetailProfileUsername('alice')).toBe(true);
      expect(isSafePostDetailProfileUsername('  alice_01  ')).toBe(true);
      expect(isSafePostDetailProfileUsername('方块小明')).toBe(true);
      expect(isSafePostDetailProfileUsername('a-b_c')).toBe(true);
      expect(isSafePostDetailProfileUsername('alice.bob')).toBe(true);
    });

    it.each([
      [''],
      ['   '],
      ['undefined'],
      ['UNDEFINED'],
      ['null'],
      ['NaN'],
      ['nan'],
      ['[object Object]'],
      ['[object Array]'],
      ['a/b'],
      ['../admin'],
      ['a\\b'],
      ['a b'],
      ['alice?from=x'],
      ['alice#top'],
      [null],
      [undefined],
      [123],
      [{}],
      [['alice']],
    ])('rejects missing or dirty username %j', (value) => {
      expect(isSafePostDetailProfileUsername(value)).toBe(false);
    });
  });

  describe('appendAiChatPostSource', () => {
    it('appends from=ai-chat to forum post detail links', () => {
      expect(appendAiChatPostSource('/forum/post/abc')).toBe('/forum/post/abc?from=ai-chat');
      expect(appendAiChatPostSource('/forum/post/abc?comment=1')).toBe(
        '/forum/post/abc?comment=1&from=ai-chat',
      );
      expect(appendAiChatPostSource('/forum/post/abc#top')).toBe(
        '/forum/post/abc?from=ai-chat#top',
      );
    });

    it('does not rewrite non-post links or override an existing from parameter', () => {
      expect(appendAiChatPostSource('/forum')).toBe('/forum');
      expect(appendAiChatPostSource('')).toBe('');
      expect(appendAiChatPostSource(null)).toBe('');
      expect(appendAiChatPostSource('/forum/post/abc?from=search&q=x')).toBe(
        '/forum/post/abc?from=search&q=x',
      );
      expect(appendAiChatPostSource('https://evil.example/forum/post/abc')).toBe(
        'https://evil.example/forum/post/abc',
      );
    });
  });
});
