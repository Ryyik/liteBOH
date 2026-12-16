/**
 * bolek-stream-island.test.js — 消息流 React 岛的接线守卫（2026-12-13）
 *
 * 为什么需要它：探针不进 CI，而这条改动的失效方式全是**静默**的 ——
 *   ① 模板闸门/锚点没了 ⇒ Vue 与 React 两套消息流同时在 DOM 里（探针数消息会翻倍）；
 *   ② 壳的 `streamEl()` 没把滚动容器切到 React 侧 ⇒ 贴底滚动悄悄失效（不报错）；
 *   ③ 样式被写回 `scoped`/`:deep()` ⇒ React 侧节点拿不到任何规则（页面能跑、全裸）；
 *   ④ DOM 契约（类名 / data-message-index）被改 ⇒ 41+33+15+13 条探针假红。
 * 这里按源码形态锁住这四件事。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
/* 注释里会复述规则本身（「不碰 supabase」），先剥掉再断言 —— 与其它源码守卫同手法。 */
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const MAIN = 'src/views/Bolek/Bolek/BolekMain.vue';
const SHELL = 'src/views/Bolek/composables/useBohShell.js';
const MOUNT = 'src/views/Bolek/composables/useBolekStreamIsland.js';
const ISLAND = 'src/islands/bolek/BolekStream.tsx';
const STORE = 'src/islands/bolek/stream-store.ts';
const STREAM_CSS = 'src/views/Bolek/Bolek/components/styles/boh-stream.css';
const STREAM_VUE = 'src/views/Bolek/Bolek/components/BohChatStream.vue';

describe('博莱克消息流 React 岛', () => {
  it('模板：Vue 消息流被闸门摘掉，原位只留锚点（不许两套同时在 DOM）', () => {
    const main = read(MAIN);
    expect(main).toContain('v-if="!streamIslandOn"');
    expect(main).toContain('data-boh-stream-anchor');
    // 闸门必须来自壳的解构（不是模板里另算一份条件）
    expect(main).toMatch(/\n\s*streamIslandOn,/);
  });

  it('壳：滚动容器按宿主切换（岛接管时用 React 渲染出的 .boh-stream）', () => {
    const shell = read(SHELL);
    expect(shell).toContain('useBolekStreamIsland({');
    expect(shell).toMatch(/streamIslandOn\.value\s*\?\s*streamIslandEl\(\)/);
    // 事件必须接到既有处理函数上（岛不自己发消息 / 不发请求）
    for (const needle of [
      'showMore: showMoreMessages',
      'deleteMessage,',
      'copyMessage,',
      'feedback: setMessageFeedback',
      'stopPlan: stopTaskPanel',
    ]) {
      expect(shell, `壳应把 ${needle} 接到岛`).toContain(needle);
    }
    const island = stripJs(read(ISLAND));
    expect(island).not.toContain('supabase');
    expect(island).not.toMatch(/(^|[^.\w])fetch\(/);
  });

  it('挂载器：?boh=vue 回退 + WebGL2 闸门 + KeepAlive 暂停', () => {
    const mount = read(MOUNT);
    expect(mount).toContain('webgl2');
    expect(mount).toContain("get('boh')");
    expect(mount).toContain("flag === 'vue'");
    expect(mount).toContain('publishStreamSnapshot');
    expect(mount).toContain('paused: deactivated.value');
    expect(mount).toContain('resetStreamStore');
  });

  it('快照：rAF 合并通知（一帧最多一次 React 渲染）', () => {
    const store = read(STORE);
    expect(store).toContain('requestAnimationFrame');
    expect(store).toContain('subscribeStream');
    expect(store).toContain('getStreamSnapshot');
  });

  it('DOM 契约：探针选择器依赖的类名与属性都在 React 侧复刻', () => {
    const island = read(ISLAND);
    for (const needle of [
      'className={`boh-stream',
      'boh-stream-pad',
      'boh-msg ',
      'data-message-index={idx}',
      'boh-bubble',
      'boh-search-status',
      'data-activity={stage}',
      'boh-search-head',
      'boh-reason-body',
      'boh-msg-actions',
      'boh-jump',
    ]) {
      expect(island, `React 消息流应保留 ${needle}`).toContain(needle);
    }
  });

  it('样式单一真源：全局共享（不许 scoped / :deep，也不许第二份流样式）', () => {
    // Vue 侧：必须是不带 scoped 的 <style src>，否则 React 节点没有 [data-v-*] 匹配不到
    const vue = read(STREAM_VUE);
    expect(vue).toContain('<style src="./styles/boh-stream.css"></style>');
    expect(vue).not.toContain('<style scoped src="./styles/boh-stream.css">');
    // CSS 本体：:deep() 是 scoped 编译期语法，脱离 scoped 就是非法选择器
    const css = stripCss(read(STREAM_CSS));
    expect(css).not.toContain(':deep(');
    // React 侧直接 import 同一份文件（单源），不是自带一份副本
    expect(read(ISLAND)).toContain("import '@/views/Bolek/Bolek/components/styles/boh-stream.css'");
    // 宿主锚点要承担原来 .boh-stream 的 flex 尺寸角色
    expect(css).toContain('[data-boh-stream-anchor]');
  });
});
