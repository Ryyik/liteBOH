import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenSource, stripComments } from '../helpers/source.js';

// ─────────────────────────────────────────────────────────────────────────────
// 用户数据导出的「范围与口径」守卫（2026-12-13）。
//
// 事故：导出清单自 2026-10-19 起没再更新，产品新增的摄影集 / 笔记 / 积分订单 /
// 订阅 / 中奖履约等 30 张个人数据表全部漏导出；同时 PostgREST max_rows=1000 让
// `.limit(10000)` 静默截断（manifest 也不标）。这份守卫锁三件事：
//   ① 关键用户数据表必须在 TABLE_SPECS / 反向查询里；
//   ② 凭据列（pushplus_token / encrypted_value）与回收站等显式排除；
//   ③ 取数必须 range 分页，不能再退回 `.limit(ROW_LIMIT)`。
// ⚠️ 断言全部走 flattenSource，否则 prettier 重排会集体假红（见 tests/helpers/source.js）。
// ─────────────────────────────────────────────────────────────────────────────

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

const raw = read('supabase/functions/user-data-export/index.ts');
const code = flattenSource(raw);
const codeNoComments = flattenSource(stripComments(raw));
// 导航壳构建函数的源码片段（用于断言它不依赖 <script>）
const shellStart = code.indexOf('const buildNavigationHtml');
const shellEnd = code.indexOf('const runExportRound =', shellStart);
const shellOnlySnippet =
  shellStart >= 0 && shellEnd > shellStart ? code.slice(shellStart, shellEnd) : '';

describe('user-data-export 导出范围', () => {
  it('覆盖用户内容类数据：帖子、评论、收到的赞、笔记、订单、订阅', () => {
    for (const path of [
      "path: 'forum/posts.json'",
      "path: 'forum/comments.json'",
      "path: 'notes/entries.json'",
      "path: 'records/shop_orders.json'",
      "path: 'records/subscriptions.json'",
      "path: 'records/lottery_fulfillments.json'",
      "path: 'bolek/ai_endpoints.json'",
    ]) {
      expect(code).toContain(flattenSource(path));
    }
  });

  it('导出「谁赞了我的帖子 / 我的评论」并带上点赞者用户名', () => {
    expect(code).toContain(flattenSource("path: 'forum/likes_received.json'"));
    expect(code).toContain(flattenSource("path: 'forum/comment_likes_received.json'"));
    expect(code).toContain(flattenSource('withUsernames: true'));
    expect(code).toContain(flattenSource('attachUsernames(svc, result.rows'));
    expect(code).toContain(flattenSource("'post_id, user_id, created_at'"));
  });

  it('不再引用已删除的 messages 表与已退场的摄影集表', () => {
    expect(codeNoComments).not.toContain(flattenSource("table: 'messages'"));
    expect(codeNoComments).not.toContain(flattenSource('records/messages.json'));
    expect(codeNoComments).not.toContain(flattenSource('photo_albums'));
    expect(codeNoComments).not.toContain(flattenSource('photo_album_pages'));
    expect(codeNoComments).not.toContain(flattenSource('photo/albums.json'));
  });

  it('profiles 走列白名单，不导出 pushplus_token', () => {
    expect(code).toContain(flattenSource('.select(PROFILE_COLUMNS)'));
    expect(codeNoComments).not.toContain(flattenSource("'pushplus_token'"));
  });

  it('自定义 AI 接入点剔除密钥密文，只留掩码', () => {
    expect(code).toContain(flattenSource('select: AI_ENDPOINT_COLUMNS'));
    expect(code).toContain(flattenSource('masked_value'));
    expect(codeNoComments).not.toContain(flattenSource('encrypted_value'));
  });

  it('分页取数：range 迭代，不再用 limit(ROW_LIMIT) 静默截断', () => {
    expect(code).toContain(flattenSource('.range(from, from + PAGE_SIZE - 1)'));
    expect(codeNoComments).not.toContain(flattenSource('.limit(ROW_LIMIT)'));
  });

  it('凭据与回收站显式排除并写进 manifest', () => {
    expect(code).toContain(flattenSource('EXCLUDED_TABLES'));
    expect(code).toContain(flattenSource("table: 'push_subscriptions'"));
    expect(code).toContain(flattenSource("table: 'boh_cloud_image_trash'"));
    expect(code).toContain(flattenSource('excluded: EXCLUDED_TABLES'));
  });

  it('离线预览页有「更多」分区承载笔记 / 订单 / 收到的赞', () => {
    expect(code).toContain(flattenSource('id="view-extras"'));
    expect(code).toContain(flattenSource("['extras','更多'"));
    expect(code).toContain(flattenSource("rows('forum/likes_received.json')"));
  });
});

describe('user-data-export 分轮续跑', () => {
  it('阶段与游标落库，租约防并发，一轮结束自调用下一轮', () => {
    expect(code).toContain(flattenSource('phase'));
    expect(code).toContain(flattenSource('checkpoint'));
    expect(code).toContain(flattenSource('lease_until'));
    expect(code).toContain(flattenSource('claimJob'));
    expect(code).toContain(flattenSource('isLeaseFree'));
    expect(code).toContain(flattenSource('chainNextRound'));
    expect(code).toContain(flattenSource('runExportRound'));
    // 轮次上限兜底：异常任务不会无限续跑
    expect(code).toContain(flattenSource('MAX_ROUNDS'));
  });

  it('中间产物落私有桶 _work 目录，成品就绪后清掉', () => {
    expect(code).toContain(flattenSource('/_work/'));
    expect(code).toContain(flattenSource('purgeWorkDir'));
    expect(code).toContain(flattenSource('downloadExportObject'));
  });

  it('内部续跑游标不返回给前端（每 3s 轮询一次，不能带整份图片清单）', () => {
    expect(code).toContain(flattenSource('const publicJob ='));
    expect(code).toContain(flattenSource('publicJob(job'));
    expect(code).toContain(flattenSource('checkpoint: _checkpoint'));
  });

  it('图片超原图预算后走 Cloudinary 降清，且不把 boh_ 目录当变换段', () => {
    expect(code).toContain(flattenSource('IMAGE_ORIGINAL_BUDGET_BYTES'));
    expect(code).toContain(flattenSource('downgradeImageUrl'));
    expect(code).toContain(flattenSource('TRANSFORM_PREFIXES'));
    // 2026-12-13 实测：PNG 走 q_/f_auto 降不下来，必须转 jpg
    expect(code).toContain(flattenSource('f_jpg'));
  });

  it('离线包补作者头像/用户名，并按需装表情静帧', () => {
    expect(code).toContain(flattenSource('enrichExportRows'));
    expect(code).toContain(flattenSource('author_avatar_url'));
    expect(code).toContain(flattenSource('fetchStickerFiles'));
    expect(code).toContain(flattenSource('sticker-packs/mianqiu/v1'));
    expect(code).toContain(flattenSource('stickers: stickerMap'));
    // 预览页把 [[cat:NN]] 渲染成图片，缺图退化成 🐱 而不是裸露 token
    expect(code).toContain(flattenSource('class="sticker"'));
  });

  it('按主流形态 A 组织离线包：导航壳 + schema + 图片索引', () => {
    expect(code).toContain(flattenSource("layout: 'structured+shell'"));
    expect(code).toContain(flattenSource('buildNavigationHtml'));
    expect(code).toContain(flattenSource('${root}/index.html`, shellHtml'));
    expect(code).toContain(flattenSource('${root}/preview.html`, previewHtml'));
    expect(code).toContain(flattenSource('${root}/schema.json'));
    expect(code).toContain(flattenSource('${root}/images.json'));
    // 导航壳不依赖脚本：断网/禁用 JS 也能看懂包结构
    expect(shellOnlySnippet).not.toContain('<script');
  });

  it('预览页：概览 / 全局搜索 / 按月分组 / 图墙与灯箱增强的接线', () => {
    // 概览是默认 tab（存档语义优先），数据来自 schema + imageStats
    expect(code).toContain(flattenSource("['overview','概览'"));
    expect(code).toContain(flattenSource('id="view-overview"'));
    expect(code).toContain(flattenSource('ov-grid'));
    expect(code).toContain(flattenSource('DATA.imageStats'));
    // 全局搜索：建索引 → 结果面板 → 点结果跳 tab
    expect(code).toContain(flattenSource('SEARCH_INDEX'));
    expect(code).toContain(flattenSource('searchPanel'));
    expect(code).toContain(flattenSource('data-goto'));
    expect(code).toContain(flattenSource('<mark>'));
    // 按月分组 + 月份快捷跳转
    expect(code).toContain(flattenSource('month-head'));
    expect(code).toContain(flattenSource('data-month'));
    // 图墙 + 灯箱缩放 / 保存单图
    expect(code).toContain(flattenSource('photo-grid'));
    expect(code).toContain(flattenSource('id="lbSave"'));
    expect(code).toContain(flattenSource("classList.toggle('zoom')"));
    // 树洞私密提示（保持全量导出，但要在页面上说清楚）
    expect(code).toContain(flattenSource('privacy-note'));
  });

  it('图片采集覆盖全部来源，且封面即使缺 post_images 行也能渲染', () => {
    // 2026-12-13 审计：144 张去重后 16MB，源清单必须逐项在册
    expect(code).toContain(flattenSource('points_card_image_url'));
    expect(code).toContain(flattenSource("'user_gifts', 'gift_image'"));
    expect(code).toContain(flattenSource("'points_card_presets', 'image_url'"));
    // 帖子封面必须有兜底（不能只依赖 forum_post_images）
    expect(code).toContain(flattenSource('if(cover&&imgs.indexOf(cover)<0)imgs.unshift(cover)'));
    // 队列顺序：帖子在 Cloud+ 之前（否则 Cloud+ 吃光预算，论坛整段无图）
    const flatRaw = raw.replace(/\s+/g, ' ');
    const queueStart = flatRaw.indexOf('const buildImageQueue');
    const queueBody = queueStart >= 0 ? flatRaw.slice(queueStart) : '';
    const postsAt = queueBody.indexOf("'posts', 'cover_image_url'");
    const cloudAt = queueBody.indexOf("'boh_cloud_entries',");
    expect(postsAt).toBeGreaterThan(0);
    expect(cloudAt).toBeGreaterThan(postsAt);
  });

  it('分片槽位从已有 checkpoint.files 推算（失败表空洞不会撞槽位）', () => {
    // 事故：单表读取失败只记 skipped 不写分片 ⇒ files.length < 1 + TABLE_SPECS.length，
    // 补充阶段用 files.length 当槽位会覆盖已有分片的 data/NN.json。
    expect(code).toContain(flattenSource('const nextShardSlot = (checkpoint: ExportCheckpoint'));
    expect(code).toContain(flattenSource('maxSlot + 1'));
    expect(code).toContain(flattenSource('let slot = nextShardSlot(checkpoint, userId, jobId);'));
    expect(codeNoComments).not.toContain(flattenSource('runSupplementStage(ctx, files.length)'));
    // 补充阶段中途抛错后重跑要幂等：已落 checkpoint 的 path 直接跳过，不重复 push
    expect(code).toContain(
      flattenSource('const existing = files.find((file) => file.path === options.path);'),
    );
    expect(code).toContain(flattenSource('files.push(shard);'));
    expect(code).toContain(flattenSource('slot += 1;'));
  });

  it('上传心跳顺延租约，且成品路径只在任务终止后清理（不删已就绪 ZIP）', () => {
    // 事故：上传重试窗口 2×25s+退避 > LEASE_MS=45s，心跳只刷 last_active_at ⇒
    // 3s 轮询会并发起第二轮；后一轮 finalize 0 行时无条件删 filePath 把成品删了。
    expect(code).toContain(flattenSource('const UPLOAD_HEARTBEAT_MS = 15_000;'));
    expect(code).toContain(flattenSource('lease_until: new Date(now + LEASE_MS).toISOString()'));
    expect(code).toContain(flattenSource(".eq('status', 'processing')"));
    expect(code).toContain(flattenSource('const discardUnreadyExportFile = async'));
    expect(code).toContain(flattenSource("if (status === 'ready')"));
    expect(code).toContain(
      flattenSource('if (currentPath !== filePath) await removeExportObjects(svc, [filePath]);'),
    );
    // progress 之外的心跳不能只用 last_active_at 单独 update
    expect(code).not.toContain(
      flattenSource("update({ last_active_at: nowIso() }).eq('id', jobId)"),
    );
    // 两处收尾（finalize 0 行 / CancelledError）都走状态感知清理
    expect(code).toContain(flattenSource('await discardUnreadyExportFile(svc, jobId, filePath);'));
    expect(code).not.toContain(
      flattenSource('if (filePath) await removeExportObjects(svc, [filePath]);'),
    );
    const roundStart = code.indexOf('const runExportRound =');
    const roundSnippet = roundStart >= 0 ? code.slice(roundStart) : '';
    expect(roundSnippet).not.toContain(flattenSource('removeExportObjects(svc, [filePath])'));
  });

  it('迁移里新增 phase / checkpoint / lease_until', () => {
    const migration = flattenSource(
      read('supabase/migrations/2026121304_user_data_export_resumable.sql'),
    );
    expect(migration).toContain(flattenSource('add column if not exists phase'));
    expect(migration).toContain(flattenSource('add column if not exists checkpoint'));
    expect(migration).toContain(flattenSource('add column if not exists lease_until'));
  });
});

describe('user-data-export 清理兜底', () => {
  it('独立清理函数只接受可信凭证', () => {
    const cleanup = flattenSource(read('supabase/functions/user-data-export-cleanup/index.ts'));
    expect(cleanup).toContain(flattenSource('hasTrustedAuthorization'));
    expect(cleanup).toContain(flattenSource('SUPABASE_SERVICE_ROLE_KEY'));
    expect(cleanup).toContain(flattenSource('BOH_PUSH_DISPATCH_KEY'));
  });

  it('迁移里注册了每日清理 cron（孤儿 ZIP 与过期 ZIP 都清）', () => {
    const migration = flattenSource(
      read('supabase/migrations/2026121301_user_data_export_cleanup_cron.sql'),
    );
    expect(migration).toContain(flattenSource("'cleanup_user_data_export_files_daily'"));
    expect(migration).toContain(flattenSource('/functions/v1/user-data-export-cleanup'));
  });
});
