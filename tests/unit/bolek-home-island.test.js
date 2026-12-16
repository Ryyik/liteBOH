/**
 * bolek-home-island.test.js — 空态 React 岛的接线守卫（2026-12-13）
 *
 * 为什么需要它：岛**默认开**（`?bohHome=0` 才回退原 Vue 空态），CI 里没有任何东西会跑到
 * 这条新分支。按本仓纪律「探针不进 CI，接线必须由单测锁」，这里锁住：
 *   ① 壳里仍有锚点与「空态时藏起 Vue 输入框」的绑定（少了它＝两个输入框同时在场）；
 *   ② 岛的闸门（WebGL2 / ?bohHome=0 / 默认开）没被顺手删掉；
 *   ③ 岛复用了既有单一真源（头像引擎 + 自动增高口径），没有另起一套；
 *   ④ 回车语义与壳 handleEnter 同源（enterToSend / 触屏粗指针），⌘K 聚焦可见岛输入框；
 *   ⑤ 新 CSS 零裸色值、零 !important、淡出从基态 opacity:0 过渡。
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

  it('回车语义与壳同源：enterToSend + 触屏（粗指针）固定换行', () => {
    const shell = stripJs(read(SHELL));
    expect(shell).toContain('enterToSend: computed(');
    expect(shell).toContain('coarsePointer: computed(');
    const mount = stripJs(read(MOUNT));
    expect(mount).toContain('enterToSend:');
    expect(mount).toContain('coarsePointer:');
    const island = stripJs(read(ISLAND));
    // 与壳 handleEnter 同一套策略：粗指针不拦 Enter；enterToSend 决定 Enter / Cmd·Ctrl+Enter
    expect(island).toContain('if (coarsePointer) return;');
    expect(island).toContain('enterToSend ? event.shiftKey : !(event.metaKey || event.ctrlKey)');
    expect(island).toContain('event.keyCode === 229');
  });

  it('⌘K / focusComposer：空态由岛接管时聚焦可见的 .bohx-input', () => {
    const mount = stripJs(read(MOUNT));
    expect(mount).toContain("querySelector?.('.bohx-input')");
    expect(mount).toContain('focusInput');
    expect(mount).toContain('return { isHomeIslandActive, focusInput }');
    const shell = stripJs(read(SHELL));
    expect(shell).toContain('focusHomeIslandInput');
    expect(shell).toContain('focusHomeIslandInput = focusInput');
    expect(shell).toContain('if (focusHomeIslandInput()) return;');
    // Vue 输入框兜底仍在（消息态 / 岛未接管时）
    expect(shell).toContain('nextTick(() => composerRef.value?.focus())');
  });

  it('淡出：底色与 opacity:0 在基态（摘掉 is-on 才能淡出、不露重影）', () => {
    const css = stripCss(read(CSS));
    const base = (css.match(/\.boh-home\s*\{[^}]*\}/) || [''])[0];
    expect(base).toContain('background: var(--boh-bg-page)');
    expect(base).toContain('opacity: 0');
    const on = (css.match(/\.boh-home\.is-on\s*\{[^}]*\}/) || [''])[0];
    expect(on).toContain('opacity: 1');
    expect(on).not.toContain('background');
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
