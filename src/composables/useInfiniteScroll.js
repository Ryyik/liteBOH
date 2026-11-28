/**
 * useInfiniteScroll — 无限滚动哨兵的唯一实现（plans/045 B3，2026-11-28）
 *
 * 收编全站手写的「IntersectionObserver + sentinel + hasMore/loading 守卫 +
 * 状态变化后 disconnect 重挂」四件套。此前 6 处各写一份（Messages×2 /
 * CommunityTab / Newsroom / HomeFooter / useForumVirtualFeed），共性与差异
 * 普查见 plans/045 §5。
 *
 * ── 用法 ────────────────────────────────────────────────────────────
 *   const sentinel = ref(null);
 *   const { observe, disconnect } = useInfiniteScroll(sentinel, loadMore, {
 *     rootMargin: '320px 0px',
 *     enabled: () => hasMore.value && !loading.value,   // observe 时与命中时各判一次
 *   });
 *   // 数据装载 / 筛选变化后：observe() 重新挂（内部先断旧的）
 *   // 卸载自动清理（onScopeDispose），宿主不必手写 onUnmounted disconnect。
 *
 * ── 与手写版的差异（都是有意为之）──────────────────────────────────
 *   · `enabled` 是**函数**不是布尔：宿主的守卫读 ref，闭包每次求值，
 *     不存在「捕获了旧值」的问题；
 *   · `once`：命中一次即自断（首页归档区那种「滚到就加载、之后不再监听」）；
 *   · `fallback`：IntersectionObserver 不可用（老引擎 / 测试环境）时的兜底
 *     （HomeFooter 的口径：直接加载第一页，不要无声空白）；
 *   · `root` 可以是函数：虚拟列表的滚动容器在重建时才确定，届时求值。
 */
import { onScopeDispose } from 'vue';

export function useInfiniteScroll(target, onLoadMore, options = {}) {
  const {
    rootMargin = '200px',
    root = null,
    threshold = 0,
    once = false,
    enabled = () => true,
    fallback = null,
  } = options;

  let observer = null;
  let disposed = false;

  const supported = () => typeof IntersectionObserver !== 'undefined';

  const disconnect = () => {
    observer?.disconnect();
    observer = null;
  };

  /**
   * （重）挂哨兵。内部先断旧的 —— 宿主在数据装载 / 筛选切换后重复调用是
   * 预期用法；enabled() 为假时挂空（observer 为 null），等下次 observe 再试。
   */
  const observe = () => {
    if (disposed) return;
    disconnect();
    const el = target?.value;
    if (!el) return;
    if (!supported()) {
      // 兜底交给宿主（直接加载 / 静默），不视为错误
      fallback?.();
      return;
    }
    if (!enabled()) return;
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (!enabled()) return;
        onLoadMore();
        if (once) disconnect();
      },
      {
        rootMargin,
        threshold,
        root: typeof root === 'function' ? root() : root,
      },
    );
    observer.observe(el);
  };

  onScopeDispose(disconnect);

  return { observe, disconnect };
}
