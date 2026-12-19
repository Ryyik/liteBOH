// tests/unit/ai-chat-v2-route.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const routes = readFileSync('src/router/routes/public.ts', 'utf8');
const view = readFileSync('src/views/AiChatV2/index.vue', 'utf8');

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

  it('宿主把 surface / session query 与 pending 交接转发给岛', () => {
    expect(view).toContain("'boh-ai:set-surface'");
    expect(view).toMatch(/route\.query\.surface/);
    expect(view).toMatch(/route\.query\.session/);
    expect(view).toMatch(/location\.hash/);
    expect(view).toContain('consumeHandoff');
    expect(view).toContain('openSession');
  });

  it('store 导出 openSessionFromHandoff：先 initChat 再 selectSession', () => {
    const store = readFileSync('src/islands/ai-chat/app/services/chat/store.ts', 'utf8');
    const start = store.indexOf('export const openSessionFromHandoff');
    expect(start).toBeGreaterThan(-1);
    const body = store.slice(start, store.indexOf('export const renameSession', start));
    expect(body).toMatch(/await initChat\(\)/);
    expect(body).toContain('selectSession(id)');
  });
});
