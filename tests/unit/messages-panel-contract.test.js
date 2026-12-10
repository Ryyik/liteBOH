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
    expect(mainSource).toMatch(
      /:active="currentTab === 'messages' \|\| leavingTab === 'messages'"/,
    );
  });

  it('建议岛 ref 绑面板，markAllAsRead 经 defineExpose 转发到消息中心实例', () => {
    expect(mainSource).toMatch(/<MessagesPanel[\s\S]*?ref="messagesHostRef"/);
    expect(panelSource).toContain('defineExpose({ markAllAsRead })');
    expect(panelSource).toContain('innerRef.value?.markAllAsRead?.(opts)');
  });
});
