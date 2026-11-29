import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

/* 横屏详情弹窗「关闭缩回列表」的源码守卫（2026-10-31，用户报障两次）。
 *
 * 现象：横屏点开帖子后关闭，面板原地微缩一下就淡出，没有「缩回卡片」的感觉。
 *
 * 真因（浏览器实测，1280×800）：
 *   ① **`panelRef.value` 在退场时已经是 null**。v-if 翻假的瞬间 Vue 就解绑模板 ref，
 *      哪怕节点还被 <Transition> 的 leave 留着继续淡出 ⇒ playPanelMorph 拿到 null
 *      直接 return false，WAAPI 形变根本没跑（实测关闭全程面板宽 1024 → 1032，
 *      getAnimations() 只有 CSS 的两条 transition）。
 *   ② 即使拿得到元素，Vue 的 enter/leave 类会给面板挂 `transition: transform …`，
 *      而 CSS Cascade 里 **transitions 高于 animations** ⇒ 起跑后 rAF 一加 leave-to
 *      的 scale(1.008)，transition 就把形变整段压掉。所以形变期间要把
 *      transition-property 收成 width（面板随图变宽那条 520ms 过渡照常）。
 *   ③ 形变只能挂在 isOpen 的 watcher 上：关闭有五条路径（遮罩 / 关闭钮 / 详情内
 *      @close / Esc / 浏览器后退），挂在 handleClose 里会让后两条只剩淡出。
 *
 * 修好后实测（1280×800，卡片 667×644 @232,356）：关闭 340ms 时面板 667×645 @232,355，
 * 入场 20ms 时 677×654 @226,338 —— 两端都咬住卡片矩形。
 *
 * 这是源码级守卫：行为验证在浏览器里做过（见 plans/035 §15），但那需要真实登录态 +
 * 真实帖子数据，不适合放进常驻探针。 */

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const modalVue = read('src/views/PostDetail/PostDetailModal.vue');
const modalScript = squeezeSource(stripComments(scriptSection(modalVue)));
const modalStyle = modalVue.slice(modalVue.indexOf('<style'));

describe('PostDetailModal：关闭必须缩回列表卡片（A5 迁壳后锁新契约）', () => {
  /* 2026-11-28（plans/045 A5）：形变原语收进 useBohMorphSurface 唯一实现，
     五条坑（ref 解绑 / transition 压制 / transform 钉平 / 透明度独立 linear / keepFinal）
     的源码事实随之搬到 composable —— 本守卫改为锁「宿主接线契约 + composable 承载五坑」。
     行为验证在浏览器（plans/035 §15 + probe-boh-morph-surface 15 条）。 */

  const composable = squeezeSource(stripComments(read('src/composables/useBohMorphSurface.js')));

  it('宿主接线：壳 morph 口子 + composable 三要素（surface/origin/降级 DOM 查询）', () => {
    expect(modalVue).toContain(':morph="true"');
    expect(modalScript).toContain('useBohMorphSurface');
    expect(modalScript).toContain("surfaceSelector: '.pd-modal-panel'");
    expect(modalScript).toContain("depthSelector: '.pd-modal-scroll'");
    expect(modalScript).toContain('fallbackRadius: 12');
  });

  it('两个方向都走 isOpen watcher（Esc / 后退也能缩回，不再只有进场）', () => {
    expect(modalScript).toContain("playPanelMorph(open ? 'in' : 'out')");
    expect(modalScript).not.toContain("if (open) void playPanelMorph('in')");
  });

  it('坑① 退场取元素回落 DOM 查询（v-if 翻假时模板 ref 已解绑）——真源在 composable', () => {
    expect(composable).toContain('document.querySelector(surfaceSelector)');
  });

  it('坑② 形变期间把 transition-property 收成 width（transitions 压过 animations）', () => {
    expect(composable).toContain("el.style.transitionProperty = 'width'");
    expect(composable).toContain("el.style.transitionProperty = ''");
  });

  it('退场时长取自 --motion-morph-out（与详情整页返程同一个 token），兜底 360', () => {
    const outMs = Number(
      /--motion-morph-out:\s*(\d+)ms/.exec(read('src/styles/common/tokens.css'))?.[1] || 0,
    );
    expect(outMs).toBeGreaterThan(0);
    expect(composable).toContain("'--motion-morph-out'");
  });

  it('坑④ 退场透明度是独立的 linear 动画（末帧显式 offset 1，否则反弹回不透明）', () => {
    expect(composable).toContain("easing: 'linear'");
    expect(composable).toContain('offset: 0.25');
    expect(composable).toContain('offset: 0.65');
    expect(composable).toContain('offset: 1');
  });

  it('坑③ 形变期间把面板 transform 钉成 none（leave-to 的 scale(1.008) 会瞬间生效）', () => {
    expect(composable).toContain("el.style.transform = 'none'");
  });

  it('走窗口 clip-path，不再用 FLIP 矩形变形（2026-10-31 三改）', () => {
    expect(composable).toContain('clipPath');
    expect(composable).toContain('insetFromRect');
    expect(composable).not.toMatch(/scale\(.*sx/);
  });

  it('纵深挂在面板内容层上，原点取卡片中心（默认 50% 会从面板中心发散）', () => {
    expect(composable).toContain('depthSelector');
    expect(composable).toContain('transformOrigin');
  });

  it('坑⑤ 退场形变必须 keepFinal：cancel 的瞬间面板会弹回全屏', () => {
    expect(composable).toContain('keepFinal: true');
  });

  it('壳的 morph 口子：离场等满形变时长（motion.css 的 boh-morph-leave-active）', () => {
    const motion = read('src/components/ui/motion.css');
    expect(motion).toContain('.boh-morph-leave-active');
    expect(motion).toContain('--motion-morph-out');
  });
});

describe('PostDetailMain：灯箱翻页同步宿主索引', () => {
  const src = () => squeezeSource(stripComments(read('src/views/PostDetail/PostDetailMain.vue')));

  it('initial-index 与 update:current-index 成对接线，关闭重开不跳回旧图', () => {
    const code = src();
    const lightbox = code.match(/<BohImageLightbox\b[^>]*>/)?.[0] || '';
    expect(lightbox).toContain(':initial-index="detailImageIndex"');
    expect(lightbox).toContain('@update:current-index="detailImageIndex = $event"');
  });
});

describe('ForumMain：横屏不挂发帖 FAB', () => {
  const forumScript = squeezeSource(
    stripComments(scriptSection(read('src/views/Forum/ForumMain.vue'))),
  );

  it('横屏判据命中时 FAB 直接不挂载（左栏「发布」才是该档位的入口）', () => {
    expect(forumScript).toContain('if (isLandscapeViewport.value) return false');
  });

  it('判据是响应式的：旋屏 / 拖窗后要重算，不能只在 setup 求值一次', () => {
    expect(forumScript).toContain('isLandscapeViewport.value = isForumLandscape()');
  });
});
