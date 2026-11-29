import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * 灵动岛生命周期 —— 真实状态机断言。
 *
 * 为什么测这一层：BohIsland 的可见卡片完全由 `useBohIsland` 的模块级单例
 * （isOpen / face / pendingAsk / canOpen）驱动。这些状态一旦泄漏或复位不干净，
 * 表现就是「岛打不开」「跳页后多出一个空岛」「上次的问题串到这次」——全都无声、
 * 只有用户能看到。node 环境没有组件挂载器（vitest environment:'node'），
 * 所以这里直接对单例状态机做行为断言；「初始 open 时 immediate watcher 挂载即渲染」
 * 那条挂载路径由浏览器脚本 scripts/island-smoke.mjs 的 T9a 覆盖，末尾保留一条源码接线守卫。
 */

const state = vi.hoisted(() => ({ route: { value: { name: 'Home', meta: {} } } }));
// currentRoute 必须是真 ref（computed 才会随路由重算）：工厂里把占位对象换成 vue ref，
// 并让 state.route 指向同一个 ref，用例继续用 state.route.value 驱动。
vi.mock('@/router', async () => {
  const { ref } = await import('vue');
  const routeRef = ref({ ...state.route.value });
  state.route = routeRef;
  return { default: { currentRoute: routeRef } };
});
import { useBohIsland } from '../../src/composables/useBohIsland.js';

const source = readFileSync(
  resolve(import.meta.dirname, '../../src/components/BohIsland.vue'),
  'utf8',
);

/** 每个用例开始前把单例复位到「首页、关岛、搜索面、无种子」。 */
const resetIsland = () => {
  const island = useBohIsland();
  island.close();
  return island;
};

afterEach(() => {
  useBohIsland().close();
  state.route.value = { name: 'About', meta: {} };
});

describe('BohIsland lifecycle state transitions', () => {
  it('open() 从关岛态进入回答面并返回 true', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    expect(island.isOpen.value).toBe(false);
    expect(island.open()).toBe(true);
    expect(island.isOpen.value).toBe(true);
    // 2026-11-04 口径：这颗岛只有对话面，open 即进回答面。
    expect(island.face.value).toBe('answer');
  });

  it('close() 把 isOpen / face / pendingAsk 三个状态全部复位', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    island.open();
    island.ask('一个种子问题');
    expect(island.pendingAsk.value).toBe('一个种子问题');
    expect(island.face.value).toBe('answer');
    island.close();
    expect(island.isOpen.value).toBe(false);
    expect(island.face.value).toBe('search');
    expect(island.pendingAsk.value).toBe('');
  });

  it('toggle() 在关 ←→ 开之间翻转，且开态进入回答面', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    expect(island.isOpen.value).toBe(false);
    island.toggle();
    expect(island.isOpen.value).toBe(true);
    expect(island.face.value).toBe('answer');
    island.toggle();
    expect(island.isOpen.value).toBe(false);
    expect(island.face.value).toBe('search');
  });

  it('hideAmbient 路由拒绝 open / openChat / askDirect，且不改动已关闭态与种子', () => {
    state.route.value = { name: 'Xmas', meta: { hideAmbient: true } };
    const island = resetIsland();
    expect(island.canOpen.value).toBe(false);
    expect(island.open()).toBe(false);
    expect(island.openChat()).toBe(false);
    expect(island.askDirect({ prompt: '不该受理' })).toBe(false);
    // 拒绝路径不得留下半开状态
    expect(island.isOpen.value).toBe(false);
    expect(island.pendingAsk.value).toBe('');
    expect(island.face.value).toBe('search');
  });

  it('AiChat 路由同样拒绝打开（岛是页内入口，不能盖在自己的整页上）', () => {
    state.route.value = { name: 'AiChat', meta: {} };
    const island = resetIsland();
    expect(island.canOpen.value).toBe(false);
    expect(island.open()).toBe(false);
    expect(island.isOpen.value).toBe(false);
  });

  it('从 hideAmbient 路由切回普通路由后可以重新打开（状态不粘滞）', () => {
    state.route.value = { name: 'Xmas', meta: { hideAmbient: true } };
    const island = resetIsland();
    expect(island.open()).toBe(false);
    // 离开沉浸页
    state.route.value = { name: 'Home', meta: {} };
    expect(island.canOpen.value).toBe(true);
    expect(island.open()).toBe(true);
    expect(island.isOpen.value).toBe(true);
  });

  it('ask() 关岛时不受理、且不写入种子或切面', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    expect(island.ask('q')).toBe(false);
    expect(island.pendingAsk.value).toBe('');
    expect(island.face.value).toBe('search');
  });

  it('ask() 开岛后切回答面并落种子（首尾空白被裁掉）', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    island.open();
    expect(island.ask('  问一句  ')).toBe(true);
    expect(island.pendingAsk.value).toBe('问一句');
    expect(island.face.value).toBe('answer');
  });

  it('ask() 空串 / 纯空白不受理', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    island.open();
    expect(island.ask('   ')).toBe(false);
    expect(island.ask('')).toBe(false);
    expect(island.pendingAsk.value).toBe('');
  });

  it('askDirect() 打开并把 prompt 落进 pendingAsk（trim 后）', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    expect(island.askDirect({ prompt: '  你好  ' })).toBe(true);
    expect(island.isOpen.value).toBe(true);
    expect(island.pendingAsk.value).toBe('你好');
    expect(island.face.value).toBe('answer');
  });

  it('askDirect() 无 prompt 时只开岛，不写种子', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    expect(island.askDirect()).toBe(true);
    expect(island.isOpen.value).toBe(true);
    expect(island.pendingAsk.value).toBe('');
  });

  it('openChat() 走回答面（下拉唤起的语义是「问一句」）', () => {
    state.route.value = { name: 'Home', meta: {} };
    const island = resetIsland();
    expect(island.openChat()).toBe(true);
    expect(island.isOpen.value).toBe(true);
    expect(island.face.value).toBe('answer');
  });

  // 源码接线守卫（node 无组件挂载器，mount 路径实测在 island-smoke T9a）：
  // 单例在「已 open」状态下挂载时，watcher 必须通过 immediate 首轮就把 rendered 置真，
  // 否则初始 open 的岛永远不渲染卡片。这条只锁接线，不锁视觉。
  it('mount watcher 对初始 open 保持 immediate 接线（浏览器路径由 island-smoke 覆盖）', () => {
    expect(source).toMatch(/watch\(\s*isOpen,[\s\S]*?immediate:\s*true/);
    expect(source).toMatch(/if\s*\(val\)\s*\{[\s\S]*?rendered\.value\s*=\s*true/);
  });
});
