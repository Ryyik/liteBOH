/**
 * 「扫波转场」—— 官方 glass-sweep 的唯一接入点。
 *
 * 官方对它的定位很明确：**一处，不是习惯**（原文 "It is a moment, not a habit: one place
 * in an app, not every link"）。目前只用登录成功那一次：页面先向按下处倾一下，一道彩带
 * 横扫过去，新页面已经在后面了。
 *
 * 三条与仓库其它玻璃能力一致的纪律：
 * 1. `?glass=0` 一律不播（全站玻璃对照开关，必须连动效也一起关，否则没法做 A/B）；
 * 2. `prefers-reduced-motion: reduce` 不播 —— 这是**大幅位移 + 形变**，不是淡入淡出；
 * 3. 任何前置不满足都**不报错、不卡住**：直接把 `change()` 执行掉并返回 false，
 *    调用方不需要再写一遍「失败就自己导航」。
 *
 * 体积：sweep 四件共约 167KB 源码，只在**第一次真的要用时**动态 import，
 * 首页 / 论坛 / 商城都不会为它付费。
 */

/** @type {Promise<any> | null} */
let sweepModule = null;
let cssInjected = false;

/**
 * 本仓专用的默认参数。
 *
 * `look: 'band'`（不是官方的 `wave`）：官方 wave 是「折射一片照片墙」，它的观感来自背后
 * 有东西可折射。我们的页面是浅色纯底 + 卡片（没有全屏底图），wave 折射出来是**整页发糊**
 * —— 1440 / 390 两档都对比过，band 才是一条真正「走过去」的彩带，带子外页面仍清晰。
 *
 * `colors`：官方默认是 cyan→blue→indigo→purple 的霓虹色。BOH 主色是 `--boh-accent`
 * (#0071e3)，霓虹紫粉在浅色底上像「报错闪一下」。改成同族四阶（深→亮→浅→极浅），
 * 观感是「光过去」而不是「屏幕坏了」。
 *
 * `from: 'center'`：从被按下的登录按钮那里绽开（`at` 由 `sweepFrom(control)` 量出来），
 * 比默认的 `top` 更贴合因果 —— 你按了那颗按钮，颜色就从它那里出来。
 *
 * `gather: 420`：官方默认 1500ms 的「倾身」是给「等一个慢请求」用的。登录的成功结果已经
 * 拿到了，倾身只需要被看见一下：实测 420ms 时带子 684ms 起、1601ms 收（总 1.6s），
 * 与登录页原本 1480ms 的成功仪式同量级，不会变成「点完才等两秒」。
 */
const DEFAULT_TUNE = {
  look: 'band',
  gather: 420,
  from: 'center',
  colors: ['#0058b8', '#0071e3', '#5aa9ff', '#d8ebff'],
};

const loadSweep = () => {
  // 单例：并发调用（双击提交）也只会加载一次
  if (!sweepModule) sweepModule = import('@/components/liquid-glass/glass-sweep');
  return sweepModule;
};

/** 提前把模块拉下来：登录这一跳不该先卡 400ms 在 import 上（实测首帧差 425ms） */
export const preloadSweep = () => {
  if (!canPlaySweep()) return;
  void loadSweep().catch(() => {
    /* 预取失败不影响真正播放时的兜底 */
  });
};

/** 本页是否**可能**播（同步、不加载模块；false 时调用方走原路径） */
export const canPlaySweep = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  // 同 GlassSurface / GlassLensSurface 的对照开关
  if (new URLSearchParams(location.search).get('glass') === '0') return false;
  if (document.hidden) return false;
  if (typeof document.startViewTransition !== 'function') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  return true;
};

const injectCssOnce = (css) => {
  if (cssInjected || !css) return;
  const style = document.createElement('style');
  style.dataset.bohSweep = '';
  style.textContent = css;
  document.head.appendChild(style);
  cssInjected = true;
};

/**
 * 播一次扫波转场，并在转场内部执行 `change`。
 *
 * @param {object} options
 * @param {Element | null} [options.control] 被按下的元素（直接从它量出起波点与要绕开的东西）
 * @param {{ x: number; y: number }} [options.at] 没有 control 时手给一个起波点（视口 CSS px）
 * @param {() => unknown} options.change 真正「翻页」的动作（导航、状态切换）
 * @param {Partial<typeof SWEEP>} [options.tune] 本次单独覆盖的官方参数（例如把 gather 调短）
 * @returns {Promise<boolean>} true = 动效已接管（change 已由它调用）；false = 已由本函数兜底调用
 */
export async function sweepTurn({ control = null, at = null, change, tune } = {}) {
  const runChange = async () => {
    try {
      await change?.();
    } catch (error) {
      // 导航失败必须让调用方/上层看见（登录链路靠它决定要不要留在原页）
      throw error;
    }
  };

  if (!change) return false;
  if (!canPlaySweep()) {
    await runChange();
    return false;
  }

  try {
    const mod = await loadSweep();
    injectCssOnce(mod.SWEEP_CSS);

    const from = control ? mod.sweepFrom(control) : at ? { at } : null;
    if (!from) {
      await runChange();
      return false;
    }

    const played = mod.sweepPage({
      ...from,
      // 登录的成功结果已经知道了，这里没有「要等的工作」；倾身时长由 tune.gather 决定。
      work: Promise.resolve(),
      tune: { ...DEFAULT_TUNE, ...(tune || {}) },
      change: () => runChange(),
    });

    if (!played) await runChange();
    return played;
  } catch (error) {
    // 动效自身炸了（扩展/环境怪癖）绝不能连导航一起吞掉
    if (import.meta.env.DEV) console.warn('[sweep] 播放失败，改为直接切换页面', error);
    await runChange();
    return false;
  }
}
