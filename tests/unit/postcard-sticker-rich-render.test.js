/**
 * 帖子卡「会动的猫」接线守卫（2026-12-02）。
 *
 * 背景：表情正文 token（`[[cat:07]]`）此前在信息流卡里被 `stripStickerTokens` 刻意
 * 降级成一个 🐱 字形（`feedBody`）。用户口径改回「列表也显示会动的猫」，落点是
 * **正文 + 卡内评论预览**两处，复用详情页那一份 `PostRichText`（单一真源，禁止再写
 * 第二套 token→DOM 渲染，也禁止给 token 用 `v-html`）。
 *
 * 探针不进 CI，故用源码级断言锁住接线契约：
 *   ① 正文与评论预览都渲染 `PostRichText`（且喂的是**带 token 的原文**，不是降级文本）；
 *   ② `feedBody` 那个降级 computed 已删除，不许回来；
 *   ③ 引用框 `quotedBody` **仍**用 `stripStickerTokens`（范围外，钉住别被顺手改掉）；
 *   ④ 省略号测量从组件实例上解出真实 DOM（`.$el`），否则 `scrollHeight` 判据拿不到元素。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { squeezeSource, stripComments, scriptSection } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const card = () => read('src/views/Forum/components/PostCard.vue');
const scriptCode = () => squeezeSource(stripComments(scriptSection(card())));
const templateCode = () => {
  const source = card();
  const start = source.indexOf('<template>');
  const end = source.lastIndexOf('</template>');
  return squeezeSource(start >= 0 && end > start ? stripComments(source.slice(start, end)) : '');
};

describe('PostCard：正文与评论预览渲染会动的猫（复用 PostRichText）', () => {
  it('引入官方渲染组件 PostRichText', () => {
    expect(scriptCode()).toContain("from '@/components/forum/PostRichText.vue'");
  });

  it('正文用 PostRichText 渲染带 token 的原文 displayBody', () => {
    const tpl = templateCode();
    expect(tpl).toMatch(/<PostRichText[^>]*tag="p"[^>]*class="post-text-v2"/);
    expect(tpl).toContain(':text="post.displayBody"');
  });

  it('卡内评论预览用 PostRichText 渲染 reply.content，不再裸插值吐 [[cat:xx]]', () => {
    const tpl = templateCode();
    expect(tpl).toMatch(/<PostRichText[^>]*class="reply-text-v2"/);
    expect(tpl).toContain(':text="reply.content"');
    expect(tpl).not.toMatch(/>\s*\{\{\s*reply\.content\s*\}\}\s*</);
  });

  it('降级用的 feedBody 已删除（列表不再是纯文字摘要）', () => {
    expect(scriptCode()).not.toContain('feedBody');
  });

  it('引用框仍降级成字形（范围外，钉住别被顺手改成大图）', () => {
    expect(scriptCode()).toContain('stripStickerTokens');
    const source = card();
    const quoted = source.slice(
      source.indexOf('const quotedBody'),
      source.indexOf('const quotedBody') + 500,
    );
    expect(squeezeSource(stripComments(quoted))).toContain('stripStickerTokens');
  });

  it('省略号测量从组件实例解出真实 DOM（.$el）', () => {
    expect(scriptCode()).toMatch(/bodyTextEl\.value\?\.\$el/);
  });
});
