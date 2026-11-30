/**
 * 小猫主题「屏幕中心大图」反馈通道 —— 全站共用一个实例。
 *
 * 覆盖的交互（2026-11-30 产品口径：**所有猫交互统一居中放大，不再在按钮旁边弹小图**）：
 *   · `like`    —— 论坛卡片 / 详情页主楼 / 评论 / 子评论 点赞成功
 *   · `success` —— 回复发送成功（列表内联回复、详情页评论区）
 *
 * 为什么做成模块级状态 + 单组件，而不是每个按钮各自渲染：
 *   · 交互入口有 6 处，各挂一份会有 6 份 DOM、6 份动画、6 个定时器，连点时互相打架；
 *   · 大图要压在最上层（含导航 / 弹窗之上）⇒ 只能 Teleport 到 body 统一管层级；
 *   · 收成一份之后，「是否小猫主题 / 是否减少动效」只判断一次，也便于单测。
 *
 * 四条约束（都来自已发生的坑，别改回去）：
 *   ① **只有「变成已赞」触发**，取消赞不弹（飞出一只猫庆祝取消很怪）；
 *   ② 未选小猫主题 ⇒ 直接 return，图连请求都不会发（src 不赋值就不会插 <img>）；
 *   ③ `prefers-reduced-motion` 命中 ⇒ 走静帧且不做缩放，只有淡入淡出；
 *   ④ 连点靠 `burstKey` 重挂 DOM，否则第二次点击毫无反馈。
 */
import { ref } from 'vue';
import { getHomeCatReaction } from '@/config/home-cat-reactions.js';
import { isHomeCatTheme } from '@/utils/home-cat-theme.js';
import { themeManager } from '@/utils/theme-manager.js';
import { prefersReducedMotion } from '@/utils/motion.js';

/** 动画总时长（必须与 HomeCatBurst.vue 的 keyframes 一致，改一处要改两处） */
export const CAT_BURST_DURATION_MS = 1500;
/** 减少动效时的停留时长（只淡入淡出） */
export const CAT_BURST_STILL_MS = 1100;

const visible = ref(false);
const reactionSrc = ref('');
const isStill = ref(false);
const kind = ref('like');
/** 连点靠 key 重挂 DOM，动画才能从头播 */
const burstKey = ref(0);

let hideTimer = null;

const isCatThemeActive = () => {
  try {
    // getPreference 才是用户选的 'home-cat'；getTheme 在「跟随系统」时会解析成 light/dark
    return isHomeCatTheme(themeManager.getPreference()) || isHomeCatTheme(themeManager.getTheme());
  } catch {
    return false;
  }
};

/**
 * 触发一次居中大图。
 * @param {'like'|'success'} [kindName]
 * @returns {boolean} 是否真的触发（主题不匹配 / 非浏览器环境 ⇒ false，便于单测断言）
 */
export function triggerCatBurst(kindName = 'like') {
  if (typeof window === 'undefined') return false;
  if (!isCatThemeActive()) return false;

  const still = prefersReducedMotion();
  kind.value = kindName || 'like';
  reactionSrc.value = getHomeCatReaction(kind.value, { animated: !still });
  isStill.value = still;
  burstKey.value += 1;
  visible.value = true;

  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(
    () => {
      visible.value = false;
      hideTimer = null;
    },
    still ? CAT_BURST_STILL_MS : CAT_BURST_DURATION_MS,
  );
  return true;
}

/** 立即收起（路由切换 / 卸载兜底用） */
export function dismissCatBurst() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  visible.value = false;
}

export function useCatBurst() {
  return { visible, reactionSrc, isStill, kind, burstKey, triggerCatBurst, dismissCatBurst };
}
