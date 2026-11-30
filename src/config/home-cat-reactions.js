/**
 * 棉球小猫「交互反应」素材 —— **只在 home-cat 主题下按需拉取**。
 *
 * 为什么单独一份、不塞进 `HOME_CAT_ASSETS`：
 *   · `HOME_CAT_ASSETS` 是「皮肤源」，被 PointsCard / AssetsHubPanel / 帖子卡背景直接消费，
 *     那些位置在主题开启时本来就要图，静态引用没有额外成本；
 *   · 这里是**动图**，只在用户真的点了赞 / 发送成功时才会被赋给 `<img src>`。
 *     放进皮肤表会让「打开积分卡」这种场景也把动图拉下来，与「只在选主题时才下载」冲突。
 *
 * ⚠️ 四个文件都刻意 **> 4KB**（Vite `assetsInlineLimit = 4096`）：
 *    小于阈值的资源会被 base64 内联进 JS 包，等于「没选主题也跟着下载」。
 *    改素材时不要把 `-still.webp` 压到 4KB 以下，否则静默退化成首屏体积。
 *    （`cat-react-like-still.webp` 因此用无损编码保存，约 4.9KB。）
 *
 * 动画本身由调用方决定要不要用：`prefers-reduced-motion` 命中时传 `animated: false`，
 * 走静帧，连动图那 20–40KB 都不下载。
 */
import likeAnimated from '@/assets/images/theme-cats/cat-react-like.webp';
import likeStill from '@/assets/images/theme-cats/cat-react-like-still.webp';
import successAnimated from '@/assets/images/theme-cats/cat-react-success.webp';
import successStill from '@/assets/images/theme-cats/cat-react-success-still.webp';

export const HOME_CAT_REACTIONS = {
  /** 点赞：头顶冒爱心 */
  like: { animated: likeAnimated, still: likeStill },
  /** 发送成功：眼冒星星 */
  success: { animated: successAnimated, still: successStill },
};

/**
 * @param {'like'|'success'} kind
 * @param {{ animated?: boolean }} [options]
 * @returns {string} 图片 URL；未知 kind 回落到 like（与 getHomeCatAsset 的兜底口径一致）
 */
export function getHomeCatReaction(kind, { animated = true } = {}) {
  const entry = HOME_CAT_REACTIONS[kind] || HOME_CAT_REACTIONS.like;
  return animated ? entry.animated : entry.still;
}
