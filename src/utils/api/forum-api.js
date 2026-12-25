// Re-export from sub-modules — all call-sites import from '@/utils/api/forum-api.js' unchanged.
export {
  getPosts,
  getPostDetail,
  getPostMetadataByIds,
  getForumTagStats,
  getPostEngagementStats,
  createPostWithImages,
  createPost,
  getForumPostDraft,
  upsertForumPostDraft,
  deleteForumPostDraft,
  deletePost,
  getUserPosts,
  updatePost,
  updateForumPostTag,
  updateForumPostImages,
  markForumImagesPendingRecheck,
  enqueueForumImageRecheck,
  retryPostModeration,
  getWeeklyCheckinStatus,
  submitWeeklyCheckin,
  claimPostPublishReward,
  normalizeForumKindFilter,
  matchesForumContentKind,
} from './forum/post-api.js';

export {
  getComments,
  getCommentThreadReplies,
  getCommentAncestors,
  getCommentThreadPreviewsBatch,
  getCommentPreviewsForPosts,
  createComment,
  deleteComment,
  getCommentGuardRow,
} from './forum/comment-api.js';

export {
  toggleLike,
  checkIfLiked,
  toggleCommentLike,
  getLikedCommentIds,
  createQuoteRepost,
  findQuoteRepostSourceId,
  reportPost,
} from './forum/forum-interaction-api.js';

// Preserve original re-exports
export { normalizeForumTag, PENDING_REVIEW_STATUS } from './forum-format.js';
export {
  getLatestForumWeeklyReport,
  generateForumWeeklyReport,
} from './forum/forum-weekly-report-api.js';
export { fetchQuotedPostsByIds } from './forum/_shared.js';
export { getOfficialSourceRow } from './forum/official-directory.js';
export {
  deleteUploadedForumImage,
  getForumPostImages,
  moderateForumImage,
  preloadForumImageModeration,
  uploadApprovedForumImageQueued,
  uploadForumImage,
} from './forum-images-api.js';
