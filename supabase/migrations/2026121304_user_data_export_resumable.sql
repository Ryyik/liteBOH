-- 用户数据导出：分轮续跑所需的任务列（2026-12-13）
--
-- 背景：user-data-export 是单次调用跑完「取数 → 下图 → 打包 → 上传」，
--   而 Edge Function 有 150s 墙钟。数据量大的账号会在中途被杀，任务停在
--   processing 直到被 stale 判定失败、用户 7 天额度却已消耗。
--
-- 改为分轮续跑后，每一轮只做预算内的一步，需要三个列：
--   phase       当前阶段 tables（取数）→ images（下图）→ zip（组装上传）
--   checkpoint  跨轮游标（表下标 / 图片游标 / 已落桶的分片清单 / 统计与截断标记）
--   lease_until 轮次租约：拿到租约的那次调用才真正打包，其余触发者让位，
--               避免「前端轮询 + 上一轮自调用」并发打包同一任务
--
-- 租约与 last_active_at 的分工：
--   lease_until   秒级「本轮是否有人在跑」，过期即可被下一次 status 接手
--   last_active_at 分钟级心跳；连续 12h 无进度才判 failed（见 EF 的 STALE_THRESHOLD_MS）

begin;

alter table public.user_data_export_jobs
  add column if not exists phase text not null default 'tables',
  add column if not exists checkpoint jsonb not null default '{}'::jsonb,
  add column if not exists lease_until timestamp with time zone;

comment on column public.user_data_export_jobs.phase is
  '导出阶段：tables=取数 / images=下载图片 / zip=组装上传（分轮续跑，2026-12-13）';
comment on column public.user_data_export_jobs.checkpoint is
  '跨轮游标：表下标、图片游标、已落桶分片清单、统计与截断标记';
comment on column public.user_data_export_jobs.lease_until is
  '轮次租约到期时间；为空或已过期说明没有调用在跑，下一次 status 可接手';

-- 续跑时按「处理中 + 租约过期」找任务
create index if not exists idx_user_data_export_jobs_lease
  on public.user_data_export_jobs (status, lease_until);

-- 历史数据：旧任务（v36 之前）可能停在 processing，phase 默认 tables 即可续跑；
-- 若其分片并不存在，zip 轮会因「中间产物缺失」失败并给出可重试的提示。

notify pgrst, 'reload schema';

commit;
