import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const manager = read('src/components/AddressManager.vue');
const account = read('src/views/Shop/ShopAccountPanel.vue');
const sharedScript = manager.match(/<script>([\s\S]*?)<\/script>/)?.[1] || '';
const {
  switchDefaultAddress,
  saveAddressWithDefault,
  verifySingleDefault,
  reconcileDefaultAddresses,
} = new Function(
  `${sharedScript.replace(/\bexport\s+/g, '')}\nreturn { switchDefaultAddress, saveAddressWithDefault, verifySingleDefault, reconcileDefaultAddresses };`,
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

const addressClient = ({
  clearError = null,
  setError = null,
  restoreError = null,
  snapshot = [],
  selectError = null,
  clearThrows = false,
  setThrows = false,
  restoreThrows = false,
  insertError = null,
} = {}) => {
  const calls = [];
  const supabase = {
    from: (table) => ({
      select: () => {
        const filters = [];
        const query = {
          eq: (field, value) => {
            filters.push([field, value]);
            return query;
          },
          then: (resolvePromise, rejectPromise) => {
            calls.push({ table, filters, operation: 'select' });
            return Promise.resolve({ data: snapshot, error: selectError }).then(
              resolvePromise,
              rejectPromise,
            );
          },
        };
        return query;
      },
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
            const isSet = payload.is_default === true && trueCalls === 1;
            const isRestore = payload.is_default === true && trueCalls > 1;
            if (
              (isSet && setThrows) ||
              (isRestore && restoreThrows) ||
              (!payload.is_default && clearThrows)
            ) {
              return Promise.reject(new Error('network down')).then(resolvePromise, rejectPromise);
            }
            const error = isSet
              ? setError
              : payload.is_default === true
                ? restoreError
                : clearError;
            return Promise.resolve({ error }).then(resolvePromise, rejectPromise);
          },
        };
        return query;
      },
      insert: (payload) => {
        calls.push({ table, payload, operation: 'insert' });
        return Promise.resolve({ error: insertError });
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
    verifySingleDefault,
    reconcileDefaultAddresses,
  });

const writesOf = (calls) => calls.filter((call) => call.payload);

describe('默认地址切换一致性', () => {
  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s clear 失败不得写 set-new，也不得提示成功', async (_label, source) => {
    const client = addressClient({ clearError: new Error('clear failed') });
    const notice = vi.fn();
    const handler = dependencies(source, { client, addresses: ref([]), notice });

    await handler({ id: 'new-1' });

    expect(writesOf(client.calls)).toHaveLength(1);
    expect(writesOf(client.calls)[0].payload).toEqual({ is_default: false });
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice.mock.calls[0][0]).toContain('失败');
    expect(notice.mock.calls[0][0]).not.toContain('已将地址设为默认');
    expect(notice.mock.calls[0][0]).not.toContain('已设为默认');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s set 失败后恢复旧默认，并报告恢复结果', async (_label, source) => {
    const client = addressClient({
      setError: new Error('set failed'),
      snapshot: [{ id: 'old-1', is_default: true }],
    });
    const notice = vi.fn();
    const oldDefault = { id: 'old-1', is_default: true };
    const handler = dependencies(source, {
      client,
      addresses: ref([oldDefault]),
      notice,
    });

    await handler({ id: 'new-1' });

    expect(writesOf(client.calls).map((call) => call.payload.is_default)).toEqual([
      false,
      true,
      true,
    ]);
    expect(writesOf(client.calls).at(-1).filters).toContainEqual(['id', 'old-1']);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('恢复'), 'error');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 回滚快照取自数据库，内存列表过期也能恢复旧默认', async (_label, source) => {
    const client = addressClient({
      setError: new Error('set failed'),
      snapshot: [{ id: 'db-old', is_default: true }],
    });
    const notice = vi.fn();
    // 内存里没有任何默认（stale）；真正的旧默认只有数据库知道
    const handler = dependencies(source, { client, addresses: ref([]), notice });

    await handler({ id: 'new-1' });

    expect(writesOf(client.calls).at(-1).filters).toContainEqual(['id', 'db-old']);
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 已默认地址是安全 no-op，不写库也不报失败', async (_label, source) => {
    const client = addressClient({ snapshot: [{ id: 'same-1', is_default: true }] });
    const notice = vi.fn();
    const handler = dependencies(source, {
      client,
      addresses: ref([{ id: 'same-1', is_default: true }]),
      notice,
    });

    await handler({ id: 'same-1', is_default: true });

    expect(writesOf(client.calls)).toHaveLength(0);
    expect(notice).not.toHaveBeenCalledWith(expect.stringContaining('失败'), 'error');
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('已是默认'), 'info');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s clear 抛错同样归一为失败，且不写 set-new', async (_label, source) => {
    const client = addressClient({ clearThrows: true, snapshot: [{ id: 'old-1' }] });
    const notice = vi.fn();
    const handler = dependencies(source, { client, addresses: ref([]), notice });

    await handler({ id: 'new-1' });

    expect(writesOf(client.calls).map((call) => call.payload.is_default)).toEqual([false]);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('无法清除'), 'error');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 回滚自身抛错时报告恢复失败，而不是静默成功', async (_label, source) => {
    const client = addressClient({
      setThrows: true,
      restoreThrows: true,
      snapshot: [{ id: 'old-1' }],
    });
    const notice = vi.fn();
    const handler = dependencies(source, { client, addresses: ref([]), notice });

    await handler({ id: 'new-1' });

    expect(notice).toHaveBeenCalledWith(expect.stringContaining('恢复失败'), 'error');
  });

  it('无旧默认时 set 失败不得声称 restored', async () => {
    const client = addressClient({ setError: new Error('set failed'), snapshot: [] });
    const result = await switchDefaultAddress({
      addr: { id: 'new-1' },
      addresses: [],
      supabase: client.supabase,
      userId: 'user-1',
    });

    expect(result).toMatchObject({
      ok: false,
      phase: 'set',
      previousDefault: null,
      restored: false,
    });
  });

  const saveHandler = (source, { client, notice, loadAddresses = async () => ({ error: null }) }) =>
    compileHandler(source, 'saveAddress', {
      userInfo: ref({ id: 'user-1' }),
      form: {
        recipient: '张三',
        phone: '13800000000',
        region: '',
        detail: '某路 1 号',
        tag: '',
        is_default: true,
      },
      addresses: ref([{ id: 'old-1', is_default: true }]),
      editingId: ref(null),
      saving: ref(false),
      supabase: client.supabase,
      loadAddresses,
      closeAddressForm: () => {},
      showNotice: notice,
      showToast: notice,
      logger: { warn: vi.fn(), error: vi.fn() },
      saveAddressWithDefault,
      verifySingleDefault,
      validateAddressForm: () => true,
      clearDefaultOthers: async () => {},
    });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 保存为默认失败后补偿旧默认，且不提示已保存为默认', async (_label, source) => {
    const client = addressClient({
      insertError: new Error('insert failed'),
      snapshot: [{ id: 'old-1' }],
    });
    const notice = vi.fn();
    const handler = saveHandler(source, { client, notice });

    await handler();

    expect(writesOf(client.calls).at(-1).filters).toContainEqual(['id', 'old-1']);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('恢复'), 'error');
    expect(notice).not.toHaveBeenCalledWith(expect.stringContaining('已保存为默认'), 'info');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 重载失败时不得报纯成功，并按本地状态修正默认标记', async (_label, source) => {
    const client = addressClient({ snapshot: [] });
    const notice = vi.fn();
    const list = ref([
      { id: 'old-1', is_default: true },
      { id: 'new-1', is_default: false },
    ]);
    const handler = dependencies(source, {
      client,
      addresses: list,
      notice,
      loadAddresses: async () => ({ error: new Error('reload failed') }),
    });

    await handler({ id: 'new-1' });

    expect(notice).toHaveBeenCalledWith(expect.stringContaining('刷新失败'), 'info');
    expect(notice).not.toHaveBeenCalledWith(
      _label === 'AddressManager' ? '已将地址设为默认' : '已设为默认',
    );
    const defaults = list.value.filter((item) => item.is_default);
    expect(defaults.map((item) => item.id)).toEqual(['new-1']);
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 重载结果出现多个默认时报告异常并修正为唯一默认', async (_label, source) => {
    const client = addressClient({ snapshot: [] });
    const notice = vi.fn();
    const list = ref([]);
    const handler = dependencies(source, {
      client,
      addresses: list,
      notice,
      loadAddresses: async () => {
        list.value = [
          { id: 'new-1', is_default: true },
          { id: 'old-1', is_default: true },
        ];
        return { addresses: list.value, error: null };
      },
    });

    await handler({ id: 'new-1' });

    expect(notice).toHaveBeenCalledWith(expect.stringContaining('异常'), 'info');
    expect(list.value.filter((item) => item.is_default).map((item) => item.id)).toEqual(['new-1']);
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 重载与写入一致时给出纯成功提示', async (_label, source) => {
    const client = addressClient({ snapshot: [] });
    const notice = vi.fn();
    const list = ref([]);
    const handler = dependencies(source, {
      client,
      addresses: list,
      notice,
      loadAddresses: async () => {
        list.value = [
          { id: 'new-1', is_default: true },
          { id: 'old-1', is_default: false },
        ];
        return { addresses: list.value, error: null };
      },
    });

    await handler({ id: 'new-1' });

    expect(notice).toHaveBeenCalledWith(
      _label === 'AddressManager' ? '已将地址设为默认' : '已设为默认',
    );
    expect(notice).not.toHaveBeenCalledWith(expect.stringContaining('刷新失败'), 'info');
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 保存为默认后重载失败时不报纯「已保存为默认」', async (_label, source) => {
    const client = addressClient({ snapshot: [] });
    const notice = vi.fn();
    const handler = saveHandler(source, {
      client,
      notice,
      loadAddresses: async () => ({ error: new Error('reload failed') }),
    });

    await handler();

    expect(notice).toHaveBeenCalledWith(expect.stringContaining('刷新失败'), 'info');
    expect(notice).not.toHaveBeenCalledWith(
      _label === 'AddressManager' ? '地址已保存为默认' : '已保存为默认',
    );
  });

  it.each([
    ['AddressManager', manager],
    ['ShopAccountPanel', account],
  ])('%s 无旧默认时 set 失败明确提示当前无默认', async (_label, source) => {
    const client = addressClient({ setError: new Error('set failed'), snapshot: [] });
    const notice = vi.fn();
    const handler = dependencies(source, { client, addresses: ref([]), notice });

    await handler({ id: 'new-1' });

    expect(notice).toHaveBeenCalledWith(expect.stringContaining('当前无默认地址'), 'error');
  });

  it('商城账户面板复用 AddressManager 的切换状态机', () => {
    expect(account).toContain("from '@/components/AddressManager.vue'");
    expect(account).toContain('switchDefaultAddress');
  });
});
