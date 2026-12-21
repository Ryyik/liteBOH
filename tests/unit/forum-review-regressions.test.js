import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (relPath) => squeezeSource(stripComments(scriptSection(read(relPath))));
const wholeOf = (relPath) => squeezeSource(read(relPath));

describe('forum review regressions', () => {
  it('空评论结果与加载失败都保留展开态，让 Composer 常驻', () => {
    const code = scriptOf('src/views/Forum/ForumMain.vue');
    const toggle = code.slice(
      code.indexOf('expandedPostIds.value.add(post.id)'),
      code.indexOf('const scheduleIdleReplyPrefetch ='),
    );
    expect(
      code.slice(
        code.indexOf('const toggleRepliesList ='),
        code.indexOf('expandedPostIds.value.add(post.id)'),
      ),
    ).toContain('expandedPostIds.value.delete(post.id)');
    expect(toggle).toContain(squeezeSource('await loadPostReplyPreview(post, { force: true });'));
    expect(toggle).toContain("logger.warn('forum', '加载回复预览失败:', error)");
    expect(toggle).not.toContain('expandedPostIds.value.delete(post.id)');
  });

  it('回复草稿按 postId 隔离，不再多卡共享同一份内容', () => {
    const code = scriptOf('src/views/Forum/ForumMain.vue');
    const whole = wholeOf('src/views/Forum/ForumMain.vue');
    expect(code).toContain('const replyDrafts = ref({})');
    expect(code).toContain('replyDrafts.value[post.id]');
    expect(whole).toContain(':reply-content="replyDrafts[item.post.id] || \'\'"');
    expect(whole).toContain('@update:reply-content="replyDrafts[item.post.id] = $event"');
  });

  it('回复父评论必须属于当前帖子，不能复用另一张卡的 activeReplyTarget', () => {
    const code = scriptOf('src/views/Forum/ForumMain.vue');
    expect(code).toMatch(/activeTarget\?\.postId\s*===\s*post\.id\s*\?\s*activeTarget\.parentId/);
  });

  it('举报结果按 API 的 ok 字段判定成功', () => {
    const code = scriptOf('src/views/Forum/ForumMain.vue');
    expect(code).toContain('if (!result.ok)');
    expect(code).not.toContain('if (!result.success)');
  });

  it('官方与成员分区没有 ForumMain 实例时，搜索仍跳转全屏搜索页', () => {
    const code = scriptOf('src/views/user-center/UserSpace/components/ForumSectionShell.vue');
    expect(code).toMatch(
      /openFullSearch[\s\S]*callForumView\('focusSearch'\)[\s\S]*router\.push\('\/search'\)/,
    );
  });

  it('顶部卡探针使用当前年度特刊文案', () => {
    const probe = wholeOf('scripts/probes/probe-forum-top-cards.mjs');
    expect(probe).toContain('2026 年度特刊');
    expect(probe).toContain('装订成一册');
    expect(probe).not.toContain('把头像挂上树');
    expect(probe).not.toContain('圣诞交换礼物');
  });
});
