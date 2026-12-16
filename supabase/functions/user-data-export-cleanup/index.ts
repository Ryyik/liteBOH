/**
 * 用户数据导出 ZIP 清理（pg_cron 每日巡检）
 *
 * 为什么需要独立函数：
 *   user-data-export 的 verify_jwt=true（必须接用户 JWT），而 cron 用的是
 *   vault 里的 push_dispatch_key（非 JWT）—— 塞进同一个函数只能把 verify_jwt
 *   关掉，那会牺牲用户链路的鉴权。故拆成独立函数，verify_jwt=false +
 *   专用凭证校验，与 purge-cloud-image-trash 同一套模式。
 *
 * 清什么：
 *   ① 过期任务：status ∈ (ready, expired) 且 expires_at < now() → 删对象、标 expired。
 *      原先只有「本人下次调接口」才懒清理，用户不再登录时文件会永久滞留。
 *   ② 孤儿文件：桶内对象已找不到对应 user_data_export_jobs 行（账号注销后
 *      该表 on delete cascade 删行，但 storage 对象不会被级联删除）。
 *   ③ 失败/取消任务残留：status ∈ (failed, cancelled) 且仍有 file_path。
 */
import { jsonResponse } from '../_shared/cors.ts';
import { createServiceClient } from '../_shared/supabase.ts';

const EXPORT_BUCKET = 'user-exports';
const LIST_LIMIT = 1000;

type Svc = ReturnType<typeof createServiceClient>;

const hasTrustedAuthorization = (request: Request) => {
  const presented = String(request.headers.get('authorization') || '');
  const serviceRoleKey = String(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const dispatchKey = String(Deno.env.get('BOH_PUSH_DISPATCH_KEY') || '').trim();
  if (serviceRoleKey && presented === `Bearer ${serviceRoleKey}`) return true;
  return Boolean(dispatchKey) && presented === `Bearer ${dispatchKey}`;
};

const nowIso = () => new Date().toISOString();

/** 删对象：不存在也视为成功（幂等） */
const removeObjects = async (svc: Svc, paths: string[]) => {
  let failed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    try {
      const { error } = await svc.storage.from(EXPORT_BUCKET).remove(chunk);
      if (error) failed += chunk.length;
    } catch {
      failed += chunk.length;
    }
  }
  return failed;
};

/** ① 过期 / ③ 失败取消残留：按任务行清理 */
const purgeExpiredJobs = async (svc: Svc) => {
  const expiredPaths: string[] = [];
  const expiredIds: string[] = [];

  const { data: expired } = await svc
    .from('user_data_export_jobs')
    .select('id, file_path')
    .in('status', ['ready', 'expired'])
    .lt('expires_at', nowIso())
    .not('file_path', 'is', null)
    .limit(LIST_LIMIT);
  for (const job of expired ?? []) {
    if (job.file_path) expiredPaths.push(String(job.file_path));
    expiredIds.push(String(job.id));
  }

  const failedPaths: string[] = [];
  const { data: leftover } = await svc
    .from('user_data_export_jobs')
    .select('id, file_path')
    .in('status', ['failed', 'cancelled'])
    .not('file_path', 'is', null)
    .limit(LIST_LIMIT);
  for (const job of leftover ?? []) {
    if (job.file_path) failedPaths.push(String(job.file_path));
  }

  const failedDeletes =
    (expiredPaths.length ? await removeObjects(svc, expiredPaths) : 0) +
    (failedPaths.length ? await removeObjects(svc, failedPaths) : 0);

  if (expiredIds.length) {
    await svc
      .from('user_data_export_jobs')
      .update({ status: 'expired', stage: '已过期', file_path: null, file_size: null })
      .in('id', expiredIds);
  }
  if (failedPaths.length || expiredPaths.length) {
    // 失败/取消任务本来就不允许下载，直接清掉 file_path 指针
    await svc
      .from('user_data_export_jobs')
      .update({ file_path: null, file_size: null })
      .in('status', ['failed', 'cancelled'])
      .not('file_path', 'is', null);
  }

  return { expired: expiredPaths.length, leftover: failedPaths.length, failedDeletes };
};

/** ② 孤儿文件：桶里存在、但任务行已不存在（账号注销等） */
const purgeOrphanFiles = async (svc: Svc) => {
  let offset = 0;
  let scannedFolders = 0;
  let removed = 0;

  for (;;) {
    const { data: folders, error } = await svc.storage
      .from(EXPORT_BUCKET)
      .list('', { limit: LIST_LIMIT, offset });
    if (error || !folders?.length) break;
    const folderNames = folders.map((entry) => String(entry.name || '')).filter(Boolean);

    for (const folder of folderNames) {
      scannedFolders++;
      const { data: files } = await svc.storage
        .from(EXPORT_BUCKET)
        .list(folder, { limit: LIST_LIMIT, offset: 0 });
      const zipFiles = (files ?? [])
        .map((file) => String(file.name || ''))
        .filter((name) => name.endsWith('.zip'));
      if (!zipFiles.length) continue;

      const jobIds = zipFiles.map((name) => name.replace(/\.zip$/i, ''));
      const { data: jobs } = await svc.from('user_data_export_jobs').select('id').in('id', jobIds);
      const alive = new Set((jobs ?? []).map((job) => String(job.id)));

      const orphanPaths = zipFiles
        .filter((name) => !alive.has(name.replace(/\.zip$/i, '')))
        .map((name) => `${folder}/${name}`);
      if (orphanPaths.length) {
        const failed = await removeObjects(svc, orphanPaths);
        removed += orphanPaths.length - failed;
      }
    }

    if (folders.length < LIST_LIMIT) break;
    offset += LIST_LIMIT;
  }

  return { scannedFolders, removed };
};

/**
 * ④ 中间产物目录：`{uid}/_work/{jobId}/data|img/`（分轮续跑的临时分片与图片）。
 *    只在任务仍是 processing 时保留；已 ready / failed / cancelled / 行已删除的一律清掉。
 */
const purgeWorkFolders = async (svc: Svc) => {
  let offset = 0;
  let scanned = 0;
  let removed = 0;

  for (;;) {
    const { data: folders, error } = await svc.storage
      .from(EXPORT_BUCKET)
      .list('', { limit: LIST_LIMIT, offset });
    if (error || !folders?.length) break;

    for (const entry of folders) {
      const folder = String(entry.name || '');
      if (!folder) continue;
      const { data: work } = await svc.storage
        .from(EXPORT_BUCKET)
        .list(`${folder}/_work`, { limit: LIST_LIMIT });
      const jobDirs = (work ?? [])
        .map((item) => String(item.name || ''))
        .filter((name) => /^[0-9a-f-]{36}$/i.test(name));
      if (!jobDirs.length) continue;

      const { data: alive } = await svc
        .from('user_data_export_jobs')
        .select('id')
        .in('id', jobDirs)
        .eq('status', 'processing');
      const keep = new Set((alive ?? []).map((job) => String(job.id)));

      for (const jobId of jobDirs) {
        if (keep.has(jobId)) continue;
        scanned++;
        const paths: string[] = [];
        for (const dir of ['data', 'img']) {
          const { data: files } = await svc.storage
            .from(EXPORT_BUCKET)
            .list(`${folder}/_work/${jobId}/${dir}`, { limit: LIST_LIMIT });
          for (const file of files ?? []) {
            paths.push(`${folder}/_work/${jobId}/${dir}/${String(file.name)}`);
          }
        }
        if (!paths.length) continue;
        const failed = await removeObjects(svc, paths);
        removed += paths.length - failed;
      }
    }

    if (folders.length < LIST_LIMIT) break;
    offset += LIST_LIMIT;
  }

  return { scanned, removed };
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') {
    return new Response('ok');
  }
  if (!hasTrustedAuthorization(req)) {
    return jsonResponse({ ok: false, error: '未授权' }, 401, origin);
  }

  try {
    const svc = createServiceClient();
    const jobs = await purgeExpiredJobs(svc);
    const orphans = await purgeOrphanFiles(svc);
    const work = await purgeWorkFolders(svc);
    return jsonResponse({ ok: true, jobs, orphans, work }, 200, origin);
  } catch (error) {
    console.error('user-data-export-cleanup:', error);
    return jsonResponse({ ok: false, error: '服务器内部错误' }, 500, origin);
  }
});
