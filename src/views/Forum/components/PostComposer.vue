<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Camera,
  GripVertical,
  Image as ImageIcon,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCcw,
  Sparkles,
  X,
} from 'lucide-vue-next';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import ImageEditModal from './ImageEditModal.vue';
import BohDropdown from '@/components/ui/BohDropdown.vue';
import BohModal from '@/components/ui/BohModal.vue';
import BohSpinner from '@/components/ui/BohSpinner.vue';
import AlbumEntryBlock from './AlbumEntryBlock.vue';
import StickerPicker from '@/components/forum/StickerPicker.vue';
import StickerRichInput from '@/components/forum/StickerRichInput.vue';
import { countStickerTokens } from '@/utils/sticker-token.js';
import { STICKER_PACK } from '@/config/sticker-pack.js';
import { useAutoGrowTextarea } from '@/composables/useAutoGrowTextarea.js';
import { FORUM_POST_TITLE_MAX_LENGTH } from '../forum-config.js';
import {
  useForumPostPolish,
  POLISH_SETTLE_MS,
  POLISH_EXIT_MS,
} from '../composables/useForumPostPolish.js';
import { POST_POLISH_MAX_INPUT_CHARS } from '../composables/post-polish.js';
import { useImageStripDrag } from '../composables/useImageStripDrag.js';
import { ALBUM_FONT_STACK } from '@/utils/forum-album.js';
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';

const props = defineProps({
  isLoggedIn: { type: Boolean, default: false },
  userInfo: { type: Object, default: () => ({}) },
  newPost: { type: Object, default: () => ({ title: '', content: '' }) },
  selectedPostTag: { type: String, default: 'daily' },
  postLocation: { type: Object, default: null },
  postImages: { type: Array, default: () => [] },
  isSubmitting: { type: Boolean, default: false },
  isUploadingPostImage: { type: Boolean, default: false },
  postImageUploadStatus: { type: String, default: '' },
  postCooldownSeconds: { type: Number, default: 0 },
  maxPostImages: { type: Number, default: 6 },
  /**
   * 今日剩余可发图片数（plans/047）。`null` = 还没查到（只按单帖上限提示），
   * `0` = 今天用完了。数值来自服务端 `image_quota_status()`，与数据库触发器同口径。
   */
  dailyImageRemaining: { type: Number, default: null },
  mentionUsers: { type: Array, default: () => [] },
  forumTagOptions: { type: Array, default: () => [] },
  isMobileComposer: { type: Boolean, default: false },
  isHomeCatTheme: { type: Boolean, default: false },
  editMode: { type: Boolean, default: false },
  existingImages: { type: Array, default: () => [] },
  /** 'post' 普通帖 / 'album' 影集帖（形态由入口的选择球决定，两者共用同一场发布会话）。 */
  mode: { type: String, default: 'post' },
  /** 这一篇里每张照片的文字，与 postImages 按下标对齐（结构见 utils/forum-album.js）。 */
  albumEntries: { type: Array, default: () => [] },
  /** 影集本体 `{ title, intro }`（一人一本）。title 为空 = 还没建过，本次发布负责建本。 */
  /**
   * 影集发布步骤（1 建本 / 2 选照片 / 3 写第一篇）。
   * **状态住在父层**：顶栏的「下一步」与编辑器底栏必须走同一个推进函数，
   * 否则两处各算一套，跨过校验（空名/空图）就能互相绕过。
   */
});

const emit = defineEmits([
  'submit',
  'close',
  'login',
  'update:newPost',
  'update:selectedPostTag',
  'update:postLocation',
  'update:albumEntries',
  'update:mode',
  'request-image-picker',
  'request-camera',
  'image-selection',
  'remove-image',
  'retry-image',
  'reorder-image',
  'clear-images',
  'edit-image',
]);

const isEditMode = computed(() => Boolean(props.editMode));
const { confirm: confirmDialog } = useConfirmDialog();

const requestClearImages = async () => {
  if (!props.postImages.length || props.isSubmitting) return;
  const confirmed = await confirmDialog({
    title: '清空全部图片',
    message: `将移除 ${props.postImages.length} 张图片，已上传图片会尝试从云端清理；帖子标题和正文会保留，但每张图片的图文配文会随图片一并清除。此操作无法恢复，确认继续？`,
    tone: 'danger',
    confirmText: '确认清空',
    cancelText: '保留图片',
  }).catch(() => false);
  if (confirmed) emit('clear-images', { cleanup: true });
};

/* ── 图文格式（原「影集」，2026-11-16 降级）──────────────────────────────
   从「一人一本 + 三步流程」降级为帖子的一种**格式**：
   · 没有「本」：标题就是这一篇的标题，发布不再建本、不再写 profiles；
   · 没有步骤：一屏里 标题 → 图片 → 逐张配字 → 配文，一次发布就完；
   · 格式在编辑器内切换（常规 ⇄ 图文），已填内容全部保留，不做任何清空。
   entries 仍与 postImages **按下标对齐**，增删图由父层 syncAlbumEntriesToCount 维护。 */
const isAlbumMode = computed(() => props.mode === 'album');

/** 只用于 `is-album-flow` 这个类：窄屏/矮横屏时让出装饰性的问候行，给正文腾空间。 */
const isAlbumFlow = computed(() => isAlbumMode.value && !isEditMode.value);

const EMPTY_ALBUM_ENTRY = { title: '', date: '', place: '', body: '' };

const albumEntryList = computed(() => {
  const list = Array.isArray(props.albumEntries) ? props.albumEntries : [];
  const count = props.postImages.length;
  return Array.from({ length: count }, (_, i) => list[i] || EMPTY_ALBUM_ENTRY);
});

/** 按**下标**写某一格：卡片流里每一块都有自己的下标，不再有「当前选中的那张」。 */
const updateAlbumEntryAt = (index, field, value) => {
  const next = albumEntryList.value.map((entry) => ({ ...entry }));
  const target = next[index];
  if (!target) return;
  target[field] = String(value ?? '');
  emit('update:albumEntries', next);
};

/** 「共 N 张 · 已写 k」里的 k：进度自己会说话，比再写一句「可选」有用。 */
const albumFilledCount = computed(
  () => albumEntryList.value.filter((e) => e.title || e.body).length,
);
const albumFlowSummary = computed(() => {
  const total = props.postImages.length;
  return albumFilledCount.value
    ? `共 ${total} 张 · 已写 ${albumFilledCount.value}`
    : `共 ${total} 张 · 还没写字`;
});

/** 图文格式里看不见、但发布会带上的那截正文（常规格式里写过的）。 */
const hasHiddenBody = computed(
  () => isAlbumMode.value && Boolean(String(props.newPost.content || '').trim()),
);

/** 今日图片额度提示（plans/047）。空态不打扰；`null` = 还没查到 ⇒ 不显示。 */
const dailyQuotaHint = computed(() => {
  const remaining = props.dailyImageRemaining;
  if (remaining === null || remaining === undefined || !Number.isFinite(remaining)) return '';
  if (remaining <= 0) return '今日图片额度已用完 · 明天 0 点恢复，文字帖不受影响';
  if (!props.postImages.length) return '';
  return `今日还可发 ${remaining} 张 · 单帖最多 ${props.maxPostImages} 张`;
});

/* 配字正文的「多字扩展」不在本文件 —— 图文格式是**一张一块**的卡片流，
   每一块的四个字段各自一条增高实例，住在 components/AlbumEntryBlock.vue
   （那里才拿得到「这一块」的 value）。单一实现仍是
   composables/useAutoGrowTextarea.js，本文件不再持有第二条。 */

/* 标题上限：与主流社区一致，防止超长标题撑破排版。
   2026-10-25 提为单源（原先是本文件局部常量）—— 「智能整理」要对模型下同一个
   上限，两处各写一份 50 迟早错位（模型按一个值生成、输入框按另一个值截断）。 */
const TITLE_MAX_LENGTH = FORUM_POST_TITLE_MAX_LENGTH;

// 标题「多字扩展」：单一真源 composables/useAutoGrowTextarea.js（2026-10-13 收敛自研
// autoResizeTitle）。上限 132px 由 composer.css 的 `.post-title-input { max-height }`
// 提供，JS 不写第二份像素值。
// ⚠️ 必须传 value：标题是 `:value` + `@input` 受控写法，父组件会主动改写
// props.newPost.title（编辑模式载入 / 草稿恢复 / 发布后清空），只绑 @input 的
// 实现在这些路径上不会收缩。
const { textareaRef: postTitleInputRef } = useAutoGrowTextarea({
  value: () => props.newPost.title,
});

const handleTitleInput = (event) => {
  const value = String(event.target.value || '').slice(0, TITLE_MAX_LENGTH);
  event.target.value = value;
  updateTitle(value);
};
/* 编辑器头部只用真实用户名，不再显示「你好，X！」的招呼句 —— 发布会话顶栏已经
   说明当前动作是「新帖」，头部重复问候只会多占一行。 */
const editorDisplayName = computed(() => props.userInfo.username || '朋友');
const editorGreetingLabel = computed(() =>
  isEditMode.value ? '编辑帖子' : editorDisplayName.value,
);
const editorPromptLabel = computed(() =>
  isEditMode.value ? '修改你的分享，记得保存～' : '今天想和大家分享什么？',
);
const submitButtonLabel = computed(() => {
  if (isEditMode.value) return isPostBusy.value ? '保存中…' : '保存修改';
  if (props.postCooldownSeconds > 0) return `${props.postCooldownSeconds}s 后发布`;
  if (isAlbumMode.value) return isPostBusy.value ? '处理中…' : '发布图文';
  return '发布';
});

const postImageInputRef = ref(null);
const postCameraInputRef = ref(null);

/* 正文输入框换成了 contenteditable（表情要画在字中间），高度随内容自然增长，
   不再走 useAutoGrowTextarea 的 inline px —— 上下限全部交给 CSS。
   标题那个单行输入框仍用同一套 composable，不在此列。 */
const postContentInputRef = ref(null);

/* 标题是单行字段：Enter（非 IME 组合中）跳到「下一处该写字的地方」。
   常规格式 = 正文；图文格式没有正文，落到**第一块**的配字上（还没照片就没有落点，
   直接开选图）。必须判 isComposing —— 中文输入法确认候选词的回车不能被拦。 */
const composerRootRef = ref(null);

const handleTitleKeydown = (event) => {
  if (event.key !== 'Enter') return;
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (isAlbumMode.value) {
    if (!props.postImages.length) {
      handleImagePickerRequest();
      return;
    }
    /* 每一块的正文框都在子组件里，拿不到 ref 数组 ⇒ 在宿主根节点里取第一个。
       这里只定位「第一块」，不关心是哪一块，DOM 查询比透传 expose 更省。 */
    composerRootRef.value?.querySelector?.('.album-block-body')?.focus?.();
    return;
  }
  postContentInputRef.value?.focus?.();
};

const showMoreMenu = ref(false);
const mentionQuery = ref('');
const showMentionMenu = ref(false);
const previewImage = ref(null);

const selectedTagLabel = computed(() =>
  (props.forumTagOptions.find((tag) => tag.value === props.selectedPostTag)?.label || '').replace(
    /^#\s*/,
    '',
  ),
);
const hasPostContent = computed(() =>
  Boolean(String(props.newPost.title || '').trim() || String(props.newPost.content || '').trim()),
);
const isPostBusy = computed(() => props.isSubmitting || props.isUploadingPostImage);

/* 发帖失败提示只列「失败且带原因」的图片，并保留原下标 —— 编号是「第 N 张」，过滤后
   不能用新数组的 0/1。直接遍历全部 postImages 会让每张成功图也渲染一行空 <p>。 */
const failedImageEntries = computed(() =>
  props.postImages
    .map((image, index) => ({ image, index }))
    .filter(({ image }) => image.uploadStatus === 'failed' && image.uploadError),
);

const titleCharCount = computed(() => String(props.newPost.title || '').length);
/* 表情按 **1 个字** 计：存库的 token 有 12 个字符，直接算长度会让「6 个字 + 1 只猫」
   显示成 18 字，用户会以为表情很占地方。 */
const contentCharCount = computed(() => {
  const content = String(props.newPost.content || '');
  return content.length - countStickerTokens(content) * 11;
});
const composerCatSeed = computed(() =>
  [
    props.selectedPostTag,
    isPostBusy.value ? 'uploading' : 'idle',
    String(props.newPost.title || '').trim().length,
    String(props.newPost.content || '').trim().length,
    props.postImages.length,
  ].join(':'),
);
const isComposerCatAwake = computed(
  () => String(props.newPost.content || '').trim().length >= 80 || props.postImages.length > 0,
);
const normalizedMentionUsers = computed(() => {
  const seen = new Set();
  return props.mentionUsers
    .map((user) => String(user?.username || user?.author_username || user || '').trim())
    .filter((username) => {
      if (!username || seen.has(username)) return false;
      seen.add(username);
      return true;
    })
    .slice(0, 24);
});
const mentionSuggestions = computed(() => {
  const query = mentionQuery.value.toLowerCase();
  return normalizedMentionUsers.value
    .filter((username) => !query || username.toLowerCase().includes(query))
    .slice(0, 6);
});
const currentPreviewImageUrl = computed(() =>
  String(
    previewImage.value?.detailUrl ||
      previewImage.value?.originalUrl ||
      previewImage.value?.url ||
      '',
  ).trim(),
);
const getImageStatusLabel = (image) => {
  if (image?.uploadStatusLabel) return image.uploadStatusLabel;
  const status = String(image?.uploadStatus || '');
  if (status === 'failed') return '未通过';
  if (status === 'staged' || status === 'queued') return '排队中';
  if (status === 'optimizing') return '优化中';
  if (status === 'moderating') return '安全检测中';
  if (status === 'uploading') return '上传中';
  return '已检测';
};
const getImageStatusClass = (image) => {
  if (image?.uploadStatus === 'failed') return 'failed';
  if (image?.uploadStatus && image.uploadStatus !== 'approved') return 'processing';
  return 'approved';
};
const shouldShowImageStatus = (image) =>
  // 产品口径（2026-10-02 拍板）：选图→发布之间保持安静，不给常驻过程反馈；仅失败态显示
  // badge + 重试入口。慢/卡的场景由 ForumMain 的卡顿观察器写一次性底部状态行提示
  // （.post-image-upload-status），不走图片徽章。
  // （旧注释「进度由灵动岛展示」不实——灵动岛只在发布中出现，已删。）
  String(image?.uploadStatus || '') === 'failed';
/**
 * 能不能拖这张图换序。
 * 上传中（uploading/processing）不让拖：管线按 index 回填结果，中途换序会错位。
 * **失败态（failed）允许拖** —— 它只是本地一条记录，换序不影响任何在途请求；
 * 之前把它排除在外，结果是「上传断流时整条胶片条都拖不动」，看起来像功能坏了。
 */
const canReorderImage = (image) =>
  !image?.uploadStatus || ['approved', 'staged', 'failed'].includes(image.uploadStatus);

const updateTitle = (value) => {
  emit('update:newPost', { ...props.newPost, title: value });
};

const updateContent = (value) => {
  emit('update:newPost', { ...props.newPost, content: value });
};

/* ── 智能整理（2026-10-26）────────────────────────────────────────────
   入口在编辑器统一动作栏的「智能整理」，
   **不经过 AI 岛**：竖屏发布会话是全屏独占层（z-index 100000，见
   styles/replies-responsive.css:529），而岛宿在导航栏（9999），在这个场景下
   既看不见也不该抢焦点。

   生成期间光效直接打在标题/正文上；生成完成后**直接替换**并给一个「撤销」，
   不弹预览、不再要求二次确认（2026-10-25 用户定稿，推翻了上一版的预览面板）。
   安全网从「先预览」换成了「可撤销」，所以撤销链的可靠性是这里的第一约束。 */
const {
  errorMessage: polishError,
  isRunning: isPolishing,
  isSettling: isPolishSettling,
  isBusy: isBusyPolishing,
  isApplied: polishApplied,
  canPolish,
  isOverLimit: isPolishOverLimit,
  polish,
  undo: undoPolish,
  dismissUndo,
} = useForumPostPolish({
  onApplied: ({ title, content }) => {
    // 应用期标记：这次写入会在下面那个 watch 里引起回调，
    // 必须让它知道「这是 AI 写的，别当成用户自己动过」（否则撤销入口刚出现就被关掉）。
    applyingPolish = true;
    emit('update:newPost', { ...props.newPost, title, content });
    nextTick(() => {
      applyingPolish = false;
    });
  },
});

/**
 * 把 JS 侧的时长**注入** CSS。
 *
 * ⚠️ 这是「同一个数只有一份」的实现方式：CSS 里写的值是兜底，真实值从这里来。
 *    两边各写一个常量是这类动效最常见的漂移点 —— 改了一处忘了另一处，
 *    症状是「文字流光还没落点就换了」（或反过来），而没有任何报错。
 */
const polishSweepStyle = computed(() => ({
  '--post-polish-settle': `${POLISH_SETTLE_MS}ms`,
  '--post-polish-exit': `${POLISH_EXIT_MS}ms`,
}));

const canStartPolish = computed(() => canPolish(props.newPost));
const polishTooLong = computed(() => isPolishOverLimit(props.newPost));

/* 超长提示只在用户**真的点了**之后才出现：一进来就挂着一条「暂不支持」是噪音。
   这里用独立 ref，不复用 status —— status 是调用状态机，塞进「被挡住」会污染它。 */
const polishBlockedNotice = ref('');

/** 应用期标记，见上方 onApplied 的注释。 */
let applyingPolish = false;

const startPolish = () => {
  polishBlockedNotice.value = '';
  if (!canStartPolish.value) {
    // 超长：明确说原因。静默截断会导致结果丢掉后半篇文章 —— 那比不给整理更糟。
    if (polishTooLong.value) {
      polishBlockedNotice.value = `正文超过 ${POST_POLISH_MAX_INPUT_CHARS} 字，暂不支持一键整理。`;
    }
    return;
  }
  polish(props.newPost);
};

const handleUndoPolish = () => {
  polishBlockedNotice.value = '';
  undoPolish();
};

// 用户自己继续编辑 ⇒ 「撤销」不再指向一次干净的替换，收起入口。
// ⚠️ 必须跳过 AI 自己那次写入（applyingPolish），否则整个撤销功能在应用瞬间就失效了。
watch(
  () => [props.newPost.title, props.newPost.content],
  () => {
    polishBlockedNotice.value = '';
    if (applyingPolish) return;
    if (polishApplied.value) dismissUndo();
  },
);

/* 「更多 → 提及用户」只是把光标送进正文并补一个 @：光标的插入由输入框自己处理。 */
const focusContentAndMention = () => {
  postContentInputRef.value?.focus?.();
  postContentInputRef.value?.insertText?.('@');
};

/* ── 表情插入（2026-11-30）──────────────────────────────────────────────
   位置不再由宿主记下标：输入框组件在手上有选区时插在光标处，取不到就退到末尾。
   面板打开会让框失焦，但浏览器仍保留上一次的选区，所以「在句中插猫」依然成立。 */
const stickerAtLimit = computed(
  () => countStickerTokens(props.newPost.content) >= STICKER_PACK.maxPerPost,
);

const handleStickerInsert = (id) => {
  postContentInputRef.value?.insertSticker?.(id);
};

/* @ 提及：光标前的文本由输入框给出（表情按 token 计），宿主只做正则匹配。
   光标位置不用数字下标 —— 正文里可能夹着表情，字符下标和 DOM 下标不是一回事。 */
const updateMentionState = () => {
  if (isAlbumMode.value) return;
  const beforeCursor = String(postContentInputRef.value?.textBeforeCaret?.() ?? '');
  const match = beforeCursor.match(/(^|\s)@([\u4e00-\u9fa5\w.-]{0,24})$/u);
  if (!match) {
    showMentionMenu.value = false;
    mentionQuery.value = '';
    return;
  }
  mentionQuery.value = match[2] || '';
  showMentionMenu.value = mentionSuggestions.value.length > 0;
};

const handleContentInput = (value) => {
  updateContent(value);
  updateMentionState();
};

const insertMention = (username) => {
  const safeUsername = String(username || '').trim();
  if (!safeUsername) return;
  // 「@ + 已输入的关键字」一起换成「@名字 」：删掉光标前 query.length + 1 个字符
  postContentInputRef.value?.replaceBeforeCaret?.(
    String(mentionQuery.value || '').length + 1,
    `@${safeUsername} `,
  );
  showMentionMenu.value = false;
  mentionQuery.value = '';
};

const handleTagSelect = (tag) => {
  emit('update:selectedPostTag', tag);
};

const handleSubmit = () => emit('submit');
const handleLogin = () => emit('login');
const handleImagePickerRequest = () => {
  emit('request-image-picker', () => postImageInputRef.value?.click?.());
};

const handleCameraRequest = () => {
  emit('request-camera', () => postCameraInputRef.value?.click?.());
};

/* ── 图片编辑器（P0，2026-11-05 定稿「流法 C」）─────────────────────────
   选图先经确认页（横滑预览 + 编辑 / 移除 / 全部确认），确认后才 emit
   image-selection 启动「压缩 → 审核 → 上传」管线 —— 编辑全部发生在上传前，
   零浪费零竞态。限额闸门在 openPostImagePicker（选图入口）已拦过一轮。
   网格缩略图带画笔角标可再编辑：产物交宿主（ForumMain → 编辑管线重启）。 */

const imageEditRequest = ref(null);

const handleImageChange = (event) => {
  const files = Array.from(event?.target?.files || []);
  if (postImageInputRef.value) postImageInputRef.value.value = '';
  if (postCameraInputRef.value) postCameraInputRef.value.value = '';
  if (!files.length) return;
  imageEditRequest.value = { mode: 'confirm', files };
};

const closeImageEditRequest = () => {
  imageEditRequest.value = null;
};

const handleImageEditConfirm = (files) => {
  imageEditRequest.value = null;
  if (Array.isArray(files) && files.length) emit('image-selection', { files });
};

/* 网格缩略图的画笔角标：再编辑 = 以编辑产物重启该图的管线（宿主收口） */
const openImageEditor = (image, index) => {
  if (isPostBusy.value || !image?.file) return;
  imageEditRequest.value = { mode: 'edit', files: [image.file], image, index };
};

const handleImageEditSave = (file) => {
  const request = imageEditRequest.value;
  imageEditRequest.value = null;
  if (!file || request?.mode !== 'edit') return;
  emit('edit-image', request.image, request.index, file);
};

const requestImageReorder = (fromIndex, toIndex) => {
  if (isPostBusy.value) return;
  const total = props.postImages.length;
  const from = Number(fromIndex);
  const to = Number(toIndex);
  if (!Number.isInteger(from) || !Number.isInteger(to)) return;
  if (from < 0 || from >= total || to < 0 || to >= total || from === to) return;
  emit('reorder-image', { fromIndex: from, toIndex: to });
};

/* 图片排序（2026-10-30）：拖动的主实现搬到 useImageStripDrag ——
   HTML5 dnd（draggable/dragstart/dragover/drop）在触屏上**不触发**，
   竖屏用户此前只能点卡片左下角两个 26px 的箭头。
   现在：整张卡片是拖动热区（不再是那个小把手），触屏长按 300ms 拾起、
   鼠标移动 4px 即拖；箭头按钮仅保留在 hover 设备上（键盘可达性）。 */
const {
  stripRef: imageStripRef,
  isReordering: isImageReordering,
  handlePointerDown: handleImageStripPointerDown,
  handleStripClick: handleImageStripClick,
} = useImageStripDrag({
  canDragIndex: (index) => canReorderImage(props.postImages[index]),
  isLocked: () => isPostBusy.value,
  onReorder: requestImageReorder,
});

const openImagePreview = (image) => {
  if (!image?.url) return;
  previewImage.value = image;
};

const closeImagePreview = () => {
  previewImage.value = null;
};

/** 从「看大图」进编辑器。索引按当前数组重新求 —— 拖拽排序后旧 index 会错位。 */
const editPreviewImage = () => {
  const image = previewImage.value;
  if (!image?.file) return;
  const index = props.postImages.findIndex((item) => item === image);
  closeImagePreview();
  openImageEditor(image, index);
};

const isLocating = ref(false);
const locationError = ref('');
const showLocationPanel = ref(false);
const locationSearchQuery = ref('');
const locationSearchResults = ref([]);
const isSearchingLocation = ref(false);
const locationSearchInputRef = ref(null);
let locationSearchTimer = null;

const NOMINATIM_RATE_LIMIT_MS = 1100;
let lastNominatimRequestTime = 0;
const geocodeCache = new Map();
const GEOCODE_CACHE_TTL = 10 * 60 * 1000;

async function throttledNominatimFetch(url) {
  const cacheKey = url;
  const cached = geocodeCache.get(cacheKey);
  if (cached) {
    const { result, timestamp } = cached;
    if (Date.now() - timestamp < GEOCODE_CACHE_TTL) return result.clone();
    geocodeCache.delete(cacheKey);
  }

  const now = Date.now();
  const elapsed = now - lastNominatimRequestTime;
  if (elapsed < NOMINATIM_RATE_LIMIT_MS) {
    await new Promise((r) => setTimeout(r, NOMINATIM_RATE_LIMIT_MS - elapsed));
  }
  lastNominatimRequestTime = Date.now();

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'BOHLITE/2.5 (community forum; +https://github.com/bohlite)',
    },
  });

  const cloned = res.clone();
  geocodeCache.set(cacheKey, { result: cloned, timestamp: Date.now() });
  return res;
}

async function handleAddLocation() {
  if (!navigator.geolocation) {
    locationError.value = '浏览器不支持定位功能';
    return;
  }
  isLocating.value = true;
  locationError.value = '';
  try {
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      });
    });
    const { latitude, longitude } = pos.coords;
    const { cityName, districtName } = await reverseGeocode(latitude, longitude);
    emit('update:postLocation', {
      name: cityName,
      cityName,
      districtName,
      precision: 'city',
      lat: latitude,
      lng: longitude,
    });
  } catch (e) {
    if (e.code === 1) {
      locationError.value = '定位权限被拒绝，请在浏览器设置中允许位置访问';
    } else if (e.code === 2) {
      locationError.value = '无法获取位置信息，请检查网络或 GPS';
    } else if (e.code === 3) {
      locationError.value = '获取位置超时，请重试';
    } else {
      locationError.value = '获取位置失败，请重试';
    }
  } finally {
    isLocating.value = false;
  }
}

async function reverseGeocode(lat, lng) {
  try {
    const res = await throttledNominatimFetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=zh&zoom=13`,
    );
    if (!res.ok) {
      const fallback = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      return { cityName: fallback, districtName: fallback };
    }
    const data = await res.json();
    const addr = data.address || {};

    // City: try structured address, otherwise parse from display_name
    let cityName = addr.city || addr.town || null;
    if (!cityName && data.display_name) {
      const parts = data.display_name.split(', ').reverse();
      cityName = parts.find((p) => /市$/.test(p.trim()));
    }
    if (!cityName)
      cityName =
        addr.county || addr.state || addr.country || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    // Precise location (the finest granular detected)
    const preciseName =
      addr.county || addr.district || addr.suburb || addr.neighbourhood || cityName;

    return { cityName, districtName: preciseName };
  } catch {
    const fallback = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    return { cityName: fallback, districtName: fallback };
  }
}

function handleLocationClick() {
  showLocationPanel.value = true;
  locationSearchQuery.value = '';
  locationSearchResults.value = [];
  locationError.value = '';
}

function removeLocation() {
  emit('update:postLocation', null);
  locationError.value = '';
  showLocationPanel.value = false;
}

function onLocationSearchInput() {
  clearTimeout(locationSearchTimer);
  const q = locationSearchQuery.value.trim();
  if (!q) {
    locationSearchResults.value = [];
    return;
  }
  if (q.length < 2) {
    locationSearchResults.value = [];
    return;
  }
  isSearchingLocation.value = true;
  locationSearchTimer = setTimeout(async () => {
    try {
      const res = await throttledNominatimFetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&accept-language=zh&limit=5`,
      );
      if (!res.ok) {
        locationSearchResults.value = [];
        return;
      }
      const data = await res.json();
      locationSearchResults.value = data.map((r) => {
        const parts = r.display_name.split(', ').reverse();
        return {
          name: r.display_name,
          lat: parseFloat(r.lat),
          lng: parseFloat(r.lon),
          shortName: parts.slice(-3).join(', '),
        };
      });
    } catch {
      locationSearchResults.value = [];
    } finally {
      isSearchingLocation.value = false;
    }
  }, 300);
}

function selectSearchResult(result) {
  const parts = result.name.split(', ').reverse();
  const cityName = parts.find((p) => /市$/.test(p.trim())) || parts[0];
  const preciseName = parts[0];
  emit('update:postLocation', {
    name: cityName?.trim() || result.name,
    cityName: cityName?.trim() || result.name,
    districtName: preciseName?.trim() || cityName?.trim() || result.name,
    precision: 'city',
    lat: result.lat,
    lng: result.lng,
  });
  locationSearchQuery.value = '';
  locationSearchResults.value = [];
  showLocationPanel.value = false;
}

watch(showLocationPanel, (open) => {
  if (!open) return;
  /* ⚠️ 两个壳抢焦点的局面（实测）：更多菜单离场时的焦点归还跑在它面板 DOM
     摘除那一拍（after-leave → 触发器），会盖掉弹窗侧的一切聚焦——壳的焦点
     陷阱（mounted rAF → 关闭钮）和宿主的单/双 rAF 都输给它，最终焦点停在
     触发器上、Esc 也够不着弹窗（keydown 不经过 overlay 冒泡）。
     解法：等菜单面板真被摘除后再抢一帧 —— 归还是摘除当拍同步跑的，
     下一帧的 focus 必胜。搜索状态的重置不在这里做：handleLocationClick
     每次打开都清一遍。 */
  const focusWhenMenuGone = () => {
    if (document.querySelector('.boh-dropdown__panel')) {
      requestAnimationFrame(focusWhenMenuGone);
      return;
    }
    requestAnimationFrame(() => locationSearchInputRef.value?.focus?.());
  };
  focusWhenMenuGone();
});

onUnmounted(() => {
  clearTimeout(locationSearchTimer);
});
</script>

<template>
  <section
    ref="composerRootRef"
    class="post-creation-section fade-in-up"
    :class="{ 'mobile-composer-section': isMobileComposer, 'is-album-flow': isAlbumFlow }"
    :style="{ '--composer-album-font': ALBUM_FONT_STACK }"
  >
    <div v-if="isLoggedIn" class="editor-card glass-panel">
      <div class="composer-content-scroll">
        <div class="editor-header">
          <div class="user-avatar">
            <img
              v-if="userInfo.avatarUrl"
              :src="userInfo.avatarUrl"
              alt="用户头像"
              class="avatar-image"
              loading="lazy"
            />
            <span v-else>{{
              userInfo.username ? userInfo.username.charAt(0).toUpperCase() : 'U'
            }}</span>
          </div>
          <div class="user-info-text">
            <span class="user-greeting">
              <span class="greeting-full">{{ editorGreetingLabel }}</span>
              <span class="greeting-name">{{ editorDisplayName }}</span>
            </span>
            <span class="editor-prompt">{{ editorPromptLabel }}</span>
          </div>
          <button
            v-if="isEditMode"
            type="button"
            class="editor-close-btn"
            aria-label="关闭编辑"
            @click="emit('close')"
          >
            <X :size="20" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </div>
        <HomeCatMascot
          v-if="isHomeCatTheme"
          class="composer-theme-cat"
          :class="{ 'is-awake': isComposerCatAwake }"
          :type="isPostBusy ? 'uploading' : 'decor'"
          :pool="isPostBusy ? '' : 'background'"
          :seed="composerCatSeed"
          size="lg"
          decorative
        />

        <!-- 格式切换（常规 / 图文）——**唯一**的形态入口。
             2026-11-16 方向调整：不再有「先选帖子还是影集」的外层选择（FAB 直接开编辑器），
             格式在这里随时改，已填的标题/正文/图片/逐张配字都保留。
             「图文」= 一次发布 = 多图 + 每张各写一段，不再有「本」的概念。 -->
        <div v-if="!isEditMode" class="composer-mode-switch" role="tablist" aria-label="帖子格式">
          <button
            type="button"
            class="composer-mode-btn"
            role="tab"
            :aria-selected="!isAlbumMode"
            @click="emit('update:mode', 'post')"
          >
            常规
          </button>
          <button
            type="button"
            class="composer-mode-btn"
            role="tab"
            :aria-selected="isAlbumMode"
            @click="emit('update:mode', 'album')"
          >
            图文
          </button>
        </div>

        <!-- 图文的唯一一句解释（2026-11-16 用户定稿）：
             底栏那行在竖屏是被隐藏的（`.mobile-composer-section .composer-action-meta`），
             所以解释必须落在正文流里，且**只此一句** —— 空态不另说一遍。
             字体固定宋体，不给选择（只留一种时，选项本身就是噪音）。 -->
        <p v-if="isAlbumMode" class="album-mode-hint">图文模式，每张照片可写一段文字。</p>

        <!-- 标题：常规与图文**都有**。降级后没有「建本」那一步，标题就是这一篇的标题。 -->
        <div class="input-group post-title-input-group composer-post-title">
          <textarea
            :value="newPost.title"
            ref="postTitleInputRef"
            rows="1"
            :maxlength="TITLE_MAX_LENGTH"
            enterkeyhint="next"
            :placeholder="isEditMode ? '修改标题' : isMobileComposer ? '标题' : '起个响亮的标题...'"
            class="post-title-input"
            :class="{ 'is-polishing': isBusyPolishing }"
            :style="polishSweepStyle"
            :readonly="isBusyPolishing"
            :aria-busy="isBusyPolishing ? 'true' : 'false'"
            @keydown="handleTitleKeydown"
            @input="handleTitleInput"
          ></textarea>
          <span
            v-if="titleCharCount > 0"
            class="composer-title-count"
            :class="{ 'is-near-limit': titleCharCount >= TITLE_MAX_LENGTH }"
          >
            {{ titleCharCount }}/{{ TITLE_MAX_LENGTH }}
          </span>
        </div>

        <!-- 篇名 / 每张标题是**两个层级**（发出后的卡片上，篇名是 h2、每张标题是 h3）。
             不给说明的话，两个 16px 输入框长得一模一样，谁也不知道自己的字会落在哪。
             一行字说清楚，位置也替他们分开：篇名在页顶、每张标题在块内左栏。 -->
        <p v-if="isAlbumMode" class="album-name-hint">篇名 · 会显示在信息流卡片上</p>

        <!-- 正文：**只有常规格式有**。
             图文格式是「一张照片配一段字」的并排式结构（2026-11-16 用户定稿），
             整篇再套一段配文会让写作面变成两层 —— 那道「写点配文（可留空）」
             既没人知道该写什么，又白占 85px（横屏只有一百多像素可用）。
             常规格式里已经写过的正文不会丢：仍在 newPost.content 里，
             切回常规即可继续写；图文发布时按空正文落库（父层负责）。 -->
        <div
          v-if="!isAlbumMode"
          class="input-group post-body-input-group composer-post-body"
          :class="{ 'has-images': postImages.length > 0 }"
        >
          <div class="composer-body-shell">
            <StickerRichInput
              ref="postContentInputRef"
              class="post-content-input"
              :class="{ 'is-polishing': isBusyPolishing }"
              :style="polishSweepStyle"
              :model-value="String(newPost.content || '')"
              :placeholder="isMobileComposer ? '有什么新鲜事？' : '正文内容...'"
              :readonly="isBusyPolishing"
              :aria-label="isMobileComposer ? '帖子正文' : '正文内容'"
              @update:model-value="handleContentInput"
              @keyup="updateMentionState"
              @click="updateMentionState"
              @focus="updateMentionState"
            />
            <div v-if="contentCharCount > 0" class="composer-char-count">
              {{ contentCharCount }} 字
            </div>
            <div v-if="showMentionMenu && mentionSuggestions.length" class="composer-mention-menu">
              <button
                v-for="username in mentionSuggestions"
                :key="username"
                type="button"
                class="composer-mention-item"
                @click="insertMention(username)"
              >
                @{{ username }}
              </button>
            </div>
          </div>
        </div>
        <!-- 图文格式里唯一可能残留的东西：常规格式写过的正文（这里看不见，但发布会带上）。
             只在真的有字时出现，一行、可一键清掉 —— 不做成第二个输入框。 -->
        <p v-if="isAlbumMode && hasHiddenBody" class="album-body-notice">
          <span>常规格式的正文会作为卷首保留（{{ contentCharCount }} 字）</span>
          <button type="button" class="album-body-clear" @click="updateContent('')">清空</button>
        </p>

        <!-- 智能整理的状态行：生成中 / 收口中 / 已应用（可撤销）/ 出错 / 被挡住。
           流光直接画在标题与正文的文字上（`.is-polishing`），
           这里只承担**文案与撤销入口** —— 不再有预览面板（2026-10-25 用户定稿）。

           ⚠️「快好了」（`isPolishSettling`）这一支不能省：落点之前改写成「已整理」
              是**撒谎**（字还没换），而继续写「正在整理…」又没告诉用户已到最后一步。
              文案在这里承担「即将完成」的告知，撤销按钮则**只**在真正写回后出现。 -->
        <div
          v-if="isBusyPolishing || polishApplied || polishError || polishBlockedNotice"
          class="composer-polish-status"
          :class="{ 'is-running': isBusyPolishing, 'is-applied': polishApplied }"
          role="status"
          aria-live="polite"
        >
          <template v-if="isPolishSettling">
            <Sparkles :size="14" :stroke-width="2.2" aria-hidden="true" />
            <span>快好了，正在收尾…</span>
          </template>
          <template v-else-if="isPolishing">
            <Sparkles :size="14" :stroke-width="2.2" aria-hidden="true" />
            <span>正在智能整理…</span>
          </template>
          <template v-else-if="polishApplied">
            <Sparkles :size="14" :stroke-width="2.2" aria-hidden="true" />
            <span>已智能整理</span>
            <button type="button" class="composer-polish-undo" @click="handleUndoPolish">
              撤销
            </button>
          </template>
          <template v-else-if="polishError">
            <span class="composer-polish-error-text">{{ polishError }}</span>
          </template>
          <template v-else>
            <span class="composer-polish-error-text">{{ polishBlockedNotice }}</span>
          </template>
        </div>

        <input
          ref="postImageInputRef"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          class="post-image-input"
          @change="handleImageChange"
        />
        <input
          ref="postCameraInputRef"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          capture="environment"
          class="post-image-input"
          @change="handleImageChange"
        />

        <div class="post-image-panel">
          <!-- 一行胶片条：横向滑动看全，长按整卡拖动排序（见 useImageStripDrag）。
             指针事件绑在条带上做委托 —— 空白处按下＝横滑，卡片上按下＝可能是拖拽。
             click 走 capture 阶段，用来吞掉"长按/拖动结束后那一次 click"（否则会顺带
             打开全屏预览）。

             ⚠️ 图文格式**不渲染**这一条：照片在卡片流里已经当了一次配字的载体，
             再在顶上画一遍 108px 缩略图 = 同一批照片看两遍、序号标两遍
             （2026-11-16 用户评为「粗糙」的首要来源）。排序/删除改走每块照片上的「⋯」。 -->
          <div
            v-if="!isAlbumMode"
            ref="imageStripRef"
            class="post-image-preview-grid"
            :class="{ 'is-reordering': isImageReordering }"
            @pointerdown="handleImageStripPointerDown"
            @click.capture="handleImageStripClick"
          >
            <TransitionGroup name="composer-image">
              <div
                v-for="(image, index) in postImages"
                :key="image.uploadId || image.url"
                class="post-image-preview-item"
                :class="{ 'is-failed': image.uploadStatus === 'failed' }"
                :data-image-index="index"
              >
                <button
                  v-if="image.url"
                  type="button"
                  class="post-image-preview-open"
                  :aria-label="`预览第 ${index + 1} 张图片大图`"
                  @click="openImagePreview(image)"
                >
                  <img :src="image.url" :alt="`帖子图片 ${index + 1}`" decoding="async" />
                </button>
                <div v-else class="post-image-failed-placeholder">
                  <ImageIcon :size="24" :stroke-width="1.8" aria-hidden="true" />
                  <span>{{ image.name || '图片上传失败' }}</span>
                </div>
                <span class="post-image-drag-handle" aria-hidden="true">
                  <GripVertical :size="15" :stroke-width="2" />
                </span>
                <Transition name="composer-badge">
                  <span
                    v-if="shouldShowImageStatus(image)"
                    class="post-image-status-badge"
                    :class="getImageStatusClass(image)"
                  >
                    <span
                      v-if="getImageStatusClass(image) === 'processing'"
                      class="post-image-card-spinner"
                      aria-hidden="true"
                    ></span>
                    {{ getImageStatusLabel(image) }}
                  </span>
                </Transition>
                <button
                  v-if="image.uploadStatus === 'failed' && image.file"
                  type="button"
                  class="post-image-retry-btn"
                  :disabled="isPostBusy"
                  @click="emit('retry-image', image, index)"
                >
                  <RefreshCcw :size="14" :stroke-width="2.3" aria-hidden="true" />
                  <span>重试</span>
                </button>
                <!-- 画笔角标：再编辑（有本地文件且不在忙态才可进；编辑会重启该图管线）。
                     放在右下角，与右上角删除钮隔 62px（108px 瓦片上），不会误触；
                     大图预览里也有一个同功能入口（两处都能进） -->
                <button
                  v-if="image.file && !isPostBusy"
                  type="button"
                  class="post-image-edit-btn"
                  :aria-label="`编辑第 ${index + 1} 张图片`"
                  @click="openImageEditor(image, index)"
                >
                  <Pencil :size="14" :stroke-width="2.4" aria-hidden="true" />
                </button>
                <div
                  v-if="canReorderImage(image)"
                  class="post-image-sort-actions"
                  aria-label="调整图片顺序"
                >
                  <button
                    type="button"
                    class="post-image-sort-btn"
                    :disabled="isPostBusy || index === 0"
                    :aria-label="`将第 ${index + 1} 张图片前移`"
                    @click="requestImageReorder(index, index - 1)"
                  >
                    <ArrowLeft :size="15" :stroke-width="2.2" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="post-image-sort-btn"
                    :disabled="isPostBusy || index === postImages.length - 1"
                    :aria-label="`将第 ${index + 1} 张图片后移`"
                    @click="requestImageReorder(index, index + 1)"
                  >
                    <ArrowRight :size="15" :stroke-width="2.2" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  class="post-image-remove-btn"
                  :disabled="isPostBusy"
                  @click="emit('remove-image', image, index)"
                >
                  ×
                </button>
              </div>
            </TransitionGroup>

            <!-- ✨ 新增：添加更多图片方框 -->
            <button
              v-if="postImages.length < maxPostImages"
              type="button"
              class="post-image-add-more-card"
              :disabled="isPostBusy"
              @click="handleImagePickerRequest"
              aria-label="添加更多图片"
            >
              <Plus :size="32" :stroke-width="1.5" aria-hidden="true" />
              <span class="add-more-label">添加图片</span>
            </button>
          </div>
          <div v-if="failedImageEntries.length" class="post-image-upload-errors" role="alert">
            <p
              v-for="{ image, index } in failedImageEntries"
              :key="image.uploadId || image.url || `failed-${index}`"
              class="post-image-upload-error"
            >
              第 {{ index + 1 }} 张图片：{{ image.uploadError }}
            </p>
          </div>
          <div
            v-if="postImageUploadStatus || isUploadingPostImage"
            class="post-image-upload-status"
          >
            <div class="post-image-upload-status-row">
              <HomeCatMascot v-if="isHomeCatTheme" type="uploading" size="sm" decorative />
              <BohSpinner v-if="isUploadingPostImage" :size="18" />
              <span>{{ postImageUploadStatus }}</span>
            </div>
            <div v-if="isUploadingPostImage" class="post-image-upload-progress-bar">
              <div class="post-image-upload-progress-fill"></div>
            </div>
          </div>
          <!-- 图文格式的「清空」在卡片流尾部（见 `.album-flow-foot`）——那里它和
               「共 N 张 · 已写 k」是同一行，语义是一对：进度 ↔ 重置，而不是一个
               孤零零浮在图片区下面的灰药丸。 -->
          <button
            v-if="!isAlbumMode && postImages.length > 0"
            type="button"
            class="post-image-clear-btn"
            :disabled="isPostBusy"
            @click="requestClearImages"
          >
            清空图片
          </button>
        </div>

        <!-- 图文格式的主体 ── **卡片流**：一张照片一块，图在上、这一张的字在下。
             版式与阅读层（AlbumReader 的 `.album-entry`）同构 ⇒「写完看到的就是发出去的」。

             2026-11-16（第三版）删掉了两样东西，都是「同一批照片被要求看两遍」：
             · 上面那条 108px 缩略图条（照片在块里已经是主角，序号也已经在图角标了）；
             · 「缩略图选一张 + 下面填一张」的两段式（要连点四下才能给三张配完字）。
             没有照片时**也渲染**，第一块就是「＋ 添加照片」——空态不再是 760px 黑洞，
             入口也不用去底栏那个 12.5px 的文字按钮里找。 -->
        <div v-if="isAlbumMode" class="album-flow">
          <AlbumEntryBlock
            v-for="(image, index) in postImages"
            :key="image.uploadId || image.url || `album-${index}`"
            :image="image"
            :entry="albumEntryList[index]"
            :index="index"
            :total="postImages.length"
            :busy="isPostBusy"
            :editable="Boolean(image.file) && !isPostBusy"
            @update="(field, value) => updateAlbumEntryAt(index, field, value)"
            @remove="emit('remove-image', image, index)"
            @retry="emit('retry-image', image, index)"
            @edit="openImageEditor(image, index)"
            @preview="openImagePreview(image)"
            @move="(delta) => requestImageReorder(index, index + delta)"
          />

          <button
            v-if="postImages.length < maxPostImages"
            type="button"
            class="album-add-card"
            :disabled="isPostBusy"
            :aria-label="`添加照片，已添加 ${postImages.length} 张，最多 ${maxPostImages} 张`"
            @click="handleImagePickerRequest"
          >
            <span class="album-add-plus" aria-hidden="true">
              <Plus :size="20" :stroke-width="1.8" />
            </span>
            <span class="album-add-label">
              添加照片 · {{ postImages.length }} / {{ maxPostImages }}
            </span>
          </button>

          <!-- 尾部只在真有照片时出现：空态里「还没有照片」是废话 ——
               上面那个虚线块自己就说清了（`0 / 10`），这里再说一遍只是噪音。 -->
          <div v-if="postImages.length" class="album-flow-foot">
            <span class="album-flow-summary">{{ albumFlowSummary }}</span>
            <button
              type="button"
              class="album-flow-clear"
              :disabled="isPostBusy"
              @click="requestClearImages"
            >
              全部清空
            </button>
          </div>
        </div>

        <!-- 今日图片额度（plans/047）：只在「已经有图」或「已经用完」时出现，
             空态不打扰；数值来自服务端 image_quota_status()，与触发器同口径。 -->
        <p
          v-if="dailyQuotaHint"
          class="post-image-daily-quota"
          :class="{ 'is-exhausted': dailyImageRemaining === 0 }"
        >
          {{ dailyQuotaHint }}
        </p>

        <div v-if="postLocation" class="post-location-bar">
          <MapPin :size="14" :stroke-width="2" />
          <span class="post-location-text">{{ postLocation.name }}</span>
          <button
            type="button"
            class="post-location-bar-remove"
            aria-label="移除位置"
            @click="removeLocation"
          >
            ×
          </button>
        </div>
      </div>

      <div class="editor-footer">
        <div class="composer-action-meta">
          <!-- 图文那句解释已经在正文流里（见 `.album-mode-hint`），底栏不再重复 -->
          <span v-if="!isEditMode && !isAlbumMode" class="composer-action-tip"
            >试试智能整理，把草稿梳理得更清楚</span
          >
        </div>
        <div class="editor-submit-group">
          <div class="composer-actions" @click.stop>
            <button
              type="button"
              class="composer-action-btn"
              :class="{ 'is-full': postImages.length >= maxPostImages }"
              :disabled="isPostBusy || postImages.length >= maxPostImages"
              title="图片"
              :aria-label="`从相册选择图片，已添加 ${postImages.length} 张，最多 ${maxPostImages} 张`"
              @click="handleImagePickerRequest"
            >
              <ImageIcon :size="19" :stroke-width="1.8" aria-hidden="true" />
              <span v-if="postImages.length" class="composer-action-count">{{
                postImages.length
              }}</span>
            </button>
            <!-- 表情：图文格式没有正文（配字归每张照片），插不进 token，故只常规格式出现 -->
            <StickerPicker
              v-if="!isAlbumMode"
              variant="bar"
              :disabled="isPostBusy"
              :at-limit="stickerAtLimit"
              placement="top-end"
              @insert="handleStickerInsert"
            />
            <!-- 智能整理整理的是「标题 + 正文」，图文格式没有正文 —— 留着只会整理一个标题，
                 却占掉横屏底栏本就紧张的一格。 -->
            <button
              v-if="!isAlbumMode"
              type="button"
              class="composer-action-btn composer-polish-action"
              :disabled="isPostBusy || isBusyPolishing || !hasPostContent"
              :title="isBusyPolishing ? '正在整理' : '智能整理'"
              :aria-label="isBusyPolishing ? '正在整理' : '智能整理标题和正文'"
              @click="startPolish"
            >
              <Sparkles :size="19" :stroke-width="2" aria-hidden="true" />
            </button>
            <div v-if="!isEditMode" class="composer-more-wrap">
              <!-- 「更多」面板走 BohDropdown panel 变体（plans/045 A2，2026-11-28 拍板保网格）：
                   定位/翻转/窄屏上拉/外点/Esc/焦点归还/材质归壳，网格布局与动作项留在本组件 -->
              <BohDropdown
                v-model="showMoreMenu"
                variant="panel"
                placement="top-end"
                min-width="280px"
                label="更多选项"
              >
                <template #trigger="{ open, toggle }">
                  <button
                    type="button"
                    class="composer-action-btn composer-more-btn"
                    :class="{ active: open }"
                    title="更多"
                    aria-label="更多选项"
                    :aria-expanded="open"
                    aria-haspopup="menu"
                    @click="toggle"
                  >
                    <MoreHorizontal :size="19" :stroke-width="2" aria-hidden="true" />
                  </button>
                </template>
                <template #head="{ close }">
                  <div class="more-panel-header">
                    <span>更多选项</span>
                    <button type="button" class="more-close-btn" aria-label="关闭" @click="close()">
                      <X :size="18" :stroke-width="2" aria-hidden="true" />
                    </button>
                  </div>
                </template>
                <template #default="{ close }">
                  <!-- 标签从底栏按钮收进来（2026-11-30）：它本来就该是个浮层，
                       和「更多」并存等于两个浮层管一件事。改成面板顶部的胶囊行，
                       选中态一眼可见，且换标签不用关面板。 -->
                  <div v-if="forumTagOptions.length" class="more-tag-group">
                    <span class="more-group-label"
                      >标签{{ selectedTagLabel ? ` · ${selectedTagLabel}` : '' }}</span
                    >
                    <div class="more-tag-chips" role="radiogroup" aria-label="选择帖子标签">
                      <button
                        v-for="tag in forumTagOptions"
                        :key="tag.value"
                        type="button"
                        role="radio"
                        class="more-tag-chip"
                        :class="{ active: selectedPostTag === tag.value }"
                        :aria-checked="selectedPostTag === tag.value"
                        @click="handleTagSelect(tag.value)"
                      >
                        {{ tag.label }}
                      </button>
                    </div>
                  </div>
                  <div class="more-menu-list">
                    <button
                      v-if="!isAlbumMode"
                      type="button"
                      role="menuitem"
                      class="more-menu-item"
                      @click="
                        focusContentAndMention();
                        close();
                      "
                    >
                      <AtSign :size="18" :stroke-width="2" aria-hidden="true" />
                      <span class="more-menu-label">提及用户</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="more-menu-item"
                      :disabled="isLocating"
                      @click="
                        handleLocationClick();
                        close();
                      "
                    >
                      <BohSpinner v-if="isLocating" :size="18" />
                      <MapPin v-else :size="18" :stroke-width="2" aria-hidden="true" />
                      <span class="more-menu-label">{{
                        postLocation ? '更换位置' : '添加位置'
                      }}</span>
                    </button>
                    <button
                      v-if="isMobileComposer"
                      type="button"
                      role="menuitem"
                      class="more-menu-item"
                      :class="{ 'is-full': postImages.length >= maxPostImages }"
                      :disabled="isPostBusy || postImages.length >= maxPostImages"
                      @click="
                        handleCameraRequest();
                        close();
                      "
                    >
                      <Camera :size="18" :stroke-width="2" aria-hidden="true" />
                      <span class="more-menu-label">拍照</span>
                    </button>
                  </div>
                </template>
              </BohDropdown>
            </div>
          </div>
          <!-- 发布按钮。降级后不再有「上一步 / 下一步」——
               格式在顶部切换、内容一屏写完，底栏只留一个主行动。 -->
          <div class="composer-submit-row">
            <button
              class="post-btn boh-press-sm"
              @click="handleSubmit"
              :disabled="isPostBusy || postCooldownSeconds > 0"
              :aria-busy="isPostBusy"
            >
              <span class="post-btn-label">{{ submitButtonLabel }}</span>
              <BohSpinner v-if="isSubmitting" :size="14" style="color: #ffffff" />
              <!-- 提交中的进度弧：沿按钮边框转一圈。不放「文案替换」——
                   文字跳变是断裂，一圈弧是「正在处理」的连续信号 -->
              <span v-if="isSubmitting" class="post-btn-progress" aria-hidden="true"></span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="login-prompt-card glass-panel" @click="handleLogin">
      <div class="prompt-content">
        <div class="lock-icon">🔒</div>
        <div class="prompt-text">
          <h3>登录以参与讨论</h3>
          <p>加入社区，分享你的方块世界故事。</p>
        </div>
        <button class="login-trigger-btn">立即登录</button>
      </div>
    </div>

    <!-- 位置选择面板走 BohModal（plans/045 A3）：遮罩/滚锁/Esc/焦点陷阱/窄屏 Sheet 归壳。
         窄屏断点从手写 ≤900 统一到壳的 ≤560（Shop 九份弹层同款口径），561–900 档
         从贴底变居中卡是有意统一、不是回归；标题与关闭钮用壳默认头部 -->
    <BohModal v-model="showLocationPanel" title="添加位置" max-width="360px" flush>
      <div class="location-body">
        <div class="location-search-wrap">
          <input
            ref="locationSearchInputRef"
            v-model="locationSearchQuery"
            type="text"
            class="location-search-input"
            placeholder="搜索城市或地点…"
            @input="onLocationSearchInput"
          />
        </div>

        <div v-if="isSearchingLocation" class="location-panel-status">搜索中…</div>

        <div v-else-if="locationSearchResults.length" class="location-search-results">
          <button
            v-for="result in locationSearchResults"
            :key="result.lat + result.lng"
            type="button"
            class="location-result-item"
            @click="selectSearchResult(result)"
          >
            <MapPin :size="16" :stroke-width="2" />
            <span class="location-result-name">{{ result.shortName }}</span>
          </button>
        </div>

        <div v-else class="location-default-actions">
          <button
            type="button"
            class="location-action-btn"
            :disabled="isLocating"
            @click="handleAddLocation"
          >
            <BohSpinner v-if="isLocating" :size="16" />
            <span v-else>使用GPS定位</span>
          </button>
        </div>

        <div v-if="postLocation" class="location-current">
          <div class="location-current-info">
            <MapPin :size="16" :stroke-width="2" />
            <span>{{ postLocation.name }}</span>
          </div>
          <button type="button" class="location-remove-btn" @click="removeLocation">移除</button>
        </div>

        <div v-if="locationError" class="location-panel-error">{{ locationError }}</div>
      </div>
    </BohModal>

    <Teleport to="body">
      <transition name="fade">
        <div v-if="previewImage" class="composer-image-preview-overlay" @click="closeImagePreview">
          <section class="composer-image-preview-modal" aria-label="发布前图片预览" @click.stop>
            <button
              type="button"
              class="composer-image-preview-close"
              aria-label="关闭图片预览"
              @click="closeImagePreview"
            >
              <X :size="22" :stroke-width="2.2" aria-hidden="true" />
            </button>
            <img
              :src="currentPreviewImageUrl"
              :alt="previewImage.name || '发布前图片预览'"
              decoding="async"
              loading="lazy"
            />
            <div class="composer-image-preview-meta">
              <span>帖子图片</span>
              <strong>{{
                previewImage.format ? previewImage.format.toUpperCase() : 'IMAGE'
              }}</strong>
            </div>
            <!-- 编辑入口从缩略图角标搬到了这里：缩略图上原来「画笔 + 删除」两个
                 小圆点只隔 12px，触屏上很难分清楚（用户反馈误触）。看大图的
                 时候顺手点编辑，动作语义也更顺 -->
            <div v-if="previewImage?.file" class="composer-image-preview-actions">
              <button
                type="button"
                class="composer-image-preview-edit"
                :disabled="isPostBusy"
                @click="editPreviewImage"
              >
                <Pencil :size="16" :stroke-width="2.2" aria-hidden="true" />
                <span>编辑</span>
              </button>
            </div>
          </section>
        </div>
      </transition>
    </Teleport>

    <!-- 图片编辑器：确认页（选图后）与单图再编辑（网格画笔角标）共用 -->
    <ImageEditModal
      :visible="Boolean(imageEditRequest)"
      :mode="imageEditRequest?.mode || 'confirm'"
      :files="imageEditRequest?.files || []"
      @close="closeImageEditRequest"
      @confirm="handleImageEditConfirm"
      @save="handleImageEditSave"
    />
  </section>
</template>

<style scoped>
/* 共享样式层：styles/*.css 按组件各自 scoped @import（架构现状，说明见 base.css 顶部）。
   本组件还被 PostDetail 页独立使用（脱离 ForumMain），因此这里的 @import 是功能性的，勿删。 */
@import '../styles/composer.css';
@import '../styles/replies-responsive.css';
</style>

<style>
/* 「智能整理」的文字流光 + 状态行 —— 非 scoped 的理由见文件头（无 @property 依赖，
   但保持与 ForumMain 的共享层一致：这些类名同时出现在 PostComposer 与
   PostDetail 的编辑弹层里，scoped 会给它们各加一套 [data-v] 前缀）。 */
@import '../styles/post-polish-sweep.css';
</style>

<style scoped>
/* 组件私有样式：仅 PostComposer 模板使用（与上一块共享层刻意分块） */
/* 今日图片额度提示（plans/047）：做成小胶囊，用 --ink 而不是 --muted ——
   12px 的 --muted 在浅色底上只有 3:1 出头，用户反馈「看不清」。
   只在有图/用完时出现，不抢正文视线。 */
.post-image-daily-quota {
  display: inline-flex;
  align-items: center;
  margin: 8px 0 0;
  padding: 3px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.5;
}
.post-image-daily-quota.is-exhausted {
  background: var(--boh-danger-soft);
  color: var(--boh-danger);
}
.post-image-upload-errors {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--boh-danger);
  border-radius: 12px;
  background: var(--boh-danger-soft);
  color: var(--boh-danger);
}
.post-image-upload-error {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

/* 图片占位入口：液态玻璃 — 统一走 --liquid-* token，主色与全站一致（iOS 蓝） */
.post-image-add-more-card {
  width: 100%;
  aspect-ratio: 1 / 1;
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  border-radius: 20px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  color: var(--apple-blue, var(--boh-accent));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    transform 0.2s ease,
    box-shadow 0.2s ease;
  padding: 0;
  min-height: 0;
  box-sizing: border-box;
  box-shadow:
    var(--liquid-highlight-subtle, inset 0 1px 0 rgba(255, 255, 255, 0.55)),
    var(--liquid-shadow-sm, 0 8px 24px rgba(15, 23, 42, 0.06));
}

.post-image-add-more-card:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, 0.85);
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
  transform: translateY(-1px);
  box-shadow:
    var(--liquid-highlight, inset 0 1px 0 rgba(255, 255, 255, 0.86)),
    0 12px 28px rgba(15, 23, 42, 0.09);
}

.post-image-add-more-card:active:not(:disabled) {
  transform: scale(0.97);
}

.post-image-add-more-card:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.add-more-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--liquid-text-tertiary, #8b9098);
  line-height: 1.2;
}

/* 位置选择面板：壳在 BohModal（遮罩/滚锁/Esc/Sheet 归壳），这里只留内容件 */
.location-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 22px;
}

.location-search-wrap {
  margin-bottom: 12px;
}

.location-search-input {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 14px;
  border: 1px solid var(--liquid-border-hairline, rgba(0, 0, 0, 0.08));
  border-radius: 14px;
  font-size: 14px;
  outline: none;
  /* 面/字/焦点环走 token：手写期硬编码白底黑字 + 蓝环，暗色下是刺眼浅灰块
     （存量缺陷，本批顺手修；亮色三值与旧版逐项等值） */
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.8));
  color: var(--liquid-text-primary, #1d1d1f);
  transition: border-color 0.2s;
}

.location-search-input:focus {
  border-color: var(--boh-accent, var(--boh-accent));
}

.location-panel-status {
  padding: 12px 0;
  font-size: 13px;
  color: #86868b;
  text-align: center;
}

.location-search-results {
  display: grid;
  gap: 4px;
  max-height: 220px;
  overflow-y: auto;
}

.location-result-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: none;
  border-radius: 12px;
  background: transparent;
  color: #1d1d1f;
  font-size: 14px;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.2s;
}

.location-result-item:hover {
  background: rgba(0, 0, 0, 0.05);
}

.location-result-name {
  font-weight: 600;
  line-height: 1.3;
}

.location-default-actions {
  display: grid;
  gap: 8px;
  padding: 4px 0;
}

.location-action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 12px;
  border: none;
  border-radius: 14px;
  background: var(--boh-accent);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: opacity 0.2s;
}

.location-action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.location-current {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.04);
}

.location-current-info {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #1d1d1f;
}

.location-remove-btn {
  border: none;
  background: none;
  color: #ef4444;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 8px;
  transition: background-color 0.2s;
}

.location-remove-btn:hover {
  background: rgba(239, 68, 68, 0.1);
}

.location-panel-error {
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(239, 68, 68, 0.1);
  color: #ef4444;
  font-size: 12px;
  font-weight: 600;
}

/* 编辑器位置显示条 */
.post-location-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  margin: 4px 0;
  border-radius: 10px;
  background: rgba(0, 113, 227, 0.06);
  color: var(--boh-accent);
  font-size: 13px;
  font-weight: 600;
}

.post-location-text {
  flex: 1;
  line-height: 1.3;
}

.post-location-bar-remove {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--boh-accent);
  font-size: 15px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.2s;
}
.post-location-bar-remove:hover {
  background: rgba(0, 113, 227, 0.12);
}
/* 位置面板窄屏内衬：壳（≤560）管贴底形态与宽度，这里只跟内衬与安全区 */
@media (max-width: 560px) {
  .location-body {
    padding: 24px 20px;
    padding-bottom: max(20px, env(safe-area-inset-bottom));
  }
}

.auto-save-hint {
  font-size: 12px;
  color: #86868b;
  font-weight: 500;
  padding: 0 4px;
  margin-right: 12px;
  white-space: nowrap;
}

/* ---- 编辑模式关闭按钮 ---- */
.editor-close-btn {
  width: 32px;
  height: 32px;
  margin-left: auto;
  flex-shrink: 0;
  border: none;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.06);
  color: #6e6e73;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color 0.2s,
    color 0.2s,
    transform 0.2s;
}

.editor-close-btn:hover {
  background: rgba(0, 0, 0, 0.12);
  color: #1d1d1f;
  transform: rotate(90deg);
}

/* ---- 更多菜单：网格布局与动作项（壳与材质在 BohDropdown panel 变体） ---- */
.more-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  font-size: 14px;
  font-weight: 800;
  /* 文字色不写死：跟随壳的 --liquid-text-primary（暗色自动翻转。
     手写期硬编码 #1d1d1f 且无暗色覆盖，暗色下压深底不可读——存量缺陷，本批顺手修） */
}

.more-close-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.06);
  color: var(--liquid-text-secondary, #6e6e73);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color 0.2s,
    color 0.2s;
}

.more-close-btn:hover {
  background: rgba(0, 0, 0, 0.1);
  color: #1d1d1f;
}

/* ── 标签（从底栏收进面板，2026-11-30）── */
.more-tag-group {
  padding: 2px 2px 10px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
}

.more-group-label {
  display: block;
  font-size: 11px;
  font-weight: 700;
  color: var(--liquid-text-secondary, #6e6e73);
  margin-bottom: 8px;
}

.more-tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.more-tag-chip {
  min-height: 30px;
  padding: 0 12px;
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  border-radius: 999px;
  background: transparent;
  color: var(--liquid-text-primary, #1d1d1f);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition:
    background-color var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease,
    transform 200ms var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1));
}

.more-tag-chip:hover {
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
}

.more-tag-chip:active {
  transform: scale(0.95);
}

.more-tag-chip.active {
  background: var(--liquid-text-primary, #1d1d1f);
  border-color: var(--liquid-text-primary, #1d1d1f);
  color: var(--liquid-bg-strong, #ffffff);
}

.more-menu-list {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.more-menu-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 56px;
  padding: 10px 8px;
  border: none;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.04);
  /* 文字色继承壳的 --liquid-text-primary（暗色翻转，理由见 .more-panel-header 注） */
  cursor: pointer;
  transition:
    background-color var(--duration-fast, 180ms) ease,
    transform 220ms var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1));
}

.more-menu-item:hover {
  background: rgba(0, 0, 0, 0.08);
  transform: translateY(-2px);
}

.more-menu-item:active:not(:disabled) {
  transform: scale(0.95);
}

.more-menu-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  transform: none;
}

.more-menu-item.is-full {
  color: #ff3b30;
}

.more-menu-label {
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
}

/* 窄屏档：面板变宽（宽度由壳的 Sheet 管），网格 3→4 列、条目抬高。
   ⚠️ 这块必须放在上面的基础规则**之后** —— 同级特异性靠源码顺序取胜，
   挪到前面会让 3 列在窄屏压过 4 列（E3 当场抓过）。 */
@media (max-width: 900px) {
  .more-menu-list {
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }

  .more-menu-item {
    min-height: 80px;
    padding: 16px 12px;
    gap: 8px;
  }

  .more-menu-label {
    font-size: 13px;
  }
}

/* slide-up-popover 动画（从按钮上方弹出） */
.slide-up-popover-enter-active,
.slide-up-popover-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

.slide-up-popover-enter-from,
.slide-up-popover-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

.slide-up-popover-enter-to,
.slide-up-popover-leave-from {
  opacity: 1;
  transform: translateY(0);
}

/* ── 影集「逐张配字」编辑区 ───────────────────────────────────────────────
   版式与信息流卡片 / 阅读层同构：缩略图条选张，下面四个字段写这一张。
   颜色走 token（--liquid-*）+ 少量中性灰，暗色由 [data-theme='dark'] 改写。 */
.composer-mode-switch {
  display: inline-flex;
  /* 父级是 flex column（align-items: stretch），inline-flex 作为 flex item 也会被拉满整行
     ⇒ 胶囊会横跨卡片、看起来像一条分隔条。显式靠左收成内容宽。 */
  align-self: flex-start;
  gap: 4px;
  margin: 4px 0 14px;
  padding: 3px;
  border-radius: 999px;
  /* 2026-11-15：原来是「白底胶囊 + 白底选中 + 淡阴影」，放在纯白编辑区里
     几乎看不出选中态（用户反馈「不够清晰」）。容器改浅灰、选中态改实心深色。 */
  background: rgba(15, 23, 42, 0.05);
  border: 1px solid rgba(15, 23, 42, 0.06);
}

.composer-mode-btn {
  border: 0;
  background: none;
  padding: 6px 18px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--liquid-text-secondary, #6b6b70);
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.composer-mode-btn[aria-selected='true'] {
  background: var(--liquid-text-primary, #1d1d1f);
  color: #ffffff;
  /* 扁平：选中态靠实心反色表达，不再叠一层投影 */
}

[data-theme='dark'] .composer-mode-switch {
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.08);
}

[data-theme='dark'] .composer-mode-btn[aria-selected='true'] {
  background: #f2f2f7;
  color: #16161e;
}

/* 底栏推进器：只负责「下一步 / 上一步」，发布永远在第三步。
   与发布按钮同一行 —— 竖屏底栏是 block 布局，多一行会把按钮挤出去（实测）。
   ⚠️ 不要写 `width: 100%`：桌面底栏是 inline-flex，宽 100% 会和 `.composer-actions`
   抢同一段空间，动作按钮会横向溢出**盖住**「上一步」（实测：按钮在 DOM 里、屏幕上没有）。 */
.composer-submit-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 0 0 auto;
}

.composer-submit-row .post-btn {
  flex: 1 1 auto;
  min-width: 0;
  width: auto;
  margin-left: 0;
}

/* 暗色：**一条都不用补**。
   上面那套扁平材质全部从 --liquid-text-primary 现混（暗色它翻成浅色），
   主按钮的底/字走 text-primary + bg-primary 组合，暗色自动反色 ——
   所以原先这段 --album-chip / --album-sheen / 玻璃片 / 镜面线 / 主按钮反色
   五组覆盖整段删除（2026-11-16 极简扁平改版）。少一段覆盖 = 少一处会漂的地方。 */

/* 图文的唯一一句解释：安静、不抢标题的注意力。 */
.album-mode-hint {
  margin: -4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--liquid-text-tertiary, #8a8a8e);
}

/* 篇名字段的一行说明：它是**篇名**（会出现在信息流卡片上），不是每张的标题。
   两个层级靠位置分开，这行字只补一句「它会落在哪」。 */
.album-name-hint {
  margin: -6px 0 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--liquid-text-tertiary, #8a8a8e);
}

/* ── 图文卡片流（图文格式的主体）─────────────────────────────────────────────
   一张照片一块，图在上、这一张的字在下，版式照抄阅读层 `.album-entry`
   （文字 `30% / 1fr` 两栏）⇒「写完看到的就是发出去的」。

   2026-11-16（第三版）在这一段里**删掉两样东西**，都是「同一批照片被看两遍」：
   · 顶上那条 108px 缩略图条（照片已经是块里的主角，序号也在图角标过了）；
   · 「缩略图选一张 + 下面填一张」的两段式（给三张配完字要连点四下）。
   本段只管**块与块之间**的节奏；块内部的一切住在 AlbumEntryBlock.vue。
   材质一律从 --liquid-text-primary 现混：暗色它翻成浅色，此区一条覆盖都不用补。 */
.album-flow {
  display: flex;
  flex-direction: column;
  /* 块间距：阅读层块间是 60px（纯阅读节奏），编辑态还要给「⋯」菜单留落点，
     24px 够分块又不散 */
  gap: 24px;
  padding-top: 4px;
}

/* 「＋ 添加照片」：图文格式**唯一**的图像入口，也是空态的第一块。
   虚线而不是实心卡 —— 它表示「这里还空着」，不是「这里有一张图」。 */
.album-add-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  min-height: 104px;
  padding: 16px;
  border: 1px dashed color-mix(in srgb, var(--liquid-text-primary, #1d1d1f) 22%, transparent);
  border-radius: 3px;
  background: none;
  color: var(--liquid-text-secondary, #6b6b70);
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    color 0.18s ease,
    background-color 0.18s ease;
}

.album-add-card:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--liquid-text-primary, #1d1d1f) 40%, transparent);
  color: var(--liquid-text-primary, #1d1d1f);
  background: color-mix(in srgb, var(--liquid-text-primary, #1d1d1f) 3%, transparent);
}

.album-add-card:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.album-add-plus {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid currentColor;
  opacity: 0.7;
}

.album-add-label {
  font-size: 12px;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}

/* 尾部：进度 ↔ 重置，成对出现（不再是一颗孤零零的灰药丸） */
.album-flow-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: -6px;
}

.album-flow-summary {
  font-size: 11.5px;
  color: var(--liquid-text-tertiary, #8a8a8e);
  font-variant-numeric: tabular-nums;
}

.album-flow-clear {
  padding: 4px 10px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--liquid-text-tertiary, #8a8a8e);
  font-size: 11.5px;
  cursor: pointer;
  transition:
    color 0.18s ease,
    background-color 0.18s ease;
}

.album-flow-clear:hover:not(:disabled) {
  color: var(--danger, #d93025);
  background: color-mix(in srgb, var(--danger, #d93025) 8%, transparent);
}

.album-flow-clear:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ── 宽屏 / 桌面：内容列收成 620px 居中 ─────────────────────────────────────
   与阅读层 `.album-sheet { max-width: 620px }` 同宽 —— 编辑器和阅读页同一个度量，
   写完搬过去不会「行宽变了」。顺带治掉一条实测故障：标题那边的字数计数是绝对
   定位贴标题组右边缘，卡片铺满 1030px 时它会飘到内容右侧 1000px 外（2026-11-16）。 */
@media (min-width: 900px) {
  .is-album-flow .composer-content-scroll,
  .is-album-flow .editor-footer {
    /* ⚠️ `width: 100%` 不能省：`.editor-card` 是带 `align-items: center` 的列向 flex，
       只有 `max-width` 时这个子项会**收缩到内容宽度**（实测只剩 180px，比手机还窄）——
       `max-width` 只是上限，不是宽度。 */
    width: 100%;
    max-width: 620px;
    margin-inline: auto;
  }

  /* 620px 宽的行在桌面上 24px 的块间距会「粘」在一起（阅读层是 60px）——
     不是同一屏的两种密度，只是同一份内容在更宽的行里需要更长的呼吸。 */
  .album-flow {
    gap: 34px;
  }
}

/* 常规格式写过的正文在图文格式里不该「凭空消失」：给一行说明 + 一键清空，
   但绝不再长出一个输入框（那正是 2026-11-16 删掉的那块）。 */
.album-body-notice {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  font-size: 11.5px;
  color: var(--liquid-text-tertiary, #8a8a8e);
}

.album-body-clear {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--liquid-text-secondary, #6b6b70);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

/* ── 图文格式里让出「问候行」 ──────────────────────────────────────────────
   图文的开头是「格式切换 → 篇名 → 一块张照片」，问候行（头像 + 「今天想和大家
   分享什么？」）在这里既没有信息量、又要占 105px（2026-11-16 实测：390×844 因此
   把下面第一个输入框压到折叠线以下）。常规格式保留 —— 那里它是唯一的
   「这是发帖页」提示。 */
.is-album-flow .editor-header {
  display: none;
}

/* ── 矮横屏的纵向收紧 ─────────────────────────────────────────────────────
   1024×640 的可视滚动区只有 ~377px，图文格式再省一档外边距。 */
@media (orientation: landscape) and (max-height: 760px) {
  .is-album-flow .editor-card {
    padding-top: 16px;
    padding-bottom: 16px;
  }

  .mobile-composer-overlay.is-album-mode .composer-content-scroll {
    gap: 8px;
  }
}
</style>
