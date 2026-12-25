/**
 * Boh UI Kit 第一批（plans/045 阶段 0 + 首批组件）防回归锁。
 *
 * 测试环境是 node（无 DOM 依赖，见 tests/unit/scroll-stage.test.js 头注）：
 *   · boh-toast-controller 走**纯函数行为测试**（fake timers 驱动状态机）；
 *   · BohTag 用 Vue 自定义渲染器真挂载，验证按钮结构与事件；
 *   · BohButton / BohModal / motion.css / tokens.css 走**源码守卫**（读源码断言约定），
 *     逐字断言一律经过 helpers/source.js 的归一工具（prettier 会重排源码）。
 *
 * 守卫三条主线：
 *   ① 语义色层单源 —— 组件不得写死 hex（6 位）与毫秒动画；
 *   ② 浮层安全件 —— BohModal 必须内置滚锁（useBodyScrollLock）+ 焦点陷阱
 *      （v-dialog-focus）+ Teleport + aria，少一件即红；
 *   ③ motion 预设 —— 预设类存在、reduced-motion 降级存在、不写死毫秒。
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileScript, parse } from '@vue/compiler-sfc';
import * as Vue from 'vue';
import {
  createToastController,
  DEFAULT_DURATION_MS,
  bohtoast,
} from '../../src/components/ui/boh-toast-controller.js';
import { flattenSource, squeezeSource, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const buttonSrc = () => squeezeSource(stripComments(read('src/components/ui/BohButton.vue')));
const modalSrc = () => squeezeSource(stripComments(read('src/components/ui/BohModal.vue')));
const hostSrc = () => squeezeSource(stripComments(read('src/components/ui/BohToastHost.vue')));
const reportSrc = () =>
  squeezeSource(stripComments(read('src/components/forum/ReportPostModal.vue')));
const replySrc = () => squeezeSource(stripComments(read('src/components/forum/ReplyComposer.vue')));
const lightboxSrc = () =>
  squeezeSource(stripComments(read('src/components/ui/BohImageLightbox.vue')));
const forumViewerSrc = () =>
  squeezeSource(
    read('src/views/Forum/ForumMain.vue').match(/<BohImageLightbox\b[\s\S]*?\/>/)?.[0] || '',
  );
const motionSrc = () => squeezeSource(stripComments(read('src/components/ui/motion.css')));
const cardSrc = () =>
  existsSync(resolve(root, 'src/components/ui/BohCard.vue'))
    ? squeezeSource(stripComments(read('src/components/ui/BohCard.vue')))
    : '';

describe('boh-toast-controller · 状态机纯函数', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('show 入队并带自增 id', () => {
    const c = createToastController();
    const a = c.show('ok', '第一条');
    const b = c.show('err', '第二条');
    expect(a).not.toBe(b);
    expect(c.snapshot().length).toBe(2);
    expect(c.snapshot()[0].message).toBe('第一条');
  });

  it('非法语义回落为 info', () => {
    const c = createToastController();
    c.show('boom', 'x');
    expect(c.snapshot()[0].type).toBe('info');
  });

  it('到达停留时长自动出队', () => {
    const c = createToastController();
    c.show('ok', '会自动消失');
    expect(c.snapshot().length).toBe(1);
    vi.advanceTimersByTime(DEFAULT_DURATION_MS + 1);
    expect(c.snapshot().length).toBe(0);
  });

  it('dismiss 提前关且取消定时器（不重复触发）', () => {
    const c = createToastController();
    const id = c.show('warn', '手动关');
    expect(c.dismiss(id)).toBe(true);
    expect(c.dismiss(id)).toBe(false); // 幂等
    expect(c.snapshot().length).toBe(0);
    vi.advanceTimersByTime(DEFAULT_DURATION_MS + 1); // 已取消，不得报错
    expect(c.snapshot().length).toBe(0);
  });

  it('栈上限挤掉最旧的', () => {
    const c = createToastController({ maxStack: 3 });
    const ids = [
      c.show('info', '1'),
      c.show('info', '2'),
      c.show('info', '3'),
      c.show('info', '4'),
    ];
    expect(c.snapshot().length).toBe(3);
    expect(c.snapshot()[0].message).toBe('2'); // 「1」被挤掉
    expect(c.dismiss(ids[0])).toBe(false); // 被挤掉的已不在
  });

  it('subscribe 收到当前快照与后续变更', () => {
    const c = createToastController();
    const seen = [];
    const off = c.subscribe((list) => seen.push(list.length));
    expect(seen[0]).toBe(0); // 订阅即推快照
    c.show('ok', 'a');
    expect(seen[seen.length - 1]).toBe(1);
    off();
    c.show('ok', 'b');
    expect(seen.length).toBe(2); // 退订后不再推送
  });

  it('迁移别名归一：success/error/warning → ok/err/warn', () => {
    const c = createToastController();
    c.show('success', 'a');
    c.show('error', 'b');
    c.show('warning', 'c');
    expect(c.snapshot().map((t) => t.type)).toEqual(['ok', 'err', 'warn']);
  });

  it('sticky=true 不自动消失，dismiss 可手动关', () => {
    const c = createToastController();
    const id = c.show('error', '必须用户处理', { sticky: true });
    vi.advanceTimersByTime(DEFAULT_DURATION_MS * 10);
    expect(c.snapshot().length).toBe(1);
    expect(c.dismiss(id)).toBe(true);
  });

  it('action 透传给渲染层（label 收成字符串，run 透传）', () => {
    const c = createToastController();
    const run = vi.fn();
    c.show('info', '已删除', { action: { label: '撤销', run } });
    const item = c.snapshot()[0];
    expect(item.action).toEqual({ label: '撤销', run });
    c.show('info', '无动作');
    expect(c.snapshot()[1].action).toBeNull();
    c.show('info', 'label 缺失不算动作', { action: { run } });
    expect(c.snapshot()[2].action).toBeNull();
  });

  it('全站单例 bohtoast 存在且接口齐全', () => {
    expect(typeof bohtoast.show).toBe('function');
    expect(typeof bohtoast.dismiss).toBe('function');
    expect(typeof bohtoast.subscribe).toBe('function');
  });
});

describe('BohButton · 源码守卫', () => {
  it('四档权重类齐全', () => {
    const src = buttonSrc();
    for (const v of ['primary', 'secondary', 'ghost', 'danger']) {
      expect(src).toContain(`boh-btn--${v}`);
    }
  });

  it('不写死 6 位 hex / 毫秒动画（语义色层与 motion token 单源）', () => {
    const src = buttonSrc();
    expect(src).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(src).not.toMatch(/\b\d+ms\b/);
    expect(src).toContain('var(--boh-accent)');
    expect(src).toContain('var(--duration-press)');
    expect(src).toContain('var(--ease-emphasized)');
  });

  it('loading 时 aria-busy 且阻断点击', () => {
    const src = buttonSrc();
    expect(src).toContain('aria-busy');
    expect(src).toContain('isBusy.value');
  });
});

describe('BohModal · 浮层安全件守卫', () => {
  it('Teleport + role=dialog + aria-modal 一个不少', () => {
    const src = modalSrc();
    expect(src).toContain('Teleport');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
  });

  it('滚动锁走 useBodyScrollLock（禁止直写 body.style.overflow）', () => {
    const src = modalSrc();
    expect(src).toContain('useBodyScrollLock');
    expect(src).not.toContain('body.style.overflow');
  });

  it('焦点陷阱走 v-dialog-focus（Esc/Tab/焦点归还内置）', () => {
    const src = modalSrc();
    expect(src).toContain('createDialogFocusTrapDirective');
    expect(src).toContain('v-dialog-focus');
  });

  it('动画走 motion.css 预设，遮罩材质读 --liquid-filter（不裸写 blur）', () => {
    const src = modalSrc();
    expect(src).toContain('name="boh-fade"');
    /* 面板预设 2026-11-24 起是**动态的**：默认 boh-pop，`morph` 宿主换成 boh-morph
       （见下面「第五个口子」那条）。所以这里断言「两种都在、且默认仍是 boh-pop」，
       而不是钉死一个静态字面量。 */
    expect(src).toContain(":name=\"morph ? 'boh-morph' : 'boh-pop'\"");
    expect(src).toMatch(/backdrop-filter:\s*var\(--liquid-filter/);
    expect(src).not.toMatch(/blur\(\d+px\)/);
    expect(src).not.toMatch(/\b\d+ms\b/);
  });

  it('层级只读 --boh-z-modal（组件里不写第二份数字）', () => {
    const src = modalSrc();
    expect(src).toContain('z-index: var(--boh-z-modal)');
    expect(src).not.toMatch(/z-index:\s*[0-9]{3,}/);
    const tokens = stripComments(read('src/styles/common/tokens.css'));
    const value = (name) => Number(tokens.match(new RegExp(`${name}:\\s*(\\d+)`))?.[1] || 0);
    // 层级关系读真实 token，不在守卫里复制图片查看器的数值
    expect(value('--boh-z-modal')).toBeGreaterThan(2147482400);
    expect(value('--boh-z-lightbox')).toBeGreaterThan(value('--boh-z-modal'));
  });

  it('定制只开 maxWidth / maxHeight / #head / flush / portraitPage / morph 六个口子', () => {
    const src = modalSrc();
    expect(src).toContain('maxWidth');
    expect(src).toContain('--boh-modal-max-w');
    expect(src).toContain('$slots.head');
    expect(src).toContain('boh-modal__body--flush');
    /* portraitPage 是第四个口子（2026-11-23 第四家族时开的），理由写在组件头：
       窄屏默认是贴底 Sheet，但 Shop 那一族（OrderDetail/AdminOrder/Checkout）的
       既定用户口径是「竖屏整页 = 翻到下一页」，靠 maxWidth/flush 都表达不了
       —— 形态是几何问题，只能由壳给变体。开这一个口子，后面三个同形态宿主不用各写一套。 */
    expect(src).toContain('portraitPage');
    expect(src).toContain('boh-modal__dialog--page');

    /* morph 是第五个口子（2026-11-24 C 类第一份时开的，plans/047）：
       C 类宿主（商品详情 / 抽奖详情）的进出场是**从被点卡片推开的形变**，不是淡入缩放。
       两者不能共存于同一个元素 —— CSS transitions 在级联里压过 animations，
       壳的 boh-pop 会把 WAAPI 形变整段吃掉（论坛详情 2026-10-31 实测）。
       所以壳必须能「让出面板的动画通道」，这是壳自己的职责，不该让每个宿主
       各自去写 transition-property: width 那种补丁。
       ⚠️ 这条口子只能解决「谁动面板」。几何（双列 / 封面区）仍然归宿主，
          见 plans/047 §3.3 —— 别把它扩成一堆只服务一份的几何口子。 */
    expect(src).toContain('morph');
    expect(src).toContain('boh-morph');
    // 形变要作用在壳的 dialog 上 ⇒ 壳必须把该元素暴露出去
    expect(src).toContain('dialogRef');
    expect(src).toContain('defineExpose');
  });

  /* maxHeight 是第六个口子（2026-11-24 C 类第三份「结算」时开，plans/047 §8）。
     为什么必须开而不是让宿主自己覆盖：壳的 `max-height: min(78vh, 720px)` 是
     写死在 dialog 上的**单一真源**，宿主在外面写 `.ck-sheet { height: ... }`
     盖不掉它（裁的是 dialog）。结算横屏要 min(620px, 100vh-40px)：844×390 下
     350px，而壳默认 78vh 只有 304px ⇒ 底栏被 overflow:hidden 裁掉 46px。
     与 maxWidth 对称：都是「宿主告诉壳这块几何该多大」，不是宿主自己画外框。 */
  it('maxHeight 与 maxWidth 对称：同一个 CSS 变量通道，窄屏媒体查询也要让位', () => {
    const src = modalSrc();
    expect(src).toContain('maxHeight');
    expect(src).toContain('--boh-modal-max-h');
    /* 默认值必须还在（不传参的宿主行为零变化） */
    expect(src).toContain('var(--boh-modal-max-h, min(78vh, 720px))');
    /* 窄屏贴底形态那条 86vh 也必须走变量 —— 否则 560px 宽的**横屏**
       （如 560×400）会走进 max-width 媒体查询把 maxHeight 静默盖掉。
       ⚠️ modalSrc() 走 squeezeSource：换行变单空格，所以这里不带 `\{`。 */
    expect(src).toContain('var(--boh-modal-max-h, 86vh)');
  });
});

/* 首批试点（plans/045 阶段 2）：抽奖选择器从手写 Teleport+遮罩 迁到 BohModal。
   这条守卫锁的是「接线」：以后有人重写这块，不能悄悄长出第二套浮层壳。 */
describe('BohModal · 试点宿主接线（HeroConsole 抽奖选择器）', () => {
  const hostSrc = () => squeezeSource(stripComments(read('src/views/HeroConsole/index.vue')));
  const hostCss = () => stripComments(read('src/views/HeroConsole/style.scoped.css'));

  it('壳走 BohModal（自带 Teleport/遮罩/滚锁/焦点陷阱）', () => {
    const src = hostSrc();
    expect(src).toContain('BohModal');
    expect(src).toContain('v-model="lotteryPickerVisible"');
    expect(src).toContain('max-width="520px"');
    expect(src).toContain('flush');
  });

  it('旧壳类名与暗色补丁不再回来', () => {
    const html = hostSrc();
    expect(html).not.toContain('lottery-picker-overlay');
    expect(html).not.toContain('lottery-picker-modal');
    const css = hostCss();
    for (const legacy of [
      '.lottery-picker-overlay',
      '.lottery-picker-modal',
      '.lottery-picker-header',
    ]) {
      expect(css).not.toContain(legacy);
    }
  });
});

/* 第二家族（Shop 规格面板）：同一套壳，但用 #head / #footer 槽保住 kicker + 双按钮底栏。
   守卫同样只锁「接线」，不锁排版细节。 */
describe('BohModal · 商城规格面板接线（ProductSpecsSheet）', () => {
  const src = () => squeezeSource(stripComments(read('src/views/Shop/ProductSpecsSheet.vue')));

  it('壳走 BohModal，头部与底栏走槽位', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain('v-model="modalOpen"');
    expect(code).toContain('max-width="560px"');
    expect(code).toContain('template #head');
    expect(code).toContain('template #footer');
  });

  it('关闭统一走 requestClose（saving 闸门只此一处）', () => {
    const code = src();
    expect(code).toContain('const modalOpen = computed');
    expect(code).toContain('requestClose');
    // 组件级 Esc 监听已交给焦点陷阱，别再手写一份
    expect(code).not.toContain("addEventListener('keydown'");
  });

  it('旧壳（Teleport/遮罩/panel/过渡名）不再回来', () => {
    const code = src();
    expect(code).not.toContain('Teleport');
    expect(code).not.toContain('specs-root');
    expect(code).not.toContain('specs-panel');
    expect(code).not.toContain('specs-sheet-enter');
  });
});

/* 第三家族（Shop 商品设置面板）：与规格面板同源，同一套壳 + 两个动作按钮槽。 */
describe('BohModal · 商城商品设置面板接线（ProductEditSheet）', () => {
  const src = () => squeezeSource(stripComments(read('src/views/Shop/ProductEditSheet.vue')));

  it('壳走 BohModal，头部与底栏走槽位', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain('v-model="modalOpen"');
    expect(code).toContain('max-width="600px"');
    expect(code).toContain('template #head');
    expect(code).toContain('template #footer');
  });

  it('关闭统一走 requestClose（saving 闸门只此一处）', () => {
    const code = src();
    expect(code).toContain('const modalOpen = computed');
    expect(code).toContain('requestClose');
    // 组件级 Esc 监听已交给焦点陷阱，别再手写一份
    expect(code).not.toContain("addEventListener('keydown'");
  });

  it('旧壳（Teleport/根/面板/过渡名）不再回来', () => {
    const code = src();
    expect(code).not.toContain('Teleport');
    expect(code).not.toContain('pes-root');
    expect(code).not.toContain('pes-panel');
    expect(code).not.toContain('pes-enter');
  });
});

/* 第四家族（Shop 订单管理）：首个用 portraitPage 的宿主，也是「竖屏整页」这一族的样板。 */
describe('BohModal · 商城订单管理接线（AdminOrderSheet）', () => {
  const src = () => squeezeSource(stripComments(read('src/views/Shop/AdminOrderSheet.vue')));

  it('壳走 BohModal，头部与筛选条走 #head 槽', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain('v-model="modalOpen"');
    expect(code).toContain('max-width="720px"');
    expect(code).toContain('template #head');
    // flush 让滚动交给壳的 body，列表自己只管内衬
    expect(code).toContain('flush');
  });

  it('竖屏整页形态靠 portraitPage（形态是用户口径，不许悄悄退化成贴底 Sheet）', () => {
    expect(src()).toContain('portrait-page');
  });

  /* 商城域 token 不能丢：本组件 Teleport 到 body、不在 .store-page 里，
     只能靠自带 `shop-sheet-tokens` 拿到 store-tokens.css 的暗色档。
     丢了的表现是卡片比页面更暗（层次反了），探针 F3 抓这个 —— 这里再加一道源码锁，
     免得有人「清理无用类名」时凭感觉删掉它。 */
  it('自带 shop-sheet-tokens（商城域 token 不靠祖先继承）', () => {
    expect(src()).toContain('shop-sheet-tokens');
  });

  /* 列表区必须用次级底：整页形态若把页面色一路铺到底，亮色下页面 #fff + 白卡 #fff
     ⇒ 卡片边界消失（实测一片纯白）。头部/筛选条用页面色、列表用 --boh-bg-secondary，
     与迁移前「白头部 + 浅灰列表」一致。探针 C11 锁视觉值，这里锁源码口径。 */
  it('列表区走次级底（卡片才浮得起来）', () => {
    const code = src();
    const bodyBlock = code.slice(code.indexOf('.ao-body'));
    expect(bodyBlock).toContain('--boh-bg-secondary');
  });

  it('关闭统一走 requestClose，Esc/滚锁交给壳', () => {
    const code = src();
    expect(code).toContain('const modalOpen = computed');
    expect(code).toContain('requestClose');
    expect(code).not.toContain("addEventListener('keydown'");
    // 滚锁是壳内置的同一份真源；再 import 一次就是双层引用计数
    expect(code).not.toContain('useBodyScrollLock');
  });

  it('旧手写外壳（Teleport/根/遮罩/面板/过渡名）不再回来', () => {
    const code = src();
    for (const legacy of [
      'Teleport',
      'ao-root',
      'ao-scrim',
      'ao-sheet',
      'name="ao"',
      'ao-enter-active',
    ]) {
      expect(code).not.toContain(legacy);
    }
  });
});

/* 第五家族（Shop 支付成功）：结构最特殊的一份 —— 卡片钉住、只有文字滚。
   2026-11-10 用户报障「结算动画全部飘到页面外面」，修法就是这条分区，
   迁壳时最容易被摊平成"整块一起滚"。 */
describe('BohModal · 商城支付成功接线（ShopPaymentSuccessModal）', () => {
  const src = () =>
    squeezeSource(stripComments(read('src/views/Shop/ShopPaymentSuccessModal.vue')));

  it('壳走 BohModal，钉住区走 #head 槽、文字走默认槽', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain('v-model="modalOpen"');
    expect(code).toContain('max-width="424px"');
    expect(code).toContain('template #head');
  });

  it('关闭钮在 #head 槽内（不能靠 absolute 挂在滚动容器上）', () => {
    const code = src();
    const headBlock = code.slice(
      code.indexOf('template #head'),
      code.indexOf('payment-success-body'),
    );
    expect(headBlock).toContain('payment-success-close');
    // 卡片（动画本体）也必须钉住
    expect(headBlock).toContain('payment-card-scene');
  });

  it('两个槽各自挂 shop-sheet-tokens（兄弟节点不继承）', () => {
    /* ⚠️ 不能数裸词出现次数：CSS/模板注释里也会提到 `.shop-sheet-tokens`
       （"为什么必须挂这里"的说明），数词会让断言在真删掉类名后依然满足 —— 假绿。
       只认 class 属性里的实际挂载。 */
    const code = src();
    expect(code).toContain('class="payment-success-head shop-sheet-tokens"');
    expect(code).toContain('class="payment-success-body shop-sheet-tokens"');
  });

  it('标题/正文显式给基色（否则继承壳 body 的中灰）', () => {
    const code = src();
    expect(code).toContain('color: var(--boh-text-primary');
  });

  it('不点遮罩关闭（这是"已提交"确认态，误关会让人以为没成功）', () => {
    expect(src()).toContain(':close-on-backdrop="false"');
  });

  it('旧手写外壳与过渡不再回来', () => {
    const code = src();
    for (const legacy of [
      'Teleport',
      'payment-success-overlay',
      'payment-success-dialog',
      'payment-success-enter-active',
    ]) {
      expect(code).not.toContain(legacy);
    }
  });
});

/* 第六家族（Shop 订单详情）：B 类最后一份，也是第二个 portraitPage 宿主。
   它和第一家族（AdminOrderSheet）是"同一形态、不同内容"的两端：
   前者管理台表格、后者用户看的进度时间线，迁完这两份摸清了整族的边界。 */
describe('BohModal · 商城订单详情接线（OrderDetailSheet）', () => {
  const src = () => squeezeSource(stripComments(read('src/views/Shop/OrderDetailSheet.vue')));

  it('壳走 BohModal，头部走 #head 槽、动作区走 #footer 槽', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain('v-model="modalOpen"');
    expect(code).toContain('max-width="560px"');
    expect(code).toContain('portrait-page');
    expect(code).toContain('template #head');
    expect(code).toContain('template v-if="canCancel || adminNextStatus" #footer');
  });

  /* 三个槽（head / 默认 / footer）都是**兄弟节点**，token 只能各自继承。
     只挂一处的话另外两处会回落成全站暗色 —— 卡片比页面底更暗、层次反向。
     不能数裸词（注释里也写了类名），只认 class 属性的实际挂载。 */
  it('头部 / 正文 / 动作区各自挂 shop-sheet-tokens（兄弟节点不继承）', () => {
    const code = src();
    expect(code).toContain('class="od-head shop-sheet-tokens"');
    expect(code).toContain('class="od-body shop-sheet-tokens"');
    expect(code).toContain('class="od-foot shop-sheet-tokens"');
  });

  it('关闭统一走 requestClose，Esc/滚锁交给壳', () => {
    const code = src();
    expect(code).toContain('const modalOpen = computed');
    expect(code).toContain('requestClose');
    // 壳的焦点陷阱负责 Esc（且带 stopPropagation，不误关外层）
    expect(code).not.toContain("addEventListener('keydown'");
    // 滚锁是壳内置的同一份真源；再 import 一次就是双层引用计数
    expect(code).not.toContain('useBodyScrollLock');
  });

  /* 内容区自己再写 overflow-y:auto 会变成双层滚动：竖屏整页滑动时先滚内层、
     滚到底才带动外层（手感是断的）。滚动必须只归壳的 body。 */
  it('内容区不自己滚（滚动只归壳的 body）', () => {
    const code = src();
    const bodyBlock = code.slice(code.indexOf('.od-body {'), code.indexOf('.od-status {'));
    expect(bodyBlock).toContain('padding');
    expect(bodyBlock).not.toContain('overflow-y');
  });

  it('旧手写外壳（Teleport/遮罩/面板/过渡名/keyframes）不再回来', () => {
    const code = src();
    for (const legacy of [
      'Teleport',
      'od-overlay',
      'od-sheet',
      'od-slide-up',
      'od-fade-in',
      'od-leave-active',
      'name="od"',
    ]) {
      expect(code).not.toContain(legacy);
    }
  });
});

describe('BohModal · morph 第五个口子（形变进出场，plans/047）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohModal.vue')));
  const motion = () => stripComments(read('src/components/ui/motion.css'));

  /* morph 为真时壳**不能**再挂自己的进场预设：boh-pop 的 transition 里带
     transform，CSS transitions 在层叠里排最后一档、压过 WAAPI —— 形变会整段
     失效且没有任何报错（只看到淡入）。所以过渡名必须二选一。 */
  it('morph 不挂 boh-pop（否则 CSS 过渡压掉形变）', () => {
    const code = src();
    expect(code).toContain("morph ? 'boh-morph' : 'boh-pop'");
  });

  /* morph 需要一条「只声明时长、不动 clip-path/opacity」的预设：
     Vue 靠它算离场时长（否则节点下一帧就摘掉、形变跑不到一半），
     但不能真的去动形变的通道。 */
  it('morph 走独立预设 boh-morph（只声明时长，不动 opacity/transform）', () => {
    const css = motion();
    const from = css.indexOf('.boh-morph-enter-active');
    const to = css.indexOf('.boh-slide-up-enter-active');
    expect(from).toBeGreaterThan(0);
    const block = css.slice(from, to > from ? to : undefined);
    /* ⚠️ 不许写死毫秒：motion 预设层一律读 token，缺 token 应视为错误
       （本文件头部第 ① 条纪律，单测逐个扫 `\d+ms`）。 */
    expect(block).not.toMatch(/\b\d+ms\b/);
    expect(block).toContain('var(--motion-morph');
    // 不许把形变自己的通道抢回来
    expect(block).not.toContain('opacity');
    expect(block).not.toContain('transform');
  });

  /* morph 下 dialog 只是定位容器。一旦它还画着玻璃底/边框/圆角/阴影，
     就会与宿主面板叠成双层外壳，形变缩回时两块一起缩。 */
  it('morph 模式把 dialog 的装饰全部摘掉', () => {
    const code = src();
    expect(code).toContain("'boh-modal__dialog--morph': morph");
    const block = code.slice(
      code.indexOf('.boh-modal__dialog--morph {'),
      code.indexOf('.boh-modal__dialog--morph.boh-modal__dialog--page'),
    );
    expect(block.length).toBeGreaterThan(0);
    for (const decl of ['background: none', 'border: 0', 'border-radius: 0', 'box-shadow: none']) {
      expect(block).toContain(decl);
    }
  });

  /* morph 下壳不许渲染自己的 header：即使 title 为空，showClose 默认 true 也会
     渲染出一个 52px 的空头把面板撑高（实测 dialog 904 vs 面板 852）。 */
  it('morph 模式不渲染默认 header', () => {
    const code = src();
    expect(code).toMatch(/v-else-if="!morph && \(title \|\| showClose\)"/);
  });

  it('壳把 dialog 元素 expose 给宿主（形变要作用在它上面）', () => {
    const code = src();
    expect(code).toMatch(/defineExpose\(\{\s*dialogRef\s*\}\)/);
  });
});

describe('BohModal · portraitPage 变体的几何契约', () => {
  it('断点走 orientation（与 Shop 九份弹层既有口径一致，不是宽度）', () => {
    const css = stripComments(read('src/components/ui/BohModal.vue'));
    const pageBlock = css.slice(css.indexOf('boh-modal__overlay--page'));
    // 整页变体必须挂在 orientation: portrait 里；用 max-width 断点会让
    // 900×1200 的竖屏平板退化成居中弹窗（属行为变化）
    expect(css).toContain('@media (orientation: portrait)');
    expect(pageBlock).toContain('height: 100%');
    expect(pageBlock).toContain('border-radius: 0');
  });

  it('整页不糊底层：不透明页面色 + 不跑全屏 backdrop-filter', () => {
    const css = stripComments(read('src/components/ui/BohModal.vue'));
    const dialogPage = css.slice(css.indexOf('.boh-modal__dialog--page'), css.indexOf('/* 窄屏'));
    expect(dialogPage).toContain('--boh-page-bg');
    expect(dialogPage).toContain('backdrop-filter: none');
  });

  it('整页下 grab 条消失（不是"浮一层"心智）', () => {
    const css = stripComments(read('src/components/ui/BohModal.vue'));
    expect(css).toMatch(/\.boh-modal__dialog--page\s+\.boh-modal__grab\s*\{\s*display:\s*none/);
  });
});

/* BohDropdown（组件 13）：首个真实宿主是 Messages 的筛选下拉。
   几何本身由 boh-dropdown-position.test.js 做行为测试，这里只锁"组件契约"——
   哪些能力必须内置、哪些刻意不做（下拉不是模态）。 */
describe('BohDropdown · 组件契约', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohDropdown.vue')));

  it('内置外点关闭 + Esc 关闭，且都只在打开时挂监听', () => {
    const code = src();
    expect(code).toContain('pointerdown');
    expect(code).toContain('Escape');
    expect(code).toContain('startListeners');
    expect(code).toContain('stopListeners');
  });

  it('刻意不做焦点陷阱 / 不锁滚动（下拉不是模态，Tab 要能正常走出去）', () => {
    const code = src();
    expect(code).not.toContain('useBodyScrollLock');
    expect(code).not.toContain('v-dialog-focus');
  });

  it('焦点归还走 after-leave 且聚焦包裹层内真实可聚焦元素', () => {
    const code = src();
    /* 🔴 这条抓过两个坑：① 归还写在 emit 之后 → 面板已移除、判定恒 false；
       ② 直接 focus 包裹层 <span> → span 不可聚焦、focus 静默无效。
       所以三样必须在：after-leave 钩子、pendingFocusReturn 标记、querySelector 找真实控件。 */
    expect(code).toContain('after-leave');
    expect(code).toContain('pendingFocusReturn');
    expect(code).toContain('querySelector(');
    expect(code).toContain('button');
  });

  it('指示器可露出：面板不裁切，滚动在内层', () => {
    const code = src();
    expect(code).toContain('boh-dropdown__scroll');
    expect(code).toContain('overflow: visible');
  });

  it('定位交给纯函数，不在这里写死几何', () => {
    const code = src();
    expect(code).toContain('computeDropdownPosition');
    expect(code).not.toMatch(/window\.innerWidth\s*[-+]/);
  });

  it('层级读 --boh-z-modal（不在组件里写死数字）', () => {
    expect(src()).toContain('z-index: var(--boh-z-modal)');
  });

  it('出入场走 motion 预设，不自己写毫秒', () => {
    const code = src();
    expect(code).toContain("'./motion.css'");
    expect(code).toContain('name="boh-pop"');
    // 组件内不得出现裸毫秒时长（transition 一律读 token）
    expect(code).not.toMatch(/transition:[^;]*\d+ms/);
  });

  it('可选官方玻璃面板（glass）：GlassSurface 挂在 Teleport 面板内，触发器不挂', () => {
    const code = src();
    expect(code).toMatch(/glass:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/);
    expect(code).toMatch(/<GlassSurface v-if="glass" material="tinted"/);
    /* 触发器所在 sticky 页头是采样死区（§21.11），玻璃只给面板 */
    const trigger = code.slice(0, code.indexOf('boh-dropdown__panel'));
    expect(trigger).not.toContain('<GlassSurface');
    // Messages 详情「更多」下拉显式启用（页头筛选 select 已于 2026-12-16 改 chip 行删除）
    const messages = squeezeSource(stripComments(read('src/views/user-center/Messages/index.vue')));
    expect(messages).toContain('min-width="180px" glass');
    expect(messages).not.toContain('min-width="196px"');
  });
});

describe('BohToastHost · 渲染层守卫', () => {
  it('消费单例 bohtoast + aria-live + TransitionGroup 预设', () => {
    const src = hostSrc();
    expect(src).toContain('boh-toast-controller');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('TransitionGroup');
    expect(src).toContain('name="boh-slide-up"');
  });

  it('不写死 6 位 hex / 毫秒', () => {
    const src = hostSrc();
    expect(src).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(src).not.toMatch(/\b\d+ms\b/);
  });

  it('Toast 消费独立高层 token，不再被 BohModal 遮住', () => {
    const src = hostSrc();
    expect(src).toContain('z-index: var(--boh-z-toast)');
    expect(src).not.toMatch(/z-index:\s*[0-9]{3,}/);
  });
});

describe('motion.css · 预设层守卫', () => {
  it('三组 Vue 过渡预设 + stagger 齐全', () => {
    const src = motionSrc();
    for (const name of [
      'boh-pop-enter-active',
      'boh-fade-enter-active',
      'boh-slide-up-enter-active',
      'boh-stagger-item',
    ]) {
      expect(src).toContain(name);
    }
  });

  it('不写死毫秒（时长全走 token），stagger 步长读 --motion-stagger', () => {
    const src = motionSrc();
    expect(src).not.toMatch(/\b\d+ms\b/);
    expect(src).toContain('var(--motion-stagger');
    expect(src).toContain('var(--duration-base)');
  });

  it('prefers-reduced-motion 降级存在', () => {
    expect(motionSrc()).toContain('prefers-reduced-motion');
  });
});

describe('tokens.css · 语义色层单源', () => {
  const tokensSrc = () => read('src/styles/common/tokens.css');

  it('语义五类 + accent-text 亮暗两套齐全', () => {
    const src = tokensSrc();
    for (const token of [
      '--boh-accent',
      '--boh-accent-text',
      '--boh-accent-strong',
      '--boh-accent-soft',
      '--boh-success',
      '--boh-warning',
      '--boh-danger',
      '--boh-info',
    ]) {
      expect(src).toContain(token);
    }
    // 暗色块：accent 压深值与彩字浅变体（对比度结论来自 demo 探针实测）
    expect(src).toContain('--boh-accent: #0a72da');
    expect(src).toContain('--boh-accent-text: #6cb0ff');
  });

  it('两套自定义主题有 accent 覆写（不落回默认蓝）', () => {
    const src = tokensSrc();
    expect(src).toContain('--boh-accent: #2f2f2f'); // home-cat
    expect(src).toContain('--boh-accent: #5f7d49'); // anniversary-mc
  });
});

/* A2 批（plans/045）：BohDropdown panel 变体 + PostComposer「更多」接线。
   2026-11-28 用户拍板保网格 —— 壳加 panel 档（无指示器 + #head 槽 + 材质回落一档），
   网格布局与动作项留在宿主。 */
describe('BohDropdown · panel 变体（壳守卫）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohDropdown.vue')));

  it('variant 档位存在且只允许 menu/panel', () => {
    const code = src();
    expect(code).toContain("default: 'menu'");
    expect(code).toContain("['menu', 'panel'].includes(v)");
  });

  it('panel 档不渲染指示器（箭头条件带 variant 判断）', () => {
    const code = src();
    expect(code).toContain('v-if="!pos.narrow && variant !== \'panel\'"');
  });

  it('#head 槽钉在滚动区外，关闭经 requestClose 走焦点归还', () => {
    const code = src();
    expect(code).toContain('boh-dropdown__head');
    expect(code).toContain('name="head"');
    expect(code).toContain("requestClose('head')");
  });

  it('panel 档材质回落 --liquid-bg 一档 + flex 列布局（head 不滚）', () => {
    const code = src();
    expect(code).toContain('boh-dropdown__panel--panel');
    expect(code).toContain('flex-direction: column');
    expect(code).toContain('max-height: none');
  });
});

describe('BohDropdown · PostComposer「更多」面板接线（plans/045 A2）', () => {
  const src = () =>
    squeezeSource(stripComments(read('src/views/Forum/components/PostComposer.vue')));
  const dark = () => stripComments(read('src/styles/themes/forum-dark.css'));

  it('壳走 BohDropdown panel 档 + top-end（按钮上方右对齐）', () => {
    const code = src();
    expect(code).toContain('BohDropdown');
    expect(code).toContain('variant="panel"');
    expect(code).toContain('placement="top-end"');
    expect(code).toContain('v-model="showMoreMenu"');
  });

  it('网格布局与动作项留在宿主，动作语义是 menuitem', () => {
    const code = src();
    expect(code).toContain('more-menu-list');
    expect(code).toContain('role="menuitem"');
    expect(code).toContain('template #head');
    expect(code).toContain('template #default');
  });

  it('手写定位/遮罩/动画与状态不再回来', () => {
    const code = src();
    expect(code).not.toContain('more-overlay');
    expect(code).not.toContain('composer-more-panel-in');
    expect(code).not.toContain('moreButtonRect');
    expect(code).not.toContain('morePanelPosition');
    expect(code).not.toContain('handleMoreButtonClick');
    expect(code).not.toContain('more-tool-wrap');
  });

  it('暗色材质交给壳 token（A3 后位置面板覆盖也已删，两套都不回来）', () => {
    const css = dark();
    expect(css).not.toContain('.more-panel');
    expect(css).not.toContain('.location-panel');
  });
});

/* 2026-12-25：forum-dark.css 的 `:root[data-theme='dark'] .mobile-composer-overlay`
   曾把全屏发布会话纸面盖成 rgba(0,0,0,0.68) !important，底下的论坛帖子直接透上来压在
   标题/正文上（probe-visual-key-states 的「暗色遮罩实底」断言抓到）。实底唯一真源是
   replies-responsive.css 的 `[data-theme='dark'] .mobile-composer-overlay`（#16161e）。 */
describe('PostComposer · 暗色发布会话纸面实底（probe-visual-key-states S2 源码守卫）', () => {
  const dark = () => stripComments(read('src/styles/themes/forum-dark.css'));
  const responsive = () => stripComments(read('src/views/Forum/styles/replies-responsive.css'));

  it('forum-dark.css 不得再覆盖 .mobile-composer-overlay（半透明底会透出论坛内容）', () => {
    expect(dark()).not.toContain('.mobile-composer-overlay');
  });

  it('暗色实底只在 replies-responsive.css 定义一次（#16161e）', () => {
    expect(responsive()).toMatch(
      /\[data-theme='dark'\]\s*\.mobile-composer-overlay\s*\{[^}]*background:\s*#16161e/,
    );
  });
});

/* A3 批（plans/045）：位置面板迁 BohModal。窄屏断点统一到壳的 ≤560（Shop 同款）。 */
describe('BohModal · PostComposer 位置面板接线（plans/045 A3）', () => {
  const src = () =>
    squeezeSource(stripComments(read('src/views/Forum/components/PostComposer.vue')));
  const dark = () => stripComments(read('src/styles/themes/forum-dark.css'));

  it('壳走 BohModal：标题用默认头部、360 定宽、flush 通栏', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain('v-model="showLocationPanel"');
    expect(code).toContain('title="添加位置"');
    expect(code).toContain('max-width="360px"');
    expect(code).toContain('flush');
  });

  it('焦点等更多菜单离场归还后再进搜索框（两个壳抢焦点，摘除当拍的归还必被下一帧盖过）', () => {
    const code = src();
    expect(code).toContain('focusWhenMenuGone');
    expect(code).toMatch(
      /querySelector\('\.boh-dropdown__panel'\)[\s\S]*requestAnimationFrame[\s\S]*locationSearchInputRef/,
    );
  });

  it('手写遮罩/头部/层级/关闭函数不再回来', () => {
    const code = src();
    expect(code).not.toContain('location-panel-overlay');
    expect(code).not.toContain('location-panel-header');
    expect(code).not.toContain('location-panel-close');
    expect(code).not.toContain('closeLocationMenu');
    expect(code).not.toContain('z-index: 220200');
  });

  it('暗色材质交给壳 token，主题覆盖里不再有位置面板', () => {
    expect(dark()).not.toContain('.location-panel');
  });
});

/* A4 批（plans/045）：Profile 域三件迁壳 —— PostCreateModal / ProfileEditModal / ProfilePostMenu。
   划掉记录：热力图 Sheet 与充值 QR（用户拍板过实色卡/去模糊，壳是玻璃，开豁口将来还要拆）、
   CommonAlertModal（自带材质系统的共享件）、AvatarCropModal（canvas 专用件）、
   ApiKeyConsole discovery（plans/048 新落地的域内对话框体系）。 */
describe('BohModal · Profile 域接线（plans/045 A4）', () => {
  const createSrc = () =>
    squeezeSource(stripComments(read('src/views/Profile/components/PostCreateModal.vue')));
  const editSrc = () =>
    squeezeSource(stripComments(read('src/views/Profile/components/ProfileEditModal.vue')));
  const menuSrc = () =>
    squeezeSource(
      stripComments(read('src/views/user-center/UserSpace/components/ProfilePostMenu.vue')),
    );

  it('PostCreateModal：壳走 BohModal，发布钮走 BohButton footer', () => {
    const code = createSrc();
    expect(code).toContain('BohModal');
    expect(code).toContain('title="发布新动态"');
    expect(code).toContain('max-width="600px"');
    expect(code).toContain('BohButton');
    expect(code).toContain('template #footer');
    expect(code).not.toContain('Teleport');
    expect(code).not.toContain('modal-overlay');
    expect(code).not.toContain('z-index: 10001');
    expect(code).not.toContain('#0f1419');
    expect(code).not.toContain('background: #fff');
  });

  it('ProfileEditModal：壳走 BohModal flush 通栏（banner 贴边）+ BohButton footer', () => {
    const code = editSrc();
    expect(code).toContain('BohModal');
    expect(code).toContain('title="编辑资料"');
    expect(code).toContain('max-width="680px"');
    expect(code).toContain('flush');
    expect(code).toContain('BohButton');
    expect(code).not.toContain('Teleport');
    expect(code).not.toContain('modal-overlay');
    expect(code).not.toContain('edit-profile-modal {');
    expect(code).not.toContain('z-index: 10001');
    // 表单字段的存量白底是 C2 Field 族的活，这里只锁壳级
  });

  it('ProfilePostMenu：壳走 BohDropdown，disable-sheet 保住贴按钮形态', () => {
    const code = menuSrc();
    expect(code).toContain('BohDropdown');
    expect(code).toContain('disable-sheet');
    expect(code).toContain('placement="bottom-end"');
    expect(code).toContain('role="menuitem"');
    expect(code).not.toContain('Teleport');
    expect(code).not.toContain('profile-post-menu-scrim');
    expect(code).not.toContain('profile-post-menu-list');
    expect(code).not.toContain('placeMenu');
    expect(code).not.toContain('menuStyle');
  });
});

/* A5 批（plans/045）：PostDetailModal 迁 BohModal morph 口子 —— 手写形变原语的最后一个真浮层宿主。
   probe-pd-modal 的 A6/K1/K4 是 2026-11-27 极简改版遗留的探针债（无改动基线同红，与本批无关）。 */
describe('BohModal · PostDetailModal 接线（plans/045 A5）', () => {
  const src = () => squeezeSource(stripComments(read('src/views/PostDetail/PostDetailModal.vue')));

  it('壳走 BohModal morph 口子，形变交给 useBohMorphSurface', () => {
    const code = src();
    expect(code).toContain('BohModal');
    expect(code).toContain(':morph="true"');
    expect(code).toContain('useBohMorphSurface');
    expect(code).toContain("surfaceSelector: '.pd-modal-panel'");
    expect(code).toContain("depthSelector: '.pd-modal-scroll'");
  });

  it('手写形变原语与旧壳不再回来', () => {
    const code = src();
    expect(code).not.toContain('animateMorph');
    expect(code).not.toContain('peekOrigin');
    expect(code).not.toContain('insetFromRect');
    expect(code).not.toContain('Teleport');
    expect(code).not.toContain('pd-modal-overlay');
    expect(code).not.toContain('pd-modal-enter-active');
    expect(code).not.toContain('pd-modal-leave-to');
  });
});

/* B1 批（plans/045）：BohSpinner + Skeleton 系 —— 全站唯一 spin/shimmer keyframes。
   注：原 AiChatSkeleton 的唯一消费者是已被移除的 AsyncBolek 死链，组件也已一并删除。 */
describe('BohSpinner / Skeleton · 源码守卫（plans/045 B1）', () => {
  const spinner = () => squeezeSource(stripComments(read('src/components/ui/BohSpinner.vue')));
  const line = () => squeezeSource(stripComments(read('src/components/ui/BohSkeletonLine.vue')));
  const block = () => squeezeSource(stripComments(read('src/components/ui/BohSkeletonBlock.vue')));
  const skelCss = () => stripComments(read('src/components/ui/skeleton.css'));
  const composer = () =>
    squeezeSource(stripComments(read('src/views/Forum/components/PostComposer.vue')));
  const phs = () =>
    squeezeSource(
      stripComments(read('src/views/user-center/UserSpace/components/ProfileHomeSkeleton.vue')),
    );

  it('BohSpinner：唯一 spin keyframes + currentColor 派生轨道（暗色免覆盖）', () => {
    const code = spinner();
    expect(code).toContain('@keyframes boh-spin');
    expect(code).toContain('color-mix(in srgb, currentColor 12%, transparent)');
    expect(code).toContain('prefers-reduced-motion');
  });

  it('Skeleton 系：shimmer 真源在 skeleton.css，Line/Block 只定几何', () => {
    const css = skelCss();
    expect(css).toContain('@keyframes boh-shimmer');
    expect(css).toContain('color-mix(in srgb, var(--liquid-text-primary) 7%, transparent)');
    expect(css).toContain('prefers-reduced-motion');
    for (const src of [line(), block()]) {
      expect(src).toContain("import './skeleton.css'");
      expect(src).toContain('boh-skeleton');
      expect(src).not.toContain('@keyframes');
    }
  });

  it('PostComposer 四处加载环走 BohSpinner，手写 mini-spinner 不回来', () => {
    const code = composer();
    expect(code).toContain('BohSpinner');
    expect(code).not.toContain('mini-spinner');
  });

  it('ProfileHomeSkeleton 已归并：吃 kit 基础类，pulse keyframes 退场', () => {
    const code = phs();
    expect(code).toContain('boh-skeleton');
    expect(code).not.toContain('phs-pulse');
    expect(code).not.toContain('@keyframes');
  });

  it('⭐ ProfileHomeSkeleton 必须自己 import skeleton.css（裸 div 不会顺带拉样式）', () => {
    /* 2026-12-12 实测：本组件用裸 div.boh-skeleton 画占位，styles 只被
       BohSkeletonLine/Block import —— 冷启动下底色/高光全透明，骨架等于没画，
       用户看到纯白（且是否可见取决于此前访问过哪些页 = 概率性白屏）。 */
    expect(phs()).toContain("import '@/components/ui/skeleton.css'");
  });
});

/* B2 批（plans/045）：BohNavHeader 泛化页头 + UCPH 退役为薄壳。
   返程离场职责定案：页面级机制（morph-layer / 路由过渡）负责，壳只做按压反馈。 */
describe('BohNavHeader · 源码守卫（plans/045 B2）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohNavHeader.vue')));
  const ucph = () => squeezeSource(stripComments(read('src/components/UserCenterPageHeader.vue')));

  it('泛化页头：embed 档 + 域变量钩子原样保留（15 宿主零视觉变化迁移）', () => {
    const code = src();
    expect(code).toContain('boh-nav-header--embed');
    expect(code).toContain('var(--user-center-back-size, 48px)');
    expect(code).toContain('var(--user-center-page-header-height, 76px)');
    expect(code).toContain('grid-template-columns: 52px 1fr 52px');
  });

  it('返程职责定案写进文件头：不造第二套页面级返程机制', () => {
    // 定案文字在 JS 注释里，stripComments 会剥掉 —— 这两条守卫读原文
    const raw = read('src/components/ui/BohNavHeader.vue');
    expect(raw).toContain('morph-layer');
    expect(raw).toContain('不再造第二套');
  });

  it('返回钮只有一颗：页头转发到 UserCenterBackButton，自己不画', () => {
    const code = src();
    expect(code).toContain('UserCenterBackButton');
    // embed 档只留两个尺寸钩子（按钮 40 / 图标 20）
    expect(code).toContain('--user-center-back-size: 40px');
    expect(code).toContain('--user-center-back-icon-size: 20px');
    // 2026-12-10 之前那份逐字复制的玻璃圆钮 CSS 不许回来（它已经漂移过一次）
    expect(code).not.toContain('.boh-nav-header-back-btn:hover');
    expect(code).not.toContain('radial-gradient(circle at 30% 22%');
    expect(code).not.toContain('.boh-nav-header-back-btn svg');
  });

  it('唯一实现在 UserCenterBackButton：官方 React 玻璃 + 同构兜底', () => {
    const back = squeezeSource(stripComments(read('src/components/UserCenterBackButton.vue')));
    // 官方 GlassButton 的结构：宿主 <button>，玻璃层是第一个子节点
    expect(back).toContain("import GlassSurface from '@/components/liquid-glass/GlassSurface.vue'");
    expect(back).toContain('<GlassSurface material="clear"');
    expect(back).toContain(':swell="true"');
    expect(back).toContain(':pull="true"');
    expect(back).toContain('bleed');
    // 尺寸钩子仍是宿主唯一压档方式（设置子页 40px / 探针断言 width=40px）
    expect(back).toContain('var(--user-center-back-size, 48px)');
    expect(back).toContain('var(--user-center-back-icon-size, 24px)');
    // 玻璃接管后引擎自己写 translate/scale，CSS 位移必须让路（否则双倍放大）
    expect(back).toContain(':hover:not([data-glass-ready])');
    expect(back).toContain(':active:not([data-glass-ready])');
    // 图标颜色跟 tone 走（官方 data-[glass-tone=dark]:text-white）
    expect(back).toContain("[data-glass-tone='dark']");
    // pull 让按钮跟手，松手浏览器照样发 click —— 拖拽超过阈值必须吞掉它（否则滚页面会退一页）
    expect(back).toContain('DRAG_CANCEL');
    expect(back).toContain('suppressClick');
  });

  it('UCPH 已退役为薄壳：只转发，无页头视觉', () => {
    const code = ucph();
    expect(code).toContain('BohNavHeader');
    // 退役声明在注释里，读原文锁
    expect(read('src/components/UserCenterPageHeader.vue')).toContain('已退役为薄壳');
    expect(code).not.toContain('user-center-page-header-inner');
    expect(code).not.toContain('header-back');
    expect(code).not.toContain('@keyframes');
  });
});

/* BohTag 用 Vue 官方自定义渲染器真挂载：无需 DOM 依赖，点击仍走真实模板/事件链。 */
const mountBohTag = (props) => {
  const source = read('src/components/ui/BohTag.vue');
  const { descriptor } = parse(source, { filename: 'BohTag.vue' });
  const compiled = compileScript(descriptor, {
    id: 'boh-tag-test',
    inlineTemplate: true,
    templateOptions: { compilerOptions: { hoistStatic: false } },
  })
    .content.replace(
      /import\s*\{([^}]+)\}\s*from\s*['"]vue['"];?/g,
      (_, bindings) => `const {${bindings.replace(/\s+as\s+/g, ': ')}} = Vue;`,
    )
    .replace('export default', 'return');
  const component = new Function('Vue', compiled)(Vue);
  const node = (type, text = '') => ({ type, text, props: {}, children: [], parent: null });
  const append = (child, parent, anchor = null) => {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = parent;
    const index = anchor ? parent.children.indexOf(anchor) : -1;
    parent.children.splice(index < 0 ? parent.children.length : index, 0, child);
  };
  const renderer = Vue.createRenderer({
    patchProp: (el, key, _prev, next) => {
      el.props[key] = next;
    },
    insert: append,
    remove: (child) => {
      if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    },
    createElement: (type) => node(type),
    createText: (text) => node('#text', text),
    createComment: (text) => node('#comment', text),
    setText: (el, text) => {
      el.text = text;
    },
    setElementText: (el, text) => {
      el.text = text;
      el.children = [];
    },
    parentNode: (el) => el.parent,
    nextSibling: () => null,
    querySelector: () => null,
    setScopeId: () => {},
    insertStaticContent: () => [node('#static'), node('#static')],
  });
  const root = node('root');
  const app = renderer.createApp({ render: () => Vue.h(component, props) });
  app.mount(root);
  const walk = (el) => [el, ...el.children.flatMap(walk)];
  const elements = walk(root);
  return { root, elements };
};

/* C4a 批（plans/045）：BohTag 语义标签——五类语义吃阶段 0 的 soft 层，选中态走 accent。 */
describe('BohTag · 源码守卫（plans/045 C4a）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohTag.vue')));

  it('interactive + closable 不嵌套按钮，主操作与关闭各自可聚焦', () => {
    const { elements } = mountBohTag({ interactive: true, closable: true });
    const buttons = elements.filter((el) => el.type === 'button');
    expect(buttons).toHaveLength(2);
    expect(
      elements.some((el) => el.type === 'button' && el.children.some((c) => c.type === 'button')),
    ).toBe(false);
    expect(buttons.every((button) => button.props.type === 'button')).toBe(true);
    expect(buttons.map((button) => button.props['aria-pressed'])).toEqual(['false', undefined]);
  });

  it('主区域只 emit click，关闭只 emit close 且阻断冒泡', () => {
    const emitted = [];
    const { elements } = mountBohTag({
      interactive: true,
      closable: true,
      onClick: () => emitted.push('click'),
      onClose: () => emitted.push('close'),
    });
    const buttons = elements.filter((el) => el.type === 'button');
    expect(buttons[0].props.onClick).toBeTypeOf('function');
    buttons[0].props.onClick({});
    expect(emitted).toEqual(['click']);
    emitted.length = 0;
    const event = {
      stopped: false,
      stopPropagation() {
        this.stopped = true;
      },
    };
    buttons[1].props.onClick(event);
    expect(event.stopped).toBe(true);
    if (!event.stopped) buttons[0].props.onClick(event);
    expect(emitted).toEqual(['close']);
  });

  it('五类语义直接消费阶段 0 的 soft 层（这就是那层 token 的消费者）', () => {
    const code = src();
    for (const token of [
      '--boh-success-soft',
      '--boh-warning-soft',
      '--boh-danger-soft',
      '--boh-info-soft',
      '--boh-accent',
    ]) {
      expect(code).toContain(token);
    }
    expect(code).toContain(
      "validator: (v) => ['neutral', 'success', 'warning', 'danger', 'info'].includes(v)",
    );
  });

  it('三形态一体：interactive 胶囊 / closable / aria-pressed', () => {
    const code = src();
    expect(code).toContain("props.interactive && !props.closable ? 'button' : 'span'");
    expect(code).toContain('v-if="interactive && closable"');
    expect(code).toContain('class="boh-tag__action"');
    expect(code).toContain('aria-pressed');
    expect(code).toContain('boh-tag__close');
    expect(code).toContain("emit('close'");
  });

  it('reduced-motion 降级 + 触屏关闭钮下限', () => {
    const code = src();
    expect(code).toContain('prefers-reduced-motion');
    expect(code).toContain('width: 16px');
  });
});

/* C3a 批（plans/045）：GroupedSettingList 数据驱动行列表——gs-* 视觉真源仍在 settings-glass.css。 */
describe('GroupedSettingList · 源码守卫（plans/045 C3a）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/GroupedSettingList.vue')));

  it('行结构沿用 gs-* 类名但不复制样式（第二真源禁止）', () => {
    const code = src();
    expect(code).toContain('gs-group');
    expect(code).toContain('gs-rows');
    expect(code).toContain('is-static');
    // 「不复制样式」的定案在注释里，读原文锁（stripComments 会剥）
    expect(read('src/components/ui/GroupedSettingList.vue')).toContain('不复制一份样式');
  });

  it('数据驱动行 + trailing 作用域插槽逃生口', () => {
    const code = src();
    expect(code).toContain('name="trailing"');
    expect(code).toContain(':row="row"');
    expect(code).toContain("emit('row-click', row)");
    expect(code).toContain('row.iconTone');
  });
});

/* C2a 批（plans/045）：BohField——五套字段组的公共面（玻璃底 + accent 聚焦环 + 错误态）。 */
describe('BohField · 源码守卫（plans/045 C2a）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohField.vue')));

  it('accent 聚焦环 + 错误态 + reduce 降级三件齐', () => {
    const code = src();
    expect(code).toContain('border-color: var(--boh-accent)');
    expect(code).toContain('box-shadow: 0 0 0 3px var(--boh-accent-soft)');
    expect(code).toContain('border-color: var(--boh-danger)');
    expect(code).toContain('prefers-reduced-motion');
  });

  it('multiline/图标槽/动作槽/attrs 透传 + 宿主 onInput 手动转发（同键覆盖坑）', () => {
    const code = src();
    expect(code).toContain('multiline');
    expect(code).toContain('name="icon"');
    expect(code).toContain('name="action"');
    // C2b-4 起：attrs.onInput 与内部 onInput 同键会互相覆盖 —— 剥出来手动转发
    expect(code).toContain('v-bind="rootAttrs"');
    expect(code).toContain('v-bind="controlAttrs"');
    expect(code).toContain('hostOnInput(event)');
    expect(code).toContain('aria-invalid');
  });

  it('onInput 先回写 model，再调用宿主监听（宿主不得看到上一帧的值）', () => {
    const code = src();
    const handler = code.slice(code.indexOf('const onInput ='), code.indexOf('</script>'));
    const modelWrite = handler.indexOf("emit('update:modelValue', event.target.value)");
    const hostCall = handler.indexOf('hostOnInput(event)');
    expect(modelWrite).toBeGreaterThan(-1);
    expect(hostCall).toBeGreaterThan(modelWrite);
  });
});

/* C2b（plans/045）：preserve 是渐进迁移档 —— 只收编行为，不套 kit 视觉。
   这两条分别盯住「native 根节点」与「默认玻璃面」：删掉 preserve 会红，
   把 preserve 包回 .boh-field 也会红；默认档任何视觉壳退化同样会红。 */
describe('BohField · preserve 原生控件档（plans/045 C2b）', () => {
  const src = () => squeezeSource(stripComments(read('src/components/ui/BohField.vue')));

  it('preserve 默认关闭，input/textarea 是原生根且不带 kit 面或槽', () => {
    const code = src();
    expect(code).toContain(squeezeSource('preserve: { type: Boolean, default: false }'));

    const template = code.slice(code.indexOf('<template>'), code.indexOf('</template>'));
    const input = template.match(/<input\b[^>]*\bv-if="preserve && !multiline"[^>]*>/)?.[0] || '';
    const textarea =
      template.match(
        /<textarea\b[^>]*\bv-else-if="preserve && multiline"[^>]*>[\s\S]*?<\/textarea>/,
      )?.[0] || '';
    expect(input, 'preserve 文本输入必须是 input 根').not.toBe('');
    expect(textarea, 'preserve 文本域必须是 textarea 根').not.toBe('');
    // 两个原生分支必须互斥且穷尽 preserve；裸 preserve 会吞掉 textarea，裸 multiline 会改默认档。
    expect(template).not.toContain('v-if="preserve"');
    expect(template).not.toContain('v-else-if="multiline"');
    expect(template.slice(0, template.indexOf(input)).trim()).toBe('<template>');

    for (const native of [input, textarea]) {
      expect(native).not.toContain('boh-field');
      expect(native).not.toMatch(/<label|\$slots|name="(?:icon|action)"/);
      expect(native).toContain('ref="controlRef"');
      expect(native).toContain('v-bind="rootAttrs"');
      expect(native).toContain(':disabled="disabled"');
      expect(native).toContain(':aria-label="aria"');
      expect(native).toContain(':aria-invalid="invalid || undefined"');
      expect(native).toContain('@input="onInput"');
    }
    // 关闭隐式 fallthrough，显式绑定到原生根/默认壳，避免宿主 onInput 双调并保住转发顺序。
    expect(code).toContain('inheritAttrs: false');
  });

  it('默认档仍是 label + wrap/control 的既有玻璃面', () => {
    const code = src();
    const label = code.match(/<label\b[^>]*class="boh-field"[^>]*>[\s\S]*?<\/label>/)?.[0] || '';
    expect(label, '默认档必须保留 boh-field 外壳').not.toBe('');
    expect(label).toContain('v-else');
    expect(label).toContain('v-bind="rootAttrs"');
    expect(label.match(/v-bind="controlAttrs"/g)?.length).toBe(2);
    for (const surface of [
      'boh-field__label',
      'boh-field__wrap',
      'boh-field__control',
      'boh-field__error',
      'name="icon"',
      'name="action"',
    ]) {
      expect(label).toContain(surface);
    }
    expect(code).toContain('background: var(--liquid-bg-strong');
    expect(code).toContain('border-radius: 12px');
  });

  it('默认档只把 class/style 留根，id/placeholder/paste 等只落 control', () => {
    const code = src();
    const rootAttrs = code.slice(
      code.indexOf('const rootAttrs ='),
      code.indexOf('const controlAttrs ='),
    );
    const controlAttrs = code.slice(
      code.indexOf('const controlAttrs ='),
      code.indexOf('const controlRef ='),
    );
    expect(rootAttrs).toContain('props.preserve ? passthroughAttrs.value');
    expect(rootAttrs).toContain('class: attrs.class');
    expect(rootAttrs).toContain('style: attrs.style');
    expect(controlAttrs).toContain('if (props.preserve) return {}');
    expect(controlAttrs).toContain('class: _class');
    expect(controlAttrs).toContain('style: _style');
  });
});

describe('周复核 · 共享组件根因守卫', () => {
  it('Report 弹层消费独立高层 token，不再被父 BohModal 遮住', () => {
    const code = reportSrc();
    expect(code).toContain('z-index: var(--boh-z-report)');
    expect(code).not.toMatch(/z-index:\s*[0-9]{3,}/);
  });

  it('Toast/Report token 形成 modal < report < toast < lightbox 的层级', () => {
    const tokens = read('src/styles/common/tokens.css');
    const value = (name) => Number(tokens.match(new RegExp(`${name}:\\s*(\\d+)`))?.[1] || 0);
    expect(value('--boh-z-modal')).toBeGreaterThan(0);
    expect(value('--boh-z-report')).toBeGreaterThan(value('--boh-z-modal'));
    expect(value('--boh-z-toast')).toBeGreaterThan(value('--boh-z-report'));
    expect(value('--boh-z-lightbox')).toBeGreaterThan(value('--boh-z-toast'));
  });

  it('灯箱层级消费 --boh-z-lightbox，组件里不写第二份数字', () => {
    const code = lightboxSrc();
    expect(code).toContain('z-index: var(--boh-z-lightbox)');
    expect(code).not.toMatch(/z-index:\s*[0-9]{3,}/);
    const tokens = read('src/styles/common/tokens.css');
    expect(tokens).toMatch(/--boh-z-lightbox:\s*2147483000\s*;/);
  });

  it('ForumMain 回写灯箱翻页索引，重开缩略图 0 才能从第 1 张开始', () => {
    const code = forumViewerSrc();
    expect(code).not.toBe('');
    expect(flattenSource(code)).toContain(
      flattenSource('@update:current-index="forumImageViewerIndex = $event"'),
    );
  });

  it('回复冷却态原生禁用发送按钮（不能只靠 doSend 静默拦截）', () => {
    const code = replySrc();
    expect(code).toContain(':disabled="sending || isCoolingDown || (!hasContent && loggedIn)"');
  });

  it('灯箱每次打开重置缩放与平移', () => {
    const code = lightboxSrc();
    const openWatch = code.slice(code.indexOf('() => props.open'), code.indexOf('onMounted('));
    expect(openWatch).toMatch(/if \(isOpen\) \{[\s\S]*?resetTransform\(\)/);
  });

  it('灯箱上一张/下一张在改索引后同步 emit 给宿主', () => {
    const code = lightboxSrc();
    expect(code).toContain("['close', 'update:open', 'update:current-index']");
    for (const [start, end] of [
      ['function showPrev()', 'function showNext()'],
      ['function showNext()', 'const imgRef ='],
    ]) {
      const body = code.slice(code.indexOf(start), code.indexOf(end));
      const assignment = body.indexOf('currentIndex.value =');
      const notification = body.indexOf("emit('update:current-index', currentIndex.value)");
      expect(assignment).toBeGreaterThan(-1);
      expect(notification).toBeGreaterThan(assignment);
    }
  });
});

/* D2（plans/045）：BohCard 薄壳允许与旧卡共存；preserve 只收编 DOM 边界，
   不套 kit 视觉，DashboardStat 的 g-card 域样式与事件仍是唯一真源。 */
describe('BohCard · 薄壳与 preserve 档（plans/045 D2）', () => {
  it('article 根 + 默认槽 + 默认关闭的 Boolean preserve，attrs 透传', () => {
    const code = cardSrc();
    const flat = flattenSource(code);
    expect(code, 'BohCard 必须存在').not.toBe('');
    expect(code.match(/<article\b/g)?.length).toBe(2);
    expect(flat).toContain(flattenSource('preserve: { type: Boolean, default: false }'));
    expect(flat).toContain(flattenSource('<article v-if="preserve" v-bind="$attrs">'));
    expect(flat).toContain(flattenSource('<article v-else class="boh-card liquid-glass"'));
    expect(code.match(/<slot\s*\/>/g)?.length).toBe(2);
  });

  it('默认档消费 liquid 材质与 motion token；hover 受指针/减少动态偏好约束', () => {
    const code = cardSrc();
    expect(code).toContain('boh-card');
    expect(code).toContain('liquid-glass');
    for (const token of ['--liquid-radius-md', '--duration-fast', '--ease-out']) {
      expect(code).toContain(token);
    }
    expect(code).toMatch(/@media\s*\(hover:\s*hover\)/);
    expect(code).toContain('prefers-reduced-motion: no-preference');
    expect(code).toContain('transform: translateY(-2px)');
    expect(code).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(code).toContain('transition: none');
    expect(code).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(code).not.toMatch(/\b\d+ms\b/);
  });

  it('preserve 分支无 kit 面类、无包装 DOM，scoped 面只服务默认档', () => {
    const code = cardSrc();
    const preserve = code.match(/<article\b[^>]*v-if="preserve"[^>]*>/)?.[0] || '';
    expect(preserve, 'preserve 必须直接以 article 为根').not.toBe('');
    expect(preserve).not.toContain('class=');
    expect(preserve).not.toContain('boh-card');
    expect(preserve).not.toContain('liquid-glass');
    expect(preserve).toContain('v-bind="$attrs"');
    const css = code.slice(code.indexOf('<style'));
    expect(css).toContain('.boh-card');
    expect(css).not.toContain('preserve');
  });

  it('DashboardStat 首迁 preserve，宿主类、动态类与域布局仍在', () => {
    const code = squeezeSource(
      stripComments(read('src/views/DataManagement/components/shared/DashboardStat.vue')),
    );
    expect(code).toContain(squeezeSource("import BohCard from '@/components/ui/BohCard.vue'"));
    expect(code).toContain(
      squeezeSource(
        '<BohCard preserve class="g-card stat-card-wrap" :class="{ interactive, disabled }"',
      ),
    );
    expect(code).not.toMatch(/<article\b[^>]*g-card/);
    expect(code).toContain('trendTone');
    expect(code).toContain('trendIcon');
    expect(code).toContain('<slot />');
    expect(code).toContain('.stat-card-wrap');
    expect(code).toContain('display: grid');
    expect(code).toContain('gap: 2px');
  });
});

describe('GlassButton · 官方按钮的 Vue 壳（2026-12-12）', () => {
  /* 这块看模板/脚本的**原文**：flattenSource 会把标签间空格压掉
     （`<GlassLayerswellpull/>`），属性与 `DRAG_CANCEL = 8` 都验不了。 */
  const code = () => read('src/components/liquid-glass/GlassButton.vue');

  it('玻璃层是宿主第一个子节点，官方默认档 clear + swell + pull + bleed', () => {
    const src = code();
    const firstChild = src.slice(src.indexOf('-->') + 3);
    expect(firstChild).toMatch(
      /<button[\s\S]*?<GlassSurface[\s\S]*?material="clear"[\s\S]*?:tint="tint"[\s\S]*?:optics="optics"[\s\S]*?:swell="true"[\s\S]*?:pull="true"[\s\S]*?bleed\s*\/>/,
    );
    expect(src).toContain("emit('click'");
  });

  it('拖拽取消：位移超过 8px 吞掉 click（pull 之后浏览器仍会派发 click）', () => {
    const src = code();
    expect(src).toContain('DRAG_CANCEL = 8');
    expect(src).toContain('suppressClick = moved > DRAG_CANCEL');
    expect(src).toContain('event.preventDefault()');
    expect(src).toContain('event.stopPropagation()');
  });
});
