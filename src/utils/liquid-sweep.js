/**
 * 「扫波转场」—— 官方 glass-sweep 的唯一接入点。
 *
 * 官方对它的定位很明确：**一处，不是习惯**（原文 "It is a moment, not a habit: one place
 * in an app, not every link"）。目前只用在两次「翻过这一页」的仪式上：
 *   1. 登录成功（`sweepTurn`）：页面先向按下处倾一下，品牌蓝彩带横扫过去，新页面已经在后面；
 *   2. 新年页开屏解锁（`sweepUnlock`）：GlassSlideToConfirm 滑到尽头后，官方默认 wave
 *      从滑块尽头（center）起波，把 2026 锁屏扫成 2027 封面（与 pullPage 同向）。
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
 * `from: 'top'`（**不是** `center`）：`center` 是「以点为中心扩开的圆环」，在浅色页上
 * 会变成一整颗发光气泡把页面糊住（2026-12-10 实测桌面/竖屏两档：内容全被盖掉）；
 * 线性带只横扫一次，带子外始终清晰。横向中线仍取被按下那颗按钮的 x（`sweepFrom` 给），
 * 所以「颜色从你按的地方出来」这一层因果还在。
 *
 * `gather: 420`：官方默认 1500ms 的「倾身」是给「等一个慢请求」用的。登录的成功结果已经
 * 拿到了，倾身只需要被看见一下：实测 420ms 时带子 684ms 起、1601ms 收（总 1.6s），
 * 与登录页原本 1480ms 的成功仪式同量级，不会变成「点完才等两秒」。
 */
/**
 * `brightness` / `dim` / `alpha`：官方默认（1.8 / 1.8 / 1.1）是为「背后有一整片照片墙」
 * 调的光；我们的页面是白底，同样的亮度会把带子冲成一片死白、把页面盖住。
 * 2026-12-10 桌面 1280 / 竖屏 390 两档实测，下面这组是「带子颜色还在、带子外仍然可读」
 * 的上限；再亮一档就开始过曝。
 *
 * `dots: 0.15`：官方 0.5 的星点密度在白底上像噪点；`wake: 420` 缩短尾辉，
 * 让「扫过去」而不是「糊一片」。
 */
const DEFAULT_TUNE = {
  look: 'band',
  gather: 420,
  from: 'top',
  brightness: 1.2,
  dim: 1.2,
  alpha: 0.95,
  dots: 0.15,
  wake: 420,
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
 * 新年页开屏「解锁」的一次扫波：官方默认档（wave / 套件自带配色），
 * 从滑块尽头（`center`）起波 —— 必须与 React 岛里的 `pullPage(slider, 'center')`
 * 同向，否则松手那一刻页面会先弹回去再起波。
 * 兜底语义与 `sweepTurn` 相同：false（不能播 / 没控件 / 出错）时 `change` 已经执行。
 */
export async function sweepUnlock({ control = null, change } = {}) {
  if (!change) return false;
  const runChange = async () => {
    await change();
  };
  if (!canPlaySweep() || !control) {
    await runChange();
    return false;
  }
  try {
    const mod = await loadSweep();
    const played = mod.sweepPage({
      ...mod.sweepFrom(control, 'center'),
      work: Promise.resolve(),
      change: () => runChange(),
    });
    if (!played) await runChange();
    return played;
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[sweep] 解锁扫波失败，改为直接进入封面', error);
    await runChange();
    return false;
  }
}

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

    /* ⚠️ `from` 必须同时喂给 `sweepFrom`：它按方向算起波点（top = 顶边中点，
       center = 控件中心）。只给 tune 不给 sweepFrom，量出来的点与方向对不上 ——
       DEFAULT_TUNE 写着 center，实际一直从「顶边中点」起波（2026-12-10 实测
       `sweepFrom(btn)` 返回 `{at:{x:195,y:0}, from:'top'}`）。 */
    const tuning = { ...DEFAULT_TUNE, ...(tune || {}) };
    const from = control ? mod.sweepFrom(control, tuning.from) : at ? { at } : null;
    if (!from) {
      await runChange();
      return false;
    }

    const played = mod.sweepPage({
      ...from,
      // 登录的成功结果已经知道了，这里没有「要等的工作」；倾身时长由 tune.gather 决定。
      work: Promise.resolve(),
      tune: tuning,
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
