import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../src', path), 'utf8');

const api = vi.hoisted(() => ({
  updateResult: { data: { id: 'o1', status: 'shipped' }, error: null },
  selectResult: { data: [], error: null },
  rpcResult: { data: { ok: true, message: 'ORDER_CANCELLED' }, error: null },
}));

vi.mock('@/utils/supabase-client.js', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ order: () => ({ limit: async () => api.selectResult }) }) }),
      update: () => ({
        eq: () => ({ select: () => ({ maybeSingle: async () => api.updateResult }) }),
      }),
    }),
    rpc: async () => api.rpcResult,
  },
}));

const resetApi = () => {
  api.updateResult = { data: { id: 'o1', status: 'shipped' }, error: null };
  api.selectResult = { data: [], error: null };
  api.rpcResult = { data: { ok: true, message: 'ORDER_CANCELLED' }, error: null };
};
afterEach(resetApi);

describe('fulfillment error classification (behavior)', () => {
  it('maps transport/auth/5xx/offline to distinct categories and never defaults to OFFLINE', async () => {
    const { classifyFulfillmentError } =
      await import('../../src/views/DataManagement/composables/fulfillment-error.js');
    const cases = [
      [{ status: 401 }, 'AUTH_EXPIRED'],
      [{ code: 'AUTH_EXPIRED' }, 'AUTH_EXPIRED'],
      [{ status: 403 }, 'FORBIDDEN'],
      [{ code: '42501' }, 'FORBIDDEN'],
      [{ status: 503 }, 'SERVER_ERROR'],
      [{ name: 'TypeError' }, 'OFFLINE'],
      [{ code: 'OFFLINE' }, 'OFFLINE'],
      // 无状态、无网络异常的普通业务失败：REQUEST_ERROR，绝不能是 OFFLINE
      [{ message: 'ORDER_NOT_CANCELLABLE' }, 'REQUEST_ERROR'],
      [{ code: 'ORDER_NOT_CANCELLABLE' }, 'REQUEST_ERROR'],
      [{}, 'REQUEST_ERROR'],
    ];
    for (const [error, expected] of cases) {
      expect(classifyFulfillmentError(error).category, JSON.stringify(error)).toBe(expected);
    }
  });

  it('never leaks the raw server message into the displayed text', async () => {
    const { fulfillmentErrorText } =
      await import('../../src/views/DataManagement/composables/fulfillment-error.js');
    const text = fulfillmentErrorText({ status: 500, message: 'SECRET internal rls_policy_users' });
    expect(text).toContain('SERVER_ERROR');
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('rls_policy_users');
  });
});

describe('shop API preserves retryable error metadata', () => {
  it('advanceShopOrderStatus returns the raw error (code preserved) instead of swallowing it', async () => {
    const { advanceShopOrderStatus } = await import('../../src/utils/api/shop-orders-api.js');
    api.updateResult = { data: null, error: { code: '42501', message: 'row-level security' } };
    const result = await advanceShopOrderStatus('o1', 'shipped');
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ code: '42501' });
  });

  it('advanceUserGiftStatus keeps error metadata for the workbench classifier', async () => {
    const { advanceUserGiftStatus } = await import('../../src/utils/api/shop-orders-api.js');
    api.updateResult = { data: null, error: { status: 503, message: 'gateway' } };
    const result = await advanceUserGiftStatus('g1', 'shipped');
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ status: 503 });
  });

  it('adminCancelShopOrder returns the raw RPC error for 401/5xx classification', async () => {
    const { adminCancelShopOrder } = await import('../../src/utils/api/shop-orders-api.js');
    api.rpcResult = { data: null, error: { status: 401, message: 'jwt expired' } };
    const result = await adminCancelShopOrder('o1');
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ status: 401 });
  });

  it('fetchMyShopOrders surfaces a read error as a value (panel can retry, not show empty)', async () => {
    const { fetchMyShopOrders } = await import('../../src/utils/api/shop-orders-api.js');
    api.selectResult = { data: null, error: { code: 'PGRST500', message: 'boom' } };
    const result = await fetchMyShopOrders('user-1');
    expect(result.data).toEqual([]);
    expect(result.error).toBeTruthy();
  });
});

describe('component wiring consumes async errors (guards)', () => {
  it('OrderPanel consumes fetchMyOrders() error and never shows the empty state on failure', () => {
    const source = read('views/Shop/OrderPanel.vue');
    expect(source).toContain('const loadError = ref(false)');
    expect(source).toMatch(/const \{ data, error \} = await fetchMyOrders\(/);
    expect(source).toMatch(/if \(error\)[\s\S]*?loadError\.value = true/);
    expect(source).toMatch(/v-else-if="loadError"[\s\S]*?@click="loadOrders"/);
    expect(source).toMatch(/v-else-if="!visibleOrders\.length"/);
  });

  it('ShopConsole hides the "select a product" empty state and retries on load failure', () => {
    const source = read('views/ShopConsole/index.vue');
    expect(source).toContain('const loadError = ref(false)');
    expect(source).toMatch(/v-if="loadError"[\s\S]*?@click="loadProducts\(\)"/);
    expect(source).toMatch(/v-else-if="!loadError" class="selection-empty/);
    expect(source).toMatch(/v-if="!filteredProducts\.length && !loadError"/);
  });

  it('ShopConsole batch save reports counts, refreshes successful items, and always resets isSaving', () => {
    const source = read('views/ShopConsole/index.vue');
    expect(source).toMatch(/const failures = \[\]/);
    expect(source).toMatch(
      /for \(const id of \[\.\.\.dirtyIds\]\)[\s\S]*?catch[\s\S]*?failures\.push/,
    );
    expect(source).toContain('成功 ${savedCount} / 失败 ${failures.length}');
    expect(source).toContain('失败项：');
    expect(source).toMatch(
      /if \(savedCount > 0\)[\s\S]*?invalidateProductsCache\(\)[\s\S]*?refreshSavedProducts\(savedPairs\)/,
    );
    expect(source).toMatch(
      /async function saveAll\(\)[\s\S]*?finally\s*\{[\s\S]*?isSaving\.value = false/,
    );
  });
});
