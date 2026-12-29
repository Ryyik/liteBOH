/**
 * Bolek Work 形态切换的唯一入口与 hash query 同步（?surface=work）。
 *
 * 状态真源在 `app/services/settings.ts`（localStorage `boh-ai:surface`）；
 * 本模块只负责：
 *   · 把「切换胶囊 / 斜杠命令 / 宿主路由 query」归一成一次 applySurface；
 *   · 同步 hash query 的 `surface=work`（chat 形态去掉该参数），保留其它 query。
 * 2026-12-29（plans/054 · Lane B）：不再经 window 事件 `boh-ai:set-surface` 传递，
 * 调用方（ChatInput 斜杠、SurfaceMenu、宿主 mount / setSurface）直接调 applySurface。
 */
import { setSurface, type Surface } from '../../app/services/settings.js';

export const isSurface = (value: unknown): value is Surface => value === 'chat' || value === 'work';

const splitHash = (hash: string): { path: string; params: URLSearchParams } => {
  const queryIndex = hash.indexOf('?');
  if (queryIndex === -1) {
    return { path: hash, params: new URLSearchParams() };
  }
  return {
    path: hash.slice(0, queryIndex),
    params: new URLSearchParams(hash.slice(queryIndex + 1)),
  };
};

/** 读 hash query：只有显式 `surface=work` 才算 Work，其余返回 null。 */
export const readSurfaceFromHash = (hash: string): Surface | null => {
  const { params } = splitHash(hash);
  return params.get('surface') === 'work' ? 'work' : null;
};

/** 写 hash query：保留其它参数；chat 形态移除 `surface`，不在 hash 里留下 `surface=chat`。 */
export const writeSurfaceToHash = (hash: string, surface: Surface): string => {
  const { path, params } = splitHash(hash);
  // 没有 hash 路由时无从写起；直接返回空串，避免 `?surface=work` 被 replaceState 写进 location.search。
  if (!path) {
    return path;
  }
  if (surface === 'work') {
    params.set('surface', 'work');
  } else {
    params.delete('surface');
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

/** 把 surface 写进当前地址栏 hash（保留 pathname / search 与其它 query）。 */
export const syncSurfaceHash = (surface: Surface): void => {
  if (typeof window === 'undefined' || !window.location || !window.history) {
    return;
  }
  const current = window.location.hash;
  const next = writeSurfaceToHash(current, surface);
  if (next === current) {
    return;
  }
  // 保留 Vue Router 写入的 history.state（back/current/position），传 null 会破坏前进后退链。
  window.history.replaceState(window.history.state, '', next);
};

/** 切换形态：写 settings 真源 + 同步 hash query。 */
export const applySurface = (surface: Surface): void => {
  setSurface(surface);
  syncSurfaceHash(surface);
};
