import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { scriptSection } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const BOLEK_MAIN = 'src/views/Bolek/Bolek/BolekMain.vue';
// 2026-11-12：页面级样式（landscape-rail.css / debug-rainbow.css）的引入点从 BolekMain
// 下移到页面入口 index.vue —— 壳有 400 行薄壳阈值，而这两份都是 body 前缀 / 全屏 fixed 的
// 页面级规则，放入口语义更准。守卫随之下移，断言的仍是「按页引入、不是全局样式」。
const BOLEK_INDEX = 'src/views/Bolek/Bolek/index.vue';
// plans/025 v2 · Step 7：左栏 handler 与 navItems 导入搬进
// `composables/useBohShell.js` ⇒ 代码侧断言改指新文件；组件挂载条件与
// landscape-rail.css 引入（模板/style 区）仍读 BolekMain。
const SHELL = 'src/views/Bolek/composables/useBohShell.js';
// plans/025 v2 · Step 6-2：侧栏已重绘为 `BohSidebar.vue`（旧 `BolekSidebar.vue` 随旧 DOM 删除），
// 样式搬进同组件的 scoped CSS 文件 ⇒ 两处都要读。
const BOLEK_SIDEBAR = 'src/views/Bolek/Bolek/components/BohSidebar.vue';
const BOLEK_SIDEBAR_CSS = 'src/views/Bolek/Bolek/components/styles/boh-sidebar.css';
const RAIL_CSS = 'src/views/user-center/UserSpace/styles/landscape-rail.css';

/**
 * BOH AI 整页（/ai-chat → body.page-aichat）在横屏保留 UserSpace 左栏导航。
 *
 * 2026-10-03 用户口径：AI 是底栏「AI」席的全屏落点，原先一切过去左栏整条消失 ——
 * 横屏电脑上从「我」页点 AI，导航没了、只剩一个返回键。
 *
 * 这套接线横跨三个文件，任一处掉了都不会报错、只会「左栏不见了」，
 * 所以必须锁：① 组件与 navItems 是不是那份单源；② 页面级 CSS 有没有被引入
 * （最容易漏的一处：landscape-rail.css 是按页引入的，不是全局样式）；
 * ③ body.page-aichat 段是否把 rail 钉住、把内容让开、把会话侧栏推到右边。
 */
describe('BOH AI 整页横屏左栏（2026-10-03，防「切到 AI 左栏就没了」', () => {
  it('复用 UserSpace 的同一份左栏组件与 navItems 单源', () => {
    const src = read(BOLEK_MAIN);
    expect(src).toContain(
      "import UserSpaceSideRail from '@/views/user-center/UserSpace/components/UserSpaceSideRail.vue'",
    );
    // navItems 单源导入随 handler 搬进 composable（Step 7）
    expect(read(SHELL)).toContain(
      "import { userSpaceNavItems } from '@/views/user-center/UserSpace/composables/useUserSpaceTabs.js'",
    );
    // 不许在 AI 页自己拼一份 navItems —— 那会让底栏/左栏/首页三处分叉
    expect(read(SHELL)).not.toMatch(/const\s+userSpaceNavItems\s*=/);
  });

  it('只在 standalone（/ai-chat 整页）挂载，且高亮 AI 席', () => {
    const src = read(BOLEK_MAIN);
    // embedded / overlayMode 下宿主自己已有左栏，再挂一份就是两条左栏
    // 2026-10-08：横屏左栏也要在**设置打开时**让位 —— 设置已重写为「全屏设置页」，
    // 打开时壳会把会话侧栏与这条左栏一起撤掉（否则两条导航都浮在设置页上）。
    expect(src).toMatch(/<UserSpaceSideRail\s+v-if="isStandalone && !settingsOpen"/);
    expect(src).toMatch(/current-tab="ai"/);
    expect(src).toMatch(/:nav-items="userSpaceNavItems"/);
    expect(src).toMatch(/@nav-click="handleRailNavClick"/);
    expect(src).toMatch(/@action="handleRailAction"/);
  });

  it('引入页面级 landscape-rail.css（按页引入，不是全局样式）', () => {
    // 引入点在页面入口 index.vue（2026-11-12 从 BolekMain 下移，见文件头常量注释）；
    // 「按页引入、不进 main.js」这条口径不变。
    //
    // ⚠️ 2026-11-14：形式从 `<style src>` 改成 `import '....css'`。
    //    原因不是风格偏好 —— `<style src>` 让同一个外部 CSS 被多个 SFC 引入时，
    //    vite-plugin-pwa 在 build 阶段拿到 undefined descriptor 直接崩：
    //    `Cannot read properties of undefined (reading 'scoped')`（vite build exit 1）。
    //    实测：改回 `<style src>` 立刻复现。所以这条**反向断言**必须留着。
    const index = read(BOLEK_INDEX);
    expect(index).toMatch(/import\s+['"][^'"]*landscape-rail\.css['"]/);
    expect(index).not.toContain(
      '<style src="@/views/user-center/UserSpace/styles/landscape-rail.css">',
    );
    expect(read('src/main.js')).not.toContain('landscape-rail.css');
    // 三处消费方共用同一份文件；断点与栏宽档位只在那一个文件里定义
    for (const consumer of [
      'src/views/user-center/UserSpace/UserSpaceMain.vue',
      'src/views/Profile/ProfileMain.vue',
      'src/views/Home/index.vue',
    ]) {
      expect(read(consumer), `${consumer} 也应引入同一份`).toContain('landscape-rail.css');
    }
  });

  it('body.page-aichat 段：钉住左栏 + 内容让位 + 会话侧栏右移', () => {
    const sheet = read(RAIL_CSS);
    const block = sheet.slice(sheet.indexOf('body.page-aichat'));
    expect(block, '未找到 body.page-aichat 段').not.toBe('');
    // 栏宽固定 76px（60px 胶囊 + 左距 8 + 呼吸 8），不随 ≥1280 升到 240px
    // （AI 页另有一条 ~280px 会话侧栏）
    expect(block).toMatch(/body\.page-aichat\s*\{[\s\S]{0,200}--userspace-rail-w: 76px/);
    expect(block).toContain('--bolek-sidebar-left: var(--userspace-rail-w)');
    // 满屏长页里的 rail 必须 fixed（absolute 会跟着文档/包含块跑）
    expect(block).toMatch(
      /body\.page-aichat \.userspace-rail\.liquid-glass\s*\{[\s\S]{0,80}position: fixed/,
    );
    // 内容让位：整页一起右移（会话侧栏是 Teleport 到 body 的，由变量单独推）
    expect(block).toMatch(/body\.page-aichat \.bolek-page\s*\{[\s\S]{0,80}padding-left/);
    expect(block).toMatch(/body\.page-aichat \.unified-nav-surface/);
    // 不许给 page-aichat 单独升 240px 档（AI 页本身已有一条 ~280px 会话侧栏）
    expect(sheet).not.toMatch(/page-aichat[\s\S]{0,240}--userspace-rail-w: 240px/);
  });

  it('条目状态底色与暗色与 page-home 共用同一条规则（不复制色值）', () => {
    const sheet = read(RAIL_CSS);
    // 亮色与暗色两处都必须是「选择器列表 + 一份色值」，否则裸色棘轮会涨
    expect(sheet).toMatch(/body\.page-home,\s*\n\s*body\.page-aichat\s*\{/);
    // ⚠️ 属性选择器的引号写成 [\"'] —— 2026-10-11 实测踩过：`npm run format`
    //   把这条的 `data-theme="dark"` 规范成单引号，断言当场假红（选择器语义没变）。
    //   这条断言要锁的是「两个页共用一条规则」，不是引号风格。
    expect(sheet).toMatch(
      /html\[data-theme=["']dark["']\] body\.page-home,\s*\n\s*html\[data-theme=["']dark["']\] body\.page-aichat\s*\{/,
    );
  });

  it('会话侧栏的 left 由变量驱动（默认 0，只有 AI 整页置位）', () => {
    const css = read(BOLEK_SIDEBAR_CSS);
    expect(css).toContain('left: var(--bolek-sidebar-left, 0px)');
    // 写死 0 会让会话侧栏压在左栏下面（两块面板重叠）
    expect(css).not.toMatch(/\.boh-sidebar\s*\{[\s\S]{0,160}left: 0 !important/);
    // 侧栏必须仍 Teleport 到 body —— 否则 left 由变量驱动这件事失去意义（父容器 padding 管不到它）
    expect(read(BOLEK_SIDEBAR)).toContain('<Teleport to="body">');
  });

  it('左栏动作分发到已有 handler（发布 / 资产 / 主题 / 首页 / 退出）', () => {
    const code = scriptSection(read(SHELL));
    expect(code).toContain('handleRailNavClick');
    expect(code).toContain('handleRailAction');
    // 2026-10-26 全站便捷区收敛为「发布 / 资产」：搜索席换成资产席
    //（搜索入口仍在导航岛与论坛页内，左栏不再重复一份）
    for (const action of ['compose', 'assets', 'theme', 'home', 'logout']) {
      expect(code, `缺少 ${action} 分支`).toContain(`case '${action}'`);
    }
  });
});

/**
 * 横屏登录岛的同轴成对关系（2026-11-24 用户报障「登录岛又歪了」）。
 *
 * 上半岛（`.unified-nav-surface`）在各宿主段里被 `left: rail/2` 推到内容区中心，
 * 下半岛（`.boh-login-modal-container`）必须补同一个 left。两处写在文件的不同段落、
 * 没有任何编译/运行期耦合 —— 漏一处只表现为**该页**的登录岛裂开，不报错。
 * 周边页（body.page-shop）就是漏了这一次：1440 档上半岛 x=516 / 下半岛 x=396。
 *
 * 探针 probe-login-island-width 已覆盖 home 与 shop，但它不进 CI；
 * 这里锁源码层的不变量：**导航偏移的宿主集合 == 登录卡片补偿的宿主集合**。
 */
describe('横屏登录岛：导航右移与登录卡片补偿必须成对（2026-11-24）', () => {
  const sheet = read(RAIL_CSS);
  const hosts = (re) => [...sheet.matchAll(re)].map((m) => m[1]).sort();

  const navHosts = hosts(
    /body\.page-([a-z]+)\s+\.unified-nav-surface\s*\{[^}]*left:\s*calc\(\s*var\(--userspace-rail-w/g,
  );
  const boxHosts = hosts(/body\.page-([a-z]+)\s+\.boh-login-modal-container/g);

  it('识别到至少 5 个左栏宿主（userspace / home / aichat / shop / bohcloudplus）', () => {
    expect(navHosts).toEqual(
      expect.arrayContaining(['userspace', 'home', 'aichat', 'shop', 'bohcloudplus']),
    );
    expect(navHosts.length).toBeGreaterThanOrEqual(5);
  });

  it('每个把导航推到内容区中心的宿主，都有登录卡片补偿', () => {
    expect(boxHosts, `导航偏移宿主 ${navHosts} 与补偿宿主 ${boxHosts} 不一致`).toEqual(navHosts);
  });

  it('补偿值同式（rail/2），不写第二份字面量', () => {
    const block = sheet.slice(
      sheet.indexOf('body.page-userspace .boh-login-modal-container'),
      sheet.indexOf('body.page-userspace .boh-login-modal-container') + 600,
    );
    expect(block).toMatch(/left:\s*calc\(\s*var\(--userspace-rail-w[^)]*\)\s*\/\s*2\s*\)/);
  });
});
