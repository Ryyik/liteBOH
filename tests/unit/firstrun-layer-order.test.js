/**
 * 首访层排序（P3）与层级阶梯 —— 2026-12-03 定稿。
 *
 * 两条排序规则，各自锁一层：
 *
 *   ① **全屏首访层互斥**：开场画（首页 2.64s）在场时，账户绑定引导必须等它退场
 *      再起算延迟。原实现是「挂载 + 900ms 就判定」，而引导 z-index 10002 高于开场画
 *      1300 ⇒ 进站约 1.2s 直接把品牌问候盖掉；用户关掉时开场画多半已自动退场。
 *      判据只认「此刻在首页」——非首页入口没有全屏层，读 ref 就挂起会导致引导
 *      永远不出现（Home 没挂载，没人会把 screening 置回 false）。
 *
 *   ② **结果层不许压住阻塞层**：签到 3D 舞台原 z-index 200050，比
 *      AdminConfirmModal 的 12000 还高 —— 舞台播放中弹出的「保存草稿 / 危险操作」
 *      确认框会被整块盖住（点了没反应）。
 *
 * 断言写法遵循本仓纪律：找不到元素一律 fail（不跳过）；层级用三份源码的相对大小
 * 断言，不把 10002 / 11000 / 12000 抄进测试当期望值 —— 那样改一处要动两处。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { squeezeSource } from '../helpers/source.js';
import { isHomeGateBlocking } from '../../src/composables/useHomeGate.js';

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');

const bindPrompt = read('src/components/AccountBindPrompt/index.vue');
const stage = read('src/views/Forum/components/CheckinRewardStage.vue');
const confirmModal = read('src/components/AdminConfirmModal.vue');

/** 取某个选择器块里的 z-index；取不到直接失败，不许静默跳过 */
const zIndexOf = (source, selector, label) => {
  const match = source.match(new RegExp(`${selector}\\s*\\{[^}]*z-index:\\s*(\\d+)`));
  expect(match, `${label} 里没有找到 z-index`).not.toBeNull();
  return Number(match[1]);
};

describe('isHomeGateBlocking：只对首页的开场画成立', () => {
  it('首页 + 开场画在场 ⇒ 挂起', () => {
    expect(isHomeGateBlocking('/', true)).toBe(true);
  });

  it('首页 + 开场画已退场 ⇒ 不挂起', () => {
    expect(isHomeGateBlocking('/', false)).toBe(false);
  });

  it('⭐ 非首页入口即便从没播过开场画，也不许挂起（否则引导永远不出现）', () => {
    expect(isHomeGateBlocking('/shop', true)).toBe(false);
    expect(isHomeGateBlocking('/user-space', true)).toBe(false);
  });

  it('path 缺失 ⇒ 不挂起（防御式，别让异常路由卡死引导）', () => {
    expect(isHomeGateBlocking(undefined, true)).toBe(false);
    expect(isHomeGateBlocking('', true)).toBe(false);
  });
});

describe('AccountBindPrompt：判定前先等开场画退场', () => {
  const code = squeezeSource(bindPrompt);

  it('引用了单一真源的判据（不自己再写一份 path === "/" 的比较）', () => {
    expect(code).toContain('isHomeGateBlocking(route.path)');
  });

  it('⭐ 挂起判定在 shouldPrompt 之前 —— 顺序反了等于没拦', () => {
    const gateAt = code.indexOf('if (deferUntilGateCleared()) return');
    const promptAt = code.indexOf('if (!(await shouldPrompt())) return');
    expect(gateAt).toBeGreaterThan(-1);
    expect(promptAt).toBeGreaterThan(-1);
    expect(gateAt).toBeLessThan(promptAt);
  });

  it('退场后重新起算延迟（不是立刻弹）', () => {
    const watchAt = code.indexOf('gateWatchStop = watch(');
    expect(watchAt).toBeGreaterThan(-1);
    expect(code.slice(watchAt)).toContain('armDeferredOpen()');
  });

  it('卸载时摘掉开场画监听，别让已销毁实例继续响应', () => {
    expect(code).toContain('gateWatchStop?.()');
  });
});

describe('层级阶梯：首访引导 < 动作结果 < 阻塞确认', () => {
  const bindZ = zIndexOf(
    bindPrompt,
    '\\.bind-prompt-overlay',
    'AccountBindPrompt .bind-prompt-overlay',
  );
  const stageZ = zIndexOf(stage, '\\.checkin-stage', 'CheckinRewardStage .checkin-stage');
  const confirmZ = zIndexOf(
    confirmModal,
    '\\.confirm-modal-overlay',
    'AdminConfirmModal .confirm-modal-overlay',
  );

  it('签到舞台要压过首访引导（结果 > 引导）', () => {
    expect(stageZ).toBeGreaterThan(bindZ);
  });

  it('⭐ 签到舞台不许高过阻塞确认（否则确认框被盖住、点了没反应）', () => {
    expect(stageZ).toBeLessThan(confirmZ);
  });

  it('反证：旧值 200050 必须已经不在了', () => {
    expect(stageZ).not.toBe(200050);
  });
});
