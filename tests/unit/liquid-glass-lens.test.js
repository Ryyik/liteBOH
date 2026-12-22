import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 液态玻璃「透镜」守卫（2026-12-10）
 *
 * 官方 `GlassLens` 是这套库里**唯一**能逐字搬进 Vue 的组件：canvas 全 inline style，
 * 不依赖 Tailwind、不依赖 @ui-sdk，只吃我们已 vendor 的 engine / dom-snapshot / glass-layer。
 * 这条测试锁三件事：
 *   1. 原版文件逐字节没被改（SHA 与 vendor 时一致）；
 *   2. 适配壳保留「零依赖 + 稳定 portal + ?glass=0」这三个关键约束；
 *   3. 三个宿主的官方契约（data-glass-highlight）没丢。
 */

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

/** git hash-object 同款：sha1("blob <len>\0" + content) */
const gitBlobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

describe('GlassLens · vendored 原版', () => {
  it('glass-lens.tsx 逐字节 = vendor 时的那份（同代 layer/snapshot）', () => {
    /* 这个值来自 2026-12-10 从同代 demo 拷入：
       demo 的 glass-layer.tsx = 874ac66…、dom-snapshot.ts = 0e769d38…，
       与本仓 vendor 的三件同代；上游 main 已前进（86cacac… / 802964ec…），
       混版本会拿新组件配旧 engine —— 要升级就整袋升，别只换一个文件。 */
    expect(gitBlobSha(read('src/components/liquid-glass/glass-lens.tsx'))).toBe(
      'ea9d2562a94ba309a80366dcbdfa9003d447a6a8',
    );
  });

  it('零 Tailwind：画布尺寸/定位全走 inline style', () => {
    const src = read('src/components/liquid-glass/glass-lens.tsx');
    expect(src).toContain("style={{ position: 'absolute', zIndex: 30");
    expect(src).toContain("pointerEvents: 'none'");
    // 组件自身的 JSX 不许出现 className（官方示例里的 class 只在注释里）
    const jsx = src.slice(src.lastIndexOf('return ('));
    expect(jsx).not.toContain('className=');
  });
});

describe('GlassLensSurface · 适配壳', () => {
  const src = () => read('src/components/liquid-glass/GlassLensSurface.vue');

  it('portal 组件类型稳定（每次 render 新建会重挂载、动画归零）', () => {
    const code = src();
    expect(code).toContain('LensPortal ||=');
    expect(code).toContain('createPortal');
    expect(code).toContain('data-glass-lens');
  });

  it('保留 ?glass=0 开关与可见性闸门（0×0 宿主不下载）', () => {
    const code = src();
    expect(code).toContain("get('glass') === '0'");
    expect(code).toContain('isLaidOut');
    expect(code).toContain('ResizeObserver');
  });

  it('官方 moving 契约：透镜可见时隐藏高亮', () => {
    expect(src()).toContain("[data-glass-lens='1'][data-glass-moving] [data-glass-highlight]");
  });
});

describe('筛选栏宿主 · 官方契约', () => {
  const hosts = [
    // 积分明细时间筛选 2026-12-16 换官方 GlassTabs（React 岛自带透镜），不再走 GlassLensSurface
    ['社区伙伴筛选', 'src/views/user-center/UserSpace/components/CommunityTab.vue'],
    ['订单礼物筛选', 'src/views/Shop/OrderPanel.vue'],
    // 我的页「作品/回复/印象」（2026-12-12）：段控换官方 Tabs 透镜
    ['我的作品页签', 'src/views/user-center/UserSpace/components/PostsPanel.vue'],
    // 内容席位「官方/最新/关注/资讯/成员」（2026-12-12）：lens 变体
    ['论坛分区页签', 'src/views/user-center/UserSpace/components/SegmentTabs.vue'],
    // 底栏/横屏左栏（2026-12-22）：底栏自绘结构挂官方透镜；左栏直接是官方 GlassTabs
    ['底栏主导航', 'src/views/user-center/UserSpace/components/UserSpaceBottomNav.vue'],
  ];

  it.each(hosts)('%s：挂了透镜且选中项带 data-glass-highlight', (_name, file) => {
    const code = read(file);
    expect(code).toContain('GlassLensSurface');
    expect(code).toContain('data-glass-highlight');
    // 高亮元素必须只挂在选中项上（否则透镜找不到锚点）
    expect(code).toMatch(/v-if="[^"]*(?:===|==)\s*[^"]*"[^>]*\n?\s*class="[^"]*highlight/);
  });
});

describe('透镜色 · engine 只取 RGB（alpha 会被丢掉）', () => {
  /* 2026-12-12 实测事故：我的页签把高亮底写成 rgba(15,23,42,.06)，engine 把它当
     实心深色画 —— 切换页签时透镜先「黑一下」，落定后 DOM 高亮才恢复浅灰。
     口径：高亮元素的 background-color 必须是不透明色（非 rgba / 非 transparent）。 */
  const rule = (css, selector) => {
    const re = new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*\\}`, 'g');
    return [...css.matchAll(re)].map((m) => m[0]).join('\n');
  };

  it('我的页签高亮底是不透明合成色（color-mix 到纸面/暗底，不是 rgba）', () => {
    const css = read('src/views/user-center/UserSpace/styles/profile-base.css');
    const base = rule(css, '.profile-content-tab-highlight');
    expect(base).toMatch(/background:\s*color-mix\(/);
    expect(base).not.toMatch(/background:\s*rgba\(/);
    const dark = css.match(
      /\.user-space-page\[data-theme='dark'\] \.profile-content-tab-highlight\s*\{[^}]*\}/,
    )?.[0];
    expect(dark || '').toMatch(/background:\s*color-mix\(/);
  });

  it('论坛分区页签（lens 变体）同口径：高亮底也是不透明 color-mix', () => {
    const css = read('src/views/user-center/UserSpace/components/SegmentTabs.vue');
    const base = rule(css, '.segment-tab-highlight');
    expect(base).toMatch(/background:\s*color-mix\(/);
    expect(base).not.toMatch(/background:\s*rgba\(/);
    expect(css).toMatch(
      /\[data-theme='dark'\]\s*\.segment-tab-highlight\s*\{[^}]*background:\s*color-mix\(/,
    );
    /* 暗色规则必须写在普通后代选择器里：`:global(...)` 在本仓 scoped 编译会被整条丢掉
       （2026-12-12 实测：内容页暗色选中底仍是亮色 0.996）。 */
    expect(css).not.toContain(':global(');
  });
});

describe('论坛分区页签 · 透镜变体（2026-12-12，内容席位启用）', () => {
  const tabs = read('src/views/user-center/UserSpace/components/SegmentTabs.vue');
  const shell = read('src/views/user-center/UserSpace/components/ForumSectionShell.vue');
  const panel = read('src/views/user-center/UserSpace/components/CommunityPanel.vue');

  it('lens 是开关属性且默认关（宿主显式开启）', () => {
    expect(tabs).toMatch(/lens:\s*\{[^}]*type:\s*Boolean,[^}]*default:\s*false/);
    expect(tabs).toContain(':class="{ \'is-lens\': lens }"');
  });

  it('透镜壳按需加载（非 lens 宿主不把 React 透镜拽进包）', () => {
    expect(tabs).toContain('defineAsyncComponent');
    expect(tabs).toMatch(/import\(\s*'@\/components\/liquid-glass\/GlassLensSurface\.vue'\s*\)/);
  });

  it('胶囊即选中态：透镜档下文字下划线整枚不渲染（不再叠第二条指示器）', () => {
    expect(tabs).toMatch(/v-if="!lens"[\s\S]{0,120}segment-tab-indicator/);
    expect(tabs).not.toMatch(/\.segment-tabs\.is-lens\s+\.segment-tab-indicator/);
  });

  it('全部宿主启用：我页 / 首页 / 资讯流 / 云盘同口径（2026-12-13 收齐）', () => {
    expect(shell).toContain(':lens="lens"');
    expect(shell).toMatch(/lens:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/);
    expect(panel).toMatch(/<ForumSectionShell[\s\S]*?\blens\b[\s\S]*?>/);
    const home = read('src/views/Home/index.vue');
    expect(home).toMatch(/<ForumSectionShell[\s\S]*?\b[\s\S]*?\blens\b[\s\S]*?>/);
    const news = read('src/views/Newsroom/index.vue');
    expect(news).toMatch(/<SegmentTabs[\s\S]*?\blens\b[\s\S]*?>/);
    const cloud = read('src/views/user-center/Cloud+/CloudPlusMain.vue');
    expect(cloud).toMatch(/<SegmentTabs[\s\S]*?\blens\b[\s\S]*?>/);
  });

  it('透镜档：签到与 36px 胶囊同高同底边', () => {
    expect(tabs).toMatch(/\.segment-tab\.is-lens\s*\{[^}]*height:\s*36px/);
    expect(tabs).toMatch(
      /\.segment-tabs-row\.is-lens\s+\.segment-tabs-action\s*\{[^}]*height:\s*36px/,
    );
    expect(shell).toMatch(
      /\.segment-tabs-row\.is-lens[^{]*\.section-checkin[^{]*\{[^}]*height:\s*36px/,
    );
  });
});

describe('官方弹层内距 · 未分层 reset 抢救（2026-12-12）', () => {
  /* src/style.css 的未分层 `* { margin:0; padding:0 }` 压过 @layer utilities，
     DropdownMenu 的 p-1.5 / px-3.5 实测被清成 0（菜单条目贴边、整块像无样式）。
     岛样式层必须以**未分层**规则把内距还给官方向导的 data-属性。 */
  const island = read('src/styles/common/island-glass.css');

  it('菜单内容 / 条目 / 分隔线都补回内距', () => {
    expect(island).toMatch(
      /\[data-glass-popup\]\[data-slot='menu-content'\]\s*\{[^}]*padding:\s*calc\(var\(--spacing\)/,
    );
    expect(island).toMatch(
      /\[data-glass-popup\]\s+\[data-slot='menu-item'\]\s*\{[^}]*padding-inline:\s*calc\(var\(--spacing\)/,
    );
    expect(island).toMatch(
      /\[data-glass-popup\]\s+\[data-slot='menu-separator'\]\s*\{[^}]*margin-block:/,
    );
  });
});

describe('官方 GlassTabs 对齐（2026-12-22）', () => {
  it('横屏左栏整组主导航直接是官方 GlassTabs（vertical / lg）', () => {
    const rail = read('src/views/user-center/UserSpace/components/UserSpaceSideRail.vue');
    expect(rail).toContain('<GlassTabs\n');
    expect(rail).toContain('orientation="vertical"');
    expect(rail).toContain('size="lg"');
    expect(rail).toContain(':options="railTabOptions"');
    expect(rail).not.toContain('<GlassSurface');
    expect(rail).not.toContain('GlassLensSurface');
  });

  it('GlassTabs 壳透传 iconSvg 与 aria-label（官方条目才有无障碍名和图标）', () => {
    const tabs = read('src/components/liquid-glass/GlassTabs.vue');
    expect(tabs).toContain('iconOf(h, option)');
    expect(tabs).toContain("option['aria-label']");
    expect(tabs).toContain('dangerouslySetInnerHTML');
  });

  it('图标 SVG 单一真源：从 config/bottom-nav 序列化，不手写第二份路径', () => {
    const nav = read('src/config/bottom-nav.ts');
    const rail = read('src/views/user-center/UserSpace/components/UserSpaceSideRail.vue');
    expect(nav).toContain('export const getBottomNavIconSvg');
    expect(rail).toContain("import { getBottomNavIconSvg } from '@/config/bottom-nav'");
  });

  it('外壳透明：官方透镜按父级表面色取色，深色底会被渲染成黑透镜', () => {
    const railCss = read('src/views/user-center/UserSpace/components/side-rail.css');
    expect(railCss).toMatch(/\.userspace-rail\.liquid-glass\s*\{[^}]*background:\s*transparent/);
  });

  it('全局 * reset 后的官方内距抢救（否则轨道只有 16px 细条）', () => {
    const css = read('src/styles/common/island-glass.css');
    expect(css).toContain("[data-slot='segmented-control']");
    expect(css).toContain("[data-slot='segmented-control-item'][class~='px-4']");
  });
});

describe('横屏左栏账户浮层（2026-12-22）', () => {
  it('点账户头像显示 Bolek 额度与积分余额', () => {
    const rail = read('src/views/user-center/UserSpace/components/UserSpaceSideRail.vue');
    expect(rail).toContain('Bolek 额度');
    expect(rail).toContain('积分余额');
    expect(rail).toContain('getAiQuotaStatus');
    expect(rail).toContain('resolveAiQuotaDisplay');
    // 头像不替换「我」席图标
    expect(rail).not.toContain('iconImg: item.id');
  });

  it('发布是独立导航按钮，不再藏在更多菜单里', () => {
    const rail = read('src/views/user-center/UserSpace/components/UserSpaceSideRail.vue');
    expect(rail).toMatch(/class="[^"]*userspace-rail-compose[^"]*"/);
    expect(rail).toContain('data-rail-action="compose"');
    expect(rail).not.toMatch(/role="menuitem"[^>]*data-rail-action="compose"/);
  });
});
