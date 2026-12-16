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
  it('帖子「⋯」菜单只经 CardActionsMenu 渲染（弹窗 + 窄屏身份条 + 宽屏整页头部各一处）', () => {
    expect(template).not.toContain('post-menu-panel');
    expect(template).not.toContain('post-menu-trigger');
    expect(count('<CardActionsMenu')).toBe(3);
    expect(main).toContain("import CardActionsMenu from '@/components/forum/CardActionsMenu.vue'");
  });

  it('宽屏整页头部保留菜单（窄屏才并进固定身份条，不能整页丢失）', () => {
    /* 2026-12-13 只把菜单挪进窄屏身份条后，宽屏整页（!modalMode && !isNarrowDetail，
       如高度 <600 的横屏窗）既没有身份条也没有头部菜单 ⇒ 分享/编辑/删除/举报全没了。
       宽屏整页与窄屏互斥，菜单必须两处都在。 */
    const pageHeaderMenu = template.match(
      /<div\s+v-if="shouldShowPostMenu && !isNarrowDetail"[\s\S]*?class="post-menu-wrap"[\s\S]*?@click\.stop[\s\S]*?<CardActionsMenu/,
    );
    expect(pageHeaderMenu).not.toBeNull();
    const narrowBarMenu = template.match(
      /<div\s+v-if="shouldShowPostMenu"[\s\S]*?class="post-menu-wrap pd-author-bar-menu"[\s\S]*?@click\.stop[\s\S]*?<CardActionsMenu/,
    );
    expect(narrowBarMenu).not.toBeNull();
    const modalMenu = template.match(
      /<div\s+v-if="shouldShowPostMenu"[\s\S]*?class="post-menu-wrap"[\s\S]*?@click\.stop[\s\S]*?<CardActionsMenu/,
    );
    expect(modalMenu).not.toBeNull();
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
