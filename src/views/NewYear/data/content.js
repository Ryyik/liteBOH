/**
 * 新年页 `/new-year` 的静态文案与章节单源。
 *
 * 视觉口径：白底 + 墨黑 + 4 个编辑专色（蓝/橙/红/绿，只做语义色）；
 * 照片用原始彩图；无衬线字体。只放「不依赖接口」的内容：
 * 章节表、2018—2026 闪年、2026 重大变化、三个候选词。
 * 社区数据由 `utils/api/new-year-recap-api.js` 拉取，个人数据由
 * `utils/api/year-review-api.js`（经 `useYearReviewStats`）拉取，不在这里写死。
 */

/** 「我的 2027 关键词」跨幕回显（选一个词 → 结算页）与刷新保留用 sessionStorage 键 */
export const WORD_STORAGE_KEY = 'boh_new_year_keyword';

/** 页面面向的新年（封面 / 终章） */
export const NEW_YEAR = 2027;

/** 回顾年份（年度统计口径） */
export const RECAP_YEAR = 2026;

/**
 * 章节表：索引即滚动屏序（0 起），驱动进度轨、右上角页码与目录。
 * accent 取四个编辑专色之一（blue / orange / red / green；ink 为中性）。
 */
export const SCENES = [
  { id: 'cover', label: '封面', accent: 'red', blurb: '2026 年度特刊 · 博物馆封面' },
  { id: 'contents', label: '目录', accent: 'ink', blurb: '本期内容与页码' },
  {
    id: 'posts',
    label: '发帖',
    accent: 'blue',
    blurb: '社区这一年发了多少、几月最热闹、最受喜欢的三帖。',
  },
  {
    id: 'likes',
    label: '点赞',
    accent: 'red',
    blurb: '一年收到多少赞，以及被喜欢最多的那一帖。',
  },
  {
    id: 'me',
    label: '我自己',
    accent: 'green',
    blurb: '棉球小猫带你翻开的个人年度档案：写作、喜欢、时间与称号。',
  },
  {
    id: 'changes',
    label: '变化',
    accent: 'orange',
    blurb: '2026 方块之家大事记：从博莱克重写到官方液态玻璃。',
  },
  {
    id: 'calendar',
    label: '年度日历',
    accent: 'ink',
    blurb: '把 2026 年的帖子贴成一页页日历：照片、文字，和你的那几天。',
  },
  {
    id: 'words',
    label: '选一个词',
    accent: 'blue',
    blurb: '三选一：勇敢、松弛、发生。只带走一个，写进结算页。',
  },
  {
    id: 'settlement',
    label: '结算',
    accent: 'ink',
    blurb: '带着你选的关键词与小猫颁的称号，翻开三张新年奖品牌。',
  },
];

/**
 * 封面年份刻度：2018 → 2026 逐格点亮，停在 2026（2027 留给终章「新年快乐」）；
 * 关键词取自 BOH 八周年旅程（src/views/BOH8YearsJourney/copy-editor-catalog.js）：
 * 2018 ORIGIN 空岛 / 2019 SETTLE 生长 / 2020—21 BUILD 建造、灯火未熄 /
 * 2022 TOGETHER 合照 / 2023 ARCHIVE 相聚 / 2024 PLAY 游乐场 /
 * 2025 MEET 博物馆 / 2026 NEXT 八周年。
 */
export const FLASH_YEARS = [
  { year: '2018', keyword: '空岛' },
  { year: '2019', keyword: '生长' },
  { year: '2020', keyword: '建造' },
  { year: '2021', keyword: '灯火未熄' },
  { year: '2022', keyword: '合照' },
  { year: '2023', keyword: '相聚' },
  { year: '2024', keyword: '游乐场' },
  { year: '2025', keyword: '博物馆' },
  { year: '2026', keyword: '八周年' },
];

/**
 * 2026 年方块之家的重大变化（静态策展，按时间顺序）。
 * 只写站内已落地、用户可感知的改动；desc 控制在一行内。
 */
export const SITE_MILESTONES = [
  { month: '06', title: '博莱克重构', desc: 'AI 子系统完成分阶段修复与重构，生成流水线独立成层。' },
  { month: '07', title: '八周年', desc: '八周年旅程页与周年咖啡馆上线，把八年的记忆铺成一条路。' },
  {
    month: '08',
    title: '吉祥物公仔商城',
    desc: '周边商城与吉祥物公仔上线，喜欢变成可以拿在手里的东西。',
  },
  {
    month: '09',
    title: 'Beta 6 焕新版本',
    desc: '液态玻璃设计语言落地，头像框与活动平台同步上线。',
  },
  {
    month: '09',
    title: '通行密钥与 Web Push',
    desc: '支持 Passkey 登录与浏览器推送，账户绑定一站式开启。',
  },
  { month: '10', title: '博莱克全量重写', desc: '记忆上云，回答图文并茂，检索与思考重新分层。' },
  {
    month: '11',
    title: '首屏减重与商城改版',
    desc: '首屏入口从 310 KB 减到 242 KB，周边商城与消息中心完成改版。',
  },
  {
    month: '12',
    title: '官方液态玻璃与 Cloud+',
    desc: '日期、分段、输入、选择、滑杆接入官方玻璃组件；Cloud+ 改为「帖子图片 + 手记」双分区。',
  },
];

/**
 * 「选一个词，带进新的一年」：三选一单选。solid = 实心墨块；
 * invert = 反色块；outline = 空心描边。三态对照是这一幕唯一的视觉重音。
 * line / source 为文学出处原句（短引 + 署名），选词后随关键词带到结算页；
 * blessLine 是选中该词后结算页打字机祝福的出处句（与牌面短引不重复）。
 */
export const WORDS = [
  {
    word: '勇敢',
    tone: 'solid',
    line: '在隆冬，我终于知道，我身上有一个不可战胜的夏天。',
    source: '加缪《夏天集》',
    blessLine: '一个人可以被毁灭，但不能被打败。',
  },
  {
    word: '松弛',
    tone: 'invert',
    line: '得半日之闲，可抵十年的尘梦。',
    source: '周作人《喝茶》',
    blessLine: '莫听穿林打叶声，何妨吟啸且徐行。',
  },
  {
    word: '发生',
    tone: 'outline',
    line: '只管走过去，不必逗留着采了花朵来保存，因为一路上花朵自会继续开放的。',
    source: '泰戈尔《飞鸟集》',
    blessLine: '草在结它的种子，风在摇它的叶子。',
  },
];

/** 未带关键词时的通用新年祝福（文学出处句；结算页祝福行不显示出处） */
export const NEW_YEAR_BLESSING = '愿新的一年，如月之恒，如日之升。';

/** 站点落款（字体排，不用图片 logo） */
export const WORDMARK = '方块之家 BOH · 2018—2027';

/** 年刊刊号 / 报告名（固定刊头、封面副标、页角小字共用） */
export const ISSUE_LABEL = 'VOL. 09';
export const REPORT_LABEL = '2026 年度特刊';
