import { getCurrentScope, onScopeDispose, ref } from 'vue';
import { askBolekEphemeral } from '@/utils/ai/ephemeral.ts';

/**
 * useBolekEphemeralEngine — 全局 AI 岛（BohIslandAnswer）与论坛内联卡
 * （BohForumAnswerCard）共用的 V2 一次性问答引擎适配层。
 *
 * 保留 V1 `useChatEngine` 被两个组件消费的那部分 surface（isLoading / isThinking /
 * messages / webSearchResults / webSearchActive / communitySearchActive /
 * communityActivity / inputMessage / chatModes / currentModeId / startNewChat /
 * setAttachedContext / flushSessionsToStorage / sendMessage / stopGeneration），
 * 内部改调 V2 `askBolekEphemeral`（runAgentTurn + 工具注册表），不再读写 V1 会话存储：
 *   · 消息只在本组件内存里（user / assistant 纯文本，供渲染与多轮追问 history）；
 *   · 证据走 setAttachedContext({ evidenceBlock }) → system prompt，用户消息保持原句；
 *   · 查看完整页时由组件调 persistEphemeralSession 落 V2 会话并交接 sessionId；
 *   · 组件卸载（作用域销毁）时中止进行中的请求（与 V1 引擎 onScopeDispose 同款收尾）。
 */
const FAILURE_PREFIX = '请求失败：'; // isGenerationErrorText 认这个前缀，失败提示不挂「查看完整回答」

/**
 * 非中止失败时写进助手消息的错误文案（覆盖已流出的 partial 或空占位）。
 * 中止（用户点停止 / 关岛 / 切新会话）返回 null —— 保留已流出的 partial，不写错误文案。
 * 纯函数，便于单测（见 tests/unit/ai-ephemeral.test.js）。
 */
export function describeEphemeralError({ aborted = false, message = '' } = {}) {
  if (aborted) return null;
  const detail = String(message || '').trim() || '请稍后重试';
  return `${FAILURE_PREFIX}${detail}`;
}

const toSourceRows = (rows) =>
  Array.isArray(rows)
    ? rows
        .filter((row) => row && (row.url || row.title))
        .map((row) => ({ title: String(row.title || ''), url: String(row.url || '') }))
    : [];

export function useBolekEphemeralEngine(options = {}) {
  const surface = options?.surface === 'forum' ? 'forum' : 'island';

  const isLoading = ref(false);
  const isThinking = ref(false);
  const messages = ref([]);
  const webSearchResults = ref([]);
  const webSearchActive = ref(false);
  const communitySearchActive = ref(false);
  const communityActivity = ref({ postTitle: '' });
  const inputMessage = ref('');
  const chatModes = ref([{ id: 'balance' }]);
  const currentModeId = ref('balance');
  const cards = ref([]);

  /** 当前进行中的请求控制器；置 null 表示已收尾/被取消，迟到回调一律忽略 */
  let activeController = null;
  /** 检索证据（如论坛内联卡的帖子摘要）：只进 system prompt，不进用户消息 */
  let evidenceBlock = '';

  const updateAssistant = (update) => {
    const list = messages.value.slice();
    const last = list[list.length - 1];
    if (!last || last.role !== 'assistant') return;
    list[list.length - 1] = { ...last, ...update(last) };
    messages.value = list;
  };

  function startNewChat() {
    const controller = activeController;
    activeController = null;
    controller?.abort();
    messages.value = [];
    webSearchResults.value = [];
    webSearchActive.value = false;
    isThinking.value = false;
    isLoading.value = false;
    inputMessage.value = '';
    cards.value = [];
    evidenceBlock = '';
  }

  function setAttachedContext(context) {
    evidenceBlock = typeof context?.evidenceBlock === 'string' ? context.evidenceBlock : '';
  }

  function flushSessionsToStorage() {
    // V2 一次性问答不落盘：只有点「查看完整回答」才 persistEphemeralSession 写 V2 会话
  }

  function stopGeneration() {
    const controller = activeController;
    activeController = null;
    controller?.abort();
    isLoading.value = false;
    isThinking.value = false;
    webSearchActive.value = false;
  }

  async function sendMessage() {
    const question = String(inputMessage.value || '').trim();
    if (!question || isLoading.value) return null;

    const history = messages.value
      .filter(
        (message) =>
          (message?.role === 'user' || message?.role === 'assistant') &&
          String(message.content || '').trim(),
      )
      .map((message) => ({ role: message.role, content: String(message.content) }));

    inputMessage.value = '';
    isLoading.value = true;
    isThinking.value = true;
    webSearchActive.value = false;
    webSearchResults.value = [];
    cards.value = [];

    const now = Date.now();
    messages.value = [
      ...messages.value,
      { role: 'user', content: question, createdAt: now },
      { role: 'assistant', content: '', createdAt: now },
    ];

    const controller = new AbortController();
    activeController = controller;
    const isCurrent = () => activeController === controller;
    let streamed = '';
    let result = null;

    try {
      result = await askBolekEphemeral({
        question,
        surface,
        signal: controller.signal,
        evidenceBlock,
        history,
        onDelta: (text) => {
          if (!isCurrent()) return;
          streamed += text;
          isThinking.value = false;
          updateAssistant((last) => ({ content: String(last.content || '') + text }));
        },
        onStep: (step) => {
          if (!isCurrent()) return;
          if (step.name === 'web_search') {
            webSearchActive.value = step.status === 'running';
          }
          if (step.status === 'running') {
            isThinking.value = true;
          } else if (streamed) {
            isThinking.value = false;
          }
        },
        onSources: (rows) => {
          if (!isCurrent()) return;
          webSearchResults.value = toSourceRows(rows);
        },
        onCards: (rows) => {
          if (!isCurrent()) return;
          cards.value = Array.isArray(rows) ? [...rows] : [];
        },
      });
    } catch (error) {
      // askBolekEphemeral 自身不抛错；这里兜底，避免组件永久卡在流式态
      if (isCurrent()) {
        result = {
          ok: false,
          text: streamed,
          sources: [],
          cards: [],
          error: { message: String(error?.message || error || '生成失败') },
        };
      }
    }

    if (isCurrent()) {
      if (result?.ok) {
        const finalText = String(result.text || '');
        if (!streamed && finalText) {
          updateAssistant(() => ({ content: finalText }));
        }
      } else if (!result?.ok) {
        // 非中止失败：无论是否已流出文本，都用失败提示替换 partial（isGenerationErrorText
        // 认此前缀 → 组件 isErrorReply 为真 → 不挂 CTA、交接不落库）；中止保留 partial。
        const errorText = describeEphemeralError({
          aborted: controller.signal.aborted,
          message: result?.error?.message,
        });
        if (errorText) updateAssistant(() => ({ content: errorText }));
      }
      activeController = null;
      isLoading.value = false;
      isThinking.value = false;
      webSearchActive.value = false;
    }
    return result;
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      const controller = activeController;
      activeController = null;
      controller?.abort();
    });
  }

  return {
    isLoading,
    isThinking,
    messages,
    webSearchResults,
    webSearchActive,
    communitySearchActive,
    communityActivity,
    inputMessage,
    chatModes,
    currentModeId,
    cards,
    startNewChat,
    setAttachedContext,
    flushSessionsToStorage,
    stopGeneration,
    sendMessage,
  };
}
