/**
 * 帖子详情「取数」—— 帖子主体 / 图片 / 点赞 / 评论预取 / 官方卡正文回源。
 *
 * 2026-12-13 从 PostDetailMain.vue 原样搬出（P1 结构收敛），行为零改动：
 * 请求序号（防并发串台）、首屏并发波次与降级口径全部保留。
 */
import {
  getPostDetail,
  getForumPostImages,
  checkIfLiked,
  getComments,
} from '@/utils/api/forum-api.js';
import { supabase } from '@/utils/supabase-client.js';
import DOMPurify from '@/utils/dompurify.js';
import { NEWS_SANITIZE_OPTIONS } from '@/views/Newsroom/news-shared.js';
import { normalizeForumImage, resolveStoredCoverUrl } from '@/utils/api/forum-format.js';
import { extractDisplayPostTitle as extractPostTitle } from '@/utils/forum-post-format.js';
import { peekPendingLoginIntent } from '@/utils/login-intent.js';
import { logger } from '@/utils/logger.js';

export function usePostDetailData({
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
  handleLoginIntent,
}) {
  let detailFetchSeq = 0;

  // 官方卡（新闻/活动镜像）的图只存在 posts.cover_image_url（forum_post_images 表无行），
  // 且老数据封面是 `@/assets/...` Vite 资源引用，须经 resolveStoredCoverUrl 解析（与列表页同链路）
  const buildCoverFallbackImage = (postData) => {
    const rawCoverUrl = resolveStoredCoverUrl(
      postData?.cover_image_url || postData?.coverImageUrl || '',
    );
    if (!rawCoverUrl) return null;
    const fallbackImage = normalizeForumImage(
      {
        id: `${String(postData?.id || 'post').trim()}-cover-fallback`,
        url: rawCoverUrl,
        width: Number(postData?.cover_image_width || postData?.coverImageWidth || 0),
        height: Number(postData?.cover_image_height || postData?.coverImageHeight || 0),
        sortOrder: 0,
      },
      { variant: 'detail' },
    );
    // 标记 fallback 来源：hasMedia（弹窗媒体列）只认正文图，cover 不撑起媒体列
    return fallbackImage ? { ...fallbackImage, isCoverFallback: true } : null;
  };

  // ===== 官方镜像卡正文回源 =====
  // 论坛官方卡是新闻/活动的镜像帖，posts.content 只带摘要；
  // 详情页按 source_type + source_id 回原表取完整正文（缺 source_id 的旧卡按标题兜底，
  // 与 Forum 的 hydrateOfficialPostKinds 同口径）。
  const OFFICIAL_SOURCE_SELECTS = {
    news: 'id, title, content, image',
    activity: 'id, title, description, image',
  };

  const fetchOfficialSourceRow = async (sourceType, sourceId, title) => {
    const table = sourceType === 'news' ? 'news' : 'activities';
    const select = OFFICIAL_SOURCE_SELECTS[sourceType];
    const safeSourceId = String(sourceId || '').trim();
    if (safeSourceId) {
      const { data } = await supabase
        .from(table)
        .select(select)
        .eq('id', safeSourceId)
        .maybeSingle();
      if (data) return data;
    }
    const safeTitle = String(title || '').trim();
    if (safeTitle && safeTitle !== '无标题') {
      const { data } = await supabase
        .from(table)
        .select(select)
        .eq('title', safeTitle)
        .limit(1)
        .maybeSingle();
      if (data) return data;
    }
    return null;
  };

  const hydrateOfficialSourceContent = async (requestSeq, postRow) => {
    try {
      const sourceType =
        String(postRow?.source_type || '')
          .trim()
          .toLowerCase() ||
        String(postRow?.post_kind || '')
          .trim()
          .toLowerCase();
      if (sourceType !== 'news' && sourceType !== 'activity') return;
      const row = await fetchOfficialSourceRow(
        sourceType,
        postRow?.source_id,
        extractPostTitle(postRow),
      );
      if (requestSeq !== detailFetchSeq || !row) return;
      if (sourceType === 'news') {
        officialContent.value = {
          type: 'news',
          html: DOMPurify.sanitize(String(row.content || ''), NEWS_SANITIZE_OPTIONS),
          paragraphs: [],
        };
      } else {
        officialContent.value = {
          type: 'activity',
          html: '',
          paragraphs: String(row.description || '')
            .split(/\r?\n+/)
            .map((part) => part.trim())
            .filter(Boolean),
        };
      }

      // 官方卡封面回源：镜像帖缺 cover_image_url（或解析失败）时详情页图区为空，
      // 用原表 image 补上（老数据是 @/assets 引用，须先解析成打包 URL）
      const currentPost = post.value;
      if (
        currentPost &&
        requestSeq === detailFetchSeq &&
        !(Array.isArray(currentPost.images) && currentPost.images.length)
      ) {
        const rawCover = resolveStoredCoverUrl(row.image || '');
        if (rawCover) {
          currentPost.images = [
            normalizeForumImage(
              {
                id: `${String(currentPost.id || 'post').trim()}-official-cover`,
                url: rawCover,
                sortOrder: 0,
              },
              { variant: 'detail' },
            ),
          ];
          detailImageIndex.value = 0;
        }
      }
    } catch (error) {
      // 回源失败降级为摘要展示，不打断详情页
      logger.error('post-detail', '官方卡正文回源失败:', error);
    }
  };

  const fetchPostDetail = async () => {
    const requestSeq = ++detailFetchSeq;
    isLoading.value = true;
    officialContent.value = { type: '', html: '', paragraphs: [] };
    quotedPost.value = null;
    const targetPostId = String(postId.value || '').trim();
    try {
      const currentUserId = getCurrentUserId();
      const isAdmin = Boolean(isLoggedIn.value && userInfo.role === 'admin');

      /* P0（2026-11-20）：下面三条的入参**只依赖 postId**，原先却全部排在
       帖子查询 `await` 之后 ⇒ 首屏要串 4 个往返（帖子 → 图片/点赞 → 评论
       → 回复预览）。现在与帖子查询并发发出，串行波次压到 2。
       代价：帖子不存在 / 无权限时这三条会白跑一次，失败态本来就更慢，接受。
       ⚠️ 评论结果必须走 applyTopLevelComments（与翻页/重排共用同一份合并
       逻辑），不要在这里再写一遍合并。 */
      const preloadedSortMode = commentSortMode.value;
      const commentsPromise = getComments(targetPostId, currentUserId, {
        topLevelOnly: true,
        page: 1,
        pageSize: TOP_LEVEL_PAGE_SIZE,
        order: preloadedSortMode,
      }).catch((error) => ({ error }));
      const imagesPromise = getForumPostImages(targetPostId);
      const isLikedPromise = currentUserId
        ? checkIfLiked(targetPostId, currentUserId)
        : Promise.resolve(false);

      const detailRes = await getPostDetail(targetPostId, { currentUserId, isAdmin });

      if (!detailRes.ok) throw detailRes.error;
      const data = detailRes.data;

      if (data) {
        const [isLiked, imagesRes] = await Promise.all([isLikedPromise, imagesPromise]);

        if (requestSeq !== detailFetchSeq) return;

        // 图片：优先取 forum_post_images 表行；为空（官方卡新闻/活动）时用封面兜底，
        // 避免列表有图、详情无图的不一致
        const fetchedImages = imagesRes.ok ? imagesRes.data : [];
        const coverFallback = fetchedImages.length ? null : buildCoverFallbackImage(data);

        post.value = {
          ...data,
          isLiked,
          comment_count: Number(data.comment_count || 0),
          like_count: Number(data.like_count || 0),
          author_avatar_url: data.author?.avatar_url,
          author_avatar_frame_url: data.author?.avatar_frame_url || null,
          images: coverFallback ? [coverFallback] : fetchedImages,
        };
        detailImageIndex.value = 0;
        isLoading.value = false;

        // 晚挂载：全页登录回跳到详情页时帖子数据是异步拉的，单一广播到达时 post 可能还没就绪。
        // 数据到位后补拉一次待认领意图，仍走 claimLoginIntent 一次性闸门。
        const pendingIntent = peekPendingLoginIntent();
        if (pendingIntent) handleLoginIntent({ detail: pendingIntent });

        // 官方镜像卡：后台回源完整正文（不阻塞首屏，失败降级为摘要）
        void hydrateOfficialSourceContent(requestSeq, post.value);

        // 转发帖：回源被引用的原帖（引用框展示）
        if (data.post_kind === 'repost' && data.repost_of_post_id) {
          const quotedId = String(data.repost_of_post_id);
          void (async () => {
            try {
              const { data: quotedRow } = await supabase
                .from('posts')
                .select('id, title, body, content, author_id, author_username, created_at')
                .eq('id', quotedId)
                .maybeSingle();
              if (requestSeq !== detailFetchSeq || !quotedRow) return;
              quotedPost.value = quotedRow;
            } catch (error) {
              logger.warn('post-detail', '转发原帖回源失败（引用框降级隐藏）', error);
            }
          })();
        }

        resetCommentState();
        void (async () => {
          const commentsResult = await commentsPromise;
          if (requestSeq !== detailFetchSeq) return;
          /* 并发发出后到落地前，用户可能已切换评论排序（会自行 loadTopComments）。
           此时预取的这批属于旧排序，直接丢掉重取，避免「看到的顺序和选中项不一致」。 */
          if (commentSortMode.value !== preloadedSortMode) {
            await loadTopComments({ reset: true });
          } else if (commentsResult?.error) {
            topCommentsError.value = commentsResult.error.message || '评论加载失败';
          } else if (commentsResult) {
            await applyTopLevelComments(commentsResult, { reset: true, page: 1 });
          }
          if (requestSeq !== detailFetchSeq) return;
          await handleCommentDeepLink();
        })();
      }
    } catch (err) {
      if (requestSeq !== detailFetchSeq) return;
      logger.error('post-detail', '获取帖子详情失败:', err);
      post.value = null;
    } finally {
      if (requestSeq === detailFetchSeq && isLoading.value) {
        isLoading.value = false;
      }
    }
  };

  return { fetchPostDetail };
}
