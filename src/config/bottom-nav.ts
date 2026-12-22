/**
 * 底部导航单源（2026-09-30 收敛为四席，2026-10-22 补回「图库」，2026-11-01 去 AI 加购物袋）
 *
 * 全站唯一一组底栏 items（用户指定顺序）：**内容 / 消息 / 图库 / 周边 / 我**。
 *
 * 「内容」= 论坛本体（官方 / 最新 / 关注 / 成员），落在首页 `/`（首屏街景 Hero 下滑直达），
 * 故 route 给 "/" —— 跨模块导航。
 * 「图库」= BOH Cloud+（/user-space/note），`fullPage: true` —— 独立页而非 UserSpace 的 tab。
 * 「周边」= 周边商城（/shop，2026-11-01 起商城与抽奖合并；2026-11-02 分区为
 *   产品 / 抽奖 / 购物袋 / 订单 / 地址），`fullPage: true`。⚠️ 席位是**周边**（整页），
 *   不是购物袋：独立页 /shop/bag 只是购物车的直达链接（用户中心底栏第五席的落点），
 *   不单独占席位 —— 用户口径「userspace 的底部导航栏是周边」。
 * 「我」= UserSpace 的个人页，内部三段（空间 / 资产 / 印象）。
 *
 * 2026-11-01 为什么下掉「AI」席（决策记录，别再翻案前先读这段）：
 *   · 用户原话「底栏把 AI 下掉」—— 席位让给周边。底栏回到五席，390px 下每席仍有余量。
 *   · AI 不是功能退场：它还有三处入口（灵动岛 / 右边缘滑动 / 全局搜索），
 *     落点仍是 `/ai-chat`。只是不再占底栏一席。
 *   · ⚠️ `aiOverlayOpen` 这条高亮通道保留 —— AI 全屏浮层打开时若底栏可见，
 *     仍需把「AI」相关态压住（浮层自己会盖住底栏），别顺手删掉。
 *
 * 2026-09-30 撤掉的两席（收敛，不是砍功能）：
 *   · 「资产」→ 降为「我」页内的分段（与空间/印象同一套 SegmentTabs）
 *   · 「设置」→ 降为资料卡右上角的文字入口，不占导航席
 *
 * 2026-10-22 补「图库」时的取舍（历史记录，仍有效）：
 *   · 频率：图库是私人照片/图文笔记，日-周频；商城 13 个 SKU、积分靠每周签到攒，月频。
 *   · 语义：四席是「人 → 内容 → 自己」，图库是「我」的延伸（补全）。
 *   ⇒ 2026-11-01 的购物袋席与这条不冲突：进底栏的是**购物袋/订单**（高频回访），
 *     不是商城本身 —— 商城的正确出口仍是「我」页资产段 + 内容流商品卡。
 *
 * 消费方共用同一份：UserSpace 底栏（UserSpaceBottomNav）、横屏左栏
 * （UserSpaceSideRail）、首页底栏（Home/index.vue）、购物袋页（Shop/BagPage.vue）
 * —— 改这里各处同步生效。
 */
import { defineComponent, h } from 'vue';
import type { Component, VNode } from 'vue';

/* 图标同时服务 Vue 原生导航（h(svg, …, draw())）和官方 React GlassTabs
   （options[].icon 需要 ReactNode）。这里从同一份 draw() 序列化出 SVG 字符串，
   WeakMap 按组件对象缓存 —— 避免两份图标路径漂移（单一真源）。 */
const iconSvgByComponent = new WeakMap<Component, string>();

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const serializeVNode = (node: unknown): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(serializeVNode).join('');
  const vnode = node as VNode;
  if (typeof vnode.type !== 'string') return '';
  const attrs = Object.entries(vnode.props || {})
    .filter(
      ([key, value]) =>
        key !== 'key' &&
        key !== 'ref' &&
        value !== undefined &&
        value !== null &&
        value !== false &&
        typeof value !== 'function' &&
        typeof value !== 'object',
    )
    .map(([key, value]) => `${key}="${escapeAttr(String(value))}"`)
    .join(' ');
  const children = vnode.children ? serializeVNode(vnode.children as unknown) : '';
  return `<${vnode.type}${attrs ? ` ${attrs}` : ''}>${children}</${vnode.type}>`;
};

const createIcon = (name: string, draw: () => VNode[]): Component => {
  const component = defineComponent({
    name,
    inheritAttrs: false,
    props: {
      size: {
        type: [Number, String],
        default: 18,
      },
      strokeWidth: {
        type: [Number, String],
        default: 1.9,
      },
    },
    setup(props, { attrs }) {
      return () =>
        h(
          'svg',
          {
            ...attrs,
            xmlns: 'http://www.w3.org/2000/svg',
            width: props.size,
            height: props.size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': props.strokeWidth,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true',
          },
          draw(),
        );
    },
  });
  iconSvgByComponent.set(
    component,
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${draw()
      .map(serializeVNode)
      .join('')}</svg>`,
  );
  return component;
};

/** 导航图标 → SVG 字符串（官方 React GlassTabs 的 option.icon 用）。 */
export const getBottomNavIconSvg = (icon: Component): string => iconSvgByComponent.get(icon) || '';

const BottomNavContentIcon = createIcon('BottomNavContentIcon', () => [
  h('path', { d: 'm3.5 10 8.5-7 8.5 7' }),
  h('path', { d: 'M5.5 9v11h13V9', class: 'bottom-nav-icon-soft' }),
  h('path', { d: 'M9.5 20v-6h5v6' }),
]);

const BottomNavMessagesIcon = createIcon('BottomNavMessagesIcon', () => [
  h('path', {
    d: 'M5 4h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-5 3v-3H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z',
    class: 'bottom-nav-icon-soft',
  }),
  h('circle', { cx: 8, cy: 11.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
  h('circle', { cx: 12, cy: 11.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
  h('circle', { cx: 16, cy: 11.5, r: 1.1, fill: 'currentColor', stroke: 'none' }),
]);

const BottomNavShopIcon = createIcon('BottomNavShopIcon', () => [
  h('path', { d: 'M5 8h14l1 12H4L5 8Z', class: 'bottom-nav-icon-soft' }),
  h('path', { d: 'M9 9V6a3 3 0 0 1 6 0v3' }),
]);

const BottomNavGalleryIcon = createIcon('BottomNavGalleryIcon', () => [
  h('rect', { x: 7, y: 2.5, width: 14.5, height: 14.5, rx: 3 }),
  h('rect', {
    x: 2.5,
    y: 7,
    width: 14.5,
    height: 14.5,
    rx: 3,
    class: 'bottom-nav-icon-soft',
  }),
  h('circle', { cx: 7.5, cy: 11.5, r: 1.2, fill: 'currentColor', stroke: 'none' }),
  h('path', { d: 'm3.5 18.5 4.5-4.5 3.5 3.5 2.5-2.5 3 3.5' }),
]);

const BottomNavUserIcon = createIcon('BottomNavUserIcon', () => [
  h('circle', { cx: 12, cy: 8, r: 4, class: 'bottom-nav-icon-soft' }),
  h('path', { d: 'M4.5 21v-2a7.5 7.5 0 0 1 15 0v2' }),
]);

export interface BottomNavItem {
  id: string;
  label: string;
  icon: Component;
  /** 点击落点（底栏跨模块导航，故直接给路由而非 tab id） */
  route: string;
  /** 未读徽标数据源；当前仅「消息」有 */
  badge?: 'messages';
  /**
   * 跨模块全屏落点：点它离开 UserSpace（走 router.push(item.route)），
   * 不参与 tab 切换，也不会成为 UserSpace 的选中项。
   */
  fullPage?: boolean;
}

export const BOTTOM_NAV_ITEMS: BottomNavItem[] = [
  { id: 'community', label: '内容', icon: BottomNavContentIcon, route: '/' },
  {
    id: 'messages',
    label: '消息',
    icon: BottomNavMessagesIcon,
    route: '/user-space?tab=messages',
    badge: 'messages',
  },
  /* 2026-11-01 用户口径：「周边页面的顺序与图库的位置互换」⇒ 周边回到第三席、
     图库第四席。与旧版三席位置（内容 / 消息 / 图库 / 周边 / 我）的差异只在 3、4 位，
     消费方全部读这份配置，无需改任何宿主。 */
  { id: 'shop', label: '周边', icon: BottomNavShopIcon, route: '/shop', fullPage: true },
  {
    id: 'cloud',
    label: '图库',
    icon: BottomNavGalleryIcon,
    route: '/user-space/note',
    fullPage: true,
  },
  { id: 'posts', label: '我', icon: BottomNavUserIcon, route: '/user-space?tab=posts' },
];

/**
 * UserSpace tab → 底栏高亮项。
 *
 * 2026-09-30 收席后**不再是 1:1**：`assets` 与 `settings` 已下沉进「我」页
 * （资产是分段，设置是资料卡入口），所以两者都高亮「我」。
 * 保留映射表是为了让消费方只依赖这一个函数 —— 将来若再合并席位，只改这里。
 */
export const USERSPACE_TAB_TO_BOTTOM_NAV_ID: Record<string, string> = {
  community: 'community',
  posts: 'posts',
  assets: 'posts',
  messages: 'messages',
  settings: 'posts',
};

export const resolveBottomNavIdForUserSpaceTab = (tab: unknown): string =>
  USERSPACE_TAB_TO_BOTTOM_NAV_ID[String(tab || '')] || '';
