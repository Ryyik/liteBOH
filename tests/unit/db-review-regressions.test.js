import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenSource, squeezeSource, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const sqlBody = (rel, name, delimiter = '$function$') => {
  const sql = read(rel);
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} 应存在`).toBeGreaterThan(-1);
  const body = sql.indexOf(`as ${delimiter}`, start);
  const end = sql.indexOf(`\n${delimiter};`, body);
  expect(body, `${name} 应有函数体`).toBeGreaterThan(-1);
  expect(end, `${name} 应有函数结束符`).toBeGreaterThan(body);
  return squeezeSource(stripComments(sql.slice(start, end + delimiter.length + 2)));
};

/* 「迁移链上的最终定义」而不是「某个文件里的定义」。
   ————————————————————————————————————————————————————————————
   起因（2026-12-05 实测）：`2026112602_email_registered_check.sql` 在 git 里被原地
   改写过（`ed599ee6` 建真查版 → `8e619f8d` 改恒 false 版），而那条 version 早已登记进
   `supabase_migrations.schema_migrations` ⇒ `supabase db push` 视其已应用、永不重放，
   线上函数至今仍是**会枚举邮箱的旧版**。
   断言如果写死「读某个文件」，就会出现「文件对、线上错、测试绿」这种假门禁 ——
   正是本仓库 §2 反复警告的那类。这里的口径是：
     · 最终定义 = 版本号最大的那个文件里的定义；
     · 想修正线上状态**只能追加更大版本号的新迁移**，改旧文件无效。
   线上与仓库是否一致由 `scripts/check-db-drift.mjs`（线上档）负责，不在这里。 */
const migrationFiles = () =>
  readdirSync(resolve(root, 'supabase/migrations'))
    .filter((file) => file.endsWith('.sql'))
    .sort();

const definitionMatches = (sql, name) => [
  ...String(sql).matchAll(
    new RegExp(`create\\s+or\\s+replace\\s+function\\s+(public\\.)?${name}\\s*\\(`, 'gi'),
  ),
];

/* 取「整条链上最后一个定义」，口径与 `scripts/check-db-drift.mjs` 的基准一致：
   先按文件名（=版本号）排序，同文件内再按出现顺序取**最后**一处。
   同文件定义两次是真实存在的（`2026100404_fix_handle_new_user_search_path.sql`
   就把 `handle_new_user` 写了两遍），所以不能断言「每文件恰一处」——
   那种断言会把合法写法报成错，反而让人去放宽它。 */
const lastDefinition = (name) => {
  let found = null;
  for (const file of migrationFiles()) {
    const sql = read(`supabase/migrations/${file}`);
    for (const hit of definitionMatches(sql, name)) {
      found = { file, sql, hit };
    }
  }
  expect(found, `${name} 应至少有一处定义`).not.toBeNull();
  return found;
};

const finalFunctionDefinition = (name) => {
  const { file } = lastDefinition(name);
  return { file, sql: read(`supabase/migrations/${file}`) };
};

/* 取「整条 create 语句」的归一文本，用来做**跨文件逐字比对**。
   归一走 helpers/source（去注释 + 压空白）：重放文件与源文件都会被 prettier 之外的
   手工排版改动影响，拿原文 toContain 等于让格式决定测试成败。 */
const normalizedDefinition = (rel, name) => {
  const { sql, hit } = (() => {
    const text = read(rel);
    const hits = definitionMatches(text, name);
    expect(hits.length, `${name} 应至少有一处定义于 ${rel}`).toBeGreaterThan(0);
    return { sql: text, hit: hits[hits.length - 1] };
  })();
  const start = hit.index;
  const open = sql.indexOf('$', start + hit[0].length);
  expect(open, `${name} 应有美元引用起始`).toBeGreaterThan(-1);
  const tagEnd = sql.indexOf('$', open + 1);
  const tag = sql.slice(open, tagEnd + 1);
  const end = sql.indexOf(`${tag};`, tagEnd + 1);
  expect(end, `${name} 应有配对的 ${tag};`).toBeGreaterThan(tagEnd);
  return squeezeSource(stripComments(sql.slice(start, end + tag.length + 1)));
};

describe('database review regressions', () => {
  it('高风险 RPC 收紧后仍保留两个后台抽彩运维入口', () => {
    const sql = read('supabase/migrations/2026112605_harden_rpc_and_fix_xp.sql');
    expect(sql).toMatch(
      /grant execute on function public\.cleanup_lottery_scheduler_logs\(integer\)\s+to authenticated/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.execute_due_lottery_draws\(integer, text\)\s+to authenticated/,
    );
  });

  it('likes 只能本人插入，XP 不接受历史事件、自赞与 be_liked 手刷', () => {
    const migration = 'supabase/migrations/2026112710_harden_forum_xp_and_bohai_compat.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('drop policy if exists "Auth insert like" on public.likes');
    expect(sql).toContain('likes_insert_own');
    expect(sql).toContain('FORUM_LIKE:SELF_LIKE');
    expect(sql).toContain("v_reason not in ('post', 'reply', 'like')");
    expect(sql).toContain("timestamptz '2026-11-27 14:52:39+00'");
    expect(sql).toContain('p.author_id <> v_user_id');
  });

  it('后续迁移允许给自己的帖子点赞，但保留本人写入校验', () => {
    const migration = 'supabase/migrations/2026113001_allow_self_forum_likes.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('drop policy if exists likes_insert_own on public.likes');
    expect(sql).toContain('create policy likes_insert_own');
    expect(sql).toContain('(select auth.uid()) = user_id');
    expect(sql).not.toContain('and not exists');
    const fn = sqlBody(migration, 'toggle_forum_like');
    expect(fn).not.toContain('SELF_LIKE');
    expect(fn).not.toContain('p.author_id = v_user_id');
    expect(fn).toContain('insert into public.likes');
  });

  it('likes 时间戳用于区分迁移前历史点赞', () => {
    const migration = 'supabase/migrations/2026112712_likes_created_at.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('add column if not exists created_at timestamptz');
    expect(sql).toContain("timestamptz '1970-01-01 00:00:00+00'");
    expect(sql).toContain('set default now()');
    expect(sql).toContain('l.created_at >= v_started_at');
  });

  it('XP 台账冲突时显式按 NULL 处理，不能重复发放', () => {
    const migration = 'supabase/migrations/2026112711_xp_award_conflict_guard.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('if v_inserted is distinct from true then');
  });

  it('BOHAI 兼容视图只暴露安全列且不可写', () => {
    const migration = 'supabase/migrations/2026112710_harden_forum_xp_and_bohai_compat.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('create view public.bohai_model_configs');
    expect(sql).toContain('bohai_model_configs_public_read');
    expect(sql).toContain('revoke all on table public.bohai_model_configs');
    expect(sql).toContain('grant select on public.bohai_model_configs');
    expect(sql).not.toContain('select * from public.bolek_model_configs');
  });

  it('XP 台账启用 RLS 与显式 deny-all 策略', () => {
    const migration = 'supabase/migrations/2026112708_forum_xp_ledger_rls.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('alter table public.forum_experience_awards enable row level security');
    const policyMigration = 'supabase/migrations/2026112709_forum_xp_ledger_deny_clients.sql';
    expect(existsSync(resolve(root, policyMigration))).toBe(true);
    const policySql = read(policyMigration);
    expect(policySql).toContain('forum_experience_awards_no_client_access');
    expect(policySql).toMatch(/using\s*\(false\)\s+with check\s*\(false\)/i);
  });

  it('隐藏在线状态只允许 self-only RPC，撤销列级直更权', () => {
    const migration = 'supabase/migrations/2026112707_hide_online_status_self_rpc.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('revoke update (hide_online_status)');
    expect(sql).toContain('create or replace function public.update_my_hide_online_status');
    expect(sql).toMatch(/where\s+id\s*=\s*auth\.uid\(\)/i);
  });

  it('数据库快照包含本轮新增的论坛卡位表', () => {
    const snapshot = JSON.parse(read('docs/db-schema-snapshot.json'));
    expect(snapshot.schema.forum_card_items).toBeDefined();
    expect(snapshot.schema.forum_experience_awards).toBeDefined();
    expect(snapshot.schema.bohai_model_configs).toBeDefined();
  });

  it('旧 BOHAI PWA/EF 兼容层在过渡期内保留', () => {
    const migration = 'supabase/migrations/2026112706_restore_bohai_compat.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('create view public.bohai_model_configs');
    expect(sql).toContain('security_invoker = true');
    expect(sql).toContain('create or replace function public.list_public_bohai_modes()');
    expect(sql).toContain('public.list_public_bolek_modes()');
  });

  it('经验发放按真实事件幂等，不能重复自刷', () => {
    const migration = 'supabase/migrations/2026112704_forum_xp_event_idempotency.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('forum_experience_awards');
    expect(sql).toContain('p_event_id uuid');
    expect(sql).toContain('on conflict do nothing');
    expect(sql).toMatch(/where\s+id\s*=\s*p_event_id\s+and\s+author_id\s*=\s*v_user_id/i);
  });

  it('被论坛 Hero 卡引用的活动 Hero 使用 RESTRICT，避免 SET NULL 撞 CHECK', () => {
    const migration = 'supabase/migrations/2026112703_forum_card_hero_restrict.sql';
    expect(existsSync(resolve(root, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain('forum_card_items_hero_id_fkey');
    expect(sql).toMatch(/references public\.home_heroes\(id\)\s+on delete restrict/i);
  });

  it('邮箱预检在迁移链上的最终定义不查 auth.users，且客户端授权已撤掉', () => {
    const { file, sql } = finalFunctionDefinition('is_email_registered');
    // 收口必须发生在「最后一次定义」那个文件里；写在更早的迁移里等于没写
    // （2026112602 就是反面教材：文件改了，version 早已应用，线上纹丝不动）
    expect(file).toBe('2026120501_signup_precheck_close_oracle.sql');

    const body = sqlBody(`supabase/migrations/${file}`, 'is_email_registered', '$$');
    expect(body).not.toMatch(/from\s+auth\.users/i);
    expect(body).not.toMatch(/\bexists\s*\(/i);
    expect(body).toMatch(/\breturn\s+false\s*;/i);

    // 撤权写全三个角色（AGENTS.md §3：from anon, authenticated, public 一个都不能漏）
    expect(sql).toMatch(/revoke all on function public\.is_email_registered\(text\) from public/i);
    expect(sql).toMatch(
      /revoke all on function public\.is_email_registered\(text\) from anon, authenticated/i,
    );
    // SECURITY DEFINER 的 search_path 不该再能碰到 auth schema
    expect(sql).toMatch(/set search_path = public, pg_temp/i);
    expect(sql).not.toMatch(/set search_path = public, auth/i);
    // PostgREST 缓存要重载，否则撤权后函数清单仍是旧的
    expect(sql).toMatch(/notify pgrst,\s*'reload schema'/i);
  });

  it('半成品清理覆盖 Cloud+ 等全部用户内容，并在锁行后重筛才 DELETE', () => {
    const body = sqlBody(
      'supabase/migrations/2026112507_cleanup_abandoned_signups.sql',
      'cleanup_abandoned_signups',
      '$fn$',
    );
    for (const table of ['boh_cloud_entries', 'boh_note_entries', 'photo_albums', 'user_gifts']) {
      expect(flattenSource(body), table).toContain(flattenSource(table));
    }
    expect(body).toMatch(/for\s+update\s+of\s+au\s*,\s*p/i);
    expect(body).toMatch(/p\.signup_completed_at\s+is\s+null/i);
    expect(body).toMatch(/coalesce\(au\.encrypted_password\s*,\s*''\)\s*=\s*''/i);
    expect(body).toMatch(/v_content_ids/i);
    const systemTables = body.match(
      /v_system_tables\s+constant\s+text\[\]\s*:=\s*array\[([\s\S]*?)\];/i,
    )?.[1];
    expect(systemTables).toBeDefined();
    for (const table of [
      'points_transactions',
      'notifications',
      'forum_experience_awards',
      'ai_token_reservations',
    ]) {
      expect(body, table).toContain(table);
      expect(systemTables, `${table} 不得整表排除`).not.toContain(`'${table}'`);
    }
    expect(body).toMatch(/reason\s+is\s+distinct\s+from\s+''signup_bonus''/i);
    expect(body).toMatch(/ref_table\s*<>\s*all\(v_system_tables\)/i);
    const guardBuilderAt = body.indexOf('v_content_guard_sql');
    const candidatesAt = body.indexOf('with candidates as');
    const candidateLimitAt = body.indexOf('limit %s');
    expect(guardBuilderAt).toBeGreaterThan(-1);
    expect(candidatesAt).toBeGreaterThan(guardBuilderAt);
    expect(candidateLimitAt).toBeGreaterThan(candidatesAt);
    expect(body.slice(0, candidateLimitAt)).toMatch(
      /not\s+exists\s*\(select\s+1\s+from\s+public\.%I/i,
    );
    expect(body).toMatch(/delete\s+from\s+auth\.users[\s\S]*?id\s*=\s*any\s*\(v_locked_ids\)/i);
    expect(body).toMatch(
      /id\s*=\s*any\s*\(v_locked_ids\)[\s\S]*?not\s*\(au\.id\s*=\s*any\s*\(v_content_ids\)\)/i,
    );
    const lockAt = body.indexOf('for update of au, p');
    const deleteAt = body.indexOf('delete from auth.users');
    const contentRecheckAt = body.indexOf('execute format(', lockAt);
    expect(lockAt).toBeGreaterThan(-1);
    expect(contentRecheckAt).toBeGreaterThan(lockAt);
    expect(deleteAt).toBeGreaterThan(contentRecheckAt);

    const migration = read('supabase/migrations/2026112507_cleanup_abandoned_signups.sql');
    const guard = sqlBody(
      'supabase/migrations/2026112507_cleanup_abandoned_signups.sql',
      'guard_abandoned_signup_delete',
      '$guard$',
    );
    expect(guard).toMatch(/current_setting\('boh\.cleanup_abandoned_signups'/i);
    expect(guard).toMatch(/current_setting\('boh\.cleanup_abandoned_content_sql'/i);
    expect(guard).toMatch(/v_completed_at\s+is\s+not\s+null/i);
    expect(guard).toMatch(/execute\s+format\(/i);
    expect(guard).toMatch(/old\.id\s*=\s*any\(v_content_ids\)/i);
    expect(guard).toMatch(/return\s+null/i);
    expect(migration).toMatch(/before\s+delete\s+on\s+auth\.users/i);
    expect(migration).toContain('execute function public.guard_abandoned_signup_delete()');
  });

  it('用户名生成使用随机后缀且有界，插入唯一冲突可有限重试', () => {
    const resolver = sqlBody(
      'supabase/migrations/2026112504_signup_email_first_flow.sql',
      'resolve_signup_username',
    );
    expect(resolver).toMatch(/gen_random_uuid\s*\(\s*\)/i);
    expect(resolver).toMatch(/while\s+v_try\s*<\s*6/i);
    expect(resolver).toMatch(/raise\s+exception[\s\S]*?USERNAME_GENERATION_EXHAUSTED/i);

    for (const trigger of ['handle_new_user', 'sync_profile_from_auth_user_insert']) {
      const body = sqlBody('supabase/migrations/2026112504_signup_email_first_flow.sql', trigger);
      expect(body, trigger).toMatch(/while\s+v_insert_attempt\s*<\s*6/i);
      expect(body, trigger).toMatch(/exception\s+when\s+unique_violation\s+then/i);
      expect(body, trigger).toMatch(/errcode\s*=\s*'40001'/i);
      expect(body, trigger).toMatch(/v_username\s*:=\s*public\.resolve_signup_username/i);
    }
  });

  it('2505 覆盖 2504 后，2901 按链恢复重试且不回归 signup bonus', () => {
    const orderedDefinition = (migration) => {
      const sql = read(`supabase/migrations/${migration}`);
      const start = sql.indexOf(
        'create or replace function public.sync_profile_from_auth_user_insert(',
      );
      expect(start, `${migration} 应定义同步函数`).toBeGreaterThan(-1);
      const end = sql.indexOf('\n$function$;', start);
      expect(end, `${migration} 的同步函数应完整结束`).toBeGreaterThan(start);
      return squeezeSource(stripComments(sql.slice(start, end + '\n$function$;'.length)));
    };
    const initial = orderedDefinition('2026112504_signup_email_first_flow.sql');
    const bonusHotfix = orderedDefinition('2026112505_fix_signup_bonus_dead_code.sql');
    const final = orderedDefinition('2026112901_signup_username_retry.sql');

    expect(initial).toMatch(/while\s+v_insert_attempt\s*<\s*6/i);
    expect(bonusHotfix).not.toMatch(/while\s+v_insert_attempt/i);
    expect(bonusHotfix).not.toMatch(/v_is_new/i);
    for (const definition of [bonusHotfix, final]) {
      expect(definition).toMatch(/values\s*\(new\.id,\s*5,\s*5,\s*'signup_bonus'/i);
      expect(definition).toMatch(/on\s+conflict\s+do\s+nothing/i);
      expect(definition).toMatch(
        /if\s+found\s+then[\s\S]*?points\s*=\s*coalesce\(points,\s*0\)\s*\+\s*5/i,
      );
    }
    expect(final).toMatch(/while\s+v_insert_attempt\s*<\s*6/i);
    expect(final).toMatch(/exception\s+when\s+unique_violation\s+then/i);
    expect(final).toMatch(/v_username\s*:=\s*public\.resolve_signup_username/i);
    expect(final).toMatch(/errcode\s*=\s*'40001'/i);
    expect(final).not.toMatch(/v_is_new/i);
  });

  it('边缘采样以服务端全局日配额和突发频控限制写入，client_key 只负责去重', () => {
    const body = sqlBody(
      'supabase/migrations/2026112301_edge_probe_events.sql',
      'record_edge_probe',
    );
    expect(body).toMatch(/pg_advisory_xact_lock/i);
    expect(body).toMatch(/v_daily_limit\s+constant\s+integer\s*:=\s*1000/i);
    expect(body).toMatch(/if\s+v_daily_count\s*>=\s*v_daily_limit\s+then/i);
    expect(body).toMatch(/created_at\s*>\s*now\s*\(\s*\)\s*-\s*interval\s*'1\s+minute'/i);
    expect(body).toMatch(/v_minute_limit\s+constant\s+integer\s*:=\s*60/i);
    expect(body).toMatch(/if\s+v_minute_count\s*>=\s*v_minute_limit\s+then/i);
    expect(body).not.toMatch(/count\s*\(\s*distinct\s+client_key/i);
    expect(body).toMatch(/on\s+conflict\s*\(\s*client_key\s*,\s*probe_day\s*\)/i);
  });

  /* ── 重放迁移的「同步义务」──────────────────────────────────────────
     2026-12-05 的 16 处线上漂移，成因全是同一个：**已登记的迁移文件被原地改写**。
     version 早在 `schema_migrations` 里 ⇒ `db push` 永久跳过 ⇒ 新函数体一次也没上线，
     而仓库、review 记录、测试注释三处都写着「已加固」。线上 cron 因此每天在没有
     删除保护闸的情况下跑 `cleanup_abandoned_signups`。
     修完之后必须留牙，否则三个月后同一批文件会再漂一次。这条用例的口径：
       · 重放文件必须是链上的**最终定义**；
       · 重放体必须与源文件当前体**逐字相等**（归一后）——
         有人再改 `2026112507` 的函数体而不改重放文件，这里当场变红；
       · 新建（missing-online）的函数必须在同一文件里收权，否则等于给 anon 面加一条。
     线上↔仓库是否真的对得上，仍由 `scripts/check-db-drift.mjs` 负责（需 token，不进 CI）；
     这条只锁「源文件之间不许互相脱钩」，CI 跑得起。 */
  const REPLAYED = [
    [
      'resolve_signup_username',
      '2026112504_signup_email_first_flow.sql',
      '2026120502_replay_signup_hardening.sql',
    ],
    [
      'handle_new_user',
      '2026112504_signup_email_first_flow.sql',
      '2026120502_replay_signup_hardening.sql',
    ],
    [
      'cleanup_abandoned_signups',
      '2026112507_cleanup_abandoned_signups.sql',
      '2026120502_replay_signup_hardening.sql',
    ],
    [
      'guard_abandoned_signup_delete',
      '2026112507_cleanup_abandoned_signups.sql',
      '2026120502_replay_signup_hardening.sql',
    ],
    ['xmas_roster', '2026112302_xmas_exchange.sql', '2026120503_replay_xmas_lifecycle.sql'],
    ['xmas_draw_internal', '2026112302_xmas_exchange.sql', '2026120503_replay_xmas_lifecycle.sql'],
    ['xmas_my_result', '2026112302_xmas_exchange.sql', '2026120503_replay_xmas_lifecycle.sql'],
    [
      'xmas_admin_save_event',
      '2026112302_xmas_exchange.sql',
      '2026120503_replay_xmas_lifecycle.sql',
    ],
    [
      'xmas_admin_remove_participant',
      '2026112302_xmas_exchange.sql',
      '2026120503_replay_xmas_lifecycle.sql',
    ],
    [
      'record_edge_probe',
      '2026112301_edge_probe_events.sql',
      '2026120504_replay_probe_cloud_card_tier.sql',
    ],
    [
      'admin_cloudinary_usage_estimate',
      '2026063006_cloud_service_status_rpc.sql',
      '2026120504_replay_probe_cloud_card_tier.sql',
    ],
    [
      'guard_boh_cloud_entry_upload',
      '2026050704_zz_forum_cloud_sync_limit_guard.sql',
      '2026120504_replay_probe_cloud_card_tier.sql',
    ],
    [
      'sync_official_forum_card',
      '2026090702_forum_official_cards_and_quote_reposts.sql',
      '2026120504_replay_probe_cloud_card_tier.sql',
    ],
    [
      'get_user_subscription_tier',
      '2026112401_subscription_tier_merge.sql',
      '2026120504_replay_probe_cloud_card_tier.sql',
    ],
    [
      'validate_lottery_pity_winner_configuration',
      '2026081904_lottery_dynamic_pity_rewards.sql',
      '2026120504_replay_probe_cloud_card_tier.sql',
    ],
  ];

  it('已登记迁移被重放后，重放体与源文件当前体必须逐字相等（防止二次原地改写）', () => {
    for (const [name, source, replay] of REPLAYED) {
      expect(finalFunctionDefinition(name).file, `${name} 的最终定义应落在重放文件里`).toBe(replay);
      expect(
        normalizedDefinition(`supabase/migrations/${replay}`, name),
        `${name}：源文件 ${source} 改过而重放文件没跟上 ⇒ 线上又会漂一次`,
      ).toBe(normalizedDefinition(`supabase/migrations/${source}`, name));
    }
  });

  it('image_post_limit 的重放体只比源文件多一条 boh-free 别名', () => {
    const replay = normalizedDefinition(
      'supabase/migrations/2026120504_replay_probe_cloud_card_tier.sql',
      'image_post_limit',
    );
    const source = normalizedDefinition(
      'supabase/migrations/2026120301_subscription_image_quota.sql',
      'image_post_limit',
    );
    expect(replay).toContain("when 'boh-free' then 6");
    expect(replay.replace(/\s*when 'boh-free' then 6/i, '')).toBe(source);
    expect(finalFunctionDefinition('image_post_limit').file).toBe(
      '2026120504_replay_probe_cloud_card_tier.sql',
    );
  });

  it('重放里新建的触发函数在同一条迁移内收权并挂回触发器', () => {
    const cleanup = read('supabase/migrations/2026120502_replay_signup_hardening.sql');
    expect(cleanup).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.guard_abandoned_signup_delete\(\s*\)\s+from\s+public,\s*anon,\s*authenticated/i,
    );
    expect(cleanup).toMatch(
      /create\s+trigger\s+cleanup_abandoned_signups_guard\s+before\s+delete\s+on\s+auth\.users/i,
    );
    const misc = read('supabase/migrations/2026120504_replay_probe_cloud_card_tier.sql');
    expect(misc).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.validate_lottery_pity_winner_configuration\(\s*\)\s+from\s+public,\s*anon,\s*authenticated/i,
    );
    expect(misc).toMatch(
      /create\s+trigger\s+trg_lotteries_validate_pity_winner_configuration\s+before\s+insert\s+or\s+update\s+of\s+pity_mode,\s*winner_count\s+on\s+public\.lotteries/i,
    );
  });

  it('anon 收权对触发器函数保留 authenticated（撤了整个库没有先例自证触发器照样 firing）', () => {
    const sql = read('supabase/migrations/2026120505_revoke_anon_on_db_internal_helpers.sql');
    const sig = (fn) => fn.replace('(', '\\(').replace(')', '\\)');
    for (const fn of [
      'birthday_wishes_force_author_name()',
      'check_forum_image_quota()',
      'enforce_birthday_change_limit()',
    ]) {
      expect(sql, fn).toMatch(
        new RegExp(
          `revoke\\s+execute\\s+on\\s+function\\s+public\\.${sig(fn)}\\s+from\\s+public,\\s*anon;`,
          'i',
        ),
      );
    }
    for (const fn of ['image_daily_limit(p_tier text)', 'image_post_limit(p_tier text)']) {
      expect(sql, fn).toMatch(
        new RegExp(
          `revoke\\s+all\\s+on\\s+function\\s+public\\.${sig(fn)}\\s+from\\s+public,\\s*anon,\\s*authenticated;`,
          'i',
        ),
      );
    }
  });
});
