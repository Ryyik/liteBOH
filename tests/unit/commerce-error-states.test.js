import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../src', path), 'utf8');

describe('commerce asynchronous error states', () => {
  it('orders keep a retryable error instead of rendering an empty state', () => {
    const source = read('views/Shop/OrderPanel.vue');
    expect(source).toContain('const loadError = ref(false)');
    expect(source).toMatch(/v-else-if="loadError"[\s\S]*?@click="loadOrders"/);
    expect(source).toMatch(/v-else-if="!visibleOrders.length"/);
    expect(source).toMatch(/catch[\s\S]*?loadError\.value = true/);
  });

  it('ShopConsole exposes load errors and suppresses the empty list', () => {
    const source = read('views/ShopConsole/index.vue');
    expect(source).toContain('const loadError = ref(false)');
    expect(source).toMatch(/v-if="loadError"[\s\S]*?@click="loadProducts\(\)"/);
    expect(source).toMatch(/v-if="!filteredProducts.length && !loadError"/);
    expect(source).toMatch(/catch[\s\S]*?loadError\.value = true/);
  });

  it('batch save continues after failures and reports both counts and failed items', () => {
    const source = read('views/ShopConsole/index.vue');
    expect(source).toMatch(/const failures = \[\]/);
    expect(source).toMatch(
      /for \(const id of \[\.\.\.dirtyIds\]\)[\s\S]*?catch[\s\S]*?failures\.push/,
    );
    expect(source).toContain('成功 ${savedCount} / 失败 ${failures.length}');
    expect(source).toContain('失败项：');
    expect(source).toMatch(/if \(!failures\.length\)[\s\S]*?loadProducts\(lastId\)/);
  });

  it('fulfillment errors expose only classified, sanitized diagnostics', () => {
    const source = read('views/DataManagement/components/FulfillmentWorkbench.vue');
    expect(source).toContain('const fulfillmentErrorText =');
    expect(source).toContain('AUTH_EXPIRED');
    expect(source).toContain('FORBIDDEN');
    expect(source).toContain('OFFLINE');
    expect(source).toContain('SERVER_ERROR');
    expect(source).toMatch(/catch \(error\)[\s\S]*?fulfillmentErrorText\(error/);
    expect(source).not.toMatch(/showNotice\(`?推进失败：\$\{error\?\.message/);
  });
});
