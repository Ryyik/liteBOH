import { create } from 'zustand'
import { runAgentTurn } from '@/utils/ai/agent-engine.js'
import type { ToolOverride } from '@/utils/ai/agent-engine.js'
import { buildSystemPrompt } from '@/utils/ai/context-builder.js'
import { createToolRegistry, toolDefs } from '@/utils/ai/tools/registry.js'
import { loadRuntimeModels } from '@/utils/ai/transport.js'
import { createId } from '../../utils/id.js'
import { ApiError } from '../api/client.js'
import type { ChatModel } from '../api/types.js'
import { useUploads } from '../attachments.js'
import { useModelCapability, setModelState } from '../model-capability.js'
import { useSettings } from '../settings.js'
import { buildAgentHistory, buildUserAgentMessage } from './agent-bridge.js'
import { appendBranch, getVisibleMessages, normalizeSession, selectVersion } from './branches.js'
import * as db from './db.js'
import { getOwnerId, subscribeOwner } from './owner-id.js'
import {
  clearAllDrafts,
  clearDraft,
  clearSentDraft,
  getDraft,
  prepareDraftMessage,
} from './drafts.js'
import { createLatestReminder } from './latestReminder.js'
import { applyEngineEvent, canContinueReply, settleReply } from './reply.js'
import {
  toSessionSummary,
  type AssistantMessage,
  type Message,
  type Session,
  type SessionSummary,
  type UserMessage,
} from './types.js'

/** 主站适配：模型 id 来自运行时配置；未选过就先留空，由输入区的选择器回填第一个可用模型。 */
const MODEL_KEY = 'boh-ai-chat:model'
let MODEL: ChatModel = (localStorage.getItem(MODEL_KEY) as ChatModel) || ''

/** demo：输入区模型选择器切换后立即生效，并跨刷新保留；能力同步进 capability store（默认 chat） */
export const setChatModel = (model: ChatModel, capability = 'chat') => {
  MODEL = model
  localStorage.setItem(MODEL_KEY, model)
  setModelState(model, capability)
}
/** 当前生效的模型 id（选择器回显用） */
export const getChatModel = (): ChatModel => MODEL
/** 当前生效模型的能力（`chat` | `multimodal` …）：输入区据此决定是否渲染图片附件入口 */
export const getChatModelCapability = (): string => useModelCapability.getState().capability
/** 保留最近打开的详情；当前会话、生成中及尚未成功保存的会话不淘汰。 */
const SESSION_CACHE_LIMIT = 5

/** 允许自动补标题的请求；手动重命名后取消本轮标题写入，包含主动清空标题的情况。 */
const titleRequests = new Set<AbortController>()

type ChatState = {
  ready: boolean
  initError: boolean
  /** 历史导入或全部删除期间锁定交互，提交成功前仍展示原有记录。 */
  importingHistory: boolean
  /** 仅列表元数据，按 updatedAt 降序；流式消息更新不会改变此数组。 */
  sessions: SessionSummary[]
  sessionCache: Record<string, Session>
  sessionLoadErrors: Record<string, boolean>
  sessionSaveErrors: Record<string, boolean>
  /** null 表示新对话（欢迎页） */
  activeId: string | null
  /** 正在生成回复的会话 */
  streaming: Record<string, AbortController>
  /**
   * 下一轮请求的工具覆盖（斜杠 /web /memory /cloud 设置）：sendMessage / regenerateReply
   * 在派发那一轮时快照给 runAgentTurn，并在派发后清空，不跨轮次残留。
   */
  pendingToolOverride: ToolOverride | null
}

export const useChatStore = create<ChatState>(() => ({
  ready: false,
  initError: false,
  importingHistory: false,
  sessions: [],
  sessionCache: {},
  sessionLoadErrors: {},
  sessionSaveErrors: {},
  activeId: null,
  streaming: {},
  pendingToolOverride: null,
}))

const { getState: get, setState: set } = useChatStore

const sortSessions = (sessions: SessionSummary[]) =>
  [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

const getSession = (id: string) => {
  const cache = get().sessionCache
  return Object.hasOwn(cache, id) ? cache[id] : undefined
}

const getStreamController = (id: string) => {
  const streams = get().streaming
  return Object.hasOwn(streams, id) ? streams[id] : undefined
}

const sameSummary = (a: SessionSummary, b: SessionSummary) =>
  a.title === b.title && a.createdAt === b.createdAt && a.updatedAt === b.updatedAt

const sessionAccess = new Map<string, number>()
const unsavedSessions = new Set<string>()
const deletingSessions = new Set<string>()
const deletionTasks = new Set<Promise<boolean>>()
const streamFlushes = new Map<string, () => void>()
let accessSequence = 0
let historyEpoch = 0
let initTask: Promise<void> | undefined
const sessionLoads = new Map<string, { promise: Promise<void> }>()

const touchSession = (id: string) => sessionAccess.set(id, ++accessSequence)

const trimSessionCache = () => {
  const state = get()
  const ids = Object.keys(state.sessionCache)
  if (ids.length <= SESSION_CACHE_LIMIT) {
    return
  }
  const removable = ids
    .filter(
      (id) =>
        id !== state.activeId &&
        !Object.hasOwn(state.streaming, id) &&
        !unsavedSessions.has(id) &&
        !deletingSessions.has(id)
    )
    .sort((a, b) => (sessionAccess.get(a) ?? 0) - (sessionAccess.get(b) ?? 0))
  const evicted = new Set(removable.slice(0, ids.length - SESSION_CACHE_LIMIT))
  for (const id of evicted) {
    sessionAccess.delete(id)
  }
  if (evicted.size > 0) {
    set({
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !evicted.has(id))
      ),
    })
  }
}

const updateSession = (id: string, update: (session: Session) => Session) =>
  set((state) => {
    const previous = Object.hasOwn(state.sessionCache, id) ? state.sessionCache[id] : undefined
    if (!previous) {
      return state
    }
    const session = update(previous)
    if (session === previous) {
      return state
    }
    return {
      sessionCache: { ...state.sessionCache, [id]: session },
      sessions: sameSummary(previous, session)
        ? state.sessions
        : sortSessions(
            state.sessions.map((summary) =>
              summary.id === id ? toSessionSummary(session) : summary
            )
          ),
    }
  })

const updateReply = (sessionId: string, reply: AssistantMessage) =>
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === reply.id
        ? { ...reply, parentId: message.parentId, selectedChildId: message.selectedChildId }
        : message
    ),
  }))

const persist = (sessionId: string) => {
  const session = getSession(sessionId)
  if (session) {
    unsavedSessions.add(sessionId)
    if (deletingSessions.has(sessionId)) {
      return
    }
    const epoch = historyEpoch
    // 附件原件已在选图时由 uploadAttachment 缩放后写入 IndexedDB files store（按本地 id）；
    // 落盘会话只写 sessions / sessionSummaries，绝不再回写原始 File 覆盖缩放后的 Blob。
    void db
      .saveSession(session)
      .then(() => {
        if (epoch !== historyEpoch || !getSession(sessionId)) {
          return
        }
        if (getSession(sessionId) === session) {
          unsavedSessions.delete(sessionId)
          set((state) => ({
            sessionSaveErrors: Object.fromEntries(
              Object.entries(state.sessionSaveErrors).filter(([id]) => id !== sessionId)
            ),
          }))
          trimSessionCache()
        }
      })
      .catch((error: unknown) => {
        db.reportStorageError('save session')(error)
        if (epoch === historyEpoch && getSession(sessionId)) {
          set((state) => ({
            sessionSaveErrors: { ...state.sessionSaveErrors, [sessionId]: true },
          }))
        }
      })
  }
}

export const retrySaveSessions = () => {
  if (!get().importingHistory) {
    unsavedSessions.forEach(persist)
  }
}

/** 离开前先合并尚未绘制的增量；隐藏期间浏览器可能暂停动画帧。 */
export const bindChatPersistence = () => {
  const save = () => {
    if (get().importingHistory) {
      return
    }
    for (const [id, flush] of streamFlushes) {
      flush()
      persist(id)
    }
    for (const id of unsavedSessions) {
      if (!streamFlushes.has(id)) {
        persist(id)
      }
    }
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      save()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', save)
  }
}

/**
 * 归属人（plans/054 · Lane C）变化时重置内存态并重读该归属人的库：
 * 中止在飞请求、清草稿/缓存/选择态，关旧库连接，再按新 owner 的库重新 initChat。
 * 账号切换与登出都走这里；不丢「当前是否在导入/替换历史」的互斥由调用方保证。
 * 注意：在 initChat 重新绑定归属人之前，db 仍绑在旧归属人上 —— 被中止回复的收尾落盘
 * 只会写回旧归属人的库，不会串进新归属人的分库。
 */
const resetForOwner = async () => {
  for (const controller of Object.values(get().streaming)) {
    controller.abort()
  }
  await Promise.all(deletionTasks)
  historyEpoch += 1
  initTask = undefined
  sessionLoads.clear()
  sessionAccess.clear()
  unsavedSessions.clear()
  streamFlushes.clear()
  clearAllDrafts()
  await waitForIdle().catch(() => {})
  await db.closeDB()
  set({
    ready: false,
    initError: false,
    sessions: [],
    sessionCache: {},
    sessionLoadErrors: {},
    sessionSaveErrors: {},
    activeId: null,
  })
  await initChat()
}

/**
 * 绑定归属人监听（App 挂载时调一次）：主站登录 / 登出 / 换号后，本地会话按其账号分库隔离。
 * 返回清理函数（解绑监听并解除 db 的归属绑定，避免岛卸载后残留旧归属）。
 */
export const initOwnerBinding = (): (() => void) => {
  const stopOwner = subscribeOwner((_owner) => {
    if (get().importingHistory) return
    void resetForOwner()
  })
  return () => {
    stopOwner()
    // 被中止的回复在 finally 里还会 persist 一次；必须等它落完盘再解除绑定，
    // 否则这次落盘会退回「现读登录态」而写进新归属人的库。
    if (Object.keys(get().streaming).length === 0) {
      db.unbindOwner()
    } else {
      void waitForIdle().then(() => db.unbindOwner())
    }
  }
}

/** 当前 store 绑定的归属人 id（测试 / 调试用）。 */
export const currentChatOwner = (): string => getOwnerId()

/** 按当前开关创建回复：深度思考对应 thinking，智能搜索控制 deepseek_web_search。 */
const createReply = (): AssistantMessage => {
  const { thinking, search } = useSettings.getState()
  return {
    id: createId(),
    role: 'assistant',
    createdAt: Date.now(),
    model: MODEL,
    thinking,
    search,
    prefix: true,
    status: 'pending',
    blocks: [],
  }
}

/** 仍在生成中的回复（页面关闭或导出时未结束）按「已停止」处理 */
const settleInterrupted = (session: Session): Session => {
  if (
    !session.messages.some(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
    )
  ) {
    return session
  }
  return {
    ...session,
    messages: session.messages.map((m) =>
      m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
        ? settleReply(m, 'stopped', session.updatedAt)
        : m
    ),
  }
}

export const initChat = (): Promise<void> => {
  if (get().ready) {
    return Promise.resolve()
  }
  if (initTask) {
    return initTask
  }
  const epoch = historyEpoch
  set({ initError: false })
  initTask = (async () => {
    try {
      // 把 db 显式绑到本次初始化读到的归属人：之后换号重置期间，旧归属人的在飞回复收尾仍写旧库。
      db.bindOwner(getOwnerId())
      // 旧单库 chat-demo 的一次性认领（plans/054 · Lane C）：迁到当前归属人的分库后再读列表。
      await db.migrateLegacyChatDb()
      const summaries = await db.loadSessionSummaries()
      if (epoch === historyEpoch) {
        set({ ready: true, sessions: sortSessions(summaries) })
      }
    } catch (error) {
      if (epoch === historyEpoch) {
        set({ initError: true })
        db.reportStorageError('read local sessions')(error)
      }
    } finally {
      if (epoch === historyEpoch) {
        initTask = undefined
      }
    }
  })()
  return initTask
}

/** 同一会话合并并发读取；切换只改变 activeId，旧请求不会把界面切回去。 */
const ensureSessionLoaded = (id: string): Promise<void> => {
  if (getSession(id)) {
    return Promise.resolve()
  }
  const pending = sessionLoads.get(id)
  if (pending) {
    return pending.promise
  }
  const epoch = historyEpoch
  set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: false } }))
  const load = { promise: Promise.resolve() }
  sessionLoads.set(id, load)
  load.promise = (async () => {
    try {
      const stored = await db.loadSession(id)
      if (epoch !== historyEpoch || sessionLoads.get(id) !== load) {
        return
      }
      const summary = get().sessions.find((session) => session.id === id)
      if (!summary) {
        return
      }
      if (!stored) {
        throw new Error(`Session ${id} is missing from local storage`)
      }
      const settled = settleInterrupted(normalizeSession(stored))
      // 读取期间可能已在列表重命名，保留最新元数据，不能让旧读取覆盖它。
      const session = sameSummary(settled, summary) ? settled : { ...settled, ...summary }
      touchSession(id)
      set((state) => ({ sessionCache: { ...state.sessionCache, [id]: session } }))
      if (session !== stored) {
        persist(id)
      }
      trimSessionCache()
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        db.reportStorageError('read session')(error)
      }
    } finally {
      if (sessionLoads.get(id) === load) {
        sessionLoads.delete(id)
      }
    }
  })()
  return load.promise
}

/** 等所有回复的收尾（落盘）完成 */
const waitForIdle = (sessionId?: string) =>
  new Promise<void>((resolve) => {
    const isIdle = (state: ChatState) =>
      sessionId === undefined
        ? Object.keys(state.streaming).length === 0
        : !Object.hasOwn(state.streaming, sessionId)
    if (isIdle(get())) {
      resolve()
      return
    }
    const unsubscribe = useChatStore.subscribe((state) => {
      if (isIdle(state)) {
        unsubscribe()
        resolve()
      }
    })
  })

/**
 * 替换历史对话：先写入暂存，成功后原子替换旧记录；写入为空即删除全部会话与附件。
 * 期间停止生成并禁止修改会话；失败时清除暂存，保留原有记录。
 */
export const replaceHistory = async (write: () => Promise<void>): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History replacement is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    // 已开始的单条删除先同步到内存，避免本次替换失败后列表残留已被删除的记录。
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    await db.clearStaging()
    let summaries: SessionSummary[]
    try {
      await write()
      summaries = await db.commitStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history replacement'))
      throw error
    }
    sessionAccess.clear()
    unsavedSessions.clear()
    clearAllDrafts()
    set({
      ready: true,
      initError: false,
      sessions: sortSessions(summaries),
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
    })
    return summaries.length
  } finally {
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId, ready } = get()
    // 替换失败时恢复被取消的详情读取，原有记录继续可用。
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    } else if (!ready) {
      void initChat()
    }
  }
}

export type ImageUploadLimitCardInfo = {
  title: string;
  message: string;
  limit: number;
  used: number;
  tierLabel: string;
  action?: 'login';
};

/**
 * 往对话流追加一张「图片上传限额」提示卡（系统生成，不来自模型）。
 * targetSessionId 为空（欢迎页）时复用当前会话或新建一个会话，保证卡片一定落在对话流里。
 */
export const appendImageUploadLimitCard = (
  targetSessionId: string | null,
  info: ImageUploadLimitCardInfo
): string | null => {
  if (get().importingHistory) {
    return null
  }
  const now = Date.now()
  let sessionId = targetSessionId
  if (sessionId === null) {
    const active = get().activeId
    if (active && getSession(active)) {
      sessionId = active
    } else {
      const session: Session = {
        id: createId(),
        title: '',
        createdAt: now,
        updatedAt: now,
        messages: [],
        rootMessageId: null,
      }
      sessionId = session.id
      touchSession(session.id)
      set((state) => ({
        sessions: [toSessionSummary(session), ...state.sessions],
        sessionCache: { ...state.sessionCache, [session.id]: session },
        activeId: session.id,
      }))
    }
  }
  const target = getSession(sessionId)
  if (!target) {
    return null
  }
  const history = getVisibleMessages(target)
  const card = {
    kind: 'upload_limit' as const,
    id: createId(),
    title: info.title,
    message: info.message,
    limit: info.limit,
    used: info.used,
    tierLabel: info.tierLabel,
    ...(info.action ? { action: info.action } : {}),
  }
  const message: AssistantMessage = {
    id: createId(),
    role: 'assistant',
    createdAt: now,
    model: MODEL,
    prefix: false,
    status: 'done',
    blocks: [{ type: 'site_cards', cards: [card] }],
  }
  updateSession(sessionId, (session) => ({
    ...appendBranch(session, history.at(-1)?.id ?? null, [message]),
    updatedAt: now,
  }))
  persist(sessionId)
  return sessionId
}

export const newChat = () => {
  if (!get().importingHistory) {
    set({ activeId: null })
    trimSessionCache()
  }
}

/** 设置下一轮的工具覆盖；传 null 清空（/web /memory /cloud 切换，发送后自动清空）。 */
export const setPendingToolOverride = (override: ToolOverride | null) => {
  set({ pendingToolOverride: override })
}

/**
 * 清空会话里的全部消息（/clear）：正在生成时先停流（停流收尾时消息已被清空，回复不会再写回），
 * 保留会话本身、标题与设置，清空后立即落盘。
 */
export const clearSession = (sessionId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId) || !getSession(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    stopReply(sessionId)
  }
  updateSession(sessionId, (session) => ({
    ...session,
    messages: [],
    rootMessageId: null,
    updatedAt: Date.now(),
  }))
  persist(sessionId)
}

export const selectSession = (id: string) => {
  if (!get().importingHistory && get().sessions.some((session) => session.id === id)) {
    touchSession(id)
    set({ activeId: id })
    void ensureSessionLoaded(id)
    trimSessionCache()
  }
}

/**
 * 从外部交接打开指定会话（论坛内联卡 / 全局 AI 岛 → 全页）。
 * 先等本地会话列表就绪；交接方可能刚把会话直接写进 IndexedDB（当前摘要列表里还没有），
 * 缺条目时重读一次摘要并补进来，再走常规的 selectSession（设 activeId + 懒加载详情）。
 * 空 id / 列表里找不到该会话时静默忽略（交接可能指向已删除的会话）。
 */
export const openSessionFromHandoff = async (sessionId: string): Promise<void> => {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!id) {
    return
  }
  await initChat()
  if (!get().sessions.some((session) => session.id === id) && !get().importingHistory) {
    try {
      const summaries = await db.loadSessionSummaries()
      const summary = summaries.find((session) => session.id === id)
      if (summary && !get().importingHistory) {
        set((state) =>
          state.sessions.some((session) => session.id === id)
            ? state
            : { sessions: sortSessions([summary, ...state.sessions]) }
        )
      }
    } catch (error) {
      db.reportStorageError('read local sessions')(error)
    }
  }
  selectSession(id)
}

export const renameSession = (id: string, title: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const controller = getStreamController(id)
  if (controller) {
    titleRequests.delete(controller)
  }
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, title }))
    persist(id)
  } else {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, title } : session
      ),
    }))
    void db.renameSession(id, title).catch(db.reportStorageError('rename session'))
  }
}

/**
 * 删除会话；本地原件仅在没有其他会话引用时清理。远端文件不删：导入、编辑、重新生成都会复用同一个附件，
 * 同一服务端文件可能被多个会话引用，不维护引用计数。
 */
export const removeSession = (id: string): Promise<boolean> => {
  const task = removeSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

const removeSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // 等本会话的流收尾，避免删除之后又被收尾保存写回来。
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    await db.deleteSession(id)
    if (epoch !== historyEpoch) {
      return true
    }
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    clearDraft(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    return true
  } catch (error) {
    db.reportStorageError('delete session')(error)
    return false
  } finally {
    deletingSessions.delete(id)
    // 删除失败时保留会话，并保存停止生成后的最新状态。
    if (getSession(id)) {
      if (get().importingHistory) {
        unsavedSessions.add(id)
      } else {
        persist(id)
      }
    }
  }
}

export const stopReply = (sessionId: string) => getStreamController(sessionId)?.abort()

/**
 * 提交指定会话的最新草稿；null 表示新建会话。
 * 同步接收成功才清空草稿，附件原件由会话接管；保存失败仍通过保存入口重试。
 */
export const sendMessage = (targetSessionId: string | null) => {
  if (get().importingHistory || !get().ready) {
    return false
  }
  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const { text, files } = prepared
  const now = Date.now()
  let sessionId = targetSessionId
  if (
    sessionId !== null &&
    (deletingSessions.has(sessionId) || getStreamController(sessionId) || !getSession(sessionId))
  ) {
    return false
  }
  if (sessionId === null) {
    const session: Session = {
      id: createId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: [],
      rootMessageId: null,
    }
    sessionId = session.id
    touchSession(session.id)
    set((state) => ({
      sessions: [toSessionSummary(session), ...state.sessions],
      sessionCache: { ...state.sessionCache, [session.id]: session },
      activeId: session.id,
    }))
  }
  const current = getSession(sessionId)
  if (!current) {
    return false
  }
  const history = getVisibleMessages(current)
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: files.map(({ id, serverId, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      name,
      size,
      isImage,
      mimeType,
    })),
    createdAt: now,
  }
  const reply = createReply()
  updateSession(sessionId, (session) => ({
    ...appendBranch(session, history.at(-1)?.id ?? null, [question, reply]),
    updatedAt: now,
  }))
  persist(sessionId)
  clearSentDraft(targetSessionId)
  // 下一轮工具覆盖只作用于这一轮：派发给引擎后立刻清空，失败/停止也不回滚
  const override = get().pendingToolOverride
  void streamReply(sessionId, reply, { history, question, override: override ?? undefined })
  if (override) {
    setPendingToolOverride(null)
  }
  return true
}

/** 重新生成当前路径上的回答：在原问题下新增版本，不覆盖旧回答和后续对话。 */
export const regenerateReply = (sessionId: string, messageId?: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index =
    messageId === undefined ? path.length - 1 : path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  if (question?.role !== 'user' || path[index]?.role !== 'assistant') {
    return
  }
  const history = path.slice(0, index - 1)
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  // 重新生成同样算「下一轮」：读取并消费 pendingToolOverride
  const override = get().pendingToolOverride
  void streamReply(sessionId, reply, { history, question, override: override ?? undefined })
  if (override) {
    setPendingToolOverride(null)
  }
}

/** 编辑提问后新增同父版本，保留原文件；旧问题的所有回答与后续对话仍可切回。 */
export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return false
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const previous = path[index]
  const text = content.trim()
  if (previous?.role !== 'user' || (!text && previous.files.length === 0)) {
    return false
  }
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: previous.files,
    createdAt: Date.now(),
  }
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, path[index - 1]?.id ?? null, [question, reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, index), question })
  return true
}

export const selectMessageVersion = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => selectVersion(session, messageId))
  persist(sessionId)
}

/** 继续最后一条未完成的回答：保留原消息与开关，仅将新流的内容追加到原块之后。 */
export const continueReply = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const question = path.at(-2)
  const previous = path.at(-1)
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.id !== messageId ||
    !canContinueReply(previous)
  ) {
    return
  }
  const { thinking, search } = useSettings.getState()
  const reply: AssistantMessage = {
    ...previous,
    // 未记录请求配置的回复，续写时使用默认模型和当前开关。
    model: previous.model ?? MODEL,
    thinking: previous.thinking ?? thinking,
    search: previous.search ?? search,
    status: 'pending',
    stopReason: undefined,
    stopDetails: undefined,
    error: undefined,
  }
  updateReply(sessionId, reply)
  updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, -2), question, prefix: previous })
}

/** 附件补传失败后重试：保留原回答位置，重新补传并请求 */
export const retryUpload = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const question = path[index - 1]
  const previous = path[index]
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.error?.kind !== 'upload'
  ) {
    return
  }
  const reply: AssistantMessage = { ...previous, status: 'pending', error: undefined }
  updateReply(sessionId, reply)
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, index - 1), question })
}

type Request = {
  history: Message[]
  question: UserMessage
  prefix?: AssistantMessage
  /** 本轮工具覆盖（pendingToolOverride 的派发快照）；只作用于这一轮请求 */
  override?: ToolOverride
}

/** 按模型 id 从运行时清单取 V2 引擎需要的 { modeId, modelId }；查不到时 mode 留空由服务端兜底。 */
const resolveAgentModel = async (modelId: ChatModel): Promise<{ modeId: string; modelId: string }> => {
  const models = await loadRuntimeModels()
  const match = models.find((model) => model.id === modelId)
  return match ? { modeId: match.modeId || '', modelId: match.id } : { modeId: '', modelId }
}

/** 引擎/传输层错误归一到回复错误结构：已分类的 ApiError 原样沿用，其余按状态码 / 网络 / 协议归类 */
const toReplyError = (error: unknown): NonNullable<AssistantMessage['error']> => {
  const rawCode = (error as { code?: unknown } | null)?.code
  const code = typeof rawCode === 'string' && rawCode ? rawCode : undefined
  if (error instanceof ApiError) {
    return {
      kind: error.kind,
      message: error.message,
      status: error.status,
      localMessage: error.localMessage,
      ...(code ? { code } : {}),
    }
  }
  const status =
    typeof (error as { status?: unknown } | null)?.status === 'number'
      ? (error as { status: number }).status
      : undefined
  const message = error instanceof Error ? error.message : String(error)
  if (status !== undefined) {
    return { kind: 'http', message, status, ...(code ? { code } : {}) }
  }
  if (
    error instanceof TypeError ||
    (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError'))
  ) {
    return { kind: 'network', message, ...(code ? { code } : {}) }
  }
  return { kind: 'protocol', message, ...(code ? { code } : {}) }
}

/** 会话还没有标题且本轮允许起标题时写入引擎返回的标题；没有时退回本轮提问前 18 字。 */
const applyGeneratedTitle = (
  sessionId: string,
  controller: AbortController,
  engineTitle: string | undefined,
  question: string
) => {
  if (!titleRequests.has(controller) || controller.signal.aborted || get().importingHistory) {
    return
  }
  const title = ((engineTitle ?? '').trim() || question.trim().slice(0, 18)).trim()
  if (!title) {
    return
  }
  updateSession(sessionId, (session) => (session.title ? session : { ...session, title }))
  titleRequests.delete(controller)
}

/**
 * 请求并消费流：走 V2 AgentEngine（工具循环在引擎内部，事件按动画帧刷新增量），
 * 完成、失败或停止后落盘。
 * 图片附件不再有远端上传步骤：是否随请求发送由当前模型 capability 决定（multimodal 才带图），
 * 图片从本地 IndexedDB 原件转 dataURL，历史仅最近 MAX_IMAGE_HISTORY 条带图。
 * 停止生成立即生效；工具步骤 / 站内卡片 / 产物只随事件写入回复块，不外抛到界面。
 */
const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {
  const controller = new AbortController()
  if (!getSession(sessionId)?.title) {
    titleRequests.add(controller)
  }
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  let reply = initial
  let frame = 0
  const flush = () => {
    cancelAnimationFrame(frame)
    frame = 0
    updateReply(sessionId, reply)
  }
  streamFlushes.set(sessionId, flush)

  try {
    // 续写沿用原回答快照，重新生成的快照独立保存。
    const latestReminder = request.prefix
      ? request.prefix.latestReminder
      : createLatestReminder(useSettings.getState())
    reply = { ...reply, latestReminder }
    updateReply(sessionId, reply)
    persist(sessionId)
    const { modeId, modelId } = await resolveAgentModel(initial.model ?? MODEL)
    // 形态在进入流式时快照一次：本轮内切换 surface 不改变已发出请求的 prompt 与工具闸门
    const surface = useSettings.getState().surface
    const tools = createToolRegistry()
    const images = getChatModelCapability() === 'multimodal'
    const history = await buildAgentHistory(request.history, undefined, { images })
    const userMessage = await buildUserAgentMessage(request.question, { images })
    const result = await runAgentTurn(
      {
        modeId,
        modelId,
        systemPrompt: buildSystemPrompt({ surface, tools: toolDefs(tools) }),
        history,
        userMessage,
        tools,
        override: request.override,
        surface,
        signal: controller.signal,
        title: titleRequests.has(controller),
      },
      (event) => {
        reply = applyEngineEvent(reply, event, Date.now())
        if (document.visibilityState === 'hidden') {
          flush()
        } else {
          frame ||= requestAnimationFrame(flush)
        }
      }
    )
    applyGeneratedTitle(sessionId, controller, result.title, request.question.content)
    reply = settleReply(reply, 'done', Date.now())
  } catch (error) {
    if (controller.signal.aborted) {
      reply = settleReply(reply, 'stopped', Date.now())
    } else {
      reply = settleReply(reply, 'error', Date.now(), toReplyError(error))
    }
  } finally {
    titleRequests.delete(controller)
    streamFlushes.delete(sessionId)
    cancelAnimationFrame(frame)
    updateReply(sessionId, reply)
    set((state) => ({
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    persist(sessionId)
  }
}
