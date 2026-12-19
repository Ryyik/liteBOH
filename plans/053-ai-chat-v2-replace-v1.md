# 053 — /ai-chat 原地换 V2（Bolek）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 V2（React 岛）原地替换 `/ai-chat` 的 V1 博莱克：导航球 + keepAlive、Bolek Work（Codex 风双栏工作台）、模型自主的联网/记忆工具与站内卡片、额度新口径、登录引导，并把全局 AI 岛与论坛内联卡迁到同一引擎。

**Architecture:** 新增框架无关的 `src/utils/ai/**`（AgentEngine / 工具注册表 / 卡片与产物 / 传输层 / 上下文构建 / 临时问答），React 岛与 Vue 岛/内联卡只做渲染壳。站内卡片由工具执行器从 DB 行直接构建 canonical payload（模型只写文字与引用）；联网/记忆由模型经 tool calling 自主决定；额度显示单源在 `src/utils/ai-quota-display.js`。

**Tech Stack:** Vue 3 + Vite 7 + React 19（整页岛）、TypeScript（`src/utils/ai/**` 受 vue-tsc 检查）、Zustand、IndexedDB（idb）、Vitest、Playwright 探针、Supabase（`api-key-vault` / `boh-ai-retrieval` EF）。

**Spec:** 本文件（2026-12-18 对话已拍板的决策见下）。

## 决策记录（已确认）

| 项 | 决定 |
|---|---|
| 替换方式 | 原地 `/ai-chat` 换成 V2；`/ai-chat-v2` 重定向到 `/ai-chat`；`/lab` 仍落 `/ai-chat?surface=work` |
| 路由行为 | 恢复 V1 的 `immersiveNav`（导航球）+ `keepAlive`（切页不掐流），`keepAliveName: 'BolekChatPage'` |
| Bolek Work | ChatGPT Codex 风双栏工作台（左对话/任务，右工作台：步骤 / 产物与变更 / 来源）；产物支持 HTML 片段预览 + Markdown / Word / PPT / 表格下载；保留 `?surface=work` |
| 意图 | 联网搜索、记忆库查询全部由模型自主决定（工具化）；记忆默认可用但不是每轮必查；移除前端「智能搜索」开关与死掉的 thinking 开关 |
| 附件图片 | 只有当前模型 `capability === 'multimodal'` 时才显示附件入口；线上公开模式目前全是 `chat` → 默认隐藏，后台把某模式改成 `multimodal` 即自动出现 |
| 语音 | 语音输入与朗读（TTS）全部删除（UI、hooks、services、settings 字段） |
| 斜杠 | 精简保留：`/chat /work /new /clear /model /settings /usage /stop /help` + `/web /memory /cloud` 改为「本轮强制/关闭对应工具」；删除 `/temp` `/compress` |
| 旧会话 | 不迁移 V1 的 `boh_chat_sessions` |
| 品牌 | 统一叫 `Bolek` / `Bolek Work`；错误/用量文案「登录后使用更强的 Bolek」并带登录引导按钮；清掉所有 DeepSeek 外链与文案 |
| 图片能力判定 | 严格按 `capability === 'multimodal'`；不新增字段（`bolek_model_configs.capability` 已是真源，`list_public_bolek_modes` 已返回该列） |
| 主题 | V2 保留自己的主题偏好（`chat-demo:theme-preference`），不跟主站 `[data-theme]` 同步 |
| 额度显示 | 每档与自己比：满额都是 100%，只显示最多两位小数；单源模块，删掉 V2 自带副本 |
| 站内卡片 | 落地 5 类：`product` / `product_compare` / `news` / `activity` / `forum_post`；executor 从 DB 行直接生成，模型只写文字 |
| 岛 / 内联卡 | 全局 `BohIslandAnswer`（问博莱克）与论坛 `BohForumAnswerCard` 同步迁到 V2 引擎（`src/utils/ai/ephemeral.ts`），会话交接改用 V2 session id |
| 工程 | 裁 mermaid 压回 30MB 包体；升 `vite >= 7.3.8`；`katex` low 接受并记基线；补 V2 单测与探针；更新 `AGENTS.md` 计数；新逻辑全部放 `src/utils/ai/**` 受类型检查；无关未跟踪文件不进提交 |

## Global Constraints

- 品牌文案只用 `Bolek` / `Bolek Work`；全仓（`src/islands/ai-chat/**` 内）不得出现 `platform.deepseek.com`、`DeepSeek` 外链或「登录后使用更强大的 Bolek」（改为「登录后使用更强的 Bolek」）。
- `/ai-chat` 路由：`meta: { immersiveNav: true, keepAlive: true, keepAliveName: 'BolekChatPage' }`，页面组件 `defineOptions({ name: 'BolekChatPage' })`。
- `/ai-chat-v2` 只做 redirect 到 `/ai-chat`（保留 query）；不保留第二个页面路由。
- 语音/朗读：`src/islands/ai-chat/app` 内不得再出现 `VoiceButton`、`ReadAloudButton`、`useVoiceInput`、`transcribe(`、`synthesize(`、`services/speech`。
- 额度百分比：`formatQuotaPercent` 最多两位小数、去尾零；`resolveAiQuotaDisplay` 不得再引用 `resolveTierQuotaPercent` / `PLAN_AI_TOKEN_PERCENTS`。
- 卡片 payload 只能由 `src/utils/ai/cards.ts` 的构建器从 DB 行生成；模型输出/工具参数不得直接决定价格、图片、URL 字段。
- 联网/记忆工具：模型没调工具就不查；`/web` `/memory` `/cloud` 只影响下一轮（发完后清空）。
- 图片附件入口仅当 `getChatModelCapability() === 'multimodal'`；其余时候 DOM 中不能出现上传按钮/拖拽处理。
- 新增共享逻辑放 `src/utils/ai/**`（`.ts`，受 `tsconfig.app.json` 类型检查）；`src/islands/ai-chat/boh/**` 为 V2 自有 React 代码（不在 vendored `app/` 下新增文件）。
- 分层门禁：`supabase.from/rpc/functions.invoke` 只允许在 `src/utils/**`、`src/stores/**`；新数据访问放 `src/utils/api/ai-site-content-api.js`。
- 依赖与包体：移除 `mermaid`；`check-bundle-size` 必须 PASS（app ≤ 30MB，单 JS ≤ 800KB）；`security:audit` 必须 exit 0（`vite >= 7.3.8`，`katex` low 写入基线并在 commit message 说明）。
- 提交只用明确路径（`git commit -F <msg> -- <paths>`）；不提交 `.trae-html-share-packages/`、不撤销并行会话在 `eslint.config.js` 里的 `.claude/**` 改动；不 push（由用户决定）。
- 每次门禁判绿前先确认基线；`npm run verify` / `npm run verify:full` 最终必须绿；新增探针登记进 `docs/guides/PROBES.md` 与 `AGENTS.md` §2。

## 现状基线（2026-12-18 已在本会话落地并自证）

- `mode` 路由修复：`boh-transport.ts` 已把 `modeId` 传给 `callVaultSiliconChatStream`（此前空 `mode` 被 EF 兜底到 `fast`）。
- 模型选择器按文案自适应宽度（min 84 / max 172，移动端 `collapsedToggles` 跟随子元素宽度变化）；`ai-chat-page.css` 未分层规则补 `padding`/`flex-shrink`。
- `theme.ts` `setupTheme()` 返回清理函数并在卸载时复位 `appliedTheme`、恢复 `theme-color`（修「二次进入变暗色失效」）。
- 已实测：`lint` exit 0（77 warnings）、`type-check` exit 0、`vite build` exit 0；`check:shell-precache` / `check:first-paint-budget` PASS；`check:bundle-size` FAIL（app 34.3MB > 30MB，mermaid 家族约 2.5MB）；`security:audit` exit 1（vite critical / mermaid high / katex low）；`verify:fast` 卡在 `check:untracked-imports`（提交时带齐即可）。

## 文件地图

**新增（共享 / 受类型检查）**
- `src/utils/ai/types.ts` — 工具、事件、卡片、产物、对话消息类型
- `src/utils/ai/cards.ts` — `SiteCard` 判别联合 + 5 个 canonical 构建器
- `src/utils/ai/tools/registry.ts` — 工具注册表与执行调度
- `src/utils/ai/tools/web-search.ts` — `web_search`
- `src/utils/ai/tools/memory-search.ts` — `memory_search`
- `src/utils/ai/tools/site-search.ts` — `site_search`
- `src/utils/ai/tools/create-artifact.ts` — `create_artifact`（Work 形态）
- `src/utils/ai/context-builder.ts` — 短核心 prompt + 自动工具清单 + 时间锚点
- `src/utils/ai/agent-engine.ts` — `runAgentTurn`（tool loop）
- `src/utils/ai/transport.ts` — 由 `src/islands/ai-chat/app/services/api/boh-transport.ts` 迁入并升级（`agentChat` 支持 `tools`/`tool_calls`）
- `src/utils/ai/artifacts.ts` — 产物导出（html/md/docx/pptx/csv）
- `src/utils/ai/ephemeral.ts` — 岛 / 论坛内联卡用的无持久化问答
- `src/utils/api/ai-site-content-api.js` — 卡片/站内检索的数据层查询

**新增（V2 自有 UI，`src/islands/ai-chat/boh/`）**
- `src/islands/ai-chat/boh/site-bridge.ts` — 打开主站登录弹窗等桥接
- `src/islands/ai-chat/boh/cards/CardsBlock.tsx` 及 5 个卡片组件 + `cards.css`
- `src/islands/ai-chat/boh/work/Workbench.tsx` + `Workbench.module.css`
- `src/islands/ai-chat/boh/slash/commands.ts` + `SlashMenu.tsx` + `SlashMenu.module.css`
- `src/islands/ai-chat/boh/handoff.ts` — 内联卡/岛 → 全页 V2 会话交接（写 IndexedDB + 待打开 id）
- `src/islands/ai-chat/app/services/chat/agent-bridge.ts` — 本地消息 ↔ `AgentMessage` 转换
- `src/islands/ai-chat/app/services/model-capability.ts` — 当前模型能力小 store

**修改**
- `src/router/routes/public.ts` — `/ai-chat` 表单改 V2；新增 `/ai-chat-v2` redirect
- `src/views/AiChatV2/index.vue` — `name: 'BolekChatPage'`、加载失败兜底 UI、`query.surface` / 交接 id 转发
- `src/utils/ai-quota-display.js` — 新口径单源重写
- `src/islands/ai-chat/app/services/settings.ts` — 删 voice/tts 字段；新增 `surface`（`boh-ai:surface`）
- `src/islands/ai-chat/app/services/chat/store.ts` — `streamReply` 改走 `runAgentTurn`；`clearSession`；模型能力 `setChatModel`
- `src/islands/ai-chat/app/services/chat/types.ts` / `reply.ts` / `view.ts` — `site_cards` / `tool_step` / `artifact` 块
- `src/islands/ai-chat/app/components/messages/AssistantMessage.tsx` — 渲染卡片、删朗读与 DeepSeek 链接
- `src/islands/ai-chat/app/components/chatInput/ChatInput.tsx` — 删语音/搜索开关、能力门控上传、斜杠菜单
- `src/islands/ai-chat/app/components/chatInput/ModelSelect.tsx` — `capability` 传递
- `src/islands/ai-chat/app/components/settings/UsageSetting.tsx` — 用单源额度模块 + 登录引导
- `src/islands/ai-chat/app/components/markdown/MarkdownAstRenderer.tsx` / `CodeBlock.tsx` / `highlight.ts` — 去 mermaid、可选去 prismjs
- `src/islands/ai-chat/app/services/attachments.ts` — 图片本地化（IDB + dataURL），删除 Files API 上传
- `src/components/BohIslandAnswer.vue`、`src/composables/useBohIsland.js`、`src/views/Forum/components/BohForumAnswerCard.vue` — 改用 `askBolekEphemeral`
- `src/utils/boh-ai-session-handoff.js` — 改为 V2 sessionId 交接
- `package.json` / `package-lock.json` — 删 `mermaid`（及按预算 `prismjs`），升 `vite`
- `AGENTS.md` / `docs/guides/PROBES.md` — 计数与新探针/门禁表

**删除**
- `src/islands/ai-chat/app/components/chatInput/{VoiceButton.tsx,VoiceButton.module.css,Spectrum.tsx,Spectrum.module.css,useVoiceInput.ts}`
- `src/islands/ai-chat/app/components/messages/{ReadAloudButton.tsx,ReadingBars.tsx,ReadingBars.module.css}`
- `src/islands/ai-chat/app/services/speech/*`、`src/islands/ai-chat/app/services/api/speech.ts`
- `src/islands/ai-chat/app/components/markdown/{MermaidDiagram.tsx}`、`src/islands/ai-chat/app/services/markdown/mermaid.ts`
- `src/islands/ai-chat/app/services/api/boh-transport.ts`（内容迁至 `src/utils/ai/transport.ts`，原路径可留一行 re-export 过渡后删）

---

## Phase 0 — 共享基础（不改变路由行为，可独立提交）

### Task 1: 额度显示新口径（单源）

**Files:**
- Modify: `src/utils/ai-quota-display.js`
- Modify: `src/islands/ai-chat/app/components/settings/UsageSetting.tsx`
- Test: `tests/unit/ai-quota-own-scale.test.js`（新建）、`tests/unit/bolek-quota-percent.test.js`（改断言）

**Interfaces:**
- Produces: `resolveAiQuotaDisplay(input)`（保持现有返回字段名：`remainingLabel/usedLabel/detailLabel/titleLabel/packLabel/meterPercent/isUnlimited/hasPack/usedTokens/baseTokenLimit/totalTokenLimit/bonusTokens/usedPercent/totalPercent/remainingPercent/meterText/degraded/tierPercent`）、`formatQuotaPercent(value)`
- 口径：`base = baseTokenLimit > 0 ? baseTokenLimit : totalTokenLimit`；`totalPercent = (base + bonusTokens) / base * 100`；`usedPercent = usedTokens / base * 100`；`remainingPercent = max(0, totalPercent - usedPercent)`；`meterPercent = clamp(usedPercent / totalPercent * 100, 0, 100)`；`tierPercent` 恒为 `null`；`-1` → `isUnlimited: true`。

- [ ] **Step 1: 写失败测试**

```js
// tests/unit/ai-quota-own-scale.test.js
import { describe, it, expect } from 'vitest';
import { formatQuotaPercent, resolveAiQuotaDisplay } from '../../src/utils/ai-quota-display.js';

describe('额度自有刻度：每个档位满额都是 100%', () => {
  it('Pro/Max/Ultra/free 零使用都显示 100%', () => {
    for (const [tier, limit] of [['free', 50000], ['pro', 1000000], ['max', 3000000], ['ultra', 6000000]]) {
      const d = resolveAiQuotaDisplay({
        tier, usedTokens: 0, tokenLimit: limit, baseTokenLimit: limit, bonusTokens: 0,
      });
      expect(d.remainingLabel).toBe('100%');
      expect(d.usedLabel).toBe('0%');
      expect(d.meterPercent).toBe(0);
    }
  });
  it('用掉一半 → 剩余 50%，不同档互不影响', () => {
    expect(resolveAiQuotaDisplay({ tier: 'pro', usedTokens: 500000, tokenLimit: 1000000, baseTokenLimit: 1000000, bonusTokens: 0 }).remainingLabel).toBe('50%');
    expect(resolveAiQuotaDisplay({ tier: 'max', usedTokens: 1500000, tokenLimit: 3000000, baseTokenLimit: 3000000, bonusTokens: 0 }).remainingLabel).toBe('50%');
  });
  it('最多两位小数并去尾零', () => {
    expect(resolveAiQuotaDisplay({ tier: 'pro', usedTokens: 333333, tokenLimit: 1000000, baseTokenLimit: 1000000, bonusTokens: 0 }).remainingLabel).toBe('66.67%');
    expect(formatQuotaPercent(100)).toBe('100');
    expect(formatQuotaPercent(99.5)).toBe('99.5');
    expect(formatQuotaPercent(33.333)).toBe('33.33');
  });
  it('剩余 > 0 但四舍五入成 100 时显示 99.99', () => {
    expect(resolveAiQuotaDisplay({ tier: 'pro', usedTokens: 1, tokenLimit: 1000000, baseTokenLimit: 1000000, bonusTokens: 0 }).remainingLabel).toBe('99.99%');
  });
  it('附加包只在总额上超过 100%', () => {
    const d = resolveAiQuotaDisplay({ tier: 'pro', usedTokens: 0, tokenLimit: 1100000, baseTokenLimit: 1000000, bonusTokens: 100000 });
    expect(d.remainingLabel).toBe('110%');
    expect(d.hasPack).toBe(true);
  });
  it('不限量返回 ∞；超额剩余归零', () => {
    expect(resolveAiQuotaDisplay({ tier: 'ultra', usedTokens: 0, tokenLimit: -1, baseTokenLimit: -1 }).isUnlimited).toBe(true);
    expect(resolveAiQuotaDisplay({ tier: 'free', usedTokens: 60000, tokenLimit: 50000, baseTokenLimit: 50000, bonusTokens: 0 }).remainingLabel).toBe('0%');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-quota-own-scale.test.js`
Expected: FAIL（当前 Pro/Max 在满额时 Max 显示 `300%` 之类；`formatQuotaPercent(99.5)` 走 `String(Math.round(n))` 得到 `100`）

- [ ] **Step 3: 重写 `src/utils/ai-quota-display.js`**

```js
// 删除 import { resolveTierQuotaPercent }，改为自有刻度
export function formatQuotaPercent(value) {
  const n = toFiniteNumber(value);
  if (n <= 0) return '0';
  return String(Math.round(n * 100) / 100);
}

const formatRemainingPercent = (value) => {
  const n = toFiniteNumber(value);
  const rounded = Math.round(n * 100) / 100;
  // 还有剩余却四舍五入成 100 会让人以为没消耗过
  if (n > 0 && n < 100 && rounded >= 100) return '99.99';
  return formatQuotaPercent(rounded);
};

export function resolveAiQuotaDisplay(input = {}) {
  const totalTokenLimit = toFiniteNumber(input.tokenLimit ?? input.limit);
  const usedTokens = Math.max(0, toFiniteNumber(input.usedTokens ?? input.used));
  if (totalTokenLimit === -1) return unlimitedDisplay();
  const bonusTokens = Math.max(0, toFiniteNumber(input.bonusTokens));
  let baseTokenLimit = toFiniteNumber(input.baseTokenLimit);
  let degraded = !(baseTokenLimit > 0);
  if (degraded) {
    baseTokenLimit = totalTokenLimit > 0 ? totalTokenLimit : 0;
  }
  const totalPercent = baseTokenLimit > 0 ? ((baseTokenLimit + bonusTokens) / baseTokenLimit) * 100 : 100;
  const usedPercent = baseTokenLimit > 0 ? (usedTokens / baseTokenLimit) * 100 : 0;
  const packPercent = baseTokenLimit > 0 ? (bonusTokens / baseTokenLimit) * 100 : 0;
  const remainingPercent = Math.max(0, totalPercent - usedPercent);
  const meterPercent = totalPercent > 0 ? Math.max(0, Math.min(100, (usedPercent / totalPercent) * 100)) : 0;
  const usedLabel = `${formatQuotaPercent(usedPercent)}%`;
  const totalLabel = `${formatQuotaPercent(totalPercent)}%`;
  const remainingLabel = `${formatRemainingPercent(remainingPercent)}%`;
  const hasPack = bonusTokens > 0;
  const packLabel = packPercent > 0 ? `+${formatQuotaPercent(packPercent)}%` : '';
  return {
    isUnlimited: false, degraded, hasPack, tierPercent: null,
    usedTokens, baseTokenLimit, totalTokenLimit, bonusTokens,
    usedPercent, usedLabel, totalPercent, totalLabel, packPercent, packLabel,
    remainingPercent, remainingLabel, meterPercent, meterText: `${formatQuotaPercent(meterPercent)}%`,
    detailLabel: hasPack ? `已用 ${usedLabel} · 含附加包 · 每日 0:00 重置` : `已用 ${usedLabel} · 每日 0:00 重置`,
    titleLabel: hasPack
      ? `今日剩余 ${remainingLabel}（总额 ${totalLabel}，含附加包 ${packLabel}）· 已用 ${usedLabel} · 北京时间 0:00 重置`
      : `今日剩余 ${remainingLabel} · 已用 ${usedLabel} · 北京时间 0:00 重置`,
  };
}
```
`unlimitedDisplay()` 保持原样（返回 `remainingLabel: '∞'` 等）。

- [ ] **Step 4: `UsageSetting.tsx` 改引单源**

删除文件内 `TIER_PERCENT`、`resolveDisplay`、`percent`、`number` 等副本；改为：

```tsx
import { resolveAiQuotaDisplay } from '@/utils/ai-quota-display.js';
// …
const display = quota ? resolveAiQuotaDisplay({
  tier: quota.tier ?? '',
  usedTokens: quota.usedTokens,
  tokenLimit: quota.tokenLimit,
  baseTokenLimit: quota.baseTokenLimit,
  bonusTokens: quota.bonusTokens,
}) : null;
// 渲染：今日剩余 {display.remainingLabel} · 已用 {display.usedLabel}
// 进度条 width: `${display.meterPercent}%`；底部把「Pro = 100%」文案删掉
```
guest / 无 quota 分支保留到 Task 5 再改文案。

- [ ] **Step 5: 更新旧测试并全跑**

把 `tests/unit/bolek-quota-percent.test.js` 中依赖「Pro=100 尺子缩放」的断言改成自有刻度；`resolveTierQuotaPercent` 本身留在 `subscription-benefits.js`（订阅页可能仍用），但 `ai-quota-display.js` 不再引用它。

Run: `./node_modules/.bin/vitest run tests/unit/ai-quota-own-scale.test.js tests/unit/bolek-quota-percent.test.js`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git commit -F - -- src/utils/ai-quota-display.js src/islands/ai-chat/app/components/settings/UsageSetting.tsx tests/unit/ai-quota-own-scale.test.js tests/unit/bolek-quota-percent.test.js <<'EOF'
feat(ai): 额度显示改为每档自有 100% 刻度并最多两位小数

V2 UsageSetting 副本（max 250/ultra 500）已落后现行 300/600；收口到 ai-quota-display.js 单源。
EOF
```

### Task 2: 删除语音输入与朗读

**Files:**
- Delete: `src/islands/ai-chat/app/components/chatInput/{VoiceButton.tsx,VoiceButton.module.css,Spectrum.tsx,Spectrum.module.css,useVoiceInput.ts}`
- Delete: `src/islands/ai-chat/app/components/messages/{ReadAloudButton.tsx,ReadingBars.tsx,ReadingBars.module.css}`
- Delete: `src/islands/ai-chat/app/services/speech/`（`readAloud.ts`、`recorder.ts`）、`src/islands/ai-chat/app/services/api/speech.ts`
- Modify: `components/chatInput/ChatInput.tsx`、`components/messages/AssistantMessage.tsx`、`App.tsx`、`services/settings.ts`
- Test: `tests/unit/ai-chat-v2-no-voice.test.js`（新建）

**Interfaces:**
- `useSettings` 删除 `ttsVoice` 字段、`TtsVoice`、`initialTtsVoice`、`setTtsVoice`、`KEYS.ttsVoice`；其余设置字段不变。

- [ ] **Step 1: 写失败守卫测试**

```js
// tests/unit/ai-chat-v2-no-voice.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = process.cwd();
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(join(ROOT, 'src/islands/ai-chat')).filter((f) => /\.(ts|tsx)$/.test(f));
const forbidden = ['VoiceButton', 'ReadAloudButton', 'useVoiceInput', 'services/speech', 'transcribe(', 'synthesize(', '/v1/tools'];

describe('V2 语音/朗读已全部移除', () => {
  it('源码零引用', () => {
    const hits = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const word of forbidden) if (src.includes(word)) hits.push(`${f}: ${word}`);
    }
    expect(hits).toEqual([]);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-no-voice.test.js`
Expected: FAIL（列出 `VoiceButton`、`useVoiceInput`、`ReadAloudButton` 等）

- [ ] **Step 3: 删除文件并清理引用**

```bash
rm -f src/islands/ai-chat/app/components/chatInput/VoiceButton.tsx \
  src/islands/ai-chat/app/components/chatInput/VoiceButton.module.css \
  src/islands/ai-chat/app/components/chatInput/Spectrum.tsx \
  src/islands/ai-chat/app/components/chatInput/Spectrum.module.css \
  src/islands/ai-chat/app/components/chatInput/useVoiceInput.ts \
  src/islands/ai-chat/app/components/messages/ReadAloudButton.tsx \
  src/islands/ai-chat/app/components/messages/ReadingBars.tsx \
  src/islands/ai-chat/app/components/messages/ReadingBars.module.css \
  src/islands/ai-chat/app/services/api/speech.ts
rm -rf src/islands/ai-chat/app/services/speech
```
- `ChatInput.tsx`：删 `useVoiceInput`/`Spectrum`/`stopReadAloud` 导入；删 `voice`、`recording`、`voice.status !== 'idle'` 条件；`canSend = !importingHistory && !streaming && draftReady`。
- `AssistantMessage.tsx`：删 `ReadAloudButton`、`stopReadAloud` 导入与用法。
- `App.tsx`：删 `stopReadAloud` 导入与 `useEffect(stopReadAloud, [activeId])`。
- `services/settings.ts`：删 `ttsVoice` 相关全部代码。

- [ ] **Step 4: 运行测试与 lint**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-no-voice.test.js && ./node_modules/.bin/eslint src/islands/ai-chat/index.tsx src/views/AiChatV2/index.vue`
Expected: PASS / exit 0

- [ ] **Step 5: Commit**

```bash
git add -A src/islands/ai-chat/app/components/chatInput src/islands/ai-chat/app/components/messages src/islands/ai-chat/app/services tests/unit/ai-chat-v2-no-voice.test.js
# 注意：仍不要 git add -A 整个仓库
git commit -m "refactor(ai): 删除 V2 语音输入与朗读（后端不支持 ASR/TTS）"
```

### Task 3: 假开关清理 + 模型能力（附件图片门控）

**Files:**
- Modify: `src/islands/ai-chat/app/services/api/boh-transport.ts`（`RuntimeModel.capability`）
- Create: `src/islands/ai-chat/app/services/model-capability.ts`
- Modify: `components/chatInput/ModelSelect.tsx`、`components/chatInput/ChatInput.tsx`、`services/chat/store.ts`
- Test: `tests/unit/ai-chat-v2-capability.test.js`（新建）

**Interfaces:**
- `RuntimeModel` 增加 `capability: string`；`loadRuntimeModels()` 返回项用 `mode?.capability || 'chat'`。
- `model-capability.ts`：`useModelCapability` zustand store `{ capability: string }` + `setModelCapability(capability)`。
- `store.ts`：`setChatModel(model: string, capability = 'chat')` 同时写入 capability store；`getChatModelCapability()`。

- [ ] **Step 1: 写失败测试（源码守卫）**

```js
// tests/unit/ai-chat-v2-capability.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(`src/islands/ai-chat/app/${p}`, 'utf8');
describe('能力门控与假开关清理', () => {
  it('RuntimeModel 透传 capability 且按 multimodal 判定', () => {
    const t = read('services/api/boh-transport.ts');
    expect(t).toMatch(/capability:\s*string/);
    expect(t).toMatch(/capability:\s*mode\?\.capability\s*\|\|\s*'chat'/);
  });
  it('输入区不再渲染智能搜索开关', () => {
    const c = read('components/chatInput/ChatInput.tsx');
    expect(c).not.toMatch(/aria-label=\{t\('search'\)\}/);
    expect(c).not.toMatch(/setSearch\(/);
  });
  it('上传按钮只在 multimodal 时渲染', () => {
    const c = read('components/chatInput/ChatInput.tsx');
    expect(c).toMatch(/useModelCapability/);
    expect(c).toMatch(/canAttachImages\s*&&/);
    expect(c).not.toMatch(/const thinking = useSettings/);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-capability.test.js`
Expected: FAIL

- [ ] **Step 3: 实现**

`boh-transport.ts`：

```ts
export type RuntimeModel = {
  id: string; name: string; providerKey: string; url: string;
  modeId: string;
  /** bolek_model_configs.capability：chat | multimodal … */
  capability: string;
  quotaMultiplier: number | null; tagline: string; minTier: string;
};
// loadRuntimeModels() map 中：
capability: mode?.capability || 'chat',
```

新建 `services/model-capability.ts`：

```ts
import { create } from 'zustand'
export const useModelCapability = create<{ capability: string }>(() => ({ capability: 'chat' }))
export const setModelCapability = (capability: string) =>
  useModelCapability.setState({ capability: capability || 'chat' })
```

`ModelSelect.tsx`：`Option` 增加 `capability: string`（来自 `item.capability`）；选中/初始回填时调用 `setChatModel(hit.value, hit.capability)` 与 `setModelCapability(hit.capability)`。`store.ts` 的 `setChatModel(model, capability = 'chat')` 同步调用 `setModelCapability(capability)`。

`ChatInput.tsx`：
- 删除 `thinking` 变量、`search` 变量、`智能搜索` 按钮与 `GlassLayer`（若无其它用途）、`togglesRef` 里对应按钮。
- 增加：

```tsx
const canAttachImages = useModelCapability((state) => state.capability === 'multimodal')
```
- 上传 IconButton、隐藏 `<input type="file">`、`DraftAttachments`、拖拽处理全部由 `canAttachImages && (...)` 包裹；`useFileDrop(canAttachImages ? acceptFiles : null)`（若 hook 签名不接受 null，则内部条件返回）。

- [ ] **Step 4: 测试与 lint**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-capability.test.js && ls src/islands/ai-chat/app/components/chatInput`
Expected: PASS；无 VoiceButton/Spectrum/useVoiceInput 文件

- [ ] **Step 5: Commit**

```bash
git commit -F - -- src/islands/ai-chat/app/services/api/boh-transport.ts src/islands/ai-chat/app/services/model-capability.ts src/islands/ai-chat/app/components/chatInput/ModelSelect.tsx src/islands/ai-chat/app/components/chatInput/ChatInput.tsx src/islands/ai-chat/app/services/chat/store.ts tests/unit/ai-chat-v2-capability.test.js <<'EOF'
feat(ai): 模型 capability 透传；图片附件按 multimodal 显示；移除假搜索/思考开关
EOF
```

### Task 4: 品牌统一 + 登录引导 + 清理 DeepSeek 外链

**Files:**
- Create: `src/islands/ai-chat/boh/site-bridge.ts`
- Modify: `src/islands/ai-chat/app/components/settings/UsageSetting.tsx`、`components/messages/AssistantMessage.tsx`、`app/components/sider/Sider.tsx`（如需）、i18n 中含 `DeepSeek` / `Bolek` 的文案
- Test: `tests/unit/ai-chat-v2-brand.test.js`（新建）

**Interfaces:**
- `site-bridge.ts` 导出 `openSiteLogin(): Promise<void>`（设 `useAuthStore().showLoginModal = true`）与 `openSiteUsageSettings()`（`openSettings('general')`）。

- [ ] **Step 1: 写失败测试**

```js
// tests/unit/ai-chat-v2-brand.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk('src/islands/ai-chat').filter((f) => /\.(ts|tsx)$/.test(f));
const read = (p) => readFileSync(p, 'utf8');
describe('V2 品牌与登录引导', () => {
  it('无 DeepSeek 外链', () => {
    expect(files.filter((f) => /deepseek\.com/i.test(read(f)))).toEqual([]);
  });
  it('用量卡使用新文案并带登录引导', () => {
    const s = read('src/islands/ai-chat/app/components/settings/UsageSetting.tsx');
    expect(s).toContain('登录后使用更强的 Bolek');
    expect(s).toMatch(/openSiteLogin/);
    expect(s).not.toContain('更强大的 Bolek');
  });
  it('AssistantMessage 不再有 TOP_UP_URL', () => {
    expect(read('src/islands/ai-chat/app/components/messages/AssistantMessage.tsx')).not.toMatch(/TOP_UP_URL|platform\.deepseek/);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-brand.test.js`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/islands/ai-chat/boh/site-bridge.ts`：

```ts
/** 主站桥接：打开登录弹窗 / 设置用量。仅在主站页面内使用。 */
export const openSiteLogin = async (): Promise<void> => {
  try {
    const mod = await import('@/stores/auth');
    const auth = mod.useAuthStore();
    auth.showLoginModal = true;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[ai-chat-v2] 打开登录弹窗失败', error);
  }
};
```

`UsageSetting.tsx`：
- guest / 未登录分支改成：

```tsx
<div style={mutedStyle}>登录后使用更强的 Bolek</div>
<Button variant="outlined" size="s" onClick={() => void openSiteLogin()}>去登录</Button>
```
- 错误分支（网络/读取失败）显示 `暂时读不到用量数据` + `刷新` 按钮（`setTick(t=>t+1)`）。

`AssistantMessage.tsx`：删 `TOP_UP_URL`；`notice.action === 'topUp'` 分支改为 `<button onClick={() => openSettings('general')}>查看额度</button>`。

品牌：`grep -rn "DeepSeek\|Bolek\|BOH AI" src/islands/ai-chat/app` 逐条处理：
- 可见文案统一 `Bolek`；侧栏入口文字若是 `Bolek` 保持；`sider` 的「返回方块之家」链接 title 不改；
- `i18n` 中 `deepseek...` 品牌字样改 `Bolek`；`settingsDialog` 里残留的 API Key 文案如仍是死代码可留但不得出现 `DeepSeek` 品牌（用 `grep` 确认）。

- [ ] **Step 4: 测试**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-brand.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): Bolek 品牌统一与登录引导；移除 DeepSeek 外链"
```

### Task 5: 依赖治理（去 mermaid / 升 vite / 安全基线 / 包体达标）

**Files:**
- Delete: `src/islands/ai-chat/app/components/markdown/MermaidDiagram.tsx`、`src/islands/ai-chat/app/services/markdown/mermaid.ts`
- Modify: `components/markdown/CodeBlock.tsx`（去掉图/码切换与 MermaidDiagram 引用）、`MarkdownAstRenderer.tsx`（如需）、`package.json` / `package-lock.json`
- 视预算：`services/markdown/highlight.ts` + `CodeBlock.tsx` 由 prismjs 改 highlight.js，并删 `prismjs`

- [ ] **Step 1: 移除 mermaid**

`CodeBlock.tsx`：删 `MermaidDiagram` 导入、`showDiagram` state、`CodeInfoRow` 的 `showDiagram/onToggleDiagram` props 及切换按钮；`mermaid` 语言按普通代码块渲染。
删除 `MermaidDiagram.tsx`、`mermaid.ts`；页面 i18n 键保留不删（无害）。

- [ ] **Step 2: 升级 vite 并移除 mermaid 依赖**

```bash
npm uninstall mermaid
npm install -D vite@^7.3.8
```
确认 `package.json` `devDependencies.vite` ≥ `7.3.8`。

- [ ] **Step 3: 构建并量包体**

```bash
./node_modules/.bin/vite build --outDir dist-audit
bash scripts/check-bundle-size.sh dist-audit
rm -rf dist-audit   # 若 safe-delete 拦截则 mv 到 /tmp
```
Expected: PASS 且 `app <= 30720KB`。
若仍超：把 `highlight.ts`/`CodeBlock.tsx` 的 prismjs 换成已存在的 `highlight.js`（`highlight.js/lib/core` 注册常用语言：javascript/typescript/python/bash/json/xml/css/sql/markdown），然后 `npm uninstall prismjs`，再构建量一次；仍超则把 katex 数学块降级为代码块并 `npm uninstall katex`（记录下来）。不准上调 30MB 预算。

- [ ] **Step 4: 安全审计**

```bash
npm run security:audit
```
- 期望 mermaid high 随依赖删除消失、vite critical 随升级消失；
- 仍会有 `katex` low（与 `micromark-extension-llm-math` low，无自动修复）→ 运行 `npm run security:audit:update` 写入基线，并在 commit message 写明「katex low 为已接受风险」；若 `cssnano` / `vite-plugin-pwa` moderate 仍在，按既有基线处理（不 --force 降级）。
- 再跑 `npm run security:audit` 期望 exit 0。

- [ ] **Step 5: Commit**

```bash
git commit -F - -- package.json package-lock.json src/islands/ai-chat/app/components/markdown src/islands/ai-chat/app/services/markdown scripts/npm-audit-baseline.json <<'EOF'
build(ai): 移除 mermaid 压回包体预算，升级 vite ≥7.3.8，katex low 记入审计基线
EOF
```

### Task 6: `src/utils/ai` 基础类型 + 站内卡片构建器 + 数据层

**Files:**
- Create: `src/utils/ai/types.ts`、`src/utils/ai/cards.ts`、`src/utils/api/ai-site-content-api.js`
- Test: `tests/unit/ai-card-builders.test.js`

**Interfaces（后续任务依赖，签名保持一致）：**

```ts
// src/utils/ai/types.ts
export type ChatRole = 'system' | 'user' | 'assistant' | 'tool'
export type AgentToolCall = { id: string; name: string; args: unknown }
export type AgentMessage = {
  role: ChatRole
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
  tool_call_id?: string
  name?: string
}
export type AgentToolDef = { name: string; description: string; parameters: Record<string, unknown> }
export type AgentToolResult = {
  content: string          // 给模型看的紧凑证据（≤ 约定字数）
  summary: string          // 步骤时间线文案
  cards?: SiteCard[]
  artifact?: WorkArtifact
  sources?: Array<{ title: string; url: string }>
}
export type AgentEvent =
  | { type: 'thinking_delta'; thinking: string }
  | { type: 'text_delta'; text: string }
  | { type: 'tool_start'; callId: string; name: string; input: unknown }
  | { type: 'tool_end'; callId: string; name: string; ok: boolean; summary: string; cards?: SiteCard[]; artifact?: WorkArtifact }
  | { type: 'usage'; inputTokens?: number; outputTokens?: number }
export type WorkArtifact = {
  id: string
  kind: 'html' | 'markdown' | 'docx' | 'pptx' | 'csv'
  title: string
  content: string
}
```

```ts
// src/utils/ai/cards.ts
import { resolveDbCardImage } from '@/utils/db-image-url.js'
export type ProductCardData = {
  kind: 'product'; id: string; title: string; image: string; category: string
  description: string; pointsCost: number | null; rmbPrice: number | null
  paymentMode: string; stock: number; purchasable: boolean; url: string
}
export type ProductCompareCardData = {
  kind: 'product_compare'; title: string; items: ProductCardData[]
  dimensions: Array<{ key: string; label: string; values: string[] }>
}
export type NewsCardData = {
  kind: 'news'; id: string; title: string; excerpt: string; image: string
  date: string; author: string; category: string; url: string
}
export type ActivityCardData = {
  kind: 'activity'; id: string; title: string; image: string; date: string
  description: string; url: string
}
export type ForumPostCardData = {
  kind: 'forum_post'; id: string; title: string; excerpt: string; author: string
  coverImage: string; likeCount: number; commentCount: number; createdAt: string; tag: string; url: string
}
export type SiteCard = ProductCardData | ProductCompareCardData | NewsCardData | ActivityCardData | ForumPostCardData

export const buildProductCard = (row: Record<string, any>): ProductCardData => ({ /* 字段映射：image → resolveDbCardImage(row.image), rmbPrice 为分 */ })
export const buildProductCompareCard = (rows: Record<string, any>[], title = '商品对比'): ProductCompareCardData => ({ /* dimensions: 价格/积分/分类/库存/支付方式 + specifications 并集（最多 6 项） */ })
export const buildNewsCard = (row: Record<string, any>): NewsCardData => ({ /* url: `/news/${row.id}` */ })
export const buildActivityCard = (row: Record<string, any>): ActivityCardData => ({ /* url: '/newsroom?tab=activities' */ })
export const buildForumPostCard = (row: Record<string, any>): ForumPostCardData => ({ /* url: `/forum/post/${row.id}`；excerpt 取 content 前 120 字去标签 */ })
```

数据层 `src/utils/api/ai-site-content-api.js`（只此文件允许碰 supabase）：

```js
import { supabase } from '@/utils/supabase-client.js';
import { buildProductCard, buildProductCompareCard, buildNewsCard, buildActivityCard, buildForumPostCard } from '@/utils/ai/cards.ts';
import { getPosts } from '@/utils/api/forum/post-api.js';

const PRODUCT_FIELDS = 'id,category,title,description,stock,image,specifications,is_active,points_cost,is_purchasable,payment_mode,rmb_price,sort_order';

export const searchProductsForCards = async ({ query = '', ids = [], limit = 6 } = {}) => { /* is_active=true + ids.in 或 ilike or；返回 ProductCardData[] */ };
export const compareProductsForCards = async ({ ids = [], query = '', limit = 4 } = {}) => { /* 优先 ids，否则按 query 取前 limit；返回 ProductCompareCardData | null */ };
export const searchNewsForCards = async ({ query = '', limit = 5 } = {}) => { /* news 表 ilike title/excerpt/category，order date desc */ };
export const searchActivitiesForCards = async ({ query = '', limit = 5 } = {}) => { /* activities 表 ilike title/description */ };
export const searchPostsForCards = async ({ query = '', limit = 4 } = {}) => { /* getPosts(null, { searchQuery: query, pageSize: limit, sortMode: 'relevance' }) → 取 data 行 → buildForumPostCard */ };
```

- [ ] **Step 1: 写 builder 测试**

```js
// tests/unit/ai-card-builders.test.js
import { describe, it, expect } from 'vitest';
import {
  buildProductCard, buildProductCompareCard, buildNewsCard, buildActivityCard, buildForumPostCard,
} from '../../src/utils/ai/cards.ts';

describe('站内卡片 canonical 构建器', () => {
  it('商品卡字段来自 DB 行（价格分→整数，URL 固定 /shop）', () => {
    const c = buildProductCard({ id: 7, title: '方块杯', category: '周边', description: 'x', image: 'https://img.example/a.png', stock: 3, points_cost: 500, rmb_price: 1990, payment_mode: 'both', is_purchasable: true });
    expect(c).toMatchObject({ kind: 'product', id: '7', title: '方块杯', pointsCost: 500, rmbPrice: 1990, stock: 3, url: '/shop' });
  });
  it('对比卡含维度列且每列长度等于 items 数', () => {
    const c = buildProductCompareCard([
      { id: 1, title: 'A', points_cost: 100, rmb_price: 1000, stock: 1, category: 'x', payment_mode: 'points', specifications: { 尺寸: '15cm' } },
      { id: 2, title: 'B', points_cost: 200, rmb_price: 2000, stock: 2, category: 'y', payment_mode: 'rmb', specifications: { 尺寸: '20cm' } },
    ]);
    expect(c.kind).toBe('product_compare');
    expect(c.items).toHaveLength(2);
    for (const dim of c.dimensions) expect(dim.values).toHaveLength(2);
    expect(c.dimensions.some((d) => d.key === 'price')).toBe(true);
  });
  it('新闻/活动/帖子链接与摘要', () => {
    expect(buildNewsCard({ id: 3, title: '公告', excerpt: 'e', image: '', date: '2026-12-01', author: 'a', category: '新闻' })).toMatchObject({ kind: 'news', url: '/news/3', id: '3' });
    expect(buildActivityCard({ id: 5, title: '活动', image: '', date: '12-01', description: 'd' })).toMatchObject({ kind: 'activity', url: '/newsroom?tab=activities', id: '5' });
    const post = buildForumPostCard({ id: 'p1', title: '帖', content: '<p>正文</p>', author_username: 'u', like_count: 3, comment_count: 2, created_at: '2026-12-01T00:00:00Z', tag: '日常', cover_image_url: '' });
    expect(post).toMatchObject({ kind: 'forum_post', url: '/forum/post/p1', author: 'u', likeCount: 3, commentCount: 2 });
    expect(post.excerpt).not.toContain('<p>');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-card-builders.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 写 `types.ts`、`cards.ts`、`ai-site-content-api.js`（按上面 Interfaces 的完整字段映射）**

- [ ] **Step 4: 运行测试与类型检查**

Run: `./node_modules/.bin/vitest run tests/unit/ai-card-builders.test.js && npm run type-check`
Expected: PASS / exit 0

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): 站内卡片 canonical 构建器与数据层（product/compare/news/activity/forum_post）"
```

## Phase 1 — 引擎 / 工具 / 卡片

### Task 7: 工具注册表与 4 个工具（web / memory / site / create_artifact）

**Files:**
- Create: `src/utils/ai/tools/registry.ts`、`src/utils/ai/tools/web-search.ts`、`src/utils/ai/tools/memory-search.ts`、`src/utils/ai/tools/site-search.ts`、`src/utils/ai/tools/create-artifact.ts`
- Test: `tests/unit/ai-tools.test.js`

**Interfaces:**
```ts
// src/utils/ai/tools/registry.ts
import type { AgentToolDef, AgentToolResult } from '../types.ts'

export type AgentTool = {
  def: AgentToolDef
  execute: (args: Record<string, unknown>, ctx: { signal?: AbortSignal; surface: 'chat' | 'work' }) => Promise<AgentToolResult>
}
export const createToolRegistry = (): AgentTool[] => [webSearchTool, memorySearchTool, siteSearchTool, createArtifactTool]
export const toolDefs = (tools: AgentTool[], allow?: string[]): AgentToolDef[]
export const normalizeToolArgs = (raw: unknown): Record<string, unknown> => { /* 空串/null → {}；字符串 JSON.parse 失败 → {} */ }
```

- `web_search(query)`：
  - 调 `searchVaultTavily` then fallback `searchVaultFree`（`@/utils/api/api-key-runtime-api.js`），payload `{ query, max_results: 5, include_answer: false }`；
  - 返回 `content = results.slice(0,5).map((r,i)=>\`[W${i+1}] ${r.title}\\n${r.url}\\n${truncate(r.content,300)}\`).join('\\n\\n')`，`summary = \`联网检索「${query}」（${results.length} 条）\``，`sources = results.slice(0,5).map(({title,url})=>({title,url}))`。
- `memory_search(query, sources?)`：
  - 调 `searchBolekKnowledgeForAI({ query, sourceTypes: sources?.length ? sources : undefined, limit: 6, ensureIndexed: true })`（`@/utils/api/treehole/knowledge-search-api.js`）；
  - 从 `res.data.chunks` 取 `{ title, content, source_type, source_id, similarity }`（RPC 返回字段见迁移 2026050805）；
  - `content` 每条截 260 字、最多 6 条；`summary = \`查阅 Bolek 记忆（${chunks.length} 条）\``；
  - `sources` 传 `['cloud_entry']` 时只查个人云内容；允许 `sources` 白名单 `core_memory/shared_memory/cloud_entry/knowledge_base/forum_memory/site_news/site_activity`（过滤非法值）。
- `site_search({ kind, query?, ids?, view? })`：
  - `kind ∈ product|news|activity|post|compare`；调用 `src/utils/api/ai-site-content-api.js` 对应函数；
  - `cards`：product → 1..4 张 `product`；compare → 1 张 `product_compare`；news/activity/post → 各自卡片；
  - `content` 为紧凑证据：每个卡片一行 `[卡片 ${kind} #${id}] ${title}…`（≤ 500 字）；`summary = \`检索站内${label}（${cards.length} 项）\``。
- `create_artifact({ kind, title, content })`：
  - 仅 `ctx.surface === 'work'` 可执行，否则 `{ content: '当前不是 Work 形态，不能创建产物', summary: '创建产物被拒绝' }`；
  - 成功返回 `artifact: { id: \`art_${Date.now().toString(36)}\`, kind, title, content }`、`summary: \`生成产物「${title}」\``、`content: '产物已创建，可在右侧工作台预览/下载'`。

- [ ] **Step 1: 写测试（mock 数据源）**

```js
// tests/unit/ai-tools.test.js
import { describe, it, expect, vi } from 'vitest';
import { createToolRegistry, toolDefs, normalizeToolArgs } from '../../src/utils/ai/tools/registry.ts';

describe('工具注册表', () => {
  it('默认 4 个工具，schema 为 object 且 descriptions 非空', () => {
    const tools = createToolRegistry();
    expect(tools.map((t) => t.def.name)).toEqual(['web_search', 'memory_search', 'site_search', 'create_artifact']);
    for (const t of tools) {
      expect(t.def.description.length).toBeGreaterThan(10);
      expect(t.def.parameters.type).toBe('object');
    }
  });
  it('normalizeToolArgs 容错', () => {
    expect(normalizeToolArgs('')).toEqual({});
    expect(normalizeToolArgs('{bad')).toEqual({});
    expect(normalizeToolArgs('{"query":"x"}')).toEqual({ query: 'x' });
    expect(normalizeToolArgs({ query: 'y' })).toEqual({ query: 'y' });
  });
  it('toolDefs 按 allow 过滤', () => {
    const tools = createToolRegistry();
    expect(toolDefs(tools, ['web_search']).map((d) => d.name)).toEqual(['web_search']);
  });
  it('create_artifact 仅 work 形态可用', async () => {
    const tool = createToolRegistry().find((t) => t.def.name === 'create_artifact');
    const denied = await tool.execute({ kind: 'markdown', title: 't', content: '# hi' }, { surface: 'chat' });
    expect(denied.artifact).toBeUndefined();
    const ok = await tool.execute({ kind: 'markdown', title: 't', content: '# hi' }, { surface: 'work' });
    expect(ok.artifact).toMatchObject({ kind: 'markdown', title: 't', content: '# hi' });
  });
});
```
（web/memory/site 的真实执行由 Task 15 探针用拦截路由端到端覆盖；纯函数 `truncate`、`normalizeMemoryChunks` 导出并在同文件加单测。）

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-tools.test.js`
Expected: FAIL

- [ ] **Step 3: 实现四个工具文件与 `registry.ts`**

要点：
- 每个工具落独立文件，导出 `export const webSearchTool: AgentTool = { def: {...}, execute: async (args, ctx) => {...} }`。
- `memory_search` 的 `parameters.properties.sources` 为 `{ type: 'array', items: { enum: [...] } }`；`site_search.parameters.properties.kind` enum `['product','news','activity','post','compare']`。
- `execute` 内部全部 `try/catch`，失败返回 `{ content: '工具失败：<原因>', summary: 'xx失败' }` 而不是抛错（由引擎决定 ok 不 ok；返回对象可加可选 `ok?: boolean`，失败设 `ok: false`）。

- [ ] **Step 4: 测试**

Run: `./node_modules/.bin/vitest run tests/unit/ai-tools.test.js && npm run type-check`
Expected: PASS / exit 0

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): 工具注册表与联网/记忆/站内检索/产物四个工具"
```

### Task 8: 传输层迁移 + tool_calls 解析 + AgentEngine 循环 + 上下文构建

**Files:**
- Create: `src/utils/ai/transport.ts`（自 `src/islands/ai-chat/app/services/api/boh-transport.ts` 迁入并扩展）、`src/utils/ai/agent-engine.ts`、`src/utils/ai/context-builder.ts`
- Modify: `src/islands/ai-chat/app/services/api/client.ts`（import 路径改 `@/utils/ai/transport.ts`；若保留 `streamMessage` 则仅供引擎外旧路径）
- Delete: `src/islands/ai-chat/app/services/api/boh-transport.ts`（或保留一行 `export * from '@/utils/ai/transport.ts'` 直到 Task 9 改完再删）
- Test: `tests/unit/ai-agent-engine.test.js`、`tests/unit/ai-chat-transport-tools.test.js`

**Interfaces:**
```ts
// src/utils/ai/transport.ts（保留原导出：API_ORIGIN, RuntimeModel, loadRuntimeModels, bohFetch, getRuntimeModelCapability）
export type TransportToolCall = { id: string; name: string; args: string } // 累积后的 JSON 字符串
export type AgentChatRequest = {
  modeId: string
  modelId: string
  messages: AgentMessage[]
  tools?: AgentToolDef[]
  toolChoice?: 'auto' | 'required' | { type: 'function'; function: { name: string } }
  signal?: AbortSignal
  title?: boolean
}
export type AgentChatHandlers = {
  onText: (delta: string) => void
  onThinking: (delta: string) => void
  onUsage: (usage: { promptTokens?: number; completionTokens?: number }) => void
}
export type AgentChatResult = {
  text: string
  thinking: string
  toolCalls: Array<{ id: string; name: string; args: string }>
  finishReason: string
  title?: string
  usage?: { promptTokens?: number; completionTokens?: number }
}
export type AgentTransport = { chat: (req: AgentChatRequest, handlers: AgentChatHandlers) => Promise<AgentChatResult> }
export const defaultAgentTransport: AgentTransport
```

`bohFetch` 的 `/anthropic/v1/messages` 分支替换为 `chat` 内部共用：把 `AgentMessage[]` 转 OpenAI 消息（已是 OpenAI 形状，直接透传；`system` 消息放最前），请求体：

```ts
{
  model: `boh:${req.modeId}`,
  messages: req.messages,
  stream: true,
  temperature: 0.7,
  max_tokens: 4096,
  ...(req.tools?.length ? {
    tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
    tool_choice: req.toolChoice ?? 'auto',
  } : {}),
}
```
调 `callVaultSiliconChatStream({ provider: 'boh', purpose: 'chat', mode: req.modeId, apiUrl: '', payload, timeoutMs: 120000, signal })`。EF `runtimeChatCompletionStream` 已原样转发上游 SSE 字节（`controller.enqueue(value)`），`buildRuntimePayload` 会 spread `body.payload`（`tools`/`tool_choice` 已能透传，无需改 EF；若实测被剥离再在 EF `buildRuntimePayload` 保留字段并补测试）。

SSE 解析（复用原 `anthropicStream` 的缓冲思路）：逐帧 JSON，取 `choices[0].delta`：
- `content` → `onText`；`reasoning_content|reasoning|thinking|reasoning_text` → `onThinking`；
- `tool_calls` 增量 → 按 `delta.tool_calls[].index` 累积 `{ id, function.name, function.arguments }`（`id`/`name` 可能只首帧给）；
- `usage` 记录；`finish_reason` 记录；`[DONE]` 结束；
- `error` 事件 / 非 2xx → throw（`callVaultSiliconChatStream` 已处理非 2xx 抛 Error，带 `status`）；
- 结束时若有 `title` 字段且 req.title → result.title。
`abort`：`signal` 透传；抛出 `DOMException('Aborted','AbortError')`。

```ts
// src/utils/ai/context-builder.ts
export const CORE_POLICY = `你是 Bolek（博莱克），方块之家（BOH）站内智能助手。
- 回答以工具返回的证据为准；不确定就直说，不要编造。
- 引用联网结果时在句末标 [W#]；站内卡片由系统展示，你只需用一句话概括，不要把检索原文整段转储。
- 需要联网或站内记忆/商品/新闻/活动/帖子信息时，先调用对应工具；不需要就不要调用。`
export const buildSystemPrompt = (opts: { surface: 'chat' | 'work'; tools: AgentToolDef[]; now?: Date }): string
// 输出：CORE_POLICY + 时间锚点（北京时间 YYYY-MM-DD HH:mm）+（work 形态追加产物说明）+ 工具清单：
// "可用工具：\n- web_search：..."
```

```ts
// src/utils/ai/agent-engine.ts
export type ToolOverride = { force?: Array<{ name: string; args?: Record<string, unknown> }>; disable?: string[] }
export type RunAgentTurnOptions = {
  modeId: string
  modelId: string
  systemPrompt: string
  history: AgentMessage[]            // 不含 system
  userMessage: AgentMessage          // { role:'user', content: string | parts }
  tools: AgentTool[]
  override?: ToolOverride
  surface: 'chat' | 'work'
  signal?: AbortSignal
  title?: boolean
  transport?: AgentTransport
  maxToolRounds?: number             // 默认 4
  onToolCallStart?: (call: { callId: string; name: string }) => void
}
export const runAgentTurn = async (
  opts: RunAgentTurnOptions,
  emit: (event: AgentEvent) => void,
): Promise<{ text: string; thinking: string; usage?: { inputTokens?: number; outputTokens?: number }; title?: string; rounds: number }>
```

引擎循环（关键逻辑，按此实现）：

```ts
let messages: AgentMessage[] = [
  { role: 'system', content: opts.systemPrompt },
  ...opts.history,
  opts.userMessage,
]
const disabled = new Set(opts.override?.disable ?? [])
let activeTools = opts.tools.filter((t) => !disabled.has(t.def.name))
let toolChoice: AgentChatRequest['toolChoice'] = 'auto'
if (opts.override?.force?.length) {
  const first = opts.override.force[0].name
  if (activeTools.some((t) => t.def.name === first)) toolChoice = { type: 'function', function: { name: first } }
}
let fullText = ''; let fullThinking = ''; let usage
for (let round = 0; round < (opts.maxToolRounds ?? 4); round++) {
  let result: AgentChatResult
  try {
    result = await (opts.transport ?? defaultAgentTransport).chat({
      modeId: opts.modeId, modelId: opts.modelId, messages,
      tools: activeTools.length ? toolDefs(activeTools) : undefined,
      toolChoice, signal: opts.signal, title: opts.title,
    }, {
      onText: (d) => { fullText += d; emit({ type: 'text_delta', text: d }) },
      onThinking: (d) => { fullThinking += d; emit({ type: 'thinking_delta', thinking: d }) },
      onUsage: (u) => { usage = u },
    })
  } catch (error) {
    // 首次带 tools 的 400 且错误信息像不支持工具 → 去掉 tools 重试一次，并记 toolsUnsupported
    if (round === 0 && activeTools.length && isToolsUnsupportedError(error)) {
      activeTools = []
      toolChoice = 'auto'
      round-- // 重发本轮
      continue
    }
    throw error
  }
  if (result.usage) usage = result.usage
  if (result.title) return { text: result.text || fullText, thinking: result.thinking || fullThinking, usage: toUsage(usage), title: result.title, rounds: round + 1 }
  if (!result.toolCalls.length) {
    if (usage) emit({ type: 'usage', inputTokens: toUsage(usage).inputTokens, outputTokens: toUsage(usage).outputTokens })
    return { text: result.text || fullText, thinking: result.thinking || fullThinking, usage: toUsage(usage), rounds: round + 1 }
  }
  messages.push({
    role: 'assistant', content: result.text || '',
    tool_calls: result.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })),
  })
  for (const call of result.toolCalls) {
    const tool = activeTools.find((t) => t.def.name === call.name)
    emit({ type: 'tool_start', callId: call.id, name: call.name, input: safeJsonParse(call.args) })
    let res: AgentToolResult & { ok?: boolean }
    if (!tool) res = { content: `未知工具：${call.name}`, summary: `未知工具 ${call.name}`, ok: false }
    else {
      const args = { ...(opts.override?.force?.find((f) => f.name === call.name)?.args ?? {}), ...normalizeToolArgs(call.args) }
      try { res = await tool.execute(args, { signal: opts.signal, surface: opts.surface }) }
      catch (error) { res = { content: `工具执行失败：${String((error as Error)?.message || error)}`, summary: `${call.name} 失败`, ok: false } }
    }
    emit({ type: 'tool_end', callId: call.id, name: call.name, ok: res.ok !== false, summary: res.summary, cards: res.cards, artifact: res.artifact })
    for (const s of res.sources ?? []) sources.push(s)
    messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: res.content })
  }
  toolChoice = 'auto'
}
// 轮次用尽：最后一次不带工具的请求收尾
```

- [ ] **Step 1: 写引擎测试（假 transport，不发网络）**

```js
// tests/unit/ai-agent-engine.test.js
import { describe, it, expect, vi } from 'vitest';
import { runAgentTurn } from '../../src/utils/ai/agent-engine.ts';

const tool = (name, result) => ({
  def: { name, description: `${name} 描述`, parameters: { type: 'object', properties: {} } },
  execute: vi.fn(async () => result),
});
const base = (transport, extra = {}) => ({
  modeId: 'balance', modelId: 'boh:balance', systemPrompt: 'sys',
  history: [], userMessage: { role: 'user', content: 'hi' },
  tools: [], transport, ...extra,
});

describe('AgentEngine tool loop', () => {
  it('模型调用工具 → 回填 tool 结果 → 第二轮给最终文本与卡片', async () => {
    const site = tool('site_search', { content: 'ok', summary: '检索商品', cards: [{ kind: 'news', id: '1' }] });
    const calls = [];
    const transport = { chat: vi.fn(async (req) => {
      calls.push(structuredClone(req));
      if (calls.length === 1) return { text: '', thinking: '', finishReason: 'tool_calls', toolCalls: [{ id: 'c1', name: 'site_search', args: '{"kind":"news","query":"公告"}' }] };
      return { text: '最终回答', thinking: '', finishReason: 'stop', toolCalls: [] };
    }) };
    const events = [];
    const res = await runAgentTurn(base(transport, { tools: [site] }), (e) => events.push(e));
    expect(site.execute).toHaveBeenCalledOnce();
    expect(calls[0].tools.map((t) => t.name)).toEqual(['site_search']);
    expect(calls[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1' });
    expect(res.text).toBe('最终回答');
    expect(events.some((e) => e.type === 'tool_end' && e.cards?.[0]?.kind === 'news')).toBe(true);
  });
  it('override.disable 移除工具；force 设 tool_choice', async () => {
    const web = tool('web_search', { content: 'r', summary: 's' });
    const transport = { chat: vi.fn(async () => ({ text: 'done', thinking: '', finishReason: 'stop', toolCalls: [] })) };
    await runAgentTurn(base(transport, { tools: [web], override: { force: [{ name: 'web_search' }] } }), () => {});
    expect(transport.chat.mock.calls[0][0].toolChoice).toEqual({ type: 'function', function: { name: 'web_search' } });
    await runAgentTurn(base(transport, { tools: [web], override: { disable: ['web_search'] } }), () => {});
    expect(transport.chat.mock.calls[1][0].tools).toBeUndefined();
  });
  it('工具抛错不中断轮询，转成 tool 失败结果继续', async () => {
    const bad = tool('web_search', { content: '', summary: '' });
    bad.execute = vi.fn(async () => { throw new Error('boom'); });
    let i = 0;
    const transport = { chat: vi.fn(async () => {
      i++;
      return i === 1
        ? { text: '', thinking: '', finishReason: 'tool_calls', toolCalls: [{ id: 'c1', name: 'web_search', args: '{"query":"x"}' }] }
        : { text: 'fallback ok', thinking: '', finishReason: 'stop', toolCalls: [] };
    }) };
    const res = await runAgentTurn(base(transport, { tools: [bad] }), () => {});
    expect(res.text).toBe('fallback ok');
  });
});
```

- [ ] **Step 2: 写 transport 解析测试（纯函数导出：`parseToolCallDeltas`/`buildAgentRequestPayload`）**

```js
// tests/unit/ai-chat-transport-tools.test.js
import { describe, it, expect } from 'vitest';
import { buildAgentRequestPayload } from '../../src/utils/ai/transport.ts';
describe('transport 请求体', () => {
  it('tools 转成 OpenAI function 定义并带 tool_choice', () => {
    const payload = buildAgentRequestPayload({
      modeId: 'balance', modelId: 'boh:balance',
      messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
      tools: [{ name: 'web_search', description: 'd', parameters: { type: 'object', properties: {} } }],
      toolChoice: 'auto',
    });
    expect(payload.model).toBe('boh:balance');
    expect(payload.tools[0]).toEqual({ type: 'function', function: { name: 'web_search', description: 'd', parameters: { type: 'object', properties: {} } } });
    expect(payload.tool_choice).toBe('auto');
    expect(payload.messages[0]).toEqual({ role: 'system', content: 's' });
  });
  it('没有 tools 时不带 tools / tool_choice 字段', () => {
    const payload = buildAgentRequestPayload({ modeId: 'balance', modelId: 'boh:balance', messages: [] });
    expect('tools' in payload).toBe(false);
    expect('tool_choice' in payload).toBe(false);
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-agent-engine.test.js tests/unit/ai-chat-transport-tools.test.js`
Expected: FAIL

- [ ] **Step 4: 实现 `transport.ts` / `agent-engine.ts` / `context-builder.ts`，全部导出与上面 Interfaces 一致**

- [ ] **Step 5: 测试与类型检查**

Run: `./node_modules/.bin/vitest run tests/unit/ai-agent-engine.test.js tests/unit/ai-chat-transport-tools.test.js && npm run type-check`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git commit -m "feat(ai): transport 迁移到 utils/ai，支持 tools/tool_calls；AgentEngine 工具循环与上下文构建"
```

### Task 9: V2 会话接入引擎 + `site_cards` / `tool_step` 块 + 卡片渲染

**Files:**
- Modify: `src/islands/ai-chat/app/services/chat/types.ts`、`reply.ts`、`view.ts`、`store.ts`
- Create: `src/islands/ai-chat/app/services/chat/agent-bridge.ts`
- Create: `src/islands/ai-chat/boh/cards/CardsBlock.tsx`、`ProductCard.tsx`、`ProductCompareCard.tsx`、`NewsCard.tsx`、`ActivityCard.tsx`、`ForumPostCard.tsx`、`cards.css`
- Modify: `src/islands/ai-chat/app/components/messages/AssistantMessage.tsx`、`ReplyArea.tsx`（工具步骤文案）
- Test: `tests/unit/ai-chat-reply-blocks.test.js`

**Interfaces:**
```ts
// chat/types.ts 追加
import type { SiteCard, WorkArtifact } from '@/utils/ai/types.ts'
export type SiteCardsPart = { type: 'site_cards'; cards: SiteCard[] }
export type ToolStepPart = { type: 'tool_step'; callId: string; name: string; status: 'running' | 'done' | 'error'; summary: string }
export type ArtifactPart = { type: 'artifact'; artifact: WorkArtifact }
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock | SiteCardsPart | ToolStepPart | ArtifactPart
```
```ts
// chat/reply.ts
export const applyEngineEvent = (reply: AssistantMessage, event: AgentEvent, now: number): AssistantMessage
// text_delta/thinking_delta 复用现有增量合并逻辑；tool_start 追加 running 的 ToolStepPart；
// tool_end 按 callId 把对应 ToolStepPart 改成 done/error + summary，并在其后追加 site_cards / artifact 块
// usage 写入 reply.usage（input_tokens/output_tokens 兼容现有 MessageUsage 字段）
```
```ts
// chat/view.ts
export type ReplyView = { ...原字段; cards: SiteCard[]; artifacts: WorkArtifact[]; toolSteps: Array<{ callId: string; name: string; status: string; summary: string }> }
```
- `ChatInput` 观察 `formData` 无变化；`toRequestMessages`/`toAssistantParam`：`site_cards`/`tool_step`/`artifact` 不进模型上下文（`isUsableReply`/`getContextRounds` 仍按文本判断；`toAssistantParam` 只处理 text/thinking/read_link 已有分支，其他块跳过即可）。
- `store.ts` `streamReply`：
  - 用 `agent-bridge.ts` 的 `buildAgentHistory(session, beforeMessageId)` 把历史消息转 `AgentMessage[]`（用户消息 content 为文本；图片附件见 Task 11）与 `userMessage`；
  - 调 `runAgentTurn({ modeId, modelId, systemPrompt: buildSystemPrompt({ surface, tools: toolDefs(defaultTools), now }), history, userMessage, tools: createToolRegistry(), override: pendingOverride, surface, signal: controller.signal, title: titleRequests.has(controller), onToolCallStart }, emit)`；
  - `emit` 里 `text_delta`/`thinking_delta` 通过 `applyEngineEvent` 合并并沿用 rAF flush；`card`/`artifact` 同样 `applyEngineEvent`；
  - 保留 `controller.signal.aborted` → `settleReply(reply,'stopped')`；错误分类沿用 `ApiError`；工具执行在引擎内部，不抛到 UI（除 abort/网络）。
  - `title` 用引擎返回值设置会话标题（替代 `message_delta.title` 路径）；`pendingOverride` 发送后清空（Task 10）。

- [ ] **Step 1: 写块状态测试（纯函数）**

```js
// tests/unit/ai-chat-reply-blocks.test.js
import { describe, it, expect } from 'vitest';
import { applyEngineEvent } from '../../src/islands/ai-chat/app/services/chat/reply.ts';

const emptyReply = () => ({ id: 'm1', role: 'assistant', createdAt: 1, model: 'x', prefix: true, status: 'streaming', blocks: [] });

describe('applyEngineEvent', () => {
  it('text / tool step / site_cards 顺序累积', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'text_delta', text: '先看' }, 10);
    r = applyEngineEvent(r, { type: 'tool_start', callId: 'c1', name: 'site_search', input: {} }, 11);
    r = applyEngineEvent(r, { type: 'tool_end', callId: 'c1', name: 'site_search', ok: true, summary: '检索商品（2 项）', cards: [{ kind: 'product', id: '1' }, { kind: 'product', id: '2' }] }, 12);
    r = applyEngineEvent(r, { type: 'text_delta', text: '找到了' }, 13);
    const kinds = r.blocks.map((b) => b.type);
    expect(kinds).toEqual(['text', 'tool_step', 'site_cards', 'text']);
    const step = r.blocks.find((b) => b.type === 'tool_step');
    expect(step).toMatchObject({ callId: 'c1', status: 'done', summary: '检索商品（2 项）' });
    expect(r.blocks.filter((b) => b.type === 'text').map((b) => b.text).join('')).toBe('先看找到了');
  });
  it('tool_start 后 tool_end 失败改状态', () => {
    let r = emptyReply();
    r = applyEngineEvent(r, { type: 'tool_start', callId: 'c2', name: 'web_search', input: {} }, 1);
    r = applyEngineEvent(r, { type: 'tool_end', callId: 'c2', name: 'web_search', ok: false, summary: '联网检索失败' }, 2);
    const step = r.blocks.find((b) => b.type === 'tool_step');
    expect(step.status).toBe('error');
    expect(step.summary).toBe('联网检索失败');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-reply-blocks.test.js`
Expected: FAIL

- [ ] **Step 3: 实现 reply/view/types/store + 卡片组件**

卡片组件要点（全部放 `src/islands/ai-chat/boh/cards/`）：
- `CardsBlock.tsx`：`cards.map((card) => <CardSwitch key={...} card={card} />)`；外层 `.boh-cards`。
- `ProductCard.tsx`：图片 `<img src={card.image} loading="lazy" />`、标题、分类徽标、价格（`pointsCost` 积分 / `rmbPrice/100` 元）、库存；整卡 `<a href={`#${card.url}`}>`。
- `ProductCompareCard.tsx`：桌面表格（首列维度名，冻结；列宽等分）；<768px 横向 `overflow-x:auto` 卡片列；图片 + 标题 + 每维度一行；无数据维度显示 `—`。
- `NewsCard.tsx` / `ActivityCard.tsx` / `ForumPostCard.tsx`：封面/标题/摘要/日期/作者/计数/标签，链接同上。
- 样式用 demo token（`--dsw-alias-*`），图片容器 `aspect-ratio: 16/9; object-fit: cover; border-radius: 14px;`，暗色随 `body.boh-ai-active[data-ds-dark-theme]`。
- `AssistantMessage.tsx`：`{view.cards.length ? <CardsBlock cards={view.cards} /> : null}`（放正文 Markdown 前/后：放正文之后、底部操作之前；`ReplyArea` 继续处理 steps，把 `tool_step` 合并进 steps 时间线）。`CopyButton` 文本不含卡片。

- [ ] **Step 4: 测试 + 类型检查**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-reply-blocks.test.js && npm run type-check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): V2 会话接入 AgentEngine；新增 site_cards/tool_step/artifact 块与站内卡片渲染"
```

### Task 10: 斜杠命令（精简 12 条 + 下一轮工具覆盖 + 菜单）

**Files:**
- Create: `src/islands/ai-chat/boh/slash/commands.ts`、`src/islands/ai-chat/boh/slash/SlashMenu.tsx`、`SlashMenu.module.css`
- Modify: `components/chatInput/ChatInput.tsx`、`services/chat/store.ts`（`pendingToolOverride` + `clearSession` + `sendMessage` 读取后清空）
- Test: `tests/unit/ai-chat-slash-commands.test.js`

**Interfaces:**
```ts
// slash/commands.ts
export const SLASH_COMMANDS = [
  { keyword: 'chat', label: 'Chat 形态', description: '切回对话形态', kind: 'action' },
  { keyword: 'work', label: 'Bolek Work', description: '切到 Work 形态（右侧工作台）', kind: 'action' },
  { keyword: 'new', label: '新对话', description: '开启一个全新会话', kind: 'action' },
  { keyword: 'clear', label: '清空当前对话', description: '清空当前会话的消息', kind: 'action' },
  { keyword: 'model', label: '切换模型', description: '用法：/model 模式名，例如 /model Balance', kind: 'arg' },
  { keyword: 'settings', label: '打开设置', description: '打开设置面板', kind: 'action' },
  { keyword: 'usage', label: '用量详情', description: '打开设置并查看用量', kind: 'action' },
  { keyword: 'stop', label: '停止生成', description: '停止当前正在生成的回答', kind: 'action' },
  { keyword: 'web', label: '强制联网（下一轮）', description: '下一轮强制调用 web_search', kind: 'toggle', tool: 'web_search' },
  { keyword: 'memory', label: '强制查记忆（下一轮）', description: '下一轮强制调用 memory_search', kind: 'toggle', tool: 'memory_search' },
  { keyword: 'cloud', label: '强制查我的 Cloud+（下一轮）', description: '下一轮强制 memory_search 限定 cloud_entry', kind: 'toggle', tool: 'memory_search', args: { sources: ['cloud_entry'] } },
  { keyword: 'help', label: '帮助', description: '显示可用斜杠命令', kind: 'action' },
] as const
export const filterSlashCommands = (input: string) => ... // input 以 '/' 开头、首行、无空格后匹配 keyword 前缀
export const parseSlashInput = (input: string): { command: typeof SLASH_COMMANDS[number]; arg: string } | null
```
- store 增加 `pendingToolOverride: ToolOverride | null` + `setPendingToolOverride`；`sendMessage`/`regenerateReply` 读取它传给 `runAgentTurn` 并在发送后 `setPendingToolOverride(null)`。
- `/model <arg>`：在 `loadRuntimeModels()` 结果里按 `id` 或 `name` 大小写不敏感精确/包含匹配，命中调 `setChatModel(hit.id, hit.capability)`，未命中 toast「没找到模型：xxx」；无参数 toast 列出可选模型名。
- `/web` `/memory` `/cloud`：切换 `pendingToolOverride.force` 中同名工具（已有则取消，同时清掉该工具 disable）；`/chat` `/work` 设 surface；`/new` `newChat()`；`/clear` `clearSession(activeId)`；`/settings` `openSettings()`；`/usage` `openSettings('general')`；`/stop` `stopReply(activeId)`；`/help` `showToast` 列出命令。
- `SlashMenu.tsx`：当 `filterSlashCommands(text)` 非空时渲染在输入框上方，`role="listbox"`，上下键切换、Enter/Tab 选中、Esc 关闭；点击项把输入框替换成 `/${keyword} `（arg 类）或直接执行（action/toggle）；与发送键逻辑互斥（Enter 选中时不发送）。
- `/clear` 的 `clearSession(sessionId)`：清空该 session.messages、持久化、保留标题/设置；若正在流式先 `stopReply`。

- [ ] **Step 1: 写测试**

```js
// tests/unit/ai-chat-slash-commands.test.js
import { describe, it, expect } from 'vitest';
import { SLASH_COMMANDS, filterSlashCommands, parseSlashInput } from '../../src/islands/ai-chat/boh/slash/commands.ts';

describe('V2 斜杠命令（精简保留）', () => {
  it('12 条命令且不含 temp/compress', () => {
    const keys = SLASH_COMMANDS.map((c) => c.keyword);
    expect(keys).toEqual(['chat', 'work', 'new', 'clear', 'model', 'settings', 'usage', 'stop', 'web', 'memory', 'cloud', 'help']);
    expect(keys).not.toContain('temp');
    expect(keys).not.toContain('compress');
  });
  it('前缀过滤与解析', () => {
    expect(filterSlashCommands('/we').map((c) => c.keyword)).toEqual(['web']);
    expect(filterSlashCommands('abc')).toEqual([]);
    expect(parseSlashInput('/model Balance')).toMatchObject({ command: { keyword: 'model' }, arg: 'Balance' });
    expect(parseSlashInput('/work')).toMatchObject({ command: { keyword: 'work' }, arg: '' });
  });
  it('工具工具覆盖命令带 tool 定义', () => {
    expect(SLASH_COMMANDS.find((c) => c.keyword === 'web')).toMatchObject({ tool: 'web_search' });
    expect(SLASH_COMMANDS.find((c) => c.keyword === 'cloud')).toMatchObject({ tool: 'memory_search', args: { sources: ['cloud_entry'] } });
  });
});
```

- [ ] **Step 2: 运行确认失败 → Step 3: 实现 → Step 4: 测试**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-slash-commands.test.js && npm run type-check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): V2 斜杠命令精简保留（含下一轮工具覆盖）"
```

### Task 11: 多模态图片附件（capability 门控下的本地图片链路）

**Files:**
- Modify: `src/islands/ai-chat/app/services/attachments.ts`、`app/services/chat/agent-bridge.ts`、`app/services/api/client.ts`（删除 `uploadFile`/File API 依赖）
- Test: `tests/unit/ai-chat-image-attachments.test.js`

**Interfaces:**
- 附件只支持图片（`ACCEPTED_EXTS` 限 `png/jpg/jpeg/webp/gif`，上限沿用 `resizeUploadImage` 输出限制）；
- 移除 `/anthropic/v1/files` 调用：`addDraftFiles` 直接把图片写入 IndexedDB `files` store 并 `serverId = local id`（`isImage: true`）；`prepareDraftMessage` 不再上传；错误前缀 `upload*` 只保留尺寸/格式/数量校验；
- `buildAgentUserContent(text, files, loadFile)` → 有图片且模型 capability multimodal 时：

```ts
content: [
  ...(text ? [{ type: 'text', text }] : []),
  ...(await Promise.all(files.map(async (f) => ({
    type: 'image_url' as const,
    image_url: { url: await fileToDataUrl(f.id) }, // Blob → dataURL；无原件则跳过该图
  })))),
]
```
- `agent-bridge.ts` 导出 `buildUserAgentMessage(message, { images: boolean })`；`store.ts` 传入 `getChatModelCapability() === 'multimodal'`。
- 历史回放给模型时只对最后 N（2）条用户消息附带图片 dataURL，更早的折叠成文本 `[图片]`，防止 token 爆炸。
- 删除 `services/api/client.ts` 中 `uploadFile`/`deleteFile` 与 `FILES_BETA`；`boh-transport.ts`（→ `src/utils/ai/transport.ts`）的 `/anthropic/v1/files` 分支可一并删除（不再有调用方）。

- [ ] **Step 1: 写测试（纯函数：`buildAgentUserMessage`）**

```js
// tests/unit/ai-chat-image-attachments.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
describe('图片附件能力门控', () => {
  it('Capability 决定是否把图片放进请求内容', () => {
    const src = readFileSync('src/islands/ai-chat/app/services/chat/agent-bridge.ts', 'utf8');
    expect(src).toMatch(/multimodal/);
    expect(src).toMatch(/image_url/);
    expect(src).toMatch(/data:/);
  });
  it('不再调用 Files API', () => {
    const src = readFileSync('src/islands/ai-chat/app/services/attachments.ts', 'utf8');
    expect(src).not.toMatch(/uploadFile\(|anthropic\/v1\/files/);
  });
  it('ChatInput 上传入口受 capability 门控', () => {
    const src = readFileSync('src/islands/ai-chat/app/components/chatInput/ChatInput.tsx', 'utf8');
    expect(src).toMatch(/canAttachImages/);
  });
});
```

- [ ] **Step 2: 运行确认失败 → Step 3: 实现（按 Interfaces）**

注意：当前所有公开模式 capability 都是 `chat`，UI 附件入口是隐藏状态；必须用单测 + Task 15 探针 mock multimodal 模式验证端到端。

- [ ] **Step 4: 测试**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-image-attachments.test.js && npm run type-check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): 图片附件改为本地 dataURL 链路并按 multimodal capability 门控"
```

## Phase 2 — Bolek Work（ChatGPT Codex 风）

### Task 12: Work 形态：双栏工作台 + 产物导出 + `create_artifact`

**Files:**
- Create: `src/utils/ai/artifacts.ts`、`src/islands/ai-chat/boh/work/Workbench.tsx`、`Workbench.module.css`
- Modify: `src/islands/ai-chat/app/services/settings.ts`（`surface` + `setSurface`，key `boh-ai:surface`）、`App.tsx`（Work 双栏布局与面板挂载）、`components/session/SessionView.tsx` 或 `App.tsx`（surface 切换入口）、`services/chat/store.ts`（artifacts 汇总到会话视图）
- Test: `tests/unit/ai-work-artifacts.test.js`

**Interfaces:**
```ts
// src/utils/ai/artifacts.ts
export const artifactToHtmlDocument = (artifact: WorkArtifact): string  // kind=html 直接返回；markdown → 简单 <pre>；用于 iframe srcDoc
export const artifactToMarkdown = (artifact: WorkArtifact): string
export const artifactToCsv = (artifact: WorkArtifact): string          // 从 markdown 表格转 CSV；无表格返回 ''
export const downloadArtifact = async (artifact: WorkArtifact): Promise<void>
// kind=html → .html Blob；markdown → .md；csv → .csv；docx → 用 docx 生成；pptx → 用 pptxgenjs 生成
// 文件名：`${safeTitle(title)}.${ext}`；safely 用 Blob + a[download] 触发
```
- Workbench 结构（桌面 ≥1024 且 `surface==='work'` 显示在右侧 380px；窄屏/竖屏流下方可切换显示，用按钮「工作台」打开）：

```tsx
<aside className={styles.workbench} aria-label="Bolek Work 工作台">
  <header>Bolek Work <button aria-label="收起工作台">×</button></header>
  <section aria-label="产物">
    {artifacts.map((a) => (
      <article key={a.id} className={styles.artifact}>
        <button onClick={() => setActive(a.id)}>{a.kind.toUpperCase()} · {a.title}</button>
        <button aria-label={`下载 ${a.title}`} onClick={() => downloadArtifact(a)}>下载</button>
      </article>
    ))}
    {active ? (
      <div className={styles.preview}>
        {active.kind === 'html'
          ? <iframe title={active.title} sandbox="allow-scripts" srcDoc={artifactToHtmlDocument(active)} />
          : <pre>{active.content}</pre>}
      </div>
    ) : null}
  </section>
  <section aria-label="步骤">{/* 复用 view.toolSteps / 现有 steps 渲染 */}</section>
  <section aria-label="来源">{/* view.sources 折叠列表 */}</section>
</aside>
```
- `App.tsx`：`const surface = useSettings((s) => s.surface)`；当 `surface === 'work'` 且宽屏：主列 + `<Workbench />` 用 CSS grid `minmax(0,1fr) 380px`；`data-surface={surface}` 挂到根，CSS `src/islands/ai-chat/ai-chat-page.css` 或 `boh/work/work.css` 里写布局；窄屏把 Workbench 渲染为底部抽屉。
- 顶栏/输入区加 surface 切换胶囊（`Chat` / `Work`），文案 `Bolek` / `Bolek Work`；点击 `setSurface('work' | 'chat')` 并同步 `history.replaceState` 的 hash query `?surface=work`（保留其它 query）。
- `buildSystemPrompt({ surface:'work' })` 追加一句：「你是 Bolek Work：需要交付文档/页面/表格时，调用 create_artifact 生成产物（html/markdown/docx/pptx/csv）。」
- `store.ts` 在 `assistant.blocks` 中已有的 `artifact` 块会自动被 `view.artifacts` 收集；会话切换时工作台只显示当前会话的产物。

- [ ] **Step 1: 写测试（`artifacts.ts` 纯函数）**

```js
// tests/unit/ai-work-artifacts.test.js
import { describe, it, expect } from 'vitest';
import { artifactToCsv } from '../../src/utils/ai/artifacts.ts';

const md = { id: 'a1', kind: 'markdown', title: '对比', content: '| 模型 | 价格 |\n|---|---|\n| A | 10 |\n| B | 20 |' };
describe('Bolek Work 产物导出', () => {
  it('markdown 表格 → CSV', () => {
    const csv = artifactToCsv(md);
    expect(csv).toBe('模型,价格\nA,10\nB,20');
  });
  it('无表格返回空串', () => {
    expect(artifactToCsv({ ...md, content: '纯文字' })).toBe('');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-work-artifacts.test.js`
Expected: FAIL

- [ ] **Step 3: 实现 `artifacts.ts`（docx: `new Document({ sections: [{ children: paragraphs }] })` + `Packer.toBlob`；pptx: `new PptxGenJS()` 按 `## ` 分页 `addSlide().addText`；html iframe 用 `sandbox="allow-scripts"` 不带 `allow-same-origin`）**

- [ ] **Step 4: 实现 Workbench + App 双栏 + surface 切换 + prompt 说明**

`settings.ts`：
```ts
surface: read(KEYS.surface) === 'work' ? 'work' : 'chat'
export const setSurface = (surface: 'chat' | 'work') => { write(KEYS.surface, surface); useSettings.setState({ surface }) }
```
（`KEYS.surface = 'boh-ai:surface'`。）

- [ ] **Step 5: 测试 + 类型检查 + lint**

Run: `./node_modules/.bin/vitest run tests/unit/ai-work-artifacts.test.js && npm run type-check`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git commit -m "feat(ai): Bolek Work（Codex 风双栏工作台）+ 产物导出（html/md/docx/pptx/csv）"
```

## Phase 3 — 原地替换 V1 与岛/内联卡迁移

### Task 13: 路由原地换 V2 + 导航球 + keepAlive + `/ai-chat-v2` 重定向

**Files:**
- Modify: `src/router/routes/public.ts`（`/ai-chat` 组件 → `../../views/AiChatV2/index.vue`，meta 加 `immersiveNav: true, keepAlive: true, keepAliveName: 'BolekChatPage'`；删除原 `/ai-chat-v2` 路由，新增 `{ path: '/ai-chat-v2', redirect: (to) => ({ path: '/ai-chat', query: to.query }) }`）
- Modify: `src/views/AiChatV2/index.vue`（`defineOptions({ name: 'BolekChatPage' })`；加载失败兜底 UI；watch `route.query.surface` 与 `route.query` 转发到 island；消费 pending session handoff）
- Modify: `src/islands/ai-chat/index.tsx`（在 HTML 上挂 `data-theme`? 不——保持 V2 自己的主题；仅接收 host 注入的 `ensureSurfaceFromQuery`/`consumeHandoff`）
- Modify: `src/islands/ai-chat/app/services/chat/store.ts`（`openSessionFromHandoff(sessionId)`：`initChat()` → `loadSession` → 设 `activeId`）
- Test: `tests/unit/ai-chat-v2-route.test.js`、`tests/unit/compat-routes.test.js`（更新）、`tests/unit/keep-alive-names.test.js`（更新）

**Interfaces:**
- `AiChatV2/index.vue` 的岛挂载成功后：
  - 读 `window.location.hash` 里 `surface=work` → `window.dispatchEvent(new CustomEvent('boh-ai:set-surface', { detail: 'work' }))`（岛内 `App.tsx` 监听并 `setSurface`）；同时 `watch(route.query.surface)` 做同样的事（keepAlive 切路由 query 变化不会重挂）。
  - 从 `consumePendingBolekSessionOpen()` 取到 sessionId → 动态 `import('@/islands/ai-chat/index.tsx')` 暴露的 `openSession(id)`（或直接在 island 内部挂 `window` 事件）；Vue 只转发。
- KeepAlive：`/ai-chat` 切走时组件不卸载（流继续）；`App.vue` `keepAliveNames` 自动包含 `BolekChatPage`（读路由 meta，无需改 App.vue）。`AiChatV2/index.vue` 的 `onBeforeUnmount` 只在真正销毁时 dispose。
- 错误兜底：`catch` 里设置 `loadError.value = true`，模板渲染 `<div class="boh-ai-error">AI 加载失败 <button @click="retry">重试</button></div>`，重试再 import/mount。

- [ ] **Step 1: 写路由 / keepAlive 测试（读源码/路由表）**

```js
// tests/unit/ai-chat-v2-route.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const routes = readFileSync('src/router/routes/public.ts', 'utf8');
const view = readFileSync('src/views/AiChatV2/index.vue', 'utf8');
describe('/ai-chat 原地换 V2', () => {
  it('V2 路由用 immersiveNav + keepAlive + BolekChatPage', () => {
    const block = routes.slice(routes.indexOf("path: '/ai-chat'"), routes.indexOf("path: '/boh-8-years-journey'"));
    expect(block).toContain("name: 'BolekChatPage'");
    expect(block).toContain('AiChatV2/index.vue');
    expect(block).toMatch(/immersiveNav:\s*true/);
    expect(block).toMatch(/keepAlive:\s*true/);
    expect(block).toMatch(/keepAliveName:\s*'BolekChatPage'/);
  });
  it('/ai-chat-v2 只做 redirect 到 /ai-chat', () => {
    const i = routes.indexOf("path: '/ai-chat-v2'");
    expect(i).toBeGreaterThan(-1);
    expect(routes.slice(i, i + 200)).toMatch(/redirect/);
    expect(routes.slice(i, i + 200)).toContain('/ai-chat');
  });
  it('页面组件名对齐 KeepAlive include 白名单', () => {
    expect(view).toMatch(/defineOptions\(\{\s*name:\s*'BolekChatPage'\s*\}\)/);
    expect(view).toContain('boh-ai-error');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-route.test.js`
Expected: FAIL

- [ ] **Step 3: 实现路由、`index.vue`、store `openSessionFromHandoff`、surface/ handoff 事件桥**

`public.ts` 替换两段路由：

```ts
{
  path: '/ai-chat',
  name: 'AiChat',
  meta: { immersiveNav: true, keepAlive: true, keepAliveName: 'BolekChatPage' },
  component: () => import('../../views/AiChatV2/index.vue'),
},
{
  path: '/ai-chat-v2',
  redirect: (to: any) => ({ path: '/ai-chat', query: to.query }),
},
```
`AiChatV2/index.vue`：

```vue
<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
const host = ref(null);
let dispose = null;
let island = null;
const loadError = ref(false);
const route = useRoute();
const applySurface = () => {
  if (route.query.surface === 'work') window.dispatchEvent(new CustomEvent('boh-ai:set-surface', { detail: 'work' }));
};
const mount = async () => {
  loadError.value = false;
  try {
    island = await import('@/islands/ai-chat/index.tsx');
    if (!host.value) return;
    dispose = island.mount(host.value);
    applySurface();
    const pending = island.consumeHandoff?.();
    if (pending) island.openSession?.(pending);
  } catch (error) {
    loadError.value = true;
    if (import.meta.env.DEV) console.warn('[ai-chat] React 岛加载失败', error);
  }
};
onMounted(mount);
watch(() => route.query.surface, applySurface);
watch(() => route.query.session, (id) => { if (id) island?.openSession?.(String(id)); });
onBeforeUnmount(() => { dispose?.(); dispose = null; });
</script>
<template>
  <div ref="host" class="boh-ai-root" />
  <div v-if="loadError" class="boh-ai-error">AI 加载失败，请检查网络后重试 <button type="button" @click="mount">重试</button></div>
</template>
```
Host 侧 `surface` 的 404 route fallback? no.

- [ ] **Step 4: 更新受影响的既有单测并跑**

Run: `./node_modules/.bin/vitest run tests/unit/ai-chat-v2-route.test.js tests/unit/compat-routes.test.js tests/unit/keep-alive-names.test.js`
Expected: PASS（若 `compat-routes.test.js` 断言 `/ai-chat-v2` 不存在旧语义，按新 redirect 更新）

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(ai): /ai-chat 原地切换 V2 页面（导航球 + keepAlive），/ai-chat-v2 重定向"
```

### Task 14: 全局 AI 岛与论坛内联卡同步迁到 V2 引擎

**Files:**
- Create: `src/utils/ai/ephemeral.ts`、`src/islands/ai-chat/boh/handoff.ts`
- Modify: `src/utils/boh-ai-session-handoff.js`（pending 改为 sessionId 字符串，保留函数名 `requestBolekSessionOpen` / `consumePendingBolekSessionOpen` 但入参语义改 id；更新 `tests/unit/boh-ai-session-handoff.test.js`）
- Modify: `src/components/BohIslandAnswer.vue`、`src/composables/useBohIsland.js`（如仍引用 `useChatEngine`）、`src/views/Forum/components/BohForumAnswerCard.vue`
- Modify: `src/islands/ai-chat/index.tsx`（导出 `consumeHandoff` / `openSession`）
- Test: `tests/unit/ai-ephemeral.test.js`、`tests/unit/boh-ai-session-handoff.test.js`（更新）

**Interfaces:**
```ts
// src/utils/ai/ephemeral.ts
export type EphemeralSource = { title: string; url: string }
export type EphemeralAskOptions = {
  question: string
  surface: 'island' | 'forum'
  signal?: AbortSignal
  onDelta?: (text: string) => void
  onStep?: (step: { name: string; status: 'running' | 'done' | 'error'; summary: string }) => void
  onSources?: (sources: EphemeralSource[]) => void
  onCards?: (cards: SiteCard[]) => void
}
export type EphemeralAskResult = {
  ok: boolean
  text: string
  sources: EphemeralSource[]
  cards: SiteCard[]
  error?: { message: string }
}
export const askBolekEphemeral = async (opts: EphemeralAskOptions): Promise<EphemeralAskResult>
```
- 引擎参数：`modeId: 'balance'`、`modelId: 'boh:balance'`（与原岛/内联卡一致）、`surface: 'chat'`、`history: []`、`userMessage: { role:'user', content: question }`、tools = `createToolRegistry()`（web/memory/site；`create_artifact` 强制禁用）。
- 不走 IndexedDB 会话存储；不发 `title`；`AbortSignal` 透传；错误收敛到 `{ ok:false, error }` 不抛。

```ts
// src/islands/ai-chat/boh/handoff.ts
export const persistEphemeralSession = async (input: { question: string; answer: string; sources?: EphemeralSource[]; title?: string }): Promise<string | null>
// 创建 V2 Session（id = createId(), title=问题前 18 字, messages=[user, assistant(done, text block)]），db.saveSession 写入 chat-demo IDB，返回 id
```
- `BohIslandAnswer.vue`：删除 `useChatEngine` 实例及 `engine.sendMessage()`；把 `engine` 的流式回调映射到现有 `answer / steps / sources` 状态：调 `askBolekEphemeral({ question, surface:'island', signal, onDelta: appendAnswer, onStep, onSources, onCards })`；保留原 class/结构；「打开全页」触发 `persistEphemeralSession` → `requestBolekSessionOpen(sessionId)` → `router.push('/ai-chat')`。
- `BohForumAnswerCard.vue`：同样替换 `engine.sendMessage()`；点击卡片进全页时 `persistEphemeralSession` 并从 `engine.chatSessions` 改传 `sessionId`。
- `useBohIsland.js`：若只在内部处理站点导航（不依赖 `useChatEngine`）则不改；保持「种子问题」通过 `pendingPrompt` 传递的现有契约。
- V2 `index.tsx` 新增导出：

```ts
export const consumeHandoff = (): string | null => {
  const id = consumePendingBolekSessionOpen();
  return id || null;
};
export const openSession = (id: string) => { void openSessionFromHandoff(id); };
```
- `boh-ai-session-handoff.js`：`requestBolekSessionOpen(sessionId: string)` 接受非空字符串；`consumePendingBolekSessionOpen()` 返回之前存下的 id（读后即清）。删除 timestamp 版语义，更新注释。

- [ ] **Step 1: 写测试（ephemeral + handoff）**

```js
// tests/unit/ai-ephemeral.test.js
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../src/utils/ai/transport.ts', () => ({
  defaultAgentTransport: { chat: vi.fn(async () => ({ text: '岛回答', thinking: '', finishReason: 'stop', toolCalls: [] })) },
}));
import { askBolekEphemeral } from '../../src/utils/ai/ephemeral.ts';
describe('askBolekEphemeral', () => {
  it('流式回调 text 并返回结果', async () => {
    const chunks = [];
    const res = await askBolekEphemeral({ question: '你好', surface: 'island', onDelta: (t) => chunks.push(t) });
    expect(res).toMatchObject({ ok: true, text: '岛回答' });
    expect(chunks.join('')).toBe('岛回答');
  });
});
```
```js
// tests/unit/boh-ai-session-handoff.test.js（改）
import { describe, it, expect, beforeEach } from 'vitest';
import { requestBolekSessionOpen, consumePendingBolekSessionOpen } from '../../src/utils/boh-ai-session-handoff.js';
describe('V2 会话交接 id', () => {
  it('读后即清；空串拒绝', () => {
    expect(consumePendingBolekSessionOpen()).toBe('');
    expect(requestBolekSessionOpen('')).toBe(false);
    expect(requestBolekSessionOpen('s_abc')).toBe(true);
    expect(consumePendingBolekSessionOpen()).toBe('s_abc');
    expect(consumePendingBolekSessionOpen()).toBe('');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `./node_modules/.bin/vitest run tests/unit/ai-ephemeral.test.js tests/unit/boh-ai-session-handoff.test.js`
Expected: FAIL

- [ ] **Step 3: 实现并改造两组件**

注意：两个组件里原有的 V1 配置（知识开关/专家/动作等）一律不搬；保持 DOM 结构与原探针用的 class 名（`.boh-island-answer` 等）不变；删除不再使用的 `useChatEngine` 导入。

- [ ] **Step 4: 测试与源码守卫**

Run: `./node_modules/.bin/vitest run tests/unit/ai-ephemeral.test.js tests/unit/boh-ai-session-handoff.test.js tests/unit/forum-bolek-inline-card.test.js tests/unit/bolek-home-island.test.js`
Expected: PASS；有失败则按新实现更新断言（不能删断言了事）

- [ ] **Step 5: Commit**

```bash
git commit -m "refactor(ai): 全局 AI 岛与论坛内联卡迁到 V2 AgentEngine，交接改用 V2 sessionId"
```

## Phase 4 — 探针 / 旧测试 / 文档 / 总验收

### Task 15: 新探针 `probe-aichat-v2.mjs` + 旧探针处置 + 文档计数

**Files:**
- Create: `scripts/probes/probe-aichat-v2.mjs`
- Modify/Retire: 下方「25 个命中 `/ai-chat` 的探针」逐个处置
- Modify: `docs/guides/PROBES.md`、`AGENTS.md`（新探针行 + 计数）
- Test: 探针本身 + `tests/unit/` 中 V1 相关断言

**新探针断言（至少 12 组，全部 mock 网络，不打真实模型/EF）**

1. `/#/ai-chat` 渲染 `.boh-ai-root` 与 `.boh-ai-model-select__trigger`，0 console error；标题/品牌含 `Bolek`，无 `DeepSeek`。
2. 导航球：`immersiveNav` 生效（存在 orb 元素 `data-immersive-nav` / 原 V1 探针所用选择器，实测以 `UnifiedNavbar/index.vue` 的 orb 类名为准），点击可唤醒导航。
3. 输入区没有「智能搜索」按钮；没有语音输入/朗读按钮（`aria-label` 断言不存在）。
4. 模型选择器宽度自适应（max 172、Balance ≈ 88，切换长名变宽、canvas 跟随）。
5. 斜杠：输入 `/` 出现 listbox，12 条命令；`/work` 切到 Work（右侧工作台出现、`?surface=work` hash 同步）；`/chat` 切回；`/web` 后下一轮请求体带 `tool_choice: {type:'function', function:{name:'web_search'}}`（route 拦截 `api-key-vault` 读 `postData`）。
6. 工具循环：拦截第一次请求返回 `tool_calls`（`site_search` kind=product）→ 第二次返回文本；页面出现卡片（`.boh-card-product` 等类名）且无原始检索转储；第二次请求 messages 含 `role: 'tool'`；再测 `memory_search` 返回卡片/来源；无搜索开关。
7. 联网结果来源 UI：`web_search` 工具结果后显示来源条（标题/URL）。
8. 卡片 5 形态：mock `site_search` 各 kind → 断言 product / product_compare（dimensions 列）/ news / activity / forum_post 的 DOM 存在且链接正确（`#/shop`、`#/news/:id`、`#/newsroom?tab=activities`、`#/forum/post/:id`）。
9. Work 产物：`/work` 后 mock `create_artifact` 工具调用 → 右侧工作台显示产物；`下载` 按钮存在；html 产物有 iframe 预览；移动端 390×844 工作台可打开且不溢出。
10. 图片能力：mock `rpc/list_public_bolek_modes` 全 `capability: 'chat'` → 无上传按钮；改 mock 某行为 `multimodal` 并选中 → 上传按钮出现。
11. 额度显示：拦截/usage 返回 `{ok:true,data:{tier:'max',usedTokens:1500000,tokenLimit:3000000,baseTokenLimit:3000000,bonusTokens:0,...}}` → 设置面板显示 `50%`（不是 150%/250%）；guest → `登录后使用更强的 Bolek` + 「去登录」按钮点击后主站登录弹窗出现（`.login-modal` 类名以实际为准）。
12. 暗色 remount：设 `chat-demo:theme-preference=dark` → 进入 → 离开 `/` → 再进 → body 仍有 `dark` 与 `data-ds-dark-theme`（本会话已修，锁进探针）。
13. keepAlive：mock 慢速 SSE（分片延迟）→ 发消息 → 切 `/` → 等 500ms → 回 `/ai-chat` → 流式答案仍在且最终 complete（不断流）。
14. 岛/论坛内联卡：`probe-nav-ask` 场景用 mock SSE 断言岛回答文本；论坛内联卡 mock 后点卡片进 `/ai-chat` 且该会话被打开（`activeId` 对应 session 展示）。
15. 反证（必须）：撤掉 `immersiveNav` meta → 断言 2 红；撤掉 `capability` 门控 → 断言 10 红。

**25 个命中 `/ai-chat` 的旧探针处置清单**（2026-12-18 实测 `grep -rln "#/ai-chat\|goto.*ai-chat" scripts/probes`）：
`probe-bolek-token-scope.mjs`、`probe-bolek-portrait.mjs`、`probe-rail-more-menu.mjs`、`probe-bolek-autogrow.mjs`、`probe-bolek-pet.mjs`、`probe-aichat-landscape-rail.mjs`、`probe-bolek-quota-percent.mjs`、`probe-nav-immersive-orb.mjs`、`probe-keyboard-inset.mjs`、`probe-bolek-mode-loading.mjs`、`probe-dark-themes-shots.mjs`、`probe-bolek-shell.mjs`、`probe-psych-interview-wiring.mjs`、`probe-nav-ask.mjs`、`probe-bolek-settings-switches.mjs`、`probe-bolek-glass.mjs`、`probe-ai-panels.mjs`、`probe-bolek-search-status.mjs`、`probe-bolek-slash-commands.mjs`、`probe-bolek-composer.mjs`、`probe-bolek-user-models.mjs`、`probe-bolek-keepalive-stream.mjs`、`probe-bolek-jump-glass.mjs`、`probe-a11y.mjs`、`probe-psych-dialog-quality.mjs`。

处置规则（逐个执行，改完必须跑一遍）：
- **保留并适配**（仍测共享能力）：`probe-nav-immersive-orb`、`probe-nav-ask`、`probe-keyboard-inset`、`probe-rail-more-menu`、`probe-dark-themes-shots`、`probe-a11y` → 若因 V2 DOM 变化失败，改选择器到 V2 等价元素并保留原断言数。
- **退休**（测已删除的 V1 页面/功能）：`probe-bolek-*` 页面类、`probe-psych-*`、`probe-ai-panels`（若全针对 V1）→ 文件头加 `// RETIRED(053): /ai-chat 已换 V2；等价覆盖见 probe-aichat-v2.mjs`
- **改写为 V2 断言**（能力仍存在，只是 UI 换了）：`probe-bolek-keepalive-stream`、`probe-bolek-quota-percent`、`probe-bolek-slash-commands`、`probe-bolek-composer`、`probe-bolek-shell`、`probe-bolek-settings-switches`、`probe-bolek-user-models`、`probe-aichat-landscape-rail`、`probe-bolek-glass`、`probe-bolek-portrait`、`probe-bolek-token-scope`、`probe-bolek-autogrow`、`probe-bolek-mode-loading`、`probe-bolek-search-status`、`probe-bolek-pet`、`probe-bolek-jump-glass` → 能改写就改写成 V2 选择器；成本过高且已被 `probe-aichat-v2` 覆盖的按「退休」处理并在 `docs/guides/PROBES.md` 注明。
- 修改完跑一遍受影响探针（dev server 在 5173），全绿。

**旧单测**：`tests/unit` 里 25 个引用 `BolekMain/useBohShell//ai-chat` 的测试逐个跑；只改因路由/组件替换而失效的断言（不改被测行为）；`keep-alive-names.test.js`、`compat-routes.test.js`、`forum-bolek-inline-card.test.js`、`boh-ai-session-handoff.test.js` 已在前任务处理。

**文档**：
- `docs/guides/PROBES.md` 增加 `probe-aichat-v2.mjs`（断言数、mock 要点、反证）。
- `AGENTS.md` §2 增加「**/ai-chat（V2 整页岛）**」行，写明 `/ai-chat` 已换 V2、探针命令与反证；并在 §0 更新源文件/测试文件/脚本计数。
- `npm run check:doc-truth`：用实际 `git ls-tree HEAD src` 数量同步 AGENTS 文案（提交后再跑一次确认绿）；`npm run check:doc-truth:update` 只在 `docs/guides/AI-ENV.md` 字节预算变化需要时用。

- [ ] Step 1: 写 `probe-aichat-v2.mjs`（按 15 组断言）并跑 → 全 PASS
- [ ] Step 2: 逐个处置 25 个旧探针（保留/退休/改写），记录结果
- [ ] Step 3: 更新 PROBES.md / AGENTS.md 计数与探针行；跑 `npm run check:doc-truth` 与 `npm run check:doc-links`
- [ ] Step 4: Commit

```bash
git commit -m "test(ai): 新增 probe-aichat-v2；处置旧 /ai-chat 探针并同步文档"
```

### Task 16: 最终验收与提交拆分

- [ ] 清理：`git status --short` 确认无临时 `dist-audit`；确认 `.trae-html-share-packages/`、`docs/demos/*` 按约定不随主线提交（如果用户要另起提交）；确认 `.DS_Store` 未跟踪。
- [ ] 跑：

```bash
npm run verify           # 14 checks + lint + type-check + test + 棘轮总账
npm run verify:full      # verify + build:ci（含 bundle-size / precache / first-paint-budget）
npm run security:audit   # exit 0
node scripts/probes/probe-aichat-v2.mjs
npm run check:gates-self-test   # 仅当改过门禁/样本时（本计划未改脚本门禁则可跳过并注明）
```
- [ ] 期望：全部 exit 0；`lint` warnings 不超 88（若因新代码增加，按规则先清理；确需上调须在 commit message 说明理由）；`check:bundle-size` app ≤ 30MB；`security:audit` 绿。
- [ ] 如 `check:doc-truth` 在提交后因计数变化红：提交「docs(agents): 对齐 src/测试/探针计数」修正再复跑。
- [ ] 提交拆分建议（按序、路径式）：① quota 单源 ② 删语音 ③ capability/假开关 ④ 品牌/登录 ⑤ deps/bundle ⑥ utils/ai 卡片+工具 ⑦ 引擎+前端接入 ⑧ 斜杠 ⑨ 图片附件 ⑩ Work ⑪ 路由替换 ⑫ 岛/内联卡迁移 ⑬ 探针与文档。不 push。

## 自检（写完后对照）

- [x] 每个决策都有对应任务：替换/路由/导航球=Task 13；Work=Task 12；工具化=Task 7/8；capability 图片=Task 3/11；删语音=Task 2；斜杠=Task 10；不迁旧会话（无迁移任务，Global Constraints 声明）；品牌/登录=Task 4；主题（无改动，约束保留自有）；额度新口径=Task 1；卡片=Task 6/9；岛/内联卡=Task 14；工程门禁=Task 5/15/16。
- [x] 无 TBD / TODO 占位；新类型/名字在 Task 6/7/8 定义、Task 9/12/14 引用一致。
- [x] 已知未决/需执行时确认项：线上面板 `capability` 当前全 `chat`（附件入口先隐藏，后台改 multimodal 自动出现）；`eslint.config.js` 内并行会话的 `.claude/**` hunk 不撤销；V1 页面模块保留为 legacy（删不删留给后续清理单）。

## Execution Handoff

计划已保存到 `plans/053-ai-chat-v2-replace-v1.md`。两种执行方式：
1. **Subagent-Driven（推荐）**：每个 Task 派一个全新子代理执行、任务间复核；
2. **Inline Execution**：本会话内按 executing-plans 分批执行、设检查点。

