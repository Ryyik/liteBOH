import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { relative, resolve } from 'path';
import { execSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { visualizer } from 'rollup-plugin-visualizer';
import cssnano from 'cssnano';
import { resolveShellChunks } from './scripts/lib/shell-chunk-resolve.mjs';
import { collectInitialRouteChunks } from './scripts/lib/initial-route-preload.mjs';

// 年度回顾「代码提交更新」屏用的提交数：构建期从 git 历史烘焙成常量。
// SPA 运行时拿不到 git，故在 dev/build 启动时算一次并注入（每次部署自动增长）。
const BOH_COMMIT_COUNT = (() => {
  try {
    return (
      Number(
        execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
          .toString()
          .trim(),
      ) || 0
    );
  } catch {
    return 0;
  }
})();

// ============================================
// 版本指纹生成插件
// 单一数据源：根目录 VERSION 文件（语义版本，如 4.7.2）
// 构建时生成 version.json 并在 index.html 注入版本 meta
// - version: 语义版本（用户可见，如 4.7.2）
// - buildId: 构建指纹（commit+timestamp，内部比对，确保每次构建唯一）
// 运行时由 version-checker.js 独立拉取比对 buildId，绕过 SW 缓存死循环
// ============================================
function bohVersionPlugin() {
  let versionInfo = null;

  const buildVersionInfo = () => {
    if (versionInfo) return versionInfo;
    // 读取语义版本单一源（VERSION 文件）
    const APP_VERSION = readFileSync(resolve(__dirname, 'VERSION'), 'utf8').trim() || '0.0.0';
    let commitHash = 'unknown';
    try {
      commitHash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      /* 非 git 环境降级 */
    }
    const timestamp = Date.now();
    const buildTime = new Date(timestamp).toISOString();
    // 构建指纹：commit + 时间戳，确保每次构建唯一（同版本重新部署也能触发更新）
    const buildId = `${commitHash}-${timestamp}`;
    versionInfo = {
      version: APP_VERSION,
      buildId,
      commitHash,
      timestamp,
      buildTime,
    };
    return versionInfo;
  };

  return {
    name: 'boh-version-plugin',
    apply: 'build',
    buildStart() {
      buildVersionInfo();
    },
    transformIndexHtml(html) {
      const info = buildVersionInfo();
      // 在 </head> 前注入版本 meta：
      // - boh-version: 语义版本（用户可见展示）
      // - boh-build-id: 构建指纹（运行时比对基准）
      // - boh-build-time: 构建时间戳（调试参考）
      const metaTags = `    <meta name="boh-version" content="${info.version}" />\n    <meta name="boh-build-id" content="${info.buildId}" />\n    <meta name="boh-build-time" content="${info.timestamp}" />\n  </head>`;
      return html.replace(/\s*<\/head>/i, `\n${metaTags}`);
    },
    generateBundle() {
      const info = buildVersionInfo();
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(info, null, 2),
      });
    },
  };
}

// ============================================
// 首页链路 chunk 预取插件（2026-11-16）
// ============================================
// ## 问题（Phase 0 实测，见 docs/reports/2026-11/2026-11-16-首访性能诊断与解决方案.md）
//
// 入口那 18 个文件由 preload scanner 在 ~193 ms 一次性发出，但**首页路由 chunk
// 要等到挂载后（~1.75 s）Vue Router resolve 才被发现**（CSS 194 ms 发起 vs
// 首页 chunk 1753 ms 发起 —— 差 1.5 s）。它再带出静态依赖，串行排一轮，
// 首页主体到 3.2 s 才渲染出来。1.6 Mbps 下这一跳值 1.2–1.4 s。
//
// ## 做法
//
// 构建期算出首页 chunk 的**静态 import 闭包**（不含 dynamicImports 那层 —— 论坛流
// 是动态导入，会在首页渲染到它时才触发，本插件不越界去抢），把文件名清单写进
// `dist/boot.js` 的占位符；由 boot.js 在同步执行期按 `location.hash` 判断，
// 只有本次真的落在首页才插 modulepreload。
//
// ## 三条边界
//
// ① 只收 `.js`：CSS 交给 Vite 的 `__vitePreload` 在模块执行时按正确顺序插，
//    构建期抢先插 `<link rel=preload as=style>` 会和它抢顺序。
// ② 找不到首页 chunk 时**只 warn 不 fail**：产物结构变了（改了目录 / 换了入口）
//    不该让整个构建挂掉，但必须留痕，否则预取静默消失、没人发现。
// ③ 清单写进 boot.js 而不是 index.html：index.html 是全站唯一文档，写死等于
//    每个访问 /#/forum 的人也白下这一批。见 boot.js 第 0 段注释。
// ============================================
function bohInitialRoutePreloadPlugin() {
  const PLACEHOLDER = /\/\*__BOH_INITIAL_ROUTE_CHUNKS__\*\/\s*\[\]/;
  let chunkFiles = [];
  // 跟随 config.build.outDir：`vite build --outDir dist-check` 时也必须读写
  // dist-check/boot.js，否则占位符留在 dist-check、却把清单写进 dist/boot.js。
  let outDir = resolve('dist');
  let root = process.cwd();

  return {
    name: 'boh-initial-route-preload',
    apply: 'build',

    configResolved(config) {
      root = config.root || root;
      outDir = resolve(root, config.build?.outDir || 'dist');
    },

    generateBundle(_options, bundle) {
      // 纯计算在 scripts/lib/initial-route-preload.mjs，那里有单测守着两次静默失效
      const result = collectInitialRouteChunks(bundle);
      if (result.reason === 'no-home-chunk') {
        this.warn(
          '[boh-initial-route-preload] 产物里找不到 views/Home/index.vue 的 chunk，' +
            '本次不做首页预取（首访会多等一跳）。检查 Home 路由是否还在、或改名了。',
        );
        return;
      }
      chunkFiles = result.files;
    },

    closeBundle() {
      if (!chunkFiles.length) return;
      const bootPath = resolve(outDir, 'boot.js');
      const bootLabel = relative(root, bootPath) || bootPath;
      let src;
      try {
        src = readFileSync(bootPath, 'utf8');
      } catch {
        console.warn(`[boh-initial-route-preload] 读不到 ${bootLabel}，跳过注入`);
        return;
      }
      if (!PLACEHOLDER.test(src)) {
        // 占位符被 prettier 或人为改动后这里会走到：宁可留痕也不要静默失效
        console.warn(
          `[boh-initial-route-preload] ${bootLabel} 里找不到 __BOH_INITIAL_ROUTE_CHUNKS__ 占位符，` +
            '首页预取未生效。检查 public/boot.js 第 0 段是否被改写。',
        );
        return;
      }
      // 兜绝：Vue SFC 的 CSS 会以 `xxx.css_vue_type_style_…` 这种虚拟名出现在 imports 里，
      // 实际产物是 .css 而非 .js。写进清单就是一个必然 404 的 modulepreload
      // （控制台报错 + 白占一次连接），所以按磁盘实际存在与否过滤。
      const existing = chunkFiles.filter((f) => {
        try {
          return readFileSync(resolve(outDir, f)) && true;
        } catch {
          console.warn(`[boh-initial-route-preload] 清单里的 ${f} 不在产物中，已剔除`);
          return false;
        }
      });
      if (!existing.length) return;
      // base 是 './'：用相对路径，子路径部署也成立
      const list = existing.map((f) => `'./${f}'`).join(', ');
      writeFileSync(bootPath, src.replace(PLACEHOLDER, `[${list}]`), 'utf8');
      console.log(
        `[boh-initial-route-preload] 首页链路 ${existing.length} 个 chunk 已写入 ${bootLabel}`,
      );
    },
  };
}

// ============================================
// NSFW 模型裁剪插件（B1 补丁，修复 bundle 体积闸门）
// 业务仅加载 MobileNetV2（forum-image-moderation.js 默认模型），但 nsfwjs 的
// default_models.js 静态注册全部三个模型，rollup 会把 inception_v3（约 30MB）与
// mobilenet_v2_mid（约 5.7MB）的权重分片全量打进 dist，超出 check-bundle-size.sh
// 的 30MB 总体积闸门——dist 磁盘大小与是否被浏览器加载无关。
// 这里将两个未用模型的权重入口模块替换为空实现，使其权重分片不再产出；
// 运行时行为不变（这两个模型本就不会被加载）。
// 注意：若未来要启用 InceptionV3 / MobileNetV2Mid，需先移除此插件。
// ============================================
function nsfwjsTreeShakePlugin() {
  const VIRTUAL_ID = '\0nsfwjs-unused-model-stub';
  const UNUSED_MODEL_IMPORTS = /model_imports\/(inception_v3|mobilenet_v2_mid)\.js$/;
  return {
    name: 'nsfwjs-tree-shake',
    enforce: 'pre',
    resolveId(source) {
      if (UNUSED_MODEL_IMPORTS.test(source)) return VIRTUAL_ID;
      return null;
    },
    load(id) {
      if (id !== VIRTUAL_ID) return null;
      return 'export const modelJson = () => Promise.resolve({});\nexport const weightBundles = [];\n';
    },
  };
}

// ============================================
// 应用壳 chunk 名单（单一数据源）
// ============================================
// 这组名字同时被两个地方消费，必须保持一致：
//   1. workbox.globPatterns → 决定哪些 chunk 进 SW 预缓存
//   2. bohShellCssScopePlugin → 决定哪些 CSS 属于"壳样式"，从而留在预缓存里
// 漏一个的后果不对称：漏进 globPatterns 是弱网/离线整站白屏（ui-sanitize 踩过），
// 所以 scripts/check-shell-precache.mjs 会从产物反推并硬断言，不信任本名单。
const SHELL_CHUNKS = [
  'vue-vendor',
  'state-vendor',
  'auth-store',
  'ui-components',
  'supabase-vendor',
  'ui-icons',
  'vue-utils-vendor',
  // 2026-11-01：`ui-sanitize` 已移出本名单。它当初进名单（74a76038）是因为
  // dompurify 属于**入口静态依赖**，却被 manualChunks 单独拆成 chunk 而漏配
  // globPatterns —— 弱网/离线时应用壳缺模块、整站白屏。
  // 现在 dompurify 只被 Login / Newsroom 两个**懒加载路由**引用，
  // 不在入口静态 import 图里（check:shell-precache 的断言 B 从产物反推可证），
  // 留它只为让每个访客首次访问多下 11KB gzip。
  // ⚠️ 若将来入口又静态引用 dompurify，断言 B 会立刻变红，届时加回本名单即可。
  // 2026-10-19：入口 import 图新增的壳依赖（auth-store → auth-api、App 全局 AI 偏好、
  // 购物袋），缺一个弱网/离线就白屏 —— 由 check:shell-precache 从产物反推兜底。
  'useGlobalAiPreferences',
  'auth-api',
  'bag',
  // 2026-11-05：回答面改懒加载后，rollup 重排模块图，这四个原来被内联进 app.js
  // 的小模块被单独拆成 chunk（async-component 是 defineAsyncComponent 的宿主）。
  // 它们仍在入口静态 import 图里 ⇒ 必须预缓存，否则弱网/离线缺模块。
  'async-component',
  'motion-origin',
  'usePostDetailModal',
  'useKeyboardInset',
  // 2026-11-05：plans/038 P3 一次误入 —— 回答面（markdown + DOMPurify）被静态 import
  // 进 App 级 BohIsland，两个 chunk 回到入口图，check:shell-precache 断言 B 正确变红。
  // **修法不是把它们加进本名单，而是把回答面改回懒加载**（BohIsland.vue 用
  // defineAsyncComponent）：加进名单只是让白屏不白，首屏仍要多下 40KB，
  // frontend-performance 的反向断言也会拦住。名单保持不含它们。
  // 2026-11-23：8cc83e53「开屏期间不挂载导航栏」把 useHomeGate 引入 App.vue 的静态
  // import 图，rollup 顺势把它和 bottom-nav 各拆成独立 chunk，但没同步到本名单 ⇒
  // check:shell-precache 断言 B 报「壳依赖未进 SW 预缓存」。这两个是**真·壳依赖**
  //（导航栏开屏门控在 Vue mount 前就要判），与上面 BohIsland 那条的性质不同：那条
  // 该懒加载，这两条本来就该在壳里。补名单是正确修法。
  'useHomeGate',
  'bottom-nav',
  // 2026-11-26：UI Kit 阶段 1/2 的壳层接入把两个模块带进入口静态 import 图
  //（App.vue 静态引 BohToastHost → boh-toast-controller；设置沉浸态经 useSettingsChrome
  //  广播给 App 级导航判据）。rollup 把它们各拆成独立 chunk —— 缺预缓存时弱网/离线
  //  会「应用壳缺模块 → 整站白屏」。由 check:shell-precache 断言 B 实测报红后补入。
  'useSettingsChrome',
  'boh-toast-controller',
  // 2026-12-16：新鲜构建实测入口静态 import 已拆出这些壳依赖，漏配会让
  // check:shell-precache 报红（弱网/离线缺模块）。
  'route-prefetch',
  'BohModal',
  'GlassButton',
  'useBohMorphSurface',
  'useHomeCatBurst',
  'forum-viewport',
  'useBodyScrollLock',
  'useDialogFocusTrap',
  'GlassSurface',
  'useGlassControlTheme',
  'motion',
];
// 入口 chunk 的产物名由 entryFileNames 固定为 app-[hash].js
const SHELL_CHUNKS_WITH_ENTRY = ['app', ...SHELL_CHUNKS];

// ============================================
// 壳样式预缓存收窄（P0-1，2026-09-20 加载性能审计）
// ============================================
// 背景：原 globPatterns 直接写 'static/css/*.css'，把全部 102 个 CSS（raw 2975KB /
// gzip 535KB）都塞进 SW 预缓存。这是首屏（约 260KB gzip）的 3 倍，且其中约 100 个
// 与当前访客无关 —— 匿名访客访问首页也会下载并落盘"DataAdmin.css"（89KB gzip，
// 仅管理员使用）。实测首次访问总流量因此达到 1372KB。
//
// 但"全量预缓存 CSS"同时承担着第二个职责：保证任意路由在弱网/离线切换时样式在本地。
// 所以这里不是简单删名单，而是按重要性分层：
//
//   壳样式（本插件放行）→ 留在预缓存。它是硬保证：SW 的 NavigationRoute 会把
//     index.html 离线交给浏览器，若它引用的 <link rel=stylesheet> 没进预缓存，
//     离线首屏就是"有 HTML、无样式"——这是绝对不能出现的状态。
//   路由样式 → 移出预缓存，改由 runtimeCaching 的 /static/css/ CacheFirst 兜底。
//     带 hash 的文件名内容不可变，一旦用户访问过某路由，其 CSS 就永久本地化。
//     这与现有设计一致：路由 JS chunk 本来就不在预缓存里，离线切到未访问过的
//     路由本来就不成立（router.onError 已覆盖该场景）。
//
// 实现方式：globPatterns 仍然保留 'static/css/*.css' 做"发现"，再由
// manifestTransforms 按允许清单过滤。之所以要过滤而不是直接写 glob，是因为产物里
// 路由 CSS 与入口 CSS 同样叫 "index-<hash>.css"，用 glob 无法区分二者。
//
// ⚠️ 本插件算出的允许清单若为空，transform 会 fail-safe 保留全部 CSS（宁可多缓存，
//    也不能让壳样式掉出预缓存）。该退化由 check:shell-precache 的断言 A 兜底。
const shellCssAllowScope = new Set();

function bohShellCssScopePlugin() {
  return {
    name: 'boh-shell-css-scope',
    apply: 'build',
    // generateBundle 早于 vite-plugin-pwa 的 generateSW，故此处算出的清单一定就绪
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((item) => item.type === 'chunk');
      // 归宿判定与告警分级见 scripts/lib/shell-chunk-resolve.mjs —— 那里抽成纯函数
      // 是为了让四个分支（独立成 chunk / 并入壳 chunk / 并入非壳 chunk / 彻底没有）
      // 都能被单测逐个反证。伪警报的代价不只是噪音：它会诱导人去删 SHELL_CHUNKS 里的
      // 名字，而删掉之后 macOS 构建里这些模块又独立成 chunk、漏进 globPatterns → 真白屏。
      const { shellJs, messages } = resolveShellChunks({ chunks, shellChunks: SHELL_CHUNKS });
      for (const { level, text } of messages) {
        if (level === 'warn') this.warn(text);
        else this.info(text);
      }

      const allow = new Set();
      for (const chunk of chunks) {
        const base = chunk.fileName.split('/').pop();
        /* 入口 chunk（app-*.js）的 CSS 同样是壳样式：它承载 main.js 的全局 import。
           ⚠️ 只按 SHELL_CHUNKS 的 importedCss 收集会漏掉「被 Vite 拆成独立样式表」
           的那些（如 motion.css：main.js 直接 import ⇒ 生成单独的 <link>），
           离线首屏就「有 HTML 无样式」。2026-11-26 check:shell-precache 断言 A
           实测报红后补上入口 chunk 这一路来源。 */
        const isEntryChunk = /^app-.*\.js$/.test(base);
        /* ⚠️ 2026-12-24：原「纯 CSS chunk（!code && !isDynamicEntry）」放行条件已移除。
           Vite 还会把「多个懒加载路由共享的纯 CSS」产出成 isDynamicEntry=false 的伪
           chunk —— 实测 settings-glass-*.css 由两个懒加载设置页共享，只看「代码为空 +
           非动态入口」会把它误收进壳预缓存，触发 check:shell-precache「非壳 CSS」WARN。
           壳样式由下面两条来源保证：shellJs/入口 chunk 的 importedCss（含被拆成独立
           样式表的 motion.css 这类静态 import），以及 index.html 实际引用的样式表；
           其余纯 CSS chunk 交给运行时 /static/css/ 的 CacheFirst 兜底。 */
        if (!shellJs.has(base) && !isEntryChunk) continue;
        const importedCss = chunk.viteMetadata?.importedCss;
        if (importedCss) for (const href of importedCss) allow.add(href.split('/').pop());
      }
      // 第二来源：index.html 实际引用的样式表。与 check:shell-precache 的断言 A
      // 同源，取并集可防止 viteMetadata 在某次升级后改形状导致清单静默变空。
      const html = bundle['index.html'];
      if (html && typeof html.source === 'string') {
        for (const m of html.source.matchAll(
          /<link[^>]*rel="stylesheet"[^>]*href="\.\/static\/css\/([^"]+)"/g,
        )) {
          allow.add(m[1]);
        }
      }

      shellCssAllowScope.clear();
      for (const name of allow) shellCssAllowScope.add(name);
      console.log(
        `[boh-shell-css-scope] 壳样式允许清单 ${shellCssAllowScope.size} 个：${[...shellCssAllowScope].join(', ') || '(空)'}`,
      );
    },
  };
}

// ============================================
// push-sw 内联插件
//
// 背景：Web Push 的 push / notificationclick 处理器只能经 workbox 的
// `importScripts: ['push-sw.js']` 注入（generateSW 不给写自定义 SW 代码）。
// 但 importScripts 是**运行时拉取**：受 /push-sw.js 的 HTTP 缓存支配（线上实测
// `max-age=14400` ⇒ 改了推送逻辑最多滞后 4 小时生效），而且它不参与 SW 更新判定
// （浏览器只比对 sw.js 的字节，sw.js 不变就永不重装）。
//
// 做法：构建收尾把 sw.js 里那行 `importScripts("push-sw.js")` 原地替换成文件内容
// （IIFE 包裹，避免与 workbox 的顶层标识符撞名）。内联后推送逻辑成为 sw.js 的
// 一部分 ⇒ 改它必然让 sw.js 字节变化 ⇒ 正常触发 SW 更新，也彻底绕开 HTTP 缓存。
//
// ⚠️ public/push-sw.js 文件本身**必须保留**：已装在用户机器上的旧 sw.js 仍会
//    importScripts 它，删掉就是 404 + 整个 SW 装不上（PWA 直接失效）。
// ============================================
function bohInlinePushSwPlugin() {
  let outDir = resolve('dist');
  let root = process.cwd();
  return {
    name: 'boh-inline-push-sw',
    apply: 'build',
    // enforce: 'post' ⇒ closeBundle 排在 vite-plugin-pwa（normal）之后，
    // 此时 sw.js 已落盘
    enforce: 'post',
    configResolved(config) {
      root = config.root || root;
      outDir = resolve(root, config.build?.outDir || 'dist');
    },
    async closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      let sw = null;
      // vite-plugin-pwa 在 closeBundle 阶段写 sw.js，给一点落盘余量
      for (let attempt = 0; attempt < 10 && sw === null; attempt += 1) {
        try {
          sw = readFileSync(swPath, 'utf-8');
        } catch {
          await new Promise((done) => setTimeout(done, 100));
        }
      }
      // 某些构建不产出 SW（如仅做类型检查）——跳过，不算失败
      if (sw === null) return;
      // 幂等：同一份产物重复处理时直接退出
      if (sw.includes('BOH-PUSH-INLINE')) return;

      const pushSwPath = resolve(root, 'public/push-sw.js');
      const pushSw = readFileSync(pushSwPath, 'utf-8');
      // ⚠️ 不要加分号：importScripts 在 sw.js 里处于 workbox 的**逗号表达式**中
      //    （`function(s){"use strict";importScripts("push-sw.js"),self.skipWaiting(),…`），
      //    加 `;` 会把后面那串 `,self.skipWaiting()` 变成语法错误。
      //    替换文本本身必须是一个「表达式」，前后都不带分号。
      const inlined =
        '/* BOH-PUSH-INLINE: 由 vite.config.js 从 public/push-sw.js 内联，勿手工编辑 */' +
        `(function(){\n${pushSw}\n})()`;

      const patterns = [
        'importScripts("push-sw.js")',
        "importScripts('push-sw.js')",
        'importScripts("/push-sw.js")',
        "importScripts('/push-sw.js')",
      ];
      const hit = patterns.find((p) => sw.includes(p));
      if (!hit) {
        // 刻意让构建失败：静默跳过等于悄悄退回「4 小时滞后」的旧行为，
        // 而这条滞后只在用户报「推送改了没生效」时才会被发现。
        throw new Error(
          '[boh-inline-push-sw] sw.js 里找不到 importScripts("push-sw.js") —— ' +
            'workbox 的 importScripts 选项可能已变更，请核对 VitePWA 配置后再构建。',
        );
      }

      const next = sw.replace(hit, inlined);
      // 内联后必须语法合法：sw.js 一旦解析失败，整个 Service Worker 装不上
      // （离线全白 + 推送失效），而这种故障在 CI 里只能靠构建期发现。
      // new Function 只做语法解析、不执行，适合当这道自检。
      try {
        new Function(next);
      } catch (err) {
        throw new Error(`[boh-inline-push-sw] 内联后 sw.js 语法错误：${err.message}`);
      }

      writeFileSync(swPath, next, 'utf-8');
      console.log(
        `[boh-inline-push-sw] push-sw.js 已内联进 sw.js（${pushSw.length} 字节）` +
          '⇒ 推送逻辑改版随版本即时生效，不再受 HTTP 缓存滞后',
      );
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // 设置基础路径，使用相对路径 './' 以支持 Hash 路由和任意部署路径
  base: './',

  // 构建期常量注入（年度回顾提交数，见文件顶部 BOH_COMMIT_COUNT）
  define: {
    __BOH_COMMIT_COUNT__: JSON.stringify(BOH_COMMIT_COUNT),
  },

  /* 液态玻璃实验（dev-only）：原版 liquid-glass 的 glass-layer.tsx 用 React 19 的
     automatic JSX（不 import React，只 import hooks）。只影响 .ts/.tsx 的 JSX 转换，
     不碰 .vue；生产构建里 .tsx 只经动态 import 且被 import.meta.env.DEV 挡住，零影响。 */
  esbuild: { jsx: 'automatic' },

  plugins: [
    nsfwjsTreeShakePlugin(),
    bohShellCssScopePlugin(),
    // 首页链路预取：只读产物里已生成的 chunk 图，与插件顺序无关
    bohInitialRoutePreloadPlugin(),
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag === 'altcha-widget',
        },
      },
    }),
    // Tailwind v4：只为官方 React 岛供 utility 层（不引 preflight、source(none)）。
    // 配置与取舍见 src/styles/common/island-glass.css。
    tailwindcss(),
    bohVersionPlugin(),
    // 构建产物可视化分析（生成 stats.html，仅 ANALYZE 环境变量开启时加载）
    ...(process.env.ANALYZE
      ? [
          visualizer({
            open: false,
            gzipSize: true,
            brotliSize: true,
            filename: 'stats.html',
          }),
        ]
      : []),
    // PWA Service Worker（静态资源预缓存 + 运行时缓存）
    VitePWA({
      // 确保使用 generateSW 策略自动生成 sw.js
      strategies: 'generateSW',
      // 由 main.js 以 updateViaCache: 'none' 注册，不能让 CDN 的旧 sw.js
      // 延迟数小时才被浏览器检查到更新。
      injectRegister: false,
      // Service Worker 文件名（确保生成到 dist 根目录）
      filename: 'sw.js',
      /* PWA manifest 里的图标不再进 SW 预缓存（2026-11-14，性能勘察 §5 P1-3）。
       *
       * 默认行为是把 manifest.icons 列出的 public 文件也塞进 precache —— 实测 4 张图标
       * （3 张 512 + 1 张 192）共 36.2 KiB：icon-512 12.1 + maskable 11.5 +
       * monochrome 6.4 + icon-192 6.2。它们**只在系统「添加到主屏 / 安装」时才被读取**，
       * 跟首屏渲染一点关系都没有，却在 SW 安装阶段和首屏那张 LCP 图抢同一条带宽。
       *
       * 代价（明确接受）：离线状态下点「安装」会因为取不到图标而失败。安装动作本身
       * 发生在有网的页面上，这个组合基本不成立。
       * 图标没进预缓存 → 由下面 runtimeCaching 的 /icons/ CacheFirst 兜着，
       * 装过一次之后同样本地化。 */
      includeManifestIcons: false,
      // 启用开发环境 SW（用于调试，生产环境自动禁用）
      devOptions: {
        enabled: false, // 开发环境禁用 SW，避免干扰调试
      },
      workbox: {
        // 预缓存文件大小上限（4MB，避免大文件静默跳过）
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // ⚠️ 这里的 JS 名单必须覆盖「入口 app-*.js 的全部静态 import（应用壳）」。
        // 名单由 SHELL_CHUNKS 常量统一生成（见文件顶部），漏一个的后果是
        // 弱网/离线时应用壳缺模块、整站白屏（连导航栏都没有）——ui-sanitize 就曾因
        // 后加入 manualChunks 而未同步到此名单。改动 manualChunks 后请核对 SHELL_CHUNKS。
        //
        // CSS 仍然写 'static/css/*.css' 作为"发现"入口：路由 CSS 与入口 CSS 在产物里
        // 同名（都是 index-<hash>.css），glob 无法区分，所以真正的收窄放在
        // manifestTransforms 里按壳样式允许清单过滤（见 bohShellCssScopePlugin）。
        globPatterns: [
          'index.html',
          // 首屏启动脚本（原 index.html 内联 4 段的宿主，2026-11-05 外置）。
          // ⚠️ 它不在 static/js/ 下，上面那条壳 chunk 的 glob 匹配不到 ——
          // 漏掉它的后果是**弱网/离线时主题不生效（暗色用户白闪）+ 骨架超时兜底失效**，
          // 而且不会报错。2026-11-05 实测：不加这条时产物 sw.js 清单里查不到 boot.js，
          // 而 check:shell-precache 当时也没覆盖到它（它只从 app-*.js 的 import 图反推）。
          // 该门禁现已补上「index.html 直接引用的本地脚本必须在预缓存里」这条断言。
          'boot.js',
          `static/js/{${SHELL_CHUNKS_WITH_ENTRY.join(',')}}-*.js`,
          'static/css/*.css',
          // 无自托管字体（首屏走系统字体栈，见 index.html），故不列 static/fonts——
          // 列了会匹配 0 文件，workbox 每次构建都吐一条 warning，掩盖真正的不匹配。
        ],
        // ============================================
        // 收窄预缓存的 CSS：只保留壳样式（P0-1）
        // ============================================
        // 被删掉的路由 CSS 由下面的 /static/css/ CacheFirst 兜底，两者是一对，
        // 不可只改一处。删除清单由 bohShellCssScopePlugin 在 generateBundle 阶段算出。
        // 契约（workbox-build/lib/transform-manifest.js）：入参是 {url,revision,size} 数组，
        // 必须返回 { manifest, warnings }。
        manifestTransforms: [
          (entries) => {
            // fail-safe：清单为空说明插件没跑或产物结构变了。此时宁可不收窄
            // （退回旧的全量行为），也不能让壳样式掉出预缓存。
            if (shellCssAllowScope.size === 0) {
              console.warn(
                '[boh-precache] 壳样式允许清单为空，已跳过 CSS 收窄（fail-safe，保留全部 CSS）',
              );
              return { manifest: entries, warnings: ['壳样式允许清单为空，CSS 收窄已跳过'] };
            }
            const kept = [];
            let dropped = 0;
            let droppedBytes = 0;
            for (const entry of entries) {
              const isCss = /(^|\/)static\/css\/[^/]+\.css$/.test(entry.url);
              if (isCss && !shellCssAllowScope.has(entry.url.split('/').pop())) {
                dropped += 1;
                droppedBytes += entry.size || 0;
                continue;
              }
              kept.push(entry);
            }
            const keptCss = kept.filter((e) => /\.css$/.test(e.url)).length;
            console.log(
              `[boh-precache] CSS 收窄完成：保留 ${keptCss} 个，移出预缓存 ${dropped} 个（raw ${(droppedBytes / 1024).toFixed(0)}KB）` +
                `→ 转由运行时 /static/css/ CacheFirst 兜底`,
            );
            return { manifest: kept, warnings: [] };
          },
        ],
        cleanupOutdatedCaches: true,
        // 强制更新：新 Service Worker 立即激活，不等待旧页面关闭
        skipWaiting: true,
        clientsClaim: true,
        // Web Push 的 push / notificationclick 处理器。
        //
        // generateSW 策略不给写自定义 SW 代码，importScripts 是唯一的注入入口：
        // 生成器会在 sw.js 顶部加一行 importScripts('/push-sw.js')，浏览器安装
        // SW 时按普通请求拉取该文件（所以它的缓存策略在 public/_headers 里单独钉住）。
        //
        // ⚠️ 这份文件同时是「删不得」的：删掉 public/push-sw.js 后线上 sw.js 会
        //    importScripts 到一个 404，整个 SW 装不上 → PWA 直接失效（离线全白）。
        //    要下线推送请改成空文件，不要删除。
        //
        // ⚠️ **构建期已改为内联**（见本文件下方 inlinePushSw 插件）：push-sw.js 的正文
        //    会被塞进 sw.js 里替换掉这行 importScripts，只留一个 BOH-PUSH-INLINE 标记。
        //    ⇒ 改 push-sw.js 之后 **sw.js 的字节必然变化**，浏览器据此判定有新 SW 并重装，
        //    不需要再额外「让 sw.js 也产生一次变化」。
        //    （2026-11-01 之前这里是运行时 importScripts，那时才需要手工制造 sw.js 差异；
        //    这段说明当时是对的，内联上线后已反转，别再照旧描述去改。）
        importScripts: ['push-sw.js'],
        // 运行时缓存策略
        runtimeCaching: [
          {
            /* PWA 图标的归宿（2026-11-14）。它们被 `includeManifestIcons: false`
               移出了预缓存，必须在运行时有一条规则接住 —— 装过一次之后就本地化，
               不再每次「添加到主屏」都重下 36 KiB。
               ⚠️ 只匹配 public/icons/（应用图标目录）；头像框等 public 下的其他图不落这里。 */
            urlPattern: /\/icons\/[^/]+\.(?:png|svg|jpe?g|webp)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'app-icons',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // P0-1：路由 CSS 的兜底。壳样式进了预缓存，其余约 100 个路由 CSS 被
            // manifestTransforms 移出了预缓存 —— 它们必须在这里有归宿，否则弱网/离线
            // 切到该路由会「有 HTML 无样式」。带 hash 的文件名内容不可变 → CacheFirst。
            // 用户访问过的路由，其 CSS 从此永久本地化（二次访问零请求）。
            // ⚠️ 本条与 manifestTransforms 的 CSS 收窄是一对，任一方被删都会破坏
            //    样式安全；scripts/check-shell-precache.mjs 的断言 C 会拦住这种改动。
            urlPattern: /\/static\/css\/[^/]+\.css$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'route-css',
              // 全部 CSS 共 102 个，留出余量以免跨版本残留把在用条目挤掉
              expiration: { maxEntries: 140, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // P2-8（perf 报告 §6.3）：/static/images/* 此前既不在 precache 也没有
            // runtime 规则，线上又只拿 max-age=14400（GitHub Pages 不吃 _headers）——
            // 10.3MB 本地图每次跨会话都真下载。文件名带内容 hash（不可变）→ CacheFirst。
            // ⚠️ 只匹配打包产物；public/ 下的非 hash 静态图（avatars/frames 等）不落这里。
            urlPattern: /\/static\/images\/[^/]+\.(?:webp|png|jpe?g|gif|svg|avif)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'static-images',
              // 209 张 / 10.3MB（2026-09-29 实测），maxEntries 留出跨版本淘汰余量
              expiration: { maxEntries: 260, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // M-5 修复：仅缓存 Supabase Storage 公开对象（图片等），
            // /auth/v1/ 和 /rest/v1/ 完全不缓存，防止跨用户数据泄露。
            urlPattern: /^https:\/\/.*\.supabase\.co\/storage\/v1\/object\/public\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'supabase-storage-public',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            /* 云图 LQIP 占位图（2026-09-27）：CacheFirst，几乎是永久本地资源。
               它是每张帖子图自己的 32×24 模糊版（由 Cloudinary 按 publicId 实时生成），
               单张几百字节 —— 但它恰恰是「主图到达之前」用户唯一看得见的东西，
               弱网下它晚到几秒，用户看到的就是「一直转圈 + 空白」，判成图片加载失败。
               这里让它一次之后就再也不走网络；配合 feed.css 的 3.2s 撤转圈兜底，
               把「看起来坏了」这条路径彻底堵死。
               ⚠️ 用 e_blur 特征匹配（不写死尺寸/质量），以后调 LQIP 参数不用动这里。 */
            urlPattern: /\/image\/upload\/[^/]*e_blur:\d+[^/]*\//i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'cloudinary-lqip',
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            /* 云图正文图（列表缩略 / 详情原图）（2026-09-27）：StaleWhileRevalidate。
               用 CacheFirst 的风险是「同 publicId 覆盖上传后长期显示旧图」，
               所以这里取「先用缓存秒显、后台静默更新」的折中：
               · 刷新页面 → 图立刻从本地出现，不再经历「空白 + 转圈」；
               · 内容若变过，下一次请求就会把新图换进来，最终一致。 */
            urlPattern: /\/image\/upload\//i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'cloudinary-media',
              // 单张 720×540 webp 约 30~60KB，400 张 ≈ 20MB 上限
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Cloudinary 图片：Stale-While-Revalidate
            urlPattern: /^https:\/\/(cdn\.blockofhome\.cn|res\.cloudinary\.com)\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'images-cloudinary',
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            // B2：NSFW 检测模型链缓存。权重 + tfjs/nsfwjs 运行时 chunk 均为 hash 文件名
            // （内容不可变），CacheFirst 永久缓存后二次会话零下载，SW 重装也不重复拉取
            urlPattern: /\/static\/js\/(tfjs-vendor|nsfw-vendor|nsfw-weights)-[A-Za-z0-9_-]+\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nsfw-model-vendor',
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // 2026-10-29：自托管模型资产（model.json + 权重 .bin）。
            // 走 CacheFirst 的原因与上面那条不同 —— 这两个文件名**没有 hash**（tf 按
            // model.json 所在目录解析 paths，改名会破坏配对），所以「内容不变」不是靠
            // URL 保证的，而是靠它只在 nsfwjs 升级时重新生成。
            // 万一升级后旧缓存错配（新 model.json + 旧 .bin），tf 解码时会因字节长度
            // 不匹配抛错 ⇒ forum-image-moderation.js 自动退回 JS 包路径，不会静默出错。
            urlPattern: /\/models\/nsfw\/.+\.(bin|json)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nsfw-model-assets',
              expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      // ⚠️ 图标必须走 scripts/generate-app-icons.mjs 的产物，不要再指向 favicon.png：
      // 那是 1024×1024 的透明底方图，图形本体只占中间 768×896，
      // 声明成 192/512 属于谎报尺寸（桌面图标发虚），直接当 maskable 用
      // 还会被系统裁圆切掉苹果的梗和底部。
      manifest: {
        // id 用于在浏览器/系统里唯一标识这个已安装应用，改它会变成另一个应用
        id: '/',
        name: 'Block of Home',
        short_name: 'BOH',
        description: 'Block of Home - 你的家居灵感社区',
        lang: 'zh-CN',
        dir: 'ltr',
        start_url: './',
        scope: './',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        theme_color: '#79a947',
        background_color: '#ffffff',
        categories: ['social', 'lifestyle'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/icon-monochrome-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'monochrome',
          },
        ],
        // 长按桌面图标弹出的快捷入口。hash 路由，所以是 /#/xxx。
        shortcuts: [
          {
            name: '论坛',
            short_name: '论坛',
            url: '/#/forum',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: '活动',
            short_name: '活动',
            url: '/#/activities-wall',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: '消息',
            short_name: '消息',
            url: '/#/user-space/messages',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
    }),
    // 必须排在 VitePWA 之后：closeBundle 按插件顺序执行，此时 sw.js 已生成
    bohInlinePushSwPlugin(),
  ],

  // CSS 后处理：压缩（Tailwind v4 已内置 autoprefixer）
  css: {
    postcss: {
      plugins: [cssnano({ preset: 'default' })],
    },
  },

  // 路径别名配置
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@components': resolve(__dirname, 'src/components'),
      '@views': resolve(__dirname, 'src/views'),
      '@data': resolve(__dirname, 'src/data'),
      '@utils': resolve(__dirname, 'src/utils'),
      '@styles': resolve(__dirname, 'src/styles'),
      // node-fetch 只出现在 tfjs 的 Node 平台分支（`importFetch: () => require('node-fetch')`），
      // 浏览器永不执行，但它一被解析就进 lib/index.mjs 的 `import https from 'https'`
      // → 浏览器端没有 https 这个包，Vite 抛「Failed to resolve entry for package "https"」
      //   并弹整页报错遮罩（点击全被吃掉），那一次加载失败还会拖死 tfjs chunk（图片审核不可用）。
      // 指到空实现：解析不再进入 node-fetch 包，浏览器侧行为不变（详见 scripts/shims/node-fetch.browser.js）。
      'node-fetch': resolve(__dirname, 'scripts/shims/node-fetch.browser.js'),
    },
  },

  // 构建配置
  build: {
    // 指定输出目录
    outDir: 'dist',
    // 指定静态资源目录
    assetsDir: 'static',
    // 提高 chunk 大小警告阈值（与 check-bundle-size.sh 保持一致）
    chunkSizeWarningLimit: 600,
    // 代码分割
    rollupOptions: {
      output: {
        // 优化 chunk 文件名
        chunkFileNames: 'static/js/[name]-[hash].js',
        entryFileNames: 'static/js/app-[hash].js',
        // 优化长期缓存
        assetFileNames: (assetInfo) => {
          const name = assetInfo.name || '';
          const ext = name.split('.').pop();
          let extType = ext;

          if (/^(mp4|webm|ogg|mp3|wav|flac|aac)$/.test(extType)) {
            extType = 'media';
          } else if (/^(png|jpe?g|gif|svg|ico|webp)$/.test(extType)) {
            extType = 'images';
          } else if (/^(woff2?|eot|ttf|otf)$/.test(extType)) {
            extType = 'fonts';
          } else if (/^(css)$/.test(extType)) {
            extType = 'css';
          }
          return `static/${extType}/[name]-[hash].[ext]`;
        },
        // 代码分割
        manualChunks(id) {
          // ============================================
          // 文档处理库（拆分为多个 chunk，避免单 chunk 超过 800KB）
          // ============================================
          // docx 库独立（约 500KB+）
          if (id.includes('node_modules/docx')) return 'docx-vendor';
          // mammoth 库独立（约 200KB+）
          if (id.includes('node_modules/mammoth')) return 'mammoth-vendor';
          // jszip + xmlbuilder + @xmldoc 等辅助库
          if (id.includes('node_modules/jszip')) return 'doc-utils-vendor';
          if (id.includes('node_modules/xmlbuilder')) return 'doc-utils-vendor';
          if (id.includes('node_modules/@xmldom/xmldom')) return 'doc-utils-vendor';
          if (id.includes('node_modules/bluebird')) return 'doc-utils-vendor';
          if (id.includes('node_modules/underscore')) return 'doc-utils-vendor';
          if (id.includes('node_modules/dingbat-to-unicode')) return 'doc-utils-vendor';

          // ============================================
          // 状态管理（首屏必需，但独立缓存）
          // ============================================
          if (id.includes('node_modules/pinia')) return 'state-vendor';
          if (id.includes('node_modules/pinia-plugin-persistedstate')) return 'state-vendor';

          // ============================================
          // Vue 工具库（多页面使用）
          // ============================================
          if (id.includes('node_modules/@vueuse/core')) return 'vue-utils-vendor';
          if (id.includes('node_modules/@vueuse/shared')) return 'vue-utils-vendor';
          if (id.includes('node_modules/@vueuse/motion')) return 'vue-utils-vendor';

          // ============================================
          // Markdown 和代码高亮（Bolek/论坛使用）
          // ============================================
          if (id.includes('node_modules/marked')) return 'markdown-vendor';
          if (id.includes('node_modules/highlight.js')) return 'markdown-vendor';

          // ============================================
          // 图片处理库（特定功能使用）
          // ============================================
          if (id.includes('node_modules/html2canvas')) return 'image-processing-vendor';
          if (id.includes('node_modules/file-saver')) return 'image-processing-vendor';
          // canvas-confetti（庆祝动画，特定功能使用）
          if (id.includes('node_modules/canvas-confetti')) return 'confetti-vendor';
          // 图片压缩库（特定功能使用）
          if (id.includes('node_modules/browser-image-compression'))
            return 'image-compression-vendor';
          // 图片裁剪库（头像裁剪使用）
          if (id.includes('node_modules/vue-advanced-cropper')) return 'cropper-vendor';

          // ============================================
          // NSFW 检测模型链（模型本地化 B1/B2）
          // tfjs 运行时 / nsfwjs 运行时 / 包内权重脚本（UMD，由 nsfwjs 动态 import）
          // 只固定 MobileNetV2 权重 chunk 名（默认模型）；inception_v3 / mobilenet_v2_mid
          // 的权重入口已被 nsfwjsTreeShakePlugin 替换为空实现，不会产出任何 chunk
          // ============================================
          if (id.includes('nsfwjs/dist/models/mobilenet_v2/')) return 'nsfw-weights';
          if (id.includes('node_modules/nsfwjs')) return 'nsfw-vendor';
          if (id.includes('node_modules/@tensorflow')) return 'tfjs-vendor';

          // ============================================
          // 已有的命名 chunk
          // ============================================
          if (id.includes('node_modules/pptxgenjs')) return 'ppt-vendor';
          if (
            id.includes('node_modules/vue/') ||
            id.includes('node_modules/vue-router/') ||
            id.includes('node_modules/@vue/')
          )
            return 'vue-vendor';
          if (id.includes('node_modules/@supabase/supabase-js')) return 'supabase-vendor';
          if (id.includes('node_modules/lucide-vue-next')) return 'ui-icons';
          if (id.includes('node_modules/dompurify')) return 'ui-sanitize';
          // 搜索岛**必须先于**下面的 UnifiedNavbar 通配规则处理：它由 useGlobalSearch
          // 动态 import（懒加载），若被通配规则卷进 ui-components，首屏体积一分不减。
          // 返回 null ⇒ 不参与手动分组，交给 Vite 按动态 import 边界拆成独立 chunk。
          //
          // ⚠️ 匹配必须用 `includes('/UnifiedNavbar/X.vue')`，**不能**用 `endsWith('.vue')`：
          //    SFC 的样式子模块 id 形如 `X.vue?vue&type=style&index=0&scoped=…&lang.css`，
          //    `endsWith('.vue')` 匹配不到它 ⇒ 样式模块落进下面的通配规则被塞回
          //    ui-components ⇒ JS 拆出去了、CSS 还留在首屏壳里（2026-11-01 实测：
          //    share-island 27 处 / cdi- 66 处仍留在 ui-components.css，白拆一半）。
          //    下面的正则对脚本模块和样式模块都命中，两者才会去同一个 chunk。
          //
          // 只被懒加载路由页引用的岛，同样不要卷进首屏壳 chunk：
          //   ShareIsland            ← ForumMain
          //   ContentDetailIsland    ← Newsroom / ActivitiesList
          //   NotificationSuggestIsland ← UserSpaceMain
          // 它们跟随引用方 chunk，首屏少背这几份模板与样式；进这些页时才多一次请求。
          // ⚠️ 新增岛时先确认它是否被 UnifiedNavbar/index.vue 或首屏 composable 静态引用，
          //    是则**不要**加进这里（否则首屏会多一次往返）。
          if (
            /\/UnifiedNavbar\/(GlobalSearchIsland|ShareIsland|ContentDetailIsland|NotificationSuggestIsland)\.vue/.test(
              id,
            )
          ) {
            return null;
          }
          if (id.includes('src/components/UnifiedNavbar')) return 'ui-components';
          if (id.includes('src/stores/auth.ts')) return 'auth-store';
          if (id.includes('src/data/products.js')) return 'content-datasets';
        },
      },
    },
    // 启用 CSS 分割，降低首屏阻塞体积
    cssCodeSplit: true,
    // 压缩配置
    minify: 'terser',
    terserOptions: {
      compress: {
        // 生产环境移除 console 和 debugger
        drop_console: true,
        drop_debugger: true,
        passes: 2, // 进行两遍压缩
        toplevel: true, // 在顶级作用域压缩
      },
      // 混淆代码
      mangle: true,
      // 模块化压缩
      module: true,
      // 生成source map
      sourceMap: false,
    },
    // 目标浏览器
    target: 'es2022',
    // 禁用 modulepreload polyfill（target es2022 浏览器原生支持）
    modulePreload: {
      polyfill: false,
    },
    // 启用图片优化 - 4KB以下的资源内联为 base64
    assetsInlineLimit: 4096,
    // 优化静态资源处理
    emptyOutDir: true,
  },

  // 依赖预构建优化
  optimizeDeps: {
    include: [
      'vue',
      'vue-router',
      'pinia',
      'pinia-plugin-persistedstate',
      '@supabase/supabase-js',
      '@vueuse/core',
      '@vueuse/motion',
      'marked',
      'highlight.js',
      'dompurify',
      'lucide-vue-next',
    ],
    // node-fetch 见上面 resolve.alias：只残留 tfjs 的 Node 分支（platform.node.importFetch 的惰性
    // require），浏览器永不执行；但预打包扫描会按 module 字段进它的 ESM 入口 lib/index.mjs，
    // 那里 `import https from 'https'` 在 platform=browser 下解析不了 node 内置模块，
    // 直接让 dev server 起不来（Failed to resolve entry for package "https"，依赖缓存一旦失效就必现）。
    // 排除出预打包 + 上面的空实现别名，两条路（扫描 / 真被 import）一起堵住。
    exclude: ['node-fetch'],
  },

  // 开发服务器配置
  server: {
    port: 5173,
    // 避免已有开发服务时静默启动到 5174，导致浏览器仍停留在旧实例。
    strictPort: true,
    open: false,
    // 启用 CORS
    cors: true,
    // 开发环境必须始终从 Vite 读取最新入口与模块。
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  },

  // 预览服务器配置
  preview: {
    port: 4173,
  },
});
