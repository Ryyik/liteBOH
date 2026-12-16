/**
 * postdetail-float-chrome.test.js —— 详情页「悬浮 chrome」契约（2026-12-13 用户口径）
 *
 * 1. 底栏两态统一成悬浮玻璃条：表情在胶囊内与文字同一行、发送文字深色可读、
 *    分享从底栏移除并进「⋯」菜单。
 * 2. 顶部胶囊只做竖屏：返回圆钮 + 居中身份胶囊 + 右侧「⋯」，横屏保持作者行。
 *
 * 行为由 probe 系验证（xhs 度量 / portrait-dock 悬浮间隙 / landscape 接管），
 * 这里锁接线，防止以后又把分享塞回底栏或把胶囊改回整条横幅。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const bar = readFileSync(
  resolve(root, 'src/views/PostDetail/components/PostDetailActionBar.vue'),
  'utf8',
);
const main = readFileSync(resolve(root, 'src/views/PostDetail/PostDetailMain.vue'), 'utf8');
const shellCss = readFileSync(resolve(root, 'src/views/PostDetail/style.scoped.css'), 'utf8');

const barTemplate = bar.slice(bar.indexOf('<template>'), bar.lastIndexOf('</template>'));
const barStyle = bar.slice(bar.indexOf('<style'), bar.lastIndexOf('</style>'));

describe('底部浮条：统一形态与可读性', () => {
  it('分享不再出现在动作条（唯一入口是「⋯」菜单）', () => {
    expect(barTemplate).not.toContain('isShareCopied');
    expect(barTemplate).not.toContain('Share2');
    expect(barTemplate).not.toMatch(/emit\('share'\)/);
  });

  it('表情与输入框同一行：表情定位在 .pd-reply-field 内，而不是整条动作栏', () => {
    expect(barTemplate).toContain('class="pd-reply-field"');
    expect(barStyle).toMatch(/\.pd-reply-field\s*\{[^}]*position\s*:\s*relative/);
    expect(barStyle).toMatch(/\.pd-reply-sticker\s*\{[^}]*top\s*:\s*6px/);
  });

  it('发送是深色文字的自绘胶囊（不再用内部浅色字的 GlassButton）', () => {
    expect(barTemplate).toMatch(/<button[\s\S]*class="pd-reply-send"/);
    expect(barTemplate).not.toContain('<GlassButton');
    expect(barStyle).toMatch(/\.pd-reply-send\s*\{[^}]*color\s*:\s*var\(--liquid-text-primary/);
  });

  it('弹窗底栏是悬浮胶囊（absolute），整页底栏是悬浮 fixed（离底 10px 档）', () => {
    expect(barStyle).toMatch(/\.pd-actionbar\.is-modal\s*\{[^}]*position\s*:\s*absolute/);
    expect(barStyle).toMatch(/\.pd-actionbar\.is-page\s*\{[^}]*position\s*:\s*fixed/);
    expect(barStyle).toMatch(/bottom:\s*calc\(var\(--pd-dock-inset,\s*0px\)\s*\+\s*10px/);
  });

  it('官方玻璃接管后让位：scoped 规则特异性压过基础形态的白底/边框/阴影/模糊', () => {
    /* GlassSurface 全局 `html [data-glass-engine='1'][data-glass-ready]` 特异性 (0,2,1)，
       低于 scoped `.pd-actionbar.is-modal/.is-page`（编译后带 [data-v]，(0,3,0)）——
       不显式让位时，兜底白底/模糊/边框/阴影会盖在玻璃画布上（两态都中招）。 */
    const override = barStyle.match(
      /html\s+\[data-glass-engine=['"]1['"]\]\[data-glass-ready\]\.pd-actionbar\.is-modal\s*,\s*html\s+\[data-glass-engine=['"]1['"]\]\[data-glass-ready\]\.pd-actionbar\.is-page\s*\{([^}]*)\}/,
    );
    expect(override).not.toBeNull();
    expect(override[1]).toMatch(/background\s*:\s*transparent/);
    expect(override[1]).toMatch(/border-color\s*:\s*transparent/);
    expect(override[1]).toMatch(/box-shadow\s*:/);
    expect(override[1]).toMatch(/backdrop-filter\s*:\s*none/);
    expect(override[1]).toMatch(/-webkit-backdrop-filter\s*:\s*none/);
    // 兜底（玻璃未就绪）仍保留在原基础形态里
    const modalBase = barStyle.match(/\.pd-actionbar\.is-modal\s*\{([^}]*)\}/);
    expect(modalBase?.[1]).toMatch(/background\s*:\s*var\(--liquid-bg-strong/);
  });
});

describe('分享进菜单', () => {
  it('postMenuItems 首项是分享，选中后走 sharePost', () => {
    expect(main).toMatch(
      /key:\s*'share',\s*label:\s*isShareCopied\.value\s*\?\s*'已复制'\s*:\s*'分享'/,
    );
    expect(main).toMatch(/if \(key === 'share'\) void sharePost\(\)/);
  });
});

describe('竖屏顶部胶囊（横屏不适用）', () => {
  it('整条作者栏是透明浮层，不吸事件；三个子件各自浮起', () => {
    const head = shellCss.slice(shellCss.indexOf('.pd-author-bar {'));
    const block = head.slice(0, head.indexOf('}'));
    expect(block).toMatch(/position\s*:\s*fixed/);
    expect(block).toMatch(/pointer-events\s*:\s*none/);
    expect(block).not.toMatch(/background\s*:\s*var\(--liquid-bg-strong/);
  });

  it('胶囊与底栏都挂官方 React 玻璃（GlassSurface），返回钮复用全站唯一实现', () => {
    const mainTemplate = main.slice(main.indexOf('<template>'), main.lastIndexOf('</template>'));
    expect(mainTemplate).toContain('<UserCenterBackButton class="pd-author-bar-back"');
    expect(mainTemplate).toContain('<GlassSurface material="clear" />');
    expect(barTemplate).toContain('<GlassSurface material="clear" />');
    // 返回钮不再自绘 svg（统一 React 件）
    expect(mainTemplate).not.toContain('class="pd-author-bar-back" aria-label="返回"');
  });

  it('身份胶囊居中（left:50% + translateX），右侧「⋯」独立圆钮', () => {
    const identity = shellCss.slice(shellCss.indexOf('.pd-author-bar-identity {'));
    const idBlock = identity.slice(0, identity.indexOf('}'));
    expect(idBlock).toMatch(/left\s*:\s*50%/);
    expect(idBlock).toMatch(/transform\s*:\s*translateX\(-50%\)/);
    expect(idBlock).toMatch(/border-radius/);

    const menu = shellCss.slice(shellCss.indexOf('.pd-author-bar-menu {'));
    const menuBlock = menu.slice(0, menu.indexOf('}'));
    expect(menuBlock).toMatch(/position\s*:\s*absolute/);
    expect(menuBlock).toMatch(/right\s*:\s*12px/);
  });
});
