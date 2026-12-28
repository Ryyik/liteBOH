/**
 * 设置目录条目 —— 首页列表 / 桌面左栏 / 设置搜索的**单一真源**。
 *
 * 2026-12-10 从 ProfileSettingsPanel.vue 抽出（原文件 2151 行，catalog 闭包 ~390 行）。
 * 依赖全部由 createSettingsCatalog 注入：面板只负责把 emit / props / 现算文案传进来，
 * 本模块保持纯数据 + run 闭包，不 import 任何宿主状态。
 *
 * kind 语义：
 *   · 'toggle' 开关行 —— 手机点整行即切换；桌面右栏出一张带大开关的详情
 *   · 'choice' 选项行 —— 手机就地展开选项；桌面右栏出选项详情
 *   · 'group'  聚合行 —— 点进去是这一组条目（三级页面：列表 → 聚合页 → 表单）
 *   · 其它     普通行，run() 直接执行（跳页 / 弹层 / 打开右栏表单）
 *
 * parent   = 挂在某个聚合行下面（不在首页与左栏出现，但参与搜索）
 * searchOnly = 只进搜索结果（如「复制邮箱」，它是身份卡上的动作，不是一条设置）
 */
import { THEME_DEFINITIONS } from '@/config/themes.js';
import {
  AlignLeft,
  Archive,
  Bell,
  Cake,
  Camera,
  Cat,
  Clock,
  Database,
  EyeOff,
  Fingerprint,
  Inbox,
  Info,
  KeyRound,
  LogOut,
  Mail,
  MapPin,
  MessagesSquare,
  MonitorSmartphone,
  Moon,
  Palette,
  PawPrint,
  RotateCcw,
  Settings,
  Shield,
  Sparkles,
  Sun,
  TriangleAlert,
  UserRound,
  Users,
  Wallet,
} from 'lucide-vue-next';

/* ---------- 设置目录一级组（2026-12-10 迁自 ProfileSettingsPanel.vue） ----------
   用户口径：「不要再做选项分组了，直接拼起来」「功能是一个组的可以聚合起来点进去是三级页面」
   「桌面左栏直接装总体的大目录」。

   组头是**视觉分段**（不可点、不承载任何设置），条目按 `group` 归到对应组；
   唯一保留聚合的是「密码与通行密钥」—— 改密码 / 通行密钥各自是独立表单页，合一行点进去再选。

   ⚠️ 顺序就是首页与桌面左栏的来源顺序，改这里两处同时变（单一真源）。 */
export const SETTINGS_GROUPS = [
  {
    id: 'profile',
    label: '个人信息',
    desc: '昵称、简介、头像与头像框',
    icon: UserRound,
    iconClass: 'is-blue',
  },
  {
    id: 'security',
    label: '账户与安全',
    desc: '登录邮箱、密码、通行密钥与可见性',
    icon: Shield,
    iconClass: 'is-indigo',
  },
  {
    id: 'data',
    label: '数据',
    desc: '公共记忆、管理工具与数据导出',
    icon: Database,
    iconClass: 'is-teal',
  },
  {
    id: 'notify',
    label: '通知',
    desc: '应用内推送、邮件通知与提醒频率',
    icon: Bell,
    iconClass: 'is-green',
  },
  {
    id: 'storage',
    label: '内容与存储',
    desc: '资产、收货地址与 Cloud+',
    icon: Wallet,
    iconClass: 'is-yellow',
  },
  {
    id: 'general',
    label: '通用',
    desc: '主题、首屏开场画与版本信息',
    icon: Settings,
    iconClass: 'is-blue',
  },
];

/* 提醒频率（2026-10-29）
   15 = 实时（同一人 15 分钟内合并成一封，Max+ Only 订阅权益），60 = 标准（1 小时）。
   选项点击只 emit，权益校验在服务端 RPC（boh_set_follow_mail_window），
   无权益时宿主会弹订阅引导 —— 面板不自己判权益（user_subscriptions 不归它管）。
   文案用词（2026-11-01 定稿）：面向用户说「周期 / 合并」，**不写「窗口」** ——
   窗口是库内 dedupe_key 的分桶实现，用户看不到也不需要知道；「周期」足够正式且不晦涩。 */
export const MAIL_WINDOW_OPTIONS = [
  { value: 15, label: '实时提醒', desc: '15 分钟一个周期，合并为一封', maxOnly: true },
  { value: 60, label: '标准提醒', desc: '1 小时一个周期，合并为一封', maxOnly: false },
];

/* 主题可选值（2026-11-24 C 层：主题行就地展开用）
   值与文案的单一真源是 @/config/themes.js（与 ThemePanel / SettingsPanel 共用）。
   这里只补行内展开需要的图标与配色 —— 两个定制主题必须用**不同**图标：
   都是 Sparkles 的话展开后两行长得一模一样（实测截图确认过），用户只能靠读字区分。 */
const THEME_ICON_META = {
  light: { icon: Sun, iconClass: 'is-yellow' },
  dark: { icon: Moon, iconClass: 'is-purple' },
  system: { icon: MonitorSmartphone, iconClass: 'is-gray' },
  minimal: { icon: AlignLeft, iconClass: 'is-blue' },
  'home-cat': { icon: Cat, iconClass: 'is-teal' },
  'anniversary-mc': { icon: Cake, iconClass: 'is-indigo' },
};
export const THEME_CHOICES = THEME_DEFINITIONS.map((theme) => ({
  ...theme,
  ...THEME_ICON_META[theme.value],
}));

/* 投递方式（2026-11-01 改名 + 语义修正）：
   「及时与摘要」（默认）= 首条立刻发，同一周期其余动作在周期结束时合并成一封（一条都不丢）；
   「减少干扰」= 周期内全部动作只发一封，周期结束才发。
   ⚠️ 旧文案「及时通知 / 首条动作立刻发送，其余动作不重复提醒」是**说少了一半** ——
   旧实现里「其余」既不合并也不延迟，而是直接丢弃。别把文案改回去。无权益门槛。
   ⚠️ 展开区末尾的「示例」行是这组文案的锚点：去掉它，「周期 / 合并 / 即时」又变回抽象词。 */
export const MAIL_DIGEST_OPTIONS = [
  { value: false, label: '及时与摘要', desc: '首条即时送达，其余在周期结束时合并为一封' },
  { value: true, label: '减少干扰', desc: '周期内不即时发送，仅在周期结束时送达一封' },
];
export const MAIL_DIGEST_NOTE =
  '示例：对方连续发送 3 条——「及时与摘要」收到 2 封（1 封即时送达，1 封周期末合并）；「减少干扰」收到 1 封（周期末送达）。';

/**
 * @param {object} deps
 * @param {(event: string, ...args: unknown[]) => void} deps.emit
 * @param {object} deps.props 面板 props（开关值 / 主题偏好 / 各状态文案）
 * @param {import('vue').ComputedRef<string>} deps.frameDisplayName
 * @param {import('vue').Ref<boolean>} deps.passkeySupported
 * @param {import('vue').ComputedRef<string>} deps.mailWindowLabel
 * @param {import('vue').ComputedRef<string>} deps.mailDigestLabel
 * @param {import('vue').ComputedRef<string>} deps.emailDisplayText
 * @param {(id: string) => void} deps.toggleChoiceExpanded
 * @param {() => void} deps.replayHomeGate
 * @param {() => Promise<void> | void} deps.copyEmail
 * @param {{ petEnabled: boolean }} deps.preferences
 */
export function createSettingsCatalog({
  emit,
  props,
  frameDisplayName,
  passkeySupported,
  mailWindowLabel,
  mailDigestLabel,
  emailDisplayText,
  toggleChoiceExpanded,
  replayHomeGate,
  copyEmail,
  preferences,
}) {
  const entries = [
    /* ── 个人信息 ── */
    {
      id: 'profile-edit',
      group: 'profile',
      label: '个人信息',
      desc: '昵称、简介与生日',
      keywords: '个人信息 资料 昵称 名字 简介 签名 生日 编辑 profile name bio',
      icon: UserRound,
      iconClass: 'is-blue',
      value: '昵称 · 简介 · 生日',
      run: () => emit('open-edit-profile'),
    },
    {
      id: 'avatar',
      group: 'profile',
      label: '头像',
      desc: '换一张照片，或从图库里挑',
      keywords: '头像 照片 图片 上传 更换 裁剪 avatar photo',
      icon: Camera,
      iconClass: 'is-teal',
      value: '更换照片',
      run: () => emit('change-avatar'),
    },
    {
      id: 'avatar-frame',
      group: 'profile',
      label: '头像框',
      desc: '挑一枚挂在头像上',
      keywords: '头像框 装饰 框 frame 挂件 装扮',
      icon: Sparkles,
      iconClass: 'is-purple',
      value: frameDisplayName.value,
      run: () => emit('open-avatar-frames'),
    },

    /* ── 账户与安全 ── */
    {
      id: 'login-email',
      group: 'security',
      label: '登录邮箱',
      desc: '登录与找回密码，点击更换',
      keywords: '更换 邮箱 邮件 email 换绑 改邮箱 登录 找回密码 账号 账户安全',
      icon: Mail,
      iconClass: 'is-blue',
      run: () => emit('open-security', 'email'),
    },
    {
      id: 'password',
      group: 'security',
      label: '修改密码',
      desc: '输入当前密码并设置新密码，更新登录凭证',
      keywords: '修改密码 改密 重设密码 密码 password 登录 安全 账户安全',
      icon: KeyRound,
      iconClass: 'is-blue',
      run: () => emit('open-security', 'password'),
    },
    {
      id: 'passkey',
      group: 'security',
      label: '通行密钥',
      desc: '用指纹 / 面容在本设备上快速登录，免输密码',
      keywords: '通行密钥 passkey 指纹 面容 webauthn 免密 登录 设备 账户安全',
      icon: Fingerprint,
      iconClass: 'is-blue',
      /* 浏览器不支持 WebAuthn 时整条不出现 —— 点进去只剩一个注定失败的「添加」按钮 */
      visible: passkeySupported.value,
      run: () => emit('open-security', 'passkey'),
    },
    {
      id: 'hide-online',
      group: 'security',
      kind: 'toggle',
      label: '隐藏在线状态',
      desc: '开启后，他人将看不到你的在线状态，你也无法查看他人的在线状态',
      keywords: '隐藏 在线 状态 隐身 隐私',
      icon: EyeOff,
      iconClass: 'is-indigo',
      on: props.hideOnlineStatus,
      onLabel: '他人看不到你的在线状态，你也看不到他人的',
      offLabel: '他人能看到你的在线状态，你也可以看到他人的',
      run: () => emit('toggle-hide-online'),
    },
    {
      id: 'hide-follow',
      group: 'security',
      kind: 'toggle',
      label: '隐藏关注数据',
      desc: '开启后，他人在你主页看不到你的详细关注列表和粉丝列表，但仍能看到数量',
      keywords: '隐藏 关注 粉丝 列表 隐私',
      icon: Users,
      iconClass: 'is-indigo',
      on: props.hideFollowData,
      onLabel: '主页只显示关注与粉丝数量，不显示列表',
      offLabel: '主页可以看到完整的关注与粉丝列表',
      run: () => emit('toggle-hide-follow-data'),
    },
    {
      id: 'delete-account',
      group: 'security',
      label: '注销账号',
      desc: '高风险操作，三步确认后永久注销账号',
      keywords: '注销 删除账号 关闭账号 永久 危险 delete',
      icon: TriangleAlert,
      iconClass: 'is-red',
      danger: true,
      run: () => emit('open-security', 'delete'),
    },

    /* ── 数据 ── */
    {
      id: 'data-privacy',
      group: 'data',
      label: '数据与隐私',
      desc: '公共记忆与管理工具',
      keywords: '数据 隐私 记忆 管理 清除 工具',
      icon: Database,
      iconClass: 'is-indigo',
      value: props.dataPrivacyStatusText,
      run: () => emit('open-data-management'),
    },
    {
      id: 'data-export',
      group: 'data',
      label: '导出我的数据',
      desc: '打包个人资料、帖子、云空间等为 ZIP 下载',
      keywords: '导出 下载 备份 zip 打包 数据',
      icon: Archive,
      iconClass: 'is-indigo',
      value: 'ZIP 打包',
      run: () => emit('open-data-export'),
    },

    /* ── 通知 ── */
    {
      id: 'notify-settings',
      group: 'notify',
      label: '通知设置',
      desc: '应用内推送、邮件通知与生日邮件，按渠道开关',
      keywords: '通知 推送 提醒 消息 应用内 浏览器 邮件 生日 设置 notify push mail',
      icon: Bell,
      iconClass: 'is-blue',
      value: '应用内 · 邮件',
      run: () => emit('open-notification-settings'),
    },
    {
      id: 'follow-mail',
      group: 'notify',
      kind: 'toggle',
      label: '关注的人邮件通知',
      desc: '关注的人发布新帖或评论、回复你的帖子时，发送至你绑定的邮箱',
      keywords:
        '邮件 邮箱 通知 提醒 关注 特别关注 发帖 回复 周期 频率 摘要 投递 合并 mail email notify follow',
      icon: Mail,
      iconClass: 'is-green',
      on: props.followMailEnabled,
      onLabel: '有新动态会发到你的绑定邮箱',
      offLabel: '不发送邮件，只在站内通知',
      run: () => emit('toggle-follow-mail'),
    },
    {
      id: 'mail-window',
      group: 'notify',
      kind: 'choice',
      label: '提醒频率',
      desc: '同一个人的多条消息按周期合并发送',
      keywords: '提醒 频率 周期 实时 合并 15分钟 1小时 邮件',
      icon: Clock,
      iconClass: 'is-blue',
      value: mailWindowLabel.value,
      options: MAIL_WINDOW_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
        desc: option.desc,
        badge: option.maxOnly ? 'Max+ Only' : '',
      })),
      optionValue: props.followMailWindow,
      optionIcon: Clock,
      choose: (value) => emit('choose-mail-window', value),
      /* 手机：点行就地展开选项；桌面走 openEntry 出右栏详情，不执行 run */
      run: () => toggleChoiceExpanded('mail-window'),
    },
    {
      id: 'mail-digest',
      group: 'notify',
      kind: 'choice',
      label: '投递方式',
      desc: '对方连续发送多条时的送达方式',
      keywords: '投递 方式 摘要 即时 减少干扰 合并 邮件',
      icon: Inbox,
      iconClass: 'is-indigo',
      value: mailDigestLabel.value,
      options: MAIL_DIGEST_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
        desc: option.desc,
        badge: '',
      })),
      optionValue: props.followMailDigest,
      optionIcon: Inbox,
      note: MAIL_DIGEST_NOTE,
      choose: (value) => emit('choose-mail-digest', value),
      run: () => toggleChoiceExpanded('mail-digest'),
    },

    /* ── 内容与存储 ── */
    {
      id: 'assets',
      group: 'storage',
      label: '资产',
      desc: '积分明细、订阅、订单、抽奖与赞助',
      keywords: '资产 积分 余额 订阅 订单 抽奖 赞助 钱包 wallet',
      icon: Wallet,
      iconClass: 'is-teal',
      run: () => emit('open-assets'),
    },
    {
      id: 'shipping-address',
      group: 'storage',
      label: '收货地址',
      desc: '礼物与实物订单寄送时使用',
      keywords: '收货地址 地址 物流 快递 邮寄 收件人 电话 寄送 address shipping',
      icon: MapPin,
      iconClass: 'is-teal',
      run: () => emit('open-address'),
    },
    {
      id: 'cloud-plus',
      group: 'storage',
      label: 'Cloud+ 页面',
      desc: '进入完整 Cloud+ 设置与管理页面',
      keywords: 'cloud 云 空间 存储 配额 网盘 容量',
      icon: MessagesSquare,
      iconClass: 'is-teal',
      value: props.cloudPlusUsageText,
      run: () => emit('open-cloud', 'settings'),
    },

    /* ── 通用 ── */
    {
      id: 'theme',
      group: 'general',
      /* 2026-11-24 C 层：从「跳三级页」改为**就地展开**（与「提醒频率」同一套 choice 机制）。
         GPT 二级页的外观/强调色正是行内选择器，这是它体验最值钱的一点 ——
         改个主题不该离开当前页再回来。
         ⚠️ **单栏与两栏都就地展开**，不是只有手机这样：`onRowClick` 只对 `kind:'group'`
            调 openEntry，其余一律 `item.run?.()` ⇒ 桌面两栏点主题行同样是展开，不出右栏详情。
            （这里 2026-11-24 的第一版注释写着「桌面走右栏详情」，与实现相反，已改。
            实测截图：1280×800 两栏下点主题，右栏当场列出 5 个选项，标题仍是「通用」。）
         ⚠️ 三级页 ThemePanel **仍然保留**：它还有两条活路径 ——
            左栏「更多 → 主题」（openThemeModal）与深链 `?setting=theme`。
            那边带主题缩略图预览，是「认真挑主题」的形态；行内展开只给「标签 + 勾」，
            在手机上一屏能看全 5 个。两者不冲突，别因为行内能选就删掉三级页。 */
      kind: 'choice',
      /* label 保持「主题设置」不改名：`probe-settings-glass` 的「搜索：『深色』命中主题设置」
         依赖它，且用户在设置语境里更认这个措辞。**行尾值与选项 label 统一**是另一回事
         （见 THEME_CHOICES：浅色/深色/跟随系统/极简），不要为了「跟选项一致」把行名也改短。 */
      label: '主题设置',
      desc: '选择浅色、深色、跟随系统或极简模式',
      keywords:
        '主题 深色 浅色 暗色 暗黑 夜间 跟随系统 极简 minimal 简约 无衬线 内容流 外观 dark light theme',
      icon: props.currentTheme === 'dark' ? Moon : Sun,
      iconClass: props.currentTheme === 'dark' ? 'is-purple' : 'is-yellow',
      /* 行尾显示**偏好**而不是解析后的主题：选了「跟随系统」且系统是深色时，
         显示「深色」会让人以为选错了（实际偏好仍是跟随系统）。 */
      value: props.themeDisplayText,
      options: THEME_CHOICES.map((option) => ({
        value: option.value,
        label: option.label,
        desc: option.desc,
        /* 每个选项用自己的图标，而不是统一的 Palette 灰点 ——
           实测第一版全部用 Palette，展开后五行的图标一模一样，看不出区别，
           等于白占一列宽度（截图确认）。 */
        icon: option.icon,
        iconClass: option.iconClass,
      })),
      /* 用偏好比对，不用 currentTheme —— 理由同上 */
      optionValue: props.currentThemePreference || props.currentTheme,
      optionIcon: Palette,
      choose: (value) => emit('choose-theme', value),
      run: () => toggleChoiceExpanded('theme'),
    },
    {
      id: 'home-gate',
      group: 'general',
      label: '重播首屏开场画',
      desc: '清除「已看过」标记，回到首屏再看一次',
      keywords: '重播 首屏 开场 动画 引导 重置 首页',
      icon: RotateCcw,
      iconClass: 'is-blue',
      run: () => replayHomeGate(),
    },
    /* 全局挂件「小方」（2026-11-24 用户口径：「设置里要允许关闭小方（默认为用户关闭）」）。
       ⚠️ 与 BolekSettingsPanel 里那个开关是**同一个偏好**（petEnabled），不做第二套状态 ——
          那边是「AI 设置」语境，这里是用户中心语境，两处都该能开关。
       ⚠️ 之前唯一的重开入口在博莱克设置里，用户在「我 → 设置」里找不到，
          右键菜单又只有「隐藏」⇒ 关掉后基本等于找不回来。这一行补的就是这条回路。
       ⚠️ 开关不走 emit / 不改宿主：它是本机偏好（localStorage），没有服务端真源，
          与 hide-online（profiles 表）不同。宿主不必知道小方在不在。 */
    {
      id: 'pet',
      group: 'general',
      kind: 'toggle',
      label: '小方挂件',
      desc: '博莱克的桌面化身，会贴边探头、跟随博莱克忙闲做动作',
      keywords: '小方 挂件 宠物 角色 博莱克 桌面 悬浮 关闭 开启 pet widget',
      icon: PawPrint,
      iconClass: 'is-purple',
      on: preferences.petEnabled,
      run: () => {
        preferences.petEnabled = !preferences.petEnabled;
      },
    },
    {
      id: 'version',
      group: 'general',
      label: '版本',
      desc: '查看当前版本与 Beta 7.0.1 介绍',
      keywords: '版本 beta 更新 升级 关于 version',
      icon: Info,
      iconClass: 'is-blue',
      value: 'Beta 7.0.1',
      run: () => emit('open-version-settings'),
    },

    /* ── 危险 ── */
    {
      id: 'logout',
      group: 'danger',
      label: '退出登录',
      desc: '',
      keywords: '退出 登出 注销 换号 账号 logout',
      icon: LogOut,
      iconClass: 'is-red',
      danger: true,
      run: () => emit('logout'),
    },

    /* ── 只进搜索：身份卡上的邮箱动作 ── */
    {
      id: 'copy-email',
      group: 'profile',
      searchOnly: true,
      label: '复制邮箱',
      desc: '把当前登录邮箱复制到剪贴板（身份卡上的邮箱字同款动作）',
      keywords: 'email 邮箱 邮件 登录 找回密码 复制 绑定 账号',
      icon: Mail,
      iconClass: 'is-blue',
      value: emailDisplayText.value,
      run: () => copyEmail(),
    },
  ];

  return entries.filter((entry) => entry.visible !== false);
}
