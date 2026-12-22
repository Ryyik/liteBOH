/**
 * 路由级 View Transition（2026-12-22）—— 给桌面跨页切换补一段「丝滑」的过渡。
 *
 * 背景：App.vue 的路由级 `<Transition name="route-fade">` 在 2026-11-14 被刻意移除
 * （对缓存页整页 opacity 0→1 会让内容先消失再浮现，用户报障「来回切换闪一下」），
 * 此后路由切换是**瞬切**。瞬切没有白屏，但两次「硬切」读起来不够丝滑。
 *
 * 这里的做法用浏览器原生的 View Transitions API：
 *   · 旧页先被浏览器**拍快照**，导航完成后新页再淡入 —— 旧画面全程都在，
 *     不存在「内容先消失」的白帧（这正是当年 route-fade 的病灶）；
 *   · 不支持 API / 用户开减少动效 / 页面隐藏 / `?novt=1`：直接退回瞬切（原行为）；
 *   · 同路径仅 query 变化（页内换 tab/筛选）不做过渡 —— 那些切换已有各自的
 *     分区/透镜动画，整页过渡反而添乱；
 *   · 导航超过 500ms（慢网 chunk 没到）调用 `skipTransition()` 放弃动画退回瞬切，
 *     避免画面被快照冻住太久。
 */
import { nextTick } from 'vue';

type ViewTransitionLike = {
  finished: Promise<void>;
  skipTransition: () => void;
};

type DocumentWithVT = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

const supportsViewTransition = (): boolean =>
  typeof document !== 'undefined' &&
  typeof (document as DocumentWithVT).startViewTransition === 'function';

/** 是否该给这次路由导航包一段整页过渡（不满足任一条件 = 原样瞬切） */
export const shouldUseRouteViewTransition = (): boolean => {
  if (!supportsViewTransition()) return false;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  /* 减少动效：连 shimmer 都关的用户不接受整页过渡 */
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  /* 后台页：快照冻结没有意义，还可能干扰切回时的渲染 */
  if (document.visibilityState !== 'visible') return false;
  /* 调试逃生口：?novt=1 强制瞬切 */
  if (new URLSearchParams(window.location.search).get('novt') === '1') return false;
  return true;
};

/**
 * 把一次「会改 DOM 的导航」包进 View Transition。
 * 返回在过渡（含被 skip）结束后 resolve 的 Promise，调用方 `void / await` 均可。
 */
export const startRouteViewTransition = (run: () => Promise<unknown>): Promise<void> => {
  if (!shouldUseRouteViewTransition()) {
    return run().then(() => undefined);
  }
  const doc = document as DocumentWithVT;
  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition!(async () => {
      await run();
      /* 等新页树 patch 完即可返回 —— View Transition 在更新回调期间会暂停渲染，
         这里的 rAF 永远不会触发（实测冻结到 500ms 兜底才跳），绝不能等它。 */
      await nextTick();
    });
  } catch {
    /* API 存在但调用失败（如嵌套过渡冲突）：退回瞬切 */
    return run().then(() => undefined);
  }
  /* 慢网兜底：导航（chunk 下载等）超过 500ms 就放弃动画。
     skipTransition 不会中断更新回调本身 —— DOM 照常换到新页，只是不做动画，
     等价于改造前的瞬切基线。 */
  const timer = window.setTimeout(() => {
    try {
      transition.skipTransition();
    } catch {
      /* 已结束的过渡调用 skip 会抛；静默忽略 */
    }
  }, 500);
  return transition.finished.catch(() => undefined).finally(() => window.clearTimeout(timer));
};
