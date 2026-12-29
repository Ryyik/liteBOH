/**
 * owner-id.ts — 会话归属人（plans/054 · Lane C）。
 *
 * 背景：V2 的会话落在 IndexedDB `chat-demo`，不带任何归属信息 —— 同一台浏览器
 * 换账号能看到上一个人的聊天记录，也无从按账号清理。这里给出唯一的「当前归属人」
 * 读法：直接读主站 pinia 持久化的 `boh_auth`（`{ isLoggedIn, userInfo: { id } }`），
 * 不 import Vue / pinia（岛是 React，且该函数要能在 node 单测里直接跑）。
 *
 * 归属人 id 规整成可做 IndexedDB 库名的形态：`u_<uuid>` / `guest`。
 * 登录态在页面运行期变化（登出 / 换号）时，`syncOwner` 与 `subscribeOwner` 负责
 * 把 store 的绑定切过去（清内存、重开库、重新 initChat）。
 */

const LEGACY_DB_PREFIX = 'boh-ai-chat';

/** 当前归属人：登录用户 `<id>`，否则 `guest`。 */
export const getOwnerId = (): string => {
  try {
    const raw = localStorage.getItem('boh_auth');
    if (!raw) return 'guest';
    const parsed = JSON.parse(raw) as {
      isLoggedIn?: boolean;
      userInfo?: { id?: string } | string;
    };
    if (!parsed?.isLoggedIn) return 'guest';
    const rawId = parsed.userInfo && typeof parsed.userInfo === 'object' ? parsed.userInfo.id : '';
    const id = String(rawId ?? '').trim();
    if (!id) return 'guest';
    // 规整成 IndexedDB 库名安全字符（uuid 含连字符，保留；其余异常字符替换为 _）
    return `u_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  } catch {
    return 'guest';
  }
};

/** 该归属人对应的 IndexedDB 库名：`boh-ai-chat:<owner>`（guest → `boh-ai-chat:guest`）。 */
export const dbNameForOwner = (ownerId: string): string =>
  `${LEGACY_DB_PREFIX}:${String(ownerId || 'guest')}`;

/** 当前归属人的库名。 */
export const currentDbName = (): string => dbNameForOwner(getOwnerId());

/** 旧的单库名（V2 之前所有会话共用的 `chat-demo`）：首次进入时把旧库里「无主」的会话认领给当前人。 */
export const LEGACY_DB_NAME = 'chat-demo';

/** 归属人变化事件名（由 `notifyOwnerChanged` 派发，store 订阅后重置）。 */
export const OWNER_CHANGE_EVENT = 'boh-ai:owner-changed';

/** 通知归属人已变化（宿主 / 测试调用；store 订阅后重置内存态并重读）。 */
export const notifyOwnerChanged = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OWNER_CHANGE_EVENT));
  }
};

/**
 * 订阅归属人变化：回调收到新旧 ownerId（相同则不触发）。
 * 轮询 + 事件双通道：`boh_auth` 由 pinia 持久化写入 localStorage，没有统一事件。
 * 返回清理函数。node 单测环境（无 window）只留轮询。
 */
export const subscribeOwner = (onChange: (owner: string) => void): (() => void) => {
  let last = getOwnerId();
  const check = () => {
    const next = getOwnerId();
    if (next === last) return;
    last = next;
    onChange(next);
  };
  const hasWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  const onEvent = () => check();
  if (hasWindow) window.addEventListener(OWNER_CHANGE_EVENT, onEvent);
  const timer = setInterval(check, 1200);
  return () => {
    if (hasWindow) window.removeEventListener(OWNER_CHANGE_EVENT, onEvent);
    clearInterval(timer);
  };
};
