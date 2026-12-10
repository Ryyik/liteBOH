import { onUnmounted, ref } from 'vue';

/**
 * 官方玻璃控件要的 `theme`（light / dark）—— 本仓主题是 `[data-theme]` 属性驱动，
 * 而且**设置页自己就能切主题**，所以不能只在挂载时读一次。
 *
 * 用模块级单例观察器：17 个开关 = 1 个 MutationObserver，而不是 17 个。
 */
const theme = ref('light');
let observer = null;
let consumers = 0;

const read = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

export function useGlassControlTheme() {
  if (typeof document !== 'undefined') {
    if (!observer) {
      theme.value = read();
      observer = new MutationObserver(() => {
        const next = read();
        if (next !== theme.value) theme.value = next;
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
    }
    consumers += 1;
  }

  onUnmounted(() => {
    consumers -= 1;
    if (consumers <= 0 && observer) {
      observer.disconnect();
      observer = null;
      consumers = 0;
    }
  });

  return theme;
}
