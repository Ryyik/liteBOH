import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useUserSpaceTabs } from '../../src/views/user-center/UserSpace/composables/useUserSpaceTabs.js';

const root = resolve(import.meta.dirname, '../..');
const mainSource = readFileSync(
  resolve(root, 'src/views/user-center/UserSpace/UserSpaceMain.vue'),
  'utf8',
);

// 2026-09 IA 重构后的底栏（与 UserSpaceMain.vue 的 navItems 一致）
const navItems = [
  { id: 'community' },
  { id: 'posts' },
  { id: 'assets' },
  { id: 'messages' },
  { id: 'settings' },
];

describe('useUserSpaceTabs', () => {
  it('mounts the requested route tab on the first render', () => {
    const tabs = useUserSpaceTabs(navItems, 'assets');

    expect(tabs.currentTab.value).toBe('assets');
    expect(tabs.mountedTabs.assets).toBe(true);
    expect(tabs.mountedTabs.community).toBe(false);
  });

  it('falls back to community for an invalid initial tab', () => {
    const tabs = useUserSpaceTabs(navItems, 'unknown');

    expect(tabs.currentTab.value).toBe('community');
    expect(tabs.mountedTabs.community).toBe(true);
  });
});

describe('UserSpaceMain 把 mountedTabs 闩锁接到模板上', () => {
  it('consumes mountedTabs from the composable (not just ensureTabMounted)', () => {
    // 背景：mountedTabs 曾长期是**死代码** —— composable 里定义好、ensureTabMounted 被调了
    // 三次，模板却从未读取它。于是 assets / settings 只能用「离开即销毁」的 v-if，
    // 每次切回都重建组件并重跑 onMounted 取数（实测切回资产稳定打 5 个数据请求）。
    // 接上闩锁后降到 0。这条守卫防的是「闩锁又被当成无用字段删掉」。
    expect(mainSource).toMatch(
      // 空白宽容：prettier 可能把解构重排为单行/加尾逗号，只守卫「mountedTabs 被解构消费」语义
      /const\s*\{[^}]*ensureTabMounted[^}]*mountedTabs[^}]*\}\s*=\s*useUserSpaceTabs\(/,
    );
  });

  it('latches the settings tab with v-if + v-show instead of bare v-if', () => {
    // 只改成裸 v-show 是错的：元素从 UserSpace 首帧就渲染，
    // 该 tab 的子面板会在用户从未访问时就被挂载并取数（提前付费）。
    // 闩锁 = 没访问过不挂载，访问过一次就复用。
    const tab = 'settings';
    expect(mainSource).toMatch(
      new RegExp(`v-if="isTabVisible\\('${tab}'\\) \\|\\| mountedTabs\\.${tab}"`),
    );
    expect(mainSource).toMatch(new RegExp(`v-show="isTabVisible\\('${tab}'\\)"`));
  });

  it('资产 tab 走「访问过」闩锁，不退回裸 v-show', () => {
    // 2026-10-26：资产从「我」页分段**还原为独立 tab**（?tab=assets，底栏无席位），
    // 所以它回到上面的 tab 闩锁体系里；闩锁语义不变 ——
    // 分段/独立页若是裸 v-show，AssetsHubPanel 会在进入 UserSpace 首帧就挂载并跑
    // onMounted 取数（fetchUserTier / products / 抽奖 / 订阅），正是当初加闩锁要防的事。
    expect(mainSource).toMatch(/v-if="mountedTabs\.assets"/);
    expect(mainSource).toMatch(/v-show="isTabVisible\('assets'\)"/);
  });

  it('community 同样走访问过闩锁：非社区 tab 不再挂载隐藏论坛', () => {
    // 底栏「我」落点是 ?tab=posts；community 若只有 v-show，ForumSectionShell 会立刻
    // prefetchForumFirstPage + 挂 AsyncForum（整个 ForumMain chunk 与 feed 请求一起上）。
    expect(mainSource).toMatch(/v-if="mountedTabs\.community"/);
    // 显隐/离场类统一走引擎的 isTabVisible / isTabLeaving（连点幽灵层也复用同一判据）
    expect(mainSource).toMatch(/v-show="isTabVisible\('community'\)"/);
    expect(mainSource).toMatch(/:class="\{ 'is-leaving': isTabLeaving\('community'\) \}"/);
  });

  it('社区 / 设置 / 资产面板均为异步组件（不随 UserSpace 入口闭包静态下载）', () => {
    expect(mainSource).toMatch(
      /createPanelAsync\(\s*\(\)\s*=>\s*import\('\.\/components\/CommunityPanel\.vue'\)/,
    );
    expect(mainSource).toMatch(/import\('\.\/SettingsPanel\.vue'\)/);
    expect(mainSource).toMatch(/import\('\.\/components\/AssetsPanel\.vue'\)/);
    // 反证：不能留着静态 import（会重新把整块拖进入口 chunk）
    expect(mainSource).not.toMatch(
      /import\s+CommunityPanel\s+from\s+'\.\/components\/CommunityPanel\.vue'/,
    );
    expect(mainSource).not.toMatch(/import\s+SettingsPanel\s+from\s+'\.\/SettingsPanel\.vue'/);
    expect(mainSource).not.toMatch(
      /import\s+AssetsPanel\s+from\s+'\.\/components\/AssetsPanel\.vue'/,
    );
    expect(mainSource).not.toMatch(
      /import\s+\{\s*deletePost\s*\}\s+from\s+'@\/utils\/api\/forum-api\.js'/,
    );
  });

  it('印象降为「我」页内容 tab，数据由父层单实例供给（切走不重取）', () => {
    // 2026-10-26：段控压成一层（底栏 → 内容 tab），印象不再是「我」页段控的第三段。
    // 2026-12-10：内容面板已从 ProfileHomePanel 抽成 PostsPanel，本守卫随之改指向。
    // 它由 activeContentTab 驱动，但**数据不在这里取**：impressions 来自父层
    // useProfileImpressions 的单实例缓存，本组件只透传 props ⇒ 来回切不重复请求。
    const postsSource = readFileSync(
      resolve(root, 'src/views/user-center/UserSpace/components/PostsPanel.vue'),
      'utf8',
    );
    expect(postsSource).toMatch(/v-else-if="activeContentTab === 'impressions'"/);
    expect(postsSource).toContain(':impressions="impressions"');
    expect(postsSource).toContain('@load-more-impressions="$emit(\'load-more-impressions\')"');
  });

  it('posts / messages 也走「访问过」闩锁：未访问不挂载，访问过 v-show 保活', () => {
    // 2026-12-22：这两个分区原先只有 v-show ⇒ 默认落 community 时 ProfileHomePanel
    // 也会被异步加载并挂载（其 immediate watch 会发 fetchUserTier）。补闩锁后
    // 既保持「访问过不销毁」，又避免未访问时提前取数。
    for (const tab of ['posts', 'messages']) {
      expect(mainSource).toMatch(new RegExp(`v-if="mountedTabs\\.${tab}"`));
      expect(mainSource).toMatch(new RegExp(`v-show="isTabVisible\\('${tab}'\\)"`));
    }
  });

  it('community / posts / messages 的 v-show 常驻语义不回退', () => {
    // 方向性守卫：三者都必须保留 v-show（不能改成裸 v-if 导致离开即销毁）。
    for (const tab of ['community', 'posts', 'messages']) {
      expect(mainSource).toMatch(new RegExp(`v-show="isTabVisible\\('${tab}'\\)"`));
    }
  });

  it('does not latch the settings sub-panels (DataExportPanel polls while mounted)', () => {
    // 闩锁只能加在外层 tab-page。内层档位若一并常驻，DataExportPanel 的
    // pollTimer（setInterval 轮询导出进度）就会变成后台常驻轮询。
    // 内层必须继续由 page（= ?view）驱动 v-if / v-else-if。
    // 2026-12-10：设置内容区已抽成 SettingsPanel，本守卫随之改指向该文件。
    const settingsSource = readFileSync(
      resolve(root, 'src/views/user-center/UserSpace/SettingsPanel.vue'),
      'utf8',
    );
    // 2026-12-10 P5：v-if 链收敛为组件映射，但「条件渲染 + 不缓存」的契约不变。
    expect(settingsSource).toMatch(/:is="SETTINGS_PAGE_COMPONENTS\[page\]"/);
    expect(settingsSource).toMatch(/v-if="SETTINGS_PAGE_COMPONENTS\[page\]"/);
    expect(settingsSource).not.toMatch(/<KeepAlive>/);
    expect(mainSource).not.toMatch(/mountedTabs\.(data-export|edit-profile|data-management)/);
  });
});
