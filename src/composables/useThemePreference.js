import { computed, onMounted, onUnmounted, ref } from 'vue';
import { themeManager } from '@/utils/theme-manager.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';

const resolveUiStyle = (uiStyle) => uiStyle || themeManager.getUiStyle?.() || 'glass';

/**
 * useThemePreference — 订阅 themeManager 的当前主题 / 偏好 / 界面材质（2026-12-22）。
 *
 * 组件里不要再各写一份「ref + themeManager.getTheme() + addListener」：
 * 漏掉 listener 的表现是切主题后该组件仍按挂载时的主题渲染（如小方吉祥物不出现）。
 * 真源是 themeManager 单例；本 composable 只做 ref 镜像与生命周期注册。
 *
 * @param {object} [options]
 * @param {(theme: string, preference: string, uiStyle: string) => void} [options.onThemeChange]
 *   每次 ref 同步之后调用（含挂载时的初始同步与后续 listener 通知）。
 * @param {(theme: string) => string} [options.resolveInitialTheme]
 *   挂载初始同步时解析主题的钩子（如按 DOM 的 data-theme 覆盖）；不传则直接用 themeManager。
 * @param {boolean} [options.autoSubscribe=true]
 *   是否由组件生命周期自动 start / stop；传 false 时需自行调用返回的 start / stop。
 */
export function useThemePreference(options = {}) {
  const { onThemeChange, resolveInitialTheme, autoSubscribe = true } = options || {};
  const currentTheme = ref(themeManager.getTheme());
  const currentThemePreference = ref(themeManager.getPreference?.() || currentTheme.value);
  const uiStyle = ref(resolveUiStyle());
  const isHomeCatActive = computed(
    () => isHomeCatTheme(currentTheme.value) || isHomeCatTheme(currentThemePreference.value),
  );

  const syncThemePreference = (
    theme,
    preference = themeManager.getPreference?.() || theme,
    nextUiStyle,
  ) => {
    currentTheme.value = theme;
    currentThemePreference.value = preference || theme;
    uiStyle.value = resolveUiStyle(nextUiStyle);
    if (typeof onThemeChange === 'function') {
      onThemeChange(currentTheme.value, currentThemePreference.value, uiStyle.value);
    }
  };

  const setThemePreference = (preference) => {
    if (preference === 'system') themeManager.resetToSystem();
    else themeManager.setTheme(preference);
    syncThemePreference(themeManager.getTheme(), themeManager.getPreference?.() || preference);
  };

  let subscribed = false;
  const handleThemeManagerChange = (theme, preference, nextUiStyle) => {
    syncThemePreference(theme, preference, nextUiStyle);
  };

  const start = () => {
    if (subscribed) return;
    subscribed = true;
    const managerTheme = themeManager.getTheme();
    const initialTheme =
      typeof resolveInitialTheme === 'function'
        ? resolveInitialTheme(managerTheme) || managerTheme
        : managerTheme;
    syncThemePreference(initialTheme);
    themeManager.addListener(handleThemeManagerChange);
  };

  const stop = () => {
    if (!subscribed) return;
    subscribed = false;
    themeManager.removeListener(handleThemeManagerChange);
  };

  if (autoSubscribe) {
    onMounted(start);
    onUnmounted(stop);
  }

  return {
    currentTheme,
    currentThemePreference,
    uiStyle,
    isHomeCatActive,
    setThemePreference,
    syncThemePreference,
    start,
    stop,
  };
}
