/**
 * 官方液态玻璃暗色默认外观（Vue 壳共享单源）。
 *
 * 为什么壳里要补这层：原版 GlassLayer 的 `tint` 默认是 0.6，但本仓 GlassSurface
 * 曾把它覆盖成 0（亮色下保持既有观感）。暗色页底是纯黑，0 覆盖 + 黑色着色 = 没有
 * 可供折射的层次，也没有 `optics.dark` 的亮边，玻璃会肉眼消失。
 * 这里给暗色一套中性提亮 + 冷白 1px 边缘；调用方显式传 tint / optics 时仍优先。
 */
export const DARK_GLASS_TINT = 0.5;

export const DARK_GLASS_OPTICS = Object.freeze({
  dark: Object.freeze({
    tint: DARK_GLASS_TINT,
    tintColor: '#18181b',
    borderColor: '#ffffff',
    borderAlpha: 0.36,
  }),
});

export function resolveGlassAppearance({ tint, optics, theme, lightTint = 0 } = {}) {
  const dark = theme === 'dark';
  return {
    tint: tint ?? (dark ? DARK_GLASS_TINT : lightTint),
    optics: optics ?? (dark ? DARK_GLASS_OPTICS : undefined),
  };
}
