#!/usr/bin/env node
/**
 * backfill-cloud-image-bytes.mjs — Cloud+ 配额「张数 → 字节」存量回填（一次性脚本）
 *
 * 背景：Cloud+ 图片配额由「张数」切换为「图片字节大小」，论坛图片 + 私密/公开 Cloud+ 图片
 * 共享同一个额度池（free 500MB / Pro 1.5GB / Max 3GB / Ultra 6GB）。新上传由前端采集真实
 * bytes 直接落库；本脚本负责把**存量记录**里缺失/不可信的 bytes 用 Cloudinary Admin API
 * 的真实值补齐：
 *   · boh_cloud_entries.content_blocks 的 image 块（含 source='forum' 备份条目）
 *   · forum_post_images.bytes（按 public_id 更新所有引用该资源的行）
 *   · boh_cloud_image_trash.block（恢复时需要把 bytes 带回 forum_post_images）
 *
 * 严格按以下顺序执行（缺一不可）：
 *   1) apply supabase/migrations/2026121601_cloud_storage_bytes_phase1.sql（用户无感兼容层）
 *   2) 发布带 bytes 采集的前端（新上传/发帖/补图/恢复开始写真实字节）
 *   3) node scripts/one-off/backfill-cloud-image-bytes.mjs --dry-run   （只读：核对覆盖率）
 *   4) node scripts/one-off/backfill-cloud-image-bytes.mjs --apply     （写库：回填存量真实字节）
 *   5) 确认本脚本「验证」区块里缺失字段 / 非法值为 0（或只剩已知的失败项），
 *      再 apply supabase/migrations/2026121602_cloud_storage_bytes_switch.sql
 *
 * 模式与安全默认值：
 *   · 默认 = --dry-run：只读 SQL（Management API read_only）+ 只读 Cloudinary Admin API，
 *     打印计划与覆盖率统计，**绝不写库**。
 *   · 只有显式 --apply 才会写库；写入是幂等的（每次都以 Cloudinary 真实值为目标值比对，
 *     相等就跳过；绝不信任库里已有的 bytes，所以首次运行不会被已有字段骗过）。
 *   · 若待查询的 public_id 在 Cloudinary 全部未命中（found=0 且 distinct>0），脚本直接
 *     报错退出、不写库 —— 防止 cloud name / 凭据配错时把全站 bytes 清零。
 *   · 不打印任何密钥值（API key / API secret / access token 只进内存）。
 *
 * 凭据：
 *   · Supabase SQL：scripts/lib/supabase-admin-api.mjs（SUPABASE_ACCESS_TOKEN 环境变量 →
 *     macOS 钥匙串 → supabase/.temp/project-ref）。只走 Management API access token，
 *     **不使用 .env 里的 anon key**（anon key 没有 Management API 权限，也不能写库）。
 *   · Cloudinary：环境变量 CLOUDINARY_CLOUD_NAME（或 VITE_CLOUDINARY_CLOUD_NAME）/
 *     CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET；缺失时回退读取本机
 *     `~/.cloudinary-auto`（cloud_name= / api_key= / api_secret=，同
 *     scripts/cloudinary-presets.py）。
 *     ⚠️ 不要用 Management API GET /secrets 当凭据来源：该接口只返回 64 位摘要，
 *     拿摘要去 Basic Auth 会得到 401 unknown api_key。
 *     拿不到完整凭据时打印中文错误并退出（不打印任何 secret 值）。
 *
 * 目标值口径：
 *   · Cloudinary 有资源且 bytes 为 1..10485760 的真实值（超过 10MB 截断到 10485760，
 *     与 forum_post_images.bytes 的 check 约束和单张 10MB 硬上限一致）。
 *   · Cloudinary 无此资源（已删/旧资源）：写 0（与前端缺省一致；额度 helper 对 0 和
 *     缺失字段都按 2097152 = 2MB 保守兜底，见 boh_cloud_image_block_bytes）。
 *   · 条目图片块没有 publicId（无法查询）：保持原样，留给 2MB 兜底。
 *
 * ⚠️ 写库注意：
 *   · 更新 boh_cloud_entries.content_blocks 会触发现行 guard_boh_cloud_entry_upload()
 *     （一期仍是张数额度校验）与 trg_00_boh_cloud_entries_set_image_count（同时重算
 *     image_count / image_bytes）。少数已超额度或历史块不满足现行校验的行会失败；
 *     脚本按批提交、失败则自动降级逐行重试并汇总失败清单，不会中断其余行。
 *   · 回填失败的行不会被假装成功：apply 模式末尾以非 0 退出码提示，可直接重跑（幂等）。
 *
 * 用法：
 *   node scripts/one-off/backfill-cloud-image-bytes.mjs --help
 *   node scripts/one-off/backfill-cloud-image-bytes.mjs            # 等价 --dry-run
 *   node scripts/one-off/backfill-cloud-image-bytes.mjs --dry-run
 *   node scripts/one-off/backfill-cloud-image-bytes.mjs --apply
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAccessToken, readProjectRef, runQuery } from '../lib/supabase-admin-api.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MAX_IMAGE_BYTES = 10485760;
const LEGACY_IMAGE_BYTES_FALLBACK = 2097152;
const CLOUDINARY_BATCH_MAX_ITEMS = 50;
const CLOUDINARY_BATCH_MAX_QUERY_CHARS = 6000;
const CLOUDINARY_MAX_ATTEMPTS = 3; // 首次 + 2 次重试（429 带退避）
const ENTRY_BATCH_MAX_ITEMS = 10;
const ENTRY_BATCH_MAX_CHARS = 300_000;
const FORUM_BATCH_MAX_ITEMS = 200;
const FORUM_BATCH_MAX_CHARS = 150_000;
const TRASH_BATCH_MAX_ITEMS = 30;
const TRASH_BATCH_MAX_CHARS = 300_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HELP_TEXT = `Cloud+ 图片字节配额存量回填（一次性脚本）

用法：
  node scripts/one-off/backfill-cloud-image-bytes.mjs [--dry-run | --apply] [--help]

模式：
  --dry-run   默认。只读查询数据库 + 只读调用 Cloudinary Admin API，打印回填计划、
              覆盖率与验证统计，不写库。
  --apply     真正写库：把 Cloudinary 真实 bytes 写入
              boh_cloud_entries.content_blocks（含 source='forum' 备份条目）、
              forum_post_images.bytes（按 public_id 命中所有行）、
              boh_cloud_image_trash.block。幂等，可重复执行；失败自动降级逐行重试并汇总。
  --help, -h  显示本帮助。

执行顺序（严格按序）：
  1) apply supabase/migrations/2026121601_cloud_storage_bytes_phase1.sql
  2) 发布带 bytes 采集的前端
  3) 本脚本 --dry-run 核对覆盖率
  4) 本脚本 --apply 回填存量
  5) 确认验证区块缺失/非法为 0 后，再 apply
     supabase/migrations/2026121602_cloud_storage_bytes_switch.sql

凭据：
  Supabase：Management API access token（SUPABASE_ACCESS_TOKEN 环境变量，或
            scripts/lib/supabase-admin-api.mjs 的钥匙串 / supabase/.temp/project-ref 回退）。
            不使用 .env 的 anon key。
  Cloudinary：环境变量 CLOUDINARY_CLOUD_NAME（或 VITE_CLOUDINARY_CLOUD_NAME）、
            CLOUDINARY_API_KEY、CLOUDINARY_API_SECRET；缺失时回退读取本机
            ~/.cloudinary-auto（cloud_name= / api_key= / api_secret=）。
            脚本不会打印任何密钥值。

目标值：
  Cloudinary 存在且 bytes 在 1..10485760 → 真实值（>10MB 截断到 10485760）。
  Cloudinary 查无此资源 → 写 0（额度仍按 ${LEGACY_IMAGE_BYTES_FALLBACK} = 2MB 保守兜底）。
  条目图片块缺 publicId → 保持原样（同样按 2MB 兜底）。
`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(HELP_TEXT);
  process.exit(0);
}
const unknownArgs = argv.filter((arg) => arg !== '--dry-run' && arg !== '--apply');
if (unknownArgs.length > 0) {
  console.error(`[backfill] 未知参数：${unknownArgs.join(' ')}\n`);
  console.error(HELP_TEXT);
  process.exit(2);
}
const applyMode = argv.includes('--apply');
if (applyMode && argv.includes('--dry-run')) {
  console.error('[backfill] --apply 与 --dry-run 不能同时使用（默认就是 --dry-run）。');
  process.exit(2);
}

class FatalError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'FatalError';
    this.exitCode = exitCode;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (message) => console.log(`[backfill] ${message}`);
const warn = (message) => console.warn(`[backfill] ⚠️  ${message}`);
const envValue = (name) => String(process.env[name] ?? '').trim();
const truncate = (text, max = 240) => {
  const singleLine = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return singleLine.length > max ? `${singleLine.slice(0, max)}…` : singleLine;
};
const sqlLiteral = (value) => `'${String(value).replace(/'/g, "''")}'`;
const parseJsonValue = (value) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
const asFiniteInt = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && /^-?[0-9]+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) ? parsed : NaN;
  }
  return NaN;
};

const isImageBlock = (block) =>
  Boolean(block) &&
  typeof block === 'object' &&
  !Array.isArray(block) &&
  String(block.type ?? '') === 'image';

const getBlockPublicId = (block) => {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return '';
  const raw = block.publicId ?? block.public_id ?? '';
  return typeof raw === 'string' ? raw.trim() : String(raw ?? '').trim();
};

const readBytesField = (holder) => {
  if (
    !holder ||
    typeof holder !== 'object' ||
    !Object.prototype.hasOwnProperty.call(holder, 'bytes')
  ) {
    return { has: false, value: NaN };
  }
  const raw = holder.bytes;
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) return { has: true, value: raw };
  if (typeof raw === 'string' && /^[0-9]+$/.test(raw.trim())) {
    const parsed = Number(raw.trim());
    if (Number.isSafeInteger(parsed)) return { has: true, value: parsed };
  }
  return { has: true, value: NaN };
};

const chunkItems = (items, maxItems, maxChars, render) => {
  const chunks = [];
  let current = [];
  let currentSize = 0;
  for (const item of items) {
    const size = render(item).length + 8;
    if (current.length > 0 && (current.length >= maxItems || currentSize + size > maxChars)) {
      chunks.push(current);
      current = [];
      currentSize = 0;
    }
    current.push(item);
    currentSize += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
};

const buildCloudinaryBatches = (publicIds) => {
  const batches = [];
  let current = [];
  let queryChars = 0;
  for (const publicId of publicIds) {
    const pieceChars = `public_ids[]=${encodeURIComponent(publicId)}&`.length;
    if (
      current.length > 0 &&
      (current.length >= CLOUDINARY_BATCH_MAX_ITEMS ||
        queryChars + pieceChars > CLOUDINARY_BATCH_MAX_QUERY_CHARS)
    ) {
      batches.push(current);
      current = [];
      queryChars = 0;
    }
    current.push(publicId);
    queryChars += pieceChars;
  }
  if (current.length > 0) batches.push(current);
  return batches;
};

const CLOUDINARY_CREDENTIAL_FILE = join(homedir(), '.cloudinary-auto');

const readLocalCloudinaryCredentials = () => {
  try {
    if (!existsSync(CLOUDINARY_CREDENTIAL_FILE)) return null;
    const map = new Map();
    for (const rawLine of readFileSync(CLOUDINARY_CREDENTIAL_FILE, 'utf-8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 1).trim();
      if (key && value) map.set(key, value);
    }
    return map;
  } catch {
    return null;
  }
};

const resolveCloudinaryCredentials = () => {
  let cloudName = envValue('CLOUDINARY_CLOUD_NAME') || envValue('VITE_CLOUDINARY_CLOUD_NAME');
  let apiKey = envValue('CLOUDINARY_API_KEY');
  let apiSecret = envValue('CLOUDINARY_API_SECRET');
  let source = '环境变量';
  if (!cloudName || !apiKey || !apiSecret) {
    const local = readLocalCloudinaryCredentials();
    if (local) {
      const filled = [];
      if (!cloudName && local.has('cloud_name')) {
        cloudName = String(local.get('cloud_name') || '').trim();
        if (cloudName) filled.push('cloud_name');
      }
      if (!apiKey && local.has('api_key')) {
        apiKey = String(local.get('api_key') || '').trim();
        if (apiKey) filled.push('api_key');
      }
      if (!apiSecret && local.has('api_secret')) {
        apiSecret = String(local.get('api_secret') || '').trim();
        if (apiSecret) filled.push('api_secret');
      }
      if (filled.length > 0) source = `环境变量 + ~/.cloudinary-auto（补齐 ${filled.length} 项）`;
    }
  }
  const missing = [];
  if (!cloudName) missing.push('CLOUDINARY_CLOUD_NAME（或 VITE_CLOUDINARY_CLOUD_NAME）');
  if (!apiKey) missing.push('CLOUDINARY_API_KEY');
  if (!apiSecret) missing.push('CLOUDINARY_API_SECRET');
  if (missing.length > 0) {
    throw new FatalError(
      `缺少 Cloudinary Admin API 凭据：${missing.join('、')}。请在当前 shell 导出这些环境变量，或按 scripts/cloudinary-presets.py 的格式配置 ~/.cloudinary-auto（cloud_name= / api_key= / api_secret=）后重试；脚本不会打印任何密钥值。`,
      2,
    );
  }
  return { cloudName, apiKey, apiSecret, source };
};

const fetchCloudinaryResources = async (credentials, publicIds) => {
  const query = publicIds.map((id) => `public_ids[]=${encodeURIComponent(id)}`).join('&');
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(credentials.cloudName)}/resources/image/upload?${query}&max_results=100`;
  const authorization = `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`).toString('base64')}`;
  let lastError = null;
  for (let attempt = 0; attempt < CLOUDINARY_MAX_ATTEMPTS; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Authorization: authorization, Accept: 'application/json' },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      lastError = error;
      if (attempt < CLOUDINARY_MAX_ATTEMPTS - 1) {
        const waitMs = 1000 * (attempt + 1);
        warn(`Cloudinary 请求异常（${truncate(error?.message, 120)}），${waitMs}ms 后重试`);
        await sleep(waitMs);
        continue;
      }
      break;
    }
    if (response.ok) {
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!payload || typeof payload !== 'object') {
        lastError = new Error('Cloudinary 返回了无法解析的响应');
        if (attempt < CLOUDINARY_MAX_ATTEMPTS - 1) {
          await sleep(1000 * (attempt + 1));
          continue;
        }
        break;
      }
      if (payload.next_cursor) {
        warn(
          `Cloudinary 返回 next_cursor（本批 ${publicIds.length} 个 public_id 可能未取全），请留意覆盖率`,
        );
      }
      return Array.isArray(payload.resources) ? payload.resources : [];
    }
    const detail = truncate(await response.text().catch(() => ''), 200);
    if (response.status === 429 || response.status >= 500) {
      lastError = new Error(`Cloudinary HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
      if (attempt < CLOUDINARY_MAX_ATTEMPTS - 1) {
        const retryAfterRaw = Number(response.headers.get('retry-after'));
        const waitMs =
          response.status === 429
            ? Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
              ? Math.min(retryAfterRaw, 60) * 1000
              : 2000 * (attempt + 1)
            : 1000 * (attempt + 1);
        warn(
          `Cloudinary 返回 HTTP ${response.status}，${waitMs}ms 后重试（第 ${attempt + 1} 次重试 / 最多 ${CLOUDINARY_MAX_ATTEMPTS - 1} 次）`,
        );
        await sleep(waitMs);
        continue;
      }
      break;
    }
    throw new FatalError(
      `Cloudinary Admin API 请求被拒（HTTP ${response.status}${detail ? `：${detail}` : ''}）。请检查 CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET（需 Admin API 权限）。`,
      2,
    );
  }
  throw new FatalError(
    `Cloudinary Admin API 查询失败（已重试 ${CLOUDINARY_MAX_ATTEMPTS - 1} 次）：${truncate(lastError?.message || lastError, 300)}`,
    2,
  );
};

const ENTRIES_QUERY = `
select
  id::text as id,
  coalesce(source, 'manual')::text as source,
  content_blocks
from public.boh_cloud_entries
order by id`;

const FORUM_IMAGES_QUERY = `
select
  id::text as id,
  coalesce(public_id, '')::text as public_id,
  bytes
from public.forum_post_images
order by id`;

const TRASH_QUERY = `
select
  id::text as id,
  coalesce(public_id, '')::text as public_id,
  coalesce(state, '')::text as state,
  block
from public.boh_cloud_image_trash
order by id`;

const ENTRY_VALIDATION_QUERY = `
with blocks as (
  select
    coalesce(b ? 'bytes', false) as has_bytes_field,
    case
      when coalesce(b ->> 'bytes', '') !~ '^[0-9]+$' then null
      when length(ltrim(b ->> 'bytes', '0')) > 8 then null
      else coalesce(nullif(ltrim(b ->> 'bytes', '0'), '')::bigint, 0)
    end as parsed_bytes
  from public.boh_cloud_entries e
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(e.content_blocks) = 'array' then e.content_blocks else '[]'::jsonb end
  ) as b
  where coalesce(b ->> 'type', '') = 'image'
)
select
  count(*)::bigint as image_blocks,
  count(*) filter (where not has_bytes_field)::bigint as missing_bytes_field,
  count(*) filter (where has_bytes_field and parsed_bytes = 0)::bigint as zero_value,
  count(*) filter (where parsed_bytes between 1 and 10485760)::bigint as valid_bytes,
  count(*) filter (where has_bytes_field and (parsed_bytes is null or parsed_bytes > 10485760))::bigint as invalid_bytes
from blocks`;

const FORUM_VALIDATION_QUERY = `
select
  count(*)::bigint as rows,
  count(*) filter (where bytes = 0)::bigint as zero_value,
  count(*) filter (where bytes between 1 and 10485760)::bigint as valid_bytes
from public.forum_post_images`;

const TRASH_VALIDATION_QUERY = `
with blocks as (
  select
    coalesce(block ? 'bytes', false) as has_bytes_field,
    case
      when coalesce(block ->> 'bytes', '') !~ '^[0-9]+$' then null
      when length(ltrim(block ->> 'bytes', '0')) > 8 then null
      else coalesce(nullif(ltrim(block ->> 'bytes', '0'), '')::bigint, 0)
    end as parsed_bytes
  from public.boh_cloud_image_trash
)
select
  count(*)::bigint as rows,
  count(*) filter (where not has_bytes_field)::bigint as missing_bytes_field,
  count(*) filter (where has_bytes_field and parsed_bytes = 0)::bigint as zero_value,
  count(*) filter (where parsed_bytes between 1 and 10485760)::bigint as valid_bytes,
  count(*) filter (where has_bytes_field and (parsed_bytes is null or parsed_bytes > 10485760))::bigint as invalid_bytes
from blocks`;

const applyPlan = async ({
  ref,
  token,
  label,
  plan,
  maxItems,
  maxChars,
  renderItem,
  buildBatchSql,
  buildSingleSql,
  failureKey,
}) => {
  const chunks = chunkItems(plan, maxItems, maxChars, renderItem);
  const failures = [];
  let updated = 0;
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    try {
      await runQuery({ ref, token, query: buildBatchSql(chunk), readOnly: false });
      updated += chunk.length;
    } catch (batchError) {
      warn(
        `${label} 第 ${index + 1}/${chunks.length} 批提交失败，降级为逐项重试：${truncate(batchError?.message || batchError, 160)}`,
      );
      for (const item of chunk) {
        try {
          await runQuery({ ref, token, query: buildSingleSql(item), readOnly: false });
          updated += 1;
        } catch (rowError) {
          failures.push({
            key: failureKey(item),
            error: truncate(rowError?.message || rowError, 200),
          });
        }
      }
    }
    if (chunks.length > 1 && (index + 1) % 5 === 0) {
      log(
        `${label} 进度：${index + 1}/${chunks.length} 批（已提交 ${updated} 项，失败 ${failures.length} 项）`,
      );
    }
  }
  return { updated, failures, batches: chunks.length };
};

const printFailures = (label, failures) => {
  if (failures.length === 0) return;
  console.error(`[backfill] ${label} 失败 ${failures.length} 项（最多展示前 20 项）：`);
  for (const failure of failures.slice(0, 20)) {
    console.error(`  ✗ ${failure.key}：${failure.error}`);
  }
  if (failures.length > 20) {
    console.error(`  … 其余 ${failures.length - 20} 项省略`);
  }
};

const main = async () => {
  const modeLabel = applyMode ? 'APPLY（写库）' : 'DRY-RUN（只读，不写库）';
  log(`模式：${modeLabel}`);

  const ref = readProjectRef(ROOT);
  const token = readAccessToken();
  if (!ref || !token) {
    throw new FatalError(
      '缺少 Supabase Management API access token / project-ref（见 scripts/lib/supabase-admin-api.mjs 头注；不使用 .env 的 anon key）。',
      2,
    );
  }
  log('Supabase 访问方式：Management API（access token，不使用 anon key）');
  const cloudinaryCredentials = resolveCloudinaryCredentials();
  log(
    `Cloudinary 凭据来源：${cloudinaryCredentials.source}（值不显示）；cloud：${cloudinaryCredentials.cloudName}`,
  );

  const readRows = async (label, query) => {
    try {
      return await runQuery({ ref, token, query, readOnly: true });
    } catch (error) {
      throw new FatalError(
        `读取 ${label} 失败（确认已 apply 2026121601_cloud_storage_bytes_phase1.sql，且 token 有 Management API 权限）：${truncate(error?.message || error, 400)}`,
        1,
      );
    }
  };

  const entryRows = await readRows('boh_cloud_entries', ENTRIES_QUERY);
  const forumImageRows = await readRows('forum_post_images', FORUM_IMAGES_QUERY);
  const trashRowsRaw = await readRows('boh_cloud_image_trash', TRASH_QUERY);

  let entriesUnparsed = 0;
  const entries = [];
  for (const row of entryRows) {
    const id = String(row.id ?? '').trim();
    const parsedBlocks = parseJsonValue(row.content_blocks);
    if (!Array.isArray(parsedBlocks)) {
      entriesUnparsed += 1;
      continue;
    }
    entries.push({
      id,
      source: String(row.source ?? 'manual'),
      blocks: parsedBlocks,
    });
  }

  const forumRows = forumImageRows.map((row) => ({
    id: String(row.id ?? '').trim(),
    publicId: String(row.public_id ?? '').trim(),
    bytes: asFiniteInt(row.bytes),
  }));

  let trashUnparsed = 0;
  const trashRows = [];
  for (const row of trashRowsRaw) {
    const id = String(row.id ?? '').trim();
    const parsedBlock = parseJsonValue(row.block);
    const block =
      parsedBlock && typeof parsedBlock === 'object' && !Array.isArray(parsedBlock)
        ? parsedBlock
        : null;
    if (!block) {
      trashUnparsed += 1;
      continue;
    }
    const rowPublicId = String(row.public_id ?? '').trim();
    const blockPublicId = getBlockPublicId(block);
    const publicId = blockPublicId || rowPublicId;
    trashRows.push({
      id,
      state: String(row.state ?? ''),
      rowPublicId,
      blockPublicId,
      publicId,
      block,
    });
  }

  const publicIdSet = new Set();
  const registerPublicId = (publicId) => {
    if (publicId) publicIdSet.add(publicId);
  };

  let entryImageBlocks = 0;
  let entryBlocksWithoutPublicId = 0;
  for (const entry of entries) {
    for (const block of entry.blocks) {
      if (!isImageBlock(block)) continue;
      entryImageBlocks += 1;
      const publicId = getBlockPublicId(block);
      if (publicId) registerPublicId(publicId);
      else entryBlocksWithoutPublicId += 1;
    }
  }
  for (const row of forumRows) registerPublicId(row.publicId);
  for (const row of trashRows) {
    registerPublicId(row.publicId);
    if (row.rowPublicId && row.rowPublicId !== row.publicId) registerPublicId(row.rowPublicId);
    if (row.blockPublicId && row.blockPublicId !== row.publicId)
      registerPublicId(row.blockPublicId);
  }

  const distinctPublicIds = [...publicIdSet].sort();
  log(
    `扫描：boh_cloud_entries ${entryRows.length} 行（可解析 ${entries.length}，不可解析 ${entriesUnparsed}；图片块 ${entryImageBlocks}，缺 publicId ${entryBlocksWithoutPublicId}）`,
  );
  log(
    `扫描：forum_post_images ${forumRows.length} 行；boh_cloud_image_trash ${trashRowsRaw.length} 行（可解析 ${trashRows.length}，不可解析 ${trashUnparsed}）`,
  );
  log(`待查询 distinct public_id：${distinctPublicIds.length}`);

  const bytesByPublicId = new Map();
  let cappedBytesCount = 0;
  if (distinctPublicIds.length > 0) {
    const batches = buildCloudinaryBatches(distinctPublicIds);
    for (let index = 0; index < batches.length; index += 1) {
      const batch = batches[index];
      const resources = await fetchCloudinaryResources(cloudinaryCredentials, batch);
      const batchSet = new Set(batch);
      let foundInBatch = 0;
      for (const resource of resources) {
        const publicId = typeof resource?.public_id === 'string' ? resource.public_id : '';
        if (!publicId || !batchSet.has(publicId)) continue;
        const rawBytes = asFiniteInt(resource?.bytes);
        if (!Number.isFinite(rawBytes) || rawBytes <= 0) continue;
        let normalized = rawBytes;
        if (normalized > MAX_IMAGE_BYTES) {
          normalized = MAX_IMAGE_BYTES;
          cappedBytesCount += 1;
        }
        if (!bytesByPublicId.has(publicId)) foundInBatch += 1;
        bytesByPublicId.set(publicId, normalized);
      }
      log(
        `Cloudinary 批次 ${index + 1}/${batches.length}：查询 ${batch.length}，命中 ${foundInBatch}，缺失 ${batch.length - foundInBatch}`,
      );
      if (index + 1 < batches.length) await sleep(200);
    }
  } else {
    log('distinct public_id 为 0：无需调用 Cloudinary 查询（凭据已校验）');
  }

  const foundPublicIdCount = bytesByPublicId.size;
  const missingPublicIdCount = distinctPublicIds.length - foundPublicIdCount;
  log(
    `覆盖率：distinct public_id ${distinctPublicIds.length}，命中 ${foundPublicIdCount}，缺失 ${missingPublicIdCount}${cappedBytesCount > 0 ? `，超 ${MAX_IMAGE_BYTES} 截断 ${cappedBytesCount}` : ''}`,
  );
  if (distinctPublicIds.length > 0 && foundPublicIdCount === 0) {
    throw new FatalError(
      `致命：${distinctPublicIds.length} 个 public_id 在 Cloudinary 全部未命中（found=0），拒绝继续（未写库）。请确认 CLOUDINARY_CLOUD_NAME 与项目一致、API 凭据具备 Admin 权限、资源未被清理。`,
      2,
    );
  }

  // ── 计划：boh_cloud_entries.content_blocks ────────────────────────────────
  const entryStats = {
    changedRows: 0,
    changedBlocks: 0,
    foundBlocks: 0,
    missingBlocks: 0,
    skippedInvalidId: 0,
  };
  const entryPlan = [];
  for (const entry of entries) {
    if (!UUID_RE.test(entry.id)) {
      entryStats.skippedInvalidId += 1;
      continue;
    }
    let changed = false;
    const nextBlocks = entry.blocks.map((block) => {
      if (!isImageBlock(block)) return block;
      const publicId = getBlockPublicId(block);
      if (!publicId) return block;
      const found = bytesByPublicId.has(publicId);
      const target = found ? bytesByPublicId.get(publicId) : 0;
      if (found) entryStats.foundBlocks += 1;
      else entryStats.missingBlocks += 1;
      const current = readBytesField(block);
      if (current.has && current.value === target) return block;
      changed = true;
      entryStats.changedBlocks += 1;
      return { ...block, bytes: target };
    });
    if (changed) {
      entryPlan.push({ id: entry.id, blocks: nextBlocks });
      entryStats.changedRows += 1;
    }
  }

  // ── 计划：forum_post_images.bytes（按 public_id 分组）─────────────────────
  const forumStats = {
    changedRows: 0,
    foundRows: 0,
    missingRows: 0,
    noPublicIdRows: 0,
  };
  const forumTargetByPublicId = new Map();
  for (const row of forumRows) {
    const found = Boolean(row.publicId) && bytesByPublicId.has(row.publicId);
    const target = found ? bytesByPublicId.get(row.publicId) : 0;
    if (found) forumStats.foundRows += 1;
    else forumStats.missingRows += 1;
    if (!row.publicId) forumStats.noPublicIdRows += 1;
    const current = Number.isFinite(row.bytes) ? row.bytes : NaN;
    if (current === target) continue;
    forumStats.changedRows += 1;
    forumTargetByPublicId.set(row.publicId, target);
  }
  const forumPlan = [...forumTargetByPublicId.entries()].map(([publicId, bytes]) => ({
    publicId,
    bytes,
  }));

  // ── 计划：boh_cloud_image_trash.block ─────────────────────────────────────
  const trashStats = {
    changedRows: 0,
    foundBlocks: 0,
    missingBlocks: 0,
    skippedInvalidId: 0,
  };
  const trashPlan = [];
  for (const row of trashRows) {
    if (!UUID_RE.test(row.id)) {
      trashStats.skippedInvalidId += 1;
      continue;
    }
    const found = Boolean(row.publicId) && bytesByPublicId.has(row.publicId);
    const target = found ? bytesByPublicId.get(row.publicId) : 0;
    if (found) trashStats.foundBlocks += 1;
    else trashStats.missingBlocks += 1;
    const current = readBytesField(row.block);
    if (current.has && current.value === target) continue;
    trashStats.changedRows += 1;
    trashPlan.push({ id: row.id, block: { ...row.block, bytes: target } });
  }

  log(
    `回填计划（增量）：entries ${entryStats.changedRows} 行 / ${entryStats.changedBlocks} 块（命中块 ${entryStats.foundBlocks}，缺失块 ${entryStats.missingBlocks}）；forum_post_images ${forumStats.changedRows} 行 / ${forumPlan.length} 个 public_id（命中 ${forumStats.foundRows} 行，缺失 ${forumStats.missingRows} 行，空 public_id ${forumStats.noPublicIdRows} 行）；trash ${trashStats.changedRows} 行（命中 ${trashStats.foundBlocks}，缺失 ${trashStats.missingBlocks}）`,
  );

  let entryResult = { updated: 0, failures: [] };
  let forumResult = { updated: 0, failures: [] };
  let trashResult = { updated: 0, failures: [] };

  if (!applyMode) {
    log('DRY-RUN：未写库；加 --apply 才执行写库（建议先核对上述覆盖率与下方验证区块）');
  } else {
    log('APPLY：开始写库（幂等，可重复执行）…');

    if (entryPlan.length > 0) {
      entryResult = await applyPlan({
        ref,
        token,
        label: 'boh_cloud_entries',
        plan: entryPlan,
        maxItems: ENTRY_BATCH_MAX_ITEMS,
        maxChars: ENTRY_BATCH_MAX_CHARS,
        renderItem: (item) =>
          `(${sqlLiteral(item.id)}, ${sqlLiteral(JSON.stringify(item.blocks))}::jsonb)`,
        buildBatchSql: (chunk) => {
          const valuesSql = chunk
            .map(
              (item) =>
                `(${sqlLiteral(item.id)}, ${sqlLiteral(JSON.stringify(item.blocks))}::jsonb)`,
            )
            .join(',\n  ');
          return `update public.boh_cloud_entries as e
set content_blocks = v.blocks
from (values
  ${valuesSql}
) as v(id, blocks)
where e.id = v.id::uuid`;
        },
        buildSingleSql: (item) => `update public.boh_cloud_entries as e
set content_blocks = ${sqlLiteral(JSON.stringify(item.blocks))}::jsonb
where e.id = ${sqlLiteral(item.id)}::uuid`,
        failureKey: (item) => `entry:${item.id}`,
      });
    }
    log(
      `boh_cloud_entries 写库完成：成功 ${entryResult.updated} 行，失败 ${entryResult.failures.length} 行（分 ${entryResult.batches ?? 0} 批）`,
    );
    printFailures('boh_cloud_entries', entryResult.failures);

    if (forumPlan.length > 0) {
      forumResult = await applyPlan({
        ref,
        token,
        label: 'forum_post_images',
        plan: forumPlan,
        maxItems: FORUM_BATCH_MAX_ITEMS,
        maxChars: FORUM_BATCH_MAX_CHARS,
        renderItem: (item) => `(${sqlLiteral(item.publicId)}, ${item.bytes})`,
        buildBatchSql: (chunk) => {
          const valuesSql = chunk
            .map((item) => `(${sqlLiteral(item.publicId)}, ${item.bytes})`)
            .join(',\n  ');
          return `update public.forum_post_images as i
set bytes = v.bytes::bigint
from (values
  ${valuesSql}
) as v(public_id, bytes)
where i.public_id = v.public_id
  and i.bytes is distinct from v.bytes::bigint`;
        },
        buildSingleSql: (item) => `update public.forum_post_images as i
set bytes = ${item.bytes}::bigint
where i.public_id = ${sqlLiteral(item.publicId)}
  and i.bytes is distinct from ${item.bytes}::bigint`,
        failureKey: (item) => `forum_post_images:${item.publicId || '(空 public_id)'}`,
      });
    }
    log(
      `forum_post_images 写库完成：成功 ${forumResult.updated} 个 public_id，失败 ${forumResult.failures.length} 个（分 ${forumResult.batches ?? 0} 批）`,
    );
    printFailures('forum_post_images', forumResult.failures);

    if (trashPlan.length > 0) {
      trashResult = await applyPlan({
        ref,
        token,
        label: 'boh_cloud_image_trash',
        plan: trashPlan,
        maxItems: TRASH_BATCH_MAX_ITEMS,
        maxChars: TRASH_BATCH_MAX_CHARS,
        renderItem: (item) =>
          `(${sqlLiteral(item.id)}, ${sqlLiteral(JSON.stringify(item.block))}::jsonb)`,
        buildBatchSql: (chunk) => {
          const valuesSql = chunk
            .map(
              (item) =>
                `(${sqlLiteral(item.id)}, ${sqlLiteral(JSON.stringify(item.block))}::jsonb)`,
            )
            .join(',\n  ');
          return `update public.boh_cloud_image_trash as t
set block = v.block
from (values
  ${valuesSql}
) as v(id, block)
where t.id = v.id::uuid`;
        },
        buildSingleSql: (item) => `update public.boh_cloud_image_trash as t
set block = ${sqlLiteral(JSON.stringify(item.block))}::jsonb
where t.id = ${sqlLiteral(item.id)}::uuid`,
        failureKey: (item) => `trash:${item.id}`,
      });
    }
    log(
      `boh_cloud_image_trash 写库完成：成功 ${trashResult.updated} 行，失败 ${trashResult.failures.length} 行（分 ${trashResult.batches ?? 0} 批）`,
    );
    printFailures('boh_cloud_image_trash', trashResult.failures);
  }

  // ── 验证统计（区分「缺 bytes 字段」与「bytes = 0」）────────────────────────
  const loadValidation = async () => {
    try {
      const [entryRowsV, forumRowsV, trashRowsV] = await Promise.all([
        runQuery({ ref, token, query: ENTRY_VALIDATION_QUERY, readOnly: true }),
        runQuery({ ref, token, query: FORUM_VALIDATION_QUERY, readOnly: true }),
        runQuery({ ref, token, query: TRASH_VALIDATION_QUERY, readOnly: true }),
      ]);
      const numberize = (row) =>
        Object.fromEntries(
          Object.entries(row || {}).map(([key, value]) => [key, Number(value) || 0]),
        );
      return {
        entry: numberize(entryRowsV[0]),
        forum: numberize(forumRowsV[0]),
        trash: numberize(trashRowsV[0]),
      };
    } catch (error) {
      warn(`验证查询失败（不影响已完成的写库结果）：${truncate(error?.message || error, 240)}`);
      return null;
    }
  };
  const validation = await loadValidation();
  if (validation) {
    const { entry, forum, trash } = validation;
    log(`验证（${applyMode ? '回填后' : '当前只读，回填前状态'}）：`);
    log(
      `  boh_cloud_entries 图片块：总数 ${entry.image_blocks} = 合法 ${entry.valid_bytes} + bytes=0 ${entry.zero_value} + 缺 bytes 字段 ${entry.missing_bytes_field} + 非法 ${entry.invalid_bytes}`,
    );
    log(
      `  forum_post_images：总数 ${forum.rows} = 合法 ${forum.valid_bytes} + bytes=0 ${forum.zero_value}`,
    );
    log(
      `  boh_cloud_image_trash：总数 ${trash.rows} = 合法 ${trash.valid_bytes} + bytes=0 ${trash.zero_value} + 缺 bytes 字段 ${trash.missing_bytes_field} + 非法 ${trash.invalid_bytes}`,
    );
    log(
      `  说明：bytes=0 表示 Cloudinary 查无此资源（已删/旧数据），与缺 bytes 字段一样按 ${LEGACY_IMAGE_BYTES_FALLBACK}（2MB）保守兜底。`,
    );
  }

  const allFailures = [
    ...entryResult.failures.map((failure) => ({ ...failure })),
    ...forumResult.failures.map((failure) => ({ ...failure })),
    ...trashResult.failures.map((failure) => ({ ...failure })),
  ];

  if (!applyMode) {
    log(
      `DRY-RUN 完成：entries 待更新 ${entryPlan.length} 行、forum_post_images 待更新 ${forumStats.changedRows} 行（${forumPlan.length} 个 public_id）、trash 待更新 ${trashPlan.length} 行。未写任何数据。`,
    );
    return;
  }

  log(
    `APPLY 完成：entries ${entryResult.updated} 行、forum_post_images ${forumResult.updated} 个 public_id、trash ${trashResult.updated} 行；失败合计 ${allFailures.length} 项`,
  );
  if (allFailures.length > 0) {
    throw new FatalError(
      `有 ${allFailures.length} 项更新失败（见上方失败清单）。脚本幂等，排查后可直接重跑 --apply；验证未通过前不要 apply 2026121602_cloud_storage_bytes_switch.sql。`,
      1,
    );
  }
  if (!validation) {
    throw new FatalError(
      '验证查询失败，无法确认回填完整性；请手动核对后再决定是否推进 2026121602_cloud_storage_bytes_switch.sql。',
      1,
    );
  }
  const incompleteBlocks =
    validation.entry.missing_bytes_field +
    validation.entry.invalid_bytes +
    validation.trash.missing_bytes_field +
    validation.trash.invalid_bytes;
  if (incompleteBlocks > 0) {
    throw new FatalError(
      `写库无失败项，但验证仍有 ${incompleteBlocks} 个块的 bytes 缺失/非法（可能是无 publicId 或批量更新未命中）。请查看验证区块后再决定是否推进迁移 2。`,
      1,
    );
  }
  log(
    '验证通过：缺失 bytes 字段 / 非法值均为 0；可继续 apply 2026121602_cloud_storage_bytes_switch.sql。',
  );
};

try {
  await main();
} catch (error) {
  if (error instanceof FatalError) {
    console.error(`[backfill] ❌ ${error.message}`);
    process.exit(error.exitCode || 1);
  }
  console.error(`[backfill] ❌ 未预期错误：${truncate(error?.stack || error, 800)}`);
  process.exit(1);
}
