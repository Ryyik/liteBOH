import { isInternalHistoryBack } from './profile-return-state.js';

const STORAGE_PREFIX = 'boh_forum_return_state';
const MAX_STATE_AGE_MS = 30 * 60 * 1000;
/* AI 对话卡（ForumPostCard）进帖的来源口径：与搜索页 `from=search` 同构，
   取值是对话页路由本身（`/ai-chat`）的短名，方便白名单精确放行。 */
export const AI_CHAT_POST_SOURCE = 'ai-chat';
export const AI_CHAT_PATH = '/ai-chat';

/* from=profile 回跳的 username 防御：getQueryString 只能挡住「缺」（空值），
   挡不住「脏」—— 模板串拼错会把字面量 'undefined' / 'null' / 'NaN'、对象
   String() 成 '[object Object]' 原样写进 URL；直接 encodeURIComponent 后就会
   得到 `/profile/undefined` 这类撞 NotFound 的脏路由。这里按「合法路由段」校验，
   与 profile-return-state.js 的异常段判据同一口径，脏值一律按缺 username 兜底。 */
const DIRTY_PROFILE_USERNAMES = new Set(['undefined', 'null', 'nan']);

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

export function isSafePostDetailProfileUsername(value) {
  if (typeof value !== 'string') return false;
  const username = value.trim();
  if (!username) return false;
  const lower = username.toLowerCase();
  if (DIRTY_PROFILE_USERNAMES.has(lower) || lower.startsWith('[object')) return false;
  // 路由段里不允许路径分隔符 / 空白 / query 起始符（encode 后也可能被 router 再解码）
  return !/[\s/\\?#]/.test(username);
}

/**
 * 给 AI 对话里的论坛帖卡链接补 `from=ai-chat`。
 * 只改写 `/forum/post/…` 详情链接（列表 `/forum` 不动），保留原有 query 与 hash；
 * 链接自带 `from=` 时不覆盖，避免造出第二个来源口径。
 */
export function appendAiChatPostSource(url = '') {
  const raw = String(url || '');
  if (!raw.startsWith('/forum/post/')) return raw;
  const hashIndex = raw.indexOf('#');
  const base = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : raw.slice(hashIndex);
  if (/(?:^|[?&])from=/.test(base)) return raw;
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}from=${AI_CHAT_POST_SOURCE}${hash}`;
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
  /* AI 卡（V2 整页 / 全站 AI 岛 / 论坛内联回答）→ 详情：这些宿主都可能被
     `ForumPostCard` 带进帖子详情，上一页不一定是 `/ai-chat`（例如全局岛开着时
     在 `/` 或 `/search`）。只要历史里是站内合法可回退的路径就允许 back()，
     避免把用户硬送回对话页；刷新/直链无站内 back 时仍由 PostDetailMain 兜底 `/ai-chat`。 */
  if (safeSource === AI_CHAT_POST_SOURCE) {
    return isInternalHistoryBack(safePath);
  }
  return false;
}
