const STORAGE_PREFIX = 'boh_forum_return_state';
const MAX_STATE_AGE_MS = 30 * 60 * 1000;

function normalizeKey(key = '') {
  const safeKey = String(key || '')
    .trim()
    .toLowerCase();
  return safeKey === 'user-space' ? 'user-space' : 'forum';
}

function getStorageKey(key = '') {
  return `${STORAGE_PREFIX}:${normalizeKey(key)}`;
}

function canUseSessionStorage() {
  return typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined';
}

export function saveForumReturnState(key = 'forum', state = {}) {
  if (!canUseSessionStorage()) return false;
  try {
    const payload = {
      ...state,
      key: normalizeKey(key),
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(getStorageKey(key), JSON.stringify(payload));
    return true;
  } catch (_error) {
    return false;
  }
}

export function readForumReturnState(key = 'forum') {
  if (!canUseSessionStorage()) return null;
  try {
    const raw = window.sessionStorage.getItem(getStorageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const savedAt = Number(parsed?.savedAt || 0);
    if (!savedAt || Date.now() - savedAt > MAX_STATE_AGE_MS) {
      window.sessionStorage.removeItem(getStorageKey(key));
      return null;
    }
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_error) {
    return null;
  }
}

export function clearForumReturnState(key = 'forum') {
  if (!canUseSessionStorage()) return;
  try {
    window.sessionStorage.removeItem(getStorageKey(key));
  } catch (_error) {
    // Ignore storage cleanup failures.
  }
}

export function getForumReturnKeyFromQuery(query = {}, fallback = 'forum') {
  const raw = Array.isArray(query.returnKey) ? query.returnKey[0] : query.returnKey;
  return normalizeKey(raw || fallback);
}

export function isSafePostDetailHistoryReturn(path = '', source = '') {
  const safePath = String(path || '').trim();
  const safeSource = String(source || '').trim();
  if (!safePath) return false;
  if (safeSource === 'profile') return safePath.startsWith('/profile/');
  if (safeSource === 'user-space') {
    /* 首页内容流（ForumSectionShell 内嵌 ForumMain）也在 user-space 来路口径下，
       它的历史地址是 `/` 或 `/?view=…`；只额外放行首页根路径，不放开任意路径。 */
    return safePath.startsWith('/user-space') || safePath === '/' || safePath.startsWith('/?');
  }
  if (safeSource === 'messages') {
    /* 消息中心挂在用户空间消息页签（`/user-space?tab=messages&section=…`）。 */
    return safePath.startsWith('/user-space');
  }
  if (safeSource === 'forum') {
    return safePath.startsWith('/forum') || safePath.startsWith('/user-space');
  }
  /* 搜索页 → 详情：只认搜索页自身这条历史记录（可带 q 等 query）。
     用精确前缀 `/search` / `/search?` / `/search/`，避免 `/search-xxx` 之类
     无关站内路径借着 source 混进来。 */
  if (safeSource === 'search') {
    return (
      safePath === '/search' || safePath.startsWith('/search?') || safePath.startsWith('/search/')
    );
  }
  return false;
}
