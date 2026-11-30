import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STICKER_PACK } from '../../src/config/sticker-pack.js';

/**
 * 表情包下载器的单测。
 *
 * 锁的是三条产品口径（不是实现细节）：
 *   ① **不点下载，一个字节都不发** —— 探测只查 Cache Storage，fetch 调用数必须是 0；
 *   ② 只下**静帧**（50 张），动图一张都不进面板，且逐条校验字节数；
 *   ③ 已下载的条目跳过 ⇒ 天然断点续传；删除要真的把整桶清掉。
 *
 * 环境：vitest 跑在 node，没有浏览器 Cache Storage，所以这里用 Map 搭一个
 * 最小可用的假 caches（open/match/put/delete 四个方法），语义按真实 API 对齐。
 */
const ORIGIN = 'https://boh.test';
const MANIFEST = JSON.parse(
  readFileSync(join(process.cwd(), 'public', STICKER_PACK.basePath, 'manifest.json'), 'utf8'),
);

function createFakeCaches() {
  const buckets = new Map();
  const keyOf = (request) =>
    typeof request === 'string' ? request : request?.url || String(request);
  return {
    buckets,
    async has(name) {
      return buckets.has(name);
    },
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const bucket = buckets.get(name);
      return {
        async match(request) {
          return bucket.get(keyOf(request));
        },
        async put(request, response) {
          bucket.set(keyOf(request), response);
        },
      };
    },
    async delete(name) {
      return buckets.delete(name);
    },
  };
}

/** 按 URL 分派：manifest 给 JSON，静帧给「字节数正好」的假 WebP */
function createFetchMock({ corruptId = '' } = {}) {
  return vi.fn(async (url) => {
    const target = String(url);
    if (target.endsWith('/manifest.json')) {
      return new Response(JSON.stringify(MANIFEST), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const id = target.match(/cat-(\d{2})\.s\.webp$/)?.[1];
    const item = MANIFEST.items.find((entry) => entry.id === id);
    if (!item) return new Response('not found', { status: 404 });
    const size = id === corruptId ? Math.max(1, item.stillBytes - 10) : item.stillBytes;
    return new Response(new Uint8Array(size), { status: 200 });
  });
}

let mod;
let fakeCaches;
let fetchMock;

const load = async () => {
  vi.resetModules();
  mod = await import('../../src/composables/useStickerPack.js');
  return mod;
};

beforeEach(async () => {
  vi.unstubAllGlobals();
  vi.stubGlobal('window', { location: { origin: ORIGIN } });
  fakeCaches = createFakeCaches();
  vi.stubGlobal('caches', fakeCaches);
  fetchMock = createFetchMock();
  vi.stubGlobal('fetch', fetchMock);
  await load();
});

describe('useStickerPack: 探测（零请求）', () => {
  it('没下载过 ⇒ idle，且一次 fetch 都没有', async () => {
    const status = await mod.ensureStickerPackStatus();
    expect(status).toBe('idle');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('环境没有 Cache Storage ⇒ unsupported，也不发请求', async () => {
    vi.stubGlobal('caches', undefined);
    await load();
    await expect(mod.ensureStickerPackStatus()).resolves.toBe('unsupported');
    await expect(mod.downloadStickerPack()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useStickerPack: 下载', () => {
  it('只拉静帧：manifest 1 次 + 50 张静帧，动图一张都不碰', async () => {
    await mod.ensureStickerPackStatus();
    const ok = await mod.downloadStickerPack();

    expect(ok).toBe(true);
    expect(mod.useStickerPack().status.value).toBe('ready');

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.filter((url) => url.endsWith('/manifest.json'))).toHaveLength(1);
    expect(urls.filter((url) => url.endsWith('.s.webp'))).toHaveLength(STICKER_PACK.count);
    expect(urls.some((url) => /cat-\d{2}\.webp$/.test(url))).toBe(false);

    const bucket = fakeCaches.buckets.get(STICKER_PACK.cacheName);
    // 50 张静帧 + 1 条完成标记
    expect(bucket.size).toBe(STICKER_PACK.count + 1);
  });

  it('进度走到满格，且带完成标记', async () => {
    await mod.ensureStickerPackStatus();
    await mod.downloadStickerPack();
    const state = mod.useStickerPack();
    expect(state.progress.value).toEqual({ done: STICKER_PACK.count, total: STICKER_PACK.count });
    expect(state.progressPercent.value).toBe(100);
    expect(
      fakeCaches.buckets
        .get(STICKER_PACK.cacheName)
        .has(new URL('/sticker-packs/mianqiu/v1/__complete', ORIGIN).href),
    ).toBe(true);
  });

  it('已下载的条目跳过：第二次只拉 manifest（断点续传）', async () => {
    await mod.ensureStickerPackStatus();
    await mod.downloadStickerPack();
    fetchMock.mockClear();

    await mod.downloadStickerPack();
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls).toEqual([expect.stringContaining('/manifest.json')]);
  });

  it('字节校验不过 ⇒ error，且不写完成标记', async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('window', { location: { origin: ORIGIN } });
    vi.stubGlobal('caches', fakeCaches);
    fetchMock = createFetchMock({ corruptId: '07' });
    vi.stubGlobal('fetch', fetchMock);
    await load();

    await mod.ensureStickerPackStatus();
    const ok = await mod.downloadStickerPack();
    expect(ok).toBe(false);
    const state = mod.useStickerPack();
    expect(state.status.value).toBe('error');
    expect(state.errorText.value).toContain('重试');
  });
});

describe('useStickerPack: 删除', () => {
  it('删除后回到 idle，整桶消失（下一次要重新下载）', async () => {
    await mod.ensureStickerPackStatus();
    await mod.downloadStickerPack();
    expect(fakeCaches.buckets.has(STICKER_PACK.cacheName)).toBe(true);

    await mod.removeStickerPack();
    expect(mod.useStickerPack().status.value).toBe('idle');
    expect(fakeCaches.buckets.has(STICKER_PACK.cacheName)).toBe(false);
  });

  it('删完再探测仍然是 idle（不会读回残留标记）', async () => {
    await mod.ensureStickerPackStatus();
    await mod.downloadStickerPack();
    await mod.removeStickerPack();

    await load();
    await expect(mod.ensureStickerPackStatus()).resolves.toBe('idle');
  });
});
