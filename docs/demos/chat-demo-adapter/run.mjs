#!/usr/bin/env node
/**
 * 一键启动：DeepSeek 官方 chat-demo（原版 UI）+ 本地协议适配服务。
 *
 *   node docs/demos/chat-demo-adapter/run.mjs
 *   MOCK=1 node docs/demos/chat-demo-adapter/run.mjs          # 离线 mock
 *   UPSTREAM_API_KEY=sk-xxx node docs/demos/chat-demo-adapter/run.mjs
 *   UPSTREAM=bolek BOLEK_SUPABASE_URL=... BOLEK_ANON_KEY=... \
 *     BOLEK_ACCESS_TOKEN=... node docs/demos/chat-demo-adapter/run.mjs
 *
 * 做的事：
 *   1. 把 deepseek-ai/chat-demo 克隆到系统临时目录（**不进仓库**，避免 2 万行第三方代码
 *      被 eslint / prettier / verify 链扫描）；
 *   2. 只改它 rspack 配置里的一行 apiOrigin，指向本地适配服务（其余源码零改动）；
 *   3. 装依赖、起适配服务（8100）与 chat-demo 开发服务器（8090）。
 *
 * 玻璃的范围是**按截图指定**的：
 *   - 深度思考 / 智能搜索 两个开关
 *   - 侧栏收起后的悬浮按钮组（外壳一层玻璃，内部图标不套玻璃）
 *   输入框、发送、附件、开启新对话、设置等其余控件全部保持原样。
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = process.env.CHAT_DEMO_DIR || path.join(os.tmpdir(), 'bolek-chat-demo');
const REPO = 'deepseek-ai/chat-demo';
const ADAPTER_PORT = Number(process.env.PORT || 8100);
const UI_PORT = 8090;
const REPO_ROOT = path.resolve(HERE, '../../..');
const GLASS_LAYER = path.join(REPO_ROOT, 'src/components/liquid-glass/glass-layer.tsx');

const log = (...args) => console.log('[run]', ...args);

/* 第三方 npm 安装 / chat-demo UI 不继承上游凭据；只把适配服务需要的白名单变量传给它 */
const SECRET_ENV_KEYS = new Set(['UPSTREAM_API_KEY', 'BOLEK_ACCESS_TOKEN', 'BOLEK_ANON_KEY']);
const withoutSecrets = (env = process.env) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => !SECRET_ENV_KEYS.has(key)));
const pickEnv = (keys, extra = {}) => ({
  ...Object.fromEntries(
    keys.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]),
  ),
  ...extra,
});
const ADAPTER_ENV_KEYS = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'UPSTREAM',
  'UPSTREAM_BASE_URL',
  'UPSTREAM_API_KEY',
  'UPSTREAM_MODEL',
  'MOCK',
  'BOLEK_SUPABASE_URL',
  'BOLEK_ANON_KEY',
  'BOLEK_ACCESS_TOKEN',
  'BOLEK_MODE',
  'BOLEK_PROVIDER',
];
const UI_ENV_KEYS = ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'NODE_OPTIONS'];

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 失败（exit ${result.status}）`);
  }
};

function cloneIfNeeded() {
  if (existsSync(path.join(CACHE, 'package.json'))) {
    log('已存在副本：', CACHE);
    return;
  }
  log('克隆', REPO, '→', CACHE);
  try {
    run('git', ['clone', '--depth', '1', `ssh://git@ssh.github.com:443/${REPO}.git`, CACHE], {
      // 本机 github.com HTTPS 被 SNI 阻断，走 SSH 443；accept-new 只接受新主机，拒绝被替换的指纹
      env: {
        ...withoutSecrets(),
        GIT_SSH_COMMAND: 'ssh -p 443 -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15',
      },
    });
  } catch {
    log('SSH 克隆失败，回退 HTTPS');
    run('git', ['clone', '--depth', '1', `https://github.com/${REPO}.git`, CACHE], {
      env: withoutSecrets(),
    });
  }
}

function patchApiOrigin() {
  const configPath = path.join(CACHE, 'rspack.config.ts');
  const source = readFileSync(configPath, 'utf8');
  const target = 'export default defineConfig(createConfig())';
  if (source.includes(target)) {
    writeFileSync(
      configPath,
      source.replace(
        target,
        `export default defineConfig(createConfig({ apiOrigin: process.env.CHAT_DEMO_API_ORIGIN || 'http://127.0.0.1:${ADAPTER_PORT}' }))`,
      ),
    );
    log('已把 chat-demo 的 apiOrigin 指向本地适配服务');
  } else {
    log('apiOrigin 已打过补丁，跳过');
  }
}

function installIfNeeded() {
  if (existsSync(path.join(CACHE, 'node_modules'))) {
    log('依赖已安装，跳过');
    return;
  }
  log('安装依赖（首次较慢）…');
  run('npm', ['install', '--no-package-lock', '--no-audit', '--no-fund'], {
    cwd: CACHE,
    env: withoutSecrets(),
  });
}

/* ───────────── 液态玻璃皮肤（只做截图指定的两处） ─────────────
 * 玻璃实现来自 src/components/liquid-glass/glass-layer.tsx（onemorethink / MIT，
 * 官网见 src/components/liquid-glass/UPSTREAM.md），由 rspack alias 引入。
 * 每次运行先 `git checkout` 还原这些文件，再从上游原始文本重建，避免补丁叠加。
 */

const PATCHED_FILES = [
  'src/main.tsx',
  'src/components/chatInput/ChatInput.tsx',
  'src/components/sider/CollapsedSider.tsx',
  'src/components/sider/Sider.tsx',
  'src/components/base/IconButton.tsx',
  'src/components/base/Button.tsx',
  'src/services/chat/store.ts',
  'src/components/settings/SettingsDialog.tsx',
  'src/app/global.css',
];

function patchGlass() {
  const reset = spawnSync('git', ['checkout', '--', ...PATCHED_FILES], { cwd: CACHE });
  if (reset.status !== 0) log('警告：源文件重置失败（非 git 副本？）');

  // 1) GlassStyles + demo 预置 Key（直接进对话，不弹首次设置）
  const mainPath = path.join(CACHE, 'src/main.tsx');
  let mainSource = readFileSync(mainPath, 'utf8');
  mainSource = mainSource
    .replace(
      "import { createRoot } from 'react-dom/client'",
      "import { createRoot } from 'react-dom/client'\nimport { GlassStyles } from '@boh/glass-layer'",
    )
    .replace(
      "createRoot(document.getElementById('root') as HTMLElement).render(<App />)",
      '// demo：预置 API Key，跳过首次设置弹窗\n' +
        "if (!localStorage.getItem('chat-demo:api-key')) {\n" +
        "  localStorage.setItem('chat-demo:api-key', 'demo-glass')\n" +
        '}\n\n' +
        "createRoot(document.getElementById('root') as HTMLElement).render(\n" +
        '  <>\n' +
        '    <GlassStyles />\n' +
        '    <App />\n' +
        '  </>\n' +
        ')',
    );
  writeFileSync(mainPath, mainSource);

  // 2) 输入区：深度思考按钮 → 模型选择器（onemorethink 玻璃材质）；
  //    智能搜索保留玻璃；输入框/发送/附件原样；语音删除。
  const chatInputPath = path.join(CACHE, 'src/components/chatInput/ChatInput.tsx');
  let chatInput = readFileSync(chatInputPath, 'utf8');
  chatInput = chatInput
    .replace(
      "import clsx from 'clsx'",
      "import clsx from 'clsx'\nimport { GlassLayer } from '@boh/glass-layer'\nimport { ModelSelect } from './ModelSelect.js'",
    )
    .replace(
      `          <Tooltip content={t('deactivatedThinkTooltip')}>
            <button
              type="button"
              className={clsx(styles.toggle, thinking && styles.selected)}
              aria-label={t('thinkingSwitch')}
              aria-pressed={thinking}
              onClick={() => setThinking(!thinking)}
            >
              <IconThinkOutline14 />
              <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
            </button>
          </Tooltip>`,
      '          <ModelSelect />',
    )
    .replace(
      '              className={clsx(styles.toggle, search && styles.selected)}\n',
      '              className={clsx(styles.toggle, search && styles.selected)}\n              data-glass-host\n',
    )
    .replace(
      '              <IconGlobeLanguageOutline14 />',
      '              <GlassLayer material="tinted" />\n              <IconGlobeLanguageOutline14 />',
    )
    .replace("\nimport { VoiceButton } from './VoiceButton.js'", '')
    .replace(/\n\s*<VoiceButton[\s\S]*?\/>\n/, '\n');
  writeFileSync(chatInputPath, chatInput);

  // 模型选择器：用仓库的 GlassLayer 材质，形态对齐 onemorethink 的 GlassSelect
  writeFileSync(
    path.join(CACHE, 'src/components/chatInput/ModelSelect.tsx'),
    readFileSync(path.join(HERE, 'model-select.tsx'), 'utf8'),
  );

  // 模型切换落到 store（请求体里的 model 随之变化，适配服务按它选上游模型）
  const storePath = path.join(CACHE, 'src/services/chat/store.ts');
  let storeSource = readFileSync(storePath, 'utf8');
  storeSource = storeSource.replace(
    "/** deepseek-flash 同时支持深度思考与图片输入 */\nconst MODEL: ChatModel = 'deepseek-flash'",
    "/** deepseek-flash 同时支持深度思考与图片输入 */\nconst MODEL_KEY = 'chat-demo:model'\nlet MODEL: ChatModel = (localStorage.getItem(MODEL_KEY) as ChatModel) || 'deepseek-flash'\n\n/** demo：输入区模型选择器切换后立即生效，并跨刷新保留 */\nexport const setChatModel = (model: ChatModel) => {\n  MODEL = model\n  localStorage.setItem(MODEL_KEY, model)\n}",
  );
  writeFileSync(storePath, storeSource);

  // 设置 → 通用：用量卡（对标博莱克设置面板的用量分区，数据走适配服务 /usage）
  writeFileSync(
    path.join(CACHE, 'src/components/settings/UsageSetting.tsx'),
    readFileSync(path.join(HERE, 'usage-setting.tsx'), 'utf8'),
  );
  const settingsPath = path.join(CACHE, 'src/components/settings/SettingsDialog.tsx');
  let settingsSource = readFileSync(settingsPath, 'utf8');
  settingsSource = settingsSource
    .replace(
      "import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'",
      "import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'\nimport { UsageSetting } from './UsageSetting.js'",
    )
    .replace(
      '            <>\n              <ThemeSetting />',
      '            <>\n              <UsageSetting />\n              <ThemeSetting />',
    );
  writeFileSync(settingsPath, settingsSource);

  // 3) 侧栏收起后的悬浮按钮组：外壳一层玻璃，内部两个图标按钮保持原样（不套娃）
  const collapsedPath = path.join(CACHE, 'src/components/sider/CollapsedSider.tsx');
  let collapsed = readFileSync(collapsedPath, 'utf8');
  collapsed = collapsed
    .replace(
      "import styles from './Sider.module.css'",
      "import styles from './Sider.module.css'\nimport { GlassLayer } from '@boh/glass-layer'",
    )
    .replace(
      '      <div className={styles.collapsedGroup}>',
      '      <div className={styles.collapsedGroup} data-glass-host>\n        <GlassLayer material="clear" refraction={0} />',
    );
  writeFileSync(collapsedPath, collapsed);

  // 4) rspack 别名：把仓库里的玻璃层接进来。
  //    ⚠️ 必须同时把 react / react-dom 钉到 chat-demo 自己的 node_modules：
  //    玻璃文件在仓库里，默认会解析到仓库的 React 19，而 chat-demo 用的是 18，
  //    两个副本共存会直接 "Invalid hook call"。
  const configPath = path.join(CACHE, 'rspack.config.ts');
  let config = readFileSync(configPath, 'utf8');
  const aliasBlock = `    alias: {
      '@boh/glass-layer': process.env.CHAT_DEMO_GLASS_LAYER,
      react: path.resolve(process.cwd(), 'node_modules/react'),
      'react-dom': path.resolve(process.cwd(), 'node_modules/react-dom'),
      'react/jsx-runtime': path.resolve(process.cwd(), 'node_modules/react/jsx-runtime.js'),
    },`;
  const legacyAlias = `    alias: { '@boh/glass-layer': process.env.CHAT_DEMO_GLASS_LAYER },`;
  if (config.includes(legacyAlias)) {
    config = config.replace(legacyAlias, aliasBlock);
    writeFileSync(configPath, config);
    log('已补上 React 单副本别名');
  } else if (!config.includes("'@boh/glass-layer'")) {
    const anchor = "  resolve: {\n    extensions: ['.tsx', '.ts', '.js'],";
    if (!config.includes(anchor)) {
      throw new Error('rspack.config.ts 的 resolve 锚点未找到，无法接玻璃层');
    }
    writeFileSync(
      configPath,
      config.replace(
        anchor,
        `  resolve: {\n    // demo：把仓库里的液态玻璃层接进 chat-demo\n${aliasBlock}\n    extensions: ['.tsx', '.ts', '.js'],`,
      ),
    );
    log('已注入 @boh/glass-layer 别名');
  }
}

function start() {
  cloneIfNeeded();
  patchApiOrigin();
  patchGlass();
  if (process.argv.includes('--patch-only')) {
    log('只打补丁，不启动服务');
    return;
  }
  installIfNeeded();

  const adapter = spawn(process.execPath, [path.join(HERE, 'server.mjs')], {
    stdio: 'inherit',
    env: pickEnv(ADAPTER_ENV_KEYS, { PORT: String(ADAPTER_PORT) }),
  });

  const bin = path.join(CACHE, 'node_modules', '.bin', 'rspack');
  const ui = spawn(bin, ['serve', '-c', 'rspack.config.ts'], {
    cwd: CACHE,
    stdio: 'inherit',
    env: pickEnv(UI_ENV_KEYS, {
      CHAT_DEMO_API_ORIGIN: `http://127.0.0.1:${ADAPTER_PORT}`,
      CHAT_DEMO_GLASS_LAYER: GLASS_LAYER,
    }),
  });

  const shutdown = () => {
    adapter.kill('SIGTERM');
    ui.kill('SIGTERM');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  adapter.on('exit', (code) => {
    if (code) log('适配服务退出：', code);
    ui.kill('SIGTERM');
  });
  ui.on('exit', (code) => {
    if (code) log('chat-demo 退出：', code);
    adapter.kill('SIGTERM');
  });

  log(`打开 http://127.0.0.1:${UI_PORT}`);
  log('真实上游：UPSTREAM_API_KEY=... 或 UPSTREAM=bolek 相关变量，再运行本脚本');
}

start();
