import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const mainSource = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
const panelSource = read('src/views/user-center/UserSpace/components/CommunityPanel.vue');

describe('CommunityPanel 接线（2026-12-10 S2）', () => {
  it('宿主只渲染面板；ForumSectionShell 不再直接出现在宿主', () => {
    expect(mainSource).toMatch(/<CommunityPanel\b/);
    expect(mainSource).not.toMatch(/<ForumSectionShell\b/);
    expect(mainSource).not.toContain("from './components/ForumSectionShell.vue'");
  });

  it('滚动容器仍留宿主（setTabPageRef 不能被搬走）', () => {
    expect(mainSource).toMatch(/class="tab-page community-shell"/);
    expect(mainSource).toContain("setTabPageRef('community', el)");
  });

  it('发布会话闸门随面板：composerOpen / dismiss 经 defineExpose 回给宿主', () => {
    expect(panelSource).toMatch(/defineExpose\(\{[^}]*composerOpen/);
    expect(panelSource).toMatch(/defineExpose\(\{[^}]*dismissComposerSession/);
    expect(mainSource).toContain('dismissComposerSession');
    expect(mainSource).toMatch(/:composer-open="composerOpen"/);
    // 状态真源仍在 ForumMain：宿主只经面板转发，不再自己实例化会话状态
    expect(mainSource).not.toMatch(/import \{[^}]*useForumComposerSession/);
  });

  it('官方舞台槽随面板懒加载（不再进 UserSpaceMain chunk）', () => {
    expect(panelSource).toContain("import('@/views/Home/components/OfficialHeroStage.vue')");
    expect(panelSource).toMatch(/<template #official>/);
    expect(mainSource).not.toContain('OfficialHeroStage');
  });

  it('成员页轮询降频到 60s，且页面隐藏 / 上一次未结束时不再叠加请求', () => {
    const tabSource = read('src/views/user-center/UserSpace/components/CommunityTab.vue');
    expect(tabSource).toContain('COMMUNITY_REFRESH_INTERVAL_MS = 60 * 1000');
    expect(tabSource).toMatch(/if \(document\.hidden \|\| isLoadingCommunity\.value\) return;/);
    expect(tabSource).not.toContain('}, 30 * 1000);');
  });
});
