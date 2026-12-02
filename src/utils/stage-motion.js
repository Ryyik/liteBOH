/**
 * 3D 舞台数学 —— 纯函数，不碰 DOM，便于单测
 *
 * 为什么单独成文件：生日会页（BirthdayStage）与生日英雄卡（BirthdayHero）
 * 都要做「指针倾斜 / 位移 / 滚动景深」。判据与公式若各写一份，
 * 改一处就会出现两套手感（同 `utils/motion.js` 的纪律）。
 *
 * 输入约定：`px / py` 是归一化到 [-1, 1] 的指针位置（中心为 0），
 * 由 `composables/useStageMotion.js` 负责换算，这里只做纯计算。
 */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const toFinite = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** 把任意输入压到 [0, 1] */
export function clamp01(value) {
  return clamp(toFinite(value), 0, 1);
}

/**
 * 指针 → 卡片倾斜角。
 * @param {number} px 归一化横向位置 [-1, 1]
 * @param {number} py 归一化纵向位置 [-1, 1]
 * @param {number} maxDeg 最大倾斜角（页面 3° / 英雄卡 2.5°）
 * @returns {{ rx: number, ry: number }} rx 是 rotateX（纵向指针驱动），ry 是 rotateY
 */
export function computeTilt(px, py, maxDeg = 3) {
  const x = clamp(toFinite(px), -1, 1);
  const y = clamp(toFinite(py), -1, 1);
  const max = Math.max(0, toFinite(maxDeg, 0));
  return {
    rx: Number((-y * max).toFixed(3)),
    ry: Number((x * max).toFixed(3)),
  };
}

/**
 * 指针 → 分层位移（px）。用于蛋糕 / 高光点等 Z 轴元素的视差。
 * @returns {{ tx: number, ty: number }}
 */
export function computeShift(px, py, maxPx = 10) {
  const x = clamp(toFinite(px), -1, 1);
  const y = clamp(toFinite(py), -1, 1);
  const max = Math.max(0, toFinite(maxPx, 0));
  return {
    tx: Number((x * max).toFixed(2)),
    ty: Number((y * max).toFixed(2)),
  };
}

/**
 * 滚动进度 → 景深位移（px）。
 * progress 为 0（刚进入视口下沿）→ -maxPx，0.5（居中）→ 0，1（离开视口上沿）→ +maxPx。
 */
export function computeDepth(progress, maxPx = 40) {
  const max = Math.max(0, toFinite(maxPx, 0));
  return Number(((clamp01(progress) - 0.5) * 2 * max).toFixed(2));
}

/**
 * section 在视口中的滚动进度：0 = 下沿刚进入，1 = 上沿离开。
 * @param {{ scrollY: number, viewportHeight: number, top: number, height: number }} rect
 */
export function computeSectionProgress({ scrollY, viewportHeight, top, height }) {
  const vh = Math.max(1, toFinite(viewportHeight, 1));
  const h = Math.max(0, toFinite(height));
  const topInViewport = toFinite(top) - toFinite(scrollY);
  return clamp01((vh - topInViewport) / (vh + h));
}
