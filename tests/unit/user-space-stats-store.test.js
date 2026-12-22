import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useUserSpaceStatsStore } from '../../src/stores/user-space-stats.js';
import { DEFAULT_CLOUD_STORAGE_LIMIT_BYTES } from '../../src/utils/subscription-benefits.js';

const root = resolve(import.meta.dirname, '../..');
const mainSource = readFileSync(
  resolve(root, 'src/views/user-center/UserSpace/UserSpaceMain.vue'),
  'utf8',
);
const authSource = readFileSync(resolve(root, 'src/stores/auth.ts'), 'utf8');
const statsCloudSource = readFileSync(
  resolve(root, 'src/views/user-center/UserSpace/composables/useUserSpaceStatsCloudData.js'),
  'utf8',
);
const userSpaceApiSource = readFileSync(resolve(root, 'src/utils/api/user-space-api.js'), 'utf8');

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('userSpaceStats store（S6）', () => {
  it('初始值与旧版宿主一致', () => {
    const store = useUserSpaceStatsStore();
    expect(store.userStats).toMatchObject({
      posts: 0,
      points: 0,
      rank: 0,
      followers: 0,
      following: 0,
    });
    expect(store.cloudPlusUsage.loaded).toBe(false);
    expect(store.cloudPlusUsage.used).toBe(0);
    // 2026-12-16：used / limit 语义变为字节，默认 = free 档 500MB
    expect(store.cloudPlusUsage.limit).toBe(DEFAULT_CLOUD_STORAGE_LIMIT_BYTES);
    expect(store.cloudPlusUsage.limit).toBe(524288000);
    expect(store.myCloudEntries).toEqual([]);
  });

  it('resetStats / resetCloudUsage 只清约定字段（followers/following 不动，与旧行为一致）', () => {
    const store = useUserSpaceStatsStore();
    Object.assign(store.userStats, { posts: 9, points: 8, rank: 7, followers: 3, following: 2 });
    Object.assign(store.cloudPlusUsage, { loaded: true, used: 5, limit: 999 });

    store.resetStats();
    store.resetCloudUsage();

    expect(store.userStats).toMatchObject({
      posts: 0,
      points: 0,
      rank: 0,
      followers: 3,
      following: 2,
    });
    expect(store.cloudPlusUsage.loaded).toBe(false);
    expect(store.cloudPlusUsage.used).toBe(0);
    expect(store.cloudPlusUsage.limit).not.toBe(999);
    expect(store.cloudPlusUsage.limit).toBe(DEFAULT_CLOUD_STORAGE_LIMIT_BYTES);
  });

  it('宿主接线：stats/cloud/entries 来自 store，登出走 resetAll', () => {
    expect(mainSource).toContain('useUserSpaceStatsStore()');
    expect(mainSource).toContain('const userStats = userSpaceStatsStore.userStats');
    expect(mainSource).toContain('const cloudPlusUsage = userSpaceStatsStore.cloudPlusUsage');
    expect(mainSource).toContain('storeToRefs(userSpaceStatsStore)');
    expect(mainSource).toContain('userSpaceStatsStore.resetAll()');
    expect(mainSource).not.toContain('resetUserStats');
    expect(mainSource).not.toMatch(/const userStats = shallowReactive\(/);
  });

  it('resetAll：登出/换号把 followers/following 与公开笔记一并清掉', () => {
    const store = useUserSpaceStatsStore();
    Object.assign(store.userStats, { posts: 9, points: 8, rank: 7, followers: 3, following: 2 });
    Object.assign(store.cloudPlusUsage, { loaded: true, used: 5, limit: 999 });
    store.myCloudEntries = [{ id: 'a-note', visibility: 'public' }];

    store.resetAll();

    expect(store.userStats).toEqual({
      posts: 0,
      points: 0,
      rank: 0,
      followers: 0,
      following: 0,
    });
    expect(store.cloudPlusUsage).toMatchObject({ loaded: false, used: 0 });
    expect(store.cloudPlusUsage.limit).not.toBe(999);
    expect(store.cloudPlusUsage.limit).toBe(DEFAULT_CLOUD_STORAGE_LIMIT_BYTES);
    // 反证：上一个账号的公开笔记不能留在下一个账号的作品格里
    expect(store.myCloudEntries).toEqual([]);
  });

  it('软登出接线：auth resetState 必须清这个常驻 store（漏一个就跨账号残留）', () => {
    expect(authSource).toContain("import('@/stores/user-space-stats.js')");
    expect(authSource).toContain('useUserSpaceStatsStore().resetAll()');
    // loadResetStores 的 Promise.all 解构与 use 调用数量必须一致，漏一个会拿到 undefined
    const destructure =
      authSource.match(
        /const \[\s*notificationStoreModule,[\s\S]*?\] = await loadResetStores\(\);/,
      )?.[0] ?? '';
    expect(destructure).toContain('userSpaceStatsStoreModule');
  });

  it('直连统计查询挂 abortSignal；作品格 Cloud 条目取数也带 keyed signal', () => {
    const signalCalls = userSpaceApiSource.match(/\.abortSignal\(signal\)/g) || [];
    // 4 个并行计数/积分查询 + 排名查询，全部挂真实网络取消
    expect(signalCalls.length).toBeGreaterThanOrEqual(5);
    expect(statsCloudSource).not.toContain('supabase.from');
    expect(statsCloudSource).toContain(
      "createKeyedAbortController(abortControllers, 'cloud-entries')",
    );
    expect(statsCloudSource).toMatch(
      /listMyCloudEntries\(\{\s*userId,\s*limit: 500,\s*signal: abortController\.signal,?\s*\}\)/,
    );
  });

  it('摘要 / 云条 / 作品格三条回包都按 userId 守卫（软登出不 reload，旧包会写进常驻 store）', () => {
    // 聚合摘要：发起时快照，回包时比对
    expect(statsCloudSource).toContain('const requestedUserId = userId;');
    expect(statsCloudSource).toContain(
      "if (String(userInfo.value.id || '').trim() !== requestedUserId) return false;",
    );
    // 云用量与作品格两条 await 后的写入点
    const guards = statsCloudSource.match(
      /if \(String\(userInfo\.value\.id \|\| ''\)\.trim\(\) !== userId\) return;/g,
    );
    expect(guards?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});
