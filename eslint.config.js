import vue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default [
  {
    ignores: [
      '**/dist/**',
      'dist-check/**', // 构建校验产物（minified），不参与 lint —— 与 dist 同性质，漏配会让 no-undef 在压缩产物上爆出海量误报
      '.build-verify/**', // 构建校验产物（minified），不参与 lint
      'node_modules/**',
      'coverage/**',
      'output/**', // 产物/临时输出目录（.gitignore:48 已忽略、未被 git 跟踪），与 dist 同性质。
      //            不排除它 → `eslint .` 会扫进去，凭空多出 2 条幽灵警告（output/preview-html-v2.part.ts）。
      'debug-screenshots/**', // 取证探针（.gitignore:51 已忽略、不入库）。与 dist/output 同性质：
      //            本机脚本，写完就地跑、跑完就扔。它们为了吞掉 CDP/PerformanceObserver
      //            的不支持分支，普遍写成 `catch {}`，正好撞上 no-empty —— 2026-11-16
      //            实测因此让 `npm run verify` 报 7 个 error（全在本目录）。
      //            不入库的东西不该卡门禁。
      '.qoder/**', // 并行会话的 git worktree 副本（.gitignore 已忽略）。每份都是完整仓库，
      //            不排除 → `eslint .` 会把 N 份副本连同 dist/探针一起扫进来
      //            （2026-12-11 实测 324 errors，k6 的 __ENV 等全在主树之外）。
      '.claude/**', // 同上：本地 Claude 会话的 worktree 副本，只由 .git/info/exclude 忽略，
      //            不是仓库内容。2026-12-18 实测未排除时 `npm run lint` 报 169 errors，
      //            全部来自 .claude/worktrees/<name>/ 的旧副本（与本次改动无关）。
      // 官方日期滚轮原版（MIT 逐字节，同 tsconfig/.prettierignore 一样豁免）：
      // 文件内联 `eslint react-hooks/exhaustive-deps` 注释，本仓未装该插件会报 unknown rule。
      'src/components/liquid-glass/glass-date-reel.tsx',
      'src/components/liquid-glass/glass-tabs.tsx',
      'src/components/liquid-glass/glass-input.tsx',
      'src/components/liquid-glass/glass-select.tsx',
      'src/components/liquid-glass/glass-counter.tsx',
      // DeepSeek chat-demo 官方 UI（MIT）原样 vendor，供 /ai-chat-v2 整页 React 岛使用。
      // 它自带 oxlint 规范、且是 React 18 写法；本仓的 vue/typescript 规则跑上去只会得到
      // 成百条与行为无关的告警（还有 88 条警告棘轮会当场红）。岛入口（index.tsx）与
      // 页面样式不在这个目录，仍然受本仓规则约束。
      'src/islands/ai-chat/app/**',
    ],
  },
  ...vue.configs['flat/base'],
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.{js,mjs,cjs,vue}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        defineProps: 'readonly',
        defineEmits: 'readonly',
        defineExpose: 'readonly',
        withDefaults: 'readonly',
        defineModel: 'readonly',
      },
    },
    rules: {
      // 未声明变量在 <script setup>（严格模式）里是运行时 ReferenceError，
      // 而 tsconfig 的 checkJs:false 让 vue-tsc 对纯 JS SFC 跳过语义检查 —— 这是唯一能拦住它的关卡。
      // 注意：仅对 js/vue 生效；.ts 走 vue-tsc 全量检查，开 no-undef 会误报类型名（如 _GettersTree）。
      'no-undef': 'error',
      'no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/utils/auth', '@/utils/auth.js', '**/utils/auth', '**/utils/auth.js'],
              message:
                '请改为按需从 utils/api/* 或 utils/supabase-client.js 导入，避免聚合入口膨胀公共 chunk。',
            },
          ],
        },
      ],
      // 空 catch 必须写明理由。
      // ESLint 的 no-empty 认为「块内有注释就不算空」，所以打开它 = 强制每处空 catch
      // 都留下「为什么可以吞」的说明 —— 这正是「显性化」想要的效果，而且是**机器强制**的，
      // 不依赖后来者自觉（写在文档里的约定会被忘记，能被 CI 拦下的不会）。
      // 注意 allowEmptyCatch 必须显式设 false：默认 true 会放行空 catch。
      'no-empty': ['error', { allowEmptyCatch: false }],
      'vue/multi-word-component-names': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-unused-vars': 'off',
      // .ts 走的是本块，**不会**继承上面 js/vue 块里的规则 —— 漏配会让 .ts 里的
      // 空 catch 悄悄逃过「必须写明理由」的约束（实测漏掉了 stores/products.ts 等 5 处）。
      'no-empty': ['error', { allowEmptyCatch: false }],
    },
  },
  {
    // k6 压测脚本：__ENV / __VU / __ITER / insecureSkipTLSVerify 由 k6 运行时注入，非 import
    files: ['scripts/loadtest/**/*.js'],
    languageOptions: {
      globals: {
        __ENV: 'readonly',
        __VU: 'readonly',
        __ITER: 'readonly',
        insecureSkipTLSVerify: 'readonly',
      },
    },
  },
  {
    // 浏览器探针（Playwright）：**明确豁免 no-empty**。
    // 理由：探针里 24 处空 catch 全是刻意的 best-effort（试写 localStorage、试开
    // PerformanceObserver、试点一个可能不存在的菜单），而且失败模式是「随后的断言红」，
    // 不是「静默 bug」—— 不构成假绿。把它们逐一注释只会变成噪声，并让人习惯性忽略
    // 这条规则，那才是规则腐烂的开始。
    // 这里选择**显式豁免并写明理由**，而不是假装它们不存在。
    // 注意：`scripts/` 下其余文件（尤其是 check-*.mjs 门禁）**不豁免** ——
    // 门禁里吞错会直接变成假绿，那正是本仓库最该防的东西。
    files: ['scripts/probes/**/*.mjs'],
    rules: { 'no-empty': 'off' },
  },
  {
    // 官方液态玻璃的 sweep 四件 + GlassSlideToConfirm（2026-12-17）：**逐字节 vendor 的上游源码**（MIT），
    // sweep 四件由 tests/unit/liquid-sweep.test.js 用 blob SHA 锁死，改一行就红。
    // 上游用 `catch {}` 表达「探测失败就走降级路径」，与本仓「空 catch 必须写理由」
    // 的规矩冲突 —— 但这里不能改：改了就不再是原版（同步上游时无法三方比对）。
    // 所以显式豁免 no-empty，而不是把空块逐行加注释。
    files: [
      'src/components/liquid-glass/glass-sweep.ts',
      'src/components/liquid-glass/glass-wave-renderer.ts',
      'src/components/liquid-glass/glass-wave-model.ts',
      'src/components/liquid-glass/glass-gather.ts',
      'src/components/liquid-glass/glass-slide-to-confirm.tsx',
    ],
    rules: { 'no-empty': 'off' },
  },
  // 必须压在最后：关掉所有与 Prettier 冲突的格式化类规则，
  // 否则 eslint --fix 和 prettier --write 会互相拉锯，diff 里一半是噪音。
  prettier,
];
