/**
 * 表情包下载器（模块级单实例）。
 *
 * 状态机：`unknown → idle → downloading → ready`，任何一步失败 → `error`（可重试）。
 * `unknown` 是「还没探测」，`unsupported` 是「这个环境没有 Cache Storage」。
 *
 * ── 三条不能破的规矩 ──────────────────────────────────────────────────
 *   ① **不点下载，一个字节都不发。** 探测是否已下载只用 `caches.has/match`，
 *      零网络请求；manifest 也是点了下载之后才 fetch。
 *   ② 只下载**静帧**（50 张共 182KB）。动图不在面板里出现，它们只在正文真的
 *      引用了某张时才由那一个 `<img loading="lazy">` 单独取 —— 面板挂 50 个
 *      动图中端机直接掉帧，也没必要为「选表情」下 2.7MB。
 *   ③ 完整性靠**逐条字节校验 + 一条完成标记**：缺 `__complete` 就是没下完，
 *      下次从缺的那几张续（已存在的直接跳过）。
 *
 * 为什么网格读 blob URL 而不是原 URL：
 *   Cache Storage 和 HTTP 缓存是两套东西 —— `cache.put()` 进去的响应，`<img src>`
 *   **不会**自动从里面取（除非有 SW 拦截）。既然本包刻意不进 SW 预缓存，就必须
 *   自己 `cache.match()` 出 blob 再 `createObjectURL`，否则「已下载」只是个心理安慰。
 *   总内存 182KB，可接受；删除时统一 revoke。
 */
import { computed, ref } from 'vue';
import {
  STICKER_IDS,
  STICKER_PACK,
  formatStickerBytes,
  stickerPackCompletePath,
  stickerPackManifestPath,
  stickerStillUrl,
} from '@/config/sticker-pack.js';

const CACHE_NAME = STICKER_PACK.cacheName;
const CONCURRENCY = 4;
const FETCH_RETRY = 2;

const status = ref('unknown');
const progress = ref({ done: 0, total: STICKER_PACK.count });
const errorText = ref('');
const stillUrls = ref({});

let detectPromise = null;
let downloadPromise = null;

const cacheSupported = () =>
  typeof window !== 'undefined' &&
  typeof caches !== 'undefined' &&
  typeof URL !== 'undefined' &&
  typeof URL.createObjectURL === 'function';

const absolute = (path) => new URL(path, window.location.origin).href;

export const progressPercent = computed(() => {
  const { done, total } = progress.value;
  if (!total) return 0;
  return Math.min(100, Math.round((done / total) * 100));
});

export const panelSizeLabel = computed(() => formatStickerBytes(STICKER_PACK.stillBytes));

function releaseStillUrls() {
  Object.values(stillUrls.value).forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* 已 revoke 过的 URL 再 revoke 不报错，这里只是兜底 */
    }
  });
  stillUrls.value = {};
}

async function detectStatus() {
  if (!cacheSupported()) {
    status.value = 'unsupported';
    return status.value;
  }
  try {
    if (!(await caches.has(CACHE_NAME))) {
      status.value = 'idle';
      return status.value;
    }
    const cache = await caches.open(CACHE_NAME);
    const complete = await cache.match(absolute(stickerPackCompletePath()));
    status.value = complete ? 'ready' : 'idle';
  } catch {
    status.value = 'idle';
  }
  return status.value;
}

/** 幂等：多处宿主同时挂载也只会探测一次 */
export function ensureStickerPackStatus() {
  if (status.value !== 'unknown') return Promise.resolve(status.value);
  if (!detectPromise) {
    detectPromise = detectStatus().finally(() => {
      detectPromise = null;
    });
  }
  return detectPromise;
}

async function fetchWithRetry(url, retry = FETCH_RETRY) {
  let lastError = null;
  for (let attempt = 0; attempt <= retry; attempt += 1) {
    try {
      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < retry) await new Promise((resolve) => setTimeout(resolve, 180));
    }
  }
  throw lastError || new Error('网络错误');
}

async function readManifest() {
  const response = await fetchWithRetry(absolute(stickerPackManifestPath()));
  const manifest = await response.json();
  const items = Array.isArray(manifest?.items) ? manifest.items : [];
  if (items.length !== STICKER_PACK.count) {
    throw new Error('表情包清单与版本不符');
  }
  return items;
}

/**
 * 下载静帧。已存在的条目直接跳过 ⇒ 天然断点续传。
 * @returns {Promise<boolean>} 是否成功
 */
export function downloadStickerPack() {
  if (downloadPromise) return downloadPromise;
  if (!cacheSupported()) {
    status.value = 'unsupported';
    return Promise.resolve(false);
  }

  downloadPromise = (async () => {
    status.value = 'downloading';
    errorText.value = '';
    progress.value = { done: 0, total: STICKER_PACK.count };
    try {
      const items = await readManifest();
      const cache = await caches.open(CACHE_NAME);
      const queue = items.slice();
      let done = 0;

      const worker = async () => {
        while (queue.length) {
          const item = queue.shift();
          const url = absolute(stickerStillUrl(item.id));
          const hit = await cache.match(url);
          if (!hit) {
            const response = await fetchWithRetry(url);
            const buffer = await response.arrayBuffer();
            if (buffer.byteLength !== item.stillBytes) {
              throw new Error(`表情 ${item.id} 校验失败`);
            }
            await cache.put(
              url,
              new Response(buffer, {
                headers: {
                  'Content-Type': 'image/webp',
                  'Content-Length': String(buffer.byteLength),
                },
              }),
            );
          }
          done += 1;
          progress.value = { done, total: items.length };
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker()),
      );

      await cache.put(absolute(stickerPackCompletePath()), new Response('ok'));
      status.value = 'ready';
      return true;
    } catch (error) {
      status.value = 'error';
      errorText.value =
        error?.name === 'QuotaExceededError' ? '本机存储空间不足' : '下载失败，请检查网络后重试';
      return false;
    } finally {
      downloadPromise = null;
    }
  })();

  return downloadPromise;
}

/** 删除本机缓存（回到未下载态） */
export async function removeStickerPack() {
  releaseStillUrls();
  try {
    if (cacheSupported()) await caches.delete(CACHE_NAME);
  } catch {
    /* 删不掉也不该让 UI 卡死 */
  }
  progress.value = { done: 0, total: STICKER_PACK.count };
  errorText.value = '';
  status.value = cacheSupported() ? 'idle' : 'unsupported';
}

/**
 * 网格用：把已缓存的静帧转成 blob URL（幂等，已有就复用）。
 * 未下载时返回空对象，调用方据此渲染未下载态。
 */
export async function loadStickerStillUrls() {
  if (status.value !== 'ready') return {};
  if (Object.keys(stillUrls.value).length) return stillUrls.value;
  if (!cacheSupported()) return {};

  const cache = await caches.open(CACHE_NAME);
  const map = {};
  for (const id of STICKER_IDS) {
    const hit = await cache.match(absolute(stickerStillUrl(id)));
    if (!hit) continue;
    try {
      map[id] = URL.createObjectURL(await hit.blob());
    } catch {
      /* 单张失败不该让整个网格空掉 */
    }
  }
  stillUrls.value = map;
  return map;
}

export function useStickerPack() {
  ensureStickerPackStatus();
  return {
    status,
    progress,
    progressPercent,
    errorText,
    stillUrls,
    panelSizeLabel,
    downloadStickerPack,
    removeStickerPack,
    loadStickerStillUrls,
  };
}
