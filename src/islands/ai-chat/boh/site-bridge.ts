import { openSettings } from '../app/components/settings/settingsDialogState.js';

/** 主站桥接：打开登录弹窗 / 设置用量。仅在主站页面内使用。 */
export const openSiteLogin = async (): Promise<void> => {
  try {
    const mod = await import('@/stores/auth');
    const auth = mod.useAuthStore();
    auth.showLoginModal = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[ai-chat-v2] 打开登录弹窗失败', error);
  }
};

/** 打开设置弹窗的「通用设置」（用量卡）。 */
export const openSiteUsageSettings = (): void => {
  openSettings('general');
};
