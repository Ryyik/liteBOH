import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const mainSource = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
const panelSource = read('src/views/user-center/UserSpace/components/MessagesPanel.vue');

describe('MessagesPanel 接线（2026-12-10 S4）', () => {
  it('宿主只渲染面板；滚动容器与离场语义留宿主', () => {
    expect(mainSource).toMatch(/<MessagesPanel\b/);
    expect(mainSource).toMatch(/class="tab-page messages-tab"/);
    expect(mainSource).toContain("setTabPageRef('messages', el)");
    expect(mainSource).not.toMatch(/<AsyncMessages\b/);
    expect(mainSource).not.toContain('AsyncMessages,');
  });

  it('KeepAlive 与 active v-if 跟着面板走（离场不渲染第二份）', () => {
    expect(panelSource).toMatch(/<KeepAlive>/);
    expect(panelSource).toMatch(/v-if="props\.active"/);
    expect(mainSource).toMatch(/:active="isTabVisible\('messages'\)"/);
  });

  it('建议岛 ref 绑面板，markAllAsRead 经 defineExpose 转发到消息中心实例', () => {
    expect(mainSource).toMatch(/<MessagesPanel[\s\S]*?ref="messagesHostRef"/);
    expect(panelSource).toContain('defineExpose({ markAllAsRead })');
    expect(panelSource).toContain('innerRef.value?.markAllAsRead?.(opts)');
  });

  it('KeepAlive 失活摘 Realtime、复活再挂（不留后台通道/重连定时器）', () => {
    const logic = read('src/views/user-center/Messages/composables/useMessagesCenter.js');
    expect(logic).toMatch(
      /onDeactivated\(\s*\(\)\s*=>\s*\{[\s\S]*?messagesPageActive = false;[\s\S]*?removeRealtimeChannels\(\)/,
    );
    expect(logic).toMatch(
      /onActivated\(\s*\(\)\s*=>\s*\{[\s\S]*?messagesPageActive = true;[\s\S]*?startRealtimeChannels\(userId\)/,
    );
    expect(logic).toContain('realtimeReconnectTimer');
    // 空转的取消通路已删（不再靠一个永远为空的 Map 假装取消）
    expect(logic).not.toContain('abortAllRequests');
  });

  it('取用户 id 优先用 authStore 单源，不再先打一次 auth getUser', () => {
    const logic = read('src/views/user-center/Messages/composables/useMessagesCenter.js');
    const list = read('src/views/user-center/Messages/composables/useMessageList.js');
    expect(logic).toMatch(/getUserId:\s*\(\)\s*=>/);
    expect(list).toContain('getUserId');
    expect(list).toMatch(/resolveUserId\(/);
  });
});

describe('消息中心首屏骨架（2026-12-22，防桌面跨页切「消息」白屏）', () => {
  const loaders = read('src/views/user-center/UserSpace/async-loaders.js');

  it('AsyncMessages 的 loadingComponent 是同构骨架且 delay 归零', () => {
    expect(loaders).toContain('loadingComponent: MessagesSkeleton,');
    expect(loaders).toMatch(
      /export const AsyncMessages = createPanelAsync\([\s\S]{0,200}delay:\s*0/,
    );
    expect(loaders).toContain("import MessagesSkeleton from './components/MessagesSkeleton.vue';");
  });

  it('骨架显式引入全局 skeleton.css（否则占位块透明，兜底仍是纯白）', () => {
    const skeleton = read('src/views/user-center/UserSpace/components/MessagesSkeleton.vue');
    expect(skeleton).toContain("import '@/components/ui/skeleton.css';");
    expect(skeleton).toContain('boh-skeleton');
  });
});
