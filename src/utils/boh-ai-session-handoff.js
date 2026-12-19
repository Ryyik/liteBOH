/**
 * boh-ai-session-handoff —— 「全局 AI 岛 / 论坛内联回答卡片 → /ai-chat 自动打开这条对话」的交接。
 *
 * V2（plans/053 Task 14）：会话已有稳定 id（`createId()`，写 IndexedDB `chat-demo`
 * 的 sessions / sessionSummaries，落盘见 `islands/ai-chat/boh/handoff.ts`），交接语义
 * 也从 V1 的 timestamp 改为 sessionId 字符串：
 *
 *   · 发起方（BohIslandAnswer / BohForumAnswerCard）：点「查看完整回答 / 在完整对话页继续聊」
 *     → `persistEphemeralSession(...)` 写 V2 会话 → `requestBolekSessionOpen(sessionId)`
 *     → `router.push('/ai-chat')`；
 *   · 消费方（V2 宿主 `views/AiChatV2/index.vue` → 岛入口 `islands/ai-chat/index.tsx` 的
 *     `consumeHandoff` / `openSession`）：`consumePendingBolekSessionOpen()` 读后即清 →
 *     `openSessionFromHandoff(id)`（先等本地会话列表就绪，缺失摘要时重读一次再打开）。
 *
 * 为什么用模块单例而不是 sessionStorage：交接只发生在 SPA 内部的 router.push，
 * 不跨刷新；模块单例与 `useBohIsland` 的 pendingAsk 同款先例，且不用碰存储键名清单。
 *
 * ⚠️ 读后即清是契约：消费方拿到空串就代表「没有待交接」。
 */

let pendingSessionId = '';

/**
 * 发起交接：请求全页打开指定 V2 会话。
 * @param {string} sessionId 会话 id（非空字符串；空串 / 非字符串拒绝）
 * @returns {boolean} 是否受理
 */
export const requestBolekSessionOpen = (sessionId) => {
  if (typeof sessionId !== 'string') return false;
  const id = sessionId.trim();
  if (!id) return false;
  pendingSessionId = id;
  return true;
};

/**
 * 消费交接：取走待打开的会话 id（读后即清）。
 * @returns {string} 会话 id；'' = 没有待交接
 */
export const consumePendingBolekSessionOpen = () => {
  const id = pendingSessionId;
  pendingSessionId = '';
  return id;
};
