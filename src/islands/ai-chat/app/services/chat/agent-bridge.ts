import type { AgentMessage } from '@/utils/ai/types.js'
import { getVisibleMessages } from './branches.js'
import { loadFile as loadStoredFile } from './db.js'
import { getContextRounds } from './reply.js'
import type { AssistantMessage, FileAttachment, Message, Session, UserMessage } from './types.js'

/**
 * 本地会话消息 ↔ V2 AgentEngine 的 OpenAI 角色消息。
 *
 * 只把可展示文本带进上下文：思考块 / tool_step / site_cards / artifact 块不进模型历史
 * （卡片 payload 由系统展示，模型只看工具返回的紧凑证据）；失败、被拒绝或没有正文的轮次跳过。
 * 图片附件只在模型 capability 为 multimodal 时转成 image_url 内容块（本地 IndexedDB 原件 →
 * dataURL），历史回放仅最近 MAX_IMAGE_HISTORY 条用户消息带图，更早的折叠成 `[图片]` 文本标记；
 * 单条消息最多 MAX_IMAGES_PER_MESSAGE 张、dataURL 总量不超过 MAX_IMAGE_DATAURL_BYTES，超限同样折叠成标记。
 */

/** 历史回放时附带图片 dataURL 的用户消息条数上限（防止 token 与请求体爆炸） */
export const MAX_IMAGE_HISTORY = 2

/** 单条用户消息最多随请求发送的图片数：超出的图片折叠成文本标记，不读取原件也不转 dataURL */
export const MAX_IMAGES_PER_MESSAGE = 4

/** 单条用户消息图片 dataURL 的总字节预算（base64 全 ASCII，字符串长度≈字节） */
export const MAX_IMAGE_DATAURL_BYTES = 8 * 1024 * 1024

export type AgentUserContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export type AgentUserMessageOptions = {
  /** 当前模型 capability 是否为 multimodal：false / 缺省时绝不把图片数据放进请求 */
  images?: boolean
  /** 读取图片原件（默认 IndexedDB files store；可注入便于单测） */
  loadFile?: (id: string) => Promise<Blob | undefined>
  /** Blob → dataURL（默认 FileReader；可注入便于单测） */
  blobToDataUrl?: (blob: Blob) => Promise<string>
  /** 单条消息的图片数量上限（默认 MAX_IMAGES_PER_MESSAGE；可注入便于单测） */
  maxImages?: number
  /** 单条消息的图片 dataURL 总字节预算（默认 MAX_IMAGE_DATAURL_BYTES；可注入便于单测） */
  maxImageBytes?: number
}

/** 必须把图片转成 base64 dataURL：OpenAI 兼容的多模态输入只接受 URL 或 data: URL */
const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      resolve(result.startsWith('data:') ? result : '')
    }
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read image'))
    reader.readAsDataURL(blob)
  })

/** 纯函数：文本 + 已转换好的图片 dataURL → OpenAI content（无图时为纯字符串） */
export const buildUserContentParts = (
  text: string,
  imageUrls: readonly string[]
): string | AgentUserContentPart[] => {
  if (imageUrls.length === 0) {
    return text
  }
  return [
    ...(text ? [{ type: 'text' as const, text }] : []),
    ...imageUrls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
  ]
}

/** 折叠后的图片占位标记：单图 `[图片]`，多图 `[图片×N]` */
export const formatImageMarker = (count: number): string =>
  count > 1 ? `[图片×${count}]` : '[图片]'

/** 把图片标记追加到提问文本之后（无文字时只留标记） */
export const appendImageMarker = (text: string, count: number): string => {
  if (count <= 0) {
    return text
  }
  const marker = formatImageMarker(count)
  return text ? `${text}\n${marker}` : marker
}

const isImageFile = (file: FileAttachment) => file.isImage

/**
 * 纯函数：按数量上限与总字节预算裁剪已转换好的图片 dataURL 列表。
 * 超出数量或字节预算的图片不进请求，计入 omitted（调用方折叠成 `[图片]` 标记）。
 */
export const selectImageUrlsWithinBudget = (
  imageUrls: readonly string[],
  maxImages = MAX_IMAGES_PER_MESSAGE,
  maxBytes = MAX_IMAGE_DATAURL_BYTES
): { urls: string[]; omitted: number } => {
  const urls: string[] = []
  let bytes = 0
  for (const url of imageUrls) {
    if (urls.length >= maxImages || bytes + url.length > maxBytes) {
      continue
    }
    urls.push(url)
    bytes += url.length
  }
  return { urls, omitted: imageUrls.length - urls.length }
}

type LoadedImageDataUrls = { urls: string[]; omitted: number }

/**
 * 按请求级预算读取图片附件：单条消息最多 maxImages 张、dataURL 总量不超过 maxBytes。
 * 超额图片不读取 / 不转 dataURL，数量记入 omitted（折叠成 `[图片]` 标记）；
 * 没有 capability、无原件或读取失败时跳过该图，不打断本轮请求。
 */
const loadImageDataUrls = async (
  files: readonly FileAttachment[],
  opts: AgentUserMessageOptions
): Promise<LoadedImageDataUrls> => {
  if (!opts.images) {
    return { urls: [], omitted: 0 }
  }
  const imageFiles = files.filter(isImageFile)
  if (imageFiles.length === 0) {
    return { urls: [], omitted: 0 }
  }
  const load = opts.loadFile ?? loadStoredFile
  const toDataUrl = opts.blobToDataUrl ?? blobToDataUrl
  const maxImages = Math.max(0, opts.maxImages ?? MAX_IMAGES_PER_MESSAGE)
  const maxBytes = Math.max(0, opts.maxImageBytes ?? MAX_IMAGE_DATAURL_BYTES)
  const candidates = imageFiles.slice(0, maxImages)
  const loaded: string[] = []
  for (const file of candidates) {
    try {
      const blob = await load(file.id)
      const url = blob ? await toDataUrl(blob) : ''
      if (url.startsWith('data:')) {
        loaded.push(url)
      }
    } catch {
      // 无原件或读取失败只跳过这一张，不影响其余图片与文本
    }
  }
  const { urls, omitted } = selectImageUrlsWithinBudget(loaded, maxImages, maxBytes)
  return { urls, omitted: omitted + (imageFiles.length - candidates.length) }
}

type UserAgentInput = { content: string; files?: readonly FileAttachment[] }

/**
 * 用户消息 → AgentMessage。
 * 未要求 images（非多模态模型）或消息里没有图片时同步返回纯文本消息，调用方可直接使用；
 * 要求 images 且带图片时返回 Promise，读取本地原件后组装 text + image_url 内容块。
 * 超出单条消息图片预算的部分折叠为 `[图片]` 文本标记，不进入 image_url 块。
 */
export const buildUserAgentMessage = (
  message: UserAgentInput | string,
  opts?: AgentUserMessageOptions
): AgentMessage | Promise<AgentMessage> => {
  const text = typeof message === 'string' ? message : message.content
  const files = typeof message === 'string' ? [] : (message.files ?? [])
  if (!opts?.images || !files.some(isImageFile)) {
    return { role: 'user', content: text }
  }
  return loadImageDataUrls(files, opts).then(({ urls, omitted }) => ({
    role: 'user',
    content: buildUserContentParts(appendImageMarker(text, omitted), urls),
  }))
}

/** 助手回复 → 只含正文的 AgentMessage；服务端模板提示与无正文回复返回 null */
export const buildAssistantAgentMessage = (reply: AssistantMessage): AgentMessage | null => {
  const segments: string[] = []
  let current = ''
  for (const block of reply.blocks) {
    if (block.type === 'text') {
      if (block.isTemplate) {
        continue
      }
      current += block.text
    } else if (current) {
      // 思考 / 工具 / 卡片块把前后正文隔开，与原有历史拼接口径一致用空行连接
      segments.push(current)
      current = ''
    }
  }
  if (current) {
    segments.push(current)
  }
  const content = segments.join('\n\n').trim()
  return content ? { role: 'assistant', content } : null
}

const hasContent = (content: AgentMessage['content']) => content.length > 0

type HistoryRound = {
  user: UserMessage
  assistant: AssistantMessage
  reply: AgentMessage | null
}

const collectRounds = (source: Message[] | Session, beforeMessageId?: string): HistoryRound[] => {
  const visible = Array.isArray(source) ? source : getVisibleMessages(source)
  const cut =
    beforeMessageId === undefined ? -1 : visible.findIndex((message) => message.id === beforeMessageId)
  const history = cut >= 0 ? visible.slice(0, cut) : visible
  return getContextRounds(history).map(([user, assistant]) => ({
    user,
    assistant,
    reply: buildAssistantAgentMessage(assistant),
  }))
}

const buildHistorySync = (rounds: HistoryRound[]): AgentMessage[] => {
  const result: AgentMessage[] = []
  for (const { user, reply } of rounds) {
    if (!user.content || !reply) {
      continue
    }
    result.push({ role: 'user', content: user.content }, reply)
  }
  return result
}

const buildHistoryWithImages = async (
  rounds: HistoryRound[],
  opts: AgentUserMessageOptions
): Promise<AgentMessage[]> => {
  const result: AgentMessage[] = []
  const total = rounds.length
  for (let index = 0; index < total; index++) {
    const { user, reply } = rounds[index]
    if (!reply) {
      continue
    }
    const imageCount = user.files.filter(isImageFile).length
    const withImages = index >= total - MAX_IMAGE_HISTORY
    let content: AgentMessage['content']
    if (imageCount > 0 && withImages) {
      const { urls: imageUrls, omitted } = await loadImageDataUrls(user.files, opts)
      content =
        imageUrls.length > 0
          ? buildUserContentParts(appendImageMarker(user.content, omitted), imageUrls)
          : appendImageMarker(user.content, imageCount)
    } else if (imageCount > 0) {
      // 更早的图片轮次只保留文本标记，不再回传 dataURL
      content = appendImageMarker(user.content, imageCount)
    } else {
      content = user.content
    }
    if (!hasContent(content)) {
      continue
    }
    result.push({ role: 'user', content }, reply)
  }
  return result
}

/**
 * 当前分支的历史消息 → AgentMessage[]。
 * 传 Session 时按选中分支展开；传 Message[]（如 streamReply 快照）直接使用；
 * beforeMessageId 给出时截断到该消息之前（不含）。
 * 未启用 images 时同步返回纯文本历史（与旧调用方兼容）；启用后返回 Promise。
 */
export const buildAgentHistory = (
  source: Message[] | Session,
  beforeMessageId?: string,
  opts?: AgentUserMessageOptions
): AgentMessage[] | Promise<AgentMessage[]> => {
  const rounds = collectRounds(source, beforeMessageId)
  if (!opts?.images) {
    return buildHistorySync(rounds)
  }
  return buildHistoryWithImages(rounds, opts)
}
