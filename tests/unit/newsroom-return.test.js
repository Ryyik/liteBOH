/**
 * 资讯返回与 ?news= 清理守卫（Lane 6 B3）。
 *
 * 三条行为：
 *  1) NewsDetailPage.backToNewsroom：上一条是站内 /newsroom（含 query）→ router.back()
 *     原路回去（保住 tab/filter/q 与滚动）；其余情况 router.replace('/newsroom') 兜底、不压历史。
 *  2) NewsDetailPage.openInIsland：用 replace 打开列表岛，不新增前向条目
 *     （否则「详情 → 列表(岛) → 详情」前进堆叠/套娃）。
 *  3) Newsroom 关岛：?news= 存在时 replace 掉它并保留 tab/filter/q，且恢复滚动位置
 *     （同路径仅 query 变更时路由 scrollBehavior 会返回 top:0）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isInternalHistoryBack } from '../../src/utils/profile-return-state.js';
import { extractArrowFn, scriptSection, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

const DETAIL_FILE = 'src/views/Newsroom/NewsDetailPage.vue';
const NEWSROOM_FILE = 'src/views/Newsroom/index.vue';

const detailScript = stripComments(scriptSection(read(DETAIL_FILE)));
const newsroomScript = stripComments(scriptSection(read(NEWSROOM_FILE)));

const detailHelperCode = extractArrowFn(detailScript, 'isNewsroomHistoryBack');
const detailHistoryQueryCode = extractArrowFn(detailScript, 'getNewsroomHistoryQuery');
const detailHandlerCode = extractArrowFn(detailScript, 'backToNewsroom');
const detailOpenIslandCode = extractArrowFn(detailScript, 'openInIsland');
const newsroomClearCode = extractArrowFn(newsroomScript, 'clearNewsDeepLinkQuery');

const runBackToNewsroom = (historyBack, { withWindow = true } = {}) => {
  const router = { back: vi.fn(), push: vi.fn(), replace: vi.fn() };
  const windowObj = withWindow
    ? { history: { state: historyBack === undefined ? null : { back: historyBack } } }
    : undefined;
  const fn = new Function(
    'router',
    'window',
    'isInternalHistoryBack',
    `${detailHelperCode}\n${detailHandlerCode}\nreturn backToNewsroom;`,
  )(router, windowObj, isInternalHistoryBack);
  fn();
  return router;
};

const runClearNewsDeepLinkQuery = async ({
  query = { tab: 'activities', filter: 'news:event', q: '方块', news: '42' },
  scrollY = 320,
  replaceResult = Promise.resolve(),
} = {}) => {
  const order = [];
  const route = { query };
  const router = {
    push: vi.fn(),
    replace: vi.fn(() => {
      order.push('replace');
      return replaceResult;
    }),
  };
  const nextTick = vi.fn(() => {
    order.push('nextTick');
    return Promise.resolve();
  });
  const windowObj = {
    scrollY,
    scrollTo: vi.fn((arg) => order.push(['scrollTo', arg])),
  };
  const fn = new Function(
    'route',
    'router',
    'nextTick',
    'window',
    `${newsroomClearCode}\nreturn clearNewsDeepLinkQuery;`,
  )(route, router, nextTick, windowObj);
  await fn();
  return { route, router, nextTick, windowObj, order };
};

describe('NewsDetailPage.backToNewsroom（Lane 6 B3）', () => {
  it('复用 isInternalHistoryBack 判据，不再一律 push / 不用 history.length', () => {
    expect(detailScript).toMatch(
      /import\s*\{[^}]*\bisInternalHistoryBack\b[^}]*\}\s*from\s*'@\/utils\/profile-return-state\.js'/,
    );
    expect(detailHandlerCode).not.toContain('router.push');
    expect(detailScript).not.toMatch(/history\.length/);
  });

  it.each([
    '/newsroom',
    '/newsroom?tab=activities',
    '/newsroom?tab=activities&filter=news:event&q=方块',
    '/newsroom?filter=show:all',
    '/newsroom?news=42',
    '/newsroom/',
    '  /newsroom?tab=activities  ',
  ])('上一条是站内资讯列表 %j → router.back()，不 replace/push', (historyBack) => {
    const router = runBackToNewsroom(historyBack);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    [null],
    [undefined],
    [''],
    ['https://example.com/newsroom'],
    ['//evil.com/newsroom'],
    ['/\\evil.com/newsroom'],
    ['/undefined'],
    ['/'],
    ['/search?q=vue'],
    ['/newsrooming'],
    ['/newsroom/sub'],
    ['/newsroom?q=a b'],
  ])('上一条不是 /newsroom 或无站内来路 %j → replace 兜底，不 back / push', (historyBack) => {
    const router = runBackToNewsroom(historyBack);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith({ path: '/newsroom' });
    expect(router.back).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('没有 window（非浏览器环境）→ replace 兜底', () => {
    const router = runBackToNewsroom(null, { withWindow: false });
    expect(router.replace).toHaveBeenCalledWith({ path: '/newsroom' });
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe('NewsDetailPage.openInIsland（Lane 6 B3）', () => {
  const runOpenInIsland = (historyBack, { withWindow = true, newsId = '42' } = {}) => {
    const router = { push: vi.fn(), replace: vi.fn() };
    const windowObj = withWindow
      ? { history: { state: historyBack === undefined ? null : { back: historyBack } } }
      : undefined;
    const fn = new Function(
      'router',
      'newsId',
      'window',
      'isInternalHistoryBack',
      `${detailHelperCode}\n${detailHistoryQueryCode}\n${detailOpenIslandCode}\nreturn openInIsland;`,
    )(router, { value: newsId }, windowObj, isInternalHistoryBack);
    fn();
    return router;
  };

  it('改用 router.replace 打开列表岛，不新增前向历史条目', () => {
    const router = runOpenInIsland(null);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith({ path: '/newsroom', query: { news: '42' } });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('上一页是带上下文的资讯列表时带回 tab/filter/q（去掉 news），关岛不丢列表上下文', () => {
    const router = runOpenInIsland('/newsroom?tab=activities&filter=news:event&q=方块&news=old');
    expect(router.replace).toHaveBeenCalledWith({
      path: '/newsroom',
      query: { tab: 'activities', filter: 'news:event', q: '方块', news: '42' },
    });
  });

  it('上一页不是资讯列表（或无 window）时只带 news', () => {
    for (const options of [
      { historyBack: '/news/99' },
      { historyBack: 'https://evil.example/newsroom' },
      { historyBack: '/newsrooming' },
      { withWindow: false },
    ]) {
      const router = runOpenInIsland(options.historyBack, options);
      expect(router.replace).toHaveBeenCalledWith({
        path: '/newsroom',
        query: { news: '42' },
      });
    }
  });
});

describe('Newsroom 关闭 ?news= 详情岛（Lane 6 B3）', () => {
  it('showModal 的 onClose 接上清 query（× / Esc 关岛即摘掉 ?news=）', () => {
    const showModalCode = extractArrowFn(newsroomScript, 'showModal');
    const onCloseAt = showModalCode.indexOf('onClose:');
    expect(onCloseAt).toBeGreaterThan(-1);
    expect(showModalCode.slice(onCloseAt)).toContain('clearNewsDeepLinkQuery()');
  });

  it('replace 去掉 news 并保留 tab/filter/q；恢复原滚动位置', async () => {
    const { route, router, nextTick, windowObj, order } = await runClearNewsDeepLinkQuery();

    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith({
      path: '/newsroom',
      query: { tab: 'activities', filter: 'news:event', q: '方块', news: undefined },
    });
    // 原始 route.query 不被就地改写
    expect(route.query.news).toBe('42');
    // 同路径只换 query + replace 不新增历史
    expect(router.replace.mock.calls[0][0].path).toBe('/newsroom');

    expect(windowObj.scrollTo).toHaveBeenCalledTimes(1);
    expect(windowObj.scrollTo).toHaveBeenCalledWith({ top: 320, behavior: 'auto' });
    expect(nextTick.mock.calls.length).toBeGreaterThanOrEqual(2);
    // 顺序：先 replace → 等 nextTick 落定 → 最后写回滚动（抵消 scrollBehavior 的 top:0）
    expect(order[0]).toBe('replace');
    expect(order.at(-1)).toEqual(['scrollTo', { top: 320, behavior: 'auto' }]);
  });

  it.each([[{ tab: 'activities' }], [{ filter: 'news:event', q: '方块', tab: 'feed' }], [{}]])(
    'URL 没有 news（%j）→ 不触发任何路由/滚动动作（避免抖动）',
    async (query) => {
      const { router, nextTick, windowObj } = await runClearNewsDeepLinkQuery({ query });
      expect(router.replace).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
      expect(nextTick).not.toHaveBeenCalled();
      expect(windowObj.scrollTo).not.toHaveBeenCalled();
    },
  );

  it('只有 news 时也能清空 query 并恢复滚动', async () => {
    const { router, windowObj } = await runClearNewsDeepLinkQuery({
      query: { news: '42' },
      scrollY: 0,
    });
    expect(router.replace).toHaveBeenCalledWith({
      path: '/newsroom',
      query: { news: undefined },
    });
    expect(windowObj.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('路由 replace 失败不阻塞关岛，滚动仍兜底恢复', async () => {
    const { windowObj } = await runClearNewsDeepLinkQuery({
      replaceResult: Promise.reject(new Error('navigation failed')),
    });
    expect(windowObj.scrollTo).toHaveBeenCalledWith({ top: 320, behavior: 'auto' });
  });
});
