/**
 * reasoning-filter.ts — 流式「模型把思考写进 content」过滤器（V2 transport 专用）。
 *
 * 规则真源是 `src/utils/reasoning-tags.js`（标签名单 / 裸闭合 Z1 规则 / 前导暂存判定），
 * 本文件只是把它们搬成无副作用的增量状态机：
 *   · GLM-Z1 系只吐 `思考…</think>答案`（开口标签由对话模板替模型说掉）⇒ 需要前导暂存；
 *   · 有 `reasoning_content` / `reasoning` 独立字段的模型 ⇒ content 是干净正文，不必暂存；
 *   · 超时 / 超长（LEADING_HOLD_*）⇒ 放弃判定，按正文放行，绝不把回答扣住。
 */
import {
  REASONING_OPEN_RE,
  REASONING_CLOSE_RE,
  PARTIAL_THINK_CLOSE_RE,
  PARTIAL_THINK_OPEN_RE,
  isLikelyBareCloseReasoningModel,
} from '@/utils/reasoning-tags.js';

export const LEADING_HOLD_MAX_CHARS = 4000;
export const LEADING_HOLD_MAX_MS = 6000;

export type ReasoningFilterState = {
  modelHint: string;
  inThinkingBlock: boolean;
  buffer: string;
  initialHold: boolean;
  leadingHold: boolean;
  heldText: string;
  holdStartedAt: number;
  upstreamModel: string;
  emittedChars: number;
  reasoningSeparated: boolean;
};

export type ReasoningFilterDelta = {
  visible: string;
  reasoning: string;
};

type TagMatch = { index: number; length: number };

const findTag = (text: string, re: RegExp): TagMatch | null => {
  const match = re.exec(text);
  if (!match || match.index === undefined) return null;
  return { index: match.index, length: match[0].length };
};

/**
 * 标签被分块切开时的最短残片：块尾只剩 `<` 或 `</`。
 * token 级流式会把 `</think>` 拆成 `<` + `/` + `think` + `>`，只认
 * `PARTIAL_THINK_CLOSE_RE`（`</` + 前缀）接不住单独一个 `<` / `</`。
 */
const PARTIAL_TAG_HEAD_RE = /<\/?$/;

export const createReasoningFilterState = (modelHint = ''): ReasoningFilterState => {
  const initialHold = isLikelyBareCloseReasoningModel(modelHint);
  return {
    modelHint: String(modelHint || ''),
    inThinkingBlock: false,
    buffer: '',
    initialHold,
    leadingHold: initialHold,
    heldText: '',
    holdStartedAt: 0,
    upstreamModel: '',
    emittedChars: 0,
    reasoningSeparated: false,
  };
};

const appendHeld = (state: ReasoningFilterState, text: string): void => {
  if (!text) return;
  if (!state.holdStartedAt) state.holdStartedAt = Date.now();
  state.heldText += text;
};

const takeHeld = (state: ReasoningFilterState): string => {
  const held = state.heldText;
  state.heldText = '';
  state.leadingHold = false;
  state.holdStartedAt = 0;
  return held;
};

const isHoldExpired = (state: ReasoningFilterState): boolean =>
  Boolean(state.holdStartedAt) &&
  (state.heldText.length > LEADING_HOLD_MAX_CHARS ||
    Date.now() - state.holdStartedAt > LEADING_HOLD_MAX_MS);

const hasSeparatedReasoning = (delta: Record<string, any>, message: Record<string, any>): boolean =>
  Boolean(
    delta.reasoning_content ||
    delta.reasoning ||
    delta.thinking ||
    delta.reasoning_text ||
    delta.extra_content ||
    message.reasoning_content ||
    message.reasoning ||
    message.thinking ||
    message.extra_content,
  );

/**
 * 每个上游 SSE payload 都过一遍（只读观测，不产生可见文本）：
 * ① 记下真实模型名（策略行的模型由 Edge Function 在服务端抽，前端未必拿得到）；
 * ② 发现思考独立字段 ⇒ content 没有思考，前导暂存立即收工。
 */
export const noteReasoningPayload = (state: ReasoningFilterState, chunk: unknown): void => {
  const data = (chunk || {}) as Record<string, any>;
  const choice = data.choices?.[0] || {};
  const delta = (choice.delta || {}) as Record<string, any>;
  const message = (choice.message || {}) as Record<string, any>;
  const modelName = String(data.model || choice.model || '');
  if (modelName && !state.upstreamModel) {
    state.upstreamModel = modelName;
    if (state.emittedChars === 0 && isLikelyBareCloseReasoningModel(modelName)) {
      state.leadingHold = true;
    }
  }
  if (hasSeparatedReasoning(delta, message)) {
    state.reasoningSeparated = true;
    state.leadingHold = false;
  }
};

const feedInner = (state: ReasoningFilterState, chunk: string): ReasoningFilterDelta => {
  const out: ReasoningFilterDelta = { visible: '', reasoning: '' };
  if (state.leadingHold) {
    if (chunk) appendHeld(state, chunk);
    const held = state.heldText;
    const settled =
      REASONING_OPEN_RE.test(held) || REASONING_CLOSE_RE.test(held) || isHoldExpired(state);
    if (!settled) return out;
    const released = takeHeld(state);
    state.inThinkingBlock = false;
    state.buffer = '';
    return feedInner(state, released);
  }
  if (!chunk) return out;

  let newBuffer = state.buffer + chunk;
  let newInThinkingBlock = state.inThinkingBlock;

  while (true) {
    if (newInThinkingBlock) {
      const endMatch = findTag(newBuffer, REASONING_CLOSE_RE);
      if (endMatch) {
        newBuffer = newBuffer.slice(endMatch.index + endMatch.length);
        newInThinkingBlock = false;
        continue;
      }
      const partial =
        findTag(newBuffer, PARTIAL_THINK_CLOSE_RE) || findTag(newBuffer, PARTIAL_TAG_HEAD_RE);
      if (partial) {
        out.reasoning += newBuffer.slice(0, partial.index);
        state.buffer = newBuffer.slice(partial.index);
      } else {
        out.reasoning += newBuffer;
        state.buffer = '';
      }
      state.inThinkingBlock = newInThinkingBlock;
      return out;
    }

    const startMatch = findTag(newBuffer, REASONING_OPEN_RE);
    const bareCloseMatch = findTag(newBuffer, REASONING_CLOSE_RE);
    if (bareCloseMatch && (!startMatch || bareCloseMatch.index < startMatch.index)) {
      out.reasoning += newBuffer.slice(0, bareCloseMatch.index);
      newBuffer = newBuffer.slice(bareCloseMatch.index + bareCloseMatch.length);
      continue;
    }
    if (startMatch) {
      const beforeThink = newBuffer.slice(0, startMatch.index);
      const afterThink = newBuffer.slice(startMatch.index + startMatch.length);
      const endMatch = findTag(afterThink, REASONING_CLOSE_RE);
      if (endMatch) {
        out.reasoning += afterThink.slice(0, endMatch.index);
        out.visible += beforeThink;
        newBuffer = afterThink.slice(endMatch.index + endMatch.length);
        continue;
      }
      newInThinkingBlock = true;
      out.visible += beforeThink;
      const partial =
        findTag(afterThink, PARTIAL_THINK_CLOSE_RE) || findTag(afterThink, PARTIAL_TAG_HEAD_RE);
      if (partial) {
        out.reasoning += afterThink.slice(0, partial.index);
        state.buffer = afterThink.slice(partial.index);
      } else {
        out.reasoning += afterThink;
        state.buffer = '';
      }
      state.inThinkingBlock = newInThinkingBlock;
      return out;
    }
    break;
  }

  const partialClose = findTag(newBuffer, PARTIAL_THINK_CLOSE_RE);
  const partialOpen = partialClose ? null : findTag(newBuffer, PARTIAL_THINK_OPEN_RE);
  const dangling = partialClose || partialOpen ? null : findTag(newBuffer, PARTIAL_TAG_HEAD_RE);
  const pending = partialClose || partialOpen || dangling;
  if (pending) {
    out.visible += newBuffer.slice(0, pending.index);
    state.buffer = newBuffer.slice(pending.index);
  } else {
    out.visible += newBuffer;
    state.buffer = '';
  }
  state.inThinkingBlock = newInThinkingBlock;
  return out;
};

/** 喂一段上游正文增量，返回该分给正文与思考的文本（不丢字、标签被分块也能拼回）。 */
export const feedReasoningChunk = (
  state: ReasoningFilterState,
  chunk: string,
): ReasoningFilterDelta => {
  const out = feedInner(state, chunk);
  if (out.visible) state.emittedChars += out.visible.length;
  return out;
};

const flushInner = (state: ReasoningFilterState): ReasoningFilterDelta => {
  if (state.inThinkingBlock) {
    const reasoning = state.buffer.replace(PARTIAL_THINK_CLOSE_RE, '');
    state.buffer = '';
    state.inThinkingBlock = false;
    return { visible: '', reasoning };
  }
  const visible = state.buffer
    .replace(PARTIAL_THINK_CLOSE_RE, '')
    .replace(PARTIAL_THINK_OPEN_RE, '');
  state.buffer = '';
  return { visible, reasoning: '' };
};

/** 流结束收尾：悬着的前导暂存 / 缓冲半截标签一次性判定。 */
export const flushReasoningFilter = (state: ReasoningFilterState): ReasoningFilterDelta => {
  if (state.leadingHold) {
    const held = takeHeld(state);
    state.inThinkingBlock = false;
    state.buffer = '';
    if (!held) return { visible: '', reasoning: '' };
    const inner = feedInner(state, held);
    const tail = flushInner(state);
    return {
      visible: inner.visible + tail.visible,
      reasoning: inner.reasoning + tail.reasoning,
    };
  }
  return flushInner(state);
};
