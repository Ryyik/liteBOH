/**
 * useFollowMailPrefs — 「关注的人邮件通知」的偏好状态与写回（2026-12-10 从 UserSpaceMain 抽出）。
 *
 * 真源在服务端：开关是 profiles.follow_mail_enabled（RPC 写入，不走 authStore 字段白名单）；
 * 窗口与实时权益走 RPC —— 实时档（15min）是 Max+ 订阅权益，服务端强校验，前端不自己判。
 * 每次页面激活重读一次（一条 RPC，代价远小于「显示成旧状态」）。
 */
import { ref } from 'vue';
import { logger } from '@/utils/logger.js';
import {
  getFollowMailPrefs,
  toggleFollowMail as saveFollowMailSetting,
  saveFollowMailWindow as saveFollowMailWindowApi,
  saveFollowMailDigest as saveFollowMailDigestApi,
} from '@/utils/api/mail-notify-api.js';

export function useFollowMailPrefs({ authStore, router, notifyStatus = () => {} }) {
  const followMailEnabled = ref(false);
  const followMailWindow = ref(60);
  const followMailCanRealtime = ref(false);
  const followMailDigest = ref(false);

  const loadFollowMailPrefs = async () => {
    if (!authStore.userInfo?.id) return;
    try {
      const { enabled, windowMinutes, canRealtime, digest } = await getFollowMailPrefs();
      followMailEnabled.value = enabled;
      followMailWindow.value = windowMinutes;
      followMailCanRealtime.value = canRealtime;
      followMailDigest.value = digest;
    } catch (error) {
      // 读失败保持默认值，但留下可排查的日志（不再静默吞掉）
      logger.warn('user-space', '读取邮件通知偏好失败，保持默认值:', error);
    }
  };

  /* 选择提醒频率。权益校验在服务端：无 Max+ 选 15 会收到 MAX_ONLY_REQUIRED，
     这里转成「提示 + 跳订阅页」的引导（对订阅转化比单纯置灰更好）。 */
  const chooseFollowMailWindow = async (windowMinutes) => {
    if (windowMinutes === followMailWindow.value) return;
    const result = await saveFollowMailWindowApi(windowMinutes);
    if (result.success) {
      followMailWindow.value = result.windowMinutes || windowMinutes;
      // 保存 15 成功 = 服务端确认了权益（本地权益缓存可能过期，以服务端为准）
      if (windowMinutes === 15) followMailCanRealtime.value = true;
      return;
    }
    if (result.maxOnlyRequired) {
      notifyStatus({ title: '实时提醒需要 Max 订阅', icon: 'warning' });
      router.push('/user-space/subscriptions');
      return;
    }
    notifyStatus({ title: result.message || '更新失败，请重试', icon: 'warning' });
  };

  /* 投递方式（及时 / 聚合）无权益门槛，直接保存。 */
  const chooseFollowMailDigest = async (digest) => {
    if (digest === followMailDigest.value) return;
    const result = await saveFollowMailDigestApi(digest);
    if (result.success) {
      followMailDigest.value = Boolean(result.digest);
      return;
    }
    notifyStatus({ title: result.message || '更新失败，请重试', icon: 'warning' });
  };

  const toggleFollowMailSetting = async () => {
    const uid = authStore.userInfo?.id;
    if (!uid) {
      notifyStatus({ title: '请先登录', icon: 'warning' });
      return;
    }
    const next = !followMailEnabled.value;
    const result = await saveFollowMailSetting(uid, next);
    if (result.success) {
      followMailEnabled.value = next;
    } else {
      notifyStatus({ title: result.message || '更新失败，请重试', icon: 'warning' });
    }
  };

  return {
    followMailEnabled,
    followMailWindow,
    followMailCanRealtime,
    followMailDigest,
    loadFollowMailPrefs,
    chooseFollowMailWindow,
    chooseFollowMailDigest,
    toggleFollowMailSetting,
  };
}
