/* Cloud+ 存储配额（2026-12-16 口径变更：从「图片张数」改为「图片字节大小」）。

   为什么改字节：配额从「存几张图」变成「占多少空间」以后，私密、公开与论坛图片
   **共用同一个额度池**（论坛同步条目本身就是 Cloud+ 的备份条目，见
   cloud-storage-accounting.js 文件头）。旧口径下「150 张」既拦不住超大图，也让
   论坛图游离在账目之外。

   用户拍板档位（字节，精确整数）：
     free 500 MB (524288000) / pro 1.5 GB (1610612736) /
     max 3 GB (3221225472) / ultra 6 GB (6442450944)
   比例 1 : 3 : 6 : 12（500MB : 1.5GB : 3GB : 6GB）。
   ⚠️ 服务端（SQL guard / RPC）另有一份实现；改这里必须同步迁移与
   `tests/unit/subscription-benefits.test.js`。 */
export const DEFAULT_CLOUD_STORAGE_LIMIT_BYTES = 500 * 1024 * 1024;

export const PLAN_CLOUD_STORAGE_LIMIT_BYTES = {
  free: 500 * 1024 * 1024,
  pro: 1.5 * 1024 ** 3,
  max: 3 * 1024 ** 3,
  ultra: 6 * 1024 ** 3,
};

/* ===== 档位序单一真源（2026-11-24，plans/046）=====
   合并前这条序被复制了 6 份（`SubscriptionPlans.vue` / `useAvatarFrame.js` /
   `useLabQuota.js` 各自内联 + 本文件的 `resolveHighestTierCode`
   局部变量 + EF `api-key-vault`）。任一处漏改就会出现「同一用户在两张卡片上看成不同档」
   或「头像框解锁等级与配额不一致」，且都不会报错。
   ⇒ 前端一律 `import { TIER_ORDER, tierRank, nextTier }`，**不许再内联数组/映射**。
   EF 跑在 Deno、引不到本文件，那一份保留独立实现，由
   `tests/unit/subscription-tier-order-single-source.test.js` 比对源码文本锁同序。

   ⚠️ 四档制：`plus` 已于 2026-11-24 并入 `pro`（用户逐条确认，见 plans/046）。
      它不在这条序里 —— 历史 `plan_code='plus'` 的行靠 `PLAN_CODE_ALIASES` 折到 `pro`，
      而不是靠这里留一个位置。别为了「兼容」把它加回来：加回来就等于承认它还是个独立档。 */
export const TIER_ORDER = ['free', 'pro', 'max', 'ultra'];

export const PLAN_DISPLAY_NAMES = {
  free: 'Standard',
  pro: 'Pro',
  max: 'Max',
  ultra: 'Ultra',
};

/**
 * 当前档位的**用户可见文案单一真源**。
 *
 * ⚠️ 与上面的 `PLAN_DISPLAY_NAMES` 分工不同，别合并：
 *   · `PLAN_DISPLAY_NAMES` = **产品名**（Free / Plus / Pro …），用于权益表、营销页；
 *   · 本表 = **「你现在是什么」的口语文案**，用于设置面板的用量卡与侧栏账号浮层，
 *     并且必须覆盖 `guest`（未登录）这一档 —— 那是 `PLAN_DISPLAY_NAMES` 没有的。
 * 2026-10-08 从 `BolekSettingsPanel` 的局部常量收敛过来：侧栏账号浮层也要显示同一文案，
 * 留在组件里就会让同一个用户在两处看到两种叫法。
 */
export const TIER_DISPLAY_LABELS = {
  guest: '未登录用户',
  free: '标准用户',
  pro: 'Pro',
  max: 'Max',
  ultra: 'Ultra',
};

/* ===== 档位权益展示单源 =====
   订阅页卡片与对比表共用：改一处两处同步（展示格式化在 SubscriptionPlans.vue）。
   - PLAN_AI_TOKEN_LIMITS / PLAN_AI_TOKEN_PERCENTS：BOH AI 每日 Token 额度。**真实值以
     ai_quota_config.daily_token_limit 为准**（数据管理面板「AI 额度与计费」可调），
     此处是**展示副本** —— 调完额度必须回来改这里，否则页面会宣传一个系统不认的数字。
     ⚠️ 2026-10-02：档位额度 ÷2（plus 80万→40万 / pro 200万→100万 / max 500万→250万 /
     ultra 1000万→500万），此处已同步；`free` 从「20 万」改成「0」——
     **free 的 daily_token_limit 一直是 0**（无 token 额度，纯走积分兜底），
     那个「20 万」从上线起就没对应过任何东西，属既存展示错误。
     对齐口径：与 ai_pricing_config.rate_tokens_per_point 一起决定「1 积分能买多少」。
     ⚠️ 2026-10-20（plans/030 §3.3）：`free` 从 0 改成 **5 万** —— 注册即有免费量，
     用完才走积分兜底。DB 侧同步见迁移 2026102003。改后 `free` 在对比表里由
     「—」变成「13%」（当时是 Plus=100% 那把尺子）；2026-11-24 基准换成 Pro
     ⇒ 现在是 **5%**（50000 / 1000000）。
     **这是有意的展示变化，不是回归**。
     ⚠️ 2026-10-08 口径变更（用户口径「不再展示你还有多少 token，只用百分比」）：
     界面**不再展示绝对 Token 数**。`PLAN_AI_TOKEN_LIMITS` 保留为**绝对值底数** ——
     它既是档位百分比的推导来源，也是附加包百分比的分母；界面一律读
     `PLAN_AI_TOKEN_PERCENTS`（横向对比）/ `utils/ai-quota-display.js`（自己用了多少）。
   - PLAN_IMAGE_POST_LIMITS / PLAN_IMAGE_DAILY_LIMITS：发帖图片配额（2026-12-03 上线）。
     **单帖上限与每日上限都是按档的**（原图文/摄影集链路已于 2026-12-16 移除）。
     真实 enforcement 在服务端 RPC 与数据库约束，
     本表是展示副本；改这里必须同步 `PLATFORM_IMAGE_CEILING` 与迁移。
   - PLAN_BIRTHDAY_GIFTS：生日礼（2026-12-03 上线，人工履约）。
     这里只放**用户可见的礼品名**；发放台账在 user_birthday_gifts 表。
   - PLAN_LOTTERY_PITY_THRESHOLDS：抽奖保底门槛，口径对齐 get_my_lottery_pity_status：
     按「连续未中奖场次」累计、中奖清零、达标后兑保底礼；Free 不计保底（null）。
     真实阈值以数据库 RPC 为准，此处为展示口径，改动需与 PityIslandCard 阈值文案同步核对。 */
export const PLAN_AI_TOKEN_LIMITS = {
  free: 50000,
  pro: 1000000,
  /* 2026-12-03：Max 2.5M→3M、Ultra 5M→6M —— 让 1×/3×/6× 成为干净阶梯。
     实测线上最重的一天只用 125,315 token（P50 仅 1,342），
     所以加量在当下成本接近 0；改这里必须同步 ai_quota_config（迁移 2026120301）。 */
  max: 3000000,
  ultra: 6000000,
};

/* 档位横向对比的基准档：**最低付费档**。Pro = 100%、Max = 250%…
   （free 无 token 额度 ⇒ '—'，不参与百分比）

   ⚠️ 2026-11-24（plans/046）：尺子从 `'plus'` 换成 `'pro'` —— Plus 并入 Pro 后，
   Pro 成了最低付费档。**绝对 token 数一个没动**，只是分母换了：
   free 13% → 5%、Pro 250% → 100%、Max 625% → 250%、Ultra 1250% → 500%。
   这是有意的展示变化，须写进更新说明（用户看到「额度变低了」，实际额度不变）。
   ⚠️ 2026-12-03：Max 提到 3M、Ultra 提到 6M ⇒ Max 300%、Ultra 600%。
   订阅卡不再印百分比，改印倍数（`PLAN_AI_QUOTA_MULTIPLES`：1×/3×/6×）；
   百分比只剩 AI 页那把尺子在用。 */
export const PLAN_AI_TOKEN_BASELINE_TIER = 'pro';

export const PLAN_AI_TOKEN_PERCENTS = Object.fromEntries(
  Object.entries(PLAN_AI_TOKEN_LIMITS).map(([code, tokens]) => [
    code,
    tokens > 0
      ? `${Math.round((tokens / PLAN_AI_TOKEN_LIMITS[PLAN_AI_TOKEN_BASELINE_TIER]) * 100)}%`
      : '—',
  ]),
);

/**
 * 订阅卡上印的**倍数**（2026-12-03 起取代百分比）。
 *
 * 为什么不用百分比：`100%` 没有锚点，新用户读不出「100% 的什么」；
 * `3×` 自带基准（Pro = 1×），和 OpenAI 的「5× Plus usage」同一套说法。
 * 基准档不印倍数（写 1× 会读成「没有升级」），free 不参与。
 */
export const PLAN_AI_QUOTA_MULTIPLES = Object.fromEntries(
  Object.entries(PLAN_AI_TOKEN_LIMITS).map(([code, tokens]) => {
    const base = PLAN_AI_TOKEN_LIMITS[PLAN_AI_TOKEN_BASELINE_TIER];
    /* free 不参与倍数：0.05× 印出来是「0.1×」，读不懂也没有说服力。
       免费档的额度只由卡片那句「每日体验额度」承载。 */
    if (code === 'free' || !base || tokens <= 0) return [code, '—'];
    const ratio = tokens / base;
    return [code, `${Number.isInteger(ratio) ? ratio : ratio.toFixed(1)}×`];
  }),
);

/**
 * 「Pro = 100%」这把尺子上某档位的**数值**（Pro 100 / Max 250 / Ultra 500；
 * 2026-11-24 基准换成 Pro 前是 Plus 100 / Pro 250 / Max 625 / Ultra 1250）。
 *
 * 为什么需要它：`PLAN_AI_TOKEN_PERCENTS` 是给表格/卡片直接印的**字符串**（'250%'），
 * 而 AI 页要做「剩余 = 总额 − 已用」的运算，得拿到数值。2026-10-08 第二版口径把
 * AI 页的尺子也统一到这一把，于是 `utils/ai-quota-display.js` 依赖它。
 *
 * ⚠️ 刻意从 `PLAN_AI_TOKEN_PERCENTS` 反解、而不是重新除一遍 `PLAN_AI_TOKEN_LIMITS` ——
 *    两处各算一遍就等于又多了一份真源，改额度时必漏一处。百分比表是唯一真源。
 * ⚠️ 不能写成模块级常量去调 `normalizeSubscriptionPlanCode()`：那个函数依赖文件下方
 *    才初始化的 `PLAN_CODE_ALIASES`，在模块初始化期调用会踩 TDZ。故做成运行时函数。
 *
 * @returns {number|null} free / guest / 未知档位 ⇒ null（没有 token 额度或没有订阅）
 */
export function resolveTierQuotaPercent(tierCode) {
  const label = PLAN_AI_TOKEN_PERCENTS[normalizeSubscriptionPlanCode(tierCode)];
  if (!label || label === '—') return null;
  const value = Number.parseFloat(label);
  return Number.isFinite(value) ? value : null;
}

/* AI 积分消费倍率（超出额度后按量计费的折扣）。展示口径：
   真实值以 ai_quota_config.points_multiplier 为准（数据管理面板「AI 额度与计费」可调），
   改动需与面板当前值核对；口径同 PLAN_LOTTERY_PITY_THRESHOLDS（展示单源 vs DB 真值）。 */
export const PLAN_AI_POINT_MULTIPLIERS = {
  free: 1,
  pro: 0.9,
  max: 0.85,
  ultra: 0.8,
};

/* ⚠️ 2026-10-20：Coding 附加包整体下线（plans/030 §5）。
   删除的导出：CODING_PACKS / PACK_QUOTA_PERCENT_STEP / resolvePackQuotaPercent /
   formatPackQuotaPercent —— 连带删除 tests/unit/ai-coding-pack-bonus-parity.test.js
   （它锁的正是「本文件的 tokenBonus」与「EF 的 CODING_PLAN_BONUSES」两处一致，源已不存在）。

   为什么删（plans/030 §1）：一个 plan_code 同时承担两个正交职责 ——
   「每天多 N 万 token」的额度加成（加法）与「能不能用某些模型」的准入阶梯（比较）。
   两者共用同一标识符，导致 min_tier 出现两套合法值域、两个查找表、一个必须
   前后端逐字对齐的数值。现在准入收敛为 guest/free 两种，额度加成随包消失。

   DB 侧：subscription_plan_prices 的 coding-* 置 is_active=false（迁移 2026102003），
   行保留以留审计痕迹；购买 RPC 的 EXECUTE 已 revoke。
   若要恢复：优先从 git 历史取这段定义，而不是凭记忆重写。 */
/** 实验室（/lab）已于 2026-10-19 退场：PLAN_LAB_QUOTAS 展示口径同步删除；
 *  配额 enforcement（TIER_QUOTA_MAP，composables/useLabQuota.js）保留待博莱克 Work 接管。 */

export const PLAN_LOTTERY_PITY_THRESHOLDS = {
  free: null,
  pro: 18,
  max: 12,
  ultra: 8,
};

/* 联网搜索每日次数（展示副本）。真值在 ai_quota_config.web_search_daily_limit；
   EF 另有一份 WEB_SEARCH_DAILY_LIMIT_FALLBACKS，改这里必须两处一起改。 */
export const PLAN_WEB_SEARCH_LIMITS = {
  free: 10,
  pro: 60,
  max: 120,
  ultra: 240,
};

/* 发帖图片配额（2026-12-03）。普通帖与图文帖**共用**这两个表：
   按发帖图片张数分档（2026-12-03 按订阅档位）。
   日限的 enforcement 在服务端（发布时按本表校验并记 user_daily_image_usage）。 */
export const PLAN_IMAGE_POST_LIMITS = {
  free: 6,
  pro: 8,
  max: 12,
  ultra: 18,
};

export const PLAN_IMAGE_DAILY_LIMITS = {
  free: 6,
  pro: 16,
  max: 32,
  ultra: 64,
};

/** 平台绝对上限 = 最高档的单帖上限。DB CHECK 与纯函数截断都读它。 */
export const PLATFORM_IMAGE_CEILING = Math.max(...Object.values(PLAN_IMAGE_POST_LIMITS));

/* 生日礼（2026-12-03，人工履约）。只放用户可见的礼品名；
   台账在 user_birthday_gifts（谁 / 哪年 / 哪档 / 什么礼 / 是否已发）。 */
export const PLAN_BIRTHDAY_GIFTS = {
  free: '',
  pro: '吉祥物',
  max: 'BOH 礼品券',
  ultra: '星巴克咖啡券',
};

const PLAN_CODE_ALIASES = {
  /* ⚠️ 历史档位（2026-11-24 合并，plans/046）：Plus 已并入 Pro。
     保留这条别名的**唯一目的**是让历史台账行（`points_cost = 8`）继续原样可用 ——
     库里那 32 行 `plan_code='plus'` 不回填，审计上仍然看得见「当初花 8 积分买的 Plus」。
     删除它会让这 23 个活跃用户当场掉成 free。 */
  plus: 'pro',
  'boh-ai-plus': 'pro',
  'boh-plus': 'pro',
  'boh-pro': 'pro',
  'boh-max': 'max',
  'boh-ultra': 'ultra',
};

export function normalizeSubscriptionPlanCode(planCode = '') {
  const normalized = String(planCode || '')
    .trim()
    .toLowerCase();
  return PLAN_CODE_ALIASES[normalized] || normalized;
}

/** 只读快照，供单测断言「别名表没有残留指向 plus 的键」（plans/046 P1 守卫）。 */
export const PLAN_CODE_ALIASES_FOR_TEST = Object.freeze({ ...PLAN_CODE_ALIASES });

/**
 * 档位序号（越小越低）。未知档位/空值一律 -1 —— 与历史上 `TIER_RANK[x] ?? -1` 的
 * 语义一致，调用方据此判断「这不是一个能比较的档」。
 */
export function tierRank(planCode) {
  return TIER_ORDER.indexOf(normalizeSubscriptionPlanCode(planCode));
}

/** 下一档；已在最高档或无法识别的档位返回 null（原 `NEXT_TIER_MAP[tier]` 语义）。 */
export function nextTier(planCode) {
  const idx = tierRank(planCode);
  if (idx < 0 || idx >= TIER_ORDER.length - 1) return null;
  return TIER_ORDER[idx + 1];
}

/**
 * 单帖图片上限 / 每日图片上限。
 * 未知档位（guest、空值）一律回落 free —— 与 `resolveUserTier` 的兜底同向。
 * 服务端另有一份 SQL 实现（`image_quota_for_tier`），两处由单测锁同值。
 */
export function imagePostLimitFor(planCode) {
  const code = normalizeSubscriptionPlanCode(planCode);
  return PLAN_IMAGE_POST_LIMITS[code] ?? PLAN_IMAGE_POST_LIMITS.free;
}

export function imageDailyLimitFor(planCode) {
  const code = normalizeSubscriptionPlanCode(planCode);
  return PLAN_IMAGE_DAILY_LIMITS[code] ?? PLAN_IMAGE_DAILY_LIMITS.free;
}

export function isSubscriptionRecordActive(record, nowTs = Date.now()) {
  if (
    !record ||
    String(record.status || '')
      .trim()
      .toLowerCase() !== 'active'
  )
    return false;
  const expiresTs = Date.parse(record.expiresAt || record.expires_at || '');
  return Number.isFinite(expiresTs) && expiresTs > nowTs;
}

// 决定权益是否生效：active 或 trial（未过期）均发放完整权益
export function isSubscriptionRecordGrantingBenefits(record, nowTs = Date.now()) {
  if (!record) return false;
  const status = String(record.status || '')
    .trim()
    .toLowerCase();
  if (status !== 'active' && status !== 'trial') return false;
  const expiresTs = Date.parse(record.expiresAt || record.expires_at || '');
  return Number.isFinite(expiresTs) && expiresTs > nowTs;
}

export function resolveCloudBenefitFromPlanCodes(planCodes = []) {
  let matchedPlanCode = '';
  let cloudStorageLimitBytes = DEFAULT_CLOUD_STORAGE_LIMIT_BYTES;

  planCodes.forEach((rawCode) => {
    const planCode = normalizeSubscriptionPlanCode(rawCode);
    const planLimit = Number(PLAN_CLOUD_STORAGE_LIMIT_BYTES[planCode] || 0);
    if (planLimit > cloudStorageLimitBytes) {
      matchedPlanCode = planCode;
      cloudStorageLimitBytes = planLimit;
    }
  });

  return {
    planCode: matchedPlanCode,
    planName: matchedPlanCode ? PLAN_DISPLAY_NAMES[matchedPlanCode] || matchedPlanCode : '默认额度',
    cloudStorageLimitBytes,
  };
}

export function resolveCloudBenefitFromSubscriptions(subscriptions = [], nowTs = Date.now()) {
  const activePlanCodes = (Array.isArray(subscriptions) ? subscriptions : [])
    .filter((record) => isSubscriptionRecordGrantingBenefits(record, nowTs))
    .map((record) => record.planCode || record.plan_code);

  return resolveCloudBenefitFromPlanCodes(activePlanCodes);
}

/* 昵称配色（2026-12-03 定稿）：Pro 淡蓝**静态** / Max 金 / Ultra 彩虹。
   银名随 Max 之外的那一版方案一起退场（`.nickname-silver` 已无消费者）。
   层级意图：越高的档越「有动静」—— 蓝是安静的，金有微光，彩虹在流动。 */
export const TIER_NICKNAME_COLORS = {
  free: '',
  pro: 'nickname-blue-soft',
  max: 'nickname-gold',
  ultra: 'nickname-rainbow',
};

export function resolveNicknameTierClass(planCode) {
  const code = normalizeSubscriptionPlanCode(planCode);
  return TIER_NICKNAME_COLORS[code] || '';
}

export function resolveHighestTierCode(subscriptions = [], nowTs = Date.now()) {
  let best = '';
  let bestIdx = -1;
  (Array.isArray(subscriptions) ? subscriptions : []).forEach((record) => {
    const code = normalizeSubscriptionPlanCode(record.planCode || record.plan_code);
    const idx = tierRank(code);
    if (code && idx > bestIdx && isSubscriptionRecordGrantingBenefits(record, nowTs)) {
      bestIdx = idx;
      best = code;
    }
  });
  return best;
}
