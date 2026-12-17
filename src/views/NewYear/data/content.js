/**
 * 新年页 `/new-year` 的静态文案与章节单源。
 *
 * 视觉口径：单色（白纸 + 墨黑）+ 一个强调红；无彩色几何、无衬线字体。
 * 只放「不依赖接口」的内容：章节表、2026 重大变化、三个词、三张新年签。
 * 发帖 / 点赞等社区数据由 `utils/api/new-year-recap-api.js` 拉取，不在这里写死。
 */

/** 页面面向的新年（封面 / 终章 / 跨年） */
export const NEW_YEAR = 2027;

/** 回顾年份（年度统计口径） */
export const RECAP_YEAR = 2026;

/** 章节表：索引即滚动屏序（0 起），驱动进度轨与右上角页码 */
export const SCENES = [
  { id: 'cover', label: '封面' },
  { id: 'turn', label: '跨年' },
  { id: 'posts', label: '发帖' },
  { id: 'likes', label: '点赞' },
  { id: 'changes', label: '变化' },
  { id: 'words', label: '三个词' },
  { id: 'wishes', label: '新年签' },
  { id: 'finale', label: '终章' },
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
 * 「三个词，给新的一年」：solid = 实心墨块；invert = 反色块；
 * outline = 空心描边。三态对照是本幕唯一的视觉重音。
 */
export const WORDS = [
  { word: '勇敢', tone: 'solid', line: '把想做的事，做成正在做的事。' },
  { word: '松弛', tone: 'invert', line: '不急着抵达，也是一种抵达。' },
  { word: '发生', tone: 'outline', line: '让新的故事，在 2027 自然发生。' },
];

/** 三张新年签（点击翻开；不做 3D 翻转，只做交叉淡入） */
export const WISHES = [
  { key: 'yong', no: '01', char: '勇', line: '先迈出那一步，路会在脚下长出来。' },
  { key: 'song', no: '02', char: '松', line: '允许自己留白，像一张还没写完的纸。' },
  { key: 'sheng', no: '03', char: '生', line: '让新的念头发生，它会自己长出形状。' },
];
