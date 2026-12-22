import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

/**
 * 验证所有异步懒加载入口 wrapper 是否正确透传 $attrs。
 */

const projectRoot = resolve(import.meta.dirname, '../..');

const entries = [
  {
    name: 'UserSpace',
    path: 'src/views/user-center/UserSpace/index.vue',
    mainFile: 'UserSpaceMain.vue',
    mainVar: 'UserSpaceMain',
    // UserSpace 已改为静态导入 + v-bind="$attrs" 直接透传（嵌入式 tab 容器，无异步边界）
    async: false,
  },
  {
    name: 'Bolek',
    path: 'src/views/Bolek/Bolek/index.vue',
    mainFile: 'BolekMain.vue',
    mainVar: 'BolekMain',
    // Bolek uses direct import instead of defineAsyncComponent + Suspense
    async: false,
  },
  {
    name: 'Profile',
    path: 'src/views/Profile/index.vue',
    mainFile: 'ProfileMain.vue',
    mainVar: 'ProfileMain',
  },
  {
    name: 'Cloud+',
    path: 'src/views/user-center/Cloud+/index.vue',
    mainFile: 'CloudPlusMain.vue',
    mainVar: 'CloudPlusMain',
    // 2026-12-22：路由 loader（loadCloudPlusPage）已把壳与内层一起 await，
    // 入口不再包 <Suspense> —— Suspense fallback 只会闪一帧 cp-suspense 骨架。
    // 改由下方专属 describe 守「loader 一起 await + 入口直渲染」。
    async: false,
  },
  {
    name: 'PostDetail',
    path: 'src/views/PostDetail/index.vue',
    mainFile: 'PostDetailMain.vue',
    mainVar: 'PostDetailMain',
    // 2026-11-20（429ef110）单源化：动态 import 收进 usePostDetailModal.js 的
    // loadPostDetailPanel（弹窗 / 整页路由 / 列表卡片预取共用同一 loader）。
    // 守卫改验「入口用 loader 工厂 + loader 里有主件的动态 import」——
    // 要守的懒加载语义不变，只是 import 的位置换成了单源。
    loaderFile: 'src/composables/usePostDetailModal.js',
  },
  {
    name: 'DataManagement',
    path: 'src/views/DataManagement/index.vue',
    mainFile: 'DataAdmin.vue',
    mainVar: 'DataAdmin',
  },
];

function readEntryFile(relativePath) {
  const fullPath = resolve(projectRoot, relativePath);
  return readFileSync(fullPath, 'utf-8');
}

function extractTemplate(content) {
  // Greedy match to handle nested <template #default> / <template #fallback> inside <Suspense>
  const match = content.match(/<template>([\s\S]*)<\/template>/);
  return match ? match[1].trim() : '';
}

function extractScriptSetup(content) {
  const match = content.match(/<script setup>([\s\S]*?)<\/script>/);
  return match ? match[1].trim() : '';
}

describe('async wrapper attrs pass-through', () => {
  entries.forEach((entry) => {
    const isAsync = entry.async !== false;

    describe(`${entry.name} (${entry.path})`, () => {
      const content = readEntryFile(entry.path);
      const template = extractTemplate(content);
      const script = extractScriptSetup(content);

      it('使用异步组件工厂做懒加载（createPanelAsync 或 defineAsyncComponent）', () => {
        if (!isAsync) return;
        // 2026-10-13 单源化：裸 defineAsyncComponent 已清零（24→0），本仓库统一走
        // createPanelAsync 工厂。断言「两个工厂之一被**调用**」而不是删掉这条 ——
        // 要守住的语义是「入口是异步懒加载，不是静态 import 一个大组件」
        // （后者会让首屏 JS 体积失控）。带 `(` 是为了要求真的调用，不是只 import 名字。
        expect(script).toMatch(/createPanelAsync\s*\(|defineAsyncComponent\s*\(/);
      });

      it(`imports ${entry.mainFile} via dynamic import`, () => {
        if (!isAsync) return;
        const escapedFile = entry.mainFile.replace(/\./g, '\\.');
        if (entry.loaderFile) {
          // loader 单源形态：入口文件不再直接写 import('./Main.vue')，
          // 动态 import 落在 loader 里（可带 @/ 别名前缀）。loader 里找不到 = 单源被拆散
          expect(readEntryFile(entry.loaderFile)).toMatch(
            new RegExp(`import\\(['"]@/[^'"]*/${escapedFile}['"]\\)`),
          );
          return;
        }
        const importPattern = new RegExp(`import\\(['"]\\.\\/${escapedFile}['"]\\)`);
        expect(script).toMatch(importPattern);
      });

      it('wraps the main component in <Suspense>', () => {
        if (!isAsync) return;
        expect(template).toMatch(/<Suspense>/);
        expect(template).toMatch(/<\/Suspense>/);
      });

      it('renders the main component inside <Suspense>', () => {
        if (!isAsync) return;
        const suspenseContent = template.match(/<Suspense>([\s\S]*?)<\/Suspense>/);
        expect(suspenseContent).not.toBeNull();
        const tagPattern = new RegExp(`<${entry.mainVar}[\\s/>]`);
        expect(suspenseContent[1]).toMatch(tagPattern);
      });

      it('has v-bind="$attrs" to pass through props and event listeners', () => {
        const attrsPattern = new RegExp(`<${entry.mainVar}\\s[^>]*v-bind="\\\\?\\$attrs"`);
        expect(template).toMatch(attrsPattern);
      });

      it('has main component inside <Suspense> default slot', () => {
        if (!isAsync) return;
        const suspenseMatch = template.match(/<Suspense>([\s\S]*?)<\/Suspense>/);
        const inner = suspenseMatch[1].trim();
        const tagPattern = new RegExp(`<${entry.mainVar}[\\s/>]`);
        expect(inner).toMatch(tagPattern);
      });
    });
  });

  describe('backup files do NOT have v-bind="$attrs" (discriminating power)', () => {
    it('_archive backup directory has been cleaned up', () => {
      const archivePath = resolve(projectRoot, 'src/views/_archive');
      expect(existsSync(archivePath)).toBe(false);
    });
  });

  describe('known consumers pass props/emits (regression guard)', () => {
    it('async-loaders.js loads ForumMain.vue directly (no double-wrap)', () => {
      const asyncLoaders = readEntryFile('src/views/user-center/UserSpace/async-loaders.js');
      expect(asyncLoaders).toMatch(/import\(['"]@\/views\/Forum\/ForumMain\.vue['"]\)/);
      expect(asyncLoaders).not.toMatch(/import\(['"]@\/views\/Forum\/index\.vue['"]\)/);
    });

    it('async-loaders.js no longer contains the dead BolekMain / AiChatSkeleton chain', () => {
      // 2026-12-22：AsyncBolek 族（bolekComponentLoader / preloadBolekComponent / AsyncBolekError）
      // 已实证为运行期死链并移除；AiChatSkeleton 唯一消费者就是它，一并删除。
      // 本守卫防止死链被重新引入（或旧版本误合回）。
      const asyncLoaders = readEntryFile('src/views/user-center/UserSpace/async-loaders.js');
      expect(asyncLoaders).not.toMatch(/BolekMain/);
      expect(asyncLoaders).not.toMatch(/AiChatSkeleton/);
      expect(asyncLoaders).not.toMatch(/AsyncBolek/);
      expect(asyncLoaders).not.toMatch(/preloadBolekComponent/);
      expect(
        existsSync(
          resolve(projectRoot, 'src/views/user-center/UserSpace/components/AiChatSkeleton.vue'),
        ),
      ).toBe(false);
    });

    it('Cloud+ 只经路由进入，UserSpace 侧不再有第二份异步包装', () => {
      // 2026-10-01（plans/022 §4.5）：Cloud+ 从「我」页分段撤下、收进设置里的单独入口
      // （点进独立页面），于是 async-loaders.js 里的 AsyncCloudPlus 成了零消费者死导出，已删。
      // 本守卫从原先的「包装必须直连 leaf」改成「不再存在第二份包装」：
      // 两份加载路径会让组件实例与预载时机分叉；而没人消费时它就是一坨死代码。
      // leaf 仍由路由侧的 Cloud+/index.vue 提供（那里是路由级 Suspense 壳，属正当包装）。
      const asyncLoaders = readEntryFile('src/views/user-center/UserSpace/async-loaders.js');
      expect(asyncLoaders).not.toMatch(/CloudPlusMain/);
      const routes = readEntryFile('src/router/routes/user-space.ts');
      expect(routes).toMatch(/Cloud\+\/index\.vue/);
    });
  });
});

describe('Cloud+ 入口：loader 一起 await，不再闪 cp-suspense 骨架（2026-12-22）', () => {
  const entryPath = 'src/views/user-center/Cloud+/index.vue';
  const routesPath = 'src/router/routes/user-space.ts';
  const entry = readEntryFile(entryPath);
  const routes = readEntryFile(routesPath);

  it('入口仍是异步懒加载工厂（createPanelAsync 调用）', () => {
    expect(entry).toMatch(/createPanelAsync\s*\(/);
  });

  it('路由 loader 把壳与 CloudPlusMain 一起 await（原子导航，屏停旧页）', () => {
    expect(routes).toContain('loadCloudPlusPage');
    expect(routes).toMatch(/import\(['"]\.\.\/\.\.\/views\/user-center\/Cloud\+\/index\.vue['"]\)/);
    expect(routes).toMatch(
      /import\(['"]\.\.\/\.\.\/views\/user-center\/Cloud\+\/CloudPlusMain\.vue['"]\)/,
    );
    expect(routes).toMatch(
      /Promise\.all\(\[[\s\S]{0,200}Cloud\+\/index\.vue[\s\S]{0,200}Cloud\+\/CloudPlusMain\.vue[\s\S]{0,60}\]\)/,
    );
  });

  it('入口模板不再包 <Suspense>（避免 cp-suspense 骨架闪一帧）', () => {
    const template = extractTemplate(entry);
    expect(template).not.toMatch(/<Suspense>/);
    expect(template).toMatch(/<CloudPlusMain v-bind="\$attrs" \/>/);
    expect(template).not.toContain('cp-suspense');
  });
});
