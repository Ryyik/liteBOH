import {
  Gauge,
  Settings,
  Users,
  FileText,
  Flag,
  Sparkles,
  Gift,
  Store,
  Layout,
  MessageCircle,
  Megaphone,
  Activity,
  Palette,
  DoorOpen,
  Pencil,
  TreePine,
} from 'lucide-vue-next';

export const tabs = [
  { id: 'users', label: '用户管理', icon: '👤', module: 'users' },
  { id: 'points', label: '积分管理', icon: '⭐', module: 'users' },
  { id: 'points-grant', label: '积分发放', icon: '🎁', module: 'users', type: 'page' },
  { id: 'pointsTransactions', label: '积分流水', icon: '📋', module: 'users' },
  { id: 'subscriptions', label: '订阅管理', icon: '💎', module: 'users' },
  { id: 'subscriptions-grant', label: '订阅发放', icon: '💳', module: 'users', type: 'page' },
  { id: 'anniversaryClaims', label: '周年领取', icon: '🎈', module: 'users' },
  // 履约台（2026-11-21）：商城订单 / 抽奖自动单 / 赠礼合并成一条“待寄出→已寄出→已送达”
  // 的队列。原「礼物管理」「商城订单」表格保留为原表入口，不删除历史深链。
  { id: 'fulfillment', label: '履约台', icon: '📮', module: 'gifts', type: 'page' },
  { id: 'gifts', label: '礼物管理', icon: '📦', module: 'gifts' },
  { id: 'addresses', label: '地址管理', icon: '📍', module: 'gifts' },
  { id: 'shopOrders', label: '商城订单', icon: '🛒', module: 'shop' },
  { id: 'products', label: '商品管理', icon: '🎁', module: 'shop' },
  { id: 'forum', label: '论坛帖子', icon: '💬', module: 'community' },
  { id: 'ads', label: '广告管理', icon: '📢', module: 'community' },
  { id: 'forumCards', label: '论坛卡片', icon: '🎄', module: 'community' },
  { id: 'forumWeeklyCheckins', label: '每周签到', icon: '📅', module: 'community' },
  { id: 'forumPostImages', label: '图片审核', icon: '🖼️', module: 'community' },
  { id: 'forumPostReports', label: '举报明细', icon: '🚩', module: 'community' },
  // 'blockWallItems'（方块墙）tab 已随功能退场删除（2026-10-19，表 drop 见 2026101904 迁移）
  { id: 'news', label: '新闻管理', icon: '📰', module: 'operations' },
  { id: 'activities', label: '活动管理', icon: '🎉', module: 'operations' },
  { id: 'postReward', label: '发帖有奖', icon: '🎁', module: 'operations' },
  { id: 'coreMemories', label: '官方事实', icon: '📚', module: 'operations' },
  // 博莱克对话「自动记忆沉淀」的表（boh_ai_shared_memories，用户维度）此前只有
  // 用户空间 /user-space/shared-memories 能看自己的，管理员在面板里完全不可见（2026-10-18）。
  { id: 'aiMemories', label: 'AI 沉淀记忆', icon: '🧠', module: 'ai-config' },
  // 凌晨 pg_cron 从公开帖抽的事实卡（boh_ai_forum_memories，boh-ai-forum-memory 产出）
  { id: 'forumMemories', label: '论坛事实卡', icon: '🗂️', module: 'ai-config' },
  { id: 'bohCreatorShows', label: '创作者展示', icon: '🎬', module: 'operations' },
  { id: 'campaigns', label: '活动平台', icon: '🎪', module: 'operations' },
  { id: 'campaignEntries', label: '活动报名明细', icon: '🧾', module: 'operations' },
  { id: 'campaignRewards', label: '活动发放台账', icon: '🏅', module: 'operations' },
  // 'posterRequests'（海报申请）已按 §13.9 下线（2026-11-14）：前端无写入点，删了不影响任何用户路径。
  { id: 'reportedPosts', label: '举报下架', icon: '🚩', module: 'moderation' },
  { id: 'reviewPosts', label: '已拒绝帖子', icon: '🧾', module: 'moderation' },
  { id: 'reviewComments', label: '已拒绝评论', icon: '🗨️', module: 'moderation' },
  { id: 'moderationLogs', label: '审核日志', icon: '📝', module: 'moderation' },
  { id: 'notifications', label: '通知管理', icon: '🔔', module: 'moderation' },
  { id: 'lotteries', label: '抽奖管理', icon: '🎲', module: 'lottery' },
  // 代报名（帮人报名）：报名名单此前只读，客服遇到「用户报名按钮报错」时无补救手段。
  // 走 admin_join_lottery RPC 而不是直接插表，见该迁移顶部说明。
  { id: 'lottery-join-grant', label: '帮人报名', icon: '🙋', module: 'lottery', type: 'page' },
  { id: 'lotteryFulfillments', label: '履约与通知', icon: '📦', module: 'lottery' },
  { id: 'lotteryEntries', label: '报名明细', icon: '🧾', module: 'lottery' },
  { id: 'lotteryAuditLogs', label: '运行审计', icon: '📜', module: 'lottery' },
  // 抽奖诊断（§13.9「要新增的 2 页」之一）：表定义与查询配置早就在 tables.js /
  // query-config.js / TABS_ACTIONS 里，唯独漏了页签条目 ⇒ 数据一直只能在库里看。
  // 四个诊断面各自成页签，共用统一列表骨架，不建新组件。
  { id: 'lotteryJoinAttempts', label: '报名尝试', icon: '🚦', module: 'lottery' },
  { id: 'lotteryDrawLogs', label: '开奖日志', icon: '🎯', module: 'lottery' },
  { id: 'lotteryFailureStats', label: '失败统计', icon: '📉', module: 'lottery' },
  { id: 'lotteryNotificationJobs', label: '通知作业', icon: '✉️', module: 'lottery' },
  { id: 'pity-grant', label: '保底中心', icon: '🛡️', module: 'lottery', type: 'page' },
  { id: 'newYearLotteryDraws', label: '年度抽奖台账', icon: '🎁', module: 'lottery' },
  // 合并页：原「API Key」+「免费模型库」两个 tab 合成一个（左栏平台、右栏密钥与模型）
  { id: 'keys-models', label: '密钥与模型', icon: '🔑', module: 'ai-config', type: 'page' },
  // 以下两个 id 保留定义仅为兼容旧深链（?tab=api-keys / freemodels 仍要能取到 label）。
  // 它们已不在 ai-config 的 tabIds 里，不再作为独立页面显示。
  {
    id: 'api-keys',
    label: 'API Key（已并入密钥与模型）',
    icon: '🔑',
    module: 'ai-config',
    type: 'page',
  },
  {
    id: 'freemodels',
    label: '免费模型库（已并入密钥与模型）',
    icon: '🆓',
    module: 'ai-config',
    type: 'page',
  },
  { id: 'bolekModels', label: '博莱克模型', icon: '🤖', module: 'ai-config', type: 'table' },
  { id: 'ai-quota', label: 'AI 额度', icon: '📊', module: 'ai-config', type: 'page' },
  { id: 'moderation-model', label: '审核模型', icon: '🛡️', module: 'ai-config', type: 'page' },
  { id: 'lab-ai-model', label: '实验室模型', icon: '🧪', module: 'ai-config', type: 'page' },
  { id: 'aiWebSearchLog', label: '联网搜索日志', icon: '🔍', module: 'logs' },
  { id: 'apiKeyAuditLogs', label: 'Key审计日志', icon: '📜', module: 'logs' },
  { id: 'labUsageRecords', label: '实验室用量', icon: '🧪', module: 'logs' },
  // 'userFollows'（关注关系）/ 'userImpressions'（访客记录）已按 §13.9 主动下线（2026-11-14）。
  // 表保留、入口删除：删表不可回滚，删入口随时能加回来。
  { id: 'lotterySchedulerLogs', label: '抽奖调度', icon: '⚙️', module: 'logs' },
  { id: 'adminAuditLogs', label: '审计日志', icon: '🧾', module: 'logs' },
  { id: 'userDataExportJobs', label: '用户数据导出', icon: '📤', module: 'logs' },
];

export const tabModules = [
  {
    id: 'overview',
    label: '概览',
    icon: Gauge,
    section: 'overview',
    defaultTab: null,
    description: '站点运行总览',
  },
  {
    id: 'users',
    label: '用户',
    icon: Users,
    section: 'data',
    defaultTab: 'users',
    tabIds: [
      'users',
      'points',
      'points-grant',
      'pointsTransactions',
      'subscriptions',
      'subscriptions-grant',
      'anniversaryClaims',
    ],
    description: '账号、积分、订阅和领取记录',
  },
  {
    id: 'gifts',
    label: '订单与礼物',
    icon: Gift,
    section: 'data',
    // 默认落在履约台：日常要处理的是“哪些还没寄”，不是逐张表翻记录。
    defaultTab: 'fulfillment',
    tabIds: ['fulfillment', 'gifts', 'addresses'],
    description: '商城订单、抽奖奖品和赠礼的统一履约队列',
  },
  {
    id: 'shop',
    label: '商城',
    icon: Store,
    section: 'data',
    defaultTab: 'shopOrders',
    tabIds: ['shopOrders', 'products'],
    subPages: ['shop-console', 'shop-editor'],
    description: '商品、订单和商品编辑台',
  },
  {
    id: 'community',
    label: '社区',
    icon: MessageCircle,
    section: 'data',
    defaultTab: 'forum',
    tabIds: [
      'forum',
      'ads',
      'forumCards',
      'forumWeeklyCheckins',
      'forumPostImages',
      'forumPostReports',
    ],
    description: '论坛、签到、图片审核和举报',
  },
  {
    id: 'operations',
    label: '运营',
    icon: Megaphone,
    section: 'data',
    defaultTab: 'news',
    tabIds: [
      'news',
      'activities',
      'postReward',
      'coreMemories',
      'bohCreatorShows',
      'campaigns',
      'campaignEntries',
      'campaignRewards',
    ],
    // 资讯页内编辑（2026-11-10）：后台直接渲染前台资讯页，点标题/摘要/封面即改
    subPages: ['news-editor'],
    description: '新闻、活动、官方事实、创作者和生日运营',
  },
  {
    /* 商品编辑台（原「商城装修」，2026-11-21 更名）：独立页，左侧商品列表 +
       右侧表单，批量维护商品字段与主图。它不改前台页面布局，所以不再叫「装修」。 */
    id: 'shop-console',
    label: '商品编辑台',
    icon: Store,
    section: 'data',
    type: 'page',
    description: '用左侧商品列表 + 右侧表单批量编辑商品与主图',
  },
  {
    /* 商城页内编辑（2026-11-09；原「就地编辑」，2026-11-21 更名）：后台直接渲染
       前台商城页，点字段即改。与「商品编辑台」的分工：那边是表单批量维护，
       这边是在真实页面上单点微调（商品卡与抽奖卡都可改）。
       ⚠️ 必须登记进 tabModules + ROUTE_MAP —— 只建路由的话侧栏和命令面板都找不到，
       只能手敲地址。gate-console 当初就是这么漏的（见下面那条注释）。 */
    id: 'shop-editor',
    label: '商城页内编辑',
    icon: Pencil,
    section: 'data',
    type: 'page',
    description: '打开真实商城页，直接点改商品与抽奖卡的标题、图片、价格',
  },
  {
    /* 资讯页内编辑（2026-11-10；原「资讯编辑」，2026-11-21 更名）：与 shop-editor
       同构 —— 后台渲染前台资讯页，点标题 / 摘要 / 封面直接改。同样必须登记在这里 +
       ROUTE_MAP，否则侧栏与命令面板都找不到，只能手敲地址。 */
    id: 'news-editor',
    label: '资讯页内编辑',
    icon: Pencil,
    section: 'data',
    type: 'page',
    description: '打开真实资讯页，直接点改标题、摘要与封面',
  },
  {
    id: 'hero-console',
    label: '首页装修',
    icon: Layout,
    section: 'data',
    type: 'page',
    description: '可视化编辑首页英雄区，支持模板/预览/裁切/发布',
  },
  {
    // 开屏控制台（活动版入场浮层）。此前只建了路由 /admin/gate-console，
    // 没登记进 tabModules ⇒ 侧栏与命令面板里都找不到入口，只能手敲地址。
    // 与「首页装修」相邻：两者都是首页视觉的可视化编辑器，一个是英雄区、一个是入场浮层。
    id: 'gate-console',
    label: '开屏管理',
    icon: DoorOpen,
    section: 'data',
    type: 'page',
    description: '活动期开屏的文案、按钮落点与生效时间，保存即生效，不用发版',
  },
  {
    // 圣诞交换礼物（2026-11-23）：活动参数、名单与配对都在这里，不碰代码。
    // 与「开屏管理」相邻的理由：两者都是「限时活动、过期归档」的运营位。
    id: 'xmas-console',
    label: '圣诞活动',
    icon: TreePine,
    section: 'data',
    type: 'page',
    description: '报名时间、容量、首页曝光与配对结果，保存即生效',
  },
  {
    id: 'avatar-console',
    label: '头像框',
    icon: Palette,
    section: 'data',
    type: 'page',
    description: '上传 PNG、摆位并设定归属档位 / 限免 / 积分价后发布',
  },
  {
    id: 'moderation',
    label: '审核',
    icon: Flag,
    section: 'data',
    defaultTab: 'reportedPosts',
    tabIds: ['reportedPosts', 'reviewPosts', 'reviewComments', 'moderationLogs', 'notifications'],
    description: '举报、内容复核、审核日志和通知管理',
  },
  {
    id: 'lottery',
    label: '抽奖',
    icon: Gift,
    section: 'data',
    defaultTab: 'lotteries',
    tabIds: [
      'lotteries',
      'lottery-join-grant',
      'lotteryFulfillments',
      'lotteryEntries',
      'lotteryAuditLogs',
      'lotteryJoinAttempts',
      'lotteryDrawLogs',
      'lotteryFailureStats',
      'lotteryNotificationJobs',
      'pity-grant',
      'newYearLotteryDraws',
    ],
    description:
      '抽奖配置、代报名、履约与通知、报名明细、运行审计、抽奖诊断、年度抽奖台账和保底中心',
  },
  {
    id: 'ai-config',
    label: 'AI 配置',
    icon: Sparkles,
    section: 'data',
    defaultTab: 'keys-models',
    // aiMemories：AI 沉淀记忆是用户维度数据，归 AI 配置模块（admin-only）而非运营
    // forumMemories：凌晨 pg_cron 产出的论坛事实卡，同为 AI 数据面
    tabIds: [
      'keys-models',
      'bolekModels',
      'aiMemories',
      'forumMemories',
      'ai-quota',
      'moderation-model',
      'lab-ai-model',
    ],
    description: 'API Key、免费模型库、AI 沉淀记忆、论坛事实卡与各场景模型配置',
  },
  {
    id: 'logs',
    label: '日志监控',
    icon: Activity,
    section: 'data',
    defaultTab: 'aiWebSearchLog',
    tabIds: [
      'aiWebSearchLog',
      'apiKeyAuditLogs',
      'labUsageRecords',
      'lotterySchedulerLogs',
      'userDataExportJobs',
      'adminAuditLogs',
    ],
    description: 'AI搜索、Key审计、实验室与抽奖调度日志',
  },
  {
    id: 'system',
    label: '系统',
    icon: Settings,
    section: 'system',
    defaultTab: null,
    subNav: [
      { id: 'media', label: '媒体资源' },
      { id: 'settings', label: '网站设置' },
    ],
    description: '媒体资源与站点设置',
  },
];

export const TABS_ACTIONS = {
  // 2026-11-11 移除 'create'：profiles 只有 profiles_insert_self（with check auth.uid() = id），
  // 没有管理员 INSERT 分支 —— 补授权后实测仍是 `new row violates row-level security policy`；
  // 而且即便绕过，也只会造出没有 auth.users 的孤儿 profile（用户登不进来）。
  // 真要支持后台建号，得走 Edge Function（service_role + auth.admin.createUser）成对创建，
  // 不是加个按钮的事。见 docs/reports/2026-11/2026-11-11-数据管理面板功能可行性全量审查.md §2 P0-2。
  users: ['view', 'edit', 'delete', 'ban', 'mute'],
  points: ['view', 'edit'],
  pointsTransactions: ['view'],
  subscriptions: ['view', 'create', 'edit', 'delete'],
  'subscriptions-grant': ['view'],
  anniversaryClaims: ['view'],
  // page 型履约台：动作集只用于“能不能看到并推进”，写操作由页面内按钮控
  fulfillment: ['view', 'manage'],
  gifts: ['view', 'create', 'edit', 'delete'],
  addresses: ['view', 'create', 'edit', 'delete'],
  shopOrders: ['view', 'edit'],
  forum: ['view', 'create', 'edit', 'delete'],
  ads: ['view', 'create', 'edit', 'delete'],
  forumCards: ['view', 'create', 'edit', 'delete'],
  forumWeeklyCheckins: ['view'],
  forumPostImages: ['view'],
  forumPostReports: ['view'],
  news: ['view', 'create', 'edit', 'delete'],
  activities: ['view', 'create', 'edit', 'delete'],
  postReward: ['view', 'create', 'edit', 'delete'],
  products: ['view', 'create', 'edit', 'delete'],
  coreMemories: ['view', 'create', 'edit', 'delete'],
  bohCreatorShows: ['view', 'create', 'edit', 'delete'],
  campaigns: ['view', 'create', 'edit', 'delete'],
  // 报名/投稿明细开放删除：DB 侧 activity_entries_delete 政策本就含管理员分支
  // （删自己或管理员），此前只是 UI 没接——表现为报名记录只能改状态、无法清理。
  campaignEntries: ['view', 'edit', 'delete'],
  // 发放台账刻意不给删除（append-only 语义）：纠错走 status → cancelled，避免抹掉发放痕迹。
  campaignRewards: ['view', 'edit'],
  reportedPosts: ['view', 'moderate'],
  reviewPosts: ['view', 'moderate'],
  reviewComments: ['view', 'moderate'],
  moderationLogs: ['view'],
  notifications: ['view'],
  adminAuditLogs: ['view'],
  lotteries: ['view', 'create', 'edit', 'delete', 'close'],
  // page 型 tab：动作集只用于「能不能看到这一页」，写操作由页面内按钮自己控
  'lottery-join-grant': ['view'],
  lotteryFulfillments: ['view', 'manage'],
  lotteryEntries: ['view'],
  lotteryDrawLogs: ['view'],
  lotteryFailureStats: ['view'],
  lotterySchedulerLogs: ['view'],
  lotteryNotificationJobs: ['view'],
  lotteryJoinAttempts: ['view'],
  lotteryAuditLogs: ['view'],
  // 年度特刊抽奖台账：管理员人工发放瑞幸券/神秘礼物并标记状态
  newYearLotteryDraws: ['view', 'edit'],
  'keys-models': ['view', 'create', 'edit', 'delete'],
  'api-keys': ['view', 'create', 'edit', 'delete'],
  freemodels: ['view', 'create', 'edit', 'delete'],
  bolekModels: ['view', 'create', 'edit', 'delete'],
  // AI 沉淀记忆：管理员只能查看与归档/恢复（status），不能替用户改内容、不开放删除
  aiMemories: ['view', 'edit'],
  // 论坛事实卡：同口径 —— 查看与归档/恢复；补扫按钮由 canEdit 控制
  forumMemories: ['view', 'edit'],
  'ai-quota': ['view', 'edit'],
  aiWebSearchLog: ['view'],
  apiKeyAuditLogs: ['view'],
  'moderation-model': ['view', 'edit'],
  'lab-ai-model': ['view', 'edit'],
  labUsageRecords: ['view'],
  /* userFollows / userImpressions 的动作条目随页签一起下线（2026-11-14）：
     页签已从 tabs 移除，留着条目只会让「这张表还能做什么」有两份互相矛盾的说法。 */
  userDataExportJobs: ['view'],
};

export const TABS_KEEP_ID_ON_INSERT = new Set(['news', 'activities', 'products']);

export const ADMIN_PAGE_META = {
  overview: {
    eyebrow: 'Overview',
    title: '站点运行概览',
    description: '查看核心数据规模、异常诊断和最近活动。',
    icon: Gauge,
  },
  users: {
    eyebrow: 'Users',
    title: '用户管理',
    description: '管理用户账号、积分、订阅和礼物履约。',
    icon: Users,
  },
  gifts: {
    eyebrow: 'Fulfillment',
    title: '订单与礼物',
    description: '商城订单、抽奖奖品和赠礼统一在一个队列里推进寄出与送达。',
    icon: Gift,
  },
  content: {
    eyebrow: 'Content',
    title: '内容管理',
    description: '管理论坛帖子、新闻、活动、商品和官方知识。',
    icon: FileText,
  },
  community: {
    eyebrow: 'Community',
    title: '社区管理',
    description: '管理论坛帖子、签到、图片审核和举报。',
    icon: MessageCircle,
  },
  operations: {
    eyebrow: 'Operations',
    title: '运营管理',
    description: '管理新闻、活动、官方事实、创作者展示、生日运营和海报申请。',
    icon: Megaphone,
  },
  shop: {
    eyebrow: 'Shop',
    title: '商城管理',
    description: '管理商品、订单处理，并进入商品编辑台维护字段与图片。',
    icon: Store,
  },
  logs: {
    eyebrow: 'Logs',
    title: '日志监控',
    description: '查看 AI 搜索、Key 审计、实验室用量、关注关系和访客记录。',
    icon: Activity,
  },
  'shop-console': {
    eyebrow: 'Product Editor',
    title: '商品编辑台',
    description: '左侧商品列表 + 右侧表单，批量编辑商品字段与主图，保存后立即生效。',
    icon: Store,
  },
  'hero-console': {
    eyebrow: 'Hero Console',
    title: '首页装修',
    description: '可视化编辑首页英雄区，支持模板选择、实时预览、图片裁切、草稿/发布分离。',
    icon: Layout,
  },
  'gate-console': {
    eyebrow: 'Gate Console',
    title: '开屏管理',
    description: '配置活动期开屏的文案、按钮落点与生效时间窗，保存即生效，不用发版。',
    icon: DoorOpen,
  },
  'xmas-console': {
    eyebrow: 'Xmas Exchange',
    title: '圣诞活动',
    description: '配置报名与揭晓时间、人数上限、首页曝光，并查看名单与配对结果。',
    icon: TreePine,
  },
  'avatar-console': {
    eyebrow: 'Avatar Console',
    title: '头像框',
    description: '上传 PNG、摆位并设定归属档位 / 限免 / 积分价后发布。',
    icon: Palette,
  },
  moderation: {
    eyebrow: 'Moderation',
    title: '内容审核',
    description: '处理举报、复核已拒绝的帖子和评论。',
    icon: Flag,
  },
  lottery: {
    eyebrow: 'Lottery',
    title: '抽奖管理',
    description: '抽奖管理、履约与通知、报名明细、运行审计与保底中心。',
    icon: Gift,
  },
  'ai-config': {
    eyebrow: 'AI Config',
    title: 'AI 配置',
    description: '以免费模型库为基础，统一管理 API Key、博莱克模型、审核模型与实验室模型。',
    icon: Sparkles,
  },
  system: {
    eyebrow: 'System',
    title: '系统设置',
    description: '媒体资源管理和网站配置。',
    icon: Settings,
  },
};
