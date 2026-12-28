/**
 * 主题值域与文案的单一真源（2026-12-22）。
 *
 * 三处消费方共用这一张表，不再各写一份 label：
 *   · 设置目录行内展开（components/settings-catalog.js 的 THEME_CHOICES）
 *   · 设置三级页（components/ThemePanel.vue）
 *   · 设置行尾文案（SettingsPanel.vue 的 themeDisplayText）
 *
 * value 必须与 themeManager 的偏好字符串严格一致；新增主题改这里 + themeManager 即可。
 * label 用于行内选项 / 行尾显示，title 用于三级页的大号选项文案。
 */
export const THEME_DEFINITIONS = [
  {
    value: 'light',
    label: '浅色',
    title: '浅色模式',
    desc: '始终使用浅色界面',
    previewClass: 'light-preview',
    tileClass: '',
  },
  {
    value: 'dark',
    label: '深色',
    title: '深色模式',
    desc: '始终使用深色界面',
    previewClass: 'dark-preview',
    tileClass: '',
  },
  {
    value: 'system',
    label: '跟随系统',
    title: '跟随系统',
    desc: '随设备的深浅色设置自动切换',
    previewClass: 'system-preview',
    tileClass: '',
  },
  {
    value: 'material',
    label: '纯平',
    title: '纯平模式',
    desc: 'Google 扁平化 · 纯色块 · 无毛玻璃',
    previewClass: 'material-preview',
    tileClass: 'material-theme-option',
  },
  {
    value: 'home-cat',
    label: '方块小窝',
    title: '方块小窝',
    desc: '暖色猫主题',
    previewClass: 'home-cat-preview',
    tileClass: 'home-cat-theme-option',
  },
  {
    value: 'anniversary-mc',
    label: '八周年',
    title: '八周年 MC 限定',
    desc: 'MC 风格纪念主题',
    previewClass: 'anniversary-mc-preview',
    tileClass: 'anniversary-mc-theme-option',
  },
];

export const THEME_VALUES = THEME_DEFINITIONS.map((theme) => theme.value);

export const getThemeDefinition = (value) =>
  THEME_DEFINITIONS.find((theme) => theme.value === value) || null;

export const getThemeLabel = (value, fallback = '') => getThemeDefinition(value)?.label || fallback;
