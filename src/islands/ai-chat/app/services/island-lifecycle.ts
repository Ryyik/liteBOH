import { create } from 'zustand'

/**
 * 岛的全局激活态（plans/053 Task 13 评审修复）。
 *
 * `/ai-chat` 进了 `<KeepAlive>`：切走是 deactivate 而非 unmount，React 岛仍挂着，
 * 但 `boh-ai-active` / 主题类 / 触屏滚锁这些**全站副作用**必须随宿主失活关掉，
 * 否则会泄漏到其他路由（body 字体底色被改、dark 类残留、移动端页面滚不动）。
 *
 * 默认 `active: true`：`mount()` 挂载即激活；宿主 `onDeactivated` → `setActive(false)`。
 */
type IslandLifecycle = {
  active: boolean
}

export const useIslandActive = create<IslandLifecycle>(() => ({ active: true }))

/** 切岛激活态（幂等：同值不触发更新）。 */
export const setIslandActive = (active: boolean) => {
  if (useIslandActive.getState().active === active) {
    return
  }
  useIslandActive.setState({ active })
}

/** 同步读取激活态：给事件回调 / 非 React 路径用（失活时直接短路，避免 KeepAlive 缓存里的监听生效）。 */
export const isIslandActive = () => useIslandActive.getState().active
