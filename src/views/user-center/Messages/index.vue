<template>
  <div
    class="x-notifications-container"
    :class="{
      'minimal-mode': minimal,
      'detail-open': selectedMessage,
      'select-bar-open': isSelectMode,
    }"
    :style="{
      '--user-center-nav-offset': isFromUserSpace ? '0px' : '72px',
      paddingTop: isFromUserSpace ? '0px' : '72px',
    }"
  >
    <div class="x-master-panel">
      <template v-if="!minimal">
        <UserCenterPageHeader title="消息中心" max-width="1200px" @back="goBack" />
      </template>
      <!-- Sticky Header -->
      <header v-if="!minimal && isLoggedIn" class="x-header">
        <div class="x-filter-bar">
          <template v-if="isSelectMode">
            <button type="button" class="x-filter-chip select-all" @click="selectAllFiltered">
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
              全选
            </button>
            <div class="x-filter-actions">
              <div class="x-filter-actions-desktop">
                <button class="x-select-btn active" @click="toggleSelectMode">完成</button>
                <button
                  v-if="currentTab !== 'archived'"
                  class="x-mark-all-btn"
                  :disabled="selectedMessageCount === 0"
                  @click="archiveSelectedMessages"
                >
                  归档{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
                </button>
                <button
                  v-else
                  class="x-mark-all-btn"
                  :disabled="selectedMessageCount === 0"
                  @click="unarchiveSelectedMessages"
                >
                  取消归档{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
                </button>
                <button
                  class="x-mark-all-btn"
                  :disabled="selectedMessageCount === 0"
                  @click="markSelectedMessagesAsRead"
                >
                  已读{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
                </button>
              </div>
              <div class="x-select-actions-dropdown">
                <button
                  type="button"
                  class="x-select-btn x-select-actions-trigger"
                  :class="{ active: actionsDropdownOpen }"
                  @click="toggleActionsDropdown"
                >
                  操作
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    :class="{ open: actionsDropdownOpen }"
                  >
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
                <Transition name="x-pop">
                  <div v-if="actionsDropdownOpen" class="x-select-actions-menu" @click.stop>
                    <button
                      type="button"
                      class="x-select-action-item"
                      @click="
                        toggleSelectMode();
                        toggleActionsDropdown();
                      "
                    >
                      完成
                    </button>
                    <button
                      v-if="currentTab !== 'archived'"
                      type="button"
                      class="x-select-action-item"
                      :disabled="selectedMessageCount === 0"
                      @click="
                        archiveSelectedMessages();
                        toggleActionsDropdown();
                      "
                    >
                      归档{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
                    </button>
                    <button
                      v-else
                      type="button"
                      class="x-select-action-item"
                      :disabled="selectedMessageCount === 0"
                      @click="
                        unarchiveSelectedMessages();
                        toggleActionsDropdown();
                      "
                    >
                      取消归档{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
                    </button>
                    <button
                      type="button"
                      class="x-select-action-item"
                      :disabled="selectedMessageCount === 0"
                      @click="
                        markSelectedMessagesAsRead();
                        toggleActionsDropdown();
                      "
                    >
                      已读{{ selectedMessageCount ? ` ${selectedMessageCount}` : '' }}
                    </button>
                  </div>
                </Transition>
              </div>
            </div>
          </template>
          <template v-else>
            <BohDropdown v-model="filterDropdownOpen" label="按类型筛选通知" min-width="196px">
              <template #trigger="{ open, toggle }">
                <button
                  type="button"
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
                </button>
              </template>
              <template #default="{ close }">
                <div class="x-filter-section">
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
                </div>
              </template>
            </BohDropdown>
            <button v-if="currentTab !== 'archived'" class="x-select-btn" @click="toggleSelectMode">
              选择
            </button>
          </template>
        </div>
      </header>

      <!-- Minimal Mode Header -->
      <header v-if="minimal && isLoggedIn" class="x-header-minimal">
        <div class="x-minimal-main">
          <div
            class="x-filter-bar minimal-filter-bar"
            :class="{ 'x-select-toolbar': isSelectMode }"
          >
            <template v-if="isSelectMode">
              <button
                type="button"
                class="x-select-cancel"
                aria-label="退出选择"
                @click="exitSelectMode"
              >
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
              </button>
              <!-- 2026-11-21 批量减按钮:「全部|未读」分段删除(职责并入外置未读 chip),
                   计数并入全选 chip(aria-live 保留)⇒ 工具条 = 取消 / 全选·N -->
              <button
                type="button"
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
              </button>
            </template>
            <template v-else>
              <BohDropdown v-model="filterDropdownOpen" label="按类型筛选通知" min-width="196px">
                <template #trigger="{ open, toggle }">
                  <button
                    type="button"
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
                  </button>
                </template>
                <template #default="{ close }">
                  <div class="x-filter-section">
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
                  </div>
                </template>
              </BohDropdown>
              <!-- 「只看未读」外置(2026-11-21):高频操作从下拉两跳变一跳,并取代
                   选择模式内的「全部|未读」分段成为未读筛选的唯一真源 -->
              <button
                type="button"
                class="x-filter-chip x-unread-chip"
                :class="{ active: showUnreadOnly }"
                :aria-pressed="showUnreadOnly ? 'true' : 'false'"
                @click="showUnreadOnly = !showUnreadOnly"
              >
                未读<span v-if="unreadTotalCount" class="x-filter-count">{{
                  unreadTotalCount
                }}</span>
              </button>
            </template>
          </div>
        </div>
        <div v-if="!isSelectMode" class="x-header-actions-minimal">
          <!-- 常驻「全部已读」（2026-11-21 二次改版）：不再按未读数隐藏——0 未读时置灰
               禁用，入口永远可见可发现（用户反馈「看不到」的根因就是 0 未读整颗消失）。
               启用判定走 serverUnreadCount（服务端真源）；已归档分区隐藏
               （mark_all_as_read 只作用收件箱）。 -->
          <button
            v-if="currentTab !== 'archived'"
            class="x-mark-all-btn-minimal"
            :disabled="serverUnreadCount === 0"
            @click="markAllAsRead()"
          >
            全部已读
          </button>
          <button class="x-mark-all-btn-minimal" @click="enterSelectMode()">选择</button>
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
          action-text="刷新试试"
          @action="loadNotifications"
        />
      </div>
    </div>

    <!-- Detail Panel (desktop: inline split, mobile: overlay drawer) -->
    <!-- Teleport to body on mobile to escape .tab-page transform containment that breaks position:fixed -->
    <Teleport to="body" :disabled="teleportDisabled">
      <div
        v-if="showOverlay"
        class="x-detail-container"
        role="dialog"
        aria-modal="true"
        aria-label="通知详情"
        @keydown.tab="trapDetailFocus"
        @click.self="closeDetailWithDraftGuard"
      >
        <Transition
          name="slide-right"
          @before-enter="onTransitionStart"
          @after-leave="onTransitionEnd"
        >
          <div
            v-if="selectedMessage"
            ref="detailPanelRef"
            class="x-detail-panel"
            tabindex="-1"
            @keydown.tab="trapDetailFocus"
            @click.stop
          >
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
                  :aria-label="
                    selectedSourceTitle ? `查看原帖：${selectedSourceTitle}` : '查看原帖'
                  "
                  @click="viewOriginalPost"
                >
                  <span class="source-label">{{
                    getNotificationSourceLabel(selectedMessage)
                  }}</span>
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
                  <span class="source-label">{{
                    getNotificationSourceLabel(selectedMessage)
                  }}</span>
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
        </Transition>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import {
  ref,
  computed,
  onMounted,
  onUnmounted,
  onActivated,
  onDeactivated,
  watch,
  reactive,
  nextTick,
} from 'vue';
import { useInfiniteScroll } from '@/composables/useInfiniteScroll.js';
import { useRouter, useRoute } from 'vue-router';
import EmptyState from '@/components/ui/EmptyState.vue';
import BohDropdown from '@/components/ui/BohDropdown.vue';
import { useAuthStore } from '@/stores/auth';
import { storeToRefs } from 'pinia';
import { ensureNotificationStore } from '@/stores/notification-loader';
import {
  getUserNotifications,
  getArchivedNotifications,
  archiveNotification,
  unarchiveNotification,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  filterSelfActionNotifications,
} from '@/utils/api/notifications-api.js';
import { getCurrentUser } from '@/utils/api/auth-api.js';
import { createComment, retryPostModeration } from '@/utils/api/forum-api.js';
import { supabase } from '@/utils/supabase-client.js';
import { logger } from '@/utils/logger.js';
import { invalidateByTags } from '@/utils/request-core.js';
import { resolveSettingsBackLocation } from '@/utils/user-space-navigation.js';
import UserCenterBackButton from '@/components/UserCenterBackButton.vue';
import UserCenterPageHeader from '@/components/UserCenterPageHeader.vue';
import {
  getForumPostBody,
  getForumPostExcerpt,
  getForumPostTitle,
} from '@/utils/forum-post-format.js';
import {
  POST_REJECTED_NOTICE_TEXT,
  POST_REJECTED_NOTIFICATION_TYPE,
  POST_REPORT_LIMITED_NOTICE_TEXT,
  POST_REPORT_LIMITED_NOTIFICATION_TYPE,
  COMMENT_REJECTED_NOTICE_TEXT,
  COMMENT_REJECTED_NOTIFICATION_TYPE,
  POST_IMAGE_REJECTED_NOTICE_TEXT,
  POST_IMAGE_REJECTED_NOTIFICATION_TYPE,
  canRetryModerationNotificationBySet,
  loadRetriedNotificationIdSet,
  markRetriedNotificationId,
  persistRetriedNotificationIdSet,
} from '@/utils/moderation-retry-cache.js';
import { useVirtualList } from '@vueuse/core';
import { bohtoast } from '@/components/ui/boh-toast-controller.js';
import { showIsland } from '@/composables/useIsland.js';
import { useAutoGrowTextarea } from '@/composables/useAutoGrowTextarea.js';
import { isDialogBusy, useConfirmDialog } from '@/composables/useConfirmDialog.js';
import { useSwipeActions } from '@/composables/useSwipeActions.js';
import {
  buildAggregateEntries,
  buildDateGroups,
  aggregateActorNames,
} from '@/utils/notification-list-view.js';

// Props
const props = defineProps({
  minimal: {
    type: Boolean,
    default: false,
  },
});

const route = useRoute();
const isFromUserSpace = computed(
  () =>
    props.minimal ||
    String(route.query.from || '').startsWith('userspace') ||
    route.path === '/user-space',
);

const refreshUnreadCount = async (options = {}) => {
  const notificationStore = await ensureNotificationStore();
  notificationStoreRef.value = notificationStore;
  await notificationStore.refreshUnreadCount(options);
};

/** 服务端未读真源：与底栏徽标 / 一键已读建议岛同源（get_unread_notification_count RPC），
 *  不受列表分页影响——「全部已读」按钮的启用判定用它，不用本地已加载页的 unreadTotalCount。 */
const notificationStoreRef = ref(null);
const serverUnreadCount = computed(() => notificationStoreRef.value?.unreadCount ?? 0);
// setup 期就取 store（异步 loader 有缓存）：不依赖某次 refresh 才赋值，否则按钮
// 初次挂载会一直停在禁用态（2026-11-21 自查补上）。
void ensureNotificationStore().then((store) => {
  notificationStoreRef.value = store;
});

const router = useRouter();
const authStore = useAuthStore();
const { userInfo, isLoggedIn, isInitialized, showLoginModal } = storeToRefs(authStore);
const messages = ref([]);
const selectedMessage = ref(null);
const detailPanelRef = ref(null);
const detailTitleRef = ref(null);
const detailMoreOpen = ref(false);
const detailMoreDropdownRef = ref(null);
const lastFocusedMessageId = ref(null);
const showOverlay = ref(false);
const windowWidth = ref(window.innerWidth);
const isMobile = computed(() => windowWidth.value < 1024);
// 防止 Transition 动画期间 Teleport 切换导致 insertBefore 错误
const isTransitioning = ref(false);
const teleportDisabled = ref(!isMobile.value);
const loading = ref(true);
const dataLoadedOnce = ref(false);
const loadingMoreNotifications = ref(false);
const loadMoreSentinelRef = ref(null);
// 无限滚动哨兵：真源在 composables/useInfiniteScroll.js（plans/045 B3 收编）
const { observe: observeMessagesLoadMore, disconnect: disconnectMessagesLoadMore } =
  useInfiniteScroll(loadMoreSentinelRef, () => loadMoreNotifications(), {
    rootMargin: '200px',
    enabled: () => hasMoreNotifications.value && !loadingMoreNotifications.value,
  });
const notificationsLoadError = ref('');
const notificationsCursor = ref(null);
const hasMoreNotifications = ref(false);
const currentUserId = ref(null);
const currentTab = ref('all'); // 'all' | 'like' | 'comment' | 'impression' | 'system'
const LOTTERY_WIN_NOTIFICATION_TYPE = 'lottery_win';
const SUBSCRIPTION_NOTIFICATION_TYPE = 'subscription';
/* 商城订单进度（2026-11-03）：发送端 = 迁移 2026110322 的 trg_notify_shop_order_progress。
   与礼物通知（gift）拆成两个类型，是为了在「系统」分组里各自有正确的标题/文案 ——
   合并成一个 gift 会让订单消息显示成「礼物进度更新」。 */
const ORDER_NOTIFICATION_TYPE = 'order';
const MESSAGE_PAGE_SIZE = 24;
const MAX_CACHE_SIZE = 200; // LRU 缓存上限
const VIRTUAL_SCROLL_THRESHOLD = 100; // 虚拟滚动阈值
const NOTIFICATION_TABS = [
  { id: 'all', label: '全部' },
  { id: 'comment', label: '评论' },
  { id: 'like', label: '点赞' },
  { id: 'follow', label: '关注' },
  { id: 'impression', label: '印象' },
  { id: 'system', label: '系统' },
  { id: 'archived', label: '已归档' },
];

// ─── AbortController 管理 ───────────────────────────────────────────────
const abortControllers = reactive({
  notifications: null,
  archived: null,
  moreNotifications: null,
  moreArchived: null,
});

// ⚠️ 2026-10-04 删除：这里原有一个 createAbortController(key)，但**全文件从未调用过**
// ⇒ 上面的 abortControllers 永远是空的、abortAllRequests 实际是空操作（请求取消未接线）。
// 若要把取消真正接上，请直接用 @/utils/request-core.js 的 createKeyedAbortController，
// 不要再写一份本地实现。
const abortAllRequests = () => {
  Object.keys(abortControllers).forEach((key) => {
    if (abortControllers[key]) {
      abortControllers[key].abort();
      abortControllers[key] = null;
    }
  });
};

// ─── 合并状态管理 ───────────────────────────────────────────────────────
const messageState = reactive({
  inbox: {
    loading: false,
    error: null,
    loadingMore: false,
    hasMore: false,
    cursor: null,
  },
  archived: {
    loading: false,
    error: null,
    loadingMore: false,
    hasMore: false,
    cursor: null,
    loadedOnce: false,
  },
  realtime: {
    connected: false,
    reconnectAttempts: 0,
    lastError: null,
  },
});

// ─── LRU 缓存管理 ─────────────────────────────────────────────────────────
const applyLRUCache = (messages) => {
  if (messages.length <= MAX_CACHE_SIZE) {
    return messages;
  }
  // 保留最新的 MAX_CACHE_SIZE 条消息（已按时间排序）
  return messages.slice(0, MAX_CACHE_SIZE);
};

const trimCacheIfNeeded = () => {
  if (messages.value.length > MAX_CACHE_SIZE) {
    messages.value = applyLRUCache(messages.value);
    logger.debug('messages', `LRU 缓存清理：保留最新 ${MAX_CACHE_SIZE} 条消息`);
  }
  if (archivedMessages.value.length > MAX_CACHE_SIZE) {
    archivedMessages.value = applyLRUCache(archivedMessages.value);
    logger.debug('messages', `LRU 缓存清理：保留最新 ${MAX_CACHE_SIZE} 条归档消息`);
  }
};

// ─── 虚拟滚动 ───────────────────────────────────────────────────────────────
const shouldUseVirtualScroll = computed(() => {
  return filteredMessages.value.length > VIRTUAL_SCROLL_THRESHOLD;
});

const virtualListMessages = ref([]);

const {
  list: virtualMessages,
  containerProps,
  wrapperProps,
} = useVirtualList(virtualListMessages, {
  itemHeight: 88, // 大约的消息项高度
  overscan: 10,
});

const handleVirtualScroll = () => {
  // 虚拟滚动时的加载更多逻辑（已通过 IntersectionObserver 处理）
  // 这里不需要额外处理，保留函数以备将来扩展
};
let unreadRefreshInflight = null;
let lastUnreadRefreshAt = 0;
const UNREAD_REFRESH_MIN_INTERVAL_MS = 1200;
let messageCenterRealtimeChannels = [];
let realtimeRefreshTimer = null;
let pendingRealtimeRefresh = {
  notifications: false,
  forceCache: false,
};
const retryingNotificationIds = reactive({});
const retriedNotificationIdSet = ref(new Set());
const showUnreadOnly = ref(false);
const filterDropdownOpen = ref(false);
const isSelectMode = ref(false);
// 非 minimal（独立通知页）头部下拉状态；minimal 模式已改用底部一键操作栏
const actionsDropdownOpen = ref(false);
const selectedMessageIds = ref(new Set());
const lastSelectedMessageId = ref(null); // shift-click 范围多选的锚点
const selectFilterOpen = ref(false); // 预留：筛选下拉面板状态
const archivedMessages = ref([]);
const archivedHasMore = ref(false);
const archivedCursor = ref(null);
const archivedLoading = ref(false);
const archivedLoadingMore = ref(false);
const archivedLoadedOnce = ref(false);
const archivedLoadMoreSentinelRef = ref(null);
const { observe: observeArchivedLoadMore, disconnect: disconnectArchivedLoadMore } =
  useInfiniteScroll(archivedLoadMoreSentinelRef, () => loadMoreArchivedNotifications(), {
    rootMargin: '200px',
    enabled: () => archivedHasMore.value && !archivedLoadingMore.value,
  });
let loadNotificationsInflight = null;

const loadRetriedNotificationIds = () => {
  retriedNotificationIdSet.value = loadRetriedNotificationIdSet();
};

const markNotificationRetried = (notificationId) => {
  const marked = markRetriedNotificationId(retriedNotificationIdSet.value, notificationId);
  if (!marked) return;
  persistRetriedNotificationIdSet(retriedNotificationIdSet.value);
};

const canRetryModerationNotification = (notification) => {
  return canRetryModerationNotificationBySet(
    notification,
    retriedNotificationIdSet.value,
    POST_REJECTED_NOTIFICATION_TYPE,
  );
};

const isRetryingSelectedNotification = computed(() => {
  const key = String(selectedMessage.value?.id || '');
  return Boolean(key && retryingNotificationIds[key]);
});

// Reply to comment state
const showReplyInput = ref(false);
const replyContent = ref('');
const isReplySubmitting = ref(false);
const { confirm: confirmDialog } = useConfirmDialog();
// 回复框「多字扩展」：高度随内容长高，真源见 composables/useAutoGrowTextarea.js。
// ⚠️ 必须传 value：取消 / 发送成功 / 关闭详情都会主动清空 replyContent，
// 只绑 @input 的实现在这些路径上不会收缩。
const { textareaRef: replyTextareaRef } = useAutoGrowTextarea({
  value: () => replyContent.value,
});
const TASK_TIMEOUT_MS = 12000;

const withTaskTimeout = (promise, timeoutMs = TASK_TIMEOUT_MS, message = '请求超时，请稍后重试') =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    Promise.resolve(promise)
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });

const showMessageIsland = (title, message = '', type = 'info', options = {}) => {
  const iconMap = {
    success: 'success',
    error: 'warning',
    warning: 'warning',
    info: 'notification',
  };
  const icon = iconMap[type] || 'notification';
  const durationMs = options.action ? 5200 : type === 'error' || type === 'warning' ? 3600 : 3000;
  try {
    const payload = { title, message, icon, durationMs };
    if (typeof options.action === 'function') payload.onAction = options.action;
    return showIsland.notify(payload);
  } catch {
    return false;
  }
};
const _originShowFeedback = (message, type = 'info', options = {}) => {
  // 兜底走全站 BohToast 通道（plans/045 阶段 1）：actionLabel+action 归一为 action 对象
  if (options.actionLabel) {
    bohtoast.show(type, message, {
      sticky: true,
      action: {
        label: options.actionLabel,
        run: typeof options.action === 'function' ? options.action : null,
      },
    });
    return;
  }
  bohtoast.show(type, message);
};
const showFeedback = (message, type = 'info', options = {}) => {
  const text = String(message || '');
  // 将常见消息拆为标题/副标题
  let title = text;
  let msg = '';
  if (
    text.startsWith('已归档') ||
    text.startsWith('已取消归档') ||
    text.startsWith('已标记') ||
    text.startsWith('已恢复') ||
    text.startsWith('已撤销')
  ) {
    const parts = text.split('，');
    title = parts[0].slice(0, 24);
    msg = parts.slice(1).join('，') || (text.length > 24 ? text.slice(24) : '');
  } else if (text.length > 24) {
    title = text.slice(0, 24);
    msg = text.slice(24);
  }
  // 优先灵动岛
  const ok = showMessageIsland(title, msg, type, options);
  if (ok) return;
  return _originShowFeedback(message, type, options);
};

const mergeById = (currentRows = [], incomingRows = []) => {
  const map = new Map();
  [...currentRows, ...incomingRows].forEach((row) => {
    if (row?.id) map.set(row.id, { ...(map.get(row.id) || {}), ...row });
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0),
  );
};

const insertSorted = (rows, newRow) => {
  const ts = newRow.created_at || '';
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((rows[mid].created_at || '') > ts) lo = mid + 1;
    else hi = mid;
  }
  const result = [...rows];
  result.splice(lo, 0, newRow);
  return result;
};

const waitForAuthReady = async (timeoutMs = 4000) => {
  if (isInitialized.value) return;

  await Promise.race([
    new Promise((resolve) => {
      const stop = watch(
        isInitialized,
        (ready) => {
          if (ready) {
            stop();
            resolve();
          }
        },
        { immediate: true },
      );
    }),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
};

const invalidateMessageCenterCaches = (userId = currentUserId.value) => {
  const safeUserId = String(userId || '').trim();
  invalidateByTags(['notifications', safeUserId ? `notifications:user:${safeUserId}` : '']);
};

const visibleNotificationMessages = computed(() => filterSelfActionNotifications(messages.value));
const isSystemNotificationType = (type) =>
  [
    'system',
    'gift',
    ORDER_NOTIFICATION_TYPE,
    LOTTERY_WIN_NOTIFICATION_TYPE,
    POST_REJECTED_NOTIFICATION_TYPE,
    POST_REPORT_LIMITED_NOTIFICATION_TYPE,
    COMMENT_REJECTED_NOTIFICATION_TYPE,
    SUBSCRIPTION_NOTIFICATION_TYPE,
  ].includes(type);

const filteredMessages = computed(() => {
  if (currentTab.value === 'archived') {
    return archivedMessages.value;
  }

  const tab = currentTab.value;
  const unreadOnly = showUnreadOnly.value;
  const isSystemType = tab === 'system';
  const isSpecificType = tab !== 'all' && !isSystemType;

  return visibleNotificationMessages.value.filter((m) => {
    if (m.archived_at) return false;
    if (isSystemType && !isSystemNotificationType(m.type)) return false;
    if (isSpecificType && m.type !== tab) return false;
    if (unreadOnly && m.status !== 'unread') return false;
    return true;
  });
});

// 虚拟滚动列表：监听 filteredMessages 变化
watch(
  filteredMessages,
  (newMessages) => {
    if (shouldUseVirtualScroll.value) {
      virtualListMessages.value = newMessages;
    }
  },
  { immediate: true },
);

// ─── 列表视图整形:同帖点赞聚合 + 日期分组(2026-11-21 消息中心 UX 二期) ────
// 只作用于普通列表分支;虚拟滚动(>100 条)维持原始流(useVirtualList 固定 itemHeight,
// 异构行会撑破行高假设,边界说明见 utils/notification-list-view.js 头注)。
const expandedAggregateIds = ref(new Set());

const toggleAggregate = (groupId) => {
  const next = new Set(expandedAggregateIds.value);
  if (next.has(groupId)) {
    next.delete(groupId);
  } else {
    next.add(groupId);
  }
  expandedAggregateIds.value = next;
};

const displayListEntries = computed(() => {
  if (shouldUseVirtualScroll.value) return [];
  // 选择模式退回原始流:多选语义按条,聚合行不可勾选(Instagram/微博同款边界);
  // 包装条目统一携带 created_at(buildDateGroups 的分组键读它)
  const base = isSelectMode.value
    ? filteredMessages.value.map((m) => ({
        kind: 'message',
        id: m.id,
        msg: m,
        created_at: m.created_at,
      }))
    : buildAggregateEntries(filteredMessages.value, expandedAggregateIds.value);
  return buildDateGroups(base);
});

const aggregateRowText = (entry) => {
  const title = getForumPostTitle(entry.post);
  return title && title !== '无标题' ? `赞了你的帖子《${title}》` : '赞了你的帖子';
};

const typeFilterTabs = computed(() => NOTIFICATION_TABS);
const selectedMessageCount = computed(() => selectedMessageIds.value.size);
const unreadTotalCount = computed(() => messages.value.filter((m) => m.status === 'unread').length);
const currentTabLabel = computed(
  () => NOTIFICATION_TABS.find((tab) => tab.id === currentTab.value)?.label || '全部',
);
const filterSummaryText = computed(() => {
  const parts = [currentTabLabel.value];
  if (showUnreadOnly.value && currentTab.value !== 'archived') {
    parts.push('未读');
  }
  return parts.join(' · ');
});
const emptyStateTitle = computed(() => {
  if (currentTab.value === 'archived') return '暂无已归档通知';
  if (showUnreadOnly.value) {
    return currentTab.value === 'all' ? '暂无未读通知' : `暂无未读${currentTabLabel.value}类通知`;
  }
  if (currentTab.value !== 'all') return `暂无${currentTabLabel.value}类通知`;
  return '暂无通知';
});
const emptyStateDescription = computed(() => {
  if (currentTab.value === 'archived') return '当你归档通知后，可以在这里找到它们。';
  if (showUnreadOnly.value) return '当前筛选下没有需要处理的未读消息。';
  if (currentTab.value !== 'all') return `当有新的${currentTabLabel.value}类互动时，会显示在这里。`;
  return '当有伙伴与你互动或系统有新消息时，你会在这里看到它们。';
});

const refreshMessageCenter = async ({ includeNotifications = true, forceCache = false } = {}) => {
  if (!currentUserId.value) return;

  const now = Date.now();
  if (!forceCache && now - lastUnreadRefreshAt < UNREAD_REFRESH_MIN_INTERVAL_MS) return;
  if (unreadRefreshInflight) {
    await unreadRefreshInflight;
    return;
  }

  unreadRefreshInflight = (async () => {
    try {
      if (forceCache) {
        invalidateMessageCenterCaches();
      }

      await Promise.allSettled([
        includeNotifications
          ? (async () => {
              const { data, hasMore, nextCursor } = await getUserNotifications(
                currentUserId.value,
                {
                  limit: MESSAGE_PAGE_SIZE,
                },
              );
              messages.value = (data || []).map(enrichMessage);
              hasMoreNotifications.value = Boolean(hasMore);
              notificationsCursor.value = nextCursor || null;
            })()
          : Promise.resolve(),
      ]);

      await refreshUnreadCount({ force: forceCache });
      lastUnreadRefreshAt = Date.now();
    } catch (err) {
      logger.error('messages', '实时刷新消息中心失败', err);
    }
  })();

  try {
    await unreadRefreshInflight;
  } finally {
    unreadRefreshInflight = null;
  }
};

const scheduleRealtimeRefresh = ({ notifications = true, forceCache = false } = {}) => {
  pendingRealtimeRefresh.notifications = pendingRealtimeRefresh.notifications || notifications;
  pendingRealtimeRefresh.forceCache = pendingRealtimeRefresh.forceCache || forceCache;

  if (realtimeRefreshTimer) return;

  realtimeRefreshTimer = window.setTimeout(async () => {
    const refreshOptions = {
      includeNotifications: pendingRealtimeRefresh.notifications,
      forceCache: pendingRealtimeRefresh.forceCache,
    };
    pendingRealtimeRefresh = {
      notifications: false,
      forceCache: false,
    };
    realtimeRefreshTimer = null;
    await refreshMessageCenter(refreshOptions);
  }, 120);
};

const removeRealtimeChannels = async () => {
  if (realtimeRefreshTimer) {
    clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = null;
  }
  pendingRealtimeRefresh = {
    notifications: false,
    forceCache: false,
  };

  if (!messageCenterRealtimeChannels.length) return;

  const channels = messageCenterRealtimeChannels;
  messageCenterRealtimeChannels = [];
  await Promise.allSettled(channels.map((channel) => supabase.removeChannel(channel)));
};

const applyRealtimeRow = (rowsRef, payload) => {
  const eventType = String(payload?.eventType || '').toUpperCase();
  const newRow = payload?.new;
  const oldRow = payload?.old;
  const rowId = newRow?.id || oldRow?.id;
  if (!rowId) return false;

  if (eventType === 'DELETE') {
    rowsRef.value = rowsRef.value.filter((row) => row.id !== rowId);
    return true;
  }

  if (eventType === 'INSERT') {
    // 如果新插入的消息已经归档，不添加到主列表
    if (newRow?.archived_at) {
      return false;
    }
    const existingRow = rowsRef.value.find((r) => r.id === newRow.id);
    rowsRef.value = insertSorted(
      rowsRef.value,
      enrichMessage(existingRow ? { ...existingRow, ...newRow } : newRow),
    );
    return true;
  }

  // UPDATE 事件：如果消息被归档，从主列表中删除
  if (newRow?.archived_at && !oldRow?.archived_at) {
    rowsRef.value = rowsRef.value.filter((row) => row.id !== rowId);
    return true;
  }

  // UPDATE 事件：如果消息取消归档，添加到主列表
  if (!newRow?.archived_at && oldRow?.archived_at) {
    const existingRow = rowsRef.value.find((r) => r.id === newRow.id);
    rowsRef.value = mergeById(
      [enrichMessage(existingRow ? { ...existingRow, ...newRow } : newRow)],
      rowsRef.value,
    );
    return true;
  }

  // UPDATE 事件：普通更新
  rowsRef.value = rowsRef.value.map((row) =>
    row.id === rowId ? enrichMessage({ ...row, ...newRow }) : row,
  );
  return true;
};

const refreshUnreadCountAfterRealtime = async () => {
  invalidateMessageCenterCaches();
  await refreshUnreadCount({ force: true });
};

const startRealtimeChannels = async (userId) => {
  const rawUserId = String(userId || '').trim();
  if (!rawUserId) return;
  const safeUserId = rawUserId.replace(/[^\w\-]/g, '');
  if (!safeUserId) return;

  await removeRealtimeChannels();

  const notificationsChannel = supabase
    .channel(`messages-center-notifications:${safeUserId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${safeUserId}`,
      },
      (payload) => {
        const eventType = String(payload?.eventType || '').toUpperCase();
        const newRow = payload?.new;
        const oldRow = payload?.old;

        // applyRealtimeRow 会从 messages.value 中移除归档的消息
        // 需要在它执行之前保存完整数据（含 sender/post/comment JOIN）
        const archivedFullRow =
          eventType === 'UPDATE' && newRow?.archived_at && !oldRow?.archived_at
            ? { ...(messages.value.find((m) => m.id === newRow.id) || {}), ...newRow }
            : null;

        const patched = applyRealtimeRow(messages, payload);

        // 处理归档列表
        if (archivedFullRow) {
          archivedMessages.value = mergeById([archivedFullRow], archivedMessages.value);
        } else if (eventType === 'INSERT' && newRow?.archived_at) {
          archivedMessages.value = mergeById([newRow], archivedMessages.value);
        } else if (eventType === 'UPDATE') {
          if (!newRow?.archived_at && oldRow?.archived_at) {
            // 消息取消归档，从归档列表中删除
            archivedMessages.value = archivedMessages.value.filter((row) => row.id !== newRow?.id);
          }
        } else if (eventType === 'DELETE') {
          const rowId = newRow?.id || oldRow?.id;
          if (rowId) {
            archivedMessages.value = archivedMessages.value.filter((row) => row.id !== rowId);
          }
        }

        // LRU 缓存清理
        trimCacheIfNeeded();

        void refreshUnreadCountAfterRealtime();
        if (!patched || eventType === 'INSERT') {
          scheduleRealtimeRefresh({
            notifications: true,
            forceCache: true,
          });
        }
      },
    )
    .subscribe((status, err) => {
      // ─── 实时订阅状态监控 ─────────────────────────────────────────────
      if (status === 'SUBSCRIBED') {
        messageState.realtime.connected = true;
        messageState.realtime.reconnectAttempts = 0;
        messageState.realtime.lastError = null;
        logger.debug('messages', '实时订阅已连接');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        messageState.realtime.connected = false;
        messageState.realtime.lastError = err?.message || status;
        logger.error('messages', '实时订阅出错', err || status);

        // ─── 异常恢复机制 ───────────────────────────────────────────────
        if (messageState.realtime.reconnectAttempts < 5) {
          messageState.realtime.reconnectAttempts++;
          const delay = Math.min(
            1000 * Math.pow(2, messageState.realtime.reconnectAttempts),
            30000,
          );
          logger.debug(
            'messages',
            `将在 ${delay}ms 后尝试重连（第 ${messageState.realtime.reconnectAttempts} 次）`,
          );
          setTimeout(() => {
            if (currentUserId.value && messageState.realtime.reconnectAttempts <= 5) {
              startRealtimeChannels(currentUserId.value);
            }
          }, delay);
        } else {
          logger.error('messages', '实时订阅重连失败次数过多，停止重连');
        }
      } else if (status === 'CLOSED') {
        messageState.realtime.connected = false;
        logger.debug('messages', '实时订阅已关闭');
      }
    });
  messageCenterRealtimeChannels = [notificationsChannel];
};

// ─── 详情连续处理(2026-11-21,Gmail auto-advance 模式) ─────────────────────
const canViewOriginalPost = computed(() => {
  const type = selectedMessage.value?.type;
  return (
    (type === 'comment' || type === 'like') &&
    Boolean(selectedMessage.value?.post?.id || selectedMessage.value?.post_id)
  );
});
const selectedSourceTitle = computed(() => {
  if (!selectedMessage.value?.post) return '';
  const title = getForumPostTitle(selectedMessage.value.post);
  return title && title !== '无标题' ? title : '';
});
const currentDetailIndex = computed(() => {
  if (!selectedMessage.value) return -1;
  return filteredMessages.value.findIndex((m) => m.id === selectedMessage.value.id);
});
const hasPrevMessage = computed(() => currentDetailIndex.value > 0);
const hasNextMessage = computed(() => {
  const idx = currentDetailIndex.value;
  return idx >= 0 && idx < filteredMessages.value.length - 1;
});

const navigateDetail = (delta) => {
  const idx = currentDetailIndex.value;
  if (idx < 0) return;
  const next = filteredMessages.value[idx + delta];
  if (!next) return;
  showDetail(next);
};

/**
 * 详情内的归档/取消归档都会让当前条目离开本列表，随后自动前移到「下一条」。
 *
 * ⚠️ 回复草稿按当前通知绑定，**不能跟到下一条** —— 否则用户给 A 写的回复会留在
 * 输入框里、发到 B 的发送者手上（2026-11-26 实测发现的串号路径）。所以：
 *   ① 动作前先问一次（与切换通知同一套 confirmDiscardReply）；
 *   ② 真的前进时才清空输入态，别把 showReplyInput/replyContent 带过去。
 */
async function advanceAfterDetailRemoval(nextMessage) {
  if (nextMessage) {
    showReplyInput.value = false;
    replyContent.value = '';
    detailMoreOpen.value = false;
    selectedMessage.value = nextMessage;
    await nextTick();
    focusDetailTitle();
    return;
  }
  closeDetail();
}

const archiveMessageFromDetail = async () => {
  if (!selectedMessage.value) return;
  // 先问再删：取消时 **不归档**，避免「草稿被清掉但消息已经进了归档」
  if (!(await confirmDiscardReply())) return;
  const idx = filteredMessages.value.findIndex((m) => m.id === selectedMessage.value.id);
  const nextMessage = idx >= 0 ? filteredMessages.value[idx + 1] : null;
  const archived = await archiveMessage(selectedMessage.value);
  if (!archived) return;
  await advanceAfterDetailRemoval(nextMessage);
};

const unarchiveMessageFromDetail = async () => {
  if (!selectedMessage.value) return;
  if (!(await confirmDiscardReply())) return;
  const idx = filteredMessages.value.findIndex((m) => m.id === selectedMessage.value.id);
  const nextMessage = idx >= 0 ? filteredMessages.value[idx + 1] : null;
  const unarchived = await unarchiveMessage(selectedMessage.value);
  if (!unarchived) return;
  await advanceAfterDetailRemoval(nextMessage);
};

// 监听弹窗状态，控制 body 滚动（iOS 安全锁定）+ 管理 Teleport overlay 显隐
let bodyScrollPosition = 0;
watch(selectedMessage, (newVal) => {
  detailMoreOpen.value = false;
  if (newVal?.archived_at) {
    closeDetail();
    return;
  }
  if (newVal) {
    showOverlay.value = true;
  }
  if (isMobile.value) {
    if (newVal) {
      // 详情→详情连续处理(auto-advance)时锁已在:不重取 scrollY(锁定期恒为 0,重锁会跳页顶)
      if (document.body.style.position !== 'fixed') {
        bodyScrollPosition = window.scrollY;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        document.body.style.position = 'fixed';
        document.body.style.top = `-${bodyScrollPosition}px`;
        document.body.style.width = '100%';
        const tabPage = document.querySelector('.tab-page.messages-tab');
        if (tabPage) {
          tabPage.dataset._overflowX = tabPage.style.overflowX || '';
          tabPage.dataset._overflowY = tabPage.style.overflowY || '';
          tabPage.style.overflow = 'hidden';
        }
      }
    } else {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      const tabPage = document.querySelector('.tab-page.messages-tab');
      if (tabPage) {
        tabPage.style.overflowX = tabPage.dataset._overflowX || '';
        tabPage.style.overflowY = tabPage.dataset._overflowY || '';
        delete tabPage.dataset._overflowX;
        delete tabPage.dataset._overflowY;
      }
      window.scrollTo(0, bodyScrollPosition);
    }
  } else {
    document.body.style.overflow = '';
  }
});

// 监听路由参数，自动切换到消息中心内部分区
watch(
  () => route.query.section,
  (newSection) => {
    if (newSection === 'mail') {
      switchInboxSection('notifications');
      return;
    }
  },
  { immediate: true },
);

watch(
  () => route.query.to,
  () => {
    if (route.query.to) switchInboxSection('notifications');
  },
);

const setNotificationTab = (tabId) => {
  currentTab.value = NOTIFICATION_TABS.some((tab) => tab.id === tabId) ? tabId : 'all';
  if (currentTab.value === 'archived' && !archivedLoadedOnce.value) {
    loadArchivedNotifications();
  }
  const nextQuery = {
    ...route.query,
    tab: 'messages',
    section: 'notifications',
  };
  delete nextQuery.to;
  router.replace({
    query: nextQuery,
  });
};

const switchInboxSection = (section) => {
  if (section === 'mail') {
    showFeedback('私信功能已下架，消息中心仅保留站内通知。', 'info');
    setNotificationTab('all');
    return;
  }
  currentTab.value = NOTIFICATION_TABS.some((tab) => tab.id === currentTab.value)
    ? currentTab.value
    : 'all';
  const nextQuery = {
    ...route.query,
    tab: 'messages',
    section: 'notifications',
  };
  delete nextQuery.to;
  router.replace({
    query: nextQuery,
  });
};

watch(
  () => userInfo.value?.id,
  async (newId, oldId) => {
    if (!newId || newId === oldId) return;
    await loadNotifications();
    await startRealtimeChannels(newId);
  },
);

// hasMoreNotifications 变化时重连 IntersectionObserver（数据刷新/全部已读后 sentinel 重新出现）
watch(hasMoreNotifications, async (val) => {
  if (val) {
    await nextTick();
    setupLoadMoreObserver();
  } else {
    disconnectMessagesLoadMore();
  }
});

watch(archivedHasMore, async (val) => {
  if (val) {
    await nextTick();
    setupArchivedLoadMoreObserver();
  } else {
    disconnectArchivedLoadMore();
  }
});

watch(isSelectMode, () => {
  selectFilterOpen.value = false;
  swipe.close();
});

// 组件卸载时恢复 body 滚动并取消订阅
onUnmounted(() => {
  // ─── AbortController 清理 ─────────────────────────────────────────────
  abortAllRequests();

  // ─── 防抖和节流清理 ───────────────────────────────────────────────────

  // 完整恢复iOS滚动锁定样式（防止样式残留）
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  document.body.style.position = '';
  document.body.style.top = '';
  document.body.style.width = '';
  const tabPage = document.querySelector('.tab-page.messages-tab');
  if (tabPage) {
    tabPage.style.overflowX = '';
    tabPage.style.overflowY = '';
  }
  bodyScrollPosition = 0;

  if (realtimeRefreshTimer) {
    clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = null;
  }
  window.removeEventListener('boh_unread_refresh', handleUnreadRefreshEvent);
  window.removeEventListener('resize', handleWindowResize);
  window.removeEventListener('keydown', handleKeydown);
  document.removeEventListener('keydown', trapDetailFocus);
  void removeRealtimeChannels();
  disconnectMessagesLoadMore();
  disconnectArchivedLoadMore();
  document.removeEventListener('click', closeSelectFilterDropdown);
  syncSelectModeBodyClass(false);
});

const handleUnreadRefreshEvent = async (event) => {
  logger.debug('messages', '收到未读刷新事件，刷新消息列表');
  if (!currentUserId.value) return;

  invalidateMessageCenterCaches();
  if (currentTab.value === 'archived') {
    loadArchivedNotifications();
  }
  scheduleRealtimeRefresh({
    notifications: true,
    forceCache: event?.detail?.source === 'realtime',
  });
};

// 窗口resize处理（响应式更新isMobile，但在过渡期间延迟更新 teleportDisabled）
const handleWindowResize = () => {
  windowWidth.value = window.innerWidth;
  // 如果正在过渡，不更新 teleportDisabled，避免 insertBefore 错误
  if (!isTransitioning.value) {
    teleportDisabled.value = !isMobile.value;
  }
};

// 键盘：Esc 优先退出选择模式；详情打开时空草稿直接关闭，有草稿先确认。
// J/K 切下一条/上一条（Gmail 惯例，2026-11-21）：只用 J/K 不用 ↑↓——方向键默认
// 滚动详情面板，劫持会砸滚动；输入框内不劫持，修饰键组合不劫持。
const handleKeydown = (event) => {
  if (event.key === 'Escape') {
    if (isSelectMode.value) {
      event.preventDefault();
      exitSelectMode();
      return;
    }
    if (selectedMessage.value) {
      event.preventDefault();
      void closeDetailWithDraftGuard();
    }
    return;
  }
  if (!selectedMessage.value || isSelectMode.value || isMobile.value) return;
  const key = String(event.key || '').toLowerCase();
  if (key !== 'j' && key !== 'k') return;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  ) {
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  navigateDetail(key === 'j' ? 1 : -1);
};

// Transition 生命周期钩子
const onTransitionStart = () => {
  isTransitioning.value = true;
};

const onTransitionEnd = () => {
  isTransitioning.value = false;
  // 过渡结束后同步 teleport 状态
  teleportDisabled.value = !isMobile.value;
  afterPanelLeave();
};

// 初始化消息数据
onMounted(async () => {
  loadRetriedNotificationIds();
  await waitForAuthReady();

  await Promise.allSettled([loadNotifications()]);

  // 横屏自动打开第一条消息
  await nextTick();
  if (window.innerWidth >= 1024 && filteredMessages.value.length > 0 && !selectedMessage.value) {
    selectedMessage.value = filteredMessages.value[0];
  }

  // 监听 boh_unread_refresh 事件来刷新消息列表
  window.addEventListener('boh_unread_refresh', handleUnreadRefreshEvent);
  // 监听窗口resize事件（响应式更新isMobile）
  window.addEventListener('resize', handleWindowResize);
  // Esc 退出选择模式
  window.addEventListener('keydown', handleKeydown);
  // Teleport 下拉的 keydown 不经过详情节点，焦点陷阱必须在 document 兜底。
  document.addEventListener('keydown', trapDetailFocus);
  // 监听全局点击事件来关闭筛选下拉框
  document.addEventListener('click', closeSelectFilterDropdown);
  await startRealtimeChannels(currentUserId.value || userInfo.value?.id);
});

// 加载通知
const loadNotifications = async () => {
  // 防重复调用：如果已有请求在进行中，等待其完成
  if (loadNotificationsInflight) {
    return loadNotificationsInflight;
  }

  loading.value = true;
  notificationsLoadError.value = '';

  loadNotificationsInflight = (async () => {
    try {
      const user = await withTaskTimeout(getCurrentUser());
      if (user) {
        currentUserId.value = user.id;
        const { data, hasMore, nextCursor } = await withTaskTimeout(
          getUserNotifications(user.id, { limit: MESSAGE_PAGE_SIZE }),
        );
        messages.value = (data || []).map(enrichMessage);
        dataLoadedOnce.value = true;
        hasMoreNotifications.value = Boolean(hasMore);
        notificationsCursor.value = nextCursor || null;
      } else if (isLoggedIn.value) {
        // auth 竞态兜底：首次未拿到 user 时稍后补拉一次
        await new Promise((resolve) => setTimeout(resolve, 400));
        const retryUser = await withTaskTimeout(getCurrentUser(), 8000, '获取用户信息超时');
        if (retryUser) {
          currentUserId.value = retryUser.id;
          const { data, hasMore, nextCursor } = await withTaskTimeout(
            getUserNotifications(retryUser.id, { limit: MESSAGE_PAGE_SIZE }),
          );
          messages.value = (data || []).map(enrichMessage);
          dataLoadedOnce.value = true;
          hasMoreNotifications.value = Boolean(hasMore);
          notificationsCursor.value = nextCursor || null;
        } else {
          // 拿不到用户也必须落空态，否则列表/空态都不渲染（整页空白洞）
          dataLoadedOnce.value = true;
        }
      }
    } catch (error) {
      logger.error('messages', '加载通知失败', error);
      const friendlyError = error?.message?.includes('JWT')
        ? '登录已过期，请重新登录'
        : error?.message?.includes('fetch')
          ? '网络连接失败，请检查网络后重试'
          : '加载失败，请稍后重试';
      notificationsLoadError.value = friendlyError;
      dataLoadedOnce.value = true;
    } finally {
      loading.value = false;
      await nextTick();
      setupLoadMoreObserver();
    }
  })();

  try {
    await loadNotificationsInflight;
  } finally {
    loadNotificationsInflight = null;
  }
};

async function loadMoreNotifications() {
  if (!currentUserId.value || loadingMoreNotifications.value || !hasMoreNotifications.value) return;
  loadingMoreNotifications.value = true;
  try {
    const { data, hasMore, nextCursor } = await withTaskTimeout(
      getUserNotifications(currentUserId.value, {
        limit: MESSAGE_PAGE_SIZE,
        cursor: notificationsCursor.value,
      }),
    );
    messages.value = mergeById(messages.value, (data || []).map(enrichMessage));
    hasMoreNotifications.value = Boolean(hasMore);
    notificationsCursor.value = nextCursor || null;
  } catch (error) {
    logger.error('messages', '加载更多通知失败', error);
    showFeedback(error?.message || '加载更多失败，请稍后重试', 'error');
  } finally {
    loadingMoreNotifications.value = false;
    await nextTick();
    setupLoadMoreObserver();
  }
}

function setupLoadMoreObserver() {
  observeMessagesLoadMore();
}

// ─── 归档 ──────────────────────────────────────────────────────────────────

const restoreArchivedMessages = async (rows = []) => {
  const restorableRows = rows.filter((row) => row?.id);
  if (restorableRows.length === 0) return;

  // 先保存原始状态以便回滚
  const previousMessages = [...messages.value];
  const previousArchivedMessages = [...archivedMessages.value];

  try {
    // 使用 Promise.allSettled 处理部分失败
    const results = await Promise.allSettled(
      restorableRows.map((row) => unarchiveNotification(row.id, currentUserId.value)),
    );

    const succeededRows = [];
    const failedRows = [];

    results.forEach((result, index) => {
      const row = restorableRows[index];
      if (result.status === 'fulfilled' && !result.value?.error) {
        succeededRows.push(row);
      } else {
        failedRows.push(row);
        const errorMsg =
          result.status === 'rejected' ? result.reason?.message : result.value?.error?.message;
        logger.error('messages', `撤销归档失败 [id=${row.id}]`, errorMsg);
      }
    });

    // 只更新成功恢复的消息状态
    const restoredRows = succeededRows.map((row) => ({ ...row, archived_at: null }));
    messages.value = mergeById(messages.value, restoredRows);
    archivedMessages.value = archivedMessages.value.filter(
      (message) => !succeededRows.some((row) => row.id === message.id),
    );

    await triggerUnreadRefresh();

    if (failedRows.length === 0) {
      showFeedback(`已恢复 ${succeededRows.length} 条通知`, 'success');
    } else if (succeededRows.length > 0) {
      showFeedback(`已恢复 ${succeededRows.length} 条通知，${failedRows.length} 条失败`, 'info');
    } else {
      // 全部失败，回滚本地状态
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      showFeedback('撤销归档失败，请稍后重试', 'error');
    }
  } catch (error) {
    // 异常情况回滚
    messages.value = previousMessages;
    archivedMessages.value = previousArchivedMessages;
    logger.error('messages', '撤销归档失败', error);
    showFeedback(error?.message || '撤销归档失败，请稍后重试', 'error');
  }
};

const archiveMessage = async (msg) => {
  if (!msg?.id) return false;
  const previousArchivedAt = msg.archived_at;
  msg.archived_at = new Date().toISOString();
  const archivedSnapshot = { ...msg };
  try {
    const result = await archiveNotification(msg.id, currentUserId.value);
    if (result?.error) throw result.error;
    const idx = messages.value.findIndex((m) => m.id === msg.id);
    if (idx !== -1) {
      messages.value.splice(idx, 1);
    }
    archivedMessages.value = mergeById(archivedMessages.value, [archivedSnapshot]);
    await triggerUnreadRefresh();
    showFeedback('已归档', 'success', {
      actionLabel: '撤销',
      action: () => restoreArchivedMessages([archivedSnapshot]),
    });
    return true;
  } catch (error) {
    msg.archived_at = previousArchivedAt;
    logger.error('messages', '归档失败', error);
    showFeedback(error?.message || '归档失败，请稍后重试', 'error');
    return false;
  }
};

const unarchiveMessage = async (msg) => {
  if (!msg?.id) return false;
  const previousArchivedAt = msg.archived_at;
  msg.archived_at = null;
  try {
    const result = await unarchiveNotification(msg.id, currentUserId.value);
    if (result?.error) throw result.error;
    const idx = archivedMessages.value.findIndex((m) => m.id === msg.id);
    if (idx !== -1) {
      archivedMessages.value.splice(idx, 1);
    }
    await triggerUnreadRefresh();
    if (!loading.value) {
      await loadNotifications();
    }
    showFeedback('已取消归档', 'success');
    return true;
  } catch (error) {
    msg.archived_at = previousArchivedAt;
    logger.error('messages', '取消归档失败', error);
    showFeedback(error?.message || '取消归档失败，请稍后重试', 'error');
    return false;
  }
};

const loadArchivedNotifications = async () => {
  archivedLoading.value = true;
  try {
    let userId = currentUserId.value;
    if (!userId) {
      const user = await withTaskTimeout(getCurrentUser());
      if (!user) return;
      userId = user.id;
      currentUserId.value = userId;
    }
    const { data, hasMore, nextCursor } = await withTaskTimeout(
      getArchivedNotifications(userId, {
        limit: MESSAGE_PAGE_SIZE,
      }),
    );
    archivedMessages.value = (data || []).map(enrichMessage);
    archivedHasMore.value = Boolean(hasMore);
    archivedCursor.value = nextCursor || null;
    archivedLoadedOnce.value = true;
  } catch (error) {
    logger.error('messages', '加载已归档通知失败', error);
    showFeedback(error?.message || '加载已归档通知失败', 'error');
  } finally {
    archivedLoading.value = false;
    await nextTick();
    setupArchivedLoadMoreObserver();
  }
};

async function loadMoreArchivedNotifications() {
  if (!currentUserId.value || archivedLoadingMore.value || !archivedHasMore.value) return;
  archivedLoadingMore.value = true;
  try {
    const { data, hasMore, nextCursor } = await withTaskTimeout(
      getArchivedNotifications(currentUserId.value, {
        limit: MESSAGE_PAGE_SIZE,
        cursor: archivedCursor.value,
      }),
    );
    archivedMessages.value = mergeById(archivedMessages.value, (data || []).map(enrichMessage));
    archivedHasMore.value = Boolean(hasMore);
    archivedCursor.value = nextCursor || null;
  } catch (error) {
    logger.error('messages', '加载更多已归档通知失败', error);
    showFeedback(error?.message || '加载更多已归档通知失败', 'error');
  } finally {
    archivedLoadingMore.value = false;
    await nextTick();
    setupArchivedLoadMoreObserver();
  }
}

const setupArchivedLoadMoreObserver = () => {
  observeArchivedLoadMore();
};

const archiveSelectedMessages = async () => {
  const ids = Array.from(selectedMessageIds.value);
  if (ids.length === 0) {
    showFeedback('请先选择要归档的通知', 'info');
    return;
  }

  const previousMessages = [...messages.value];
  const previousArchivedMessages = [...archivedMessages.value];
  const archivedSnapshots = messages.value
    .filter((message) => selectedMessageIds.value.has(message.id))
    .map((message) => ({ ...message, archived_at: new Date().toISOString() }));

  try {
    // 使用 Promise.allSettled 处理部分失败
    const results = await Promise.allSettled(
      ids.map((id) => archiveNotification(id, currentUserId.value)),
    );

    const succeededIds = [];
    const failedIds = [];

    results.forEach((result, index) => {
      const id = ids[index];
      if (result.status === 'fulfilled' && !result.value?.error) {
        succeededIds.push(id);
      } else {
        failedIds.push(id);
        const errorMsg =
          result.status === 'rejected' ? result.reason?.message : result.value?.error?.message;
        logger.error('messages', `归档失败 [id=${id}]`, errorMsg);
      }
    });

    // 只更新成功归档的消息状态
    messages.value = messages.value.filter((message) => !succeededIds.includes(message.id));
    const succeededSnapshots = archivedSnapshots.filter((snapshot) =>
      succeededIds.includes(snapshot.id),
    );
    archivedMessages.value = mergeById(archivedMessages.value, succeededSnapshots);

    if (selectedMessage.value && succeededIds.includes(selectedMessage.value.id)) {
      closeDetail();
    }

    // 清空选择状态
    clearSelectionKeepMode();

    await triggerUnreadRefresh();

    if (failedIds.length === 0) {
      showFeedback(`已归档 ${succeededIds.length} 条通知`, 'success', {
        actionLabel: '撤销',
        action: () => restoreArchivedMessages(succeededSnapshots),
      });
    } else if (succeededIds.length > 0) {
      showFeedback(`已归档 ${succeededIds.length} 条通知，${failedIds.length} 条失败`, 'info', {
        actionLabel: '撤销',
        action: () => restoreArchivedMessages(succeededSnapshots),
      });
    } else {
      // 全部失败，回滚本地状态
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      showFeedback('批量归档失败，请稍后重试', 'error');
    }
  } catch (error) {
    // 异常情况回滚
    messages.value = previousMessages;
    archivedMessages.value = previousArchivedMessages;
    logger.error('messages', '批量归档所选通知失败', error);
    showFeedback(error?.message || '批量归档失败，请稍后重试', 'error');
  }
};

const unarchiveSelectedMessages = async () => {
  const ids = Array.from(selectedMessageIds.value);
  if (ids.length === 0) {
    showFeedback('请先选择要取消归档的通知', 'info');
    return;
  }

  const previousMessages = [...messages.value];
  const previousArchivedMessages = [...archivedMessages.value];
  const unarchivedSnapshots = archivedMessages.value
    .filter((message) => selectedMessageIds.value.has(message.id))
    .map((message) => ({ ...message, archived_at: null }));

  try {
    const results = await Promise.allSettled(
      ids.map((id) => unarchiveNotification(id, currentUserId.value)),
    );

    const succeededIds = [];
    const failedIds = [];

    results.forEach((result, index) => {
      const id = ids[index];
      if (result.status === 'fulfilled' && !result.value?.error) {
        succeededIds.push(id);
      } else {
        failedIds.push(id);
        const errorMsg =
          result.status === 'rejected' ? result.reason?.message : result.value?.error?.message;
        logger.error('messages', `取消归档失败 [id=${id}]`, errorMsg);
      }
    });

    const succeededSnapshots = unarchivedSnapshots.filter((snapshot) =>
      succeededIds.includes(snapshot.id),
    );
    archivedMessages.value = archivedMessages.value.filter(
      (message) => !succeededIds.includes(message.id),
    );
    messages.value = mergeById(messages.value, succeededSnapshots);

    if (selectedMessage.value && succeededIds.includes(selectedMessage.value.id)) {
      closeDetail();
    }

    clearSelectionKeepMode();

    await triggerUnreadRefresh();

    if (failedIds.length === 0) {
      showFeedback(`已取消归档 ${succeededIds.length} 条通知`, 'success', {
        actionLabel: '撤销',
        action: () => restoreUnarchivedMessages(succeededSnapshots),
      });
    } else if (succeededIds.length > 0) {
      showFeedback(`已取消归档 ${succeededIds.length} 条通知，${failedIds.length} 条失败`, 'info', {
        actionLabel: '撤销',
        action: () => restoreUnarchivedMessages(succeededSnapshots),
      });
    } else {
      messages.value = previousMessages;
      archivedMessages.value = previousArchivedMessages;
      showFeedback('批量取消归档失败，请稍后重试', 'error');
    }
  } catch (error) {
    messages.value = previousMessages;
    archivedMessages.value = previousArchivedMessages;
    logger.error('messages', '批量取消归档所选通知失败', error);
    showFeedback(error?.message || '批量取消归档失败，请稍后重试', 'error');
  }
};

const restoreUnarchivedMessages = async (snapshots) => {
  if (!snapshots || snapshots.length === 0) return;

  const previousMessages = [...messages.value];
  const previousArchivedMessages = [...archivedMessages.value];

  // 乐观更新：从 messages 移回 archivedMessages
  messages.value = messages.value.filter(
    (message) => !snapshots.some((row) => row.id === message.id),
  );
  archivedMessages.value = mergeById(
    archivedMessages.value,
    snapshots.map((row) => ({ ...row, archived_at: new Date().toISOString() })),
  );

  const results = await Promise.allSettled(
    snapshots.map((row) => archiveNotification(row.id, currentUserId.value)),
  );

  const succeededRows = [];
  const failedRows = [];

  results.forEach((result, index) => {
    const row = snapshots[index];
    if (result.status === 'fulfilled' && !result.value?.error) {
      succeededRows.push(row);
    } else {
      failedRows.push(row);
      const errorMsg =
        result.status === 'rejected' ? result.reason?.message : result.value?.error?.message;
      logger.error('messages', `撤销取消归档失败 [id=${row.id}]`, errorMsg);
    }
  });

  if (failedRows.length === 0) {
    showFeedback(`已撤销 ${succeededRows.length} 条通知`, 'success');
  } else if (succeededRows.length > 0) {
    showFeedback(`已撤销 ${succeededRows.length} 条通知，${failedRows.length} 条失败`, 'info');
  } else {
    messages.value = previousMessages;
    archivedMessages.value = previousArchivedMessages;
    showFeedback('撤销取消归档失败，请稍后重试', 'error');
  }

  await triggerUnreadRefresh();
};

const markSelectedMessagesAsRead = async () => {
  const ids = Array.from(selectedMessageIds.value);
  if (ids.length === 0) {
    showFeedback('请先选择要标记的通知', 'info');
    return;
  }

  const selectedRows = messages.value.filter((message) => selectedMessageIds.value.has(message.id));
  const unreadRows = selectedRows.filter((message) => message.status === 'unread');
  if (unreadRows.length === 0) {
    clearSelectionKeepMode();
    showFeedback('所选通知已经是已读', 'info');
    return;
  }

  // 保存原始状态以便回滚
  const previousStatuses = new Map(unreadRows.map((message) => [message.id, message.status]));

  try {
    // 使用 Promise.allSettled 处理部分失败
    const results = await Promise.allSettled(
      unreadRows.map((message) => markNotificationAsRead(message.id, currentUserId.value)),
    );

    const succeededRows = [];
    const failedRows = [];

    results.forEach((result, index) => {
      const message = unreadRows[index];
      if (result.status === 'fulfilled' && !result.value?.error) {
        succeededRows.push(message);
        // 成功的标记为已读
        message.status = 'read';
      } else {
        failedRows.push(message);
        // 失败的恢复原始状态
        message.status = previousStatuses.get(message.id) || message.status;
        const errorMsg =
          result.status === 'rejected' ? result.reason?.message : result.value?.error?.message;
        logger.error('messages', `标记已读失败 [id=${message.id}]`, errorMsg);
      }
    });

    clearSelectionKeepMode();
    await triggerUnreadRefresh();

    if (failedRows.length === 0) {
      showFeedback(`已标记 ${succeededRows.length} 条通知为已读`, 'success');
    } else if (succeededRows.length > 0) {
      showFeedback(
        `已标记 ${succeededRows.length} 条通知为已读，${failedRows.length} 条失败`,
        'info',
      );
    } else {
      showFeedback('标记已读失败，请稍后重试', 'error');
    }
  } catch (error) {
    // 异常情况回滚所有状态
    unreadRows.forEach((message) => {
      message.status = previousStatuses.get(message.id) || message.status;
    });
    logger.error('messages', '批量标记所选通知已读失败', error);
    showFeedback(error?.message || '标记已读失败，请稍后重试', 'error');
  }
};

// ─── 多选模式 ─────────────────────────────────────────────────────────────
// ⚠️ 选择模式与详情面板必须互斥（plans/028，2026-10-18）：
// ≥1024 下 onMounted 会自动打开首条详情 ⇒ `.detail-open` 常真；旧实现里底部动作条同时被
// `v-if="isSelectMode && !selectedMessage"` 与
// `@media (min-width:1024){ .detail-open .x-select-action-bar{display:none} }` 两道条件按死，
// 而页头那套动作又永久 display:none ⇒ 选择模式下 0 个可点动作、也退不出去。
// 现在：进模式即收详情，退出再恢复（移动端详情是全屏抽屉，不恢复）。
const selectModeRestoreId = ref(null);

const toggleActionsDropdown = () => {
  actionsDropdownOpen.value = !actionsDropdownOpen.value;
};

const enterSelectMode = (msgId = null) => {
  if (isSelectMode.value) return;
  selectModeRestoreId.value = selectedMessage.value?.id || null;
  isSelectMode.value = true;
  if (selectedMessage.value) {
    selectedMessage.value = null;
    showOverlay.value = false;
  }
  if (msgId) {
    selectedMessageIds.value = new Set([msgId]);
    lastSelectedMessageId.value = msgId;
  }
};

const exitSelectMode = () => {
  if (!isSelectMode.value) return;
  isSelectMode.value = false;
  selectedMessageIds.value = new Set();
  lastSelectedMessageId.value = null;
  const restoreId = selectModeRestoreId.value;
  selectModeRestoreId.value = null;
  if (!isMobile.value && restoreId) {
    const row = filteredMessages.value.find((m) => m.id === restoreId);
    if (row) selectedMessage.value = row;
  }
};

/** 批量动作后的收口（2026-11-21 改版）：只清选择、**保持选择模式**——
 *  连续批量处理不再每轮重进；退出统一走页头「取消」/ Esc。
 *  旧 resetSelectMode（动作即退模式）已删。 */
const clearSelectionKeepMode = () => {
  selectedMessageIds.value = new Set();
  lastSelectedMessageId.value = null;
};

const toggleSelectMode = () => (isSelectMode.value ? exitSelectMode() : enterSelectMode());

// 选择模式期间给 <body> 挂标记：手机横屏要把底栏让位给贴底动作条（bottom-nav.css 消费）。
// KeepAlive 下切走 tab 不走 onUnmounted ⇒ activated / deactivated 也要同步，否则底栏会永久消失。
const syncSelectModeBodyClass = (on) => {
  document.body.classList.toggle('boh-messages-selecting', Boolean(on));
};
watch(isSelectMode, (on) => syncSelectModeBodyClass(on));
onActivated(() => syncSelectModeBodyClass(isSelectMode.value));
onDeactivated(() => syncSelectModeBodyClass(false));

// ─── 长按 / 右键直接进选择模式（省掉「点选择 → 点行」两步） ────────────────
const LONG_PRESS_MS = 450;
let longPressTimer = null;
let suppressClickUntil = 0;

const cancelLongPress = () => {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
};

const onItemPointerDown = (msg, event) => {
  if (isSelectMode.value) return;
  if (event?.pointerType === 'mouse') return;
  cancelLongPress();
  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    suppressClickUntil = Date.now() + 700;
    enterSelectMode(msg.id);
    if (typeof navigator.vibrate === 'function') navigator.vibrate(8);
  }, LONG_PRESS_MS);
};

// ─── 左滑快捷手势(2026-11-21,iOS Mail 式):仅普通列表分支、浏览态 ──────────
// 与长按共存:横向位移判定为滑动 → onSwipeStart 回调 cancelLongPress;
// 拖拽过程 useSwipeActions 直接改 DOM(行有 v-memo,响应式绑定会被跳过)。
const swipe = useSwipeActions({ onSwipeStart: cancelLongPress });
const swipeEnabled = () => !isSelectMode.value && !shouldUseVirtualScroll.value;

const onRowGestureDown = (msg, event) => {
  swipe.onRowPointerDown(event, msg.id, { enabled: swipeEnabled });
  onItemPointerDown(msg, event);
};

const onRowGestureMove = (event) => swipe.onRowPointerMove(event);

const onRowGestureUp = (event) => {
  cancelLongPress();
  const result = swipe.onRowPointerUp(event);
  if (result) suppressClickUntil = Date.now() + 400;
};

const onRowGestureCancel = () => {
  cancelLongPress();
  swipe.onRowPointerCancel();
};

const swipeMarkRead = (msg) => {
  swipe.close();
  void markAsRead(msg);
};

const swipeArchive = (msg) => {
  // 归档会把行移出列表 → 先复位手势状态再执行,免得 close() 去摸已卸载的 DOM
  swipe.resetIf(msg.id);
  void (currentTab.value === 'archived' ? unarchiveMessage(msg) : archiveMessage(msg));
};

const onItemContextMenu = (msg) => {
  if (isSelectMode.value) return;
  suppressClickUntil = Date.now() + 700;
  enterSelectMode(msg.id);
};

const onItemClick = (msg, event) => {
  // 长按 / 右键刚触发过：吞掉紧随其后的合成 click，否则会立刻把刚选中那条取消掉
  if (Date.now() < suppressClickUntil) return;
  if (isSelectMode.value) toggleMessageSelection(msg.id, event);
  else showDetail(msg);
};

const toggleMessageSelection = (msgId, event) => {
  // 桌面 shift-click 范围多选（2026-11-21）：以最近一次点选为锚点，区间并入选择
  if (event?.shiftKey && lastSelectedMessageId.value) {
    const list = filteredMessages.value;
    const from = list.findIndex((m) => m.id === lastSelectedMessageId.value);
    const to = list.findIndex((m) => m.id === msgId);
    if (from !== -1 && to !== -1) {
      const [lo, hi] = from < to ? [from, to] : [to, from];
      const next = new Set(selectedMessageIds.value);
      for (let i = lo; i <= hi; i++) next.add(list[i].id);
      selectedMessageIds.value = next;
      return;
    }
  }
  const next = new Set(selectedMessageIds.value);
  if (next.has(msgId)) {
    next.delete(msgId);
  } else {
    next.add(msgId);
  }
  selectedMessageIds.value = next;
  lastSelectedMessageId.value = msgId;
};

const isAllFilteredSelected = computed(() => {
  const current = filteredMessages.value;
  return current.length > 0 && current.every((m) => selectedMessageIds.value.has(m.id));
});

/* 外点关闭：只处理还留在本文件里的两处手写下拉。
   `filterDropdownOpen` 已迁 BohDropdown（2026-11-24，plans/045 组件 13），
   外点/Esc 由组件内置 —— 这里**不能再写它**，否则会和组件抢着关、还会把
   「点面板内部」误判成外点（旧实现靠包一层包裹元素 + closest() 才行）。 */
const closeSelectFilterDropdown = (e) => {
  const wrap = e.target.closest('.x-select-actions-dropdown');
  if (!wrap) {
    selectFilterOpen.value = false;
    actionsDropdownOpen.value = false;
  }
};

const selectAllFiltered = () => {
  const current = filteredMessages.value;
  if (isAllFilteredSelected.value) {
    selectedMessageIds.value = new Set();
  } else {
    selectedMessageIds.value = new Set(current.map((m) => m.id));
  }
};

const triggerUnreadRefresh = async () => {
  // 从数据库刷新未读计数
  invalidateMessageCenterCaches();
  await refreshUnreadCount({ force: true });
  // 使用自定义事件来通知同标签页内的其他组件刷新
  const event = new CustomEvent('boh_unread_refresh', {
    detail: { source: 'local-action' },
  });
  window.dispatchEvent(event);
  // 使用 localStorage 事件来通知其他标签页刷新
  localStorage.setItem('boh_unread_refresh', Date.now().toString());
  setTimeout(() => {
    localStorage.removeItem('boh_unread_refresh');
  }, 100);
};

const goBack = () => {
  router.push(resolveSettingsBackLocation(route));
};

// 标记单条已读（快捷操作）
const markAsRead = async (msg) => {
  if (!msg || msg.status !== 'unread') return;

  const previousStatus = msg.status;
  msg.status = 'read';
  try {
    const result = await markNotificationAsRead(msg.id, currentUserId.value);
    if (result?.error) throw result.error;
    await triggerUnreadRefresh();
    showFeedback('已标记为已读', 'success');
  } catch (error) {
    msg.status = previousStatus;
    logger.error('messages', '标记已读失败', error);
    showFeedback(error?.message || '标记已读失败，请稍后重试', 'error');
  }
};

// 标记全部已读
// silent=true：宿主（UserSpaceMain 智能建议岛）调用时，成功反馈由灵动岛自己的 done 态
// （「已全部标记为已读」）呈现，页面内不再叠一条同义 toast —— 否则同一结果岛 + 提示两处重复。
// 失败仍照常提示：岛只会还原成「可重试」态，不足以说明失败原因。
const markAllAsRead = async ({ silent = false } = {}) => {
  if (!currentUserId.value) {
    logger.debug('messages', '标记全部已读跳过：currentUserId 为空');
    return;
  }

  try {
    await markAllNotificationsAsRead(currentUserId.value);
    messages.value.forEach((m) => (m.status = 'read'));
    // 触发未读消息数量更新
    await triggerUnreadRefresh();
    if (!silent) showFeedback('通知已全部标记为已读', 'success');
  } catch (error) {
    logger.error('messages', '标记全部已读失败', error);
    showFeedback(error?.message || '操作失败，请稍后重试', 'error');
  }
};

function focusDetailTitle() {
  detailTitleRef.value?.focus?.({ preventScroll: true });
}

async function confirmDiscardReply() {
  if (!replyContent.value.trim()) return true;
  try {
    return await confirmDialog({
      title: '放弃回复草稿？',
      message: '切换或关闭通知后，当前回复内容将不会保留。',
      confirmText: '放弃草稿',
      cancelText: '继续编辑',
      tone: 'warning',
    });
  } catch (error) {
    if (isDialogBusy(error)) return false;
    throw error;
  }
}

// 显示详情并标记已读
const showDetail = async (msg) => {
  if (
    selectedMessage.value?.id &&
    selectedMessage.value.id !== msg.id &&
    replyContent.value.trim()
  ) {
    const confirmed = await confirmDiscardReply();
    if (!confirmed) return false;
  }

  showReplyInput.value = false;
  replyContent.value = '';
  lastFocusedMessageId.value = msg.id;
  selectedMessage.value = msg;
  detailMoreOpen.value = false;

  await nextTick();
  focusDetailTitle();

  if (msg.status === 'unread') {
    try {
      const result = await markNotificationAsRead(msg.id, currentUserId.value);
      if (result?.error) throw result.error;
      msg.status = 'read';
      // 触发未读消息数量更新
      await triggerUnreadRefresh();
    } catch (error) {
      logger.error('messages', '标记已读失败', error);
      showFeedback(error?.message || '标记已读失败，请稍后重试', 'error');
    }
  }

  return true;
};

const afterPanelLeave = () => {
  if (!selectedMessage.value) {
    showOverlay.value = false;
  }
};

async function closeDetailWithDraftGuard() {
  if (isReplySubmitting.value) return;
  if (!(await confirmDiscardReply())) return;
  closeDetail();
}

const trapDetailFocus = (event) => {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const panel = detailPanelRef.value;
  if (!panel || !selectedMessage.value || !showOverlay.value) return;
  // BohDropdown 的 Teleport 面板不在 detailPanel 内；只纳入本实例，避免把页面其他下拉吸进循环。
  const dropdownPanel = detailMoreOpen.value ? detailMoreDropdownRef.value?.panelRef : null;
  const dropdowns =
    dropdownPanel && dropdownPanel.getClientRects().length > 0 ? [dropdownPanel] : [];
  const selector =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const detailFocusables = [...panel.querySelectorAll(selector)].filter(
    (element) => element.getClientRects().length > 0,
  );
  const dropdownFocusables = dropdowns
    .flatMap((dropdown) => [...dropdown.querySelectorAll(selector)])
    .filter((element) => element.getClientRects().length > 0);
  const focusables = [...detailFocusables, ...dropdownFocusables];
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const firstDetail = detailFocusables[0];
  const lastDetail = detailFocusables[detailFocusables.length - 1];
  const firstDropdown = dropdownFocusables[0];
  const lastDropdown = dropdownFocusables[dropdownFocusables.length - 1];
  const focusInside =
    panel.contains(document.activeElement) ||
    dropdowns.some((dropdown) => dropdown.contains(document.activeElement));
  if (!focusInside) {
    event.preventDefault();
    first.focus();
    return;
  }
  // Teleport 面板不在详情的 DOM 顺序里：四个组边界都要显式接上，否则 Tab 会先落到背景。
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  } else if (
    !event.shiftKey &&
    lastDetail &&
    document.activeElement === lastDetail &&
    firstDropdown
  ) {
    event.preventDefault();
    firstDropdown.focus();
  } else if (
    event.shiftKey &&
    firstDetail &&
    document.activeElement === firstDetail &&
    lastDropdown
  ) {
    event.preventDefault();
    lastDropdown.focus();
  } else if (
    event.shiftKey &&
    firstDropdown &&
    document.activeElement === firstDropdown &&
    lastDetail
  ) {
    event.preventDefault();
    lastDetail.focus();
  } else if (
    !event.shiftKey &&
    lastDropdown &&
    document.activeElement === lastDropdown &&
    firstDetail
  ) {
    event.preventDefault();
    firstDetail.focus();
  }
};

const closeDetail = () => {
  detailMoreOpen.value = false;
  selectedMessage.value = null;
  showReplyInput.value = false;
  replyContent.value = '';
  if (!isMobile.value) {
    showOverlay.value = false;
  }
  if (lastFocusedMessageId.value) {
    nextTick(() => {
      const item = document.querySelector(
        `.x-item[data-message-id="${lastFocusedMessageId.value}"]`,
      );
      if (item instanceof HTMLElement) item.focus();
      lastFocusedMessageId.value = null;
    });
  }
};

const openReplyInput = () => {
  if (!isLoggedIn.value) {
    authStore.showLoginModal = true;
    return;
  }
  showReplyInput.value = true;
  nextTick(() => replyTextareaRef.value?.focus?.());
};

const cancelReply = () => {
  showReplyInput.value = false;
  replyContent.value = '';
};

const getNotificationReplyParentId = (msg) => {
  const comment = msg?.comment || {};
  const parent = comment.parent || {};
  return parent.parent_id || comment.parent_id || msg?.comment_id || null;
};

const submitReply = async () => {
  if (!isLoggedIn.value || !replyContent.value.trim() || isReplySubmitting.value) return;

  isReplySubmitting.value = true;

  try {
    const commentStatus = 'approved';
    const msg = selectedMessage.value;
    const rawReplyContent = replyContent.value.trim();

    const { error } = await createComment(
      msg.post_id,
      rawReplyContent,
      userInfo.value.id,
      userInfo.value.username,
      commentStatus,
      getNotificationReplyParentId(msg),
      msg.sender?.username || null,
    );

    if (error) throw error;
    showFeedback('回复已发送', 'success');
    showReplyInput.value = false;
    replyContent.value = '';
  } catch (error) {
    logger.error('messages', '回复失败', error);
    showFeedback(error?.message || '回复发送失败，请稍后重试', 'error');
  } finally {
    isReplySubmitting.value = false;
  }
};

const viewOriginalPost = async () => {
  if (!(await confirmDiscardReply())) return;
  const postId = selectedMessage.value?.post?.id || selectedMessage.value?.post_id;
  if (postId) {
    const commentId = selectedMessage.value?.comment?.id || selectedMessage.value?.comment_id;
    closeDetail();
    router.push({
      path: `/forum/post/${postId}`,
      query: commentId ? { comment: commentId } : {},
    });
  } else {
    logger.warn('messages', '无法跳转：帖子ID不存在', selectedMessage.value);
    showFeedback('无法跳转到原文，该帖子可能已被删除', 'error');
  }
};

const retryRejectedPostFromNotification = async () => {
  if (!selectedMessage.value || !canRetryModerationNotification(selectedMessage.value)) {
    return;
  }

  const notificationId = String(selectedMessage.value.id || '');
  const postId = selectedMessage.value.post?.id || selectedMessage.value.post_id;
  if (!notificationId || !postId) return;

  retryingNotificationIds[notificationId] = true;
  try {
    const { ok, resultStatus, error } = await retryPostModeration(postId, userInfo.value.id);
    if (!ok) {
      showFeedback(`重试失败：${error?.message || '请稍后重试'}`, 'error');
      return;
    }

    markNotificationRetried(notificationId);
    if (resultStatus === 'approved') {
      showFeedback('重试通过：帖子已恢复展示', 'success');
    } else {
      showFeedback('本次重试后仍未通过审查，如有疑问请联系客服', 'info');
    }
  } catch (error) {
    logger.error('messages', '帖子复审重试失败', error);
    showFeedback('重试失败，请稍后再试', 'error');
  } finally {
    retryingNotificationIds[notificationId] = false;
  }
};

// 获取通知类型简短标签
const getTypeLabel = (type) => {
  const labels = {
    like: '赞了你',
    comment: '评论了你',
    follow: '关注了你',
    impression: '给你印象',
    [POST_REJECTED_NOTIFICATION_TYPE]: '审查通知',
    [POST_IMAGE_REJECTED_NOTIFICATION_TYPE]: '审查通知',
    [COMMENT_REJECTED_NOTIFICATION_TYPE]: '审查通知',
    [LOTTERY_WIN_NOTIFICATION_TYPE]: '中奖通知',
    [SUBSCRIPTION_NOTIFICATION_TYPE]: '订阅通知',
    system: '系统消息',
    gift: '礼物通知',
    [ORDER_NOTIFICATION_TYPE]: '订单通知',
  };
  return labels[type] || '消息';
};

// 获取通知类型标签
const getNotificationTypeLabel = (type) => {
  const labels = {
    like: '点赞通知',
    comment: '评论通知',
    follow: '关注通知',
    impression: '印象通知',
    [POST_REJECTED_NOTIFICATION_TYPE]: '发帖审查',
    [POST_IMAGE_REJECTED_NOTIFICATION_TYPE]: '图片审查',
    [POST_REPORT_LIMITED_NOTIFICATION_TYPE]: '举报处理',
    [COMMENT_REJECTED_NOTIFICATION_TYPE]: '评论审查',
    [LOTTERY_WIN_NOTIFICATION_TYPE]: '中奖通知',
    [SUBSCRIPTION_NOTIFICATION_TYPE]: '订阅通知',
    system: '系统通知',
    gift: '礼物通知',
    [ORDER_NOTIFICATION_TYPE]: '订单通知',
  };
  return labels[type] || '消息';
};

// 获取通知标题
const getNotificationTitle = (notification) => {
  switch (notification.type) {
    case 'like':
      return `${notification.sender?.username || '有人'} 点赞了你的内容`;
    case 'comment':
      return `${notification.sender?.username || '有人'} 评论了你的内容`;
    case 'follow':
      return `${notification.sender?.username || '有人'} 关注了你`;
    case 'impression':
      return `${notification.sender?.username || '有人'} 对你发表了印象`;
    case POST_REJECTED_NOTIFICATION_TYPE:
      return '发帖审查未通过';
    case POST_IMAGE_REJECTED_NOTIFICATION_TYPE:
      return '图片未通过复审';
    case POST_REPORT_LIMITED_NOTIFICATION_TYPE:
      return '帖子已设为仅自己可见';
    case COMMENT_REJECTED_NOTIFICATION_TYPE:
      return '评论审查未通过';
    case LOTTERY_WIN_NOTIFICATION_TYPE:
      return '你中奖啦';
    case SUBSCRIPTION_NOTIFICATION_TYPE:
      return '您已获得订阅权益';
    case 'system':
      return '系统通知';
    case 'gift':
      return '礼物进度更新';
    case ORDER_NOTIFICATION_TYPE:
      return '订单进度更新';
    default:
      return '新消息';
  }
};

// 获取通知预览
const getNotificationPreview = (notification) => {
  if (notification.type === 'impression') {
    return '查看新的印象评价';
  }
  if (notification.type === 'gift') {
    return notification.content || '查看礼物最新进度';
  }
  if (notification.type === ORDER_NOTIFICATION_TYPE) {
    return notification.content || '查看订单最新进度';
  }
  if (notification.type === 'system') {
    return notification.content || '系统消息';
  }
  if (notification.type === POST_REJECTED_NOTIFICATION_TYPE) {
    return notification.content || POST_REJECTED_NOTICE_TEXT;
  }
  if (notification.type === POST_IMAGE_REJECTED_NOTIFICATION_TYPE) {
    return notification.content || POST_IMAGE_REJECTED_NOTICE_TEXT;
  }
  if (notification.type === POST_REPORT_LIMITED_NOTIFICATION_TYPE) {
    return notification.content || POST_REPORT_LIMITED_NOTICE_TEXT;
  }
  if (notification.type === COMMENT_REJECTED_NOTIFICATION_TYPE) {
    return notification.content || COMMENT_REJECTED_NOTICE_TEXT;
  }
  if (notification.type === LOTTERY_WIN_NOTIFICATION_TYPE) {
    return notification.content || '你在 BOH 抽奖中中奖啦，请等待管理员联系。';
  }
  if (notification.type === SUBSCRIPTION_NOTIFICATION_TYPE) {
    return notification.content || '您已获得新的订阅权益，快去查看吧。';
  }
  if (notification.comment?.content) {
    return (
      notification.comment.content.substring(0, 50) +
      (notification.comment.content.length > 50 ? '...' : '')
    );
  }
  if (notification.post) {
    return getForumPostExcerpt(notification.post, 50);
  }
  return '查看详情';
};

// 列表第二行：只放真实内容（评论正文/帖子摘要/系统内容），没有就渲染单行
const getNotificationSummary = (notification) => {
  const socialTypes = ['like', 'comment', 'follow', 'impression'];
  const isSocial = socialTypes.includes(notification.type);
  if (isSocial) {
    if (notification.comment?.content) {
      const c = notification.comment.content.trim();
      return c.substring(0, 50) + (c.length > 50 ? '...' : '');
    }
    if (notification.post) {
      const excerpt = getForumPostExcerpt(notification.post, 50);
      return excerpt || null;
    }
    return null;
  }
  // 系统/礼物/审查/中奖类：内容本身就是正文，缺省不渲染 filler
  return String(notification.content || '').trim() || null;
};

// 获取通知完整内容
const getNotificationContent = (notification) => {
  if (notification.type === 'impression') {
    return '有伙伴为您撰写了新的社区印象，快去个人中心查看吧！';
  }
  if (notification.type === 'gift') {
    return notification.content || '您的礼物进度有更新，请前往礼物中心查看。';
  }
  if (notification.type === ORDER_NOTIFICATION_TYPE) {
    return notification.content || '您的订单进度有更新，请前往购物袋查看。';
  }
  if (notification.type === 'system') {
    return notification.content || '系统消息';
  }
  if (notification.type === POST_REJECTED_NOTIFICATION_TYPE) {
    return notification.content || POST_REJECTED_NOTICE_TEXT;
  }
  if (notification.type === POST_IMAGE_REJECTED_NOTIFICATION_TYPE) {
    return notification.content || POST_IMAGE_REJECTED_NOTICE_TEXT;
  }
  if (notification.type === POST_REPORT_LIMITED_NOTIFICATION_TYPE) {
    return notification.content || POST_REPORT_LIMITED_NOTICE_TEXT;
  }
  if (notification.type === COMMENT_REJECTED_NOTIFICATION_TYPE) {
    return notification.content || COMMENT_REJECTED_NOTICE_TEXT;
  }
  if (notification.type === LOTTERY_WIN_NOTIFICATION_TYPE) {
    return notification.content || '你在 BOH 抽奖中中奖啦，请等待管理员联系。';
  }
  if (notification.type === SUBSCRIPTION_NOTIFICATION_TYPE) {
    return notification.content || '您已获得新的订阅权益，快去查看吧。';
  }
  if (notification.comment?.content) {
    return notification.comment.content;
  }
  if (notification.type === 'like' && notification.post) {
    const title = getForumPostTitle(notification.post);
    return title && title !== '无标题' ? `点赞了你的帖子《${title}》` : '点赞了你的帖子';
  }
  return '您收到了一条新通知';
};

const getNotificationSourceLabel = (notification) => {
  if (notification?.type === 'comment') return '原帖内容：';
  return '原文内容：';
};

const getNotificationSourceText = (notification) => {
  if (notification?.post) {
    return getForumPostBody(notification.post) || getForumPostTitle(notification.post);
  }
  return String(notification?.comment?.content || '').trim();
};

// 格式化日期
const formatDate = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  const diff = now - date;

  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  if (days < 7) return `${days}天前`;

  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
};

const enrichMessage = (m) => ({
  ...m,
  _title: getNotificationTitle(m),
  _summary: getNotificationSummary(m),
  _preview: getNotificationPreview(m),
  _typeLabel: getTypeLabel(m.type),
  _formattedDate: formatDate(m.created_at),
});

// 按类型统计未读数（筛选下拉徽标）
const typeUnreadCounts = computed(() => {
  const counts = {};
  for (const m of messages.value) {
    if (m.status === 'unread' && m.type) {
      counts[m.type] = (counts[m.type] || 0) + 1;
    }
  }
  return counts;
});

// 头像 fallback：按用户名 hash 从固定色板取色，替代千篇一律的蓝底
const AVATAR_TONES = [
  { bg: 'rgba(0, 113, 227, 0.14)', fg: '#0059b3' },
  { bg: 'rgba(52, 199, 89, 0.16)', fg: '#1a7a38' },
  { bg: 'rgba(255, 159, 10, 0.18)', fg: '#8a5300' },
  { bg: 'rgba(191, 90, 242, 0.16)', fg: '#7a2ea0' },
  { bg: 'rgba(255, 69, 58, 0.13)', fg: '#b3261e' },
  { bg: 'rgba(100, 210, 255, 0.2)', fg: '#0a6a8a' },
];
const avatarTone = (username) => {
  const name = String(username || '').trim();
  if (!name) return { background: AVATAR_TONES[0].bg, color: AVATAR_TONES[0].fg };
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const tone = AVATAR_TONES[hash % AVATAR_TONES.length];
  return { background: tone.bg, color: tone.fg };
};

const loadMoreNotificationLabel = computed(() => {
  if (loadingMoreNotifications.value) return '加载中...';
  return hasMoreNotifications.value ? '加载更多通知' : '没有更多通知';
});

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
