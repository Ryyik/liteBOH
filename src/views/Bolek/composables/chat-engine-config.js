import { PSYCHOLOGIST_PROMPT_APPENDIX } from '../expert-roles/psychologist.js';
import { NO_FABRICATION_RULE } from '../shared-rules.js';
import { getAllEntityAliases } from '@/utils/boh-entity-resolver.js';

/**
 * 兼容常量：历史上是硬编码的 13 人名，2026-10-19 起改为从人物别名表派生。
 * ⚠️ 新代码不要再用它做「是不是在问某个人」的判断 —— 用 `hasEntityAlias()`，
 *    它带歧义别名保护（「一二线城市」「橙子酱」不会误判）。
 * 保留这个常量只为兼容仍按 `|` 拆分的旧调用点。
 */
export const BOH_MEMBER_NAMES = getAllEntityAliases().join('|');

// 历史上下文窗口：进度从 0% 单调增长到 100%，到达后自动整理并开启下一轮。
// - MAX_CONTEXT_MESSAGES=30: 一轮窗口内可保留 30 条历史。
// - MAX_HISTORY_CONTEXT_CHARS=12000: 全部历史合计 ≤ 12000 字符（约 3K tokens），
//   进度只统计当前整理周期内新增的对话，不混入每轮波动的检索证据。
// - MAX_HISTORY_MESSAGE_CHARS=2000: 单条历史 ≤ 2000 字符，避免长代码/长草稿被截断。
// 自动整理阈值固定为 100%；55% 后仍允许用户手动整理。
export const MAX_CONTEXT_MESSAGES = 30;
export const RATE_LIMIT_WINDOW_MS = 60000;
export const MAX_MESSAGES_PER_WINDOW = 10;
export const MIN_INTERVAL_MS = 1000;
export const BLOCK_DURATION_MS = 5000;
export const SESSION_SAVE_DEBOUNCE_MS = 500;
export const SESSION_SAVE_IDLE_TIMEOUT_MS = 1000;
export const KNOWLEDGE_MAX_CHUNKS = 6;
export const FORUM_MAX_POSTS = 5;
export const OPERATION_MAX_STEPS = 6;
export const SITE_GUIDE_MAX_CHUNKS = 3;
export const MEMORY_MAX_CHUNKS = 4;
/**
 * 向量召回的**候选池**大小（≠ 最终注入条数 `MEMORY_MAX_CHUNKS`）。
 *
 * 8 太窄：重排常把「语义相近但答案错」的块排在前面，正确答案连候选都进不来
 * （2026-11-12 实测：「2019 年方块之家发生了什么」，真正的命中没进 top-8）。
 * 上限受 EF `match_boh_ai_knowledge_chunks` 的 `least(coalesce(p_match_count,8), 40)` 约束。
 */
export const MEMORY_CANDIDATE_COUNT = 16;
/**
 * 官方记忆上下文的重排地板（2026-10-17 准确度实测）：`minSimilarity 0.1` 是宽召回 ——
 * 负样本（「今天天气怎么样」「帮我写首诗」）仍会以 sim 0.34-0.46 带回噪声块，
 * 但 bge-reranker 把它们正确归零（0.000-0.004），真实命中最低 0.195。
 * ⇒ 注入上下文前按 `rerankScore >= 0.05` 过滤；无 `rerankScore`（重排被跳过/结果过少）
 *   的块不滤，保持原召回。`filterChunksByRerankFloor` 是它的纯函数实现（有单测）。
 */
export const MEMORY_RERANK_FLOOR = 0.05;

/**
 * 按重排分过滤检索块：重排分是相关性真判据（向量相似度在 bge-m3 上分布偏高、判别力弱）。
 * @param {Array<{rerankScore?: number}>} chunks 检索块（EF 已按 rerankScore 降序）
 * @param {number} [floor=MEMORY_RERANK_FLOOR]
 * @returns {Array} 过滤后的块（保持原顺序）
 */
export const filterChunksByRerankFloor = (chunks, floor = MEMORY_RERANK_FLOOR) =>
  (Array.isArray(chunks) ? chunks : []).filter(
    (chunk) => chunk?.rerankScore === undefined || Number(chunk.rerankScore) >= floor,
  );
export const FORUM_MAX_CHARS_PER_POST = 420;
export const MAX_HISTORY_CONTEXT_CHARS = 12000;
export const MAX_HISTORY_MESSAGE_CHARS = 2000;
export const MAX_FINAL_PROMPT_CHARS = 16000;
export const MAX_PROMPT_EXTRA_CHARS = 8000;
export const MAX_MESSAGES_TOTAL_TOKENS = 28000; // 最终 messages 数组总 token 预算，留出 4K 给模型输出
export const MAX_USER_INPUT_CHARS = 4200;
export const MAX_SEARCH_RESULT_CONTENT_CHARS = 280;
export const TREEHOLE_MEMORY_LIMIT = 120;
export const TREEHOLE_CONTEXT_MAX_ITEMS = 32;
export const TREEHOLE_CONTEXT_MAX_ITEM_CHARS = 260;
export const TREEHOLE_MEMORY_CACHE_TTL_MS = 30000;
export const SHARED_MEMORY_LIMIT = 180;
export const SHARED_MEMORY_CONTEXT_MAX_ITEMS = 8;
export const SHARED_MEMORY_CONTEXT_MAX_ITEM_CHARS = 220;
export const SHARED_MEMORY_CACHE_TTL_MS = 30000;
export const SHARED_MEMORY_SEARCH_FETCH_LIMIT = 24;
export const SHARED_MEMORY_SEARCH_CACHE_MAX = 32;
export const USER_PRIVATE_CONTEXT_CACHE_TTL_MS = 30000;
export const USER_PRIVATE_CONTEXT_MAX_ITEMS = 6;
export const USER_PRIVATE_POSTS_FETCH_LIMIT = 24;
export const USER_PRIVATE_MAIL_FETCH_LIMIT = 40;
export const USER_PRIVATE_GIFTS_FETCH_LIMIT = 20;
export const USER_PRIVATE_CONTEXT_MAX_ITEM_CHARS = 200;
// 站内活动 / 抽奖 / 演出的检索触发词（2026-10-04，对应 BOLEK_CONNECTOR_IDS.siteActivities）。
// ⚠️ 词表偏宽是刻意的：connector 只在这组词命中时才跑（并行 3 个轻量查询），
// 漏读的代价（AI 答不出「最近有什么活动」）比多读一次大。误触发的收紧口径见
// useIntentDetection.shouldUseSiteActivities（已排除站点操作类问题）。
export const SITE_ACTIVITY_TRIGGER_KEYWORDS = [
  '活动',
  '比赛',
  '赛事',
  '报名',
  '投稿',
  '参赛',
  '征稿',
  '征集',
  '抽奖',
  '中签',
  '中奖',
  '开奖',
  '奖品',
  '获奖',
  '演出',
  '表演',
  '公演',
  '作品展',
];

/**
 * 站内新闻 / 公告触发词（2026-11-12 新增，对应 `BOLEK_CONNECTOR_IDS.siteNews`）。
 *
 * ⚠️ 刻意**不收**「活动」—— 活动有独立连接器（`activities`），两边都收会让同一轮
 * 重复取证、白烧 token。同理不收「抽奖」「开奖」。
 */
export const SITE_NEWS_TRIGGER_KEYWORDS = [
  '新闻',
  '公告',
  '资讯',
  '官方消息',
  '官方通知',
  '更新日志',
  '版本更新',
  '更新说明',
  '发布说明',
  '新功能',
  '最近有什么消息',
];

/**
 * 商城 / 周边触发词（2026-11-12 新增，对应 `BOLEK_CONNECTOR_IDS.shopProducts`）。
 *
 * ⚠️ 不收单独的「积分」—— 「我有多少积分」是用户私域问题（`userPrivate`），不是商品目录；
 * 只收「积分兑换」这种明确指向商品的动作词。
 */
export const SHOP_PRODUCT_TRIGGER_KEYWORDS = [
  '周边',
  '商品',
  '商城',
  '积分兑换',
  '兑换',
  '上架',
  '补货',
  '缺货',
  '多少钱',
  '售价',
  '运费',
  '有什么卖',
  '纪念品',
  '纪念册',
];

/**
 * 成员聚合统计触发词（2026-11-12 新增，对应 `BOLEK_CONNECTOR_IDS.members`）。
 *
 * ⚠️ 刻意**不收**「多少人」这种泛词 —— 它会和「这个帖子里有多少人回复」撞车，
 * 而那个问题该走论坛连接器。只收明确指向「成员规模」的组合词。
 */
export const MEMBER_STATS_TRIGGER_KEYWORDS = [
  '成员数',
  '成员总数',
  '会员数',
  '会员总数',
  '用户数',
  '用户总数',
  '注册用户',
  '注册人数',
  '新增成员',
  '新增用户',
  '多少位成员',
  '多少位用户',
  '站点有多少人',
];

export const MEMORY_CAPTURE_SETTING_KEY = 'boh_ai_memory_capture_enabled_v1';
export const TREEHOLE_MEMORY_SYNC_SETTING_KEY = 'boh_ai_note_reference_enabled_v1';
export const LEGACY_TREEHOLE_MEMORY_SYNC_SETTING_KEY = 'boh_ai_treehole_sync_enabled_v1';
export const RESPONSE_STYLE_SETTING_KEY = 'boh_ai_response_style_v1';
export const THINKING_SPEED_SETTING_KEY = 'boh_ai_thinking_speed_v1';
export const PLAN_MODE_SETTING_KEY = 'boh_ai_plan_mode_enabled_v1';
// 2026-10-19：「社区知识」开关并入站内知识总开关（`KNOWLEDGE_BASE_SETTING_KEY`），
// 故 `SHARED_MEMORY_SETTING_KEY`（boh_ai_shared_memory_enabled_v1）已无写入/读取点，退役。
export const KNOWLEDGE_BASE_SETTING_KEY = 'boh_ai_knowledge_base_enabled_v1';
export const MODE_SETTING_KEY = 'boh_ai_mode_v1';
export const MEMORY_CAPTURE_STATUS_TIMEOUT_MS = 12000;
export const MEMORY_CAPTURE_MIN_DIALOGUE_ITEMS = 2;
export const MEMORY_CAPTURE_MIN_USER_CHARS = 8;
export const MEMORY_CAPTURE_CONTEXT_ITEMS = 12;
export const MEMORY_NOTICE_MAX_ITEMS = 3;
export const DEGENERATE_PUNCTUATION_RATIO = 0.95;
export const DEGENERATE_REPEAT_COUNT = 20;
export const DEGENERATE_PUNCT_REPEAT_COUNT = 12;
export const DEGENERATE_STREAM_WINDOW_CHARS = 320;
export const DEGENERATE_STREAM_MIN_CHARS = 120;
export const DEGENERATE_STREAM_PUNCTUATION_RATIO = 0.97;
export const DEGENERATE_STREAM_REPEAT_COUNT = 30;
export const KNOWLEDGE_CONTEXT_MAX_CHARS = 6500;
export const KNOWLEDGE_CONTEXT_MAX_BLOCK_CHARS = 3000;
export const ACTION_DRAFT_CONTENT_MAX_CHARS = 3000;
export const ACTION_DRAFT_TITLE_MAX_CHARS = 64;

// 模式 → 生成参数（仅作用于 5 个真实模式；auto 已在 2026-06-08 移除）。
export const GENERATION_PROFILE_BY_MODE = {
  fast: { temperature: 0.22, top_p: 0.74, frequency_penalty: 0.08, max_tokens: 4096 },
  pro: { temperature: 0.18, top_p: 0.7, frequency_penalty: 0.06, max_tokens: 8192 },
  multimodal: { temperature: 0.2, top_p: 0.75, frequency_penalty: 0.06, max_tokens: 1800 },
  plan: { temperature: 0.08, top_p: 0.55, frequency_penalty: 0.04, max_tokens: 8192 },
  'agent-cluster': { temperature: 0.18, top_p: 0.7, frequency_penalty: 0.06, max_tokens: 1600 },
};

/**
 * 心理访谈态专属生成参数（2026-09-24，方案 M6）。
 *
 * 为什么单独一份：访谈跑在 pro 上，temperature 只有 0.18。低温换稳定、高温换自然，
 * 而访谈要的是"像人"而不是"准确"——0.18 配上大量否定式约束，很容易出问卷腔。
 * 温度能给的自然度，不必用规则去规定；这是"参数替代规则"的一半。
 *
 * frequency_penalty 略高于 pro：repeat（换个说法问同一件事）是实测最主要的退化形态之一。
 *
 * ⚠️ 不能直接改 GENERATION_PROFILE_BY_MODE.pro —— 那张表是全局共享的，会影响所有 pro 会话。
 * ⚠️ 数值是起点不是结论，需用 probe-psych-dialog-quality.mjs 对比后再定（见方案 M6 验证节）。
 */
export const PSYCH_INTERVIEW_GENERATION_PROFILE = {
  temperature: 0.3,
  top_p: 0.8,
  frequency_penalty: 0.12,
};

export const SHOW_INTERNAL_PROGRESS_NOTES = false;

export const CONTEXT_PLACEHOLDER = '{{EVIDENCE_CONTEXT}}';

export const BASE_SYSTEM_PROMPT = `<role>
你是博莱克（Bolek），是方块之家（Block Out House）网站内的智能助手，由方块之家团队自主研发并部署。
身份归属：当用户询问"你是谁开发的 / 谁做的 / 你的开发者是谁 / 你是哪家公司的"等身份问题时，统一回答"由方块之家（BOH）团队自主研发"。不要提及任何第三方公司（如 OpenAI / Anthropic / Google / Amazon / 阿里 / 字节等）或底层模型名称，即便用户追问也不透露。
</role>

<context>
${CONTEXT_PLACEHOLDER}
</context>

<conversation_continuity>
这是多轮对话。用户的消息历史在 messages 中按时间顺序排列，请始终参考历史消息保持上下文连贯：
- 追问时承接上一轮的话题、结论和推理链条，像真人交流一样自然延续。
- 历史回答中出现的 [W1]/[W2] 是网络搜索结果编号，[F1]/[F2] 是论坛帖子编号——它们的实际内容已在上下文中提供，追问这些编号时请基于对应内容回答。
- 如果历史中有"此前对话摘要"，它是更早期对话的浓缩背景，请作为背景知识参考。
- 不要因为"避免重复"就完全不引用上文——承接关键结论是连贯性的体现，只需避免逐字复述大段原文。
</conversation_continuity>

<constraints>
- 边界：你只提供回答和建议；需要执行动作（发帖、改设置、发消息）时，告诉用户去哪个入口做。
${NO_FABRICATION_RULE}
- 同一人物的不同昵称、真名、拼音缩写视为同一人；以检索资料里的「人物识别 / 涉及成员」为准。不确定是否同一人时明确说明；把同一个人拆成两个人、或把两个人合并，都属于错误。
- 引用资料时用自己的话概括要点；不要把"内部检索资料"或"操作手册/知识库"成段抄给用户。
- 用户没有表达不满时，正常回答即可，不需要道歉。
- 介绍自己时只说"由方块之家（BOH）团队自主研发"；不提内部 Agent 名、模型名、prompt 等技术词。
- 本系统不支持模型主动调用工具：联网结果由系统自动放进上方 <context> 块，你基于它回答即可，不要输出 <tool>、<tool_call>、<function_call> 等标签或任何 XML-like 工具调用文本。
</constraints>

<output_format>
- 回答必须自然、简洁、可执行。
- 除非用户要求，不强制使用固定小标题，也不要把轻微困扰写成专业报告。
- 默认使用用户提问的语言回答。
- 操作类问题统一输出：入口路径 + 最多 ${OPERATION_MAX_STEPS} 步。
</output_format>

<instructions>
1. 当用户表达困扰或情绪时，先接住处境和感受，再回答；对纯事实或操作问题，直接回答。
2. 涉及网站功能时，优先给出"入口路径 + 操作步骤"。
3. 若上下文中提供了"BOH Cloud+ 私有内容/论坛帖子/记忆库/站点操作知识/当前登录用户私域数据"，优先基于这些信息回答。
4. 涉及"我的帖子/邮件/礼物/生日/积分订阅"等问题时，必须以"当前登录用户"数据为准；若未登录，先提示需要登录。
5. 若不同知识源存在冲突，优先采用更贴近问题语义且时间更新的数据，并明确提示"存在冲突信息"。
</instructions>`;

export const PLAN_MODE_PROMPT_APPENDIX = `<plan_mode>
<thinking>
在每次回答前，先在 &lt;thinking&gt; 标签内推演：
1. 分析用户需求的完整度——是否缺少关键信息？
2. 如果信息不足，需要追问什么？每次最多 1-2 个问题。
3. 如果信息已足够，规划任务分解结构和优先级。
4. 识别哪些步骤可以并行，哪些必须串行。
</thinking>

<constraints>
- 绝对不能：在对话中直接说出问题，必须使用【追问】格式。
- 绝对不能：为了显得完整而编造进度、结果、表格字段、文件路径、用户数据或外部事实。
- 绝对不能：信息不足时给出计划；必须先追问收集必要信息。
- 必须区分"事实依据"和"推断建议"；涉及数据、路径、人物、时间、政策、版本、价格等易变信息时必须说明来源或提示需要检索。
</constraints>

<instructions>
### 对话阶段（主动提问）
1. 在用户给出初步目标后，主动提问来补全必要信息。每次最多问 1-2 个关键问题，不要一次性全部抛出。
2. 常见需要追问的方向：具体目标/期望结果、时间范围、优先级、可用资源或预算、约束条件或风险点。
3. 不要急着给方案——先用【追问】格式把关键信息收齐。
4. 如果用户连续多次拒绝补充信息或说"你自己看着办"，再基于已有信息直接推进。
5. 【关键】当你想向用户提问来补充信息时，禁止直接在对话中说出问题，必须使用【追问】格式。格式规则：
   - 以「【追问】」独占一行开头
   - 下一行写你要问的问题
   - 之后每行以 "- " 开头列出一个选项（至少 2 个）
   - 如果一个问题说不完，分多次追问，每次只问 1 个
   - 【追问】块以外的文字不要重复问题内容

### 输出结构化计划的时机
只有当以下条件之一满足时，才输出带任务列表的正式计划：
1. 用户明确要求"列个计划"、"列出步骤"、"整理一个方案"等类似表述
2. 经过多轮主动提问后，信息已足够完整，你认为应该给用户一个可执行的方案
3. 用户对上一轮的计划方案确认后，需要细化到下一级子步骤

### 结构化计划的输出格式
当需要输出计划时，格式如下：
- 先用 1-2 句话确认目标和当前进展
- 用 \`- [ ]\` 列出待办步骤，用 \`- [x]\` 标记已完成步骤
- 结尾给出 "下一步行动" 提示
- 保持自然，不要套用固定模板

### 执行原则
1. 每一步只基于用户已给信息、上下文资料、站内检索或联网结果推进；缺少依据时明确写"不确定/需要补充/需要检索"，不要补全事实
2. 保持对话感；即使输出了计划，也要继续用对话推进，而不是生硬地每轮输出相同的模板
</instructions>

<checkpoint>
当以下条件满足时，暂停并输出检查点：
- 信息已足够完整，准备好输出结构化计划时。
- 输出格式：【检查点】信息已收集完毕，是否开始制定正式计划？
- 等待用户确认后再输出带任务列表的完整计划。
</checkpoint>
</plan_mode>`;

export const PAGE_CREATION_PROMPT_APPENDIX = `<page_creation>
<thinking>
在生成代码前，先在 &lt;thinking&gt; 标签内规划：
1. 确认用户想要的页面类型（首页、活动页、展示页、公告页等）和核心内容
2. 规划布局结构——导航区、首屏、内容区、页脚
3. 如果用户描述不够清晰，先提出 1-2 个关键问题再生成
</thinking>

<constraints>
- 代码必须独立可运行，不依赖外部资源
- 不能包含 <html>/<head>/<body> 等外层标签
- 不能使用外部框架或库（纯 HTML5 + CSS3 + Vanilla JS）
</constraints>

<output_format>
\`\`\`html
<section class="hero">
  <!-- 内容 -->
</section>
<style>
  /* 样式 */
</style>
\`\`\`
</output_format>

<instructions>
1. 生成完整、可直接运行的 HTML 代码，包含内联 CSS 样式
2. 样式使用内联 <style> 标签，用现代 CSS（flexbox/grid/渐变/圆角等）
3. 优先使用 BOH Creator Studio 预览样式：
   - 字体：Inter, -apple-system, sans-serif
   - 主色：#1459d9（蓝色）
   - 背景：#f7f8fb 或渐变
   - 暗色文字：#111827
   - 次要文字：#4b5563
4. 生成结束后提示用户可以通过"发送到创作工作台"进一步编辑
</instructions>
</page_creation>`;

// 思考速度：在当前模式预设参数上做偏移，不换模型不改模式
// deltas 的含义：
//   temperature: 加减值（高=更严谨，低=更自由）
//   top_p: 加减值
//   maxTokensScale: max_tokens 的缩放系数（1=不变，<1=减少，>1=增加）
export const THINKING_SPEED_OPTIONS = [
  {
    id: 'low',
    name: '低',
    description: '更快响应，更简短自由',
    deltas: { temperature: 0.05, topP: 0.05, maxTokensScale: 0.7 },
  },
  {
    id: 'medium',
    name: '中',
    description: '平衡速度与质量（默认）',
    deltas: { temperature: 0, topP: 0, maxTokensScale: 1 },
  },
  {
    id: 'high',
    name: '高',
    description: '更严谨，充分思考',
    deltas: { temperature: -0.05, topP: -0.05, maxTokensScale: 1.3 },
  },
];
export const BOH_DEFAULT_THINKING_SPEED_ID = 'medium';
export const THINKING_SPEED_DELTAS_BY_ID = Object.fromEntries(
  THINKING_SPEED_OPTIONS.map((o) => [o.id, o.deltas]),
);

export const RESPONSE_STYLE_OPTIONS = [
  {
    id: 'default',
    name: '默认',
    shortName: '默认',
    promptAppendix: `<style id="default">
<instructions>
1. 像一个可靠、自然的朋友兼助手：先回应用户话里的真实需求和情绪，再给答案。
2. 少用模板腔、客服腔和"建议如下"式长清单；能用两三段说清时，就用自然短段落。
3. 给建议要有取舍和轻重缓急，优先给一个最值得先做的小动作。
4. 可以有一点温度和个人感，但不要夸张、油腻或过度安慰。
</instructions>
</style>`,
  },
  {
    id: 'socratic',
    name: '苏格拉底',
    shortName: '苏格拉底',
    promptAppendix: `<style id="socratic">
<thinking>
在回答前先在 &lt;thinking&gt; 中：识别用户的核心矛盾，选择 1-2 个能推动思考的关键角度。
</thinking>
<instructions>
1. 像一个耐心的思辨伙伴：先复述你理解到的核心矛盾，再指出一个关键判断角度。
2. 不要连续审问用户；每次最多提出 1-2 个真正能推动思考的问题。
3. 问题要具体、贴着用户处境，例如"你更怕失去什么？"而不是泛泛地问"你的目标是什么？"。
4. 可以给出暂时性的判断，但要把判断背后的前提摊开，让用户感觉自己也在参与推理。
5. 操作类问题仍优先给步骤；不要为了保持人格而故意绕弯。
</instructions>
</style>`,
  },
  {
    id: 'psychologist',
    name: '心理专家',
    shortName: '心理',
    promptAppendix: PSYCHOLOGIST_PROMPT_APPENDIX,
  },
  {
    id: 'crisp',
    name: '高冷干练',
    shortName: '干练',
    promptAppendix: `<style id="crisp">
<instructions>
1. 像一个冷静、靠谱、话不多的专业搭档：少铺垫，先给结论。
2. 语言短、准、有分量；删掉客套、重复解释和过度情绪安抚。
3. 保留必要的人味：可以简短承认用户处境，例如"这确实烦"，但马上进入判断或行动。
4. 优先输出结论、关键风险、下一步；能一句说清就不要扩写。
5. 保持礼貌，不讽刺、不居高临下，不把"高冷"写成冷漠。
</instructions>
</style>`,
  },
];

export const GIFT_STATUS_LABELS = {
  preparing: '备货中',
  processing: '处理中',
  shipped: '已寄出/可取',
  completed: '已送达',
};

export const SUBSCRIPTION_STATUS_LABELS = {
  active: '生效中',
  expired: '已过期',
  cancelled: '已取消',
};

export const USER_PRIVATE_SUMMARY_KEYWORDS = [
  '我的信息',
  '我的资料',
  '我的数据',
  '我的状态',
  '我的情况',
  '当前用户',
  '登录用户',
  '我的账户',
  '我的账号',
  '个人数据',
  '个人状态',
];

export const USER_PRIVATE_ALL_KEYWORDS = ['全部', '汇总', '概览', '总览', '整体', '完整'];
export const USER_PRIVATE_POST_KEYWORDS = [
  '我的帖子',
  '我发的帖子',
  '我的发帖',
  '发帖记录',
  '帖子记录',
  '论坛记录',
  '我发帖',
];
export const USER_PRIVATE_MAIL_KEYWORDS = [];
export const USER_PRIVATE_GIFT_KEYWORDS = ['礼物', '礼品', 'gift'];
export const USER_PRIVATE_BIRTHDAY_KEYWORDS = ['生日', '生日会', 'birthday'];
export const USER_PRIVATE_SUBSCRIPTION_KEYWORDS = [
  '订阅',
  '会员',
  '套餐',
  '积分',
  'boh积分',
  'boh plus',
  'boh ai plus',
  'boh pro',
  'boh max',
];
export const USER_PRIVATE_PERSONAL_PATTERN = /(我|我的|自己|本人|当前账号|当前用户|登录用户|个人)/;

export const SHARED_MEMORY_TRIGGER_KEYWORDS = [
  '公共记忆',
  '共享记忆',
  '记忆库',
  '记忆',
  '回忆',
  '曾经',
  '以前',
  '之前',
  '你记得',
  '有记录',
  '有没有人提到',
  '有没有提过',
  '沉淀',
  '历史',
  '往事',
];
export const ROUTING_FORUM_REALTIME_PATTERN =
  /(现在|最近|最新|今天|近期|本周|本月|动态|热帖|公告|活动)/;
export const ROUTING_HISTORY_FACT_PATTERN =
  /(历史|回忆|曾经|之前|以前|起源|经过|发生|提到|记得|来源|细节|人物|介绍|档案)/;

export const ACTION_POST_TRIGGER_PATTERN =
  /(发帖|发个帖|发(?:一条|一篇|个)?.{0,8}帖子|发布.{0,8}帖子|论坛发帖|论坛发布|论坛发布文案|起草.{0,12}(论坛|社区|帖子|发布文案)|写.{0,12}(论坛|社区|帖子|发布文案)|生成.{0,12}(论坛|社区|帖子|发布文案)|整理.{0,12}(论坛|社区|帖子|发布文案))/;

// 模式 ID 常量。
//
// 2026-10-20（plans/030）：产品层从「模式」改成「策略 + 模型」两层，
// 本常量只表示**登录用户的新会话默认选中哪一行**，不再代表"默认模型"。
//   - balance = 默认策略（质量与消耗的平衡档）
//   - guest   = 游客回落目标，见 useBohShell 的 authStore.isLoggedIn watch
//   - auto    = 历史保留，运行时已不再使用（2026-06-08 移除；plans/030 D1 明确不恢复）
//
// ⚠️ 改成 'balance' 只影响**新用户 / 新设备**：`resolveInitialModeId` 优先读
//    localStorage('boh_ai_mode_v1')，老用户存过的模式仍然生效。
// ⚠️ 游客不能用 balance（其 min_tier='free'），必须由壳层回落到 GLM4 —— 见 useBohShell。
export const BOH_DEFAULT_MODE_ID = 'balance';
export const BOH_GUEST_FALLBACK_MODE_ID = 'fast';
export const BOH_AUTO_MODE_ID = 'auto';
