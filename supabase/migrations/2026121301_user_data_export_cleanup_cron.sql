-- 用户数据导出 ZIP 每日清理（2026-12-13）
--
-- 背景：2026081510 / 2026081515 里，导出 ZIP 只在「本人下次调接口」时懒删除；
--   线上 cron 没有任何对应任务。用户不再登录（或注销账号后 job 行被级联删除）时，
--   一个含健康数据、照片的全量 ZIP 会永久留在私有桶 user-exports 里。
--
-- 处理：每日 04:45 调 user-data-export-cleanup（verify_jwt=false +
--   push_dispatch_key 校验，与 purge-cloud-image-trash 同一套模式）：
--   ① 过期任务删对象并标 expired；② 任务行已不存在的孤儿 ZIP 直接删。
--
-- 幂等：先 unschedule 同名任务再建；vault 缺 secret 时只 raise notice 不报错。

begin;

do $cron$
declare
  v_has_url boolean := false;
  v_has_key boolean := false;
begin
  select exists (select 1 from vault.decrypted_secrets where name = 'supabase_url')
    into v_has_url;
  select exists (select 1 from vault.decrypted_secrets where name = 'push_dispatch_key')
    into v_has_key;

  if not v_has_url or not v_has_key then
    raise notice '缺少 vault secret（supabase_url / push_dispatch_key），跳过导出清理任务。';
    return;
  end if;

  begin
    perform cron.unschedule(jobid)
      from cron.job
     where jobname = 'cleanup_user_data_export_files_daily';
  exception when undefined_table or undefined_function or invalid_schema_name then
    null;
  end;

  -- 每天 04:45（避开既有的 03:20 / 03:40 / 04:10 / 04:35 / 04:50）
  perform cron.schedule(
    'cleanup_user_data_export_files_daily',
    '45 4 * * *',
    $cmd$
      select net.http_post(
        url := rtrim((select decrypted_secret from vault.decrypted_secrets where name = 'supabase_url'), '/')
               || '/functions/v1/user-data-export-cleanup',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'push_dispatch_key'),
          'Content-Type', 'application/json'
        ),
        body := jsonb_build_object('trigger', 'pg_cron'),
        timeout_milliseconds := 120000
      );
    $cmd$
  );
exception when others then
  raise notice '创建导出 ZIP 清理任务失败：%', coalesce(sqlerrm, 'UNKNOWN_ERROR');
end;
$cron$;

commit;
