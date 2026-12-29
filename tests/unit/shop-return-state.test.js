/**
 * shop-return-state.test.js —— 商城两个详情/账户页「返回」接线守卫（2026-12-29）
 *
 * 审计结论：`LotteryDetailPage.vue` 与 `ShopAccountPanel.vue`（page 模式页头）的返回
 * 原来永远 `router.push` 回列表页 —— 站内进来丢列表滚动位置、还多压一条历史。
 * 修法与 ProfileMain 同口径（真源 `src/utils/profile-return-state.js`，只读复用）：
 *   · 有站内上一页（isInternalHistoryBack(window.history.state?.back)）→ router.back()；
 *   · 无站内来路（深链 / 刷新首条 / 站外进入）→ router.replace 到对应列表页，不压历史。
 *
 * 本仓没有 jsdom / @vue/test-utils，组件挂不起来：接线断言走「源码截取 + new Function
 * 直跑」的既有先例（见 tests/unit/profile-return-state.test.js 的 ProfileMain.goBack 接线）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isInternalHistoryBack } from '../../src/utils/profile-return-state.js';
import { extractArrowFn, scriptSection, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (p) => stripComments(scriptSection(read(p)));

const LOTTERY_FALLBACK = { path: '/shop', query: { tab: 'lottery' } };
const ACCOUNT_FALLBACK = '/shop';

const buildGoBack = (file, { historyBack, withWindow = true } = {}) => {
  const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() };
  const windowObj = withWindow
    ? { history: { state: historyBack === undefined ? null : { back: historyBack }, length: 1 } }
    : undefined;
  const goBack = new Function(
    'router',
    'isInternalHistoryBack',
    'window',
    `${extractArrowFn(scriptOf(file), 'goBack')}\nreturn goBack;`,
  )(router, isInternalHistoryBack, windowObj);
  return { goBack, router };
};

describe('LotteryDetailPage.goBack 接线', () => {
  const FILE = 'src/views/Shop/LotteryDetailPage.vue';

  it('站内来路（列表 push 进来）→ router.back()，不 replace / push', () => {
    const { goBack, router } = buildGoBack(FILE, { historyBack: '/shop?tab=lottery' });
    goBack();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('深链直开（无站内来路）→ replace 到 /shop?tab=lottery，不 push 多压历史', () => {
    for (const historyBack of [
      null,
      undefined,
      '',
      'https://example.com',
      '//evil.com',
      '/undefined',
    ]) {
      const { goBack, router } = buildGoBack(FILE, { historyBack });
      goBack();
      expect(router.replace).toHaveBeenCalledWith(LOTTERY_FALLBACK);
      expect(router.back).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
    }
  });

  it('无 window（异常环境）按无来路兜底，不抛错', () => {
    const { goBack, router } = buildGoBack(FILE, { withWindow: false });
    expect(() => goBack()).not.toThrow();
    expect(router.replace).toHaveBeenCalledWith(LOTTERY_FALLBACK);
  });

  it('不再无条件 push 列表页（撤掉修复即红）', () => {
    expect(extractArrowFn(scriptOf(FILE), 'goBack')).not.toContain('router.push');
  });
});

describe('ShopAccountPanel.goBack 接线（page 模式页头返回）', () => {
  const FILE = 'src/views/Shop/ShopAccountPanel.vue';

  it('站内来路（购物袋头像等 push 进来）→ router.back()，不 replace / push', () => {
    const { goBack, router } = buildGoBack(FILE, { historyBack: '/shop/bag' });
    goBack();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('深链直开（无站内来路）→ replace 回原目标 /shop，不 push 多压历史', () => {
    for (const historyBack of [null, undefined, '', 'https://example.com', '/\\evil.com']) {
      const { goBack, router } = buildGoBack(FILE, { historyBack });
      goBack();
      expect(router.replace).toHaveBeenCalledWith(ACCOUNT_FALLBACK);
      expect(router.back).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
    }
  });

  it('不再无条件 push 列表页（撤掉修复即红）', () => {
    expect(extractArrowFn(scriptOf(FILE), 'goBack')).not.toContain('router.push');
  });
});
