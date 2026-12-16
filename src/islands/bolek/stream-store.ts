/**
 * stream-store.ts — 消息流 React 岛的外部 store（2026-12-13，整页迁移第一步）
 *
 * 为什么要外部 store 而不是 props：
 *   · 流式回复每个 token 都会改 `messages`，React 侧若每次全量 setProps 重渲染，
 *     会和 Vue 的响应式刷新叠成双份开销；
 *   · 这里用「Vue 侧 rAF 批量写快照 → React `useSyncExternalStore` 订阅」，
 *     一帧最多一次通知，且快照是不可变对象 ⇒ React 的 bailout 有稳定引用可比。
 *
 * 边界：
 *   · 本文件**不 import vue**（纯数据搬运），Vue 侧的 getter 在
 *     `views/Bolek/composables/useBolekStreamIsland.js` 里组装；
 *   · 快照里的对象全部是**普通值**（从 reactive 代理上读出来），React 不碰代理；
 *   · actions 只存一份引用（Vue 侧在挂载时写入），React 组件不重新绑定事件处理器。
 */

export type StreamMessage = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  meta?: {
    actionNotes?: string[];
    ragTrace?: { connectors?: Array<Record<string, unknown>> } & Record<string, unknown>;
    actionAudit?: Record<string, unknown>;
  } & Record<string, unknown>;
};

export type StreamMessageItem = { index: number; message: StreamMessage };

export type StreamPlanItem = {
  id: string;
  title: string;
  detail?: string;
  state: 'pending' | 'active' | 'done' | 'failed' | 'cancelled';
};

export type StreamPlanCard = {
  visible: boolean;
  statusId: string;
  statusLabel: string;
  title: string;
  subtitle?: string;
  progress: number;
  elapsed?: string;
  summary?: string;
  items: StreamPlanItem[];
  expanded: boolean;
};

export type StreamInlineQuestion = {
  question: string;
  options: string[];
  messageIndex: number;
};

export type StreamNavItem = { index: number; label: string; fullText: string };

export type StreamWebPage = { title?: string; url?: string };

export type StreamSnapshot = {
  messages: StreamMessageItem[];
  hiddenCount: number;
  isThinking: boolean;
  isLoading: boolean;
  webSearchActive: boolean;
  webSearchResults: StreamWebPage[];
  communityActivity: { active: boolean; postTitle: string };
  planCard: StreamPlanCard | null;
  inlineQuestion: StreamInlineQuestion | null;
  inlineAnswer: string;
  feedback: Record<number, string>;
  detailsOpen: number[];
  showDetails: boolean;
  navItems: StreamNavItem[];
  activeNavIndex: number;
  overlayMode: boolean;
  reducedMotion: boolean;
  paused: boolean;
};

export type StreamActions = {
  scroll: () => void;
  showMore: () => void;
  jump: (index: number) => void;
  deleteMessage: (index: number) => void;
  copyMessage: (content: string) => void;
  feedback: (index: number, value: string) => void;
  toggleDetails: (index: number) => void;
  inlineSelect: (option: string) => void;
  inlineSubmit: () => void;
  inlineEnter: (event: unknown) => void;
  setInlineAnswer: (value: string) => void;
  togglePlan: () => void;
  stopPlan: () => void;
  retryPlan: () => void;
};

const EMPTY_SNAPSHOT: StreamSnapshot = {
  messages: [],
  hiddenCount: 0,
  isThinking: false,
  isLoading: false,
  webSearchActive: false,
  webSearchResults: [],
  communityActivity: { active: false, postTitle: '' },
  planCard: null,
  inlineQuestion: null,
  inlineAnswer: '',
  feedback: {},
  detailsOpen: [],
  showDetails: false,
  navItems: [],
  activeNavIndex: -1,
  overlayMode: false,
  reducedMotion: false,
  paused: false,
};

const noop = () => {};
const EMPTY_ACTIONS: StreamActions = {
  scroll: noop,
  showMore: noop,
  jump: noop,
  deleteMessage: noop,
  copyMessage: noop,
  feedback: noop,
  toggleDetails: noop,
  inlineSelect: noop,
  inlineSubmit: noop,
  inlineEnter: noop,
  setInlineAnswer: noop,
  togglePlan: noop,
  stopPlan: noop,
  retryPlan: noop,
};

let snapshot: StreamSnapshot = EMPTY_SNAPSHOT;
let actions: StreamActions = EMPTY_ACTIONS;
const listeners = new Set<() => void>();
let queued: StreamSnapshot | null = null;
let frame = 0;

export function getStreamSnapshot(): StreamSnapshot {
  return snapshot;
}

export function subscribeStream(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Vue 侧每次状态变更都调它；通知合并到下一帧（一帧最多一次 React 渲染）。 */
export function publishStreamSnapshot(next: StreamSnapshot): void {
  queued = next;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!queued) return;
    snapshot = queued;
    queued = null;
    listeners.forEach((listener) => listener());
  });
}

export function getStreamActions(): StreamActions {
  return actions;
}

export function setStreamActions(next: StreamActions): void {
  actions = next;
}

/** 卸载/降级：清空快照并复位 actions（避免下一次挂载拿到上一条会话的引用）。 */
export function resetStreamStore(): void {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  queued = null;
  snapshot = EMPTY_SNAPSHOT;
  actions = EMPTY_ACTIONS;
  listeners.forEach((listener) => listener());
}
