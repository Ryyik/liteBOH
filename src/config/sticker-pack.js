/**
 * 表情包「棉球小猫」的**唯一元数据源**（前端侧）。
 *
 * 为什么不放在 `src/assets`：
 *   进 `src` 会被 Vite 打进 bundle，或者被 `assetsInlineLimit`（4096B）base64 内联 ——
 *   等于**每个访客都被迫下载**，与「用户主动下载才用」直接冲突。所以素材住
 *   `public/sticker-packs/`，只以**字符串 URL** 出现，静态图里没有任何边。
 *
 * 磁盘上的真源是 `public/sticker-packs/mianqiu/v1/manifest.json`（由脚本从文件
 * 实测字节数生成）；本文件里的 `animatedBytes / stillBytes / count` 是它的镜像，
 * 由 `tests/unit/sticker-pack-manifest.test.js` 逐项比对，改素材不改这里会红。
 *
 * 两个体积的含义（别混）：
 *   · `stillBytes` —— 50 张静帧合计。**面板网格只加载静帧**，所以「下载表情面板」
 *     实际下载的就是这 182KB；动图一次都不下。
 *   · `animatedBytes` —— 50 张动图合计。它们只在**正文里真的出现某张表情**时，
 *     由那一个 `<img loading="lazy">` 单独取（单张 ≤ 76KB），不进面板。
 * 所以 UI 上的体积文案必须用 `stillBytes`，写 3MB 是撒谎。
 */

export const STICKER_PACK = Object.freeze({
  id: 'mianqiu',
  version: 1,
  label: '棉球小猫',
  /** 与 manifest.items.length 一致 */
  count: 50,
  /** public 下的目录（带版本号，便于长缓存与整体换包） */
  basePath: '/sticker-packs/mianqiu/v1',
  /** Cache Storage 桶名，带版本号：换 v2 时旧桶自然废弃 */
  cacheName: 'boh-sticker-mianqiu-v1',
  animatedBytes: 2814830,
  stillBytes: 186400,
  /** 单条正文最多插几个（防刷屏，也是渲染性能上限） */
  maxPerPost: 10,
});

/** 面板体积文案用这个，不要用 animatedBytes */
export const STICKER_PANEL_BYTES = STICKER_PACK.stillBytes;

/** '01' … '50'。id 恒两位字符串 —— token 正则也按两位写，别用数字。 */
export const STICKER_IDS = Object.freeze(
  Array.from({ length: STICKER_PACK.count }, (_, index) => String(index + 1).padStart(2, '0')),
);

const STICKER_ID_SET = new Set(STICKER_IDS);

export function isStickerId(value) {
  return STICKER_ID_SET.has(String(value ?? ''));
}

export function stickerPackPath(file) {
  return `${STICKER_PACK.basePath}/${file}`;
}

export function stickerAnimatedUrl(id) {
  return stickerPackPath(`cat-${id}.webp`);
}

export function stickerStillUrl(id) {
  return stickerPackPath(`cat-${id}.s.webp`);
}

/** 下载完成标记：Cache 里有这一条 = 整包完整（缺它就是断在中间，下次续传） */
export function stickerPackCompletePath() {
  return stickerPackPath('__complete');
}

export function stickerPackManifestPath() {
  return stickerPackPath('manifest.json');
}

/**
 * 182400 → '178 KB'；3001230 → '2.9 MB'。
 * 面板按钮上写的是**真实体积**，不写「约」——用户点之前有权知道要下多少。
 */
export function formatStickerBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
