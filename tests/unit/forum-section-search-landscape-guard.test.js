/**
 * 竖屏放大镜的横屏退场门控守卫（2026-12-02）。
 *
 * 背景：embedded 论坛的搜索入口按视口分流，真源在 ForumMain 的
 * `<ForumToolbar v-if="!embedded || isLandscapeViewport">` —— 横屏渲染那条细胶囊搜索条。
 * 但 ForumSectionShell 页签行右侧那颗**竖屏唯一入口** `.section-search` 此前没有任何视口
 * 判据，横屏没跟着隐藏，于是同屏出现两个搜索入口（用户报障）。
 *
 * 探针不进 CI，用源码级断言锁住去重契约：
 *   ① 放大镜按钮由 `v-if="!isLandscapeView"` 门控（横屏退场）；
 *   ② `isLandscapeView` 取自 forum-viewport **单源**（isForumLandscape + onForumLandscapeChange），
 *      不许再手写 innerWidth / matchMedia，否则与 ForumToolbar 的判据漂移；
 *   ③ 订阅有解绑（onBeforeUnmount），不留监听器泄漏。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { squeezeSource, scriptSection, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const shell = () => read('src/views/user-center/UserSpace/components/ForumSectionShell.vue');
const scriptCode = () => squeezeSource(scriptSection(shell()));
const templateCode = () => {
  const source = shell();
  const start = source.indexOf('<template>');
  const end = source.lastIndexOf('</template>');
  return squeezeSource(start >= 0 && end > start ? source.slice(start, end) : '');
};

describe('ForumSectionShell：竖屏放大镜横屏退场（与 ForumToolbar 搜索条去重）', () => {
  it('放大镜按钮由 v-if="!isLandscapeView" 门控', () => {
    const tpl = templateCode();
    expect(tpl).toMatch(
      /<button[^>]*v-if="!isLandscapeView"[^>]*class="section-search"|<button[^>]*class="section-search"[^>]*v-if="!isLandscapeView"/,
    );
  });

  it('横屏判据取自 forum-viewport 单源，不手写 innerWidth/matchMedia', () => {
    const code = scriptCode();
    expect(code).toContain("from '@/utils/forum-viewport.js'");
    expect(code).toMatch(/isForumLandscape, ?onForumLandscapeChange/);
    expect(code).toMatch(/const isLandscapeView = ref\(isForumLandscape\(\)\)/);
    // 否定断言必须在**剥掉注释**的代码上做：注释里合法地写了「禁止再写 innerWidth/matchMedia」
    // （见 helpers/source.js 文件头），直接在原文上断言会假红。
    expect(stripComments(code)).not.toMatch(/innerWidth|matchMedia/);
  });

  it('订阅横屏变化并在卸载时解绑（不泄漏监听器）', () => {
    const code = scriptCode();
    expect(code).toContain('onForumLandscapeChange');
    expect(code).toMatch(/isLandscapeView\.value = /);
    // 解绑函数被保存，且在 onBeforeUnmount 里调用
    expect(code).toMatch(/onBeforeUnmount\(\(\) => \{/);
    expect(code).toMatch(/offForumLandscape\?\.\(\)/);
  });
});
