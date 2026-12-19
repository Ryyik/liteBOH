import { create } from 'zustand'
import type { LinkedMessage, TranslationMessage } from '../i18n/index.js'
import { getAbortReason, throwIfAborted } from '../utils/abort.js'
import { resizeUploadImage } from '../utils/resizeUploadImage.js'
import { classifyApiError, getUploadErrorInfo, isRetryableApiError } from './api/errors.js'
import { saveFiles } from './chat/db.js'

/** 允许上传的图片扩展名：只接受多模态模型可读的位图格式 */
export const ACCEPTED_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif']
/** 选择文件对话框的过滤条件 */
export const ACCEPT = ACCEPTED_EXTS.map((ext) => `.${ext}`).join(',')
/** 单文件大小上限（MB） */
export const MAX_SIZE_MB = 64
export const MAX_COUNT = 50

/** 文件扩展名（小写，不含点）；没有扩展名时为空 */
export const getFileExt = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export const isAcceptedExt = (name: string) => ACCEPTED_EXTS.includes(getFileExt(name))

/** 各扩展名对应的 MIME：部分系统（如 Windows）给不出 file.type，按扩展名补齐 */
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** 添加前校验：格式 → 大小 → 数量，任一不满足即整批不添加 */
export const validateFiles = (files: File[], currentCount: number): TranslationMessage | null => {
  if (files.some((file) => !isAcceptedExt(file.name))) {
    return { key: 'uploadUnsupportedFormat' }
  }
  const oversized = files.find((file) => file.size > MAX_SIZE_MB * 1024 * 1024)
  if (oversized) {
    return { key: 'uploadMaxMBSize', params: { size: MAX_SIZE_MB } }
  }
  if (currentCount + files.length > MAX_COUNT) {
    return { key: 'uploadMaxFiles', params: { count: MAX_COUNT } }
  }
  return null
}

/**
 * 本地入库失败在附件上显示的文案：本地校验失败直接用具体原因，其余统一「上传失败」。
 */
export const describeUploadError = (error: unknown): TranslationMessage => {
  if (classifyApiError(error) === 'serverBusy') {
    return { key: 'uploadServerBusy' }
  }
  if (getUploadErrorInfo(error)?.code === 'parseFailed') {
    return { key: 'uploadParseFailed' }
  }
  return { key: 'uploadFileStatusFailed' }
}

type NoticeListener = (notice: LinkedMessage) => void
const noticeListeners = new Set<NoticeListener>()

/** 订阅需要额外提示的上传失败，由界面层转成 toast */
export const onUploadNotice = (listener: NoticeListener) => {
  noticeListeners.add(listener)
  return () => {
    noticeListeners.delete(listener)
  }
}

/** 文件数或存储空间达到上限：附件上只放得下「上传失败」，原因另用 toast 说明 */
export const describeUploadQuota = (error: unknown): LinkedMessage | undefined => {
  const info = getUploadErrorInfo(error)
  if (info?.code === 'fileCountLimit') {
    return { type: 'error', key: 'uploadFileCountLimit', params: { limit: info.limit ?? '' } }
  }
  if (info?.code === 'storageLimit') {
    return { type: 'error', key: 'uploadStorageLimit', params: { limit: info.limit ?? '' } }
  }
  return undefined
}

/**
 * 附件任务按附件的本地 id 登记：输入框选中即写入 IndexedDB 并标记完成，
 * 发送时直接复用本地原件（不再有远端上传步骤）。
 */
export type UploadTask =
  | { status: 'uploading' }
  | { status: 'done'; serverId: string }
  | { status: 'error'; error: TranslationMessage; retryable: boolean }

type UploadState = { tasks: Record<string, UploadTask> }

export const useUploads = create<UploadState>(() => ({ tasks: {} }))

const setTask = (id: string, task: UploadTask | null) =>
  useUploads.setState((state) => ({
    tasks: task
      ? { ...state.tasks, [id]: task }
      : Object.fromEntries(Object.entries(state.tasks).filter(([key]) => key !== id)),
  }))

/** 本地校验类失败：给出具体原因并标明重试是否有效 */
class LocalUploadError extends Error {
  readonly localMessage: TranslationMessage
  readonly retryable: boolean
  constructor(localMessage: TranslationMessage, retryable = false) {
    super(localMessage.key)
    this.name = 'LocalUploadError'
    this.localMessage = localMessage
    this.retryable = retryable
  }
}

const describeLocalUploadError = (error: unknown): { error: TranslationMessage; retryable: boolean } =>
  error instanceof LocalUploadError
    ? { error: error.localMessage, retryable: error.retryable }
    : { error: describeUploadError(error), retryable: isRetryableApiError(error) }

const pending = new Map<string, { promise: Promise<string>; controller: AbortController }>()

/**
 * 把图片原件写入本地 IndexedDB 的 files store：先按长边上限缩放，再落盘。
 * 返回值是本地附件 id，作为附件关系的 serverId（与原件主键同源，不再有远端 file_id）。
 */
const storeImage = async (
  id: string,
  blob: Blob,
  name: string,
  signal: AbortSignal
): Promise<string> => {
  throwIfAborted(signal)
  const type = blob.type || MIME_BY_EXT[getFileExt(name)] || ''
  if (!isAcceptedExt(name) || !isImage(type)) {
    throw new LocalUploadError({ key: 'uploadUnsupportedFormat' })
  }
  if (blob.size > MAX_SIZE_MB * 1024 * 1024) {
    throw new LocalUploadError({ key: 'uploadMaxMBSize', params: { size: MAX_SIZE_MB } })
  }
  let stored: Blob
  try {
    const file = blob instanceof File ? blob : new File([blob], name, { type })
    stored = await resizeUploadImage(file, signal)
  } catch {
    if (signal.aborted) {
      throw getAbortReason(signal)
    }
    // 图片无法解码 / 缩放：重试同样会失败，提示解析失败且不提供重试入口
    throw new LocalUploadError({ key: 'uploadParseFailed' })
  }
  throwIfAborted(signal)
  await saveFiles([{ id, blob: stored }])
  return id
}

/** 开始（或复用进行中的）本地入库，返回本地附件 id；失败时任务记为 error 并抛出原错误 */
export const uploadAttachment = (
  _apiKey: string,
  id: string,
  blob: Blob,
  name: string,
  isImageFile: boolean
): Promise<string> => {
  const current = pending.get(id)
  if (current) {
    return current.promise
  }
  const controller = new AbortController()
  setTask(id, { status: 'uploading' })
  const promise = (async () => {
    if (!isImageFile) {
      throw new LocalUploadError({ key: 'uploadUnsupportedFormat' })
    }
    return storeImage(id, blob, name, controller.signal)
  })()
    .then((localId) => {
      setTask(id, { status: 'done', serverId: localId })
      return localId
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted) {
        setTask(id, null)
      } else {
        const info = describeLocalUploadError(error)
        setTask(id, { status: 'error', error: info.error, retryable: info.retryable })
        const notice = describeUploadQuota(error)
        if (notice) {
          for (const listener of noticeListeners) {
            listener(notice)
          }
        }
      }
      throw error
    })
    .finally(() => pending.delete(id))
  pending.set(id, { promise, controller })
  return promise
}

export const cancelUpload = (id: string) => {
  pending.get(id)?.controller.abort()
  setTask(id, null)
}

const VIEW_MIME_BY_EXT: Record<string, string> = {
  ...MIME_BY_EXT,
  apng: 'image/png',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  pjp: 'image/jpeg',
  pjpeg: 'image/jpeg',
  bmp: 'image/bmp',
  dib: 'image/bmp',
  ico: 'image/x-icon',
  cur: 'image/x-icon',
  avif: 'image/avif',
  avifs: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
}

/** 展示附件时只按后缀确定类型。 */
export const getFileViewType = (name: string) => {
  const ext = getFileExt(name)
  return Object.hasOwn(VIEW_MIME_BY_EXT, ext) ? VIEW_MIME_BY_EXT[ext] : ''
}

/** 取文件的 MIME：优先用浏览器给出的类型，缺失时按扩展名推断 */
export const resolveMimeType = (file: File) => file.type || MIME_BY_EXT[getFileExt(file.name)] || ''

export const isImage = (mimeType: string) => mimeType.startsWith('image/')

/** 文件扩展名（大写），用于卡片元信息 */
export const getExtension = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : ''
}

export const formatSize = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}
