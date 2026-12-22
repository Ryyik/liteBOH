import { FORUM_TAG_OPTIONS } from '@/views/Forum/forum-config.js';

// profiles 里「列级 UPDATE 被刻意收窄」的敏感列 —— 只能经 SECURITY DEFINER RPC
// `admin_update_user_profile` 写入。
// 依据：supabase/migrations/2026090803_security_hardening.sql:68-84 的列级白名单
// 有意排除了它们。⚠️ 不要改成「补 GRANT 让直更通过」：实测补 update(role) 之后，
// 普通用户可借 profiles_update_self（qual 仅 auth.uid() = id）把自己改成 admin。
export const PROFILE_ADMIN_RPC_FIELDS = [
  'role',
  'points',
  'experience',
  'tags',
  'hide_online_status',
];

// profiles 没有表级 SELECT（列级收窄：shipping_* / pushplus_token 按 H-1 收回），
// 所以保存后的回读必须给显式列 —— `.select()` 无参等于 RETURNING *，会 42501。
// 依据：supabase/migrations/2026070802_fix_high_security_issues.sql。
export const PROFILE_SAVE_SELECT_COLUMNS = [
  'id',
  'username',
  'role',
  'points',
  'experience',
  'join_date',
  'bio',
  'avatar_url',
  'avatar_frame_url',
  'tags',
  'hide_online_status',
  'is_banned',
  'is_muted',
  'birth_month',
  'birth_day',
].join(', ');

export const TAB_WRITABLE_FIELDS = {
  // ⚠️ 邮箱不在此列表：email 属于 auth.users，profiles 表根本没有 email 列
  //    （后台展示的邮箱是 admin_list_users_with_sensitive RPC 补的，只读）。
  //    放进来会让「编辑用户」每次都 400 column "email" does not exist。
  users: [
    'username',
    'role',
    'points',
    'experience',
    'join_date',
    // 收货三件套：UPDATE 对 authenticated 开放，但 **SELECT 已按 H-1 收回**
    // （2026070802），所以只能写不能读；列表展示走 admin_list_users_with_sensitive。
    // 2026-11-11 更正：旧注释写的「SELECT/UPDATE 均开放」是错的，那次只验了 UPDATE。
    'shipping_recipient',
    'shipping_phone',
    'shipping_address',
    'bio',
    'avatar_url',
    'tags',
    'birth_month',
    'birth_day',
    'is_boh_creator',
    'creator_platform_ids',
    'creator_platform_visibility',
    'creator_platform_order',
    'showcase_post_ids',
    'profile_background_url',
    'profile_background_public_id',
    'hide_online_status',
    'hide_follow_data',
  ],
  points: ['role', 'points', 'experience', 'join_date'],
  subscriptions: [
    'user_id',
    'plan_code',
    'plan_name',
    'billing_cycle',
    'points_cost',
    'duration_months',
    'started_at',
    'expires_at',
    'status',
    'metadata',
    'updated_at',
  ],
  gifts: [
    'user_id',
    'gift_no',
    'gift_content',
    'gift_price',
    'gift_points',
    'gift_image',
    'gift_status',
    'is_active',
    'address_id',
    'completed_at',
    'updated_at',
  ],
  addresses: [
    'user_id',
    'recipient',
    'phone',
    'region',
    'detail',
    'tag',
    'is_default',
    'updated_at',
  ],
  forum: [
    'content',
    'author_id',
    'author_username',
    'status',
    'tag',
    'cover_image_url',
    'location_name',
    'updated_at',
  ],
  ads: [
    'title',
    'placement',
    'status',
    'image_url',
    'link_url',
    'card_size',
    'card_height_landscape',
    'card_height_portrait',
    'sort_order',
    'feed_interval',
    'updated_at',
  ],
  forumCards: [
    'label',
    'kind',
    'hero_id',
    'status',
    'priority',
    'starts_at',
    'ends_at',
    'version',
    'updated_at',
  ],
  coreMemories: [
    'title',
    'content',
    'category',
    'tags',
    'priority',
    'source_label',
    'source_url',
    'status',
    'updated_by',
  ],
  // AI 沉淀记忆：管理员唯一可写动作是 status（归档/恢复）；内容/归属/置信度都保持原样
  aiMemories: ['status'],
  // 论坛事实卡：同口径；updated_by 随归档/恢复动作留痕（列允许 NULL）
  forumMemories: ['status', 'updated_by'],
  bolekModels: [
    'mode_id',
    'display_name',
    'tagline',
    'description',
    'provider',
    'provider_label',
    'model_id',
    'api_url',
    'capability',
    'icon',
    'temperature',
    'top_p',
    'frequency_penalty',
    'max_tokens',
    'quota_multiplier',
    'min_tier',
    'status',
    'sort_order',
    'notes',
    'created_by',
    'updated_by',
  ],
  lotteries: [
    'title',
    'description',
    'prize_title',
    'prize_description',
    'pity_reward_title',
    'pity_reward_description',
    /* 保底溢出礼（2026-11-14）：DB 的 `lotteries_pity_reward_config_check` 要求
       `pity_mode='eligible'` 时 `pity_overflow_reward_title` **非空** —— 白名单里没有它，
       这一档就永远建不出来（表现为保存时抛一条数据库约束错误）。
       description 允许为空，但一并列在这里，避免「能改标题不能改说明」。 */
    'pity_overflow_reward_title',
    'pity_overflow_reward_description',
    'cover_image_url',
    'status',
    'is_community_visible',
    'is_home_visible',
    'enforce_account_age_check',
    'max_entries',
    'winner_count',
    'pity_mode',
    'entry_deadline_at',
    'draw_at',
    'fulfillment_status',
    'created_by',
    'updated_by',
  ],
  news: ['id', 'category', 'title', 'excerpt', 'content', 'date', 'author', 'image'],
  activities: ['id', 'title', 'date', 'image', 'description'],
  postReward: [
    'title',
    'start_at',
    'end_at',
    'points_per_post',
    'daily_limit',
    'monthly_limit',
    'status',
  ],
  products: [
    'id',
    'title',
    'category',
    'description',
    'points_cost',
    'stock',
    'image',
    'specifications',
    'is_active',
    'is_purchasable',
    'payment_mode',
    'rmb_price',
    // 商城展示顺序（2026-11-01）：让运营能直接在后台把某件商品提前，
    // 不必开 SQL —— 前台 stores/products.ts 读的就是这一列
    'sort_order',
    // 卡片形态档位（2026-11-10，迁移 2026111003 已执行）：
    // small 两列 / banner 一行一个 / large 通栏大图。
    // 选项真源在 @/config/product-card-layout.js，这里只重导出，别另写一份字面量。
    'card_layout',
  ],
  shopOrders: ['status', 'updated_at'],
  bohCreatorShows: [
    // author_id 是 NOT NULL；DB 触发器还要求它指向已认证创作者（is_boh_creator）。
    'author_id',
    'title',
    'description',
    'video_url',
    'creator_platform',
    'creator_platform_id',
    'updated_at',
  ],
  campaigns: [
    'slug',
    'title',
    'description',
    'stage',
    'signup_start_at',
    'signup_end_at',
    'start_at',
    'end_at',
    'config',
  ],
  campaignEntries: ['status'],
  campaignRewards: ['status'],
  // 年度特刊抽奖台账：只允许改发放状态与备注；奖品/中奖人/订阅记录由 RPC 写入
  newYearLotteryDraws: ['fulfillment_status', 'note'],
};

export const NEWS_CATEGORY_OPTIONS = [
  { value: 'event', label: '活动公告（event）' },
  { value: 'update', label: '功能更新（update）' },
  { value: 'community', label: '社区动态（community）' },
  { value: 'announce', label: '站内公告（announce）' },
];

export const NEWS_CATEGORY_VALUES = NEWS_CATEGORY_OPTIONS.map((item) => item.value);

export const USER_ROLE_OPTIONS = [
  { value: 'user', label: '普通用户（user）' },
  { value: 'admin', label: '管理员（admin）' },
  { value: 'moderator', label: '版主（moderator）' },
];

export const FORUM_STATUS_OPTIONS = [
  { value: 'approved', label: '已通过（approved）' },
  { value: 'limited', label: '仅作者可见（limited）' },
  { value: 'rejected', label: '已拒绝（rejected）' },
];

export const LOTTERY_PITY_MODE_OPTIONS = [
  { value: 'none', label: '不计入失败，不兑现保底' },
  { value: 'count_only', label: '仅计入失败，不兑现保底' },
  { value: 'eligible', label: '计入失败，并兑现 1 个保底名额' },
];

export const PRODUCT_CATEGORY_OPTIONS = [
  { value: 'BOH Bag', label: 'BOH Bag' },
  { value: 'BOH 装饰', label: 'BOH 装饰' },
  { value: 'BOH 虚拟', label: 'BOH 虚拟' },
  { value: 'BOH 定制', label: 'BOH 定制' },
];

/* 2026-11-24（plans/046）：Plus 已并入 Pro，四档制 ⇒ 下拉去掉 Plus。
   ⚠️ 库里历史行仍可能有 `plan_code='plus'`（刻意不回填，保留成交价台账）。
   下拉不重新提供 Plus；通用 select 校验只放行「未修改的历史原值」，
   一旦改过仍必须选当前四档，避免保存其他字段时被已下架选项拦住。 */
export const SUBSCRIPTION_PLAN_OPTIONS = [
  { value: 'free', label: 'Standard' },
  { value: 'pro', label: 'Pro' },
  { value: 'max', label: 'Max' },
  { value: 'ultra', label: 'Ultra' },
];

export const SUBSCRIPTION_PLAN_NAMES = SUBSCRIPTION_PLAN_OPTIONS.reduce((map, item) => {
  map[item.value] = item.label;
  return map;
}, {});

export const SUBSCRIPTION_BILLING_OPTIONS = [
  { value: 'monthly', label: '月付（monthly）' },
  { value: 'yearly', label: '年付（yearly）' },
];

export const SUBSCRIPTION_STATUS_OPTIONS = [
  { value: 'active', label: '生效中（active）' },
  { value: 'expired', label: '已到期（expired）' },
  { value: 'cancelled', label: '已取消（cancelled）' },
];

export const CORE_MEMORY_CATEGORY_OPTIONS = [
  { value: 'community_overview', label: '社区概况' },
  { value: 'member_profile', label: '成员档案' },
  { value: 'timeline', label: '发展大事记' },
  { value: 'culture', label: '社区文化与梗' },
  { value: 'site_fact', label: '站点事实' },
  { value: 'rule', label: '规则原则' },
  { value: 'general', label: '通用事实' },
];

export const CORE_MEMORY_STATUS_OPTIONS = [
  { value: 'active', label: '生效中（active）' },
  { value: 'archived', label: '已归档（archived）' },
];

export const BOLEK_MODEL_PROVIDER_OPTIONS = [
  { value: 'siliconflow', label: 'SiliconFlow' },
  { value: 'zhipu', label: '智谱 AI' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'modelscope', label: '魔搭 ModelScope' },
  { value: 'custom', label: '自定义兼容接口' },
];

export const FREEMODEL_PROVIDER_OPTIONS = [
  { value: 'siliconflow', label: 'SiliconFlow' },
  { value: 'zhipu', label: '智谱 AI' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'modelscope', label: '魔搭 ModelScope' },
  { value: 'custom', label: '自定义' },
];

export const BOLEK_MODEL_CAPABILITY_OPTIONS = [
  { value: 'chat', label: '聊天（chat）' },
  { value: 'multimodal', label: '多模态（multimodal）' },
  { value: 'plan', label: '规划（plan）' },
  { value: 'agent', label: 'Agent（agent）' },
];

export const BOLEK_MODEL_STATUS_OPTIONS = [
  { value: 'active', label: '启用（active）' },
  { value: 'disabled', label: '停用（disabled）' },
];

/* 2026-10-20（plans/030 §3.4）：档位门槛已收敛为**两种实际语义** ——
   guest = 游客也能用（只有 GLM4），free 及以上 = 登录即可用。
   max/ultra 仍保留在合法值域里（DB 约束同款），但当前**没有任何行在用**：
   若把某行设成它们，游客与免费用户都会被 EF 拦掉，等于把该模型变成付费专属。
   ⚠️ 改这里的词表要同步迁移 2026102003 的 check 约束，否则后台能选到 DB 会拒绝的值。
   ⚠️ 2026-11-24（plans/046）：`plus` 从词表移除（已并入 pro）。DB 的 CHECK 仍允许它
      （历史零行在用，收紧约束属对外变更，plans/046 §P2 第 6 条明确不动）。
      ⇒ 这里少一个值不会与 DB 冲突：DB 允许的是超集，后台只提供子集。 */
export const BOLEK_MODEL_MIN_TIER_OPTIONS = [
  { value: 'guest', label: '游客可用（guest）' },
  { value: 'free', label: '登录可用（free）' },
  { value: 'pro', label: 'Pro 专属' },
  { value: 'max', label: 'Max 专属' },
  { value: 'ultra', label: 'Ultra 专属' },
];

/* 图标只影响列表里的 LeadingIcon，与模式语义无关 —— 括号里原本写的是
   已退场的模式名（Fast/Pro/多模态/Plan/Agent），容易被读成"这个图标配那个模式"。 */
export const BOLEK_MODEL_ICON_OPTIONS = [
  { value: 'zap', label: '闪电' },
  { value: 'sparkles', label: '星光' },
  { value: 'image', label: '图像' },
  { value: 'list-checks', label: '清单' },
  { value: 'users', label: '协作' },
];

export const LOTTERY_STATUS_OPTIONS = [
  { value: 'draft', label: '草稿（draft）' },
  { value: 'open', label: '报名中（open）' },
  { value: 'drawn', label: '已开奖（drawn）' },
  { value: 'closed', label: '已关闭（closed）' },
];

export const POST_REWARD_STATUS_OPTIONS = [
  { value: 'active', label: '启用（active）' },
  { value: 'inactive', label: '停用（inactive）' },
];

/* 两个可见性开关是**互相独立**的两列，别共用一个选项表（2026-11-16）：
   原来 `is_home_visible` 复用这里的「显示在社区抽奖页 / 不在社区抽奖页显示」，
   下拉里写着「社区」、实际控制的是首页 —— 运营照着字面选，选完发现首页没变。
   文案按各自真实作用域写死。 */
export const LOTTERY_COMMUNITY_VISIBLE_OPTIONS = [
  { value: true, label: '显示（周边 → 抽奖页能看见）' },
  { value: false, label: '隐藏（前台任何位置都不出现）' },
];

export const LOTTERY_HOME_VISIBLE_OPTIONS = [
  { value: true, label: '显示（进首页那一块）' },
  { value: false, label: '不显示（只在抽奖页）' },
];

export const LOTTERY_FULFILLMENT_STATUS_OPTIONS = [
  { value: 'pending_contact', label: '待联系（pending_contact）' },
  { value: 'confirmed', label: '已确认（confirmed）' },
  { value: 'fulfilled', label: '已发放（fulfilled）' },
  { value: 'voided', label: '已作废（voided）' },
];

// 商品支付模式
export const PRODUCT_PAYMENT_MODE_OPTIONS = [
  // 与 DB CHECK / 商城端一致（points_only / rmb_only / combined）；
  // 这里曾是 points / rmb / mixed，保存商品必 400。
  { value: 'points_only', label: '纯积分（points_only）' },
  { value: 'rmb_only', label: '纯人民币（rmb_only）' },
  { value: 'combined', label: '积分+人民币（combined）' },
];

// 商城订单状态
// 单一真源 = DB CHECK shop_points_orders_status_check（2026-11-02 收敛为四态）：
//   preparing 准备中 / shipped 已发货 / completed 完成 / cancelled 取消
export const ORDER_STATUS_OPTIONS = [
  { value: 'preparing', label: '准备中（preparing）' },
  { value: 'shipped', label: '已发货（shipped）' },
  { value: 'completed', label: '完成（completed）' },
  { value: 'cancelled', label: '取消（cancelled）' },
];

// 订单联系类型
export const ORDER_CONTACT_TYPE_OPTIONS = [
  // 单一真源 = DB CHECK shop_points_orders_contact_type_check：qq / vx / profile。
  // 2026-11-02 补 profile：结算改成「资料即收货信息」后下单写的是 contact_type='profile'，
  // 而这里只有两档 ⇒ 这些订单在后台编辑抽屉里下拉显示空白，另存还会被判成无效值。
  { value: 'qq', label: 'QQ' },
  { value: 'vx', label: '微信' },
  { value: 'profile', label: '资料（收货信息）' },
];

// 生日祝福状态
// 论坛帖子标签
// 单一真源：论坛标签以 Forum 的 FORUM_TAG_OPTIONS 为准（server/activity/daily/question）。
// 这里曾维护过一份 share/question/discussion/guide/news 的副本，与 DB CHECK 和论坛端
// 全不一致 —— 在后台选任何标签保存都会 400。posts.tag 是 NOT NULL（默认 daily），
// 所以不提供「无标签」空值选项。
export const FORUM_POST_TAG_OPTIONS = FORUM_TAG_OPTIONS;

// 布尔展示选项
export const BOOLEAN_DISPLAY_OPTIONS = [
  { value: true, label: '是' },
  { value: false, label: '否' },
];

// ========== 活动平台化（BETA 6 P1-3）==========
export const CAMPAIGN_STAGE_OPTIONS = [
  { value: 'draft', label: '草稿（draft）' },
  { value: 'signup', label: '报名中（signup）' },
  { value: 'submission', label: '投稿中（submission）' },
  { value: 'judging', label: '评审中（judging）' },
  { value: 'result', label: '结果公示（result）' },
  { value: 'fulfilled', label: '已完结（fulfilled）' },
];

export const CAMPAIGN_REWARD_STATUS_OPTIONS = [
  { value: 'granted', label: '已发放（granted）' },
  { value: 'fulfilled', label: '已履约（fulfilled）' },
  { value: 'cancelled', label: '已取消（cancelled）' },
];

export const CAMPAIGN_ENTRY_KIND_OPTIONS = [
  { value: 'signup', label: '报名（signup）' },
  { value: 'submission', label: '投稿（submission）' },
];

export const CAMPAIGN_ENTRY_STATUS_OPTIONS = [
  { value: 'pending', label: '待审核（pending）' },
  { value: 'approved', label: '已通过（approved）' },
  { value: 'rejected', label: '已拒绝（rejected）' },
];

export const CAMPAIGN_REWARD_TYPE_OPTIONS = [
  { value: 'points', label: '积分（points）' },
  { value: 'lottery_ticket', label: '抽奖券（lottery_ticket）' },
  { value: 'shop_coupon', label: '商城券（shop_coupon）' },
  { value: 'custom', label: '自定义（custom）' },
];

/* 2026 年度特刊 · 结算页新年抽奖台账（2026122202_new_year_lottery.sql） */
export const NEW_YEAR_LOTTERY_PRIZE_OPTIONS = [
  { value: 'max_subscription', label: 'Max 订阅（1 个月）' },
  { value: 'luckin_coffee', label: '瑞幸咖啡券' },
  { value: 'mystery_gift', label: '神秘随机礼物（新年公布）' },
];

export const NEW_YEAR_LOTTERY_STATUS_OPTIONS = [
  { value: 'pending', label: '待发放（pending）' },
  { value: 'fulfilled', label: '已发放（fulfilled）' },
  { value: 'cancelled', label: '已取消（cancelled）' },
];

/* 商品卡片形态选项：真源在 @/config/product-card-layout.js，此处只对后台表单重导出 */
export { PRODUCT_CARD_LAYOUT_OPTIONS } from '@/config/product-card-layout.js';
