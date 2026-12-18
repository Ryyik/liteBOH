/**
 * V2 斜杠命令的**唯一真源**：命令表 + 菜单过滤 + 输入解析 + 下一轮工具覆盖切换。
 *
 * 纯函数、零副作用：执行（切 surface / 清会话 / 换模型 / 弹设置）留在输入区组件里，
 * 那边才拿得到 sessionId、store 与 toast。
 *
 * 口径（方案 053）：
 *   · 精简保留 12 条：chat / work / new / clear / model / settings / usage / stop / web / memory / cloud / help；
 *     删除 V1 的 /temp /compress；
 *   · /web /memory /cloud 不再是会话级检索开关，而是「下一轮强制调用对应工具」
 *     （ToolOverride.force），由 store 的 pendingToolOverride 带给下一轮 runAgentTurn；
 *   · 菜单只认「正在输入的单个命令词」——以 `/` 开头、单行、不含空白；一旦输入了参数
 *     （出现空白）菜单就关闭，Enter 走 parseSlashInput 的命令执行或普通发送。
 */
import type { ToolOverride } from '@/utils/ai/agent-engine.js';

export const SLASH_COMMANDS = [
  { keyword: 'chat', label: 'Chat 形态', description: '切回对话形态', kind: 'action' },
  {
    keyword: 'work',
    label: 'Bolek Work',
    description: '切到 Work 形态（右侧工作台）',
    kind: 'action',
  },
  { keyword: 'new', label: '新对话', description: '开启一个全新会话', kind: 'action' },
  { keyword: 'clear', label: '清空当前对话', description: '清空当前会话的消息', kind: 'action' },
  {
    keyword: 'model',
    label: '切换模型',
    description: '用法：/model 模式名，例如 /model Balance',
    kind: 'arg',
  },
  { keyword: 'settings', label: '打开设置', description: '打开设置面板', kind: 'action' },
  { keyword: 'usage', label: '用量详情', description: '打开设置并查看用量', kind: 'action' },
  { keyword: 'stop', label: '停止生成', description: '停止当前正在生成的回答', kind: 'action' },
  {
    keyword: 'web',
    label: '强制联网（下一轮）',
    description: '下一轮强制调用 web_search',
    kind: 'toggle',
    tool: 'web_search',
  },
  {
    keyword: 'memory',
    label: '强制查记忆（下一轮）',
    description: '下一轮强制调用 memory_search',
    kind: 'toggle',
    tool: 'memory_search',
  },
  {
    keyword: 'cloud',
    label: '强制查我的 Cloud+（下一轮）',
    description: '下一轮强制 memory_search 限定 cloud_entry',
    kind: 'toggle',
    tool: 'memory_search',
    args: { sources: ['cloud_entry'] },
  },
  { keyword: 'help', label: '帮助', description: '显示可用斜杠命令', kind: 'action' },
] as const;

export type SlashCommand = (typeof SLASH_COMMANDS)[number];

/** 命令分类：action 直接执行；arg 需要参数（选中后把输入框替换成 `/${keyword} `）；toggle 切换下一轮工具覆盖 */
export type SlashCommandKind = SlashCommand['kind'];

/**
 * 菜单过滤：输入以 `/` 开头、单行、不含空白时，按 keyword 前缀过滤命令。
 * 空命令词（`/`）列出全部 12 条；带参数（出现空白）、多行、非斜杠输入一律返回空数组（菜单关闭）。
 */
export const filterSlashCommands = (input: string): readonly SlashCommand[] => {
  if (!input.startsWith('/')) {
    return [];
  }
  // 空白含换行：用户已经在写参数（/model Balance）或多行文本，不再是在挑命令
  if (/\s/.test(input)) {
    return [];
  }
  const prefix = input.slice(1).toLowerCase();
  if (!prefix) {
    return SLASH_COMMANDS;
  }
  return SLASH_COMMANDS.filter((command) => command.keyword.startsWith(prefix));
};

/**
 * 解析：第一个空白之前是命令词（大小写不敏感，必须精确匹配命令表），之后 trim 后是参数。
 * 非斜杠输入、多行输入、未知命令词均返回 null（由调用方按普通消息处理或忽略）。
 */
export const parseSlashInput = (input: string): { command: SlashCommand; arg: string } | null => {
  if (!input.startsWith('/') || input.includes('\n')) {
    return null;
  }
  const matched = input.slice(1).match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!matched) {
    return null;
  }
  const keyword = matched[1].toLowerCase();
  const command = SLASH_COMMANDS.find((item) => item.keyword === keyword);
  if (!command) {
    return null;
  }
  return { command, arg: (matched[2] ?? '').trim() };
};

/** `/help` 文案：从命令表派生，保证与菜单不漂移（形如 `/chat /work ... /help`） */
export const formatSlashHelp = (): string =>
  SLASH_COMMANDS.map((command) => `/${command.keyword}`).join(' ');

/** 切换下一轮工具覆盖的命令形状（来自 SLASH_COMMANDS 的 toggle 条目） */
export type SlashToolTarget = { tool: string; args?: Record<string, unknown> };

export type ToggleForcedToolResult = {
  /** 切换后的覆盖；force 与 disable 都为空时为 null（store 应把 pendingToolOverride 置空） */
  override: ToolOverride | null;
  /** 本次是开启强制（true）还是取消（false） */
  enabled: boolean;
};

type ForcedEntry = { name: string; args?: Record<string, unknown> };

const sameToolArgs = (a?: Record<string, unknown>, b?: Record<string, unknown>) =>
  JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

const buildOverride = (force: ForcedEntry[], disable: string[]): ToolOverride | null => {
  if (force.length === 0 && disable.length === 0) {
    return null;
  }
  return {
    ...(force.length ? { force } : {}),
    ...(disable.length ? { disable } : {}),
  };
};

/**
 * 切换「下一轮强制调用某工具」的 pendingToolOverride：
 *   · 同一工具 + 同一参数已在 force 里 ⇒ 取消（移除该项）；
 *   · 否则替换掉同名工具的旧强制项并追加（例如 /cloud 之后 /memory 只保留后者，避免同名两条冲突）；
 *   · 两种分支都把该工具从 disable 里移除（强制优先，不能被禁用挡住）。
 */
export const toggleForcedTool = (
  current: ToolOverride | null | undefined,
  target: SlashToolTarget,
): ToggleForcedToolResult => {
  const force = [...(current?.force ?? [])];
  const disable = (current?.disable ?? []).filter((name) => name !== target.tool);
  const existing = force.findIndex(
    (item) => item.name === target.tool && sameToolArgs(item.args, target.args),
  );
  if (existing !== -1) {
    force.splice(existing, 1);
    return { override: buildOverride(force, disable), enabled: false };
  }
  const next = force.filter((item) => item.name !== target.tool);
  next.push(target.args ? { name: target.tool, args: { ...target.args } } : { name: target.tool });
  return { override: buildOverride(next, disable), enabled: true };
};
