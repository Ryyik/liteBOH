import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const manager = read('src/components/AddressManager.vue');
const account = read('src/views/Shop/ShopAccountPanel.vue');
const sharedScript = manager.match(/<script>([\s\S]*?)<\/script>/)?.[1] || '';
const switchDefaultAddress = new Function(
  `${sharedScript.replace('export async function', 'async function')}\nreturn switchDefaultAddress;`,
)();
const ref = (value) => ({ value });

const compileHandler = (source, name, dependencies) => {
  const start = source.indexOf(`const ${name} = async`);
  if (start < 0) throw new Error(`missing handler: ${name}`);
  const end = source.indexOf('\n};', start);
  const handler = source.slice(start, end + 3);
  return new Function(...Object.keys(dependencies), `${handler}\nreturn ${name};`)(
    ...Object.values(dependencies),
  );
};

const addressClient = ({ clearError = null, setError = null, restoreError = null } = {}) => {
  const calls = [];
  const supabase = {
    from: (table) => ({
      update: (payload) => {
        const filters = [];
        const query = {
          eq: (field, value) => {
            filters.push([field, value]);
            return query;
          },
          then: (resolvePromise, rejectPromise) => {
            calls.push({ table, payload, filters });
            const trueCalls = calls.filter((call) => call.payload?.is_default === true).length;
            const error =
              payload.is_default === true
                ? trueCalls === 1
                  ? setError
                  : restoreError
                : clearError;
            return Promise.resolve({ error }).then(resolvePromise, rejectPromise);
          },
        };
        return query;
      },
      insert: (payload) => {
        calls.push({ table, payload, operation: 'insert' });
        return Promise.resolve({ error: null });
      },
    }),
  };
  return { supabase, calls };
};

const dependencies = (source, { client, addresses, notice, loadAddresses = async () => {} }) =>
  compileHandler(source, 'setDefaultAddress', {
    saving: ref(false),
    clearDefaultOthers: async () => {
      const result = await client.supabase
        .from('user_addresses')
        .update({ is_default: false })
        .eq('user_id', 'user-1')
        .eq('is_default', true);
      if (result.error) throw result.error;
    },
    supabase: client.supabase,
    loadAddresses,
    showNotice: notice,
    showToast: notice,
    logger: { error: vi.fn(), warn: vi.fn() },
    addresses,
    userInfo: ref({ id: 'user-1' }),
    switchDefaultAddress,
  });

describe('默认地址切换一致性', () => {
  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s clear 失败不得写 set-new，也不得提示成功', async (_label, source) => {
    const client = addressClient({ clearError: new Error('clear failed') });
    const notice = vi.fn();
    const handler = dependencies(source, { client, addresses: ref([]), notice });

    await handler({ id: 'new-1' });

    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].payload).toEqual({ is_default: false });
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice.mock.calls[0][0]).toContain('失败');
    expect(notice.mock.calls[0][0]).not.toContain('已将地址设为默认');
    expect(notice.mock.calls[0][0]).not.toContain('已设为默认');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s set 失败后恢复旧默认，并报告恢复结果', async (_label, source) => {
    const client = addressClient({ setError: new Error('set failed') });
    const notice = vi.fn();
    const oldDefault = { id: 'old-1', is_default: true };
    const handler = dependencies(source, {
      client,
      addresses: ref([oldDefault]),
      notice,
    });

    await handler({ id: 'new-1' });

    expect(client.calls.map((call) => call.payload.is_default)).toEqual([false, true, true]);
    expect(client.calls.at(-1).filters).toContainEqual(['id', 'old-1']);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('恢复'), 'error');
  });

  it('商城账户面板复用 AddressManager 的切换状态机', () => {
    expect(account).toContain("from '@/components/AddressManager.vue'");
    expect(account).toContain('switchDefaultAddress');
  });
});
