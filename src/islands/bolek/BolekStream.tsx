import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { renderMarkdown } from '@/views/Bolek/Bolek/components/boh-markdown.js';
import { sourcePrefix } from '@/views/Bolek/Bolek/components/boh-sources.js';
import {
  BOH_ACTIVITY_SURFACE,
  canExpandActivity,
  formatCommunityActivityLine,
  isReasoningVisible,
  resolveActivityLine,
  resolveBohActivityStage,
} from '@/views/Bolek/Bolek/components/boh-activity.js';
import {
  hasKnowledgePatchBlock,
  parseKnowledgePatchBlocks,
} from '@/views/Bolek/utils/retrieval/knowledge-patch.js';
import { formatBolekRetrievalTraceSummary } from '@/utils/bolek-observability.js';
import { setPetStage } from '@/utils/boh-pet-bus.js';
import StreamAvatar from './StreamAvatar';
import { getStreamActions, getStreamSnapshot, subscribeStream } from './stream-store';

/**
 * BolekStream.tsx — 消息流的 React 版（2026-12-13，整页迁移第一步）
 *
 * 迁移边界：
 *   · **DOM 契约不变**：类名、层级、`data-message-index`、`data-activity` 与
 *     `BohChatStream.vue` 完全一致 —— 41+33+15+13+5 条探针按这套选择器断言，
 *     改类名等于让全部探针重写；
 *   · **样式只有一份**：`components/styles/boh-stream.css` 已改为全局样式
 *     （Vue 侧 `<style src>` 不再 scoped），本文件直接 import 同一份；
 *   · **状态全在 Vue**：本组件只读 `stream-store` 的快照、只调 actions，
 *     不读 pinia、不发请求、不碰 supabase；
 *   · 动效/节奏常量（标题轮换 2400ms、露脸驻留 900ms）与 Vue 版同一口径，
 *     真源仍是 `BohChatStream.vue` 的注释（两处都在这一行上服务）。
 *
 * 尚未迁移：`BohKnowledgePatchCard`（管理员调试态的知识库变更单）。
 * 正文里的原始 JSON 仍由 `parseKnowledgePatchBlocks` 剥掉；有合法变更提议时壳会把
 * 消息流整体回落到 Vue 版（`useBohShell` 的 `streamIslandFallback`），确认卡照常在 Vue 里渲染。
 */
import '@/views/Bolek/Bolek/components/styles/boh-stream.css';

const WEB_TITLE_DWELL_MS = 900;
const WEB_TITLE_ROTATE_MS = 2400;
const AI_QUESTION_MARKER = '【追问】';

/* ── 图标（本仓不带 @types/react，也不为此新增 lucide-react；直接用 lucide 路径） ── */
function Svg({ size = 16, className, children, strokeWidth = 2 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const CopyIcon = ({ size = 15 }) => (
  <Svg size={size}>
    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </Svg>
);
const ThumbsUpIcon = ({ size = 15 }) => (
  <Svg size={size}>
    <path d="M7 10v12" />
    <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
  </Svg>
);
const ThumbsDownIcon = ({ size = 15 }) => (
  <Svg size={size}>
    <path d="M17 14V2" />
    <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
  </Svg>
);
const MoreIcon = ({ size = 16 }) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </Svg>
);
const TrashIcon = ({ size = 15 }) => (
  <Svg size={size}>
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    <line x1="10" x2="10" y1="11" y2="17" />
    <line x1="14" x2="14" y1="11" y2="17" />
  </Svg>
);
const ChevronDownIcon = ({ size = 14, className }) => (
  <Svg size={size} className={className}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);
const CircleIcon = ({ size = 16 }) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="10" />
  </Svg>
);
const CheckCircleIcon = ({ size = 16 }) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" />
  </Svg>
);
const LoaderIcon = ({ size = 17 }) => (
  <Svg size={size}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </Svg>
);
const AlertIcon = ({ size = 17 }) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" x2="12" y1="8" y2="12" />
    <line x1="12" x2="12.01" y1="16" y2="16" />
  </Svg>
);
const SquareIcon = ({ size = 14 }) => (
  <Svg size={size}>
    <rect width="18" height="18" x="3" y="3" rx="2" />
  </Svg>
);
const RotateIcon = ({ size = 14 }) => (
  <Svg size={size}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </Svg>
);

/* ── 纯展示计算（与 BohChatStream.vue 逐字同口径） ── */
const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};

const actionNotes = (msg) => {
  if (!msg || msg.role !== 'assistant') return [];
  const notes = Array.isArray(msg?.meta?.actionNotes) ? msg.meta.actionNotes : [];
  return notes
    .map((note) => String(note || '').trim())
    .filter((note) => note && !/^(?:检索了|搜索了)/u.test(note))
    .slice(0, 4);
};

const traceOf = (msg) => (msg?.role === 'assistant' ? msg?.meta?.ragTrace || null : null);
const traceSources = (msg) => {
  const value = traceOf(msg);
  return Array.isArray(value?.connectors) ? value.connectors : [];
};
const actionAuditOf = (msg) => (msg?.role === 'assistant' ? msg?.meta?.actionAudit || null : null);

const formatActionAudit = (audit) => {
  if (!audit) return '';
  const status = audit.ok ? '成功' : '失败';
  const subject = audit.label || audit.actionId || '动作';
  const target = audit.source ? ` · ${audit.source}` : '';
  const detail = audit.ok ? audit.message || '已记录' : audit.errorMessage || '执行失败';
  return `${status} ${subject}${target}：${detail}`;
};

const stripAiQuestion = (content) => {
  if (!content) return content;
  const markerIndex = content.indexOf(AI_QUESTION_MARKER);
  if (markerIndex === -1) return content;
  return content.slice(0, markerIndex).trimEnd();
};

const displayContentOf = (message) => {
  const content = String(message?.content || '');
  if (!content || !hasKnowledgePatchBlock(content)) return content;
  return parseKnowledgePatchBlocks(content).cleanText;
};

function PlanIcon({ state, size }) {
  if (state === 'done') return <CheckCircleIcon size={size} />;
  if (state === 'active') return <LoaderIcon size={size} />;
  if (state === 'failed') return <AlertIcon size={size} />;
  if (state === 'cancelled') return <SquareIcon size={size - 1} />;
  return <CircleIcon size={size} />;
}

export default function BolekStream() {
  const snap = useSyncExternalStore(subscribeStream, getStreamSnapshot);
  const actions = getStreamActions();

  const [webExpanded, setWebExpanded] = useState(false);
  const [rotateIndex, setRotateIndex] = useState(0);
  const [reasoningOpen, setReasoningOpen] = useState(() => new Set());
  const [titleRevealed, setTitleRevealed] = useState(false);
  /* 内联追问的输入框用本地草稿（受控输入依赖 rAF 批处理的快照会晚一帧，光标会抖）；
     外部改值（选中选项、切会话）由下面这个 effect 同步回来。 */
  const [inlineDraft, setInlineDraft] = useState(snap.inlineAnswer);
  useEffect(() => {
    setInlineDraft(snap.inlineAnswer);
  }, [snap.inlineAnswer]);
  const revealTimer = useRef(null);

  const lastItem = snap.messages.length ? snap.messages[snap.messages.length - 1] : null;
  const lastIndex = lastItem ? lastItem.index : -1;

  let lastAssistantIndex = -1;
  for (let i = snap.messages.length - 1; i >= 0; i -= 1) {
    if (snap.messages[i]?.message?.role === 'assistant') {
      lastAssistantIndex = snap.messages[i].index;
      break;
    }
  }

  const isActivityHost = Boolean(lastItem && lastItem.message?.role === 'assistant');
  const activityHostIdx = isActivityHost ? lastIndex : -1;
  const communityPostTitle = String(snap.communityActivity?.postTitle || '');

  const stage = isActivityHost
    ? resolveBohActivityStage({
        isThinking: snap.isThinking,
        isLoading: snap.isLoading,
        webSearchActive: snap.webSearchActive,
        webSearchResultCount: snap.webSearchResults.length,
        communitySearchActive: Boolean(snap.communityActivity?.active),
        webTitleRevealed: titleRevealed,
      })
    : '';

  const surface = BOH_ACTIVITY_SURFACE[stage] || '';
  const lastReasoning = String(lastItem?.message?.reasoning || '');
  const reasoningVisible = (index) =>
    isReasoningVisible({ stage, expanded: reasoningOpen.has(index) });
  const activityExpanded = surface === 'web' ? webExpanded : reasoningVisible(lastAssistantIndex);
  const activityPanelId =
    surface === 'web' ? 'boh-activity-web' : `boh-reason-${lastAssistantIndex}`;
  const activityExpandable = canExpandActivity(stage, {
    webPageCount: snap.webSearchResults.length,
    hasReasoning: Boolean(lastReasoning),
  });

  const webSearchLine = () => {
    const items = snap.webSearchResults;
    if (!items.length) return '网页搜索';
    const current = items[rotateIndex % items.length];
    return current?.title || hostOf(current?.url) || '网页搜索';
  };

  const activityLine =
    stage === 'community'
      ? formatCommunityActivityLine(communityPostTitle)
      : stage === 'web-searching' || stage === 'web-results'
        ? resolveActivityLine(stage, webSearchLine())
        : resolveActivityLine(stage);

  const activityLineKey =
    stage === 'web-searching' || stage === 'web-results'
      ? `${stage}:${rotateIndex}`
      : `${stage}:${activityLine}`;

  const activityAriaLabel = `BOH 当前动作：${resolveActivityLine(stage)}`;
  const activityTitleTip =
    surface === 'web'
      ? activityExpanded
        ? '收起网页列表'
        : '展开网页列表'
      : surface === 'reason'
        ? activityExpanded
          ? '收起思考过程'
          : '展开思考过程'
        : '';

  const toggleActivity = () => {
    if (surface === 'web') {
      setWebExpanded((value) => !value);
      return;
    }
    if (surface === 'reason') toggleReasoning(lastAssistantIndex);
  };

  const toggleReasoning = (index) => {
    setReasoningOpen((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  /* 网页标题「露过脸了没」—— 结果到位那一刻记一次（口径见 BohChatStream.vue 同名注释）。 */
  useEffect(() => {
    if (revealTimer.current) clearTimeout(revealTimer.current);
    if (!snap.isLoading) {
      setTitleRevealed(false);
      return undefined;
    }
    if (snap.webSearchActive || snap.webSearchResults.length <= 0) return undefined;
    if (titleRevealed) return undefined;
    revealTimer.current = setTimeout(() => setTitleRevealed(true), WEB_TITLE_DWELL_MS);
    return () => {
      if (revealTimer.current) clearTimeout(revealTimer.current);
    };
  }, [snap.webSearchResults.length, snap.webSearchActive, snap.isLoading, titleRevealed]);

  /* 标题轮换：只在「搜索已完成、还没开口、清单未展开」时转。 */
  useEffect(() => {
    const total = snap.webSearchResults.length;
    if (!(snap.isLoading && total > 1 && !webExpanded)) return undefined;
    const timer = setInterval(
      () => setRotateIndex((value) => (value + 1) % total),
      WEB_TITLE_ROTATE_MS,
    );
    return () => clearInterval(timer);
  }, [snap.isLoading, snap.webSearchResults.length, webExpanded]);

  /* 一轮结束清空「推理展开」临时态（下标复用会串到下一条消息）。 */
  useEffect(() => {
    if (!snap.isLoading) {
      setReasoningOpen((prev) => (prev.size ? new Set() : prev));
    }
  }, [snap.isLoading]);

  /* 「小方」挂件状态总线：与页面同步；卸载时复位（keepAlive 失活不复位）。 */
  useEffect(() => {
    setPetStage(stage, 'page');
  }, [stage]);
  useEffect(
    () => () => {
      setPetStage('', 'page');
    },
    [],
  );

  useEffect(
    () => () => {
      if (revealTimer.current) clearTimeout(revealTimer.current);
    },
    [],
  );

  const isGenerationBusy = (index) => (snap.isThinking || snap.isLoading) && index === lastIndex;

  return (
    <div
      className={`boh-stream${snap.overlayMode ? ' is-island' : ''}`}
      tabIndex={0}
      role="region"
      aria-label="对话消息流"
      onScroll={() => actions.scroll()}
    >
      <div className="boh-stream-pad">
        {snap.hiddenCount > 0 && (
          <button type="button" className="boh-load-earlier" onClick={() => actions.showMore()}>
            显示更早 {snap.hiddenCount} 条消息
          </button>
        )}

        {snap.messages.map(({ message: msg, index: idx }) => (
          <div
            key={msg.id || idx}
            className={`boh-msg ${msg.role === 'user' ? 'is-user' : 'is-ai'}`}
            data-message-index={idx}
          >
            {msg.role === 'user' ? (
              <div className="boh-bubble">{msg.content}</div>
            ) : (
              <>
                {idx === activityHostIdx && stage && stage !== 'answering' && (
                  <div
                    className="boh-search-status"
                    data-activity={stage}
                    role="group"
                    aria-label={activityAriaLabel}
                  >
                    <div className="boh-search-row is-web">
                      <StreamAvatar
                        stage={stage}
                        reduced={snap.reducedMotion}
                        paused={snap.paused}
                      />
                      <button
                        type="button"
                        className={`boh-search-head${activityExpandable ? '' : ' is-static'}`}
                        disabled={!activityExpandable}
                        aria-expanded={activityExpandable ? activityExpanded : undefined}
                        aria-controls={activityExpandable ? activityPanelId : undefined}
                        title={activityTitleTip}
                        onClick={toggleActivity}
                      >
                        <span key={activityLineKey} className="boh-search-line is-swap-in">
                          <span className="boh-search-text">{activityLine}</span>
                        </span>
                        {activityExpandable && (
                          <ChevronDownIcon
                            size={14}
                            className={`boh-search-chevron${activityExpanded ? ' is-open' : ''}`}
                          />
                        )}
                      </button>
                      {surface === 'web' && (
                        <ul
                          id="boh-activity-web"
                          className="boh-search-pages"
                          style={{ display: activityExpanded ? undefined : 'none' }}
                        >
                          {snap.webSearchResults.map((page, pageIndex) => (
                            <li key={page.url || `page-${pageIndex}`}>
                              <span className="boh-search-page-idx" aria-hidden="true">
                                {pageIndex + 1}
                              </span>
                              {page.url ? (
                                <a
                                  href={page.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={page.title}
                                >
                                  {page.title || hostOf(page.url)}
                                </a>
                              ) : (
                                <span className="boh-search-page-title">{page.title}</span>
                              )}
                              {hostOf(page.url) && <em aria-hidden="true">{hostOf(page.url)}</em>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {actionNotes(msg).length > 0 && (
                  <div className="boh-action-notes">
                    {actionNotes(msg).map((note) => (
                      <p key={note}>{note}</p>
                    ))}
                  </div>
                )}

                {snap.planCard?.visible && idx === lastAssistantIndex && (
                  <section
                    className={`boh-plan is-${snap.planCard.statusId}`}
                    aria-label="任务执行状态"
                  >
                    <div className="boh-plan-head">
                      <span className="boh-plan-state" aria-hidden="true">
                        {snap.planCard.statusId === 'running' ? (
                          <LoaderIcon size={17} />
                        ) : snap.planCard.statusId === 'completed' ? (
                          <CheckCircleIcon size={17} />
                        ) : snap.planCard.statusId === 'failed' ? (
                          <AlertIcon size={17} />
                        ) : snap.planCard.statusId === 'cancelled' ? (
                          <SquareIcon size={14} />
                        ) : (
                          <CircleIcon size={16} />
                        )}
                      </span>
                      <div className="boh-plan-heading">
                        <div className="boh-plan-title-row">
                          <strong>{snap.planCard.title}</strong>
                          <span className="boh-plan-status-label">{snap.planCard.statusLabel}</span>
                        </div>
                        <span>{snap.planCard.subtitle}</span>
                      </div>
                      <button
                        type="button"
                        className="boh-plan-toggle"
                        aria-expanded={snap.planCard.expanded}
                        title={snap.planCard.expanded ? '收起任务步骤' : '展开任务步骤'}
                        onClick={() => actions.togglePlan()}
                      >
                        <ChevronDownIcon size={16} />
                      </button>
                    </div>
                    <div
                      className="boh-plan-progress"
                      role="progressbar"
                      aria-label="任务进度"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={snap.planCard.progress}
                    >
                      <span style={{ width: `${snap.planCard.progress}%` }}></span>
                    </div>
                    <div className="boh-plan-meta">
                      <span>{snap.planCard.summary}</span>
                      {snap.planCard.elapsed && <span>{snap.planCard.elapsed}</span>}
                    </div>
                    <div className={`boh-plan-list${snap.planCard.expanded ? ' is-expanded' : ''}`}>
                      <div className="boh-plan-list-clip">
                        {snap.planCard.items.map((todo) => (
                          <div key={todo.id} className={`boh-plan-item is-${todo.state}`}>
                            <span className="boh-plan-check">
                              <PlanIcon
                                state={todo.state}
                                size={todo.state === 'cancelled' ? 14 : 16}
                              />
                            </span>
                            <span className="boh-plan-copy">
                              <strong>{todo.title}</strong>
                              <span>{todo.detail}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    {(snap.planCard.statusId === 'running' ||
                      snap.planCard.statusId === 'failed') && (
                      <div className="boh-plan-actions">
                        {snap.planCard.statusId === 'running' ? (
                          <button type="button" onClick={() => actions.stopPlan()}>
                            <SquareIcon size={13} />
                            停止任务
                          </button>
                        ) : (
                          <button type="button" onClick={() => actions.retryPlan()}>
                            <RotateIcon size={14} />
                            重新尝试
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )}

                <div
                  className="boh-ai-body"
                  dangerouslySetInnerHTML={{
                    __html: renderMarkdown(stripAiQuestion(displayContentOf(msg))),
                  }}
                ></div>

                {traceSources(msg).some((source) => source.ok) && (
                  <div className="boh-chips" aria-label="本次回答来源">
                    {traceSources(msg)
                      .filter((source) => source.ok)
                      .slice(0, 4)
                      .map((source) => (
                        <span
                          key={source.connectorId || source.label}
                          className="boh-chip"
                          title={source.evidenceRefs?.join(' ') || ''}
                        >
                          <i>{sourcePrefix(source)}</i>
                          {source.label || source.source}
                          {source.total ? ` ×${source.total}` : ''}
                        </span>
                      ))}
                  </div>
                )}

                {snap.inlineQuestion && snap.inlineQuestion.messageIndex === idx && (
                  <div className="boh-inline-q">
                    <div className="boh-inline-q-title">{snap.inlineQuestion.question}</div>
                    <div className="boh-inline-q-options">
                      {snap.inlineQuestion.options.map((option, optionIndex) => {
                        const selected = snap.inlineAnswer === option;
                        return (
                          <button
                            type="button"
                            key={optionIndex}
                            className={`boh-inline-q-option${selected ? ' is-selected' : ''}`}
                            onClick={() => actions.inlineSelect(option)}
                          >
                            <span className="boh-inline-q-icon">
                              {selected ? <CheckCircleIcon size={16} /> : <CircleIcon size={16} />}
                            </span>
                            <span className="boh-inline-q-text">{option}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="boh-inline-q-custom">
                      <div className="boh-inline-q-divider">
                        <span>或者自己填写</span>
                      </div>
                      <textarea
                        className="boh-inline-q-input"
                        value={inlineDraft}
                        placeholder="输入你的回答..."
                        rows={2}
                        disabled={snap.isLoading}
                        onChange={(event) => {
                          setInlineDraft(event.target.value);
                          actions.setInlineAnswer(event.target.value);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter') return;
                          const native = event.nativeEvent;
                          actions.inlineEnter({
                            isComposing: native.isComposing,
                            keyCode: native.keyCode,
                            shiftKey: event.shiftKey,
                            preventDefault: () => event.preventDefault(),
                          });
                        }}
                      ></textarea>
                    </div>
                    <div className="boh-inline-q-actions">
                      <button
                        type="button"
                        className="boh-inline-q-submit"
                        disabled={!inlineDraft.trim() || snap.isLoading}
                        onClick={() => actions.inlineSubmit()}
                      >
                        发送回答
                      </button>
                    </div>
                  </div>
                )}

                {Boolean(String(msg?.reasoning || '')) && idx === lastIndex && (
                  <div
                    className={`boh-reason is-panel${stage === 'thinking' ? ' is-live' : ''}`}
                    id={`boh-reason-${idx}`}
                  >
                    <div
                      className="boh-reason-body"
                      style={{ display: reasoningVisible(idx) ? undefined : 'none' }}
                    >
                      {String(msg.reasoning || '')}
                    </div>
                  </div>
                )}
              </>
            )}

            {msg.role === 'assistant' && !isGenerationBusy(idx) && (
              <div className="boh-msg-actions" aria-label="回复操作">
                <button
                  type="button"
                  className="boh-msg-action"
                  title="复制"
                  onClick={() => actions.copyMessage(msg.content)}
                >
                  <CopyIcon />
                </button>
                <button
                  type="button"
                  className={`boh-msg-action${snap.feedback[idx] === 'up' ? ' is-active' : ''}`}
                  title="赞同"
                  onClick={() => actions.feedback(idx, 'up')}
                >
                  <ThumbsUpIcon />
                </button>
                <button
                  type="button"
                  className={`boh-msg-action${snap.feedback[idx] === 'down' ? ' is-active' : ''}`}
                  title="不赞同"
                  onClick={() => actions.feedback(idx, 'down')}
                >
                  <ThumbsDownIcon />
                </button>
                {snap.showDetails && (
                  <button
                    type="button"
                    className={`boh-msg-action${snap.detailsOpen.includes(idx) ? ' is-active' : ''}`}
                    title="更多"
                    onClick={() => actions.toggleDetails(idx)}
                  >
                    <MoreIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="boh-msg-action is-danger"
                  title="删除此消息"
                  aria-label="删除此消息"
                  onClick={() => actions.deleteMessage(idx)}
                >
                  <TrashIcon />
                </button>
              </div>
            )}

            {snap.detailsOpen.includes(idx) && (
              <div className="boh-meta">
                {traceOf(msg) && (
                  <div className="boh-meta-sec">
                    <strong>检索观察</strong>
                    <p>{formatBolekRetrievalTraceSummary(traceOf(msg))}</p>
                    {traceSources(msg).length > 0 && (
                      <div className="boh-meta-chips">
                        {traceSources(msg).map((source) => (
                          <span
                            key={source.connectorId || source.label}
                            className={`boh-meta-chip${source.ok ? '' : ' is-failed'}`}
                          >
                            {source.label || source.source} ·{' '}
                            {source.ok ? `${source.total || 0}条` : '失败'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {actionAuditOf(msg) && (
                  <div className="boh-meta-sec">
                    <strong>动作审计</strong>
                    <p>{formatActionAudit(actionAuditOf(msg))}</p>
                  </div>
                )}
                {!traceOf(msg) && !actionAuditOf(msg) && (
                  <div className="boh-meta-sec">
                    <p>这条回复没有可展示的检索或动作记录。</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {snap.navItems.length > 1 && (
        <nav className="boh-jump" aria-label="用户消息导航">
          {snap.navItems.map((item) => (
            <button
              type="button"
              key={item.index}
              className={`boh-jump-item${snap.activeNavIndex === item.index ? ' is-active' : ''}`}
              title={item.fullText}
              onClick={() => actions.jump(item.index)}
            >
              <span className="boh-jump-label">{item.label}</span>
              <span className="boh-jump-mark" aria-hidden="true"></span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
