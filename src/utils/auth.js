export { supabase } from './supabase-client.js';
export {
  clearRequestCache as clearAuthReadCache,
  invalidateByTags,
  normalizeDbError,
} from './request-core.js';

export {
  signUp,
  resendSignupConfirmation,
  verifySignupOtp,
  sendSignupOtp,
  checkSignupState,
  completeSignupIdentity,
  TERMS_VERSION,
  OTP_LENGTH,
  OTP_TTL_SECONDS,
  signIn,
  resetPassword,
  verifyPasswordRecovery,
  updatePassword,
  deleteMyAccount,
  requestMyAccountDeletion,
  cancelMyAccountDeletion,
  getMyAccountDeletion,
  signOut,
  signOutOtherDevices,
  getCurrentUser,
  getAllProfiles,
  getProfilesPage,
  getUserInfo,
  isPasskeySupported,
  signInWithPasskey,
  registerPasskey,
  listPasskeys,
  deletePasskey,
  renamePasskey,
  toPasskeyLoginMessage,
  toPasskeyRegisterMessage,
} from './api/auth-api.js';

export {
  getPosts,
  createPost,
  getComments,
  createComment,
  toggleLike,
  checkIfLiked,
  deletePost,
  deleteComment,
  getUserPosts,
  updatePost,
  retryPostModeration,
  getWeeklyCheckinStatus,
  submitWeeklyCheckin,
} from './api/forum-api.js';

export {
  getUserNotifications,
  getArchivedNotifications,
  archiveNotification,
  unarchiveNotification,
  archiveAllNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  createNotification,
  getUnreadNotificationCount,
  filterSelfActionNotifications,
} from './api/notifications-api.js';

export {
  getUserImpressions,
  addUserImpression,
  deleteUserImpression,
  getProfileByUsername,
  getPostsByUsername,
  getCommentsByUsername,
  updateProfile,
  updateProfileBio,
  updateProfileAvatar,
  createShopOrderWithPoints,
} from './api/profile-api.js';

export { getMySubscriptions, subscribeWithPoints } from './api/subscription-api.js';
