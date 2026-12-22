import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

/**
 * 竖屏切 tab「原生手感」守则（2026-12-22 实测修复后固化）：
 * 1. 离场旧页必须是 fixed 满视口盒子（fixed+100dvh+overflow hidden），不能退回 absolute 脱流；
 * 2. 滚动记忆必须覆盖 window 宿主（竖屏），否则 tabEl.scrollTop 恒 0；
 * 3. 同页切 tab 时 router 不得再参与滚动（它读到的是被 DOM 钳过 / 旧 fullPath 的值）；
 * 4. 触屏的 pointerdown 要立即触发面板 chunk 预取，不能只靠 hover + idle。
 */
describe('UserSpace 切 tab 手感守卫（scroll + preload）', () => {
  const css = read('src/views/user-center/UserSpace/styles/shell-community.css');
  const transition = read(
    'src/views/user-center/UserSpace/composables/useUserSpaceTabTransition.js',
  );
  const router = read('src/router/index.ts');
  const main = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
  const bottomNav = read('src/views/user-center/UserSpace/components/UserSpaceBottomNav.vue');

  it('竖屏离场页是 fixed 满视口滚动盒，动画期间不再弹回文档顶部', () => {
    const mobileBlock = css.slice(css.indexOf('@media (max-width: 768px)'));
    expect(mobileBlock).toMatch(
      /\.tab-page\.is-leaving\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?height:\s*100dvh;[\s\S]*?overflow:\s*hidden;/,
    );
    // 离场页改为 fixed 后 reduced-motion 必须直接隐藏，否则会盖住新页到 340ms 清理
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.user-space-page \.tab-page\.is-leaving\s*\{\s*display:\s*none;/,
    );
  });

  it('滚动引擎同时支持 window（竖屏）与元素（桌面）两种宿主', () => {
    expect(transition).toContain("kind: 'window'");
    expect(transition).toContain('win.scrollTo(0, top)');
    expect(transition).toContain('resolveTabScrollTarget');
    // 离场 fixed 层要把自身 scrollTop 对齐离开时位置
    expect(transition).toContain("computed.position !== 'fixed'");
    expect(transition).toContain('el.scrollTop = Math.max(0, Number(tabScrollPositions');
  });

  it('router 跳过 UserSpace 同页切 tab 的滚动记忆与 scrollBehavior', () => {
    expect(router).toContain('isUserSpaceTabSwitch');
    expect(router).toContain('rememberRouteScroll(from, window.scrollY)');
    expect(router).toMatch(/to\.name === 'UserSpace'[\s\S]*?return false;/);
  });

  it('面板 chunk 在 pointerdown 立即预取，且空闲预热涵盖四个懒挂载面板', () => {
    expect(bottomNav).toMatch(
      /const prefetchNavTarget = \(item\) => \{[\s\S]*?emit\('preload-tab', item\.id\)/,
    );
    expect(main).toContain("import('./components/ProfileHomePanel.vue')");
    expect(main).toContain("import('./components/AssetsPanel.vue')");
    expect(main).toContain("import('./SettingsPanel.vue')");
    expect(main).toContain('schedulePanelChunkWarmup()');
    // 再点当前 tab 回顶
    expect(main).toContain('scrollTabToTop(tabId)');
  });
});
