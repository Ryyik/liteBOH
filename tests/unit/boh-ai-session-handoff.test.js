import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  consumePendingBolekSessionOpen,
  requestBolekSessionOpen,
} from '../../src/utils/boh-ai-session-handoff.js';
import { squeezeSource } from '../helpers/source.js';

/* 全局 AI 岛 / 论坛内联卡片 → /ai-chat 的会话交接（2026-11-22 建立；
   plans/053 Task 14 起 V1 timestamp 语义改为 V2 sessionId 字符串）。
   模块级单例状态会跨用例残留，所以每个断言都走「先 request 再 consume」，
   或显式消费一次把状态清干净。 */

describe('boh-ai-session-handoff：V2 会话 id 交接', () => {
  it('读后即清；空串拒绝', () => {
    expect(consumePendingBolekSessionOpen()).toBe('');
    expect(requestBolekSessionOpen('')).toBe(false);
    expect(requestBolekSessionOpen('s_abc')).toBe(true);
    expect(consumePendingBolekSessionOpen()).toBe('s_abc');
    // 再 consume 一次必须是 '' —— 不清掉会让下一次进全页误开旧会话
    expect(consumePendingBolekSessionOpen()).toBe('');
  });

  it('没有待交接时 consume 恒为空串', () => {
    expect(consumePendingBolekSessionOpen()).toBe('');
  });

  it('非字符串 / 空白串拒绝受理', () => {
    expect(requestBolekSessionOpen(null)).toBe(false);
    expect(requestBolekSessionOpen(undefined)).toBe(false);
    expect(requestBolekSessionOpen(1730000000000)).toBe(false);
    expect(requestBolekSessionOpen('   ')).toBe(false);
    expect(consumePendingBolekSessionOpen()).toBe('');
  });

  it('后一次 request 覆盖前一次（只保留最新意图），id 去首尾空白', () => {
    expect(requestBolekSessionOpen('s_first')).toBe(true);
    expect(requestBolekSessionOpen('  s_second  ')).toBe(true);
    expect(consumePendingBolekSessionOpen()).toBe('s_second');
    expect(consumePendingBolekSessionOpen()).toBe('');
  });
});

/* 消费侧（V1 useBohShell）的两条硬口径 —— 源码级锁，运行时行为靠 probe-forum-search 场景 J。
   2026-11-22 复核时补：重试窗口原本没有任何「用户已手动切换」的守卫。
   Task 14 未改动 useBohShell（V1 页面已不在 /ai-chat 上，属于遗留代码），断言保留不动。 */
describe('消费侧纪律（useBohShell.consumeSessionHandoff）', () => {
  const shellSrc = () =>
    squeezeSource(
      readFileSync(
        resolve(import.meta.dirname, '../../src/views/Bolek/composables/useBohShell.js'),
        'utf8',
      ),
    );

  it('重试窗口内用户手动切换会话 ⇒ 放弃交接（不许把用户弹回被交接的那条）', () => {
    const code = shellSrc();
    expect(code).toContain('sessionIndexAtStart');
    expect(code).toContain('currentSessionIndex.value !== sessionIndexAtStart');
  });

  it('流式中绝不换状态：reload 返回 false 时立刻停手', () => {
    const code = shellSrc();
    expect(code).toContain('if (!reloadSessionsFromStorage()) return;');
    // 重试链里也必须再判一次（2s 窗口内可能刚好进入流式）
    expect(code).toContain('if (!reloadSessionsFromStorage()) return; // 进入流式就停手');
  });

  it('两个入口（onMounted + onActivated）都消费，且 isStandalone 门控', () => {
    const code = shellSrc();
    /* `consumeSessionHandoff()` 精确匹配的是**调用点**（定义处是 `const consumeSessionHandoff =`，
       不带括号）⇒ 恰好 2 处：onActivated 一次、onMounted 一次。 */
    const calls = code.match(/consumeSessionHandoff\(\)/g) || [];
    expect(calls).toHaveLength(2);
    expect(code).toContain('if (!isStandalone.value) return;');
  });
});
