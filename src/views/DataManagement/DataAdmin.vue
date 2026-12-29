<template>
  <div
    class="data-management-page"
    :class="{ 'is-narrow-nav': isNarrowNav }"
    :data-theme="currentTheme"
  >
    <div class="admin-shell">
      <!-- ── 导航：两个视口、两种形态（plans/049 期 1，2026-11-25）─────────
           横屏（≥1024×600）：左栏 256px 常驻，与改动前一致。
           竖屏 / 窄横屏：**不再是侧拉抽屉**，而是整页目录（AdminNavPages）：
             目录（8 组）→ 组内行 → 子页，一页一层，靠顶部返回条退出。
           两者互斥渲染 —— 同一批入口绝不左右各出现一次
           （期 1 曾用 currentModuleTabIds 判渲染，结果双栏重复，见 plans/048 §14.4）。 -->
      <AdminSidebar
        v-if="!isNarrowNav"
        :active-module="activeModule"
        :active-row-id="activeNavRowId"
        :denied-ids="deniedModuleIds"
        :has-unmoderated="moderationPendingCount > 0"
        :alert-modules="lotteryAlertModules"
        :is-open="true"
        :module-badges="draftBadges"
        :modules="sidebarModules"
        :nav-groups="navGroups"
        :group-badges="navGroupBadges"
        :functions="adminFunctions"
        :search-query="sidebarSearchQuery"
        @denied-click="handleDeniedModuleClick"
        @module-click="guardedModuleClick"
        @row-click="handleNavRowClick"
        @function-click="handleFunctionClick"
        @create-record="handleAdminCreate"
        @refresh-data="refreshAllData"
        @update:searchQuery="sidebarSearchQuery = $event"
      />

      <!-- 竖屏目录页：占满整屏（不是浮层、没有遮罩、没有 Esc 关闭） -->
      <AdminNavPages
        v-if="isNarrowNav && portraitNavOpen"
        ref="adminNavPagesRef"
        :groups="navGroups"
        :active-row-id="activeNavRowId"
        :group-badges="navGroupBadges"
        :functions="adminFunctions"
        @navigate="handleNavRowClick"
        @denied="handleDeniedModuleClick"
      />

      <main v-show="!isNarrowNav || !portraitNavOpen" class="admin-main">
        <!-- 顶栏搜索已并入表格工具栏（plans/042 A1）：一个关键词 + 一个范围开关，
             不再让「顶部一个框、筛选面板里又一个框」各持一份关键词。
             顶栏这个框在概览/页面型 tab 上从来没能展示结果，属于无效控件。
             2026-11-12：eyebrow（Users / Lottery …）与下方标题是同一件事，
             双行标题只让顶栏变高；「新增」与工具栏那颗完全重复（条件一致），
             这里一并去掉 —— 新增留在表格工具栏，离数据更近。

             ⚠️ 竖屏下左上角那颗「导航」按钮语义变了（plans/049）：不再是
               「滑出抽屉」，而是「回到目录页」。图标与 aria 标签都沿用
               PanelLeft / 打开管理导航 —— 对它而言「展开导航」两种形态下是同一件事。 -->
        <AdminHeader
          :can-create="false"
          :can-toggle-sidebar="isNarrowNav"
          :is-refreshing="isRefreshing"
          :is-sidebar-open="navPaneShown"
          :notification-count="moderationPendingCount"
          :searchable="false"
          :theme="currentTheme"
          :title="currentAdminPageMeta.title"
          :user-label="adminUserLabel"
          :user-sub="adminUserSub"
          :avatar-url="adminAvatarUrl"
          @create="handleAdminCreate"
          @refresh="refreshAllData"
          @toggle-sidebar="toggleAdminNav"
          @toggle-theme="() => toggleAdminTheme()"
          @notify="goNotificationsTab"
          @home="goSiteHome"
          @logout="handleAdminLogout"
        />

        <!-- 全局异常 banner（plans/027 E6.5）：正常时不渲染不占高度（v-if 非 v-show） -->
        <div v-if="diagnosticIssueCount > 0" class="admin-issue-banner" role="status">
          <span class="admin-issue-banner-text">
            {{ diagnosticIssueCount }} 项需要处理<template
              v-for="issue in topDiagnosticIssues"
              :key="issue.id"
            >
              · {{ issue.title }} {{ issue.count }}</template
            >
          </span>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="activeAdminSection = 'overview'"
          >
            查看
          </button>
        </div>

        <!-- 面包屑已移除（plans/027 C 批 -54px）：「数据管理 / 模块 / tab」与
             顶栏标题 + 模块 tab + 侧栏三重重复；详情子页的层级导航由
             DetailHeader 的面包屑承担，不受影响。 -->

        <div class="main-container">
          <AdminOverview
            v-if="activeAdminSection === 'overview'"
            :active-diagnostics="activeDiagnostics"
            :active-filter-summary="activeFilterSummary"
            :has-active-filters="hasActiveFilters"
            :current-tab="currentTab"
            :current-tab-label="currentTabLabel"
            :is-loading="isLoading"
            :is-refreshing="isRefreshing"
            :live-status-cards="liveStatusCards"
            :recent-activity-items="recentActivityItems"
            :seconds-until-refresh="secondsUntilRefresh"
            :table-summary-cards="tableSummaryCards"
            :total-record-count="totalRecordCount"
            @refresh-now="refreshAllData"
            @select-tab="handleOverviewTabClick"
            @quick-create="quickCreateRecord"
          />

          <!-- 新增记录对象页（plans/049 期 2，2026-11-25）
               ── 它替代了什么 ────────────────────────────────────────────
               原来「新增」是从右侧滑出的 700px 抽屉（overlays.css:21），盖住列表。
               用户口径：「改成像设置页一样一页一个完整页面」。现在它是
               `/admin/data-management/:tab/new` 这个**真实路由**，
               整页只有一个表单，列表在背后不被遮挡。

               ── 为什么复用 EditDrawer 的 embedded 形态 ──────────────────
               表单有 25+ 种字段类型（图片上传 / 用户选择器 / 商品选择器 / JSON /
               规格 / 标签 / AI 抽取地址…），重写一遍等于把这套逻辑抄第二份，
               下一次改字段就要改两个地方。embedded 形态本来就是「表单嵌进一页」，
               这里只是把宿主从详情页换成对象页 —— 无遮罩、无滚动锁、无 Esc 关闭，
               保存/取消走页内操作条。

               ⚠️ Teleport 目标是本分支自己的槽位 `#create-edit-slot`，
                  不能复用详情页的 `#detail-edit-slot`（两者互斥渲染，
                  目标不存在时 Teleport 会静默失败 —— 那会表现为「点了新增一片空白」）。 -->
          <section
            v-if="isCreateRecordPage && !recordId"
            class="management-section create-record-section"
          >
            <!-- 面包屑：模块 › 新增。不要再写「用户 › 用户管理」——
                 当前 tab 的 label 与模块 label 常常就是同一个词去掉后缀，
                 并列会读成两个不同层级，实际是同一件事。 -->
            <nav class="detail-crumbs" aria-label="面包屑">
              <button type="button" class="detail-crumb" @click="goBackToRecordList()">
                {{ moduleLabelForCreate }}
              </button>
              <span class="detail-crumb-sep" aria-hidden="true">›</span>
              <span class="detail-crumb is-current" aria-current="page">新增</span>
            </nav>
            <div class="detail-header-row">
              <h1 class="detail-title">新增{{ createSubjectLabel }}</h1>
              <button type="button" class="btn btn-secondary" @click="goBackToRecordList()">
                返回列表
              </button>
            </div>
            <div class="create-record-body">
              <!-- 槽位必须常驻：Teleport 目标在挂载期解析，v-if 会让它解析失败 -->
              <div id="create-edit-slot"></div>
            </div>
            <div class="detail-action-bar create-action-bar">
              <span class="detail-action-hint"
                >整页编辑 · 保存走既有保存管线（校验 / 审计 / 缓存一致）</span
              >
              <div class="detail-action-btns">
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="isSaving"
                  @click="goBackToRecordList()"
                >
                  取消
                </button>
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="isSaving"
                  title="保存后继续新建下一条"
                  @click="saveAndCreateNext"
                >
                  保存并新建
                </button>
                <BohButton variant="primary" :disabled="isSaving" @click="saveData()">
                  {{ isSaving ? '保存中…' : '保存' }}
                </BohButton>
              </div>
            </div>
          </section>

          <!-- 详情子页（D1）：面包屑 + 字段面板 + 侧栏。
               D2 升级（2026-10-18）：「编辑」改为页内编辑态（detailEditing），
               复用 openEditModal 的字段预处理与 saveData 整条管线，抽屉仅在
               处理复杂字段（图片/选择器/JSON）时经「完整编辑」按钮打开。
               直接深链时 section 态未初始化也不影响：本分支只依赖 recordId/recordTab。 -->
          <section
            v-if="recordId && dataConfig[recordTab]"
            class="management-section record-section"
            :class="{ 'is-plain-object-list': isPlainRecordTab }"
          >
            <RecordPane
              ref="recordPaneRef"
              :record-id="recordId"
              :table="detailTable"
              :select-columns="detailSelectColumns"
              :fields="detailFields"
              :module-label="currentModule?.label || '数据管理'"
              :tab-label="detailTabLabel"
              :get-related-labels="getDetailRelatedLabels"
              :sections="detailSections"
              :overrides="detailFieldOverrides"
              :plain="isPlainRecordTab"
              :title-keys="detailTitleKeys"
              :can-delete="canDeleteCurrentTab && !isModerationTab"
              :can-edit="canEditCurrentTab"
              :editing="detailEditing"
              :dirty="detailDirty"
              :saving="isSaving"
              :edit-model="editingItem"
              @back="goBackToList"
              @edit="onEditRecord"
              @crumb="onDetailCrumb"
              @delete="onDetailDangerDelete"
              @save="saveDetailEdit"
              @cancel-edit="cancelDetailEdit"
              @loaded="onDetailRecordLoaded"
              @field-action="onDetailFieldAction"
              @update-field="onDetailUpdateField"
            />
            <!-- 浮层（草图：点击行出浮层）：透明遮罩接管外部点击关闭 -->
            <div
              v-if="detailQuickAction"
              class="detail-pop-backdrop"
              @click.self="detailQuickAction = null"
            >
              <div class="detail-pop-anchor" :style="detailPopoverStyle">
                <DetailQuickActions
                  :action="detailQuickAction"
                  :tab-id="recordTab"
                  :tier-label="detailOverrides.subscription_tier || ''"
                  :current-status="editingItem?.gift_status || ''"
                  @close="detailQuickAction = null"
                  @saved="onDetailQuickSaved"
                  @stage-status="onDetailStageStatus"
                  @open-tab="onDetailOpenTab"
                />
              </div>
            </div>
          </section>
          <section v-else-if="recordId" class="management-section">
            <div class="record-pane-state">记录不存在或已被删除。</div>
          </section>

          <section v-if="isPlaceholderAdminSection" class="admin-placeholder-panel">
            <div class="panel-heading">
              <div>
                <h2>{{ currentAdminPageMeta.title }}</h2>
                <p>{{ currentAdminPageMeta.placeholder }}</p>
              </div>
              <component :is="currentAdminPageMeta.icon" :size="19" />
            </div>
            <div class="placeholder-actions">
              <button
                v-for="action in currentAdminPageActions"
                :key="action.label"
                type="button"
                class="table-summary-item"
                @click="handlePlaceholderAction(action)"
              >
                <component :is="action.icon" :size="17" />
                <span class="table-summary-label">{{ action.label }}</span>
                <strong>{{ action.value }}</strong>
              </button>
            </div>
          </section>

          <!-- 管理模块标签页
               ⚠️ `!isCreateRecordPage` 是必须的（plans/049 期 2）：新增对象页与列表
                  共用同一个组件，只判 `!recordId` 时新增态的 recordId 也为空 ⇒
                  列表会在新增页**下面**一起渲染（实测截图：新增表单底部接着
                  「积分管理 / 全部表 / 暂无数据」），两页串成一页。
                  对象页与列表必须严格互斥。 -->
          <section
            v-if="isDataConsoleSection && !recordId && !isCreateRecordPage"
            id="data-console"
            class="management-section"
            :class="{ 'is-plain-object-list': isCompactRowTab }"
          >
            <!-- 模块内子表：设置页式行列表（2026-11-25，plans/048 期 1+2）
                 ⚠️ 只在「当前模块的页签里还有侧栏没覆盖到的」时才渲染。
                 期 2 之后侧栏已经按 8 组把每个页签都列了一遍，再在内容区重复列一次
                 就是同一批入口出两遍 —— 用户看到「用户 / 积分流水 / 权益发放」在左栏，
                 右边又来「用户管理 / 积分管理 / 积分发放」，会以为是两组不同的东西。
                 这是设置页绝不会有的结构（设置页的右栏只放**当前那一项**的内容）。
                 判定见 unlistedModuleTabIds：只有当模块里存在侧栏未列出的页签（典型是
                 被融合的旧深链，如 ?tab=points）才补一行，避免「打开了却看不见自己在哪」。 -->
            <AdminTabList
              v-if="unlistedModuleTabIds.length > 0 && !isCompactRowTab"
              :tab-ids="unlistedModuleTabIds"
              :current-tab="currentTab"
              :get-tab-label="getTabLabel"
              :plain="isCompactRowTab"
              aria-label="其它子表"
              @select="switchTab"
            />

            <LotteryOperationsPanel
              v-if="activeModule === 'lottery'"
              :snapshot="lotteryOperationsSnapshot"
              :scheduler-status="lotterySchedulerStatus"
              :due-draw-pending="lotteryDueDrawPending"
              @advance-fulfillment="advanceLotteryFulfillment"
              @open-tab="switchTab"
              @refresh="refreshLotteryOperationsSnapshot"
              @replace-winner="replaceLotteryWinner"
              @retry-notification="retryLotteryNotification"
              @run-due-draws="runDueLotteryDraws"
            />

            <!-- 页面类型 Tab：直接渲染对应组件 -->
            <div v-if="isPageTab && currentPageComponent" class="page-tab-container">
              <component :is="currentPageComponent" />
            </div>

            <!-- 表格类型 Tab：单行工具栏（plans/027 C 批 -87px：原 toolbar-primary
                 的 view-context 统计与「新增/导出」并入本行右侧；筛选摘要与刷新
                 时间下沉到表脚，首屏让位给数据行） -->
            <template v-else>
              <div class="toolbar-secondary">
                <!-- 单一搜索入口（plans/042 A1）：同一个关键词 + 一个范围开关。
                     原「筛选 → 跨表搜索」面板需要再输一遍关键词，同一个词在两处各有一份状态，
                     而两处口径还不一样（列表 ilike 无排序 / 跨表按 tab 顺序拼接）。 -->
                <div class="search-entry">
                  <div class="search-box">
                    <Search class="search-icon" :size="18" aria-hidden="true" />
                    <input
                      ref="searchInputRef"
                      v-model="searchQuery"
                      type="text"
                      :placeholder="isGlobalSearchScope ? '搜索全部表…' : '搜索本表…'"
                      :aria-label="isGlobalSearchScope ? '搜索全部表' : '搜索当前表'"
                      aria-autocomplete="list"
                      :aria-expanded="showSearchSuggestions"
                      @input="onSearchInput"
                      @focus="openSearchSuggestions"
                      @blur="closeSearchSuggestions"
                      @keydown="onSearchKeydown"
                      @keydown.enter.prevent="onSearchEnter"
                    />
                    <button
                      v-if="searchQuery"
                      class="clear-search"
                      type="button"
                      aria-label="清空搜索"
                      @click="clearSearchEverywhere"
                    >
                      ×
                    </button>
                  </div>
                  <!-- 搜索联想（plans/042 C3）：最近搜索 / 枚举值 / 快捷前缀；本表范围才出 -->
                  <div
                    v-if="showSearchSuggestions && !isGlobalSearchScope && searchSuggestions.length"
                    class="search-suggest-panel"
                    role="listbox"
                    aria-label="搜索联想"
                  >
                    <button
                      v-for="(item, idx) in searchSuggestions"
                      :key="item.id"
                      type="button"
                      role="option"
                      :aria-selected="idx === suggestionActiveIndex"
                      class="search-suggest-item"
                      :class="{ 'is-active': idx === suggestionActiveIndex }"
                      @mousedown.prevent="applySearchSuggestion(item)"
                      @mouseenter="suggestionActiveIndex = idx"
                    >
                      <span class="search-suggest-label">{{ item.label }}</span>
                      <span class="search-suggest-hint">{{ item.hint }}</span>
                    </button>
                  </div>
                  <button
                    class="search-scope"
                    type="button"
                    :class="{ 'is-global': isGlobalSearchScope }"
                    :aria-pressed="isGlobalSearchScope"
                    :title="
                      isGlobalSearchScope
                        ? '当前搜索全部表，点击只搜本表'
                        : '当前只搜本表，点击搜索全部表'
                    "
                    @click="toggleSearchScope"
                  >
                    {{ isGlobalSearchScope ? '全部表' : '本表' }}
                  </button>

                  <div
                    v-if="isGlobalSearchScope && showGlobalSearchPanel"
                    class="search-scope-panel"
                    role="region"
                    aria-label="全部表搜索结果"
                  >
                    <div class="search-scope-panel-head">
                      <span v-if="isGlobalSearching">搜索中…</span>
                      <span v-else>
                        命中 {{ globalSearchResults.length }} 条
                        <template v-if="globalSearchTabMatches.length">
                          · 功能 {{ globalSearchTabMatches.length }} 个
                        </template>
                        <template v-if="globalSearchResults.length">· 按相关性排序</template>
                      </span>
                      <button
                        type="button"
                        class="search-scope-close"
                        @click="closeGlobalSearchPanel"
                      >
                        收起
                      </button>
                    </div>

                    <!-- 功能 / 页签命中排在数据前面（2026-11-11）：
                         用户搜「广告」时想要的往往不是某条广告记录，而是「广告管理」这个功能。
                         以前这里只有数据结果，功能名压根不参与匹配。 -->
                    <div v-if="globalSearchTabMatches.length" class="search-scope-tabs">
                      <div class="search-scope-tabs-head">功能</div>
                      <button
                        v-for="tab in globalSearchTabMatches"
                        :key="`tab-${tab.id}`"
                        type="button"
                        class="search-scope-tab-item"
                        @click="jumpToTabFromGlobalSearch(tab)"
                      >
                        <span class="search-scope-tab-item-icon" aria-hidden="true">
                          {{ tab.icon || '📄' }}
                        </span>
                        <span class="search-scope-tab-item-label">{{ tab.label }}</span>
                        <span class="search-scope-tab-item-hint">打开</span>
                      </button>
                    </div>

                    <div
                      v-if="
                        !isGlobalSearching &&
                        !globalSearchResults.length &&
                        !globalSearchTabMatches.length
                      "
                      class="search-scope-empty"
                    >
                      <p>全部表里没有包含「{{ globalSearchKeyword }}」的记录。</p>
                      <div class="search-scope-empty-actions">
                        <button
                          type="button"
                          class="btn btn-secondary"
                          @click="searchOnlyCurrentTable"
                        >
                          只在「{{ currentTabLabel }}」里搜
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary"
                          @click="clearSearchEverywhere"
                        >
                          清空关键词
                        </button>
                      </div>
                    </div>

                    <div v-else class="search-scope-groups">
                      <section
                        v-for="group in globalSearchGroups"
                        :key="group.tabId"
                        class="search-scope-group"
                      >
                        <button
                          type="button"
                          class="search-scope-group-head"
                          @click="openGlobalSearchGroup(group)"
                        >
                          <span>{{ group.tabLabel }}</span>
                          <span class="search-scope-group-count">{{ group.items.length }}</span>
                        </button>
                        <button
                          v-for="result in group.items"
                          :key="`${result.tabId}-${result.id}`"
                          type="button"
                          class="global-result-item"
                          @click="openGlobalSearchResult(result)"
                        >
                          <strong>{{ result.title || result.id }}</strong>
                          <span
                            v-if="resultPreviewText(result)"
                            v-html="
                              highlightCellValue(
                                resultPreviewText(result),
                                120,
                                globalSearchKeyword,
                              )
                            "
                          ></span>
                        </button>
                      </section>
                    </div>

                    <!-- 查询失败必须可见（P1-2）：原来只 logger.warn，
                         面板照样显示「没有记录」—— 把「查不动」说成「没有」。 -->
                    <div v-if="globalSearchFailures.length" class="search-scope-failures">
                      <p>
                        ⚠️ 有 {{ globalSearchFailures.length }} 张表没查成功，结果可能不完整：
                        <span class="search-scope-failures-list">
                          {{ failedSearchTabLabels }}
                        </span>
                      </p>
                      <button type="button" class="btn btn-secondary" @click="retryGlobalSearch">
                        重试
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  class="filter-toggle"
                  type="button"
                  :class="{ 'is-open': showFilterBar, 'has-filters': activeFilterChips.length }"
                  :aria-expanded="showFilterBar"
                  @click="showFilterBar = !showFilterBar"
                >
                  <Filter :size="16" />
                  筛选
                  <span v-if="activeFilterChips.length" class="filter-toggle-count">{{
                    activeFilterChips.length
                  }}</span>
                </button>

                <button
                  v-if="isCompactRowTab"
                  class="select-mode-toggle"
                  :class="{ 'is-on': compactSelectMode }"
                  type="button"
                  :aria-pressed="compactSelectMode"
                  @click="toggleCompactSelectMode"
                >
                  {{ compactSelectMode ? '完成' : '选择' }}
                </button>

                <!-- 当前生效条件（plans/042 A4）：常驻可单条删除，不必展开筛选面板 -->
                <ActiveFilterChips
                  v-if="activeFilterChips.length"
                  class="toolbar-filter-chips"
                  :chips="activeFilterChips"
                  @remove="removeFilterCondition"
                  @clear="clearAllFilters"
                />

                <!-- 分布 chips：常驻筛选行内联（2026-11-12）。
                     原来它 width:100% + order:5 独占第二行 —— 为了 4 个 chip 多花
                     38px 的首屏高度（第一行数据从 275 → 237）。标签也不再写死
                     「状态分布」：users/points 分的是 role、news/products 分的是
                     category，写「状态」会让人以为自己看错了列。 -->
                <section v-if="hasStatusBreakdown" class="collection-overview">
                  <span class="collection-overview-label">{{ statusBreakdownLabel }}</span>
                  <div class="collection-chips">
                    <button
                      v-for="chip in statusBreakdownForCurrentTab"
                      :key="chip.value || 'all'"
                      type="button"
                      class="collection-chip"
                      :class="[`tone-${chip.tone}`, { 'is-active': chip.active }]"
                      :aria-pressed="chip.active"
                      :title="chip.title || chip.label"
                      @click="applyCollectionStatusFilter(chip.value)"
                    >
                      <span class="collection-chip-label">{{ chip.label }}</span>
                      <span class="collection-chip-count">{{ chip.count }}</span>
                    </button>
                  </div>
                  <!-- 「当前筛选 N 条」与「全部 N」是同一个数字，只在有未归类状态时
                       才补一句（否则这行右侧永远是重复信息）。 -->
                  <span v-if="statusResidualCount" class="collection-overview-hint">
                    另有 {{ statusResidualCount }} 条未归类
                  </span>
                </section>

                <!-- 低频操作收进 ⋯（plans/042 A2）：列配置与命令面板都不是每屏必用，
                     常驻会让「新增」被挤到一堆同级按钮里 -->
                <div v-if="!isCompactRowTab" class="filter-row-tools">
                  <RowActionMenu
                    :items="toolbarMenuItems"
                    title="更多表格操作"
                    @open="openRowMenu"
                  />
                </div>

                <!-- 右侧动作组：原 toolbar-primary 的「新增 / 导出」并入本行（C 批 -87px） -->
                <div class="toolbar-actions">
                  <BohButton
                    v-if="!isModerationTab && canCreateCurrentTab"
                    variant="primary"
                    @click="handleAdminCreate()"
                  >
                    <Plus :size="16" />
                    新增
                  </BohButton>
                  <ExportMenu
                    v-if="!isCompactRowTab"
                    :items="exportMenuItems"
                    :loading="isExportingAll"
                    @open="openRowMenu"
                  />
                </div>

                <div v-if="showFilterBar" class="filter-bar">
                  <button
                    class="clear-filters-btn"
                    type="button"
                    @click="showAdvancedFilterPanel = !showAdvancedFilterPanel"
                  >
                    高级筛选
                  </button>
                  <button class="clear-filters-btn" type="button" @click="saveCurrentFilterView">
                    保存视图
                  </button>
                  <div v-if="showStatusSelect" class="filter-select">
                    <select v-model="statusFilter" @change="handleFilterChange">
                      <option value="">全部状态</option>
                      <option
                        v-for="option in statusFilterOptions"
                        :key="String(option.value)"
                        :value="option.value"
                      >
                        {{ option.label }}
                      </option>
                    </select>
                  </div>
                  <div
                    v-if="currentDateFilterField"
                    class="date-quick-filter"
                    role="group"
                    aria-label="日期快捷筛选"
                  >
                    <button
                      v-for="range in DATE_QUICK_RANGES"
                      :key="range.id"
                      type="button"
                      class="date-quick-btn"
                      :class="{ 'is-active': activeDateQuickRange === range.id }"
                      :title="describeDateQuickRange(range.id)"
                      @click="applyDateQuickRange(range.id)"
                    >
                      {{ range.label }}
                    </button>
                  </div>
                  <div v-if="currentDateFilterField" class="date-filter">
                    <GlassDateField
                      v-model="dateFromFilter"
                      mode="date"
                      placeholder="开始日期"
                      title="开始日期"
                      aria-label="开始日期"
                      @change="handleFilterChange"
                    />
                    <span>至</span>
                    <GlassDateField
                      v-model="dateToFilter"
                      mode="date"
                      placeholder="结束日期"
                      title="结束日期"
                      aria-label="结束日期"
                      @change="handleFilterChange"
                    />
                  </div>
                  <button
                    v-if="hasActiveFilters"
                    class="clear-filters-btn"
                    type="button"
                    @click="clearAllFilters"
                  >
                    清空筛选
                  </button>
                </div>
              </div>

              <div v-if="showAdvancedFilterPanel" class="editor-panel">
                <div class="advanced-filter-head">
                  <strong>高级筛选</strong>
                  <button class="btn btn-secondary" type="button" @click="addAdvancedFilterRule">
                    添加条件
                  </button>
                </div>
                <div v-if="currentSavedViews.length" class="saved-view-list">
                  <button
                    v-for="view in currentSavedViews"
                    :key="view.id"
                    type="button"
                    class="saved-view-chip"
                    @click="applySavedFilterView(view)"
                  >
                    {{ view.name }}
                    <span @click.stop="removeSavedFilterView(view.id)">×</span>
                  </button>
                </div>
                <div v-for="rule in advancedFilterRules" :key="rule.id" class="advanced-filter-row">
                  <select v-model="rule.field" class="form-select">
                    <option v-for="col in currentColumns" :key="col.key" :value="col.key">
                      {{ col.label }}
                    </option>
                  </select>
                  <select v-model="rule.operator" class="form-select">
                    <option
                      v-for="operator in ADVANCED_OPERATOR_OPTIONS"
                      :key="operator"
                      :value="operator"
                    >
                      {{ ADVANCED_OPERATOR_LABELS[operator] }}
                    </option>
                  </select>
                  <input
                    v-model="rule.value"
                    class="form-input"
                    type="text"
                    placeholder="筛选值"
                    @keydown.enter.prevent="handleFilterChange"
                  />
                  <button
                    class="btn btn-secondary"
                    type="button"
                    @click="removeAdvancedFilterRule(rule.id)"
                  >
                    删除
                  </button>
                </div>
                <div class="panel-actions">
                  <BohButton variant="primary" @click="handleFilterChange"> 应用筛选 </BohButton>
                </div>
              </div>

              <!-- 数据表格区域 -->
              <div class="data-content" :data-density="density">
                <!-- 批量结果面板（plans/027 E6.3）：原子语义下成功/整败两态 -->
                <BatchJobResult
                  v-if="batchJobResult"
                  :deleted="batchJobResult.deleted"
                  :failed="batchJobResult.failed"
                  :error="batchJobResult.error"
                  @retry="batchDeleteAll"
                />

                <!-- 浮动批量操作条：选中后出现，替代常驻的批量按钮组 -->
                <div
                  v-if="selectedItems.length > 0 || selectAllResultsMode"
                  class="bulk-bar"
                  role="status"
                >
                  <span class="bulk-count"
                    >已选
                    <strong>{{
                      selectAllResultsMode ? totalRecordCount : selectedItems.length
                    }}</strong>
                    项<span v-if="selectAllResultsMode">（按当前筛选，服务端执行）</span
                    ><span
                      v-else-if="
                        selectedItems.length === paginatedData.length &&
                        totalRecordCount > selectedItems.length
                      "
                      >（本页）</span
                    ></span
                  >
                  <div class="bulk-actions">
                    <button
                      v-if="
                        !selectAllResultsMode &&
                        canBatchDeleteAll &&
                        totalRecordCount > paginatedData.length
                      "
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="enterSelectAllScope"
                    >
                      全选全部（{{ totalRecordCount }} 条）
                    </button>
                    <button
                      v-if="!selectAllResultsMode && editableFields.length && canEditCurrentTab"
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="showBatchEditPanel = !showBatchEditPanel"
                    >
                      批量编辑
                    </button>
                    <button
                      v-if="!isModerationTab && canDeleteCurrentTab && !isProfileDerivedTab"
                      type="button"
                      class="btn btn-danger btn-sm"
                      @click="onBulkDeleteClick"
                    >
                      删除
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="clearAllSelection"
                    >
                      清除
                    </button>
                  </div>
                </div>

                <div v-if="showColumnPanel" class="editor-panel column-panel">
                  <div class="advanced-filter-head">
                    <strong>列配置</strong>
                    <button class="btn btn-secondary" type="button" @click="resetColumnSettings">
                      恢复默认
                    </button>
                  </div>
                  <div class="column-config-list">
                    <div v-for="col in currentColumns" :key="col.key" class="column-config-item">
                      <label>
                        <input
                          type="checkbox"
                          :checked="visibleCurrentColumns.some((item) => item.key === col.key)"
                          @change="setColumnVisible(col.key, $event.target.checked)"
                        />
                        <span>{{ col.label }}</span>
                      </label>
                      <div class="column-move-actions">
                        <button type="button" @click="moveColumn(col.key, -1)">上移</button>
                        <button type="button" @click="moveColumn(col.key, 1)">下移</button>
                      </div>
                    </div>
                  </div>
                </div>

                <div v-if="showBatchEditPanel" class="editor-panel">
                  <div class="advanced-filter-head">
                    <strong>批量编辑预览</strong>
                    <span>已选 {{ selectedItems.length }} 条记录</span>
                  </div>
                  <div class="panel-inline-form">
                    <select v-model="batchEditState.fieldKey" class="form-select">
                      <option value="">选择字段</option>
                      <option v-for="field in editableFields" :key="field.key" :value="field.key">
                        {{ field.label }}
                      </option>
                    </select>
                    <select
                      v-if="getFieldByKey(batchEditState.fieldKey)?.type === 'select'"
                      v-model="batchEditState.value"
                      class="form-select"
                    >
                      <option
                        v-for="opt in getFieldByKey(batchEditState.fieldKey)?.options || []"
                        :key="String(opt.value)"
                        :value="opt.value"
                      >
                        {{ opt.label }}
                      </option>
                    </select>
                    <input
                      v-else
                      v-model="batchEditState.value"
                      class="form-input"
                      type="text"
                      placeholder="新值"
                    />
                    <BohButton variant="primary" @click="applyBatchEdit"> 预览并执行 </BohButton>
                  </div>
                </div>

                <!-- 引用面板：一条记录的所有关联入口 -->
                <div v-if="showRelatedPanel && relatedPanelItem" class="editor-panel related-panel">
                  <div class="advanced-filter-head">
                    <strong>关联记录</strong>
                    <button class="btn btn-secondary" type="button" @click="closeRelatedPanel">
                      关闭
                    </button>
                  </div>
                  <div class="related-list">
                    <button
                      v-for="r in relatedJumpsForItem(relatedPanelItem)"
                      :key="`${r.tabId}-${r.search}`"
                      type="button"
                      class="related-item"
                      @click="
                        jumpToRelatedRecord({ tabId: r.tabId, search: r.search }, relatedPanelItem)
                      "
                    >
                      <span class="related-item-label">{{ r.field }}</span>
                      <span class="related-item-target">{{ r.tabLabel }}</span>
                      <span class="related-item-search">{{ r.search }}</span>
                    </button>
                    <p
                      v-if="!relatedJumpsForItem(relatedPanelItem).length"
                      class="panel-empty-text"
                    >
                      暂无关联
                    </p>
                  </div>
                </div>

                <div v-if="showChangeLogPanel" class="editor-panel">
                  <div class="advanced-filter-head">
                    <strong>变更日志</strong>
                    <span>最近 {{ currentChangeLogEntries.length }} 条</span>
                  </div>
                  <div class="change-log-list">
                    <div
                      v-for="entry in currentChangeLogEntries"
                      :key="entry.id"
                      class="change-log-item"
                    >
                      <strong>{{ entry.action }} · {{ entry.recordId || '-' }}</strong>
                      <span>{{ formatDateTime(entry.createdAt) }} · {{ entry.operator }}</span>
                    </div>
                    <p v-if="!currentChangeLogEntries.length" class="panel-empty-text">
                      暂无本地变更日志
                    </p>
                  </div>
                </div>

                <!-- 最近删除（本机快照）：物理删除后的唯一找回入口，说明见 script 里的注释 -->
                <div v-if="showDeletedSnapshotsPanel" class="editor-panel">
                  <div class="advanced-filter-head">
                    <strong>最近删除</strong>
                    <span
                      >本机保留 {{ deletedSnapshots.length }} /
                      {{ DELETED_SNAPSHOT_LIMIT }} 条</span
                    >
                  </div>
                  <div class="change-log-list">
                    <div v-for="entry in deletedSnapshots" :key="entry.key" class="change-log-item">
                      <strong>
                        {{ entry.tabLabel || entry.table }} ·
                        {{
                          entry.snapshot?.title || entry.snapshot?.username || entry.snapshot?.id
                        }}
                      </strong>
                      <span>{{ formatDateTime(entry.deletedAt) }}</span>
                      <div class="change-log-item-actions">
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          @click="restoreDeletedSnapshot(entry)"
                        >
                          恢复
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          @click="removeDeletedSnapshot(entry)"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                    <p v-if="!deletedSnapshots.length" class="panel-empty-text">最近没有删除记录</p>
                  </div>
                  <button
                    v-if="deletedSnapshots.length"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="clearDeletedSnapshots"
                  >
                    清空最近删除
                  </button>
                </div>

                <div v-if="isLotteryOpsTab" class="lottery-scheduler-panel">
                  <div
                    class="lottery-scheduler-card"
                    v-for="item in lotterySchedulerCards"
                    :key="item.label"
                    :class="`tone-${item.tone}`"
                  >
                    <span>{{ item.label }}</span>
                    <strong>{{ lotterySchedulerStatusLoading ? '加载中' : item.value }}</strong>
                  </div>
                </div>

                <!-- 加载状态 -->
                <div v-if="isLoading" class="dm-table-skeleton" aria-hidden="true">
                  <div class="dm-skeleton-table-head">
                    <span class="dm-skeleton-block dm-check-skeleton"></span>
                    <span
                      v-for="item in 5"
                      :key="`dm-head-loading-${item}`"
                      class="dm-skeleton-block dm-head-cell-skeleton"
                    ></span>
                    <span class="dm-skeleton-block dm-action-cell-skeleton"></span>
                  </div>
                  <div
                    v-for="row in 8"
                    :key="`dm-row-loading-${row}`"
                    class="dm-skeleton-table-row"
                  >
                    <span class="dm-skeleton-block dm-check-skeleton"></span>
                    <span class="dm-skeleton-block dm-cell-skeleton title"></span>
                    <span class="dm-skeleton-block dm-cell-skeleton"></span>
                    <span class="dm-skeleton-block dm-cell-skeleton short"></span>
                    <span class="dm-skeleton-block dm-cell-skeleton badge"></span>
                    <span class="dm-skeleton-block dm-cell-skeleton"></span>
                    <span class="dm-skeleton-block dm-action-cell-skeleton"></span>
                  </div>
                </div>

                <!-- 空状态：无数据 / 筛选无结果 / 搜索无结果 三分支（plans/027 S3） -->
                <div v-else-if="emptyState" class="empty-state" :data-empty-kind="emptyState.kind">
                  <div class="empty-icon">📭</div>
                  <h3>{{ emptyState.title }}</h3>
                  <p>{{ emptyState.description }}</p>

                  <!-- 已生效条件：可单条移除（plans/042 A4 / C4），不再只是一行摘要文字 -->
                  <ActiveFilterChips
                    v-if="emptyState.showClear && activeFilterChips.length"
                    class="empty-state-chips"
                    :chips="activeFilterChips"
                    @remove="removeFilterCondition"
                    @clear="clearAllFilters"
                  />

                  <div class="empty-state-actions">
                    <BohButton
                      v-for="action in emptyState.actions"
                      :key="action.id"
                      :variant="action.tone === 'primary' ? 'primary' : 'secondary'"
                      @click="runEmptyStateAction(action.id)"
                    >
                      <Plus v-if="action.id === EMPTY_ACTIONS.CREATE" :size="16" />
                      {{ action.label }}
                    </BohButton>
                  </div>
                </div>

                <!-- 官方事实速记：一句话自动归类入库（2026-10-16）；
                     2026-10-18 升级：批量模式（textarea 逐行入库）+ JSONL 知识库导入入口 -->
                <div
                  v-if="currentTab === 'coreMemories' && canCreateCurrentTab"
                  class="quick-fact-bar"
                >
                  <textarea
                    v-if="quickFactBatchMode"
                    v-model="quickFactText"
                    class="quick-fact-input quick-fact-textarea"
                    rows="4"
                    placeholder="批量模式：每行一条事实，回车（或点「添加」）逐行自动归类入库&#10;如：「人物：小牛 是技术担当，运营苦力怕服务器」"
                    aria-label="批量速记官方事实"
                    :disabled="quickFactSaving"
                    @keydown.enter.exact.prevent="handleQuickAddFact"
                  ></textarea>
                  <input
                    v-else
                    v-model="quickFactText"
                    type="text"
                    class="quick-fact-input"
                    placeholder="速记一条事实，回车自动归类入库：如「人物：小牛 是技术担当，运营苦力怕服务器」"
                    aria-label="速记官方事实"
                    :disabled="quickFactSaving"
                    @keydown.enter.prevent="handleQuickAddFact"
                  />
                  <button
                    type="button"
                    class="btn quick-fact-btn"
                    :title="quickFactBatchMode ? '切回单条输入' : '切换为多行批量输入'"
                    :disabled="quickFactSaving"
                    @click="toggleQuickFactBatchMode"
                  >
                    {{ quickFactBatchMode ? '单条' : '批量' }}
                  </button>
                  <button
                    type="button"
                    class="btn quick-fact-btn"
                    :disabled="quickFactSaving"
                    @click="kbImportOpen = !kbImportOpen"
                  >
                    {{ kbImportOpen ? '收起导入' : '导入 JSONL' }}
                  </button>
                  <BohButton
                    variant="primary"
                    class="quick-fact-btn"
                    :disabled="quickFactSaving || !quickFactText.trim()"
                    @click="handleQuickAddFact"
                  >
                    {{ quickFactSaving ? '入库中…' : '添加' }}
                  </BohButton>
                </div>

                <!-- JSONL 知识库导入面板（boh_ai_knowledge_bases + 向量切片即时入库）。
                     走 EF import_knowledge_base 的管理员 JWT 通道，密钥不进前端。 -->
                <div
                  v-if="currentTab === 'coreMemories' && canCreateCurrentTab && kbImportOpen"
                  class="kb-import-panel"
                >
                  <div class="kb-import-row">
                    <input
                      v-model="kbImportSlug"
                      type="text"
                      class="kb-import-field"
                      placeholder="知识库 slug（同 slug 重复导入会按切片覆盖更新）"
                      aria-label="知识库 slug"
                    />
                    <input
                      v-model="kbImportTitle"
                      type="text"
                      class="kb-import-field"
                      placeholder="知识库名称（留空则取首个切片的 title）"
                      aria-label="知识库名称"
                    />
                    <label class="btn kb-import-file-btn">
                      选择 .jsonl 文件
                      <input type="file" accept=".jsonl,.txt" @change="handleKbImportFile" />
                    </label>
                  </div>
                  <textarea
                    v-model="kbImportJsonl"
                    class="kb-import-jsonl"
                    rows="6"
                    placeholder='或直接粘贴 JSONL：每行一个 JSON，content 必填，其余选填 ——&#10;{ "content": "这块内容会被向量化检索", "title": "切片标题", "keywords": ["关键词"] }'
                    aria-label="JSONL 内容"
                    :disabled="kbImporting"
                  ></textarea>
                  <div class="kb-import-actions">
                    <span class="kb-import-hint">{{ kbImportHint }}</span>
                    <BohButton
                      variant="primary"
                      :disabled="kbImporting || !kbImportJsonl.trim()"
                      @click="handleKbImport"
                    >
                      {{ kbImporting ? '导入并向量化中…' : '导入知识库' }}
                    </BohButton>
                  </div>
                </div>

                <!-- 论坛事实卡：摄取进度 + 手动补扫存量（2026-10-18）。
                     每轮经 EF boh-ai-forum-memory（管理员 JWT 通道，110s 预算 ≤12 帖），
                     面板侧循环直到追平；失败帖不写账本，下一轮自动重试。 -->
                <div
                  v-if="currentTab === 'forumMemories' && canEditCurrentTab"
                  class="quick-fact-bar fm-catchup-bar"
                >
                  <span class="kb-import-hint fm-catchup-hint">{{
                    fmCatchupLog ||
                    `摄取进度：已扫 ${fmIngestProgress.scanned} / ${fmIngestProgress.total} 个公开帖，待补 ${fmIngestProgress.remaining}`
                  }}</span>
                  <button
                    type="button"
                    class="btn"
                    :disabled="fmCatchupRunning || fmIngestProgress.remaining <= 0"
                    :title="
                      fmCatchupRunning
                        ? '正在逐轮补扫'
                        : '循环调用摄取任务，把所有未扫的公开帖追平到当前'
                    "
                    @click="handleForumMemoryCatchup"
                  >
                    {{ fmCatchupRunning ? `补扫中（第 ${fmCatchupRound} 轮）…` : '补扫存量' }}
                  </button>
                  <button
                    v-if="fmCatchupRunning"
                    type="button"
                    class="btn"
                    @click="fmCatchupStop = true"
                  >
                    停止
                  </button>
                </div>

                <!-- 移动端卡片。emptyState 时与空状态互斥（同 DashboardSheet
                     的 v-if 修法）：否则空状态 + 12 张卡片同屏。 -->
                <div
                  v-if="!emptyState && (isCompactRowTab || isMobileView)"
                  class="mobile-card-list"
                >
                  <!-- 竖屏紧凑行（plans/050 §6 草图口径）：用户 / 订单与礼物。
                       一行一条、平时无勾选无行内按钮；点整行进详情，
                       封禁/禁言收进详情页「操作」段。 -->
                  <template v-if="isCompactRowTab">
                    <div class="mobile-row-card">
                      <div
                        v-for="item in paginatedData"
                        :key="item.id || getRowIdentity(item)"
                        class="mobile-row"
                        :class="{
                          selected: isSelected(item),
                          'is-select-mode': compactSelectMode,
                          'row-flash': flashRowId === String(item?.id),
                        }"
                        role="button"
                        tabindex="0"
                        @click="onCompactRowClick(item)"
                        @keydown.enter.prevent="onCompactRowClick(item)"
                      >
                        <label v-if="compactSelectMode" class="checkbox-wrapper" @click.stop>
                          <input
                            type="checkbox"
                            :checked="isSelected(item)"
                            @click="onRowCheckboxChange(item, $event)"
                          />
                          <span class="checkmark"></span>
                        </label>
                        <span class="mobile-row-main">
                          <span class="mobile-row-title">{{ getCardTitle(item) }}</span>
                          <span class="mobile-row-meta">{{ compactRowMeta(item) }}</span>
                        </span>
                        <span
                          v-if="compactRowTag(item)"
                          class="mobile-row-tag"
                          :class="`is-${compactRowTag(item).tone}`"
                        >
                          {{ compactRowTag(item).label }}
                        </span>
                      </div>
                    </div>
                  </template>
                  <template v-else>
                    <div
                      v-for="item in paginatedData"
                      :key="item.id || getRowIdentity(item)"
                      class="mobile-card"
                      :class="{
                        selected: isSelected(item),
                        anomaly: isAnomalyRow(item),
                        'row-flash': flashRowId === String(item?.id),
                      }"
                    >
                      <div class="mobile-card-header">
                        <label class="checkbox-wrapper">
                          <input
                            type="checkbox"
                            :checked="isSelected(item)"
                            @click="onRowCheckboxChange(item, $event)"
                          />
                          <span class="checkmark"></span>
                        </label>
                        <div class="mobile-card-title">{{ getCardTitle(item) }}</div>
                      </div>
                      <div class="mobile-card-body">
                        <div
                          v-for="col in mobileCardFields(item)"
                          :key="col.key"
                          class="mobile-card-field"
                        >
                          <span class="mobile-card-label">{{ col.label }}</span>
                          <span class="mobile-card-value">{{
                            formatCardFieldValue(item, col)
                          }}</span>
                        </div>
                      </div>
                      <div class="mobile-card-actions">
                        <button
                          v-for="act in getRowActionModel(item).primary"
                          :key="act.id"
                          type="button"
                          :class="[
                            'review-btn',
                            act.tone,
                            { 'is-quiet': !isModerationTab && !isLotteryOpsTab },
                          ]"
                          :disabled="act.disabled"
                          :title="act.title"
                          @click="act.run"
                        >
                          {{ act.label }}
                        </button>
                        <button
                          v-if="canEditCurrentTab"
                          type="button"
                          class="mobile-action-btn edit"
                          @click="openEditModal(item)"
                          aria-label="编辑"
                        >
                          <Pencil :size="16" />
                        </button>
                        <RowActionMenu :items="getRowActionModel(item).menu" @open="openRowMenu" />
                      </div>
                    </div>
                  </template>
                </div>

                <div
                  v-if="(isMobileView || isCompactRowTab) && totalRecordCount > 0"
                  class="mobile-data-pagination"
                >
                  <span class="g-sheet-foot-text">
                    显示 {{ (currentPage - 1) * pageSize + 1 }} -
                    {{ Math.min(currentPage * pageSize, rankedRowLimit) }} 条 / 共
                    {{ totalRecordCount }} 条
                    <template v-if="rankedRowLimit < totalRecordCount">
                      （仅前 {{ rankedRowLimit }} 条参与相关度排序）
                    </template>
                  </span>
                  <div class="mobile-pagination-controls">
                    <label class="mobile-page-size">
                      每页
                      <select v-model="pageSize" aria-label="每页条数">
                        <option :value="10">10</option>
                        <option :value="20">20</option>
                        <option :value="50">50</option>
                        <option :value="100">100</option>
                      </select>
                      条
                    </label>
                    <DashboardPagination
                      v-model="currentPage"
                      :total="rankedRowLimit"
                      :page-size="pageSize"
                    />
                  </div>
                </div>

                <!-- 数据表格（plans/027 C 批 -71px：g-sheet-head 的重复标题与
                     密度/视图/每页条数移到表脚 #pagination，head 整行不再渲染） -->
                <DashboardSheet
                  v-if="!isMobileView && !emptyState && !isCompactRowTab"
                  style="position: relative"
                >
                  <template #pagination>
                    <div class="g-sheet-foot-tools">
                      <div class="density-toggle" role="group" aria-label="表格密度">
                        <button
                          type="button"
                          :class="{ 'is-active': density === 'compact' }"
                          :aria-pressed="density === 'compact'"
                          title="紧凑密度"
                          @click="setDensity('compact')"
                        >
                          紧凑
                        </button>
                        <button
                          type="button"
                          :class="{ 'is-active': density === 'standard' }"
                          :aria-pressed="density === 'standard'"
                          title="标准密度"
                          @click="setDensity('standard')"
                        >
                          标准
                        </button>
                        <button
                          type="button"
                          :class="{ 'is-active': density === 'comfortable' }"
                          :aria-pressed="density === 'comfortable'"
                          title="舒适密度"
                          @click="setDensity('comfortable')"
                        >
                          舒适
                        </button>
                      </div>
                      <div
                        v-if="availableViewModes.length > 1"
                        class="view-mode-toggle"
                        role="tablist"
                        aria-label="视图模式"
                      >
                        <button
                          v-for="mode in availableViewModes"
                          :key="mode"
                          type="button"
                          :class="{ 'is-active': viewMode === mode }"
                          :aria-pressed="viewMode === mode"
                          @click="setViewMode(mode)"
                        >
                          {{ VIEW_MODE_LABELS[mode] }}
                        </button>
                      </div>
                      <select
                        v-model="pageSize"
                        class="g-select"
                        style="
                          height: 32px;
                          width: auto;
                          padding: 0 calc(var(--spacing) * 3);
                          font-size: 0.78rem;
                        "
                        aria-label="每页条数"
                      >
                        <option :value="10">10 条/页</option>
                        <option :value="20">20 条/页</option>
                        <option :value="50">50 条/页</option>
                        <option :value="100">100 条/页</option>
                      </select>
                    </div>
                    <span v-if="totalRecordCount > 0" class="g-sheet-foot-text">
                      显示 {{ (currentPage - 1) * pageSize + 1 }} -
                      {{ Math.min(currentPage * pageSize, rankedRowLimit) }} 条 / 共
                      {{ totalRecordCount }} 条
                      <template v-if="rankedRowLimit < totalRecordCount">
                        （仅前 {{ rankedRowLimit }} 条参与相关度排序）
                      </template>
                    </span>
                    <DashboardPagination
                      v-if="totalRecordCount > 0"
                      v-model="currentPage"
                      :total="rankedRowLimit"
                      :page-size="pageSize"
                    />
                  </template>

                  <div v-if="isFilterLoading" class="filter-loading-overlay">
                    <div class="filter-loading-shimmer"></div>
                  </div>

                  <!-- 卡片视图 -->
                  <div v-if="isCardViewActive" class="lottery-card-grid">
                    <article
                      v-for="item in paginatedData"
                      :key="item.id || getRowIdentity(item)"
                      class="lottery-card"
                      :class="{
                        selected: isSelected(item),
                        anomaly: isAnomalyRow(item),
                        'is-clickable': Boolean(currentCardViewConfig.clickToEdit),
                      }"
                      :role="currentCardViewConfig.clickToEdit ? 'button' : null"
                      :tabindex="currentCardViewConfig.clickToEdit ? 0 : null"
                      :aria-label="
                        currentCardViewConfig.clickToEdit ? `编辑 ${getCardTitle(item)}` : null
                      "
                      @click="handleCardClick(item)"
                      @keydown.enter.prevent="handleCardClick(item)"
                      @keydown.space.prevent="handleCardClick(item)"
                    >
                      <div
                        v-if="currentCardViewConfig.imageKey"
                        class="lottery-card-cover"
                        :class="{
                          'is-placeholder':
                            !item[currentCardViewConfig.imageKey] ||
                            isCardImageBroken(item, currentCardViewConfig),
                        }"
                      >
                        <img
                          v-if="
                            item[currentCardViewConfig.imageKey] &&
                            !isCardImageBroken(item, currentCardViewConfig)
                          "
                          :src="resolveDbImageUrl(item[currentCardViewConfig.imageKey])"
                          :alt="item[currentCardViewConfig.titleKey]"
                          loading="lazy"
                          @error="onCardImageError(item, currentCardViewConfig)"
                        />
                        <span v-else class="lottery-card-cover-icon">{{
                          currentCardViewConfig.placeholderIcon || '📦'
                        }}</span>
                        <span
                          v-if="getCardStatusMeta(item, currentCardViewConfig)"
                          class="lottery-card-status"
                          :class="`tone-${getCardStatusMeta(item, currentCardViewConfig).tone}`"
                        >
                          {{ getCardStatusMeta(item, currentCardViewConfig).label }}
                        </span>
                      </div>
                      <div class="lottery-card-body">
                        <div class="lottery-card-title-row">
                          <h4
                            class="lottery-card-title"
                            :title="item[currentCardViewConfig.titleKey]"
                          >
                            {{ item[currentCardViewConfig.titleKey] || '未命名' }}
                          </h4>
                          <label class="checkbox-wrapper lottery-card-check" @click.stop>
                            <input
                              type="checkbox"
                              :checked="isSelected(item)"
                              :aria-label="`选择 ${item[currentCardViewConfig.titleKey] || '记录'}`"
                              @click="onRowCheckboxChange(item, $event)"
                            />
                            <span class="checkmark"></span>
                          </label>
                        </div>
                        <div
                          v-if="
                            currentCardViewConfig.subtitleKey &&
                            formatCardSubtitle(item, currentCardViewConfig)
                          "
                          class="lottery-card-prize"
                        >
                          <span
                            v-if="currentCardViewConfig.subtitleLabel"
                            class="lottery-card-prize-label"
                            >{{ currentCardViewConfig.subtitleLabel }}</span
                          >
                          <span class="lottery-card-prize-value">{{
                            formatCardSubtitle(item, currentCardViewConfig)
                          }}</span>
                        </div>
                        <p
                          v-if="
                            currentCardViewConfig.bodyKey && item[currentCardViewConfig.bodyKey]
                          "
                          class="lottery-card-preview"
                          :title="item[currentCardViewConfig.bodyKey]"
                        >
                          {{ item[currentCardViewConfig.bodyKey] }}
                        </p>
                        <div v-if="currentCardViewConfig.stats?.length" class="lottery-card-stats">
                          <div
                            v-for="stat in currentCardViewConfig.stats"
                            :key="stat.key"
                            class="lottery-card-stat"
                          >
                            <span class="lottery-card-stat-label">{{ stat.label }}</span>
                            <span class="lottery-card-stat-value">{{
                              formatCardStatValue(item, stat)
                            }}</span>
                          </div>
                        </div>
                        <div v-if="currentCardViewConfig.meta?.length" class="lottery-card-meta">
                          <template v-for="meta in currentCardViewConfig.meta" :key="meta.key">
                            <div
                              v-if="item[meta.key] != null && item[meta.key] !== ''"
                              class="lottery-card-meta-row"
                            >
                              <span class="lottery-card-meta-label">{{ meta.label }}</span>
                              <span class="lottery-card-meta-value">{{
                                formatCardMetaValue(item, meta)
                              }}</span>
                              <button
                                v-if="meta.copyable"
                                type="button"
                                class="card-copy-btn"
                                :class="{ copied: isCardFieldCopied(meta, item) }"
                                @click.stop="copyCardField(item, meta)"
                                :title="isCardFieldCopied(meta, item) ? '已复制' : '一键复制'"
                                aria-label="复制"
                              >
                                <Copy v-if="!isCardFieldCopied(meta, item)" :size="12" />
                                <Check v-else :size="12" />
                              </button>
                            </div>
                          </template>
                        </div>
                      </div>
                      <div class="lottery-card-actions" @click.stop>
                        <button
                          v-if="currentTab === 'lotteries' && item.status === 'open'"
                          class="review-btn approve"
                          :disabled="isLotteryActionPending(item.id)"
                          @click="drawLotteryNow(item)"
                          title="立即随机开奖"
                        >
                          开奖
                        </button>
                        <button
                          v-if="
                            currentTab === 'lotteries' &&
                            item.status === 'drawn' &&
                            item.pity_mode === 'none'
                          "
                          class="review-btn approve"
                          :disabled="isLotteryActionPending(item.id)"
                          @click="redrawLottery(item)"
                          title="保留历史记录并重新随机开奖"
                        >
                          重抽
                        </button>
                        <button
                          v-if="currentTab === 'lotteries'"
                          class="review-btn approve"
                          @click="viewLotteryFulfillments(item)"
                          title="按中奖人处理联系、发货和替补"
                        >
                          履约
                        </button>
                        <button
                          v-if="currentTab === 'lotteries'"
                          class="review-btn approve"
                          @click="viewLotteryEntries(item)"
                          title="查看本次抽奖报名名单"
                        >
                          名单
                        </button>
                        <button
                          v-if="currentTab === 'lotteries'"
                          class="review-btn approve"
                          @click="viewLotteryDrawLogs(item)"
                          title="查看本次抽奖开奖日志"
                        >
                          日志
                        </button>
                        <button
                          v-if="currentTab === 'lotteries' && item.status !== 'closed'"
                          class="review-btn reject"
                          :disabled="isLotteryActionPending(item.id)"
                          @click="closeLottery(item)"
                          title="关闭该抽奖"
                        >
                          关闭
                        </button>
                        <button
                          v-if="canEditCurrentTab"
                          class="icon-btn edit"
                          @click="openRecordDetail(item)"
                          title="在详情中编辑"
                          aria-label="在详情中编辑"
                        >
                          <Pencil :size="15" />
                        </button>
                        <button
                          v-if="canDeleteCurrentTab && !isProfileDerivedTab"
                          class="icon-btn delete"
                          @click="deleteItem(item)"
                          title="删除"
                          aria-label="删除"
                        >
                          <Trash2 :size="15" />
                        </button>
                      </div>
                    </article>
                  </div>

                  <!-- 看板视图（状态分列，config 驱动） -->
                  <div v-if="isKanbanViewActive" class="kanban-board">
                    <div
                      v-for="col in kanbanViewConfig.columns"
                      :key="String(col.value)"
                      class="kanban-col"
                    >
                      <div class="kanban-col-head">
                        <span class="kanban-col-dot" :class="`tone-${col.tone}`"></span>
                        <span class="kanban-col-label">{{ col.label }}</span>
                        <span class="kanban-col-count">{{
                          kanbanItemsInCol(col.value).length
                        }}</span>
                      </div>
                      <div class="kanban-col-body">
                        <div
                          v-for="item in kanbanItemsInCol(col.value)"
                          :key="item.id || getRowIdentity(item)"
                          class="kanban-card"
                          role="button"
                          tabindex="0"
                          :aria-label="`查看 ${getCardTitle(item)}`"
                          @click="openEditModal(item)"
                          @keydown.enter.prevent="openEditModal(item)"
                          @keydown.space.prevent="openEditModal(item)"
                        >
                          <span class="kanban-card-title">{{ getCardTitle(item) }}</span>
                          <span class="kanban-card-sub">{{ kanbanCardSubtitle(item) }}</span>
                          <span v-if="isModerationTab" class="kanban-card-actions" @click.stop>
                            <button
                              v-if="!isRejectedModerationRecord(item)"
                              type="button"
                              class="kanban-mini-btn approve"
                              :disabled="isModerationActionPending(item.id)"
                              @click="approveModerationItem(item)"
                            >
                              通过
                            </button>
                            <button
                              v-if="!isRejectedModerationRecord(item)"
                              type="button"
                              class="kanban-mini-btn reject"
                              :disabled="isModerationActionPending(item.id)"
                              @click="rejectModerationItem(item)"
                            >
                              拒绝
                            </button>
                            <button
                              v-else
                              type="button"
                              class="kanban-mini-btn approve"
                              :disabled="isModerationActionPending(item.id)"
                              @click="approveModerationItem(item)"
                            >
                              恢复
                            </button>
                          </span>
                        </div>
                        <p v-if="kanbanItemsInCol(col.value).length === 0" class="kanban-col-empty">
                          空
                        </p>
                      </div>
                    </div>
                  </div>

                  <!-- 时间线视图（日志/流水，config 驱动） -->
                  <div v-if="isTimelineViewActive" class="timeline-view">
                    <div v-for="day in timelineDays" :key="day.label" class="timeline-day">
                      <div class="timeline-day-label">{{ day.label }}</div>
                      <div
                        v-for="item in day.items"
                        :key="item.id || getRowIdentity(item)"
                        class="timeline-item"
                        role="button"
                        tabindex="0"
                        :aria-label="`查看 ${timelineTitle(item)}`"
                        @click="openEditModal(item)"
                        @keydown.enter.prevent="openEditModal(item)"
                      >
                        <div class="timeline-item-head">
                          <span class="timeline-item-title">{{ timelineTitle(item) }}</span>
                          <span class="timeline-item-time">{{ timelineTimeText(item) }}</span>
                        </div>
                        <div v-if="timelineBody(item).length" class="timeline-item-body">
                          <span
                            v-for="f in timelineBody(item)"
                            :key="f.key"
                            class="timeline-item-field"
                          >
                            <strong>{{ f.label }}</strong
                            >{{ f.value }}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div
                    v-show="viewMode === 'table'"
                    class="g-sheet-table-scroll"
                    role="region"
                    aria-label="数据表格"
                    tabindex="0"
                  >
                    <table class="g-table-sheet">
                      <thead>
                        <tr>
                          <th class="checkbox-col">
                            <label class="checkbox-wrapper">
                              <input
                                type="checkbox"
                                :checked="isAllSelected"
                                :aria-label="selectAllResultsMode ? '取消全选所有结果' : '全选本页'"
                                :title="selectAllResultsMode ? '取消全选所有结果' : '全选本页'"
                                @change="toggleSelectAll"
                              />
                              <span class="checkmark"></span>
                            </label>
                          </th>
                          <th
                            v-for="col in visibleCurrentColumns"
                            :key="col.key"
                            :class="{ sortable: col.sortable }"
                            :tabindex="col.sortable ? 0 : -1"
                            :aria-sort="
                              col.sortable
                                ? sortKey === col.key
                                  ? sortOrder === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                                : null
                            "
                            @click="col.sortable && sortBy(col.key)"
                            @keydown.enter.prevent="col.sortable && sortBy(col.key)"
                            @keydown.space.prevent="col.sortable && sortBy(col.key)"
                          >
                            {{ col.label }}
                            <span v-if="sortKey === col.key" class="sort-indicator">
                              {{ sortOrder === 'asc' ? '↑' : '↓' }}
                            </span>
                          </th>
                          <th v-if="hasActionColumn" class="actions-col">操作</th>
                        </tr>
                      </thead>
                      <TransitionGroup name="row-fade" tag="tbody">
                        <tr
                          v-for="item in paginatedData"
                          :key="item.id || getRowIdentity(item)"
                          :class="{
                            selected: isSelected(item),
                            anomaly: isAnomalyRow(item),
                            'row-flash': flashRowId === String(item?.id),
                          }"
                        >
                          <td class="checkbox-col">
                            <label class="checkbox-wrapper">
                              <input
                                type="checkbox"
                                :checked="isSelected(item)"
                                @click="onRowCheckboxChange(item, $event)"
                              />
                              <span class="checkmark"></span>
                            </label>
                          </td>
                          <td v-for="col in visibleCurrentColumns" :key="col.key">
                            <template v-if="isInlineEditing(item, col)">
                              <div class="inline-edit-box">
                                <select
                                  v-if="getFieldByKey(col.key)?.type === 'select'"
                                  v-model="inlineEditState.value"
                                  class="inline-edit-input"
                                >
                                  <option
                                    v-for="opt in getFieldByKey(col.key)?.options || []"
                                    :key="String(opt.value)"
                                    :value="opt.value"
                                  >
                                    {{ opt.label }}
                                  </option>
                                </select>
                                <input
                                  v-else
                                  v-model="inlineEditState.value"
                                  class="inline-edit-input"
                                  :type="
                                    getFieldByKey(col.key)?.type === 'number'
                                      ? 'number'
                                      : getFieldByKey(col.key)?.type === 'date'
                                        ? 'date'
                                        : getFieldByKey(col.key)?.type === 'datetime'
                                          ? 'datetime-local'
                                          : 'text'
                                  "
                                  @keydown.enter.prevent="saveInlineEdit(item, col)"
                                  @keydown.esc.prevent="cancelInlineEdit"
                                  @keydown.tab.prevent="saveInlineEdit(item, col)"
                                />
                                <button
                                  type="button"
                                  class="inline-edit-action"
                                  :disabled="inlineEditState.saving"
                                  @click="saveInlineEdit(item, col)"
                                >
                                  保存
                                </button>
                                <button
                                  type="button"
                                  class="inline-edit-action"
                                  @click="cancelInlineEdit"
                                >
                                  取消
                                </button>
                              </div>
                            </template>
                            <template v-else-if="col.type === 'image'">
                              <div class="cell-image">
                                <img
                                  :src="resolveDbImageUrl(item[col.key])"
                                  :alt="item.title || 'Image'"
                                  loading="lazy"
                                />
                              </div>
                            </template>
                            <template v-else-if="col.type === 'badge'">
                              <span
                                class="cell-badge"
                                :class="
                                  col.key === 'is_banned' || col.key === 'is_muted'
                                    ? item[col.key] === true
                                      ? 'badge-danger'
                                      : 'badge-plain'
                                    : `badge-${getBadgeType(item[col.key])}`
                                "
                                :tabindex="isInlineEditable(col, item) ? 0 : -1"
                                role="button"
                                :aria-label="`编辑 ${col.label}`"
                                @dblclick="quickEditCell(item, col)"
                                @keydown.enter.prevent="quickEditCell(item, col)"
                                @keydown.space.prevent="quickEditCell(item, col)"
                              >
                                <!-- 布尔列（封禁/禁言）：为假时渲染「—」而不套灰胶囊。
                                     20 行连着的「否」灰胶囊是纯噪音，且和真值一样重；
                                     为真时保留红色实心 —— 那才是要一眼看到的。 -->
                                {{
                                  col.key === 'is_banned' || col.key === 'is_muted'
                                    ? item[col.key] === true
                                      ? '是'
                                      : '—'
                                    : item[col.key] || '-'
                                }}
                              </span>
                              <button
                                v-if="isCellEditable(col, item) && !isInlineEditing(item, col)"
                                type="button"
                                class="cell-edit-trigger"
                                tabindex="-1"
                                :aria-label="`编辑 ${col.label}`"
                                title="编辑"
                                @click="quickEditCell(item, col)"
                              >
                                <Pencil :size="12" />
                              </button>
                            </template>
                            <template v-else-if="col.type === 'tags'">
                              <div class="cell-tags">
                                <span
                                  v-for="tag in getTags(item[col.key])"
                                  :key="tag"
                                  class="tag"
                                  >{{ tag }}</span
                                >
                              </div>
                            </template>
                            <template v-else-if="col.type === 'price'">
                              <span
                                class="cell-price"
                                :tabindex="isInlineEditable(col, item) ? 0 : -1"
                                role="button"
                                :aria-label="`编辑 ${col.label}`"
                                @dblclick="quickEditCell(item, col)"
                                @keydown.enter.prevent="quickEditCell(item, col)"
                                @keydown.space.prevent="quickEditCell(item, col)"
                                >{{ item[col.key] || '-' }}</span
                              >
                              <button
                                v-if="isCellEditable(col, item) && !isInlineEditing(item, col)"
                                type="button"
                                class="cell-edit-trigger"
                                tabindex="-1"
                                :aria-label="`编辑 ${col.label}`"
                                title="编辑"
                                @click="quickEditCell(item, col)"
                              >
                                <Pencil :size="12" />
                              </button>
                            </template>
                            <template v-else-if="col.type === 'date'">
                              <span
                                class="cell-date"
                                :tabindex="isInlineEditable(col, item) ? 0 : -1"
                                role="button"
                                :aria-label="`编辑 ${col.label}`"
                                @dblclick="quickEditCell(item, col)"
                                @keydown.enter.prevent="quickEditCell(item, col)"
                                @keydown.space.prevent="quickEditCell(item, col)"
                                >{{ formatDate(item[col.key]) }}</span
                              >
                              <button
                                v-if="isCellEditable(col, item) && !isInlineEditing(item, col)"
                                type="button"
                                class="cell-edit-trigger"
                                tabindex="-1"
                                :aria-label="`编辑 ${col.label}`"
                                title="编辑"
                                @click="quickEditCell(item, col)"
                              >
                                <Pencil :size="12" />
                              </button>
                            </template>
                            <template v-else-if="col.type === 'datetime'">
                              <span
                                class="cell-date"
                                :tabindex="isInlineEditable(col, item) ? 0 : -1"
                                role="button"
                                :aria-label="`编辑 ${col.label}`"
                                @dblclick="quickEditCell(item, col)"
                                @keydown.enter.prevent="quickEditCell(item, col)"
                                @keydown.space.prevent="quickEditCell(item, col)"
                                >{{ formatDateTime(item[col.key]) }}</span
                              >
                              <button
                                v-if="isCellEditable(col, item) && !isInlineEditing(item, col)"
                                type="button"
                                class="cell-edit-trigger"
                                tabindex="-1"
                                :aria-label="`编辑 ${col.label}`"
                                title="编辑"
                                @click="quickEditCell(item, col)"
                              >
                                <Pencil :size="12" />
                              </button>
                            </template>
                            <template v-else-if="col.type === 'json'">
                              <span class="cell-json" :title="JSON.stringify(item[col.key])">
                                {{ getJsonPreview(item[col.key]) }}
                              </span>
                            </template>
                            <template v-else-if="col.multiline">
                              <span
                                class="cell-text-multiline"
                                :style="
                                  col.clampLines
                                    ? { '-webkit-line-clamp': String(col.clampLines) }
                                    : null
                                "
                                :title="item[col.key] || ''"
                                >{{ item[col.key] || '-' }}</span
                              >
                              <button
                                v-if="isCellEditable(col, item) && !isInlineEditing(item, col)"
                                type="button"
                                class="cell-edit-trigger"
                                tabindex="-1"
                                :aria-label="`编辑 ${col.label}`"
                                title="编辑"
                                @click="quickEditCell(item, col)"
                              >
                                <Pencil :size="12" />
                              </button>
                            </template>
                            <template v-else>
                              <button
                                v-if="getRelatedJump(col, item)"
                                type="button"
                                class="cell-link"
                                :title="`跳转到关联记录：${item[col.key]}`"
                                @click="jumpToRelatedRecord(getRelatedJump(col, item), item)"
                              >
                                <span
                                  v-html="highlightCellValue(item[col.key], col.maxLength)"
                                ></span>
                              </button>
                              <span
                                v-else
                                class="cell-text"
                                :class="{ editable: isInlineEditable(col, item) }"
                                :tabindex="isInlineEditable(col, item) ? 0 : -1"
                                role="button"
                                :aria-label="`编辑 ${col.label}`"
                                :title="`${item[col.key] || ''}${isAnomalyRow(item) && col.key === visibleCurrentColumns[0]?.key ? ` · ${getAnomalyReason(item)}` : ''}`"
                                @dblclick="quickEditCell(item, col)"
                                @keydown.enter.prevent="quickEditCell(item, col)"
                                @keydown.space.prevent="quickEditCell(item, col)"
                                @click="onPrimaryCellClick(col, item)"
                                v-html="highlightCellValue(item[col.key], col.maxLength)"
                              ></span>
                              <CopyCell
                                v-if="col.copyable && item[col.key] != null && item[col.key] !== ''"
                                :value="item[col.key]"
                                :label="col.label"
                                @copied="showToast('已复制', 'success')"
                                @copy-failed="showToast('复制失败，请手动选择', 'warning')"
                              />
                              <button
                                v-if="isCellEditable(col, item) && !isInlineEditing(item, col)"
                                type="button"
                                class="cell-edit-trigger"
                                tabindex="-1"
                                :aria-label="`编辑 ${col.label}`"
                                title="编辑"
                                @click="quickEditCell(item, col)"
                              >
                                <Pencil :size="12" />
                              </button>
                            </template>
                          </td>
                          <td v-if="hasActionColumn" class="actions-col">
                            <div class="action-btns">
                              <button
                                v-for="act in getRowTableActions(item).primary"
                                :key="act.id"
                                type="button"
                                :class="[
                                  'review-btn',
                                  act.tone,
                                  { 'is-quiet': !isModerationTab && !isLotteryOpsTab },
                                ]"
                                :disabled="act.disabled"
                                :title="act.title"
                                @click="act.run"
                              >
                                {{ act.label }}
                              </button>
                              <button
                                v-if="canEditCurrentTab"
                                class="icon-btn edit"
                                @click="openRecordDetail(item)"
                                title="在详情中编辑"
                                aria-label="在详情中编辑"
                              >
                                <Pencil :size="14" />
                              </button>
                              <RowActionMenu
                                :items="getRowTableActions(item).menu"
                                @open="openRowMenu"
                              />
                            </div>
                          </td>
                        </tr>
                      </TransitionGroup>
                    </table>
                  </div>
                </DashboardSheet>
                <button
                  v-if="isMobileView && !isModerationTab && canCreateCurrentTab"
                  class="fab-button"
                  @click="handleAdminCreate()"
                  aria-label="新增"
                >
                  <Plus :size="24" />
                </button>
              </div>
            </template>
          </section>
        </div>
      </main>
    </div>

    <!-- 行级 ⋯ 浮动菜单（fixed 定位，不被表格滚动裁剪） -->
    <div
      v-if="rowMenu"
      class="row-float-menu"
      role="menu"
      :style="{ top: `${rowMenu.y}px`, left: `${rowMenu.x}px` }"
    >
      <button
        v-for="m in rowMenu.items"
        :key="m.id"
        type="button"
        role="menuitem"
        :class="['row-float-item', { 'is-danger': m.tone === 'danger' }]"
        :disabled="m.disabled"
        @click="runRowMenuItem(m)"
      >
        {{ m.label }}
      </button>
    </div>

    <!-- ══ 编辑 / 新增 表单的**三个挂载点**（plans/049 期 2 收敛）══════════
         props 与事件只在 `editorBindings` 里写一份（见 script），这里只决定
         「用哪个形态、挂到哪、给什么 show」。改造前是两份 60 行的重复绑定，
         加第三个实例（新增对象页）会变成第三份 —— 那种重复必然漂移：
         上一次改字段就在 `@update-json-buffer` 上漏了其中一个实例。

         ① 详情页内编辑：Teleport 进 RecordPane 的槽位（embedded，无遮罩）
         ② 新增对象页：  Teleport 进本页自己的槽位（embedded，无遮罩）
         ③ 兜底抽屉：     列表页的复杂字段 / 行内铅笔（浮层，唯一保留的抽屉形态）
         ⚠️ 三者的 v-if 必须互斥：同一时刻只挂载一个，共享同一份 editingItem。

         Teleport 自身要带 v-if 门控：目标槽位不存在时它会静默失败
         （表现为「点了新增一片空白」），所以门控写在 Teleport 上而不是内部元素。 -->
    <Teleport v-if="detailEditing && recordId" to="#detail-edit-slot">
      <EditDrawer ref="editDrawerRef" embedded :show="detailEditing" v-bind="editorBindings" />
    </Teleport>

    <Teleport v-if="isCreateRecordPage && !recordId" to="#create-edit-slot">
      <EditDrawer ref="createDrawerRef" embedded :show="true" v-bind="editorBindings" />
    </Teleport>

    <EditDrawer
      v-if="!detailEditing && !isCreateRecordPage"
      ref="editDrawerRef"
      :show="showModal"
      v-bind="editorBindings"
    />

    <!-- 全局提示 -->
    <div
      v-if="isBackupExporting"
      class="backup-progress-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="数据备份导出中"
    >
      <div class="backup-progress-panel">
        <div class="backup-progress-header">数据备份导出中...</div>
        <div class="backup-progress-bar-track">
          <div class="backup-progress-bar-fill" :style="{ width: backupProgress + '%' }"></div>
        </div>
        <div class="backup-progress-text">{{ backupProgressText }}</div>
        <button class="btn btn-secondary btn-sm" @click="cancelBackupExport">取消</button>
      </div>
    </div>

    <Transition name="palette">
      <div
        v-if="showCommandPalette"
        class="command-palette-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        @click.self="closeCommandPalette"
      >
        <div class="command-palette">
          <div class="command-palette-input-row">
            <Search :size="16" class="command-palette-search-icon" aria-hidden="true" />
            <input
              ref="commandInputRef"
              v-model="commandQuery"
              type="text"
              class="command-palette-input"
              placeholder="搜索功能 / 命令 / 表名 / 字段名 / 任意记录…"
              aria-label="命令搜索"
              @keydown="onCommandInputKeydown"
            />
            <span class="command-palette-kbd">ESC</span>
          </div>
          <ul
            v-if="filteredCommandPaletteItems.length"
            class="command-palette-list"
            role="listbox"
            aria-label="命令列表"
          >
            <li
              v-for="(item, idx) in filteredCommandPaletteItems"
              :key="item.id"
              role="option"
              :aria-selected="idx === commandActiveIndex"
              :class="['command-palette-item', { 'is-active': idx === commandActiveIndex }]"
              @mouseenter="commandActiveIndex = idx"
              @click="runCommandPaletteItem(item)"
            >
              <span v-if="item.kind" class="command-palette-kind">
                {{ COMMAND_KIND_LABELS[item.kind] }}
              </span>
              <span class="command-palette-label">{{ item.label }}</span>
              <span v-if="item.hint" class="command-palette-hint">{{ item.hint }}</span>
            </li>
          </ul>
          <p v-else class="command-palette-empty">{{ commandPaletteEmptyText }}</p>
        </div>
      </div>
    </Transition>

    <ShortcutHelp :show="showShortcutHelp" @close="showShortcutHelp = false" />
  </div>
</template>

<script setup>
import BohButton from '@/components/ui/BohButton.vue';
import { bohtoast } from '@/components/ui/boh-toast-controller.js';
/* 对话框共用样式单源（2026-12-11 批 4）：KeysAndModels / FreemodelsConfig 不再各自
   scoped @import；`.g-dialog*` 全命名空间，Teleport 出去后仍能命中。 */
import './styles/dialog.css';
/* 管理后台三件共享样式单源（2026-12-11 批 4）：已全部包 `.data-management-page` 命名空间，
   子组件不再各自 scoped @import（编译后每份重复 14.6/27.1/55.5 KB）。 */
import './styles/base.css';
import './styles/console.css';
import './styles/responsive.css';
import {
  ref,
  computed,
  reactive,
  shallowReactive,
  nextTick,
  onMounted,
  onUnmounted,
  watch,
} from 'vue';
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import {
  Activity,
  Check,
  Copy,
  Database,
  FileText,
  Filter,
  Image,
  KeyRound,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Server,
  Trash2,
  X,
} from 'lucide-vue-next';
import AdminHeader from './components/AdminHeader.vue';
import AdminNavPages from './components/AdminNavPages.vue';
import AdminOverview from './components/AdminOverview.vue';
import AdminSidebar from './components/AdminSidebar.vue';
import AdminTabList from './components/AdminTabList.vue';
import LotteryOperationsPanel from './components/LotteryOperationsPanel.vue';
import FulfillmentWorkbench from './components/FulfillmentWorkbench.vue';
import ApiKeyConsole from './components/ApiKeyConsole.vue';
import KeysAndModels from './components/KeysAndModels.vue';
import LabAiModelConfig from './components/LabAiModelConfig.vue';
import ModerationModelConfig from './components/ModerationModelConfig.vue';
import FreemodelsConfig from './components/FreemodelsConfig.vue';
import AiQuotaConfigConsole from './components/AiQuotaConfigConsole.vue';
import PointsGrantConsole from './components/PointsGrantConsole.vue';
import PityGrantConsole from './components/PityGrantConsole.vue';
import SubscriptionGrantConsole from './components/SubscriptionGrantConsole.vue';
import LotteryJoinGrant from './components/LotteryJoinGrant.vue';
import EditDrawer from './components/EditDrawer.vue';
import GlassDateField from '@/components/liquid-glass/GlassDateField.vue';
import DashboardSheet from './components/shared/DashboardSheet.vue';
import ExportMenu from './components/shared/ExportMenu.vue';
import { fetchAllRows, insertAdminRow } from '@/utils/api/data-admin-table-api.js';
import { EMPTY_ACTIONS, resolveEmptyState } from './composables/data-admin-empty-state.js';
import { consumeListScroll, rememberListScroll } from './composables/list-scroll-memory.js';
import { RULE_CHIP_PREFIX } from './composables/data-admin-filter-chips.js';
import { resolveKanbanConfig } from './composables/kanban-config.js';
import { resolveQueryTotal } from './composables/resolve-query-total.js';
import ShortcutHelp from './components/shared/ShortcutHelp.vue';
import CopyCell from './components/shared/CopyCell.vue';
import RecordPane from './components/detail/RecordPane.vue';
import BatchJobResult from './components/shared/BatchJobResult.vue';
import { logAdminAction } from '@/utils/api/admin-audit-api.js';
import { adminBatchDelete } from '@/utils/api/admin-batch-api.js';
import { adminUpdateUserProfile, updateProfileRow } from '@/utils/api/data-admin-profile-api.js';
import DashboardPagination from './components/shared/DashboardPagination.vue';
import RowActionMenu from './components/shared/RowActionMenu.vue';
import ActiveFilterChips from './components/shared/ActiveFilterChips.vue';
import { resolveDbImageUrl } from '../../utils/db-image-url.js';
import { normalizeProductSpecs } from '@/utils/product-specs.js';
import { supabase } from '@/utils/supabase-client.js';
import { invalidateByTags } from '@/utils/request-core.js';
import { logoutAndReload } from '@/utils/logout-and-reload.js';
import {
  isCloudinaryNoteUploadConfigured,
  uploadImageToCloudinary,
} from '@/utils/cloudinary-client.js';
import { getExpiredActiveGiftIds, markGiftsAsHistory } from '@/utils/gift-archive.js';
import {
  getDefaultApiUrlForBolekProvider,
  listActiveBolekModelConfigs,
  buildBolekRuntimeModels,
} from '@/utils/api/bolek-model-config-api.js';
import {
  clearVaultModelCache,
  clearUserTierCache,
  callVaultSiliconChat,
} from '@/utils/api/api-key-runtime-api.js';
import { FORUM_CARDS_CACHE_TAG } from '@/utils/api/forum-cards-api.js';
import { logger } from '@/utils/logger.js';
import { isInternalHistoryBack } from '@/utils/profile-return-state.js';
import { themeManager } from '@/utils/theme-manager.js';
import { useThemePreference } from '@/composables/useThemePreference.js';
import {
  NEWS_CATEGORY_VALUES,
  PRODUCT_CATEGORY_OPTIONS,
  SUBSCRIPTION_PLAN_NAMES,
  TABS_ACTIONS,
  TABS_KEEP_ID_ON_INSERT,
  TAB_WRITABLE_FIELDS,
  dataConfig,
  invalidateProductsCache,
  tabs,
} from './config.js';
import {
  canViewModule,
  filterTabActionsByRole,
  getDeniedModuleIds,
  getRoleLabel,
  getUserRole,
} from './config/rbac.js';
import { BOLEK_MODEL_PROVIDER_OPTIONS, PROFILE_SAVE_SELECT_COLUMNS } from './config/fields.js';
import { buildAdminFunctionIndex, searchAdminFunctions } from './config/function-index.js';
import { splitProfileWritePayload } from './composables/data-admin-profile-write.js';
import { excludeInternalBolekModes } from './config/bolek-internal-modes.js';
import {
  DATA_CONSOLE_SECTIONS,
  DATE_FILTER_FIELDS,
  LOTTERY_LEGACY_SELECT_COLUMNS,
  PLACEHOLDER_ADMIN_SECTIONS,
  STATUS_FILTER_FIELDS,
  TAB_DEFAULT_SORT,
  TAB_SEARCH_FIELDS,
  TAB_SELECT_COLUMNS,
  TAB_SORT_COLUMNS,
  isMissingLotteryObservabilitySchemaError,
} from './query-config.js';
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';
import {
  createFieldValidator,
  createRequiredFieldsValidator,
  createNewsPayloadValidator,
  getNextNumericId,
  splitForumContent,
  // P1 修复: 从 validation.js 导入 stripHtml/escapeHtml/hasHtmlTag，删除重复定义
  stripHtml,
} from './composables/useDataAdminValidation.js';
import {
  createPersisters,
  readLocalJson,
  writeLocalJson,
  ADMIN_STORAGE_KEYS as STORAGE_KEYS,
} from './composables/useDataAdminPersistence.js';
import {
  ADVANCED_OPERATOR_LABELS,
  ADVANCED_OPERATOR_OPTIONS,
  applySearchAndSort as applySearchAndSortUtil,
  hasFilterValue,
  sanitizeSearchTerm,
} from './composables/useDataAdminFilters.js';
import {
  describeUnexecutableKeyword,
  isUnexecutableKeyword,
  parseSearchQuery,
  rankRows,
  SEARCH_MODE_TAB,
  searchTermOf,
} from '@/utils/search-core.js';
import {
  buildSearchSuggestions,
  collectEnumOptions,
  pushRecentSearch,
} from './composables/data-admin-search-suggestions.js';
import { createChangeLogCenter } from './composables/useDataAdminChangeLog.js';
import { createFilterState } from './composables/useDataAdminFilterState.js';
import { createMutationsCenter } from './composables/useDataAdminMutations.js';
import { createLotteryOperationsCenter } from './composables/useLotteryOperations.js';
import { parseQuickFact, QUICK_FACT_CATEGORY_LABELS } from './composables/quick-fact.js';
import {
  createCoreMemoryRow,
  getForumMemoryIngestProgress,
  importKnowledgeBaseByAdmin,
  runForumMemoryIngestBatch,
  syncKnowledgeSources,
} from '@/utils/api/treehole/core-memory-api.js';
import { SAVE_STRATEGIES } from './config/saveStrategies.js';
import { setupDataAdminLifecycle } from './composables/useDataAdminLifecycle.js';
import {
  formatCellValue,
  formatDate,
  formatDateTime,
  getBadgeType,
  getTags,
  createHighlightHelpers,
  getJsonPreview,
  createRelatedJumpHelpers,
  createAnomalyHelpers,
  toDateInputValue,
  normalizeQuickEditValue,
} from './composables/useDataAdminHelpers.js';
import { createExportCenter } from './composables/useDataAdminExport.js';
import { createGlobalSearchCenter } from './composables/useDataAdminGlobalSearch.js';
import { createShortcutsCenter } from './composables/useDataAdminShortcuts.js';
import { createNavigationCenter, ROUTE_MAP } from './composables/useDataAdminNavigation.js';
import { adminWideViewport } from './composables/useAdminViewport.js';
import {
  HIDDEN_TAB_IDS,
  LISTED_TAB_IDS,
  NAV_GROUPS_WITH_ROW_META,
  buildGroupBadges,
  resolveNavRowIdForModule,
  resolveNavRowIdForTab,
} from './config/nav-groups.js';
import { consumeAdminTabJumpSearch } from './composables/useAdminTabIntent.js';
import { DETAIL_SECTIONS } from './config/detail-sections.js';
import {
  DATE_QUICK_RANGES,
  describeDateQuickRange,
  detectDateQuickRange,
  resolveDateQuickRange,
} from './composables/date-quick-ranges.js';
import { setSubscriptionGrantPrefill } from './composables/useSubscriptionGrantPrefill.js';
import DetailQuickActions from './components/detail/DetailQuickActions.vue';
import { useUserTier } from '@/composables/useUserTier.js';
import { resolveInitialAdminTab } from './composables/resolveInitialAdminTab.js';
import {
  buildBatchDeleteScope,
  getBaseScopeConditions as getBaseScopeConditionsFor,
} from './composables/data-admin-batch-scope.js';
import { sumDiagnosticIssues } from './composables/data-admin-diagnostics.js';
import {
  USAGE_DETAIL_EDIT,
  USAGE_DRAWER_QUICK_EDIT,
  bumpUsageCounter,
} from './composables/data-admin-usage-counter.js';

const CACHE_TTL = 45_000;

const router = useRouter();
const route = useRoute();

// 订阅层级批量查询（plans/050）。必须**尽早**初始化：fetchTabData 里会用到它，
// 而列表拉取可能由 immediate watcher 在 setup 内同步触发（TDZ ⇒ 整页崩）。
const { fetchUserTiersBatch } = useUserTier();

/* ── 路由态的两个基本判定：必须**在 setup 最前面**定义（plans/049 期 2）──
   `editorBindings`（约 7.6k 行）与 `closeModal` 都要读 isCreateRecordPage，
   而它们都远早于原来 8.6k 行的定义点 ⇒ 会触发 TDZ：
     ReferenceError: Cannot access 'isCreateRecordPage' before initialization
   后果不是「某个功能失效」，而是**整页渲染边界捕获、白屏报错**
   （实测：/admin/data-management/users/new 直接显示「页面出了点问题」）。

   ⚠️ 这两个 computed 只依赖 `route.params`，没有任何前置依赖，
      所以可以安全地提到最前面 —— 不要把依赖 setup 中段状态的 computed
      也一起搬上来，那样会从 TDZ 换成「读到初始值」。 */
/**
 * 当前路由是否为「新增对象页」。
 *
 * ⚠️ **判据必须是路由名，不能是 `params.id === 'new'`**（2026-11-25 实测踩过）：
 *    路由表里 `/admin/data-management/:tab/new` 的 `new` 是**静态段**，
 *    vue-router 不会把它放进 params ⇒ 匹配到 DataManagementCreate 时
 *    `params.id` 是 `undefined`、`params.tab` 才是 `'users'`。
 *    按 id 判会恒为 false，表现是「新增页不渲染、直接掉回列表」，
 *    而且**没有任何报错** —— 这类静默失效只能靠路由名判据避免。
 */
const isCreateRecordPage = computed(() => route.name === 'DataManagementCreate');
/**
 * 记录 id。
 *
 * 详情路由（`:tab/:id`）才有 id；新增路由的 `new` 是静态段、不进 params，
 * 所以这里天然为空，不需要额外排除字面量。
 */
const recordId = computed(() => String(route.params.id || ''));

const authStore = useAuthStore();
const { userInfo } = storeToRefs(authStore);

// 管理面板返回站点首页，避免后台操作被带回个人空间。

// 替换 window.confirm / window.prompt 的响应式弹窗(P1-P2)
// 弹窗实例已在 App.vue 全局挂载, 此处仅获取 dialog API
const dialog = useConfirmDialog();

// ==================== 状态管理 ====================
// tab/section 持久化：变更写回 URL query（?section=..&tab=..），刷新后原位恢复。
// 非法值（过期 tab id、乱写 URL）回退默认，防止 currentConfig 指向 undefined。
const routeQuery = router.currentRoute.value?.query || {};
const routeQueryTab = typeof routeQuery.tab === 'string' ? routeQuery.tab : '';
const isValidAdminTab = (tabId) => tabs.some((tab) => tab.id === tabId);
// section 解析必须**先于**初始 tab：初始 tab 要按 section 查默认值
// （2026-10-17 P1-2：`?section=keys-models` 不带 tab 的直达链接曾落到「用户管理」表）。
const routeAdminSection = router.currentRoute.value?.meta?.adminSection;
const routeQuerySection =
  typeof routeQuery.section === 'string' && /^[a-z][a-z-]{1,29}$/.test(routeQuery.section)
    ? routeQuery.section
    : '';
// 详情子页（/admin/data-management/:tab/:id）的 tab 也必须进 currentTab。
// 2026-10-17 审查 P0：openRecordDetail 的 push 不带 query，而 App.vue 用
// `:key="activeRoute.path"` 渲染路由组件 ⇒ 详情路由必然重建实例；
// 若这里只读 query.tab，currentTab 会回落到 users，导致详情页的
// 编辑抽屉/删除目标/面包屑全部指向用户表。route.params.tab 是详情态的
// 唯一 tab 真源，优先级高于 query。
const routeRecordTab =
  typeof router.currentRoute.value?.params?.tab === 'string'
    ? router.currentRoute.value.params.tab
    : '';
const initialDetailTab = routeRecordTab && isValidAdminTab(routeRecordTab) ? routeRecordTab : '';
// query.section 优先于路由 meta：用户在面板内切换 section 后，刷新应恢复"最后停留处"而非路由默认
const initialAdminSection = initialDetailTab
  ? 'data'
  : routeQuerySection ||
    (typeof routeAdminSection === 'string' && routeAdminSection ? routeAdminSection : 'overview');
const currentTab = ref(
  initialDetailTab ||
    resolveInitialAdminTab({
      queryTab: routeQueryTab,
      section: initialAdminSection,
      isValidTab: isValidAdminTab,
    }),
);
const isLoading = ref(false);
const isFilterLoading = ref(false);
const isRefreshing = ref(false);
const hasLoadedOnce = ref(false);
const isSaving = ref(false);
// isExportingBackup / isBackupExporting / backupProgress / backupProgressText /
// cancelBackupExport 由下方 createExportCenter 工厂注入
const showModal = ref(false);
const showUserPickerModal = ref(false);
// showGlobalSearchPanel 由下方 createGlobalSearchCenter 工厂注入
const showAdvancedFilterPanel = ref(false);
const showColumnPanel = ref(false);
const showBatchEditPanel = ref(false);
const showChangeLogPanel = ref(false);
const isCleaningLogs = ref(false);
const showFilterBar = ref(false);
const brokenCardImages = ref(new Set());
const isEditing = ref(false);
const editingItem = ref({});
const editingOriginalItem = ref(null);
const jsonBuffers = ref({});
const fieldErrors = reactive({});
// 初值消费「跳转意图」：switchTab 把 tab 写回 URL query 时，本组件会因 key=fullPath
// 被销毁重建，组件内关键词会归零。跳转携带的关键词经模块级暂存跨过重建，
// 保证重建后 onMounted 的 fetchData 仍按目标关键词查询（否则退回全量列表）。
const searchQuery = ref(consumeAdminTabJumpSearch());
/**
 * 搜索范围（plans/042 A1）：'current' | 'all'。
 * 和关键词一起构成唯一一份搜索状态；不再有第二份关键词 ref。
 *
 * 默认 'all'（2026-11-11 改）：默认「本表」时，用户在任意页签里搜一个
 * 跨表概念（比如「广告」）会得到**零反馈** —— 既不提示范围，也没有结果，
 * 只能判定「搜索坏了」。管理台的搜索框就应该先全库找，再一键收窄到本表。
 * 切 tab 时仍会收回 'current'（见下方 watch(currentTab)），保持「我正在看这张表」的语境。
 */
const searchScope = ref('all');
const isGlobalSearchScope = computed(() => searchScope.value === 'all');
const searchInputRef = ref(null);
/**
 * 当前角色可见的页签 id（跨表搜索只打这些表）。
 * 原来无差别遍历全量 56 个页签：无权模块白打请求，点进去还会被守卫拦下。
 */
const searchableTabIds = computed(() =>
  tabs.filter((tab) => canViewModule(currentUserRole.value, tab.module)).map((tab) => tab.id),
);
// globalSearchResults / globalSearchGroups / isGlobalSearching / showGlobalSearchPanel
// 由下方 createGlobalSearchCenter 工厂注入
const statusFilter = ref('');
const dateFromFilter = ref('');
const dateToFilter = ref('');
const advancedFilterRules = ref([]);
const userPickerKeyword = ref('');
// 商品选择器状态（礼物编辑专用）
const showProductPicker = ref(false);
const productPickerKeyword = ref('');
const productPickerLoading = ref(false);
const productPickerProducts = ref([]);
const selectedItems = ref([]);
// 全选模式开关：旧入口按钮已删（S1），批次 E 服务端真全选接线时复用；
// selectedItems 现阶段只代表当前页勾选
const selectAllResultsMode = ref(false);
const currentPage = ref(1);
const pageSize = ref(20);
/**
 * 搜索态的取数窗口（plans/042 C2）。
 *
 * 直接在服务端分页只能对「当前 20 行」排序 —— 真正最相关的那条可能在第二页。
 * 所以有关键词时先拉一个固定窗口，客户端按相关性排完再切页；
 * `count: 'exact'` 不受 range 影响，总数仍然准确 —— 也正因为如此，
 * `totalPages` 必须按这个窗口收敛（否则能翻到恒空的第 7 页起）。
 */
const SEARCH_RANK_WINDOW = 120;
// 表格密度：compact 紧凑 | standard 标准（默认）| comfortable 舒适，持久化到 localStorage
const density = ref(
  (() => {
    try {
      const saved = localStorage.getItem('dm-density');
      return ['compact', 'standard', 'comfortable'].includes(saved) ? saved : 'standard';
    } catch {
      return 'standard';
    }
  })(),
);
const setDensity = (mode) => {
  density.value = mode;
  try {
    localStorage.setItem('dm-density', mode);
  } catch {
    /* ignore */
  }
};
const sortKey = ref('');
const sortOrder = ref('asc');
const isAdminSidebarOpen = ref(false);
// 桌面端侧栏恒全宽（折叠图标栏 + 悬停浮层展开已于 2026-10-18 按用户反馈整体下线，
// 旧偏好键 dm-sidebar-collapsed 不再读写）；移动端抽屉仍由 isAdminSidebarOpen 控制。
// 侧栏模块筛选关键词（仅过滤导航，不过滤表格数据）
const sidebarSearchQuery = ref('');
// 注：section 的解析与初始值已在 currentTab 之前完成（见上方 initialAdminSection），
// 这里只把同一个值交给响应式 ref —— 两处必须同一来源，否则「tab 按 A 段选、section 是 B 段」。
const activeAdminSection = ref(initialAdminSection);

// URL 即状态（plans/027 E6.6）：section/tab 之外，筛选/页码/排序/搜索一并写回
// （replace 不堆积历史）。详情路由态（:tab/:id）不写筛选 query。
watch(
  [
    activeAdminSection,
    currentTab,
    () => statusFilter.value,
    () => dateFromFilter.value,
    () => dateToFilter.value,
    () => currentPage.value,
    () => sortKey.value,
    () => sortOrder.value,
    () => searchQuery.value,
  ],
  () => {
    if (recordId.value) return;
    const query = { section: activeAdminSection.value, tab: currentTab.value };
    if (statusFilter.value) query.status = String(statusFilter.value);
    if (dateFromFilter.value) query.from = String(dateFromFilter.value);
    if (dateToFilter.value) query.to = String(dateToFilter.value);
    if (Number(currentPage.value) > 1) query.page = String(currentPage.value);
    if (sortKey.value) {
      query.sort = String(sortKey.value);
      query.dir = sortOrder.value === 'desc' ? 'desc' : 'asc';
    }
    if (searchQuery.value) query.q = String(searchQuery.value);
    const currentQuery = router.currentRoute.value?.query || {};
    const keys = ['section', 'tab', 'status', 'from', 'to', 'page', 'sort', 'dir', 'q'];
    if (keys.every((k) => String(currentQuery[k] ?? '') === String(query[k] ?? ''))) return;
    router.replace({ query }).catch(() => {});
  },
);

// URL 即状态：初始化读 query 覆盖默认值（一次性，早于首次取数）
(() => {
  const q = router.currentRoute.value?.query || {};
  if (typeof q.status === 'string' && q.status) statusFilter.value = q.status;
  if (typeof q.from === 'string' && q.from) dateFromFilter.value = q.from;
  if (typeof q.to === 'string' && q.to) dateToFilter.value = q.to;
  const page = Number(q.page);
  if (Number.isFinite(page) && page > 1) currentPage.value = page;
  if (typeof q.sort === 'string' && q.sort) sortKey.value = q.sort;
  if (q.dir === 'asc' || q.dir === 'desc') sortOrder.value = q.dir;
  if (typeof q.q === 'string' && q.q) searchQuery.value = q.q;
})();

// section/tab 变更统一写回 URL（replace 不堆积历史）：watch 收口所有变更路径
// （switchTab / handleModuleClick / handleAdminNavClick / 占位页动作），无需逐处补 replace
// 反向同步（浏览器后退/前进）在下方 switchTab 定义之后挂载，需复用其完整状态重置逻辑
const isDataTreeCollapsed = ref(false);
// 移动端判定：窄屏，或粗指针+横屏矮视口（手机横屏按移动卡片走，不进桌面表格）
const computeMobileView = () => {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth < 768) return true;
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  return coarse && window.innerWidth < 950 && window.innerHeight < 550;
};
const isMobileView = ref(computeMobileView());
const handleResize = () => {
  isMobileView.value = computeMobileView();
};

/* ── 竖屏整页目录（plans/049 期 1，2026-11-25）────────────────────────
   用户口径：「不再采用侧拉面板切页面了，而是改成像现在网站的设置页一样
   一页一个完整页面来改东西」。判据 = 是否为「够宽的横屏」（见 useAdminViewport）。

   两个状态的分工必须分清：
     · `isNarrowNav`    视口是窄的（竖屏 / 窄横屏）⇒ 走整页目录，没有抽屉
     · `portraitNavOpen` 整页目录**当前是否显示**（窄屏下它是独立一页）
   宽屏时 `portraitNavOpen` 恒无意义（左栏常驻）。

   ⚠️ 用完即弃的旧状态：`isAdminSidebarOpen` 仍保留在导航 composable 的签名里
      （多个 composable 依赖它），但竖屏已不再用它控制抽屉 —— 保留是为了
      那些「切 tab 后顺手关一下」的调用不报错，值本身不再驱动任何渲染。 */
const isNarrowNav = computed(() => !adminWideViewport.value);
const portraitNavOpen = ref(false);
const adminNavPagesRef = ref(null);

/** 竖屏目录是否可见（含宽屏下的「始终可见」语义，供顶栏按钮图标取反） */
const navPaneShown = computed(() => (isNarrowNav.value ? portraitNavOpen.value : true));

/** 顶栏那颗「导航」：竖屏 = 打开/关闭整页目录 */
const toggleAdminNav = () => {
  if (!isNarrowNav.value) return;
  const opening = !portraitNavOpen.value;
  portraitNavOpen.value = opening;
  // 每次「打开」都从第一层开始：用户点导航是想去别的地方，
  // 不是想看自己现在在哪（那件事由行高亮表达）。nextTick 等目录挂载后再复位。
  if (opening) nextTick(() => adminNavPagesRef.value?.resetPath?.());
};

/* 切到宽屏（横屏 / 转屏）时把整页目录收起：
   否则转横屏后左栏常驻、目录页还盖在右边，看起来像「多了一层」。
   ⚠️ 只关目录，不动当前 tab —— 转屏不该改变用户在改什么。 */
watch(isNarrowNav, (narrow) => {
  if (!narrow) portraitNavOpen.value = false;
});

// ==================== 当前表配置（前置声明） ====================
// 视图形态区块的 immediate watcher 会在 setup 期立即求值 currentConfig，
// 故在此提前声明；原位置保留引用注释。
const currentConfig = computed(() => dataConfig[currentTab.value]);
const currentColumns = computed(() => currentConfig.value?.columns || []);
const currentFields = computed(() => currentConfig.value?.fields || []);

// ==================== 通用视图形态：table | card | kanban | timeline ====================
const VIEW_MODE_LABELS = { table: '表格', card: '卡片', kanban: '看板', timeline: '时间线' };
const currentCardViewConfig = computed(() => currentConfig.value?.cardView || null);
const hasCardView = computed(() => Boolean(currentCardViewConfig.value));

// 看板配置：kanban.statusKey/statusMeta 显式 > cardView.statusKey/statusMeta > 自动推断 status select 字段
// （解析规则单源于 composables/kanban-config.js —— 状态分布的服务端计数也走它）
const kanbanViewConfig = computed(() =>
  resolveKanbanConfig(currentConfig.value, {
    statusField: STATUS_FILTER_FIELDS[currentTab.value],
  }),
);

// 时间线配置：timeline.dateKey/titleKey/bodyKeys 显式 > 自动推断 datetime 列 + 首文本列
const timelineViewConfig = computed(() => {
  const cfg = currentConfig.value || {};
  if (cfg.timeline === false) return null;
  const cols = cfg.columns || [];
  const explicit = cfg.timeline && typeof cfg.timeline === 'object' ? cfg.timeline : null;
  const dateField =
    (explicit?.dateKey && cols.find((f) => f.key === explicit.dateKey)) ||
    cols.find((f) => f.type === 'datetime' || f.type === 'date') ||
    cols.find((f) => /time|date|at$/i.test(f.key));
  if (!dateField) return null;
  const titleField =
    (explicit?.titleKey && cols.find((f) => f.key === explicit.titleKey)) ||
    cols.find(
      (f) =>
        f.key !== dateField.key &&
        !/id$/i.test(f.key) &&
        f.type !== 'datetime' &&
        f.type !== 'date',
    ) ||
    cols.find((f) => f.key !== dateField.key);
  const bodyFields = (explicit?.bodyKeys || [])
    .map((k) => cols.find((f) => f.key === k))
    .filter(Boolean);
  const bodyFieldsAuto = bodyFields.length
    ? bodyFields
    : cols
        .filter(
          (f) =>
            f.key !== dateField.key &&
            f.key !== titleField?.key &&
            f.type !== 'datetime' &&
            f.type !== 'date' &&
            !/^id$/i.test(f.key),
        )
        .slice(0, 4);
  return { dateKey: dateField.key, titleKey: titleField?.key, bodyFields: bodyFieldsAuto };
});

const hasKanbanView = computed(() => Boolean(kanbanViewConfig.value));
const hasTimelineView = computed(() => Boolean(timelineViewConfig.value));
const availableViewModes = computed(() => {
  const modes = ['table'];
  if (hasCardView.value) modes.push('card');
  if (hasKanbanView.value) modes.push('kanban');
  if (hasTimelineView.value) modes.push('timeline');
  return modes;
});

const defaultViewMode = computed(
  () => currentConfig.value?.defaultView || (hasCardView.value ? 'card' : 'table'),
);
const viewMode = ref('table');
const viewModeStorageKey = () => `dm-view-${currentTab.value}`;
const loadViewMode = () => {
  try {
    const stored = localStorage.getItem(viewModeStorageKey());
    if (stored && availableViewModes.value.includes(stored)) return stored;
  } catch {
    /* ignore */
  }
  return defaultViewMode.value;
};
const setViewMode = (mode) => {
  if (!availableViewModes.value.includes(mode)) return;
  viewMode.value = mode;
  try {
    localStorage.setItem(viewModeStorageKey(), mode);
  } catch {
    /* ignore */
  }
};
watch(
  currentTab,
  () => {
    viewMode.value = loadViewMode();
  },
  { immediate: true },
);

const isCardViewActive = computed(() => viewMode.value === 'card');
const isKanbanViewActive = computed(() => viewMode.value === 'kanban');
const isTimelineViewActive = computed(() => viewMode.value === 'timeline');

// ===== 看板辅助 =====
const kanbanItemsInCol = (colValue) => {
  const statusKey = kanbanViewConfig.value?.statusKey;
  if (!statusKey) return [];
  return currentData.value.filter((item) => String(item[statusKey] ?? '') === String(colValue));
};
const kanbanCardSubtitle = (item) => {
  const cfg = currentCardViewConfig.value;
  if (cfg?.subtitleKey) return formatCardSubtitle(item, cfg);
  const cols = currentConfig.value?.columns || [];
  const first = cols.find(
    (f) =>
      f.key !== kanbanViewConfig.value?.statusKey &&
      !/id$/i.test(f.key) &&
      f.type !== 'datetime' &&
      f.type !== 'date',
  );
  return first ? formatCellValue(item[first.key], first.maxLength) : '';
};

// ===== 时间线辅助 =====
const timelineDays = computed(() => {
  const cfg = timelineViewConfig.value;
  if (!cfg) return [];
  const groups = new Map();
  for (const item of currentData.value) {
    const raw = item[cfg.dateKey];
    const label = raw ? formatDate(raw) : '未标注时间';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  }
  const days = [...groups.entries()].map(([label, items]) => ({ label, items }));
  days.sort((a, b) => (a.label > b.label ? -1 : a.label < b.label ? 1 : 0));
  return days;
});
const timelineTitle = (item) => {
  const cfg = timelineViewConfig.value;
  if (cfg?.titleKey) {
    const v = item[cfg.titleKey];
    if (v != null && v !== '') return String(v);
  }
  return getCardTitle(item);
};
const timelineTimeText = (item) => {
  const cfg = timelineViewConfig.value;
  if (!cfg) return '';
  return item[cfg.dateKey] ? formatDateTime(item[cfg.dateKey]) : '';
};
const timelineBody = (item) => {
  const cfg = timelineViewConfig.value;
  if (!cfg) return [];
  return cfg.bodyFields
    .map((f) => ({ key: f.key, label: f.label, value: formatCellValue(item[f.key], f.maxLength) }))
    .filter((f) => f.value !== '' && f.value !== null && f.value !== undefined);
};

// 卡片视图通用格式化
const formatCardStatValue = (item, stat) => {
  const raw = item?.[stat.key];
  if (raw == null || raw === '') return '—';
  if (stat.values) {
    const key = String(raw);
    return stat.values[key] ?? stat.values[String(raw === true)] ?? String(raw);
  }
  if (stat.format === 'price') return `¥${raw}`;
  if (stat.format === 'datetime') return formatDateTime(raw);
  if (stat.format === 'date') return formatDate(raw);
  return String(raw);
};
const formatCardMetaValue = (item, meta) => {
  const raw = item?.[meta.key];
  if (raw == null || raw === '') return '—';
  if (meta.format === 'price') return `¥${raw}`;
  if (meta.format === 'datetime') return formatDateTime(raw);
  if (meta.format === 'date') return formatDate(raw);
  return String(raw);
};
const formatCardSubtitle = (item, config) => {
  if (!config?.subtitleKey) return '';
  const raw = item?.[config.subtitleKey];
  if (raw == null || raw === '') return '';
  if (config.subtitleFormat === 'datetime') return formatDateTime(raw);
  if (config.subtitleFormat === 'date') return formatDate(raw);
  return String(raw);
};
const isCardImageBroken = (item, config) => {
  const id = item?.id || getRowIdentity(item);
  return brokenCardImages.value.has(`${id}:${config?.imageKey}`);
};
const onCardImageError = (item, config) => {
  const id = item?.id || getRowIdentity(item);
  brokenCardImages.value.add(`${id}:${config?.imageKey}`);
  // 触发响应式更新
  brokenCardImages.value = new Set(brokenCardImages.value);
};
const getCardStatusMeta = (item, config) => {
  if (!config?.statusKey) return null;
  const raw = item?.[config.statusKey];
  const key = String(raw);
  const meta =
    config.statusMeta?.[key] ||
    config.statusMeta?.[String(raw === true)] ||
    config.statusMeta?.[key.toLowerCase?.()];
  if (meta) return meta;
  if (raw == null || raw === '') return null;
  return { label: String(raw), tone: 'muted' };
};

// 卡片一键复制
const copiedFieldKey = ref('');
const getCardFieldCopyKey = (item, meta) =>
  `${item?.id || getRowIdentity(item)}:${meta?.key || ''}`;
const copyCardField = async (item, meta) => {
  let text;
  if (meta.copyText === 'fullAddress') {
    const parts = [item.recipient, item.phone, item.region, item.detail].filter(Boolean);
    text = parts.join(' ');
  } else {
    text = String(item?.[meta.key] ?? '');
  }
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const stamp = getCardFieldCopyKey(item, meta);
    copiedFieldKey.value = stamp;
    setTimeout(() => {
      if (copiedFieldKey.value === stamp) copiedFieldKey.value = '';
    }, 1500);
  } catch (e) {
    console.warn('[DataAdmin] 复制失败:', e);
  }
};
const isCardFieldCopied = (meta, item) => {
  return copiedFieldKey.value === getCardFieldCopyKey(item, meta);
};

// 主题只认 dark / light：AdminHeader 的图标与 aria 只判这两个值，
// 而 themeManager 还可能返回 home-cat / anniversary-mc 这类自定义主题。
const normalizeTheme = (theme) => (theme === 'dark' ? 'dark' : 'light');
// 本页根元素自绑 data-theme（与 ForumMain / UserSpaceMain 等组件同款写法），
// 因此断言/样式都能直接依赖 .data-management-page[data-theme="dark"]，
// 不再依赖 document 级旁路或 prefers-color-scheme 兜底。
const { currentTheme: rawCurrentTheme } = useThemePreference();
const currentTheme = computed(() => normalizeTheme(rawCurrentTheme.value));
const uploadingImageFields = ref([]);
const tabTotals = reactive(
  tabs.reduce((acc, tab) => {
    acc[tab.id] = 0;
    return acc;
  }, {}),
);
// 列表分页专用计数：只承载「当前列表查询（含关键词/筛选）返回的 count」。
// 与 tabTotals 严格分开 —— 后者是全表计数（概览 RPC admin_data_management_counts
// 写入，供侧栏/概览展示），它在首屏后二次加载时会把筛选结果数覆盖成全表条数，
// 造成「跳转带关键词后分页总数仍是全表条数、翻到后面全是空页」。
const tabQueryTotals = reactive({});
const activeFetchId = ref(0);
const searchDebounceTimer = ref(null);
const suppressNextPageFetch = ref(false);
const tabFetchCache = reactive({});
const userPickerUsers = ref([]);
const userPickerLoading = ref(false);
const userPickerFetchId = ref(0);
const userPickerSearchDebounceTimer = ref(null);
// 地址管理 AI 识别
const addressAiText = ref('');
const isProcessingAddressAi = ref(false);
const addressAiModelRef = ref(null);
// 礼物地址选择：当前选中用户的地址列表 options
const giftAddressOptions = ref([]);
const giftAddressRawList = ref([]);
const moderationPendingIds = ref([]);
const lotterySchedulerStatus = ref(null);
const lotterySchedulerStatusLoading = ref(false);
const lotteryDueDrawPending = ref(false);
const lastRefreshedAt = ref(null);
const columnSettings = ref({});
const savedFilterViews = ref({});
const pinnedTabIds = ref([]);
const recentRecords = ref([]);
const changeLogEntries = ref([]);
// 最近搜索（plans/042 C3）：本机 10 条，联想面板用；读一次即可，写入走 createPersisters
const recentSearches = ref(readLocalJson(STORAGE_KEYS.recentSearches, []));
// 持久化工厂 (替换原先内联的 persist* / writeLocalJson 调用)
const {
  persistColumnSettings,
  persistSavedViews,
  persistPinnedTabs,
  persistRecentRecords,
  persistChangeLog,
  persistRecentSearches,
} = createPersisters({
  columnSettings,
  savedFilterViews,
  pinnedTabIds,
  recentRecords,
  changeLogEntries,
  recentSearches,
});
const inlineEditState = reactive({
  rowId: '',
  fieldKey: '',
  value: '',
  saving: false,
});
const batchEditState = reactive({
  fieldKey: '',
  value: '',
});
const suppressDraftSave = ref(false);
// 详情页生日是单个 MM-DD 草稿；格式未输入完整时不能借其他字段的修改保存旧生日。
const detailBirthdayDraftInvalid = ref(false);

const autoRefreshInterval = ref(null);
const secondsUntilRefresh = ref(30);

// 提示消息（action 为可选操作按钮，如审核撤销）
// plans/045 阶段 1：Toast 走全站 bohtoast 单例（error sticky 由宿主渲染手动关闭）
const showToast = (message, type = 'info', action = null) => {
  bohtoast.show(type, message, {
    durationMs: 4000,
    sticky: type === 'error',
    action: action && action.label ? { label: action.label, run: action.run } : null,
  });
};

const clearFieldErrors = () => {
  Object.keys(fieldErrors).forEach((key) => {
    delete fieldErrors[key];
  });
};

const clearFieldError = (fieldKey) => {
  if (fieldErrors[fieldKey]) {
    delete fieldErrors[fieldKey];
  }
};

const handleUpdateField = (fieldKey, value) => {
  if (fieldKey && editingItem.value) {
    editingItem.value[fieldKey] = value;
  }
};

// 博莱克模型配置：从 API Key 预填 provider / provider_label / api_url
const handleBolekKeySelect = (keyMeta) => {
  if (!editingItem.value || !keyMeta) return;
  // 同步 provider
  editingItem.value.provider = keyMeta.provider;
  // 同步 provider_label（优先用 Key 自带 label，否则按 provider 取默认显示名）
  const providerOpt = BOLEK_MODEL_PROVIDER_OPTIONS.find((o) => o.value === keyMeta.provider);
  editingItem.value.provider_label = keyMeta.label || providerOpt?.label || keyMeta.provider;
  // 同步 api_url：仅当 Key 自身配置了 apiUrl 时才覆盖；
  // 否则保留当前 editingItem 的 api_url（避免给 custom 错填 siliconflow 默认值）
  if (keyMeta.apiUrl) {
    editingItem.value.api_url = keyMeta.apiUrl;
  } else if (keyMeta.provider === 'custom') {
    // custom provider 没有默认 URL，清空让用户手填
    editingItem.value.api_url = '';
  } else {
    // 其他 provider 走默认值兜底
    editingItem.value.api_url = getDefaultApiUrlForBolekProvider(keyMeta.provider);
  }
  // model_id 清空，让用户从 freemodels 下拉里重新选（不同 provider 对应不同模型）
  editingItem.value.model_id = '';
};

const handleUpdateJsonBuffer = (fieldKey, value) => {
  if (!fieldKey) return;
  jsonBuffers.value = { ...jsonBuffers.value, [fieldKey]: value };
};

const handleUpdateSpecField = (fieldKey, index, prop, value) => {
  if (!fieldKey || !editingItem.value || !Array.isArray(editingItem.value[fieldKey])) return;
  /* prop === 'both'：规格编辑器只有一个输入框（2026-11-11），
     label 与 value 必须同步写 —— 否则加购去重与订单快照读到的还是旧 value。 */
  const next = editingItem.value[fieldKey].map((spec, i) => {
    if (i !== index) return spec;
    if (prop === 'both') return { ...spec, label: value, value };
    return { ...spec, [prop]: value };
  });
  editingItem.value[fieldKey] = next;
};

const invalidateSubscriptionCache = (userId = '') => {
  const tags = ['subscriptions'];
  const normalizedUserId = String(userId || '').trim();
  if (normalizedUserId) {
    tags.push(`subscriptions:user:${normalizedUserId}`);
  }
  invalidateByTags(tags);
  // 管理员代开/变更订阅后，同步清除目标用户的服务端 tier 缓存（5 分钟 TTL），让额度/模式立即生效
  if (normalizedUserId && isCurrentUserAdmin.value) {
    clearUserTierCache({ targetUserId: normalizedUserId }).catch((error) => {
      logger.warn('data-admin', '清除目标用户服务端订阅缓存失败:', error);
    });
  }
};

const buildActionErrorMessage = (error, fallback = '操作失败') => {
  const rawMessage = String(error?.message || '').trim();
  const rawLower = rawMessage.toLowerCase();
  const rawCode = String(error?.code || '').toUpperCase();

  if (
    rawCode === '42501' ||
    rawLower.includes('row-level security') ||
    rawLower.includes('permission denied')
  ) {
    return '权限不足：请确认当前账号是管理员，并已部署最新管理员权限策略';
  }
  if (rawCode === 'PGRST116' || rawLower.includes('0 rows') || rawLower.includes('no rows')) {
    return '没有记录被修改，可能是记录不存在或权限策略拒绝了本次操作';
  }
  return rawMessage || fallback;
};

const assertAdminAction = () => {
  if (!isCurrentUserAdmin.value) {
    throw new Error('仅管理员可执行该操作');
  }
};

// ==================== 数据存储 ====================
// 使用 shallowReactive: 顶层字段响应,但行内嵌对象(specifications/metadata 等)不需要 deep proxy,
// 大幅减少启动时 proxy 包装次数
const dataStore = shallowReactive({
  users: [],
  points: [],
  subscriptions: [],
  gifts: [],
  forum: [],
  reportedPosts: [],
  reviewPosts: [],
  reviewComments: [],
  coreMemories: [],
  aiMemories: [],
  forumMemories: [],
  bolekModels: [],
  lotteries: [],
  lotteryEntries: [],
  lotteryDrawLogs: [],
  lotteryFailureStats: [],
  lotteryFulfillments: [],
  lotterySchedulerLogs: [],
  lotteryNotificationJobs: [],
  lotteryJoinAttempts: [],
  lotteryAuditLogs: [],
  news: [],
  activities: [],
  products: [],
});

const setTabTotal = (tabId, total) => {
  tabTotals[tabId] = Math.max(0, Number(total || 0));
};

const stats = reactive({
  totalUsers: 0,
  totalSubscriptions: 0,
  totalPosts: 0,
  totalCoreMemories: 0,
  totalBolekModels: 0,
  totalLotteries: 0,
  totalLotteryEntries: 0,
  totalLotteryDrawLogs: 0,
  totalLotterySchedulerLogs: 0,
  totalLotteryNotificationJobs: 0,
  totalLotteryJoinAttempts: 0,
  totalNews: 0,
  totalActivities: 0,
  totalProducts: 0,
});

// ==================== 标签页配置（已拆分） ====================
// ==================== 计算属性 ====================
// NOTE: currentConfig/currentColumns/currentFields 已前移至视图形态区块之前声明
//（immediate watcher 在 setup 期即求值，声明在后会触发 TDZ，见上方“当前表配置”）。
const visibleCurrentColumns = computed(() => {
  const configured = columnSettings.value[currentTab.value];
  if (!configured || !Array.isArray(configured.visibleKeys)) {
    /**
     * 没有本地列配置时用「配置里的默认可见集」（2026-11-12）：
     * `defaultVisible: false` 的列不进列表 —— 主要是 UUID 主键和几张表里
     * 常年在列表里显示「—」的字段（users 的收货三件套、points 的封禁/禁言）。
     * 它们仍在 `currentColumns` 里，所以「列配置」面板能随时勾回来，
     * 「恢复默认」回到这套精选集，而不是回到「30 列全开」。
     */
    return currentColumns.value.filter((col) => col.defaultVisible !== false);
  }
  const visibleKeys = new Set(configured.visibleKeys);
  const orderedKeys = Array.isArray(configured.orderKeys)
    ? configured.orderKeys
    : currentColumns.value.map((col) => col.key);
  const columnsByKey = new Map(currentColumns.value.map((col) => [col.key, col]));
  const orderedColumns = orderedKeys
    .map((key) => columnsByKey.get(key))
    .filter((col) => col && visibleKeys.has(col.key));
  const missingColumns = currentColumns.value.filter(
    (col) => visibleKeys.has(col.key) && !orderedKeys.includes(col.key),
  );
  return [...orderedColumns, ...missingColumns];
});
/**
 * 移动端卡片字段（2026-11-12）：
 * 1) 最多 3 个 —— 原来 4 个字段的卡片 250px 高，20 条要滚 5000px；
 * 2) 去掉「卡片标题已经显示过的那一列」—— users 卡片标题是用户名，
 *    字段区第一行又是「用户名 lin_xiaoyu」，同一屏说两遍。
 */
const MOBILE_CARD_FIELD_LIMIT = 3;
const CARD_TITLE_KEY_ORDER = ['title', 'name', 'username', 'email', 'id'];
/** 卡片标题已经承担的那一列（users=用户名 / 帖子=标题），字段区不再重复 */
const cardTitleKey = computed(() => {
  const columns = visibleCurrentColumns.value;
  return CARD_TITLE_KEY_ORDER.find((key) => columns.some((col) => col.key === key)) || '';
});
const mobileVisibleColumns = computed(() =>
  visibleCurrentColumns.value.filter((col) => col.key !== cardTitleKey.value),
);

// ---------- 纯文字对象列表（plans/050 §6 用户口径：推翻表格/卡片） ----------
// 只对「用户 / 订单与礼物」两个页签生效，且**所有视口**都用同一套文本行 ——
// 桌面不再出表格，手机不再出卡片。
const COMPACT_ROW_TABS = new Set(['users', 'gifts']);
const isCompactRowTab = computed(() => COMPACT_ROW_TABS.has(currentTab.value));
const compactSelectMode = ref(false);

const toggleCompactSelectMode = () => {
  compactSelectMode.value = !compactSelectMode.value;
  if (!compactSelectMode.value) {
    selectedItems.value = [];
    selectAllResultsMode.value = false;
  }
};

watch(currentTab, () => {
  compactSelectMode.value = false;
});

/** 行副标题：用户 = 层级 · 积分；订单 = 内容 · 日期 */
const compactRowMeta = (item) => {
  if (currentTab.value === 'users') {
    const tier = String(item?.subscription_tier || '').trim();
    const points = Number(item?.points || 0).toLocaleString('zh-CN');
    return tier ? `${tier} · ${points} 积分` : `${points} 积分`;
  }
  if (currentTab.value === 'gifts') {
    // 草图：用户名 + 内容 + 进度 tag（日期只在详情页的「下单日期」）
    return String(item?.gift_content || '').trim() || '—';
  }
  return '';
};

/** 行尾进度 tag（只有订单与礼物有；标签/色调沿用 cardView.statusMeta 真源） */
const compactRowTag = (item) => {
  if (currentTab.value !== 'gifts') return null;
  const meta = dataConfig.gifts?.cardView?.statusMeta?.[item?.gift_status];
  if (!meta) return null;
  return { label: meta.label, tone: meta.tone || 'muted' };
};

const onCompactRowClick = (item) => {
  if (compactSelectMode.value) {
    toggleSelect(item);
    return;
  }
  openRecordDetail(item);
};

/**
 * 移动端卡片字段的显示值。
 *
 * 原来直接复用 formatCellValue ⇒ 布尔列在中文界面里显示成 `false`（2026-11-12 实拍），
 * 日期列显示 ISO 串。这里按列类型收敛：布尔是/—、日期 zh-CN、其余走通用截断。
 */
const formatCardFieldValue = (item, col) => {
  const raw = item?.[col?.key];
  if (col?.key === 'is_banned' || col?.key === 'is_muted') return raw === true ? '是' : '—';
  if (col?.key === 'gift_status') {
    const meta = dataConfig.gifts?.cardView?.statusMeta?.[raw];
    if (meta?.label) return meta.label;
  }
  if (col?.type === 'date' || col?.type === 'datetime') return formatDate(raw);
  if (typeof raw === 'boolean') return raw ? '是' : '否';
  return formatCellValue(raw, col?.maxLength);
};

/**
 * 每条记录实际要显示的字段：先剔掉「这条记录本来就没有值」的列，再取前 3 个。
 * 固定取前 3 列的后果是：20 个用户里 18 个的卡片都有一行「封禁 —」，
 * 真正有用的「积分」永远排不进来。全空时退回原顺序（至少还能看到列名）。
 * 配了优先级的页签（见 MOBILE_CARD_PRIORITY）按构思图顺序取，其余兜底不变。
 */
const mobileCardFields = (item) => {
  const rows = mobileVisibleColumns.value.map((col) => ({
    col,
    value: formatCardFieldValue(item, col),
  }));
  const filled = rows.filter((row) => row.value !== '—' && row.value !== '-');
  return (filled.length ? filled : rows).slice(0, MOBILE_CARD_FIELD_LIMIT).map((row) => row.col);
};
const getCardTitle = (item) => {
  return item.title || item.name || item.username || item.email || item.id || '记录';
};
const editableFields = computed(() => {
  const writable = new Set(TAB_WRITABLE_FIELDS[currentTab.value] || []);
  return currentFields.value.filter(
    (field) =>
      writable.has(field.key) &&
      !field.disabled &&
      ![
        'json',
        'tags',
        'specifications',
        'image',
        'user-picker',
        'product-picker',
        'textarea',
      ].includes(field.type),
  );
});
const inlineEditableFieldKeys = computed(
  () =>
    new Set(
      editableFields.value
        .filter((field) =>
          ['select', 'number', 'text', 'email', 'date', 'datetime'].includes(field.type),
        )
        .map((field) => field.key),
    ),
);
const currentTabLabel = computed(() => tabs.find((t) => t.id === currentTab.value)?.label || '');
const isNewsTab = computed(() => currentTab.value === 'news');
const isCurrentUserAdmin = computed(() => String(userInfo.value?.role || '').trim() === 'admin');
// RBAC：当前角色（admin 全量；moderator 受 MODULE_ALLOWED_ROLES 约束，见 config/rbac.js）
const currentUserRole = computed(() => getUserRole(userInfo.value));
const { lotteryOperationsSnapshot, refreshLotteryOperationsSnapshot } =
  createLotteryOperationsCenter({ isCurrentUserAdmin, showToast });
/* 抽奖到期未开奖 / 开奖失败 ⇒ 侧栏「抽奖管理」亮红点（2026-11-09）。
   用精确计数 dueLotteryCount，不受工作台列表 limit(6) 截断影响；
   不切到抽奖模块也能看见"有事要处理"，这是原来的盲区。 */
const lotteryAlertModules = computed(() =>
  lotteryOperationsSnapshot.dueLotteryCount > 0 ? ['lottery'] : [],
);
const canRegenerateAutoId = computed(
  () => !isEditing.value && ['news', 'activities', 'products'].includes(currentTab.value),
);

const currentTabActions = computed(() => {
  const actions = TABS_ACTIONS?.[currentTab.value];
  return filterTabActionsByRole(currentUserRole.value, actions);
});
const hasTabAction = (action) => currentTabActions.value.has(action);
const canCreateCurrentTab = computed(() => hasTabAction('create'));
const canEditCurrentTab = computed(() => hasTabAction('edit'));
const canDeleteCurrentTab = computed(() => hasTabAction('delete'));
const canBanMute = computed(() => hasTabAction('ban') || hasTabAction('mute'));
const isProfileDerivedTab = computed(
  () => !canDeleteCurrentTab.value && hasTabAction('edit') && !hasTabAction('create'),
);
const isReadOnlyTab = computed(() => currentTabActions.value.size <= 1 && hasTabAction('view'));
const isSubscriptionTab = computed(() => currentTab.value === 'subscriptions');
const currentTabInfo = computed(() => tabs.find((t) => t.id === currentTab.value));
const isPageTab = computed(() => currentTabInfo.value?.type === 'page');
const PAGE_TAB_COMPONENTS = {
  // 订单与礼物履约台（2026-11-21）：商城订单 / 抽奖自动单 / 赠礼合并处理
  fulfillment: FulfillmentWorkbench,
  'keys-models': KeysAndModels,
  // 过渡期保留旧页映射：新页若出问题，旧深链（?tab=api-keys / freemodels）还能兜底。
  // 新页验证稳定后连同 ApiKeyConsole / FreemodelsConfig 一起删。
  'api-keys': ApiKeyConsole,
  freemodels: FreemodelsConfig,
  'ai-quota': AiQuotaConfigConsole,
  'moderation-model': ModerationModelConfig,
  'lab-ai-model': LabAiModelConfig,
  'points-grant': PointsGrantConsole,
  'pity-grant': PityGrantConsole,
  'subscriptions-grant': SubscriptionGrantConsole,
  'lottery-join-grant': LotteryJoinGrant,
};
const currentPageComponent = computed(() => PAGE_TAB_COMPONENTS[currentTab.value] || null);
const lotteryOpsTabs = new Set([
  'lotteries',
  'lotteryFulfillments',
  'lotteryEntries',
  'lotteryAuditLogs',
]);
const isLotteryOpsTab = computed(() => lotteryOpsTabs.has(currentTab.value));
const moderationTabConfig = computed(() => {
  if (!hasTabAction('moderate')) return null;
  const configMap = {
    reviewPosts: {
      table: 'posts',
      statusField: 'status',
      approveValue: 'approved',
      rejectValue: 'rejected',
      reasonField: null,
      targetType: 'post',
    },
    reportedPosts: {
      table: 'posts',
      statusField: 'status',
      approveValue: 'approved',
      rejectValue: 'rejected',
      reasonField: null,
      targetType: 'post',
    },
    reviewComments: {
      table: 'comments',
      statusField: 'status',
      approveValue: 'approved',
      rejectValue: 'rejected',
      reasonField: null,
      targetType: 'comment',
    },
  };
  return configMap[currentTab.value] || null;
});
const isModerationTab = computed(() => Boolean(moderationTabConfig.value));
const hasActionColumn = computed(
  () =>
    isModerationTab.value ||
    canEditCurrentTab.value ||
    canDeleteCurrentTab.value ||
    canBanMute.value ||
    currentTab.value === 'lotteries' ||
    currentTab.value === 'lotteryFulfillments',
);
const isRejectedModerationTab = computed(() =>
  ['reviewPosts', 'reviewComments'].includes(currentTab.value),
);
const isMessageModerationTab = computed(() => currentTab.value === 'reviewComments');
const isReportedPostModerationTab = computed(() => currentTab.value === 'reportedPosts');
const lotteryActionPendingIds = ref([]);

const isDataConsoleSection = computed(() => DATA_CONSOLE_SECTIONS.has(activeAdminSection.value));
const isPlaceholderAdminSection = computed(() =>
  PLACEHOLDER_ADMIN_SECTIONS.has(activeAdminSection.value),
);
// 筛选相关的 computeds (currentStatusFilterField/currentDateFilterField/statusFilterOptions/
//   hasActiveFilters/activeAdvancedRules/activeFilterSummary/statusFilterLabel/currentDateFilterLabel/
//   currentSavedViews) 由 createFilterState 工厂提供 (见 fetchTabData 之后)
// 当前先声明占位引用, 避免模板渲染时找不到变量
// (createFilterState 调用后将重新赋值)
// 变更日志/最近访问/固定 Tab 相关的 computeds 由 createChangeLogCenter 工厂提供 (见 switchTab 之后)
// 当前先声明占位引用, 避免模板渲染时找不到变量
// (createChangeLogCenter 调用后将重新赋值)
/**
 * 「最后刷新」卡片的**大字**只用时分。
 * 原来整句「刷新于 2026/11/12 13:48」塞进 .g-metric（2.4rem 大字）⇒ 折成三行，
 * 把四张卡的等高线撑破，视觉上像一块糊掉的文字块。日期属于次要信息，进 detail。
 */
const lastRefreshClock = computed(() => {
  if (!lastRefreshedAt.value) return '—';
  const date = new Date(lastRefreshedAt.value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
});

/* 「收集结果类 tab」的状态分布（海报申请 posterRequests 专用）已随该页签一起下线
   （2026-11-14）：tab 从 tabs.js 移除后 `currentTab` 永远不会等于它，这里的整套
   计算（COLLECTION_RESULT_TABS / isCollectionResultTab / collectionStatusBreakdown）
   都成了死代码。状态分布改由下方 config 驱动的通用实现负责（kanbanViewConfig）。 */

const applyCollectionStatusFilter = (value) => {
  statusFilter.value = value;
  handleFilterChange();
};

// 状态分布服务端计数（2026-10-19）：chips 原先只数「当前页」——服务端分页下永远 ≤ pageSize，
// 磁盘上 40 条的事实卡只显示 20。现在按同一套筛选条件做 head count（不含状态筛选），
// 按「搜索/日期/高级筛选」签名缓存；翻页不重算，改筛选才重算。
const statusBreakdownCache = reactive({});
const buildStatusBreakdownSignature = (tabId) =>
  JSON.stringify({
    tabId,
    search: searchQuery.value,
    dateFrom: dateFromFilter.value,
    dateTo: dateToFilter.value,
    rules: activeAdvancedRules.value,
  });

const fetchStatusBreakdownCounts = async (tabId) => {
  const cfg = dataConfig[tabId];
  const kb = resolveKanbanConfig(cfg, { statusField: STATUS_FILTER_FIELDS[tabId] });
  if (!cfg?.table || !kb) return;
  // 关键词在这张表上构造不出任何条件时，列表侧已短路成 0 条；分布条不能再按「无条件」数，
  // 否则会退回全表分布，与「没有匹配」的空态自相矛盾。
  if (isUnexecutableKeyword(tabId, searchQuery.value, TAB_SEARCH_FIELDS)) return;
  const signature = buildStatusBreakdownSignature(tabId);
  if (statusBreakdownCache[tabId]?.signature === signature) return;

  // 复用本地 fetchCount 包装（layering 棘轮：不新增 supabase.from 直连出口）
  const buildCount = (statusValue) =>
    fetchCount(cfg.table, (base) =>
      applySearchAndSortUtil({
        query: applyTabBaseFilters(base, tabId),
        tabId,
        keyword: searchQuery.value,
        statusFilter: statusValue,
        dateFrom: dateFromFilter.value,
        dateTo: dateToFilter.value,
        advancedRules: activeAdvancedRules.value,
        sortKey: '',
        sortOrder: 'asc',
        configs: {
          tabSearchFields: TAB_SEARCH_FIELDS,
          statusFilterFields: STATUS_FILTER_FIELDS,
          dateFilterFields: DATE_FILTER_FIELDS,
          tabSortColumns: TAB_SORT_COLUMNS,
          tabDefaultSort: TAB_DEFAULT_SORT,
        },
        allowedAdvancedFields: (cfg.columns || []).filter((c) => !c.virtual).map((c) => c.key),
      }),
    );

  const results = await Promise.allSettled([
    buildCount(''),
    ...kb.columns.map((col) => buildCount(col.value)),
  ]);
  const totalResult = results[0];
  if (totalResult.status !== 'fulfilled') return;

  const byStatus = {};
  kb.columns.forEach((col, index) => {
    const result = results[index + 1];
    byStatus[col.value] = result.status === 'fulfilled' ? Number(result.value) || 0 : 0;
  });
  statusBreakdownCache[tabId] = {
    signature,
    total: Number(totalResult.value) || 0,
    byStatus,
  };
};

// 通用状态分布（config 驱动）：有看板/状态字段的表都显示状态分布条并支持下钻筛选
const statusBreakdownForCurrentTab = computed(() => {
  const kb = kanbanViewConfig.value;
  if (!kb) return [];
  // 服务端全量计数优先；还没回来时回退当前页行数（首屏一瞬间）
  const serverCounts = statusBreakdownCache[currentTab.value];
  const counts = new Map();
  let total = 0;
  if (serverCounts) {
    total = serverCounts.total;
    Object.entries(serverCounts.byStatus).forEach(([key, value]) => counts.set(key, value));
  } else {
    for (const row of currentData.value) {
      total++;
      const key = String(row?.[kb.statusKey] ?? '');
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [
    {
      value: '',
      label: '全部',
      count: total,
      tone: 'muted',
      active: !hasFilterValue(statusFilter.value),
    },
    ...kb.columns.map((col) => ({
      value: col.value,
      // chips 去掉「（user）」这种原始枚举后缀：值域下拉里留着它有帮助，
      // 但 4 个胶囊各多 7 个字符 ⇒ 1440 下第四个直接被挤出可视区。
      label: String(col.label || '').replace(/\s*[（(][^）)]*[）)]\s*$/, '') || String(col.value),
      title: col.label,
      count: counts.get(col.value) || 0,
      tone: col.tone,
      // 用 String 比较：下拉里的布尔状态（is_active=false）与 chips 的字符串键
      // 混在一起时，严格相等会让「已结束」明明筛上了却不高亮（2026-11-10 修）
      active:
        hasFilterValue(statusFilter.value) && String(statusFilter.value) === String(col.value),
    })),
  ];
});

/**
 * 分布条标签：按「真正参与分布的那一列」取名（角色分布 / 分类分布 / 类型分布…）。
 * 写死「状态分布」是在说谎：users / points 分的是 role，news / products 分的是
 * category，pointsTransactions 分的是 reason —— 标签和行为对不上，比没有标签更糟。
 */
const statusBreakdownLabel = computed(() => {
  const key = kanbanViewConfig.value?.statusKey || '';
  const field = [...(currentFields.value || []), ...(currentColumns.value || [])].find(
    (item) => item.key === key,
  );
  const label = String(field?.label || '').trim();
  return label ? `${label}分布` : '分布';
});

/**
 * 分布条是否值得占位：有值域 **且** 真的有条目。
 * 空表时 4 个胶囊全是 0（「全部 0 / 普通用户 0 / 管理员 0 / 版主 0」），
 * 既不能筛出东西，也和下方「暂无数据」自相矛盾。
 */
const hasStatusBreakdown = computed(
  () =>
    statusBreakdownForCurrentTab.value.length > 0 &&
    statusBreakdownForCurrentTab.value[0].count > 0,
);

/**
 * 状态单一口径（plans/042 A3）：chips 的值域来自配置声明，**且筛的就是同一个列**时，
 * 它就是权威值域 —— 筛选面板里的「全部状态」下拉退场，避免同一屏两套列表。
 *
 * 必须比对列名：`resolveKanbanConfig` 会把任何 /status/ + select 的字段当成状态分布
 * （users 的 `hide_online_status` 就被误认），那是另一列，替不掉 role 的下拉。
 */
const showStatusSelect = computed(
  () =>
    statusFilterOptions.value.length > 0 &&
    !(
      kanbanViewConfig.value?.source &&
      kanbanViewConfig.value.statusKey === currentStatusFilterField.value
    ),
);

/**
 * chips 之外还有没有「未归类状态」：服务端计数总和小于总数时即为有。
 * 不引入新的查询能力（PostgREST 拿不到 distinct），只把这件事明账化，
 * 免得那些行在分布条上「静默消失」。
 */
const statusResidualCount = computed(() => {
  const counts = statusBreakdownCache[currentTab.value];
  const kanban = kanbanViewConfig.value;
  // 只对「chips 表示的就是状态筛选那一列」的表计算；误认的列（users 的在线状态）
  // 报「未归类状态」只会误导，宁可不显示。
  if (!kanban || kanban.statusKey !== currentStatusFilterField.value || !counts) return 0;
  const known = Object.values(counts.byStatus || {}).reduce(
    (sum, value) => sum + (Number(value) || 0),
    0,
  );
  return Math.max(0, (Number(counts.total) || 0) - known);
});

// 「当前筛选 N 条」已从 chips 行移除（2026-11-12）：它和「全部 N」是同一个数字。
// 未归类状态的提示改由模板直接读 statusResidualCount。

const diagnosticIssueCount = computed(() => {
  const schedulerFailed = ['failed', 'partial_failure'].includes(
    String(lotterySchedulerStatus.value?.last_run?.status || ''),
  );
  return sumDiagnosticIssues({
    moderationPendingCount: moderationPendingCount.value,
    dueDraws: lotterySchedulerStatus.value?.due_count,
    notificationJobs: getTabCount('lotteryNotificationJobs'),
    schedulerFailed,
  });
});
const lotterySchedulerCards = computed(() => {
  const status = lotterySchedulerStatus.value || {};
  const lastRun = status.last_run || null;
  const cronOk = Boolean(status.pg_cron_enabled && status.job_exists && status.job_active);
  return [
    {
      label: 'pg_cron',
      value: cronOk ? '运行中' : '未就绪',
      tone: cronOk ? 'success' : 'warning',
    },
    {
      label: '任务',
      value: status.job_exists ? status.job_schedule || '* * * * *' : '未注册',
      tone: status.job_exists ? 'success' : 'warning',
    },
    {
      label: '到期待开奖',
      value: String(Number(status.due_count || 0)),
      tone: Number(status.due_count || 0) > 0 ? 'warning' : 'success',
    },
    {
      label: '上次运行',
      value: lastRun?.started_at ? formatDateTime(lastRun.started_at) : '暂无记录',
      tone:
        lastRun?.status === 'failed' || lastRun?.status === 'partial_failure' ? 'danger' : 'info',
    },
  ];
});

const isRejectedModerationRecord = (item) => {
  if (!item) return isRejectedModerationTab.value;
  if (isMessageModerationTab.value) {
    return (
      String(item.moderation_status || '')
        .trim()
        .toLowerCase() === 'rejected'
    );
  }
  return isRejectedModerationTab.value;
};

const currentData = computed(() => dataStore[currentTab.value] || []);
const selectedGiftUser = computed(() => {
  const userId = String(editingItem.value?.user_id || '').trim();
  if (!userId) return null;

  const fromStore = [...(dataStore.users || []), ...(userPickerUsers.value || [])].find(
    (user) => user.id === userId,
  );
  if (fromStore) return fromStore;

  // addresses 表使用 recipient / phone 字段，归一化为 EditDrawer 显示所需的 shipping_* 键
  if (currentTab.value === 'addresses') {
    return {
      id: userId,
      username: editingItem.value?.username || '',
      email: '',
      shipping_recipient: editingItem.value?.recipient || '',
      shipping_phone: editingItem.value?.phone || '',
      shipping_address: '',
    };
  }

  return {
    id: userId,
    username: editingItem.value?.username || '',
    email: editingItem.value?.email || '',
    shipping_recipient: editingItem.value?.shipping_recipient || '',
    shipping_phone: editingItem.value?.shipping_phone || '',
    shipping_address: editingItem.value?.shipping_address || '',
  };
});

const filteredGiftUsers = computed(() => {
  const keyword = userPickerKeyword.value.trim().toLowerCase();
  const mergedUsers = [...(dataStore.users || []), ...(userPickerUsers.value || [])];
  const usersById = new Map();
  mergedUsers.forEach((user) => {
    if (user?.id) usersById.set(user.id, user);
  });
  const users = [...usersById.values()].sort((a, b) =>
    String(a.username || '').localeCompare(String(b.username || ''), 'zh-Hans-CN'),
  );

  if (!keyword) return users.slice(0, 200);

  return users
    .filter((user) => {
      const targets = [
        user.username,
        user.email,
        user.id,
        user.shipping_recipient,
        user.shipping_phone,
      ];
      return targets.some((value) =>
        String(value || '')
          .toLowerCase()
          .includes(keyword),
      );
    })
    .slice(0, 200);
});

// 商品选择器：过滤后的商品列表
const filteredProducts = computed(() => {
  const keyword = productPickerKeyword.value.trim().toLowerCase();
  const products = productPickerProducts.value;
  if (!keyword) return products.slice(0, 50);
  return products
    .filter((p) =>
      String(p.title || '')
        .toLowerCase()
        .includes(keyword),
    )
    .slice(0, 50);
});

// 商品选择器：加载商城商品
const loadProductPickerProducts = async (force = false) => {
  if (!force && productPickerProducts.value.length > 0) return;
  productPickerLoading.value = true;
  try {
    const { data, error } = await supabase
      .from('products')
      .select('id, title, image, points_cost, is_active')
      .order('id', { ascending: true })
      .limit(200);
    if (error) throw error;
    productPickerProducts.value = Array.isArray(data) ? data : [];
  } catch (e) {
    console.warn('[DataAdmin] 加载商城商品失败:', e?.message || e);
  } finally {
    productPickerLoading.value = false;
  }
};

// 商品选择器：切换展开/收起
const toggleProductPicker = () => {
  showProductPicker.value = !showProductPicker.value;
  if (showProductPicker.value && productPickerProducts.value.length === 0) {
    void loadProductPickerProducts();
  }
};

// 商品选择器：选中商品后自动填充
const selectProduct = (product) => {
  if (!editingItem.value || !product) return;
  editingItem.value = {
    ...editingItem.value,
    gift_content: product.title || '',
    gift_image: product.image || '',
    gift_price: product.points_cost ?? 0,
  };
  showProductPicker.value = false;
  productPickerKeyword.value = '';
  showToast(`已从商城填入「${product.title || '未命名商品'}」`, 'success');
};

// 收件信息整段文本: gifts 用 profiles 的 shipping_*, posterRequests 用表内 recipient/phone/address
const addressBundleText = computed(() => {
  if (currentTab.value === 'gifts') {
    const recipient = String(editingItem.value?.shipping_recipient || '').trim() || '未填写';
    const address = String(editingItem.value?.shipping_address || '').trim() || '未填写';
    const phone = String(editingItem.value?.shipping_phone || '').trim() || '未填写';
    return [`收货人：${recipient}`, `地址：${address}`, `电话：${phone}`].join('\n');
  }
  if (currentTab.value === 'posterRequests') {
    const recipient = String(editingItem.value?.recipient || '').trim() || '未填写';
    const phone = String(editingItem.value?.phone || '').trim() || '未填写';
    const address = String(editingItem.value?.address || '').trim() || '未填写';
    const username = String(editingItem.value?.username || '').trim();
    const lines = [];
    if (username) lines.push(`用户名：${username}`);
    lines.push(`收件人：${recipient}`, `电话：${phone}`, `地址：${address}`);
    return lines.join('\n');
  }
  return '';
});

const dashboardTableIds = ['users', 'subscriptions', 'forum', 'news', 'activities', 'products'];
const moderationPendingCount = computed(() =>
  ['reportedPosts', 'reviewPosts', 'reviewComments'].reduce(
    (total, tabId) => total + getTabCount(tabId),
    0,
  ),
);
// activeModule / sidebarModules / currentModule / currentModuleTabIds / getTabLabel /
// syncModuleFromSection / currentAdminPageMeta 已迁移至 useDataAdminNavigation.js
// 由下方 createNavigationCenter 工厂注入

const currentAdminPageActions = computed(() => {
  if (activeAdminSection.value === 'media') {
    return [
      {
        label: '商品图片',
        value: getTabCount('products'),
        tab: 'products',
        icon: Image,
        section: 'data',
      },
      {
        label: '新闻封面',
        value: getTabCount('news'),
        tab: 'news',
        icon: FileText,
        section: 'data',
      },
      {
        label: '活动图片',
        value: getTabCount('activities'),
        tab: 'activities',
        icon: Activity,
        section: 'data',
      },
      {
        label: '抽奖封面',
        value: getTabCount('lotteries'),
        tab: 'lotteries',
        icon: ShieldCheck,
        section: 'data',
      },
    ];
  }
  if (activeAdminSection.value === 'settings') {
    return [
      { label: 'API Key 管理', value: 'Vault', section: 'api-keys', icon: KeyRound },
      {
        label: '官方事实配置',
        value: getTabCount('coreMemories'),
        tab: 'coreMemories',
        icon: Database,
        section: 'data',
      },
      {
        label: '履约与通知',
        value: getTabCount('lotteryFulfillments'),
        tab: 'lotteryFulfillments',
        icon: MessageSquare,
        section: 'data',
      },
      {
        label: '管理员权限',
        value: isCurrentUserAdmin.value ? 'Admin' : '受限',
        tab: 'users',
        icon: ShieldCheck,
        section: 'data',
      },
    ];
  }
  return [];
});
/* 「tab 溢出 → 更多 ▾ 浮层」整套逻辑已随 chips 条一起退场（2026-11-25，plans/048 期 1）：
   行列表把全部页签一次性摊开，不再有可见/溢出的二分。`isTabPinned` 仍被
   右键菜单与变更日志使用（见本文件 6343/6404），保留。 */

const tableSummaryCards = computed(() =>
  dashboardTableIds.map((tabId) => {
    const meta = tabs.find((tab) => tab.id === tabId) || {};
    return {
      id: tabId,
      icon: meta.icon || '•',
      label: meta.label || tabId,
      count: getTabCount(tabId),
    };
  }),
);

const topDiagnosticIssues = computed(() =>
  activeDiagnostics.value.filter((d) => Number(d.count) > 0).slice(0, 2),
);
const activeDiagnostics = computed(() => [
  {
    id: 'reported-posts',
    tab: 'reportedPosts',
    title: '举报下架',
    description: '需要管理员复核的帖子',
    count: getTabCount('reportedPosts'),
    tone: getTabCount('reportedPosts') > 0 ? 'warning' : 'success',
  },
  {
    id: 'review-comments',
    tab: 'reviewComments',
    title: '评论审核',
    description: '已拒绝或待处理评论',
    count: getTabCount('reviewComments'),
    tone: getTabCount('reviewComments') > 0 ? 'danger' : 'success',
  },
  {
    id: 'lottery-fulfillments',
    tab: 'lotteryFulfillments',
    title: '中奖履约',
    description: '等待联系、确认或发货的中奖人',
    count: lotteryOperationsSnapshot.isLoaded
      ? lotteryOperationsSnapshot.fulfillments.length
      : getTabCount('lotteryFulfillments'),
    tone:
      (lotteryOperationsSnapshot.isLoaded
        ? lotteryOperationsSnapshot.fulfillments.length
        : getTabCount('lotteryFulfillments')) > 0
        ? 'warning'
        : 'success',
  },
  {
    id: 'lottery-due-draws',
    tab: 'lotteries',
    title: '待开奖抽奖',
    description: '已到开奖时间、等待调度处理',
    count: lotteryOperationsSnapshot.dueLotteries.length,
    tone: lotteryOperationsSnapshot.dueLotteries.length > 0 ? 'warning' : 'success',
  },
  {
    id: 'lottery-risk',
    tab: 'lotteryEntries',
    title: '报名风控',
    description: '最近 50 次报名中的异常尝试（并入报名明细）',
    count: lotteryOperationsSnapshot.isLoaded ? lotteryOperationsSnapshot.joinRiskCount : 0,
    tone: lotteryOperationsSnapshot.joinRiskCount > 0 ? 'warning' : 'success',
  },
  {
    id: 'lottery-notifications',
    tab: 'lotteryFulfillments',
    title: '中奖通知',
    description: '待发送或发送失败的中奖通知（并入履约）',
    count: lotteryOperationsSnapshot.isLoaded
      ? lotteryOperationsSnapshot.notificationFailures.length
      : getTabCount('lotteryFulfillments'),
    tone:
      (lotteryOperationsSnapshot.isLoaded
        ? lotteryOperationsSnapshot.notificationFailures.length
        : getTabCount('lotteryFulfillments')) > 0
        ? 'warning'
        : 'success',
  },
]);

/**
 * 「最近更新」列表（2026-11-12 重写）。
 *
 * 原来四张表无条件各出一条，标题写死「论坛帖子 已有更新 / 暂无本页数据」，
 * 于是运营打开概览先看到四行「暂无本页数据 · 0 条记录」—— 零信息的占位。
 * 现在：只保留真有数据的表，按条数排，标题就是表名，右侧放最近一条的时间。
 * 一张表都没有时返回空数组，组件里的「暂无最近活动」才有意义。
 */
const recentActivityItems = computed(() => {
  const sourceTabs = ['forum', 'news', 'activities', 'products'];
  return sourceTabs
    .map((tabId) => {
      const meta = tabs.find((tab) => tab.id === tabId) || {};
      const rows = dataStore[tabId] || [];
      const latest = rows[0] || {};
      const timestamp = latest.updated_at || latest.created_at || latest.date || '';
      return {
        id: tabId,
        title: meta.label || tabId,
        meta: `${Number(getTabCount(tabId)) || rows.length || 0} 条记录`,
        timestamp: timestamp ? formatDateTime(timestamp) : '',
        count: Number(getTabCount(tabId)) || rows.length || 0,
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
});

// handleModuleClick / handleAdminNavClick / getTabsByGroup / handleOverviewTabClick /
// handleSidebarTabClick / handlePlaceholderAction 已迁移至 useDataAdminNavigation.js

// 分页总数只认「当前列表查询（含筛选）的 count」；全表计数（tabTotals）不参与分页。
// ⚠️ 2026-10-19 修：缺 count 时**不再**退化成当前页行数（否则翻页总数就跟着页长变），
// 回退顺序见 composables/resolve-query-total.js（查询 count → 全表计数 → 页长兜底）。
const totalRecordCount = computed(() =>
  resolveQueryTotal({
    queryTotal: tabQueryTotals[currentTab.value],
    tableTotal: getTabCount(currentTab.value),
    rowCount: currentData.value.length,
  }),
);

// 空状态三分支：无数据 / 筛选无结果 / 搜索无结果（plans/027 S3）。
// 判定顺序在纯函数里锁死：先搜索后筛选（hasActiveFilters 包含 searchQuery）。
const emptyState = computed(() => {
  if (!hasLoadedOnce.value) return null;
  return resolveEmptyState({
    totalCount: totalRecordCount.value,
    searchQuery: searchQuery.value,
    hasActiveFilters: hasActiveFilters.value,
    canCreate: canCreateCurrentTab.value && !isModerationTab.value,
    // 关键词在本表构造不出任何条件（只有编号/日期列）时，文案要说「搜不了」而不是「没有」
    unsearchable: isUnexecutableKeyword(currentTab.value, searchQuery.value, TAB_SEARCH_FIELDS),
    // 具体是「id: 形状与主键类型不符」还是「表里真没有文本列」—— 文案不能混为一谈
    unsearchableReason: describeUnexecutableKeyword(
      currentTab.value,
      searchQuery.value,
      TAB_SEARCH_FIELDS,
    ),
  });
});

/**
 * 空态动作分发（plans/042 C4）。
 * 所有分支都至少有一个出口：搜不到 → 去全部表搜 / 清空；筛选挡住 → 清除；
 * 真空表 → 新增（无权限时退化成去全部表搜）。
 */
const runEmptyStateAction = (actionId) => {
  if (actionId === EMPTY_ACTIONS.CREATE) {
    handleAdminCreate();
    return;
  }
  if (actionId === EMPTY_ACTIONS.GLOBAL_SEARCH) {
    searchScope.value = 'all';
    scheduleGlobalSearch();
    searchInputRef.value?.focus();
    return;
  }
  clearAllFilters();
};
const totalCountAllTables = computed(() => tabs.reduce((sum, tab) => sum + getTabCount(tab.id), 0));
const liveStatusCards = computed(() => [
  {
    id: 'uptime',
    label: '系统状态',
    value: '运行中',
    status: 'success',
    icon: Server,
    detail: `数据自动刷新 ${secondsUntilRefresh.value}s`,
  },
  {
    id: 'records',
    label: '总记录数',
    value: totalCountAllTables.value,
    status: 'info',
    icon: Database,
    detail: `${tabs.length} 个数据表`,
  },
  {
    id: 'pending',
    label: '待处理事项',
    value: diagnosticIssueCount.value,
    status: diagnosticIssueCount.value > 0 ? 'warning' : 'success',
    icon: ShieldCheck,
    detail: diagnosticIssueCount.value > 0 ? '需关注' : '一切正常',
  },
  {
    id: 'refresh',
    label: '最后刷新',
    value: lastRefreshClock.value,
    status: 'info',
    icon: RefreshCw,
    detail: lastRefreshedAt.value
      ? `${secondsUntilRefresh.value}s 后自动刷新`
      : '尚未刷新 · 首屏加载后自动更新',
  },
]);
// 分页
/**
 * 搜索态只拉了前 `SEARCH_RANK_WINDOW` 行候选窗口 ⇒ 可翻页数必须按窗口收敛，
 * 否则页脚按完整 count 画出 15 页、第 7 页起永远是空表，而且因为
 * totalCount > 0 连空态都不显示（2026-11-10 修）。
 *
 * `isRankedSearch` 是「列表确实被关键词过滤、且结果被客户端重排」的唯一判定：
 * `tab:` 是跳表语义（不产生查询条件）、构造不出条件的 `id:` 已被短路上报空态，
 * 两者都不该按窗口收敛，否则会把没被过滤的全量列表也砍到 120 条。
 */
const isRankedSearch = computed(() => {
  const parsed = parseSearchQuery(searchQuery.value);
  return (
    Boolean(parsed.value) &&
    parsed.mode !== SEARCH_MODE_TAB &&
    !isUnexecutableKeyword(currentTab.value, searchQuery.value, TAB_SEARCH_FIELDS)
  );
});
const rankedRowLimit = computed(() =>
  isRankedSearch.value
    ? Math.min(totalRecordCount.value, SEARCH_RANK_WINDOW)
    : totalRecordCount.value,
);
const totalPages = computed(() => Math.max(1, Math.ceil(rankedRowLimit.value / pageSize.value))); // 服务端已通过 range() 真分页返回当前页数据, 直接展示
const paginatedData = computed(() => currentData.value || []);

// 为每行缓存身份字符串,避免 v-for 中 itemIndex() O(N) 线性扫描
const rowIdentityCache = new WeakMap();
const getRowIdentity = (item) => {
  if (!item) return '';
  let id = rowIdentityCache.get(item);
  if (!id) {
    id = String(item.id || '');
    if (!id) id = `row-${Math.random().toString(36).slice(2, 10)}`;
    rowIdentityCache.set(item, id);
  }
  return id;
};

// 选择相关
const isAllSelected = computed(() => {
  return (
    selectAllResultsMode.value ||
    (paginatedData.value.length > 0 && paginatedData.value.every((item) => isSelected(item)))
  );
});

const setModerationPending = (itemId, pending) => {
  const id = String(itemId || '').trim();
  if (!id) return;
  if (pending) {
    if (!moderationPendingIds.value.includes(id)) {
      moderationPendingIds.value = [...moderationPendingIds.value, id];
    }
    return;
  }
  moderationPendingIds.value = moderationPendingIds.value.filter((entry) => entry !== id);
};

const isModerationActionPending = (itemId) => {
  const id = String(itemId || '').trim();
  if (!id) return false;
  return moderationPendingIds.value.includes(id);
};

const setLotteryActionPending = (itemId, pending) => {
  const id = String(itemId || '').trim();
  if (!id) return;
  if (pending) {
    if (!lotteryActionPendingIds.value.includes(id)) {
      lotteryActionPendingIds.value = [...lotteryActionPendingIds.value, id];
    }
    return;
  }
  lotteryActionPendingIds.value = lotteryActionPendingIds.value.filter((entry) => entry !== id);
};

const isLotteryActionPending = (itemId) => {
  const id = String(itemId || '').trim();
  return Boolean(id && lotteryActionPendingIds.value.includes(id));
};

// P1 修复: stripHtml / escapeHtml / hasHtmlTag / UUID_REGEX / EMAIL_REGEX
// 已从 composables/useDataAdminValidation.js 导入，此处删除重复定义

const pickWritableFields = (tabKey, payload) => {
  const allowList = TAB_WRITABLE_FIELDS[tabKey] || [];
  const next = {};
  allowList.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined) {
      next[key] = payload[key];
    }
  });
  return next;
};

const fetchNextNumericId = async (tabKey, fallbackRows = []) => {
  const table = dataConfig[tabKey]?.table;
  if (!table) return getNextNumericId(fallbackRows);

  try {
    const { data, error } = await supabase
      .from(table)
      .select('id')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    const currentMax = Number(data?.id || 0);
    return Number.isInteger(currentMax) && currentMax > 0
      ? currentMax + 1
      : getNextNumericId(fallbackRows);
  } catch (error) {
    logger.warn('data-admin', '获取下一个数字 ID 失败，使用当前页兜底:', error);
    return getNextNumericId(fallbackRows);
  }
};

// splitForumContent / normalizeNewsContent / validateDateString
// 已迁移至 composables/useDataAdminValidation.js, 此处不再重复定义

const buildNewsTemplate = () => {
  const title = String(editingItem.value.title || '').trim() || '请填写新闻标题';
  const date = editingItem.value.date || toDateInputValue(new Date());
  const author = String(editingItem.value.author || '').trim() || '编辑部';

  return [
    `${date}｜${title}`,
    '',
    '导语：用 1-2 句话概括本条新闻。',
    '',
    '重点内容',
    '- 要点 1：请填写具体内容',
    '- 要点 2：请填写具体内容',
    '- 要点 3：请填写具体内容',
    '',
    `作者：${author}`,
  ].join('\n');
};

const injectNewsTemplate = (forceOverwrite = false) => {
  if (!isNewsTab.value) return;
  const currentContent = String(editingItem.value.content || '').trim();
  if (!forceOverwrite && currentContent) return;
  editingItem.value.content = buildNewsTemplate();
  clearFieldError('content');
};

const generateExcerptFromContent = (forceOverwrite = false) => {
  if (!isNewsTab.value) return;
  const currentExcerpt = String(editingItem.value.excerpt || '').trim();
  if (!forceOverwrite && currentExcerpt) return;

  const plainContent = stripHtml(editingItem.value.content || '');
  if (!plainContent) {
    editingItem.value.excerpt = '';
    return;
  }

  editingItem.value.excerpt =
    plainContent.length > 80 ? `${plainContent.slice(0, 80)}...` : plainContent;
  clearFieldError('excerpt');
};

const regenerateNewsId = async () => {
  if (!isNewsTab.value || isEditing.value) return;
  editingItem.value.id = await fetchNextNumericId('news', dataStore.news);
  clearFieldError('id');
};

const regenerateAutoIdForCurrentTab = async () => {
  if (!canRegenerateAutoId.value) return;

  if (currentTab.value === 'news') {
    editingItem.value.id = await fetchNextNumericId('news', dataStore.news);
  } else if (currentTab.value === 'activities') {
    editingItem.value.id = await fetchNextNumericId('activities', dataStore.activities);
  } else if (currentTab.value === 'products') {
    editingItem.value.id = await fetchNextNumericId('products', dataStore.products);
  }

  clearFieldError('id');
};

// validateDateString / normalizeNewsContent / validateField / validateRequiredFields / validateNewsPayload
// 已迁移至 composables/useDataAdminValidation.js, 此处通过 createFieldValidator / createNewsPayloadValidator 工厂注入
// (具体注入点见 getTabCount 上方)

// 验证器工厂: 注入响应式状态依赖, 生成可调用的校验函数
// 这样验证逻辑可在 composable 中做单元测试, 且 DataAdmin.vue 不再持有校验实现
const validateField = createFieldValidator({
  getCurrentFields: () => currentFields.value,
  editingItemRef: editingItem,
  originalItemRef: editingOriginalItem,
  fieldErrors,
  getCurrentTab: () => currentTab.value,
  getIsEditing: () => isEditing.value,
  getBirthdayDraftInvalid: () => detailBirthdayDraftInvalid.value,
  clearFieldError,
  NEWS_CATEGORY_VALUES,
});
const validateRequiredFields = createRequiredFieldsValidator({
  getCurrentFields: () => currentFields.value,
  editingItemRef: editingItem,
  fieldErrors,
});
const validateNewsPayload = createNewsPayloadValidator({
  fieldErrors,
  getNewsRows: () => dataStore.news,
  getIsEditing: () => isEditing.value,
  getEditingItemId: () => editingItem.value?.id,
  NEWS_CATEGORY_VALUES,
});

// ==================== 方法 ====================
const getTabCount = (tabId) => {
  switch (tabId) {
    case 'users':
      return stats.totalUsers;
    case 'points':
      return tabTotals.points;
    case 'subscriptions':
      return tabTotals.subscriptions;
    case 'gifts':
      return tabTotals.gifts;
    case 'addresses':
      return tabTotals.addresses;
    case 'forum':
      return stats.totalPosts;
    case 'reportedPosts':
      return tabTotals.reportedPosts;
    case 'reviewPosts':
      return tabTotals.reviewPosts;
    case 'reviewComments':
      return tabTotals.reviewComments;
    case 'coreMemories':
      return tabTotals.coreMemories;
    case 'aiMemories':
      return tabTotals.aiMemories;
    case 'forumMemories':
      return tabTotals.forumMemories;
    case 'bolekModels':
      return stats.totalBolekModels;
    case 'lotteries':
      return stats.totalLotteries;
    case 'lotteryEntries':
      return stats.totalLotteryEntries;
    case 'lotteryDrawLogs':
      return stats.totalLotteryDrawLogs;
    case 'lotterySchedulerLogs':
      return stats.totalLotterySchedulerLogs;
    case 'lotteryNotificationJobs':
      return stats.totalLotteryNotificationJobs;
    case 'lotteryJoinAttempts':
      return stats.totalLotteryJoinAttempts;
    case 'news':
      return stats.totalNews;
    case 'activities':
      return stats.totalActivities;
    case 'products':
      return stats.totalProducts;
    default:
      return 0;
  }
};

// resetFiltersForTab / handleSearch / handleFilterChange / clearSearch / clearAllFilters
// 已迁移至 composables/useDataAdminFilterState.js (createFilterState 工厂)
//
// addChangeLogEntry / addRecentRecord / togglePinnedTab / isTabPinned / jumpToRecentRecord
// 已迁移至 composables/useDataAdminChangeLog.js (createChangeLogCenter 工厂)
// currentChangeLogEntries / currentPinnedTabs / recentRecordsForSidebar computeds 同样由工厂提供

const saveCurrentFilterView = async () => {
  const name = await dialog.prompt({
    title: '保存筛选视图',
    message: '请输入视图名称',
    placeholder: '例如：本周到期',
    defaultValue: '',
  });
  const normalizedName = String(name || '').trim();
  if (!normalizedName) return;
  const view = {
    id: `${Date.now()}`,
    name: normalizedName,
    search: searchQuery.value,
    status: statusFilter.value,
    dateFrom: dateFromFilter.value,
    dateTo: dateToFilter.value,
    advancedRules: activeAdvancedRules.value.map((rule) => ({ ...rule })),
  };
  savedFilterViews.value = {
    ...savedFilterViews.value,
    [currentTab.value]: [
      view,
      ...(savedFilterViews.value[currentTab.value] || []).filter(
        (item) => item.name !== normalizedName,
      ),
    ].slice(0, 8),
  };
  persistSavedViews();
  showToast('筛选视图已保存', 'success');
};

const applySavedFilterView = (view) => {
  searchQuery.value = view.search || '';
  statusFilter.value = view.status || '';
  dateFromFilter.value = view.dateFrom || '';
  dateToFilter.value = view.dateTo || '';
  advancedFilterRules.value = Array.isArray(view.advancedRules)
    ? view.advancedRules.map((rule) => ({ ...rule }))
    : [];
  handleFilterChange();
};

const removeSavedFilterView = (viewId) => {
  savedFilterViews.value = {
    ...savedFilterViews.value,
    [currentTab.value]: (savedFilterViews.value[currentTab.value] || []).filter(
      (view) => view.id !== viewId,
    ),
  };
  persistSavedViews();
};

const addAdvancedFilterRule = () => {
  const firstField = currentColumns.value[0]?.key || currentFields.value[0]?.key || 'id';
  advancedFilterRules.value = [
    ...advancedFilterRules.value,
    { id: `${Date.now()}`, field: firstField, operator: 'contains', value: '' },
  ];
};

const removeAdvancedFilterRule = (ruleId) => {
  // 与「生效条件 chips」同一条移除路径（plans/042 A4），避免两处各写一遍过滤逻辑
  removeFilterCondition(`${RULE_CHIP_PREFIX}${ruleId}`);
};

const setColumnVisible = (columnKey, visible) => {
  const current = columnSettings.value[currentTab.value] || {
    visibleKeys: currentColumns.value.map((col) => col.key),
    orderKeys: currentColumns.value.map((col) => col.key),
  };
  const visibleKeys = new Set(current.visibleKeys || []);
  if (visible) visibleKeys.add(columnKey);
  else visibleKeys.delete(columnKey);
  columnSettings.value = {
    ...columnSettings.value,
    [currentTab.value]: {
      visibleKeys: currentColumns.value
        .filter((col) => visibleKeys.has(col.key))
        .map((col) => col.key),
      orderKeys: current.orderKeys || currentColumns.value.map((col) => col.key),
    },
  };
  persistColumnSettings();
};

const moveColumn = (columnKey, direction) => {
  const current = columnSettings.value[currentTab.value] || {
    visibleKeys: currentColumns.value.map((col) => col.key),
    orderKeys: currentColumns.value.map((col) => col.key),
  };
  const orderKeys = [...(current.orderKeys || currentColumns.value.map((col) => col.key))];
  const index = orderKeys.indexOf(columnKey);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= orderKeys.length) return;
  [orderKeys[index], orderKeys[nextIndex]] = [orderKeys[nextIndex], orderKeys[index]];
  columnSettings.value = {
    ...columnSettings.value,
    [currentTab.value]: {
      visibleKeys: current.visibleKeys || currentColumns.value.map((col) => col.key),
      orderKeys,
    },
  };
  persistColumnSettings();
};

const resetColumnSettings = () => {
  const next = { ...columnSettings.value };
  delete next[currentTab.value];
  columnSettings.value = next;
  persistColumnSettings();
};

// switchTab / handleModuleClick / handleAdminNavClick / handleSidebarTabClick /
// handleOverviewTabClick / handlePlaceholderAction / syncModuleFromSection / getTabsByGroup /
// activeModule / sidebarModules / currentModule / currentModuleTabIds / currentAdminPageMeta
// 已迁移至 composables/useDataAdminNavigation.js (createNavigationCenter)
// 由下方工厂注入

// createChangeLogCenter 已移至 createNavigationCenter 之后注入 (依赖 switchTab)
// 见下方 "变更日志中心注入" 区块

const copyTextToClipboard = async (content) => {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(content);
    return;
  }
  const textArea = document.createElement('textarea');
  textArea.value = content;
  textArea.style.position = 'fixed';
  textArea.style.left = '-9999px';
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  document.execCommand('copy');
  document.body.removeChild(textArea);
};

const copyAddressBundle = async () => {
  const content = addressBundleText.value;
  if (!content) {
    showToast('暂无可复制的收件信息', 'error');
    return;
  }

  try {
    await copyTextToClipboard(content);
    showToast('收件信息已复制', 'success');
  } catch (error) {
    logger.error('data-admin', '复制收件信息失败:', error);
    showToast('复制失败，请手动复制', 'error');
  }
};

const setImageUploadPending = (fieldKey, pending) => {
  const key = String(fieldKey || '').trim();
  if (!key) return;
  if (pending) {
    if (!uploadingImageFields.value.includes(key)) {
      uploadingImageFields.value = [...uploadingImageFields.value, key];
    }
    return;
  }
  uploadingImageFields.value = uploadingImageFields.value.filter((item) => item !== key);
};

const isImageUploadPending = (fieldKey) => {
  const key = String(fieldKey || '').trim();
  return Boolean(key && uploadingImageFields.value.includes(key));
};

const clearImageField = (fieldKey) => {
  editingItem.value[fieldKey] = '';
  clearFieldError(fieldKey);
};

const copyImageValue = async (fieldKey) => {
  const content = String(editingItem.value?.[fieldKey] || '').trim();
  if (!content) {
    showToast('暂无图片链接可复制', 'error');
    return;
  }

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(content);
    } else {
      const textArea = document.createElement('textarea');
      textArea.value = content;
      textArea.style.position = 'fixed';
      textArea.style.left = '-9999px';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
    }
    showToast('图片链接已复制', 'success');
  } catch (error) {
    logger.error('data-admin', '复制图片链接失败:', error);
    showToast('复制失败，请手动复制', 'error');
  }
};

const handleAdminImageUpload = async (event, field) => {
  const input = event?.target;
  const file = input?.files?.[0] || null;
  if (!file) return;

  try {
    assertAdminAction();
    if (!isCloudinaryNoteUploadConfigured()) {
      throw new Error('请先配置 Cloudinary 后再上传图片');
    }
    if (!String(file.type || '').startsWith('image/')) {
      throw new Error('仅支持上传图片文件');
    }

    const fieldKey = field.key;
    setImageUploadPending(fieldKey, true);
    const uploaded = await uploadImageToCloudinary(file, {
      folder: `boh-cloud-plus/admin-${currentTab.value}`,
    });
    if (!uploaded.url) {
      throw new Error('Cloud 上传成功但没有返回图片地址');
    }
    editingItem.value[fieldKey] = uploaded.url;
    clearFieldError(fieldKey);
    showToast('图片已上传到 Cloud', 'success');
  } catch (error) {
    logger.error('data-admin', '管理员图片上传失败:', error);
    showToast('图片上传失败: ' + buildActionErrorMessage(error, '图片上传失败'), 'error');
  } finally {
    setImageUploadPending(field?.key, false);
    if (input) input.value = '';
  }
};

const sortBy = (key) => {
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortKey.value = key;
    sortOrder.value = 'asc';
  }
  currentPage.value = 1;
  fetchTabData(currentTab.value);
};

const isSelected = (item) => {
  return selectedItems.value.some((selected) => selected.id === item.id);
};

const toggleSelect = (item) => {
  const index = selectedItems.value.findIndex((selected) => selected.id === item.id);
  if (index > -1) {
    selectedItems.value.splice(index, 1);
  } else {
    selectedItems.value.push(item);
  }
};

// 主题切换统一走 themeManager（唯一写入点：html[data-theme] + html.dark + boh-theme）。
// 这里曾经直写 documentElement 并把偏好另存到 localStorage['dm-theme']，形成第二套主题真相源，
// 后果是"用户在站内显式选了浅色、系统是暗色时，后台仍变暗"。
const toggleAdminTheme = (forced) => {
  const nextDark = typeof forced === 'boolean' ? forced : !themeManager.isDark();
  themeManager.setTheme(nextDark ? 'dark' : 'light');
};

const toggleSelectAll = () => {
  if (selectAllResultsMode.value) {
    // 已全选所有结果时，再次点击 = 取消全选
    selectAllResultsMode.value = false;
    selectedItems.value = [];
    return;
  }
  if (isAllSelected.value) {
    selectedItems.value = selectedItems.value.filter(
      (selected) => !paginatedData.value.some((item) => item.id === selected.id),
    );
  } else {
    const newSelections = paginatedData.value.filter((item) => !isSelected(item));
    selectedItems.value.push(...newSelections);
  }
};

// Shift 区间选择（plans/027 4.2）：记录上次勾选行下标，Shift 勾选/反选区间。
// ⚠️ 必须挂 @click 而不是 @change：change 是普通 Event 不带 shiftKey，
// 区间分支会永远走不到（探针实测）。命中区间时 preventDefault 阻止原生翻转，
// 由 :checked 响应式接管；非 Shift 保持原生 toggle。
const lastSelectedIndex = ref(-1);
const onRowCheckboxChange = (item, event) => {
  const idx = paginatedData.value.findIndex((row) => getRowIdentity(row) === getRowIdentity(item));
  const useRange = Boolean(event?.shiftKey && lastSelectedIndex.value >= 0 && idx >= 0);
  if (useRange) event.preventDefault();
  if (useRange) {
    const [from, to] = [lastSelectedIndex.value, idx].sort((a, b) => a - b);
    const range = paginatedData.value.slice(from, to + 1);
    const shouldSelect = !isSelected(item);
    range.forEach((row) => {
      if (shouldSelect && !isSelected(row)) {
        selectedItems.value.push(row);
      } else if (!shouldSelect && isSelected(row)) {
        selectedItems.value = selectedItems.value.filter(
          (r) => getRowIdentity(r) !== getRowIdentity(row),
        );
      }
    });
  } else {
    toggleSelect(item);
  }
  lastSelectedIndex.value = idx;
};

// 切 tab / 翻页 / 改筛选后，旧页的下标锚点已失效；不重置会让首次 Shift 选中
// 一个用户看不见的区间（plans/027 B 批审查 P2）。
watch([currentTab, currentPage, searchQuery, statusFilter, dateFromFilter, dateToFilter], () => {
  lastSelectedIndex.value = -1;
});

const clearAllSelection = () => {
  selectAllResultsMode.value = false;
  selectedItems.value = [];
  lastSelectedIndex.value = -1;
};

const isFieldDisabled = (field) => {
  if (field.disabled) return true;

  if (currentTab.value === 'news' && field.key === 'id') return true;

  if (currentTab.value === 'gifts') {
    const alwaysReadonly = ['username', 'shipping_recipient', 'shipping_phone', 'shipping_address'];
    if (alwaysReadonly.includes(field.key)) return true;
    // 编辑礼物时不允许更换所属用户；新增时可填写 user_id。
    if (isEditing.value && field.key === 'user_id') return true;
  }

  // posterRequests 页签已下线（2026-11-14），其「编辑态禁止换人」的守卫一并移除。
  return false;
};

const extractPostTitle = (post) => {
  const explicitTitle = String(post?.title || '').trim();
  if (explicitTitle) return explicitTitle;

  const content = String(post?.content || '').trim();
  if (!content) return '（无标题）';

  const bracketTitle = content.match(/^【([^】\n]{1,80})】/);
  if (bracketTitle?.[1]) return bracketTitle[1].trim();

  const firstLine = content.split('\n').find((line) => line.trim());
  if (!firstLine) return '（无标题）';

  return firstLine.trim().slice(0, 40);
};

const collectReportSummary = (reports = []) => {
  const normalizedReports = Array.isArray(reports) ? reports : [];
  const activeReports = normalizedReports.filter(
    (report) => String(report?.status || '').trim() === 'active',
  );
  const displayReports = activeReports.length > 0 ? activeReports : normalizedReports;

  const reasons = [];
  const seenReasons = new Set();
  let latestReportAt = '';

  displayReports.forEach((report) => {
    const reason = String(report?.reason || '').trim();
    if (reason && !seenReasons.has(reason)) {
      seenReasons.add(reason);
      reasons.push(reason);
    }

    const createdAt = String(report?.created_at || '').trim();
    if (createdAt) {
      const createdTs = Date.parse(createdAt);
      const latestTs = Date.parse(latestReportAt || '');
      if (Number.isFinite(createdTs) && (!Number.isFinite(latestTs) || createdTs > latestTs)) {
        latestReportAt = createdAt;
      }
    }
  });

  return {
    activeReportCount: activeReports.length || normalizedReports.length,
    reportReasons: reasons,
    latestReportAt,
  };
};

// 官方事实/新闻/活动保存后即时同步（收口在 core-memory-api::syncKnowledgeSources；
// 夜间 cron 兜底全量 —— 2026-10-17 layering 棘轮：视图层禁止直连 functions.invoke）
const syncCoreMemoriesIndex = async () => {
  try {
    await syncKnowledgeSources(['core_memory']);
  } catch (error) {
    logger.warn('data-admin', '同步官方事实向量索引失败:', error);
  }
};

const syncSiteContentIndex = async () => {
  try {
    await syncKnowledgeSources(['site_news', 'site_activity']);
  } catch (error) {
    logger.warn('data-admin', '同步新闻/活动向量索引失败:', error);
  }
};

// 论坛事实卡审核通过后即时同步（2026-10-19）：pending_review → active 不经过
// DB 归档触发器（切片从未建过），只靠夜间 cron 的话审核闭环要等一天 —— 保存即补索引。
// 仅 active 需要同步：archived/rejected 由「事实卡根本没被 sync 选中」天然退出检索。
const syncForumMemoryIndex = async () => {
  try {
    await syncKnowledgeSources(['forum_memory']);
  } catch (error) {
    logger.warn('data-admin', '同步论坛事实卡向量索引失败:', error);
  }
};

// sanitizeSearchTerm / buildSearchFilters / normalizeFilterValue / ALLOWED_ADVANCED_OPERATORS
// applyAdvancedFilters / applySearchAndSort / buildSearchFiltersForKeyword / getSearchablePreviewFields
// 已迁移至 composables/useDataAdminFilters.js
// 本文件中:
//   - sanitizeSearchTerm -> sanitizeSearchTermUtil (导入别名)
//   - buildSearchFilters(tabId) -> buildSearchFiltersUtil(tabId, searchQuery.value, TAB_SEARCH_FIELDS)
//   - applySearchAndSort(query, tabId) -> applySearchAndSortUtil({ query, tabId, ...全部状态 })
//   - buildSearchFiltersForKeyword(tab.id, kw) -> buildSearchFiltersUtil(tab.id, kw, TAB_SEARCH_FIELDS)
//   - getSearchablePreviewFields(tab.id) -> getSearchablePreviewFieldsUtil(tab.id, dataConfig, TAB_SEARCH_FIELDS)

// 跨表搜索已迁移至 composables/useDataAdminGlobalSearch.js (createGlobalSearchCenter)
// globalSearchResults / globalSearchGroups / isGlobalSearching / showGlobalSearchPanel /
// runGlobalSearch / openGlobalSearchResult 由下方 createGlobalSearchCenter 工厂注入
// 关键词与范围只有一份：searchQuery + searchScope（plans/042 A1）

const paginateQuery = (query) => {
  const limit = Math.max(1, Number(pageSize.value) || 20);
  const from = Math.max(0, (Math.max(1, Number(currentPage.value) || 1) - 1) * limit);
  return query.range(from, from + limit - 1);
};

/** 有搜索词时拉固定候选窗口（口径常量在 currentPage 旁边：分页数要按它收敛） */
const fetchPageQuery = (query) =>
  isRankedSearch.value ? query.range(0, SEARCH_RANK_WINDOW - 1) : paginateQuery(query);

const normalizeJoinedObject = (value) => (Array.isArray(value) ? value[0] || {} : value || {});

const getLotteryDrawDelayLabel = (lottery) => {
  const planned = Date.parse(lottery?.draw_at || '');
  const actual = Date.parse(lottery?.drawn_at || '');
  if (!Number.isFinite(planned)) return '未设置';
  if (!Number.isFinite(actual)) {
    if (String(lottery?.status || '') === 'open' && planned <= Date.now()) return '待调度';
    return '未开奖';
  }
  const diffSeconds = Math.max(0, Math.round((actual - planned) / 1000));
  if (diffSeconds <= 60) return '准点';
  const diffMinutes = Math.ceil(diffSeconds / 60);
  return `延迟 ${diffMinutes} 分钟`;
};

const getSchedulerRunSourceLabel = (value) => {
  const source = String(value || '').trim();
  if (source === 'manual_admin') return '手动补跑';
  if (source === 'scheduled') return '定时任务';
  return source || '未知';
};

const getDurationLabel = (durationMs) => {
  const value = Number(durationMs);
  if (!Number.isFinite(value) || value < 0) return '-';
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(1)} s`;
};

const updateCountsForTab = (tabId, total) => {
  // 列表查询结果数：写入查询专用槽位，不污染全表计数 tabTotals。
  // ⚠️ 缺 count（undefined/null）时**不写**：写 0 会把页脚总数清零，
  // 写 rows.length 会让总数随翻页变化（2026-10-19 报障的根因）。
  const value = Number(total);
  if (!Number.isFinite(value)) return;
  tabQueryTotals[tabId] = Math.max(0, value);
};

const getTabFetchCacheKey = (tabId = currentTab.value) =>
  JSON.stringify({
    tabId,
    page: currentPage.value,
    pageSize: pageSize.value,
    search: searchQuery.value,
    status: statusFilter.value,
    dateFrom: dateFromFilter.value,
    dateTo: dateToFilter.value,
    sortKey: sortKey.value,
    sortOrder: sortOrder.value,
    advancedRules: advancedFilterRules.value,
  });

const clearTabFetchCache = (tabId = '') => {
  Object.keys(tabFetchCache).forEach((key) => {
    if (!tabId || key.includes(`"tabId":"${tabId}"`)) {
      delete tabFetchCache[key];
    }
  });
  // 状态分布计数与列表缓存同生命周期：归档/删除/新增后必须重算，否则 chips 停在旧数
  if (!tabId) {
    Object.keys(statusBreakdownCache).forEach((key) => delete statusBreakdownCache[key]);
  } else {
    delete statusBreakdownCache[tabId];
  }
  if (!tabId) {
    brokenCardImages.value = new Set();
  }
};

const assignTabRows = (tabId, rows, total) => {
  dataStore[tabId] = rows;
  hasLoadedOnce.value = true;
  const nextTotal = Number.isFinite(Number(total)) ? Number(total) : rows.length;
  updateCountsForTab(tabId, nextTotal);
  // 状态分布走服务端全量计数：挂在 assignTabRows 上 ⇒ 所有查询分支（含 users/forum 等
  // 提前 return 的分支）都会触发；签名相同则不重算（翻页零成本）。
  void fetchStatusBreakdownCounts(tabId);
  if (tabId === currentTab.value) {
    tabFetchCache[getTabFetchCacheKey(tabId)] = {
      rows: [...rows],
      total: nextTotal,
      cachedAt: Date.now(),
    };
  }
};

const runAfterFirstPaint = (callback) => {
  if (typeof window === 'undefined') return;
  const runner = () => callback();
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(runner, { timeout: 1200 });
    return;
  }
  window.setTimeout(runner, 160);
};

const fetchCount = async (table, configure = (query) => query) => {
  const { count, error } = await configure(
    supabase.from(table).select('id', { count: 'exact', head: true }),
  );
  if (error) throw error;
  return count || 0;
};

const fetchStats = async () => {
  const applyCountMap = (countMap = {}) => {
    Object.entries(countMap).forEach(([key, value]) => {
      if (key === 'ok' || key === 'code') return;
      if (key === 'activeSubscriptions') {
        stats.totalSubscriptions = Number(value || 0);
        return;
      }
      if (Object.prototype.hasOwnProperty.call(tabTotals, key)) {
        setTabTotal(key, value);
      }
    });

    // tabTotals 只初始化 tabs 数组里的 tab；lotteryDrawLogs / lotteryNotificationJobs /
    // lotteryJoinAttempts 这些已合并的旧 tab 不在其中 ⇒ 直接赋值 undefined 会让
    // 概览「待处理事项」变成 NaN（截图 batch-d-detail.png 实测）。统一按 0 兜底。
    const totalOf = (key) => {
      const value = Number(tabTotals[key]);
      return Number.isFinite(value) ? value : 0;
    };
    stats.totalUsers = totalOf('users');
    stats.totalPosts = totalOf('forum');
    stats.totalCoreMemories = totalOf('coreMemories');
    stats.totalBolekModels = totalOf('bolekModels');
    stats.totalLotteries = totalOf('lotteries');
    stats.totalLotteryEntries = totalOf('lotteryEntries');
    stats.totalLotteryDrawLogs = totalOf('lotteryDrawLogs');
    stats.totalLotterySchedulerLogs = totalOf('lotterySchedulerLogs');
    stats.totalLotteryNotificationJobs = totalOf('lotteryNotificationJobs');
    stats.totalLotteryJoinAttempts = totalOf('lotteryJoinAttempts');
    stats.totalNews = totalOf('news');
    stats.totalActivities = totalOf('activities');
    stats.totalProducts = totalOf('products');
  };

  const { data: rpcCounts, error: rpcCountsError } = await supabase.rpc(
    'admin_data_management_counts',
  );
  if (!rpcCountsError && rpcCounts?.ok) {
    applyCountMap(rpcCounts);
    // The overview RPC predates derived reporting views; keep this new tab's count accurate.
    try {
      const { count, error } = await supabase
        .from('lottery_failure_stats')
        .select('id', { count: 'exact', head: true });
      if (!error) setTabTotal('lotteryFailureStats', count || 0);
    } catch (error) {
      logger.warn('data-admin', '获取抽奖失败统计数量失败:', error);
    }
    // AI 沉淀记忆 / 论坛事实卡是 2026-10-18 新增 tab，概览 RPC（admin_data_management_counts）
    // 还没这两列 —— 沿用 lotteryFailureStats 的「RPC 之后补一枪计数」口径。
    try {
      setTabTotal('aiMemories', await fetchCount('boh_ai_shared_memories'));
    } catch (error) {
      logger.warn('data-admin', '获取 AI 沉淀记忆数量失败:', error);
    }
    try {
      setTabTotal('forumMemories', await fetchCount('boh_ai_forum_memories'));
    } catch (error) {
      logger.warn('data-admin', '获取论坛事实卡数量失败:', error);
    }
    return;
  }
  if (
    rpcCountsError &&
    !isMissingRpcFunctionError(rpcCountsError, 'admin_data_management_counts')
  ) {
    logger.warn('data-admin', '获取数据管理统计 RPC 失败，回退到 head count:', rpcCountsError);
  }

  const nowIso = new Date().toISOString();
  const countTasks = {
    users: fetchCount('profiles'),
    points: fetchCount('profiles'),
    subscriptions: fetchCount('user_subscriptions'),
    activeSubscriptions: fetchCount('user_subscriptions', (query) =>
      query.eq('status', 'active').gt('expires_at', nowIso),
    ),
    gifts: fetchCount('user_gifts'),
    forum: fetchCount('posts'),
    reportedPosts: fetchCount('posts', (query) => query.eq('status', 'limited')),
    reviewPosts: fetchCount('posts', (query) => query.ilike('status', 'rejected')),
    reviewComments: fetchCount('comments', (query) => query.ilike('status', 'rejected')),
    coreMemories: fetchCount('boh_ai_core_memories'),
    aiMemories: fetchCount('boh_ai_shared_memories'),
    forumMemories: fetchCount('boh_ai_forum_memories'),
    // 与列表查询共用同一个排除口径，否则会出现「列表 8 行、计数 10 条」
    bolekModels: fetchCount('bolek_model_configs', excludeInternalBolekModes),
    lotteries: fetchCount('lotteries'),
    lotteryEntries: fetchCount('lottery_entries'),
    lotteryDrawLogs: fetchCount('lottery_draw_logs'),
    lotteryFailureStats: fetchCount('lottery_failure_stats'),
    lotterySchedulerLogs: fetchCount('lottery_scheduler_logs'),
    lotteryNotificationJobs: fetchCount('lottery_notification_jobs'),
    lotteryJoinAttempts: fetchCount('lottery_join_attempts'),
    news: fetchCount('news'),
    activities: fetchCount('activities'),
    products: fetchCount('products'),
  };

  const entries = await Promise.allSettled(
    Object.entries(countTasks).map(async ([key, task]) => [key, await task]),
  );

  const fallbackCounts = {};
  entries.forEach((entry) => {
    if (entry.status !== 'fulfilled') {
      logger.warn('data-admin', '获取数据管理统计失败:', entry.reason);
      return;
    }
    const [key, value] = entry.value;
    fallbackCounts[key] = value;
  });

  applyCountMap(fallbackCounts);
};

// 敏感用户数据缓存。2026-11-11 起改按**当前页 id** 精确取：
// 原实现固定 p_limit:500 拉全量再按 id 合并，用户超过 500 人时排在后面的人
// 邮箱/收货信息静默为空（不报错、不提示）。现在只问这几个人，与总人数无关。
const SENSITIVE_USERS_CACHE_TTL = 90 * 1000;
/** 按 id 集合做 key 后条目会随翻页增长（每页一个 key），必须封顶 + 清过期 */
const SENSITIVE_USERS_CACHE_MAX = 24;
const sensitiveUsersCacheMap = new Map();

const pruneSensitiveUsersCache = () => {
  const now = Date.now();
  for (const [key, entry] of sensitiveUsersCacheMap) {
    if (!entry.pending && now - entry.fetchedAt >= SENSITIVE_USERS_CACHE_TTL) {
      sensitiveUsersCacheMap.delete(key);
    }
  }
  while (sensitiveUsersCacheMap.size > SENSITIVE_USERS_CACHE_MAX) {
    // Map 迭代按插入顺序 ⇒ 先找到的就是最旧的；在飞的请求不淘汰
    const oldest = [...sensitiveUsersCacheMap.entries()].find(([, entry]) => !entry.pending);
    if (!oldest) break;
    sensitiveUsersCacheMap.delete(oldest[0]);
  }
};

const buildSensitiveCacheKey = ({ p_search, p_limit, p_ids }) => {
  if (Array.isArray(p_ids) && p_ids.length) return `ids:${[...p_ids].sort().join(',')}`;
  return `${p_search === null ? '' : String(p_search)}|${Math.max(1, Number(p_limit) || 500)}`;
};

const fetchSensitiveUsers = async ({ p_search = null, p_limit = 500, p_ids = null } = {}) => {
  const key = buildSensitiveCacheKey({ p_search, p_limit, p_ids });
  const now = Date.now();
  const cached = sensitiveUsersCacheMap.get(key);
  if (cached?.data && now - cached.fetchedAt < SENSITIVE_USERS_CACHE_TTL) {
    return cached.data;
  }
  if (cached?.pending) return cached.pending;

  const entry = { data: null, fetchedAt: 0, pending: null };
  sensitiveUsersCacheMap.set(key, entry);
  pruneSensitiveUsersCache();
  entry.pending = supabase
    .rpc('admin_list_users_with_sensitive', { p_search, p_limit, p_ids })
    .then(({ data, error }) => {
      /* 以前这里只取 data、不看 error：RPC 被拒或报错时 data 为 null，
         列表上的邮箱/收货信息就整片空白，而控制台也没有任何线索。
         不抛错（否则整页列表加载失败），但必须留下可查的痕迹。 */
      if (error) {
        logger.warn('data-admin', '敏感用户信息获取失败（列表仍可用）:', error);
        // 清掉 pending，否则这条失败结果会被当成缓存一直复用、永不重试
        entry.pending = null;
        entry.data = null;
        return [];
      }
      entry.data = Array.isArray(data) ? data : [];
      entry.fetchedAt = Date.now();
      entry.pending = null;
      return entry.data;
    })
    .catch((error) => {
      entry.pending = null;
      throw error;
    });
  return entry.pending;
};

const flushSensitiveUsersCache = () => {
  sensitiveUsersCacheMap.clear();
};

/**
 * 礼物列表与详情共用的富化链：拍平 profile.username，并按 address_id/默认地址补收货信息。
 * 详情直链可能拿到未带 join 的原始行，此时只用同一敏感用户 RPC 补 username，不另写映射。
 */
const enrichGiftRows = async (giftRows = []) => {
  const normalizedGifts = Array.isArray(giftRows) ? giftRows : [];
  const enrichedRows = normalizedGifts.map((gift) => {
    const { profile: rawProfile, ...restGift } = gift;
    const profile = normalizeJoinedObject(rawProfile);
    return {
      ...restGift,
      username: profile.username || '-',
      shipping_recipient: '-',
      shipping_phone: '-',
      shipping_address: '-',
      gift_scope_label: gift.is_active ? '当前礼物' : '历史礼物',
      completed_at:
        gift.gift_status === 'completed'
          ? gift.completed_at || gift.updated_at || gift.created_at
          : null,
    };
  });

  const giftUserIds = [...new Set(normalizedGifts.map((gift) => gift.user_id).filter(Boolean))];
  if (giftUserIds.length === 0) return enrichedRows;

  try {
    const missingUsernameIds = enrichedRows
      .filter((row) => (!row.username || row.username === '-') && row.user_id)
      .map((row) => row.user_id);
    // reassigned below when sensitive usernames are backfilled — must be let
    let sensitiveMap = new Map();
    if (missingUsernameIds.length > 0) {
      const sensitiveList = await fetchSensitiveUsers({ p_ids: missingUsernameIds });
      sensitiveMap = new Map((sensitiveList || []).map((user) => [user.id, user]));
      enrichedRows.forEach((row) => {
        const username = sensitiveMap.get(row.user_id)?.username;
        if (username) row.username = username;
      });
    }

    // 地址管理是唯一地址源：绑定地址优先，否则取默认/最新地址。
    const { data: addressList, error: addressError } = await supabase
      .from('user_addresses')
      .select('id, user_id, recipient, phone, region, detail, is_default, created_at')
      .in('user_id', giftUserIds)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });
    if (addressError) throw addressError;

    const addressMap = new Map();
    (addressList || []).forEach((address) => {
      if (!addressMap.has(address.user_id)) addressMap.set(address.user_id, []);
      addressMap.get(address.user_id).push(address);
    });
    enrichedRows.forEach((row) => {
      const userAddresses = addressMap.get(row.user_id);
      if (!userAddresses?.length) return;
      const matched = row.address_id
        ? userAddresses.find((address) => address.id === row.address_id) || userAddresses[0]
        : userAddresses[0];
      row.shipping_recipient = matched.recipient || '-';
      row.shipping_phone = matched.phone || '-';
      const region = matched.region ? `${matched.region} ` : '';
      row.shipping_address = (region + (matched.detail || '')).trim() || '-';
      row.address_count = userAddresses.length;
    });
  } catch (error) {
    logger.warn('data-admin', '获取礼物用户名或收货信息失败:', error);
  }

  return enrichedRows;
};

// tab 级基础过滤（列表查询与状态分布计数必须同源，否则 chips 与列表对不上）
const applyTabBaseFilters = (query, tabId) => {
  if (tabId === 'reportedPosts') return query.eq('status', 'limited');
  if (tabId === 'reviewPosts') return query.ilike('status', 'rejected');
  if (tabId === 'reviewComments') return query.ilike('status', 'rejected');
  if (tabId === 'bolekModels') return excludeInternalBolekModes(query);
  return query;
};

const fetchTabData = async (tabId = currentTab.value, options = {}) => {
  const cacheKey = getTabFetchCacheKey(tabId);
  const cached = options.useCache ? tabFetchCache[cacheKey] : null;
  if (cached && Date.now() - Number(cached.cachedAt || 0) < CACHE_TTL) {
    dataStore[tabId] = [...cached.rows];
    updateCountsForTab(tabId, cached.total);
    return;
  }

  isFilterLoading.value = true;

  const fetchId = activeFetchId.value + 1;
  activeFetchId.value = fetchId;
  isLoading.value = true;

  try {
    const table = dataConfig[tabId]?.table;
    const selectColumns = TAB_SELECT_COLUMNS[tabId];
    if (!table || !selectColumns) {
      // page 型 tab（不在 dataConfig）本就没有查询配置，静默跳过是预期行为；
      // 但「在 dataConfig 里有表、却缺 TAB_SELECT_COLUMNS」属于配置漏配 ——
      // 此前表现为页签永远空列表、连请求都不发（2026-10-16 活动报名明细事故），
      // 这里留明账而不是假装「暂无数据」。护栏见 tests/unit/data-admin-tab-config-coverage.test.js。
      if (table) {
        logger.warn('data-admin', `页签 ${tabId} 缺少 TAB_SELECT_COLUMNS 配置，列表将保持为空`);
      }
      return;
    }

    /* 关键词在这张表上**构造不出任何条件**时，必须短路成 0 条：
       `applySearchAndSort` 在条件为空时只是「不加过滤」，列表会原样显示全表 ——
       搜索框里有词、结果却是全部数据，看起来就是「搜索没反应」。
       覆盖两种情形：`id:` 形状不合法（主键是 uuid / bigint，没有 ilike），
       以及这张表全是 uuid/date 列、关键词匹配不上任何一列的形态。 */
    if (isUnexecutableKeyword(tabId, searchQuery.value, TAB_SEARCH_FIELDS)) {
      assignTabRows(tabId, [], 0);
      return;
    }

    let query = supabase.from(table).select(selectColumns, { count: 'exact' });
    query = applyTabBaseFilters(query, tabId);

    let { data, error, count } = await fetchPageQuery(
      applySearchAndSortUtil({
        query,
        tabId,
        keyword: searchQuery.value,
        statusFilter: statusFilter.value,
        dateFrom: dateFromFilter.value,
        dateTo: dateToFilter.value,
        advancedRules: activeAdvancedRules.value,
        sortKey: sortKey.value,
        sortOrder: sortOrder.value,
        configs: {
          tabSearchFields: TAB_SEARCH_FIELDS,
          statusFilterFields: STATUS_FILTER_FIELDS,
          dateFilterFields: DATE_FILTER_FIELDS,
          tabSortColumns: TAB_SORT_COLUMNS,
          tabDefaultSort: TAB_DEFAULT_SORT,
        },
        allowedAdvancedFields: (currentColumns.value || [])
          .filter((c) => !c.virtual)
          .map((c) => c.key),
      }),
    );

    if (tabId === 'lotteries' && error && isMissingLotteryObservabilitySchemaError(error)) {
      logger.warn('data-admin', '抽奖观测字段尚未部署，使用旧字段兜底加载:', error);
      let fallbackQuery = supabase
        .from(table)
        .select(LOTTERY_LEGACY_SELECT_COLUMNS, { count: 'exact' });
      ({ data, error, count } = await fetchPageQuery(
        applySearchAndSortUtil({
          query: fallbackQuery,
          tabId,
          keyword: searchQuery.value,
          statusFilter: statusFilter.value,
          dateFrom: dateFromFilter.value,
          dateTo: dateToFilter.value,
          advancedRules: activeAdvancedRules.value,
          sortKey: sortKey.value,
          sortOrder: sortOrder.value,
          configs: {
            tabSearchFields: TAB_SEARCH_FIELDS,
            statusFilterFields: STATUS_FILTER_FIELDS,
            dateFilterFields: DATE_FILTER_FIELDS,
            tabSortColumns: TAB_SORT_COLUMNS,
            tabDefaultSort: TAB_DEFAULT_SORT,
          },
          allowedAdvancedFields: (currentColumns.value || [])
            .filter((c) => !c.virtual)
            .map((c) => c.key),
        }),
      ));
    }

    if (fetchId !== activeFetchId.value) return;
    if (error) throw error;

    let rows = Array.isArray(data) ? data : [];
    const offset = Math.max(
      0,
      ((Number(currentPage.value) || 1) - 1) * (Number(pageSize.value) || 20),
    );

    /* 搜索态：候选窗口是「前 120 条里最相关的」，这里切出当前页。
       无关键词时不重排，保持数据库的排序口径（sortKey / tabDefaultSort）。 */
    const rankKeyword = searchTermOf(searchQuery.value);
    if (isRankedSearch.value && rankKeyword) {
      const pageLimit = Math.max(1, Number(pageSize.value) || 20);
      rows = rankRows(rows, rankKeyword, { fields: TAB_SEARCH_FIELDS[tabId] || [] }).slice(
        offset,
        offset + pageLimit,
      );
    }

    if (tabId === 'users' || tabId === 'points') {
      // H-1 修复：profiles 敏感字段已通过列级权限收窄，
      // 通过 admin_list_users_with_sensitive RPC 批量补充 email/shipping_* 字段。
      try {
        const userIds = rows.map((r) => r.id).filter(Boolean);
        if (userIds.length > 0) {
          // 只取当前页这几个人（会话内按 id 集合缓存），不再拉全量 500 行
          const sensitiveList = await fetchSensitiveUsers({ p_ids: userIds });
          if (Array.isArray(sensitiveList)) {
            const sensitiveMap = new Map(sensitiveList.map((s) => [s.id, s]));
            rows.forEach((row) => {
              const s = sensitiveMap.get(row.id);
              if (s) {
                row.email = s.email;
                row.shipping_recipient = s.shipping_recipient;
                row.shipping_phone = s.shipping_phone;
                row.shipping_address = s.shipping_address;
              }
            });
          }
        }
      } catch (secError) {
        logger.warn('data-admin', '获取用户敏感字段失败:', secError);
      }
      // plans/050 §6：列表行要显示「订阅层级」。批量 RPC 有 5 分钟内存缓存与
      // 跨调用 in-flight 去重（useUserTier），失败时整列留空、不影响列表。
      try {
        const tierIds = rows.map((r) => r.id).filter(Boolean);
        if (tierIds.length > 0) {
          const tierMap = await fetchUserTiersBatch(tierIds);
          rows.forEach((row) => {
            const tier = tierMap.get(row.id) || '';
            row.subscription_tier = tier ? SUBSCRIPTION_PLAN_NAMES[tier] || '' : '';
          });
        }
      } catch (tierError) {
        logger.warn('data-admin', '获取用户订阅层级失败:', tierError);
      }
      assignTabRows(tabId, rows, count);
      return;
    }

    if (tabId === 'subscriptions') {
      // H-1 修复：email 已通过列级权限收窄，通过 RPC 补充
      let enrichedRows = rows.map((subscription) => {
        const { profile: rawProfile, ...restSubscription } = subscription;
        const profile = normalizeJoinedObject(rawProfile);
        return {
          ...restSubscription,
          username: profile.username || '-',
          email: '-',
        };
      });
      try {
        const userIds = rows.map((r) => r.user_id).filter(Boolean);
        if (userIds.length > 0) {
          // 同上：按当前页的 user_id 精确取，避免 500 行上限导致邮箱成片为空
          const sensitiveList = await fetchSensitiveUsers({ p_ids: userIds });
          if (Array.isArray(sensitiveList)) {
            const emailMap = new Map(sensitiveList.map((s) => [s.id, s.email || '-']));
            enrichedRows.forEach((row) => {
              if (row.user_id) row.email = emailMap.get(row.user_id) || '-';
            });
          }
        }
      } catch (secError) {
        logger.warn('data-admin', '获取订阅用户邮箱失败:', secError);
      }
      assignTabRows(tabId, enrichedRows, count);
      return;
    }

    if (tabId === 'gifts') {
      let normalizedGifts = [...rows];
      const expiredGiftIds = getExpiredActiveGiftIds(normalizedGifts);
      if (expiredGiftIds.length > 0) {
        normalizedGifts = markGiftsAsHistory(normalizedGifts, expiredGiftIds);
        // P0 修复: 改为 await 并添加 toast 提示，而非 fire-and-forget
        try {
          const { error: archiveError } = await supabase
            .from('user_gifts')
            .update({ is_active: false })
            .in('id', expiredGiftIds);
          if (archiveError) {
            logger.warn('data-admin', '自动归档过期礼物失败:', archiveError);
            showToast(`自动归档 ${expiredGiftIds.length} 个过期礼物失败`, 'warning');
          } else {
            showToast(`已自动归档 ${expiredGiftIds.length} 个过期礼物`, 'success');
          }
        } catch (archiveException) {
          logger.warn('data-admin', '自动归档过期礼物异常:', archiveException);
        }
      }

      const giftRows = await enrichGiftRows(normalizedGifts);
      assignTabRows(tabId, giftRows, count);
      return;
    }

    if (tabId === 'addresses') {
      const addressRows = rows.map((addr) => {
        const { profile: rawProfile, ...restAddr } = addr;
        const profile = normalizeJoinedObject(rawProfile);
        return {
          ...restAddr,
          username: profile.username || '-',
        };
      });
      assignTabRows(tabId, addressRows, count);
      return;
    }

    if (tabId === 'aiMemories') {
      // owner:owner_user_id(username) 联表拍平成 owner_username（同 subscriptions 的 profile 口径）；
      // source / moderation_status 顺带映射成中文展示列（表列名 source_label / moderation_label）
      const aiMemoryRows = rows.map((memory) => {
        const { owner: rawOwner, ...restMemory } = memory;
        const owner = normalizeJoinedObject(rawOwner);
        const sourceLabelMap = { capture: '自动沉淀', manual: '手动' };
        const moderationLabelMap = { approved: '通过', rejected: '已拒绝' };
        return {
          ...restMemory,
          owner_username: owner.username || '-',
          source_label: sourceLabelMap[memory.source] || memory.source || '-',
          moderation_label:
            moderationLabelMap[memory.moderation_status] || memory.moderation_status || '-',
        };
      });
      assignTabRows(tabId, aiMemoryRows, count);
      return;
    }

    if (tabId === 'forum') {
      assignTabRows(
        tabId,
        rows.map((post) => ({
          ...post,
          title: extractPostTitle(post),
          likes_count: post.likes_count?.[0]?.count || post.like_count || 0,
          status: post.status || 'approved',
        })),
        count,
      );
      return;
    }

    if (tabId === 'reportedPosts') {
      assignTabRows(
        tabId,
        rows.map((post) => {
          const summary = collectReportSummary(post.reports);
          return {
            ...post,
            title: extractPostTitle(post),
            active_report_count: summary.activeReportCount,
            report_reasons: summary.reportReasons,
            latest_report_at: summary.latestReportAt,
            status: post.status || 'limited',
          };
        }),
        count,
      );
      return;
    }

    if (tabId === 'reviewPosts') {
      assignTabRows(
        tabId,
        rows.map((post) => ({
          ...post,
          title: extractPostTitle(post),
        })),
        count,
      );
      return;
    }

    if (tabId === 'lotteries') {
      const lotteryIds = rows.map((lottery) => lottery.id).filter(Boolean);
      const lotteryEntryCounts = new Map();
      if (lotteryIds.length > 0) {
        const { data: rpcEntryCountRows, error: rpcEntryCountError } = await supabase.rpc(
          'admin_lottery_entry_counts',
          {
            p_lottery_ids: lotteryIds,
          },
        );

        if (!rpcEntryCountError) {
          // Array.isArray 兜底：RPC 异常负载（对象/字符串）不能进 forEach（曾整页 toast 报错）
          (Array.isArray(rpcEntryCountRows) ? rpcEntryCountRows : []).forEach((entry) => {
            const lotteryId = String(entry?.lottery_id || '');
            if (!lotteryId) return;
            lotteryEntryCounts.set(lotteryId, Number(entry.entry_count || 0));
          });
        } else {
          if (!isMissingRpcFunctionError(rpcEntryCountError, 'admin_lottery_entry_counts')) {
            logger.warn(
              'data-admin',
              '抽奖报名人数 RPC 失败，回退到轻量列表计数:',
              rpcEntryCountError,
            );
          }
          const { data: entryCountRows, error: entryCountError } = await supabase
            .from('lottery_entries')
            .select('lottery_id')
            .in('lottery_id', lotteryIds);
          if (entryCountError) {
            logger.warn('data-admin', '获取抽奖报名人数失败:', entryCountError);
          } else {
            (entryCountRows || []).forEach((entry) => {
              const lotteryId = String(entry?.lottery_id || '');
              if (!lotteryId) return;
              lotteryEntryCounts.set(lotteryId, (lotteryEntryCounts.get(lotteryId) || 0) + 1);
            });
          }
        }
      }

      assignTabRows(
        tabId,
        rows.map((lottery) => ({
          ...lottery,
          entry_count: lotteryEntryCounts.get(String(lottery.id || '')) || 0,
          is_community_visible_label: lottery.is_community_visible ? '社区显示' : '社区隐藏',
          max_entries_label: lottery.max_entries ? String(lottery.max_entries) : '不限',
          draw_delay_label: getLotteryDrawDelayLabel(lottery),
        })),
        count,
      );
      return;
    }

    if (tabId === 'lotteryEntries') {
      assignTabRows(
        tabId,
        rows.map((entry, index) => {
          const profile = normalizeJoinedObject(entry.profile);
          const lottery = normalizeJoinedObject(entry.lottery);
          return {
            ...entry,
            lottery_title: lottery.title || '-',
            username: entry.username_snapshot || profile.username || '-',
            user_created_at: profile.join_date || null,
            entry_number: offset + index + 1,
          };
        }),
        count,
      );
      return;
    }

    if (tabId === 'lotteryFulfillments') {
      assignTabRows(
        tabId,
        rows.map((fulfillment) => {
          const lottery = normalizeJoinedObject(fulfillment.lottery);
          const profile = normalizeJoinedObject(fulfillment.profile);
          return {
            ...fulfillment,
            lottery_title: lottery.title || '-',
            username: fulfillment.username_snapshot || profile.username || '-',
            is_current_label: fulfillment.is_current ? '当前' : '历史',
          };
        }),
        count,
      );
      return;
    }

    if (tabId === 'lotteryDrawLogs') {
      assignTabRows(
        tabId,
        rows.map((log) => {
          const lottery = normalizeJoinedObject(log.lottery);
          const drawer = normalizeJoinedObject(log.drawer);
          return {
            ...log,
            lottery_title: lottery.title || '-',
            drawn_by_username: drawer.username || (log.drawn_by ? '管理员' : '系统'),
          };
        }),
        count,
      );
      return;
    }

    if (tabId === 'lotterySchedulerLogs') {
      assignTabRows(
        tabId,
        rows.map((log) => ({
          ...log,
          run_source_label: getSchedulerRunSourceLabel(log.run_source),
          duration_label: getDurationLabel(log.duration_ms),
        })),
        count,
      );
      return;
    }

    if (tabId === 'lotteryNotificationJobs') {
      assignTabRows(
        tabId,
        rows.map((job) => {
          const lottery = normalizeJoinedObject(job.lottery);
          const profile = normalizeJoinedObject(job.profile);
          return {
            ...job,
            lottery_title: lottery.title || '-',
            username: profile.username || '-',
          };
        }),
        count,
      );
      return;
    }

    if (tabId === 'lotteryJoinAttempts') {
      assignTabRows(
        tabId,
        rows.map((attempt) => {
          const lottery = normalizeJoinedObject(attempt.lottery);
          const profile = normalizeJoinedObject(attempt.profile);
          return {
            ...attempt,
            lottery_title: lottery.title || '-',
            username: profile.username || '-',
          };
        }),
        count,
      );
      return;
    }

    if (tabId === 'lotteryAuditLogs') {
      assignTabRows(
        tabId,
        rows.map((audit) => {
          const lottery = normalizeJoinedObject(audit.lottery);
          const actor = normalizeJoinedObject(audit.actor);
          return {
            ...audit,
            lottery_title: lottery.title || '-',
            actor_username: actor.username || (audit.actor_id ? '管理员' : '系统'),
            detail_preview: JSON.stringify(audit.detail || {}),
          };
        }),
        count,
      );
      return;
    }

    // 通用扁平化：将关联查询返回的嵌套对象提取为顶层字段
    const flattenFieldMap = {
      profile: 'username',
      reporter: 'reporter_name',
      resolver: 'resolver_name',
      sender: 'sender_name',
      recipient: 'recipient_name',
      operator: 'operator_name',
      follower: 'follower_name',
      following: 'following_name',
      author: 'author_name',
      target: 'target_name',
      // 2026-09-24：moderationLogs 的内嵌改为 moderator:moderator_id(username)
      // （moderator_name 列并不存在），需把这层对象摊平成表格列用的 moderator_name
      moderator: 'moderator_name',
    };
    const needsFlatten = [
      'forumPostImages',
      'shopOrders',
      'pointsTransactions',
      'forumWeeklyCheckins',
      'aiWebSearchLog',
      'anniversaryClaims',
      'forumPostReports',
      'moderationLogs',
      'notifications',
    ].includes(tabId);
    if (needsFlatten) {
      rows = rows.map((row) => {
        const flat = { ...row };
        for (const [nestedKey, flatKey] of Object.entries(flattenFieldMap)) {
          if (row[nestedKey] != null) {
            const obj = normalizeJoinedObject(row[nestedKey]);
            if (obj.username) flat[flatKey] = obj.username;
            delete flat[nestedKey];
          }
        }
        return flat;
      });
    }

    // 行装饰器：为行派生只读展示字段（如 postReward 的生命周期），需在写入缓存前应用
    const rowDecorator = dataConfig[tabId]?.rowDecorator;
    if (typeof rowDecorator === 'function') {
      rows = rows.map(rowDecorator);
    }

    assignTabRows(tabId, rows, count);
  } catch (error) {
    logger.error('data-admin', '获取数据失败:', error);
    dataStore[tabId] = [];
    showToast('获取数据失败: ' + buildActionErrorMessage(error, '获取数据失败'), 'error');
  } finally {
    isFilterLoading.value = false;
    if (fetchId === activeFetchId.value) {
      isLoading.value = false;
    }
  }
};

// ==================== 导出全部筛选结果：按当前筛选拉全量行（plans/027 S2） ====================
const EXPORT_BATCH = 1000;
const EXPORT_MAX_ROWS = 50000;

/** 按当前筛选条件拉取全部行（供「导出全部筛选结果」用）。 */
const fetchAllFilteredRows = async (tabId = currentTab.value) => {
  const selectColumns = TAB_SELECT_COLUMNS[tabId];
  if (!dataConfig[tabId]?.table || !selectColumns) return [];

  // 与 fetchTabData 同款装配：tab 级基础过滤（reportedPosts / review* / bolekModels）
  // + applySearchAndSort。漏掉基础过滤的话，这四个 tab 的「全部筛选结果」条数
  // 会比页脚「共 N 条」多（把被过滤掉的行也导出去了）。
  // supabase.from 收口在 utils/api/data-admin-table-api.js（layering：UI 层不新增直连出口）。
  const decorateQuery = (query) => {
    let decorated = query;
    if (tabId === 'reportedPosts') {
      decorated = decorated.eq('status', 'limited');
    } else if (tabId === 'reviewPosts') {
      decorated = decorated.ilike('status', 'rejected');
    } else if (tabId === 'reviewComments') {
      decorated = decorated.ilike('status', 'rejected');
    } else if (tabId === 'bolekModels') {
      // 审核专用的两行归「审核模型」页维护，口径与 fetchTabData 同源。
      decorated = excludeInternalBolekModes(decorated);
    }
    return applySearchAndSortUtil({
      query: decorated,
      tabId,
      keyword: searchQuery.value,
      statusFilter: statusFilter.value,
      dateFrom: dateFromFilter.value,
      dateTo: dateToFilter.value,
      advancedRules: activeAdvancedRules.value,
      sortKey: sortKey.value,
      sortOrder: sortOrder.value,
      configs: {
        tabSearchFields: TAB_SEARCH_FIELDS,
        statusFilterFields: STATUS_FILTER_FIELDS,
        dateFilterFields: DATE_FILTER_FIELDS,
        tabSortColumns: TAB_SORT_COLUMNS,
        tabDefaultSort: TAB_DEFAULT_SORT,
      },
      allowedAdvancedFields: (currentColumns.value || [])
        .filter((c) => !c.virtual)
        .map((c) => c.key),
    });
  };

  return fetchAllRows({
    table: dataConfig[tabId].table,
    selectColumns,
    decorateQuery,
    batchSize: EXPORT_BATCH,
    maxRows: EXPORT_MAX_ROWS,
    // 与列表 fetchTabData 同款降级：lotteries 观测字段未部署时改用旧列装配。
    legacyFallback:
      tabId === 'lotteries'
        ? {
            columns: LOTTERY_LEGACY_SELECT_COLUMNS,
            isLegacySchemaError: isMissingLotteryObservabilitySchemaError,
          }
        : null,
  });
};

// ==================== 第二阶段: createFilterState 工厂注入 ====================
// 在 fetchTabData 定义之后注入, 这样筛选状态工厂可以引用真实的 fetchTabData
const {
  currentStatusFilterField,
  currentDateFilterField,
  statusFilterOptions,
  hasActiveFilters,
  activeAdvancedRules,
  activeFilterSummary,
  statusFilterLabel,
  currentDateFilterLabel,
  currentSavedViews,
  activeFilterChips,
  resetFiltersForTab,
  handleSearch,
  handleFilterChange,
  clearSearch,
  clearAllFilters,
  removeFilterCondition,
} = createFilterState({
  currentTab,
  searchQuery,
  statusFilter,
  dateFromFilter,
  dateToFilter,
  advancedFilterRules,
  currentPage,
  suppressNextPageFetch,
  searchDebounceTimer,
  savedFilterViews,
  STATUS_FILTER_FIELDS,
  DATE_FILTER_FIELDS,
  fetchTabData,
  getCurrentFields: () => currentFields.value,
  getCurrentData: () => currentData.value,
  getCurrentColumns: () => currentColumns.value,
  // 状态值 → 中文标签：看板/状态分布的声明优先，但只在「同一列」时才可用
  // （没有 select 字段的表，statusFilterOptions 只能按当前页行反推，标签就是裸值）
  getStatusLabel: (value) => {
    const kanban = kanbanViewConfig.value;
    if (!kanban || kanban.statusKey !== currentStatusFilterField.value) return '';
    return kanban.columns?.find((item) => item.value === value)?.label || '';
  },
});

// ==================== 日期快捷筛选（plans/050 期 2） ====================
// 纯前端换算后写进 dateFromFilter / dateToFilter，复用既有查询链路（零新查询）。
// 边界计算在 composables/date-quick-ranges.js（单测覆盖），这里只做接线。
const activeDateQuickRange = computed(() =>
  detectDateQuickRange(dateFromFilter.value, dateToFilter.value),
);

const applyDateQuickRange = (rangeId) => {
  const resolved = resolveDateQuickRange(rangeId);
  if (!resolved) return;
  dateFromFilter.value = resolved.from;
  dateToFilter.value = resolved.to;
  handleFilterChange();
};

// ==================== 数据操作 ====================
const fetchSecondaryData = async () => {
  await Promise.allSettled([
    fetchStats(),
    isLotteryOpsTab.value ? loadLotterySchedulerStatus() : Promise.resolve(),
    activeModule.value === 'lottery' || activeAdminSection.value === 'overview'
      ? refreshLotteryOperationsSnapshot()
      : Promise.resolve(),
  ]);
};

// loadLotterySchedulerStatus 需在 createNavigationCenter 之前定义 (被其引用)
// isMissingRpcFunctionError 来自 createMutationsCenter (下方), 此处内联检查以打破循环依赖
const loadLotterySchedulerStatus = async () => {
  if (!isCurrentUserAdmin.value) return;
  lotterySchedulerStatusLoading.value = true;
  try {
    const { data, error } = await supabase.rpc('admin_lottery_scheduler_status');
    if (error) throw error;
    if (data?.ok) {
      lotterySchedulerStatus.value = data;
    }
  } catch (error) {
    const code = String(error?.code || '').toUpperCase();
    const message = String(error?.message || '').toLowerCase();
    const isMissingRpc = code === 'PGRST202' || message.includes('admin_lottery_scheduler_status');
    if (!isMissingRpc) {
      logger.warn('data-admin', '获取抽奖定时任务状态失败:', error);
    }
  } finally {
    lotterySchedulerStatusLoading.value = false;
  }
};

// ==================== 导航中心注入 ====================
const {
  activeModule,
  sidebarModules,
  currentModule,
  currentModuleTabIds,
  currentAdminPageMeta,
  getTabLabel,
  syncModuleFromSection,
  handleModuleClick,
  handleAdminNavClick,
  handleOverviewTabClick,
  handleSidebarTabClick,
  handlePlaceholderAction,
  getTabsByGroup,
  switchTab,
} = createNavigationCenter({
  activeAdminSectionRef: activeAdminSection,
  isAdminSidebarOpenRef: isAdminSidebarOpen,
  isDataTreeCollapsedRef: isDataTreeCollapsed,
  currentTabRef: currentTab,
  currentPageRef: currentPage,
  suppressNextPageFetchRef: suppressNextPageFetch,
  searchQueryRef: searchQuery,
  selectedItemsRef: selectedItems,
  userPickerKeywordRef: userPickerKeyword,
  showUserPickerModalRef: showUserPickerModal,
  sortKeyRef: sortKey,
  isPlaceholderAdminSectionRef: isPlaceholderAdminSection,
  lotteryOpsTabs,
  resetFiltersForTab,
  clearFieldErrors,
  fetchTabData,
  loadLotterySchedulerStatus,
});

// 详情子页的模块归属：currentTab 已按 route.params.tab 初始化，这里把侧栏高亮
// 与面包屑的模块标签一并对齐（否则会停在「概览」，与详情内容不符）。
if (initialDetailTab) {
  const detailModule = tabs.find((tab) => tab.id === initialDetailTab)?.module;
  if (detailModule && activeModule.value !== detailModule) {
    activeModule.value = detailModule;
  }
}

watch(
  activeModule,
  (moduleId) => {
    if (moduleId !== 'lottery') return;
    loadLotterySchedulerStatus();
    refreshLotteryOperationsSnapshot();
  },
  { immediate: true },
);

// ==================== RBAC：模块级隐藏/置灰 ====================
// 路由门禁仍为 admin-only（见 router guard），此处为 UI 层执行器：
// admin 全可见；其它角色按 MODULE_ALLOWED_ROLES 置灰禁用（denied-click 守卫 + 操作集过滤）。
const deniedModuleIds = computed(() =>
  getDeniedModuleIds(sidebarModules.value, currentUserRole.value),
);

const guardedModuleClick = (mod) => {
  if (mod && !canViewModule(currentUserRole.value, mod.id)) {
    handleDeniedModuleClick(mod);
    return;
  }
  handleModuleClick(mod);
};

const handleDeniedModuleClick = (mod) => {
  showToast(
    `当前角色（${getRoleLabel(currentUserRole.value)}）无权访问「${mod?.label || mod?.id || '该模块'}」`,
    'error',
  );
};

// ==================== 设置页式分组导航（plans/048 期 2） ====================
/**
 * 页签 → 它所属的模块 id（权限判定的单位）。
 * 页签自己不带权限位，权限挂在模块上（见 config/rbac.js 的 canViewModule）。
 */
const TAB_OWNER_MODULE = new Map(tabs.map((tab) => [tab.id, tab.module]));

/**
 * 侧栏传下去的分组结构。
 *
 * ⚠️ 只在 `tabModules` 之上做**渲染映射**，不动 `tabModules` 本身：
 *    后者是落点注册表（每个 /admin/*-console 必须在里面有一席，
 *    见 tests/unit/admin-console-wiring.test.js），颗粒度与本结构不同。
 *
 * ── 为什么要在这里补 `denied`（2026-11-25 复核补）──────────────────
 * 平铺分支靠 `filteredModules` 算 denied，**分组分支完全没有这条路** ——
 * 换成分组渲染后，没权限的模块在侧栏看起来和能点的一模一样，
 * 点下去才弹「无权访问」。先把「不能点」画出来。
 *
 * 判据：`tab` 行查它的归属模块；`module` / `section` 行查自身 id。
 * `group` 行（子页容器）不置灰 —— 它只是个抽屉，里面可能一半有权限一半没有，
 * 置灰反而会挡住能进的那几个。
 */
const navGroups = computed(() => {
  const role = currentUserRole.value;
  const isDenied = (row) => {
    if (row.kind === 'tab' && row.tabId) {
      const owner = TAB_OWNER_MODULE.get(row.tabId);
      return owner ? !canViewModule(role, owner) : false;
    }
    if (row.kind === 'module' && row.moduleId) return !canViewModule(role, row.moduleId);
    return false;
  };
  const mark = (row) => ({
    ...row,
    denied: isDenied(row),
    ...(Array.isArray(row.children) ? { children: row.children.map(mark) } : {}),
  });
  return NAV_GROUPS_WITH_ROW_META.map((group) => ({ ...group, rows: group.rows.map(mark) }));
});

/**
 * 当前模块里**侧栏没有独立行、但也不是刻意删除**的页签。
 *
 * ── 判据必须用「真行」而不是「能反查到行」─────────────────────────────
 * `ROW_ID_BY_TAB_ID` 是**高亮反查表**，它刻意把 `mergedFrom` 也算了进去
 * （`points` → `users`），因为深链打开时侧栏要有东西亮着。
 * 但「能反查到行」≠「侧栏给它留了位置」：
 *   · `points`   → 高亮落在「用户」行上，它自己**没有行**
 *   · `shopOrders` / `gifts` → 同理落在「履约台」
 * 所以判「是否已列出」必须只数 `kind === 'tab'` 的行（`LISTED_TAB_IDS`），
 * 否则这三个页签会被当成「已列出」⇒ 本列表恒为空 ⇒ 内容区那行提示永不出现
 * （2026-11-25 复核发现：用 `ROW_ID_BY_TAB_ID` 时 9 个模块全部算出 unlisted=[]，
 *  AdminTabList 一次都没渲染过，成了死代码）。
 *
 * ── 什么时候才该渲染 ────────────────────────────────────────────────
 * 现状下这里几乎恒为空 —— 因为侧栏已经覆盖所有页签。它的作用只有一个：
 * 旧深链 `?tab=points` 进来时，侧栏高亮的是「用户」，用户需要一行确认
 * 「我现在确实在积分管理页」，而不是「打开了一个侧栏里找不到的页面」。
 *
 * ⚠️ 不要退回 `currentModuleTabIds.length > 1` —— 那是期 1 的写法，
 *    会让同一批入口在左右两栏各出现一次（2026-11-25 截图实测）。
 */
const unlistedModuleTabIds = computed(() => {
  const hidden = new Set(HIDDEN_TAB_IDS);
  const rest = currentModuleTabIds.value.filter(
    (tabId) => !LISTED_TAB_IDS.has(tabId) && !hidden.has(tabId),
  );
  // 只有 1 个且就是当前页时不渲染：标题已经说了「积分管理」，
  // 再补一行「你在积分管理」纯属占地方。
  if (rest.length === 1 && rest[0] === currentTab.value) return [];
  return rest;
});

/**
 * 分区待办角标（plans/048 期 3）：只喂**已经算好**的数，不新开查询。
 *
 * ⚠️ `lotteryDueDrawPending` 是 **boolean**（`ref(false)`，表示「有没有到期未开奖」），
 *    不是数量。所以传原值进去，由 buildGroupBadges 决定画圆点还是数字 ——
 *    把布尔当 count 会让角标显示「1」，而实际可能是 5 场到期，那个数字是假的。
 */
const navGroupBadges = computed(() =>
  buildGroupBadges({
    moderation: moderationPendingCount.value,
    lotteryDue: lotteryDueDrawPending.value,
  }),
);

/**
 * 当前应高亮哪一行。
 *
 * 两个来源必须都覆盖，否则深链进页会「一个都没选中」：
 *   ① 表格页签（?tab=users）→ 按 tabId 反查行，被融合的旧页签落回它被并进的那行
 *      （如 ?tab=points → 高亮「用户」）
 *   ② 独立控制台（/admin/hero-console）→ 按 moduleId 反查行（→「视觉装修」）
 */
const activeNavRowId = computed(() => {
  if (activeAdminSection.value === 'overview') return '';
  const byModule = resolveNavRowIdForModule(activeModule.value);
  if (byModule) return byModule;
  return resolveNavRowIdForTab(currentTab.value);
});

/**
 * 分组导航的叶子行点击：按 kind 分派到**既有的**三条导航路径，不另造第四条。
 *   tab     → switchTab（会同步 activeModule，见 useDataAdminNavigation）
 *   module  → 跳它自己的路由（独立控制台 / 编辑器）
 *   section → 进占位 section（媒体资源 / 网站设置）
 */
const handleNavRowClick = (row) => {
  if (!row) return;
  isAdminSidebarOpen.value = false;
  // 竖屏：点了内容就回内容页（整页目录是独立一页，选完必须离开它），
  // 并把目录复位到第一层 —— 下次打开「导航」从 8 个分区重新开始，
  // 而不是停在上次进过的那个组里（口径见 AdminNavPages 的 resetPath）。
  portraitNavOpen.value = false;
  adminNavPagesRef.value?.resetPath?.();
  if (row.kind === 'tab' && row.tabId) {
    // 权限：按该页签所属模块判（tab 自己不带权限位，权限在模块上）
    const ownerModule = tabs.find((tab) => tab.id === row.tabId)?.module;
    if (ownerModule && !canViewModule(currentUserRole.value, ownerModule)) {
      handleDeniedModuleClick({ id: ownerModule, label: row.label });
      return;
    }
    switchTab(row.tabId);
    return;
  }
  if (row.kind === 'module' && row.moduleId) {
    if (!canViewModule(currentUserRole.value, row.moduleId)) {
      handleDeniedModuleClick({ id: row.moduleId, label: row.label });
      return;
    }
    const target = ROUTE_MAP[row.moduleId];
    if (target) {
      router.push(target).catch(() => {});
    }
    return;
  }
  if (row.kind === 'section' && row.section) {
    activeAdminSection.value = row.section;
    if (router.currentRoute.value.path !== '/admin/data-management') {
      router.push('/admin/data-management').catch(() => {});
    }
  }
};

// ==================== 功能索引（侧栏搜索 / ⌘K 共用一份） ====================
/**
 * 面板里所有可跳转的落点：模块 + 每个页签 + 独立控制台页 + 系统子页。
 * 侧栏搜索框与 ⌘K 都从这一份取，避免「同一个词在两个入口给出两种结论」。
 * 2026-11-12：此前侧栏只过滤 10 个模块、⌘K 自己写了一段最多 3 条的遍历，
 * 于是「按功能名找入口」这件事在界面上没有任何一条路能走通。
 */
const adminFunctions = computed(() => buildAdminFunctionIndex({ role: currentUserRole.value }));

/** 侧栏搜到功能后点击：按 kind 分派到既有的三条导航路径，不另造第四条 */
const handleFunctionClick = (entry) => {
  if (!entry) return;
  if (entry.denied) {
    handleDeniedModuleClick({ id: entry.moduleId, label: entry.label });
    return;
  }
  sidebarSearchQuery.value = '';
  if (entry.kind === 'module') {
    guardedModuleClick({ id: entry.id, label: entry.label });
    return;
  }
  if (entry.kind === 'section') {
    // 媒体资源 / 网站设置：与侧栏「系统」同一条入口（section 型占位页）
    handleAdminNavClick({ id: entry.id });
    return;
  }
  // 页签：与模块内 tab 条、⌘K 的表跳转同一条路径（权限兜底在 watch(currentTab) 里）
  switchTab(entry.id);
};

// 角色切换时若正停留在无权模块，自动退回概览
// （跳过用户信息水合前：此时 role 回落为 user，避免误触发）
watch(currentUserRole, (role) => {
  if (!userInfo.value?.id) return;
  if (!canViewModule(role, activeModule.value)) {
    guardedModuleClick({ id: 'overview', label: '概览' });
  }
});

// 跨表搜索等直接 switchTab 的入口兜底：目标表所属模块无权则拦截
watch(currentTab, (tabId) => {
  if (!userInfo.value?.id) return;
  const tabInfo = tabs.find((t) => t.id === tabId);
  if (tabInfo?.module && !canViewModule(currentUserRole.value, tabInfo.module)) {
    showToast(`当前角色（${getRoleLabel(currentUserRole.value)}）无权访问该数据表`, 'error');
    guardedModuleClick({ id: 'overview', label: '概览' });
  }
});

// ==================== 顶栏：侧栏开关/搜索/通知/用户菜单 ====================
// 桌面端侧栏恒全宽：开关按钮只在移动端渲染（AdminHeader.canToggleSidebar），
// is-sidebar-open 传 true 让图标态判断恒定，不影响其它布局
// 竖屏整页目录的开关见 setup 前段的 toggleAdminNav / navPaneShown（plans/049）。
// 旧的 sidebarToggleOpen / toggleSidebar 已随之删除 —— 它们只服务「滑出抽屉」，
// 抽屉不存在后就是死代码（顶栏 :can-toggle-sidebar 现在直接绑 isNarrowNav）。

const adminUserLabel = computed(
  () => userInfo.value?.username || userInfo.value?.email || '管理员',
);
const adminUserSub = computed(() => getRoleLabel(currentUserRole.value));
const adminAvatarUrl = computed(() => String(userInfo.value?.avatarUrl || '').trim());

// ==================== 单一搜索入口（plans/042 A1）====================
// 一个关键词 + 一个范围开关。范围切换即取消在飞的旧请求，避免两套结果互相覆盖。

const onSearchInput = () => {
  if (isGlobalSearchScope.value) {
    scheduleGlobalSearch();
    /* 「全部表」范围也必须刷新本表列表（2026-11-11 修）。
       默认范围改成了 all，而这里原来只跑跨表搜索 ⇒ 用户输入后本表列表毫无变化，
       一旦收起浮层就又是「搜了跟没搜一样」的老观感（本就是用户这次报障的形态）。
       本表那张表本来就在跨表结果里，多打一次同一张表的成本可以接受。 */
    handleSearch();
    return;
  }
  handleSearch();
  showSearchSuggestions.value = true;
};

const onSearchEnter = () => {
  // 只有用户**用方向键选过**才让回车去应用候选；
  // 否则回车必须搜「他自己敲的词」—— 拿第一条联想替换用户输入是灾难
  if (showSearchSuggestions.value && suggestionNavMoved.value) {
    const picked = searchSuggestions.value[suggestionActiveIndex.value];
    if (picked) {
      applySearchSuggestion(picked);
      return;
    }
  }
  closeSearchSuggestions();
  if (applyTabPrefixJump()) return;
  // 只记「普通关键词」：`id:<uuid>` / `tab:xx` 记进历史对下次没有帮助，只会挤掉真有用的词
  if (parseSearchQuery(searchQuery.value).mode === 'text') rememberSearch(searchQuery.value);
  // 全部表范围下也刷新本表列表（同 onSearchInput，2026-11-11）
  if (isGlobalSearchScope.value) runGlobalSearch();
  handleSearch();
};

// ==================== 搜索联想（plans/042 C3）====================
const showSearchSuggestions = ref(false);
const suggestionActiveIndex = ref(0);
// 用户是否用方向键在候选里移动过（决定回车是「选中候选」还是「搜我自己敲的词」）
const suggestionNavMoved = ref(false);

const searchSuggestions = computed(() =>
  buildSearchSuggestions({
    query: searchQuery.value,
    recent: recentSearches.value,
    enumOptions: collectEnumOptions([
      ...(currentFields.value || []),
      ...(currentColumns.value || []),
    ]),
    /* 只列当前角色看得见的页签（2026-11-11）。原来传全量：
       非管理员会看到「跳到「密钥与模型」」这类候选，点进去被守卫拦 ——
       与跨表搜索已经按角色过滤（searchableTabIds）不一致。 */
    tabs: tabs
      .filter((tab) => searchableTabIds.value.includes(tab.id))
      .map((tab) => ({ id: tab.id, label: tab.label })),
  }),
);

const openSearchSuggestions = () => {
  // 「全部表」范围已经有结果面板，再叠一层联想等于两个浮层抢同一块位置
  if (isGlobalSearchScope.value) return;
  showSearchSuggestions.value = true;
  suggestionActiveIndex.value = 0;
  suggestionNavMoved.value = false;
};

const closeSearchSuggestions = () => {
  showSearchSuggestions.value = false;
  suggestionNavMoved.value = false;
};

const moveSuggestion = (delta) => {
  const total = searchSuggestions.value.length;
  if (!total) return;
  showSearchSuggestions.value = true;
  suggestionNavMoved.value = true;
  suggestionActiveIndex.value = (suggestionActiveIndex.value + delta + total) % total;
};

/** 记一条最近搜索（空词不记：点 × 清空不该污染历史） */
const rememberSearch = (raw) => {
  const next = pushRecentSearch(recentSearches.value, raw);
  if (next.length === recentSearches.value.length && next[0] === recentSearches.value[0]) return;
  recentSearches.value = next;
  persistRecentSearches();
};

/** `tab:关键词` → 跳表（有剩余词就顺手带过去做关键词） */
const applyTabPrefixJump = () => {
  const parsed = parseSearchQuery(searchQuery.value);
  if (parsed.mode !== 'tab') return false;
  const hit = tabs.find(
    (tab) =>
      !parsed.value ||
      String(tab.label).toLowerCase().includes(parsed.value.toLowerCase()) ||
      tab.id === parsed.value,
  );
  if (!hit) {
    showToast('没找到匹配的表，试试「tab:商品」这样的写法', 'warning');
    return true;
  }
  searchQuery.value = '';
  switchTab(hit.id);
  return true;
};

const applySearchSuggestion = (item) => {
  if (!item) return;
  closeSearchSuggestions();
  if (item.kind === 'tab') {
    searchQuery.value = '';
    switchTab(item.tabId);
    return;
  }
  // 前缀提示：只把前缀填进去，让用户接着敲
  if (item.kind === 'prefix') {
    searchQuery.value = item.value || '';
    nextTick(() => searchInputRef.value?.focus());
    return;
  }
  // 最近搜索 / 枚举值：直接按这个词搜
  searchQuery.value = item.value;
  rememberSearch(item.value);
  // 全部表范围下也刷新本表列表（同 onSearchInput，2026-11-11）
  if (isGlobalSearchScope.value) runGlobalSearch();
  handleSearch();
};

const onSearchKeydown = (event) => {
  if (!showSearchSuggestions.value || !searchSuggestions.value.length) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveSuggestion(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveSuggestion(-1);
  } else if (event.key === 'Escape') {
    closeSearchSuggestions();
  }
};

const toggleSearchScope = () => {
  searchScope.value = isGlobalSearchScope.value ? 'current' : 'all';
  if (isGlobalSearchScope.value) {
    scheduleGlobalSearch();
    return;
  }
  // 回到「本表」：撤掉全部表的请求，按当前关键词重新查本表
  abortGlobalSearch();
  closeGlobalSearchPanel();
  handleSearch();
};

/** 空结果时的出路：把范围收回本表，至少能看到本表有没有 */
const searchOnlyCurrentTable = () => {
  searchScope.value = 'current';
  closeGlobalSearchPanel();
  handleSearch();
  searchInputRef.value?.focus();
};

/**
 * 点「功能」条目：打开那个页签（2026-11-11）。
 * 关键词要清掉 —— 用户找的是功能，不是拿这个词去过滤目标表的记录；
 * 留着会让他以为新页面「一条数据都没有」。
 */
const jumpToTabFromGlobalSearch = (tab) => {
  if (!tab?.id) return;
  closeGlobalSearchPanel();
  abortGlobalSearch();
  searchQuery.value = '';
  searchScope.value = 'current';
  switchTab(tab.id);
};

/** 失败表的展示名（面板里只给名字，细节去 console 看） */
const failedSearchTabLabels = computed(() =>
  globalSearchFailures.value.map((item) => item.tabLabel || item.tabId).join('、'),
);

/** 重试：同一关键词再搜一次（失败往往是瞬时权限/网络） */
const retryGlobalSearch = () => {
  if (!globalSearchKeyword.value) return;
  runGlobalSearch(globalSearchKeyword.value);
};

const clearSearchEverywhere = () => {
  abortGlobalSearch();
  closeGlobalSearchPanel();
  clearSearch();
};

/** 点分组标题：切到该表，用同一关键词过滤（不跳详情） */
const openGlobalSearchGroup = (group) => {
  if (!group?.tabId) return;
  closeGlobalSearchPanel();
  searchScope.value = 'current';
  switchTab(group.tabId, { search: globalSearchKeyword.value });
};

/**
 * 结果条目的第二行文案。
 * 命中字段与标题相同时（例如 username 既是标题又是命中列）原文会重复一遍，
 * 这里改成「命中：xxx」，至少让高亮有处可落。
 */
const resultPreviewText = (result) => {
  const preview = String(result?.preview || '');
  if (!preview) return '';
  return preview === result.title ? `命中：${preview}` : preview;
};

// 通知铃铛：跳转到通知管理（无权则提示）
const goNotificationsTab = () => {
  if (!canViewModule(currentUserRole.value, 'moderation')) {
    showToast(`当前角色（${getRoleLabel(currentUserRole.value)}）无权查看通知`, 'error');
    return;
  }
  const moderationMod = (sidebarModules.value || []).find((m) => m.id === 'moderation');
  if (moderationMod) handleModuleClick(moderationMod);
  else activeModule.value = 'moderation';
  switchTab('notifications');
};

const goSiteHome = () => {
  router.push('/');
};

// 概览快捷创建：鉴权后切表并打开新增抽屉
const quickCreateRecord = (tabId) => {
  const allowed = filterTabActionsByRole(currentUserRole.value, TABS_ACTIONS?.[tabId] || []);
  if (!allowed.has('create')) {
    showToast(`当前角色（${getRoleLabel(currentUserRole.value)}）无权新建该内容`, 'error');
    return;
  }
  const mod = (sidebarModules.value || []).find((m) => (m.tabIds || []).includes(tabId));
  if (mod && !canViewModule(currentUserRole.value, mod.id)) {
    showToast(`当前角色（${getRoleLabel(currentUserRole.value)}）无权访问该模块`, 'error');
    return;
  }
  switchTab(tabId);
  nextTick(() => handleAdminCreate());
};

const handleAdminLogout = async () => {
  // 等注销落定后整页重载回首页：管理面板里的表格/缓存都是按旧会话取的
  await logoutAndReload(authStore);
};

// ==================== 面包屑（已下线）====================
// plans/027 C 批移除模板渲染（与顶栏标题 / 模块 tab / 侧栏三重重复），
// 详情子页层级导航由 DetailHeader 独立承担；adminBreadcrumbs /
// handleBreadcrumbClick / isOverviewSection 一并删除。

// ==================== 行动作模型：主操作 inline + 其余收进 ⋯ 菜单 ====================
// 目标：操作列永远单行（通过/拒绝/封禁等高频保留，开奖/履约/删除等收进菜单），
// 根治 112px 固定列 + 换行把行高撑到 200px 的问题。
const getRowActionModel = (item) => {
  const primary = [];
  const menu = [];
  if (isModerationTab.value) {
    const rejected = isRejectedModerationRecord(item);
    const pending = isModerationActionPending(item.id);
    primary.push({
      id: rejected ? 'restore' : 'approve',
      label: rejected ? '恢复' : '通过',
      tone: 'approve',
      disabled: pending,
      title: rejected ? '恢复为通过' : '审核通过',
      run: () => moderateAndAdvance(item, 'approve'),
    });
    if (!rejected) {
      primary.push({
        id: 'reject',
        label: '拒绝',
        tone: 'reject',
        disabled: pending,
        title: '拒绝并填写原因',
        run: () => moderateAndAdvance(item, 'reject'),
      });
      if (isReportedPostModerationTab.value) {
        menu.push({
          id: 'keep',
          label: '维持下架',
          disabled: pending,
          run: () => keepLimitedModerationItem(item),
        });
      }
    }
    menu.push({
      id: 'delete-mod',
      label: '删除',
      tone: 'danger',
      disabled: pending,
      run: () => deleteModerationItem(item),
    });
    return { primary, menu };
  }
  if (currentTab.value === 'lotteries') {
    const lotPending = isLotteryActionPending(item.id);
    if (item.status === 'open') {
      primary.push({
        id: 'draw',
        label: '开奖',
        tone: 'approve',
        disabled: lotPending,
        title: '立即随机开奖',
        run: () => drawLotteryNow(item),
      });
    }
    if (item.status === 'drawn' && item.pity_mode === 'none') {
      menu.push({
        id: 'redraw',
        label: '重抽',
        disabled: lotPending,
        run: () => redrawLottery(item),
      });
    }
    menu.push(
      { id: 'fulfill', label: '履约', run: () => viewLotteryFulfillments(item) },
      { id: 'entries', label: '报名名单', run: () => viewLotteryEntries(item) },
      { id: 'drawlogs', label: '开奖日志', run: () => viewLotteryDrawLogs(item) },
    );
    if (item.status !== 'closed') {
      menu.push({
        id: 'close',
        label: '关闭抽奖',
        tone: 'danger',
        disabled: lotPending,
        run: () => closeLottery(item),
      });
    }
  } else if (currentTab.value === 'lotteryFulfillments') {
    if (item.is_current && !['fulfilled', 'forfeited', 'voided'].includes(item.status)) {
      primary.push({
        id: 'advance',
        label: '推进',
        tone: 'approve',
        title: '推进下一履约状态',
        run: () => advanceLotteryFulfillment(item),
      });
    }
    if (item.is_current && item.status !== 'fulfilled') {
      menu.push({
        id: 'replace',
        label: '替补中奖人',
        run: () => replaceLotteryWinner(item),
      });
    }
  } else if (currentTab.value === 'lotteryNotificationJobs' && item.status !== 'sent') {
    menu.push({
      id: 'retry-notify',
      label: '重新发送通知',
      run: () => retryLotteryNotification(item),
    });
  }
  if (canBanMute.value) {
    primary.push(
      item.is_banned
        ? {
            id: 'unban',
            label: '解封',
            tone: 'approve',
            title: '解封用户',
            run: () => unbanUser(item),
          }
        : {
            id: 'ban',
            label: '封禁',
            tone: 'reject',
            title: '封禁用户（禁止登录）',
            run: () => banUser(item),
          },
      item.is_muted
        ? {
            id: 'unmute',
            label: '解禁',
            tone: 'approve',
            title: '解除禁言',
            run: () => unmuteUser(item),
          }
        : {
            id: 'mute',
            label: '禁言',
            tone: 'reject',
            title: '禁言用户（禁止发言）',
            run: () => muteUser(item),
          },
    );
    // 应急通道：为丢失邮箱/密码访问的用户签发一次性登录 token（服务端强制审计 + 限流）
    if (currentTab.value === 'users' && !item.is_banned) {
      menu.push({
        id: 'issue-token',
        label: '签发登录令牌',
        title: '为信任用户签发一次性登录 token（写入审计，token 直接进剪贴板）',
        run: () => issueLoginCode(item),
      });
    }
  }
  if (relatedJumpsForItem(item).length) {
    menu.push({ id: 'related', label: '关联记录', run: () => openRelatedPanel(item) });
  }
  if (canDeleteCurrentTab.value && !isProfileDerivedTab.value) {
    menu.push({ id: 'delete', label: '删除', tone: 'danger', run: () => deleteItem(item) });
  }
  return { primary, menu };
};

// 表格操作列视图（与移动端卡片共用 getRowActionModel，但表格列宽只有 150px）：
// 非审核 tab 只保留 1 个主操作，其余主操作并入 ⋯ 菜单——配合 26px 紧凑按钮
// 保证行内单行（plans/027 C 批行高 42 的前提）。审核 tab 的「通过/拒绝」是
// 页面核心动作，保留双按钮。
const getRowTableActions = (item) => {
  const model = getRowActionModel(item);
  /**
   * plans/042 B2（灰度）：行内铅笔改成「进详情再编辑」，一条记录只有一条编辑主路径；
   * 但抽屉没有立刻拿掉 —— 它留在 ⋯ 里当逃生口，运营习惯了旧路径也不会被卡住。
   * 等详情页的就地编辑跑一段时间没出问题，再把这个入口删掉即可。
   */
  const drawerEscape = canEditCurrentTab.value
    ? [
        {
          id: 'quick-edit',
          label: '快速编辑（抽屉）',
          run: () => {
            // 计数（plans/042 B2）：四周后读 boh-admin-usage-counters-v1，
            // 抽屉为 0 就用证据删掉这个入口，而不是靠「感觉没人用了」
            bumpUsageCounter(USAGE_DRAWER_QUICK_EDIT);
            openEditModal(item);
          },
        },
      ]
    : [];
  if (isModerationTab.value || model.primary.length <= 1) {
    return { primary: model.primary, menu: [...model.menu, ...drawerEscape] };
  }
  return {
    primary: model.primary.slice(0, 1),
    menu: [...model.primary.slice(1), ...model.menu, ...drawerEscape],
  };
};

// 全局浮动行菜单（fixed 定位，避免被表格滚动容器裁剪）
const rowMenu = ref(null);
let rowMenuCleanup = null;
const closeRowMenu = () => {
  if (rowMenuCleanup) {
    try {
      rowMenuCleanup();
    } catch {
      /* ignore */
    }
    rowMenuCleanup = null;
  }
  rowMenu.value = null;
};
const openRowMenu = ({ rect, items }) => {
  closeRowMenu();
  if (!items?.length || typeof window === 'undefined') return;
  const MENU_W = 188;
  const MENU_H = items.length * 36 + 12;
  const openUp = rect.bottom + MENU_H + 8 > window.innerHeight;
  rowMenu.value = {
    items,
    x: Math.max(8, Math.min(rect.right - MENU_W, window.innerWidth - MENU_W - 8)),
    y: openUp
      ? Math.max(8, rect.top - MENU_H - 6)
      : Math.min(rect.bottom + 6, window.innerHeight - MENU_H - 8),
  };
  const scroller = document.querySelector('.g-sheet-table-scroll');
  const onPointer = (e) => {
    if (!e.target.closest('.row-float-menu') && !e.target.closest('.row-more-btn')) closeRowMenu();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') closeRowMenu();
  };
  const onScroll = () => closeRowMenu();
  document.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onScroll);
  scroller?.addEventListener('scroll', onScroll);
  rowMenuCleanup = () => {
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onScroll);
    scroller?.removeEventListener('scroll', onScroll);
  };
};
const runRowMenuItem = (menuItem) => {
  closeRowMenu();
  menuItem.run?.();
};

// C2: 审核流水线 —— 通过/拒绝成功后自动高亮下一条待审 + toast 撤销
const flashRowId = ref(null);
let flashRowTimer = null;
const moderateAndAdvance = async (item, kind) => {
  const cfg = moderationTabConfig.value;
  const prevStatus = cfg ? item?.[cfg.statusField] : undefined;
  try {
    if (kind === 'approve') await approveModerationItem(item);
    else await rejectModerationItem(item);
  } catch {
    return;
  } // 取消/失败时工厂已提示，不推进
  // 确认状态确已变更（排除原因弹窗取消等静默返回）
  const after = (currentData.value || []).find((r) => String(r?.id) === String(item?.id));
  const expected = kind === 'approve' ? cfg?.approveValue : cfg?.rejectValue;
  if (!after || (expected != null && after[cfg.statusField] !== expected)) return;
  const next = (currentData.value || []).find(
    (r) => String(r?.id) !== String(item?.id) && !isRejectedModerationRecord(r),
  );
  if (next) {
    flashRowId.value = String(next.id);
    if (flashRowTimer) clearTimeout(flashRowTimer);
    flashRowTimer = setTimeout(() => {
      flashRowId.value = null;
      flashRowTimer = null;
    }, 1800);
  }
  showToast(kind === 'approve' ? '审核通过已生效' : '已拒绝并记录原因', 'success', {
    label: '撤销',
    run: () => undoModeration({ id: item.id, status: prevStatus, tab: currentTab.value }),
  });
};
const undoModeration = async (snap) => {
  try {
    const cfg = moderationTabConfig.value;
    if (!cfg || snap.tab !== currentTab.value) {
      showToast('页面已切换，无法撤销', 'warning');
      return;
    }
    const { error } = await supabase
      .from(cfg.table)
      .update({ [cfg.statusField]: snap.status })
      .eq('id', snap.id);
    if (error) throw error;
    patchStoreRow(snap.tab, { id: snap.id, [cfg.statusField]: snap.status });
    clearTabFetchCache(snap.tab);
    showToast('已撤销本次审核', 'success');
  } catch (e) {
    showToast('撤销失败: ' + buildActionErrorMessage(e, '撤销失败'), 'error');
  }
};

// 内容工具栏 ⋯ 菜单：低频操作收纳（变更日志/备份/清理/到期开奖/全选）
const toolbarMenuItems = computed(() => {
  const items = [
    {
      id: 'columns',
      label: showColumnPanel.value ? '隐藏列配置' : '列配置',
      run: () => {
        showColumnPanel.value = !showColumnPanel.value;
      },
    },
    {
      id: 'command',
      label: '命令面板（⌘K）',
      run: () => openCommandPalette(),
    },
    {
      id: 'changelog',
      label: '变更日志',
      run: () => {
        showChangeLogPanel.value = !showChangeLogPanel.value;
      },
    },
    // plans/042 A2：置顶表从展开的筛选区下沉到 ⋯（它不是筛选动作，放筛选条里纯占位）
    {
      id: 'pin-tab',
      label: isTabPinned(currentTab) ? '取消置顶本表' : '置顶本表',
      run: () => togglePinnedTab(currentTab),
    },
  ];
  // 极简骨架原型（2026-11-12）：入口只挂在用户表上 —— 那一页目前只接了 users，
  // 放进其它 tab 会让人以为「点了能看积分」，实际还是用户列表（骗人的入口比没有更糟）。
  if (currentTab.value === 'users') {
    items.push({
      id: 'minimal-view',
      label: '极简视图（实验）',
      run: () => {
        router.push('/admin/users-minimal').catch(() => {});
      },
    });
  }
  if (currentTab.value === 'lotterySchedulerLogs') {
    items.push({
      id: 'clean-logs',
      label: isCleaningLogs.value ? '清理中...' : '清理日志',
      disabled: isCleaningLogs.value,
      run: () => cleanupSchedulerLogs(),
    });
  }
  items.push({
    id: 'backup',
    label: isExportingBackup.value ? '备份中...' : '备份全部数据',
    disabled: isExportingBackup.value,
    run: () => exportBackupData(),
  });
  if (isLotteryOpsTab.value) {
    items.push({
      id: 'due-draws',
      label: '执行到期开奖',
      disabled: lotteryDueDrawPending.value,
      run: () => runDueLotteryDraws(),
    });
  }
  return items;
});

// 导出菜单：区分「当前页」与「全部筛选结果」，条数回执（plans/027 S2）。
// 服务端真全选在批次 E 才做；当前「全部筛选结果」= 按同一筛选拉全量行导出。
const exportMenuItems = computed(() => [
  {
    id: 'export-page',
    label: `导出当前页（${paginatedData.value.length} 条）`,
    run: () => exportData(),
  },
  {
    id: 'export-all',
    label: `导出全部筛选结果（${totalRecordCount.value.toLocaleString()} 条）`,
    run: () => exportAllFiltered(),
  },
]);

// ==================== 变更日志中心注入 ====================
// 在 createNavigationCenter 之后注入, 因为需要 switchTab
const {
  addChangeLogEntry,
  addRecentRecord,
  togglePinnedTab,
  isTabPinned,
  jumpToRecentRecord,
  currentChangeLogEntries,
  currentPinnedTabs,
  recentRecordsForSidebar,
} = createChangeLogCenter({
  changeLogEntries,
  recentRecords,
  pinnedTabIds,
  currentTab,
  currentTabLabel,
  getUserInfo: () => userInfo.value,
  tabs,
  persistChangeLog,
  persistRecentRecords,
  persistPinnedTabs,
  switchTab,
});

const startAutoRefresh = () => {
  stopAutoRefresh();
  secondsUntilRefresh.value = 30;
  autoRefreshInterval.value = setInterval(() => {
    // 页面在后台时暂停倒计时与统计刷新, 避免无意义的 21 个 count 请求
    if (document.visibilityState === 'hidden') return;
    secondsUntilRefresh.value--;
    if (secondsUntilRefresh.value <= 0) {
      secondsUntilRefresh.value = 30;
      lastRefreshedAt.value = new Date().toISOString();
      fetchSecondaryData();
    }
  }, 1000);
};

const stopAutoRefresh = () => {
  if (autoRefreshInterval.value) {
    clearInterval(autoRefreshInterval.value);
    autoRefreshInterval.value = null;
  }
};

watch(
  activeAdminSection,
  (section) => {
    syncModuleFromSection(section);
    if (section === 'overview') {
      startAutoRefresh();
    } else {
      stopAutoRefresh();
    }
  },
  { immediate: true },
);

const fetchData = async ({ deferSecondary = false } = {}) => {
  if (deferSecondary) {
    await fetchTabData(currentTab.value);
    lastRefreshedAt.value = new Date().toISOString();
    runAfterFirstPaint(async () => {
      await fetchSecondaryData();
      lastRefreshedAt.value = new Date().toISOString();
    });
    return;
  }

  await Promise.allSettled([fetchTabData(currentTab.value), fetchSecondaryData()]);
  lastRefreshedAt.value = new Date().toISOString();
};

const refreshCurrentViewAfterMutation = async () => {
  // 数据已变更, 敏感字段缓存立即失效, 下次查询拉取最新数据
  flushSensitiveUsersCache();
  clearTabFetchCache(currentTab.value);
  // C1: 快照滚动位置，刷新后恢复（勾选按 id 比对，天然保留）
  const scroller =
    typeof document !== 'undefined' ? document.querySelector('.g-sheet-table-scroll') : null;
  const savedTop = scroller ? scroller.scrollTop : 0;
  await fetchTabData(currentTab.value);
  lastRefreshedAt.value = new Date().toISOString();
  if (scroller) {
    await nextTick();
    try {
      scroller.scrollTop = savedTop;
    } catch {
      /* ignore */
    }
  }
  runAfterFirstPaint(async () => {
    await fetchSecondaryData();
    lastRefreshedAt.value = new Date().toISOString();
  });
};

// ==================== 第二阶段: createMutationsCenter 工厂注入 ====================
/* ══ 最近删除（本机快照，2026-11-09）═════════════════════════════
   删除走的是物理 delete，误删只能翻数据库备份；但"当场发现删错"才是高频场景。
   删除成功后把整行 JSON 存进 localStorage（最多 30 条），从这里能原样插回去。
   ⚠️ 边界（刻意如此）：只覆盖**本浏览器**删的记录，换设备/清缓存即失效 —— 它不是
   跨设备回收站。要做跨设备回收站得给 products / lotteries 加 deleted_at，并同步改
   前台所有读取路径与 get_community_lotteries 这类 RPC，改表结构风险远大于本次收益。 */
const DELETED_SNAPSHOT_LIMIT = 30;
const deletedSnapshots = ref(readLocalJson(STORAGE_KEYS.deletedSnapshots, []));
const showDeletedSnapshotsPanel = ref(false);

const persistDeletedSnapshots = () => {
  writeLocalJson(STORAGE_KEYS.deletedSnapshots, deletedSnapshots.value);
};

/** 删除成功后由 mutations 中心回调（单条与批量两条路径都接） */
const recordDeletedSnapshots = ({ table, tab, tabLabel, items } = {}) => {
  // 只在删除成功后才会回调；forumCards 删除后立即失效前台卡位清单缓存
  if (tab === 'forumCards') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
  const list = (Array.isArray(items) ? items : []).filter(
    (item) => item && item.id !== undefined && item.id !== null,
  );
  if (!list.length) return;
  const deletedAt = new Date().toISOString();
  const entries = list.map((item) => ({
    /* key 带随机尾：同一毫秒批量删同 id 两次也不会撞（例如删了又恢复又删） */
    key: `${table}:${item.id}:${deletedAt}:${Math.random().toString(36).slice(2, 8)}`,
    table,
    tab,
    tabLabel,
    snapshot: JSON.parse(JSON.stringify(item)),
    deletedAt,
  }));
  deletedSnapshots.value = [...entries, ...deletedSnapshots.value].slice(0, DELETED_SNAPSHOT_LIMIT);
  persistDeletedSnapshots();
};

const removeDeletedSnapshot = (entry) => {
  deletedSnapshots.value = deletedSnapshots.value.filter((item) => item.key !== entry?.key);
  persistDeletedSnapshots();
};

/**
 * 快照恢复失败的归因（2026-11-10）。
 *
 * 三种失败都不是「网络抖动」，笼统提示会让人反复重试：
 *   · PGRST204 / 42703：快照里有表里不存在的列 —— 旧版本把列表派生列
 *     （entry_count / gift_scope_label …）一起存了；这条快照已不可用。
 *   · 23503：外键不存在 —— 账号类记录连 auth.users 一起删了，插不回来。
 *   · 23505：主键冲突 —— 同 ID 记录已存在（别重复恢复）。
 */
const describeRestoreError = (error) => {
  const code = String(error?.code || '').toUpperCase();
  if (code === 'PGRST204' || code === '42703') {
    return '这条快照由旧版本写入，含有表里不存在的展示字段，无法直接恢复';
  }
  if (code === '23503') return '关联的账号/记录已不存在（账号删除不可逆），无法恢复';
  if (code === '23505') return '同 ID 记录已存在，无需恢复';
  return buildActionErrorMessage(error, '恢复失败');
};

const restoreDeletedSnapshot = async (entry) => {
  if (!entry?.table || !entry?.snapshot) return;
  const row = entry.snapshot;
  const label = String(row.title ?? row.username ?? row.name ?? row.id ?? '');
  const confirmed = await dialog.confirm({
    title: '恢复到原表？',
    message: `把「${label}」插回「${entry.tabLabel || entry.table}」。\n若同 ID 的记录已存在，会因主键冲突失败。`,
    confirmText: '恢复',
  });
  if (!confirmed) return;
  try {
    assertAdminAction();
    await insertAdminRow(entry.table, row);
    if (entry.table === 'forum_card_items') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
    removeDeletedSnapshot(entry);
    /* 审计仍记 create（服务端 action 白名单只有 create/update/delete/... 那七种），
       用 meta 标明这是从删除快照恢复的，便于事后追 */
    logAdminAction({
      action: 'create',
      table: entry.table,
      id: row.id ?? null,
      meta: { tab: entry.tab, restored_from: 'deleted-snapshot' },
    });
    showToast('已恢复', 'success');
    await refreshCurrentViewAfterMutation();
  } catch (error) {
    logger.error('data-admin', '恢复删除快照失败:', error);
    showToast('恢复失败: ' + describeRestoreError(error), 'error');
  }
};

const clearDeletedSnapshots = async () => {
  if (!deletedSnapshots.value.length) return;
  const confirmed = await dialog.confirm({
    title: '清空最近删除',
    message: `将丢弃本机保存的 ${deletedSnapshots.value.length} 条删除快照（不影响数据库）。`,
    tone: 'danger',
    confirmText: '清空',
  });
  if (!confirmed) return;
  deletedSnapshots.value = [];
  persistDeletedSnapshots();
};

// 在 refreshCurrentViewAfterMutation 之后注入, 这样 mutations 工厂可以引用真实函数
const {
  deleteItem,
  deleteAdminUser,
  batchDelete,
  drawLotteryNow,
  redrawLottery,
  closeLottery,
  viewLotteryEntries,
  viewLotteryDrawLogs,
  viewLotteryFulfillments,
  advanceLotteryFulfillment,
  replaceLotteryWinner,
  retryLotteryNotification,
  approveModerationItem,
  rejectModerationItem,
  keepLimitedModerationItem,
  deleteModerationItem,
  applyModerationAction,
  updateModerationStatus,
  deleteModerationTarget,
  saveModerationLog,
  // 批量审核
  batchApproveModerationItems,
  batchRejectModerationItems,
  // 用户封禁/禁言
  banUser,
  unbanUser,
  issueLoginCode,
  muteUser,
  unmuteUser,
  isMissingRpcFunctionError,
  buildModerationErrorMessage,
} = createMutationsCenter({
  dialog,
  showToast,
  userInfo,
  assertAdminAction,
  invalidateSubscriptionCache,
  addChangeLogEntry,
  refreshCurrentViewAfterMutation,
  currentTab,
  currentTabLabel,
  getRelatedTypeLabels: (item) => [
    ...new Set(
      relatedJumpsForItem(item)
        .map((r) => r.tabLabel)
        .filter(Boolean),
    ),
  ],
  currentConfig,
  selectedItems,
  buildActionErrorMessage,
  setLotteryActionPending,
  isLotteryActionPending,
  setModerationPending,
  isModerationActionPending,
  moderationTabConfig,
  addRecentRecord,
  switchTab,
  // P1 修复: 传入 dataStore 用于封禁/禁言状态联动
  dataStore,
  // 删除成功后落本机快照，供「最近删除」恢复
  recordDeletedSnapshots,
});

const refreshAllData = async () => {
  isRefreshing.value = true;
  flushSensitiveUsersCache();
  clearTabFetchCache();
  await fetchData();
  isRefreshing.value = false;
  showToast('数据已刷新', 'success');
};

const cleanupSchedulerLogs = async () => {
  if (isCleaningLogs.value) return;
  const confirmed = await dialog.confirm({
    title: '清理调度日志',
    message: '将删除 30 天前的调度日志（保留最近 30 天）。确定执行？',
    confirmText: '清理',
  });
  if (!confirmed) return;

  isCleaningLogs.value = true;
  try {
    const { data, error } = await supabase.rpc('cleanup_lottery_scheduler_logs', {
      p_retention_days: 30,
    });
    if (error) throw error;
    const deletedCount = data?.deleted_count ?? 0;
    showToast(`已清理 ${deletedCount} 条过期日志`, 'success');
    clearTabFetchCache();
    await fetchData();
  } catch (err) {
    logger.error('清理调度日志失败:', err);
    showToast(`清理失败: ${err.message || '未知错误'}`, 'error');
  } finally {
    isCleaningLogs.value = false;
  }
};

// loadLotterySchedulerStatus 已上移至 fetchSecondaryData 之后, 以解决 createNavigationCenter 的 TDZ 依赖

const runDueLotteryDraws = async () => {
  if (lotteryDueDrawPending.value) return;
  if (
    !(await dialog.confirm({
      title: '批量开奖',
      message: '确定要立即执行所有已到期但未开奖的抽奖吗？',
      tone: 'warning',
      confirmText: '立即开奖',
    }))
  )
    return;

  lotteryDueDrawPending.value = true;
  try {
    assertAdminAction();
    const { data, error } = await supabase.rpc('execute_due_lottery_draws', {
      p_limit: 100,
      p_run_source: 'manual_admin',
    });
    if (error) throw error;
    if (!data?.ok) {
      throw new Error(String(data?.message || '执行到期开奖任务失败'));
    }
    showToast(
      `已扫描 ${Number(data.checked || 0)} 个，到期开奖 ${Number(data.drawn || 0)} 个，失败 ${Number(data.failed || 0)} 个`,
      Number(data.failed || 0) > 0 ? 'error' : 'success',
    );
    await refreshCurrentViewAfterMutation();
  } catch (error) {
    logger.error('data-admin', '执行到期开奖任务失败:', error);
    showToast('执行失败: ' + buildActionErrorMessage(error, '执行到期开奖任务失败'), 'error');
  } finally {
    lotteryDueDrawPending.value = false;
  }
};

const toDateTimeInputValue = (dateValue) => {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hour}:${minute}`;
};

// toISOStringFromInput / toDateInputValue 已迁移至 useDataAdminHelpers.js (导入即可用)

const getDraftKey = () =>
  `${currentTab.value}:${isEditing.value ? editingItem.value?.id || 'unknown' : 'new'}`;

const readDrafts = () => readLocalJson(STORAGE_KEYS.drafts, {});

/* ── 未保存草稿角标（2026-11-09）──
   草稿本身早就持久化在 localStorage（`boh-admin-edit-drafts-v1`），但没有任何地方
   提示"还有几条没存"：换设备 / 清缓存就静默丢了，而分组保存按钮曾经还是死 UI
   （见 handleSaveGroup）。这里按 tab 统计后映射到侧栏模块，让它在没打开那条记录时也可见。 */
const draftBadges = ref({});
const refreshDraftBadges = () => {
  const counts = {};
  for (const draft of Object.values(readDrafts() || {})) {
    const tabId = String(draft?.tabId || '');
    if (!tabId) continue;
    /* tabs.js 的 module 字段是唯一映射真源，别在这里另写一张 tab→module 表 */
    const moduleId = tabs.find((tab) => tab.id === tabId)?.module;
    if (!moduleId) continue;
    counts[moduleId] = (counts[moduleId] || 0) + 1;
  }
  draftBadges.value = counts;
};

const saveCurrentDraft = () => {
  if (!showModal.value || suppressDraftSave.value) return;
  const key = getDraftKey();
  if (!key) return;
  const drafts = readDrafts();
  drafts[key] = {
    tabId: currentTab.value,
    recordId: isEditing.value ? editingItem.value?.id || '' : '',
    isEditing: isEditing.value,
    editingItem: editingItem.value,
    jsonBuffers: jsonBuffers.value,
    updatedAt: new Date().toISOString(),
  };
  writeLocalJson(STORAGE_KEYS.drafts, drafts);
  refreshDraftBadges();
};

const clearCurrentDraft = () => {
  const drafts = readDrafts();
  delete drafts[getDraftKey()];
  writeLocalJson(STORAGE_KEYS.drafts, drafts);
  refreshDraftBadges();
};

const maybeRestoreDraft = async () => {
  const draft = readDrafts()[getDraftKey()];
  if (!draft?.editingItem) return;
  const updatedAt = draft.updatedAt ? formatDateTime(draft.updatedAt) : '上次';
  const choice = await dialog.confirmThree({
    title: '检测到未保存的草稿',
    message: `这条记录在 ${updatedAt} 有未保存的编辑内容。\n• 选「继续编辑」恢复并保留草稿\n• 选「重新开始」丢弃草稿并加载最新数据\n• 选「稍后再说」暂时关闭`,
    confirmText: '继续编辑',
    cancelText: '稍后再说',
    tertiaryText: '重新开始',
    tone: 'warning',
  });
  if (choice === 'cancel') return;
  if (choice === 'tertiary') {
    clearCurrentDraft();
    return;
  }
  // choice === 'confirm' => 恢复草稿
  suppressDraftSave.value = true;
  editingItem.value = { ...editingItem.value, ...draft.editingItem };
  jsonBuffers.value = { ...jsonBuffers.value, ...(draft.jsonBuffers || {}) };
  nextTick(() => {
    suppressDraftSave.value = false;
  });
};

const cloneComparable = (value) => JSON.parse(JSON.stringify(value || {}));

const getPayloadDiffs = (before = {}, after = {}) => {
  const diffs = [];
  Object.keys(after || {}).forEach((key) => {
    const fromValue = before?.[key];
    const toValue = after?.[key];
    if (JSON.stringify(fromValue ?? null) === JSON.stringify(toValue ?? null)) return;
    diffs.push({ key, from: fromValue, to: toValue });
  });
  return diffs;
};

const confirmPayloadDiffs = async (payload) => {
  if (!isEditing.value) {
    return await dialog.confirm({
      title: '新增记录',
      message: `确定要新增 1 条「${currentTabLabel.value}」记录吗？`,
      confirmText: '新增',
    });
  }
  const diffs = getPayloadDiffs(editingOriginalItem.value || {}, payload);
  if (!diffs.length) return true;
  const preview = diffs
    .slice(0, 8)
    .map(
      (diff) =>
        `${diff.key}: ${String(diff.from ?? '-').slice(0, 40)} -> ${String(diff.to ?? '-').slice(0, 40)}`,
    )
    .join('\n');
  return await dialog.confirm({
    title: '保存前差异预览',
    message: `保存前差异预览（${diffs.length} 项）：\n${preview}${diffs.length > 8 ? '\n...' : ''}\n\n确认保存？`,
    confirmText: '保存',
  });
};

// ==================== 编辑模态框 ====================
/* ── 「新增」改走对象页路由（plans/049 期 2，2026-11-25）────────────
   原来 handleAdminCreate 直接 `openEditModal()` 弹抽屉。用户口径是
   「一页一个完整页面来改东西」⇒ 新增应该是一个**独立的页**，有自己的地址：
     /admin/data-management/:tab/new
   这样「新增一条」可收藏、可从别处深链、浏览器返回键语义正常（回列表）。

   ⚠️ 这里刻意仍然保留 openEditModal 的**抽屉**路径给「编辑」用：
      编辑已经在详情页内做页内编辑（D2），抽屉只作为复杂字段的兜底。
      一次性把所有入口都切成路由会让本期改动面失控（21 个调用点），
      而用户最在意的是「新增时不要被浮层盖住」。 */
const handleAdminCreate = () => {
  if (!canCreateCurrentTab.value) {
    showToast('当前角色无权新增该表记录', 'error');
    return;
  }
  // 竖屏目录开着时先收起，否则会导航到对象页却仍被目录盖住
  portraitNavOpen.value = false;
  router
    .push({
      name: 'DataManagementCreate',
      params: { tab: currentTab.value },
    })
    .catch(() => {});
};

/** 进入新增对象页：做一次字段预处理（复用 openEditModal 的 null 分支） */
const ensureCreateFormReady = () => {
  if (!isCreateRecordPage.value) return;
  if (!dataConfig[recordTab.value]) return;
  // 已经准备好就不重跑（避免每次渲染都重置用户填了一半的内容）
  if (isEditing.value || Object.keys(editingItem.value || {}).length) return;
  openEditModal(null, { embedded: true });
};

watch(
  isCreateRecordPage,
  (on) => {
    if (on) nextTick(ensureCreateFormReady);
  },
  { immediate: true },
);

const openEditModal = async (item = null, opts = {}) => {
  try {
    pendingFocusField = opts.focusField || '';
    jsonBuffers.value = {};
    clearFieldErrors();
    userPickerKeyword.value = '';
    showUserPickerModal.value = false;
    if (item) {
      isEditing.value = true;
      /* 商品规格在**打开时**就归一（2026-11-11）：库里存的老数据可能是
         `{label:'配色', value:'蓝'}` 这种把类目名当名称的形态，不归一会让编辑器里
         出现三行一模一样的「配色」。原始项用同一份归一结果，否则一打开就显示
         「有未保存修改」。 */
      const baseItem =
        currentTab.value === 'products'
          ? { ...item, specifications: normalizeProductSpecs(item.specifications) }
          : item;
      editingItem.value = { ...baseItem };
      editingOriginalItem.value = cloneComparable(baseItem);
      addRecentRecord(item);

      if (currentTab.value === 'forum') {
        const { title, body } = splitForumContent(item.content);
        editingItem.value.title = String(item.title || title || '').trim();
        editingItem.value.content = body || '';
        if (!editingItem.value.status) {
          editingItem.value.status = 'approved';
        }
      }

      if (currentTab.value === 'subscriptions') {
        const planCode = String(editingItem.value.plan_code || '').trim();
        if (!editingItem.value.plan_name && planCode) {
          editingItem.value.plan_name = SUBSCRIPTION_PLAN_NAMES[planCode] || planCode;
        }
        if (!editingItem.value.billing_cycle) {
          editingItem.value.billing_cycle = 'monthly';
        }
        if (!editingItem.value.status) {
          editingItem.value.status = 'active';
        }
      }

      // 初始化 JSON/日期时间缓冲区
      currentFields.value.forEach((field) => {
        if (field.type === 'json' && item[field.key]) {
          jsonBuffers.value[field.key] = JSON.stringify(item[field.key], null, 2);
        }
        if (field.type === 'datetime') {
          editingItem.value[field.key] = toDateTimeInputValue(item[field.key]);
        }
        if (field.type === 'date') {
          editingItem.value[field.key] = toDateInputValue(item[field.key]);
        }
      });

      // 编辑已有礼物时，加载该用户的地址列表填充地址选择器
      if (currentTab.value === 'gifts' && item.user_id) {
        const addrList = await loadGiftAddresses(item.user_id);
        const existingAddressId = item.address_id;
        const matched = existingAddressId ? addrList.find((a) => a.id === existingAddressId) : null;
        const defaultAddr = matched || addrList[0] || null;
        if (defaultAddr) {
          editingItem.value.address_id = matched ? existingAddressId : defaultAddr.id;
          editingItem.value.shipping_recipient = defaultAddr.recipient || '';
          editingItem.value.shipping_phone = defaultAddr.phone || '';
          const region = defaultAddr.region ? defaultAddr.region + ' ' : '';
          editingItem.value.shipping_address = (region + (defaultAddr.detail || '')).trim();
        } else {
          editingItem.value.address_id = '';
          editingItem.value.shipping_recipient = '-';
          editingItem.value.shipping_phone = '-';
          editingItem.value.shipping_address = '该用户暂无收货地址';
        }
      } else if (currentTab.value === 'gifts') {
        giftAddressOptions.value = [];
        giftAddressRawList.value = [];
      }
    } else {
      isEditing.value = false;
      editingItem.value = {};
      editingOriginalItem.value = null;
      // 初始化默认值
      currentFields.value.forEach((field) => {
        if (field.type === 'tags' || field.type === 'specifications') {
          editingItem.value[field.key] = [];
        } else if (field.type === 'json') {
          editingItem.value[field.key] = {};
          jsonBuffers.value[field.key] = '{}';
        }
      });

      if (currentTab.value === 'gifts') {
        const year = new Date().getFullYear();
        const serial = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
        editingItem.value.user_id = '';
        editingItem.value.username = '';
        editingItem.value.address_id = '';
        editingItem.value.shipping_recipient = '';
        editingItem.value.shipping_phone = '';
        editingItem.value.shipping_address = '';
        editingItem.value.gift_no = `BOH-${year}-${serial}`;
        editingItem.value.gift_status = 'preparing';
        editingItem.value.gift_price = 0;
        editingItem.value.is_active = true;
        editingItem.value.completed_at = '';
        giftAddressOptions.value = [];
        giftAddressRawList.value = [];
      }

      if (currentTab.value === 'subscriptions') {
        const now = new Date();
        const expires = new Date(now);
        expires.setMonth(expires.getMonth() + 1);
        editingItem.value.user_id = '';
        editingItem.value.username = '';
        editingItem.value.email = '';
        editingItem.value.plan_code = 'pro';
        editingItem.value.plan_name = SUBSCRIPTION_PLAN_NAMES['pro'];
        editingItem.value.billing_cycle = 'monthly';
        editingItem.value.points_cost = 15;
        editingItem.value.duration_months = 1;
        editingItem.value.started_at = toDateTimeInputValue(now);
        editingItem.value.expires_at = toDateTimeInputValue(expires);
        editingItem.value.status = 'active';
        editingItem.value.metadata = {};
        jsonBuffers.value.metadata = '{}';
      }

      if (currentTab.value === 'news') {
        editingItem.value.id = await fetchNextNumericId('news', dataStore.news);
        editingItem.value.category = 'update';
        editingItem.value.title = '';
        editingItem.value.excerpt = '';
        editingItem.value.content = '';
        editingItem.value.date = toDateInputValue(new Date());
        editingItem.value.author =
          userInfo.value?.username || localStorage.getItem('username') || 'admin';
        editingItem.value.image = '';
        injectNewsTemplate(false);
      }

      if (currentTab.value === 'forum') {
        editingItem.value.title = '';
        editingItem.value.content = '';
        editingItem.value.author_id = userInfo.value?.id || '';
        editingItem.value.author_username =
          userInfo.value?.username || localStorage.getItem('username') || '';
        editingItem.value.status = 'approved';
      }

      if (currentTab.value === 'coreMemories') {
        editingItem.value.title = '';
        editingItem.value.category = 'general';
        editingItem.value.status = 'active';
        editingItem.value.priority = 50;
        editingItem.value.source_label = 'BOH 官方';
        editingItem.value.source_url = '';
        editingItem.value.tags = [];
        editingItem.value.content = '';
      }

      if (currentTab.value === 'bolekModels') {
        editingItem.value.mode_id = 'fast';
        editingItem.value.display_name = 'Fast';
        editingItem.value.tagline = '快速响应';
        editingItem.value.description = '';
        editingItem.value.provider = 'siliconflow';
        editingItem.value.provider_label = 'SiliconFlow';
        editingItem.value.model_id = 'Qwen/Qwen3-8B';
        editingItem.value.api_url = getDefaultApiUrlForBolekProvider('siliconflow');
        editingItem.value.capability = 'chat';
        editingItem.value.icon = 'zap';
        editingItem.value.temperature = 0.18;
        editingItem.value.top_p = 0.72;
        editingItem.value.frequency_penalty = 0.05;
        editingItem.value.max_tokens = 1600;
        editingItem.value.quota_multiplier = 1;
        editingItem.value.min_tier = 'free';
        editingItem.value.sort_order = 10;
        editingItem.value.status = 'active';
        editingItem.value.notes = '';
      }

      if (currentTab.value === 'lotteries') {
        editingItem.value.title = '';
        editingItem.value.description = '';
        editingItem.value.prize_title = '';
        editingItem.value.prize_description = '';
        editingItem.value.cover_image_url = '';
        editingItem.value.status = 'open';
        editingItem.value.fulfillment_status = 'pending_contact';
        editingItem.value.is_community_visible = true;
        editingItem.value.max_entries = null;
        editingItem.value.winner_count = 1;
        editingItem.value.pity_mode = 'count_only';
        editingItem.value.pity_reward_title = '';
        editingItem.value.pity_reward_description = '';
        editingItem.value.pity_overflow_reward_title = '';
        editingItem.value.pity_overflow_reward_description = '';
        editingItem.value.entry_deadline_at = '';
        editingItem.value.draw_at = '';
        editingItem.value.drawn_at = '';
        editingItem.value.winner_username = '';
      }

      if (currentTab.value === 'addresses') {
        editingItem.value.user_id = '';
        editingItem.value.username = '';
        editingItem.value.recipient = '';
        editingItem.value.phone = '';
        editingItem.value.region = '';
        editingItem.value.detail = '';
        editingItem.value.tag = '';
        editingItem.value.is_default = false;
      }

      if (currentTab.value === 'activities') {
        editingItem.value.id = await fetchNextNumericId('activities', dataStore.activities);
        editingItem.value.title = '';
        editingItem.value.date = toDateInputValue(new Date());
        editingItem.value.description = '';
        editingItem.value.image = '';
      }

      if (currentTab.value === 'products') {
        editingItem.value.id = await fetchNextNumericId('products', dataStore.products);
        editingItem.value.title = '';
        editingItem.value.category = PRODUCT_CATEGORY_OPTIONS[0].value;
        editingItem.value.description = '';
        editingItem.value.points_cost = 0;
        editingItem.value.stock = 0;
        editingItem.value.image = '';
        editingItem.value.specifications = [];
      }
    }
    // D2 升级：embedded = 详情页内编辑（复用全部字段预处理，但不弹抽屉）
    showModal.value = !opts.embedded;
    if (!opts.embedded) nextTick(maybeRestoreDraft);
    // E4: 直达字段（行内铅笔）— 抽屉渲染后滚动定位并高亮（embedded 无抽屉，跳过）
    if (pendingFocusField && !opts.embedded) {
      const target = pendingFocusField;
      pendingFocusField = '';
      nextTick(() => nextTick(() => editDrawerRef.value?.revealField?.(target)));
    }
  } catch (error) {
    logger.error('data-admin', '打开编辑弹窗失败:', error);
    showToast('打开编辑弹窗失败: ' + buildActionErrorMessage(error, '请稍后重试'), 'error');
    // 兜底: 确保弹窗一定会打开, 哪怕初始化失败
    if (!showModal.value) {
      isEditing.value = Boolean(item);
      if (item) {
        editingItem.value = { ...item };
        editingOriginalItem.value = cloneComparable(item);
      } else {
        editingItem.value = {};
        editingOriginalItem.value = null;
      }
      // embedded（详情页内编辑）失败兜底：不弹抽屉，编辑态由调用方复位
      showModal.value = !opts.embedded;
    }
  }
};

const navigateEditRecord = (direction) => {
  const idx = paginatedData.value.findIndex(
    (item) => String(item.id) === String(editingItem.value?.id),
  );
  const nextIdx = idx + direction;
  if (nextIdx < 0 || nextIdx >= paginatedData.value.length) return;
  openEditModal(paginatedData.value[nextIdx]);
};

const editDrawerNav = computed(() => {
  if (!showModal.value || !isEditing.value) return { hasPrev: false, hasNext: false, label: '' };
  const idx = paginatedData.value.findIndex(
    (item) => String(item.id) === String(editingItem.value?.id),
  );
  const total = paginatedData.value.length;
  return {
    hasPrev: idx > 0,
    hasNext: idx < total - 1,
    label: idx >= 0 ? `${idx + 1} / ${total}` : '',
  };
});

const closeModal = async ({ askDraft = true } = {}) => {
  if (askDraft && showModal.value && Object.keys(editingItem.value || {}).length > 0) {
    const shouldKeepDraft = await dialog.confirm({
      title: '保留草稿',
      message: '是否保留本次未保存草稿？\n选"保留"会保存草稿以便下次恢复；选"丢弃"会清除并关闭。',
      confirmText: '保留',
      cancelText: '丢弃',
    });
    if (shouldKeepDraft) saveCurrentDraft();
    else clearCurrentDraft();
  }
  showModal.value = false;
  showUserPickerModal.value = false;
  userPickerKeyword.value = '';
  showProductPicker.value = false;
  productPickerKeyword.value = '';
  addressAiText.value = '';
  giftAddressOptions.value = [];
  giftAddressRawList.value = [];
  editingItem.value = {};
  editingOriginalItem.value = null;
  jsonBuffers.value = {};
  clearFieldErrors();
  /* 新增对象页保存成功后要回列表（plans/049 期 2）：
     抽屉时代「关抽屉 = 回到列表」是自然结果，整页化之后
     「清空表单」只会留下一张空白的新增页 —— 用户会以为保存失败。
     ⚠️ 只在新增页收尾时跳；详情页内编辑的收尾由 detailEditing 分支负责
        （保存后留在详情页看新值，那是 D2 的既定行为）。 */
  if (isCreateRecordPage.value) goBackToRecordList();
};

const fetchUserPickerUsers = async () => {
  const fetchId = userPickerFetchId.value + 1;
  userPickerFetchId.value = fetchId;
  userPickerLoading.value = true;
  try {
    // H-1 修复：profiles 敏感字段已通过列级权限收窄，
    // admin 查询用户列表（含敏感字段）改用 admin_list_users_with_sensitive RPC。
    const keyword = sanitizeSearchTerm(userPickerKeyword.value);
    let data;
    try {
      data = await fetchSensitiveUsers({ p_search: keyword || null, p_limit: 200 });
    } catch (fetchError) {
      if (fetchId !== userPickerFetchId.value) return;
      throw fetchError;
    }

    if (fetchId !== userPickerFetchId.value) return;
    userPickerUsers.value = Array.isArray(data) ? data : [];
  } catch (error) {
    logger.warn('data-admin', '加载用户选择器失败:', error);
    showToast('加载用户列表失败', 'error');
  } finally {
    if (fetchId === userPickerFetchId.value) {
      userPickerLoading.value = false;
    }
  }
};

const openUserPicker = () => {
  if (!['gifts', 'subscriptions', 'addresses'].includes(currentTab.value)) return;
  showUserPickerModal.value = true;
  fetchUserPickerUsers();
};

const closeUserPicker = () => {
  showUserPickerModal.value = false;
};

// 加载指定用户的地址列表，填充 giftAddressOptions 和 giftAddressRawList
const loadGiftAddresses = async (userId) => {
  if (!userId) {
    giftAddressOptions.value = [];
    giftAddressRawList.value = [];
    return [];
  }
  try {
    const { data: addrRows } = await supabase
      .from('user_addresses')
      .select('id, recipient, phone, region, detail, is_default, created_at')
      .eq('user_id', userId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });
    const list = Array.isArray(addrRows) ? addrRows : [];
    giftAddressRawList.value = list;
    giftAddressOptions.value = list.map((addr) => {
      const region = addr.region ? addr.region + ' ' : '';
      const fullAddr = (region + (addr.detail || '')).trim();
      const tag = addr.is_default ? '【默认】' : '';
      return {
        value: addr.id,
        label: `${tag}${addr.recipient} ${addr.phone} ${fullAddr}`.trim(),
      };
    });
    return list;
  } catch (err) {
    logger.warn('data-admin', '加载用户地址列表失败:', err);
    giftAddressOptions.value = [];
    giftAddressRawList.value = [];
    return [];
  }
};

const selectGiftUser = async (user) => {
  editingItem.value.user_id = user.id;
  editingItem.value.username = user.username || '';
  // addresses 表用 recipient / phone
  // 仅在为空时自动填充用户已有收货信息，避免覆盖已编辑内容
  if (currentTab.value === 'addresses') {
    if (!editingItem.value.recipient) editingItem.value.recipient = user.shipping_recipient || '';
    if (!editingItem.value.phone) editingItem.value.phone = user.shipping_phone || '';
  } else {
    editingItem.value.email = user.email || '';
    // 从 user_addresses 加载地址列表，填入地址选择器
    const addrList = await loadGiftAddresses(user.id);
    // 默认选 is_default 的地址（列表已排序，第一条即默认）；若礼物已绑定 address_id 则保留
    const existingAddressId = editingItem.value.address_id || '';
    const matched = existingAddressId ? addrList.find((a) => a.id === existingAddressId) : null;
    const defaultAddr = matched || addrList[0] || null;
    if (defaultAddr) {
      editingItem.value.address_id = defaultAddr.id;
      editingItem.value.shipping_recipient = defaultAddr.recipient || '';
      editingItem.value.shipping_phone = defaultAddr.phone || '';
      const region = defaultAddr.region ? defaultAddr.region + ' ' : '';
      editingItem.value.shipping_address = (region + (defaultAddr.detail || '')).trim();
    } else {
      editingItem.value.address_id = '';
      editingItem.value.shipping_recipient = '-';
      editingItem.value.shipping_phone = '-';
      editingItem.value.shipping_address = '该用户暂无收货地址，请先在地址管理中添加';
    }
  }
  showUserPickerModal.value = false;
};

// 礼物编辑：切换地址选择器
const handleSelectGiftAddress = (addrId) => {
  const id = String(addrId || '').trim();
  if (!id) {
    // 选「使用默认地址」：取 is_default 的地址（giftAddressOptions 第一条）
    editingItem.value.address_id = '';
    // 重新从已加载列表取默认地址更新展示
    const _list = giftAddressRawList.value;
    const defaultAddr = _list.find((a) => a.is_default) || _list[0] || null;
    if (defaultAddr) {
      editingItem.value.shipping_recipient = defaultAddr.recipient || '';
      editingItem.value.shipping_phone = defaultAddr.phone || '';
      const region = defaultAddr.region ? defaultAddr.region + ' ' : '';
      editingItem.value.shipping_address = (region + (defaultAddr.detail || '')).trim();
    } else {
      editingItem.value.shipping_recipient = '-';
      editingItem.value.shipping_phone = '-';
      editingItem.value.shipping_address = '该用户暂无收货地址';
    }
    return;
  }
  editingItem.value.address_id = id;
  const matched = giftAddressRawList.value.find((a) => a.id === id);
  if (matched) {
    editingItem.value.shipping_recipient = matched.recipient || '';
    editingItem.value.shipping_phone = matched.phone || '';
    const region = matched.region ? matched.region + ' ' : '';
    editingItem.value.shipping_address = (region + (matched.detail || '')).trim();
  }
};

const clearSelectedGiftUser = () => {
  editingItem.value.user_id = '';
  editingItem.value.username = '';
  if (currentTab.value === 'addresses') {
    editingItem.value.recipient = '';
    editingItem.value.phone = '';
  } else {
    editingItem.value.email = '';
    editingItem.value.shipping_recipient = '';
    editingItem.value.shipping_phone = '';
    editingItem.value.shipping_address = '';
  }
};

// 地址管理 AI 识别：从粘贴文本提取收件人/电话/地区/详细地址
const extractJsonPayload = (rawText = '') => {
  const normalizedText = String(rawText || '').trim();
  if (!normalizedText) return null;
  const fencedMatch = normalizedText.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const directSource = fencedMatch?.[1] || normalizedText;
  const jsonBlockMatch = directSource.match(/\{[\s\S]*\}/);
  const source = (jsonBlockMatch?.[0] || directSource).trim();
  try {
    return JSON.parse(source);
  } catch {
    return null;
  }
};

const normalizePhone = (value = '') => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const hasLeadingPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return hasLeadingPlus ? `+${digits}` : digits;
};

const loadAddressAiModel = async () => {
  if (addressAiModelRef.value) return addressAiModelRef.value;
  try {
    const result = await listActiveBolekModelConfigs();
    if (!result.ok || !Array.isArray(result.data) || result.data.length === 0) return null;
    const { chatModes, availableModels } = buildBolekRuntimeModels(result.data);
    const mode = chatModes.find((m) => m.id === 'fast') || chatModes[0];
    const resolved = availableModels.find((m) => m.id === mode?.model) || availableModels[0];
    addressAiModelRef.value = {
      modeId: mode?.id || 'fast',
      provider: resolved?.providerKey || 'boh',
      url: resolved?.url || '',
      modelTag: resolved?.id || 'boh:fast',
    };
    return addressAiModelRef.value;
  } catch (err) {
    logger.warn('data-admin', '加载地址 AI 模型失败:', err);
    return null;
  }
};

const handleExtractAddress = async () => {
  const rawText = String(addressAiText.value || '').trim();
  if (!rawText) return showToast('请先粘贴地址原文', 'warning');

  const model = await loadAddressAiModel();
  if (!model?.modeId) return showToast('AI 地址识别模型未配置，请手动填写', 'error');

  isProcessingAddressAi.value = true;
  const systemPrompt = [
    '你是一个地址信息提取助手。',
    '从用户粘贴的文本中提取收件人姓名、联系电话、省市区、详细地址。',
    '只返回 JSON。',
    '返回格式: {"recipient":"...","phone":"...","region":"...","detail":"..."}',
  ].join('');
  try {
    const payload = {
      model: model.modelTag,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: rawText },
      ],
      temperature: 0.1,
      stream: false,
    };
    const vaultResult = await callVaultSiliconChat({
      provider: model.provider,
      purpose: 'chat',
      mode: model.modeId,
      apiUrl: model.url,
      payload,
      timeoutMs: 12000,
    });
    if (!vaultResult.ok) throw new Error(vaultResult.error?.message || 'AI 识别代理请求失败');
    const rawContent = vaultResult.data?.choices?.[0]?.message?.content;
    const result = extractJsonPayload(rawContent);
    if (!result || typeof result !== 'object') throw new Error('AI 返回内容不可解析');

    const recipient = String(result.recipient || '').trim();
    const phone = normalizePhone(result.phone || '');
    const region = String(result.region || '').trim();
    const detail = String(result.detail || '').trim();

    if (!recipient && !phone && !region && !detail) {
      return showToast('AI 未识别到有效信息，请补充文本', 'warning');
    }
    if (recipient) editingItem.value.recipient = recipient;
    if (phone) editingItem.value.phone = phone;
    if (region) editingItem.value.region = region;
    if (detail) editingItem.value.detail = detail;
    showToast('已填入识别结果，请核对后保存', 'success');
  } catch (err) {
    logger.error('data-admin', 'AI 地址识别失败:', err);
    showToast('AI 识别失败，请手动填写', 'error');
  } finally {
    isProcessingAddressAi.value = false;
  }
};

const clearAddressAiText = () => {
  addressAiText.value = '';
};

// P0 修复: saveData 竞态条件 - 使用 saveDataId 模式防止重复提交
let saveDataIdCounter = 0;
const activeSaveDataId = ref(0);

const editDrawerRef = ref(null);
/** 新增对象页的编辑器实例（与 editDrawerRef 是两个实例，互斥挂载） */
const createDrawerRef = ref(null);

/**
 * 编辑表单的 props + 事件绑定 —— **单一真源**（plans/049 期 2）。
 *
 * 改造前模板里有两份 60 行的重复绑定（详情页内编辑 / 兜底抽屉），
 * 本期要加第三个实例（新增对象页）。三份手写必然漂移：
 * 上一次改字段时 `@update-json-buffer` 就只补了其中一份。
 *
 * ⚠️ 用 computed 而不是普通对象：里面读的是 ref / computed（editingItem、
 *    currentFields、editDrawerNav…），普通对象只会在 setup 期求值一次，
 *    之后表单永远是空的。`v-bind` 拿到的是「当前快照」而不是静态字面量。
 * ⚠️ 事件处理器同名 key 用 `onXxx` 形式（camelCase），与 Vue 3 的
 *    `v-bind` 事件解析一致：`@update-field` 对应 `onUpdateField`。
 *    写成 `'@update-field'` 在 v-bind 对象里**不会生效**（v-bind 只认 onXxx）。
 */
const editorBindings = computed(() => ({
  plain: isPlainRecordTab.value,
  isEditing: isEditing.value,
  editingItem: editingItem.value,
  currentTab: currentTab.value,
  currentFields: currentFields.value,
  isSaving: isSaving.value,
  isNewsTab: isNewsTab.value,
  canRegenerateAutoId: canRegenerateAutoId.value,
  currentTabLabel: currentTabLabel.value,
  fieldErrors, // reactive 对象，不是 ref —— 不能写 .value
  jsonBuffers: jsonBuffers.value,
  selectedGiftUser: selectedGiftUser.value,
  showUserPicker: showUserPickerModal.value,
  userPickerKeyword: userPickerKeyword.value,
  filteredGiftUsers: filteredGiftUsers.value,
  addressBundleText: addressBundleText.value,
  addressAiText: addressAiText.value,
  isProcessingAddressAi: isProcessingAddressAi.value,
  giftAddressOptions: giftAddressOptions.value,
  uploadingImageFields: uploadingImageFields.value,
  userPickerLoading: userPickerLoading.value,
  showProductPicker: showProductPicker.value,
  productPickerKeyword: productPickerKeyword.value,
  productPickerLoading: productPickerLoading.value,
  filteredProducts: filteredProducts.value,
  hasPrevRecord: editDrawerNav.value.hasPrev,
  hasNextRecord: editDrawerNav.value.hasNext,
  recordNavLabel: editDrawerNav.value.label,
  /* ⚠️ `update:xxx` 类事件的 v-bind 键**必须带冒号且加引号**：
     `'onUpdate:addressAiText'` ✅ / `onUpdateAddressAiText` ❌
     后者的驼峰化把冒号吃掉了，Vue 认不出这个键 ⇒ 输入框的双向绑定静默失效
     （不是报错，是「打字没反应」——本次重构第一版就是这么错的，
      被 data-admin-edit-wiring.test.js 的 emits 全覆盖断言抓到）。 */
  'onUpdate:userPickerKeyword': (v) => (userPickerKeyword.value = v),
  'onUpdate:addressAiText': (v) => (addressAiText.value = v),
  'onUpdate:productPickerKeyword': (v) => (productPickerKeyword.value = v),
  onExtractAddress: handleExtractAddress,
  onClearAddressAiText: clearAddressAiText,
  onSelectGiftAddress: handleSelectGiftAddress,
  onToggleProductPicker: toggleProductPicker,
  onSelectProduct: selectProduct,
  isFieldDisabled,
  isImageUploadPending,
  onClose: onDrawerClose,
  onSave: saveData,
  onSaveGroup: handleSaveGroup,
  onDuplicateTemplate: handleCreateFromTemplate,
  onSaveAndNext: saveAndEditNext,
  onSaveAndCreate: saveAndCreateNext,
  onPrevRecord: () => navigateEditRecord(-1),
  onNextRecord: () => navigateEditRecord(1),
  onRegenerateId: regenerateAutoIdForCurrentTab,
  onRegenerateNewsId: regenerateNewsId,
  onInjectNewsTemplate: injectNewsTemplate,
  onGenerateExcerpt: generateExcerptFromContent,
  onCopyAddressBundle: copyAddressBundle,
  onOpenUserPicker: openUserPicker,
  onCloseUserPicker: closeUserPicker,
  onSelectGiftUser: selectGiftUser,
  onClearGiftUser: clearSelectedGiftUser,
  onClearImageField: clearImageField,
  onCopyImageValue: copyImageValue,
  onImageUpload: handleAdminImageUpload,
  onAddTag: addTag,
  onRemoveTag: removeTag,
  onAddSpec: addSpec,
  onRemoveSpec: removeSpec,
  onClearFieldError: clearFieldError,
  onValidateField: validateField,
  onUpdateField: handleUpdateField,
  onUpdateJsonBuffer: handleUpdateJsonBuffer,
  onUpdateSpecField: handleUpdateSpecField,
  onBolekKeySelect: handleBolekKeySelect,
}));

// E4: 行内铅笔直达字段 —— 记录抽屉打开后要定位的字段 key，被 openEditModal 消费一次即清空。
// 只做同步交接、不参与渲染，故用普通 let 而非 ref（与 editDrawerRef 同层声明）。
let pendingFocusField = '';

// C1: 写后单行 patch（命中当前页时跳过整表刷新，保留滚动与勾选）
const patchStoreRow = (tabId, row) => {
  if (!row || (row.id == null && row.id !== 0)) return false;
  const rows = dataStore[tabId];
  if (!Array.isArray(rows)) return false;
  const idx = rows.findIndex((r) => String(r?.id) === String(row.id));
  if (idx < 0) return false;
  rows[idx] = { ...rows[idx], ...row };
  return true;
};

// 保存失败时定位首个错误字段（展开分组 + 滚动 + 高亮）
const revealFirstError = () => {
  const key = (currentFields.value || []).map((f) => f.key).find((k) => fieldErrors[k]);
  if (key) nextTick(() => editDrawerRef.value?.revealField?.(key));
};

// E3: 连续作业（保存并下一条 / 保存并新建）
const saveAndEditNext = async () => {
  if (await saveData({ keepOpen: true })) navigateEditRecord(1);
};
const saveAndCreateNext = async () => {
  if (await saveData({ keepOpen: true })) openEditModal(null);
};

const saveData = async ({ keepOpen = false } = {}) => {
  // 先检查锁：防止计数器被篡改后导致 finally 永远不释放锁
  if (isSaving.value) {
    showToast('已有保存操作进行中，请稍候', 'warning');
    return false;
  }
  // 使用原子计数器防止竞态
  const currentSaveId = ++saveDataIdCounter;
  activeSaveDataId.value = currentSaveId;
  isSaving.value = true;
  try {
    assertAdminAction();
    clearFieldErrors();

    if (currentTab.value === 'news') {
      injectNewsTemplate(false);
      generateExcerptFromContent(false);
    }

    if (detailBirthdayDraftInvalid.value) {
      showToast('生日格式无效，请补全 MM-DD 或清空', 'error');
      isSaving.value = false;
      return false;
    }

    if (!validateRequiredFields()) {
      showToast('请先补全必填字段', 'error');
      isSaving.value = false;
      revealFirstError();
      return false;
    }

    const hasInvalidField = currentFields.value.some((field) => !validateField(field.key));
    if (hasInvalidField) {
      showToast('请修复表单错误后再保存', 'error');
      isSaving.value = false;
      revealFirstError();
      return false;
    }

    // 处理 JSON 字段
    for (const field of currentFields.value) {
      if (field.type === 'json' && jsonBuffers.value[field.key]) {
        try {
          editingItem.value[field.key] = JSON.parse(jsonBuffers.value[field.key]);
        } catch (_e) {
          showToast(`${field.label} JSON 格式错误`, 'error');
          isSaving.value = false;
          nextTick(() => editDrawerRef.value?.revealField?.(field.key));
          return false;
        }
      }
    }

    const table = currentConfig.value.table;
    const strategy = SAVE_STRATEGIES[currentTab.value];
    if (!strategy) {
      showToast(`暂不支持保存 ${currentTabLabel.value}`, 'error');
      isSaving.value = false;
      return false;
    }
    const dataToSave = await strategy({
      editingItem: editingItem.value,
      originalItem: editingOriginalItem.value,
      isEditing: isEditing.value,
      userId: userInfo.value?.id,
      userName: userInfo.value?.username,
      validateNewsPayload,
    });

    // 移除 id 字段（如果是新增）
    if (!isEditing.value && !TABS_KEEP_ID_ON_INSERT.has(currentTab.value)) {
      delete dataToSave.id;
    }

    if (!(await confirmPayloadDiffs(dataToSave))) {
      isSaving.value = false;
      return false;
    }

    let savedRowPatched = false;
    if (isEditing.value) {
      const targetId = editingItem.value.id;
      let savedRow = null;

      // profiles（users / points 两页签）走双通道，原因见
      // docs/reports/2026-11/2026-11-11-数据管理面板功能可行性全量审查.md §2 P0-1：
      //   ① role/points/experience/tags/hide_online_status 的列级 UPDATE 是
      //      2026090803 有意收窄的 ⇒ 直更必然 42501；而「补 GRANT」会让普通用户
      //      借 profiles_update_self 自升 admin（已实测）⇒ 只能走 SECURITY DEFINER RPC。
      //   ② profiles 没有表级 SELECT，`.select()`（= RETURNING *）会撞
      //      shipping_*/pushplus_token 的列级收窄 ⇒ 回读必须给显式列。
      if (table === 'profiles') {
        const { adminPatch, rest: restPayload } = splitProfileWritePayload(dataToSave);

        if (Object.keys(adminPatch).length) {
          const rpcRow = await adminUpdateUserProfile(targetId, adminPatch);
          if (rpcRow) savedRow = rpcRow;
        }

        if (Object.keys(restPayload).length) {
          const restRow = await updateProfileRow(
            targetId,
            restPayload,
            PROFILE_SAVE_SELECT_COLUMNS,
          );
          savedRow = { ...(savedRow || {}), ...restRow };
        }

        if (!savedRow) {
          throw new Error('保存失败：没有可提交的字段变更');
        }
      } else {
        const { data, error } = await supabase
          .from(table)
          .update(dataToSave)
          .eq('id', targetId)
          .select();
        if (error) throw error;
        if (!Array.isArray(data) || data.length === 0) {
          throw new Error('保存失败：没有记录被更新，请检查管理员权限或记录是否存在');
        }
        savedRow = data[0];
      }

      if (currentTab.value === 'products') invalidateProductsCache();
      if (currentTab.value === 'subscriptions')
        invalidateSubscriptionCache(dataToSave.user_id || editingItem.value.user_id);
      if (currentTab.value === 'forumCards') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
      if (currentTab.value === 'coreMemories') await syncCoreMemoriesIndex();
      if (currentTab.value === 'news' || currentTab.value === 'activities')
        await syncSiteContentIndex();
      if (currentTab.value === 'forumMemories' && dataToSave.status === 'active')
        await syncForumMemoryIndex();
      if (currentTab.value === 'bolekModels') {
        clearVaultModelCache().catch((e) => logger.warn('清除模型缓存失败:', e));
      }
      addChangeLogEntry('update', editingItem.value, {
        diffs: getPayloadDiffs(editingOriginalItem.value || {}, dataToSave).slice(0, 20),
      });
      // 审计留痕（plans/027 E6.1）：update 带 diff，失败静默
      logAdminAction({
        action: 'update',
        table,
        id: savedRow?.id ?? editingItem.value?.id ?? null,
        diff: getPayloadDiffs(editingOriginalItem.value || {}, dataToSave).slice(0, 20),
        meta: { tab: currentTab.value },
      });
      // C1: 命中当前页则单行 patch，跳过整表刷新（保留滚动与勾选）
      savedRowPatched = patchStoreRow(currentTab.value, savedRow);
      if (savedRowPatched) clearTabFetchCache(currentTab.value);
      showToast('数据更新成功', 'success');
    } else {
      if (currentTab.value === 'gifts' && dataToSave.is_active) {
        const { error: archiveError } = await supabase
          .from('user_gifts')
          .update({ is_active: false })
          .eq('user_id', dataToSave.user_id);
        if (archiveError) throw archiveError;
      }
      const { error } = await supabase.from(table).insert([dataToSave]);
      if (error) throw error;
      if (currentTab.value === 'products') invalidateProductsCache();
      if (currentTab.value === 'subscriptions') invalidateSubscriptionCache(dataToSave.user_id);
      if (currentTab.value === 'forumCards') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
      if (currentTab.value === 'coreMemories') await syncCoreMemoriesIndex();
      if (currentTab.value === 'news' || currentTab.value === 'activities')
        await syncSiteContentIndex();
      if (currentTab.value === 'forumMemories' && dataToSave.status === 'active')
        await syncForumMemoryIndex();
      if (currentTab.value === 'bolekModels') {
        clearVaultModelCache().catch((e) => logger.warn('清除模型缓存失败:', e));
      }
      searchQuery.value = '';
      currentPage.value = 1;
      addChangeLogEntry(
        'create',
        { id: dataToSave.id || editingItem.value.id || '' },
        {
          fields: Object.keys(dataToSave),
        },
      );
      logAdminAction({
        action: 'create',
        table,
        id: dataToSave.id ?? editingItem.value?.id ?? null,
        meta: { tab: currentTab.value },
      });
      showToast('数据添加成功', 'success');
    }

    clearCurrentDraft();
    if (keepOpen) {
      // 连续作业：不关抽屉，重锚定原始值避免误报未保存
      editingOriginalItem.value = cloneComparable(editingItem.value);
      if (savedRowPatched) lastRefreshedAt.value = new Date().toISOString();
      return true;
    }
    if (!savedRowPatched) {
      await refreshCurrentViewAfterMutation();
    } else {
      lastRefreshedAt.value = new Date().toISOString();
    }
    await closeModal({ askDraft: false });
    // 保存成功 → 重取详情。纯文字对象页（期 5）没有「退出编辑态」：
    // 保持页面即编辑器，重取会重新播种并归零脏状态。
    if (detailEditing.value) {
      if (!isPlainRecordTab.value) detailEditing.value = false;
      recordPaneRef.value?.fetchRecord?.();
    }
    return true;
  } catch (error) {
    // P0 修复: 检查是否是当前保存请求，忽略过期的请求错误
    if (activeSaveDataId.value !== currentSaveId) {
      logger.warn('data-admin', '忽略过期的保存请求错误（已有新的保存请求）');
      return false;
    }
    logger.error('data-admin', '保存失败:', error);
    showToast('保存失败: ' + buildActionErrorMessage(error, '保存失败'), 'error');
    return false;
  } finally {
    // P0 修复: 仅当是当前保存请求时才释放锁
    if (activeSaveDataId.value === currentSaveId) {
      isSaving.value = false;
      activeSaveDataId.value = 0;
    }
  }
};

// 第二阶段: 所有 mutations (deleteItem / drawLotteryNow / approveModerationItem / batchDelete 等)
// 已迁移至 composables/useDataAdminMutations.js (createMutationsCenter 工厂)
// 工厂在 refreshCurrentViewAfterMutation 之后注入, 上述 let 变量会被重新赋值为真实函数
// 这里删除内联的重复实现, 避免命名冲突与重复定义

/* ── 编辑抽屉的两个补充动作（2026-11-09）─────────────────────────
   ① 「保存「××」」分组按钮：它一直在 emit saveGroup，但两个 EditDrawer 实例
      都没绑处理器 ⇒ 点了既不保存也不提示（死 UI）。保存管线是按整条 payload 提交的
      （saveStrategies 没有"只写这一组"的通道），所以这里等价于一次 keepOpen 保存：
      存完整条、抽屉不关，用户接着改下一组。
   ② 「以此为模板」：抽奖每期要填 15+ 个字段，从空白开始是纯粹的重复劳动。 */
const handleSaveGroup = () => saveData({ keepOpen: true });

/** 模板复制时一律清掉的字段：主键、插入/更新时间，以及开奖与统计的运行时结果 */
const TEMPLATE_STRIP_KEYS = new Set([
  'id',
  'created_at',
  'updated_at',
  'entry_count',
  'current_user_entry_id',
  'current_user_entry_created_at',
  'current_user_entry_number',
  'winner_user_id',
  'winner_username',
  'winners',
  'drawn_at',
  'draw_attempted_at',
  'draw_failed_at',
  'draw_failure_message',
  'draw_candidate_hash',
  'draw_algorithm_version',
]);

/** 把 datetime 值整体往后推 N 天（编辑态的值是 `YYYY-MM-DDTHH:mm`，走本地时区往返） */
const shiftDateTimeValue = (value, days) => {
  if (!value) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  date.setDate(date.getDate() + days);
  return toDateTimeInputValue(date);
};

const handleCreateFromTemplate = () => {
  if (!isEditing.value) return;
  const previousDraftKey = `${currentTab.value}:${editingItem.value?.id || 'unknown'}`;
  const source = { ...(editingItem.value || {}) };
  const next = {};
  for (const field of currentFields.value) {
    if (TEMPLATE_STRIP_KEYS.has(field.key)) continue;
    if (source[field.key] !== undefined) next[field.key] = source[field.key];
  }
  /* 抽奖额外两步：状态退回草稿（模板不该直接以"报名中"上线），两个时间顺延一周
     —— 保留原有"截止 → 开奖"的间隔，只把整段窗口往后挪。 */
  if (currentTab.value === 'lotteries') {
    next.status = 'draft';
    next.entry_deadline_at = shiftDateTimeValue(next.entry_deadline_at, 7);
    next.draw_at = shiftDateTimeValue(next.draw_at, 7);
  }
  editingItem.value = next;
  editingOriginalItem.value = {};
  isEditing.value = false;
  clearFieldErrors();
  jsonBuffers.value = {};
  /* 草稿 key 从 `<tab>:<id>` 变成了 `<tab>:new`：旧的那条必须一起删掉，
     否则它还留在 localStorage 里 —— 角标数字不减，下次打开原记录还会被
     「检测到未保存草稿」拦一次（2026-11-10 修，之前只重算了角标）。 */
  const drafts = readDrafts();
  if (drafts[previousDraftKey]) {
    delete drafts[previousDraftKey];
    writeLocalJson(STORAGE_KEYS.drafts, drafts);
  }
  refreshDraftBadges();
  showToast('已按这条内容新建草稿，确认无误后保存', 'success');
};

// ==================== 辅助方法（已拆分到 useDataAdminHelpers.js） ====================
// formatCellValue / formatDate / formatDateTime / getBadgeType / getTags /
// getHighlightKeyword / highlightCellValue / getJsonPreview / downloadBlob /
// getRelatedJump / toDateInputValue / toISOStringFromInput / normalizeQuickEditValue /
// isAnomalyRow / getAnomalyReason 已迁移到 composable

// createHighlightHelpers / createRelatedJumpHelpers / createAnomalyHelpers
// 已下移至 createGlobalSearchCenter 之后 (依赖 searchQuery / 搜索范围)

const jumpToRelatedRecord = (jump, item) => {
  if (!jump?.tabId) return;
  addRecentRecord(item);
  switchTab(jump.tabId, { search: jump.search });
};

// ===== 引用面板：一条记录的所有关联入口（复用 RELATED_JUMP_MAP）=====
const showRelatedPanel = ref(false);
const relatedPanelItem = ref(null);
const relatedJumpsForItem = (item) => {
  if (!item) return [];
  return currentColumns.value
    .map((col) => ({ col, jump: getRelatedJump(col, item) }))
    .filter((x) => x.jump)
    .map((x) => ({
      field: x.col.label,
      tabId: x.jump.tabId,
      search: x.jump.search,
      tabLabel: getTabLabel(x.jump.tabId),
    }));
};
const openRelatedPanel = (item) => {
  relatedPanelItem.value = item;
  showRelatedPanel.value = true;
};
const closeRelatedPanel = () => {
  showRelatedPanel.value = false;
  relatedPanelItem.value = null;
};

const isInlineEditable = (col, item) => {
  if (!item?.id || isReadOnlyTab.value || isModerationTab.value) return false;
  return inlineEditableFieldKeys.value.has(col.key);
};

const startInlineEdit = (item, col) => {
  if (!isInlineEditable(col, item)) return;
  inlineEditState.rowId = getRowIdentity(item);
  inlineEditState.fieldKey = col.key;
  inlineEditState.value = item[col.key] ?? '';
};

// E4: 单元格快捷编辑 —— 行内支持的走行内（select/number/text…），
// textarea/tags/json/image 等走抽屉并直达对应字段，铅笔不再是死按钮
// （editDrawerRef / pendingFocusField 见 saveData 上方声明）
const isDrawerEditable = (col, item) => {
  if (!item?.id || isReadOnlyTab.value || isModerationTab.value) return false;
  if (inlineEditableFieldKeys.value.has(col.key)) return false;
  const field = getFieldByKey(col.key);
  if (!field || field.disabled) return false;
  return (TAB_WRITABLE_FIELDS[currentTab.value] || []).includes(col.key);
};
const isCellEditable = (col, item) => isInlineEditable(col, item) || isDrawerEditable(col, item);
const quickEditCell = (item, col) => {
  if (isInlineEditable(col, item)) startInlineEdit(item, col);
  else if (isDrawerEditable(col, item)) openEditModal(item, { focusField: col.key });
};

/**
 * 卡片视图「整卡点击即编辑」（config: cardView.clickToEdit，如官方事实 tab）——
 * 动作区/复制键已 stopPropagation，键盘可达（role=button + Enter/Space）。
 * 仅对显式开启 clickToEdit 的 tab 生效，不影响抽奖等既有卡片。
 */
const handleCardClick = (item) => {
  if (!currentCardViewConfig.value?.clickToEdit) return;
  if (!canEditCurrentTab.value) return;
  openEditModal(item);
};

// ==================== 官方事实速记（2026-10-16；2026-10-18 批量 + JSONL 导入）====================
// 一句话入库：显式前缀/已知成员名/关键词 自动归类（解析器见 composables/quick-fact.js，
// 纯函数有单测）。入库后同步向量索引 —— 与抽屉保存同一条铁律。
const quickFactText = ref('');
const quickFactSaving = ref(false);
const quickFactBatchMode = ref(false);

const toggleQuickFactBatchMode = () => {
  quickFactBatchMode.value = !quickFactBatchMode.value;
};

/** 单行速记入库：解析 → SAVE_STRATEGIES 归一 → insert。返回 null 表示该行没法解析。 */
const insertQuickFactLine = async (lineText, knownNames) => {
  const parsed = parseQuickFact(lineText, { knownNames });
  if (!parsed) return null;
  const dataToSave = await SAVE_STRATEGIES.coreMemories({
    editingItem: parsed,
    isEditing: false,
    userId: userInfo.value?.id,
  });
  const createdRow = await createCoreMemoryRow(dataToSave);
  return { parsed, createdRow };
};

const getQuickFactKnownNames = () => [
  ...new Set(
    currentData.value
      .filter((row) => row.category === 'member_profile')
      .flatMap((row) =>
        Array.isArray(row.tags) ? row.tags.map((tag) => String(tag || '').trim()) : [],
      )
      .filter(Boolean),
  ),
];

const handleQuickAddFact = async () => {
  const raw = String(quickFactText.value || '').trim();
  if (!raw || quickFactSaving.value) return;
  if (!canCreateCurrentTab.value) return;
  quickFactSaving.value = true;
  try {
    const knownNames = getQuickFactKnownNames();
    // 批量模式（textarea）按行拆分；单条 input 永远只有一行，走原体验
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length <= 1) {
      const inserted = await insertQuickFactLine(lines[0] || raw, knownNames);
      if (!inserted) return;
      const { parsed, createdRow } = inserted;
      await syncCoreMemoriesIndex();
      quickFactText.value = '';
      clearTabFetchCache('coreMemories');
      await refreshCurrentViewAfterMutation();
      const categoryLabel = QUICK_FACT_CATEGORY_LABELS[parsed.category] || parsed.category;
      showToast(
        `已入库 · 归类「${categoryLabel}」· ${parsed.title}`,
        'success',
        createdRow && canEditCurrentTab.value
          ? { label: '编辑', run: () => openEditModal(createdRow) }
          : null,
      );
      return;
    }

    // 批量：逐行入库，失败行不中断整批；向量索引同步收口成一次
    let savedCount = 0;
    const failedLines = [];
    const savedTitles = [];
    for (const line of lines) {
      try {
        const inserted = await insertQuickFactLine(line, knownNames);
        if (inserted) {
          savedCount += 1;
          if (savedTitles.length < 3) savedTitles.push(inserted.parsed.title);
        } else {
          failedLines.push(line);
        }
      } catch (lineError) {
        logger.warn('data-admin', '速记批量单行入库失败:', lineError);
        failedLines.push(line);
      }
    }

    if (savedCount > 0) {
      await syncCoreMemoriesIndex();
      clearTabFetchCache('coreMemories');
      await refreshCurrentViewAfterMutation();
    }
    // 失败行保留在输入框里，改完直接再点「添加」；成功的行清掉
    quickFactText.value = failedLines.join('\n');
    const failedPart =
      failedLines.length > 0 ? `，失败 ${failedLines.length} 条（已留在输入框）` : '';
    showToast(
      savedCount > 0
        ? `批量入库完成：成功 ${savedCount} 条${failedPart}${
            savedCount <= 3 ? ` · ${savedTitles.join('、')}` : ''
          }`
        : '批量入库失败：没有一条入库成功',
      savedCount > 0 ? 'success' : 'error',
    );
  } catch (error) {
    logger.error('data-admin', '速记入库失败:', error);
    showToast('速记入库失败: ' + buildActionErrorMessage(error, '请重试'), 'error');
  } finally {
    quickFactSaving.value = false;
  }
};

// ==================== JSONL 知识库导入（2026-10-18）====================
// 走 EF import_knowledge_base 的管理员 JWT 通道（BOH_AI_RETRIEVAL_SYNC_SECRET 不进前端）。
const kbImportOpen = ref(false);
const kbImportSlug = ref('');
const kbImportTitle = ref('');
const kbImportJsonl = ref('');
const kbImporting = ref(false);
const kbImportHint = ref('');

const handleKbImportFile = async (event) => {
  const file = event?.target?.files?.[0];
  if (!file) return;
  try {
    kbImportJsonl.value = await file.text();
    if (!kbImportSlug.value.trim()) {
      const fromName = String(file.name || '')
        .replace(/\.(jsonl|txt)$/i, '')
        .replace(/[^\w-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
      if (fromName) kbImportSlug.value = fromName;
    }
    const lineCount = (kbImportJsonl.value.match(/\r?\n/g)?.length || 0) + 1;
    kbImportHint.value = `已读取文件 ${file.name}（约 ${lineCount} 行）`;
  } catch (readError) {
    logger.error('data-admin', '读取 JSONL 文件失败:', readError);
    showToast('读取文件失败: ' + buildActionErrorMessage(readError, '请重试'), 'error');
  } finally {
    if (event?.target) event.target.value = '';
  }
};

const handleKbImport = async () => {
  const jsonl = String(kbImportJsonl.value || '').trim();
  if (!jsonl || kbImporting.value) return;
  if (!isCurrentUserAdmin.value) {
    showToast('仅管理员可导入知识库', 'error');
    return;
  }
  // 轻量预检：每行必须是合法 JSON 且带 content（EF 侧会再完整校验一次）
  const jsonlLines = jsonl
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let parsedCount = 0;
  for (let index = 0; index < jsonlLines.length; index += 1) {
    try {
      const parsedLine = JSON.parse(jsonlLines[index]);
      if (!String(parsedLine?.content || '').trim()) {
        kbImportHint.value = `第 ${index + 1} 行缺少 content 字段，已取消导入`;
        showToast(`JSONL 第 ${index + 1} 行缺少 content 字段`, 'error');
        return;
      }
      parsedCount += 1;
    } catch (_parseError) {
      kbImportHint.value = `第 ${index + 1} 行不是合法 JSON，已取消导入`;
      showToast(`JSONL 第 ${index + 1} 行不是合法 JSON`, 'error');
      return;
    }
  }
  if (parsedCount === 0) {
    kbImportHint.value = '没有可用切片：JSONL 为空';
    showToast('JSONL 里没有可用切片', 'error');
    return;
  }

  kbImporting.value = true;
  kbImportHint.value = '';
  try {
    const result = await importKnowledgeBaseByAdmin({
      slug: kbImportSlug.value.trim() || `manual_kb_${new Date().toISOString().slice(0, 10)}`,
      title: kbImportTitle.value.trim() || 'Bolek 知识库',
      jsonl,
      metadata: {
        importedFrom: 'data-admin-ui',
        importedAt: new Date().toISOString(),
        format: 'jsonl',
      },
    });
    const chunkCount = Number(result?.chunkCount || 0);
    const upsertedCount = Number(result?.upsertedCount || 0);
    kbImportHint.value = `导入成功：${chunkCount} 个切片，本次更新 ${upsertedCount} 个，向量化模型 ${result?.embeddingModel || '-'}`;
    showToast(
      `知识库已导入（${chunkCount} 个切片，更新 ${upsertedCount} 个），博莱克检索即时生效`,
      'success',
    );
  } catch (error) {
    logger.error('data-admin', '知识库导入失败:', error);
    kbImportHint.value = '';
    showToast('知识库导入失败: ' + buildActionErrorMessage(error, '请重试'), 'error');
  } finally {
    kbImporting.value = false;
  }
};

// ==================== 论坛事实卡：摄取进度与手动补扫（2026-10-18）====================
// 单轮预算由 EF 把守（110s / ≤12 帖），面板只负责循环与展示；失败帖不写账本，
// 下一轮自动重试，所以「连续两轮零进展」才判停（避免个别坏帖卡死整场补扫）。
const fmIngestProgress = reactive({ scanned: 0, total: 0, remaining: 0 });
const fmCatchupRunning = ref(false);
const fmCatchupStop = ref(false);
const fmCatchupRound = ref(0);
const fmCatchupLog = ref('');

const refreshForumMemoryProgress = async () => {
  try {
    const progress = await getForumMemoryIngestProgress();
    fmIngestProgress.scanned = progress.scanned;
    fmIngestProgress.total = progress.total;
    fmIngestProgress.remaining = progress.remaining;
  } catch (error) {
    // 失败**保留上一次读数**（不清零）——清零会让「待补」显示 0、按钮被误禁用，
    // 看起来像「已经扫完了」（2026-10-19 用户报障）。
    logger.warn('data-admin', '获取论坛事实卡摄取进度失败:', error);
    if (!fmCatchupLog.value) {
      fmCatchupLog.value = '摄取进度读取失败，请刷新页面重试（不影响已扫描的数据）';
    }
  }
};

// immediate：直接深链进 ?tab=forumMemories 时，watch 若无 immediate 永远不会触发，
// 进度条会停在初始 0/0/0（表现同上：待补 0、按钮禁用）。
watch(
  currentTab,
  (tabId) => {
    if (tabId === 'forumMemories') void refreshForumMemoryProgress();
  },
  { immediate: true },
);

const handleForumMemoryCatchup = async () => {
  if (fmCatchupRunning.value) return;
  if (!isCurrentUserAdmin.value) {
    showToast('仅管理员可触发补扫', 'error');
    return;
  }
  fmCatchupRunning.value = true;
  fmCatchupStop.value = false;
  fmCatchupRound.value = 0;
  let totalInserted = 0;
  let totalFailed = 0;
  let idleRounds = 0;
  // 失败原因聚合（2026-10-19：用户要求「返回错误原因」）——EF 的 errors 形如 `<postId>:api_429`
  const errorTally = new Map();
  const tallyRoundErrors = (errors) => {
    (Array.isArray(errors) ? errors : []).forEach((raw) => {
      const text = String(raw || '').trim();
      if (!text) return;
      const reason = text.includes(':') ? text.split(':').slice(1).join(':') : text;
      errorTally.set(reason, (errorTally.get(reason) || 0) + 1);
    });
  };
  const formatErrorTally = () =>
    [...errorTally.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([reason, count]) => `${reason} ×${count}`)
      .join('、');
  try {
    while (!fmCatchupStop.value && fmCatchupRound.value < 30) {
      fmCatchupRound.value += 1;
      await refreshForumMemoryProgress();
      if (fmIngestProgress.remaining <= 0) {
        fmCatchupLog.value = '已追平：没有待扫的公开帖了';
        break;
      }
      fmCatchupLog.value = `第 ${fmCatchupRound.value} 轮：剩余 ${fmIngestProgress.remaining} 帖待扫，请求摄取任务…`;
      const stats = await runForumMemoryIngestBatch(12);
      const roundScanned = Number(stats?.scanned || 0);
      const roundSkipped = Number(stats?.skipped || 0);
      const roundInserted = Number(stats?.inserted || 0);
      const roundFailed = Number(stats?.failed || 0);
      totalInserted += roundInserted;
      totalFailed += roundFailed;
      tallyRoundErrors(stats?.errors);
      if (Array.isArray(stats?.errors) && stats.errors.length > 0) {
        logger.warn('data-admin', '论坛事实卡本轮失败明细:', stats.errors);
      }
      const reasonText = errorTally.size > 0 ? `｜失败原因：${formatErrorTally()}` : '';
      fmCatchupLog.value = `第 ${fmCatchupRound.value} 轮完成：扫 ${roundScanned} 帖（跳过 ${roundSkipped}），新增 ${roundInserted} 条事实卡${
        roundFailed > 0 ? `，失败 ${roundFailed} 帖（下轮自动重试）` : ''
      }${reasonText}`;
      const madeProgress = roundScanned + roundSkipped > 0;
      idleRounds = madeProgress ? 0 : idleRounds + 1;
      if (idleRounds >= 2) {
        fmCatchupLog.value = `连续 ${idleRounds} 轮零进展（可能有持续失败的帖子），已停止。${reasonText ? reasonText.replace('｜', '') : '可稍后重试。'}`;
        break;
      }
      // 轮间冷却：连打供应商容易 429；EF 内部已有单帖重试，这里再降一次压力
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    await refreshForumMemoryProgress();
    clearTabFetchCache('forumMemories');
    await refreshCurrentViewAfterMutation();
    showToast(
      `补扫结束：${fmCatchupRound.value} 轮，新增 ${totalInserted} 条事实卡${
        totalFailed > 0
          ? `（${totalFailed} 帖次失败未入账本，会自动重试：${formatErrorTally() || '原因未知'}）`
          : ''
      }`,
      'success',
    );
  } catch (error) {
    logger.error('data-admin', '论坛事实卡补扫失败:', error);
    fmCatchupLog.value = '补扫中断：' + buildActionErrorMessage(error, '请稍后重试');
    showToast('补扫失败: ' + buildActionErrorMessage(error, '请重试'), 'error');
  } finally {
    fmCatchupRunning.value = false;
    fmCatchupStop.value = false;
  }
};

const cancelInlineEdit = () => {
  inlineEditState.rowId = '';
  inlineEditState.fieldKey = '';
  inlineEditState.value = '';
  inlineEditState.saving = false;
};

const isInlineEditing = (item, col) =>
  inlineEditState.rowId === getRowIdentity(item) && inlineEditState.fieldKey === col.key;

const getFieldByKey = (fieldKey) => currentFields.value.find((field) => field.key === fieldKey);

// normalizeQuickEditValue 已迁移至 useDataAdminHelpers.js (导入即可用)

const saveInlineEdit = async (item, col) => {
  if (inlineEditState.saving) return;
  const field = getFieldByKey(col.key);
  try {
    assertAdminAction();
    inlineEditState.saving = true;
    const normalizedValue = normalizeQuickEditValue(field, inlineEditState.value);
    const oldValue = item[col.key];
    if (String(oldValue ?? '') === String(normalizedValue ?? '')) {
      cancelInlineEdit();
      return;
    }
    const payload = pickWritableFields(currentTab.value, { [col.key]: normalizedValue });
    const { data, error } = await supabase
      .from(currentConfig.value.table)
      .update(payload)
      .eq('id', item.id)
      .select('id');
    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('行内编辑未生效，请检查权限或记录是否存在');
    }
    addChangeLogEntry('inline_update', item, {
      field: col.key,
      from: oldValue,
      to: normalizedValue,
    });
    if (currentTab.value === 'products') invalidateProductsCache();
    if (currentTab.value === 'subscriptions') invalidateSubscriptionCache(item?.user_id);
    if (currentTab.value === 'forumCards') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
    if (currentTab.value === 'bolekModels') {
      clearVaultModelCache().catch((e) => logger.warn('清除模型缓存失败:', e));
    }
    showToast('行内编辑已保存', 'success');
    cancelInlineEdit();
    await refreshCurrentViewAfterMutation();
  } catch (error) {
    logger.error('data-admin', '行内编辑失败:', error);
    showToast('行内编辑失败: ' + buildActionErrorMessage(error, '行内编辑失败'), 'error');
  } finally {
    inlineEditState.saving = false;
  }
};

// isAnomalyRow / getAnomalyReason 已迁移至 useDataAdminHelpers.js (createAnomalyHelpers 工厂注入)

const applyBatchEdit = async () => {
  if (!selectedItems.value.length || !batchEditState.fieldKey) return;
  const field = getFieldByKey(batchEditState.fieldKey);
  try {
    assertAdminAction();
    const normalizedValue = normalizeQuickEditValue(field, batchEditState.value);
    const ids = selectedItems.value.map((item) => item.id).filter(Boolean);
    const preview = `将修改 ${ids.length} 条「${currentTabLabel.value}」记录\n字段：${field?.label || batchEditState.fieldKey}\n新值：${normalizedValue}`;
    if (
      !(await dialog.confirm({
        title: '确认批量修改',
        message: preview,
        tone: 'warning',
        confirmText: '应用修改',
      }))
    )
      return;

    // P0 修复: 记录原始值用于回滚
    const originalValues = new Map();
    selectedItems.value.forEach((item) => {
      if (item.id) {
        originalValues.set(item.id, item[batchEditState.fieldKey]);
      }
    });

    const payload = pickWritableFields(currentTab.value, {
      [batchEditState.fieldKey]: normalizedValue,
    });
    const { data, error } = await supabase
      .from(currentConfig.value.table)
      .update(payload)
      .in('id', ids)
      .select('id');
    if (error) throw error;
    if (!Array.isArray(data) || data.length !== ids.length) {
      // P0 修复: 提供回滚选项
      const updatedIds = Array.isArray(data) ? data.map((d) => d.id) : [];
      const failedIds = ids.filter((id) => !updatedIds.includes(id));
      const rollbackChoice = await dialog.confirm({
        title: '批量编辑部分失败',
        message: `请求更新 ${ids.length} 条，实际更新 ${updatedIds.length} 条。\n失败记录: ${failedIds.slice(0, 5).join(', ')}${failedIds.length > 5 ? '...' : ''}\n\n是否回滚已更新的 ${updatedIds.length} 条记录？`,
        tone: 'warning',
        confirmText: '回滚',
        cancelText: '保留',
      });

      if (rollbackChoice && updatedIds.length > 0) {
        // 执行回滚
        const rollbackPromises = updatedIds.map(async (id) => {
          const originalValue = originalValues.get(id);
          if (originalValue !== undefined) {
            return supabase
              .from(currentConfig.value.table)
              .update({ [batchEditState.fieldKey]: originalValue })
              .eq('id', id);
          }
          return null;
        });
        await Promise.allSettled(rollbackPromises);
        showToast('已回滚批量编辑', 'warning');
      }

      throw new Error(
        `批量编辑未完全生效：请求 ${ids.length} 条，实际更新 ${Array.isArray(data) ? data.length : 0} 条`,
      );
    }
    addChangeLogEntry(
      'batch_update',
      { id: ids.join(',') },
      {
        field: batchEditState.fieldKey,
        to: normalizedValue,
        count: ids.length,
        // P0 修复: 记录原始值用于后续回滚
        originalValues: Object.fromEntries(originalValues),
      },
    );
    if (currentTab.value === 'products') invalidateProductsCache();
    if (currentTab.value === 'subscriptions')
      selectedItems.value.forEach((item) => invalidateSubscriptionCache(item?.user_id));
    if (currentTab.value === 'forumCards') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
    if (currentTab.value === 'bolekModels') {
      clearVaultModelCache().catch((e) => logger.warn('清除模型缓存失败:', e));
    }
    showToast('批量编辑成功', 'success');
    selectedItems.value = [];
    batchEditState.fieldKey = '';
    batchEditState.value = '';
    showBatchEditPanel.value = false;
    await refreshCurrentViewAfterMutation();
  } catch (error) {
    logger.error('data-admin', '批量编辑失败:', error);
    showToast('批量编辑失败: ' + buildActionErrorMessage(error, '批量编辑失败'), 'error');
  }
};

// 导出/备份已迁移至 composables/useDataAdminExport.js (createExportCenter)
// getJsonPreview / downloadBlob 已迁移至 useDataAdminHelpers.js (导入即可用)
// exportData / exportBackupData / getBackupTableTargets / fetchBackupTableRows
// 由下方 createExportCenter 工厂注入

// 标签输入
const addTag = (e, fieldKey) => {
  const value = e.target.value.trim();
  if (!value) return;

  if (!editingItem.value[fieldKey]) {
    editingItem.value[fieldKey] = [];
  }
  if (!editingItem.value[fieldKey].includes(value)) {
    editingItem.value[fieldKey].push(value);
  }
  e.target.value = '';
};

const removeTag = (fieldKey, index) => {
  editingItem.value[fieldKey].splice(index, 1);
};

// 规格输入
const addSpec = (fieldKey) => {
  if (!editingItem.value[fieldKey]) {
    editingItem.value[fieldKey] = [];
  }
  editingItem.value[fieldKey].push({ label: '', value: '' });
};

const removeSpec = (fieldKey, index) => {
  editingItem.value[fieldKey].splice(index, 1);
};

// 键盘快捷键已迁移至 composables/useDataAdminShortcuts.js (createShortcutsCenter)
// handleGlobalShortcuts 由下方 createShortcutsCenter 工厂注入

// ==================== 生命周期 ====================
const handleVisibilityChange = () => {
  if (document.hidden) {
    if (autoRefreshInterval.value !== null) {
      clearInterval(autoRefreshInterval.value);
      autoRefreshInterval.value = null;
    }
  } else {
    if (activeAdminSection.value === 'overview') {
      startAutoRefresh();
    }
  }
};

// ==================== ⌘K / Ctrl+K 命令面板 ====================
const showCommandPalette = ref(false);
// ? 快捷键帮助浮层（plans/027 4.5）
const showShortcutHelp = ref(false);

// ==================== 详情子页（plans/027 D1） ====================
// 与列表共用同一个组件实例：仅 route.params 变化时 Vue Router 复用组件，
// 列表的筛选/页码/滚动位置天然保留。
// route / recordId / isCreateRecordPage 三者已在 setup 最前面定义（见 plans/049：
// 迟定义会 TDZ 打崩整页），这里不再重复声明。
const recordTab = computed(() => String(route.params.tab || currentTab.value));
const detailTabLabel = computed(
  () => tabs.find((t) => t.id === recordTab.value)?.label || recordTab.value,
);
const detailTable = computed(() => dataConfig[recordTab.value]?.table || '');
// D2 升级：详情页内编辑需要完整行（保存策略会读取列表列之外的字段，
// 窄列清单会让 editingItem 缺键 → 更新时把未知字段写成 undefined）。
// ⚠️ users 不能用 `*`：profiles 的 shipping_* 列级 SELECT 已被收回（2026070802），
//    `.select('*')` 等于 RETURNING * ⇒ 线上直接 42501「permission denied for table
//    profiles」（2026-11-25 用户实测截图）。这里用保存链路的显式列清单，
//    正是为编辑回读准备的同一份；邮箱/收货信息在详情里不展示，改走编辑流程。
const detailSelectColumns = computed(() =>
  recordTab.value === 'users'
    ? PROFILE_SAVE_SELECT_COLUMNS
    : recordTab.value === 'gifts'
      ? TAB_SELECT_COLUMNS.gifts
      : '*',
);
const detailFields = computed(() => dataConfig[recordTab.value]?.columns || []);

// ---------- 详情页分段 + 就地操作（plans/050 期 1 / 期 3） ----------
// 未配置分段的表返回 null，DetailFields 退回原「单组平铺」——49 个页签零回归。
const detailSections = computed(() => DETAIL_SECTIONS[recordTab.value] || null);

const isPlainRecordTab = computed(() => COMPACT_ROW_TABS.has(recordTab.value));
const detailRecord = ref(null);
const detailTier = ref('');
const detailQuickAction = ref(null);

// 合成展示值：订阅层级不在 profiles 行上；礼品状态展示中文标签。
const detailOverrides = computed(() => {
  const record = detailRecord.value;
  const overrides = {};
  if (!record) return overrides;
  if (recordTab.value === 'users' && detailTier.value) {
    // 未知档位（历史上出现过的 plus / 异常返回值）一律留空，不把原始值直接上屏
    overrides.subscription_tier = SUBSCRIPTION_PLAN_NAMES[detailTier.value] || '';
  }
  if (recordTab.value === 'users') {
    const month = Number(record.birth_month) || 0;
    const day = Number(record.birth_day) || 0;
    if (month > 0 && day > 0) {
      overrides.birthday = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  if (recordTab.value === 'gifts' && record.gift_status) {
    const meta = dataConfig.gifts?.cardView?.statusMeta || {};
    overrides.gift_status = meta[record.gift_status]?.label || record.gift_status;
  }
  return overrides;
});

const onDetailRecordLoaded = async (record) => {
  detailBirthdayDraftInvalid.value = false;
  detailRecord.value = record || null;
  detailQuickAction.value = null;
  detailTier.value = '';
  if (recordTab.value === 'gifts' && record?.id) {
    const expectedId = String(record.id);
    const [enriched] = await enrichGiftRows([record]);
    if (String(detailRecord.value?.id || '') !== expectedId) return;
    if (enriched) Object.assign(record, enriched);
  }
  // 纯文字对象页（期 5）：详情页本身即编辑器 —— 记录到位就播种 editingItem
  // （复用 openEditModal 的字段预处理与 saveData 管线），抽屉不弹出。
  // 锚定「预处理之后」的副本，否则日期列一进页就被判成「有未保存修改」。
  if (isPlainRecordTab.value && record?.id) {
    const expectedId = String(record.id);
    detailEditing.value = false;
    openEditModal(record, { embedded: true })
      .then(() => {
        if (String(detailRecord.value?.id || '') !== expectedId) return;
        editingOriginalItem.value = cloneComparable(editingItem.value);
        detailEditing.value = true;
      })
      .catch(() => {});
  }
  if (!record || recordTab.value !== 'users') return;
  const userId = String(record.id || '').trim();
  if (!userId) return;
  fetchUserTiersBatch([userId])
    .then((tiers) => {
      // 记录已切换：丢弃过期结果，避免 A 的层级显示在 B 上
      if (String(detailRecord.value?.id || '') !== userId) return;
      detailTier.value = tiers.get(userId) || '';
    })
    .catch(() => {
      if (String(detailRecord.value?.id || '') === userId) detailTier.value = '';
    });
};

const onDetailFieldAction = ({ field, section, record, anchor }) => {
  if (!field?.action) return;
  if (field.action === 'copy-address') {
    const content = [
      `收货人：${String(record?.shipping_recipient || '').trim() || '未填写'}`,
      `地址：${String(record?.shipping_address || '').trim() || '未填写'}`,
      `电话：${String(record?.shipping_phone || '').trim() || '未填写'}`,
    ].join('\n');
    copyTextToClipboard(content)
      .then(() => showToast('收件信息已复制', 'success'))
      .catch((error) => {
        logger.error('data-admin', '复制收件信息失败:', error);
        showToast('复制失败，请手动复制', 'error');
      });
    return;
  }
  // 封禁 / 禁言：逻辑仍走既有 mutations 中心（含原因输入、撤销会话、审计日志），
  // 只是入口从列表行搬到了详情页「操作」段。
  if (field.action === 'delete-record') {
    onDetailDangerDelete(record);
    return;
  }
  // 一次性登录令牌：复用既有「签发登录令牌」链路（EF admin-issue-login-token：
  // 确认 → 原因必填 → 审计 → token 直接进剪贴板），不在这里写第二份签发规则。
  if (field.action === 'grant-token') {
    issueLoginCode(detailRecord.value || record);
    return;
  }
  if (field.action === 'toggle-ban' || field.action === 'toggle-mute') {
    const user = record || {};
    const fn =
      field.action === 'toggle-ban'
        ? user.is_banned
          ? unbanUser
          : banUser
        : user.is_muted
          ? unmuteUser
          : muteUser;
    Promise.resolve(fn(user))
      .then(() => recordPaneRef.value?.fetchRecord?.())
      .catch(() => {});
    return;
  }
  detailQuickAction.value = { field, section, record, anchor: anchor || null };
};

// 详情页即编辑器（期 5）：行内输入直接写 editingItem，底部「保存」走 saveData
const onDetailUpdateField = ({ key, value, birthdayDraftInvalid }) => {
  if (!key) return;
  if (key === 'birth_month' && typeof birthdayDraftInvalid === 'boolean') {
    detailBirthdayDraftInvalid.value = birthdayDraftInvalid;
    // 非法草稿不是模型值：保留旧生日列，只阻止保存，避免 watch 把用户输入重置掉。
    if (birthdayDraftInvalid) return;
  }
  if (!editingItem.value) editingItem.value = {};
  editingItem.value[key] = value;
};

// 状态点选只暂存（草图：选完再按底部「保存」）
const onDetailStageStatus = (value) => {
  if (!editingItem.value) return;
  editingItem.value.gift_status = String(value || '');
};

const detailDirty = computed(() => {
  if (!detailEditing.value || !editingItem.value) return false;
  return JSON.stringify(editingItem.value) !== JSON.stringify(editingOriginalItem.value || {});
});

// 展示值：纯文字页优先反映暂存值（状态 chip / 生日），否则读详情记录
const detailFieldOverrides = computed(() => {
  const base = detailOverrides.value;
  if (!isPlainRecordTab.value || !detailEditing.value) return base;
  const model = editingItem.value || {};
  const merged = { ...base };
  if (recordTab.value === 'gifts') {
    const meta = dataConfig.gifts?.cardView?.statusMeta || {};
    const staged = String(model.gift_status || '');
    if (staged) merged.gift_status = meta[staged]?.label || staged;
  }
  return merged;
});

// 标题：订单详情按草图 =「用户名+礼物内容」；其余仍是标题/用户名/名称
const detailTitleKeys = computed(() =>
  recordTab.value === 'gifts' ? ['username', 'gift_content'] : null,
);

// 浮层锚点：贴着被点的那一行展开，越界时贴近视口边缘
const detailPopoverStyle = computed(() => {
  const anchor = detailQuickAction.value?.anchor;
  if (!anchor) return {};
  const gap = 8;
  const width = Math.min(300, window.innerWidth - 32);
  const left = Math.min(Math.max(12, anchor.right - width), window.innerWidth - width - 12);
  const fitsBelow = anchor.bottom + gap + 220 < window.innerHeight;
  return {
    position: 'fixed',
    left: `${left}px`,
    width: `${width}px`,
    top: fitsBelow ? `${anchor.bottom + gap}px` : `${Math.max(12, anchor.top - 240)}px`,
    maxHeight: `${Math.max(200, window.innerHeight - 24)}px`,
    overflowY: 'auto',
  };
});

const onDetailQuickSaved = () => {
  detailQuickAction.value = null;
  recordPaneRef.value?.fetchRecord?.();
  // 列表里的状态 / 积分列也要跟着变，否则返回列表看到旧值
  Promise.resolve(fetchTabData(recordTab.value)).catch(() => {});
};

const onDetailOpenTab = ({ tab, user }) => {
  detailQuickAction.value = null;
  if (user?.id) setSubscriptionGrantPrefill(user);
  switchTab(tab);
};
const getDetailRelatedLabels = (record) => [
  ...new Set(
    relatedJumpsForItem(record)
      .map((r) => r.tabLabel)
      .filter(Boolean),
  ),
];

const goBackToList = () => {
  if (isInternalHistoryBack(window.history.state?.back)) router.back();
  else router.replace({ path: '/admin/data-management', query: { tab: recordTab.value } });
};

/**
 * 从对象页（详情 / 新增）回列表。
 *
 * ⚠️ 与 `goBackToList` 分开写，因为两者的历史语义不同：
 *    · 详情页是从列表**点进来**的，`router.back()` 正好回列表，且保留滚动位置；
 *    · 新增页可能是**直接深链**进来的（收藏了「新增一条」的地址，或从别处跳来），
 *      这时 `history.back()` 会退到站外/上一个无关页面。
 * 所以这里判断来源：`from` 是列表态才后退，否则显式 replace 回列表。
 */
const goBackToRecordList = () => {
  // 一律 replace 到本 tab 列表（不产生新的历史条目，连按返回不会在
  // 新增页和列表页之间反复横跳）。不用 history.back()：新增页可能是深链进来的，
  // 那时 back() 会退到站外或上一个无关页面。
  router
    .replace({ path: '/admin/data-management', query: { tab: recordTab.value } })
    .catch(() => {});
};

/** 新增对象页面包屑第一环的文字：当前 tab 所属模块名。
    直接读已解析好的 currentModule（它的来源就是 tabModules），
    不在这里再 import 一次 tabModules —— 同一个真源两处 import 迟早漂移。 */
const moduleLabelForCreate = computed(() => currentModule.value?.label || '数据管理');

/**
 * 新增页标题里的「对象名」。
 *
 * `currentTabLabel` 是**管理页的名字**（「用户管理」「积分流水」），
 * 直接拼成「新增用户管理」读起来不通 —— 那是「新增一个用户管理」。
 * 标题要说的是「新增一个什么」，所以去掉结尾的「管理」二字；
 * 像「积分流水」「履约台」这类本来就不带「管理」的，原样使用。
 */
const createSubjectLabel = computed(() => {
  const label = String(currentTabLabel.value || '记录');
  return label.endsWith('管理') ? label.slice(0, -2) : label;
});

const openRecordDetail = (item) => {
  // 防御性回退：无 id 仍开抽屉（plans/027 §5.2）
  if (!item?.id) return openEditModal(item);
  router.push({
    name: 'DataManagementRecord',
    params: { tab: currentTab.value, id: String(item.id) },
  });
};

// ==================== 详情页内编辑（D2 升级，2026-10-18） ====================
// 「编辑」不再直开抽屉：复用 openEditModal 的字段预处理（forum 拆分 /
// subscriptions plan_name / json 缓冲 / 日期转换 / gifts 地址）+ saveData 的
// 校验/策略/审计/缓存管线；抽屉本体保持关闭，仅复杂字段经「完整编辑」打开。
const detailEditing = ref(false);
const recordPaneRef = ref(null);

const onEditRecord = (record) => {
  if (!record?.id) return openEditModal(record);
  detailQuickAction.value = null;
  bumpUsageCounter(USAGE_DETAIL_EDIT);
  openEditModal(record, { embedded: true });
  detailEditing.value = true;
};

const saveDetailEdit = async () => {
  if (!detailDirty.value) return false;
  // 取消礼物有副作用（不可再推进、不退积分），提交前再确认一次
  if (recordTab.value === 'gifts') {
    const target = String(editingItem.value?.gift_status || '');
    const original = String(editingOriginalItem.value?.gift_status || '');
    if (target === 'cancelled' && original !== 'cancelled') {
      const ok = await dialog.confirm({
        title: '取消这份礼物？',
        message: '取消后不可再从履约台推进，且不会自动退还积分。',
        tone: 'warning',
        confirmText: '取消礼物',
      });
      if (!ok) return false;
    }
  }
  return saveData();
};

// 抽屉关闭：embedded（详情编辑）= 取消页内编辑；弹层 = 原关闭流程（含草稿确认）
const onDrawerClose = () => {
  if (detailEditing.value) return cancelDetailEdit();
  closeModal();
};

const cancelDetailEdit = () => {
  detailBirthdayDraftInvalid.value = false;
  // 纯文字对象页没有「退出编辑态」这一步：取消 = 把暂存值撤回原始值
  if (isPlainRecordTab.value && detailEditing.value) {
    editingItem.value = cloneComparable(editingOriginalItem.value || {});
    clearFieldErrors();
    return;
  }
  detailEditing.value = false;
  isEditing.value = false;
  editingItem.value = {};
  editingOriginalItem.value = null;
  clearFieldErrors();
  jsonBuffers.value = {};
};

// 换记录 / 离开详情时复位编辑态（防止把 A 记录的表单带到 B 记录）
watch(recordId, () => {
  detailBirthdayDraftInvalid.value = false;
  if (detailEditing.value) {
    detailEditing.value = false;
    isEditing.value = false;
    clearFieldErrors();
    jsonBuffers.value = {};
  }
});

// Danger zone（plans/027 E6.4）：输入完整 record.id 确认，不匹配静默中止；
// 确认后走既有 deleteItem（富确认 + 审计）
const onDetailDangerDelete = async (record) => {
  if (!record?.id) return;
  const input = await dialog.prompt({
    title: '危险操作：删除这条记录',
    message: `请输入完整记录 ID 以确认删除（不可恢复）：\n${record.id}`,
    placeholder: `${String(record.id).slice(0, 8)}…（粘贴完整 ID）`,
    defaultValue: '',
  });
  if (String(input ?? '').trim() !== String(record.id)) return;
  await deleteItem(record);
};

const onDetailCrumb = (idx) => {
  if (idx === 0) {
    router.replace({ path: '/admin/data-management' });
  } else {
    goBackToList();
  }
};

// 主标识列（第一可见列）单点进详情；双击编辑行为不变
const onPrimaryCellClick = (col, item) => {
  if (visibleCurrentColumns.value[0]?.key === col.key) {
    openRecordDetail(item);
  }
};

// ==================== 服务端真全选批量删除（plans/027 E6.3） ====================
// selectAllResultsMode 在此复用（S1 时预留）：true = 按 URL 筛选在服务端执行，
// 不再往 selectedItems 塞 id（跨页 id 集合前端根本拿不全）。
const batchJobResult = ref(null);
const isBatchDeleteAll = ref(false);
// 白名单前端镜像（服务端仍硬编码校验）：users/points 走 admin_delete_user_account，
// 审计表自身不可批量删
const BATCH_ALL_EXCLUDED_TABS = new Set(['users', 'points', 'adminAuditLogs']);
const canBatchDeleteAll = computed(
  () =>
    Boolean(dataConfig[currentTab.value]?.table) &&
    Boolean(TAB_SELECT_COLUMNS[currentTab.value]) &&
    !BATCH_ALL_EXCLUDED_TABS.has(currentTab.value),
);
const enterSelectAllScope = () => {
  selectAllResultsMode.value = true;
  selectedItems.value = [];
};
const buildBatchDeleteScopeFor = () =>
  buildBatchDeleteScope({
    tabId: currentTab.value,
    statusField: currentStatusFilterField.value,
    statusFilter: statusFilter.value,
    dateField: currentDateFilterField.value,
    dateFrom: dateFromFilter.value,
    dateTo: dateToFilter.value,
    searchFields: TAB_SEARCH_FIELDS[currentTab.value] || [],
    searchQuery: searchQuery.value,
    advancedRules: activeAdvancedRules.value,
    // 与列表查询同一份白名单（applySearchAndSort 的 allowedAdvancedFields）：
    // 列表忽略的规则，删除也必须忽略，否则删掉的不是屏幕上那批
    allowedAdvancedFields: (currentColumns.value || []).filter((c) => !c.virtual).map((c) => c.key),
  });
const batchDeleteAll = async () => {
  if (isBatchDeleteAll.value) return;
  // 基础过滤（reportedPosts 等）只是 tab 的数据边界，不算用户筛选；
  // 没有用户可见条件时必须仍然拒绝，否则会退化成「删掉整个基础集合」。
  // 这一句放在 blocked 之前：没有筛选时先说「请先设置条件」，比说「这个表不支持」有用。
  if (!hasActiveFilters.value) {
    showToast('拒绝无条件全表删除：请先设置筛选条件', 'warning');
    return;
  }
  const { conditions, blocked } = buildBatchDeleteScopeFor();
  if (blocked) {
    showToast(blocked.message, 'warning');
    return;
  }
  // 必须至少有 1 条「用户条件」，不能只有 tab 的基础过滤（否则等于删掉整个基础集合）。
  // 这里用 conditions 与 baseScope 的差值判定，避免「hasActiveFilters 为真但字段
  // 映射不到条件」（例如该 tab 没有搜索列）时误放行。
  if (conditions.length <= getBaseScopeConditionsFor(currentTab.value).length) {
    showToast('拒绝无条件全表删除：当前筛选没能翻译成有效的删除条件', 'warning');
    return;
  }
  const expected = totalRecordCount.value;
  const confirmed = await dialog.confirm({
    title: '按筛选全量删除',
    message: `即将在服务端按当前筛选删除 ${expected} 条「${currentTabLabel.value}」记录。\n筛选：${activeFilterSummary.value}\n此操作不可恢复，将写入审计。`,
    tone: 'danger',
    confirmText: `删除 ${expected} 条`,
  });
  if (!confirmed) return;
  isBatchDeleteAll.value = true;
  batchJobResult.value = null;
  try {
    assertAdminAction();
    const deleted = await adminBatchDelete({
      table: dataConfig[currentTab.value].table,
      filters: conditions,
      expectedCount: expected,
    });
    if (currentTab.value === 'forumCards') invalidateByTags([FORUM_CARDS_CACHE_TAG]);
    batchJobResult.value = { deleted, failed: 0, error: '' };
    selectedItems.value = [];
    selectAllResultsMode.value = false;
    clearTabFetchCache(currentTab.value);
    await refreshCurrentViewAfterMutation();
  } catch (error) {
    batchJobResult.value = {
      deleted: 0,
      failed: expected,
      error: buildActionErrorMessage(error, '批量删除失败'),
    };
    showToast('全量删除失败: ' + buildActionErrorMessage(error, '批量删除失败'), 'error');
  } finally {
    isBatchDeleteAll.value = false;
  }
};
const onBulkDeleteClick = () => {
  if (selectAllResultsMode.value) batchDeleteAll();
  else batchDelete();
};
const commandQuery = ref('');
const commandActiveIndex = ref(0);
const commandInputRef = ref(null);

const commandPaletteItems = computed(() => {
  const items = [];
  if (!isModerationTab.value && canCreateCurrentTab.value) {
    items.push({ id: 'create', label: '新增记录', hint: 'N', run: () => handleAdminCreate() });
  }
  items.push({ id: 'refresh', label: '刷新数据', hint: '', run: () => refreshAllData() });
  items.push({ id: 'theme', label: '切换深/浅色主题', hint: '', run: () => toggleAdminTheme() });
  items.push({ id: 'export', label: '导出当前表', hint: '', run: () => exportData() });
  items.push({ id: 'backup', label: '备份全部数据', hint: '', run: () => exportBackupData() });
  items.push({
    id: 'global-search',
    label: '搜索全部表',
    hint: '/',
    run: () => {
      // 不再需要「先展开筛选面板再输入一遍」：直接把范围切到全部表并聚焦同一个搜索框
      searchScope.value = 'all';
      searchInputRef.value?.focus();
      scheduleGlobalSearch();
    },
  });
  items.push({
    id: 'advanced-filter',
    label: '高级筛选',
    hint: '',
    run: () => {
      showAdvancedFilterPanel.value = true;
    },
  });
  items.push({
    id: 'columns',
    label: '列配置',
    hint: '',
    run: () => {
      showColumnPanel.value = true;
    },
  });
  items.push({
    id: 'changelog',
    label: '变更日志',
    hint: '',
    run: () => {
      showChangeLogPanel.value = true;
    },
  });
  items.push({
    id: 'deleted-snapshots',
    label: `最近删除${deletedSnapshots.value.length ? ` (${deletedSnapshots.value.length})` : ''}`,
    hint: '',
    run: () => {
      showDeletedSnapshotsPanel.value = !showDeletedSnapshotsPanel.value;
    },
  });
  if (
    selectedItems.value.length > 0 &&
    !isModerationTab.value &&
    canDeleteCurrentTab.value &&
    !isProfileDerivedTab.value
  ) {
    items.push({
      id: 'batch-delete',
      label: `删除选中 (${selectedItems.value.length})`,
      hint: '',
      run: () => batchDelete(),
    });
  }
  if (Array.isArray(sidebarModules.value)) {
    for (const mod of sidebarModules.value) {
      if (!canViewModule(currentUserRole.value, mod.id)) continue;
      items.push({
        id: `module-${mod.id}`,
        label: `切换到：${mod.label}`,
        hint: '',
        run: () => guardedModuleClick(mod),
      });
    }
  }
  return items;
});

const filteredCommandPaletteItems = computed(() => {
  const q = commandQuery.value.trim().toLowerCase();
  if (!q) return commandPaletteItems.value;
  /* 「切换到：X」那一批模块命令在有关键词时让位给派生项：
     派生项走 function-index，认别名、带所属模块、还能落到页签上 ——
     两批同时出现就是同一个目标在列表里出现两次。 */
  const commands = commandPaletteItems.value.filter(
    (it) => it.label.toLowerCase().includes(q) && !String(it.id).startsWith('module-'),
  );
  // 先给「功能/跳转/筛选/记录」，再给命令（plans/042 B1）
  return [...commandSearchDerivedItems.value, ...commands];
});

/** 面板空态文案：区分「还在搜」「搜完了没有」「还没输入」 */
const commandPaletteEmptyText = computed(() => {
  if (commandSearch.isGlobalSearching.value) return '正在搜索全部表…';
  if (commandQuery.value.trim()) return '没有匹配的功能、命令、表名、字段名或记录';
  return '输入功能名、命令、表名、字段名或任意关键词';
});

const openCommandPalette = () => {
  showCommandPalette.value = true;
  commandQuery.value = '';
  commandActiveIndex.value = 0;
  nextTick(() => commandInputRef.value?.focus());
};
const closeCommandPalette = () => {
  showCommandPalette.value = false;
  commandQuery.value = '';
};
const runCommandPaletteItem = (item) => {
  closeCommandPalette();
  item.run();
};
const onCommandInputKeydown = (e) => {
  const list = filteredCommandPaletteItems.value;
  const len = list.length;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    commandActiveIndex.value = len ? (commandActiveIndex.value + 1) % len : 0;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    commandActiveIndex.value = len ? (commandActiveIndex.value - 1 + len) % len : 0;
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (list[commandActiveIndex.value]) runCommandPaletteItem(list[commandActiveIndex.value]);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeCommandPalette();
  }
};
const handleCommandPaletteKey = (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (showCommandPalette.value) closeCommandPalette();
    else openCommandPalette();
  }
};

onMounted(() => {
  window.addEventListener('resize', handleResize);
  document.addEventListener('keydown', handleGlobalShortcuts);
  document.addEventListener('keydown', handleCommandPaletteKey);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  /* 冷启动就把「有几条草稿没存」算出来：角标要在用户还没打开任何记录时就可见 */
  refreshDraftBadges();
  /* 抽奖告警同理：原实现只在切到抽奖模块时才拉一次快照，
     直接进「商品管理」或刷新后停在别的 tab ⇒ 红点永远不亮（漏报）。 */
  if (isCurrentUserAdmin.value) refreshLotteryOperationsSnapshot();
});
onUnmounted(() => {
  stopAutoRefresh();
  window.removeEventListener('resize', handleResize);
  document.removeEventListener('keydown', handleGlobalShortcuts);
  document.removeEventListener('keydown', handleCommandPaletteKey);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});

/* ── 列表滚动位置记忆（plans/049 期 3）────────────────────────────────
   整页化后「列表 → 对象页 → 回列表」是真实的路由往返，`App.vue` 的
   `:key="activeRoute.path"` 会让实例重建 ⇒ 滚动位置丢失。
   抽屉时代不存在这个问题，所以这个代价是本次改造带来的，需要一并补上。

   ── 捕获点为什么必须是路由守卫，不是 watch / onBeforeUnmount ─────────
   实测两次都失败，原因值得记下来：
     · `onBeforeUnmount`：从列表进详情时**根本不卸载**（同一个组件、
       只是 route.params 变了），钩子不触发 ⇒ 一次都没记到。
     · `watch(recordId)`：回调执行时 recordId 已经是新值了，
       任何「当前是否在列表」的守卫都必然失败 ⇒ 记进去的是对象页的位置，
       甚至是 0。
   唯一能拿到「离开前那一刻 scrollY」的时机是 **`onBeforeRouteLeave`**
   —— 此时路由还没 commit、旧页面还在屏幕上。

   ⚠️ 只在「离开时是列表态」才记：在对象页里离开（比如点侧栏去别的 tab）
      记的是对象页的滚动位置，存进去会让下次回列表跳到半山腰。 */
if (typeof window !== 'undefined') {
  onBeforeRouteLeave(() => {
    if (recordId.value || isCreateRecordPage.value) return true;
    rememberListScroll(currentTab.value, window.scrollY);
    return true;
  });
}

/* 从对象页回到列表：恢复上一次的滚动位置。
   ⚠️ **不能用 watch 对比「对象页 → 列表」**（第一版就是这么写的，实测无效）：
      回列表时 App.vue 的 `:key="activeRoute.path"` 会让本组件**重建**，
      新实例的 watch 首次执行时 `wasOnObjectPage` 是 undefined，
      「刚从对象页回来」这个信息根本不存在 —— 它随旧实例一起销毁了。

   ⚠️ **也不能在 onMounted 里直接 scrollTo**（第二版，实测只滚到 172/600）：
      挂载那一刻表格还是空的，`document` 可滚高度不足，
      `scrollTo(600)` 会被浏览器**静默夹到当前上限**（172）。
      必须等**数据到位**再滚 —— 以 `hasLoadedOnce` 为信号（它在 assignTabRows
      里置位，即行数据已经写进 dataStore）。

   所以是「消费式订阅」：先取出位置，等数据到位再滚；取不到就什么都不做
   （真正的列表首访没有记忆条目 ⇒ consume 返回 undefined ⇒ 不滚动）。
   跟踪一个局部 flag 而不是全局状态：拿到位置后无论数据何时到，只滚一次。 */
let pendingScrollRestore = null;

const restoreListScrollIfNeeded = () => {
  if (typeof window === 'undefined') return;
  if (recordId.value || isCreateRecordPage.value) return;
  const saved = consumeListScroll(currentTab.value);
  if (saved === undefined) return;
  pendingScrollRestore = saved;
  applyPendingScrollRestore();
};

const applyPendingScrollRestore = () => {
  if (pendingScrollRestore === null) return;
  if (!hasLoadedOnce.value) return; // 数据没到，等 watch 再来一次
  const top = pendingScrollRestore;
  pendingScrollRestore = null;
  // 再等一帧：表格行 DOM 落位后高度才稳定
  nextTick(() => {
    if (typeof window !== 'undefined') window.scrollTo({ top, behavior: 'auto' });
  });
};

onMounted(restoreListScrollIfNeeded);
// 数据到位后再补一次（首访时 pending 为 null，这里开销为零）
watch(hasLoadedOnce, (loaded) => {
  if (loaded) applyPendingScrollRestore();
});

// 第二阶段: 所有 onMounted / onUnmounted / watch 已迁移至 composables/useDataAdminLifecycle.js
// (setupDataAdminLifecycle 工厂)
// 内部统一管理 searchDebounceTimer / userPickerSearchDebounceTimer / draftSaveDebounceTimer / toast.timer
setupDataAdminLifecycle({
  columnSettings,
  savedFilterViews,
  pinnedTabIds,
  recentRecords,
  changeLogEntries,
  pageSize,
  currentPage,
  currentTab,
  editingItem,
  showModal,
  suppressDraftSave,
  suppressNextPageFetch,
  totalPages,
  userPickerKeyword,
  searchDebounceTimer,
  userPickerSearchDebounceTimer,
  isSubscriptionTab,
  showUserPickerModal,
  SUBSCRIPTION_PLAN_NAMES,
  fetchData,
  fetchTabData,
  fetchUserPickerUsers,
  saveCurrentDraft,
});

// ==================== 工厂注入: 导出/跨表搜索/快捷键 ====================
const {
  isExportingBackup,
  isBackupExporting,
  isExportingAll,
  backupProgress,
  backupProgressText,
  cancelBackupExport,
  exportData,
  exportAllFiltered,
  exportBackupData,
  abortBackupExport,
} = createExportCenter({
  currentTabRef: currentTab,
  currentDataRef: currentData,
  visibleCurrentColumnsRef: visibleCurrentColumns,
  userInfoRef: userInfo,
  showToast,
  assertAdminAction,
  buildActionErrorMessage,
  addChangeLogEntry,
  fetchAllFilteredRows,
});

const {
  globalSearchKeyword,
  globalSearchResults,
  globalSearchGroups,
  globalSearchTabMatches,
  globalSearchFailures,
  isGlobalSearching,
  showGlobalSearchPanel,
  runGlobalSearch,
  scheduleGlobalSearch,
  openGlobalSearchResult,
  closeGlobalSearchPanel,
  abortGlobalSearch,
} = createGlobalSearchCenter({
  searchQueryRef: searchQuery,
  showToast,
  buildActionErrorMessage,
  switchTab,
  addRecentRecord,
  allowedTabIds: searchableTabIds,
});

// 换 tab 时把范围收回「本表」：上一个 tab 的全部表结果没有意义，
// 留着会让人以为当前 tab 也被这个关键词过滤过。
watch(currentTab, () => {
  if (!isGlobalSearchScope.value) return;
  searchScope.value = 'current';
  abortGlobalSearch();
  closeGlobalSearchPanel();
});

// ==================== ⌘K 里的全库搜索（plans/042 B1）====================
// 独立实例：不能和工具栏那个共用状态 —— 在 ⌘K 里输入不该把工具栏的「全部表」浮层也点着，
// 反之亦然（两个关键词互相清空就是「同一屏幕两套结论」的老问题）。
const commandSearch = createGlobalSearchCenter({
  searchQueryRef: commandQuery,
  showToast,
  buildActionErrorMessage,
  switchTab,
  addRecentRecord,
  allowedTabIds: searchableTabIds,
});

/** ⌘K 面板里每类结果的前缀标签 */
const COMMAND_KIND_LABELS = { tab: '功能', module: '模块', field: '筛选', record: '记录' };

/** 已经打开详情：直接按「tab + 记录 id」跳，不再回到列表再点一次 */
const openCommandRecord = (result) => {
  if (!result?.tabId || !result.id) return;
  closeCommandPalette();
  addRecentRecord(result.row || { id: result.id, title: result.title }, result.tabId);
  if (currentTab.value !== result.tabId) switchTab(result.tabId);
  router.push({
    name: 'DataManagementRecord',
    params: { tab: result.tabId, id: String(result.id) },
  });
};

/**
 * 关键词派生的候选：功能 → 字段筛选 → 记录。命令（新增/刷新/主题…）排在最后，
 * 因为输入了具体词的人多半是在找东西，而不是找命令。
 *
 * 功能这一档 2026-11-12 起与侧栏搜索共用 `config/function-index.js`：
 * 认别名（「补发」→ 积分发放）、覆盖独立控制台页（商品编辑台 / 开屏管理 / 头像框）
 * 与系统子页，且不再有「最多 3 条」的截断（原实现 `if (items.length >= 3) break`）。
 */
const commandSearchDerivedItems = computed(() => {
  const raw = commandQuery.value.trim();
  if (!raw) return [];
  const keyword = raw.toLowerCase();
  const items = [];

  for (const entry of searchAdminFunctions(adminFunctions.value, raw, { limit: 6 })) {
    items.push({
      id: `fn-${entry.key}`,
      kind: entry.kind === 'tab' ? 'tab' : 'module',
      label: entry.denied ? `${entry.label}（无权限）` : `打开：${entry.label}`,
      hint: entry.kind === 'tab' ? entry.moduleLabel : '模块',
      run: () => handleFunctionClick(entry),
    });
  }

  const fieldHits = (currentColumns.value || []).filter((col) =>
    String(col.label || '')
      .toLowerCase()
      .includes(keyword),
  );
  fieldHits.slice(0, 3).forEach((col) => {
    items.push({
      id: `field-${col.key}`,
      kind: 'field',
      label: `按「${col.label}」筛选：包含 ${raw}`,
      hint: '高级筛选',
      run: () => {
        showAdvancedFilterPanel.value = true;
        advancedFilterRules.value = [
          ...advancedFilterRules.value,
          { id: `${Date.now()}`, field: col.key, operator: 'contains', value: raw },
        ];
        handleFilterChange();
      },
    });
  });

  commandSearch.globalSearchResults.value.slice(0, 8).forEach((result) => {
    items.push({
      id: `record-${result.tabId}-${result.id}`,
      kind: 'record',
      label: result.title || result.id,
      hint: result.matchedColumn
        ? `${result.tabLabel} · 命中 ${result.matchedColumn}`
        : result.tabLabel,
      run: () => openCommandRecord(result),
    });
  });

  return items;
});

// 输入即搜（去抖 250ms 在 composable 内，plans/042 C6）
watch(commandQuery, (value) => {
  commandActiveIndex.value = 0;
  const keyword = String(value || '').trim();
  if (!keyword) {
    commandSearch.abortGlobalSearch();
    commandSearch.globalSearchResults.value = [];
    return;
  }
  commandSearch.scheduleGlobalSearch(keyword);
});

// 面板关闭就掐掉在途请求（否则 ESC 之后回来的结果会写进下一次打开的面板）
watch(showCommandPalette, (open) => {
  if (!open) {
    commandSearch.abortGlobalSearch();
    commandSearch.globalSearchResults.value = [];
    commandQuery.value = '';
  }
});

// ==================== 高亮/关联跳转/异常检测 Helpers 注入 ====================// 全部表模式下当前表格没被这个关键词过滤，高亮会误导 ⇒ 只在「本表」范围高亮
const { getHighlightKeyword, highlightCellValue } = createHighlightHelpers({
  searchQueryRef: searchQuery,
  isGlobalScopeRef: isGlobalSearchScope,
});

const { getRelatedJump } = createRelatedJumpHelpers({ currentTabRef: currentTab });

// 反向同步：浏览器后退/前进改变 URL query 时，UI 跟随回退。
// tab 恢复走 switchTab（完整状态重置 + 数据重拉），与手动点击行为一致；
// 相等守卫保证不会与上方正向写回 watcher 形成循环。
//
// ⚠️ 2026-11-14：筛选 / 页码 / 排序 / 搜索也必须跟随 URL 回退。此前只同步 section/tab，
//    浏览器后退到 `?tab=lotteries&status=open` 时 URL 变了但 statusFilter 还是旧值，
//    紧跟其后的正向 watcher 又用旧（空）值把 URL 覆盖回去 —— 表现为「后退丢筛选」。
//    新卡片/动作大量依赖 status 深链，这条不修等于深链只能「直进」不能「回退」。
watch(
  () => router.currentRoute.value?.query,
  (query) => {
    const q = query || {};
    const qTab = typeof q.tab === 'string' ? q.tab : '';
    const qSection = typeof q.section === 'string' ? q.section : '';
    if (qSection && qSection !== activeAdminSection.value) {
      activeAdminSection.value = qSection;
    }

    const nextStatus = typeof q.status === 'string' ? q.status : '';
    const nextFrom = typeof q.from === 'string' ? q.from : '';
    const nextTo = typeof q.to === 'string' ? q.to : '';
    const nextSearch = typeof q.q === 'string' ? q.q : '';
    const nextSort = typeof q.sort === 'string' ? q.sort : '';
    const nextDir = q.dir === 'asc' || q.dir === 'desc' ? q.dir : '';
    const parsedPage = Number(q.page);
    const nextPage = Number.isFinite(parsedPage) && parsedPage > 1 ? parsedPage : 1;

    const tabChanged = Boolean(qTab && isValidAdminTab(qTab) && qTab !== currentTab.value);
    const urlHasFilters = Boolean(nextStatus || nextFrom || nextTo || nextSearch || nextSort);
    const filtersChanged =
      nextStatus !== statusFilter.value ||
      nextFrom !== dateFromFilter.value ||
      nextTo !== dateToFilter.value ||
      nextSearch !== searchQuery.value ||
      nextSort !== sortKey.value ||
      (nextDir && nextDir !== sortOrder.value);
    const pageChanged = nextPage !== currentPage.value;

    if (!tabChanged && !filtersChanged && !pageChanged) return;

    // 顺序不能换：switchTab 内部会 resetFiltersForTab()，先写筛选会被清掉。
    if (tabChanged) switchTab(qTab);
    // 只换了 tab、URL 又没带任何筛选 ⇒ switchTab 那次「空条件」请求已经等价，别再打一遍。
    if (tabChanged && !urlHasFilters && !pageChanged) return;

    statusFilter.value = nextStatus;
    dateFromFilter.value = nextFrom;
    dateToFilter.value = nextTo;
    searchQuery.value = nextSearch;
    sortKey.value = nextSort;
    if (nextDir) sortOrder.value = nextDir;

    // 页码最后恢复：page watcher 的那一次请求由 suppress 吃掉，下面统一只发一次。
    if (pageChanged) {
      suppressNextPageFetch.value = true;
      currentPage.value = nextPage;
    }
    fetchTabData(currentTab.value);
  },
);

const { isAnomalyRow, getAnomalyReason } = createAnomalyHelpers({ currentTabRef: currentTab });

const { handleGlobalShortcuts } = createShortcutsCenter({
  showModalRef: showModal,
  isSavingRef: isSaving,
  isEditingRef: isEditing,
  canCreateCurrentTabRef: canCreateCurrentTab,
  activeAdminSectionRef: activeAdminSection,
  editDrawerNavRef: editDrawerNav,
  shortcutHelpRef: showShortcutHelp,
  saveData,
  closeModal,
  openEditModal,
  navigateEditRecord,
});

// 卸载时中止后台请求
onUnmounted(() => {
  abortBackupExport();
  abortGlobalSearch();
});
</script>

<style scoped>
/* base / console / responsive 已单源到本组件 script（static import，2026-12-11 批 4）。 */

/* 侧栏与遮罩从管理页顶部工具栏下方开始，避免移动端覆盖操作区。 */
.data-management-page {
  --dm-nav-height: calc(var(--dm-header-height) + env(safe-area-inset-top));
}

/* 日期筛选的 GlassDateField 触发器对齐 .date-filter input（console.css 只命中 input） */
.date-filter :deep(.glass-date-field__trigger) {
  min-height: 36px;
  padding: 0 12px;
  border-radius: 8px;
  border-color: var(--input);
  background: var(--muted);
  color: var(--foreground);
  font-size: 13px;
}

.date-filter :deep(.glass-date-field__trigger:hover:not(:disabled)) {
  border-color: var(--primary);
}

/* Module sub-tabs 的 chips 样式已随行列表替换退场（2026-11-25，plans/048 期 1）：
   `.g-module-tabs` / `.g-module-tab` / `.g-module-tab-more` 三组规则连同
   「更多 ▾」浮层一起删除，新视觉在 components/AdminTabList.vue 的 scoped 块里。 */

/* ── 新增记录对象页（plans/049 期 2）───────────────────────────────
   ⚠️ 面包屑 / 操作条的类名（.detail-crumbs / .detail-action-bar）在
      detail/DetailHeader.vue 与 detail/DetailActionBar.vue 的 **scoped**
      样式里定义，本页拿不到 —— 所以这三段必须在本组件自己写一份。
      不是「重复劳动」：那两个组件的样式带各自的 data-v，作用不到这里的元素
      （同一个坑在 SettingsSubpageHeader.vue 的文件头已记过一次）。 */
.create-record-section {
  padding-bottom: 8px;
}

.create-record-body {
  margin-top: 10px;
}

/* 面包屑：与详情页同一视觉（小字、灰、可点的那一环保留 hover） */
.create-record-section .detail-crumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
  color: var(--muted-foreground);
}

.create-record-section .detail-crumb {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--muted-foreground);
  font-size: 12.5px;
  cursor: pointer;
}

.create-record-section .detail-crumb:hover {
  color: var(--primary);
}

.create-record-section .detail-crumb.is-current {
  color: var(--foreground);
  cursor: default;
}

.create-record-section .detail-crumb-sep {
  color: var(--muted-foreground);
}

.create-record-section .detail-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
}

.create-record-section .detail-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--foreground);
  min-width: 0;
  overflow-wrap: anywhere;
}

/* 底部操作条：吸在视口底部。
   ⚠️ 这里必须用 `position: fixed` 而不是 `sticky`（2026-11-25 实测）：
      容器 `.create-record-body` 的高度由表单内容决定（可达 2800px），
      sticky 的 `bottom: 0` 是相对**最近的滚动容器**定位的 ——
      在 body 滚动的情形下它会被推到内容末尾，
      实测 bottom=861 而视口只有 844，即按钮被裁掉 17px。
      fixed 相对视口，滚到哪都在。
   ⚠️ 左右不能铺满：宽屏下要跟随 .main-container 的 1320px 上限与内距，
      否则按钮会贴在浏览器边缘。用 inset + max-width + auto margin 对齐。 */
.create-action-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  max-width: 1320px;
  margin: 0 auto;
  padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
  border: 1px solid var(--border);
  border-top: 1px solid var(--border);
  border-radius: 12px 12px 0 0;
  background: var(--card);
  box-shadow: 0 -6px 20px rgba(14, 17, 21, 0.08);
}

/* 内容给操作条让出高度，否则最后一段字段会被压在按钮底下点不到。
   量：操作条实测 66px（按钮 44 + 上下内距 20 + 安全区）+ 12px 呼吸。
   ⚠️ 这个值必须 ≥ 操作条实际高度，否则「滚到底仍差一点」——
      实测第一版写 72px，最后那个 textarea 的 bottom 落在 1398（视口 844），
      也就是用户滚到底也点不到它。 */
.create-record-section {
  padding-bottom: calc(86px + env(safe-area-inset-bottom));
}

.create-action-bar .detail-action-hint {
  font-size: 12.5px;
  color: var(--muted-foreground);
}

.create-action-bar .detail-action-btns {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

/* 竖屏：面包屑允许横向滑动（长表名不挤标题），操作条按钮撑到 40px 命中区 */
@media (max-width: 768px) {
  .create-record-section .detail-crumbs {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .create-record-section .detail-crumbs::-webkit-scrollbar {
    display: none;
  }

  .create-record-section .detail-crumb {
    min-height: 32px;
    padding: 0 4px;
    flex: 0 0 auto;
  }

  .create-record-section .detail-header-row {
    flex-wrap: wrap;
    gap: 8px;
  }

  .create-record-section .detail-header-row .btn {
    flex: 0 0 auto;
    min-height: 40px;
    padding: 8px 14px;
  }

  .create-action-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .create-action-bar .detail-action-btns {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
  }

  .create-action-bar .detail-action-btns .btn {
    min-height: 44px;
    padding: 8px 6px;
    font-size: 13px;
  }

  /* 提示文案在竖屏是纯占位，删掉省一行高度 */
  .create-action-bar .detail-action-hint {
    display: none;
  }
}

.admin-shell {
  display: flex;
  align-items: stretch;
  gap: 0;
  min-height: calc(100vh - var(--dm-nav-height));
  min-height: calc(100dvh - var(--dm-nav-height));
  position: relative;
  background: var(--background);
}

.admin-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.main-container {
  flex: 1;
  padding: calc(var(--spacing) * 5) calc(var(--spacing) * 8) calc(var(--spacing) * 10);
  max-width: 1320px;
  width: 100%;
  margin: 0 auto;
}

/* 面包屑：首页 / 模块 / 子表（标准后台定位路径） */
.admin-breadcrumb {
  display: flex;
  align-items: center;
  gap: calc(var(--spacing) * 2);
  padding: calc(var(--spacing) * 3) calc(var(--spacing) * 8) 0;
  max-width: 1320px;
  width: 100%;
  margin: 0 auto;
  font-size: 0.78rem;
  color: var(--muted-foreground);
}
.admin-breadcrumb-sep {
  opacity: 0.5;
}
.admin-breadcrumb-link {
  border: none;
  background: transparent;
  color: var(--muted-foreground);
  font: inherit;
  cursor: pointer;
  padding: 0;
}
.admin-breadcrumb-link:hover {
  color: var(--primary);
  text-decoration: underline;
}
.admin-breadcrumb-current {
  color: var(--foreground);
  font-weight: 600;
}

@media (max-width: 768px) {
  .data-management-page {
    --dm-header-height: 58px;
  }

  .advanced-filter-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .advanced-filter-row > *,
  .panel-inline-form > * {
    min-width: 0;
    width: 100%;
  }

  .editor-panel {
    margin-inline: 0;
  }

  .mobile-data-pagination {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    margin-top: 16px;
    padding: 12px 4px calc(12px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--border);
  }

  .mobile-data-pagination .g-sheet-foot-text {
    text-align: center;
  }

  .mobile-data-pagination .g-pager {
    justify-content: center;
  }

  .mobile-pagination-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .mobile-page-size {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--muted-foreground);
    font-size: 0.78rem;
  }

  .mobile-page-size select {
    min-height: 32px;
    padding: 0 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--card);
    color: var(--foreground);
  }
}

/* 同 console.css 的卡片列表规则：矮横屏（手机旋转）走移动分页 */
@media (min-width: 769px) and not ((orientation: landscape) and (max-height: 500px)) {
  .mobile-data-pagination {
    display: none;
  }
}

@media (max-width: 480px) {
  .data-management-page {
    --dm-header-height: 56px;
  }
}

.sidebar-scrim {
  display: none;
  position: fixed;
  inset: var(--dm-nav-height) 0 0 0;
  background: color-mix(in srgb, var(--foreground) 35%, transparent);
  z-index: 1040;
}

@media (max-width: 768px) {
  .sidebar-scrim.is-visible {
    display: block;
  }
  .main-container {
    padding: calc(var(--spacing) * 3) calc(var(--spacing) * 4) calc(var(--spacing) * 8);
  }
}

/* 收集结果概览条 */
.collection-overview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  /* C 批：10/14 → 5/10，chips 行高 30 → 24 */
  padding: 5px 10px;
  margin: 0 0 8px;
  background: var(--card, #fff);
  border: 1px solid color-mix(in srgb, var(--foreground) 8%, transparent);
  border-radius: 12px;
}
.collection-overview-label {
  font-size: 12px;
  font-weight: 600;
  color: color-mix(in srgb, var(--foreground) 55%, transparent);
  letter-spacing: 0.02em;
}
.collection-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.collection-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px 5px 12px;
  border: 1px solid color-mix(in srgb, var(--foreground) 12%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--foreground);
  font-size: 13px;
  line-height: 1.4;
  cursor: pointer;
  transition:
    background-color 0.18s ease,
    border-color 0.18s ease,
    color 0.18s ease,
    transform 0.18s ease;
}
.collection-chip:hover {
  border-color: color-mix(in srgb, var(--foreground) 24%, transparent);
  transform: translateY(-1px);
}
.collection-chip:active {
  transform: translateY(0) scale(0.98);
}
.collection-chip-label {
  font-weight: 500;
}
.collection-chip-count {
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--foreground) 10%, transparent);
  color: color-mix(in srgb, var(--foreground) 70%, transparent);
  font-size: 12px;
  font-weight: 600;
  text-align: center;
  font-variant-numeric: tabular-nums;
  transition:
    background-color 0.18s ease,
    color 0.18s ease;
}
.collection-chip.is-active {
  color: #fff;
  border-color: transparent;
}
.collection-chip.is-active .collection-chip-count {
  background: color-mix(in srgb, #fff 28%, transparent);
  color: #fff;
}
.collection-chip.tone-muted.is-active {
  background: color-mix(in srgb, var(--foreground) 52%, #888);
}
.collection-chip.tone-warning.is-active {
  background: #d97706;
}
.collection-chip.tone-info.is-active {
  background: var(--dm-accent);
}
.collection-chip.tone-success.is-active {
  background: #16a34a;
}
.collection-chip.tone-danger.is-active {
  background: #dc2626;
}
.collection-overview-hint {
  margin-left: auto;
  font-size: 12px;
  color: color-mix(in srgb, var(--foreground) 45%, transparent);
  font-variant-numeric: tabular-nums;
}

/* 抽奖视图切换 */
.view-mode-toggle {
  display: inline-flex;
  padding: 3px;
  border-radius: 9px;
  background: var(--muted, #f1f5f9);
  gap: 2px;
}
.view-mode-toggle button {
  border: none;
  background: transparent;
  padding: 5px 12px;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--muted-foreground, #64748b);
  cursor: pointer;
  transition: all 0.15s ease;
}
.view-mode-toggle button.is-active {
  background: var(--card, #fff);
  color: var(--foreground, #0f172a);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}
.view-mode-toggle button:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}

/* 看板视图 */
.kanban-board {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 8px;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  align-items: flex-start;
}
.kanban-col {
  flex: 0 0 248px;
  max-width: 248px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface, var(--card));
  max-height: calc(100vh - 260px);
}
.kanban-col-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  flex: 0 0 auto;
}
.kanban-col-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #888;
}
.kanban-col-dot.tone-success {
  background: #16a34a;
}
.kanban-col-dot.tone-warning {
  background: #d97706;
}
.kanban-col-dot.tone-info {
  background: var(--dm-accent);
}
.kanban-col-dot.tone-danger {
  background: #dc2626;
}
.kanban-col-dot.tone-muted {
  background: #64748b;
}
.kanban-col-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--foreground);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.kanban-col-count {
  margin-left: auto;
  font-size: 12px;
  color: var(--muted-foreground);
  background: var(--muted);
  border-radius: 999px;
  padding: 1px 8px;
  flex: 0 0 auto;
}
.kanban-col-body {
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1 1 auto;
}
.kanban-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--card);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease,
    transform 0.15s ease;
  text-align: left;
}
.kanban-card:hover {
  border-color: var(--primary);
  transform: translateY(-1px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
}
.kanban-card:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
.kanban-card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.kanban-card-sub {
  font-size: 12px;
  color: var(--muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kanban-card-actions {
  display: flex;
  gap: 6px;
  margin-top: 4px;
  flex-wrap: wrap;
}
.kanban-mini-btn {
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  padding: 3px 10px;
  cursor: pointer;
}
.kanban-mini-btn.approve {
  color: #34a853;
  background: rgba(52, 168, 83, 0.14);
  border-color: rgba(52, 168, 83, 0.3);
}
.kanban-mini-btn.reject {
  color: #ea4335;
  background: rgba(234, 67, 53, 0.12);
  border-color: rgba(234, 67, 53, 0.3);
}
.kanban-mini-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.kanban-mini-btn:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
.kanban-col-empty {
  text-align: center;
  color: var(--muted-foreground);
  font-size: 12px;
  padding: 16px 0;
  margin: 0;
}

/* 时间线视图 */
.timeline-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.timeline-day-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--muted-foreground);
  padding: 4px 0 8px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 8px;
}
.timeline-item {
  position: relative;
  padding: 10px 12px 10px 20px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--card);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    transform 0.15s ease,
    box-shadow 0.15s ease;
  margin-bottom: 8px;
}
.timeline-item::before {
  content: '';
  position: absolute;
  left: 7px;
  top: 14px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--primary);
}
.timeline-item:hover {
  border-color: var(--primary);
  transform: translateX(2px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
}
.timeline-item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
.timeline-item-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.timeline-item-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--foreground);
}
.timeline-item-time {
  font-size: 12px;
  color: var(--muted-foreground);
  flex: 0 0 auto;
}
.timeline-item-body {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 6px;
}
.timeline-item-field {
  font-size: 12px;
  color: var(--muted-foreground);
}
.timeline-item-field strong {
  color: var(--foreground);
  font-weight: 500;
  margin-right: 4px;
}

/* 引用面板 */
.related-panel {
  margin-top: 12px;
}
.related-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}
.related-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--card);
  padding: 8px 12px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s ease;
}
.related-item:hover {
  border-color: var(--primary);
}
.related-item:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
.related-item-label {
  font-size: 12px;
  color: var(--muted-foreground);
  flex: 0 0 auto;
}
.related-item-target {
  font-size: 13px;
  font-weight: 500;
  color: var(--foreground);
  flex: 0 0 auto;
}
.related-item-search {
  margin-left: auto;
  font-size: 12px;
  color: var(--muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 40%;
}

/* 抽奖卡片视图 */
.lottery-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
  padding: 4px;
}
.lottery-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  background: var(--card, #fff);
  overflow: hidden;
  transition:
    transform 0.15s ease,
    box-shadow 0.15s ease,
    border-color 0.15s ease;
}
.lottery-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.08);
  border-color: color-mix(in srgb, var(--foreground, #0f172a) 20%, var(--border, #e2e8f0));
}
.lottery-card.selected {
  border-color: var(--primary, #2563eb);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary, #2563eb) 25%, transparent);
}
.lottery-card.is-closed {
  opacity: 0.78;
}

.lottery-card-cover {
  position: relative;
  aspect-ratio: 16 / 9;
  background: linear-gradient(135deg, #f8fafc, #eef2f7);
  overflow: hidden;
}
.lottery-card-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.lottery-card-cover.is-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
}
.lottery-card-cover-icon {
  font-size: 38px;
  opacity: 0.5;
}
.lottery-card-status {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  background: rgba(255, 255, 255, 0.85);
}
.lottery-card-status.tone-muted {
  color: #64748b;
}
.lottery-card-status.tone-info {
  background: rgba(59, 130, 246, 0.12);
  color: var(--dm-accent);
}
.lottery-card-status.tone-success {
  background: rgba(34, 197, 94, 0.12);
  color: #16a34a;
}
.lottery-card-status.tone-neutral {
  background: rgba(100, 116, 139, 0.15);
  color: #475569;
}

.lottery-card-body {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
}
.lottery-card-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--foreground, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 卡片正文预览（cardView.bodyKey，如官方事实）：5 行截断看内容，悬停 title 看全文 */
.lottery-card-preview {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: color-mix(in srgb, var(--foreground, #0f172a) 82%, transparent);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  overflow: hidden;
}
.lottery-card.is-clickable {
  cursor: pointer;
}
.lottery-card.is-clickable:focus-visible {
  outline: 2px solid var(--ring, #2563eb);
  outline-offset: 2px;
}
.lottery-card-prize {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.lottery-card-prize-label {
  color: var(--muted-foreground, #64748b);
  flex-shrink: 0;
}
.lottery-card-prize-value {
  color: var(--foreground, #0f172a);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lottery-card-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  padding: 8px 0;
  border-top: 1px solid var(--border, #e2e8f0);
  border-bottom: 1px solid var(--border, #e2e8f0);
}
.lottery-card-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
}
.lottery-card-stat-label {
  font-size: 10px;
  color: var(--muted-foreground, #64748b);
}
.lottery-card-stat-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--foreground, #0f172a);
}
.lottery-card-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
}
.lottery-card-meta-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.lottery-card-meta-label {
  color: var(--muted-foreground, #64748b);
  flex-shrink: 0;
}
.lottery-card-meta-value {
  color: var(--foreground, #0f172a);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tone-text-muted {
  color: #64748b;
}
.tone-text-info {
  color: var(--dm-accent);
}
.tone-text-success {
  color: #16a34a;
}
.tone-text-warning {
  color: #d97706;
}
.tone-text-danger {
  color: #dc2626;
}
.tone-text-neutral {
  color: #475569;
}

/* 卡片一键复制按钮 */
.card-copy-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 5px;
  background: transparent;
  color: var(--muted-foreground, #64748b);
  cursor: pointer;
  transition: all 0.15s ease;
}
.card-copy-btn:hover {
  background: var(--muted, #f1f5f9);
  color: var(--foreground, #0f172a);
  border-color: color-mix(in srgb, var(--foreground, #0f172a) 30%, transparent);
}
.card-copy-btn.copied {
  background: #ecfdf3;
  border-color: #16a34a;
  color: #16a34a;
}

.lottery-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 14px;
  border-top: 1px solid var(--border, #e2e8f0);
  background: color-mix(in srgb, var(--muted, #f1f5f9) 50%, transparent);
}
.lottery-card-actions .review-btn,
.lottery-card-actions .icon-btn {
  padding: 4px 10px;
  font-size: 12px;
  min-height: 28px;
  border-radius: 6px;
}

@media (max-width: 720px) {
  .lottery-card-grid {
    grid-template-columns: 1fr;
  }
}

/* ==================== 密度优化：操作列单行 + 紧凑行高 ==================== */
/* 操作列取消 112px 定宽，内容不换行（主操作 inline + 其余进 ⋯ 菜单） */
.g-table-sheet .actions-col {
  min-width: 0;
  width: 1%;
  white-space: nowrap;
}
/* 列 hug 内容：表格按内容撑宽，不把多余宽度摊进列间距 */
.g-sheet-table-scroll > .g-table-sheet {
  width: max-content;
  min-width: 100%;
}
.g-table-sheet tbody td,
.g-table-sheet thead th {
  white-space: nowrap;
}
/* 例外：标签/JSON 单元格允许换行，避免被上面的一刀切 nowrap 撑爆 */
.g-table-sheet td .cell-tags,
.g-table-sheet td .cell-json {
  white-space: normal;
}
.g-table-sheet td .cell-text {
  max-width: 220px;
}
.action-btns {
  flex-wrap: nowrap;
  gap: 6px;
}
/* 表格内按钮缩小：40px 大圆钮 → 26px（C 批行高 42 = 26 + 上下 8px padding） */
.action-btns .icon-btn {
  width: 26px;
  height: 26px;
  border-radius: 7px;
}
.action-btns .review-btn {
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
  border-radius: 7px;
}
/* 行内编辑铅笔：平时隐藏，悬停/聚焦才显（触屏保持可见） */
.cell-edit-trigger {
  opacity: 0;
}
.g-table-sheet tr:hover .cell-edit-trigger,
.g-table-sheet tr:focus-within .cell-edit-trigger,
.cell-edit-trigger:focus-visible {
  opacity: 1;
}
@media (hover: none), (pointer: coarse) {
  .cell-edit-trigger {
    opacity: 0.86;
  }
}

/* 密度三档（plans/027 4.4）：compact 34px / standard 42px（默认）/ comfortable 48px */
.data-content[data-density='compact'] .g-table-sheet tbody td {
  padding: 4px 12px;
}
.data-content[data-density='compact'] .g-table-sheet thead th {
  padding: 4px 12px;
}
.data-content[data-density='standard'] .g-table-sheet tbody td {
  padding: 8px 12px;
}
.data-content[data-density='standard'] .g-table-sheet thead th {
  padding: 8px 12px;
}
.data-content[data-density='comfortable'] .g-table-sheet tbody td {
  /* 11px：48 = 26px 内容 + 22px 上下 padding（12px 会溢出到 50） */
  padding: 11px 12px;
}
.data-content[data-density='comfortable'] .g-table-sheet thead th {
  padding: 12px 12px;
}
/* C 批：内容区双层顶部 padding（19.2 + 18px）收敛到 8 + 10 */
.data-management-page .main-container {
  padding-top: 8px;
}
.data-management-page .data-content {
  padding-top: 10px;
}

/* plans/050 纯文字对象页：详情由子组件（DetailHeader / DetailAside）渲染，
   它们不继承本组件的 scoped 属性，所以这几条必须放在这块**无 scoped** 的样式里。
   前缀 .data-management-page 是为了压过子组件 scoped 规则的特异性。 */
.data-management-page .record-section.is-plain-object-list .detail-aside-card {
  background: transparent;
  border: 0;
  border-radius: 0;
  padding: 0;
}

.data-management-page .record-section.is-plain-object-list .detail-header-row .btn {
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--primary);
  font-weight: 500;
}

/* 表脚工具组（C 批：g-sheet-head 移除后密度/视图/每页条数落位处） */
.g-sheet-foot-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.density-toggle {
  display: inline-flex;
  padding: 3px;
  border-radius: 9px;
  background: var(--muted, #f1f5f9);
  gap: 2px;
}
.density-toggle button {
  border: none;
  background: transparent;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--muted-foreground, #64748b);
  cursor: pointer;
  white-space: nowrap;
}
.density-toggle button.is-active {
  background: var(--card, #fff);
  color: var(--foreground, #0f172a);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

/* 浮动批量操作条 */
.bulk-bar {
  position: sticky;
  top: calc(var(--dm-nav-height, 60px) + 8px);
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 14px;
  margin-bottom: 12px;
  border: 1px solid color-mix(in srgb, var(--primary) 30%, transparent);
  border-radius: 12px;
  background: color-mix(in srgb, var(--primary) 7%, var(--card, #fff));
  box-shadow: 0 6px 20px -12px rgba(0, 0, 0, 0.25);
}
.bulk-count {
  font-size: 0.82rem;
  color: var(--foreground);
}
.bulk-count strong {
  font-variant-numeric: tabular-nums;
}
.bulk-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* 行级 ⋯ 浮动菜单 */
.row-float-menu {
  animation: dm-pop-in 0.14s var(--ease-out, ease) both;
  transform-origin: top left;
  position: fixed;
  z-index: 2000;
  width: 188px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--popover, var(--card, #fff));
  box-shadow: 0 16px 40px -12px rgba(0, 0, 0, 0.28);
}
.row-float-item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 36px;
  padding: 6px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: 0.82rem;
  text-align: left;
  cursor: pointer;
}
.row-float-item:hover {
  background: var(--muted);
}
.row-float-item.is-danger {
  color: var(--destructive, #e5484d);
}
.row-float-item.is-danger:hover {
  background: color-mix(in srgb, var(--destructive, #e5484d) 10%, transparent);
}
.row-float-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* 行高亮（审核流水线下一条定位） */
.g-table-sheet tbody tr.row-flash,
.mobile-card.row-flash {
  animation: row-flash 1.8s ease;
}
@keyframes row-flash {
  0%,
  100% {
    background: transparent;
  }
  15%,
  55% {
    background: color-mix(in srgb, var(--primary) 14%, transparent);
  }
}

/* 行级菜单进场（2026-11-04 硬切审计 P2-1） */
@keyframes dm-pop-in {
  from {
    opacity: 0;
    transform: translateY(-4px) scale(0.98);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .row-float-menu {
    animation: none;
  }
}
</style>

<style>
/* 真全局（不带 scoped）：共享 partial 只加载一次。
 *
 * 为什么不能放进 scoped 块：Vue 把 [data-v-X] 加到**元素自身**（产物形如
 * `.g-btn[data-v-X]`），于是 N 个组件各编译一份字节副本，且父组件的副本
 * **匹配不到子组件内部的元素**（那些元素带的是子组件自己的 scope id）——
 * 所以每个用到它的组件都不得不各导一份，重复越滚越大。
 *
 * 2026-09-28 实测（修复前）：google-components.css 被 7 处 scoped 导入，
 * 产出 178,992 bytes 重复，占 DataAdmin chunk 的 28%。
 * 本块里 overlays.css 走的就是这条路径（1 个导入方、0 重复），是本仓库既有先例。
 *
 * 前提：这些类名必须已经命名空间化，否则会泄漏到全站。google-components.css
 * 的 75 个顶层类全部带 `g-` 前缀，已满足。其余 4 个 partial（base/console/
 * overlays/responsive）仍含泛名（.drawer / .sidebar-link / .tab-group-nav …），
 * 需先补容器命名空间才能照此办理。 */
@import './styles/overlays.css';
@import './styles/google-components.css';
/* 按钮基线：所有选择器都带 .data-management-page 前缀，可安全走全局；
   补的是「scoped admin 样式到不了子组件内部元素」的洞（详情页按钮曾退回
   站点遗留的 #333 直角按钮）。 */
@import './styles/panel-buttons.css';
</style>
