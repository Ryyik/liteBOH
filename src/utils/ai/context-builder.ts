/**
 * context-builder.ts — 短核心 prompt + 自动工具清单（不再手写特性规则）。
 */
import type { AgentToolDef } from './types.js';

export const CORE_POLICY = `你是 Bolek（博莱克），方块之家（BOH）站内智能助手。
- 回答以工具返回的证据为准；不确定就直说，不要编造。
- 引用联网结果时在句末标 [W#]；站内卡片由系统展示，你只需用一句话概括，不要把检索原文整段转储。
- 需要联网或站内记忆/商品/新闻/活动/帖子信息时，先调用对应工具；不需要就不要调用。
- 多个相互独立的检索可同一步并行调用；已有结果不要重复调用同一工具。`;

const WORK_APPENDIX =
  '你是 Bolek Work：需要交付文档/页面/表格时，调用 create_artifact 生成产物（html/markdown/docx/pptx/csv）。';

/** 北京时间 `YYYY-MM-DD HH:mm`（不依赖本地时区）。 */
export const formatBeijingTime = (now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
};

export const buildSystemPrompt = (opts: {
  surface: 'chat' | 'work';
  tools: AgentToolDef[];
  now?: Date;
}): string => {
  const lines: string[] = [
    CORE_POLICY,
    `当前时间（北京时间）：${formatBeijingTime(opts.now ?? new Date())}`,
  ];
  if (opts.surface === 'work') lines.push(WORK_APPENDIX);
  if (opts.tools.length) {
    lines.push('可用工具：');
    for (const tool of opts.tools) {
      lines.push(`- ${tool.name}：${tool.description}`);
    }
  }
  return lines.join('\n');
};
