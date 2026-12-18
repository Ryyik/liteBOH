import type { AgentMessage } from '@/utils/ai/types.js'
import { getVisibleMessages } from './branches.js'
import { getContextRounds } from './reply.js'
import type { AssistantMessage, Message, Session, UserMessage } from './types.js'

/**
 * 本地会话消息 ↔ V2 AgentEngine 的 OpenAI 角色消息。
 *
 * 只把可展示文本带进上下文：思考块 / tool_step / site_cards / artifact 块不进模型历史
 * （卡片 payload 由系统展示，模型只看工具返回的紧凑证据）；失败、被拒绝或没有正文的轮次跳过。
 * 图片附件（multimodal capability）在 Task 11 扩展 `buildUserAgentMessage`。
 */

/** 用户消息 → 纯文本 AgentMessage；提问为空串时保持空串由调用方决定是否跳过 */
export const buildUserAgentMessage = (
  message: Pick<UserMessage, 'content'> | string
): AgentMessage => ({
  role: 'user',
  content: typeof message === 'string' ? message : message.content,
})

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

/**
 * 当前分支的历史消息 → AgentMessage[]。
 * 传 Session 时按选中分支展开；传 Message[]（如 streamReply 快照）直接使用；
 * beforeMessageId 给出时截断到该消息之前（不含）。
 */
export const buildAgentHistory = (
  source: Message[] | Session,
  beforeMessageId?: string
): AgentMessage[] => {
  const visible = Array.isArray(source) ? source : getVisibleMessages(source)
  const cut =
    beforeMessageId === undefined ? -1 : visible.findIndex((message) => message.id === beforeMessageId)
  const history = cut >= 0 ? visible.slice(0, cut) : visible
  const result: AgentMessage[] = []
  for (const [user, reply] of getContextRounds(history)) {
    const userMessage = buildUserAgentMessage(user)
    const content = typeof userMessage.content === 'string' ? userMessage.content : ''
    if (!content) {
      // 只有附件、没有文字的提问当前不发送（图片链路见 Task 11）
      continue
    }
    const assistant = buildAssistantAgentMessage(reply)
    if (!assistant) {
      continue
    }
    result.push(userMessage, assistant)
  }
  return result
}
