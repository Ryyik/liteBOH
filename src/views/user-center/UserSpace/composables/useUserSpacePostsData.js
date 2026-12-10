/**
 * useUserSpacePostsData — UserSpace「空间」页的 posts 私有取数（P3 L2 从 UserSpaceMain 抽出）。
 *
 * 含 4 个函数：deleteProfilePost / fetchProfileContent / loadMoreProfilePosts / fetchActivityHeatmap。
 * 函数体逐字照搬；竞态 token（latestProfileContentFetchToken / latestHeatmapFetchToken）与
 * 分页/窗口常量随迁本 composable；数据 ref（profilePosts 等）留主文件、以入参传入（响应式 mutation 回流）。
 */
export function useUserSpacePostsData({
  isLoggedIn,
  userInfo,
  profilePosts,
  hasMoreProfilePosts,
  profilePostsPage,
  isLoadingMoreProfilePosts,
  activityHeatmap,
  dataState,
  getUserSpaceCache,
  setUserSpaceCache,
  USERSPACE_CACHE_TTL,
  lastFetchTime,
  abortControllers,
  createKeyedAbortController,
  supabase,
  getPostsByUsername,
  deletePost,
  dialog,
  isDialogBusy,
  logger,
  showAlert,
}) {
  const PROFILE_POSTS_PAGE_SIZE = 15;
  const HEATMAP_WINDOW_DAYS = 371; // 53 周 + 当天，与 GitHub 口径一致
  let latestProfileContentFetchToken = 0;
  let latestHeatmapFetchToken = 0;

  const deleteProfilePost = async (postId) => {
    const safePostId = String(postId || '').trim();
    const userId = String(userInfo.value.id || '').trim();
    if (!safePostId || !userId) return;

    let confirmed = false;
    try {
      confirmed = await dialog.confirm({
        title: '删除帖子',
        message: '帖子和评论将一并删除，且无法恢复。确定继续吗？',
        tone: 'danger',
        confirmText: '删除',
      });
    } catch (err) {
      if (!isDialogBusy(err)) logger.warn('user-space', '删除确认弹窗打开失败', err);
      return;
    }
    if (!confirmed) return;

    try {
      const { success, error } = await deletePost(safePostId, userId, userInfo.value.role);
      if (!success) {
        showAlert('error', '删除失败', error || '请稍后重试');
        return;
      }
      profilePosts.value = (profilePosts.value || []).filter(
        (item) => String(item?.id) !== safePostId,
      );
      // 论坛流 / 详情页的本地快照都靠这个事件失效，否则返回列表还能看到已删的帖子
      window.dispatchEvent(
        new CustomEvent('boh:forum-post-deleted', { detail: { postId: safePostId } }),
      );
      void fetchProfileContent({ force: true });
    } catch (err) {
      logger.error('user-space', '删除帖子失败:', err);
      showAlert('error', '删除失败', err?.message || '请稍后重试');
    }
  };

  const fetchProfileContent = async ({ force = false, reset = false } = {}) => {
    if (!isLoggedIn.value || !userInfo.value.id) {
      profilePosts.value = [];
      return;
    }

    const safeUsername = String(userInfo.value.username || '').trim();
    const userId = String(userInfo.value.id || '').trim();
    const cacheKey = `profile-posts:${userId}:${safeUsername}`;

    // ✅ 检查 lastFetchTime，避免频繁重复请求
    const now = Date.now();
    if (!force && !reset && now - lastFetchTime.profilePosts < 5000) {
      const cachedPosts = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.profilePosts);
      if (cachedPosts) {
        profilePosts.value = cachedPosts;
        dataState.profile.loading = false;
        return;
      }
    }

    if (reset) {
      hasMoreProfilePosts.value = true;
      profilePostsPage.value = 1;
    }

    if (!force && !reset) {
      const cachedPosts = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.profilePosts);
      if (cachedPosts) {
        profilePosts.value = cachedPosts;
        dataState.profile.loading = false;
        return;
      }
    }

    const fetchToken = ++latestProfileContentFetchToken;
    const abortController = createKeyedAbortController(abortControllers, 'profile-posts');
    const shouldShowGlobalLoading = reset || profilePosts.value.length === 0;
    if (shouldShowGlobalLoading) {
      dataState.profile.loading = true;
    }

    try {
      const pageToLoad = reset ? 1 : profilePostsPage.value;
      const result = await getPostsByUsername(safeUsername, userId, {
        page: pageToLoad,
        pageSize: PROFILE_POSTS_PAGE_SIZE,
        includeUnapprovedForAuthor: true,
        signal: abortController.signal,
      });
      if (fetchToken !== latestProfileContentFetchToken || abortController.signal.aborted) return;
      if (result.error) {
        logger.warn('user-space', '读取我的发帖失败:', result.error);
        dataState.profile.error = result.error;
        if (reset) profilePosts.value = [];
        return;
      }
      const incoming = result.data || [];
      if (reset) {
        profilePosts.value = incoming;
      } else {
        const seen = new Set(profilePosts.value.map((p) => p.id));
        const newPosts = incoming.filter((p) => !seen.has(p.id));
        profilePosts.value = [...profilePosts.value, ...newPosts];
      }
      hasMoreProfilePosts.value = incoming.length === PROFILE_POSTS_PAGE_SIZE;
      profilePostsPage.value = pageToLoad + 1;
      setUserSpaceCache(cacheKey, profilePosts.value);
      lastFetchTime.profilePosts = now;
      dataState.profile.error = null;
    } catch (error) {
      if (error.name === 'AbortError') return;
      logger.warn('user-space', '读取我的内容失败:', error);
      dataState.profile.error = error;
      if (reset) {
        profilePosts.value = [];
      }
    } finally {
      if (fetchToken === latestProfileContentFetchToken) {
        dataState.profile.loading = false;
      }
    }
  };

  const loadMoreProfilePosts = async () => {
    if (isLoadingMoreProfilePosts.value || !hasMoreProfilePosts.value) return;
    isLoadingMoreProfilePosts.value = true;
    try {
      await fetchProfileContent({ force: true, reset: false });
    } finally {
      isLoadingMoreProfilePosts.value = false;
    }
  };

  const fetchActivityHeatmap = async ({ force = false } = {}) => {
    const userId = String(userInfo.value.id || '').trim();
    if (!isLoggedIn.value || !userId) return;

    const cacheKey = `heatmap:${userId}:${HEATMAP_WINDOW_DAYS}`;
    if (!force) {
      const cached = getUserSpaceCache(cacheKey, USERSPACE_CACHE_TTL.heatmap);
      if (cached) {
        activityHeatmap.value = cached;
        dataState.heatmap.loading = false;
        return;
      }
      if (Date.now() - lastFetchTime.heatmap < 5000) return;
    }

    const fetchToken = ++latestHeatmapFetchToken;
    const now = Date.now();
    dataState.heatmap.loading = true;

    try {
      const { data, error } = await supabase.rpc('get_user_activity_heatmap', {
        p_user_id: userId,
        p_days: HEATMAP_WINDOW_DAYS,
      });
      if (fetchToken !== latestHeatmapFetchToken) return;
      if (error) throw error;

      const payload = data && typeof data === 'object' ? data : null;
      activityHeatmap.value = payload;
      if (payload) setUserSpaceCache(cacheKey, payload);
      lastFetchTime.heatmap = now;
      dataState.heatmap.error = null;
    } catch (error) {
      logger.warn('user-space', '活跃热力图加载失败:', error);
      if (fetchToken === latestHeatmapFetchToken) {
        dataState.heatmap.error = error;
        // RPC 缺失（迁移未上线）时保持 null，ActivityHeatmap 会退化为空态，不会白屏
        activityHeatmap.value = null;
      }
    } finally {
      if (fetchToken === latestHeatmapFetchToken) {
        dataState.heatmap.loading = false;
      }
    }
  };

  // 供宿主在登出 / 换账号时作废在途请求（token 归本 composable 所有，宿主不再直接 +=）
  const bumpHeatmapToken = () => {
    latestHeatmapFetchToken += 1;
  };
  const bumpProfileContentToken = () => {
    latestProfileContentFetchToken += 1;
  };

  return {
    fetchProfileContent,
    loadMoreProfilePosts,
    deleteProfilePost,
    fetchActivityHeatmap,
    bumpHeatmapToken,
    bumpProfileContentToken,
  };
}
