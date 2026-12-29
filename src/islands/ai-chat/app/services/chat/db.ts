import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb'
import { currentDbName, dbNameForOwner, LEGACY_DB_NAME } from './owner-id.js'
import { toSessionSummary, type Session, type SessionSummary } from './types.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 12

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null
/** 当前连接对应的库名（owner 切换时重开） */
let dbPromiseName = ''
/**
 * 当前会话绑定的归属人库名（plans/054 · Lane C）：由 store 在 initChat 时显式绑定。
 * 不能每次操作都现读 localStorage 的登录态 —— 登录态刚变、store 还没完成换号重置的窗口里，
 * 上一归属人在飞回复的收尾落盘会写进新归属人的库（跨账号串数据）。
 * 未绑定（如全局 AI 岛直接落盘的会话交接）时退回此刻登录态。
 */
let boundDbName = ''

/** 绑定当前归属人（store 的 initChat 调用）；之后的读写 / 旧库认领都落在这个人的分库。 */
export const bindOwner = (ownerId: string): void => {
  boundDbName = dbNameForOwner(ownerId)
}

/** 解除归属人绑定（岛卸载时调用）：之后的读写按当时的登录态现算，避免绑定停在旧账号上。 */
export const unbindOwner = (): void => {
  boundDbName = ''
}

/** 关闭并丢弃当前连接（owner 切换 / 测试用；下次操作按新 owner 重新 openDB）。 */
export const closeDB = async (): Promise<void> => {
  const pending = dbPromise
  dbPromise = null
  dbPromiseName = ''
  if (pending) {
    try {
      const db = await pending
      db.close()
    } catch {
      // 打开失败或已关闭：忽略
    }
  }
}

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
// plans/054 · Lane C：库名按「归属人」分库（`boh-ai-chat:u_<id>` / `boh-ai-chat:guest`），
// 换账号 / 登出即换库，上一账号的会话不会被下一个访客看见。
const openOwnerDB = (name: string) =>
  openDB<ChatDB>(name, DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
    },
  })

const getDB = (): Promise<IDBPDatabase<ChatDB>> => {
  const name = boundDbName || currentDbName()
  if (dbPromise && dbPromiseName === name) return dbPromise
  // owner 变了（或首次）：丢弃旧连接，按新 owner 的库重新打开。
  const previous = dbPromise
  dbPromise = null
  dbPromiseName = name
  if (previous) {
    void previous.then((db) => db.close()).catch(() => {})
  }
  const next = openOwnerDB(name).catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    if (dbPromiseName === name) {
      dbPromise = null
      dbPromiseName = ''
    }
    throw error
  })
  dbPromise = next
  return next
}

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await (await getDB()).getAll('sessionSummaries')).map(toSessionSummary)

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getDB()).get('sessions', id)

/**
 * 旧单库 `chat-demo` → 归属人分库 的一次性认领（plans/054 · Lane C）。
 * 旧库存在且有数据时，全部搬进「当前归属人」的库（同 id 覆盖）并删掉旧库；返回迁移的会话数。
 * 不抛错：失败保持旧库原样，下次进入再试（用户数据不丢）。
 */
export const migrateLegacyChatDb = async (): Promise<number> => {
  try {
    const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : []
    if (!dbs.some((info) => info.name === LEGACY_DB_NAME)) return 0
    const reopened = await openDB<ChatDB>(LEGACY_DB_NAME, DB_VERSION)
    const sessions = await reopened.getAll('sessions')
    const summaries = await reopened.getAll('sessionSummaries')
    const files = await reopened.getAll('files')
    reopened.close()
    if (!sessions.length && !summaries.length && !files.length) {
      await deleteDB(LEGACY_DB_NAME, { blocked: () => {} })
      return 0
    }
    const target = await getDB()
    const tx = target.transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
    await Promise.all([
      (async () => {
        for (const session of sessions) {
          await tx.objectStore('sessions').put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
      })(),
      tx.done,
    ])
    await deleteDB(LEGACY_DB_NAME, { blocked: () => {} })
    return sessions.length
  } catch (error) {
    console.error('[storage] migrate legacy chat db failed', error)
    return 0
  }
}

export const saveSession = async (session: Session): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.title = title
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  if (!files.length) {
    return
  }
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

/** 删除指定本地原件（草稿附件移除 / 清空时回收，不触碰仍被会话引用的原件）。 */
export const deleteFiles = async (ids: readonly string[]): Promise<void> => {
  if (!ids.length) {
    return
  }
  const tx = (await getDB()).transaction('files', 'readwrite')
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done])
}

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSessions = async (sessions: Session[]): Promise<void> => {
  if (!sessions.length) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([...sessions.map((session) => tx.store.add(session)), tx.done])
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/** 回填 MIME，保留归档中的 isImage 标识。 */
export const updateStagingFileTypes = async (
  types: ReadonlyMap<string, string>,
  sessionIds: ReadonlySet<string>
): Promise<void> => {
  if (sessionIds.size === 0) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const id of sessionIds) {
          const session = await tx.store.get(id)
          if (!session) {
            continue
          }
          let changed = false
          for (const message of session.messages) {
            if (message.role !== 'user') {
              continue
            }
            for (const file of message.files) {
              const type = types.get(file.id) ?? ''
              if (file.mimeType !== type) {
                file.mimeType = type
                changed = true
              }
            }
          }
          if (changed) {
            await tx.store.put(session)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging'],
    'readwrite'
  )
  const move = async (from: 'sessionsStaging' | 'filesStaging', to: 'sessions' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'sessions') {
        await tx.objectStore('sessionSummaries').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'sessions') {
          const summary = storedSummary(cursor.value as Session)
          await tx.objectStore('sessionSummaries').put(summary)
          summaries.push(toSessionSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('sessionsStaging', 'sessions'), move('filesStaging', 'files'), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  console.error(`[storage] ${action} failed`, error)
}
