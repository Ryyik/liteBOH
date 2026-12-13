/**
 * postdetail-single-surface.test.js —— 帖子详情「公共面」只许一处实现
 *
 * 背景（2026-12-13 结构审计）：PostDetailMain 的弹窗/整页两棵模板曾各自写一份
 * 帖子菜单、评论区绑定、底部动作条。改一处漏一处已经真实发生过（菜单样式只修一边）。
 * 现在三块都收敛到独立组件；这条守卫锁住「不许再长回宿主模板」。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const main = readFileSync(resolve(root, 'src/views/PostDetail/PostDetailMain.vue'), 'utf8');
const template = main.slice(main.indexOf('<template>'), main.lastIndexOf('</template>'));
const count = (needle) => template.split(needle).length - 1;

describe('帖子详情的公共面单源（菜单 / 评论区 / 动作条）', () => {
  it('帖子「⋯」菜单只经 CardActionsMenu 渲染（弹窗 + 整页各一处）', () => {
    expect(template).not.toContain('post-menu-panel');
    expect(template).not.toContain('post-menu-trigger');
    expect(count('<CardActionsMenu')).toBe(2);
    expect(main).toContain("import CardActionsMenu from '@/components/forum/CardActionsMenu.vue'");
  });

  it('评论区只经 PostDetailComments 渲染，CommentThread 不由宿主直接挂载', () => {
    expect(template).not.toContain('<CommentThread');
    expect(count('<PostDetailComments')).toBe(2);
    // 绑定单源：50+ 条 props 不许在模板里复制第二份
    expect(count('v-bind="commentThreadBindings"')).toBe(2);
  });

  it('底部动作条只经 PostDetailActionBar 渲染，输入/表情原语不回流宿主', () => {
    expect(template).not.toContain('<StickerRichInput');
    expect(template).not.toContain('<StickerPicker');
    expect(template).not.toContain('class="pd-actionbar');
    expect(count('<PostDetailActionBar')).toBe(2);
    expect(count('v-bind="actionBarBindings"')).toBe(2);
  });

  it('三块组件文件存在且各自只实现一份', () => {
    for (const rel of [
      'src/views/PostDetail/components/PostDetailComments.vue',
      'src/views/PostDetail/components/PostDetailActionBar.vue',
    ]) {
      const src = readFileSync(resolve(root, rel), 'utf8');
      expect(src).toContain('<template>');
    }
    const menu = readFileSync(resolve(root, 'src/components/forum/CardActionsMenu.vue'), 'utf8');
    expect(menu).toContain('GlassActionsMenu');
  });
});
