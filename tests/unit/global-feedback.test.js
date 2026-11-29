import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createToastController,
  DEFAULT_DURATION_MS,
} from '../../src/components/ui/boh-toast-controller.js';
import { squeezeSource, stripComments } from '../helpers/source.js';

/**
 * 全局反馈（Task 20）：错误必须留够阅读时间、所有语义都能手动关、长消息不许截断。
 *
 * 两条主线：
 *   ① **控制器走行为测试** —— 时长/常驻/关闭都是状态机语义，fake timers 真跑；
 *   ② **宿主走源码守卫** —— 渲染层只有模板与 CSS（本仓没有 jsdom / @vue/test-utils，
 *      见 tests/unit/scroll-stage.test.js 的同一句说明），逐字断言一律经 helpers/source.js
 *      归一，避免 prettier 重排后假红。
 */

/**
 * 错误提示的最短停留是**产品口径**（≥6 秒），这里写死绝对值而不是 import 常量：
 * 拿常量做期望值时，把 `MIN_ERROR_DURATION_MS` 改成 1000 测试也照样绿（自证陷阱，
 * 2026-11-29 反证实测过）。
 */
const ERROR_MIN_DISPLAY_MS = 6000;

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const hostCode = () => squeezeSource(stripComments(read('src/components/ui/BohToastHost.vue')));

describe('全局反馈 · 停留时长与关闭语义（状态机行为）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('错误默认常驻：远超默认时长仍在，用户显式关闭才消失', () => {
    const controller = createToastController();
    const id = controller.show('err', '失败');
    vi.advanceTimersByTime(DEFAULT_DURATION_MS * 20);
    expect(controller.snapshot()).toHaveLength(1);
    expect(controller.dismiss(id)).toBe(true);
    expect(controller.snapshot()).toHaveLength(0);
  });

  it('错误即使显式设短时长也至少展示 6 秒，且快照里回报的就是这个时长', () => {
    const controller = createToastController();
    controller.show('error', '失败', { sticky: false, durationMs: 1000 });
    expect(controller.snapshot()[0].durationMs).toBe(ERROR_MIN_DISPLAY_MS);
    vi.advanceTimersByTime(ERROR_MIN_DISPLAY_MS - 1);
    expect(controller.snapshot()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(controller.snapshot()).toHaveLength(0);
  });

  it('错误显式传了 durationMs 就按其意图自动消失（不再被「默认常驻」吞掉）', () => {
    const controller = createToastController();
    controller.show('err', '失败', { durationMs: 8000 });
    expect(controller.snapshot()[0].durationMs).toBe(8000);
    vi.advanceTimersByTime(8000 - 1);
    expect(controller.snapshot()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(controller.snapshot()).toHaveLength(0);
  });

  it('错误显式传了过短的 durationMs：提升到 6 秒后消失（不是常驻）', () => {
    const controller = createToastController();
    controller.show('err', '失败', { durationMs: 1000 });
    expect(controller.snapshot()[0].durationMs).toBe(ERROR_MIN_DISPLAY_MS);
    vi.advanceTimersByTime(ERROR_MIN_DISPLAY_MS - 1);
    expect(controller.snapshot()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(controller.snapshot()).toHaveLength(0);
  });

  it('非错误语义仍然按默认时长自动消失（没有被「全部常驻」误伤）', () => {
    for (const type of ['ok', 'warn', 'info']) {
      const controller = createToastController();
      controller.show(type, `${type} 提示`);
      expect(controller.snapshot()[0].durationMs).toBe(DEFAULT_DURATION_MS);
      vi.advanceTimersByTime(DEFAULT_DURATION_MS - 1);
      expect(controller.snapshot(), `${type} 提前消失`).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(controller.snapshot(), `${type} 未按时消失`).toHaveLength(0);
    }
  });

  it('四类语义都能被 dismiss（可关闭性在状态机层就成立，不靠某类文案）', () => {
    const controller = createToastController({ maxStack: 4 });
    const ids = ['ok', 'warn', 'info', 'err'].map((type) => controller.show(type, type));
    expect(controller.snapshot()).toHaveLength(4);
    for (const id of ids) expect(controller.dismiss(id)).toBe(true);
    expect(controller.snapshot()).toHaveLength(0);
  });

  it('带 action 的错误：点击后可由调用方关掉，未点前一直留着', () => {
    const run = vi.fn();
    const controller = createToastController();
    const id = controller.show('err', '同步失败', { action: { label: '重试', run } });
    vi.advanceTimersByTime(ERROR_MIN_DISPLAY_MS * 5);
    expect(controller.snapshot()[0].action.label).toBe('重试');
    controller.snapshot()[0].action.run();
    expect(run).toHaveBeenCalledTimes(1);
    expect(controller.dismiss(id)).toBe(true);
  });
});

describe('全局反馈 · 宿主渲染与层级（源码守卫）', () => {
  it('关闭按钮对每一类语义都渲染，不只错误类', () => {
    const code = hostCode();
    // 反证对象：曾经写成 `v-if="item.type === 'err'"`，其余三类没有关闭入口。
    expect(code).not.toMatch(/v-if="item\.type === 'err'"/);
    expect(code).toContain('class="boh-toast__dismiss"');
    expect(code).toContain('aria-label="关闭提示"');
    expect(code).toContain('@click="bohtoast.dismiss(item.id)"');
  });

  it('长消息换行而不是省略号截断', () => {
    const code = hostCode();
    const msgRule = code.slice(code.indexOf('.boh-toast__msg {'));
    const rule = msgRule.slice(0, msgRule.indexOf('}'));
    expect(rule).not.toContain('white-space: nowrap');
    expect(rule).not.toContain('text-overflow: ellipsis');
    expect(rule).toContain('overflow-wrap: anywhere');
    expect(rule).toContain('white-space: pre-line');
  });

  it('层级继续吃 Task 4 的 --boh-z-toast，不写第二份数字', () => {
    const code = hostCode();
    expect(code).toContain('z-index: var(--boh-z-toast)');
    expect(code).not.toMatch(/z-index:\s*[0-9]/);
  });
});
