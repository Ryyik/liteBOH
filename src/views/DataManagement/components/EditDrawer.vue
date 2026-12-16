<template>
  <!-- 编辑/新增抽屉。D2 升级（2026-10-18）：embedded 形态 = 整个表单嵌入
       详情页（Teleport 进 #detail-edit-slot），无遮罩/无滚动锁/无 Esc 关闭，
       头部与底部按钮隐藏（保存/取消由详情操作条承担）。 -->
  <Transition :name="embedded ? 'drawer-embedded' : 'drawer'">
    <div
      v-if="show"
      :class="['drawer-overlay', { 'is-embedded': embedded }]"
      :role="embedded ? 'region' : 'dialog'"
      :aria-modal="embedded ? undefined : true"
      :aria-labelledby="titleId"
      @click.self="onOverlayClick"
      @keydown.esc.stop="onEscKey"
      @keydown.tab="onTabKey"
      tabindex="-1"
      ref="overlayRef"
    >
      <div class="drawer" :class="{ 'is-plain': plain }" @keydown.esc.stop="$emit('close')">
        <div v-if="!embedded" class="drawer-header">
          <div class="drawer-title-group">
            <h3 :id="titleId">{{ isEditing ? '编辑数据' : '新增数据' }}</h3>
            <p>{{ currentTabLabel }}</p>
          </div>
          <button
            class="drawer-close"
            type="button"
            aria-label="关闭编辑抽屉"
            @click="$emit('close')"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
          <div v-if="isEditing" class="drawer-record-nav">
            <button
              type="button"
              class="record-nav-btn"
              @click="$emit('prev-record')"
              title="上一条"
              :disabled="!hasPrevRecord"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
            <span class="record-nav-label">{{ recordNavLabel }}</span>
            <button
              type="button"
              class="record-nav-btn"
              @click="$emit('next-record')"
              title="下一条"
              :disabled="!hasNextRecord"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>
        </div>
        <div class="drawer-body">
          <form @submit.prevent="$emit('save')" class="edit-form">
            <div v-if="isNewsTab" class="news-assist-panel">
              <div class="assist-title">新闻录入助手</div>
              <div class="assist-actions">
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="isEditing"
                  @click="$emit('regenerateNewsId')"
                >
                  自动生成 ID
                </button>
                <button
                  type="button"
                  class="btn btn-secondary"
                  @click="$emit('injectNewsTemplate', true)"
                >
                  生成写作提纲
                </button>
                <button
                  type="button"
                  class="btn btn-secondary"
                  @click="$emit('generateExcerpt', true)"
                >
                  根据正文生成摘要
                </button>
              </div>
              <p class="assist-hint">
                新增新闻时会自动填充
                ID、日期和基础提纲，正文按普通文章写即可，保存时会自动排版成新闻详情。
              </p>
            </div>

            <div v-else-if="canRegenerateAutoId" class="news-assist-panel">
              <div class="assist-title">自动编号助手</div>
              <div class="assist-actions">
                <button type="button" class="btn btn-secondary" @click="$emit('regenerateId')">
                  自动生成 ID
                </button>
              </div>
              <p class="assist-hint">当前模块新增时会自动分配数值 ID，你也可以点击按钮重新生成。</p>
            </div>

            <div v-if="addressBundleText" class="gift-address-copy-box">
              <div class="gift-address-copy-header">
                <span>收件信息整段（便于复制）</span>
                <button
                  type="button"
                  class="btn btn-secondary address-copy-btn"
                  @click="$emit('copyAddressBundle')"
                >
                  复制整段
                </button>
              </div>
              <textarea
                class="form-textarea code-font address-copy-textarea"
                :value="addressBundleText"
                rows="4"
                readonly
              ></textarea>
            </div>

            <!-- 地址管理：AI 识别地址助手 -->
            <div v-if="currentTab === 'addresses'" class="news-assist-panel">
              <div class="assist-title">AI 识别地址</div>
              <p class="assist-hint">
                粘贴一段完整的收货信息（如聊天记录、电商订单地址），AI
                会自动识别并填入收件人、电话、地区和详细地址。
              </p>
              <textarea
                :value="addressAiText"
                @input="$emit('update:addressAiText', $event.target.value)"
                class="form-textarea address-ai-textarea"
                rows="3"
                placeholder="例如：张三 13800138000 广东省深圳市南山区科技园路1号"
                :disabled="isProcessingAddressAi"
              ></textarea>
              <div class="assist-actions">
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="isProcessingAddressAi || !addressAiText"
                  @click="$emit('extractAddress')"
                >
                  <span v-if="isProcessingAddressAi" class="btn-spinner"></span>
                  <span>{{ isProcessingAddressAi ? '识别中…' : '开始智能识别' }}</span>
                </button>
                <button
                  v-if="addressAiText && !isProcessingAddressAi"
                  type="button"
                  class="btn btn-secondary"
                  @click="$emit('clearAddressAiText')"
                >
                  清空
                </button>
              </div>
            </div>

            <!-- 博莱克模型配置：从 API Key 预填助手 -->
            <div v-if="currentTab === 'bolekModels'" class="bolek-key-assist-panel">
              <div class="assist-title">从 API Key 预填（可选）</div>
              <div class="bolek-key-assist-body">
                <select
                  v-model="bolekSelectedKeyId"
                  class="form-select bolek-key-select"
                  @change="onBolekKeySelectChange"
                  :disabled="bolekKeysLoading"
                >
                  <option value="">
                    {{ bolekKeysLoading ? '加载 API Key 列表中...' : '不使用 API Key，手动填' }}
                  </option>
                  <option v-for="k in bolekAvailableKeys" :key="k.id" :value="k.id">
                    {{ k.label || `${k.provider} ${k.purpose}` }} · {{ k.provider }}
                  </option>
                </select>
                <p v-if="bolekSelectedKeyMeta" class="bolek-key-hint">
                  已选「{{ bolekSelectedKeyMeta.label }}」｜API URL：
                  <code class="code-font">{{ bolekSelectedKeyMeta.apiUrl || '未配置' }}</code>
                  <template v-if="!bolekSelectedKeyMeta.apiUrl">
                    <br />
                    <strong class="is-warn">该 Key 未配置 API URL，接口地址需手动填写。</strong>
                    可前往「API Key 管理」编辑该 Key 并补填 API URL（中转站的 chat completions
                    端点）。
                  </template>
                  <template v-else> <br />下方 provider / API URL 已自动填充。 </template>
                </p>
                <p v-else class="bolek-key-hint is-muted">
                  选中后会自动填充下方「供应商标识」与「接口地址」，并联动 provider_label。
                </p>
              </div>
            </div>

            <!-- 分组工具条：计数 + 全部展开/收起（偏好按 tab 记忆） -->
            <div v-if="fieldGroups.length > 1" class="field-groups-toolbar">
              <span class="field-groups-count"
                >{{ expandedGroupCount }}/{{ fieldGroups.length }} 组展开</span
              >
              <div class="field-groups-actions">
                <button type="button" @click="expandAllGroups">全部展开</button>
                <button type="button" @click="collapseAllGroups">全部收起</button>
              </div>
            </div>

            <!-- 可折叠分组（accordion）-->
            <div
              v-for="group in fieldGroups"
              :key="group.key"
              class="field-group"
              :class="{ collapsed: isGroupCollapsed(group.key) }"
            >
              <button
                v-if="fieldGroups.length > 1"
                type="button"
                class="field-group-header"
                @click="toggleGroup(group.key)"
              >
                <span class="field-group-title">
                  {{ group.label }}
                  <span v-if="group.fields.length" class="field-group-count">{{
                    group.fields.length
                  }}</span>
                </span>
                <svg
                  class="field-group-toggle"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>
              <div class="field-group-body">
                <template v-for="field in group.fields" :key="field.key">
                  <div
                    v-if="isFieldVisible(field)"
                    class="form-group"
                    :data-field-key="field.key"
                    :class="[
                      `field-${field.type}`,
                      {
                        'full-width': isFullWidthField(field),
                        'field-flash': flashFieldKey === field.key,
                      },
                    ]"
                  >
                    <label class="form-label" :for="`f-${currentTab}-${field.key}`">
                      <span>{{ field.label }}</span>
                      <span v-if="field.required" class="required">*</span>
                      <button
                        v-if="isEditing && editingItem[field.key]"
                        type="button"
                        class="field-copy-btn"
                        @click="copyFieldValue(field.key)"
                        title="复制值"
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                        >
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                      </button>
                    </label>

                    <!-- 用户选择器（礼物专用） -->
                    <div v-if="field.type === 'user-picker'" class="user-picker-field">
                      <div v-if="selectedGiftUser" class="selected-user-card">
                        <div class="selected-user-main">
                          <div class="selected-user-name">
                            {{ selectedGiftUser.username || '未命名用户' }}
                          </div>
                          <div class="selected-user-id">{{ selectedGiftUser.id }}</div>
                        </div>
                        <div class="selected-user-meta">
                          <span>{{ selectedGiftUser.email || '无邮箱' }}</span>
                          <span>{{ selectedGiftUser.shipping_phone || '无联系电话' }}</span>
                        </div>
                      </div>
                      <div v-else class="selected-user-empty">尚未选择用户，请点击下方按钮选择</div>
                      <div class="user-picker-actions">
                        <button
                          type="button"
                          class="btn btn-secondary"
                          :disabled="isFieldDisabled(field)"
                          @click="$emit('openUserPicker')"
                        >
                          选择用户
                        </button>
                        <button
                          v-if="editingItem.user_id && !isFieldDisabled(field)"
                          type="button"
                          class="btn btn-secondary"
                          @click="$emit('clearGiftUser')"
                        >
                          清空
                        </button>
                      </div>
                    </div>

                    <!-- 商品选择器（礼物专用：可从商城选或手动填） -->
                    <div v-else-if="field.type === 'product-picker'" class="product-picker-field">
                      <div class="product-picker-search-row">
                        <input
                          :value="productPickerKeyword"
                          type="text"
                          class="form-input product-picker-search"
                          placeholder="搜索商城商品名称…"
                          @input="$emit('update:productPickerKeyword', $event.target.value)"
                        />
                        <button
                          type="button"
                          class="btn btn-secondary product-picker-toggle-btn"
                          :disabled="productPickerLoading"
                          @click="$emit('toggleProductPicker')"
                        >
                          {{
                            productPickerLoading
                              ? '加载中…'
                              : showProductPicker
                                ? '收起'
                                : '从商城选'
                          }}
                        </button>
                      </div>
                      <div v-if="showProductPicker" class="product-picker-dropdown">
                        <div v-if="productPickerLoading" class="product-picker-loading">
                          正在加载商品…
                        </div>
                        <button
                          v-for="product in filteredProducts"
                          v-else
                          :key="product.id"
                          type="button"
                          class="product-picker-item"
                          @click="$emit('selectProduct', product)"
                        >
                          <img
                            v-if="product.image"
                            :src="resolveDbImageUrl(product.image)"
                            :alt="product.title"
                            class="product-picker-item-img"
                            loading="lazy"
                          />
                          <span v-else class="product-picker-item-placeholder">🎁</span>
                          <span class="product-picker-item-name">{{
                            product.title || '未命名商品'
                          }}</span>
                          <span class="product-picker-item-price"
                            >{{ product.points_cost }} 积分</span
                          >
                        </button>
                        <div
                          v-if="!productPickerLoading && filteredProducts.length === 0"
                          class="product-picker-empty"
                        >
                          未找到匹配的商品
                        </div>
                      </div>
                      <input
                        :value="editingItem[field.key]"
                        type="text"
                        class="form-input product-picker-manual"
                        :placeholder="field.placeholder || '可直接手动填写礼物名称'"
                        :disabled="isFieldDisabled(field)"
                        @input="
                          setField(field.key, $event.target.value);
                          $emit('clearFieldError', field.key);
                        "
                      />
                      <p v-if="field.hint" class="field-hint">{{ field.hint }}</p>
                    </div>

                    <!-- 文本输入 -->
                    <BohField
                      v-else-if="field.type === 'text'"
                      :id="`f-${currentTab}-${field.key}`"
                      :model-value="editingItem[field.key]"
                      :class="['form-input', { 'input-invalid': fieldErrors[field.key] }]"
                      :placeholder="field.placeholder"
                      :disabled="isFieldDisabled(field)"
                      :required="field.required"
                      :maxlength="field.maxLength"
                      @input="
                        setField(field.key, $event.target.value);
                        $emit('clearFieldError', field.key);
                      "
                      @blur="$emit('validateField', field.key)"
                      preserve
                    />

                    <!-- 邮箱输入 -->
                    <input
                      v-else-if="field.type === 'email'"
                      :id="`f-${currentTab}-${field.key}`"
                      :value="editingItem[field.key]"
                      type="email"
                      :class="['form-input', { 'input-invalid': fieldErrors[field.key] }]"
                      :placeholder="field.placeholder"
                      :disabled="isFieldDisabled(field)"
                      :required="field.required"
                      :maxlength="field.maxLength"
                      @input="
                        setField(field.key, $event.target.value);
                        $emit('clearFieldError', field.key);
                      "
                      @blur="$emit('validateField', field.key)"
                    />

                    <!-- 数字输入 -->
                    <input
                      v-else-if="field.type === 'number'"
                      :id="`f-${currentTab}-${field.key}`"
                      :value="editingItem[field.key]"
                      type="number"
                      :class="['form-input', { 'input-invalid': fieldErrors[field.key] }]"
                      :placeholder="field.placeholder"
                      :disabled="isFieldDisabled(field)"
                      :required="field.required"
                      :min="field.min"
                      :max="field.max"
                      :step="field.step || 1"
                      @input="
                        setField(field.key, parseFloat($event.target.value) || 0);
                        $emit('clearFieldError', field.key);
                      "
                      @blur="$emit('validateField', field.key)"
                    />

                    <!-- 日期输入 -->
                    <GlassDateField
                      v-else-if="field.type === 'date'"
                      :id="`f-${currentTab}-${field.key}`"
                      :model-value="editingItem[field.key] || ''"
                      mode="date"
                      :placeholder="field.placeholder || '选择日期'"
                      :title="field.label || '选择日期'"
                      :aria-label="field.label || '日期'"
                      :disabled="isFieldDisabled(field)"
                      :class="{ 'input-invalid': fieldErrors[field.key] }"
                      @update:model-value="
                        setField(field.key, $event);
                        $emit('clearFieldError', field.key);
                      "
                      @change="$emit('validateField', field.key)"
                    />

                    <!-- 活动日期：年月（type=month）+ 可选「日」 -->
                    <div v-else-if="field.type === 'activity-date'" class="activity-date-field">
                      <input
                        :id="`f-${currentTab}-${field.key}`"
                        :value="activityDateParts(field.key).month"
                        type="month"
                        class="form-input"
                        :class="{ 'input-invalid': fieldErrors[field.key] }"
                        :disabled="isFieldDisabled(field)"
                        :required="field.required"
                        @input="
                          setActivityDate(field.key, 'month', $event.target.value);
                          $emit('clearFieldError', field.key);
                        "
                        @blur="$emit('validateField', field.key)"
                      />
                      <input
                        :value="activityDateParts(field.key).day"
                        type="number"
                        min="1"
                        max="31"
                        class="form-input activity-date-field__day"
                        :disabled="isFieldDisabled(field)"
                        placeholder="日"
                        aria-label="日（可留空）"
                        @input="setActivityDate(field.key, 'day', $event.target.value)"
                      />
                      <p class="activity-date-field__hint">
                        「日」留空表示只精确到月，前台不会显示成 1 日。
                      </p>
                    </div>

                    <!-- 日期时间输入 -->
                    <GlassDateField
                      v-else-if="field.type === 'datetime'"
                      :id="`f-${currentTab}-${field.key}`"
                      :model-value="editingItem[field.key] || ''"
                      mode="datetime"
                      :minute-step="1"
                      :placeholder="field.placeholder || '选择日期时间'"
                      :title="field.label || '选择日期时间'"
                      :aria-label="field.label || '日期时间'"
                      :disabled="isFieldDisabled(field)"
                      :class="{ 'input-invalid': fieldErrors[field.key] }"
                      @update:model-value="
                        setField(field.key, $event);
                        $emit('clearFieldError', field.key);
                      "
                      @change="$emit('validateField', field.key)"
                    />

                    <!-- 文本域 -->
                    <BohField
                      v-else-if="field.type === 'textarea'"
                      :id="`f-${currentTab}-${field.key}`"
                      :model-value="editingItem[field.key]"
                      :class="['form-textarea', { 'input-invalid': fieldErrors[field.key] }]"
                      :placeholder="field.placeholder"
                      :disabled="isFieldDisabled(field)"
                      :required="field.required"
                      :rows="field.rows || 6"
                      :maxlength="field.maxLength"
                      @input="
                        setField(field.key, $event.target.value);
                        $emit('clearFieldError', field.key);
                      "
                      @blur="$emit('validateField', field.key)"
                      preserve
                      multiline
                    />

                    <!-- 选择器 -->
                    <GlassSelect
                      v-else-if="field.type === 'select'"
                      :id="`f-${currentTab}-${field.key}`"
                      :model-value="selectFieldValue(field)"
                      :options="getFieldOptions(field)"
                      :placeholder="selectFieldPlaceholder(field)"
                      :class="{ 'input-invalid': fieldErrors[field.key] }"
                      :disabled="isFieldDisabled(field)"
                      @update:model-value="
                        setField(field.key, $event);
                        $emit('clearFieldError', field.key);
                      "
                      @change="$emit('validateField', field.key)"
                    />

                    <!-- 地址选择器（gifts 专用：从用户地址簿选择收货地址） -->
                    <div v-else-if="field.type === 'address-picker'" class="address-picker-wrapper">
                      <select
                        :id="`f-${currentTab}-${field.key}`"
                        :value="editingItem[field.key] || ''"
                        class="form-select"
                        :disabled="!editingItem.user_id || giftAddressOptions.length === 0"
                        @change="$emit('selectGiftAddress', $event.target.value)"
                      >
                        <option value="">
                          {{
                            giftAddressOptions.length === 0
                              ? editingItem.user_id
                                ? '该用户暂无地址'
                                : '请先选择用户'
                              : '使用默认地址'
                          }}
                        </option>
                        <option
                          v-for="opt in giftAddressOptions"
                          :key="opt.value"
                          :value="opt.value"
                        >
                          {{ opt.label }}
                        </option>
                      </select>
                      <p
                        v-if="giftAddressOptions.length > 1"
                        class="assist-hint"
                        style="margin-top: 4px"
                      >
                        该用户共有 {{ giftAddressOptions.length }} 个地址，可选择其中一个
                      </p>
                    </div>

                    <!-- 图片输入 -->
                    <div
                      v-else-if="field.type === 'image'"
                      class="image-input"
                      :class="{ 'is-dragover': dragImageFieldKey === field.key }"
                      @paste="onImagePaste(field, $event)"
                      @dragover.prevent="onImageDragEnter(field)"
                      @dragleave="onImageDragLeave(field)"
                      @drop.prevent="onImageDrop(field, $event)"
                    >
                      <div class="image-preview" v-if="editingItem[field.key]">
                        <img
                          :src="resolveDbImageUrl(editingItem[field.key])"
                          alt="Preview"
                          loading="lazy"
                        />
                        <button
                          type="button"
                          class="remove-image"
                          @click="$emit('clearImageField', field.key)"
                        >
                          ×
                        </button>
                      </div>
                      <div v-else class="image-placeholder">
                        <span>🖼️</span>
                        <p>上传、粘贴或拖拽图片到此处</p>
                      </div>
                      <div class="image-source-actions">
                        <label
                          class="cloud-upload-btn"
                          :class="{
                            disabled: isImageUploadPending(field.key) || isFieldDisabled(field),
                          }"
                        >
                          <input
                            type="file"
                            class="image-file-input"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            :disabled="isImageUploadPending(field.key) || isFieldDisabled(field)"
                            @change="$emit('imageUpload', $event, field)"
                          />
                          <span v-if="isImageUploadPending(field.key)" class="btn-spinner"></span>
                          <span>{{
                            isImageUploadPending(field.key) ? '上传中...' : '上传到 Cloud'
                          }}</span>
                        </label>
                        <button
                          v-if="editingItem[field.key]"
                          type="button"
                          class="image-link-btn"
                          @click="$emit('copyImageValue', field.key)"
                        >
                          复制链接
                        </button>
                      </div>
                      <input
                        :value="editingItem[field.key]"
                        type="text"
                        :class="['form-input', { 'input-invalid': fieldErrors[field.key] }]"
                        :placeholder="field.placeholder || 'https://... 或 @/assets/images/...'"
                        :disabled="isFieldDisabled(field)"
                        @input="
                          setField(field.key, $event.target.value);
                          $emit('clearFieldError', field.key);
                        "
                        @blur="$emit('validateField', field.key)"
                      />
                    </div>

                    <!-- 标签输入 -->
                    <div v-else-if="field.type === 'tags'" class="tags-input">
                      <div class="tags-list">
                        <span
                          v-for="(tag, idx) in editingItem[field.key] || []"
                          :key="idx"
                          class="tag-item"
                        >
                          {{ tag }}
                          <button type="button" @click="$emit('removeTag', field.key, idx)">
                            ×
                          </button>
                        </span>
                      </div>
                      <input
                        type="text"
                        class="form-input"
                        placeholder="输入标签后按回车"
                        @keydown.enter.prevent="$emit('addTag', $event, field.key)"
                      />
                    </div>

                    <!-- 规格输入 (商品专用)
                         单栏（2026-11-11）：与商城编辑器、前台规格面板同口径 ——
                         运营只填「用户看到并点选的那个词」，落库时 label/value 双写同值。
                         原先的「规格名称 / 规格值」两栏是线上数据填错的直接原因。 -->
                    <div v-else-if="field.type === 'specifications'" class="specs-input">
                      <div
                        v-for="(spec, idx) in editingItem[field.key] || []"
                        :key="idx"
                        class="spec-item"
                      >
                        <input
                          :value="spec.label || spec.value"
                          @input="setSpecName(field.key, idx, $event.target.value)"
                          type="text"
                          class="form-input"
                          :placeholder="idx === 0 ? '可选值，如 红' : '下一个可选值'"
                        />
                        <button
                          type="button"
                          class="btn-icon"
                          @click="$emit('removeSpec', field.key, idx)"
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                          >
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                          </svg>
                        </button>
                      </div>
                      <button
                        type="button"
                        class="btn-add-spec"
                        @click="$emit('addSpec', field.key)"
                      >
                        + 添加可选值
                      </button>
                    </div>

                    <!-- JSON 输入 -->
                    <div v-else-if="field.type === 'json'" class="json-input">
                      <textarea
                        :value="jsonBuffers[field.key]"
                        @input="setJsonBuffer(field.key, $event.target.value)"
                        class="form-textarea code-font"
                        rows="10"
                        placeholder="请输入有效的 JSON"
                      ></textarea>
                    </div>

                    <span v-if="fieldErrors[field.key]" class="field-error">{{
                      fieldErrors[field.key]
                    }}</span>
                    <span v-else-if="field.hint" class="input-hint">{{ field.hint }}</span>
                  </div>
                </template>
              </div>
              <div v-if="isEditing" class="field-group-save-row">
                <!-- ⚠️ 这个按钮的处理器在 DataAdmin 的 handleSaveGroup（2026-11-09 补）。
                     之前它只 emit 没人接 —— 点了既不保存也不提示，是死 UI；
                     用户把字段改完点它，以为存了，其实什么都没发生。 -->
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  @click="$emit('saveGroup', group.key)"
                >
                  保存「{{ group.label }}」
                </button>
              </div>
            </div>
          </form>
        </div>
        <div v-if="!embedded" class="drawer-footer">
          <span class="drawer-footer-hint"> <kbd>Esc</kbd> 关闭 </span>
          <div class="drawer-footer-actions">
            <button class="btn btn-secondary" @click="$emit('close')">取消</button>
            <!-- 以此为模板：抽奖每期要填 15+ 个字段，复制上一条比从空白开始省事 -->
            <button
              v-if="isEditing"
              class="btn btn-secondary"
              type="button"
              :disabled="isSaving"
              title="复制这条的内容新建一条（主键、开奖与统计字段会清空，时间顺延）"
              @click="$emit('duplicate-template')"
            >
              以此为模板
            </button>
            <button
              v-if="isEditing"
              class="btn btn-secondary"
              type="button"
              :disabled="isSaving || !hasNextRecord"
              title="保存当前并打开下一条（连续审核/录入）"
              @click="$emit('save-and-next')"
            >
              保存并下一条
            </button>
            <button
              v-else
              class="btn btn-secondary"
              type="button"
              :disabled="isSaving"
              title="保存后继续新建下一条"
              @click="$emit('save-and-create')"
            >
              保存并新建
            </button>
            <BohButton variant="primary" @click="$emit('save')" :disabled="isSaving">
              {{ isSaving ? '保存中...' : '保存' }}
            </BohButton>
          </div>
        </div>
      </div>
    </div>
  </Transition>

  <!-- 用户选择弹窗（礼物新增） -->
  <Transition name="picker">
    <div
      v-if="showUserPicker"
      class="user-picker-modal-overlay"
      @click.self="$emit('closeUserPicker')"
      @keydown.esc="$emit('closeUserPicker')"
    >
      <div class="user-picker-modal">
        <div class="user-picker-header">
          <h3>选择用户</h3>
          <button class="drawer-close" @click="$emit('closeUserPicker')">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="user-picker-search">
          <svg
            class="search-icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            :value="userPickerKeyword"
            @input="$emit('update:userPickerKeyword', $event.target.value)"
            type="text"
            placeholder="搜索用户名 / 邮箱 / 用户ID"
          />
        </div>
        <div class="user-picker-list">
          <div v-if="userPickerLoading" class="user-picker-loading">
            <span class="btn-spinner"></span>
            <span>加载中...</span>
          </div>
          <button
            v-for="user in filteredGiftUsers"
            :key="user.id"
            v-else
            type="button"
            class="user-picker-item"
            @click="$emit('selectGiftUser', user)"
          >
            <div class="user-picker-item-main">
              <span class="user-picker-name">{{ user.username || '未命名用户' }}</span>
              <span class="user-picker-id">{{ user.id }}</span>
            </div>
            <div class="user-picker-item-meta">
              <span>{{ user.email || '无邮箱' }}</span>
              <span>{{ user.shipping_recipient || '无收件人' }}</span>
            </div>
          </button>
          <div
            v-if="!userPickerLoading && filteredGiftUsers.length === 0"
            class="user-picker-empty"
          >
            没有匹配的用户
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
import BohButton from '@/components/ui/BohButton.vue';
import BohField from '@/components/ui/BohField.vue';
import { ref, computed, watch, nextTick, onBeforeUnmount, onMounted } from 'vue';
import { resolveDbImageUrl } from '../../../utils/db-image-url.js';
import { supabase } from '../../../utils/supabase-client.js';
import { listApiKeys } from '../../../utils/api/api-key-vault-api.js';
import { composeActivityDateInput, parseActivityDate } from '../../../utils/activity-date';
import GlassDateField from '@/components/liquid-glass/GlassDateField.vue';
import GlassSelect from '@/components/liquid-glass/GlassSelect.vue';

// 异步选项缓存：key = optionsSource标识，value = 选项数组
const asyncOptionsCache = ref({});
const asyncOptionsLoading = ref({});

const ASYNC_OPTIONS_LOADERS = {
  freemodels: async () => {
    const { data, error } = await supabase
      .from('freemodels')
      .select('model_id, name, family_label, is_active')
      .order('sort_order', { ascending: true });
    if (error) throw error;
    return (data || []).map((m) => ({
      value: m.model_id,
      label: `${m.name} (${m.model_id})${m.is_active ? '' : ' [已停用]'}`,
    }));
  },
};

const loadAsyncOptions = async (source, force = false) => {
  if (!force && (asyncOptionsCache.value[source] || asyncOptionsLoading.value[source])) return;
  const loader = ASYNC_OPTIONS_LOADERS[source];
  if (!loader) return;
  asyncOptionsLoading.value = { ...asyncOptionsLoading.value, [source]: true };
  try {
    const options = await loader();
    asyncOptionsCache.value = { ...asyncOptionsCache.value, [source]: options };
  } catch (e) {
    console.warn(`[EditDrawer] 加载异步选项 ${source} 失败:`, e?.message || e);
  } finally {
    asyncOptionsLoading.value = { ...asyncOptionsLoading.value, [source]: false };
  }
};

const getFieldOptions = (field) => {
  if (field.options) return field.options;
  if (field.optionsSource && asyncOptionsCache.value[field.optionsSource]) {
    return asyncOptionsCache.value[field.optionsSource];
  }
  return [];
};

const isFieldOptionsLoading = (field) => {
  return !!(field.optionsSource && asyncOptionsLoading.value[field.optionsSource]);
};

/** GlassSelect 只收字符串模型值：把布尔/数字等原值归一成字符串（与原生 select 的 String 语义一致） */
const selectFieldValue = (field) => {
  const value = props.editingItem?.[field.key];
  return value === null || value === undefined ? '' : String(value);
};

/** 占位文案：异步选项加载中原生是「加载中...」；无值选项（如地址标签「无」）沿用其 label */
const selectFieldPlaceholder = (field) => {
  if (field.optionsSource) return isFieldOptionsLoading(field) ? '加载中...' : '请选择';
  const emptyOption = getFieldOptions(field).find((opt) => opt.value === '');
  return emptyOption?.label || '请选择';
};

// ===== 博莱克模型配置：API Key 预填助手 =====
const bolekApiKeys = ref([]);
const bolekSelectedKeyId = ref('');
const bolekKeysLoading = ref(false);

// 仅展示可用作模型来源的 Key（chat 类 + custom/openrouter/modelscope/siliconflow/zhipu）
const bolekAvailableKeys = computed(() => {
  return bolekApiKeys.value.filter((k) => {
    if (k.status !== 'active') return false;
    return ['siliconflow', 'openrouter', 'modelscope', 'zhipu', 'custom'].includes(k.provider);
  });
});

// 当前选中的 Key 元数据
const bolekSelectedKeyMeta = computed(() => {
  if (!bolekSelectedKeyId.value) return null;
  const k = bolekApiKeys.value.find((x) => x.id === bolekSelectedKeyId.value);
  if (!k) return null;
  return {
    id: k.id,
    provider: k.provider,
    purpose: k.purpose,
    label: k.label || `${k.provider} ${k.purpose}`,
    apiUrl: k.metadata?.apiUrl || '',
  };
});

const loadBolekApiKeys = async (force = false) => {
  if (!force && bolekApiKeys.value.length > 0) return;
  bolekKeysLoading.value = true;
  try {
    const result = await listApiKeys();
    if (result.ok) {
      bolekApiKeys.value = Array.isArray(result.data) ? result.data : [];
    }
  } catch (e) {
    console.warn('[EditDrawer] 加载 API Key 列表失败:', e?.message || e);
  } finally {
    bolekKeysLoading.value = false;
  }
};

const onBolekKeySelectChange = () => {
  const meta = bolekSelectedKeyMeta.value;
  if (meta) {
    emit('bolekKeySelect', meta);
  }
};

const clearBolekKeySelect = () => {
  bolekSelectedKeyId.value = '';
};

const titleId = 'edit-drawer-title';
const overlayRef = ref(null);
let lastFocusedElement = null;
let scrollLockState = null;

const FULL_WIDTH_TYPES = new Set([
  'textarea',
  'json',
  'tags',
  'specifications',
  'image',
  'user-picker',
  'product-picker',
]);

const isFullWidthField = (field) => FULL_WIDTH_TYPES.has(field?.type) || field?.fullWidth;

const isFieldVisible = (field) => {
  if (typeof field?.visibleWhen !== 'function') return true;
  return field.visibleWhen(props.editingItem || {});
};

// 字段分组规则: 每个 tab 单独定义分组
const GROUP_RULES = {
  users: [
    { key: 'basic', label: '基础信息' },
    { key: 'stats', label: '数据' },
    { key: 'profile', label: '个人资料' },
    { key: 'shipping', label: '收货信息' },
  ],
  points: [
    { key: 'basic', label: '基础信息' },
    { key: 'stats', label: '积分数据' },
  ],
  subscriptions: [
    { key: 'user', label: '订阅用户' },
    { key: 'plan', label: '订阅方案' },
    { key: 'time', label: '时间与状态' },
    { key: 'extra', label: '附加信息' },
  ],
  gifts: [
    { key: 'user', label: '收件信息' },
    { key: 'detail', label: '礼物详情' },
    { key: 'time', label: '时间与状态' },
  ],
  forum: [
    { key: 'content', label: '帖子内容' },
    { key: 'meta', label: '作者与状态' },
  ],
  coreMemories: [
    { key: 'basic', label: '事实信息' },
    { key: 'source', label: '来源与分类' },
    { key: 'content', label: '事实内容' },
  ],
  bolekModels: [
    { key: 'basic', label: '基础信息' },
    { key: 'provider', label: '模型供应' },
    { key: 'params', label: '模型参数' },
    { key: 'extra', label: '其他' },
  ],
  lotteries: [
    { key: 'basic', label: '抽奖信息' },
    { key: 'prize', label: '奖品描述' },
    { key: 'rule', label: '开奖规则' },
    { key: 'draw', label: '开奖结果' },
  ],
  news: [
    { key: 'basic', label: '基础信息' },
    { key: 'content', label: '新闻内容' },
    { key: 'media', label: '封面' },
  ],
  activities: [
    { key: 'basic', label: '活动信息' },
    { key: 'media', label: '活动图' },
  ],
  products: [
    { key: 'basic', label: '商品信息' },
    { key: 'detail', label: '商品描述' },
    { key: 'pricing', label: '定价与库存' },
    { key: 'specs', label: '规格选项' },
    { key: 'media', label: '商品图片' },
  ],
};

// 自动推断字段所属分组(未显式标注时)
const inferFieldGroup = (currentTab, field) => {
  if (field.group) return field.group;
  // 默认回退规则
  if (['date', 'datetime'].includes(field.type)) return 'time';
  if (['number'].includes(field.type)) return 'stats';
  if (
    [
      'textarea',
      'json',
      'image',
      'tags',
      'specifications',
      'user-picker',
      'product-picker',
    ].includes(field.type)
  )
    return 'content';
  if (['select', 'email'].includes(field.type)) return 'basic';
  return 'basic';
};

const ensureGroups = (currentTab, fields) => {
  if (!Array.isArray(fields) || fields.length === 0) return [];
  const rules = GROUP_RULES[currentTab] || null;
  // 没有规则时: 全部放进一个 default 组
  if (!rules) {
    return [
      {
        key: 'default',
        label: '',
        fields: [...fields],
      },
    ];
  }
  const groupMap = new Map();
  rules.forEach((rule) => {
    groupMap.set(rule.key, { key: rule.key, label: rule.label, fields: [] });
  });
  // 兜底分组, 防止字段散落
  if (!groupMap.has('default')) {
    groupMap.set('default', { key: 'default', label: '', fields: [] });
  }
  fields.forEach((field) => {
    const groupKey = inferFieldGroup(currentTab, field);
    const target = groupMap.get(groupKey) || groupMap.get('default');
    target.fields.push(field);
  });
  return rules.map((rule) => groupMap.get(rule.key)).filter((g) => g.fields.length > 0);
};

// Placeholder declarations (will be reassigned after defineProps)
let fieldGroups = null;

const focusFirstInteractive = () => {
  if (!overlayRef.value) return;
  const target = overlayRef.value.querySelector(
    'input, select, textarea, button, [tabindex]:not([tabindex="-1"])',
  );
  if (target && typeof target.focus === 'function') {
    target.focus();
  } else {
    overlayRef.value.focus();
  }
};

const lockBodyScroll = (lock) => {
  if (typeof document === 'undefined') return;

  if (lock) {
    // `overflow: hidden` alone does not reliably prevent background scrolling in
    // iOS Safari. Fix the document at its current offset while the drawer owns
    // the vertical gesture, then restore the exact position on close.
    if (scrollLockState) return;

    const { body, documentElement } = document;
    scrollLockState = {
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      body: {
        overflow: body.style.overflow,
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        right: body.style.right,
        width: body.style.width,
      },
      documentElement: {
        overflow: documentElement.style.overflow,
        overscrollBehavior: documentElement.style.overscrollBehavior,
      },
    };

    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollLockState.scrollY}px`;
    document.body.style.left = `-${scrollLockState.scrollX}px`;
    document.body.style.right = '0';
    document.body.style.width = '100%';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
  } else {
    if (!scrollLockState) return;

    const { body, documentElement } = document;
    const { scrollX, scrollY, body: bodyStyle, documentElement: documentStyle } = scrollLockState;
    body.style.overflow = bodyStyle.overflow;
    body.style.position = bodyStyle.position;
    body.style.top = bodyStyle.top;
    body.style.left = bodyStyle.left;
    body.style.right = bodyStyle.right;
    body.style.width = bodyStyle.width;
    documentElement.style.overflow = documentStyle.overflow;
    documentElement.style.overscrollBehavior = documentStyle.overscrollBehavior;
    scrollLockState = null;
    window.scrollTo(scrollX, scrollY);
  }
};

onBeforeUnmount(() => lockBodyScroll(false));

// D2：embedded 首渲染时 show 一开始就是 true（无翻转），show watcher 不会触发；
// 分组展开必须在挂载时补一次（弹层形态仍走 show watcher / 分组记忆）
onMounted(() => {
  if (props.embedded) expandAllGroups();
});

const props = defineProps({
  show: Boolean,
  // D2：嵌入详情页形态（无遮罩/无滚动锁/Esc/焦点圈，头尾隐藏）
  embedded: Boolean,
  // 纯文字对象页（plans/050）：表单去掉卡片/边框，输入框退回下划线
  plain: { type: Boolean, default: false },
  isEditing: Boolean,
  editingItem: Object,
  currentTab: String,
  currentFields: Array,
  isSaving: Boolean,
  isNewsTab: Boolean,
  canRegenerateAutoId: Boolean,
  currentTabLabel: String,
  fieldErrors: Object,
  jsonBuffers: Object,
  selectedGiftUser: Object,
  showUserPicker: Boolean,
  userPickerKeyword: String,
  filteredGiftUsers: Array,
  addressBundleText: String,
  addressAiText: { type: String, default: '' },
  isProcessingAddressAi: { type: Boolean, default: false },
  giftAddressOptions: { type: Array, default: () => [] },
  uploadingImageFields: Array,
  userPickerLoading: { type: Boolean, default: false },
  showProductPicker: { type: Boolean, default: false },
  productPickerKeyword: { type: String, default: '' },
  productPickerLoading: { type: Boolean, default: false },
  filteredProducts: { type: Array, default: () => [] },
  isFieldDisabled: { type: Function, default: () => false },
  isImageUploadPending: { type: Function, default: () => false },
  hasPrevRecord: { type: Boolean, default: false },
  hasNextRecord: { type: Boolean, default: false },
  recordNavLabel: { type: String, default: '' },
});

const emit = defineEmits([
  'close',
  'save',
  'save-and-next',
  'save-and-create',
  'saveGroup',
  'duplicate-template',
  'regenerateId',
  'regenerateNewsId',
  'injectNewsTemplate',
  'generateExcerpt',
  'copyAddressBundle',
  'extractAddress',
  'update:addressAiText',
  'clearAddressAiText',
  'selectGiftAddress',
  'openUserPicker',
  'closeUserPicker',
  'selectGiftUser',
  'clearGiftUser',
  'clearImageField',
  'copyImageValue',
  'imageUpload',
  'addTag',
  'removeTag',
  'addSpec',
  'removeSpec',
  'clearFieldError',
  'validateField',
  'updateField',
  'updateJsonBuffer',
  'updateSpecField',
  'update:userPickerKeyword',
  'update:productPickerKeyword',
  'toggleProductPicker',
  'selectProduct',
  'prev-record',
  'next-record',
  'bolekKeySelect',
]);

// Reassign fieldGroups and related computeds/watches after defineProps
fieldGroups = computed(() => ensureGroups(props.currentTab, props.currentFields || []));

// 可折叠分组状态：按 tab 记忆到 localStorage，无记忆时默认仅第一组展开
const DRAWER_GROUP_MEMORY_KEY = 'dm-drawer-groups-v1';
const collapsedGroups = ref(new Set());
const flashFieldKey = ref('');

const readGroupMemory = () => {
  try {
    return JSON.parse(localStorage.getItem(DRAWER_GROUP_MEMORY_KEY) || '{}') || {};
  } catch {
    return {};
  }
};
const persistGroupMemory = (tab) => {
  try {
    const all = readGroupMemory();
    all[tab || props.currentTab] = [...collapsedGroups.value];
    localStorage.setItem(DRAWER_GROUP_MEMORY_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
};

const isGroupCollapsed = (key) => collapsedGroups.value.has(key);

const toggleGroup = (key) => {
  const next = new Set(collapsedGroups.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  collapsedGroups.value = next;
  persistGroupMemory();
};

const expandedGroupCount = computed(
  () => (fieldGroups.value || []).filter((g) => !isGroupCollapsed(g.key)).length,
);

const expandAllGroups = () => {
  collapsedGroups.value = new Set();
  persistGroupMemory();
};

const collapseAllGroups = () => {
  collapsedGroups.value = new Set((fieldGroups.value || []).map((g) => g.key));
  persistGroupMemory();
};

// 外部直达字段：展开所在分组 → 滚动 → 高亮（行内铅笔/保存错误定位共用）
let flashTimer = null;
const revealField = (fieldKey) => {
  if (!fieldKey) return;
  const groups = fieldGroups.value || [];
  const owner = groups.find((g) => (g.fields || []).some((f) => f.key === fieldKey));
  if (owner && isGroupCollapsed(owner.key)) toggleGroup(owner.key);
  nextTick(() => {
    const root = overlayRef.value;
    if (!root || typeof document === 'undefined') return;
    let el = null;
    try {
      el =
        root.querySelector(`[data-field-key="${CSS.escape(fieldKey)}"]`) ||
        root.querySelector(`#f-${props.currentTab}-${fieldKey}`);
    } catch {
      el = null;
    }
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    flashFieldKey.value = fieldKey;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      if (flashFieldKey.value === fieldKey) flashFieldKey.value = '';
      flashTimer = null;
    }, 1400);
  });
};

defineExpose({ revealField, expandAllGroups, collapseAllGroups });

watch(
  () => props.currentTab,
  () => {
    // 切换 tab 时：有记忆用记忆，无记忆仅展开第一组
    const groups = fieldGroups.value;
    if (groups.length > 1) {
      const remembered = readGroupMemory()[props.currentTab];
      collapsedGroups.value = new Set(
        Array.isArray(remembered)
          ? remembered.filter((k) => groups.some((g) => g.key === k))
          : groups.slice(1).map((g) => g.key),
      );
    } else {
      collapsedGroups.value = new Set();
    }
  },
  { immediate: true },
);

// 当字段列表变化时，预加载异步选项（如免费模型列表）
watch(
  () => props.currentFields,
  (fields) => {
    if (!fields) return;
    const sources = new Set();
    fields.forEach((f) => {
      if (f.optionsSource) sources.add(f.optionsSource);
    });
    sources.forEach((source) => loadAsyncOptions(source));
  },
  { immediate: true },
);

watch(
  () => props.show,
  async (visible) => {
    if (visible) {
      // 抽屉打开时，强制重新加载异步选项，确保拿到最新数据
      const fields = props.currentFields || [];
      const sources = new Set();
      fields.forEach((f) => {
        if (f.optionsSource) sources.add(f.optionsSource);
      });
      sources.forEach((source) => loadAsyncOptions(source, true));

      // 博莱克模型配置：抽屉打开时加载 API Key 列表
      if (props.currentTab === 'bolekModels') {
        loadBolekApiKeys(true);
      }

      // D2：嵌入详情页形态没有分组折叠记忆的交互语境（脚底「全部展开」已隐藏），
      // 打开即全部展开，保证所有字段直接可见可改
      if (props.embedded) {
        expandAllGroups();
      }

      if (typeof document !== 'undefined') {
        lastFocusedElement = document.activeElement;
      }
      lockBodyScroll(Boolean(visible) && !props.embedded);
      await nextTick();
      if (!props.embedded) focusFirstInteractive();
    } else {
      lockBodyScroll(false);
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
      }
      lastFocusedElement = null;
      // 关闭抽屉时清空博莱克 Key 选择，避免下次打开残留
      clearBolekKeySelect();
    }
  },
);

// 焦点陷阱：Tab 循环保持在抽屉内
// embedded 形态下禁用遮罩点击关闭 / Esc 关闭 / 焦点圈（保存与取消走详情操作条）
const onOverlayClick = () => {
  if (!props.embedded) emit('close');
};
const onEscKey = () => {
  if (!props.embedded) emit('close');
};
const onTabKey = (e) => {
  if (!props.embedded) trapFocus(e);
};

const trapFocus = (e) => {
  if (!props.show || e.key !== 'Tab') return;
  const overlay = overlayRef.value;
  if (!overlay) return;
  const focusables = [
    ...overlay.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => !el.disabled && el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
};

function setField(fieldKey, value) {
  emit('updateField', fieldKey, value);
}

// 活动日期是 varchar(50) 且历史上三种格式混录，其中 6 条只有年月。
// 这里把「年月」和「日」拆成两个输入框：日留空 = 该记录只精确到月，
// 存储写回 YYYY-MM 而不是补成 YYYY-MM-01（旧 toDateInputValue 会静默补 1 日，销毁精度）。
const activityDateParts = (fieldKey) => {
  const parsed = parseActivityDate(props.editingItem?.[fieldKey]);
  if (!parsed.valid) return { month: '', day: '' };
  return {
    month: `${parsed.year}-${String(parsed.month).padStart(2, '0')}`,
    day: parsed.hasDay ? String(parsed.day) : '',
  };
};

const setActivityDate = (fieldKey, part, rawValue) => {
  const { month, day } = activityDateParts(fieldKey);
  if (part === 'month') {
    const next = String(rawValue || '').trim();
    if (!next) {
      setField(fieldKey, '');
      return;
    }
    const [year, monthValue] = next.split('-');
    setField(fieldKey, composeActivityDateInput(year, monthValue, day));
    return;
  }
  // 未选年月时忽略「日」的输入，避免产生半截日期
  if (!month) return;
  const [year, monthValue] = month.split('-');
  setField(fieldKey, composeActivityDateInput(year, monthValue, rawValue));
};

function setJsonBuffer(fieldKey, value) {
  emit('updateJsonBuffer', fieldKey, value);
}

/* 规格只有「一个可选值」这一个字段：label 与 value 一起写，
   下游（购物袋按 value 去重 / 下单快照）继续读 value，契约不变。 */
function setSpecName(fieldKey, index, value) {
  emit('updateSpecField', fieldKey, index, 'both', value);
}

const copyFieldValue = (fieldKey) => {
  const val = props.editingItem?.[fieldKey];
  if (val == null) return;
  if (!navigator.clipboard) return;
  navigator.clipboard.writeText(String(val)).catch(() => {});
};

// E5: 图片粘贴 / 拖拽上传 —— 复用父级 imageUpload 通道（构造类 input 事件）
const dragImageFieldKey = ref('');
const firstImageFile = (fileList) => {
  const files = [...(fileList || [])];
  return files.find((f) => String(f?.type || '').startsWith('image/')) || null;
};
const emitImageFile = (field, file) => {
  if (!file) return;
  emit('imageUpload', { target: { files: [file], value: '' } }, field);
};
const onImagePaste = (field, e) => {
  const file = firstImageFile(e.clipboardData?.files);
  if (file) {
    e.preventDefault();
    emitImageFile(field, file);
  }
};
const onImageDragEnter = (field) => {
  dragImageFieldKey.value = field.key;
};
const onImageDragLeave = (field) => {
  if (dragImageFieldKey.value === field.key) dragImageFieldKey.value = '';
};
const onImageDrop = (field, e) => {
  dragImageFieldKey.value = '';
  const file = firstImageFile(e.dataTransfer?.files);
  if (file) emitImageFile(field, file);
};
</script>

<style scoped>
/* console / responsive 已单源到宿主 DataAdmin（static import，2026-12-11 批 4）。 */

/* GlassDateField 触发器对齐 .form-input（编辑抽屉的日期 / 日期时间字段） */
.field-date :deep(.glass-date-field__trigger),
.field-datetime :deep(.glass-date-field__trigger) {
  min-height: 40px;
  padding: 9px 12px;
  border-radius: var(--radius, 8px);
  border-color: var(--input);
  background: var(--card);
  color: var(--foreground);
  font-size: 14px;
}

.field-date :deep(.input-invalid .glass-date-field__trigger),
.field-datetime :deep(.input-invalid .glass-date-field__trigger) {
  border-color: var(--destructive);
}

/* GlassSelect 触发器对齐 .form-select（编辑抽屉的选择器字段） */
.field-select :deep(.glass-select .boh-glass-select button) {
  min-height: 40px;
  padding: 9px 12px;
  border-radius: var(--radius, 8px);
  border-color: var(--input);
  background: var(--card);
  color: var(--foreground);
  font-size: 14px;
}

.field-select :deep(.glass-select.input-invalid .boh-glass-select button) {
  border-color: var(--destructive);
}

/* 活动日期双输入（年月 + 可选日） */
.activity-date-field {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.activity-date-field .form-input {
  width: auto;
  min-width: 0;
  flex: 1 1 148px;
}

.activity-date-field__day {
  flex: 0 0 84px;
}

.activity-date-field__hint {
  flex: 1 0 100%;
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: #8e8e93;
}

html[data-theme='dark'] .activity-date-field__hint {
  color: #98989d;
}

/* E5: 图片拖拽悬停态 */
.image-input.is-dragover {
  outline: 2px dashed var(--primary);
  outline-offset: 2px;
  border-radius: 8px;
}
</style>
