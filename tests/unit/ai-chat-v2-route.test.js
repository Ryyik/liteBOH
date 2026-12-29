// tests/unit/ai-chat-v2-route.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// 源码守卫断言的格式宽容归一 + 剥注释（见 helpers/source.js 文件头）
import { extractArrowFn, scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (relativePath) => readFileSync(resolve(root, relativePath), 'utf8');

const routes = read('src/router/routes/public.ts');
const view = read('src/views/AiChatV2/index.vue');
const viewScript = stripComments(scriptSection(view));
const viewCode = squeezeSource(viewScript);
const islandEntry = stripComments(read('src/islands/ai-chat/index.tsx'));
const islandCode = squeezeSource(islandEntry);
const appCode = squeezeSource(stripComments(read('src/islands/ai-chat/app/app/App.tsx')));

describe('/ai-chat 原地换 V2', () => {
  it('V2 路由用 immersiveNav + keepAlive + BolekChatPage', () => {
    const block = routes.slice(
      routes.indexOf("path: '/ai-chat'"),
      routes.indexOf("path: '/boh-8-years-journey'"),
    );
    // 路由 name 保持 'AiChat'：App.vue 快捷键、useBohIsland、BohPetBlock、useBohShell
    // 与 body.page-aichat（导航球样式）都按该名判断；KeepAlive 白名单看的是 keepAliveName。
    expect(block).toContain("name: 'AiChat'");
    expect(block).toContain('AiChatV2/index.vue');
    expect(block).toMatch(/immersiveNav:\s*true/);
    expect(block).toMatch(/keepAlive:\s*true/);
    expect(block).toMatch(/keepAliveName:\s*'BolekChatPage'/);
    // 路由仍须在 /boh-8-years-journey 之前（block 非空即证）
    expect(block.length).toBeGreaterThan(0);
  });

  it('/ai-chat-v2 只做 redirect 到 /ai-chat', () => {
    const i = routes.indexOf("path: '/ai-chat-v2'");
    expect(i).toBeGreaterThan(-1);
    expect(routes.slice(i, i + 200)).toMatch(/redirect/);
    expect(routes.slice(i, i + 200)).toContain('/ai-chat');
  });

  it('页面组件名对齐 KeepAlive include 白名单', () => {
    expect(view).toMatch(/defineOptions\(\{\s*name:\s*'BolekChatPage'\s*\}\)/);
    expect(view).toContain('boh-ai-error');
  });

  it('宿主把 surface / session query 与 pending 交接转发给岛（显式参数，非 window 事件）', () => {
    // plans/054 · Lane B：宿主不再派发 boh-ai:set-surface CustomEvent，surface 走 mount 参数 + setSurface 入口
    expect(view).not.toContain('boh-ai:set-surface');
    expect(view).not.toContain('dispatchEvent(new CustomEvent(SURFACE_EVENT');
    expect(view).toMatch(/route\.query\.surface/);
    expect(view).toMatch(/route\.query\.session/);
    expect(view).toMatch(/location\.hash/);
    expect(viewCode).toContain('consumeHandoff');
    expect(viewCode).toContain('openSession');
    // mount 传 surface + sessionId 参数；query 变化走岛导出的 setSurface
    expect(viewCode).toMatch(/mod\.mount\(host\.value,\s*\{\s*surface:/);
    expect(viewCode).toContain('setSurface');
  });

  it('resolveSurface 只在显式 query/hash 时给值，无 query 返回 undefined（不覆盖持久化 work）', () => {
    // 真跑宿主里的解析函数：无 query 的普通入口（BohIslandAnswer / 底栏 / 导航球等）不能把
    // 用户上次选的 Work 打回 chat —— settings.surface 是持久化真源，猜 'chat' 会改写它并删掉 hash。
    const code = [
      extractArrowFn(viewScript, 'hashSurfaceIsWork'),
      extractArrowFn(viewScript, 'isChatRoute'),
      extractArrowFn(viewScript, 'resolveSurface'),
      'return resolveSurface;',
    ].join('\n');
    const resolveFor = (routeQuery, hash, name = 'AiChat') => {
      const route = { name, query: routeQuery };
      return new Function('route', 'window', code)(route, { location: { hash } })();
    };
    expect(resolveFor({}, '#/ai-chat')).toBeUndefined();
    expect(resolveFor({}, '#/ai-chat?foo=1')).toBeUndefined();
    expect(resolveFor({ surface: 'work' }, '#/ai-chat')).toBe('work');
    expect(resolveFor({}, '#/ai-chat?surface=work')).toBe('work');
    expect(resolveFor({ surface: 'chat' }, '#/ai-chat?surface=work')).toBe('chat');
    expect(resolveFor({ surface: 'chat' }, '#/ai-chat')).toBe('chat');
    expect(resolveFor({ surface: 'chat' }, '#/ai-chat', 'Home')).toBeUndefined();
  });

  it('KeepAlive 失活撤全站副作用、复活重放 surface 并消费交接', () => {
    // 注释里写「onActivated」不算数：只看剥注释后的脚本
    expect(viewCode).toContain('onActivated(');
    expect(viewCode).toContain('onDeactivated(');
    expect(viewCode).toMatch(/onActivated\(\s*\(\)\s*=>\s*\{[^}]*activate\(\)/);
    expect(viewCode).toMatch(/onDeactivated\(\s*\(\)\s*=>\s*\{[^}]*setActive\?\.\(false\)/);
    // 交接读后即清：必须在激活路径里消费（KeepAlive 复活不会再走 mount）
    const wireFn = squeezeSource(extractArrowFn(viewScript, 'wireActivation'));
    expect(wireFn).toContain('setActive?.(true)');
    // plans/054 · Lane B：surface 不再靠 window 事件，复活时直接调岛导出的 setSurface
    expect(wireFn).toContain('setSurface');
    expect(wireFn).toContain('consumeHandoff');
    expect(wireFn).toContain('openSession');
    // 重复挂载/重试共享同一个 mounting promise，且先拆旧 root 再 mount
    expect(viewCode).toContain('mounting');
    expect(viewCode).toMatch(/dispose\(\)[\s\S]*mod\.mount\(/);
  });

  it('岛入口导出 setActive：幂等开关 boh-ai-active / 主题监听 / 激活态', () => {
    expect(islandCode).toMatch(
      /export const setActive\s*=\s*\(active(?::\s*boolean)?\)\s*(?::\s*void\s*)?=>/,
    );
    expect(islandCode).toContain('applyGlobals');
    expect(islandCode).toContain('removeGlobals');
    expect(islandCode).toContain('boh-ai-active');
    expect(islandCode).toContain('teardownTheme');
    // plans/054 · Lane A：暗色标记改由 setupTheme 写入（读主站主题），index.tsx 不再直接写
    // data-ds-dark-theme / body.dark / html.colorScheme。
    expect(islandCode).not.toContain('data-ds-dark-theme');
    expect(islandCode).not.toContain("classList.remove('boh-ai-active', 'dark'");
    expect(islandCode).not.toContain('documentElement.style.colorScheme');
    expect(islandCode).toContain('setIslandActive(true)');
    expect(islandCode).toContain('setIslandActive(false)');
    // 挂载与卸载走同一对 helper（dispose 仍做最终拆除）
    expect(islandCode).toContain('applyGlobals()');
    expect(islandCode).toContain('removeGlobals()');
  });

  it('App 的移动端滚锁随岛失活关闭', () => {
    expect(appCode).toContain('useIslandActive');
    expect(appCode).toMatch(/usePreventPageScroll\(\s*isMobile\s*&&\s*islandActive\s*\)/);
    // 生命周期 store：默认激活，提供幂等 setIslandActive
    const lifecycle = squeezeSource(
      stripComments(read('src/islands/ai-chat/app/services/island-lifecycle.ts')),
    );
    expect(lifecycle).toContain('export const useIslandActive');
    expect(lifecycle).toContain('export const setIslandActive');
    expect(lifecycle).toMatch(/active:\s*true/);
  });

  it('store 导出 openSessionFromHandoff：先 initChat 再 selectSession', () => {
    const store = read('src/islands/ai-chat/app/services/chat/store.ts');
    const start = store.indexOf('export const openSessionFromHandoff');
    expect(start).toBeGreaterThan(-1);
    const body = store.slice(start, store.indexOf('export const renameSession', start));
    expect(body).toMatch(/await initChat\(\)/);
    expect(body).toContain('selectSession(id)');
  });
});
