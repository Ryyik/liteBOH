import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8');
const shared = read('src/views/user-center/UserSpace/components/PostsPanel.vue');
const template = shared.split('<template>')[1].split('</script>')[0];
const start = template.indexOf('class="profile-post-grid"');
const end = template.indexOf('v-if="hasMorePosts"', start);
const grid = template.slice(start, end);

// 2026-10-03 事故守卫随作品格迁到共享实现，继续锁住 v-for 的真实作用域。
describe('空间共用作品格', () => {
  it('两个宿主都使用同一面板', () => {
    for (const file of [
      'src/views/Profile/ProfileMain.vue',
      'src/views/user-center/UserSpace/components/ProfileHomePanel.vue',
    ]) {
      expect(read(file)).toContain('<PostsPanel');
    }
  });
  it('作品格保留帖子与笔记分支，post 访问均走 item.post', () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(grid).not.toMatch(/(^|[^.\w])post\./);
    expect(grid).toContain("item.kind === 'post'");
    expect(grid).toContain('getProfilePostTitle(item.post)');
    expect(grid).toContain('postCover(item.post)');
    expect(grid).toContain("$emit('post-click', item.post.id)");
    expect(grid).toContain('item.card');
  });
  it('键盘与点击使用同一条帖子和笔记阅读入口', () => {
    expect(grid).toContain('@keydown.enter.self="$emit(\'post-click\', item.post.id)"');
    expect(grid).toContain('@keydown.enter.self="selectedNote = item.card.entry"');
    expect(grid).toContain('@click="selectedNote = item.card.entry"');
  });
});
