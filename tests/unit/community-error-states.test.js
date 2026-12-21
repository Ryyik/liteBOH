/**
 * 社区 / 内容页的异步错误态（Task 18，2026-11-29 返修）
 *
 * 返修前这里 4/6 条是「读源码 + toContain」守卫 —— 它能证明「代码里出现了某个字符串」，
 * 但证明不了「失败时到底渲染了哪一支」，于是「骨架 + 暂无内容同屏」这种结构性缺陷
 * 全绿放行。现在改成两层**真行为**断言：
 *
 *   ① composable 层：mock 请求失败 → error 落值且上次成功数据不被清空；
 *   ② 渲染层：用 @vue/compiler-sfc 把**生产 SFC 的模板片段**编译成 render 函数，
 *      再用 Vue 的自定义渲染器（本仓无 jsdom / @vue/test-utils）真挂载一次，
 *      断言命中「骨架 / 错误 / 空 / 内容 + 提示条」的哪一支。
 *
 * 渲染层为什么取模板片段而不是整页：整页模板会牵出 store / router / 动态 import，
 * 与「分支归谁」无关；片段按 class 用 AST loc 切出来（不是正则），仍是被测的真实模板。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, compileTemplate } from '@vue/compiler-sfc';
import { parse as parseScript } from 'acorn';
import * as Vue from 'vue';

const readMock = vi.hoisted(() => vi.fn());
vi.mock('@/utils/request-core.js', () => ({ executeRead: readMock }));
vi.mock('@/utils/logger.js', () => ({ logger: { error: vi.fn() } }));

const campaignApi = vi.hoisted(() => ({ list: vi.fn(), mine: vi.fn(), signup: vi.fn() }));
vi.mock('@/utils/api/activities-platform-api.js', () => ({
  listActivityCampaigns: campaignApi.list,
  getMyCampaignSignupIds: campaignApi.mine,
  signupCampaignEntry: campaignApi.signup,
}));
vi.mock('@/composables/useIsland.js', () => ({ showIsland: { notify: vi.fn() } }));
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    isLoggedIn: false,
    userInfo: { id: '', username: '' },
    showLoginModal: false,
  }),
}));
// useCampaigns 的监听挂在 onMounted 上；Node 环境没有组件实例会刷警告，
// 这里只接管生命周期注册（其余 vue 导出原样保留，渲染器仍可用）。
const lifecycle = vi.hoisted(() => ({ mounted: [], unmounted: [] }));
vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal()),
  onMounted: (callback) => lifecycle.mounted.push(callback),
  onUnmounted: (callback) => lifecycle.unmounted.push(callback),
}));

import {
  activitiesData,
  error as activitiesError,
  initActivities,
  sortedActivities,
} from '@/composables/useActivities.js';
import { error as newsError, initNews, sortedNews } from '@/composables/useNews.js';
import { useCampaigns } from '@/composables/useCampaigns.js';

const root = resolve(import.meta.dirname, '../..');
const source = (path) => readFileSync(resolve(root, path), 'utf8');

/* ===================== 渲染层探针（自定义渲染器） ===================== */

const makeNode = (type, text = '') => ({
  type,
  text,
  props: {},
  children: [],
  parent: null,
  // v-show 的 beforeMount 会读 el.style.display、v-model 会挂事件并写 el.value ——
  // 这些内置指令直接对着「真实元素」操作，自定义渲染器的节点得把这三样补齐
  style: {},
  value: '',
  addEventListener: () => {},
  removeEventListener: () => {},
});

const renderer = Vue.createRenderer({
  createElement: (type) => makeNode(type),
  createText: (text) => makeNode('#text', text),
  createComment: (text) => makeNode('#comment', text),
  setText: (node, text) => {
    node.text = text;
  },
  setElementText: (node, text) => {
    node.children = [makeNode('#text', text)];
    node.children[0].parent = node;
  },
  insert: (child, parent, anchor) => {
    if (anchor) {
      const index = parent.children.indexOf(anchor);
      if (index >= 0) {
        parent.children.splice(index, 0, child);
        child.parent = parent;
        return;
      }
    }
    parent.children.push(child);
    child.parent = parent;
  },
  remove: (child) => {
    const parent = child.parent;
    if (!parent) return;
    const index = parent.children.indexOf(child);
    if (index >= 0) parent.children.splice(index, 1);
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => {
    const parent = node.parent;
    if (!parent) return null;
    return parent.children[parent.children.indexOf(node) + 1] || null;
  },
  patchProp: (el, key, _prev, next) => {
    el.props[key] = next;
  },
  querySelector: () => null,
  insertStaticContent: (content, parent, anchor) => {
    const node = makeNode('#static', String(content));
    if (anchor) {
      const index = parent.children.indexOf(anchor);
      if (index >= 0) parent.children.splice(index, 0, node);
      else parent.children.push(node);
    } else {
      parent.children.push(node);
    }
    node.parent = parent;
    return [node, node];
  },
});

/** 按 class 从 SFC 的模板 AST 里切出片段（loc 偏移，不经正则） */
const templateFragment = (file, className) => {
  const src = source(file);
  const { descriptor, errors } = parse(src, { filename: file });
  if (errors.length) throw new Error(`SFC 解析失败：${JSON.stringify(errors)}`);
  let found = null;
  const walk = (node) => {
    if (!node || found) return;
    for (const prop of node.props || []) {
      if (
        prop.type === 6 &&
        prop.name === 'class' &&
        prop.value &&
        String(prop.value.content).split(/\s+/).includes(className)
      ) {
        found = node;
        return;
      }
    }
    (node.children || []).forEach(walk);
  };
  walk(descriptor.template.ast);
  if (!found) throw new Error(`${file} 里找不到 .${className}`);
  return src.slice(found.loc.start.offset, found.loc.end.offset);
};

/** 生产模板片段 → render 函数（compiler 产出的 ESM 头换成从传入的 Vue 取同名 helper） */
const compileFragment = (file, className) => {
  const { code, errors } = compileTemplate({
    source: templateFragment(file, className),
    filename: file,
    id: `probe-${className}`,
  });
  if (errors.length) throw new Error(`模板编译失败：${JSON.stringify(errors)}`);
  const body = code
    .replace(/import\s*\{([^}]*)\}\s*from\s*"vue"\s*;?/m, (_match, names) => {
      const decl = names
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => item.replace(/\s+as\s+/, ': '))
        .join(', ');
      return `const {${decl}} = Vue;`;
    })
    .replace(/export\s+function\s+render/, 'function render');
  return new Function('Vue', `${body}\nreturn render;`)(Vue);
};

/**
 * 模板上下文：显式给出被测分支需要的值，未列出的绑定一律退化成「无害 stub」，
 * 免得整页模板里与分支无关的 helper 把渲染打断。
 */
const contextOf = (values) =>
  new Proxy(values, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'symbol') return undefined;
      return () => undefined;
    },
    has: () => true,
  });

const renderFragment = (render, values) => {
  const host = makeNode('root');
  const app = renderer.createApp({ render: () => render(contextOf(values), []) });
  app.config.warnHandler = () => {};
  app.mount(host);
  return host;
};

const nodesOf = (host) => {
  const out = [];
  const walk = (node) => {
    (node.children || []).forEach((child) => {
      out.push(child);
      walk(child);
    });
  };
  walk(host);
  return out;
};

const textOf = (host) =>
  nodesOf(host)
    .filter((node) => node.type === '#text' || node.type === '#static')
    .map((node) => String(node.text ?? ''))
    .join(' ');

/** 未注册的组件在自定义渲染器里以「标签名」落地，正好可作分支断言 */
const componentsOf = (host, name) => nodesOf(host).filter((node) => String(node.type) === name);

const classOf = (node) =>
  String(node.props.class || '')
    .split(/\s+/)
    .filter(Boolean);
const nodesByClass = (host, className) =>
  nodesOf(host).filter((node) => classOf(node).includes(className));

/* ===================== ① composable 层 ===================== */

beforeEach(() => {
  readMock.mockReset();
  campaignApi.list.mockReset();
  campaignApi.mine.mockReset().mockResolvedValue({ ok: true, data: new Set() });
  campaignApi.signup.mockReset();
  lifecycle.mounted.length = 0;
  lifecycle.unmounted.length = 0;
  activitiesData.value = [];
  sortedActivities.value = [];
  activitiesError.value = null;
  sortedNews.value = [];
  newsError.value = null;
});

describe('社区请求失败不是空态（composable 层真行为）', () => {
  it('新闻刷新失败保留上次成功数据并暴露错误', async () => {
    readMock.mockResolvedValueOnce({ data: [{ id: 'news-1', title: '上一条' }], error: null });
    await initNews();
    readMock.mockResolvedValueOnce({ data: null, error: new Error('news 500') });
    await initNews();
    expect(sortedNews.value).toEqual([{ id: 'news-1', title: '上一条' }]);
    expect(newsError.value).toBe('news 500');
  });

  it('新闻重试成功后清掉错误', async () => {
    readMock.mockResolvedValueOnce({ data: null, error: new Error('news 500') });
    await initNews();
    expect(newsError.value).toBe('news 500');
    readMock.mockResolvedValueOnce({ data: [{ id: 'news-2', title: '恢复' }], error: null });
    await initNews();
    expect(newsError.value).toBe(null);
    expect(sortedNews.value).toHaveLength(1);
  });

  it('活动刷新失败保留上次成功数据并暴露错误', async () => {
    readMock.mockResolvedValueOnce({
      data: [{ id: 'activity-1', title: '上一条', date: '2026-11-01' }],
      error: null,
    });
    await initActivities();
    readMock.mockResolvedValueOnce({ data: null, error: new Error('activities 500') });
    await initActivities();
    expect(activitiesData.value).toHaveLength(1);
    expect(sortedActivities.value).toHaveLength(1);
    expect(activitiesError.value).toBe('activities 500');
  });

  it('报名活动拉取失败暴露 error 且不清空已加载的活动卡', async () => {
    campaignApi.list.mockResolvedValueOnce({
      ok: true,
      data: [{ id: 'campaign-1', title: '报名中', stage: 'signup' }],
    });
    const campaigns = useCampaigns();
    await campaigns.loadOngoingCampaigns();
    expect(campaigns.campaigns.value).toHaveLength(1);

    campaignApi.list.mockResolvedValueOnce({
      ok: false,
      error: { message: 'activity_campaigns 500' },
    });
    await campaigns.loadOngoingCampaigns();
    expect(campaigns.error.value).toBe('activity_campaigns 500');
    expect(campaigns.campaigns.value).toHaveLength(1);
    expect(campaigns.loading.value).toBe(false);

    // 重试成功要把 error 收回，否则提示条会永久挂着
    campaignApi.list.mockResolvedValueOnce({
      ok: true,
      data: [{ id: 'campaign-1', title: '报名中', stage: 'signup' }],
    });
    await campaigns.loadOngoingCampaigns();
    expect(campaigns.error.value).toBe(null);
  });
});

/* ===================== ② 渲染层：Profile 三个 tab ===================== */

const sharedPanel = 'src/views/user-center/UserSpace/components/PostsPanel.vue';
const profileRender = compileFragment(sharedPanel, 'tab-content-list');

// 执行生产 computed getter，保留「帖子失败但公开笔记仍在」的原有回归判据。
const productionHasData = (() => {
  const { descriptor } = parse(source(sharedPanel));
  const script = descriptor.scriptSetup.content;
  const ast = parseScript(script, { ecmaVersion: 'latest', sourceType: 'module' });
  const declaration = ast.body
    .flatMap((node) => node.declarations || [])
    .find((node) => node.id?.name === 'activeHasData');
  const expression = declaration.init.arguments[0].body;
  return new Function(
    'activeContentTab',
    'workItems',
    'replies',
    'props',
    `return (${script.slice(expression.start, expression.end)});`,
  );
})();
const POST = { id: 'post-1', title: '旧的帖子', images: [], like_count: 3, comment_count: 1 };
const COMMENT = { id: 'comment-1', content: '旧的回复', post_id: 'post-1' };
const IMPRESSION = { id: 'imp-1', content: '旧的印象', author_id: 'user-2' };
const NOTE_ITEM = {
  key: 'note-1',
  kind: 'note',
  card: { title: '云端的笔记', coverTheme: 0, imageCount: 2, entry: { id: 'note-1' } },
};
const profileContext = ({
  tab = 'posts',
  loading = false,
  error = '',
  data = [],
  workItems,
  owner = false,
} = {}) => {
  const work =
    workItems ??
    (tab === 'posts' ? data.map((post) => ({ key: post.id, kind: 'post', post })) : []);
  const replies = tab === 'replies' ? data : [];
  const impressions = tab === 'impressions' ? data : [];
  return {
    activeContentTab: tab,
    activeHasData: productionHasData(Vue.ref(tab), Vue.ref(work), Vue.ref(replies), {
      impressions,
    }),
    activeError: error,
    workItems: work,
    replies,
    impressions,
    isContentLoading: loading,
    effectiveRepliesLoading: loading,
    effectiveRepliesError: tab === 'replies' ? error : '',
    effectiveRepliesHasMore: false,
    hasMorePosts: false,
    impressionsLoading: loading,
    impressionsHasMore: false,
    isLoadingMoreImpressions: false,
    isOwner: owner,
    showcaseIds: [],
    MAX_SHOWCASE: 3,
    postCover: () => '',
    noteCover: () => '',
    getProfilePostTitle: (post) => post.title,
    getReplySummary: (reply) => reply.content,
    noteDisplayTitle: (card) => card.title,
    $emit: () => {},
  };
};

describe('两个空间共享面板的失败态真渲染', () => {
  it('冷加载只出骨架', () => {
    const view = renderFragment(profileRender, profileContext({ loading: true }));
    expect(nodesByClass(view, 'profile-forum-skeleton-feed')).toHaveLength(1);
    expect(componentsOf(view, 'EmptyState')).toHaveLength(0);
  });
  it('刷新失败保留旧内容并提供重试', () => {
    const view = renderFragment(
      profileRender,
      profileContext({ error: '作品刷新失败', data: [POST] }),
    );
    expect(textOf(view)).toContain('旧的帖子');
    expect(componentsOf(view, 'EmptyState')).toHaveLength(0);
    const banners = nodesByClass(view, 'profile-content-feedback');
    expect(banners).toHaveLength(1);
    expect(banners[0].props.role).toBe('status');
    expect(textOf(banners[0])).toContain('作品刷新失败');
  });
  it('首次加载失败显示原因和可操作重试', () => {
    const view = renderFragment(profileRender, profileContext({ error: '网络超时' }));
    const empties = componentsOf(view, 'EmptyState');
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe('加载失败');
    expect(empties[0].props.description).toBe('网络超时');
    expect(empties[0].props['action-text']).toBe('重试');
    expect(typeof empties[0].props.onAction).toBe('function');
    expect(nodesByClass(view, 'profile-content-feedback')).toHaveLength(0);
  });
  it('帖子请求失败但云笔记仍在时保留网格', () => {
    const view = renderFragment(
      profileRender,
      profileContext({ error: '作品刷新失败', workItems: [NOTE_ITEM] }),
    );
    expect(componentsOf(view, 'EmptyState')).toHaveLength(0);
    expect(nodesByClass(view, 'profile-note-card')).toHaveLength(1);
    expect(textOf(view)).toContain('云端的笔记');
    expect(nodesByClass(view, 'profile-content-feedback')).toHaveLength(1);
  });
  it('回复区区分骨架、失败、旧内容', () => {
    const loading = renderFragment(
      profileRender,
      profileContext({ tab: 'replies', loading: true }),
    );
    expect(nodesByClass(loading, 'profile-forum-skeleton-feed')).toHaveLength(1);
    expect(componentsOf(loading, 'EmptyState')).toHaveLength(0);
    const error = renderFragment(
      profileRender,
      profileContext({ tab: 'replies', error: '回复刷新失败' }),
    );
    expect(componentsOf(error, 'EmptyState')[0].props.title).toBe('加载失败');
    const content = renderFragment(
      profileRender,
      profileContext({ tab: 'replies', error: '回复刷新失败', data: [COMMENT] }),
    );
    expect(textOf(content)).toContain('旧的回复');
    expect(nodesByClass(content, 'profile-content-feedback')).toHaveLength(1);
    expect(componentsOf(content, 'EmptyState')).toHaveLength(0);
  });
  it('印象失败时保留已加载墙体，无数据才显示错误卡', () => {
    const content = renderFragment(
      profileRender,
      profileContext({ tab: 'impressions', error: '印象刷新失败', data: [IMPRESSION] }),
    );
    expect(componentsOf(content, 'ProfileImpressionsSection')[0].props.impressions).toEqual([
      IMPRESSION,
    ]);
    expect(nodesByClass(content, 'profile-content-feedback')).toHaveLength(1);
    const error = renderFragment(
      profileRender,
      profileContext({ tab: 'impressions', error: '印象刷新失败' }),
    );
    expect(componentsOf(error, 'EmptyState')[0].props.title).toBe('加载失败');
  });
  it('管理动作只向本人展示', () => {
    for (const owner of [false, true]) {
      const view = renderFragment(
        profileRender,
        profileContext({
          owner,
          data: [POST],
          workItems: [{ key: 'post-1', kind: 'post', post: POST }, NOTE_ITEM],
        }),
      );
      expect(componentsOf(view, 'ProfilePostMenu')).toHaveLength(owner ? 1 : 0);
      expect(nodesByClass(view, 'profile-note-actions')).toHaveLength(owner ? 1 : 0);
      expect(nodesByClass(view, 'profile-post-card')).toHaveLength(2);
    }
  });
});

/* ===================== ③ 渲染层：活动页两段 ===================== */

const activitiesRender = compileFragment(
  'src/views/activities/ActivitiesList.vue',
  'activities-list-page',
);

const RAIL_GROUP = { monthKey: '2026-11', monthLabel: '2026年11月', items: [{ id: 'a1' }] };

const activitiesContext = ({
  campaignError = '',
  campaigns = [],
  activitiesLoading = false,
  activitiesErrorText = '',
  groups = [],
} = {}) => {
  const showRails = groups.length > 0;
  return {
    showHeader: false,
    isAdmin: false,
    showPublishModal: false,
    signupFeedback: null,
    showCampaigns: true,
    campaignError,
    campaigns,
    campaignLoading: false,
    authStore: { isLoggedIn: false },
    showPast: true,
    activitiesLoading,
    activitiesError: activitiesErrorText,
    visibleGroups: groups,
    visibleUndated: [],
    hasPastContent: showRails,
    searchQuery: '',
  };
};

describe('活动页请求失败真渲染', () => {
  it('报名区失败且已有活动卡：卡片保留 + 提示条，不整页顶替', () => {
    const view = renderFragment(
      activitiesRender,
      activitiesContext({
        campaignError: '报名活动刷新失败',
        campaigns: [{ id: 'campaign-1', title: '报名中', stage: 'signup' }],
      }),
    );
    expect(componentsOf(view, 'ActivitySignupSection')).toHaveLength(1);
    expect(nodesByClass(view, 'activities-request-banner')).toHaveLength(1);
    // 报名区不再是整页错误卡（往期区自己的空态可以有）
    expect(componentsOf(view, 'EmptyState').map((node) => node.props.title)).not.toContain(
      '活动加载失败',
    );
  });

  it('报名区失败且一条都没有：错误卡带重试，不渲染报名区', () => {
    const view = renderFragment(
      activitiesRender,
      activitiesContext({ campaignError: '报名活动 500' }),
    );
    const empties = componentsOf(view, 'EmptyState');
    expect(empties[0].props.title).toBe('活动加载失败');
    expect(empties[0].props.description).toBe('报名活动 500');
    expect(empties[0].props['action-text']).toBe('重试');
    expect(componentsOf(view, 'ActivitySignupSection')).toHaveLength(0);
  });

  it('往期轨道失败但已渲染：月份轨道不被吞掉，只加提示条', () => {
    const view = renderFragment(
      activitiesRender,
      activitiesContext({ activitiesErrorText: '往期刷新失败', groups: [RAIL_GROUP] }),
    );
    expect(componentsOf(view, 'ActivityMonthRail')).toHaveLength(1);
    expect(nodesByClass(view, 'activities-request-banner')).toHaveLength(1);
    expect(textOf(nodesByClass(view, 'activities-request-banner')[0])).toContain('往期刷新失败');
    expect(textOf(view)).not.toContain('往期活动加载失败');
  });

  it('往期轨道失败且没有数据：错误卡；刷新中也不把已渲染轨道换成骨架', () => {
    const errorView = renderFragment(
      activitiesRender,
      activitiesContext({ activitiesErrorText: '往期 500' }),
    );
    expect(componentsOf(errorView, 'EmptyState')[0].props.title).toBe('往期活动加载失败');

    const refreshing = renderFragment(
      activitiesRender,
      activitiesContext({ activitiesLoading: true, groups: [RAIL_GROUP] }),
    );
    expect(componentsOf(refreshing, 'ActivityMonthRail')).toHaveLength(1);
    expect(nodesByClass(refreshing, 'activities-skeleton')).toHaveLength(0);
  });
});

/* ===================== ④ 渲染层：资讯流 ===================== */

const newsRender = compileFragment('src/views/Newsroom/index.vue', 'news-container');

const NEWS_ITEM = {
  id: 'news-1',
  title: '旧的新闻',
  excerpt: '',
  author: '编辑部',
  category: 'event',
  image: '',
  kind: 'news',
};

const newsContext = ({ loading = false, error = null, items = [] } = {}) => ({
  loading,
  newsError: error,
  currentNews: items,
  featuredNews: items[0] || null,
  secondaryNews: items.slice(1, 4),
  listNews: items.slice(4),
  hasMore: false,
  filteredNewsCount: items.length,
});

describe('资讯流请求失败真渲染', () => {
  it('首次拉取失败：错误卡带重试，不再伪装「暂无相关内容」', () => {
    const view = renderFragment(newsRender, newsContext({ error: 'news 500' }));
    const empties = componentsOf(view, 'EmptyState');
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe('资讯加载失败');
    expect(empties[0].props.description).toBe('news 500');
    expect(empties[0].props['action-text']).toBe('重试');
    expect(nodesByClass(view, 'no-results')).toHaveLength(0);
  });

  it('刷新失败但仍有内容：内容保留 + 提示条，空态不出现', () => {
    const view = renderFragment(newsRender, newsContext({ error: '刷新失败', items: [NEWS_ITEM] }));
    expect(nodesByClass(view, 'featured-news')).toHaveLength(1);
    expect(
      // v-model 在未注册组件上落成 modelValue
      componentsOf(view, 'EditableText').some((node) => node.props.modelValue === '旧的新闻'),
    ).toBe(true);
    expect(nodesByClass(view, 'news-request-banner')).toHaveLength(1);
    expect(componentsOf(view, 'EmptyState')).toHaveLength(0);
    expect(nodesByClass(view, 'no-results')).toHaveLength(0);
  });

  it('请求成功但筛不出结果：仍然渲染无结果卡（空态语义没被错误态抢走）', () => {
    const view = renderFragment(newsRender, newsContext());
    expect(nodesByClass(view, 'no-results')).toHaveLength(1);
    expect(componentsOf(view, 'EmptyState')).toHaveLength(0);
  });
});

/* ===================== ⑤ 组件契约（无法脱离宿主渲染的部分） ===================== */

describe('评论 / 详情 / 搜索的契约', () => {
  it('评论区区分 loading/error/empty，真实总数下失败不显示暂无评论', () => {
    const code = source('src/views/PostDetail/components/CommentThread.vue');
    expect(code).toMatch(/error:\s*\{\s*type:\s*String/);
    expect(code).toContain("emit('retry')");
    expect(code).toMatch(/v-if="error"/);
    expect(code).toContain('评论加载失败');
    expect(code).toMatch(
      /v-else-if="\s*!error && !isLoading && comments.length === 0 && postCommentCount === 0\s*"/,
    );
  });

  it('新闻详情 EmptyState 使用 action-text，搜索成员继续消费 strict 错误', () => {
    expect(source('src/views/Newsroom/NewsDetailPage.vue')).toContain('action-text=');
    expect(source('src/views/Newsroom/NewsDetailPage.vue')).not.toContain('action-label=');
    expect(source('src/views/Search/SearchPage.vue')).toContain('strict: true');
  });
});

// 执行共享组件的生产分页函数，模拟服务端和身份切换。
const createRepliesHarness = () => {
  const { descriptor } = parse(source(sharedPanel));
  const script = descriptor.scriptSetup.content;
  const ast = parseScript(script, { ecmaVersion: 'latest', sourceType: 'module' });
  const fn = ast.body
    .flatMap((node) => node.declarations || [])
    .find((node) => node.id?.name === 'loadReplies').init;
  const state = {
    props: { profile: { id: 'user-1', username: 'tester' } },
    repliesLoading: Vue.ref(false),
    ownRepliesError: Vue.ref(''),
    ownReplies: Vue.ref([]),
    ownRepliesHasMore: Vue.ref(false),
    ownRepliesTotal: Vue.ref(null),
    repliesPage: Vue.ref(1),
    repliesLoaded: Vue.ref(false),
    getCommentsByUsername: vi.fn(),
    getCommentsCountByUsername: vi.fn().mockResolvedValue({ count: 25 }),
    repliesVersion: 0,
  };
  const factory = new Function(
    'state',
    `with (state) { return (${script.slice(fn.start, fn.end)}); }`,
  );
  return { state, load: factory(state) };
};

describe('共享回复分页的生产行为', () => {
  it('20 条之后继续加载第二页，按 id 去重并保留真实总数', async () => {
    const { state, load } = createRepliesHarness();
    const first = Array.from({ length: 20 }, (_, id) => ({ id }));
    state.getCommentsByUsername
      .mockResolvedValueOnce({ data: first })
      .mockResolvedValueOnce({ data: [{ id: 19 }, { id: 20 }] });
    await load();
    expect(state.ownRepliesHasMore.value).toBe(true);
    await load(false);
    expect(state.getCommentsByUsername.mock.calls[1][2]).toEqual({ page: 2, pageSize: 20 });
    expect(state.ownReplies.value).toHaveLength(21);
    expect(state.ownRepliesTotal.value).toBe(25);
    expect(state.ownRepliesHasMore.value).toBe(false);
  });
  it('追加失败保留旧数据和页码，重试继续原页', async () => {
    const { state, load } = createRepliesHarness();
    state.ownReplies.value = [{ id: 1 }];
    state.repliesPage.value = 2;
    state.getCommentsByUsername
      .mockResolvedValueOnce({ error: new Error('超时') })
      .mockResolvedValueOnce({ data: [{ id: 2 }] });
    await load(false);
    expect(state.ownReplies.value).toEqual([{ id: 1 }]);
    expect(state.ownRepliesError.value).toBe('超时');
    expect(state.repliesPage.value).toBe(2);
    await load(false);
    expect(state.ownReplies.value).toHaveLength(2);
    expect(state.ownRepliesError.value).toBe('');
  });
  it('计数失败仍显示回复，计数不会永久停在骨架态', async () => {
    const { state, load } = createRepliesHarness();
    state.getCommentsByUsername.mockResolvedValue({ data: [{ id: 1 }] });
    state.getCommentsCountByUsername.mockRejectedValue(new Error('count unavailable'));
    await load();
    expect(state.ownReplies.value).toHaveLength(1);
    expect(state.ownRepliesTotal.value).toBe(1);
    expect(state.ownRepliesError.value).toBe('');
  });
  it('身份切换后迟到的请求不覆盖新用户数据', async () => {
    const { state, load } = createRepliesHarness();
    let resolveRequest;
    state.getCommentsByUsername.mockImplementation(
      () =>
        new Promise((done) => {
          resolveRequest = done;
        }),
    );
    const pending = load();
    state.repliesVersion += 1;
    state.ownReplies.value = [{ id: 'new-user-reply' }];
    resolveRequest({ data: [{ id: 'old-user-reply' }] });
    await pending;
    expect(state.ownReplies.value).toEqual([{ id: 'new-user-reply' }]);
  });
});
