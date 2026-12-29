/**
 * theme.ts — `/ai-chat` 的主题跟随（plans/054 · Lane A）。
 *
 * 改造前：V2 自带 `chat-demo:theme-preference` 偏好，把 `dark` / `light` 类与
 * `data-ds-dark-theme` 写到 `document.body`，把 `colorScheme` / `backgroundColor` 写到
 * `document.documentElement`。主站自己的主题系统在 `utils/theme-manager.js`：
 *   `html[data-theme]` + `html.dark` + `html[data-boh-material]`。
 * 两套并存 ⇒ 站点切深色 / 纯平时 `/ai-chat` 不跟随；V2 的 body 类在失活前后都是全站可见的副作用。
 *
 * 改造后：**主题唯一真源 = 主站**。V2 不保存任何主题偏好；只读 `html` 上的主题标记
 * （并监听 `theme-changed` / `html` 属性变化），把「当前是不是暗色」写到
 * `body.boh-ai-active` 的 `data-ds-dark-theme` 属性上（只在 island 激活时存在，
 * 失活 / 卸载即摘；不改 `html.dark` / `data-theme` / `colorScheme` / `theme-color`）。
 *
 * 为什么暗色标记仍挂 body：`theme.css` 的暗色 token 块与 `cards.css` 的暗色规则、以及
 * `Modal`/`Select`/`Tooltip`/`HoverCard`/`DragMask` 等 portal 浮层（挂在 body 下）
 * 都依赖 `body.boh-ai-active[data-ds-dark-theme]` 这一条选择器；不改它们即可整体迁移。
 * `body.boh-ai-active` 这个类由 `index.tsx` 的 applyGlobals 负责加/摘（仍属于全站副作用）。
 */

export type Theme = 'light' | 'dark'

/** 暗色标记属性（挂在 body，只在 island 激活时存在）。 */
export const DARK_ATTR = 'data-ds-dark-theme'

/** 主站当前解析后的主题（`theme-manager` 写的 `html[data-theme]` 与 `html.dark` 双标记）。 */
export const readSiteTheme = (): Theme => {
  const html = document.documentElement
  if (html.classList.contains('dark') || html.getAttribute('data-theme') === 'dark') {
    return 'dark'
  }
  return 'light'
}

let currentTheme: Theme | null = null

/** 把主站解析后的主题落到 body 的 data-ds-dark-theme（只动这一个属性）。 */
const applyTheme = (theme: Theme): void => {
  currentTheme = theme
  const body = document.body
  if (theme === 'dark') {
    body.setAttribute(DARK_ATTR, 'dark')
  } else {
    body.removeAttribute(DARK_ATTR)
  }
}

/** 同步一次：以主站主题为准。 */
const syncTheme = (): void => {
  applyTheme(readSiteTheme())
}

/**
 * 挂载前先把主题落到 body（避免首帧闪白）。
 * 返回解析后的主题，供需要的地方同步读取。
 */
export const applySiteTheme = (): Theme => {
  syncTheme()
  return currentTheme ?? 'light'
}

/**
 * 开始跟随主站主题：立即同步一次，之后监听 `theme-changed`（`theme-manager.applyTheme`
 * 派发）与 `html` 的 `class`/`data-theme`/`data-boh-material` 变更（兜底其它改主题的路径）。
 * 返回清理函数：撤监听并摘掉暗色属性（失活 / 卸载时调用，避免在别的路由上留属性）。
 */
export const setupTheme = (): (() => void) => {
  syncTheme()

  const onThemeChanged = (): void => {
    syncTheme()
  }
  window.addEventListener('theme-changed', onThemeChanged)

  const observer =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          syncTheme()
        })
      : null
  observer?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'data-boh-material'],
  })

  return () => {
    window.removeEventListener('theme-changed', onThemeChanged)
    observer?.disconnect()
    document.body.removeAttribute(DARK_ATTR)
    currentTheme = null
  }
}

/** 同步读取当前岛主题（已落位的 data-ds-dark-theme）；未同步时退回主站主题。 */
export const getTheme = (): Theme => {
  if (currentTheme) return currentTheme
  return readSiteTheme()
}
