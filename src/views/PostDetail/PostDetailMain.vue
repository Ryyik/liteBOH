<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { storeToRefs } from 'pinia';
import { getImageUrl } from '@/utils/asset-helper.js';
import {
  animateMorph,
  canMorph,
  clearOrigin,
  insetFromRect,
  insetOpen,
  peekOrigin,
} from '@/utils/motion-origin.js';
import EmptyState from '@/components/ui/EmptyState.vue';
import { motionEase, motionMs, motionNum } from '@/utils/motion.js';
import { triggerCatBurst } from '@/composables/useHomeCatBurst.js';
import { playCollapseMorph } from '@/utils/morph-layer.js';
import { mountPageSnapshot } from '@/utils/page-snapshot.js';
import { markDetailReturning } from '@/utils/detail-return-flag.js';
import { resolveFrameForAuthor } from '@/composables/useAvatarFrame.js';
import { Image as ImageIcon } from 'lucide-vue-next';
import UserCenterPageHeader from '../../components/UserCenterPageHeader.vue';
import UserCenterBackButton from '../../components/UserCenterBackButton.vue';
import GlassSurface from '@/components/liquid-glass/GlassSurface.vue';
import PostDetailComments from './components/PostDetailComments.vue';
import PostDetailActionBar from './components/PostDetailActionBar.vue';
import BohImageLightbox from '@/components/ui/BohImageLightbox.vue';
import PostComposer from '../Forum/components/PostComposer.vue';
import {
  toggleLike,
  reportPost,
  deletePost,
  getPostEngagementStats,
} from '../../utils/api/forum-api.js';
import { FORUM_TAG_OPTIONS } from '../Forum/forum-config.js';
import { formatSmartTime } from '../../utils/time.js';
import { logger } from '@/utils/logger.js';
// 展示口径的标题/正文（单源；别名保持调用点不变）
import {
  extractDisplayPostBody as extractPostBody,
  extractDisplayPostTitle as extractPostTitle,
} from '@/utils/forum-post-format.js';
import ReportPostModal from '@/components/forum/ReportPostModal.vue';
import CardActionsMenu from '@/components/forum/CardActionsMenu.vue';
import PostRichText from '@/components/forum/PostRichText.vue';
import CommonAlertModal from '../../components/CommonAlertModal.vue';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import {
  AI_CHAT_PATH,
  AI_CHAT_POST_SOURCE,
  getForumReturnKeyFromQuery,
  isSafePostDetailHistoryReturn,
  isSafePostDetailProfileUsername,
} from '@/utils/forum-return-state.js';
import { clearForumFeedSnapshots } from '@/utils/forum-feed-cache.js';
import { onForumPortraitComposerChange } from '@/utils/forum-viewport.js';
import { getHomeCatAsset } from '@/utils/home-cat-theme.js';
import { useThemePreference } from '@/composables/useThemePreference.js';
import { isOfficialForumPost } from '@/utils/forum-helpers.js';
import { useUserTier } from '@/composables/useUserTier.js';
import { usePostDetailEditor } from '@/composables/usePostDetailEditor.js';
import { usePostDetailComments } from '@/composables/usePostDetailComments.js';
import { usePostDetailData } from '@/composables/usePostDetailData.js';
import { usePostDetailReply } from '@/composables/usePostDetailReply.js';
import { usePostDetailMedia } from '@/composables/usePostDetailMedia.js';
import { imagePostLimitFor } from '@/utils/subscription-benefits.js';
import { isFollowing, followUser, unfollowUser } from '../../utils/api/profile-api.js';
import { isNarrowDetailViewport, onNarrowDetailChange } from '@/utils/forum-viewport.js';
import {
  claimLoginIntent,
  isAuthExpiredLikeError,
  LOGIN_INTENT_EVENT,
  rememberLoginIntent,
} from '@/utils/login-intent.js';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const { isLoggedIn, showLoginModal } = storeToRefs(authStore);
const { userInfo } = authStore;

// 弹窗模式（横屏）：宿主 PostDetailModal 传入帖子 id；整页模式仍取路由参数。
const props = defineProps({
  postIdOverride: { type: [String, Number], default: '' },
  modalMode: { type: Boolean, default: false },
  /** 打开即编辑（2026-11-05）：横屏弹窗由 usePostDetailModal 的 initialEdit 传入，
   *  竖屏整页由路由 `?edit=1` 传入 —— 两条入口最终都落到同一个 startEditPost()。 */
  initialEdit: { type: Boolean, default: false },
});
const emit = defineEmits(['close', 'open-post', 'media-ratio']);

const postId = computed(() => String(props.postIdOverride || route.params.id || ''));

// ✨ 移除：emit定义（改为全局事件）
// const emit = defineEmits(['island-message']);

const post = ref(null);

/* 媒体列（图集索引 / 比例上报 / 大图查看 / 方向键）收口在 composable。 */
const {
  detailImages,
  currentDetailImage,
  detailImageKey,
  hasMultipleDetailImages,
  detailImageIndex,
  isDetailImageViewerOpen,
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
} = usePostDetailMedia({
  post,
  isModalMode: () => props.modalMode,
  emit,
});
// 官方镜像卡（新闻/活动）回源正文：posts.content 只存【标题】+摘要，
// 完整原文在 news.content（富文本）/ activities.description（纯文本段落）
const officialContent = ref({ type: '', html: '', paragraphs: [] });
// 转发帖引用的原帖（repost_of_post_id 回源），渲染引用框
const quotedPost = ref(null);
// 官方卡（新闻/活动镜像）：作者「方块之家」无账号，头像用站点 logo
// 官方卡判定走 forum-helpers 唯一真源（plans/051 批 2 抽出）
const isOfficialCard = computed(() => isOfficialForumPost(post.value));
const authorAvatarSrc = computed(() =>
  isOfficialCard.value && !post.value?.author_avatar_url
    ? getImageUrl('favicon.webp', { silent: true })
    : post.value?.author_avatar_url || '',
);
const authorFrame = computed(() =>
  isOfficialCard.value
    ? null
    : resolveFrameForAuthor(post.value?.author_avatar_frame_url, post.value?.author_id),
);
const isLoading = ref(true);

/* ── 入场形变：从列表卡片长成详情（plans/035 §L2 / §16）──────────────
   为什么是「容器形变 + 内容淡入」而不是纯 FLIP：详情取数是异步的，
   首帧只有骨架；等数据到了再算终态矩形，才能保证起点落在卡片上。
   形变期间内容 opacity 从 0 起（offset 0.45 到 1）—— 非等比缩放下文字
   会被拉伸，但那几帧它本来就看不见。

   ⚠️ 形变目标是 `.detail-container`，**绝不能**包到 `.post-detail-page` 上：
   页根里的底栏是 `position: fixed`，祖先一旦带 transform，包含块就被换成
   那个祖先（规范行为），底栏会被一起缩放、推飞。这是仓库里踩过的坑。
   返程（playCollapseMorph）克隆的也是同一个盒子，进出两边同一口径。 */
/* 入场形变的目标：骨架屏与正文的共同祖先（见 playDetailEntryMorph 的注释）。
   它不含 fixed 后代，所以带 transform 不会换掉底栏的包含块；返程收缩克隆的
   也是它 —— 进出必须同一个盒子，否则会出现「进去从 y=0 张开、出来只从 y=80 收起」。 */
const detailContainerRef = ref(null);
/* 入口那张卡的矩形，留给返程用（plans/035 §L3）。
   `clearOrigin` 会把 map 里的条目删掉（避免被下一次导航复用），所以这里必须留一份，
   否则返回时「回哪去」这件事就没了依据。 */
let entryOriginRect = null;

/* ── 入场形变：从列表卡片「推开」成整页（plans/035 §L4 P2 / §16）─────────
   ⚠️ 形变**必须发生在导航那一刻**，不能等数据。旧实现挂在 `watch(isLoading)`
   上，顺序变成「骨架屏整页闪一下 → 数据到了才演形变」，观感就是
   「一闪而过，然后内容才出来」，完全不符合「从列表弹出」。

   现在形变目标是 `.detail-container`（骨架屏与正文都在它里面），所以：
     t=0    卡片位置的一扇窗口开始张开
     ~160ms 骨架屏在已经张开的窗口里淡入（用户看到的顺序：界面 → 骨架屏）
     数据到达 正文在窗口里淡入，**不再演第二次形变**

   ⚠️ 只能挂 `.detail-container`，不能挂 `.post-detail-page`：底栏
   `.pd-actionbar--page` 是页根的兄弟节点且 `position: fixed`，祖先一旦带
   transform，包含块会被换掉（仓库踩过的事故）。`.detail-container` 里没有
   fixed 后代，安全。

   ⚠️ 2026-10-31 改口径：**不再是 FLIP 矩形变形**。旧做法把卡片 370×104 直接
   缩放到 390×800（sx≈0.95 / sy≈0.13），动画中途是一块被纵向拉长七倍的矩形，
   观感是「橡皮筋扯长」而不是「从这一格打开」。现在改成两层：
     · 窗口：`clip-path: inset()` 从卡片矩形长到全屏 —— 内容**全程不缩放**；
     · 纵深：内容从 `--morph-depth`(1.12) 收回到 1，以卡片中心为原点。
   窗口面积连续变化，不存在旧版「几何跑完内容还没亮」的时钟错位，
   所以时长可以按标准档（460ms）给，不必再为「一闪而过」退回慢速档。 */
const playDetailEntryMorph = async () => {
  // 弹窗态由 PostDetailModal 对**面板**做形变；这里再动就是两层形变
  if (props.modalMode) return;
  const el = detailContainerRef.value;
  if (!el || !canMorph()) return;
  const key = `post-detail:${postId.value}`;
  const source = peekOrigin(key);
  if (!source) return;
  clearOrigin(key);
  entryOriginRect = { ...source };
  /* ⚠️ 这里**不许**再插 `await nextTick()`（2026-10-31 三次报障）：
     插了以后「挂载 → 首帧绘制」之间没有任何裁剪，实测 open-150 那一帧是
     **全屏大小的骨架**（整页未裁、也没有窗口和投影），读起来就是闪一下。
     onMounted 里 DOM 已插入，`getBoundingClientRect` 直接可量（一次同步回流，
     代价远小于闪一帧）。函数体在第一个 `await` 之前全部同步执行。 */
  const box = el.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const target = { left: box.left, top: box.top, width: box.width, height: box.height };
  const win = insetFromRect(source, target, { radius: source.radius || 16 });
  // 卡片已经盖满目标（同尺寸 / 无位移）就没必要演一遍，否则是一次无意义的「抽搐」
  if (!win) return;

  const duration = motionMs('--motion-morph-in', 620);
  const easing = motionEase('--ease-morph');
  const depth = motionNum('--morph-depth', 1.12);
  // `detailPageRoot` 在下方声明（第 238 行左右），这里只在 onMounted 之后才被调用，
  // 早已初始化完成 —— 不是 TDZ 隐患，但别把它挪到模块顶层同步执行。
  const rootEl = detailPageRoot.value;

  /* 先把「窗口」定住，再谈动画：clipPath 与 veil 必须在**同一帧**落 DOM，
     否则第一帧看到的是全尺寸页面。 */
  rootEl?.classList.add('is-morph-veil');
  el.style.clipPath = win.value;

  /* 纵深挂在 `.detail-content`（`.detail-container` 的唯一子元素）上。
     原点取**卡片中心**（相对 content 的坐标系）：用默认的 50% 50% 会让放大
     从页面中心发散，跟「从这一格推开」的方向正好相反。 */
  const inner = el.firstElementChild;
  const ox = source.left + source.width / 2 - box.left;
  const oy = source.top + source.height / 2 - box.top;
  if (inner && depth > 1.001) {
    const origin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
    void animateMorph(
      inner,
      [
        { transform: `scale(${depth.toFixed(3)})`, transformOrigin: origin },
        { transform: 'scale(1)', transformOrigin: origin },
      ],
      { duration, easing },
    );
  }

  /* 窗口要**看得见**，不能是一块白底上的白窗口（2026-10-31 修「打开闪屏」）：
     `is-morph-veil` 只在这一段存在：页根铺一层极淡压暗 + 给 `.detail-container`
     垫页底/投影，于是「一小扇详情窗口在放大」这一步才有边界可看
     （CSS 见 style.scoped.css 末尾）。veil 与 clipPath 已在上面同步落好了。 */
  try {
    await animateMorph(el, [{ clipPath: win.value }, { clipPath: insetOpen(0) }], {
      duration,
      easing,
    });
  } finally {
    el.style.clipPath = '';
    /* ⚠️ 只摘 veil，**绝不能**连 `is-morph-entry` 一起摘：`animation` 规则被移除
       又加回来时动画会从 0 重新创建，摘掉那一刻整页会再淡入一次 —— 这正是
       「还是会有那种页面被重新挂载一样的闪」（2026-10-31 二次报障）。 */
    rootEl?.classList.remove('is-morph-veil');
  }
};

const isReplySubmitting = ref(false);
const isLikeSubmitting = ref(false);
const isReportSubmitting = ref(false);
const isLikePulsing = ref(false);
const isShareCopied = ref(false);
// 弹窗模式（小红书式布局）：作者关注态 + 底部操作栏输入框引用
const isFollowingAuthor = ref(false);
const isFollowSubmitting = ref(false);
// 底部评论输入框（弹窗形态与整页 fixed 底栏共用同一个 ref：两者互斥，同时只有一个在 DOM 里）。
// 2026-10-01：由单行 `<input>` 改为自动增高 `<textarea>` —— 详情页是全站唯一还能写多行
// 评论的地方，单行框会把换行吃掉。高度真源 = CSS 的 max-height，见 modal-layout.css。
/* 回复框换成 contenteditable（表情要画在字中间）：高度随内容自然增长，
   不再需要 useAutoGrowTextarea 的 inline px 与「失焦还原高度」。 */
const modalReplyField = ref(null);
const detailPageRoot = ref(null);
// 窄屏（≤1024）：竖屏 Threads 式排版（身份条/媒体贴边/底栏横排）
const isNarrowDetail = ref(isNarrowDetailViewport());
let narrowDetailOff = null;
const { currentTheme, isHomeCatActive } = useThemePreference();
const isAnniversaryMcTheme = computed(() => currentTheme.value === 'anniversary-mc');
let likePulseTimer = null;
let shareCopiedTimer = null;

// 编辑态（状态 / 图片队列 / 保存链路）见 composables/usePostDetailEditor.js
/**
 * 竖屏「聚焦即展开」：底栏回复框被点击聚焦后，展开成舒适的多行输入视图
 * （输入框独占一行 + 抬高最小高度 + 点赞/评论/分享组让位），发送成功后还原。
 * 判据用 isEditPortrait（= isForumPortraitComposer，竖屏 ≤1024px）⇒ 桌面/横屏不受影响；
 * CSS 侧不再写第二份媒体查询，只消费 `.pd-actionbar.is-expanded`。
 */
let releaseEditPortraitWatch = null;
const isReportModalOpen = ref(false);
// 原因清单与表单 UI 已收敛到 src/components/forum/ReportPostModal.vue（plans/051 批 2）

const { fetchUserTier, getNicknameClass } = useUserTier();
/* 编辑帖子时的图片上限也按档（2026-12-03，plans/047）：
   之前这里读死常量 6，付费用户在详情页编辑时会被卡在 6 张。 */
const editImageLimit = ref(imagePostLimitFor('free'));
watch(
  () => userInfo?.id,
  async (id) => {
    const tier = id ? await fetchUserTier(id) : 'free';
    editImageLimit.value = imagePostLimitFor(tier);
  },
  { immediate: true },
);
const authorTierClass = ref('');
const authorTierCode = ref('');
watch(
  () => post.value?.author_id,
  async (id) => {
    if (id) {
      const tier = await fetchUserTier(id);
      authorTierClass.value = getNicknameClass(id);
      authorTierCode.value = tier;
    } else {
      authorTierClass.value = '';
      authorTierCode.value = '';
    }
  },
  { immediate: true },
);
const confirmMascotSrc = computed(() => {
  if (!confirmState.value.show) return '';
  const confirmText = String(confirmState.value.confirmText || '');
  const title = String(confirmState.value.title || '');
  return confirmText.includes('删除') || title.includes('删除') ? getHomeCatAsset('delete') : '';
});
const modalMascotSrc = computed(() => {
  if (!isHomeCatActive.value || !modalState.value.show) return '';
  if (modalState.value.type === 'success') return getHomeCatAsset('success');
  if (modalState.value.type === 'error' || modalState.value.type === 'warning')
    return getHomeCatAsset('failed');
  return getHomeCatAsset('decor');
});

/* 主楼点赞的猫反馈已改为「屏幕正中大图」（2026-11-30，见 composables/useHomeCatBurst.js），
   这里不再计算按钮旁的小图 src —— 保留注释是为了防止有人照旧实现一份内联弹层。 */

// 内容折叠相关
const isExpanded = ref(false);
const CONTENT_LIMIT = 500;
const toggleExpand = () => {
  isExpanded.value = !isExpanded.value;
};
/* 标题/正文提取：单源在 `@/utils/forum-post-format.js`（2026-10-30 P2-3 收口）。
   那是**展示口径**（宽松），与写库用的锚定契约 `splitForumPostContent` 故意不同。 */

const isContentLong = computed(() => {
  if (!post.value) return false;
  const bodyText = extractPostBody(post.value);
  return bodyText.length > CONTENT_LIMIT;
});

const displayContent = computed(() => {
  if (!post.value) return '';
  const bodyText = extractPostBody(post.value);
  if (!isContentLong.value || isExpanded.value) return bodyText;
  return bodyText.substring(0, CONTENT_LIMIT) + '...';
});
const postTitle = computed(() =>
  post.value?.post_kind === 'repost' && !String(post.value?.title || '').trim()
    ? '转发动态'
    : extractPostTitle(post.value),
);
// 被转发的原帖摘录（引用框用）
const quotedTitle = computed(() => {
  const q = quotedPost.value;
  if (!q) return '';
  return (
    String(q.title || '').trim() ||
    String(q.content || '')
      .trim()
      .match(/【(.*?)】/)?.[1] ||
    ''
  );
});
const quotedBody = computed(() => {
  const q = quotedPost.value;
  if (!q) return '';
  // 只显示真正的正文：纯标题原帖剥空后不回退标题（标题行已展示，避免同文重复）
  const raw = String(q.body || '').trim() || String(q.content || '').trim();
  const stripped = raw.replace(/【.*?】\n?/, '').trim();
  if (!stripped) return '';
  return stripped.length > 160 ? `${stripped.slice(0, 160)}…` : stripped;
});
const goToQuotedPost = () => {
  const id = quotedPost.value?.id;
  if (!id) return;
  // 弹窗模式：原位切换弹窗内容（replace 历史条目）；整页模式：路由跳转。
  if (props.modalMode) {
    emit('open-post', id);
    return;
  }
  router.push(`/forum/post/${id}`);
};
// 引用框随原帖作者订阅层级显示卡色
const quotedTierCode = ref('');
const quotedNickClass = ref('');
watch(
  () => quotedPost.value?.author_id,
  async (id) => {
    if (!id) {
      quotedTierCode.value = '';
      quotedNickClass.value = '';
      return;
    }
    const tier = await fetchUserTier(id);
    // 2026-11-24（plans/046）：plus 已并入 pro（fetchUserTier 已按归一表折过）
    quotedTierCode.value = ['pro', 'max', 'ultra'].includes(tier) ? tier : '';
    quotedNickClass.value = getNicknameClass(id);
  },
  { immediate: true },
);
const canManagePost = computed(() =>
  Boolean(
    isLoggedIn.value &&
    post.value &&
    (String(post.value.author_id || '') === String(userInfo.id || '') || userInfo.role === 'admin'),
  ),
);
const canReportPost = computed(() =>
  Boolean(
    post.value &&
    (!isLoggedIn.value || String(post.value.author_id || '') !== String(userInfo.id || '')),
  ),
);
const shouldShowPostMenu = computed(() =>
  Boolean(post.value && (canManagePost.value || canReportPost.value)),
);
const triggerLikePulse = () => {
  isLikePulsing.value = true;
  if (likePulseTimer) clearTimeout(likePulseTimer);
  likePulseTimer = setTimeout(() => {
    isLikePulsing.value = false;
    likePulseTimer = null;
  }, 1900);
};

const showShareCopiedState = () => {
  isShareCopied.value = true;
  if (shareCopiedTimer) clearTimeout(shareCopiedTimer);
  shareCopiedTimer = setTimeout(() => {
    isShareCopied.value = false;
    shareCopiedTimer = null;
  }, 1500);
};

const closePostMenu = () => {
  // 菜单开合由 CardActionsMenu（GlassActionsMenu 内核）自管；保留空实现，
  // 供删除/举报/编辑等动作后的统一收口调用点继续使用。
};

/** 帖子「⋯」菜单唯一真源（弹窗与整页共用）：动作 → key 映射在 handlePostMenuSelect。 */
const postMenuItems = computed(() => {
  const items = [{ key: 'share', label: isShareCopied.value ? '已复制' : '分享' }];
  if (canManagePost.value) {
    items.push({ key: 'edit', label: '编辑' }, { key: 'delete', label: '删除', danger: true });
  }
  if (canReportPost.value) {
    items.push({
      key: 'report',
      label: isReportSubmitting.value ? '提交中' : '举报',
      disabled: isReportSubmitting.value,
    });
  }
  return items;
});

const handlePostMenuSelect = (key) => {
  if (key === 'share') void sharePost();
  else if (key === 'edit') startEditPost();
  else if (key === 'delete') handleDeletePost();
  else if (key === 'report') handleReportPost();
};

/** CommentThread 的全部入参/事件单源：弹窗与整页两处渲染共用，避免 50+ 条绑定各写一遍。 */
/** 动作条 props/事件单源：弹窗与整页共用一份绑定。 */
const actionBarBindings = computed(() => ({
  isLoggedIn: isLoggedIn.value,
  isReplySubmitting: isReplySubmitting.value,
  replyStickerAtLimit: replyStickerAtLimit.value,
  replyContent: replyContent.value,
  replyToUser: replyToUser.value,
  replyCooldownSeconds: replyCooldownSeconds.value,
  isLikeSubmitting: isLikeSubmitting.value,
  isLiked: Boolean(post.value?.isLiked),
  likeCount: post.value?.like_count ?? 0,
  commentCount: post.value?.comment_count ?? 0,
  isExpanded: isReplyExpanded.value,
  'onUpdate:replyContent': (value) => {
    replyContent.value = value;
  },
  onEnter: onModalReplyEnter,
  onFocus: focusModalReply,
  onBlur: handleReplyFieldBlur,
  onRequestLogin: () => {
    showLoginModal.value = true;
  },
  onSubmit: submitReply,
  onToggleLike: handleToggleLike,
  onCommentFocus: handleModalCommentClick,
}));

const commentThreadBindings = computed(() => ({
  hideComposer: true,
  comments: topComments.value,
  isLoading: isTopCommentsLoading.value,
  error: topCommentsError.value,
  hasMore: hasMoreTopComments.value,
  isLoggedIn: isLoggedIn.value,
  currentUserId: userInfo.id,
  currentUserRole: userInfo.role,
  postAuthorId: post.value?.author_id,
  postCommentCount: post.value?.comment_count,
  isHomeCatActive: isHomeCatActive.value,
  activeReplyId: activeReplyId.value,
  replyToUser: replyToUser.value,
  activeReplyQuote: activeReplyQuote.value,
  replyContent: replyContent.value,
  isReplySubmitting: isReplySubmitting.value,
  replyCooldownSeconds: replyCooldownSeconds.value,
  replySubmitLabel: replySubmitLabel.value,
  childRepliesMap: childRepliesMap.value,
  highlightedCommentId: highlightedCommentId.value,
  onReply: ({ targetId, username, content, rootAuthorUsername }) =>
    toggleReplyInput(targetId, username, content, rootAuthorUsername),
  onSubmitReply: submitReply,
  onCancelReply: () => {
    activeReplyId.value = null;
    replyToUser.value = null;
    activeReplyQuote.value = '';
    replyContent.value = '';
  },
  'onUpdate:replyContent': (value) => {
    replyContent.value = value;
  },
  onLoadMoreComments: () => loadTopComments({ reset: false }),
  onRetry: () => loadTopComments({ reset: true }),
  onToggleChildReplies: toggleChildReplies,
  onLoadChildReplies: ({ parentId, options }) => loadChildReplies(parentId, options),
  onDeleteComment: ({ comment, parentId }) => handleDeleteComment(comment, parentId),
  onGoToProfile: goToProfile,
  onToggleCommentLike: handleToggleCommentLike,
}));

// 弹窗状态
const modalState = ref({
  show: false,
  type: 'success',
  title: '',
  message: '',
});
const confirmState = ref({
  show: false,
  title: '',
  message: '',
  confirmText: '确定',
  cancelText: '取消',
  resolve: null,
});

const showModal = (type, title, message) => {
  modalState.value = { show: true, type, title, message };
};

const closeConfirm = (confirmed = false) => {
  const resolver = confirmState.value.resolve;
  confirmState.value = {
    show: false,
    title: '',
    message: '',
    confirmText: '确定',
    cancelText: '取消',
    resolve: null,
  };
  if (typeof resolver === 'function') {
    resolver(Boolean(confirmed));
  }
};

const requestConfirm = ({ title, message, confirmText = '确定', cancelText = '取消' }) =>
  new Promise((resolve) => {
    confirmState.value = {
      show: true,
      title,
      message,
      confirmText,
      cancelText,
      resolve,
    };
  });

const goToProfile = (usernameVal) => {
  const safeUsername = String(usernameVal || '').trim();
  if (!safeUsername) return;
  // 弹窗模式：先关弹窗（不消费历史条目，后退落整页详情兜底），再跳主页。
  if (props.modalMode) {
    emit('close', { restoreHistory: false });
  }
  router.push(`/profile/${encodeURIComponent(safeUsername)}?from=post-detail`);
};

// ─── 弹窗模式（小红书式布局）：媒体区条件 + 作者关注 ───
// 只认正文图（forum_post_images）：cover fallback 不撑起媒体列，
// 否则「无正文图但有封面字段」的帖会出现空白媒体列（用户视角的无图帖应单栏全宽）
const hasMedia = computed(() => detailImages.value.some((image) => !image?.isCoverFallback));

const canFollowAuthor = computed(() =>
  Boolean(
    (props.modalMode || isNarrowDetail.value) &&
    isLoggedIn.value &&
    !isOfficialCard.value &&
    post.value?.author_id &&
    String(post.value.author_id) !== String(userInfo.id || ''),
  ),
);

const refreshFollowState = async () => {
  if (!canFollowAuthor.value) {
    isFollowingAuthor.value = false;
    return;
  }
  const result = await isFollowing(userInfo.id, post.value.author_id);
  isFollowingAuthor.value = Boolean(result?.data);
};

const requestLogin = (intent) => {
  rememberLoginIntent(intent);
  showLoginModal.value = true;
};

const handleFollowToggle = async () => {
  if (!isLoggedIn.value) {
    requestLogin({ type: 'follow', postId: post.value?.id, authorId: post.value?.author_id });
    return;
  }
  if (!canFollowAuthor.value || isFollowSubmitting.value) return;
  isFollowSubmitting.value = true;
  try {
    const authorId = post.value.author_id;
    const wasFollowing = isFollowingAuthor.value;
    const result = wasFollowing
      ? await unfollowUser(userInfo.id, authorId)
      : await followUser(userInfo.id, authorId);
    if (!result?.ok) {
      showModal('error', '操作失败', result?.error?.message || '请稍后重试');
      return;
    }
    isFollowingAuthor.value = !wasFollowing;
  } catch (error) {
    logger.error('post-detail', '关注操作失败:', error);
    showModal('error', '操作失败', '请稍后重试');
  } finally {
    isFollowSubmitting.value = false;
  }
};

watch(
  () => ({ modal: props.modalMode, author: post.value?.author_id }),
  () => {
    void refreshFollowState();
  },
);

// 底部操作栏作为回复输入唯一入口：聚焦即视为主帖回复（弹窗与整页共用）
const focusModalReply = () => {
  if (!modalReplyField.value) return;
  if (isLoggedIn.value && !activeReplyId.value) {
    activeReplyId.value = post.value?.id || null;
  }
  // 竖屏：聚焦即展开（桌面/横屏保持单行紧凑态）
  if (isEditPortrait.value) isReplyExpanded.value = true;
  nextTick(() => {
    modalReplyField.value?.focus?.();
  });
};

// 整页 fixed 底栏的键盘适配：键盘弹出时以 --pd-dock-inset 抬升到底部可视区上沿（iOS Safari 必需）
// ⚠️ 这是「连续跟随视觉视口」的 dock 语义（无阈值、resize+scroll 逐帧贴上沿），
// 与 composables/useKeyboardInset.js 的「阈值化 --kb-inset（容器收缩类修复）」语义不同，勿互相替代。
let dockViewportHandler = null;
const updatePageDockInset = () => {
  if (props.modalMode) return;
  const rootEl = detailPageRoot.value;
  const vv = window.visualViewport;
  if (!rootEl || !vv) return;
  const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  rootEl.style.setProperty('--pd-dock-inset', `${inset}px`);
};

const handleModalCommentClick = () => {
  // 评论按钮：聚焦底栏输入框；若正在回复某条评论则保留上下文
  focusModalReply();
};

// 底栏输入框回车提交（IME 组合中的回车不触发；Shift+Enter 换行）
// 输入框 2026-10-01 起是多行 textarea，所以「Enter = 发送」这条约定必须由这里兜住：
// 不拦的话浏览器默认行为是在框内插一个换行，用户以为发出去了其实没发。
/** 组件的 `@enter` 已经过滤掉 IME 组合中的回车与 Shift+Enter，这里只管发。 */
const onModalReplyEnter = () => {
  submitReply();
};

// 输入完成自动收回：内容已被清空（发送成功 / 取消回复）时把高度还原成单行。
// 有内容时不收 —— 把用户刚写完的多行文字藏起来是坏行为。
const handleReplyFieldBlur = () => {
  if (String(replyContent.value || '').trim()) return;
  // 空态失焦 = 用户点开又没写（或刚发送完）⇒ 收回展开态（高度自己会缩）
  isReplyExpanded.value = false;
};

const emitProfileSync = ({ userId, username, reason }) => {
  window.dispatchEvent(
    new CustomEvent('boh_profile_sync', {
      detail: {
        userId: userId || null,
        username: username || null,
        reason: reason || 'forum_update',
        at: Date.now(),
      },
    }),
  );
};

const formatDate = formatSmartTime;

const getCurrentUserId = () => (isLoggedIn.value ? userInfo.id : null);

const dispatchPostUpdated = () => {
  if (!post.value?.id) return;
  window.dispatchEvent(
    new CustomEvent('boh:forum-post-updated', {
      detail: { postId: post.value.id, post: post.value },
    }),
  );
};

const refreshPostStats = async () => {
  if (!post.value?.id) return;
  const statsRes = await getPostEngagementStats(post.value.id);
  if (statsRes.ok) {
    post.value.comment_count = Number(statsRes.data?.commentCount || 0);
    post.value.like_count = Number(statsRes.data?.likeCount || 0);
    // 弹窗模式下列表原地挂载，靠事件同步卡片计数
    dispatchPostUpdated();
  }
};

/* 评论区（顶层分页 / 楼中楼 / 点赞 / 深链定位）收口在 composable；绑定名保持不变。 */
const {
  topComments,
  hasMoreTopComments,
  isTopCommentsLoading,
  topCommentsError,
  childRepliesMap,
  highlightedCommentId,
  commentSortMode,
  TOP_LEVEL_PAGE_SIZE,
  resetCommentState,
  handleToggleCommentLike,
  applyTopLevelComments,
  loadTopComments,
  loadChildReplies,
  toggleChildReplies,
  patchChildReplyState,
  handleCommentDeepLink,
  handleDeleteComment,
} = usePostDetailComments({
  post,
  isLoggedIn,
  showLoginModal,
  userInfo,
  getCurrentUserId,
  isModalMode: () => props.modalMode,
  route,
  requestConfirm,
  showModal,
  emitProfileSync,
  refreshPostStats,
});

/* 回复输入（锚点 / @ 预填 / 冷却 / 发送）收口在 composable；绑定名保持不变。 */
const {
  replyContent,
  replyStickerAtLimit,
  activeReplyId,
  replyToUser,
  activeReplyQuote,
  replyCooldownSeconds,
  replySubmitLabel,
  isReplyExpanded,
  toggleReplyInput,
  submitReply,
  resetReplyState,
  disposeCooldown,
} = usePostDetailReply({
  post,
  isLoggedIn,
  requestLogin,
  isModalMode: () => props.modalMode,
  focusModalReply,
  userInfo,
  showModal,
  isReplySubmitting,
  patchChildReplyState,
  loadChildReplies,
  loadTopComments,
  refreshPostStats,
  emitProfileSync,
});

/* 编辑态（状态 / 图片队列 / 保存链路）收口在 composable；模板绑定名保持不变。 */
const {
  isEditingPost,
  editNewPost,
  editSelectedPostTag,
  editPostImages,
  isEditSubmitting,
  isEditUploadingPostImage,
  editImageUploadStatus,
  isEditPortrait,
  startEditPost,
  resetEditState,
  cancelEditPost,
  handleEditImageSelection,
  handleEditRemoveImage,
  handleEditImageEdited,
  handleEditReorderImage,
  handleEditClearImages,
  submitEditPost,
} = usePostDetailEditor({
  post,
  detailImages,
  canManagePost,
  initialEdit: () => props.initialEdit,
  editImageLimit,
  route,
  router,
  userInfo,
  showModal,
  requestConfirm,
  closePostMenu,
  // fetchPostDetail 在下方才由 usePostDetailData 提供：箭头延迟求值，避免 TDZ
  fetchPostDetail: (...args) => fetchPostDetail(...args),
  emitProfileSync,
  clearForumFeedSnapshots,
  dispatchPostUpdated,
});

/* 取数（帖子主体 / 图片 / 点赞 / 评论预取 / 官方卡回源）收口在 composable。 */
const { fetchPostDetail } = usePostDetailData({
  postId,
  post,
  officialContent,
  quotedPost,
  isLoading,
  detailImageIndex,
  isLoggedIn,
  userInfo,
  getCurrentUserId,
  commentSortMode,
  TOP_LEVEL_PAGE_SIZE,
  resetCommentState,
  applyTopLevelComments,
  loadTopComments,
  topCommentsError,
  handleCommentDeepLink,
  // handleLoginIntent 在本行之后才声明：用箭头延迟求值，避免 TDZ
  handleLoginIntent: (...args) => handleLoginIntent(...args),
});

const handleLoginIntent = (event) => {
  const intent = event?.detail;
  if (
    !isLoggedIn.value ||
    !intent?.id ||
    !post.value ||
    String(intent.postId) !== String(post.value.id)
  ) {
    return;
  }
  if (!claimLoginIntent(intent.id)) return;
  if (intent.type === 'like') void handleToggleLike();
  else if (intent.type === 'follow') void handleFollowToggle();
  else if (intent.type === 'reply') toggleReplyInput(post.value.id);
};

onMounted(() => {
  window.addEventListener(LOGIN_INTENT_EVENT, handleLoginIntent);
  /* 页根的 `pd-page-enter` 是 260ms 且 `fill: backwards`（从 opacity 0 起）——
     晚一帧再关就等于白闪一帧，所以这里**同步**挂 `is-morph-entry`，不等任何
     `nextTick`。没有入口矩形（深链 / 刷新直接进）就不挂，保留原有整页淡入。
     ⚠️ 这个类**永久不摘**，理由见 style.scoped.css 末尾那段注释。 */
  if (!props.modalMode) {
    const hasOrigin = Boolean(peekOrigin(`post-detail:${postId.value}`));
    if (hasOrigin) detailPageRoot.value?.classList.add('is-morph-entry');
  }
  /* 入场形变在**导航那一刻**起跑（不等数据），而且必须**同步**跑：
     函数体在第一个 `await` 之前会把 clipPath / veil 落到 DOM 上，
     晚一帧就等于把「全尺寸骨架」闪一下（实测 open-150 那一帧）。 */
  void playDetailEntryMorph();
  fetchPostDetail();
  releaseEditPortraitWatch = onForumPortraitComposerChange((matches) => {
    isEditPortrait.value = matches;
  });
  if (typeof window !== 'undefined' && window.visualViewport) {
    dockViewportHandler = updatePageDockInset;
    window.visualViewport.addEventListener('resize', dockViewportHandler);
    window.visualViewport.addEventListener('scroll', dockViewportHandler);
    updatePageDockInset();
  }
  narrowDetailOff = onNarrowDetailChange((matches) => {
    isNarrowDetail.value = matches;
  });
  isNarrowDetail.value = isNarrowDetailViewport();
  window.addEventListener('keydown', handleDetailKeydown);
});

/* ── 竖屏整页版**离场**过渡（2026-10-22） ─────────────────────────────
   进场上一条 CSS animation 已解决（元素插入即播，不依赖父级挂类）。
   离场是另一码事：Vue 卸载节点后元素就没了，CSS 无从播放，必须先把导航
   **推迟一帧再放行**。

   为什么不给 App.vue 加路由级 <Transition>：那里已有实测结论 ——
   过渡类名从未被加上（MutationObserver + rAF 两种独立探测一致），
   所以只能在本组件内部用导航守卫解决。

   机制：onBeforeRouteLeave 返回 Promise，等动画跑完再 resolve。
   · 覆盖全部退出路径：goBack 的 router.back()、两处 router.replace()，
     以及浏览器后退按钮 —— 它们都要过路由守卫，这是唯一收口点；
   · `let leaving = false` 防重入：守卫在 promise 期间若被再次触发
     （用户连点后退），必须直接放行，否则会形成等待自己的死锁；
   · 只在该组件是**整页版**（非弹窗）时启用 —— 弹窗由 .pd-modal-* 过渡负责，
     叠加会导致两套动画同时跑；
   · 留出 --pd-leave-ms 给 CSS 与 JS 共享时长，避免两处写死不一致；
   · prefers-reduced-motion 直接放行，不做无意义的等待。 */
/* 能承载「入口那张卡」的列表宿主路由名：首页 `/` 与用户中心 `/user-space`。
   返程收缩只对这两个目的地生效 —— 去引用帖（PostDetail）或作者主页（UserProfile）
   时没有卡片可落，照旧收缩会折到一个不存在的位置。 */
const LIST_ROUTE_NAMES = new Set(['Home', 'UserSpace']);

let leaving = false;
onBeforeRouteLeave((to) => {
  if (props.modalMode) return true; // 弹窗态：由 PostDetailModal 的过渡接管
  if (typeof window === 'undefined') return true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  if (leaving) return true; // 防重入：已在离场中，不要再等一轮

  const rootEl = detailPageRoot.value;
  if (!rootEl) return true;

  leaving = true;
  /* 返程收缩（plans/035 §L3）：此刻目标卡片还不存在（列表已被卸载、返回要重新挂载
     并还原滚动），所以只能把正文卡**克隆**出去收缩 —— 克隆在 body 下，页面卸载不影响它。
     与下面的整页淡出并行：页面壳（页头/底栏）淡掉，正文卡由克隆接住一路收成卡片。
     没有入口矩形（深链/刷新直接进的详情）就什么都不做，保持原有淡出。

     ⚠️ **只对「回列表」生效**。详情页不只往列表走：点引用帖会 push 另一条 PostDetail，
     点作者会去 UserProfile —— 那些目的地根本没有「入口那张卡」，照旧收缩就是
     「这一页折进了一个不存在的位置」。判据是目的路由是不是列表宿主（首页 / 用户中心）。 */
  if (entryOriginRect && LIST_ROUTE_NAMES.has(String(to?.name || ''))) {
    /* 克隆的**必须是 `.detail-container`**，与入场窗口的终点同一个盒子 ——
       入场是「这个盒子从卡片矩形张开」，返程是「这个盒子收回到卡片矩形」，
       两边同一口径才不会出现「进去时从 y=0 张开、出来时只从 y=80 收起」的错位。

       以前克隆的是正文卡 `.x-post-card`，它同时带 `.glass-panel`，在页面上靠
       `.post-detail-page .x-post-card { background: transparent; border-radius: 0 }`
       覆盖成「无底直角」；克隆挂到 body 下后祖先选择器不再命中，于是整块塌成
       白玻璃（rgba(255,255,255,.8) + 24px 圆角 + 阴影）—— 这就是用户看到的
       「返回时一块异常白色区块」。现在由 morph-layer 建一层页面根的样式上下文壳，
       并显式垫上页面底色，观感才回到「这一页被收进那一格」。 */
    const ghostSource = detailContainerRef.value;
    const pageBg = getComputedStyle(rootEl).backgroundColor;
    /* 先把「刚才那张列表」的快照铺到最底下（点击时就采好的，见 page-snapshot.js）：
       返回时列表是**重新挂载**的，实测 400ms 时 feed 里 0 张卡、1–2s 才换成真卡片。
       这段时间正好和收缩重叠，不盖就是「窗口在缩、背后一片白」。
       垫层会自己盯着真列表 —— 卡片一出现就摘掉，交接看不出来。 */
    mountPageSnapshot();
    if (ghostSource) {
      void playCollapseMorph(ghostSource, entryOriginRect, {
        duration: motionMs('--motion-morph-out', 360),
        context: rootEl,
        backdrop: pageBg,
      });
    }

    /* 返回列表期间，列表绝不能重播自己的入场动画（2026-10-31 修「关闭闪屏」）。
       病灶：列表组件是重新挂载的，`.post-card-v2` 每次都从 `opacity: 0` 播
       forumPostCardEnter（420ms + 最多 360ms 交错延迟），而这 300ms 正好是
       克隆窗口收缩、背后**应该**已经露出卡片的那段时间 —— 两者撞上就是「白底上
       一扇窗口在缩，缩完才闪出一批卡片」。
       做法：在 `<html>` 上挂一次性标记，列表侧 CSS 命中后跳过入场（见
       `Forum/styles/feed.css` 与 `UserSpace/styles/shell-community.css`）。
       ⚠️ **自摘时刻的起算点是「列表挂载」而不是这里**（原来是 900ms 硬定时器，
       实测会 re-seek 回动画中间帧 → 用户报的「列表整个像刷新了一样抖了一下」）。
       细节与实测数据见 `utils/detail-return-flag.js` 文件头。 */
    markDetailReturning();
  }
  rootEl.classList.add('is-page-leaving');
  return new Promise((resolve) => {
    const done = () => {
      rootEl.classList.remove('is-page-leaving');
      leaving = false;
      resolve(true);
    };
    // 兜底超时：即便 transitionend 因元素被隐藏/reduced-motion 等原因没触发，
    // 也绝不能把用户卡在详情页里（宁可动画不完整，也不能导航失效）。
    const timer = setTimeout(done, 320);
    rootEl.addEventListener(
      'animationend',
      () => {
        clearTimeout(timer);
        done();
      },
      { once: true },
    );
  });
});

onUnmounted(() => {
  window.removeEventListener(LOGIN_INTENT_EVENT, handleLoginIntent);
  window.removeEventListener('keydown', handleDetailKeydown);
  releaseEditPortraitWatch?.();
  releaseEditPortraitWatch = null;
  if (dockViewportHandler && window.visualViewport) {
    window.visualViewport.removeEventListener('resize', dockViewportHandler);
    window.visualViewport.removeEventListener('scroll', dockViewportHandler);
  }
  dockViewportHandler = null;
  if (narrowDetailOff) {
    narrowDetailOff();
    narrowDetailOff = null;
  }
  disposeCooldown();
  if (likePulseTimer) {
    clearTimeout(likePulseTimer);
    likePulseTimer = null;
  }
  if (shareCopiedTimer) {
    clearTimeout(shareCopiedTimer);
    shareCopiedTimer = null;
  }
  closeConfirm(false);
});

const resetDetailViewState = () => {
  post.value = null;
  officialContent.value = { type: '', html: '', paragraphs: [] };
  quotedPost.value = null;
  resetReplyState();
  isExpanded.value = false;
  isLikePulsing.value = false;
  isShareCopied.value = false;
  isDetailImageViewerOpen.value = false;
  closePostMenu();
  detailImageIndex.value = 0;
  resetCommentState();
  resetEditState();
};

// 激活帖子 id：整页模式跟路由参数，弹窗模式跟宿主传入的 override。
const activePostIdSource = computed(() =>
  props.modalMode ? props.postIdOverride : route.params.id,
);

watch(activePostIdSource, () => {
  resetDetailViewState();
  fetchPostDetail();
});

watch(
  () => detailImages.value.length,
  (total) => {
    if (detailImageIndex.value >= total) {
      detailImageIndex.value = Math.max(0, total - 1);
    }
  },
);

watch(
  () => route.query.comment,
  async () => {
    if (!post.value?.id || isLoading.value) return;
    await handleCommentDeepLink();
  },
);

const handleToggleLike = async () => {
  if (!isLoggedIn.value) {
    requestLogin({ type: 'like', postId: post.value?.id });
    return;
  }
  if (!post.value?.id) return;
  if (isLikeSubmitting.value) return;

  isLikeSubmitting.value = true;
  try {
    const { action, data, error } = await toggleLike(post.value.id, userInfo.id);

    if (error) {
      logger.error('post-detail', '点赞失败:', error);
      if (isAuthExpiredLikeError(error)) {
        requestLogin({ type: 'like', postId: post.value.id });
        return;
      }
      showModal('error', '点赞失败', `${error?.message || error || '请稍后重试'}，请重试`);
      return;
    }

    const nextIsLiked = typeof data?.isLiked === 'boolean' ? data.isLiked : action === 'liked';

    if (action === 'liked') {
      post.value.like_count = Number(data?.likeCount ?? Number(post.value.like_count || 0) + 1);
      post.value.isLiked = nextIsLiked;
    } else if (action === 'unliked') {
      post.value.like_count = Number.isFinite(Number(data?.likeCount))
        ? Number(data.likeCount)
        : Math.max(0, Number(post.value.like_count || 0) - 1);
      post.value.isLiked = nextIsLiked;
    }
    triggerLikePulse();
    // 小猫主题：只在「变成已赞」时居中放大一次，取消赞不弹
    if (action === 'liked') triggerCatBurst('like');

    emitProfileSync({
      userId: post.value.author_id,
      username: post.value.author_username,
      reason: action === 'liked' ? 'post_liked' : 'post_unliked',
    });
  } catch (error) {
    logger.error('post-detail', '点赞异常:', error);
  } finally {
    setTimeout(() => {
      isLikeSubmitting.value = false;
    }, 300);
  }
};

const handleDeletePost = async () => {
  closePostMenu();
  const confirmed = await requestConfirm({
    title: '删除帖子',
    message: '帖子和评论将一并删除，且无法恢复，确定继续吗？',
    confirmText: '删除',
  });
  if (!confirmed) return;

  try {
    const { success, error } = await deletePost(post.value.id, userInfo.id, userInfo.role);
    if (!success) {
      showModal('error', '删除失败', error || '请稍后重试');
      return;
    }

    emitProfileSync({
      userId: post.value.author_id,
      username: post.value.author_username,
      reason: 'post_deleted',
    });
    clearForumFeedSnapshots();
    window.dispatchEvent(
      new CustomEvent('boh:forum-post-deleted', {
        detail: { postId: post.value.id },
      }),
    );
    goBack();
  } catch (error) {
    logger.error('post-detail', '删除失败:', error);
    showModal('error', '删除失败', error?.message || '请稍后重试');
  }
};

const handleReportPost = async () => {
  closePostMenu();
  if (!isLoggedIn.value) {
    showLoginModal.value = true;
    return;
  }
  if (!post.value?.id || isReportSubmitting.value) return;
  if (String(post.value.author_id || '') === String(userInfo.id || '')) {
    showModal('warning', '无法举报', '不能举报自己的帖子');
    return;
  }

  isReportModalOpen.value = true;
};

const closeReportModal = () => {
  if (isReportSubmitting.value) return;
  isReportModalOpen.value = false;
};

// ReportPostModal 的 confirm 回调：表单状态在组件内，这里只收 { reason, detail }
const submitReportPost = async ({ reason: formReason, detail: formDetail } = {}) => {
  if (!post.value?.id || isReportSubmitting.value) return;
  const reason = String(formReason || 'other').trim() || 'other';
  const detail = String(formDetail || '').trim();

  isReportSubmitting.value = true;
  try {
    const result = await reportPost(post.value.id, reason, detail);
    if (!result.ok) {
      showModal('error', '举报失败', result.error?.message || '请稍后重试');
      return;
    }

    if (result.data?.limited) {
      isReportModalOpen.value = false;
      showModal(
        'success',
        '举报已提交',
        result.data?.message || '该帖子已因多人举报暂时设为仅作者可见',
      );
      // goBack 在弹窗模式下等价于关闭弹窗
      goBack();
      return;
    }

    isReportModalOpen.value = false;
    showModal('success', '举报已提交', result.data?.message || '感谢你的反馈，我们会继续核查');
  } catch (error) {
    showModal('error', '举报失败', error?.message || '请稍后重试');
  } finally {
    isReportSubmitting.value = false;
  }
};

const getQueryString = (value) => {
  if (Array.isArray(value)) {
    return String(value[0] || '').trim();
  }
  return String(value || '').trim();
};

const createForumHomeLocation = (query = {}) => ({
  path: '/user-space',
  query: {
    tab: 'community',
    ...query,
  },
});

const goBack = () => {
  // 弹窗模式：返回 = 关闭弹窗（宿主消费打开时压入的历史条目）
  if (props.modalMode) {
    emit('close', { restoreHistory: true });
    return;
  }
  const source = getQueryString(route.query.from);
  const returnKey = getForumReturnKeyFromQuery(
    route.query,
    source === 'forum' ? 'forum' : 'user-space',
  );
  const historyBack =
    typeof window !== 'undefined' ? getQueryString(window.history.state?.back) : '';

  if (isSafePostDetailHistoryReturn(historyBack, source)) {
    router.back();
    return;
  }

  if (source === 'user-space') {
    router.replace(
      createForumHomeLocation({
        tab: getQueryString(route.query.tab) || 'posts',
        restore: '1',
        returnKey,
      }),
    );
    return;
  }

  if (source === 'forum') {
    router.replace(
      createForumHomeLocation({
        restore: '1',
        returnKey,
      }),
    );
    return;
  }

  // 搜索页来路没有可用的站内 back（如刷新后直落详情）：回搜索页并带回关键词
  if (source === 'search') {
    const searchKeyword = getQueryString(route.query.q);
    router.replace(
      searchKeyword ? { path: '/search', query: { q: searchKeyword } } : { path: '/search' },
    );
    return;
  }

  // 消息中心来路没有可用的站内 back：回用户空间的消息页签
  if (source === 'messages') {
    router.replace({ path: '/user-space', query: { tab: 'messages' } });
    return;
  }

  if (source === 'profile') {
    const sourceUsername = getQueryString(route.query.username);
    if (isSafePostDetailProfileUsername(sourceUsername)) {
      const origin = getQueryString(route.query.origin);
      const url = origin
        ? `/profile/${encodeURIComponent(sourceUsername)}?from=${encodeURIComponent(origin)}`
        : `/profile/${encodeURIComponent(sourceUsername)}`;
      router.replace(url);
      return;
    }
    // username 缺失或为脏值（undefined / null / [object Object] …）时不能拼 /profile/undefined，
    // 落到下方安全兜底（论坛首页 / 用户空间社区页）
  }

  // AI 对话来路没有可用的站内 back（如刷新后直落详情）：回 AI 对话页
  if (source === AI_CHAT_POST_SOURCE) {
    router.replace({ path: AI_CHAT_PATH });
    return;
  }

  router.replace(createForumHomeLocation());
};

const sharePost = async () => {
  // 弹窗模式：pushState 已把地址栏同步为详情 URL，但仍显式构造，保证分享语义稳定
  const shareUrl =
    props.modalMode && post.value?.id
      ? `${window.location.origin}${window.location.pathname}#/forum/post/${post.value.id}`
      : window.location.href;
  const shareContent = `【${post.value.author_username}的帖子】${shareUrl}`;
  try {
    await navigator.clipboard.writeText(shareContent);
    showShareCopiedState();
    // 此路由没有公共顶部导航栏；保留事件供嵌入式宿主承接。
    window.dispatchEvent(
      new CustomEvent('boh_global_nav_status', {
        detail: {
          title: '分享链接已复制到剪贴板',
          icon: 'success',
          catSticker: 'success',
          actionLabel: '知道了',
          at: Date.now(),
        },
      }),
    );
  } catch (error) {
    logger.error('post-detail', '复制分享链接失败:', error);
    showModal('error', '复制失败', '当前环境不支持自动复制，请手动复制地址栏链接');
  }
};

// 评论排序 UI 已按 plans/051 拍板 4 移除：commentSortMode 恒为 'desc'（数据侧保留默认序）。
</script>

<template>
  <div
    ref="detailPageRoot"
    class="post-detail-page"
    :class="{ 'post-detail-page--modal': modalMode }"
    :data-theme="currentTheme"
    :data-anniversary-skin="isAnniversaryMcTheme ? 'active' : 'off'"
  >
    <!-- 整页页头：宽屏用通用页头；窄屏（竖屏 Threads 式）用作者身份条 -->
    <UserCenterPageHeader
      v-if="!modalMode && !isNarrowDetail"
      title="帖子详情"
      max-width="1400px"
      @back="goBack"
    />
    <div v-else-if="!modalMode" class="pd-author-bar">
      <UserCenterBackButton class="pd-author-bar-back" label="返回" @click="goBack" />
      <template v-if="post">
        <div
          class="pd-author-bar-identity"
          @click="isOfficialCard ? undefined : goToProfile(post.author_username)"
        >
          <GlassSurface material="clear" />
          <span class="boh-avatar-wrap pd-author-bar-avatar">
            <div class="author-avatar" :class="{ 'is-official': isOfficialCard }">
              <img
                v-if="authorAvatarSrc"
                :src="authorAvatarSrc"
                alt="作者头像"
                class="avatar-image"
                loading="lazy"
              />
              <span v-else>{{ post.author_username?.charAt(0)?.toUpperCase?.() || 'U' }}</span>
            </div>
            <span
              v-if="authorFrame"
              class="boh-avatar-frame"
              :style="{
                '--boh-avatar-frame-url': `url(${authorFrame.url})`,
                '--boh-avatar-frame-scale': String(authorFrame.scale),
              }"
              aria-hidden="true"
            ></span>
          </span>
          <span class="pd-author-bar-text">
            <span class="pd-author-bar-name" :class="authorTierClass">{{
              post.author_username
            }}</span>
            <!-- 窄屏内容区作者行被精简（.author-meta 隐藏），发帖时间只能在这里露头 -->
            <span class="pd-author-bar-time">{{ formatDate(post.created_at) }}</span>
            <span v-if="post.edited_at" class="pd-author-bar-edited"
              >已编辑 {{ formatDate(post.edited_at) }}</span
            >
          </span>
          <button
            v-if="canFollowAuthor"
            type="button"
            class="pd-author-bar-follow"
            :class="{ 'is-following': isFollowingAuthor }"
            :disabled="isFollowSubmitting"
            @click.stop="handleFollowToggle"
          >
            {{ isFollowingAuthor ? '已关注' : '关注' }}
          </button>
        </div>
        <!-- 帖子「⋯」：竖屏并进固定身份条（原来悬在媒体与标题之间，留下 40px 空洞） -->
        <div v-if="shouldShowPostMenu" class="post-menu-wrap pd-author-bar-menu" @click.stop>
          <CardActionsMenu
            :items="postMenuItems"
            aria-label="帖子操作"
            @select="handlePostMenuSelect"
          />
        </div>
      </template>
      <span v-else class="pd-author-bar-name pd-author-bar-name--loading">加载中…</span>
    </div>

    <div ref="detailContainerRef" class="detail-container">
      <main class="detail-content fade-in-up" style="animation-delay: 0.1s">
        <div v-if="isLoading" class="post-detail-skeleton" aria-hidden="true">
          <div class="post-skeleton-main glass-panel">
            <HomeCatMascot
              v-if="isHomeCatActive"
              class="detail-skeleton-thinking-cat"
              pool="state"
              seed="detail-skeleton-thinking"
              size="md"
              decorative
            />
            <div class="post-skeleton-header">
              <div class="detail-skeleton-block skeleton-avatar"></div>
              <div class="post-skeleton-author">
                <div class="detail-skeleton-block skeleton-line name"></div>
                <div class="detail-skeleton-block skeleton-line time"></div>
              </div>
            </div>
            <div class="detail-skeleton-block skeleton-title"></div>
            <div class="detail-skeleton-block skeleton-line full"></div>
            <div class="detail-skeleton-block skeleton-line wide"></div>
            <div class="detail-skeleton-block skeleton-line medium"></div>
            <div class="post-skeleton-actions">
              <div class="detail-skeleton-block skeleton-pill"></div>
              <div class="detail-skeleton-block skeleton-pill"></div>
              <div class="detail-skeleton-block skeleton-pill short"></div>
            </div>
          </div>
          <div class="comments-skeleton-side glass-panel">
            <div class="detail-skeleton-block comments-skeleton-heading"></div>
            <div
              v-for="item in 4"
              :key="`detail-comment-skeleton-${item}`"
              class="comment-skeleton-row"
            >
              <div class="detail-skeleton-block skeleton-avatar small"></div>
              <div class="comment-skeleton-body">
                <div class="detail-skeleton-block skeleton-line name"></div>
                <div class="detail-skeleton-block skeleton-line wide"></div>
                <div class="detail-skeleton-block skeleton-line medium"></div>
              </div>
            </div>
          </div>
        </div>

        <EmptyState
          v-else-if="!post"
          class="glass-panel pd-empty"
          variant="spark"
          title="帖子已失效"
          description="抱歉，该帖子可能已被作者删除或链接有误。"
          :action-text="modalMode ? '关闭' : '返回方块社区'"
          @action="goBack"
        />

        <div
          v-else-if="modalMode"
          class="pd-modal-body content-swap-in-fade"
          :class="{ 'pd-modal-body--has-media': hasMedia }"
        >
          <div v-if="hasMedia" class="pd-modal-media">
            <div class="pd-media-stage-wrap">
              <transition name="detail-image-fade" mode="out-in">
                <button
                  :key="detailImageKey"
                  type="button"
                  class="pd-media-stage"
                  :class="{
                    'is-loaded': isDetailImageLoaded(detailImageKey),
                    'is-failed': isDetailImageFailed(detailImageKey),
                  }"
                  :aria-label="`查看${postTitle}第 ${detailImageIndex + 1} 张大图`"
                  @click="openDetailImageViewer(detailImageIndex, $event)"
                >
                  <div
                    v-if="isDetailImageFailed(detailImageKey)"
                    class="post-detail-image-failed-placeholder"
                  >
                    <ImageIcon :size="48" :stroke-width="1.5" aria-hidden="true" />
                    <span class="failed-text">图片加载失败</span>
                  </div>
                  <img
                    v-else
                    :src="currentDetailImage.url"
                    :alt="`${postTitle} 图片 ${detailImageIndex + 1}`"
                    loading="eager"
                    decoding="async"
                    fetchpriority="high"
                    class="pd-media-img"
                    :class="{ 'is-loaded': isDetailImageLoaded(detailImageKey) }"
                    :width="currentDetailImage.width || undefined"
                    :height="currentDetailImage.height || undefined"
                    @load="
                      markDetailImageLoaded(detailImageKey);
                      captureMediaRatio($event);
                    "
                    @error="markDetailImageFailed(detailImageKey)"
                  />
                </button>
              </transition>
              <button
                v-if="hasMultipleDetailImages"
                type="button"
                class="pd-media-nav prev"
                aria-label="上一张图片"
                @click.stop="showPrevDetailImage"
              >
                ‹
              </button>
              <button
                v-if="hasMultipleDetailImages"
                type="button"
                class="pd-media-nav next"
                aria-label="下一张图片"
                @click.stop="showNextDetailImage"
              >
                ›
              </button>
              <div
                v-if="hasMultipleDetailImages"
                class="pd-media-dots"
                :aria-label="`共 ${detailImages.length} 张图片，当前第 ${detailImageIndex + 1} 张`"
              >
                <button
                  v-for="(image, index) in detailImages"
                  :key="image.id || image.url || index"
                  type="button"
                  class="pd-media-dot"
                  :class="{ active: index === detailImageIndex }"
                  :aria-label="`查看第 ${index + 1} 张图片`"
                  @click.stop="goToDetailImage(index)"
                ></button>
              </div>
            </div>
          </div>

          <div class="pd-modal-info">
            <div class="pd-author-row">
              <div
                class="author-section"
                @click="isOfficialCard ? undefined : goToProfile(post.author_username)"
              >
                <span class="boh-avatar-wrap">
                  <div class="author-avatar" :class="{ 'is-official': isOfficialCard }">
                    <img
                      v-if="authorAvatarSrc"
                      :src="authorAvatarSrc"
                      alt="作者头像"
                      class="avatar-image"
                      loading="lazy"
                    />
                    <span v-else>{{
                      post.author_username?.charAt(0)?.toUpperCase?.() || 'U'
                    }}</span>
                  </div>
                  <span
                    v-if="authorFrame"
                    class="boh-avatar-frame"
                    :style="{
                      '--boh-avatar-frame-url': `url(${authorFrame.url})`,
                      '--boh-avatar-frame-scale': String(authorFrame.scale),
                    }"
                    aria-hidden="true"
                  ></span>
                </span>
                <div class="author-meta">
                  <span class="author-name" :class="authorTierClass"
                    >@{{ post.author_username }}</span
                  >
                  <span class="post-time">{{ formatDate(post.created_at) }}</span>
                  <span v-if="post.edited_at" class="post-edited-tag"
                    >已编辑 {{ formatDate(post.edited_at) }}</span
                  >
                  <span v-if="post.location_name" class="post-location-tag"
                    >📍 {{ post.location_name }}</span
                  >
                </div>
              </div>
              <button
                v-if="canFollowAuthor"
                type="button"
                class="pd-follow-btn"
                :class="{ 'is-following': isFollowingAuthor }"
                :disabled="isFollowSubmitting"
                @click.stop="handleFollowToggle"
              >
                {{ isFollowingAuthor ? '已关注' : '关注' }}
              </button>
              <div v-if="shouldShowPostMenu" class="post-menu-wrap" @click.stop>
                <CardActionsMenu
                  :items="postMenuItems"
                  aria-label="帖子操作"
                  @select="handlePostMenuSelect"
                />
              </div>
            </div>

            <div class="pd-info-scroll">
              <h2 class="pd-title">
                {{ postTitle }}
                <span v-if="post.status === 'limited'" class="post-status-pill limited"
                  >仅自己可见</span
                >
              </h2>

              <div class="content-wrapper">
                <div
                  v-if="officialContent.type === 'news' && officialContent.html"
                  class="official-rich-content"
                  aria-label="新闻完整内容"
                >
                  <!-- eslint-disable-next-line vue/no-v-html -->
                  <div v-html="officialContent.html"></div>
                </div>
                <div
                  v-else-if="
                    officialContent.type === 'activity' && officialContent.paragraphs.length
                  "
                  class="official-paragraph-content"
                  aria-label="活动完整介绍"
                >
                  <p v-for="(para, paraIndex) in officialContent.paragraphs" :key="paraIndex">
                    {{ para }}
                  </p>
                </div>
                <template v-else>
                  <PostRichText class="content-text" tag="p" :text="displayContent" />
                  <button v-if="isContentLong" class="expand-btn" @click="toggleExpand">
                    {{ isExpanded ? '收起全文' : '展开全文' }}
                  </button>
                </template>
              </div>

              <button
                v-if="quotedPost"
                type="button"
                class="quoted-post-box"
                :class="[quotedTierCode ? `tier-${quotedTierCode}` : '']"
                aria-label="查看被转发的原帖"
                @click="goToQuotedPost"
              >
                <span class="quoted-post-author" :class="quotedNickClass"
                  >@{{ quotedPost.author_username || '方块之家' }}</span
                >
                <span v-if="quotedTitle" class="quoted-post-title">{{ quotedTitle }}</span>
                <span v-if="quotedBody" class="quoted-post-body">{{ quotedBody }}</span>
              </button>

              <PostDetailComments
                mode="modal"
                :count="post.comment_count"
                v-bind="commentThreadBindings"
              />
            </div>

            <PostDetailActionBar ref="modalReplyField" mode="modal" v-bind="actionBarBindings" />
          </div>
        </div>

        <div v-else class="post-x-layout content-swap-in-fade">
          <div class="x-main-column">
            <article
              class="x-post-card glass-panel"
              :class="{
                'tier-pro': authorTierCode === 'pro',
                'tier-max': authorTierCode === 'max',
                'tier-ultra': authorTierCode === 'ultra',
              }"
            >
              <!-- 媒体前置（图片在上文字在下）：整页模式 carousel 提为卡片直接子级，
                   竖屏断点 order:-1 置顶贴边，横屏断点 order:3 保持「作者→正文→图片」原状 -->
              <div v-if="detailImages.length" class="post-detail-image-carousel x-post-card-media">
                <div class="post-detail-image-stage">
                  <transition name="detail-image-fade" mode="out-in">
                    <button
                      :key="detailImageKey"
                      type="button"
                      class="post-detail-image-link"
                      :class="{
                        'is-loaded': isDetailImageLoaded(detailImageKey),
                        'is-failed': isDetailImageFailed(detailImageKey),
                      }"
                      :aria-label="`查看${postTitle}第 ${detailImageIndex + 1} 张大图`"
                      @click="openDetailImageViewer(detailImageIndex, $event)"
                    >
                      <!-- ✨ 新增：图片加载失败时显示占位符 -->
                      <div
                        v-if="isDetailImageFailed(detailImageKey)"
                        class="post-detail-image-failed-placeholder"
                      >
                        <ImageIcon :size="48" :stroke-width="1.5" aria-hidden="true" />
                        <span class="failed-text">图片加载失败</span>
                      </div>
                      <!-- 正常图片渲染 -->
                      <img
                        v-else
                        :src="currentDetailImage.url"
                        :alt="`${postTitle} 图片 ${detailImageIndex + 1}`"
                        loading="eager"
                        decoding="async"
                        fetchpriority="high"
                        class="post-detail-image"
                        :class="{ 'is-loaded': isDetailImageLoaded(detailImageKey) }"
                        :width="currentDetailImage.width || undefined"
                        :height="currentDetailImage.height || undefined"
                        @load="markDetailImageLoaded(detailImageKey)"
                        @error="markDetailImageFailed(detailImageKey)"
                      />
                    </button>
                  </transition>
                  <button
                    v-if="hasMultipleDetailImages"
                    type="button"
                    class="post-detail-image-nav prev"
                    aria-label="上一张图片"
                    @click.stop="showPrevDetailImage"
                  >
                    ‹
                  </button>
                  <button
                    v-if="hasMultipleDetailImages"
                    type="button"
                    class="post-detail-image-nav next"
                    aria-label="下一张图片"
                    @click.stop="showNextDetailImage"
                  >
                    ›
                  </button>
                </div>
                <div
                  v-if="hasMultipleDetailImages"
                  class="post-detail-image-dots"
                  :aria-label="`共 ${detailImages.length} 张图片，当前第 ${detailImageIndex + 1} 张`"
                >
                  <button
                    v-for="(image, index) in detailImages"
                    :key="image.id || image.url || index"
                    type="button"
                    class="post-detail-image-dot"
                    :class="{ active: index === detailImageIndex }"
                    :aria-label="`查看第 ${index + 1} 张图片`"
                    @click.stop="goToDetailImage(index)"
                  ></button>
                </div>
              </div>
              <HomeCatMascot
                v-if="isHomeCatActive"
                class="detail-post-decor-cat"
                pool="card"
                :seed="`${post.id}:detail`"
                size="md"
                decorative
              />
              <div class="post-header">
                <div
                  class="author-section"
                  @click="isOfficialCard ? undefined : goToProfile(post.author_username)"
                >
                  <span class="boh-avatar-wrap">
                    <div class="author-avatar" :class="{ 'is-official': isOfficialCard }">
                      <img
                        v-if="authorAvatarSrc"
                        :src="authorAvatarSrc"
                        alt="作者头像"
                        class="avatar-image"
                        loading="lazy"
                      />
                      <span v-else>{{
                        post.author_username?.charAt(0)?.toUpperCase?.() || 'U'
                      }}</span>
                    </div>
                    <span
                      v-if="authorFrame"
                      class="boh-avatar-frame"
                      :style="{
                        '--boh-avatar-frame-url': `url(${authorFrame.url})`,
                        '--boh-avatar-frame-scale': String(authorFrame.scale),
                      }"
                      aria-hidden="true"
                    ></span>
                  </span>
                  <div class="author-meta">
                    <span class="author-name" :class="authorTierClass"
                      >@{{ post.author_username }}</span
                    >
                    <span class="post-time">{{ formatDate(post.created_at) }}</span>
                    <span v-if="post.edited_at" class="post-edited-tag"
                      >已编辑 {{ formatDate(post.edited_at) }}</span
                    >
                    <span v-if="post.location_name" class="post-location-tag"
                      >📍 {{ post.location_name }}</span
                    >
                  </div>
                </div>
                <!-- 宽屏整页（非窄屏）：菜单仍在作者行右侧；窄屏已并进固定身份条，别重复渲染 -->
                <div
                  v-if="shouldShowPostMenu && !isNarrowDetail"
                  class="post-menu-wrap"
                  @click.stop
                >
                  <CardActionsMenu
                    :items="postMenuItems"
                    aria-label="帖子操作"
                    @select="handlePostMenuSelect"
                  />
                </div>
              </div>

              <div class="post-body">
                <h2 class="post-detail-title">
                  {{ postTitle }}
                  <span v-if="post.status === 'limited'" class="post-status-pill limited"
                    >仅自己可见</span
                  >
                </h2>
                <div class="content-wrapper">
                  <!-- 官方镜像卡（新闻/活动）：回源后渲染完整原文（新闻=富文本 / 活动=段落）；
                       回源前与失败时降级为普通摘要展示 -->
                  <div
                    v-if="officialContent.type === 'news' && officialContent.html"
                    class="official-rich-content"
                    aria-label="新闻完整内容"
                  >
                    <!-- eslint-disable-next-line vue/no-v-html -->
                    <div v-html="officialContent.html"></div>
                  </div>
                  <div
                    v-else-if="
                      officialContent.type === 'activity' && officialContent.paragraphs.length
                    "
                    class="official-paragraph-content"
                    aria-label="活动完整介绍"
                  >
                    <p v-for="(para, paraIndex) in officialContent.paragraphs" :key="paraIndex">
                      {{ para }}
                    </p>
                  </div>
                  <template v-else>
                    <PostRichText class="content-text" tag="p" :text="displayContent" />
                    <button v-if="isContentLong" class="expand-btn" @click="toggleExpand">
                      {{ isExpanded ? '收起全文' : '展开全文' }}
                    </button>
                  </template>
                </div>
                <!-- 转发帖引用框：点击进入被转发的原帖 -->
                <button
                  v-if="quotedPost"
                  type="button"
                  class="quoted-post-box"
                  :class="[quotedTierCode ? `tier-${quotedTierCode}` : '']"
                  aria-label="查看被转发的原帖"
                  @click="goToQuotedPost"
                >
                  <span class="quoted-post-author" :class="quotedNickClass"
                    >@{{ quotedPost.author_username || '方块之家' }}</span
                  >
                  <span v-if="quotedTitle" class="quoted-post-title">{{ quotedTitle }}</span>
                  <span v-if="quotedBody" class="quoted-post-body">{{ quotedBody }}</span>
                </button>
              </div>
            </article>
          </div>

          <div class="x-side-column">
            <PostDetailComments
              mode="page"
              :count="post.comment_count"
              v-bind="commentThreadBindings"
            />
          </div>
        </div>
      </main>
    </div>

    <!-- 整页模式底部固定操作栏（Threads/小红书式）：输入 + 点赞/评论/分享，卡内动作栏已移除 -->
    <PostDetailActionBar
      v-if="!modalMode && post"
      ref="modalReplyField"
      mode="page"
      v-bind="actionBarBindings"
    />

    <Teleport to="body">
      <Transition name="detail-confirm-fade">
        <div
          v-if="confirmState.show"
          class="detail-confirm-overlay"
          @click.self="closeConfirm(false)"
        >
          <div
            class="detail-confirm-modal"
            role="dialog"
            aria-modal="true"
            :aria-label="confirmState.title"
          >
            <img
              v-if="confirmMascotSrc"
              class="detail-confirm-cat-img"
              :src="confirmMascotSrc"
              alt=""
              draggable="false"
              loading="lazy"
            />
            <h3>{{ confirmState.title }}</h3>
            <p>{{ confirmState.message }}</p>
            <div class="detail-confirm-actions">
              <button
                type="button"
                class="detail-confirm-btn secondary"
                @click="closeConfirm(false)"
              >
                {{ confirmState.cancelText }}
              </button>
              <button type="button" class="detail-confirm-btn danger" @click="closeConfirm(true)">
                {{ confirmState.confirmText }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <CommonAlertModal
      v-model:visible="modalState.show"
      :type="modalState.type"
      :title="modalState.title"
      :message="modalState.message"
      :mascot-src="modalMascotSrc"
      mascot-alt="方块小窝提示小猫"
    />

    <!-- 编辑帖子：竖屏全屏毛玻璃 / 横屏居中弹窗，复用发帖 UI -->
    <Teleport to="body">
      <Transition name="edit-composer-fade">
        <div
          v-if="isEditingPost"
          class="post-edit-overlay"
          :class="{ 'is-portrait': isEditPortrait }"
          @click.self="cancelEditPost"
        >
          <div class="post-edit-shell" :class="{ 'is-portrait': isEditPortrait }">
            <!-- 竖屏顶栏：移动端布局下 PostComposer 内部 footer 会被 CSS 隐藏，发布按钮由这里承担 -->
            <header v-if="isEditPortrait" class="post-edit-bar">
              <button
                type="button"
                class="post-edit-bar-back"
                :disabled="isEditSubmitting"
                @click="cancelEditPost"
              >
                取消
              </button>
              <span class="post-edit-bar-title">编辑帖子</span>
              <button
                type="button"
                class="post-edit-bar-submit"
                :disabled="isEditSubmitting || isEditUploadingPostImage"
                @click="submitEditPost"
              >
                {{ isEditSubmitting ? '保存中…' : '保存' }}
              </button>
            </header>
            <div class="post-edit-scroll" :class="{ 'is-portrait': isEditPortrait }">
              <PostComposer
                edit-mode
                :user-info="userInfo"
                :is-logged-in="isLoggedIn"
                v-model:new-post="editNewPost"
                v-model:selected-post-tag="editSelectedPostTag"
                :post-images="editPostImages"
                :is-submitting="isEditSubmitting"
                :is-uploading-post-image="isEditUploadingPostImage"
                :post-image-upload-status="editImageUploadStatus"
                :forum-tag-options="FORUM_TAG_OPTIONS"
                :max-post-images="editImageLimit"
                :is-home-cat-theme="isHomeCatActive"
                :is-mobile-composer="isEditPortrait"
                @submit="submitEditPost"
                @close="cancelEditPost"
                @image-selection="handleEditImageSelection"
                @remove-image="handleEditRemoveImage"
                @reorder-image="handleEditReorderImage"
                @clear-images="handleEditClearImages"
                @edit-image="handleEditImageEdited"
              />
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 举报模态框（plans/051 批 2 收敛到共享组件；API 与提示留在本组件） -->
    <ReportPostModal
      :open="isReportModalOpen"
      :submitting="isReportSubmitting"
      @close="closeReportModal"
      @confirm="submitReportPost"
    />

    <BohImageLightbox
      :open="isDetailImageViewerOpen"
      :images="detailImages"
      :initial-index="detailImageIndex"
      origin-key="detail-image"
      :post-title="postTitle"
      @close="closeDetailImageViewer"
      @update:current-index="detailImageIndex = $event"
    />
  </div>
</template>

<style scoped>
@import './style.scoped.css';
@import './modal-layout.css';
</style>

<style scoped>
.post-location-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: #059669;
  background: #ecfdf5;
  padding: 2px 8px;
  border-radius: 6px;
  margin-top: 4px;
}

/* ---- 编辑帖子：整屏纯白（2026-11-05 改）----------------------------------
   改前是「半透明黑遮罩 + 毛玻璃居中卡片」：竖屏虽然铺满，但半透明背景会把详情页
   顶栏（作者/关注条）和底部评论栏透出来，看着像「详情页里嵌了个表单」，
   用户明确要的是**独立的编辑界面**。现在：遮罩与卡片都改成实色、铺满整个视口、
   无圆角无投影 —— 编辑态和详情态在视觉上彻底切开。
   深色主题下仍然跟随主题（纯白在暗色里是刺眼的），由下面的变量覆盖。 */
.post-edit-overlay {
  --post-edit-surface: #ffffff;
  position: fixed;
  inset: 0;
  display: flex;
  align-items: stretch;
  justify-content: center;
  padding: 0;
  /* 必须盖过详情页的固定顶栏（.pd-author-bar 2147481000）和底部评论栏：
     原先写的 220300 比它们小，编辑页虽铺满全屏，顶栏和评论栏仍会浮在上面
     —— 用户看到的就是「详情页里嵌了个表单」。层级取在详情弹窗(2147482400)之上、
     图片查看器(2147483000)/确认弹窗(2147483600)/全局 alert(2147483647) 之下。 */
  z-index: 2147482500;
  background: var(--post-edit-surface);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

html[data-theme='dark'] .post-edit-overlay {
  --post-edit-surface: #1c1c1e;
}

.post-edit-overlay.is-portrait {
  padding: 0;
  align-items: stretch;
}

.post-edit-shell {
  width: 100%;
  max-width: none;
  max-height: none;
  height: 100%;
  overflow-y: auto;
  padding: 24px;
  border-radius: 0;
  border: 0;
  background: var(--post-edit-surface, #ffffff);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;
  isolation: isolate;
}

.post-edit-shell.is-portrait {
  max-width: 100%;
  max-height: 100%;
  height: 100%;
  border-radius: 0;
  border-left: none;
  border-right: none;
  border-top: none;
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 横屏：画面铺满、但正文按 720px 收成一栏 —— 1280 宽下整行文字横跨屏幕读不下去。
   用 padding 收窄而不是给 shell 设 max-width，是为了保住「整屏纯白」的观感。 */
.post-edit-shell:not(.is-portrait) {
  padding-inline: max(24px, calc((100% - 720px) / 2));
}

/* 竖屏顶栏：移动端布局下 PostComposer footer 被隐藏，保存按钮由此承担 */
.post-edit-bar {
  flex-shrink: 0;
  height: calc(58px + env(safe-area-inset-top));
  padding: env(safe-area-inset-top) 16px 0;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 12px;
  align-items: center;
  /* 顶栏同样实色：半透明时下面滚动的正文会透上来，和「纯白编辑页」冲突 */
  background: var(--post-edit-surface, #ffffff);
  border-bottom: 1px solid rgba(15, 20, 25, 0.06);
}

.post-edit-bar-title {
  font-size: 16px;
  font-weight: 800;
  color: #1d1d1f;
  text-align: center;
  letter-spacing: 0;
}

.post-edit-bar-back {
  justify-self: start;
  border: none;
  background: transparent;
  color: #1d1d1f;
  font-size: 16px;
  font-weight: 700;
  cursor: pointer;
  padding: 8px 2px;
  line-height: 1;
}

.post-edit-bar-back:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.post-edit-bar-submit {
  position: relative;
  justify-self: end;
  min-width: 74px;
  height: 40px;
  border: none;
  border-radius: 999px;
  background: #1d1d1f;
  color: #ffffff;
  font-size: 15px;
  font-weight: 800;
  padding: 0 18px;
  cursor: pointer;
  transition:
    transform 0.2s,
    opacity 0.2s,
    background-color 0.2s;
}

.post-edit-bar-submit:active:not(:disabled) {
  transform: scale(0.96);
}

.post-edit-bar-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.post-edit-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.post-edit-scroll.is-portrait {
  padding: 16px;
  padding-bottom: max(16px, env(safe-area-inset-bottom));
}

/* 竖屏全屏时 PostComposer 头部关闭按钮与顶栏"取消"重复，隐藏 */
.post-edit-shell.is-portrait :deep(.editor-close-btn) {
  display: none;
}

/* 编辑层内嵌发帖卡片：去掉重复玻璃与入场动画 */
.post-edit-shell :deep(.post-creation-section) {
  opacity: 1;
  transform: none;
  animation: none;
}

.post-edit-shell :deep(.editor-card) {
  background: transparent;
  border: none;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  padding: 0;
}

/* 过渡动画 */
.edit-composer-fade-enter-active,
.edit-composer-fade-leave-active {
  transition: opacity 0.28s ease;
}

.edit-composer-fade-enter-active .post-edit-shell,
.edit-composer-fade-leave-active .post-edit-shell {
  transition: transform 0.34s cubic-bezier(0.16, 1, 0.3, 1);
}

.edit-composer-fade-enter-from,
.edit-composer-fade-leave-to {
  opacity: 0;
}

.edit-composer-fade-enter-from .post-edit-shell,
.edit-composer-fade-leave-to .post-edit-shell {
  transform: translateY(24px) scale(0.98);
}

.edit-composer-fade-enter-to .post-edit-shell,
.edit-composer-fade-leave-from .post-edit-shell {
  transform: translateY(0) scale(1);
}

/* ---- 弹窗模式（横屏 PostDetailModal 宿主内）：小红书式布局，样式单源见 modal-layout.css（@import 在首个 style 块，须位于所有规则之前） ---- */
</style>
