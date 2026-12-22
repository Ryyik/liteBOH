import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenSource, scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (relPath) => squeezeSource(stripComments(scriptSection(read(relPath))));
const wholeOf = (relPath) => squeezeSource(read(relPath));
const flatOf = (relPath) => flattenSource(read(relPath));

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

  it('乐观卡发送中零状态 UI：无进度条/状态徽标/状态文案，出错才出提示托盘', () => {
    const flat = flatOf('src/views/Forum/ForumMain.vue');
    // 旧状态 UI 必须整体退场
    expect(flat).not.toContain('optimistic-progress-track');
    expect(flat).not.toContain('optimistic-badge');
    expect(flat).not.toContain('optimistic-fail-msg');
    expect(flat).not.toContain(flattenSource('发送中 ·'));
    // 只保留「仅你可见」胶囊表达未发布
    expect(flat).toContain(flattenSource('class="optimistic-vis"'));
    expect(flat).toContain(flattenSource('仅你可见'));
    // 错误托盘只在 failed 时渲染
    expect(flat).toMatch(/item\.post\._publishState==='failed'[^>]*class="optimistic-error"/);
  });

  it('乐观卡错误托盘：网络失败 重试/编辑/取消，审核未过 移除该图并重试/编辑/取消（无重复按钮）', () => {
    const flat = flatOf('src/views/Forum/ForumMain.vue');
    expect(flat).toContain(flattenSource('@click="retryPublish(item.post._queueId)"'));
    expect(flat).toContain(flattenSource('@click="fixModerationPublish(item.post._queueId)"'));
    expect(flat).toContain(flattenSource('@click="editFailedPublish(item.post._queueId)"'));
    expect(flat).toContain(flattenSource('@click="cancelPublish(item.post._queueId)"'));
    // 审核分支不再同时出现 retryPublish（旧版两个按钮调同一函数）
    const retryHits = (flat.match(/retryPublish\(item\.post\._queueId\)/g) || []).length;
    expect(retryHits).toBe(1);
    const fixHits = (flat.match(/fixModerationPublish\(item\.post\._queueId\)/g) || []).length;
    expect(fixHits).toBe(1);
  });

  it('乐观卡整卡虚实呼吸：1.8s 不透明度 1↔0.45，出错/成功停呼吸并保持全实', () => {
    const src = read('src/views/Forum/ForumMain.vue');
    const css = squeezeSource(src.slice(src.lastIndexOf('<style scoped>')));
    expect(css).toContain('animation: optimisticCardBreathe 1.8s ease-in-out infinite');
    expect(css).toContain('@keyframes optimisticCardBreathe');
    expect(css).toMatch(/50%\s*\{\s*opacity:\s*0\.45;?\s*\}/);
    expect(css).toMatch(
      /\.optimistic-post-card\.is-failed,[^{]*\.optimistic-post-card\.is-success\s*\{[^}]*animation:\s*none;[^}]*opacity:\s*1;?/,
    );
    // 旧流动进度条与旧徽标样式不得残留
    expect(css).not.toContain('optimistic-progress-track');
    expect(css).not.toContain('optimistic-badge');
  });
});
