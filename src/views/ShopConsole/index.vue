<template>
  <AdminConsoleShell active-module="shop-console">
    <div class="shop-console">
      <header class="console-toolbar">
        <div class="toolbar-heading">
          <div>
            <h1>商品编辑台</h1>
            <p>
              {{ products.length }} 件商品<span v-if="dirtyCount">
                · {{ dirtyCount }} 项未保存</span
              >
            </p>
          </div>
        </div>

        <div class="toolbar-actions">
          <button
            type="button"
            class="icon-button"
            title="刷新商品"
            :disabled="isLoading"
            @click="loadProducts()"
          >
            <RefreshCw :size="18" :class="{ spinning: isLoading }" aria-hidden="true" />
          </button>
          <button type="button" class="secondary-button" @click="startNewProduct">
            <Plus :size="17" aria-hidden="true" /> 新建商品
          </button>
          <button
            type="button"
            class="primary-button"
            :disabled="isSaving || !dirtyCount"
            @click="saveAll"
          >
            <Save :size="17" aria-hidden="true" /> {{ isSaving ? '保存中' : '保存全部' }}
          </button>
        </div>
      </header>

      <div v-if="loadError" class="console-error" role="alert">
        <span>商品加载失败，请检查网络或权限后重试。</span>
        <button type="button" class="secondary-button" @click="loadProducts()">重试</button>
      </div>
      <div
        v-else-if="saveSummary"
        class="console-error"
        :class="{ 'is-partial': saveFailedCount }"
        role="status"
      >
        <span>{{ saveSummary }}</span>
        <ul v-if="saveFailures.length">
          <li v-for="failure in saveFailures" :key="failure.id">
            {{ failure.name }}：{{ failure.message }}
          </li>
        </ul>
      </div>

      <main class="console-layout">
        <aside class="product-sidebar glass-panel">
          <div class="sidebar-filters">
            <label class="search-field">
              <Search :size="17" aria-hidden="true" />
              <input
                v-model.trim="searchQuery"
                type="search"
                placeholder="搜索商品"
                aria-label="搜索商品"
              />
            </label>
            <div class="filter-row">
              <select v-model="categoryFilter" aria-label="按分类筛选">
                <option value="all">全部分类</option>
                <option v-for="option in categoryOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
              <select v-model="statusFilter" aria-label="按状态筛选">
                <option value="all">全部状态</option>
                <option value="active">商城展示</option>
                <option value="hidden">已隐藏</option>
                <option value="unavailable">不可购买</option>
              </select>
            </div>
          </div>

          <div class="product-list">
            <button
              v-for="product in filteredProducts"
              :key="product.id"
              type="button"
              class="product-row"
              :class="{ selected: selectedId === product.id }"
              @click="selectProduct(product)"
            >
              <span class="row-image">
                <img v-if="product.image" :src="resolveImage(product.image)" :alt="product.title" />
                <ImageIcon v-else :size="20" aria-hidden="true" />
              </span>
              <span class="row-copy">
                <strong>{{ product.title || '未命名商品' }}</strong>
                <small>{{ product.category || '未分类' }} · {{ displayPoints(product) }}</small>
              </span>
              <span class="row-status" :class="productStatus(product).tone">{{
                productStatus(product).label
              }}</span>
              <span v-if="isDirty(product.id)" class="dirty-dot" title="未保存"></span>
            </button>

            <div v-if="!filteredProducts.length && !loadError" class="empty-list">
              <PackageSearch :size="26" aria-hidden="true" />
              <span>没有匹配的商品</span>
            </div>
          </div>
        </aside>

        <template v-if="selectedProduct">
          <section class="image-workspace glass-panel">
            <div class="section-heading">
              <div>
                <span class="eyebrow">主图</span>
                <h2>裁切与预览</h2>
              </div>
              <span class="ratio-badge">4:3</span>
            </div>

            <div class="image-preview" :class="{ empty: !selectedProduct.image }">
              <img
                v-if="selectedProduct.image"
                :src="resolveImage(selectedProduct.image)"
                :alt="selectedProduct.title || '商品图片预览'"
              />
              <div v-else class="preview-placeholder">
                <ImageIcon :size="34" aria-hidden="true" />
                <span>上传图片后在这里预览</span>
              </div>
              <div v-if="isUploading" class="upload-overlay">
                <LoaderCircle :size="24" class="spinning" aria-hidden="true" />
                <span>正在上传图片</span>
              </div>
            </div>

            <div class="image-actions">
              <button
                type="button"
                class="primary-button upload-button"
                :disabled="isUploading"
                @click="openCropPicker"
              >
                <Crop :size="17" aria-hidden="true" /> 裁切上传
              </button>
              <button
                type="button"
                class="secondary-button"
                :disabled="isUploading"
                @click="openDirectUpload"
              >
                <Upload :size="16" aria-hidden="true" /> 直接上传
              </button>
              <input
                ref="cropInputRef"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style="display: none"
                @change="handleCropFileSelect"
              />
              <input
                ref="directInputRef"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style="display: none"
                @change="handleDirectFileSelect"
              />
            </div>
            <div v-if="selectedProduct.image" class="image-actions-secondary">
              <button
                type="button"
                class="text-button"
                :disabled="isUploading"
                @click="recropImage"
              >
                <Crop :size="14" aria-hidden="true" /> 重新裁切
              </button>
              <button
                type="button"
                class="text-button is-danger"
                :disabled="isUploading"
                @click="clearImage"
              >
                <Trash2 :size="14" aria-hidden="true" /> 移除图片
              </button>
            </div>

            <label class="url-field">
              <span>图片链接</span>
              <input
                v-model.trim="selectedProduct.image"
                type="url"
                placeholder="https://"
                @input="markDirty(selectedProduct.id)"
              />
            </label>

            <div class="store-card-preview">
              <span class="eyebrow">商城卡片预览</span>
              <div class="preview-card">
                <div class="preview-card-media">
                  <img
                    v-if="selectedProduct.image"
                    :src="resolveImage(selectedProduct.image)"
                    :alt="selectedProduct.title"
                  />
                  <ImageIcon v-else :size="24" aria-hidden="true" />
                </div>
                <strong>{{ selectedProduct.title || '商品名称' }}</strong>
                <span>{{ displayPoints(selectedProduct) }}</span>
              </div>
            </div>
          </section>

          <section class="editor-panel glass-panel">
            <div class="section-heading">
              <div>
                <span class="eyebrow">商品信息</span>
                <h2>{{ selectedProduct.title || '新商品' }}</h2>
              </div>
              <button
                type="button"
                class="danger-icon-button"
                title="删除商品"
                :disabled="isSaving"
                @click="deleteProduct(selectedProduct.id)"
              >
                <Trash2 :size="18" aria-hidden="true" />
              </button>
            </div>

            <div class="status-settings">
              <label class="toggle-row">
                <span><strong>商城展示</strong><small>关闭后商品不会出现在商城</small></span>
                <input
                  v-model="selectedProduct.is_active"
                  type="checkbox"
                  @change="markDirty(selectedProduct.id)"
                />
                <i aria-hidden="true"></i>
              </label>
              <label class="toggle-row">
                <span
                  ><strong>允许购买</strong
                  ><small>关闭后保留价格，但用户无法加入购物袋</small></span
                >
                <input
                  v-model="selectedProduct.is_purchasable"
                  type="checkbox"
                  @change="markDirty(selectedProduct.id)"
                />
                <i aria-hidden="true"></i>
              </label>
            </div>

            <div class="form-grid">
              <label class="field field-wide">
                <span>商品名称</span>
                <input
                  v-model="selectedProduct.title"
                  maxlength="60"
                  placeholder="输入商品名称"
                  @input="markDirty(selectedProduct.id)"
                />
              </label>
              <label class="field field-wide">
                <span>分类</span>
                <select v-model="selectedProduct.category" @change="markDirty(selectedProduct.id)">
                  <option
                    v-for="option in categoryOptions"
                    :key="option.value"
                    :value="option.value"
                  >
                    {{ option.label }}
                  </option>
                </select>
              </label>
              <label class="field">
                <span>积分价格</span>
                <input
                  v-model.number="selectedProduct.points_cost"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  @input="markDirty(selectedProduct.id)"
                />
              </label>
              <label class="field">
                <span>支付方式</span>
                <select
                  v-model="selectedProduct.payment_mode"
                  @change="markDirty(selectedProduct.id)"
                >
                  <option value="points_only">纯积分</option>
                  <option value="rmb_only">纯现金</option>
                  <option value="combined">积分+现金</option>
                </select>
              </label>
              <label class="field" v-if="selectedProduct.payment_mode !== 'points_only'">
                <span>现金价格 (分)</span>
                <input
                  v-model.number="selectedProduct.rmb_price"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  placeholder="单位：分"
                  @input="markDirty(selectedProduct.id)"
                />
              </label>
              <label class="field">
                <span>库存</span>
                <input
                  v-model.number="selectedProduct.stock"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  @input="markDirty(selectedProduct.id)"
                />
              </label>
              <label class="field field-wide">
                <span>商品描述</span>
                <textarea
                  v-model="selectedProduct.description"
                  rows="4"
                  placeholder="输入商品介绍"
                  @input="markDirty(selectedProduct.id)"
                ></textarea>
              </label>
            </div>

            <div class="spec-section">
              <div class="spec-heading">
                <span>可选规格</span>
                <button type="button" class="text-button" @click="addSpec">
                  <Plus :size="15" aria-hidden="true" /> 添加
                </button>
              </div>
              <!-- 一栏搞定（2026-11-11）：原先是「显示名称 + 内部值」两个输入框，
                   运营几乎必然填错 —— 线上真实数据里既有把「配色」重复填三遍导致
                   前台三个按钮全叫「配色」，也有名称填对、值多加「外观」二字的。
                   现在只需要填「用户看到并选中的那个词」，落库时 label/value 双写同值
                   （下游加购去重与订单快照仍读 value，不用改）。 -->
              <div v-if="selectedProduct.specifications.length" class="spec-list">
                <div
                  v-for="(spec, index) in selectedProduct.specifications"
                  :key="index"
                  class="spec-row"
                >
                  <input
                    :value="spec.label"
                    :placeholder="index === 0 ? '有什么可选，如 红' : '下一个可选值'"
                    :aria-label="`第 ${index + 1} 个可选规格`"
                    :maxlength="SPEC_NAME_MAX_LENGTH"
                    @input="updateSpecName(spec, $event.target.value)"
                    @paste="handleSpecPaste($event, index)"
                    @keydown.enter.prevent="addSpec"
                  />
                  <button
                    type="button"
                    class="spec-remove"
                    title="移除这个可选值"
                    @click="removeSpec(index)"
                  >
                    <X :size="16" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <p v-else class="spec-empty">
                没有规格时，购买会使用默认规格。多个可选值（如 红 / 黄 / 蓝）就在这里逐个填，
                也可以直接粘贴「红,黄,蓝」。
              </p>
            </div>

            <footer class="editor-footer">
              <span>{{ isDirty(selectedProduct.id) ? '有未保存的修改' : '所有修改已保存' }}</span>
              <button
                type="button"
                class="primary-button"
                :disabled="isSaving || !isDirty(selectedProduct.id)"
                @click="saveProduct(selectedProduct.id)"
              >
                <Save :size="17" aria-hidden="true" /> 保存商品
              </button>
            </footer>
          </section>
        </template>

        <section v-else-if="!loadError" class="selection-empty glass-panel">
          <PackageSearch :size="36" aria-hidden="true" />
          <h2>选择一个商品开始编辑</h2>
          <button type="button" class="primary-button" @click="startNewProduct">
            <Plus :size="17" aria-hidden="true" /> 新建商品
          </button>
        </section>
      </main>

      <AvatarCropModal
        v-model:visible="cropVisible"
        :image-src="cropSource"
        :loading="isUploading"
        title="裁切商品主图"
        hint="拖动和缩放图片，保留商品主体"
        sub-hint="裁切结果会按商城 4:3 比例显示"
        :aspect-ratio="4 / 3"
        shape="rectangle"
        output-type="image/webp"
        :output-quality="0.92"
        @confirm="handleCropConfirm"
        @cancel="releaseCropSource"
      />
    </div>
  </AdminConsoleShell>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { bohtoast } from '@/components/ui/boh-toast-controller.js';
import {
  Crop,
  Image as ImageIcon,
  LoaderCircle,
  PackageSearch,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next';
import AdminConsoleShell from '@/views/DataManagement/components/AdminConsoleShell.vue';
import AvatarCropModal from '@/components/AvatarCropModal.vue';
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';
import { useAuthStore } from '@/stores/auth';
import { getImageUrl } from '@/utils/asset-helper.js';
import {
  uploadImageToCloudinary,
  isCloudinaryNoteUploadConfigured,
} from '@/utils/cloudinary-client.js';
import { logger } from '@/utils/logger.js';
import { supabase } from '@/utils/supabase-client';
import {
  invalidateProductsCache,
  PRODUCT_CATEGORY_OPTIONS,
} from '@/views/DataManagement/config.js';
import { useProductsStore } from '@/stores/products';
import {
  SPEC_NAME_MAX_LENGTH,
  SPEC_MAX_ROWS,
  normalizeProductSpecs,
  parseSpecInput,
  toSpecRecords,
  validateSpecNames,
} from '@/utils/product-specs.js';

const productsStore = useProductsStore();
const authStore = useAuthStore();
const dialog = useConfirmDialog();
const products = ref([]);
const drafts = reactive({});
const dirtyIds = reactive(new Set());
const selectedId = ref(null);
const searchQuery = ref('');
const categoryFilter = ref('all');
const statusFilter = ref('all');
const isLoading = ref(false);
const loadError = ref(false);
const saveSummary = ref('');
const saveFailures = ref([]);
const saveFailedCount = computed(() => saveFailures.value.length);
const isSaving = ref(false);
const isUploading = ref(false);
const cropInputRef = ref(null);
const directInputRef = ref(null);
const cropVisible = ref(false);
const cropSource = ref('');
let tempCounter = 0;

const categoryOptions = PRODUCT_CATEGORY_OPTIONS;
const parseId = (value) => {
  const id = Number(typeof value === 'object' && value !== null ? value.id : value);
  return Number.isFinite(id) ? id : 0;
};
const normalizeSpecs = (value) => normalizeProductSpecs(value);
const cloneProduct = (product) => ({
  ...product,
  id: parseId(product),
  title: String(product.title || ''),
  category: String(product.category || categoryOptions[0]?.value || ''),
  description: String(product.description || ''),
  payment_mode: String(product.payment_mode || 'points_only'),
  points_cost: Math.max(0, Math.round(Number(product.points_cost) || 0)),
  rmb_price:
    product.rmb_price != null ? Math.max(0, Math.round(Number(product.rmb_price) || 0)) : null,
  stock: Math.max(0, Math.round(Number(product.stock) || 0)),
  image: String(product.image || ''),
  specifications: normalizeSpecs(product.specifications),
  is_active: product.is_active !== false,
  is_purchasable: product.is_purchasable !== false,
});

const dirtyCount = computed(() => dirtyIds.size);
const selectedProduct = computed(() =>
  selectedId.value === null ? null : drafts[selectedId.value] || null,
);
const visibleProducts = computed(() => {
  const saved = products.value.map((item) => drafts[item.id] || item);
  const unsaved = Object.values(drafts).filter((item) => item.id < 0);
  return [...unsaved, ...saved];
});
const filteredProducts = computed(() => {
  const query = searchQuery.value.toLocaleLowerCase();
  return visibleProducts.value.filter((product) => {
    const matchesQuery =
      !query ||
      `${product.title} ${product.category} ${product.description}`
        .toLocaleLowerCase()
        .includes(query);
    const matchesCategory =
      categoryFilter.value === 'all' || product.category === categoryFilter.value;
    const matchesStatus =
      statusFilter.value === 'all' ||
      (statusFilter.value === 'active' && product.is_active) ||
      (statusFilter.value === 'hidden' && !product.is_active) ||
      (statusFilter.value === 'unavailable' && !product.is_purchasable);
    return matchesQuery && matchesCategory && matchesStatus;
  });
});

const resolveImage = (path) =>
  path?.startsWith('blob:') ? path : getImageUrl(path, { silent: true });
const isDirty = (id) => dirtyIds.has(parseId(id));
const markDirty = (id) => dirtyIds.add(parseId(id));
const displayPoints = (product) => {
  if (product?.is_purchasable === false) return '不可购买';
  const mode = String(product?.payment_mode || 'points_only');
  const pts =
    Number.isFinite(Number(product?.points_cost)) && Number(product?.points_cost) > 0
      ? `${Math.round(Number(product.points_cost))} 积分`
      : '';
  const rmb =
    Number.isFinite(Number(product?.rmb_price)) && Number(product?.rmb_price) > 0
      ? `¥${(Number(product.rmb_price) / 100).toFixed(2)}`
      : '';
  if (mode === 'combined') return [pts, rmb].filter(Boolean).join(' + ') || '—';
  return pts || rmb || '—';
};
const productStatus = (product) => {
  if (!product.is_active) return { label: '隐藏', tone: 'muted' };
  if (!product.is_purchasable) return { label: '不可购买', tone: 'warning' };
  if (Number(product.stock) <= 0) return { label: '缺货', tone: 'warning' };
  return { label: '销售中', tone: 'success' };
};

function showToast(message) {
  // plans/045 阶段 1：走全站 BohToast 通道（boh-toast-controller 单例）
  bohtoast.show('info', message);
}
function selectProduct(product) {
  const id = parseId(product);
  if (!drafts[id]) drafts[id] = cloneProduct(product);
  selectedId.value = id;
}
function startNewProduct() {
  tempCounter -= 1;
  const product = cloneProduct({
    id: tempCounter,
    category: categoryOptions[0]?.value,
    title: '',
    description: '',
    payment_mode: 'points_only',
    points_cost: 0,
    rmb_price: null,
    stock: 0,
    image: '',
    specifications: [],
    is_active: true,
    is_purchasable: false,
  });
  drafts[tempCounter] = product;
  dirtyIds.add(tempCounter);
  selectedId.value = tempCounter;
}
function addSpec() {
  const list = selectedProduct.value?.specifications;
  if (!list || list.length >= SPEC_MAX_ROWS) return;
  list.push({ label: '', value: '' });
  markDirty(selectedId.value);
}

/* 单栏输入：label 就是用户看到并选中的那个词，value 双写成同一串 ——
   `stores/bag.ts` 用 value 做购物袋同一商品不同规格的行去重，下单 RPC 快照也存它。 */
function updateSpecName(spec, nextValue) {
  spec.label = String(nextValue ?? '');
  spec.value = spec.label;
  markDirty(selectedId.value);
}

/* 粘贴「红,黄,蓝」直接拆成三行：运营最自然的输入方式，别逼他们一次只贴一个词。
   单个词不拦截，走浏览器默认粘贴（保留光标位置等原生行为）。 */
function handleSpecPaste(event, index) {
  const text = event.clipboardData?.getData('text') || '';
  const names = parseSpecInput(text);
  if (names.length < 2) return;
  event.preventDefault();
  const list = selectedProduct.value?.specifications || [];
  const head = list.slice(0, index);
  const tail = list.slice(index + 1);
  const inserted = toSpecRecords(names);
  // 空行在这里顺手清掉：粘贴是在「正在编辑的那一行」上做的，那一行多半是空的
  const merged = [...head, ...inserted, ...tail].filter((item) => item.label || item.value);
  selectedProduct.value.specifications = merged.slice(0, SPEC_MAX_ROWS);
  markDirty(selectedId.value);
}

function removeSpec(index) {
  selectedProduct.value.specifications.splice(index, 1);
  markDirty(selectedId.value);
}
function clearImage() {
  if (selectedProduct.value.image.startsWith('blob:'))
    URL.revokeObjectURL(selectedProduct.value.image);
  selectedProduct.value.image = '';
  markDirty(selectedId.value);
}
function releaseCropSource() {
  if (cropSource.value.startsWith('blob:')) URL.revokeObjectURL(cropSource.value);
  cropSource.value = '';
}
function handleCropFileSelect(event) {
  const file = event.target?.files?.[0];
  event.target.value = '';
  if (!file) return;
  if (!String(file.type).startsWith('image/')) return showToast('请选择图片文件');
  releaseCropSource();
  cropSource.value = URL.createObjectURL(file);
  cropVisible.value = true;
}
function openCropPicker() {
  cropInputRef.value?.click();
}
function openDirectUpload() {
  directInputRef.value?.click();
}

// 直接上传原图（不走裁切）
async function handleDirectFileSelect(event) {
  const file = event.target?.files?.[0];
  event.target.value = '';
  if (!file) return;
  if (!String(file.type).startsWith('image/')) return showToast('请选择图片文件');

  if (!isCloudinaryNoteUploadConfigured()) return showToast('请先配置 Cloudinary 上传');
  const previousImage = selectedProduct.value.image;
  isUploading.value = true;
  try {
    const uploaded = await uploadImageToCloudinary(file, {
      folder: 'boh-cloud-plus/admin-shop-console',
      pendingSource: 'shop-console',
      // 装修台素材上传即投产，直接认领，避免永久停留在未归属状态
      claimPendingUpload: true,
    });
    if (!uploaded.url) throw new Error('上传成功但未返回图片地址');
    selectedProduct.value.image = uploaded.url;
    markDirty(selectedId.value);
    showToast('原图已上传，保存商品后生效');
  } catch (error) {
    if (selectedProduct.value) selectedProduct.value.image = previousImage;
    logger.error('shop-console', '商品图片上传失败', error);
    showToast(`图片上传失败：${error?.message || '未知错误'}`);
  } finally {
    isUploading.value = false;
  }
}

// 对已上传图片重新裁切
async function recropImage() {
  if (!selectedProduct.value?.image || isUploading.value) return;
  const imageUrl = resolveImage(selectedProduct.value.image);

  // 尝试把已有图片转成 blob 用于裁切
  releaseCropSource();
  try {
    const resp = await fetch(imageUrl);
    if (!resp.ok) throw new Error('图片加载失败');
    const blob = await resp.blob();
    if (!String(blob.type).startsWith('image/')) throw new Error('不是有效的图片');
    cropSource.value = URL.createObjectURL(blob);
    cropVisible.value = true;
  } catch {
    // fetch 可能被 CORS 拦截，fallback 直接用 url
    cropSource.value = imageUrl;
    cropVisible.value = true;
  }
}
async function handleCropConfirm(blob) {
  if (!selectedProduct.value || isUploading.value) return;
  let localPreview = '';
  const previousImage = selectedProduct.value.image;
  try {
    if (!isCloudinaryNoteUploadConfigured()) throw new Error('请先配置 Cloudinary 上传');
    isUploading.value = true;
    localPreview = URL.createObjectURL(blob);
    selectedProduct.value.image = localPreview;
    markDirty(selectedId.value);
    const file = new File([blob], `shop-product-${Date.now()}.webp`, { type: 'image/webp' });
    const uploaded = await uploadImageToCloudinary(file, {
      folder: 'boh-cloud-plus/admin-shop-console',
      pendingSource: 'shop-console',
      // 装修台素材上传即投产，直接认领，避免永久停留在未归属状态
      claimPendingUpload: true,
    });
    if (!uploaded.url) throw new Error('上传成功但未返回图片地址');
    selectedProduct.value.image = uploaded.url;
    URL.revokeObjectURL(localPreview);
    localPreview = '';
    cropVisible.value = false;
    releaseCropSource();
    showToast('裁切图已上传，保存商品后生效');
  } catch (error) {
    if (selectedProduct.value?.image === localPreview) selectedProduct.value.image = previousImage;
    if (localPreview) URL.revokeObjectURL(localPreview);
    localPreview = '';
    logger.error('shop-console', '商品图片上传失败', error);
    showToast(`图片上传失败：${error?.message || '未知错误'}`);
  } finally {
    if (localPreview && selectedProduct.value?.image !== localPreview)
      URL.revokeObjectURL(localPreview);
    isUploading.value = false;
  }
}

function validateDraft(draft) {
  if (!String(draft.title || '').trim()) return '商品名称不能为空';
  if (!String(draft.category || '').trim()) return '请选择商品分类';
  const mode = String(draft.payment_mode || 'points_only');
  if (mode === 'points_only' || mode === 'combined') {
    if (!Number.isFinite(Number(draft.points_cost)) || Number(draft.points_cost) < 0)
      return '积分价格不能小于 0';
  }
  if (mode === 'rmb_only' || mode === 'combined') {
    if (!Number.isFinite(Number(draft.rmb_price)) || Number(draft.rmb_price) <= 0)
      return '现金价格必须大于 0';
  }
  if (!Number.isFinite(Number(draft.stock)) || Number(draft.stock) < 0) return '库存不能小于 0';
  /* DB 侧两条价格约束（2026081102 迁移）：0 价 + 「允许购买」会被 check constraint 拒掉。
     在这里拦一道，运营看到的是中文原因，而不是 PostgREST 的英文约束名。 */
  if (draft.is_purchasable !== false) {
    if (mode === 'points_only' && Number(draft.points_cost) <= 0)
      return '积分定价为 0 时不能勾选「允许购买」：请填写积分价，或关闭「允许购买」';
    if (mode === 'rmb_only' && Number(draft.rmb_price) <= 0)
      return 'RMB 定价为 0 时不能勾选「允许购买」：请填写 RMB 价格，或关闭「允许购买」';
  }
  /* 规格校验（2026-11-11）：旧实现是 `.filter(label && value)` 静默丢掉半填的行 ——
     运营填了一个值没填第二个框，保存后规格凭空消失且没有任何提示。现在只有一个框，
     要么是重复、要么是超长，都由 validateSpecNames 给中文原因。 */
  const specError = validateSpecNames(collectSpecNames(draft.specifications));
  if (specError) return specError;
  return '';
}

/** 把草稿里的规格行收成「选项名数组」（空行忽略）
 *
 *  刻意**不经过 normalizeSpecs**：那个函数会去重，而这里必须保留重复 ——
 *  否则运营手填两个一样的值，校验发现不了，保存后静默少一个选项。 */
const collectSpecNames = (specifications) =>
  (Array.isArray(specifications) ? specifications : [])
    .map((item) => String(item?.label ?? item?.value ?? '').trim())
    .filter(Boolean);
const buildPayload = (draft) => {
  const mode = String(draft.payment_mode || 'points_only');
  const base = {
    title: String(draft.title || '').trim(),
    category: String(draft.category || '').trim(),
    description: String(draft.description || '').trim(),
    payment_mode: mode,
    points_cost: Math.max(0, Math.round(Number(draft.points_cost) || 0)),
    rmb_price:
      mode === 'rmb_only' || mode === 'combined'
        ? Math.max(1, Math.round(Number(draft.rmb_price) || 0))
        : null,
    stock: Math.max(0, Math.round(Number(draft.stock) || 0)),
    image: String(draft.image || '').trim(),
    specifications: toSpecRecords(collectSpecNames(draft.specifications)),
    is_active: draft.is_active !== false,
    is_purchasable: draft.is_purchasable !== false,
  };
  return base;
};
async function persistDraft(id) {
  const draft = drafts[id];
  if (!draft) return { ok: false, message: '商品草稿不存在' };
  const validationError = validateDraft(draft);
  if (validationError) return { ok: false, message: validationError };
  if (!authStore.isAdmin) return { ok: false, message: '仅管理员可保存商品' };
  const payload = buildPayload(draft);
  if (id < 0) {
    const { data, error } = await supabase.from('products').insert(payload).select('*').single();
    if (error) throw error;
    const newId = parseId(data);
    if (!newId) throw new Error('新增商品后未返回 ID');
    dirtyIds.delete(id);
    return { ok: true, id: newId };
  }
  const { error } = await supabase.from('products').update(payload).eq('id', id);
  if (error) throw error;
  dirtyIds.delete(id);
  return { ok: true, id };
}
async function saveProduct(id) {
  if (isSaving.value) return;
  isSaving.value = true;
  try {
    const result = await persistDraft(parseId(id));
    if (!result.ok) return showToast(result.message);
    invalidateProductsCache();
    productsStore.bumpCacheVersion();
    await loadProducts(result.id);
    showToast('商品已保存，商城数据已刷新');
  } catch (error) {
    logger.error('shop-console', '保存商品失败', error);
    showToast(`保存失败：${error?.message || '未知错误'}`);
  } finally {
    isSaving.value = false;
  }
}
/**
 * 批量保存后「只刷新成功项」：从库里取回已保存的若干行，就地更新 products 与 drafts。
 *
 * 为什么不直接 loadProducts()：那个函数会清空 drafts / dirtyIds，把**保存失败**的
 * 未保存草稿一起抹掉 —— 用户改了一半、部分失败、再被静默丢弃，比不刷新更糟。
 * 这里只迁移成功项（含新建商品的临时 id → 真实 id），失败草稿原样留在 dirtyIds 里可重试。
 */
async function refreshSavedProducts(savedPairs) {
  const realIds = savedPairs.map((pair) => pair.to).filter((id) => id > 0);
  if (!realIds.length) return;
  try {
    const { data, error } = await supabase.from('products').select('*').in('id', realIds);
    if (error) {
      logger.warn('shop-console', '批量保存后刷新成功项失败', error);
      return;
    }
    const byId = new Map((data || []).map((row) => [parseId(row), cloneProduct(row)]));
    for (const { from, to } of savedPairs) {
      if (to <= 0) continue;
      const fresh = byId.get(to);
      if (from !== to) delete drafts[from]; // 新建成功的临时草稿迁移到真实 id
      if (fresh) {
        drafts[to] = fresh;
        const index = products.value.findIndex((item) => item.id === to);
        if (index >= 0) products.value[index] = fresh;
        else products.value.push(fresh);
      }
      if (selectedId.value === from) selectedId.value = to;
    }
  } catch (error) {
    logger.warn('shop-console', '批量保存后刷新成功项异常', error);
  }
}

async function saveAll() {
  if (isSaving.value || !dirtyIds.size) return;
  isSaving.value = true;
  saveSummary.value = '';
  saveFailures.value = [];
  const savedPairs = [];
  const failures = [];
  try {
    for (const id of [...dirtyIds]) {
      try {
        const result = await persistDraft(id);
        if (!result.ok) throw new Error(result.message);
        savedPairs.push({ from: id, to: result.id });
      } catch (error) {
        failures.push({
          id,
          name: drafts[id]?.title || `商品 #${id}`,
          message: error?.message || '未知错误',
        });
      }
    }
    const savedCount = savedPairs.length;
    saveFailures.value = failures;
    saveSummary.value = failures.length
      ? `成功 ${savedCount} / 失败 ${failures.length}；失败项：${failures.map((item) => item.name).join('、')}`
      : `成功 ${savedCount} / 失败 0`;
    /* 只要有成功项就失效缓存并刷新成功项（失败项保留为未保存草稿，可重试）。
       全部失败时不刷新，避免无谓地覆盖现场。 */
    if (savedCount > 0) {
      invalidateProductsCache();
      productsStore.bumpCacheVersion();
      await refreshSavedProducts(savedPairs);
    }
  } finally {
    // 无论成功、部分失败还是抛错，都要复位保存位 —— 否则「保存全部」按钮永久停在「保存中」。
    isSaving.value = false;
  }
  showToast(saveSummary.value);
}
async function deleteProduct(id) {
  const product = drafts[parseId(id)];
  if (!product) return;
  const confirmed = await dialog
    .confirm({
      title: '删除商品',
      message: `确定删除「${product.title || '未命名商品'}」吗？此操作会立即从商城移除。`,
      tone: 'danger',
    })
    .catch(() => false);
  if (!confirmed) return;
  if (!authStore.isAdmin) return showToast('仅管理员可删除商品');
  try {
    isSaving.value = true;
    if (product.id > 0) {
      const { error } = await supabase.from('products').delete().eq('id', product.id);
      if (error) throw error;
    }
    delete drafts[product.id];
    dirtyIds.delete(product.id);
    selectedId.value = null;
    invalidateProductsCache();
    productsStore.bumpCacheVersion();
    await loadProducts();
    showToast('商品已删除');
  } catch (error) {
    logger.error('shop-console', '删除商品失败', error);
    showToast(`删除失败：${error?.message || '未知错误'}`);
  } finally {
    isSaving.value = false;
  }
}
async function loadProducts(preferredId = selectedId.value) {
  isLoading.value = true;
  loadError.value = false;
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('id', { ascending: true });
    if (error) throw error;
    Object.keys(drafts).forEach((key) => delete drafts[key]);
    dirtyIds.clear();
    products.value = (data || []).map(cloneProduct);
    products.value.forEach((product) => {
      drafts[product.id] = cloneProduct(product);
    });
    const preferred = products.value.find((product) => product.id === Number(preferredId));
    selectedId.value = (preferred || products.value[0])?.id ?? null;
  } catch (error) {
    logger.error('shop-console', '加载商品失败', error);
    loadError.value = true;
    showToast('加载商品失败，请检查数据库连接');
  } finally {
    isLoading.value = false;
  }
}

onMounted(() => loadProducts());
onBeforeUnmount(() => {
  releaseCropSource();
  if (selectedProduct.value?.image?.startsWith('blob:'))
    URL.revokeObjectURL(selectedProduct.value.image);
});
</script>

<style scoped src="./style.css"></style>
