/**
 * UserSpace 会话级标记（2026-12-22）。
 *
 * 用模块级变量替代此前挂在 window 上的两个全局属性：
 *   · __bohUserSpaceTabReplayed  —— tab 进场动画跳过标记（useUserSpaceTabTransition）
 *   · __bohBottomNavHasEntered   —— 底栏入场动画「只播一次」闩锁（UserSpaceBottomNav）
 *
 * 语义保持不变：同一 SPA 运行期内持久，整页刷新后重置（不做 sessionStorage 持久化）。
 */

let userSpaceTabReplayed = false;
let bottomNavEntered = false;

export function hasUserSpaceTabReplayed() {
  return userSpaceTabReplayed;
}

export function markUserSpaceTabReplayed() {
  userSpaceTabReplayed = true;
}

export function hasBottomNavEntered() {
  return bottomNavEntered;
}

export function markBottomNavEntered() {
  bottomNavEntered = true;
}

/** 仅供测试：重置两个会话标记 */
export function resetUserSpaceSessionFlags() {
  userSpaceTabReplayed = false;
  bottomNavEntered = false;
}
