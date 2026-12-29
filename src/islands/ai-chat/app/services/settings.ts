import { create } from 'zustand'
import { normalizeLocation, type UserLocation } from './location.js'

export type Locale = 'zh-CN' | 'en-US'

/**
 * 主题偏好已移除（plans/054 · Lane A）：主题唯一真源是主站 `theme-manager`，
 * 岛只跟随（`app/app/theme.ts`），不再有自己的 light/dark/system 偏好与存储。
 */

/** 形态：chat = 纯对话；work = Bolek Work（右侧工作台 + create_artifact） */
export type Surface = 'chat' | 'work'

/** 本机设置，存 localStorage：API Key、语言、位置、形态、侧边栏收起状态 */
type Settings = {
  apiKey: string | null
  locale: Locale
  location: UserLocation | null
  thinking: boolean
  search: boolean
  surface: Surface
  siderCollapsed: boolean
}

const KEYS = {
  apiKey: 'boh-ai:api-key',
  locale: 'boh-ai:locale',
  location: 'boh-ai:location',
  thinking: 'boh-ai:thinking',
  search: 'boh-ai:search',
  surface: 'boh-ai:surface',
  siderCollapsed: 'boh-ai:sider-collapsed',
  /** 旧 demo 键 → 新键的迁移映射（一次性，读到旧值即迁移并删除旧键）。 */
  legacy: {
    apiKey: 'chat-demo:api-key',
    locale: 'chat-demo:locale',
    location: 'chat-demo:location',
    thinking: 'chat-demo:thinking',
    search: 'chat-demo:search',
    siderCollapsed: 'chat-demo:sider-collapsed',
  } as Record<string, string>,
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/**
 * 读设置：优先新键 `boh-ai:*`；读不到时尝试旧 demo 键 `chat-demo:*`，读到即迁到新键并删旧键
 * （老用户升级后不丢已选语言 / 位置 / 侧栏收起态等）。
 */
const readSetting = (name: keyof typeof KEYS.legacy): string | null => {
  const value = read(KEYS[name as keyof typeof KEYS] as string)
  if (value !== null) return value
  const legacy = read(KEYS.legacy[name])
  if (legacy !== null) {
    write(KEYS[name as keyof typeof KEYS] as string, legacy)
    write(KEYS.legacy[name], null)
  }
  return legacy
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = readSetting('locale')
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(readSetting('location') ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

export const useSettings = create<Settings>(() => ({
  apiKey: readSetting('apiKey'),
  locale: initialLocale(),
  location: initialLocation(),
  thinking: readSetting('thinking') === 'true',
  search: readSetting('search') === 'true',
  surface: read(KEYS.surface) === 'work' ? 'work' : 'chat',
  siderCollapsed: readSetting('siderCollapsed') === 'true',
}))

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setApiKey = (apiKey: string | null) => {
  write(KEYS.apiKey, apiKey)
  useSettings.setState({ apiKey })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSurface = (surface: Surface) => {
  write(KEYS.surface, surface)
  useSettings.setState({ surface })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
