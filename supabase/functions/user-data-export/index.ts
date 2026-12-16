/**
 * 用户数据导出 Edge Function（仿 X 的异步导出体验）
 *
 * action:
 * - create   申请导出（7 天一次；不允许与进行中任务并行），后台异步打包
 * - status   查询当前任务状态（前端轮询）
 * - download 获取短时效签名下载链接（10 分钟）
 * - cancel   取消进行中的任务
 *
 * 打包流程（分轮续跑，2026-12-13）：收集各表数据 → 下载图片（Cloudinary CDN /
 * Supabase avatars）→ jszip 生成 ZIP（JSON 用 DEFLATE，图片用 STORE）→ 上传私有桶
 * user-exports → 状态置为 ready，7 天后过期（懒清理）。
 *
 * 为什么分轮：平台墙钟 150s，数据量大的账号一轮做不完。改为「一轮只做预算内的一步」：
 *   - 各表 JSON 分片、已下载图片先落 `{uid}/_work/{jobId}/`（私有桶中间产物）；
 *   - 阶段与游标写进 user_data_export_jobs.phase / checkpoint；
 *   - 一轮结束若没做完就交还租约，前端 3s 轮询 status 时顺手拉起下一轮，
 *     上一轮末尾还会自调用一次 —— 页面开着就一直推进，关了页面回来也会接着做。
 *   - 只有真正 ready 才把 file_path 给前端，页面上的「可下载」就是最终态。
 *
 * 健壮性设计：
 * - 单表查询失败仅记录到 manifest.skipped，不中断整体导出
 * - 时间预算 / 图片数量 / 图片体积三重上限，超限截断并在 manifest 注明
 * - 关键节点检查任务是否已被取消
 * - 处理中断（函数被杀）靠租约自愈：lease_until 过期后任何一次 status 都能接手；
 *   连续 12h 完全无进度才标记 failed（期间都可续跑）
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimitDb } from '../_shared/rate-limiter.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
// jszip exposes its constructor as the package default export in Deno's npm
// compatibility layer. A named import makes the function fail during module
// initialization before it can handle any request.
import JSZip from 'npm:jszip@3.10.1';

// Supabase Edge Runtime 提供的全局，Deno 类型库未声明 ⇒ deno check 报 TS2304（本地声明一次）
declare const EdgeRuntime: { waitUntil: (promise: Promise<unknown>) => void };

const EXPORT_BUCKET = 'user-exports';
const RATE_LIMIT_DAYS = 7;
const LINK_VALID_SECONDS = 600;
const ROW_LIMIT = 10_000;
// PostgREST 的 max_rows 默认 1000：单次查询最多返回 1000 行，
// 所以 `.limit(ROW_LIMIT)` 是无效的（会静默截断）。必须按 1000 一页 range 迭代。
const PAGE_SIZE = 1_000;
const IN_CHUNK = 200; // `.in()` 的 id 分片大小
const MAX_IMAGES = 2000;
// Storage 项目全局单文件上限实测 50MB（52428800B）。图片预算必须给它 + JSON 留余量，
// 否则 ZIP 会因超限被 Storage 拒绝（413），整个导出白跑。
const MAX_TOTAL_IMAGE_BYTES = 40 * 1024 * 1024;
// 超过该体积后，后续图片改走 CDN 降清变体（不直接丢弃），优先保住图片数量。
// 2026-12-13 实测：原图是 976×1302 的 PNG，单张 2.3MB；`q_`/`f_auto` 对 PNG 无效。
// 144 张图只装进 117 张就撞 40MB 上限，而帖子图排在队尾 ⇒ 论坛整段无图。
// 故：原图预算压到 3MB，单张超过 700KB 立即降清（jpg），档位从 1280 起。
const IMAGE_ORIGINAL_BUDGET_BYTES = 3 * 1024 * 1024;
const IMAGE_MAX_SINGLE_BYTES = 700 * 1024;
// 降清档位：必须把 PNG 转成 jpg（q_/f_auto 对 PNG 几乎无效，实测降不下来）
const IMAGE_DOWNGRADE_WIDTHS = [1200, 960, 800];
const ZIP_SIZE_LIMIT = 48 * 1024 * 1024; // 留 2MB 给 multipart 与协议开销
const IMAGE_CONCURRENCY = 8;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;

// ── 分轮续跑预算（2026-12-13） ────────────────────────────────────────────
// 平台墙钟 150s：单轮只做「预算内的一步」，中间产物落私有桶，进度落库。
const ROUND_BUDGET_MS = 100_000; // 单轮总预算（给平台开销留 50s）
const TABLE_ROUND_BUDGET_MS = 55_000; // 单轮取数预算
const IMAGE_ROUND_BUDGET_MS = 60_000; // 单轮图片下载预算
const LEASE_MS = 45_000; // 租约：抢到租约的那次调用才真正打包
const LEASE_RELEASE_MS = 1_000; // 一轮结束后立刻放出租约，下一轮可无缝接手
const UPLOAD_TIMEOUT_MS = 25_000;
const STALE_THRESHOLD_MS = 12 * 60 * 60_000; // 12h 完全无进度才判失败（期间都可续跑）
const PROGRESS_WRITE_INTERVAL_MS = 2_000;
const MAX_ROUNDS = 80; // 兜底：异常任务不会无限续跑

// M2: create 入口限流（5 次/小时），防止高频创建任务造成资源放大
const EXPORT_CREATE_RATE_LIMIT_MAX_REQUESTS = 5;
const EXPORT_CREATE_RATE_LIMIT_WINDOW_MS = 3_600_000;

// M1: 图片下载域名白名单（防 SSRF）。仅允许可信 CDN 与当前 Supabase 项目 host
// （avatars 等 storage 直链）。新增自托管图片域名时，在下方数组追加小写 hostname（不含协议与端口）。
const ALLOWED_IMAGE_HOSTS = new Set([
  'res.cloudinary.com',
  'cdn.blockofhome.cn',
  // 表情包素材住在站点自己的 public/ 下（不进 bundle），离线包要按需抓静帧
  'www.blockofhome.cn',
]);
try {
  const supabaseHost = new URL(Deno.env.get('SUPABASE_URL') || '').hostname.toLowerCase();
  if (supabaseHost) ALLOWED_IMAGE_HOSTS.add(supabaseHost);
} catch {
  // SUPABASE_URL 缺失或非法时忽略
}

/** 用户数据表导出清单：表名 / ZIP 内路径 / 过滤列 */
interface TableSpec {
  table: string;
  path: string;
  /** 用户列；null 表示改用 orColumns 多列任一匹配 */
  column: string | null;
  label: string;
  /** 多列任一匹配（如 mail_outbox 的收件人/发件人） */
  orColumns?: string[];
  /** 列白名单，默认 *。用于剔除凭据列（pushplus_token / encrypted_value 等） */
  select?: string;
  /** 分页排序列，默认 created_at；null 表示不排序（无该列且条目量极小的表） */
  orderBy?: string | null;
}

/** profiles 导出列白名单：剔除 pushplus_token（推送凭据） */
const PROFILE_COLUMNS = [
  'id',
  'username',
  'join_date',
  'tags',
  'role',
  'points',
  'experience',
  'birth_month',
  'birth_day',
  'bio',
  'avatar_url',
  'shipping_recipient',
  'shipping_phone',
  'shipping_address',
  'gift_status',
  'gift_content',
  'gift_no',
  'gift_price',
  'gift_points',
  'pushplus_enabled',
  'is_boh_creator',
  'creator_platform_ids',
  'creator_platform_visibility',
  'creator_platform_order',
  'showcase_post_ids',
  'profile_background_url',
  'profile_background_public_id',
  'login_banned',
  'speech_banned',
  'ban_reason',
  'login_banned_until',
  'speech_banned_until',
  'last_active_at',
  'hide_online_status',
  'hide_follow_data',
  'is_banned',
  'is_muted',
  'mute_reason',
  'banned_until',
].join(', ');

/** 自定义 AI 接入点导出列白名单：剔除 encrypted_value（密钥密文） */
const AI_ENDPOINT_COLUMNS =
  'id, user_id, name, base_url, masked_value, status, last_test_status, last_test_message, last_tested_at, created_at, updated_at';

/**
 * 不随导出提供的数据表（会在 manifest.excluded 里写明原因）：
 * 凭据、他人身份、平台内部记录 —— 导出给用户本人也不应包含。
 */
const EXCLUDED_TABLES = [
  { table: 'push_subscriptions', reason: '浏览器推送凭据（endpoint / 密钥）' },
  { table: 'boh_cloud_image_trash', reason: 'Cloud+ 回收站内容（用户已删除）' },
  { table: 'boh_cloud_share_viewers', reason: '包含其他用户的访问身份' },
  { table: 'boh_ai_forum_memories', reason: '包含其他用户的事实信息' },
  { table: 'moderation_logs', reason: '平台内部审核记录' },
];

const TABLE_SPECS: TableSpec[] = [
  // —— 账号与资料 ——
  { table: 'user_addresses', path: 'profile/addresses.json', column: 'user_id', label: '收货地址' },
  {
    table: 'user_follows',
    path: 'profile/following.json',
    column: 'follower_id',
    label: '关注列表',
  },
  {
    table: 'user_follows',
    path: 'profile/followers.json',
    column: 'following_id',
    label: '粉丝列表',
  },
  {
    table: 'user_avatar_frames',
    path: 'profile/avatar_frames.json',
    column: 'user_id',
    label: '头像框',
    orderBy: 'acquired_at',
  },
  {
    table: 'points_card_presets',
    path: 'profile/points_card_presets.json',
    column: 'user_id',
    label: '积分卡面',
  },

  // —— 论坛 ——
  { table: 'posts', path: 'forum/posts.json', column: 'author_id', label: '论坛帖子' },
  {
    table: 'forum_post_images',
    path: 'forum/post_images.json',
    column: 'user_id',
    label: '帖子图片记录',
  },
  { table: 'forum_post_drafts', path: 'forum/drafts.json', column: 'user_id', label: '帖子草稿' },
  { table: 'comments', path: 'forum/comments.json', column: 'author_id', label: '我的评论' },
  { table: 'likes', path: 'forum/likes.json', column: 'user_id', label: '我点的赞', orderBy: 'id' },
  {
    table: 'comment_likes',
    path: 'forum/comment_likes.json',
    column: 'user_id',
    label: '我赞过的评论',
    orderBy: 'id',
  },
  {
    table: 'forum_weekly_checkins',
    path: 'forum/checkins.json',
    column: 'user_id',
    label: '每周签到',
  },
  {
    table: 'forum_experience_awards',
    path: 'forum/experience_awards.json',
    column: 'user_id',
    label: '经验值流水',
    orderBy: 'awarded_at',
  },
  {
    table: 'forum_post_reports',
    path: 'forum/reports.json',
    column: 'reporter_id',
    label: '我的举报',
  },
  {
    table: 'forum_post_submissions',
    path: 'forum/submissions.json',
    column: 'user_id',
    label: '帖子投稿',
  },
  {
    table: 'boh_creator_shows',
    path: 'forum/creator_shows.json',
    column: 'author_id',
    label: '创作者节目',
  },

  // —— 笔记 ——
  { table: 'boh_note_entries', path: 'notes/entries.json', column: 'user_id', label: '笔记' },

  // —— Cloud+ ——
  {
    table: 'boh_cloud_entries',
    path: 'cloud/entries.json',
    column: 'user_id',
    label: 'Cloud+ 条目',
  },
  {
    table: 'boh_cloud_share_channels',
    path: 'cloud/share_channels.json',
    column: 'user_id',
    label: 'Cloud+ 分享链接',
  },

  // —— 摄影集 ——
  { table: 'photo_albums', path: 'photo/albums.json', column: 'user_id', label: '摄影集' },
  {
    table: 'photo_album_photos',
    path: 'photo/photos.json',
    column: 'user_id',
    label: '摄影集照片',
  },
  {
    table: 'photo_album_exports',
    path: 'photo/exports.json',
    column: 'user_id',
    label: '摄影集导出记录',
  },

  // —— 树洞 ——
  {
    table: 'boh_treehole_spaces',
    path: 'treehole/space.json',
    column: 'user_id',
    label: '树洞空间',
  },
  {
    table: 'boh_treehole_memories',
    path: 'treehole/memories.json',
    column: 'user_id',
    label: '树洞记忆',
  },
  {
    table: 'boh_treehole_memory_candidates',
    path: 'treehole/memory_candidates.json',
    column: 'user_id',
    label: '树洞记忆候选',
  },

  // —— 互动 ——
  {
    table: 'user_impressions',
    path: 'interactions/impressions_authored.json',
    column: 'author_id',
    label: '发出的印象',
  },
  {
    table: 'user_impressions',
    path: 'interactions/impressions_received.json',
    column: 'target_id',
    label: '收到的印象',
  },
  {
    table: 'notifications',
    path: 'interactions/notifications.json',
    column: 'recipient_id',
    label: '站内通知',
  },
  {
    table: 'birthday_wishes',
    path: 'interactions/birthday_wishes.json',
    column: 'author_id',
    label: '生日祝福',
  },

  // —— 交易与权益 ——
  {
    table: 'lottery_entries',
    path: 'records/lottery_entries.json',
    column: 'user_id',
    label: '抽奖报名',
  },
  {
    table: 'lottery_draw_logs',
    path: 'records/lottery_draws.json',
    column: 'user_id',
    label: '抽奖记录',
  },
  {
    table: 'lottery_pity_progress',
    path: 'records/lottery_pity.json',
    column: 'user_id',
    label: '抽奖保底进度',
    orderBy: 'updated_at',
  },
  {
    table: 'lottery_winner_fulfillments',
    path: 'records/lottery_fulfillments.json',
    column: 'user_id',
    label: '中奖履约',
  },
  { table: 'user_gifts', path: 'records/gifts.json', column: 'user_id', label: '礼物记录' },
  {
    table: 'points_transactions',
    path: 'records/points_transactions.json',
    column: 'user_id',
    label: '积分流水',
  },
  {
    table: 'poster_requests',
    path: 'records/poster_requests.json',
    column: 'user_id',
    label: '海报申请',
  },
  {
    table: 'shop_points_orders',
    path: 'records/shop_orders.json',
    column: 'user_id',
    label: '积分商城订单',
  },
  {
    table: 'user_subscriptions',
    path: 'records/subscriptions.json',
    column: 'user_id',
    label: '订阅记录',
  },
  {
    table: 'anniversary_subscription_claims',
    path: 'records/anniversary_claims.json',
    column: 'user_id',
    label: '周年订阅领取',
  },
  {
    table: 'post_reward_claims',
    path: 'records/post_reward_claims.json',
    column: 'user_id',
    label: '帖子奖励',
  },
  {
    table: 'activity_entries',
    path: 'records/activity_entries.json',
    column: 'user_id',
    label: '活动报名',
  },
  {
    table: 'activity_rewards',
    path: 'records/activity_rewards.json',
    column: 'user_id',
    label: '活动奖励',
  },
  {
    table: 'user_birthday_gifts',
    path: 'records/birthday_gifts.json',
    column: 'user_id',
    label: '生日礼物',
  },
  {
    table: 'points_card_cats_unlocks',
    path: 'records/points_card_unlocks.json',
    column: 'user_id',
    label: '积分卡面解锁',
    orderBy: 'redeemed_at',
  },
  {
    table: 'xmas_exchange_participants',
    path: 'records/xmas_participant.json',
    column: 'user_id',
    label: '圣诞交换参与',
    orderBy: 'joined_at',
  },
  {
    table: 'xmas_exchange_matches',
    path: 'records/xmas_matches.json',
    column: null,
    orColumns: ['a_user_id', 'b_user_id'],
    label: '圣诞交换配对',
  },

  // —— 邮件 ——
  {
    table: 'mail_outbox',
    path: 'records/mail_outbox.json',
    column: null,
    orColumns: ['recipient_id', 'sender_id'],
    label: '邮件记录',
  },

  // —— BOH AI / Bolek ——
  {
    table: 'user_ai_endpoints',
    path: 'bolek/ai_endpoints.json',
    column: 'user_id',
    label: '自定义 AI 接入',
    select: AI_ENDPOINT_COLUMNS,
  },
  {
    table: 'user_ai_models',
    path: 'bolek/ai_models.json',
    column: 'user_id',
    label: '自定义 AI 模型',
  },
  {
    table: 'boh_ai_shared_memories',
    path: 'bolek/shared_memories.json',
    column: 'owner_user_id',
    label: 'AI 共享记忆',
  },
  {
    table: 'lab_usage_records',
    path: 'bolek/lab_usage.json',
    column: 'user_id',
    label: 'Lab 使用记录',
  },
  { table: 'ai_quota_log', path: 'bolek/ai_quota.json', column: 'user_id', label: 'AI 用量' },
  {
    table: 'ai_web_search_log',
    path: 'bolek/ai_web_search.json',
    column: 'user_id',
    label: 'AI 联网检索',
  },
];

class CancelledError extends Error {
  constructor() {
    super('export cancelled');
  }
}

const nowIso = () => new Date().toISOString();

const createServiceClient = () => {
  const url = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
};

// Supabase's newer `sb_secret_...` keys are valid API keys but are not JWTs.
// supabase-js Storage currently mirrors the key into `Authorization: Bearer`,
// which makes Storage reject them with "Invalid Compact JWS". Keep the key in
// `apikey` and only send a Bearer header when it is an actual JWT.
const getStorageHeaders = (token: string, contentType?: string) => {
  const anonKey = String(Deno.env.get('SUPABASE_ANON_KEY') || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
  const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}` };
  if (contentType) headers['Content-Type'] = contentType;
  return headers;
};

const uploadExportFile = async (
  path: string,
  bytes: Uint8Array,
  token: string,
  contentType = 'application/zip',
) => {
  const base = String(Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const url = `${base}/storage/v1/object/${EXPORT_BUCKET}/${path}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...getStorageHeaders(token, contentType), 'x-upsert': 'true' },
    // `BodyInit`（经 BufferSource）只接受 ArrayBuffer 背书的视图，而 jszip 返回
    // `Uint8Array<ArrayBufferLike>`。运行时它是 fresh 的普通（非共享）ArrayBuffer
    // 视图，fetch 收它完全合法 —— 按运行时语义显式断言；不用 .slice()（会为
    // 整个压缩包多复制一份临时内存，本文件按 50MB 图片量级做内存预算）。
    body: bytes as BodyInit,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`上传导出文件失败 HTTP ${response.status}: ${detail.slice(0, 300)}`);
  }
};

const createExportSignedUrl = async (path: string, expiresIn: number, token: string) => {
  const base = String(Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const response = await fetch(`${base}/storage/v1/object/sign/${EXPORT_BUCKET}/${path}`, {
    method: 'POST',
    headers: { ...getStorageHeaders(token, 'application/json') },
    body: JSON.stringify({ expiresIn }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body?.signedURL) return null;
  return body.signedURL.startsWith('http') ? body.signedURL : `${base}/storage/v1${body.signedURL}`;
};

/** 下载中间产物（分片 JSON / 图片）：走用户 token + 桶的 owner select 策略 */
const downloadExportObject = async (path: string, token: string): Promise<Uint8Array | null> => {
  const base = String(Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const response = await fetch(`${base}/storage/v1/object/${EXPORT_BUCKET}/${path}`, {
    headers: getStorageHeaders(token),
  });
  if (!response.ok) return null;
  return new Uint8Array(await response.arrayBuffer());
};

/** 删除中间产物（service client 走 service_role，桶上没给 authenticated delete 策略） */
const removeExportObjects = async (svc: Supa, paths: string[]) => {
  for (let i = 0; i < paths.length; i += 100) {
    try {
      await svc.storage.from(EXPORT_BUCKET).remove(paths.slice(i, i + 100));
    } catch (error) {
      console.error('user-data-export: 清理中间产物失败', error);
    }
  }
};

const verifyUser = async (
  request: Request,
): Promise<
  { ok: true; userId: string; token: string } | { ok: false; status: number; message: string }
> => {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, message: '缺少登录凭证' };

  const url = Deno.env.get('SUPABASE_URL') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!url || !anonKey || !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    return { ok: false, status: 500, message: '服务器配置缺失' };
  }

  const anon = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data, error } = await anon.auth.getUser(token);
  if (error || !data?.user?.id) {
    return { ok: false, status: 401, message: '登录状态已失效，请重新登录' };
  }
  return { ok: true, userId: data.user.id, token };
};

// =============================================
// 任务维护：过期懒清理 + 中断任务标记
// =============================================

const cleanupExpiredJobs = async (svc: ReturnType<typeof createServiceClient>, userId: string) => {
  const { data: expired } = await svc
    .from('user_data_export_jobs')
    .select('id, file_path')
    .eq('user_id', userId)
    .eq('status', 'ready')
    .lt('expires_at', nowIso());
  for (const job of expired ?? []) {
    if (job.file_path) {
      await svc.storage
        .from(EXPORT_BUCKET)
        .remove([job.file_path])
        .catch(() => {});
    }
    await svc
      .from('user_data_export_jobs')
      .update({ status: 'expired', stage: '已过期' })
      .eq('id', job.id);
  }
};

const markStaleJobsFailed = async (svc: ReturnType<typeof createServiceClient>, userId: string) => {
  const staleBefore = new Date(Date.now() - STALE_THRESHOLD_MS).toISOString();
  const { data: stale } = await svc
    .from('user_data_export_jobs')
    .select('id')
    .eq('user_id', userId)
    .eq('status', 'processing')
    .lt('last_active_at', staleBefore);
  for (const job of stale ?? []) {
    await svc
      .from('user_data_export_jobs')
      .update({
        status: 'failed',
        stage: '导出中断',
        error: '导出任务意外中断，请重新申请',
        completed_at: nowIso(),
      })
      .eq('id', job.id);
  }
};

const getLatestJob = async (svc: ReturnType<typeof createServiceClient>, userId: string) => {
  const { data } = await svc
    .from('user_data_export_jobs')
    .select('*')
    .eq('user_id', userId)
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ?? null;
};

/**
 * 对外返回的任务视图：剔除内部续跑状态。
 * checkpoint 里有整份图片清单与分片路径（可达上百 KB），前端每 3s 轮询一次，
 * 原样返回会让 payload 与带宽都被这些内部字段吃掉。
 */
const publicJob = (job: Record<string, unknown> | null) => {
  if (!job) return null;
  const { checkpoint: _checkpoint, lease_until: _leaseUntil, ...rest } = job;
  return rest;
};

type Supa = ReturnType<typeof createServiceClient>;

/**
 * 分页取数：PostgREST 的 max_rows=1000，单次请求最多返回 1000 行。
 * 必须用 range 迭代，否则超过 1000 行的表会被静默截断且 manifest 无任何标记。
 */
const fetchRowsPaged = async (
  svc: Supa,
  spec: Pick<TableSpec, 'table' | 'select' | 'column' | 'orColumns' | 'orderBy'>,
  userId: string,
): Promise<{ rows: Array<Record<string, unknown>>; error: unknown; truncated: boolean }> => {
  const rows: Array<Record<string, unknown>> = [];
  let from = 0;
  for (;;) {
    let query = svc
      .from(spec.table)
      .select(spec.select || '*')
      .range(from, from + PAGE_SIZE - 1);
    if (spec.orColumns?.length) {
      query = query.or(spec.orColumns.map((col) => `${col}.eq.${userId}`).join(','));
    } else if (spec.column) {
      query = query.eq(spec.column, userId);
    }
    if (spec.orderBy !== null) {
      query = query.order(spec.orderBy || 'created_at', { ascending: true });
    }
    const { data, error } = await query;
    if (error) return { rows, error, truncated: false };
    // select 是运行时拼接的列清单，supabase-js 推不出行类型，按运行时语义断言
    const page = (data ?? []) as unknown as Array<Record<string, unknown>>;
    rows.push(...page);
    if (page.length < PAGE_SIZE) return { rows, error: null, truncated: false };
    from += PAGE_SIZE;
    if (rows.length >= ROW_LIMIT) {
      return { rows: rows.slice(0, ROW_LIMIT), error: null, truncated: true };
    }
  }
};

/** 按 id 列表分片取数（反向关系：谁赞了我的帖子 / 我的评论） */
const fetchRowsByIn = async (
  svc: Supa,
  table: string,
  column: string,
  values: string[],
  select: string,
): Promise<{ rows: Array<Record<string, unknown>>; error: unknown; truncated: boolean }> => {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < values.length; i += IN_CHUNK) {
    const chunk = values.slice(i, i + IN_CHUNK);
    let from = 0;
    for (;;) {
      const { data, error } = await svc
        .from(table)
        .select(select)
        .in(column, chunk)
        // 按主键排序：高并发的点赞/评论点赞同秒大量写入，按 created_at 分页会重复或漏行
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) return { rows, error, truncated: false };
      const page = (data ?? []) as unknown as Array<Record<string, unknown>>;
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
      if (rows.length >= ROW_LIMIT) return { rows, error: null, truncated: true };
    }
  }
  return { rows, error: null, truncated: false };
};

/** 给记录补 username（点赞用户名单需要显示是谁） */
const attachUsernames = async (
  svc: Supa,
  rows: Array<Record<string, unknown>>,
  idKey: string,
): Promise<Array<Record<string, unknown>>> => {
  const ids = [...new Set(rows.map((row) => String(row[idKey] || '')).filter(Boolean))];
  const nameById = new Map<string, string>();
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const { data } = await svc
      .from('profiles')
      .select('id, username')
      .in('id', ids.slice(i, i + IN_CHUNK));
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      nameById.set(String(row.id), String(row.username || ''));
    }
  }
  return rows.map((row) => ({ ...row, username: nameById.get(String(row[idKey] || '')) || '' }));
};

// =============================================
// 图片 URL 提取工具
// =============================================

const looksLikeImageUrl = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^https?:\/\//i.test(s) &&
  (s.includes('/image/upload/') || /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|$)/i.test(s));

// M1: 图片 URL 域名必须在白名单内，防止 SSRF（URL.hostname 已天然去除端口）
const isAllowedImageHost = (url: string): boolean => {
  try {
    return ALLOWED_IMAGE_HOSTS.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
};

const collectImageUrlsFromJson = (node: unknown, out: Set<string>) => {
  if (!node) return;
  if (looksLikeImageUrl(node)) {
    out.add(node);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectImageUrlsFromJson(item, out);
    return;
  }
  if (typeof node === 'object') {
    for (const value of Object.values(node as Record<string, unknown>)) {
      collectImageUrlsFromJson(value, out);
    }
  }
};

const extOf = (url: string): string => {
  try {
    const m = new URL(url).pathname.match(/\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i);
    return m ? `.${m[1].toLowerCase()}` : '.jpg';
  } catch {
    return '.jpg';
  }
};

interface ImageTask {
  url: string;
  path: string;
}

// =============================================
// 后台导出：分轮续跑（2026-12-13）
// =============================================
// 一轮 = 抢租约 → 接着 checkpoint 做当前阶段 → 预算用完就落库、交还租约。
// 中间产物放 {uid}/_work/{jobId}/data|img/，由 zip 轮汇总后删除。

/** 各表 JSON 分片：落桶的中间产物 + ZIP 内路径 */
interface ExportShard {
  path: string;
  object: string;
  count: number;
}

/** 单张已下载图片的中间产物 */
interface ExportImagePart {
  url: string;
  path: string;
  object: string;
  /** 实际入包字节数（写到 images.json，便于核对降清是否生效） */
  bytes?: number;
  /** 降清档位：0 = 原图，>0 = IMAGE_DOWNGRADE_WIDTHS 下标 */
  level?: number;
}

/** 跨轮游标：阶段与进度都在这（写在 user_data_export_jobs.checkpoint） */
interface ExportCheckpoint {
  /** 下一个待处理的 TABLE_SPECS 下标；-1 = profile 分片还没写 */
  tableIndex?: number;
  /** 反向互动（谁赞了我 / 摄影集页面）是否已补齐 */
  supplementsDone?: boolean;
  files?: ExportShard[];
  totals?: Record<string, number>;
  skipped?: Array<{ table: string; path: string; reason: string }>;
  truncatedTables?: string[];
  images?: {
    queue: ImageTask[];
    cursor: number;
    stored: ExportImagePart[];
    bytes: number;
    failed: number;
    truncated: boolean;
  };
  /** 已执行的轮数（异常任务不会无限续跑） */
  rounds?: number;
}

type ExportPhase = 'tables' | 'images' | 'zip';

const workRoot = (userId: string, jobId: string) => `${userId}/_work/${jobId}`;
const shardObjectPath = (userId: string, jobId: string, index: number) =>
  `${workRoot(userId, jobId)}/data/${String(index).padStart(2, '0')}.json`;
const imageObjectPath = (userId: string, jobId: string, index: number, url: string) =>
  `${workRoot(userId, jobId)}/img/${String(index).padStart(4, '0')}${extOf(url)}`;

const isCloudinaryUrl = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase() === 'res.cloudinary.com';
  } catch {
    return false;
  }
};

// Cloudinary 变换段前缀（`boh_xxx` 这类目录名不能当变换段，否则降清会改坏 public_id）
const TRANSFORM_PREFIXES = new Set([
  'a',
  'ac',
  'af',
  'ao',
  'ar',
  'b',
  'bo',
  'c',
  'co',
  'cs',
  'dl',
  'dn',
  'dpr',
  'du',
  'e',
  'f',
  'fl',
  'fn',
  'fps',
  'g',
  'h',
  'if',
  'ki',
  'l',
  'o',
  'pg',
  'q',
  'r',
  'so',
  'sp',
  't',
  'vc',
  'vs',
  'w',
  'x',
  'y',
  'z',
]);

/** 降清：替换/插入变换段，保留 vNNN 与 public_id。非 Cloudinary 返回 null */
const downgradeImageUrl = (url: string, width: number): string | null => {
  const marker = '/image/upload/';
  const at = url.indexOf(marker);
  if (at < 0) return null;
  const head = url.slice(0, at + marker.length);
  const segments = url.slice(at + marker.length).split('/');
  if (!segments.length) return null;
  const transform = `c_limit,w_${width},q_65,f_jpg,b_white`;
  const token = segments[0].split(',')[0].split('_')[0].toLowerCase();
  if (TRANSFORM_PREFIXES.has(token)) segments[0] = transform;
  else segments.unshift(transform);
  return `${head}${segments.join('/')}`;
};

/** 抢租约：只有拿到租约的那次调用真正打包，其余触发者直接让位 */
const claimJob = async (
  svc: Supa,
  jobId: string,
): Promise<{ phase: ExportPhase; checkpoint: ExportCheckpoint } | null> => {
  const now = new Date();
  const { data } = await svc
    .from('user_data_export_jobs')
    .update({
      lease_until: new Date(now.getTime() + LEASE_MS).toISOString(),
      last_active_at: now.toISOString(),
    })
    .eq('id', jobId)
    .eq('status', 'processing')
    .or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`)
    .select('id, phase, checkpoint')
    .maybeSingle();
  if (!data) return null;
  const phase = String(data.phase || 'tables');
  return {
    phase: phase === 'images' || phase === 'zip' ? phase : 'tables',
    checkpoint: (data.checkpoint ?? {}) as ExportCheckpoint,
  };
};

/** 租约是否已释放（下一次 status / 自调用可以接手） */
const isLeaseFree = (lease: unknown) => !lease || new Date(String(lease)).getTime() <= Date.now();

/** 交还租约：置为过去时间，下一轮可立刻接手 */
const releaseJob = async (svc: Supa, jobId: string, patch: Record<string, unknown>) => {
  await svc
    .from('user_data_export_jobs')
    .update({
      ...patch,
      lease_until: new Date(Date.now() - LEASE_RELEASE_MS).toISOString(),
      last_active_at: nowIso(),
    })
    .eq('id', jobId)
    .eq('status', 'processing');
};

const failJob = async (svc: Supa, jobId: string, message: string) => {
  await svc
    .from('user_data_export_jobs')
    .update({
      status: 'failed',
      stage: '导出失败',
      error: message,
      completed_at: nowIso(),
      last_active_at: nowIso(),
      lease_until: null,
    })
    .eq('id', jobId)
    .eq('status', 'processing');
};

/** 中间产物清单（data / img 两个目录） */
const collectWorkObjects = async (svc: Supa, userId: string, jobId: string) => {
  const objects: string[] = [];
  for (const dir of ['data', 'img']) {
    let offset = 0;
    for (;;) {
      const { data } = await svc.storage
        .from(EXPORT_BUCKET)
        .list(`${workRoot(userId, jobId)}/${dir}`, { limit: 1000, offset });
      const names = (data ?? []).map((entry) => String(entry.name || '')).filter(Boolean);
      for (const name of names) objects.push(`${workRoot(userId, jobId)}/${dir}/${name}`);
      if (names.length < 1000) break;
      offset += 1000;
    }
  }
  return objects;
};

const purgeWorkDir = async (svc: Supa, userId: string, jobId: string) => {
  try {
    const objects = await collectWorkObjects(svc, userId, jobId);
    if (objects.length) await removeExportObjects(svc, objects);
  } catch (error) {
    console.error('user-data-export: 清理中间产物失败', error);
  }
};

/** 一轮的上下文：阶段函数只认这个，不直接碰 job 行 */
interface RoundCtx {
  svc: Supa;
  userId: string;
  jobId: string;
  token: string;
  checkpoint: ExportCheckpoint;
  checkCancelled: () => Promise<void>;
  writeProgress: (progress: number, stage: string, force?: boolean) => Promise<void>;
}

/** 编码并上传一片中间产物 */
const putShard = async (
  userId: string,
  jobId: string,
  slot: number,
  path: string,
  rows: Array<Record<string, unknown>>,
  token: string,
): Promise<ExportShard> => {
  const object = shardObjectPath(userId, jobId, slot);
  const bytes = new TextEncoder().encode(JSON.stringify(rows));
  await uploadExportFile(object, bytes, token, 'application/json');
  return { path, object, count: rows.length };
};

/** 小并发遍历（下载中间产物用，避免 600 个对象串行） */
const mapLimit = async <T>(items: T[], limit: number, fn: (item: T) => Promise<void>) => {
  let cursor = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      await fn(items[index]);
    }
  });
  await Promise.all(workers);
};

/**
 * 阶段一：取数。按 TABLE_SPECS 下标续跑，每张表写完分片就推进 checkpoint。
 * 返回 true = 全部表 + 反向互动都齐了。
 */
const runTablesStage = async (ctx: RoundCtx, budgetMs: number): Promise<boolean> => {
  const { svc, userId, jobId, token, checkpoint } = ctx;
  const files = (checkpoint.files ??= []);
  const totals = (checkpoint.totals ??= {});
  const skipped = (checkpoint.skipped ??= []);
  const truncatedTables = (checkpoint.truncatedTables ??= []);
  const stageStart = Date.now();
  let index = checkpoint.tableIndex ?? -1;

  if (index < 0) {
    const { data: profileRow } = await svc
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();
    const rows = profileRow ? [profileRow as unknown as Record<string, unknown>] : [];
    files.push(await putShard(userId, jobId, 0, 'profile/profile.json', rows, token));
    totals['个人资料'] = rows.length;
    index = 0;
    checkpoint.tableIndex = 0;
    await ctx.writeProgress(5, `正在收集数据（0/${TABLE_SPECS.length}）`, true);
  }

  for (; index < TABLE_SPECS.length; index++) {
    if (Date.now() - stageStart >= budgetMs) break;
    const spec = TABLE_SPECS[index];
    const result = await fetchRowsPaged(svc, spec, userId);
    await ctx.checkCancelled();
    if (result.error) {
      // L3: 单表失败（如表已移除）只记录、不中断、不透传原始错误细节
      console.error('[user-data-export] table skipped:', spec.table, result.error);
      skipped.push({ table: spec.table, path: spec.path, reason: '数据表暂时无法读取' });
      totals[spec.label] = 0;
    } else {
      files.push(await putShard(userId, jobId, index + 1, spec.path, result.rows, token));
      totals[spec.label] = result.rows.length;
      if (result.truncated) truncatedTables.push(spec.label);
    }
    checkpoint.tableIndex = index + 1;
    await ctx.writeProgress(
      5 + ((index + 1) / TABLE_SPECS.length) * 20,
      `正在收集数据（${index + 1}/${TABLE_SPECS.length}）`,
    );
  }

  if (index < TABLE_SPECS.length) return false;

  if (!checkpoint.supplementsDone) {
    await runSupplementStage(ctx, files.length);
    checkpoint.supplementsDone = true;
    await ctx.writeProgress(25, '正在整理数据', true);
  }
  return true;
};

/** 阶段一补充：反向互动与摄影集页面（只有 id 列表，按我的内容反查） */
const runSupplementStage = async (ctx: RoundCtx, slotBase: number) => {
  const { svc, userId, jobId, token, checkpoint } = ctx;
  const files = (checkpoint.files ??= []);
  const totals = (checkpoint.totals ??= {});
  const skipped = (checkpoint.skipped ??= []);
  const truncatedTables = (checkpoint.truncatedTables ??= []);
  let slot = slotBase;

  const idsOf = async (table: string, column: string) => {
    const { rows } = await fetchRowsPaged(
      svc,
      { table, select: 'id', column, orderBy: 'id' },
      userId,
    );
    return rows.map((row) => String(row.id || '')).filter(Boolean);
  };

  const pushIn = async (options: {
    table: string;
    column: string;
    values: string[];
    select: string;
    path: string;
    label: string;
    withUsernames?: boolean;
  }) => {
    if (!options.values.length) return;
    const result = await fetchRowsByIn(
      svc,
      options.table,
      options.column,
      options.values,
      options.select,
    );
    if (result.error) {
      skipped.push({ table: options.table, path: options.path, reason: '数据表暂时无法读取' });
      return;
    }
    const rows = options.withUsernames
      ? await attachUsernames(svc, result.rows, 'user_id')
      : result.rows;
    files.push(await putShard(userId, jobId, slot++, options.path, rows, token));
    totals[options.label] = rows.length;
    if (result.truncated) truncatedTables.push(options.label);
  };

  const postIds = await idsOf('posts', 'author_id');
  await pushIn({
    table: 'likes',
    column: 'post_id',
    values: postIds,
    select: 'post_id, user_id, created_at',
    path: 'forum/likes_received.json',
    label: '收到的赞',
    withUsernames: true,
  });

  const commentIds = await idsOf('comments', 'author_id');
  await pushIn({
    table: 'comment_likes',
    column: 'comment_id',
    values: commentIds,
    select: 'comment_id, user_id, created_at',
    path: 'forum/comment_likes_received.json',
    label: '评论收到的赞',
    withUsernames: true,
  });

  const albumIds = await idsOf('photo_albums', 'user_id');
  await pushIn({
    table: 'photo_album_pages',
    column: 'album_id',
    values: albumIds,
    select:
      'id, album_id, page_index, page_type, layout_id, chapter_title, note, photo_refs, headline, taken_on, place, created_at, updated_at',
    path: 'photo/pages.json',
    label: '摄影集页面',
  });

  await ctx.checkCancelled();
};

/** 图片清单：只查需要的列（不依赖上一阶段的分片，避免把大 JSON 再解析一遍） */
const buildImageQueue = async (
  svc: Supa,
  userId: string,
): Promise<{
  queue: ImageTask[];
  skipped: Array<{ table: string; path: string; reason: string }>;
}> => {
  const queue: ImageTask[] = [];
  const skipped: Array<{ table: string; path: string; reason: string }> = [];
  const seen = new Set<string>();
  const push = (url: unknown, folder: string, prefix: string) => {
    if (queue.length >= MAX_IMAGES) return;
    if (!looksLikeImageUrl(url) || seen.has(url)) return;
    // M1: 域名白名单校验，非白名单图片记入 skipped 不下载
    if (!isAllowedImageHost(url)) {
      skipped.push({ table: 'images', path: url, reason: 'UNSUPPORTED_IMAGE_HOST' });
      seen.add(url);
      return;
    }
    seen.add(url);
    queue.push({
      url,
      path: `${folder}/${prefix}_${String(queue.length + 1).padStart(3, '0')}${extOf(url)}`,
    });
  };

  const selectRows = async (table: string, select: string, column: string) =>
    (await fetchRowsPaged(svc, { table, select, column, orderBy: 'created_at' }, userId)).rows;

  // 优先级：头像 / 背景 → 帖子封面 / 帖子图 → Cloud+ → 摄影集 → 礼物与卡面
  // 2026-12-13 实测教训：Cloud+ 排在前面时，103 张图吃掉 42MB 预算，
  // 最新 11 条帖子的封面（排在队尾）全被截断 ⇒ 用户打开论坛「一张图都没有」。
  const { data: profileRow } = await svc
    .from('profiles')
    .select('avatar_url, profile_background_url, points_card_image_url')
    .eq('id', userId)
    .maybeSingle();
  if (profileRow) {
    push(profileRow.avatar_url, 'profile', 'avatar');
    push(profileRow.profile_background_url, 'profile', 'background');
    // 自定义积分卡卡面（2026-12-13 审计补漏：此前只导出了预设，漏了本人上传的那张）
    push(profileRow.points_card_image_url, 'profile', 'points_card');
  }

  for (const row of await selectRows('posts', 'cover_image_url', 'author_id')) {
    push(row.cover_image_url, 'forum/covers', 'cover');
  }
  for (const row of await selectRows('forum_post_images', 'post_id, url', 'user_id')) {
    const postId = typeof row.post_id === 'string' ? row.post_id.slice(0, 8) : 'unknown';
    push(row.url, `forum/images/${postId}`, 'img');
  }

  for (const row of await selectRows(
    'boh_cloud_entries',
    'cover_image_url, content_blocks',
    'user_id',
  )) {
    push(row.cover_image_url, 'cloud/images', 'cloud');
    const inner = new Set<string>();
    collectImageUrlsFromJson(row.content_blocks, inner);
    for (const url of inner) push(url, 'cloud/images', 'cloud');
  }
  for (const row of await selectRows('photo_albums', 'cover_url', 'user_id')) {
    push(row.cover_url, 'photo/covers', 'album');
  }
  for (const row of await selectRows('photo_album_photos', 'cloudinary_url', 'user_id')) {
    push(row.cloudinary_url, 'photo/images', 'photo');
  }
  const albumIds = (await selectRows('photo_albums', 'id', 'user_id'))
    .map((row) => String(row.id || ''))
    .filter(Boolean);
  if (albumIds.length) {
    const pages = await fetchRowsByIn(svc, 'photo_album_pages', 'album_id', albumIds, 'photo_refs');
    for (const row of pages.rows) {
      const inner = new Set<string>();
      collectImageUrlsFromJson(row.photo_refs, inner);
      for (const url of inner) push(url, 'photo/images', 'page');
    }
  }
  for (const row of await selectRows('user_gifts', 'gift_image', 'user_id')) {
    push(row.gift_image, 'records/gift_images', 'gift');
  }
  for (const row of await selectRows('points_card_presets', 'image_url', 'user_id')) {
    push(row.image_url, 'profile/points_card_presets', 'preset');
  }

  return { queue, skipped };
};

/**
 * 阶段二：下载图片。每张下完立刻落中间产物，游标续跑。
 * 原图预算（20MB）用完后自动降清（1600→1280→960），保数量不保清晰度。
 * 返回 true = 本轮已把图片处理完（含「超上限截断」）。
 */
const runImagesStage = async (ctx: RoundCtx, budgetMs: number): Promise<boolean> => {
  const { svc, userId, jobId, token, checkpoint } = ctx;

  if (!checkpoint.images) {
    const built = await buildImageQueue(svc, userId);
    checkpoint.skipped = [...(checkpoint.skipped ?? []), ...built.skipped];
    checkpoint.images = {
      queue: built.queue,
      cursor: 0,
      stored: [],
      bytes: 0,
      failed: 0,
      truncated: false,
    };
    await ctx.writeProgress(25, '正在下载图片', true);
  }
  const state = checkpoint.images;
  if (state.cursor >= state.queue.length) return true;

  const stageStart = Date.now();
  // 0 = 原图；1..n 依次对应 IMAGE_DOWNGRADE_WIDTHS
  let level = 0;
  let doneCount = 0;
  let lastSave = 0;

  const pickWidth = () =>
    level > 0 ? IMAGE_DOWNGRADE_WIDTHS[Math.min(level, IMAGE_DOWNGRADE_WIDTHS.length) - 1] : null;

  const fetchBytes = async (item: ImageTask) => {
    const width = pickWidth();
    const target = width ? (downgradeImageUrl(item.url, width) ?? item.url) : item.url;
    try {
      const response = await fetch(target, {
        signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      return new Uint8Array(await response.arrayBuffer());
    } catch {
      return null;
    }
  };

  const worker = async () => {
    for (;;) {
      if (Date.now() - stageStart >= budgetMs) return;
      if (state.stored.length >= MAX_IMAGES || state.bytes >= MAX_TOTAL_IMAGE_BYTES) {
        state.truncated = true;
        return;
      }
      const index = state.cursor++;
      const item = state.queue[index];
      if (!item) return;

      // 原图预算用完后，后续图片改走 CDN 降清（用户口径：清晰度可降，别丢图）
      if (level === 0 && state.bytes >= IMAGE_ORIGINAL_BUDGET_BYTES) level = 1;

      for (;;) {
        const bytes = await fetchBytes(item);
        if (!bytes) {
          state.failed++;
          break;
        }
        // 单张过大：先降一档再试（原图往往是 2MB 级 PNG，留着会挤掉后面几十张）
        if (
          bytes.byteLength > IMAGE_MAX_SINGLE_BYTES &&
          isCloudinaryUrl(item.url) &&
          level < IMAGE_DOWNGRADE_WIDTHS.length
        ) {
          level++;
          continue;
        }
        if (state.bytes + bytes.byteLength <= MAX_TOTAL_IMAGE_BYTES) {
          const object = imageObjectPath(userId, jobId, index, item.url);
          try {
            await uploadExportFile(object, bytes, token, 'application/octet-stream');
            state.stored.push({
              url: item.url,
              path: item.path,
              object,
              bytes: bytes.byteLength,
              level,
            });
            state.bytes += bytes.byteLength;
          } catch (error) {
            console.error('user-data-export: 图片中间产物上传失败', error);
            state.failed++;
          }
          break;
        }
        // 体积超预算：Cloudinary 再降一档；降到底就截断（其余图片仍继续尝试）
        if (level < IMAGE_DOWNGRADE_WIDTHS.length && isCloudinaryUrl(item.url)) {
          level++;
          continue;
        }
        state.truncated = true;
        break;
      }

      doneCount++;
      const now = Date.now();
      if (now - lastSave >= PROGRESS_WRITE_INTERVAL_MS) {
        lastSave = now;
        await ctx.writeProgress(
          25 + (state.cursor / Math.max(1, state.queue.length)) * 55,
          `正在下载图片（${state.stored.length}/${state.queue.length}）`,
          true,
        );
      }
      if (doneCount % 20 === 0) await ctx.checkCancelled();
    }
  };

  await Promise.all(Array.from({ length: IMAGE_CONCURRENCY }, () => worker()));
  await ctx.checkCancelled();

  if (state.truncated) return true;
  if (state.cursor < state.queue.length) {
    // 本轮预算用完：游标已落库，下一轮接着下
    await ctx.writeProgress(
      25 + (state.cursor / state.queue.length) * 55,
      `正在下载图片（${state.stored.length}/${state.queue.length}）`,
      true,
    );
    return false;
  }
  return true;
};

/**
 * 一轮自调用下一次 status：即使页面切后台 / 用户离开也能接着推进。
 * 抢租约保证不会有两个轮次同时打包；失败也不影响前端轮询兜底。
 */
const chainNextRound = (storageToken: string, origin: string | null) => {
  const base = String(Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  if (!base) return;
  const anonKey = String(Deno.env.get('SUPABASE_ANON_KEY') || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${storageToken}`,
  };
  if (anonKey) headers.apikey = anonKey;
  if (origin) headers.Origin = origin;
  void fetch(`${base}/functions/v1/user-data-export`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'status' }),
  }).catch(() => {});
};

/* ── 离线包增强：作者头像 / 用户名补全 + 表情包静帧 ───────────────────── */

const STICKER_BASE_URL = 'https://www.blockofhome.cn/sticker-packs/mianqiu/v1';
/** 与 src/config/sticker-pack.js 的 STICKER_IDS 对齐（01…50，两位字符串） */
const STICKER_IDS = new Set(
  Array.from({ length: 50 }, (_, index) => String(index + 1).padStart(2, '0')),
);

const collectStickerIds = (node: unknown, out: Set<string>) => {
  if (typeof node === 'string') {
    for (const match of node.matchAll(/\[\[cat:(\d{2})\]\]/g)) out.add(match[1]);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectStickerIds(item, out);
    return;
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node as Record<string, unknown>)) {
      collectStickerIds(value, out);
    }
  }
};

/**
 * 按需把用到的表情静帧塞进离线包（每张 ~3.7KB，只取正文里真出现的那几张）。
 * 静帧在 public/ 下，不在 bundle 里，所以只能走站点 URL 抓。
 */
const fetchStickerFiles = async (jsonFiles: Map<string, unknown[]>) => {
  const used = new Set<string>();
  for (const rows of jsonFiles.values()) collectStickerIds(rows, used);
  const files = new Map<string, Uint8Array>();
  await mapLimit(
    [...used].filter((id) => STICKER_IDS.has(id)),
    6,
    async (id) => {
      try {
        const response = await fetch(`${STICKER_BASE_URL}/cat-${id}.s.webp`, {
          signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
        });
        if (!response.ok) return;
        files.set(`stickers/cat-${id}.webp`, new Uint8Array(await response.arrayBuffer()));
      } catch {
        // 缺一张表情不影响主体数据，继续
      }
    },
  );
  return files;
};

/**
 * 补全作者信息：posts / comments 的 author_username 在库里通常有值，但头像没有；
 * 通知与印象原本只有 id，导出的包要能看懂「谁」做了什么。
 */
const enrichExportRows = async (svc: Supa, jsonFiles: Map<string, unknown[]>) => {
  const ids = new Set<string>();
  const collect = (path: string, column: string) => {
    for (const row of (jsonFiles.get(path) ?? []) as Array<Record<string, unknown>>) {
      const id = row[column];
      if (typeof id === 'string' && id) ids.add(id);
    }
  };
  collect('forum/posts.json', 'author_id');
  collect('forum/comments.json', 'author_id');
  collect('interactions/notifications.json', 'sender_id');
  collect('interactions/impressions_received.json', 'author_id');
  collect('interactions/impressions_authored.json', 'target_id');

  const profiles = new Map<string, { username: string; avatarUrl: string }>();
  const list = [...ids];
  for (let i = 0; i < list.length; i += IN_CHUNK) {
    const { data } = await svc
      .from('profiles')
      .select('id, username, avatar_url')
      .in('id', list.slice(i, i + IN_CHUNK));
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      profiles.set(String(row.id), {
        username: String(row.username || ''),
        avatarUrl: String(row.avatar_url || ''),
      });
    }
  }

  const fill = (path: string, idColumn: string, nameKey: string, avatarKey?: string) => {
    for (const row of (jsonFiles.get(path) ?? []) as Array<Record<string, unknown>>) {
      const profile = profiles.get(String(row[idColumn] || ''));
      if (!profile) continue;
      if (!row[nameKey] && profile.username) row[nameKey] = profile.username;
      if (avatarKey && profile.avatarUrl) row[avatarKey] = profile.avatarUrl;
    }
  };
  fill('forum/posts.json', 'author_id', 'author_username', 'author_avatar_url');
  fill('forum/comments.json', 'author_id', 'author_username', 'author_avatar_url');
  fill('interactions/notifications.json', 'sender_id', 'sender_username');
  fill('interactions/impressions_received.json', 'author_id', 'author_username');
  fill('interactions/impressions_authored.json', 'target_id', 'target_username');
};

/* ── 主流形态 A：结构化数据 + 静态导航壳 ────────────────────────────── */

/** ZIP 内路径 → 中文说明（导航壳与 schema.json 共用一张真源） */
const FILE_LABELS: Record<string, string> = (() => {
  const map: Record<string, string> = { 'profile/profile.json': '个人资料' };
  for (const spec of TABLE_SPECS) map[spec.path] = spec.label;
  return Object.assign(map, {
    'forum/likes_received.json': '收到的赞',
    'forum/comment_likes_received.json': '评论收到的赞',
    'photo/pages.json': '摄影集页面',
  });
})();

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string,
  );

interface NavigationInput {
  exportedAt: string;
  files: Array<{
    path: string;
    label: string;
    count: number;
    truncated: boolean;
    columns: string[];
  }>;
  images: Array<{ url: string; path: string; size: number | null; downgraded: boolean }>;
  excluded: Array<{ table: string; reason: string }>;
  totalRecords: number;
  imageBytes: number;
  failedImages: number;
  truncated: boolean;
}

/**
 * 顶层 index.html：不依赖 JS、断网可开，只回答三个问题——
 * 这是哪份数据、每个文件是什么、图片从哪来。
 * 富浏览仍保留在 preview.html（同一目录，相对路径不变）。
 */
const buildNavigationHtml = (input: NavigationInput) => {
  const rows = input.files
    .map(
      (file) =>
        `<tr><td><code>${escapeHtml(file.path)}</code></td><td>${escapeHtml(file.label)}</td><td class="n">${file.count}</td><td class="n">${file.truncated ? '已截断' : '—'}</td></tr>`,
    )
    .join('');
  const dictionary = input.files
    .filter((file) => file.columns.length)
    .map(
      (file) =>
        `<details><summary><code>${escapeHtml(file.path)}</code> · ${escapeHtml(file.label)}（${file.count} 条 / ${file.columns.length} 个字段）</summary><p class="cols">${file.columns.map((column) => `<span>${escapeHtml(column)}</span>`).join('')}</p></details>`,
    )
    .join('');
  const imageRows = input.images
    .slice(0, 40)
    .map(
      (image) =>
        `<tr><td><code>${escapeHtml(image.path)}</code></td><td class="n">${image.size ? `${Math.round(image.size / 1024)} KB` : '—'}</td><td class="n">${image.downgraded ? '降清' : '原图'}</td><td class="url">${escapeHtml(image.url)}</td></tr>`,
    )
    .join('');
  const excludedRows = input.excluded
    .map(
      (item) =>
        `<tr><td><code>${escapeHtml(item.table)}</code></td><td>${escapeHtml(item.reason)}</td></tr>`,
    )
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BOH 数据导出 · ${escapeHtml(input.exportedAt.slice(0, 10))}</title>
<style>
:root{--fg:#1b1b1f;--muted:#6b6b76;--line:#e6e6ec;--bg:#fbfbfd;--card:#fff;--accent:#4f46e5}
@media (prefers-color-scheme:dark){:root{--fg:#ececf1;--muted:#9a9aa6;--line:#2a2a33;--bg:#121216;--card:#1a1a20;--accent:#8b87ff}}
*{box-sizing:border-box}
body{margin:0;padding:32px 20px 64px;background:var(--bg);color:var(--fg);font:14px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:940px;margin:0 auto}
h1{font-size:22px;margin:0 0 6px}
h2{font-size:15px;margin:34px 0 10px}
p.sub{color:var(--muted);margin:0 0 22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin:0 0 8px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.stat b{display:block;font-size:20px}
.stat span{color:var(--muted);font-size:12px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:500;font-size:12px}
td.n{white-space:nowrap;color:var(--muted)}
td.url{color:var(--muted);word-break:break-all;font-size:12px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
details{border-bottom:1px solid var(--line);padding:8px 0}
summary{cursor:pointer;color:var(--fg)}
.cols span{display:inline-block;margin:2px 6px 2px 0;padding:1px 7px;border:1px solid var(--line);border-radius:999px;color:var(--muted);font-size:11.5px}
a.btn{display:inline-block;margin:2px 8px 2px 0;padding:8px 16px;border-radius:999px;background:var(--accent);color:#fff;text-decoration:none;font-weight:500}
a.link{color:var(--accent);text-decoration:none;margin-right:14px;font-size:13px}
.note{color:var(--muted);font-size:12.5px;margin:10px 0 0}
.warn{color:#b45309}
footer{margin-top:36px;color:var(--muted);font-size:12px}
</style></head><body><main>
<h1>你的数据副本</h1>
<p class="sub">导出于 ${escapeHtml(input.exportedAt)} · 共 ${input.totalRecords} 条记录 · 图片 ${input.images.length} 张${
    input.truncated ? `（部分图片因体积上限未包含，失败 ${input.failedImages} 张）` : ''
  }</p>
<p><a class="btn" href="preview.html">可视化预览</a><a class="link" href="manifest.json">manifest.json</a><a class="link" href="schema.json">schema.json</a><a class="link" href="images.json">images.json</a><a class="link" href="README.txt">README</a></p>

<h2>包内构成</h2>
<div class="stats">
  <div class="stat"><b>${input.files.length}</b><span>数据文件</span></div>
  <div class="stat"><b>${input.totalRecords}</b><span>数据记录</span></div>
  <div class="stat"><b>${input.images.length}</b><span>已打包图片</span></div>
  <div class="stat"><b>${Math.round(input.imageBytes / 1024 / 1024)} MB</b><span>图片体积</span></div>
</div>
<div class="card"><table><thead><tr><th>文件</th><th>内容</th><th>条数</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table>
<p class="note">目录结构与 JSON 字段均为原始数据，未做字段改名；路径全部为包内相对路径。</p></div>

<h2>字段字典</h2>
<div class="card">${dictionary || '<p class="note">无字段信息</p>'}</div>

<h2>图片索引${input.images.length > 40 ? `（前 40 条，完整清单见 images.json）` : ''}</h2>
<div class="card"><table><thead><tr><th>包内路径</th><th>体积</th><th>清晰度</th><th>来源</th></tr></thead><tbody>${
    imageRows || '<tr><td colspan="4" class="note">本次导出未包含图片</td></tr>'
  }</tbody></table>
<p class="note${input.truncated ? ' warn' : ''}">${
    input.truncated
      ? '部分图片因单包体积上限被截断：manifest.json 的 images.truncated 为 true，images.json 只列出实际入包的文件。'
      : '图片按原图或降清变体入包，未做二次压缩。'
  }</p></div>

<h2>未包含的数据</h2>
<div class="card"><table><thead><tr><th>表</th><th>原因</th></tr></thead><tbody>${excludedRows}</tbody></table></div>

<footer>由 BOH 导出任务自动生成 · 数据截止至 ${escapeHtml(input.exportedAt)} · 预览页可能与原站样式不同</footer>
</main></body></html>`;
};

const runExportRound = async (
  userId: string,
  jobId: string,
  storageToken: string,
  origin: string | null,
) => {
  const svc = createServiceClient();
  const claim = await claimJob(svc, jobId);
  if (!claim) return; // 另一轮在跑，或任务已被取消 / 完成

  const checkpoint = claim.checkpoint;
  let phase = claim.phase;
  const startedAt = Date.now();
  let lastProgressWrite = 0;
  // L1: 已上传的导出文件路径；取消/竞态时用它清理孤儿文件
  let filePath = '';

  const writeProgress = async (progress: number, stage: string, force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressWrite < PROGRESS_WRITE_INTERVAL_MS) return;
    lastProgressWrite = now;
    await svc
      .from('user_data_export_jobs')
      .update({
        progress: Math.round(progress),
        stage,
        phase,
        checkpoint,
        last_active_at: nowIso(),
        lease_until: new Date(now + LEASE_MS).toISOString(),
      })
      .eq('id', jobId);
  };

  const checkCancelled = async () => {
    const { data } = await svc
      .from('user_data_export_jobs')
      .select('status')
      .eq('id', jobId)
      .maybeSingle();
    if (!data || data.status !== 'processing') throw new CancelledError();
  };

  const ctx: RoundCtx = {
    svc,
    userId,
    jobId,
    token: storageToken,
    checkpoint,
    checkCancelled,
    writeProgress,
  };

  try {
    checkpoint.rounds = (checkpoint.rounds ?? 0) + 1;
    if (checkpoint.rounds > MAX_ROUNDS) {
      throw new Error(`导出轮次超过上限（${MAX_ROUNDS}）`);
    }
    await writeProgress(2, phase === 'tables' ? '准备中' : '继续打包', true);

    let packing = false;
    for (;;) {
      const remaining = ROUND_BUDGET_MS - (Date.now() - startedAt);
      if (phase === 'tables') {
        if (remaining < 10_000) break;
        const done = await runTablesStage(ctx, Math.min(remaining, TABLE_ROUND_BUDGET_MS));
        if (!done) break;
        phase = 'images';
        await writeProgress(25, '正在整理图片清单', true);
        continue;
      }
      if (phase === 'images') {
        // 给 zip 生成 + 上传（最长 2×25s + 退避）留 60s
        if (remaining < 75_000) break;
        const done = await runImagesStage(ctx, Math.min(remaining - 60_000, IMAGE_ROUND_BUDGET_MS));
        if (!done) break;
        phase = 'zip';
        await writeProgress(80, '正在汇总数据', true);
        continue;
      }
      // phase === 'zip'：体积检查 + 组装 + 上传要一口气做完
      if (remaining < 60_000) break;
      packing = true;
      break;
    }

    if (!packing) {
      // 本轮预算用完：落 phase / checkpoint，交还租约并自调用下一轮
      await releaseJob(svc, jobId, { phase, checkpoint });
      chainNextRound(storageToken, origin);
      return;
    }

    // ---------- zip 轮：把中间产物拉回来汇总 ----------
    await writeProgress(82, '正在汇总数据', true);

    const jsonFiles = new Map<string, unknown[]>();
    const shards = checkpoint.files ?? [];
    await mapLimit(shards, 4, async (shard) => {
      const raw = await downloadExportObject(shard.object, storageToken);
      if (!raw) throw new Error(`中间产物缺失：${shard.path}`);
      jsonFiles.set(shard.path, JSON.parse(new TextDecoder().decode(raw)) as unknown[]);
    });

    const imageState = checkpoint.images;
    const downloaded = new Map<string, Uint8Array>();
    await mapLimit(imageState?.stored ?? [], 4, async (part) => {
      const raw = await downloadExportObject(part.object, storageToken);
      if (raw) downloaded.set(part.path, raw);
    });

    await checkCancelled();

    // 离线包要「看得懂」：补作者头像 / 用户名，按需装表情静帧
    await enrichExportRows(svc, jsonFiles);
    const stickerFiles = await fetchStickerFiles(jsonFiles);
    const stickerMap: Record<string, string> = {};
    for (const path of stickerFiles.keys()) {
      const id = path.match(/cat-(\d{2})\.webp$/)?.[1];
      if (id) stickerMap[id] = path;
    }

    const images: ImageTask[] = imageState?.queue ?? [];
    const discoveredImageCount = images.length;
    const failedImageCount = imageState?.failed ?? 0;
    const truncated = Boolean(imageState?.truncated);
    const totals = checkpoint.totals ?? {};
    const skipped = checkpoint.skipped ?? [];
    const truncatedTables = checkpoint.truncatedTables ?? [];

    const dateStr = new Date().toISOString().slice(0, 10);
    const root = `BOH_export_${dateStr}`;
    const zip = new JSZip();
    const manifest = {
      type: 'boh-user-data-export',
      version: 1,
      preview: 'liquid-glass-v2',
      // 对齐主流导出的形态：顶层是静态导航壳 + 结构化数据，富浏览是二级入口
      layout: 'structured+shell',
      entry: 'index.html',
      exportedAt: nowIso(),
      totals,
      truncated_tables: truncatedTables,
      images: {
        discovered: discoveredImageCount,
        downloaded: downloaded.size,
        failed: failedImageCount,
        truncated,
        limits: { maxImages: MAX_IMAGES, maxTotalBytes: MAX_TOTAL_IMAGE_BYTES },
      },
      skipped,
      // 明确列出「不随导出提供」的表及原因，避免用户以为数据缺失是故障
      excluded: EXCLUDED_TABLES,
    };
    const readme = [
      'BOH 个人数据导出',
      `生成时间：${nowIso()}`,
      '',
      '此压缩包包含你在本站产生的个人数据副本：',
      '- index.html：静态导航壳（不依赖 JS，断网可开）：每个文件是什么、多少条、图片从哪来',
      '- preview.html：可视化预览（时间线 / 相册 / 互动记录 / 搜索），需要浏览器脚本',
      '- schema.json：字段字典（每张表的路径、说明、条数、字段名）',
      '- images.json：图片索引（原地址 → 包内路径 → 体积 → 是否降清）',
      '- manifest.json：各模块数据条数与打包统计',
      '- profile/：个人资料（不含推送凭据）、收货地址、关注与粉丝、头像框、积分卡面',
      '- forum/：帖子、评论（含你对其他用户的评论）、点赞（含谁赞了你）、签到、举报、投稿及帖子图片',
      '- notes/：随手笔记',
      '- cloud/：Cloud+ 云空间条目（公开与私密）与图片',
      '- photo/：摄影集相册、照片与页面',
      '- treehole/：树洞空间、记忆与记忆候选',
      '- interactions/：印象、通知、生日祝福',
      '- records/：抽奖（报名 / 记录 / 中奖履约）、礼物、积分流水、海报申请、商城订单、订阅、活动、邮件记录',
      '- bolek/：自定义 AI 接入（密钥已脱敏）、AI 使用与记忆记录',
      '',
      truncated
        ? '注意：图片数量或体积超出上限，部分图片未包含在本次导出中，详见 manifest.json。'
        : '',
      '凭据类数据（浏览器推送密钥、AI 服务密钥密文）与包含他人身份的数据不随包提供，详见 manifest.json 的 excluded。',
      '数据截止至生成时间。如需再次导出，请在设置中重新申请（每 7 天一次）。',
    ]
      .filter(Boolean)
      .join('\n');

    // L4: 已成功下载的图片 URL → ZIP 内相对路径，供预览页引用本地图片
    const resolvedImages = new Map<string, string>();
    for (const item of images) {
      if (downloaded.has(item.path)) resolvedImages.set(item.url, item.path);
    }

    // ---------- 主流形态 A：schema.json / images.json / 静态导航壳 ----------
    const schemaEntries = [...jsonFiles.entries()].map(([path, value]) => {
      const list = Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
      const columns = new Set<string>();
      for (const row of list.slice(0, 50)) {
        if (row && typeof row === 'object') {
          for (const key of Object.keys(row)) columns.add(key);
        }
      }
      const label = FILE_LABELS[path] || path;
      return {
        path,
        label,
        count: list.length,
        truncated: truncatedTables.includes(label),
        columns: [...columns],
      };
    });
    const schema = {
      type: 'boh-user-data-export-schema',
      version: 1,
      generatedAt: nowIso(),
      files: schemaEntries,
      excluded: EXCLUDED_TABLES,
    };
    const imagesIndex = (imageState?.stored ?? []).map((part) => ({
      url: part.url,
      path: part.path,
      size: part.bytes ?? downloaded.get(part.path)?.byteLength ?? null,
      downgraded: Boolean(part.level),
    }));
    const imageBytes = imagesIndex.reduce((sum, item) => sum + (item.size ?? 0), 0);
    const shellHtml = buildNavigationHtml({
      exportedAt: manifest.exportedAt,
      files: schemaEntries,
      images: imagesIndex,
      excluded: EXCLUDED_TABLES,
      totalRecords: Object.keys(totals).reduce((sum, key) => sum + (Number(totals[key]) || 0), 0),
      imageBytes,
      failedImages: failedImageCount,
      truncated,
    });

    const previewPayload = {
      totals,
      files: Object.fromEntries(jsonFiles.entries()),
      images: [...downloaded.keys()],
      resolvedImages: Object.fromEntries(resolvedImages),
      stickers: stickerMap,
      // 概览页与全局搜索要用：字段字典、排除清单、图片明细
      schema: schemaEntries,
      excluded: EXCLUDED_TABLES,
      imageIndex: imagesIndex,
      imageStats: { bytes: imageBytes, failed: failedImageCount, truncated },
      exportedAt: manifest.exportedAt,
      meta: { failedImages: failedImageCount, truncated },
    };
    const previewDataJson = JSON.stringify(previewPayload).replace(/</g, '\\u003c');
    const previewHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BOH 数据导出预览</title>
<style>
:root{
  color-scheme:light dark;
  --liquid-bg:rgba(255,255,255,.72);--liquid-bg-strong:rgba(255,255,255,.84);--liquid-bg-subtle:rgba(255,255,255,.58);--liquid-bg-nested:rgba(255,255,255,.42);
  --liquid-border:rgba(255,255,255,.65);--liquid-border-strong:rgba(255,255,255,.82);--liquid-border-hairline:rgba(15,23,42,.06);
  --liquid-blur:28px;--liquid-blur-sm:18px;--liquid-saturate:180%;
  --liquid-filter:blur(var(--liquid-blur)) saturate(var(--liquid-saturate)) brightness(1.02);
  --liquid-filter-sm:blur(var(--liquid-blur-sm)) saturate(var(--liquid-saturate)) brightness(1.02);
  --liquid-highlight:inset 0 1px 0 rgba(255,255,255,.86);--liquid-highlight-subtle:inset 0 1px 0 rgba(255,255,255,.55);
  --liquid-shadow:0 20px 60px rgba(15,23,42,.07),0 1px 3px rgba(15,23,42,.06);
  --liquid-shadow-sm:0 8px 24px rgba(15,23,42,.06);--liquid-shadow-overlay:0 24px 80px rgba(15,23,42,.14);
  --liquid-radius-lg:28px;--liquid-radius-md:16px;--liquid-radius-pill:999px;
  --liquid-text-primary:#1d1d1f;--liquid-text-secondary:#6e6e73;--liquid-text-tertiary:#8b9098;
  --ink:var(--liquid-text-primary);--muted:var(--liquid-text-secondary);--faint:var(--liquid-text-tertiary);
  --accent:#0071e3;--accent-soft:rgba(0,113,227,.12);--like:#ff3b30;--pos:#34c759;--neg:#ff3b30;
  --news:#ff3b30;--activity:#ff9500;--chip-bg:rgba(120,120,128,.10);--chip-line:rgba(15,23,42,.07);--hover:rgba(120,120,128,.08);
  --r-lg:var(--liquid-radius-lg);--r-md:var(--liquid-radius-md);--ease:cubic-bezier(.23,1,.32,1);
}
:root[data-theme="dark"]{
  --liquid-bg:rgba(28,28,36,.72);--liquid-bg-strong:rgba(40,40,52,.84);--liquid-bg-subtle:rgba(38,38,48,.58);--liquid-bg-nested:rgba(38,38,48,.42);
  --liquid-border:rgba(255,255,255,.12);--liquid-border-strong:rgba(255,255,255,.18);--liquid-border-hairline:rgba(255,255,255,.08);
  --liquid-highlight:inset 0 1px 0 rgba(255,255,255,.12);--liquid-highlight-subtle:inset 0 1px 0 rgba(255,255,255,.08);
  --liquid-shadow:0 20px 60px rgba(0,0,0,.4),0 1px 3px rgba(0,0,0,.3);--liquid-shadow-sm:0 8px 24px rgba(0,0,0,.3);--liquid-shadow-overlay:0 24px 80px rgba(0,0,0,.42);
  --liquid-text-primary:#f5f5f7;--liquid-text-secondary:#a1a1a6;--liquid-text-tertiary:#7c7c82;
  --accent:#2997ff;--accent-soft:rgba(41,151,255,.18);--like:#ff453a;--pos:#30d158;--neg:#ff453a;--news:#ff453a;--activity:#ff9f0a;
  --chip-bg:rgba(120,120,128,.18);--chip-line:rgba(255,255,255,.09);--hover:rgba(120,120,128,.16);
}
@media (prefers-color-scheme:dark){
  :root:not([data-theme="light"]){
    --liquid-bg:rgba(28,28,36,.72);--liquid-bg-strong:rgba(40,40,52,.84);--liquid-bg-subtle:rgba(38,38,48,.58);--liquid-bg-nested:rgba(38,38,48,.42);
    --liquid-border:rgba(255,255,255,.12);--liquid-border-strong:rgba(255,255,255,.18);--liquid-border-hairline:rgba(255,255,255,.08);
    --liquid-highlight:inset 0 1px 0 rgba(255,255,255,.12);--liquid-highlight-subtle:inset 0 1px 0 rgba(255,255,255,.08);
    --liquid-shadow:0 20px 60px rgba(0,0,0,.4),0 1px 3px rgba(0,0,0,.3);--liquid-shadow-sm:0 8px 24px rgba(0,0,0,.3);--liquid-shadow-overlay:0 24px 80px rgba(0,0,0,.42);
    --liquid-text-primary:#f5f5f7;--liquid-text-secondary:#a1a1a6;--liquid-text-tertiary:#7c7c82;
    --accent:#2997ff;--accent-soft:rgba(41,151,255,.18);--like:#ff453a;--pos:#30d158;--neg:#ff453a;--news:#ff453a;--activity:#ff9f0a;
    --chip-bg:rgba(120,120,128,.18);--chip-line:rgba(255,255,255,.09);--hover:rgba(120,120,128,.16);
  }
}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
  :root{--liquid-bg:rgba(255,255,255,.96);--liquid-bg-strong:#fff;--liquid-bg-subtle:#f5f5f7}
  :root[data-theme="dark"]{--liquid-bg:#1e1e2a;--liquid-bg-strong:#252532}
}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","SF Pro Display","Helvetica Neue","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  font-size:15px;line-height:1.6;color:var(--ink);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.bg{position:fixed;inset:0;z-index:-1;pointer-events:none;
  background:
    radial-gradient(900px 620px at 12% -8%,rgba(0,113,227,.16),transparent 62%),
    radial-gradient(820px 560px at 90% 8%,rgba(142,102,255,.13),transparent 60%),
    radial-gradient(760px 560px at 52% 110%,rgba(255,149,0,.10),transparent 62%),
    linear-gradient(180deg,#f7f8fa 0%,#eef0f4 100%)}
:root[data-theme="dark"] .bg{
  background:
    radial-gradient(900px 620px at 12% -8%,rgba(41,151,255,.17),transparent 62%),
    radial-gradient(820px 560px at 90% 8%,rgba(142,102,255,.14),transparent 60%),
    radial-gradient(760px 560px at 52% 110%,rgba(255,159,10,.08),transparent 62%),
    linear-gradient(180deg,#0c0d13 0%,#12131b 100%)}
@media (prefers-color-scheme:dark){
  :root:not([data-theme="light"]) .bg{
    background:
      radial-gradient(900px 620px at 12% -8%,rgba(41,151,255,.17),transparent 62%),
      radial-gradient(820px 560px at 90% 8%,rgba(142,102,255,.14),transparent 60%),
      radial-gradient(760px 560px at 52% 110%,rgba(255,159,10,.08),transparent 62%),
      linear-gradient(180deg,#0c0d13 0%,#12131b 100%)}
}
.glass{background:var(--liquid-bg);backdrop-filter:var(--liquid-filter);-webkit-backdrop-filter:var(--liquid-filter);
  border:1px solid var(--liquid-border);box-shadow:var(--liquid-shadow),var(--liquid-highlight);border-radius:var(--r-lg)}
.glass-sm{background:var(--liquid-bg-subtle);backdrop-filter:var(--liquid-filter-sm);-webkit-backdrop-filter:var(--liquid-filter-sm);
  border:1px solid var(--liquid-border);box-shadow:var(--liquid-shadow-sm),var(--liquid-highlight-subtle);border-radius:var(--r-md)}
.topbar{position:fixed;top:12px;left:50%;transform:translateX(-50%);
  width:min(920px,calc(100% - 24px));height:56px;z-index:100;display:flex;align-items:center;gap:12px;padding:0 12px 0 18px;
  background:var(--liquid-bg-strong);backdrop-filter:var(--liquid-filter);-webkit-backdrop-filter:var(--liquid-filter);
  border:1px solid var(--liquid-border-strong);box-shadow:var(--liquid-shadow-sm),var(--liquid-highlight);border-radius:var(--liquid-radius-pill)}
.brand{display:flex;align-items:center;gap:10px;flex-shrink:0}
.brand-dot{width:26px;height:26px;border-radius:9px;flex-shrink:0;background:linear-gradient(135deg,#0071e3,#5e5ce6);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 4px 10px rgba(0,113,227,.35);display:grid;place-items:center;color:#fff}
.brand-dot svg{width:14px;height:14px}
.brand-title{font-size:14.5px;font-weight:700;letter-spacing:.01em;white-space:nowrap}
.brand-sub{font-size:11px;color:var(--faint);margin-top:-2px}
.search-wrap{flex:1;min-width:0;display:flex;justify-content:flex-end}
.search{display:flex;align-items:center;gap:7px;width:min(260px,100%);height:36px;padding:0 12px;border-radius:var(--liquid-radius-pill);
  background:var(--chip-bg);border:1px solid var(--chip-line);color:var(--muted);transition:background .18s var(--ease),border-color .18s var(--ease)}
.search:focus-within{background:var(--liquid-bg-nested);border-color:var(--accent)}
.search svg{width:14px;height:14px;flex-shrink:0;opacity:.7}
.search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:13px;color:var(--ink)}
.search input::placeholder{color:var(--faint)}
.theme-btn{flex-shrink:0;height:36px;padding:0 13px;border-radius:var(--liquid-radius-pill);display:flex;align-items:center;gap:6px;cursor:pointer;
  border:1px solid var(--chip-line);background:var(--chip-bg);font:inherit;font-size:12.5px;font-weight:600;color:var(--muted);
  transition:transform .16s var(--ease),background .18s var(--ease)}
.theme-btn:hover{background:var(--hover)}
.theme-btn:active{transform:scale(.95)}
.theme-btn svg{width:14px;height:14px}
main{max-width:860px;margin:0 auto;padding:104px 20px 64px}
.panel{margin-top:18px;padding:22px}
.hero{display:flex;gap:16px;align-items:center}
.hero-icon{width:52px;height:52px;border-radius:16px;flex-shrink:0;background:linear-gradient(135deg,#0071e3,#5e5ce6);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 10px 24px rgba(0,113,227,.3);display:grid;place-items:center;color:#fff}
.hero-icon svg{width:24px;height:24px}
.hero h1{margin:0;font-size:24px;font-weight:800;letter-spacing:-.01em}
.hero .sub{color:var(--muted);font-size:13.5px;margin-top:3px}
.hero .pill{margin-left:auto;flex-shrink:0;font-size:11.5px;font-weight:600;color:var(--muted);padding:6px 12px;
  border-radius:var(--liquid-radius-pill);background:var(--chip-bg);border:1px solid var(--chip-line);white-space:nowrap}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.stat{padding:15px 17px}
.stat b{display:block;font-size:25px;font-weight:800;letter-spacing:-.02em;line-height:1.2;font-variant-numeric:tabular-nums}
.stat span{color:var(--muted);font-size:12.5px}
.tabs-sticky{position:sticky;top:84px;z-index:90;padding:6px;margin-bottom:2px;border-radius:var(--liquid-radius-pill)}
.tabs{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tab{flex-shrink:0;border:0;background:transparent;cursor:pointer;font:inherit;font-size:13.5px;font-weight:600;color:var(--muted);
  padding:9px 16px;border-radius:var(--liquid-radius-pill);display:flex;align-items:center;gap:7px;white-space:nowrap;
  transition:background .18s var(--ease),color .18s var(--ease)}
.tab:hover{background:var(--hover)}
.tab.active{background:var(--accent);color:#fff;box-shadow:0 6px 16px rgba(0,113,227,.3)}
.tab .n{font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;padding:1px 7px;border-radius:var(--liquid-radius-pill);
  background:var(--chip-bg);color:var(--muted)}
.tab.active .n{background:rgba(255,255,255,.24);color:#fff}
.view{display:none;margin-top:16px}
.view.active{display:block;animation:fadeUp .32s var(--ease)}
/* 概览 */
.ov-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 14px}
.ov-cell{padding:14px 16px}
.ov-cell b{display:block;font-size:22px;line-height:1.2;font-variant-numeric:tabular-nums}
.ov-cell span{font-size:12px;color:var(--muted)}
.ov-table{width:100%;border-collapse:collapse;font-size:13px}
.ov-table th,.ov-table td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line,rgba(128,128,128,.18))}
.ov-table th{font-size:11.5px;font-weight:600;color:var(--muted);text-transform:none}
.ov-table td.num{text-align:right;font-variant-numeric:tabular-nums;color:var(--muted);white-space:nowrap}
/* 时间线按月 */
.month-nav{display:flex;gap:6px;overflow-x:auto;padding:4px 2px 10px;scrollbar-width:none}
.month-nav::-webkit-scrollbar{display:none}
.month-chip{flex-shrink:0;border:0;cursor:pointer;font:inherit;font-size:12px;font-weight:600;color:var(--muted);
  padding:5px 12px;border-radius:var(--liquid-radius-pill);background:var(--chip-bg)}
.month-chip:hover{background:var(--hover);color:var(--fg)}
.month-head{position:sticky;top:146px;z-index:40;margin:18px 0 8px;padding:6px 2px;font-size:12.5px;font-weight:700;
  color:var(--muted);background:var(--bg-translucent,rgba(255,255,255,.72));backdrop-filter:blur(12px)}
/* 摄影集图墙 */
.photo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px;margin:4px 0 6px}
.photo-grid img{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:12px;cursor:zoom-in;background:var(--chip-bg)}
.photo-cap{font-size:11.5px;color:var(--muted);margin:0 0 2px}
/* 隐私提示 */
.privacy-note{display:flex;gap:8px;align-items:center;margin:0 0 12px;padding:10px 14px;border-radius:12px;
  font-size:12.5px;color:#92400e;background:rgba(245,158,11,.12)}
/* 搜索结果 */
#searchPanel{display:none;margin-top:16px}
#searchPanel.on{display:block}
.sr-item{display:block;width:100%;text-align:left;border:0;background:transparent;cursor:pointer;font:inherit;
  padding:10px 12px;border-radius:12px}
.sr-item:hover{background:var(--hover)}
.sr-top{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted);margin-bottom:2px}
.sr-tab{font-weight:700;color:var(--accent)}
.sr-text{font-size:13.5px;color:var(--fg);line-height:1.55}
.sr-text mark{background:rgba(245,158,11,.32);color:inherit;border-radius:3px;padding:0 2px}
@keyframes fadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.result-line{margin:0 2px 10px;font-size:12.5px;color:var(--faint)}
.post{padding:18px 20px;margin-top:14px;transition:transform .2s var(--ease),box-shadow .2s var(--ease)}
.post:hover{transform:translateY(-2px);box-shadow:var(--liquid-shadow-overlay),var(--liquid-highlight)}
.post-head{display:flex;align-items:center;gap:12px}
.avatar{width:42px;height:42px;border-radius:50%;flex-shrink:0;display:grid;place-items:center;color:#fff;font-size:16px;font-weight:700;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 2px 6px rgba(0,0,0,.12);overflow:hidden}
.avatar img{width:100%;height:100%;object-fit:cover}
.avatar.sm{width:28px;height:28px;font-size:12px}
.sticker{width:56px;height:56px;object-fit:contain;vertical-align:-16px;margin:0 2px}
.sticker-missing{font-size:20px;vertical-align:-2px}
.author-info{display:flex;flex-direction:column;min-width:0}
.author-name{font-size:14px;font-weight:700;line-height:1.35;word-break:break-all}
.author-time{font-size:12px;color:var(--faint)}
.kind-badge{font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:var(--liquid-radius-pill);margin-left:8px;vertical-align:1px}
.kind-badge.news{color:var(--news);background:rgba(255,59,48,.12)}
.kind-badge.activity{color:var(--activity);background:rgba(255,149,0,.14)}
.badge-self{font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:var(--liquid-radius-pill);margin-left:6px;vertical-align:1px;color:var(--accent);background:var(--accent-soft)}
.post-title{margin:12px 0 0;font-size:17px;font-weight:700;letter-spacing:-.01em;line-height:1.45}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
.tag{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;color:var(--muted);padding:3.5px 10px;
  border-radius:var(--liquid-radius-pill);background:var(--chip-bg);border:1px solid var(--chip-line)}
.tag svg{width:11px;height:11px}
.post-text{margin-top:10px;font-size:14.5px;line-height:1.75;color:var(--ink);white-space:pre-wrap;word-break:break-word}
.post-text.clamped{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}
.expand-btn{margin-top:6px;border:0;background:transparent;cursor:pointer;padding:2px 0;font:inherit;font-size:13px;font-weight:600;
  color:var(--accent);display:inline-flex;align-items:center;gap:3px}
.expand-btn svg{width:13px;height:13px;transition:transform .2s var(--ease)}
.expand-btn.open svg{transform:rotate(180deg)}
.thumb-grid{display:grid;gap:8px;margin-top:12px}
.thumb-grid.count-1{grid-template-columns:1fr}
.thumb-grid.count-2{grid-template-columns:1fr 1fr}
.thumb-grid.count-3{grid-template-columns:repeat(3,1fr)}
.thumb{position:relative;overflow:hidden;border-radius:13px;cursor:zoom-in;border:1px solid var(--liquid-border-hairline);
  background:var(--chip-bg);box-shadow:0 2px 8px rgba(15,23,42,.06);padding:0}
.thumb img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .35s var(--ease)}
.thumb:hover img{transform:scale(1.035)}
.thumb-grid.count-1 .thumb{aspect-ratio:16/9}
.thumb-grid.count-2 .thumb{aspect-ratio:4/3}
.thumb-grid.count-3 .thumb{aspect-ratio:1/1}
.post-foot{display:flex;align-items:center;gap:24px;margin-top:14px;padding-top:13px;border-top:1px solid var(--liquid-border-hairline)}
.act{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--muted)}
.act svg{width:15px;height:15px}
.act.liked{color:var(--like)}
.act.archive{margin-left:auto;font-size:11.5px;font-weight:600;color:var(--faint);gap:5px}
.act.archive svg{width:11px;height:11px}
.comments{margin-top:13px;padding-top:4px}
.comments-head{font-size:12.5px;font-weight:700;color:var(--muted);margin-bottom:8px}
.comment{display:flex;gap:9px;padding:7px 0}
.comment.reply{margin-left:37px;position:relative}
.comment.reply::before{content:"";position:absolute;left:-24px;top:14px;width:16px;height:1.5px;background:var(--chip-line)}
.comment-body{min-width:0;flex:1}
.comment-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.comment-author{font-size:12.5px;font-weight:700}
.comment-time{font-size:11px;color:var(--faint)}
.comment-text{font-size:13.5px;line-height:1.6;margin-top:1px;word-break:break-word}
.entry{padding:18px 20px;margin-top:14px}
.entry-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.entry-kind{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;padding:3px 10px;border-radius:var(--liquid-radius-pill)}
.entry-kind svg{width:11px;height:11px}
.entry-kind.cloud{color:var(--accent);background:var(--accent-soft)}
.entry-kind.hole{color:#bf5af2;background:rgba(191,90,242,.13)}
.cover{margin-top:13px;border-radius:13px;overflow:hidden;border:1px solid var(--liquid-border-hairline);box-shadow:0 2px 8px rgba(15,23,42,.06)}
.cover img{width:100%;aspect-ratio:16/8;object-fit:cover;display:block}
.record{display:flex;align-items:center;gap:13px;padding:13px 6px;border-bottom:1px solid var(--liquid-border-hairline)}
.record:last-child{border-bottom:0}
.record-icon{width:36px;height:36px;border-radius:11px;flex-shrink:0;display:grid;place-items:center}
.record-icon svg{width:16px;height:16px}
.ri-blue{color:var(--accent);background:var(--accent-soft)}
.ri-green{color:var(--pos);background:rgba(52,199,89,.13)}
.ri-orange{color:var(--activity);background:rgba(255,149,0,.13)}
.ri-purple{color:#bf5af2;background:rgba(191,90,242,.12)}
.ri-red{color:var(--neg);background:rgba(255,59,48,.11)}
.record-body{flex:1;min-width:0}
.record-title{font-size:13.5px;font-weight:650;line-height:1.4;word-break:break-word}
.record-sub{font-size:12px;color:var(--faint);margin-top:1px;word-break:break-word}
.record-side{flex-shrink:0;text-align:right}
.record-amount{font-size:14.5px;font-weight:750;font-variant-numeric:tabular-nums}
.record-time{font-size:11px;color:var(--faint);margin-top:1px}
.mood-chip{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:650;padding:3.5px 11px;
  border-radius:var(--liquid-radius-pill);background:rgba(191,90,242,.12);color:#bf5af2}
:root[data-theme="dark"] .mood-chip{color:#d899f5}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .mood-chip{color:#d899f5}}
.files{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-top:4px}
.file{display:flex;align-items:center;gap:9px;padding:10px 13px;text-decoration:none;color:var(--ink);border-radius:12px;
  background:var(--chip-bg);border:1px solid var(--chip-line);transition:background .18s var(--ease)}
.file:hover{background:var(--hover)}
.file svg{width:14px;height:14px;color:var(--accent);flex-shrink:0}
.file-path{font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.file-size{margin-left:auto;font-size:11px;color:var(--faint);flex-shrink:0;font-variant-numeric:tabular-nums;white-space:nowrap}
.foot-note{margin-top:26px;text-align:center;font-size:12px;color:var(--faint);line-height:1.8}
.lightbox{position:fixed;inset:0;z-index:200;display:none;cursor:zoom-out;
  background:rgba(10,12,18,.58);backdrop-filter:blur(22px) saturate(140%);-webkit-backdrop-filter:blur(22px) saturate(140%)}
.lightbox.open{display:grid;place-items:center}
.lb-img{max-width:min(1000px,88vw);max-height:76vh;border-radius:18px;border:1px solid rgba(255,255,255,.3);box-shadow:var(--liquid-shadow-overlay);cursor:zoom-in;transition:transform .22s var(--ease)}
.lb-img.zoom{transform:scale(1.9);cursor:zoom-out;max-width:none;max-height:none;object-fit:contain}
.lb-save{position:absolute;top:22px;right:74px;padding:8px 14px;border-radius:999px;font-size:12.5px;color:#fff;text-decoration:none;
  background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.22)}
.lb-cap{position:absolute;bottom:34px;left:50%;transform:translateX(-50%);max-width:80vw;padding:9px 18px;border-radius:var(--liquid-radius-pill);
  background:rgba(30,30,38,.62);border:1px solid rgba(255,255,255,.16);color:#fff;font-size:12.5px;font-weight:600;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.lb-nav{position:absolute;top:50%;transform:translateY(-50%);width:42px;height:42px;border-radius:50%;
  border:1px solid rgba(255,255,255,.22);cursor:pointer;background:rgba(30,30,38,.55);color:#fff;display:grid;place-items:center;
  backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);transition:background .18s}
.lb-nav:hover{background:rgba(60,60,72,.7)}
.lb-nav svg{width:18px;height:18px}
.lb-prev{left:26px}.lb-next{right:26px}
.lb-close{position:absolute;top:22px;right:24px;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.22);
  cursor:pointer;background:rgba(30,30,38,.55);color:#fff;display:grid;place-items:center;
  backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.lb-close svg{width:16px;height:16px}
@media (max-width:640px){
  main{padding:96px 14px 48px}
  .brand-sub{display:none}
  .search{width:120px}
  .stats{grid-template-columns:1fr 1fr}
  .hero h1{font-size:20px}
  .hero .pill{display:none}
  .files{grid-template-columns:1fr}
  .lb-prev{left:10px}.lb-next{right:10px}
}
</style>
</head>
<body>
<div class="bg" aria-hidden="true"></div>
<header class="topbar">
  <div class="brand">
    <div class="brand-dot" id="brandIcon"></div>
    <div><div class="brand-title">BOH 数据导出</div><div class="brand-sub">本地存档 · 离线可读</div></div>
  </div>
  <div class="search-wrap">
    <label class="search"><span id="searchIcon"></span><input id="searchInput" type="search" placeholder="搜索帖子与评论…" autocomplete="off"></label>
  </div>
  <button class="theme-btn" id="themeBtn" type="button"><span id="themeIcon"></span><span id="themeLabel">自动</span></button>
</header>
<main>
  <section class="glass panel hero" style="margin-top:0">
    <div class="hero-icon" id="heroIcon"></div>
    <div><h1>你的数据副本</h1><div class="sub">生成时间 <span id="exportDate">—</span> · 点击图片可放大 · 支持浅色 / 深色</div></div>
    <span class="pill">离线存档</span>
  </section>
  <section class="stats">
    <div class="glass-sm stat"><b id="stRecords">0</b><span>数据记录</span></div>
    <div class="glass-sm stat"><b id="stImages">0</b><span>已打包图片</span></div>
    <div class="glass-sm stat"><b id="stInteract">0</b><span>论坛互动</span></div>
    <div class="glass-sm stat"><b id="stFiles">0</b><span>数据文件</span></div>
  </section>
  <div class="glass tabs-sticky"><nav class="tabs" id="tabs"></nav></div>
  <div id="searchPanel"><div class="glass-sm entry" id="searchList"></div></div>
  <section class="view active" id="view-overview"></section>
  <section class="view" id="view-forum"></section>
  <section class="view" id="view-cloud"></section>
  <section class="view" id="view-treehole"></section>
  <section class="view" id="view-activity"></section>
  <section class="view" id="view-records"></section>
  <section class="view" id="view-extras"></section>
  <section class="view" id="view-files"></section>
  <p class="foot-note">
    此页面由导出任务自动生成，与压缩包内的 JSON / 图片配套 · 完整统计见 manifest.json<br>
    数据截止至生成时间，如需最新版本请在站点设置中重新申请导出
  </p>
</main>
<div class="lightbox" id="lightbox">
  <img class="lb-img" id="lbImg" alt="">
  <button class="lb-close" id="lbClose" type="button" aria-label="关闭"></button>
  <button class="lb-nav lb-prev" id="lbPrev" type="button" aria-label="上一张"></button>
  <button class="lb-nav lb-next" id="lbNext" type="button" aria-label="下一张"></button>
  <div class="lb-cap" id="lbCap"></div>
  <a class="lb-save" id="lbSave" download>保存这张</a>
</div>
<script>
const DATA=${previewDataJson};
const ICONS={
  archive:'<path d="M20 9v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9"/><path d="M2 5h20v4H2z"/><path d="M10 13h4"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/>',
  heart:'<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z"/>',
  comment:'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  pin:'<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  cloud:'<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  lock:'<rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  sparkle:'<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3Z"/>',
  gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  ticket:'<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4Z"/>',
  image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.2-4.2a1.8 1.8 0 0 0-2.6 0L5 20"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  auto:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18" fill="currentColor" stroke="none"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  x:'<path d="M18 6 6 18M6 6l12 12"/>',
  left:'<path d="m15 18-6-6 6-6"/>',
  right:'<path d="m9 18 6-6-6-6"/>',
  mail:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  checkin:'<path d="M8 2v4M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="m9 14 2 2 4-4"/>'
};
const icon=function(name,filled){
  return '<svg viewBox="0 0 24 24" fill="'+(filled?'currentColor':'none')+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+ICONS[name]+'</svg>';
};
const esc=function(v){return String(v==null?'':v).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
const fmtDate=function(v){if(!v)return '';try{return new Date(v).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}};
const pick=function(o){for(var i=1;i<arguments.length;i++){var k=arguments[i];if(o&&o[k]!=null&&o[k]!=='')return o[k]}return ''};
const rows=function(){var out=[];for(var i=0;i<arguments.length;i++){var n=arguments[i];if(Array.isArray(DATA.files[n]))out=out.concat(DATA.files[n])}return out};
const res=function(u){if(!u)return '';return (DATA.resolvedImages&&DATA.resolvedImages[u])||''};
const excerpt=function(s,n){s=String(s||'').replace(/\\s+/g,' ').trim();return s.length>n?s.slice(0,n)+'…':s};
const AV_COLORS=['#0071e3','#5e5ce6','#bf5af2','#ff9500','#34c759','#ff3b30','#64d2ff'];
const avColor=function(name){var s=String(name||'?'),h=0;for(var i=0;i<s.length;i++)h+=s.charCodeAt(i);return AV_COLORS[h%AV_COLORS.length]};
const avatarHtml=function(name,sm,url){
  var n=String(name||'?');
  var cls='avatar'+(sm?' sm':'');
  var src=url?res(url):'';
  if(src)return '<div class="'+cls+'"><img src="'+esc(src)+'" alt="" loading="lazy"></div>';
  return '<div class="'+cls+'" style="background:linear-gradient(135deg,'+avColor(n)+','+avColor(n.split('').reverse().join(''))+')">'+esc(n.charAt(0).toUpperCase())+'</div>';
};
// 正文富文本：先转义再替换表情 token（token 是纯文本 [[cat:42]]，不会被当成 HTML）
const rich=function(value){
  return esc(value).replace(/\[\[cat:(\d{2})\]\]/g,function(whole,id){
    var p=DATA.stickers&&DATA.stickers[id];
    return p?'<img class="sticker" src="'+esc(p)+'" alt="表情'+id+'" loading="lazy">':'<span class="sticker-missing">🐱</span>';
  });
};
const selfName=(function(){var pr=rows('profile/profile.json')[0]||{};return pick(pr,'username','nickname','display_name','user_name')||'我'})();
const likedSet=(function(){var s=new Set();rows('forum/likes.json').forEach(function(r){if(r&&r.post_id)s.add(r.post_id)});return s})();
const postById=(function(){var m={};rows('forum/posts.json').forEach(function(p){if(p&&p.id)m[p.id]=p});return m})();
const cmtById=(function(){var m={};rows('forum/comments.json').forEach(function(c){if(c&&c.id)m[c.id]=c});return m})();
const postImgs=(function(){
  var m={};
  rows('forum/post_images.json').forEach(function(r){
    if(!r||!r.post_id)return;var p=res(r.url);if(!p)return;
    (m[r.post_id]=m[r.post_id]||[]).push(p);
  });
  return m;
})();
const deepUrls=function(node,out){
  if(!node)return;
  if(typeof node==='string'){var p=res(node);if(p)out.push(p);return}
  if(Array.isArray(node)){for(var i=0;i<node.length;i++)deepUrls(node[i],out);return}
  if(typeof node==='object'){var vs=Object.values(node);for(var j=0;j<vs.length;j++)deepUrls(vs[j],out)}
};
var LB_ITEMS=[];
const lbAttr=function(src,cap){LB_ITEMS.push({src:src,cap:cap});return ' data-lb-src="'+esc(src)+'" data-lb-cap="'+esc(cap)+'"'};
const thumbHtml=function(src,cap,cls){
  return '<button class="thumb'+(cls?' '+cls:'')+'" type="button"'+lbAttr(src,cap)+'><img src="'+esc(src)+'" alt="" loading="lazy"></button>';
};
const gridHtml=function(paths,cap){
  if(!paths||!paths.length)return '';
  var cls='count-'+Math.min(paths.length,3);
  var inner='';
  for(var i=0;i<paths.length;i++)inner+=thumbHtml(paths[i],cap);
  return '<div class="thumb-grid '+cls+'">'+inner+'</div>';
};
const commentHtml=function(c,isReply){
  var replyTo=c.reply_to_username?'<span class="comment-time">回复 @'+esc(c.reply_to_username)+'</span>':'';
  return '<div class="comment'+(isReply?' reply':'')+'">'+avatarHtml(c.author_username,true,c.author_avatar_url)+
    '<div class="comment-body"><div class="comment-head"><span class="comment-author">@'+esc(c.author_username||'匿名')+'</span>'+replyTo+
    '<span class="comment-time">'+esc(fmtDate(c.created_at))+'</span></div>'+
    '<div class="comment-text">'+rich(c.content)+'</div></div></div>';
};
const postHtml=function(p){
  var comments=(p&&p.id)?rows('forum/comments.json').filter(function(c){return c.post_id===p.id}):[];
  var roots=comments.filter(function(c){return !c.parent_id});
  var replies={};
  comments.forEach(function(c){if(c.parent_id){(replies[c.parent_id]=replies[c.parent_id]||[]).push(c)}});
  var commentsHtml=roots.map(function(c){return commentHtml(c,false)+(replies[c.id]||[]).map(function(r){return commentHtml(r,true)}).join('')}).join('');
  var kind=pick(p,'post_kind');
  var kindBadge=kind==='news'?'<span class="kind-badge news">新闻</span>':(kind==='activity'?'<span class="kind-badge activity">活动</span>':'');
  var liked=likedSet.has(p.id);
  var likeCount=String(pick(p,'like_count'));
  var likeText=likeCount!==''?likeCount:(liked?'已赞':'');
  var tags='';
  var tag=pick(p,'tag');
  if(tag)tags+='<span class="tag">'+esc(tag)+'</span>';
  var loc=pick(p,'location_name');
  if(loc)tags+='<span class="tag">'+icon('pin')+esc(loc)+'</span>';
  var title=pick(p,'title');
  var cap=title||excerpt(p.content,40)||'帖子图片';
  var html='<article class="glass-sm post">'+
    '<div class="post-head">'+avatarHtml(p.author_username,false,p.author_avatar_url)+
    '<div class="author-info"><span class="author-name">@'+esc(p.author_username||'我')+kindBadge+(liked?'<span class="badge-self">你赞过</span>':'')+'</span>'+
    '<span class="author-time">'+esc(fmtDate(p.created_at))+'</span></div></div>';
  if(title)html+='<h3 class="post-title">'+esc(title)+'</h3>';
  if(tags)html+='<div class="tags">'+tags+'</div>';
  var cover=res(p.cover_image_url);
  var imgs=(postImgs[p.id]||[]).slice();
  // 封面优先：某些帖子只有 cover_image_url、没有 forum_post_images 行
  if(cover&&imgs.indexOf(cover)<0)imgs.unshift(cover);
  html+=gridHtml(imgs,cap);
  var content=String(p.content||'');
  var long=content.length>160;
  html+='<div class="post-text'+(long?' clamped':'')+'">'+rich(content)+'</div>';
  if(long)html+='<button class="expand-btn" type="button" data-expand>'+icon('chevron')+'<span>展开全文</span></button>';
  var cmtCount=Math.max(comments.length,Number(p.comment_count||0));
  html+='<div class="post-foot">'+
    '<span class="act'+(liked?' liked':'')+'">'+icon('heart',liked)+(likeText?'<span>'+esc(likeText)+'</span>':'')+'</span>'+
    (cmtCount?'<span class="act">'+icon('comment')+'<span>'+cmtCount+'</span></span>':'')+
    '<span class="act archive">'+icon('archive')+'存档自论坛</span></div>';
  if(commentsHtml)html+='<div class="comments"><div class="comments-head">'+comments.length+' 条评论</div>'+commentsHtml+'</div>';
  return html+'</article>';
};
const sectionEntry=function(kindHtml,timeHtml,bodyHtml){
  return '<article class="glass-sm entry"><div class="entry-head">'+kindHtml+timeHtml+'</div>'+bodyHtml+'</article>';
};
const cloudHtml=(function(){
  var list=rows('cloud/entries.json');
  if(!list.length)return '<div class="glass-sm entry">暂无 Cloud+ 记录</div>';
  return list.map(function(e){
    var paras='';var imgs=[];
    (Array.isArray(e.content_blocks)?e.content_blocks:[]).forEach(function(b){
      if(b&&typeof b==='object'&&typeof b.text==='string')paras+=(paras?'\\n\\n':'')+b.text;
      deepUrls(b,imgs);
    });
    var kind='<span class="entry-kind cloud">'+icon('cloud')+'Cloud+</span>';
    var time='<span class="author-time">'+esc(fmtDate(e.created_at))+'</span>';
    var body='';
    var title=pick(e,'title','name');
    if(title)body+='<h3 class="post-title">'+esc(title)+'</h3>';
    var tags=Array.isArray(e.tags)?e.tags:[];
    if(tags.length){var th='';for(var i=0;i<tags.length;i++)th+='<span class="tag">'+esc(tags[i])+'</span>';body+='<div class="tags">'+th+'</div>'}
    var cover=res(e.cover_image_url);
    if(cover)body+='<div class="cover">'+thumbHtml(cover,title||'Cloud+ 封面')+'</div>';
    var uniqueImgs=imgs.filter(function(v,i,a){return a.indexOf(v)===i});
    if(uniqueImgs.length)body+=gridHtml(uniqueImgs,title||'Cloud+ 图片');
    if(paras)body+='<div class="post-text">'+rich(paras)+'</div>';
    return sectionEntry(kind,time,body);
  }).join('');
})();
const treeholeHtml=(function(){
  var list=rows('treehole/memories.json');
  if(!list.length)return '<div class="glass-sm entry">暂无树洞记忆</div>';
  var warning='<div class="privacy-note">'+icon('lock')+'<span>这里是树洞的私密内容：只存在于这个本地压缩包里，请勿把整包转发给他人。</span></div>';
  return warning+list.map(function(m){
    var kind='<span class="entry-kind hole">'+icon('lock')+'树洞 · 仅自己可见</span>';
    var mood=pick(m,'mood','emotion','feeling');
    var time='<span class="author-time">'+esc(fmtDate(m.created_at))+'</span>'+(mood?'<span class="mood-chip" style="margin-left:auto">'+esc(mood)+'</span>':'');
    var body='<div class="post-text">'+rich(pick(m,'content','text','body'))+'</div>';
    return sectionEntry(kind,time,body);
  }).join('');
})();
const RI={like:['ri-red','heart'],comment:['ri-blue','comment'],follow:['ri-green','sparkle'],checkin:['ri-orange','checkin'],system:['ri-purple','bell'],
  impression:['ri-purple','sparkle'],wall:['ri-blue','image'],gift:['ri-green','gift'],lottery:['ri-blue','ticket'],poster:['ri-purple','image'],
  points:['ri-green','sparkle'],message:['ri-blue','mail']};
const recordRow=function(kind,title,sub,side,time){
  var ri=RI[kind]||['ri-blue','bell'];
  return '<div class="record"><div class="record-icon '+ri[0]+'">'+icon(ri[1])+'</div>'+
    '<div class="record-body"><div class="record-title">'+esc(title)+'</div>'+(sub?'<div class="record-sub">'+esc(sub)+'</div>':'')+'</div>'+
    '<div class="record-side">'+(side||'')+(time?'<div class="record-time">'+esc(fmtDate(time))+'</div>':'')+'</div></div>';
};
var activityParts=[];
(function(){
  var NOTI_LABEL={like:'赞了你的帖子',comment:'评论了你的帖子',follow:'关注了你',follow_back:'关注了你',checkin:'签到提醒',system:'系统通知',mention:'在帖子里提到了你'};
  var notis=rows('interactions/notifications.json');
  if(notis.length){
    activityParts.push('<div class="comments-head" style="margin:0 0 2px">站内通知</div>');
    notis.forEach(function(n){
      var verb=NOTI_LABEL[n.type]||'站内通知';
      var who=n.sender_username?'@'+n.sender_username+' ':'';
      var rel='';
      if(n.comment_id&&cmtById[n.comment_id])rel='「'+excerpt(cmtById[n.comment_id].content,60)+'」';
      else if(n.post_id&&postById[n.post_id])rel='「'+excerpt(postById[n.post_id].title||postById[n.post_id].content,60)+'」';
      else if(n.content)rel=excerpt(n.content,60);
      activityParts.push(recordRow(n.type==='like'?'like':(n.type==='comment'?'comment':(n.type==='follow'||n.type==='follow_back'?'follow':(n.type==='checkin'?'checkin':'system'))),who+verb,rel,pick(n,'status')==='unread'?'未读':'',n.created_at));
    });
  }
  var received=rows('interactions/impressions_received.json');
  if(received.length){
    activityParts.push('<div class="comments-head" style="margin:18px 0 2px">收到的印象</div>');
    received.forEach(function(i){
      var who=i.author_username?'@'+i.author_username+' 写给你':'收到的印象';
      activityParts.push(recordRow('impression',who,pick(i,'content','tag')||'',pick(i,'category')||'',i.created_at));
    });
  }
  var authored=rows('interactions/impressions_authored.json');
  if(authored.length){
    activityParts.push('<div class="comments-head" style="margin:18px 0 2px">发出的印象</div>');
    authored.forEach(function(i){
      var to=i.target_username?'写给 @'+i.target_username:'发给对方';
      activityParts.push(recordRow('impression',to,pick(i,'content','tag')||'',pick(i,'category')||'',i.created_at));
    });
  }
  // 留言墙渲染块已随 block_wall_items 表 drop 删除（2026101904 迁移）
})();
var recordsParts=[];
(function(){
  var pts=rows('records/points_transactions.json');
  if(pts.length){
    recordsParts.push('<div class="comments-head" style="margin:0 0 2px">积分流水</div>');
    pts.forEach(function(t){
      var amount=Number(t.amount||0);
      var side='<div class="record-amount" style="color:var('+(amount>=0?'--pos':'--neg')+')">'+(amount>=0?'+':'')+amount+'</div>';
      var balance=pick(t,'balance_after');
      recordsParts.push(recordRow('points',pick(t,'reason','remark','title')||'积分变动',balance!==''?'变动后余额 '+balance:'',side,t.created_at));
    });
  }
  var gifts=rows('records/gifts.json');
  if(gifts.length){
    recordsParts.push('<div class="comments-head" style="margin:18px 0 2px">礼物记录</div>');
    gifts.forEach(function(g){
      var price=Number(g.gift_price||0);
      recordsParts.push(recordRow('gift',pick(g,'gift_content')||'礼物',pick(g,'gift_status')+(price?' · '+price+' 积分':''),'',g.created_at));
    });
  }
  var lottery=rows('records/lottery_entries.json');
  if(lottery.length){
    recordsParts.push('<div class="comments-head" style="margin:18px 0 2px">抽奖报名</div>');
    lottery.forEach(function(l){
      recordsParts.push(recordRow('lottery',pick(l,'campaign_name','activity_name','title','name')||'抽奖活动',pick(l,'status','state'),'',l.created_at));
    });
  }
  var posters=rows('records/poster_requests.json');
  if(posters.length){
    recordsParts.push('<div class="comments-head" style="margin:18px 0 2px">海报申请</div>');
    posters.forEach(function(r){
      recordsParts.push(recordRow('poster',pick(r,'theme','style','title','prompt')||'海报申请',pick(r,'status','state'),'',r.created_at));
    });
  }
})();
var extrasParts=[];
(function(){
  var notes=rows('notes/entries.json');
  if(notes.length){
    extrasParts.push('<div class="comments-head" style="margin:0 0 2px">笔记</div>');
    notes.forEach(function(n){extrasParts.push(recordRow('archive',excerpt(n.content,60)||'一条笔记',pick(n,'mood')?'心情 '+n.mood:'',pick(n,'note_date'),n.created_at))});
  }
  var albums=rows('photo/albums.json');
  var albumPhotos=rows('photo/photos.json');
  if(albums.length||albumPhotos.length){
    extrasParts.push('<div class="comments-head" style="margin:18px 0 2px">摄影集（'+albums.length+' 本 / '+albumPhotos.length+' 张）</div>');
    var wall=[];
    albums.forEach(function(a){var cover=pick(a,'cover_url');if(cover&&res(cover))wall.push({src:res(cover),cap:pick(a,'title')||'摄影集封面'})});
    albumPhotos.forEach(function(p){var u=pick(p,'cloudinary_url','url');if(u&&res(u))wall.push({src:res(u),cap:pick(p,'caption','title')||'摄影集照片'})});
    if(wall.length){
      extrasParts.push('<div class="photo-grid">'+wall.slice(0,120).map(function(w){
        return '<img src="'+esc(w.src)+'" alt="'+esc(w.cap)+'" loading="lazy" data-lb-src="'+esc(w.src)+'" data-lb-cap="'+esc(w.cap)+'">';
      }).join('')+'</div>');
      if(wall.length>120)extrasParts.push('<div class="result-line">仅展示前 120 张，完整图片见 photo/ 目录</div>');
    }
    albums.forEach(function(a){extrasParts.push(recordRow('image',pick(a,'title')||'未命名摄影集',(pick(a,'photo_count')?pick(a,'photo_count')+' 张':'')+(pick(a,'status')?' · '+a.status:''),'',a.created_at))});
  }
  var orders=rows('records/shop_orders.json');
  if(orders.length){
    var byStatus={};
    orders.forEach(function(o){var key=pick(o,'status')||'其他';(byStatus[key]=byStatus[key]||[]).push(o)});
    extrasParts.push('<div class="comments-head" style="margin:18px 0 2px">积分商城订单（'+orders.length+'）</div>');
    Object.keys(byStatus).forEach(function(status){
      extrasParts.push('<div class="result-line" style="margin:8px 2px 4px">'+esc(status)+' · '+byStatus[status].length+' 单</div>');
      byStatus[status].forEach(function(o){extrasParts.push(recordRow('gift',pick(o,'order_no')||'订单',pick(o,'total_points')?o.total_points+' 积分':'', '', o.created_at))});
    });
  }
  var subs=rows('records/subscriptions.json');
  if(subs.length){
    extrasParts.push('<div class="comments-head" style="margin:18px 0 2px">订阅记录</div>');
    subs.forEach(function(s){extrasParts.push(recordRow('sparkle',pick(s,'plan_name')||'订阅',pick(s,'status'),'',pick(s,'created_at')))});
  }
  var rx=rows('forum/likes_received.json');
  if(rx.length){
    extrasParts.push('<div class="comments-head" style="margin:18px 0 2px">收到的赞（'+rx.length+'）</div>');
    rx.slice(0,60).forEach(function(r){
      var post=postById[r.post_id]||{};
      extrasParts.push(recordRow('like','@'+(pick(r,'username')||'匿名')+' 赞了你的帖子',excerpt(pick(post,'content'),40),'',r.created_at));
    });
    if(rx.length>60)extrasParts.push('<div class="result-line">仅展示前 60 条，完整记录见 forum/likes_received.json</div>');
  }
  var gifts=rows('records/birthday_gifts.json');
  if(gifts.length){
    extrasParts.push('<div class="comments-head" style="margin:18px 0 2px">生日礼物</div>');
    gifts.forEach(function(g){extrasParts.push(recordRow('gift',pick(g,'gift_name','gift_content')||'生日礼物',pick(g,'status'),'',g.created_at))});
  }
})();
const filesHtml=(function(){
  var html='';
  Object.keys(DATA.files).forEach(function(path){
    var arr=DATA.files[path];
    var size=arr.length?((JSON.stringify(arr).length/1024).toFixed(1)+' KB'):'—';
    html+='<a class="file" href="'+esc(path)+'" target="_blank" rel="noopener"><span>'+icon('file')+'</span>'+
      '<span class="file-path">'+esc(path)+'</span><span class="file-size">'+esc(size)+'</span></a>';
  });
  html+='<a class="file" href="manifest.json" target="_blank" rel="noopener"><span>'+icon('file')+'</span>'+
    '<span class="file-path">manifest.json</span><span class="file-size">打包统计</span></a>';
  html+='<a class="file" href="README.txt" target="_blank" rel="noopener"><span>'+icon('file')+'</span>'+
    '<span class="file-path">README.txt</span><span class="file-size">使用说明</span></a>';
  return html;
})();
const TABS=[
  ['overview','概览',Object.keys(DATA.files).length],
  ['forum','论坛',rows('forum/posts.json').length],
  ['cloud','Cloud+',rows('cloud/entries.json').length],
  ['treehole','树洞',rows('treehole/memories.json').length],
  ['activity','互动记录',rows('interactions/notifications.json').length+rows('interactions/impressions_received.json').length+rows('interactions/impressions_authored.json').length],
  ['records','文字记录',rows('records/points_transactions.json').length+rows('records/gifts.json').length+rows('records/lottery_entries.json').length+rows('records/poster_requests.json').length],
  ['extras','更多',rows('notes/entries.json').length+rows('photo/albums.json').length+rows('records/shop_orders.json').length+rows('records/subscriptions.json').length+rows('forum/likes_received.json').length+rows('records/birthday_gifts.json').length],
  ['files','数据文件',Object.keys(DATA.files).length]
];
const tabCount=function(id){
  for(var i=0;i<TABS.length;i++){if(TABS[i][0]===id)return TABS[i][2]}
  return 0;
};
document.getElementById('tabs').innerHTML=TABS.map(function(t,i){
  return '<button class="tab'+(i===0?' active':'')+'" type="button" data-tab="'+t[0]+'">'+t[1]+'<span class="n">'+t[2]+'</span></button>';
}).join('');

// ── 概览：这份包「全不全」的唯一可信入口（对齐 Takeout 的归档语义）────────
document.getElementById('view-overview').innerHTML=(function(){
  var schema=DATA.schema||[];
  var stats=DATA.imageStats||{};
  var bytes=Number(stats.bytes||0);
  var totalRecords=schema.reduce(function(s,item){return s+Number(item.count||0)},0);
  var cells=[
    [schema.length,'数据文件'],
    [totalRecords,'数据记录'],
    [(DATA.images||[]).length,'已打包图片'],
    [bytes?(Math.round(bytes/1024/1024)+' MB'):'0 MB','图片体积'],
    [stats.failed?stats.failed:0,'图片失败'],
    [stats.truncated?'是':'否','图片是否截断']
  ];
  var grid='<div class="ov-grid">'+cells.map(function(c){
    return '<div class="glass-sm ov-cell"><b>'+esc(String(c[0]))+'</b><span>'+esc(c[1])+'</span></div>';
  }).join('')+'</div>';
  var rowsHtml=schema.map(function(item){
    return '<tr><td><code>'+esc(item.path)+'</code></td><td>'+esc(item.label||'')+'</td><td class="num">'+Number(item.count||0)+'</td><td class="num">'+(item.truncated?'已截断':'—')+'</td></tr>';
  }).join('');
  var table='<div class="glass-sm panel" style="padding:4px 14px 12px"><table class="ov-table"><thead><tr><th>文件</th><th>内容</th><th class="num">条数</th><th class="num">状态</th></tr></thead><tbody>'+
    (rowsHtml||'<tr><td colspan="4">无数据</td></tr>')+'</tbody></table></div>';
  var excluded=(DATA.excluded||[]).map(function(item){
    return '<tr><td><code>'+esc(item.table)+'</code></td><td>'+esc(item.reason||'')+'</td></tr>';
  }).join('');
  var excludedBlock=excluded?'<div class="comments-head" style="margin:20px 0 6px">未包含的数据</div><div class="glass-sm panel" style="padding:4px 14px 12px"><table class="ov-table"><tbody>'+excluded+'</tbody></table></div>':'';
  return grid+table+excludedBlock;
})();

// ── 论坛：按年-月分组 + 月份快捷跳转 ────────────────────────────────
document.getElementById('view-forum').innerHTML=(function(){
  var posts=rows('forum/posts.json');
  if(!posts.length)return '<div class="glass-sm post">暂无论坛帖子</div>';
  var groups={},order=[];
  posts.forEach(function(p){
    var key=String(p&&p.created_at?p.created_at:'').slice(0,7)||'未知时间';
    if(!groups[key]){groups[key]=[];order.push(key)}
    groups[key].push(p);
  });
  order.sort(function(a,b){return a<b?1:a>b?-1:0});
  var nav='<div class="month-nav">'+order.map(function(key){
    return '<button class="month-chip" type="button" data-month="'+esc(key)+'">'+esc(key)+' · '+groups[key].length+'</button>';
  }).join('')+'</div>';
  var body=order.map(function(key){
    return '<div class="month-head" id="m-'+esc(key)+'">'+esc(key)+'</div>'+groups[key].map(postHtml).join('');
  }).join('');
  return nav+body;
})();
document.getElementById('view-cloud').innerHTML=cloudHtml;
document.getElementById('view-treehole').innerHTML=treeholeHtml;
document.getElementById('view-activity').innerHTML=activityParts.length?'<div class="glass-sm entry">'+activityParts.join('')+'</div>':'<div class="glass-sm entry">暂无互动记录</div>';
document.getElementById('view-records').innerHTML=recordsParts.length?'<div class="glass-sm entry">'+recordsParts.join('')+'</div>':'<div class="glass-sm entry">暂无文字记录</div>';
document.getElementById('view-extras').innerHTML=extrasParts.length?'<div class="glass-sm entry">'+extrasParts.join('')+'</div>':'<div class="glass-sm entry">暂无更多记录</div>';
document.getElementById('view-files').innerHTML='<div class="glass-sm panel" style="padding:16px"><div class="files">'+filesHtml+'</div></div>';
document.getElementById('stRecords').textContent=Object.keys(DATA.files).reduce(function(s,k){return s+(Array.isArray(DATA.files[k])?DATA.files[k].length:0)},0);
document.getElementById('stImages').textContent=(DATA.images||[]).length;
document.getElementById('stInteract').textContent=rows('forum/likes.json').length+rows('forum/comments.json').length;
document.getElementById('stFiles').textContent=Object.keys(DATA.files).length+2;
document.getElementById('exportDate').textContent=fmtDate(DATA.exportedAt);
document.getElementById('brandIcon').innerHTML=icon('archive');
document.getElementById('searchIcon').innerHTML=icon('search');
document.getElementById('heroIcon').innerHTML=icon('archive');
document.getElementById('lbClose').innerHTML=icon('x');
document.getElementById('lbPrev').innerHTML=icon('left');
document.getElementById('lbNext').innerHTML=icon('right');
var activeTab='overview';
var switchTab=function(id){
  activeTab=id;
  var tabs=document.querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++)tabs[i].classList.toggle('active',tabs[i].getAttribute('data-tab')===id);
  var views=document.querySelectorAll('.view');
  for(var j=0;j<views.length;j++)views[j].classList.toggle('active',views[j].id==='view-'+id);
};
Array.prototype.forEach.call(document.querySelectorAll('.tab'),function(t){
  t.addEventListener('click',function(){switchTab(t.getAttribute('data-tab'))});
});
document.addEventListener('click',function(e){
  var btn=e.target.closest?e.target.closest('[data-expand]'):null;
  if(!btn)return;
  var text=btn.parentElement.querySelector('.post-text');
  var open=text.classList.toggle('clamped');
  btn.classList.toggle('open',!open);
  btn.querySelector('span').textContent=open?'展开全文':'收起';
});
// ── 全局搜索：跨全部 tab 建索引，结果面板里点一条就跳到对应 tab ────────
var TAB_LABEL={};TABS.forEach(function(t){TAB_LABEL[t[0]]=t[1]});
var SEARCH_INDEX=(function(){
  var out=[];
  var add=function(tab,title,text){
    var value=String(text==null?'':text).trim();
    if(value)out.push({tab:tab,title:title||'',text:value});
  };
  rows('forum/posts.json').forEach(function(p){add('forum',pick(p,'title')||'帖子',[pick(p,'title'),pick(p,'content'),pick(p,'tag')].filter(Boolean).join(' '))});
  rows('forum/comments.json').forEach(function(c){add('forum','评论',pick(c,'content'))});
  rows('cloud/entries.json').forEach(function(e){add('cloud',pick(e,'title')||'Cloud+',[pick(e,'title'),pick(e,'description'),pick(e,'content')].filter(Boolean).join(' '))});
  rows('treehole/memories.json').forEach(function(m){add('treehole','树洞',pick(m,'content','text','body'))});
  rows('interactions/notifications.json').forEach(function(n){add('activity','通知',[n.sender_username,pick(n,'content'),n.type].filter(Boolean).join(' '))});
  rows('interactions/impressions_received.json').forEach(function(i){add('activity','收到的印象',pick(i,'content','tag'))});
  rows('interactions/impressions_authored.json').forEach(function(i){add('activity','发出的印象',pick(i,'content','tag'))});
  rows('notes/entries.json').forEach(function(n){add('extras','笔记',pick(n,'content'))});
  rows('photo/albums.json').forEach(function(a){add('extras','摄影集',[pick(a,'title'),pick(a,'description')].filter(Boolean).join(' '))});
  rows('records/points_transactions.json').forEach(function(t){add('records','积分流水',[pick(t,'reason'),pick(t,'description')].filter(Boolean).join(' '))});
  return out;
})();
var markHit=function(text,q){
  var s=String(text||'');
  var at=s.toLowerCase().indexOf(q);
  var start=at>60?at-40:0;
  var snippet=s.slice(start,start+200);
  var tail=s.length>start+200?'…':'';
  if(at<0)return esc(snippet)+tail;
  var rel=at-start;
  return (start>0?'…':'')+esc(snippet.slice(0,rel))+'<mark>'+esc(snippet.slice(rel,rel+q.length))+
    '</mark>'+esc(snippet.slice(rel+q.length))+tail;
};
var searchInput=document.getElementById('searchInput');
var searchPanel=document.getElementById('searchPanel');
searchInput.addEventListener('input',function(){
  var q=searchInput.value.trim();
  if(!q){
    searchPanel.classList.remove('on');
    var views=document.querySelectorAll('.view');
    for(var i=0;i<views.length;i++)views[i].classList.toggle('active',views[i].id==='view-'+activeTab);
    return;
  }
  var needle=q.toLowerCase();
  var hits=SEARCH_INDEX.filter(function(item){return item.text.toLowerCase().indexOf(needle)>=0});
  var views2=document.querySelectorAll('.view');
  for(var j=0;j<views2.length;j++)views2[j].classList.remove('active');
  var shown=hits.slice(0,80);
  document.getElementById('searchList').innerHTML=shown.length?(
    '<div class="result-line">找到 '+hits.length+' 条与「'+esc(q)+'」相关的记录'+(hits.length>80?'（仅展示前 80 条）':'')+'</div>'+
    shown.map(function(item){
      return '<button class="sr-item" type="button" data-goto="'+esc(item.tab)+'"><div class="sr-top"><span class="sr-tab">'+
        esc(TAB_LABEL[item.tab]||item.tab)+'</span><span>'+esc(item.title)+'</span></div><div class="sr-text">'+
        markHit(item.text,needle)+'</div></button>';
    }).join('')
  ):('<div class="result-line">没有找到与「'+esc(q)+'」匹配的记录</div>');
  searchPanel.classList.add('on');
});
document.addEventListener('click',function(e){
  var chip=e.target.closest?e.target.closest('[data-month]'):null;
  if(chip){var head=document.getElementById('m-'+chip.getAttribute('data-month'));if(head)head.scrollIntoView({block:'start',behavior:'smooth'});return}
  var go=e.target.closest?e.target.closest('[data-goto]'):null;
  if(!go)return;
  searchInput.value='';
  searchPanel.classList.remove('on');
  switchTab(go.getAttribute('data-goto'));
});
LB_ITEMS=[];
Array.prototype.forEach.call(document.querySelectorAll('[data-lb-src]'),function(el){
  LB_ITEMS.push({src:el.getAttribute('data-lb-src'),cap:el.getAttribute('data-lb-cap'),el:el});
});
var lbIndex=-1;
var lightbox=document.getElementById('lightbox');
var showLb=function(i){
  if(!LB_ITEMS.length)return;
  lbIndex=(i+LB_ITEMS.length)%LB_ITEMS.length;
  var item=LB_ITEMS[lbIndex];
  var img=document.getElementById('lbImg');
  img.src=item.src;
  img.classList.remove('zoom');
  document.getElementById('lbCap').textContent=item.cap+(LB_ITEMS.length>1?'　·　'+(lbIndex+1)+'/'+LB_ITEMS.length:'');
  var save=document.getElementById('lbSave');
  save.href=item.src;
  save.setAttribute('download',String(item.src||'').split('/').pop()||'boh-image');
};
document.getElementById('lightbox').addEventListener('click',function(e){
  var img=e.target.closest?e.target.closest('.lb-img'):null;
  if(!img)return;
  img.classList.toggle('zoom');
});
document.addEventListener('click',function(e){
  var t=e.target.closest?e.target.closest('[data-lb-src]'):null;
  if(!t)return;
  for(var i=0;i<LB_ITEMS.length;i++){if(LB_ITEMS[i].el===t){showLb(i);lightbox.classList.add('open');return}}
});
lightbox.addEventListener('click',function(e){
  if(e.target.closest&&e.target.closest('.lb-prev')){showLb(lbIndex-1);return}
  if(e.target.closest&&e.target.closest('.lb-next')){showLb(lbIndex+1);return}
  if(!e.target.closest||!e.target.closest('.lb-img'))lightbox.classList.remove('open');
});
document.addEventListener('keydown',function(e){
  if(!lightbox.classList.contains('open'))return;
  if(e.key==='Escape')lightbox.classList.remove('open');
  if(e.key==='ArrowLeft')showLb(lbIndex-1);
  if(e.key==='ArrowRight')showLb(lbIndex+1);
});
var themeBtn=document.getElementById('themeBtn');
var THEME_KEY='boh-export-theme';
var store={get:function(k){try{return localStorage.getItem(k)}catch(e){return null}},set:function(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
var applyTheme=function(mode){
  var root=document.documentElement;
  if(mode==='light')root.setAttribute('data-theme','light');
  else if(mode==='dark')root.setAttribute('data-theme','dark');
  else root.removeAttribute('data-theme');
  var meta={auto:['auto','自动'],light:['sun','浅色'],dark:['moon','深色']}[mode]||['auto','自动'];
  document.getElementById('themeIcon').innerHTML=icon(meta[0]);
  document.getElementById('themeLabel').textContent=meta[1];
};
var themeMode=store.get(THEME_KEY)||'auto';
applyTheme(themeMode);
themeBtn.addEventListener('click',function(){
  themeMode=themeMode==='auto'?'light':(themeMode==='light'?'dark':'auto');
  store.set(THEME_KEY,themeMode);
  applyTheme(themeMode);
});
</script>
</body>
</html>`;

    zip.file(`${root}/index.html`, shellHtml);
    zip.file(`${root}/preview.html`, previewHtml);
    zip.file(`${root}/schema.json`, JSON.stringify(schema, null, 2));
    zip.file(`${root}/images.json`, JSON.stringify(imagesIndex, null, 2));
    zip.file(`${root}/README.txt`, readme);
    zip.file(`${root}/manifest.json`, JSON.stringify(manifest, null, 2));
    for (const [path, rows] of jsonFiles) {
      zip.file(`${root}/${path}`, JSON.stringify(rows, null, 2));
    }
    for (const [path, bytes] of downloaded) {
      // 图片本身已是压缩格式，用 STORE 避免二次压缩浪费 CPU
      zip.file(`${root}/${path}`, bytes, { compression: 'STORE' });
    }
    for (const [path, bytes] of stickerFiles) {
      // .webp 静帧，同样是已压缩格式
      zip.file(`${root}/${path}`, bytes, { compression: 'STORE' });
    }

    const bytes = await zip.generateAsync(
      {
        type: 'uint8array',
        compression: 'DEFLATE',
        compressionOptions: { level: 3 },
        comment: `BOH user data export ${nowIso()}`,
      },
      (meta) => {
        void writeProgress(88 + (meta.percent / 100) * 8, '正在生成压缩包');
      },
    );

    // 体积守门：Storage 单文件上限 50MB，超了必然 413，不给用户一个假成功
    if (bytes.byteLength > ZIP_SIZE_LIMIT) {
      throw new Error(`导出体积超出上限（${bytes.byteLength} 字节）`);
    }

    await checkCancelled();

    // ---------- 上传并完成 ----------
    await writeProgress(96, '正在上传', true);
    filePath = `${userId}/${jobId}.zip`;

    // 上传期间保持心跳，避免长传输被 stale 检测误判为中断
    const heartbeat = setInterval(() => {
      void svc.from('user_data_export_jobs').update({ last_active_at: nowIso() }).eq('id', jobId);
    }, 45_000);

    try {
      // SDK 上传（直连 REST 的 Bearer 密钥会被 Storage 以 Invalid Compact JWS 拒绝）
      // 外层用超时竞速兜底，防止上传无限挂起
      let uploaded = false;
      let lastUploadError = '';
      for (let attempt = 1; attempt <= 2 && !uploaded; attempt++) {
        let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          const uploadPromise = uploadExportFile(filePath, bytes, storageToken);
          // 定时器在竞速分出胜负后清理，避免残留 reject 触发 unhandled rejection
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutTimer = setTimeout(
              () => reject(new Error(`上传超过 ${UPLOAD_TIMEOUT_MS / 1000}s 未完成`)),
              UPLOAD_TIMEOUT_MS,
            );
          });
          await Promise.race([uploadPromise, timeoutPromise]);
          uploaded = true;
        } catch (uploadError) {
          lastUploadError = String((uploadError as Error)?.message || uploadError);
          console.error(`user-data-export: 上传异常（第 ${attempt} 次）`, uploadError);
        } finally {
          if (timeoutTimer) clearTimeout(timeoutTimer);
        }
        if (!uploaded && attempt < 2) await new Promise((r) => setTimeout(r, 2_000 * attempt));
      }
      if (!uploaded) throw new Error(`上传导出文件失败：${lastUploadError}`);

      await checkCancelled();

      const { data: finalizedRows, error: finalizeError } = await svc
        .from('user_data_export_jobs')
        .update({
          status: 'ready',
          stage: '已就绪，可下载',
          progress: 100,
          totals,
          file_path: filePath,
          file_size: bytes.byteLength,
          completed_at: nowIso(),
          expires_at: new Date(Date.now() + RATE_LIMIT_DAYS * 86_400_000).toISOString(),
          last_active_at: nowIso(),
          lease_until: null,
        })
        .eq('id', jobId)
        .eq('status', 'processing')
        .select('id');
      if (finalizeError) throw new Error(`更新任务状态失败：${finalizeError.message}`);
      // L1: 0 行匹配说明 processing 行已被取消流程抢先更新（竞态），清理孤儿文件
      if (!Array.isArray(finalizedRows) || finalizedRows.length === 0) {
        await removeExportObjects(svc, [filePath]);
        await purgeWorkDir(svc, userId, jobId);
        return;
      }
      // 成品已就绪：中间产物（分片 / 图片）不再需要，及时清掉省存储
      await purgeWorkDir(svc, userId, jobId);
    } finally {
      clearInterval(heartbeat);
    }
  } catch (error) {
    if (error instanceof CancelledError) {
      // L1: 上传完成后才被取消时，删除已上传的孤儿 ZIP，避免存储泄漏
      if (filePath) await removeExportObjects(svc, [filePath]);
      await purgeWorkDir(svc, userId, jobId);
      return;
    }
    // L3: 原始错误仅进服务端日志，对外固定文案避免泄露内部细节
    console.error('user-data-export: 导出失败', error);
    await failJob(svc, jobId, '导出过程出现异常，请稍后重试');
    await purgeWorkDir(svc, userId, jobId);
  }
};

// =============================================
// HTTP action 处理
// =============================================

const handleCreate = async (userId: string, storageToken: string, origin: string | null) => {
  const svc = createServiceClient();

  // M2: create 入口限流（5 次/小时），防止高频创建导出任务造成资源放大
  const rateCheck = await checkRateLimitDb(
    `export-create:${userId}`,
    EXPORT_CREATE_RATE_LIMIT_MAX_REQUESTS,
    EXPORT_CREATE_RATE_LIMIT_WINDOW_MS,
  );
  if (!rateCheck.ok) {
    return jsonResponse(
      {
        ok: false,
        error: '导出申请过于频繁，请稍后再试',
        nextAvailableAt: new Date(Date.now() + rateCheck.retryAfter * 1000).toISOString(),
      },
      429,
      origin,
    );
  }

  await cleanupExpiredJobs(svc, userId);
  await markStaleJobsFailed(svc, userId);

  // 不允许并行任务
  const { data: active } = await svc
    .from('user_data_export_jobs')
    .select('id')
    .eq('user_id', userId)
    .eq('status', 'processing')
    .limit(1)
    .maybeSingle();
  if (active) {
    return jsonResponse({ ok: false, error: '已有进行中的导出任务，请等待完成' }, 409, origin);
  }

  // 7 天一次（仅统计成功完成的任务；失败/取消不占用额度）
  const { data: lastDone } = await svc
    .from('user_data_export_jobs')
    .select('requested_at')
    .eq('user_id', userId)
    .in('status', ['ready', 'expired'])
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastDone) {
    const nextAvailable = new Date(
      new Date(lastDone.requested_at).getTime() + RATE_LIMIT_DAYS * 86_400_000,
    );
    if (nextAvailable.getTime() > Date.now()) {
      return jsonResponse(
        {
          ok: false,
          error: `每 ${RATE_LIMIT_DAYS} 天可申请一次导出`,
          nextAvailableAt: nextAvailable.toISOString(),
        },
        429,
        origin,
      );
    }
  }

  const { data: job, error: insertError } = await svc
    .from('user_data_export_jobs')
    .insert({ user_id: userId, status: 'processing', stage: '准备中', progress: 0 })
    .select('*')
    .maybeSingle();
  // M3: (user_id) where status='processing' 唯一部分索引兜底，与并行请求撞车时返回 409
  if (insertError?.code === '23505') {
    return jsonResponse({ ok: false, error: '已有进行中的导出任务，请等待完成' }, 409, origin);
  }
  if (insertError || !job) {
    return jsonResponse({ ok: false, error: '创建导出任务失败，请稍后重试' }, 500, origin);
  }

  // 后台异步执行第一轮；后续轮次由「前端轮询 status」与「上一轮末尾自调用」接力
  const processing = runExportRound(userId, job.id, storageToken, origin);
  // 2026-10-16：原先用 `(globalThis as {...}).EdgeRuntime` 转型守卫绕开「EdgeRuntime 未声明」，
  // 但那个转型本身被 TS 判为「两者不充分重叠」（TS2352）。改为与 push-send /
  // forum-async-worker / boh-ai-forum-memory 一致的做法：顶部 `declare const EdgeRuntime`，
  // 这里直接调用 —— 守卫保留（运行时不存在时不抛）。
  if (typeof EdgeRuntime !== 'undefined') {
    EdgeRuntime.waitUntil(processing);
  } else {
    void processing;
  }

  return jsonResponse(
    { ok: true, job: publicJob(job as unknown as Record<string, unknown>) },
    200,
    origin,
  );
};

const handleStatus = async (userId: string, storageToken: string, origin: string | null) => {
  const svc = createServiceClient();
  await cleanupExpiredJobs(svc, userId);
  await markStaleJobsFailed(svc, userId);
  const job = await getLatestJob(svc, userId);

  // 续跑：处理中且租约已释放（上一轮结束 / 函数被杀）→ 顺手拉起下一轮。
  // 前端每 3s 轮询一次，所以「用户停在这个页面」就等于持续供能，直到 ready。
  if (job && job.status === 'processing' && isLeaseFree(job.lease_until)) {
    const processing = runExportRound(userId, String(job.id), storageToken, origin);
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(processing);
    else void processing;
  }

  return jsonResponse({ ok: true, job: publicJob(job) }, 200, origin);
};

const handleDownload = async (userId: string, storageToken: string, origin: string | null) => {
  const svc = createServiceClient();
  await cleanupExpiredJobs(svc, userId);

  const job = await getLatestJob(svc, userId);
  if (!job || job.status !== 'ready' || !job.file_path) {
    return jsonResponse({ ok: false, error: '没有可下载的导出文件' }, 404, origin);
  }

  const signedUrl = await createExportSignedUrl(job.file_path, LINK_VALID_SECONDS, storageToken);
  if (!signedUrl) {
    return jsonResponse({ ok: false, error: '生成下载链接失败，请稍后重试' }, 500, origin);
  }

  const fileName = `BOH_export_${String(job.id).slice(0, 8)}.zip`;
  // 跨域 <a download> 会被浏览器忽略；Storage 的 `download` 参数才能强制 Content-Disposition: attachment
  const downloadUrl = `${signedUrl}${signedUrl.includes('?') ? '&' : '?'}download=${encodeURIComponent(fileName)}`;

  return jsonResponse(
    {
      ok: true,
      url: downloadUrl,
      expiresIn: LINK_VALID_SECONDS,
      fileName,
      fileSize: job.file_size ?? null,
    },
    200,
    origin,
  );
};

const handleCancel = async (userId: string, origin: string | null) => {
  const svc = createServiceClient();
  const job = await getLatestJob(svc, userId);
  if (!job || job.status !== 'processing') {
    return jsonResponse({ ok: false, error: '没有进行中的导出任务' }, 404, origin);
  }
  await svc
    .from('user_data_export_jobs')
    .update({
      status: 'cancelled',
      stage: '已取消',
      completed_at: nowIso(),
      last_active_at: nowIso(),
      // 放出租约，避免正在跑的一轮以为还能继续（它会在 checkCancelled 处退出）
      lease_until: null,
    })
    .eq('id', job.id)
    .eq('status', 'processing');
  return jsonResponse({ ok: true }, 200, origin);
};

// =============================================
// 入口
// =============================================

serve(async (req: Request) => {
  const origin = req.headers.get('origin');

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(origin) });
  }

  try {
    const auth = await verifyUser(req);
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.message }, auth.status, origin);
    }

    let body: { action?: string } = {};
    if (req.method === 'POST') {
      try {
        body = await req.json();
      } catch {
        // 空 body 时按 status 处理
      }
    }
    const action = String(body.action || 'status');

    switch (action) {
      case 'create':
        return await handleCreate(auth.userId, auth.token, origin);
      case 'status':
        return await handleStatus(auth.userId, auth.token, origin);
      case 'download':
        return await handleDownload(auth.userId, auth.token, origin);
      case 'cancel':
        return await handleCancel(auth.userId, origin);
      default:
        return jsonResponse({ ok: false, error: '未知操作' }, 400, origin);
    }
  } catch (error) {
    console.error('user-data-export:', error);
    return jsonResponse({ ok: false, error: '服务器内部错误' }, 500, origin);
  }
});
