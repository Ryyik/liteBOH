/**
 * handoff.ts — 一次性问答（全局 AI 岛 / 论坛内联卡）→ V2 会话落库。
 *
 * 岛 / 内联卡的回答走 `askBolekEphemeral`（不碰 IndexedDB）；用户点「查看完整回答 /
 * 在完整对话页继续聊」时，把最新一轮问答落成一条 V2 `Session` 写进当前归属人的
 * IndexedDB 分库（`boh-ai-chat:<owner>`，与 /ai-chat 的主会话存储同源），再由调用方用
 * `requestBolekSessionOpen(sessionId)` 交接给 V2 页面 `openSessionFromHandoff(id)` 打开。
 *
 * 会话形状对齐 V2 store 新建会话的线性链路（`rootMessageId` + parentId /
 * selectedChildId），保证 `normalizeSession` / `getVisibleMessages` 无需迁移即可展示。
 */
import { createId } from '../app/utils/id.js';
import { saveSession, reportStorageError } from '../app/services/chat/db.js';
import type { AssistantMessage, Session, UserMessage } from '../app/services/chat/types.js';
import type { EphemeralSource } from '@/utils/ai/ephemeral.js';
import type { SiteCard } from '@/utils/ai/cards.js';

export type PersistEphemeralInput = {
  question: string;
  answer: string;
  title?: string;
  /** 保留字段：V2 Session/Message 暂无来源块，当前不落库 */
  sources?: EphemeralSource[];
  /** 本轮工具检索到的站内卡片（商品 / 对比 / 资讯 / 活动 / 帖子）；跟回答一起落库 */
  cards?: SiteCard[];
};

/**
 * 创建并写入一条 V2 会话（user 原句 + assistant 文本块，status='done'）。
 * @returns 新会话 id；存储失败返回 null（调用方退化为裸跳）
 */
export const persistEphemeralSession = async (
  input: PersistEphemeralInput,
): Promise<string | null> => {
  try {
    const now = Date.now();
    const question = String(input.question ?? '').trim();
    const answer = String(input.answer ?? '');
    const title =
      String(input.title || question)
        .trim()
        .slice(0, 18) || '新对话';
    const userId = createId();
    const assistantId = createId();
    const userMessage: UserMessage = {
      id: userId,
      role: 'user',
      content: question,
      files: [],
      createdAt: now,
      parentId: null,
      selectedChildId: assistantId,
    };
    const cards = Array.isArray(input.cards) ? input.cards : [];
    const assistantMessage: AssistantMessage = {
      id: assistantId,
      role: 'assistant',
      createdAt: now,
      model: null,
      thinking: false,
      search: false,
      prefix: true,
      status: 'done',
      blocks: [
        { type: 'text', text: answer },
        ...(cards.length ? [{ type: 'site_cards' as const, cards }] : []),
      ],
      parentId: userId,
    };
    const session: Session = {
      id: createId(),
      title,
      createdAt: now,
      updatedAt: now,
      rootMessageId: userId,
      messages: [userMessage, assistantMessage],
    };
    await saveSession(session);
    return session.id;
  } catch (error) {
    reportStorageError('save ephemeral session')(error);
    return null;
  }
};
