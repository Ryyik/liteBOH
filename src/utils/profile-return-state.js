/**
 * 个人空间「返回」解析（`ProfileMain.vue` 的 goBack 单源，纯函数、可单测）。
 *
 * 原则：站内有来路就回到来处；没有来路（分享直链 / 新标签首条 / 站外进来）
 * 才按 `from` 兜底。判据是 vue-router 写进 `window.history.state.back` 的
 * 上一条站内 fullPath（hash 模式下不含 `#`）：站内 push 的条目一定有值且以
 * `/` 开头；外部入口 / 首条历史为 null。旧实现用 `window.history.length > 1`
 * 判「有站内来路」会把外链/新标签也当成站内，且 `from=community|forum` 一律
 * 硬编码 push 兜底页（丢 view / 滚动 / 宿主，还多压一条历史）。
 *
 * 返回结构：
 *   { type: 'back' }                        → 调用方 `router.back()`
 *   { type: 'replace', path, query }        → 调用方 `router.replace({ path, query })`（不压历史）
 */

const SEARCH_PATH = '/search';
const COMMUNITY_FALLBACK_PATH = '/user-space';
const FORUM_FALLBACK_PATH = '/forum';
/* 模板串拼错 username / id（如 `/undefined`、`/profile/null`）留下的脏来路：
   退回它会撞 NotFound 兜底（/ → 记录 unknown_route），按「无站内来路」兜底更安全。 */
const ANOMALOUS_SEGMENT_VALUES = ['undefined', 'null', 'nan'];

function normalizeQueryString(value) {
  if (Array.isArray(value)) return normalizeQueryString(value[0]);
  return typeof value === 'string' ? value.trim() : '';
}

function splitPathname(fullPath) {
  const withoutHash = fullPath.split('#')[0];
  const queryIndex = withoutHash.indexOf('?');
  return queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
}

function hasAnomalousSegment(pathname) {
  return pathname.split('/').some((segment) => {
    const lower = segment.toLowerCase();
    return ANOMALOUS_SEGMENT_VALUES.includes(lower) || lower.startsWith('[object');
  });
}

/**
 * 该值能否当作「站内上一条路径」来 `router.back()`。
 * 只认站内绝对路径（单 `/` 开头）；`//host`、`/\host`（浏览器把 `\` 视作 `/`）、
 * 外部 URL、空值、含空白/控制字符的脏值、`/undefined` 之类异常段一律不认。
 */
export function isInternalHistoryBack(historyBack) {
  if (typeof historyBack !== 'string') return false;
  const value = historyBack.trim();
  if (!value.startsWith('/')) return false;
  if (value.startsWith('//') || value.startsWith('/\\')) return false;
  // vue-router 的 fullPath 会把空白转义，原样带空白的只可能是脏值
  if (/\s/.test(value)) return false;
  return !hasAnomalousSegment(splitPathname(value));
}

/** 上一条路径是否是搜索页本身（`/search`、`/search?…`、`/search/…`；不含 `/searching`）。 */
export function isSearchHistoryBack(historyBack) {
  if (!isInternalHistoryBack(historyBack)) return false;
  const pathname = splitPathname(historyBack.trim());
  return pathname === SEARCH_PATH || pathname.startsWith(`${SEARCH_PATH}/`);
}

/**
 * @param {{ from?: unknown, q?: unknown, historyBack?: unknown }} [input]
 *   from / q 直接来自 `route.query`（可能是数组）；historyBack 来自 `window.history.state?.back`。
 * @returns {{ type: 'back' } | { type: 'replace', path: string, query: Record<string, string> }}
 */
export function resolveProfileBack({ from, q, historyBack } = {}) {
  const source = normalizeQueryString(from);
  const keyword = normalizeQueryString(q);
  const internalBack = isInternalHistoryBack(historyBack);

  /* 搜索页来路：只认搜索页那条历史记录；否则（刷新直落资料页等）回搜索页并带回关键词。 */
  if (source === 'search') {
    if (internalBack && isSearchHistoryBack(historyBack)) {
      return { type: 'back' };
    }
    return {
      type: 'replace',
      path: SEARCH_PATH,
      query: keyword ? { q: keyword } : {},
    };
  }

  /* 其它来源（community / forum / profile / post-detail / 空）：站内有来路就回原处
     —— 首页成员页 `/?view=members`、`/user-space?tab=community&view=members`、
     论坛各 view、`/profile/x` 链式返回等都能原样回去。 */
  if (internalBack) {
    return { type: 'back' };
  }

  /* 真直链 / 刷新后无站内来路：沿用原来的按来源兜底。 */
  if (source === 'forum') {
    return { type: 'replace', path: FORUM_FALLBACK_PATH, query: {} };
  }
  return { type: 'replace', path: COMMUNITY_FALLBACK_PATH, query: { tab: 'community' } };
}
