import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenSource, stripComments } from '../helpers/source.js';

// ─────────────────────────────────────────────────────────────────────────────
// Cloud+ guard_boh_cloud_entry_upload 对 source='forum' 备份条目的重复计费守卫。
//
// 事故：2026121602 的额度 = 非 forum 条目 image_bytes + 论坛图片字节 + 新行字节。
// 前台 backupPostImagesToCloud 在发帖成功（论坛图片已入 forum_post_images）后才插
// source='forum' 备份条目 ⇒ 论坛图片被算两次；接近额度的用户发帖自动备份会静默
// 收到 CLOUD_IMAGE_LIMIT_EXCEEDED。修复落在追加迁移 2026121605（2026121602 已上线
// 不能原地改写）。
// ─────────────────────────────────────────────────────────────────────────────

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const migrationFiles = () =>
  readdirSync(resolve(root, 'supabase/migrations'))
    .filter((file) => file.endsWith('.sql'))
    .sort();

const finalGuardFile = () => {
  let found = null;
  for (const file of migrationFiles()) {
    const sql = read(`supabase/migrations/${file}`);
    if (
      /create\s+or\s+replace\s+function\s+(public\.)?guard_boh_cloud_entry_upload\s*\(/i.test(sql)
    ) {
      found = file;
    }
  }
  return found;
};

const guardBody = () => {
  const rel = `supabase/migrations/${finalGuardFile()}`;
  const sql = read(rel);
  const start = sql.search(
    /create\s+or\s+replace\s+function\s+(public\.)?guard_boh_cloud_entry_upload\s*\(/i,
  );
  expect(start).toBeGreaterThan(-1);
  const open = sql.indexOf('$$', start);
  const end = sql.indexOf('$$;', open + 2);
  expect(open).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(open);
  return flattenSource(stripComments(sql.slice(start, end)));
};

describe('Cloud+ guard_boh_cloud_entry_upload：source=forum 备份不重复计费', () => {
  it('最终定义落在追加迁移 2026121605（不改已应用的 2026121602）', () => {
    expect(finalGuardFile()).toBe('2026121605_fix_cloud_guard_forum_backup.sql');
    expect(read('supabase/migrations/2026121605_fix_cloud_guard_forum_backup.sql')).toContain(
      'create or replace function public.guard_boh_cloud_entry_upload()',
    );
  });

  it('forum 来源只取非 forum 条目字节，再与新行字节比较', () => {
    const body = guardBody();
    expect(body).toContain(
      flattenSource("v_new_is_forum := coalesce(new.source, 'manual') = 'forum';"),
    );
    expect(body).toContain(flattenSource('if v_new_is_forum then'));

    const firstBranchStart = body.indexOf(flattenSource('if v_new_is_forum then'));
    const elseIdx = body.indexOf(flattenSource('else'), firstBranchStart);
    const endIfIdx = body.indexOf(flattenSource('end if;'), firstBranchStart);
    expect(elseIdx).toBeGreaterThan(firstBranchStart);
    expect(endIfIdx).toBeGreaterThan(elseIdx);
    const forumBranch = body.slice(firstBranchStart, elseIdx);
    const otherBranch = body.slice(elseIdx, endIfIdx);
    // forum 分支不能调用论坛图片字节口径（否则重复计论坛图片）
    expect(forumBranch).not.toContain('boh_cloud_count_forum_image_bytes');
    expect(forumBranch).toContain(flattenSource("coalesce(source, 'manual') <> 'forum'"));
    // 非 forum 分支保留原语义：非 forum 条目 + 论坛图片字节
    expect(otherBranch).toContain('boh_cloud_count_forum_image_bytes(new.user_id)');
    // 新行字节照常参与额度判定
    expect(body).toContain(
      flattenSource('if v_existing_image_bytes + v_image_bytes > v_storage_limit then'),
    );
  });

  it('小时图片数频率限制对 forum 来源同样不重复计论坛图片', () => {
    const body = guardBody();
    const occurrences = body.split(flattenSource('if v_new_is_forum then')).length - 1;
    expect(occurrences).toBeGreaterThanOrEqual(2);
    // 保留频率限制的非 forum 语义
    expect(body).toContain(
      flattenSource(
        "coalesce(public.boh_cloud_count_forum_images(new.user_id, now() - interval '1 hour'), 0)",
      ),
    );
    expect(body).toContain(flattenSource('CLOUD_IMAGE_RATE_LIMITED'));
    expect(body).toContain(flattenSource('CLOUD_ENTRY_RATE_LIMITED'));
  });

  it('其余校验与收权保持完整', () => {
    const body = guardBody();
    for (const token of [
      'INVALID_CLOUD_BLOCKS',
      'EMPTY_CLOUD_ENTRY',
      'CLOUD_BLOCKS_TOO_MANY',
      'INVALID_CLOUD_IMAGE_URL',
      'INVALID_CLOUD_IMAGE_PUBLIC_ID',
      'INVALID_CLOUD_IMAGE_DIMENSIONS',
      'INVALID_CLOUD_IMAGE_BYTES',
      'CLOUD_ENTRY_IMAGE_LIMIT_EXCEEDED',
      'CLOUD_TEXT_BLOCKS_TOO_MANY',
      'INVALID_CLOUD_COVER_IMAGE_URL',
      'CLOUD_IMAGE_LIMIT_EXCEEDED',
    ]) {
      expect(body).toContain(token);
    }
    const sql = read('supabase/migrations/2026121605_fix_cloud_guard_forum_backup.sql');
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.guard_boh_cloud_entry_upload\(\)\s+from\s+public,\s*anon,\s*authenticated;/i,
    );
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.guard_boh_cloud_entry_upload\(\)\s+to\s+service_role;/i,
    );
    expect(sql).toContain("notify pgrst, 'reload schema';");
  });
});
