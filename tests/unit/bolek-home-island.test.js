/**
 * bolek-home-island.test.js — 空态 React 岛的接线守卫（2026-12-13）
 *
 * 为什么需要它：岛默认关（要 `?bohHome=1`），`probe-bolek-shell` 等探针按**原 Vue 空态**
 * 取判据，CI 里没有任何东西会跑到这条新分支。按本仓纪律「探针不进 CI，接线必须由单测锁」，
 * 这里锁住四件一旦被改坏就会静默失效的事：
 *   ① 壳里仍有锚点与「空态时藏起 Vue 输入框」的绑定（少了它＝两个输入框同时在场）；
 *   ② 岛的三道闸门（DEV / ?bohHome=1 / WebGL2）没被顺手删掉（少了它＝探针断言全红）；
 *   ③ 岛复用了既有单一真源（头像引擎 + 自动增高口径），没有另起一套；
 *   ④ 新 CSS 零裸色值、零 !important（与 check:dark-tokens / check:important-budget 同口径）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
/* 注释里会复述规则本身（例如「零 !important」「不碰 supabase」），必须先剥掉再断言 ——
   与四处棘轮门禁同一手法（否则注释满足/违反断言，测的是文案不是代码）。 */
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const MAIN = 'src/views/Bolek/Bolek/BolekMain.vue';
const SHELL = 'src/views/Bolek/composables/useBohShell.js';
const MOUNT = 'src/views/Bolek/composables/useBolekHomeIsland.js';
const ISLAND = 'src/islands/bolek/BolekHomeIsland.tsx';
const CSS = 'src/islands/bolek/bolek-home.css';

describe('博莱克空态 React 岛', () => {
  it('壳：锚点常驻 + 空态时藏起 Vue 输入框', () => {
    const main = read(MAIN);
    expect(main).toContain('data-boh-home-anchor');
    expect(main).toContain('v-show="!isHomeIslandActive"');
  });

  it('闸门：默认开，无 WebGL2 或 ?bohHome=0 才回落原 Vue 空态', () => {
    const mount = read(MOUNT);
    expect(mount).toContain('webgl2');
    expect(mount).toContain("get('bohHome')");
    // 默认开 = 只有显式 0 才退出（别写成 !== '1'，那会把默认关又写回来）
    expect(mount).toContain("flag === '0'");
    expect(mount).not.toContain("flag !== '1'");
  });

  it('发送只走壳的唯一闸门（岛不自己拼消息）', () => {
    const shell = read(SHELL);
    expect(shell).toContain('useBolekHomeIsland({');
    expect(shell).toMatch(/onSend:\s*\(text\)\s*=>/);
    expect(shell).toContain('handleSend();');
    // 岛本体不许出现会话/网络层
    const island = stripJs(read(ISLAND));
    expect(island).not.toContain('supabase');
    expect(island).not.toMatch(/(^|[^.\w])fetch\(/);
  });

  it('复用单一真源：头像引擎 + 自动增高口径 + 竖屏底栏同款玻璃', () => {
    const island = read(ISLAND);
    expect(island).toContain('createAvatarEngine');
    expect(island).toContain('resolveAutoGrowHeight');
    // 材质必须是原版 WebGL2 玻璃（与 UserSpaceBottomNav 同一份），不是自写 CSS 玻璃
    expect(island).toContain('liquid-glass/glass-layer');
    expect(island).toContain('data-glass-host');
  });

  it('样式：零裸色值、零 !important', () => {
    const css = stripCss(read(CSS));
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\s*\(/);
    expect(css).not.toMatch(/\bhsla?\s*\(/);
    expect(css).not.toContain('!important');
  });
});
