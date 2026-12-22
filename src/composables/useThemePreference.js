import { computed, onMounted, onUnmounted, ref } from 'vue';
import { themeManager } from '@/utils/theme-manager.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';

/**
 * useThemePreference — 订阅 themeManager 的当前主题 / 偏好（2026-12-22）。
 *
 * 组件里不要再各写一份「ref + themeManager.getTheme() + addListener」：
 * 漏掉 listener 的表现是切主题后该组件仍按挂载时的主题渲染（如小方吉祥物不出现）。
 * 真源是 themeManager 单例；本 composable 只做 ref 镜像与生命周期注册。
 */
export function useThemePreference() {
  const currentTheme = ref(themeManager.getTheme());
  const currentThemePreference = ref(themeManager.getPreference?.() || currentTheme.value);
  const isHomeCatActive = computed(
    () => isHomeCatTheme(currentTheme.value) || isHomeCatTheme(currentThemePreference.value),
  );

  const syncThemePreference = (theme, preference = themeManager.getPreference?.() || theme) => {
    currentTheme.value = theme;
    currentThemePreference.value = preference || theme;
  };

  const setThemePreference = (preference) => {
    if (preference === 'system') themeManager.resetToSystem();
    else themeManager.setTheme(preference);
    syncThemePreference(themeManager.getTheme(), themeManager.getPreference?.() || preference);
  };

  onMounted(() => {
    syncThemePreference(themeManager.getTheme());
    themeManager.addListener(syncThemePreference);
  });
  onUnmounted(() => {
    themeManager.removeListener(syncThemePreference);
  });

  return {
    currentTheme,
    currentThemePreference,
    isHomeCatActive,
    setThemePreference,
    syncThemePreference,
  };
}
