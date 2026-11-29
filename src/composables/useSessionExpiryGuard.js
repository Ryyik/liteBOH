/**
 * 会话过期守卫 —— 受保护页面（摄影集列表 / 编辑器 / 相机 / 通知设置）的**单一真源**。
 *
 * 背景（2026-11-29 SDD Task 13 返修）：第一版只给每个页面各挂一个
 * `watch(sessionExpiryVersion, …)` 做「过期时清空」，但漏掉了三件事，
 * 且四份拷贝各写各的、难以在 Node 测试里做真实状态断言。这里把四类行为收成一处：
 *
 *  1. **过期态挂载**（mount-while-expired）：进入页面时若会话已过期，必须
 *     `isBlocked()` 命中 → 跳过私密数据加载 / 不启动相机，而不是照常 load 一遍
 *     再把结果渲染出来（模板 `v-if="sessionExpired"` 只挡渲染，挡不住 `onMounted`）。
 *  2. **迟到请求**（late requests）：过期前发出的请求在过期清理之后才 resolve 时，
 *     绝不能把旧数据写回。做法是请求发起前 `captureGeneration()` 抓代次，
 *     resolve 后 `isStale(gen)` 判定（代次变了 **或** 已过期）→ 直接丢弃。
 *  3. **重登重初始化**（re-login reinit）：`sessionExpired` 由 true→false 且已登录
 *     时，`onRestore` 触发的回调重新 load / 重新初始化。过期本身不触发 restore。
 *  4. **过期清理**（expiry reset）：`sessionExpiryVersion` 每次 +1 触发一次
 *     `onExpire` 回调，页面在其中清空本地私密状态。
 *
 * 代次直接用 store 的 `sessionExpiryVersion`：它在每次过期时 +1，重登不改它，
 * 所以「过期前发出、重登后才 resolve」的请求代次必然与当前不一致 → 天然被丢弃。
 */
import { storeToRefs } from 'pinia';
import { watch } from 'vue';
import { useAuthStore } from '@/stores/auth';

export function useSessionExpiryGuard() {
  const authStore = useAuthStore();
  const { sessionExpired, sessionExpiryVersion, isLoggedIn } = storeToRefs(authStore);

  /** 过期态挂载判据：为真时页面不得加载私密数据 / 启动相机。 */
  const isBlocked = () => sessionExpired.value;

  /** 请求发起前抓一个代次快照。 */
  const captureGeneration = () => sessionExpiryVersion.value;

  /** 迟到请求判据：代次已变或当前已过期 → 结果作废，不得写回。 */
  const isStale = (generation) => generation !== sessionExpiryVersion.value || sessionExpired.value;

  /**
   * 注册「过期时清理」回调。返回值是 watch 的停止句柄（组件内 setup 调用时
   * 随组件卸载自动释放，测试里可手动 stop）。
   */
  const onExpire = (handler) =>
    watch(sessionExpiryVersion, (version) => {
      // version 初值 0，仅「真正发生过一次过期」（>=1）才回调，避免首帧误触发。
      if (!version) return;
      handler(version);
    });

  /**
   * 注册「重登恢复」回调：仅当 sessionExpired true→false 且确实已登录时触发。
   * 初始与过期导致的 false→true 都不会触发它。
   */
  const onRestore = (handler) =>
    watch(
      () => sessionExpired.value,
      (now, previous) => {
        if (previous === true && now === false && isLoggedIn.value) handler();
      },
    );

  return {
    sessionExpired,
    sessionExpiryVersion,
    isLoggedIn,
    isBlocked,
    captureGeneration,
    isStale,
    onExpire,
    onRestore,
  };
}
