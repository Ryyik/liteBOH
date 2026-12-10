import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useUserSpaceStatsStore } from '../../src/stores/user-space-stats.js';

const root = resolve(import.meta.dirname, '../..');
const mainSource = readFileSync(
  resolve(root, 'src/views/user-center/UserSpace/UserSpaceMain.vue'),
  'utf8',
);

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
    expect(store.cloudPlusUsage.limit).toBeGreaterThan(0);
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
  });

  it('宿主接线：stats/cloud/entries 来自 store，登出走 resetCloudUsage', () => {
    expect(mainSource).toContain('useUserSpaceStatsStore()');
    expect(mainSource).toContain('const userStats = userSpaceStatsStore.userStats');
    expect(mainSource).toContain('const cloudPlusUsage = userSpaceStatsStore.cloudPlusUsage');
    expect(mainSource).toContain('storeToRefs(userSpaceStatsStore)');
    expect(mainSource).toContain('userSpaceStatsStore.resetCloudUsage()');
    expect(mainSource).not.toMatch(/const userStats = shallowReactive\(/);
  });
});
