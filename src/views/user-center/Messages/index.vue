<template>
  <div
    class="x-notifications-container minimal-mode"
    :class="{
      'detail-open': selectedMessage,
      'select-bar-open': isSelectMode,
    }"
    :style="{
      '--user-center-nav-offset': isFromUserSpace ? '0px' : '72px',
      paddingTop: isFromUserSpace ? '0px' : '72px',
    }"
  >
    <div class="x-master-panel">
      <!-- Minimal Mode Header -->
      <header v-if="isLoggedIn" class="x-header-minimal">
        <!-- 列表内搜索（2026-12-12）：纯客户端过滤，发送者 / 标题 / 摘要 / 预览 -->
        <div v-if="!isSelectMode" class="x-search-row">
          <div class="x-search-field">
            <svg
              class="x-search-icon"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7"></circle>
              <line x1="20" y1="20" x2="16.2" y2="16.2"></line>
            </svg>
            <input
              v-model="searchQuery"
              type="search"
              class="x-search-input"
              placeholder="搜索消息、发送者或内容"
              aria-label="搜索消息"
            />
            <button
              v-if="isSearchActive"
              type="button"
              class="x-search-clear"
              aria-label="清空搜索"
              @click="clearSearch"
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <line x1="6" y1="6" x2="18" y2="18"></line>
                <line x1="18" y1="6" x2="6" y2="18"></line>
              </svg>
            </button>
          </div>
        </div>
        <div class="x-minimal-main">
          <div
            class="x-filter-bar minimal-filter-bar"
            :class="{ 'x-select-toolbar': isSelectMode }"
          >
            <template v-if="isSelectMode">
              <GlassButton class="x-select-cancel" aria-label="退出选择" @click="exitSelectMode">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.6"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                </svg>
                取消
              </GlassButton>
              <!-- 2026-11-21 批量减按钮:「全部|未读」分段删除(职责并入外置未读 chip),
                   计数并入全选 chip(aria-live 保留)⇒ 工具条 = 取消 / 全选·N -->
              <GlassButton
                class="x-filter-chip select-all"
                aria-live="polite"
                @click="selectAllFiltered"
              >
                <span class="x-checkbox" :class="{ checked: isAllFilteredSelected }">
                  <svg
                    v-if="isAllFilteredSelected"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="3"
                  >
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                </span>
                全选<span v-if="selectedMessageCount" class="x-select-count">
                  · {{ selectedMessageCount }}</span
                >
              </GlassButton>
            </template>
            <template v-else>
              <BohDropdown
                v-model="filterDropdownOpen"
                label="按类型筛选通知"
                min-width="196px"
                glass
              >
                <template #trigger="{ open, toggle }">
                  <GlassButton
                    class="x-filter-chip filter-trigger"
                    aria-haspopup="menu"
                    :aria-expanded="open"
                    @click="toggle"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    >
                      <line x1="4" y1="6" x2="20" y2="6"></line>
                      <line x1="8" y1="12" x2="16" y2="12"></line>
                      <line x1="11" y1="18" x2="13" y2="18"></line>
                    </svg>
                    {{ filterSummaryText }}
                  </GlassButton>
                </template>
                <template #default="{ close }">
                  <div class="x-filter-section">
                    <!-- 2026-12-12（减按钮）：页头只留 [筛选] + [选择] 两颗，
                         中间留给迷你导航岛；「只看未读」与「全部标为已读」收进这里。
                         触发器的摘要文字仍会显示「全部 · 未读」，状态不丢。 -->
                    <button
                      v-if="currentTab !== 'archived'"
                      type="button"
                      role="menuitemcheckbox"
                      :aria-checked="showUnreadOnly ? 'true' : 'false'"
                      class="x-filter-option x-filter-unread-toggle"
                      :class="{ active: showUnreadOnly }"
                      @click="
                        showUnreadOnly = !showUnreadOnly;
                        close();
                      "
                    >
                      <span>只看未读</span>
                      <span v-if="unreadTotalCount" class="x-filter-count">{{
                        unreadTotalCount
                      }}</span>
                    </button>
                    <div
                      v-if="currentTab !== 'archived'"
                      class="x-filter-divider"
                      role="separator"
                    ></div>
                    <button
                      v-for="tab in typeFilterTabs"
                      :key="tab.id"
                      type="button"
                      role="menuitemradio"
                      :aria-checked="currentTab === tab.id"
                      class="x-filter-option"
                      :class="{ active: currentTab === tab.id }"
                      @click="
                        setNotificationTab(tab.id);
                        close();
                      "
                    >
                      <span>{{ tab.label }}</span>
                      <span
                        v-if="tab.id !== 'archived' && typeUnreadCounts[tab.id]"
                        class="x-filter-count"
                        >{{ typeUnreadCounts[tab.id] }}</span
                      >
                    </button>
                    <!-- 全部已读：启用判定走 serverUnreadCount（服务端真源）；0 未读置灰 -->
                    <template v-if="currentTab !== 'archived'">
                      <div class="x-filter-divider" role="separator"></div>
                      <button
                        type="button"
                        role="menuitem"
                        class="x-filter-option x-filter-markall"
                        :disabled="serverUnreadCount === 0"
                        @click="
                          markAllAsRead();
                          close();
                        "
                      >
                        <span>全部标为已读</span>
                      </button>
                    </template>
                  </div>
                </template>
              </BohDropdown>
            </template>
          </div>
        </div>
        <div v-if="!isSelectMode" class="x-header-actions-minimal">
          <GlassButton class="x-mark-all-btn-minimal" @click="enterSelectMode()">选择</GlassButton>
        </div>
      </header>

      <!-- 选择模式：底部批量动作条（退出入口统一在页头「取消」，此处只放动作） -->
      <transition name="x-sab">
        <div
          v-if="isSelectMode"
          class="x-select-action-bar"
          role="toolbar"
          aria-label="已选消息操作"
        >
          <!-- 液态玻璃（组件级，2026-12-11）：fixed 胶囊、祖先链干净 ⇒ 只上这一颗，
               消息行/头像一律不上。?glass=0 / 无 WebGL2 时自动回落到 CSS token 玻璃。 -->
          <GlassSurface material="clear" :tint="0.5" />
          <button
            v-if="currentTab !== 'archived'"
            type="button"
            class="x-sab-btn"
            :disabled="selectedMessageCount === 0"
            @click="archiveSelectedMessages"
          >
            归档{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
          </button>
          <button
            v-else
            type="button"
            class="x-sab-btn"
            :disabled="selectedMessageCount === 0"
            @click="unarchiveSelectedMessages"
          >
            取消归档{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
          </button>
          <button
            type="button"
            class="x-sab-btn"
            :disabled="selectedMessageCount === 0"
            @click="markSelectedMessagesAsRead"
          >
            已读{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
          </button>
        </div>
      </transition>

      <!-- Notifications List -->
      <div class="x-list">
        <!-- Error State (优先显示错误状态) -->
        <EmptyState
          v-if="!isLoggedIn"
          class="x-empty x-login-required"
          variant="inbox"
          title="登录以查看消息"
          description="登录后可以接收回复、点赞和系统通知。"
          action-text="立即登录"
          @action="showLoginModal = true"
        />
        <EmptyState
          v-else-if="notificationsLoadError"
          class="x-empty"
          variant="search"
          title="通知加载失败"
          :description="notificationsLoadError"
          action-text="点击重试"
          @action="loadNotifications"
        />
        <!-- Skeleton Loading — 1:1 复刻 P1 左列表 + 右详情 -->
        <div v-else-if="loading && currentTab !== 'archived'" class="x-skeleton-wrap">
          <div class="x-skeleton-list">
            <div v-for="i in 5" :key="i" class="x-skeleton-item">
              <div class="x-skeleton-avatar"></div>
              <div class="x-skeleton-content">
                <div class="x-skeleton-line x-skeleton-title"></div>
                <div class="x-skeleton-line x-skeleton-text"></div>
                <div class="x-skeleton-line x-skeleton-text short"></div>
              </div>
              <div class="x-skeleton-right">
                <div class="x-skeleton-line x-skeleton-badge"></div>
              </div>
            </div>
          </div>
          <div class="x-skeleton-detail" aria-hidden="true">
            <div class="x-skeleton-detail-header">通知详情</div>
            <div class="x-skeleton-detail-card">
              <div class="x-skeleton-detail-avatar"></div>
              <div class="x-skeleton-detail-meta">
                <div class="x-skeleton-line" style="width: 140px; height: 16px"></div>
                <div
                  class="x-skeleton-line"
                  style="width: 80px; height: 20px; border-radius: 8px; margin-top: 8px"
                ></div>
              </div>
            </div>
            <div
              class="x-skeleton-line"
              style="width: 60%; height: 22px; margin: 24px 0 12px"
            ></div>
            <div class="x-skeleton-line" style="width: 90%; height: 14px"></div>
            <div class="x-skeleton-line" style="width: 80%; height: 14px; margin-top: 8px"></div>
            <div class="x-skeleton-detail-source">
              <div
                class="x-skeleton-line"
                style="width: 80px; height: 12px; margin-bottom: 12px"
              ></div>
              <div class="x-skeleton-line" style="width: 100%; height: 14px"></div>
              <div class="x-skeleton-line" style="width: 92%; height: 14px; margin-top: 8px"></div>
            </div>
            <div class="x-skeleton-line" style="width: 160px; height: 12px; margin-top: 32px"></div>
          </div>
        </div>
        <div v-else-if="currentTab === 'archived' && archivedLoading" class="x-skeleton-list">
          <div v-for="i in 3" :key="i" class="x-skeleton-item">
            <div class="x-skeleton-avatar"></div>
            <div class="x-skeleton-content">
              <div class="x-skeleton-line x-skeleton-title"></div>
              <div class="x-skeleton-line x-skeleton-text"></div>
              <div class="x-skeleton-line x-skeleton-text short"></div>
            </div>
            <div class="x-skeleton-right">
              <div class="x-skeleton-line x-skeleton-badge"></div>
            </div>
          </div>
        </div>
        <div
          v-else-if="filteredMessages.length > 0"
          class="x-inbox-list content-swap-in-fade"
          role="listbox"
          aria-label="消息列表"
          :aria-multiselectable="isSelectMode ? 'true' : 'false'"
        >
          <!-- 虚拟滚动列表（当消息超过阈值时启用） -->
          <div
            v-if="shouldUseVirtualScroll"
            class="x-virtual-list-container"
            v-bind="containerProps"
            @scroll="handleVirtualScroll"
          >
            <div v-bind="wrapperProps">
              <div
                v-for="{ data: msg } in virtualMessages"
                :key="msg.id"
                class="x-item"
                role="option"
                tabindex="0"
                :data-message-id="msg.id"
                :class="{
                  unread: msg.status === 'unread',
                  'is-selecting': isSelectMode,
                  selected: selectedMessageIds.has(msg.id),
                  'active-detail': selectedMessage?.id === msg.id && !isSelectMode,
                }"
                :aria-selected="isSelectMode ? selectedMessageIds.has(msg.id) : undefined"
                @click="onItemClick(msg, $event)"
                @pointerdown="onItemPointerDown(msg, $event)"
                @pointerup="cancelLongPress"
                @pointerleave="cancelLongPress"
                @pointercancel="cancelLongPress"
                @contextmenu.prevent="onItemContextMenu(msg)"
                @keydown.enter="isSelectMode ? toggleMessageSelection(msg.id) : showDetail(msg)"
                @keydown.space.prevent="
                  isSelectMode ? toggleMessageSelection(msg.id) : showDetail(msg)
                "
              >
                <!-- 左侧：头像或选择框（未读蓝点叠在头像角标） -->
                <div
                  v-if="isSelectMode"
                  class="x-select-check"
                  @click.stop="toggleMessageSelection(msg.id, $event)"
                >
                  <span class="x-checkbox" :class="{ checked: selectedMessageIds.has(msg.id) }">
                    <svg
                      v-if="selectedMessageIds.has(msg.id)"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3"
                    >
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                  </span>
                </div>
                <div class="x-item-left">
                  <div class="x-avatar-wrapper">
                    <img
                      v-if="msg.sender?.avatar_url"
                      :src="msg.sender.avatar_url"
                      class="x-avatar-img"
                      alt="avatar"
                      loading="lazy"
                    />
                    <div v-else class="x-avatar" :style="avatarTone(msg.sender?.username)">
                      {{ msg.sender?.username?.charAt(0)?.toUpperCase?.() || 'S' }}
                    </div>
                    <span
                      v-if="msg.status === 'unread' && !isSelectMode"
                      class="x-unread-dot"
                      aria-hidden="true"
                    ></span>
                  </div>
                </div>
                <!-- 中间：主要内容（两行制：身份行 + 内容行） -->
                <div class="x-item-main">
                  <div class="x-item-meta">
                    <div class="x-item-identity">
                      <span class="x-sender-name">{{ msg.sender?.username || '系统' }}</span>
                      <span :class="['x-action-type', `x-t-${msg.type}`]">{{
                        msg._typeLabel
                      }}</span>
                    </div>
                    <span class="x-date inline-date">{{ msg._formattedDate }}</span>
                  </div>
                  <div v-if="msg._summary" class="x-item-content">
                    <span class="x-text">{{ msg._summary }}</span>
                  </div>
                </div>
                <!-- 右侧：时间和状态 -->
                <div class="x-item-right">
                  <span class="x-date">{{ msg._formattedDate }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- 普通列表（消息少于阈值时使用）：日期分组 + 同帖点赞聚合 + 左滑手势 cell -->
          <!-- v-memo 已摘（2026-11-21）：行数 ≤100 时 memo 收益趋零，而左滑手势直接改行内
               DOM，memo 跳过补丁会让 transform/显隐与状态脱钩 -->
          <template v-else>
            <template v-for="entry in displayListEntries" :key="entry.id">
              <!-- 日期分组头（今天/昨天/7 天内/更早，纯展示层）；
                   .x-inbox-list 的 overflow:hidden(玻璃圆角裁切)会废掉 sticky ⇒ 不做吸顶 -->
              <div
                v-if="entry.kind === 'header'"
                class="x-date-group-header"
                :data-group="entry.groupKey"
              >
                {{ entry.label }}
              </div>
              <!-- 同帖点赞聚合行：点开行内展开成员；选择模式不出现（displayListEntries 已切原始流） -->
              <div
                v-else-if="entry.kind === 'aggregate'"
                class="x-item x-aggregate-row"
                role="option"
                tabindex="0"
                :class="{
                  unread: entry.unreadCount > 0,
                  'is-expanded': expandedAggregateIds.has(entry.id),
                }"
                :aria-expanded="expandedAggregateIds.has(entry.id) ? 'true' : 'false'"
                @click="toggleAggregate(entry.id)"
                @keydown.enter.prevent="toggleAggregate(entry.id)"
                @keydown.space.prevent="toggleAggregate(entry.id)"
              >
                <div class="x-avatar-stack" aria-hidden="true">
                  <div v-for="m in entry.members.slice(0, 3)" :key="m.id" class="x-stack-avatar">
                    <img
                      v-if="m.sender?.avatar_url"
                      :src="m.sender.avatar_url"
                      class="x-avatar-img"
                      alt=""
                      loading="lazy"
                    />
                    <div v-else class="x-avatar" :style="avatarTone(m.sender?.username)">
                      {{ m.sender?.username?.charAt(0)?.toUpperCase?.() || 'S' }}
                    </div>
                  </div>
                </div>
                <div class="x-item-main">
                  <div class="x-item-meta">
                    <div class="x-item-identity">
                      <span class="x-sender-name">{{ aggregateActorNames(entry.members) }}</span>
                      <span class="x-action-type x-t-like">赞了你</span>
                    </div>
                    <span class="x-date inline-date">{{ formatDate(entry.created_at) }}</span>
                  </div>
                  <div class="x-item-content">
                    <span class="x-text">{{ aggregateRowText(entry) }}</span>
                  </div>
                </div>
                <div class="x-item-right">
                  <span v-if="entry.unreadCount > 0" class="x-agg-unread x-filter-count">
                    {{ entry.unreadCount }}
                  </span>
                  <svg
                    class="x-agg-chevron"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                  >
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </div>
              </div>
              <!-- 消息行：cell 承载左滑按钮层（行透明底 ⇒ 按钮层随拖拽 opacity 显形）；
                   聚合展开的成员行带 data-agg-member（连接线/缩进/错峰入场动画的挂钩） -->
              <div
                v-else
                class="x-item-swipe-cell"
                :class="{ 'is-agg-last': entry.aggLast }"
                :data-agg-member="entry.aggId || undefined"
                :data-swipe-id="entry.msg.id"
                :style="
                  entry.aggMember ? { animationDelay: entry.aggIndex * 40 + 'ms' } : undefined
                "
              >
                <div class="x-swipe-actions" aria-hidden="false">
                  <button
                    v-if="currentTab !== 'archived' && entry.msg.status === 'unread'"
                    type="button"
                    class="x-swipe-btn read"
                    @click.stop="swipeMarkRead(entry.msg)"
                  >
                    已读
                  </button>
                  <button
                    v-if="currentTab !== 'archived'"
                    type="button"
                    class="x-swipe-btn archive"
                    @click.stop="swipeArchive(entry.msg)"
                  >
                    归档
                  </button>
                  <button
                    v-else
                    type="button"
                    class="x-swipe-btn unarchive"
                    @click.stop="swipeArchive(entry.msg)"
                  >
                    取消归档
                  </button>
                </div>
                <div
                  class="x-item"
                  role="option"
                  tabindex="0"
                  :data-message-id="entry.msg.id"
                  :class="{
                    unread: entry.msg.status === 'unread',
                    'is-selecting': isSelectMode,
                    selected: selectedMessageIds.has(entry.msg.id),
                    'active-detail': selectedMessage?.id === entry.msg.id && !isSelectMode,
                  }"
                  :aria-selected="isSelectMode ? selectedMessageIds.has(entry.msg.id) : undefined"
                  @click="onItemClick(entry.msg, $event)"
                  @pointerdown="onRowGestureDown(entry.msg, $event)"
                  @pointermove="onRowGestureMove"
                  @pointerup="onRowGestureUp"
                  @pointerleave="onRowGestureCancel"
                  @pointercancel="onRowGestureCancel"
                  @contextmenu.prevent="onItemContextMenu(entry.msg)"
                  @keydown.enter="
                    isSelectMode ? toggleMessageSelection(entry.msg.id) : showDetail(entry.msg)
                  "
                  @keydown.space.prevent="
                    isSelectMode ? toggleMessageSelection(entry.msg.id) : showDetail(entry.msg)
                  "
                >
                  <!-- 左侧：头像或选择框（未读蓝点叠在头像角标） -->
                  <div
                    v-if="isSelectMode"
                    class="x-select-check"
                    @click.stop="toggleMessageSelection(entry.msg.id, $event)"
                  >
                    <span
                      class="x-checkbox"
                      :class="{ checked: selectedMessageIds.has(entry.msg.id) }"
                    >
                      <svg
                        v-if="selectedMessageIds.has(entry.msg.id)"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="3"
                      >
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                    </span>
                  </div>
                  <div class="x-item-left">
                    <div class="x-avatar-wrapper">
                      <img
                        v-if="entry.msg.sender?.avatar_url"
                        :src="entry.msg.sender.avatar_url"
                        class="x-avatar-img"
                        alt="avatar"
                        loading="lazy"
                      />
                      <div v-else class="x-avatar" :style="avatarTone(entry.msg.sender?.username)">
                        {{ entry.msg.sender?.username?.charAt(0)?.toUpperCase?.() || 'S' }}
                      </div>
                      <span
                        v-if="entry.msg.status === 'unread' && !isSelectMode"
                        class="x-unread-dot"
                        aria-hidden="true"
                      ></span>
                    </div>
                  </div>
                  <!-- 中间：主要内容（两行制：身份行 + 内容行） -->
                  <div class="x-item-main">
                    <div class="x-item-meta">
                      <div class="x-item-identity">
                        <span class="x-sender-name">{{
                          entry.msg.sender?.username || '系统'
                        }}</span>
                        <span :class="['x-action-type', `x-t-${entry.msg.type}`]">{{
                          entry.msg._typeLabel
                        }}</span>
                      </div>
                      <span class="x-date inline-date">{{ entry.msg._formattedDate }}</span>
                    </div>
                    <div v-if="entry.msg._summary" class="x-item-content">
                      <span class="x-text">{{ entry.msg._summary }}</span>
                    </div>
                  </div>
                  <!-- 右侧：时间和状态 -->
                  <div class="x-item-right">
                    <span class="x-date">{{ entry.msg._formattedDate }}</span>
                    <!-- 悬停快捷操作 -->
                    <div class="x-quick-actions" @click.stop>
                      <button
                        v-if="currentTab !== 'archived'"
                        class="x-quick-btn archive"
                        @click="archiveMessage(entry.msg)"
                        title="归档"
                        aria-label="归档"
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                        >
                          <path d="M21 8v13H3V8"></path>
                          <path d="M1 3h22v5H1z"></path>
                          <line x1="10" y1="12" x2="14" y2="12"></line>
                        </svg>
                      </button>
                      <button
                        v-if="currentTab === 'archived'"
                        class="x-quick-btn unarchive"
                        @click="unarchiveMessage(entry.msg)"
                        title="取消归档"
                        aria-label="取消归档"
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                        >
                          <path d="M21 8v13H3V8"></path>
                          <path d="M1 3h22v5H1z"></path>
                          <line x1="10" y1="12" x2="14" y2="12"></line>
                        </svg>
                      </button>
                      <button
                        v-if="entry.msg.status === 'unread' && currentTab !== 'archived'"
                        class="x-quick-btn mark-read"
                        @click="markAsRead(entry.msg)"
                        title="标记已读"
                        aria-label="标记已读"
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                        >
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </template>
          <div
            v-if="currentTab !== 'archived' && hasMoreNotifications"
            ref="loadMoreSentinelRef"
            class="x-load-more-row"
          >
            <span v-if="loadingMoreNotifications" class="x-load-more-spinner" />
            <button
              v-show="!loadingMoreNotifications"
              class="x-load-more-btn"
              :disabled="loadingMoreNotifications"
              @click="loadMoreNotifications"
            >
              {{ loadMoreNotificationLabel }}
            </button>
          </div>
          <div
            v-if="currentTab === 'archived' && archivedHasMore"
            ref="archivedLoadMoreSentinelRef"
            class="x-load-more-row"
          >
            <span v-if="archivedLoadingMore" class="x-load-more-spinner" />
            <button
              v-show="!archivedLoadingMore"
              class="x-load-more-btn"
              :disabled="archivedLoadingMore"
              @click="loadMoreArchivedNotifications"
            >
              {{ archivedLoadingMore ? '加载中...' : '加载更多已归档通知' }}
            </button>
          </div>
        </div>
        <EmptyState
          v-else-if="currentTab === 'archived'"
          class="x-empty"
          variant="inbox"
          :title="emptyStateTitle"
          :description="emptyStateDescription"
        />
        <EmptyState
          v-else-if="dataLoadedOnce"
          class="x-empty"
          variant="inbox"
          :title="emptyStateTitle"
          :description="emptyStateDescription"
          :action-text="emptyStateActionText"
          @action="handleEmptyStateAction"
        />
      </div>
    </div>

    <!-- Detail Panel (desktop: inline split, mobile: overlay drawer) -->
    <!-- Teleport to body on mobile to escape .tab-page transform containment that breaks position:fixed -->
    <Teleport to="body" :disabled="teleportDisabled">
      <div
        v-if="showOverlay"
        class="x-detail-container"
        :class="{ 'is-closing': isDetailClosing }"
        role="dialog"
        aria-modal="true"
        aria-label="通知详情"
        @keydown.tab="trapDetailFocus"
        @click.self="closeDetailWithDraftGuard"
      >
        <div
          v-if="selectedMessage"
          ref="detailPanelRef"
          class="x-detail-panel"
          :class="{ 'is-closing': isDetailClosing }"
          tabindex="-1"
          @keydown.tab="trapDetailFocus"
          @click.stop
        >
          <!-- 详情是读内容的面：2026-12-12 用户口径改为纯白纸面，不再挂组件级玻璃
                 （tinted 画布会把白底再折成灰）。玻璃材质留在浮层控件：
                 选择动作条、筛选下拉 / 详情「更多」菜单。 -->
          <div class="drawer-header">
            <UserCenterBackButton
              class="x-detail-back"
              label="返回消息列表"
              @click="closeDetailWithDraftGuard"
            />
            <h3>通知详情</h3>
            <div class="detail-header-nav" aria-label="切换通知">
              <button
                type="button"
                class="notif-action-btn detail-nav detail-nav-prev"
                :disabled="!hasPrevMessage"
                :aria-label="hasPrevMessage ? '上一条通知' : '没有上一条通知'"
                title="上一条通知（K）"
                @click="navigateDetail(-1)"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <path d="m15 18-6-6 6-6" />
                </svg>
                <span class="detail-nav-label">上一条</span>
              </button>
              <button
                type="button"
                class="notif-action-btn detail-nav detail-nav-next"
                :disabled="!hasNextMessage"
                :aria-label="hasNextMessage ? '下一条通知' : '没有下一条通知'"
                title="下一条通知（J）"
                @click="navigateDetail(1)"
              >
                <span class="detail-nav-label">下一条</span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </div>
          </div>
          <div class="drawer-content">
            <div class="detail-user-card">
              <div class="large-avatar-wrapper">
                <img
                  v-if="selectedMessage.sender?.avatar_url"
                  :src="selectedMessage.sender.avatar_url"
                  class="large-avatar-img"
                  alt="avatar"
                  loading="lazy"
                />
                <div
                  v-else
                  class="large-avatar"
                  :style="avatarTone(selectedMessage.sender?.username)"
                >
                  {{ selectedMessage.sender?.username?.charAt(0)?.toUpperCase?.() || 'S' }}
                </div>
              </div>
              <div class="user-info">
                <span class="name">{{ selectedMessage.sender?.username || '系统' }}</span>
                <span class="type">{{ getNotificationTypeLabel(selectedMessage.type) }}</span>
                <time class="detail-time" :datetime="selectedMessage.created_at">
                  {{ formatDate(selectedMessage.created_at) }}
                </time>
              </div>
            </div>
            <div class="detail-body">
              <h2 ref="detailTitleRef" class="detail-title" tabindex="-1">
                {{ getNotificationTitle(selectedMessage) }}
              </h2>
              <p class="main-text">{{ getNotificationContent(selectedMessage) }}</p>
              <button
                v-if="canViewOriginalPost"
                type="button"
                class="source-content is-clickable"
                :aria-label="selectedSourceTitle ? `查看原帖：${selectedSourceTitle}` : '查看原帖'"
                @click="viewOriginalPost"
              >
                <span class="source-label">{{ getNotificationSourceLabel(selectedMessage) }}</span>
                <span v-if="selectedSourceTitle" class="source-title">{{
                  selectedSourceTitle
                }}</span>
                <span class="source-text">{{ getNotificationSourceText(selectedMessage) }}</span>
                <span class="source-link">
                  查看原文
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </span>
              </button>
              <div
                v-else-if="selectedMessage.type === 'comment' || selectedMessage.type === 'like'"
                class="source-content"
              >
                <span class="source-label">{{ getNotificationSourceLabel(selectedMessage) }}</span>
                <p class="source-text">{{ getNotificationSourceText(selectedMessage) }}</p>
              </div>
              <time class="full-date" :datetime="selectedMessage.created_at">{{
                new Date(selectedMessage.created_at).toLocaleString('zh-CN', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              }}</time>
            </div>
            <!-- Reply Input Section -->
            <Transition name="fade-slide">
              <div v-if="showReplyInput" class="reply-input-section">
                <textarea
                  ref="replyTextareaRef"
                  v-model="replyContent"
                  :placeholder="`回复 @${selectedMessage.sender?.username || '用户'}...`"
                  rows="3"
                  class="reply-textarea"
                  :disabled="isReplySubmitting"
                ></textarea>
                <div class="reply-controls">
                  <button
                    class="cancel-reply-btn"
                    @click="cancelReply"
                    :disabled="isReplySubmitting"
                  >
                    取消
                  </button>
                  <button
                    class="submit-reply-btn"
                    @click="submitReply"
                    :disabled="!replyContent.trim() || isReplySubmitting"
                  >
                    {{ isReplySubmitting ? '发送中...' : '发送' }}
                  </button>
                </div>
              </div>
            </Transition>
            <!-- Action Buttons -->
            <div class="notification-actions">
              <button
                v-if="selectedMessage.type === 'comment'"
                class="notif-action-btn reply is-primary"
                @click="openReplyInput"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <polyline points="9 17 4 12 9 7"></polyline>
                  <path d="M20 18v-2a4 4 0 0 0-4-4H4"></path>
                </svg>
                回复
              </button>
              <button
                v-if="canViewOriginalPost"
                class="notif-action-btn view-post is-primary"
                @click="viewOriginalPost"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                  <polyline points="15 3 21 3 21 9"></polyline>
                  <line x1="10" y1="14" x2="21" y2="3"></line>
                </svg>
                查看原文
              </button>
              <BohDropdown
                v-model="detailMoreOpen"
                ref="detailMoreDropdownRef"
                placement="top-end"
                label="更多通知操作"
                min-width="180px"
                glass
              >
                <template #trigger="{ open, toggle }">
                  <button
                    type="button"
                    class="notif-action-btn detail-more-trigger"
                    :aria-expanded="open"
                    aria-haspopup="menu"
                    @click="toggle"
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      aria-hidden="true"
                    >
                      <circle cx="5" cy="12" r="1.5" />
                      <circle cx="12" cy="12" r="1.5" />
                      <circle cx="19" cy="12" r="1.5" />
                    </svg>
                    更多
                  </button>
                </template>
                <template #default="{ close }">
                  <button
                    v-if="canRetryModerationNotification(selectedMessage)"
                    type="button"
                    class="boh-dropdown__item"
                    data-detail-action="retry"
                    :disabled="isRetryingSelectedNotification"
                    @click="
                      close();
                      retryRejectedPostFromNotification();
                    "
                  >
                    {{ isRetryingSelectedNotification ? '重试中...' : '重试一次' }}
                  </button>
                  <button
                    v-if="selectedMessage.status === 'unread'"
                    type="button"
                    class="boh-dropdown__item"
                    data-detail-action="mark-read"
                    @click="
                      close();
                      markAsRead(selectedMessage);
                    "
                  >
                    标记已读
                  </button>
                  <button
                    v-if="!selectedMessage.archived_at"
                    type="button"
                    class="boh-dropdown__item"
                    data-detail-action="archive"
                    @click="
                      close();
                      archiveMessageFromDetail();
                    "
                  >
                    归档
                  </button>
                  <button
                    v-else
                    type="button"
                    class="boh-dropdown__item"
                    data-detail-action="unarchive"
                    @click="
                      close();
                      unarchiveMessageFromDetail();
                    "
                  >
                    取消归档
                  </button>
                </template>
              </BohDropdown>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import EmptyState from '@/components/ui/EmptyState.vue';
import BohDropdown from '@/components/ui/BohDropdown.vue';
import UserCenterBackButton from '@/components/UserCenterBackButton.vue';
// 组件级液态玻璃（2026-12-11 Phase B）：只挂详情抽屉与选择动作条两个 fixed 面。
import GlassSurface from '@/components/liquid-glass/GlassSurface.vue';
// 页头按钮（2026-12-12）：官方 GlassButton 形态（clear + swell + pull），
// 走 WebGL 画布而不是 backdrop-filter —— sticky 页头的采样死区（§21.11）对它无效。
import GlassButton from '@/components/liquid-glass/GlassButton.vue';
import { useMessagesCenter } from './composables/useMessagesCenter.js';

const {
  aggregateRowText,
  archiveMessage,
  archiveMessageFromDetail,
  archiveSelectedMessages,
  archivedHasMore,
  archivedLoading,
  archivedLoadingMore,
  avatarTone,
  canRetryModerationNotification,
  canViewOriginalPost,
  cancelLongPress,
  cancelReply,
  closeDetailWithDraftGuard,
  containerProps,
  currentTab,
  dataLoadedOnce,
  detailMoreOpen,
  displayListEntries,
  emptyStateDescription,
  emptyStateTitle,
  enterSelectMode,
  exitSelectMode,
  expandedAggregateIds,
  filterDropdownOpen,
  filterSummaryText,
  filteredMessages,
  formatDate,
  getNotificationContent,
  getNotificationSourceLabel,
  getNotificationSourceText,
  getNotificationTitle,
  getNotificationTypeLabel,
  handleVirtualScroll,
  hasMoreNotifications,
  hasNextMessage,
  hasPrevMessage,
  isAllFilteredSelected,
  isDetailClosing,
  isFromUserSpace,
  isLoggedIn,
  isReplySubmitting,
  isRetryingSelectedNotification,
  isSelectMode,
  loadMoreArchivedNotifications,
  loadMoreNotificationLabel,
  loadMoreNotifications,
  loadNotifications,
  loading,
  loadingMoreNotifications,
  markAllAsRead,
  markAsRead,
  markSelectedMessagesAsRead,
  navigateDetail,
  notificationsLoadError,
  onItemClick,
  onItemContextMenu,
  onItemPointerDown,
  onRowGestureCancel,
  onRowGestureDown,
  onRowGestureMove,
  onRowGestureUp,
  openReplyInput,
  replyContent,
  retryRejectedPostFromNotification,
  selectAllFiltered,
  selectedMessage,
  selectedMessageCount,
  selectedMessageIds,
  selectedSourceTitle,
  serverUnreadCount,
  setNotificationTab,
  shouldUseVirtualScroll,
  showDetail,
  showLoginModal,
  showOverlay,
  showReplyInput,
  showUnreadOnly,
  submitReply,
  swipeArchive,
  swipeMarkRead,
  teleportDisabled,
  toggleAggregate,
  toggleMessageSelection,
  trapDetailFocus,
  typeFilterTabs,
  typeUnreadCounts,
  unarchiveMessage,
  unarchiveMessageFromDetail,
  unarchiveSelectedMessages,
  unreadTotalCount,
  viewOriginalPost,
  virtualMessages,
  wrapperProps,
  loadMoreSentinelRef,
  archivedLoadMoreSentinelRef,
  detailPanelRef,
  detailTitleRef,
  replyTextareaRef,
  detailMoreDropdownRef,
  aggregateActorNames,
  searchQuery,
  isSearchActive,
  clearSearch,
  emptyStateActionText,
  handleEmptyStateAction,
} = useMessagesCenter();

// 供宿主（UserSpaceMain 的智能建议岛）调用：一键全部已读走组件内完整闭环
// （markAllNotificationsAsRead RPC + 本地列表翻转 + triggerUnreadRefresh）
// 宿主必须传 { silent: true }：成功反馈归灵动岛，页面内不再重复弹 toast。
defineExpose({
  markAllAsRead,
});
</script>

<style scoped>
@import './style.scoped.css';
</style>
