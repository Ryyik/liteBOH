/**
 * anniversary-cafe-css-guard.test.js — 咖啡店滚动锁的源码守卫
 *
 * 事故：`src/views/AnniversaryCafe/style.scoped.css` 由 index.vue 的 JS
 * `import './style.scoped.css'` 引入（纯全局 CSS，不经过 Vue SFC 编译），
 * 文件里的 `:global(html.anniversary-cafe-open ...)` 不会被 Vite 编译成普通选择器，
 * 浏览器把含 `:global` 伪类的整条选择器当非法丢弃 ⇒ index.vue 挂的
 * `anniversary-cafe-open` class 滚动锁失效。
 *
 * 本守卫锁两件事：① 文件里不再出现 `:global(`（注释也不行，避免误判）；
 * ② 修复后的三条普通全局选择器（+ 原声明）在文件里。
 * 断言做成格式宽容（压平空白），避免 prettier 重排后假红。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { squeezeSource } from '../helpers/source.js';

const cssPath = resolve(import.meta.dirname, '../../src/views/AnniversaryCafe/style.scoped.css');
const css = readFileSync(cssPath, 'utf8');

describe('AnniversaryCafe 滚动锁：纯全局 CSS 不许再写 Vue 全局伪类', () => {
  it('全文（含注释）不包含 :global(', () => {
    expect(css).not.toContain(':global(');
  });

  it('包含修复后的三条普通全局选择器与原声明', () => {
    const normalized = squeezeSource(css);
    expect(normalized).toContain(
      squeezeSource(
        `html.anniversary-cafe-open,
         html.anniversary-cafe-open body,
         html.anniversary-cafe-open #app { height: 100%; overflow: hidden !important; }`,
      ),
    );
  });
});
