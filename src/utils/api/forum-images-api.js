import { supabase } from '../supabase-client.js';
import { executeRead, normalizeDbError } from '../request-core.js';
import { logger } from '../logger.js';
import { CLOUD_UPLOAD_MAX_CONCURRENCY } from '../cloud-upload-guard.js';
import {
  assertCloudinaryUploadAllowed,
  deleteCloudinaryAssetByToken,
  deleteCloudinaryAssetsByPublicIds,
  uploadImageToCloudinary,
} from '../cloudinary-client.js';
import {
  APPROVED_STATUS,
  FORUM_ALLOWED_IMAGE_MIME_TYPES,
  FORUM_CLOUDINARY_FOLDER,
  FORUM_IMAGE_MAX_SIZE_BYTES,
  FORUM_IMAGE_MAX_SIZE_MB,
  PENDING_REVIEW_STATUS,
  normalizeForumImage,
  normalizeForumImageUploadError,
  normalizeForumImages,
} from './forum-format.js';

// 多图上传并发控制：仅网络层并发（压缩/NSFW 检测仍在调用方串行执行，避免移动端 GPU/内存崩溃）。
// 3 路并发上传可将多图帖总耗时压到 ≈ max(检测串行和, 单图上传耗时)，带宽充足时提速约 3 倍。
// 数字真源在 cloud-upload-guard.js（Cloud+ 图库共用同一个上限）。
const MAX_CONCURRENT_UPLOADS = CLOUD_UPLOAD_MAX_CONCURRENCY;
let uploadQueue = [];
let activeUploads = 0;

let forumImageModerationModulePromise = null;

async function loadForumImageModeration() {
  if (!forumImageModerationModulePromise) {
    forumImageModerationModulePromise = import('../forum-image-moderation.js');
  }
  try {
    return await forumImageModerationModulePromise;
  } catch (error) {
    forumImageModerationModulePromise = null;
    throw error;
  }
}

// 云端优先审核管线（Gemini 第一层，本地 nsfwjs 兜底）按需懒加载
let moderationPipelineModulePromise = null;

async function loadModerationPipeline() {
  if (!moderationPipelineModulePromise) {
    moderationPipelineModulePromise = import('../image-moderation-pipeline.js');
  }
  try {
    return await moderationPipelineModulePromise;
  } catch (error) {
    moderationPipelineModulePromise = null;
    throw error;
  }
}

export async function preloadForumImageModeration() {
  try {
    const { preloadForumImageModerationModel } = await loadForumImageModeration();
    if (typeof preloadForumImageModerationModel !== 'function') {
      return { ok: false, skipped: true, error: null };
    }
    await preloadForumImageModerationModel();
    return { ok: true, skipped: false, error: null };
  } catch (error) {
    logger.warn('forum-images-api', '论坛图片安全检测模型预加载失败（不阻断发帖）', error);
    return {
      ok: false,
      skipped: false,
      error: normalizeDbError(error, '图片安全检测模型预加载失败'),
    };
  }
}

const validateForumImageFile = (file) => {
  if (!file || typeof file !== 'object') {
    throw new Error('请选择有效的图片文件');
  }

  const mimeType = String(file.type || '')
    .trim()
    .toLowerCase();
  if (!FORUM_ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error('论坛图片仅支持 PNG、JPG 或 WebP，暂不开放 GIF');
  }
  if (Number(file.size || 0) > FORUM_IMAGE_MAX_SIZE_BYTES) {
    throw new Error(`单张论坛图片大小不能超过 ${FORUM_IMAGE_MAX_SIZE_MB}MB`);
  }
};

export async function moderateForumImage(file) {
  validateForumImageFile(file);
  const { moderateImageWithFallback } = await loadModerationPipeline();
  return moderateImageWithFallback(file);
}

// 多图批量审核：合并为一次云端请求（省配额与限流计数），云端不可达时逐张本地兜底。
// 返回数组顺序与入参一致。
export async function moderateForumImages(files) {
  const list = Array.isArray(files) ? files.filter(Boolean) : [];
  if (list.length === 0) return [];
  list.forEach(validateForumImageFile);
  const { moderateImagesWithFallback } = await loadModerationPipeline();
  return moderateImagesWithFallback(list);
}

export async function uploadApprovedForumImage(file, moderation = {}, options = {}) {
  try {
    validateForumImageFile(file);
    // pending_review：云端不可达 + 本地模型未就绪 ⇒ 放行，但要求后台复审。
    // 落库的 moderation_status 仍是 approved（否则图片立刻不可见，与「放行后立即可见」相反），
    // 待复审信息由 needsRecheck 带出，发帖成功后写 forum_post_images.recheck_status。
    const needsRecheck = moderation.status === PENDING_REVIEW_STATUS;
    if (moderation.status !== APPROVED_STATUS && !needsRecheck) {
      throw new Error(moderation.reason || '图片未通过安全检测');
    }

    await assertCloudinaryUploadAllowed({ source: 'forum' });

    const uploaded = await uploadImageToCloudinary(file, {
      folder: FORUM_CLOUDINARY_FOLDER,
      pendingSource: 'forum',
      skipUploadPreflight: true,
      onProgress: options.onProgress,
      signal: options.signal,
    });

    return {
      ok: true,
      data: normalizeForumImage({
        ...uploaded,
        moderationStatus: APPROVED_STATUS,
        // 审核来源必须与裁决同源：云端命中写 'gemini'，本地兜底写 'local_fallback*'。
        // 此前这里不传，normalizeForumImage 回落到 'client_nsfwjs' ⇒ 云端结果落库时
        // 也被标成本地（2026-10-20 实测 128 张图同一值，来源维度无信息量）。
        moderationSource: moderation.source || 'client_nsfwjs',
        moderationScore: moderation.score || 0,
        moderationReason: moderation.reason || 'NSFWJS 预筛通过',
        needsRecheck,
      }),
      error: null,
      moderation,
    };
  } catch (error) {
    logger.warn('forum-images-api', '论坛图片上传/预筛失败', error);
    return { ok: false, data: null, error: normalizeForumImageUploadError(error) };
  }
}

// Stable mode keeps its existing public API: moderation and upload happen as one queued operation.
const uploadForumImageCore = async (file) => {
  try {
    const moderation = await moderateForumImage(file);
    return await uploadApprovedForumImage(file, moderation);
  } catch (error) {
    logger.warn('forum-images-api', '论坛图片上传/预筛失败', error);
    return { ok: false, data: null, error: normalizeForumImageUploadError(error) };
  }
};

// 并发队列处理：同步抢占槽位后立即调度下一个（严格维持并发上限），任务异步执行
const processUploadQueue = () => {
  while (uploadQueue.length > 0 && activeUploads < MAX_CONCURRENT_UPLOADS) {
    activeUploads++;
    const { run, resolve } = uploadQueue.shift();
    void (async () => {
      try {
        resolve(await run());
      } catch (error) {
        // run() 抛错时外层 Promise 也必须 settle，否则调用方永久挂起
        resolve({ ok: false, data: null, error: normalizeForumImageUploadError(error) });
      } finally {
        activeUploads--;
        processUploadQueue();
      }
    })();
  }
};

// 导出的上传函数（带并发控制）
export async function uploadForumImage(file) {
  return new Promise((resolve) => {
    uploadQueue.push({ run: () => uploadForumImageCore(file), resolve });
    processUploadQueue();
  });
}

export async function uploadApprovedForumImageQueued(file, moderation, options = {}) {
  return new Promise((resolve) => {
    uploadQueue.push({ run: () => uploadApprovedForumImage(file, moderation, options), resolve });
    processUploadQueue();
  });
}

export async function deleteUploadedForumImage(image = {}) {
  const deleteToken = String(image?.deleteToken || image?.delete_token || '').trim();
  const publicId = String(image?.publicId || image?.public_id || '').trim();

  try {
    if (deleteToken) {
      await deleteCloudinaryAssetByToken(deleteToken, { keepalive: true });
      return { ok: true, error: null };
    }
    if (publicId) {
      const result = await deleteCloudinaryAssetsByPublicIds([publicId]);
      return { ok: result.ok, error: result.error };
    }
    return { ok: true, error: null };
  } catch (error) {
    logger.warn('forum-images-api', '清理未提交的论坛图片失败（不阻断）', error);
    return { ok: false, error: normalizeDbError(error) };
  }
}

export async function getForumPostImages(postId) {
  const safePostId = String(postId || '').trim();
  if (!safePostId) {
    return { ok: false, data: [], error: normalizeDbError({ message: '缺少帖子 ID' }) };
  }

  const result = await executeRead(
    'forum.images.getForumPostImages',
    { postId: safePostId },
    async () => {
      const { data, error } = await supabase
        .from('forum_post_images')
        .select('id, url, public_id, width, height, format, sort_order')
        .eq('post_id', safePostId)
        .eq('moderation_status', APPROVED_STATUS)
        .order('sort_order', { ascending: true });

      return { data, error };
    },
    // 只做在途去重（ttlMs 0）：列表与详情会同时请求同一帖的图，
    // 去重省一条；但图片状态（审核/替换）会变，不挂 TTL 缓存。
    { timeoutMs: 8000, retry: 1 },
  );

  return {
    ok: result.ok,
    data: normalizeForumImages(result.data || []),
    error: result.error,
  };
}
