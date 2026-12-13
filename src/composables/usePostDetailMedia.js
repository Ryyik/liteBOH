/**
 * 帖子详情「媒体列」—— 图集索引 / 比例上报 / 大图查看 / 方向键切图 / 加载态。
 *
 * 2026-12-13 从 PostDetailMain.vue 原样搬出（P1 结构收敛），行为零改动：
 * 比例上报两级（DB 宽高优先、onload 兜底）与键盘三避坑全部保留。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { captureOrigin } from '@/utils/motion-origin.js';
import { logger } from '@/utils/logger.js';

export function usePostDetailMedia({ post, isModalMode, emit }) {
  const detailImageIndex = ref(0);
  const isDetailImageViewerOpen = ref(false);
  const loadedDetailImageKeys = ref(new Set());
  const failedDetailImageKeys = ref(new Set());

  const detailImages = computed(() =>
    Array.isArray(post.value?.images) ? post.value.images.filter((image) => image?.url) : [],
  );
  const currentDetailImage = computed(() => detailImages.value[detailImageIndex.value] || null);
  const detailImageKey = computed(() =>
    String(
      currentDetailImage.value?.url ||
        currentDetailImage.value?.detailUrl ||
        currentDetailImage.value?.originalUrl ||
        '',
    ).trim(),
  );
  const hasMultipleDetailImages = computed(() => detailImages.value.length > 1);

  /* ── 媒体比例上报（2026-10-22 左栏自适应）────────────────────────────────
   用途：弹窗宿主按当前图片的宽高比调整「媒体列宽 + 面板总宽」。
   为什么要上报而不是让宿主自己算：图片列表只有这里知道（弹窗内还会切图）。

   数据来源两级，先便宜后准确：
   ① 优先用 DB 里的 width/height（forum_post_images 表就有，实测覆盖率 100% 的量级），
      好处是**图片还没下载完就能定布局**，不会先按错比例闪一下再跳；
   ② DB 没有时才退回 naturalWidth/naturalHeight（图片 onload 后由下面 watch 补发）。
   比例做安全夹紧：0.3 ~ 3.0。极端长图/全景图否则会把面板撑到不可用。 */
  const MIN_MEDIA_RATIO = 0.3;
  const MAX_MEDIA_RATIO = 3;
  const clampMediaRatio = (ratio) => {
    const n = Number(ratio);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.min(MAX_MEDIA_RATIO, Math.max(MIN_MEDIA_RATIO, n));
  };

  const currentMediaRatio = computed(() => {
    const img = currentDetailImage.value;
    if (!img) return null;
    const fromDb = clampMediaRatio(Number(img.width) / Number(img.height));
    if (fromDb) return fromDb;
    const loaded = loadedMediaRatio.value; // 由 onload 写入
    return clampMediaRatio(loaded);
  });

  // 图片实际加载后量到的比例（只在 DB 缺 width/height 时才会被用到）
  const loadedMediaRatio = ref(null);

  // 当前图变了 ⇒ 清掉上一张量到的比例，避免拿旧值定新图
  watch(detailImageKey, () => {
    loadedMediaRatio.value = null;
    emitMediaRatio();
  });

  const emitMediaRatio = () => {
    if (!isModalMode()) return;
    emit('media-ratio', currentMediaRatio.value);
  };

  // DB 数据到位 / 切图 / 图片加载完成 —— 任一变化都把比例同步给宿主
  watch(currentMediaRatio, (ratio) => {
    if (isModalMode()) emit('media-ratio', ratio);
  });
  onMounted(() => {
    // 首帧可能已经拿到 DB 宽高（fetch 快于 mount），补发一次
    emitMediaRatio();
  });

  // 图片 onload：量真实尺寸，作为 DB 缺值时的兜底
  const captureMediaRatio = (event) => {
    const el = event?.target;
    if (!el?.naturalWidth || !el?.naturalHeight) return;
    const r = clampMediaRatio(el.naturalWidth / el.naturalHeight);
    if (r && r !== loadedMediaRatio.value) {
      loadedMediaRatio.value = r;
      if (isModalMode()) emit('media-ratio', r);
    }
  };

  const goToDetailImage = (index) => {
    const total = detailImages.value.length;
    if (!total) {
      detailImageIndex.value = 0;
      return;
    }
    detailImageIndex.value = Math.min(Math.max(Number(index || 0), 0), total - 1);
  };

  const showPrevDetailImage = () => {
    const total = detailImages.value.length;
    if (total <= 1) return;
    detailImageIndex.value = (detailImageIndex.value - 1 + total) % total;
  };

  const showNextDetailImage = () => {
    const total = detailImages.value.length;
    if (total <= 1) return;
    detailImageIndex.value = (detailImageIndex.value + 1) % total;
  };

  const openDetailImageViewer = (index = detailImageIndex.value, event) => {
    if (!detailImages.value.length) return;
    goToDetailImage(index);
    // 采集「从哪张图点开的」：大图关闭时要缩回这张图本身（plans/035 §L4）
    captureOrigin(`detail-image:${detailImageKey.value}`, event?.currentTarget, { radius: 12 });
    isDetailImageViewerOpen.value = true;
  };

  const closeDetailImageViewer = () => {
    isDetailImageViewerOpen.value = false;
  };

  /**
   * 详情页键盘操作：← / → 切换图片（2026-10-22）
   * Esc 关闭弹窗由 usePostDetailModal 的全局 keydown 负责，这里只管图片切换（不重复接管 Esc）。
   *
   * 三条必须避开的坑：
   * ① 焦点在输入框 / textarea / contenteditable 里时不能抢方向键 ——
   *    评论框里按左右是移光标，抢走就没法编辑了。
   * ② 大图查看器（ImageViewer）打开时它自己有键盘处理，这里必须让位，
   *    否则一次按键会把底下那张也翻掉，关掉查看器后位置莫名其妙变了。
   * ③ 带修饰键（⌘/Ctrl/Alt/Shift）的组合不接管，那是浏览器/系统的快捷键。
   * 另外只在本页真正处于"详情可见"状态时响应：弹窗态要求 isOpen，
   * 整页态没有弹窗覆盖，两者任一成立即可。
   */
  const isEditableTarget = (el) => {
    if (!el) return false;
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    return Boolean(el.isContentEditable);
  };

  const handleDetailKeydown = (event) => {
    if (event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (isEditableTarget(event.target)) return;
    if (isDetailImageViewerOpen.value) return;
    if (detailImages.value.length <= 1) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      showPrevDetailImage();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      showNextDetailImage();
    }
  };

  const markDetailImageLoaded = (key = detailImageKey.value) => {
    const safeKey = String(key || '').trim();
    if (!safeKey) return;
    loadedDetailImageKeys.value = new Set([...loadedDetailImageKeys.value, safeKey]);
  };

  const isDetailImageLoaded = (key = detailImageKey.value) =>
    loadedDetailImageKeys.value.has(String(key || '').trim());

  const markDetailImageFailed = (key = detailImageKey.value) => {
    const safeKey = String(key || '').trim();
    if (!safeKey) return;
    failedDetailImageKeys.value = new Set([...failedDetailImageKeys.value, safeKey]);
    logger.warn('post-detail', '图片加载失败:', { key: safeKey });
  };

  const isDetailImageFailed = (key = detailImageKey.value) =>
    failedDetailImageKeys.value.has(String(key || '').trim());

  return {
    detailImages,
    currentDetailImage,
    detailImageKey,
    hasMultipleDetailImages,
    detailImageIndex,
    isDetailImageViewerOpen,
    currentMediaRatio,
    captureMediaRatio,
    goToDetailImage,
    showPrevDetailImage,
    showNextDetailImage,
    openDetailImageViewer,
    closeDetailImageViewer,
    handleDetailKeydown,
    markDetailImageLoaded,
    isDetailImageLoaded,
    markDetailImageFailed,
    isDetailImageFailed,
  };
}
