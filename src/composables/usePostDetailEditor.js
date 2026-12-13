/**
 * 帖子详情「编辑态」—— 状态、图片队列与保存链路。
 *
 * 2026-12-13 从 PostDetailMain.vue 原样搬出（P1 结构收敛），行为零改动：
 * 宿主只负责传 refs 与回调，模板绑定名不变。
 */
import { ref, watch } from 'vue';
import { isForumPortraitComposer } from '@/utils/forum-viewport.js';
import { normalizeForumTag } from '@/utils/api/forum-format.js';
import { extractDisplayPostBody, extractDisplayPostTitle } from '@/utils/forum-post-format.js';
import { restoreImageAtPosition } from '@/utils/forum-helpers.js';
import { uploadForumImage } from '@/utils/api/forum-images-api.js';
import {
  updatePost,
  updateForumPostImages,
  markForumImagesPendingRecheck,
  enqueueForumImageRecheck,
} from '@/utils/api/forum-api.js';
import { supabase } from '@/utils/supabase-client.js';
import { logger } from '@/utils/logger.js';

export function usePostDetailEditor({
  post,
  detailImages,
  canManagePost,
  initialEdit,
  editImageLimit,
  route,
  router,
  userInfo,
  showModal,
  requestConfirm,
  closePostMenu,
  fetchPostDetail,
  emitProfileSync,
  clearForumFeedSnapshots,
  dispatchPostUpdated,
}) {
  const isEditingPost = ref(false);
  const editNewPost = ref({ title: '', content: '' });
  const editSelectedPostTag = ref('daily');
  const editPostImages = ref([]);
  const editRemovedExistingIds = ref(new Set());
  const isEditSubmitting = ref(false);
  const isEditUploadingPostImage = ref(false);
  const editImageUploadStatus = ref('');
  // 竖屏编辑器形态：单源判据（与论坛的竖屏发布排版同源），变化由宿主订阅驱动
  const isEditPortrait = ref(typeof window !== 'undefined' ? isForumPortraitComposer() : false);

  const startEditPost = () => {
    closePostMenu();
    if (!post.value) return;
    const title = extractDisplayPostTitle(post.value);
    const body = extractDisplayPostBody(post.value);
    editNewPost.value = { title, content: body };
    editSelectedPostTag.value = normalizeForumTag(post.value.tag) || 'daily';
    // 已有图片（detailImages 来自 getForumPostImages，已 normalize）
    editPostImages.value = detailImages.value.map((image) => ({
      ...image,
      isExisting: true,
      uploadStatus: 'approved',
      sortOrder: image.sortOrder,
    }));
    editRemovedExistingIds.value = new Set();
    editImageUploadStatus.value = '';
    isEditUploadingPostImage.value = false;
    // 打开编辑时同步一次最新判据（订阅已实时维护，这里防御性刷新）
    isEditPortrait.value = isForumPortraitComposer();
    isEditingPost.value = true;
  };

  /* 横屏弹窗入口（2026-11-05）：详情以弹窗形态挂载，编辑标记走 prop 而不是 query。 */
  watch(
    () => [post.value?.id, initialEdit(), canManagePost.value],
    ([postIdValue, wantEdit, canManage]) => {
      if (!postIdValue || !wantEdit || !canManage) return;
      if (isEditingPost.value) return;
      startEditPost();
    },
    { immediate: true },
  );

  /* 从主页作品卡的「⋯ → 编辑」进来（2026-11-05）：带 `?edit=1` 的路由，
     详情加载完成且本人可管理时自动展开编辑态 —— 用户点的是「编辑」，不该先看到阅读态。
     处理完立刻把 query 里的 edit 抹掉：否则刷新或从浏览器返回会又跳进编辑器。 */
  watch(
    () => [post.value?.id, route.query.edit, canManagePost.value],
    ([postId, editFlag, canManage]) => {
      if (!postId || String(editFlag || '') !== '1' || !canManage) return;
      if (isEditingPost.value) return;
      const nextQuery = { ...route.query };
      delete nextQuery.edit;
      void router.replace({ query: nextQuery });
      startEditPost();
    },
    { immediate: true },
  );

  const hasEditUnsavedChanges = () => {
    if (!post.value) return false;
    if (String(editNewPost.value.title || '') !== extractDisplayPostTitle(post.value)) return true;
    if (String(editNewPost.value.content || '') !== extractDisplayPostBody(post.value)) return true;
    if (editPostImages.value.length !== detailImages.value.length) return true;
    if (editRemovedExistingIds.value.size > 0) return true;
    if (editPostImages.value.some((image) => image?.file || image?.uploadId)) return true;
    return false;
  };

  const resetEditState = () => {
    isEditingPost.value = false;
    editNewPost.value = { title: '', content: '' };
    editSelectedPostTag.value = 'daily';
    editPostImages.value = [];
    editRemovedExistingIds.value = new Set();
    editImageUploadStatus.value = '';
    isEditUploadingPostImage.value = false;
  };

  const cancelEditPost = async () => {
    if (isEditSubmitting.value) return;
    if (hasEditUnsavedChanges()) {
      const confirmed = await requestConfirm({
        title: '放弃修改',
        message: '当前修改尚未保存，确定放弃吗？',
        confirmText: '放弃修改',
        cancelText: '继续编辑',
      });
      if (!confirmed) return;
    }
    resetEditState();
  };

  const handleEditImageSelection = async ({ files, event } = {}) => {
    const fileList = Array.from(files || event?.target?.files || []);
    if (!fileList.length || isEditSubmitting.value) return;
    const remaining = Math.max(0, editImageLimit.value - editPostImages.value.length);
    if (remaining <= 0) {
      showModal('warning', '图片已满', `本帖最多 ${editImageLimit.value} 张图片`);
      return;
    }
    const selectedFiles = fileList.slice(0, remaining);
    for (const file of selectedFiles) {
      await enqueueEditImageUpload(file);
    }
  };

  const enqueueEditImageUpload = async (file) => {
    const uploadId = `edit-upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let localPreviewUrl = '';
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        localPreviewUrl = URL.createObjectURL(file);
      } catch {
        /* ignore */
      }
    }
    const pending = {
      id: uploadId,
      uploadId,
      name: String(file?.name || '图片').trim(),
      file,
      url: localPreviewUrl,
      localPreviewUrl,
      uploadStatus: 'uploading',
      uploadStatusLabel: '上传中',
      sortOrder: editPostImages.value.length,
    };
    editPostImages.value = [...editPostImages.value, pending];
    isEditUploadingPostImage.value = true;
    editImageUploadStatus.value = '正在检测并上传图片…';
    try {
      const result = await uploadForumImage(file);
      const index = editPostImages.value.findIndex((image) => image.uploadId === uploadId);
      if (index < 0) return;
      const next = [...editPostImages.value];
      if (result.ok && result.data) {
        next[index] = {
          ...result.data,
          uploadId,
          uploadStatus: 'approved',
          uploadStatusLabel: '',
          sortOrder: index,
        };
      } else {
        next[index] = {
          ...pending,
          uploadStatus: 'failed',
          uploadStatusLabel: '未通过',
          uploadError: result.error?.message || '图片上传失败',
        };
      }
      editPostImages.value = next;
    } finally {
      isEditUploadingPostImage.value = false;
      editImageUploadStatus.value = '';
    }
  };

  const handleEditRemoveImage = (image, index) => {
    if (isEditSubmitting.value) return;
    if (image?.isExisting && image?.id) {
      editRemovedExistingIds.value = new Set([...editRemovedExistingIds.value, String(image.id)]);
    }
    if (image?.localPreviewUrl && typeof URL !== 'undefined') {
      try {
        URL.revokeObjectURL(image.localPreviewUrl);
      } catch {
        /* ignore */
      }
    }
    editPostImages.value = editPostImages.value
      .filter((_, itemIndex) => itemIndex !== index)
      .map((item, itemIndex) => ({ ...item, sortOrder: itemIndex }));
  };

  /* 网格画笔角标的再编辑：移除旧图（沿用 remove 的收口）+ 以编辑产物重传并保位 */
  const handleEditImageEdited = async (image, index, file) => {
    if (!file || isEditSubmitting.value || isEditUploadingPostImage.value) return;
    handleEditRemoveImage(image, index);
    const previousCount = editPostImages.value.length;
    await enqueueEditImageUpload(file);
    if (editPostImages.value.length > previousCount) {
      const newImages = editPostImages.value.slice(previousCount);
      editPostImages.value = restoreImageAtPosition(
        editPostImages.value.slice(0, previousCount),
        newImages,
        index,
      ).map((item, itemIndex) => ({ ...item, sortOrder: itemIndex }));
    }
  };

  const handleEditReorderImage = ({ fromIndex, toIndex } = {}) => {
    const from = Number(fromIndex);
    const to = Number(toIndex);
    const total = editPostImages.value.length;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return;
    if (from < 0 || from >= total || to < 0 || to >= total || from === to) return;
    const images = [...editPostImages.value];
    const [moved] = images.splice(from, 1);
    images.splice(to, 0, moved);
    editPostImages.value = images.map((item, itemIndex) => ({ ...item, sortOrder: itemIndex }));
  };

  const handleEditClearImages = () => {
    if (isEditSubmitting.value) return;
    editPostImages.value.forEach((image) => {
      if (image?.isExisting && image?.id) {
        editRemovedExistingIds.value = new Set([...editRemovedExistingIds.value, String(image.id)]);
      }
    });
    editPostImages.value = [];
  };

  const submitEditPost = async () => {
    if (isEditSubmitting.value) return;

    const title = String(editNewPost.value.title || '').trim();
    const body = String(editNewPost.value.content || '').trim();
    if (!title || !body) {
      showModal('warning', '提示', '请填写标题和正文');
      return;
    }
    if (editPostImages.value.some((image) => image.uploadStatus === 'uploading')) {
      showModal('warning', '提示', '图片还在上传中，请稍候再保存');
      return;
    }
    if (editPostImages.value.some((image) => image.uploadStatus === 'failed')) {
      showModal('warning', '提示', '有图片上传失败，请移除后重试或换一张图片');
      return;
    }

    isEditSubmitting.value = true;
    try {
      const { success, error } = await updatePost(
        post.value.id,
        body,
        userInfo.id,
        userInfo.role,
        title,
      );
      if (!success) {
        showModal('error', '保存失败', error || '请稍后重试');
        return;
      }

      // 图片集合：保留图传 id，新图传上传完成的元数据
      const imagesPayload = editPostImages.value.map((image) => {
        if (image?.isExisting && image?.id) {
          return { id: String(image.id) };
        }
        return {
          url: image?.originalUrl || image?.url || '',
          publicId: image?.publicId || '',
          width: Number(image?.width || 0),
          height: Number(image?.height || 0),
          format: image?.format || '',
          moderationStatus: 'approved',
          moderationScore: image?.moderationScore || 0,
          moderationReason: image?.moderationReason || '',
        };
      });
      const imgResult = await updateForumPostImages(post.value.id, imagesPayload);
      if (!imgResult.ok) {
        logger.warn('post-detail', '帖子图片同步失败', imgResult.error);
      }

      // 编辑时新加的图若撞上「云端不可达 + 本地模型未就绪」，同样是放行 + 待复审。
      // best-effort：失败只意味着这轮没复审，不该让用户看到保存失败。
      const recheckPublicIds = editPostImages.value
        .filter((image) => image?.needsRecheck && !image?.isExisting)
        .map((image) => String(image?.publicId || '').trim())
        .filter(Boolean);
      if (recheckPublicIds.length > 0) {
        void (async () => {
          await markForumImagesPendingRecheck(post.value.id, recheckPublicIds);
          await enqueueForumImageRecheck(post.value.id, 30);
        })().catch((err) => logger.warn('post-detail', '图片复审入队失败', err));
      }

      // 标签回写（updatePost 不处理 tag）
      const currentTag = normalizeForumTag(post.value.tag);
      if (editSelectedPostTag.value && editSelectedPostTag.value !== currentTag) {
        const { error: tagError } = await supabase
          .from('posts')
          .update({ tag: editSelectedPostTag.value })
          .eq('id', post.value.id)
          .eq('author_id', userInfo.id);
        if (tagError) {
          logger.warn('post-detail', '帖子标签回写失败', tagError);
        }
      }

      emitProfileSync({
        userId: post.value.author_id,
        username: post.value.author_username,
        reason: 'post_updated',
      });
      clearForumFeedSnapshots();
      dispatchPostUpdated();
      resetEditState();
      showModal(
        'success',
        '保存成功',
        imgResult.ok ? '帖子已更新' : '帖子已更新，但图片同步失败，请稍后重试',
      );
      await fetchPostDetail();
    } catch (error) {
      logger.error('post-detail', '编辑帖子失败', error);
      showModal('error', '保存失败', error?.message || '请稍后重试');
    } finally {
      isEditSubmitting.value = false;
    }
  };

  return {
    isEditingPost,
    editNewPost,
    editSelectedPostTag,
    editPostImages,
    editRemovedExistingIds,
    isEditSubmitting,
    isEditUploadingPostImage,
    editImageUploadStatus,
    isEditPortrait,
    startEditPost,
    hasEditUnsavedChanges,
    resetEditState,
    cancelEditPost,
    handleEditImageSelection,
    handleEditRemoveImage,
    handleEditImageEdited,
    handleEditReorderImage,
    handleEditClearImages,
    submitEditPost,
  };
}
