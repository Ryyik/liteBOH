/**
 * messages-glass-surfaces.test.js — 锁「消息中心液态玻璃接线」（2026-10-15）
 *
 * 口径（对齐 docs/reports/2026-10/2026-10-14-液玻交接-给下一个AI.md 与 未完成任务清单 §21.11）：
 *   · 上玻璃（采样祖先链干净或 filter 挂自身）：sticky 页头（.x-header-minimal，
 *     自身的堆叠上下文不裁自身的 backdrop-filter）、玻璃列表 .x-inbox-list、
 *     详情抽屉 .x-detail-panel 及其子面（drawer-header / detail-user-card / source-content /
 *     reply-input-section / notification-actions）、悬浮胶囊 .x-select-action-bar；
 *     （旧 `.x-header` 已于 2026-12-11 随孤儿 CSS 删除：现役页头就是 `.x-header-minimal`）
 *   · **不上**：sticky 页头的**子树**（芯片 / 分段 / 两下拉 / 操作钮）—— 页头是
 *     sticky + z-index + translateZ 的堆叠上下文，子代 backdrop-filter 必被裁空
 *     （§21.11 实测 on=off）⇒ 一律实底 token；
 *   · 面板链：.x-detail-panel 不得保留 will-change / translateZ / 动画残留 transform
 *     （会把整条子代玻璃裁死），入场 keyframes 收尾必须是 transform: none；
 *   · 材质零字面量：blur 只引 --liquid-filter*（check:liquid-glass 单源）；
 *   · 暗色：messages-dark.css 不再覆盖面板底色（token 自动翻转），只留语义色。
 *
 * ⚠️ 断言前必须剥掉 CSS 注释：源码注释里会合法地复述「will-change / translateX(0) /
 *    .x-inbox-list 实底已删」这类词——不剥就是成批假红（2026-10-15 首跑 5 连假红实录；
 *    同类教训见 tests/helpers/source.js 文件头的 prettier 三连挂档案）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { squeezeSource } from '../helpers/source.js';

const read = (rel) => readFileSync(resolve(import.meta.dirname, '../..', rel), 'utf8');
const SCOPED = 'src/views/user-center/Messages/style.scoped.css';
const DARK = 'src/styles/themes/messages-dark.css';

/** 剥 CSS 块注释（本仓 CSS 无字符串内 `/*`，逐字安全；再过 squeezeSource 归一空白） */
const stripCssComments = (text) => String(text).replace(/\/\*[\s\S]*?\*\//g, ' ');
const prep = (rel) => squeezeSource(stripCssComments(read(rel)));

const css = prep(SCOPED);
const dark = prep(DARK);

/** 取某选择器**所有**规则体的并集（同名规则常有多条：布局条 + 材质条各一条；
 *  只看首条会漏掉后面的材质条 —— 2026-10-15 首跑实测咬过 .x-quick-btn /
 *  .notification-actions，负向断言也因此可能漏检）。 */
const ruleOf = (source, selector) => {
  const re = new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*\\}`, 'g');
  return [...source.matchAll(re)].map((m) => m[0]).join('\n');
};

/* sticky 页头子树内的控件：玻璃必被采样裁空 ⇒ 实底 token
   （.x-select-status-filter 已随 2026-11-21 批量减按钮删除，断言随之移除） */
/* 页头子树里的实底/非玻璃子面。
   ⚠️ `.x-filter-dropdown` 已于 2026-11-24 迁 BohDropdown（plans/045 组件 13）：
   它不再是页头里的绝对定位子元素，而是 Teleport 到 body 的 fixed 浮层 ——
   既然已经不在 sticky 堆叠上下文里，§21.11 那条「子代采样被裁空」的约束
   对它自然失效（这也是迁移带来的收益：面板终于可以用 backdrop-filter）。
   所以它从本清单移除，由 BohDropdown 自己的守卫（boh-ui-kit.test.js）负责。 */
const HEADER_CHILDREN = ['.x-mark-all-btn-minimal', '.x-filter-chip'];

/* 详情面板内的玻璃子面：面板链修活后必须保持玻璃 */
const DETAIL_GLASS_FACES = [
  '.drawer-header',
  '.detail-user-card',
  '.source-content',
  '.reply-input-section',
  '.notification-actions',
];

describe('消息中心液态玻璃：页头', () => {
  it('旧 .x-header 规则已随孤儿 CSS 删除（现役只有 .x-header-minimal）', () => {
    expect(css).not.toMatch(/\.x-header\s*\{/);
  });

  it('minimal 页头 .x-header-minimal 同口径玻璃化（旧的显式 none 已废除）', () => {
    const rule = ruleOf(css, '.x-header-minimal');
    expect(rule).toContain('backdrop-filter: var(--liquid-filter-sm)');
    expect(rule).not.toMatch(/backdrop-filter:\s*none/);
    expect(rule).toContain('background: var(--liquid-bg)');
    // 几何零变化承诺：页头高度被 metrics 实测在案，不许加 border/padding
    expect(rule).toContain('border: 0');
  });

  it('⭐ 页头子树零 backdrop-filter（§21.11：sticky 堆叠上下文裁空子代采样）', () => {
    for (const sel of HEADER_CHILDREN) {
      const rule = ruleOf(css, sel);
      expect(rule, `${sel} 规则存在`).not.toBe('');
      expect(rule, `${sel} 子代玻璃必死，不许声明`).not.toMatch(/backdrop-filter\s*:/);
    }
  });

  it('页头子树实底收敛到 --liquid-bg-* token（暗色自动翻转，不再白块）', () => {
    expect(ruleOf(css, '.x-filter-chip')).toContain('background: var(--liquid-bg-strong)');
    expect(ruleOf(css, '.x-mark-all-btn-minimal')).toContain('background: var(--liquid-bg-strong)');
  });

  it('⭐ 页头按钮已换官方玻璃钮（GlassButton：clear + swell + pull，WebGL 不受采样死区影响）', () => {
    /* 2026-12-12 用户口径：页头只留 [筛选] + [选择]（含选择模式的取消/全选）——
       中间让位给迷你导航岛；「只看未读」「全部标为已读」收进筛选下拉。
       一律官方玻璃按钮 —— §21.11 只封 backdrop-filter，WebGL 画布照常可用。
       上面的实底断言保留：它们是玻璃未接管时的兜底（?glass=0 / 无 WebGL2）。 */
    const vue = read('src/views/user-center/Messages/index.vue');
    for (const cls of [
      'x-select-cancel',
      'x-filter-chip select-all',
      'x-filter-chip filter-trigger',
    ]) {
      expect(vue, `${cls} 必须挂 GlassButton`).toMatch(
        new RegExp(`<GlassButton[^>]*class="${cls}"`),
      );
      expect(vue, `${cls} 不许退回原生实底按钮`).not.toMatch(
        new RegExp(`<button[^>]*class="${cls}"`),
      );
    }
    /* 页头右席只剩「选择」一颗；未读 chip / 常驻「全部已读」已撤（减按钮） */
    expect((vue.match(/<GlassButton[^>]*class="x-mark-all-btn-minimal"/g) || []).length).toBe(1);
    expect(vue).not.toContain('x-unread-chip');
    expect(vue).toContain('x-filter-unread-toggle');
    expect(vue).toContain('x-filter-markall');
    expect(vue).toMatch(/role="menuitemcheckbox"[^>]*/);
    /* 悬停位移是兜底档专属：玻璃接管后 engine 自己写 scale，CSS 再叠一次会双倍放大 */
    expect(css).toContain('.x-filter-chip:hover:not([data-glass-ready])');
    expect(css).toContain('.x-mark-all-btn-minimal:hover:not(:disabled):not([data-glass-ready])');
  });

  it('筛选下拉已迁出页头（不再是页头子元素，故不再受 §21.11 约束）', () => {
    /* 反向守卫：如果有人把下拉改回页头里的 absolute 子元素，这里会红 ——
       那种形态下 backdrop-filter 必被 sticky 上下文裁空，§21.11 记录过。
       现在它由 BohDropdown 以 fixed 形态挂在 body 下。
       ⚠️ css 只覆盖 style.scoped.css；「组件已接入」必须去读 .vue 源码。 */
    const vue = read('src/views/user-center/Messages/index.vue');
    expect(css).not.toMatch(/\.x-filter-dropdown\s*\{/);
    expect(vue).toContain('BohDropdown');
    expect(vue).not.toContain('x-filter-dropdown-wrap');
  });

  it('页头内控件暗色可读性：messages-dark.css 只补文字 token，不再覆盖面板底色', () => {
    expect(dark).toContain('color: var(--liquid-text-secondary)');
    expect(dark).not.toMatch(/\.x-header\s*\{[^}]*background/);
    expect(dark).not.toMatch(/\.x-header-minimal\s*\{[^}]*background/);
  });
});

describe('消息中心液态玻璃：列表面板', () => {
  it('.x-inbox-list 是纸面（2026-12-12 分层材质：大滚动面不叠 blur，只留实底 token）', () => {
    const rule = ruleOf(css, '.x-inbox-list');
    expect(rule).toContain('backdrop-filter: none');
    expect(rule).not.toMatch(/backdrop-filter:\s*var\(--liquid-filter/);
    expect(rule).toContain('background: var(--liquid-bg-strong)');
    expect(rule).toContain('border: 1px solid var(--liquid-border)');
  });

  it('列表内嵌件 .x-quick-btn 实底（嵌套在玻璃列表里，blur 只会采到列表自身）', () => {
    const rule = ruleOf(css, '.x-quick-btn');
    expect(rule).not.toMatch(/backdrop-filter\s*:/);
    expect(rule).toContain('background: var(--liquid-bg-strong)');
  });

  it('悬浮胶囊 .x-select-action-bar 保留 token 玻璃（fixed 自身，祖先链干净）', () => {
    const rule = ruleOf(css, '.x-select-action-bar');
    expect(rule).toContain('backdrop-filter: var(--liquid-filter-sm)');
    expect(rule).toContain('background: var(--liquid-bg-strong');
  });
});

describe('消息中心液态玻璃：详情抽屉链修活', () => {
  it('⭐ .x-detail-panel 不再建常驻合成层（will-change / translateZ 全撤）', () => {
    const rule = ruleOf(css, '.x-detail-panel');
    expect(rule).not.toContain('will-change');
    expect(rule).not.toContain('translateZ');
    /* 2026-12-12 用户口径：详情内部纯白（读内容的面），玻璃只做浮层材质 */
    expect(rule).toContain('background: #fff');
    expect(rule).toContain('backdrop-filter: none');
  });

  it('离场态 .is-closing 存在且玻璃画布活到动画结束（防闪回兜底底）', () => {
    expect(css).toMatch(/\.x-detail-panel\.is-closing\s*\{[^}]*animation:\s*message-drawer-out/);
    expect(css).toMatch(
      /\.x-detail-container\.is-closing\s*\{[^}]*animation:\s*message-overlay-out/,
    );
    const js = read('src/views/user-center/Messages/composables/useMessagesCenter.js');
    expect(js).toContain('isDetailClosing');
    expect(js).toContain('setTimeout(finalizeDetailClose');
  });

  it('入场 keyframes 收尾 transform: none（fill-mode: both 会把残留 transform 永久留下）', () => {
    const i = css.indexOf('@keyframes message-drawer-in');
    expect(i).toBeGreaterThanOrEqual(0);
    const block = css.slice(i, i + 300);
    expect(block).toContain('transform: none');
    expect(block).not.toContain('translateX(0)');
  });

  it('⭐ 详情子面保持玻璃（面板链修活后它们才真的糊得动）', () => {
    for (const sel of DETAIL_GLASS_FACES) {
      const rule = ruleOf(css, sel);
      expect(rule, `${sel} 规则存在`).not.toBe('');
      expect(rule, `${sel} 应有玻璃`).toMatch(/backdrop-filter:\s*var\(--liquid-filter/);
      expect(rule, `${sel} 底色应走 token`).toMatch(/background:\s*var\(--liquid-bg/);
    }
  });
});

describe('消息中心液态玻璃：材质单源与暗色清障', () => {
  it('全文件 blur 材质零字面量（只能引 --liquid-filter*；check:liquid-glass 的本仓加严版）', () => {
    expect(css).not.toMatch(/backdrop-filter:\s*blur\(/);
  });

  it('messages-dark.css 不再覆盖玻璃面板底色（token 自动翻转；旧 #1e1e2a 实底已删）', () => {
    expect(dark).not.toMatch(/\.x-inbox-list[^{]*\{[^}]*background/);
    expect(dark).not.toMatch(/\.x-item\s*\{[^}]*background/);
    expect(dark).not.toMatch(/\.x-item:hover\s*\{[^}]*background/);
    expect(dark).not.toMatch(/\.x-inbox-list[^{]*\{[^}]*border-color/);
    for (const sel of DETAIL_GLASS_FACES) {
      expect(dark, `${sel} 暗色实底应已让位`).not.toMatch(
        new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{[^}]*background`),
      );
    }
  });

  it('暗色语义色保留（未读/类型徽章/骨架屏不被误伤）', () => {
    expect(dark).toMatch(/\.x-unread-dot\s*\{[^}]*background/);
    expect(dark).toMatch(/\.x-skeleton-item[^{]*\{[^}]*background/);
    expect(dark).toMatch(/\.x-sender-name/);
  });
});

describe('消息详情：操作分级与无障碍接线', () => {
  /* 2026-12-12 壳拆分后：模板断言看 index.vue，脚本断言（keydown 接线 / 草稿保护）
     已搬进 useMessagesCenter.js —— 两者拼起来才是「组件全源」。 */
  const vue =
    prep('src/views/user-center/Messages/index.vue') +
    '\n' +
    prep('src/views/user-center/Messages/composables/useMessagesCenter.js');

  it('主操作只剩回复/查看原文，其余动作收进 BohDropdown', () => {
    expect(vue).toContain('notif-action-btn reply is-primary');
    expect(vue).toContain('notif-action-btn view-post is-primary');
    expect(vue).toContain('<BohDropdown v-model="detailMoreOpen"');
    const detailDropdownStart = vue.indexOf('<BohDropdown v-model="detailMoreOpen"');
    const detailDropdownEnd = vue.indexOf('</BohDropdown>', detailDropdownStart);
    const detailDropdown = vue.slice(detailDropdownStart, detailDropdownEnd);
    expect(detailDropdown).toMatch(/#default="\{[^}]*close[^}]*\}"/);
    expect(vue).toContain('data-detail-action="retry"');
    expect(vue).toContain('data-detail-action="mark-read"');
    expect(vue).toContain('data-detail-action="archive"');
    expect(vue).toContain('data-detail-action="unarchive"');
    expect(vue).not.toContain('notif-action-btn archive');
  });

  it('上一条/下一条移到详情头部，保留 J/K 与禁用态接线', () => {
    expect(vue).toContain('detail-header-nav');
    expect(vue).toContain('detail-nav-prev');
    expect(vue).toContain('detail-nav-next');
    expect(vue).toContain(':disabled="!hasPrevMessage"');
    expect(vue).toContain(':disabled="!hasNextMessage"');
    expect(vue).toContain("navigateDetail(key === 'j' ? 1 : -1)");
  });

  it('原帖摘要卡是真实按钮，标题与查看原文入口同卡提供', () => {
    expect(vue).toContain('source-content is-clickable');
    expect(vue).toContain('selectedSourceTitle');
    expect(vue).toContain('source-link');
    expect(vue).toContain('@click="viewOriginalPost"');
  });

  it('竖屏身份头部紧凑化，时间进入身份行且触控按钮不低于 44px', () => {
    expect(vue).toContain('class="detail-time"');
    expect(css).toMatch(/\.large-avatar-wrapper,[^{]+\{[^}]*width:\s*44px/);
    expect(ruleOf(css, '.user-info')).toContain('grid-template-columns: minmax(0, 1fr) auto');
    expect(ruleOf(css, '.notif-action-btn')).toContain('min-height: 44px');
    expect(ruleOf(css, '.notification-actions')).toContain('flex-wrap: wrap');
  });

  it('详情切换聚焦标题，Esc 与返回走草稿保护，Tab 圈在抽屉内', () => {
    expect(vue).toContain('ref="detailTitleRef"');
    expect(vue).toContain('focusDetailTitle()');
    expect(vue).toContain('closeDetailWithDraftGuard');
    expect(vue).toContain('confirmDiscardReply');
    expect(vue).toContain('isDialogBusy(error)');
    expect(vue).toContain('@keydown.tab="trapDetailFocus"');
    expect(vue).toContain('event.shiftKey && document.activeElement === first');
  });
});
