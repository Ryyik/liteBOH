#!/usr/bin/env node
/**
 * 一条命令发布 BOH Lite / Apus：
 *   npm run deploy:lite
 *
 * 流程：构建 lite/dist → 复制到临时 public/ → 调 trae-deploy 创建部署 → 轮询到结束。
 * 站点 ID 与 app-tags 固定在下方常量：改了会新建站点、域名随之变化，不要随手改。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SITE_ID = process.env.LITE_SITE_ID || '37mah6sgdix3p2h4a0t';
const APP_TAGS = process.env.LITE_APP_TAGS || '201,167';
const SITE_URL = process.env.LITE_SITE_URL || 'https://blockofhomelite.traesite.cn';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'lite', 'dist');
const TITLE = process.env.LITE_DEPLOY_TITLE || 'Lite 本地部署';

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

/** 找到已安装的 trae-deploy CLI（插件版本会变，按 semver 取最新）。 */
function resolveDeployCli() {
  const base = path.join(os.homedir(), '.trae-cn/plugins/trae-remote-official/deployment');
  if (!fs.existsSync(base)) {
    fail(`找不到部署插件目录：${base}\n  请在 Trae 里确认 deployment 插件已安装。`);
  }

  const versions = fs
    .readdirSync(base)
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => {
      const pa = a.split('.').map(Number);
      const pb = b.split('.').map(Number);
      for (let i = 0; i < 3; i += 1) {
        if (pa[i] !== pb[i]) return pa[i] - pb[i];
      }
      return 0;
    })
    .reverse();

  for (const version of versions) {
    const cli = path.join(base, version, 'skills/deployment/scripts/trae-deploy');
    if (fs.existsSync(cli)) return cli;
  }

  fail(`在 ${base} 下没有找到 skills/deployment/scripts/trae-deploy。`);
}

function run(command, args, { inherit = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: inherit ? 'inherit' : 'pipe',
    encoding: 'utf8',
  });
  if (result.error) fail(`${command} 执行失败：${result.error.message}`);
  return result;
}

/** 调 CLI 并解析 JSON 输出。 */
function callCli(cli, args) {
  const result = run('sh', [cli, ...args]);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').slice(-5).join('\n');
    fail(`trae-deploy ${args.slice(0, 2).join(' ')} 失败（exit ${result.status}）\n${detail}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    fail(`无法解析 trae-deploy 输出：\n${result.stdout.slice(0, 500)}`);
  }
}

function latestDeploymentId(cli) {
  const payload = callCli(cli, ['deployments', 'list', '--site-id', SITE_ID]);
  const items = payload?.data?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  return items[0]?.deployment_id || null;
}

function main() {
  const cli = resolveDeployCli();

  console.log('› 构建 lite/dist');
  const build = run('npm', ['run', 'build:lite'], { inherit: true });
  if (build.status !== 0) fail('构建失败，已终止部署。');
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    fail(`构建产物缺少 index.html：${DIST_DIR}`);
  }

  const previousId = latestDeploymentId(cli);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trae-deploy-'));
  const publicDir = path.join(tempDir, 'public');
  try {
    fs.mkdirSync(publicDir, { recursive: true });
    fs.cpSync(DIST_DIR, publicDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'exec.json'), '{}');

    console.log('› 上传并创建部署');
    const created = run(
      'sh',
      [
        cli,
        'deployments',
        'create',
        '--site-id',
        SITE_ID,
        '--title',
        TITLE,
        '--description',
        '由 npm run deploy:lite 发布 lite/dist',
        '--type',
        'static-web',
        '--source-dir',
        tempDir,
        '--execution-config',
        path.join(tempDir, 'exec.json'),
        '--app-tags',
        APP_TAGS,
      ],
      { inherit: true },
    );
    if (created.status !== 0) fail(`创建部署失败（exit ${created.status}）。`);

    const deploymentId = latestDeploymentId(cli);
    if (!deploymentId) fail('没有查到任何部署记录。');
    if (previousId && deploymentId === previousId) {
      fail('部署列表没有出现新记录，可能创建请求没有生效。');
    }

    console.log(`› 等待部署 ${deploymentId}`);
    const waited = callCli(cli, ['deployments', 'wait', '--deployment-id', deploymentId]);
    const deployment = waited?.data?.deployment;
    const status = deployment?.status;
    if (deployment?.failure) fail(`部署失败：${deployment.failure}`);
    if (status !== 9 && status !== 'success') fail(`部署未成功，status=${status}`);

    const sizeMb = ((deployment.assets_size_bytes || 0) / 1024 / 1024).toFixed(2);
    console.log(`\n✔ 发布完成：${SITE_URL}`);
    console.log(`  deployment_id: ${deploymentId}`);
    console.log(`  静态资源：${sizeMb} MB`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
