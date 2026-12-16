<template>
  <Teleport to="body">
    <Transition name="imgedit-fade">
      <div
        v-if="visible"
        class="imgedit-overlay"
        role="dialog"
        aria-modal="true"
        :aria-label="view === 'confirm' ? '确认所选图片' : '编辑图片'"
      >
        <!-- ══ 确认页（流法 C）：选完图先横滑过一遍，确认才回填网格并启动管线 ══ -->
        <section v-if="view === 'confirm'" class="imgedit-card is-confirm">
          <header class="imgedit-head">
            <button type="button" class="imgedit-pill" @click="emit('close')">取消</button>
            <span class="imgedit-title">确认图片</span>
            <button
              type="button"
              class="imgedit-pill is-primary"
              :disabled="isBusy || !entries.length"
              @click="handleConfirmAll"
            >
              全部确认{{ entries.length ? `（${entries.length}）` : '' }}
            </button>
          </header>

          <div ref="swipeRef" class="imgedit-swipe" @scroll.passive="syncActiveIndex">
            <figure v-for="(entry, index) in entries" :key="entry.id" class="imgedit-slide">
              <img :src="entry.previewUrl" :alt="`第 ${index + 1} 张待确认图片`" decoding="async" />
              <figcaption v-if="entry.edited" class="imgedit-slide-tag">已编辑</figcaption>
            </figure>
            <p v-if="!entries.length" class="imgedit-empty">没有待确认的图片</p>
          </div>

          <footer class="imgedit-confirm-foot">
            <!-- 左右翻页按钮：显式的「下一张」入口。横滑仍然可用，但不再依赖它 ——
                 从首张向右滑会撞到浏览器/iOS 的边缘返回手势，把整个编辑器带走。 -->
            <div class="imgedit-pager">
              <button
                v-if="entries.length > 1"
                type="button"
                class="imgedit-page-btn"
                :disabled="activeIndex <= 0"
                aria-label="上一张"
                @click="goToSlide(activeIndex - 1)"
              >
                <ChevronLeft :size="18" :stroke-width="2.2" aria-hidden="true" />
              </button>
              <div class="imgedit-dots">
                <button
                  v-for="(entry, index) in entries"
                  :key="entry.id"
                  type="button"
                  class="imgedit-dot"
                  :class="{ 'is-on': index === activeIndex }"
                  :aria-label="`查看第 ${index + 1} 张`"
                  @click="goToSlide(index)"
                ></button>
              </div>
              <button
                v-if="entries.length > 1"
                type="button"
                class="imgedit-page-btn"
                :disabled="activeIndex >= entries.length - 1"
                aria-label="下一张"
                @click="goToSlide(activeIndex + 1)"
              >
                <ChevronRight :size="18" :stroke-width="2.2" aria-hidden="true" />
              </button>
            </div>
            <div class="imgedit-actionbar">
              <button
                type="button"
                class="imgedit-action"
                :disabled="isBusy || !activeEntry"
                @click="activeEntry && openEditor(activeEntry)"
              >
                编辑本张
              </button>
              <button
                type="button"
                class="imgedit-action is-danger"
                :disabled="isBusy || !activeEntry"
                @click="activeEntry && removeEntry(activeEntry)"
              >
                移除
              </button>
            </div>
          </footer>
        </section>

        <!-- ══ 编辑器：分层非破坏编辑（裁切 / 旋转 / 滤镜 / 贴纸） ══ -->
        <section
          v-else
          class="imgedit-card is-editor"
          :class="{ 'has-sheet': activeTool !== 'crop' }"
        >
          <header class="imgedit-head">
            <button type="button" class="imgedit-pill" @click="handleEditorCancel">
              {{ mode === 'confirm' ? '返回' : '取消' }}
            </button>
            <span class="imgedit-title">编辑图片</span>
            <button
              type="button"
              class="imgedit-pill is-primary"
              :disabled="isBusy || isLoadingEditor || Boolean(editorError)"
              @click="handleEditorDone"
            >
              {{ isExporting ? '处理中…' : '完成' }}
            </button>
          </header>

          <div ref="stageRef" class="imgedit-stage">
            <!-- 裁切工具：cropper 负责框选，调色只作用在它的图片元素上（遮罩不染色），
                 胶片物理层另起一层盖在照片矩形上 -->
            <div
              v-if="activeTool === 'crop'"
              class="imgedit-crop-layer"
              :style="[photoBoxStyle, { '--imgedit-grade': currentFilterCss }]"
            >
              <Cropper
                v-if="editor.previewUrl"
                ref="cropperRef"
                class="imgedit-cropper"
                :src="editor.previewUrl"
                :stencil-props="{ aspectRatio: null }"
                :default-size="fullImageDefaultSize"
                :default-position="fullImageDefaultPosition"
              />
              <ImageEditorFilmFx
                v-if="editor.previewUrl"
                :look="currentFilterLook"
                :src="editor.previewUrl"
                :box-width="photoBox.width"
              />
            </div>

            <!-- 非裁切工具：照片满铺在「照片矩形」里，胶片层与贴纸层都按同一矩形定位 -->
            <template v-else-if="editor.previewUrl">
              <div class="imgedit-photo-frame" :style="photoBoxStyle">
                <img
                  ref="photoImgRef"
                  class="imgedit-photo"
                  :src="editor.previewUrl"
                  :style="{ filter: currentFilterCss }"
                  alt="正在编辑的图片"
                  decoding="async"
                  @load="syncPhotoBox"
                />
                <ImageEditorFilmFx
                  :look="currentFilterLook"
                  :src="editor.previewUrl"
                  :box-width="photoBox.width"
                />
              </div>
              <!-- 贴纸常驻 DOM 浮层（不再烘焙进预览位图）：这样胶片滤镜只作用于照片，
                   贴纸不会被一起调色 —— 与导出「先胶片层、后贴纸」的顺序一致 -->
              <div
                v-if="liveStickers.length"
                class="imgedit-sticker-layer"
                :class="{ 'is-editable': activeTool === 'sticker' }"
                :style="photoBoxStyle"
              >
                <div
                  v-for="sticker in liveStickers"
                  :key="sticker.id"
                  class="imgedit-sticker"
                  :class="{ 'is-active': sticker.id === selectedStickerId }"
                  :style="stickerStyle(sticker)"
                  @pointerdown="beginStickerDrag($event, sticker)"
                >
                  <img :src="sticker.asset" alt="" aria-hidden="true" draggable="false" />
                  <button
                    v-if="activeTool === 'sticker'"
                    type="button"
                    class="imgedit-sticker-del"
                    aria-label="删除这枚贴纸"
                    @pointerdown.stop
                    @click.stop="removeSticker(sticker)"
                  >
                    ×
                  </button>
                  <span
                    v-if="activeTool === 'sticker'"
                    class="imgedit-sticker-handle"
                    aria-hidden="true"
                    @pointerdown.stop="beginStickerResize($event, sticker)"
                  ></span>
                </div>
              </div>
            </template>

            <div v-if="isLoadingEditor" class="imgedit-stage-note">正在载入图片…</div>
            <div v-else-if="editorError" class="imgedit-stage-note is-error">{{ editorError }}</div>
          </div>

          <!-- 工具面板：随选中的工具切换（玻璃 sheet，和发帖器的弹出层同一材质） -->
          <div v-if="activeTool === 'rotate'" class="imgedit-sheet">
            <div class="imgedit-sheet-row">
              <button
                type="button"
                class="imgedit-sheet-btn"
                :disabled="toolBusy"
                @click="handleRotate('ccw')"
              >
                左转 90°
              </button>
              <button
                type="button"
                class="imgedit-sheet-btn"
                :disabled="toolBusy"
                @click="handleRotate('cw')"
              >
                右转 90°
              </button>
              <button
                type="button"
                class="imgedit-sheet-btn"
                :disabled="toolBusy"
                @click="handleFlip"
              >
                水平翻转
              </button>
            </div>
          </div>

          <div v-else-if="activeTool === 'filter'" class="imgedit-sheet">
            <div class="imgedit-chips" role="radiogroup" aria-label="滤镜">
              <button
                v-for="preset in filters"
                :key="preset.id"
                type="button"
                class="imgedit-chip"
                :class="{ 'is-on': preset.id === currentFilterId }"
                role="radio"
                :aria-checked="preset.id === currentFilterId"
                @click="applyFilter(preset.id)"
              >
                <img
                  v-if="chipThumbUrl"
                  class="imgedit-chip-thumb"
                  :src="chipThumbUrl"
                  :style="{ filter: filterStringOf(preset.id) }"
                  alt=""
                  aria-hidden="true"
                />
                <span
                  v-else
                  class="imgedit-chip-thumb"
                  :style="{ background: preset.swatch }"
                ></span>
                <span class="imgedit-chip-label">{{ preset.label }}</span>
              </button>
            </div>
            <!-- 强度：胶片档位本身很浓，不给自己调就只剩「全都要」这一个选择 -->
            <div v-if="currentFilterId !== 'none'" class="imgedit-strength">
              <span class="imgedit-strength-label">强度</span>
              <!-- 官方液态玻璃滑杆（?glass=0 / 未加载时由壳回退原生 range）。
                   `@input` 不是壳声明的 emit，会作为原生监听落到根节点上：
                   官方滑杆内部 range 的原生 input（键盘 / 无障碍调整）也能实时预览。 -->
              <GlassRangeSlider
                class="imgedit-strength-range"
                :model-value="filterStrength"
                :min="0"
                :max="100"
                :step="1"
                aria-label="滤镜强度"
                size="md"
                :show-value="false"
                :show-label="false"
                @update:model-value="previewFilterStrength"
                @change="scheduleFilterStrengthCommit"
                @input="previewFilterStrength"
              />
              <span class="imgedit-strength-value">{{ filterStrength }}%</span>
            </div>

            <!-- 微调：默认收起。强度是「一眼就要」的，微调是「想再狠一点」才展开的，
                 常驻会把竖屏的舞台挤掉一半高度 -->
            <div v-if="currentFilterId !== 'none'" class="imgedit-tune">
              <button
                type="button"
                class="imgedit-tune-toggle"
                :class="{ 'is-open': showTune, 'is-dirty': tuneDirty }"
                :aria-expanded="showTune"
                @click="showTune = !showTune"
              >
                <span class="imgedit-tune-title">微调</span>
                <span v-if="!showTune" class="imgedit-tune-hint">颗粒 · 暗角 · 泛光</span>
                <span v-if="tuneDirty" class="imgedit-tune-dot" aria-hidden="true"></span>
                <ChevronDown :size="14" class="imgedit-tune-chev" aria-hidden="true" />
              </button>
              <button v-if="tuneDirty" type="button" class="imgedit-tune-reset" @click="resetTune">
                还原
              </button>
            </div>
            <div v-if="currentFilterId !== 'none' && showTune" class="imgedit-tune-grid">
              <label v-for="slider in tuneSliders" :key="slider.key" class="imgedit-tune-item">
                <span class="imgedit-tune-item-label">{{ slider.label }}</span>
                <GlassRangeSlider
                  class="imgedit-tune-range"
                  :model-value="tuneValue(slider.key)"
                  :min="0"
                  :max="tuneMax(slider)"
                  :step="5"
                  :aria-label="`${slider.label}强度`"
                  size="sm"
                  :show-value="false"
                  :show-label="false"
                  @update:model-value="previewTune(slider.key, $event)"
                  @change="scheduleTuneCommit(slider.key, $event)"
                  @input="previewTune(slider.key, $event)"
                />
                <span class="imgedit-tune-item-value">{{ tuneValue(slider.key) }}%</span>
              </label>
            </div>
          </div>

          <div v-else-if="activeTool === 'sticker'" class="imgedit-sheet">
            <div class="imgedit-chips" aria-label="贴纸">
              <button
                v-for="sticker in stickers"
                :key="sticker.id"
                type="button"
                class="imgedit-chip is-sticker"
                :aria-label="`添加${sticker.label}`"
                @click="addSticker(sticker)"
              >
                <img :src="sticker.src" alt="" aria-hidden="true" />
              </button>
            </div>
            <p class="imgedit-sheet-hint">
              点猫猫贴到图上，拖动移动、右下角缩放；贴纸会挡住后面的画面
            </p>
          </div>

          <footer class="imgedit-toolbar" aria-label="图片编辑工具">
            <button
              v-for="tool in tools"
              :key="tool.id"
              type="button"
              class="imgedit-tool"
              :class="{ 'is-on': activeTool === tool.id }"
              :disabled="toolBusy"
              @click="selectTool(tool.id)"
            >
              <component :is="tool.icon" :size="20" :stroke-width="1.9" aria-hidden="true" />
              <span>{{ tool.label }}</span>
            </button>
            <button
              type="button"
              class="imgedit-tool"
              :disabled="!canUndo || toolBusy"
              @click="handleUndo"
            >
              <Undo2 :size="20" :stroke-width="1.9" aria-hidden="true" />
              <span>撤销</span>
            </button>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
/**
 * 发帖图片编辑器（2026-11-05：P0 骨架 + 滤镜 + 猫贴纸遮挡，UI 对齐发帖器）。
 *
 * 两种宿主形态（由 mode 决定）：
 *  · confirm —— 系统面板选图后的**确认页**：一屏一张大图横滑 + 底栏「编辑/移除」
 *    +「全部确认」。确认前不进 PostComposer 的上传管线（零浪费零竞态：编辑
 *    全部发生在上传前）；确认后由宿主 emit image-selection 走既有管线。
 *  · edit —— 从网格缩略图画笔角标再进入的**单图编辑**：产物交给宿主撤销在途
 *    上传并重启管线（发布快照 url 归一已有，见 useForumDraftImagePipelines）。
 *
 * 视觉口径：与 PostComposer 同一套材质语言 —— 液态玻璃卡（--liquid-*）+ 胶囊
 * 按钮 + 深色主操作（发帖器的「发布」是 #111827，不是主操作蓝）+ 玻璃工具条。
 * 这是 2026-11-05 用户口径「不契合发帖器」之后的返工：上一版是浅灰不透明满屏
 * + 内嵌黑舞台 + 三个灰方块，等于换了个 App。
 *
 * 渲染分工（关键，别合并）：
 *  · 像素事实在 utils/image-editor-export.js（几何折叠 + 贴纸合成 + 导出编码）
 *  · 命令语义在 composables/useImageEditorDoc.js（归一化坐标 / 撤销 / 贴纸 fold）
 *  · 滤镜是**纯 CSS**：预览把它挂在 img 上、导出时同一根串喂 ctx.filter ⇒
 *    切滤镜零重渲染。这样也保证「所见即所得」不会因为两次编码跑偏。
 */
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crop,
  RotateCw,
  Sparkles,
  Sticker,
  Undo2,
} from 'lucide-vue-next';
import ImageEditorFilmFx from './ImageEditorFilmFx.vue';
import GlassRangeSlider from '@/components/liquid-glass/GlassRangeSlider.vue';
import { useBodyScrollLock } from '@/composables/useBodyScrollLock.js';
import {
  canvasToObjectUrl,
  createWorkingSource,
  exportCanvasToJpegFile,
  renderDocToCanvas,
} from '@/utils/image-editor-export.js';
import {
  clampNormalizedRect,
  foldStickers,
  isFullRect,
  resolveFilterId,
  resolveFilterStrength,
  resolveFilterTune,
  useImageEditorDoc,
} from '../composables/useImageEditorDoc.js';
import {
  getEditorFilterString,
  isDefaultFilterTune,
  normalizeFilterTune,
  resolveFilterLook,
  IMAGE_EDITOR_FILTERS,
  TUNE_SLIDERS,
} from '@/utils/image-editor-filters.js';
import {
  EDITOR_STICKER_DEFAULT_SIZE,
  EDITOR_STICKERS,
  getLoadedStickerImages,
  preloadEditorStickers,
} from '../composables/image-editor-stickers.js';

const props = defineProps({
  visible: { type: Boolean, default: false },
  /** confirm = 选图确认页（内部可进编辑器再返回）；edit = 网格单图再编辑 */
  mode: { type: String, default: 'confirm' },
  /** confirm 模式：本次选中的全部文件；edit 模式：[待编辑文件] */
  files: { type: Array, default: () => [] },
});

const emit = defineEmits(['close', 'confirm', 'save']);

/* ── 裁剪器按需加载（2026-11-16）────────────────────────────────────
 *
 * 为什么动它：`vue-advanced-cropper` 打包 79 KB raw / **19.2 KB gzip**，而它只在
 * 用户点「编辑」、且当前工具是 crop 时才渲染。但它原先是以
 * `import { Cropper } from 'vue-advanced-cropper'` 静态引入的，于是被
 * ForumMain → PostComposer → 本组件一路静态带进首屏闭包 —— 首访就想看看论坛、
 * 根本不发帖的人也要为它付带宽（实测它在 3212 ms 随论坛流同批到达）。
 *
 * 改成按需 + 预热：
 *   · loader 走到才下载（首屏不再包含）；
 *   · `visible` 一打开就 fire 一次（见下方 watch）—— 那时用户还在确认页横滑挑图，
 *     19.2 KB 在慢网也是 100 ms 级，等切到编辑页通常已就绪；
 *   · 失败要**忘掉** promise，否则本次会话里永远不再重试（同 utils/route-prefetch.js）。
 *
 * ⚠️ 样式必须和组件同批：只到组件不到 CSS 会先渲染出一个无样式的裁切框。
 * ⚠️ 不能在外层给 <ImageEditModal> 加 v-if 来延迟组件 —— 它内部靠
 *    `<Transition>` + `v-if="visible"` 做离场淡出，外层一卸载就没动画了。
 */
let cropperModulePromise = null;
const loadCropper = () => {
  if (!cropperModulePromise) {
    cropperModulePromise = Promise.all([
      import('vue-advanced-cropper'),
      import('vue-advanced-cropper/dist/style.css'),
    ])
      .then(([mod]) => mod.Cropper)
      .catch((error) => {
        cropperModulePromise = null;
        throw error;
      });
  }
  return cropperModulePromise;
};

/* delay 120ms：慢网下先不亮任何占位，避免「闪一下空框再出图」；
   超过 120ms 仍未就绪则交给 Vue 的异步边界处理（此时画面上是原来的照片层）。
   onError 走项目统一约定（见 async-loaders.js）：前两次退避重试，之后 fail。
   这里是「用户正在编辑器里」的弹层，静默空白比报错更糟，所以重试而非直接降级。 */
const Cropper = defineAsyncComponent({
  loader: loadCropper,
  delay: 120,
  onError(error, retry, fail, attempts) {
    if (attempts <= 2) {
      setTimeout(() => retry(), attempts * 300);
      return;
    }
    fail(error);
  },
});

const filters = IMAGE_EDITOR_FILTERS;
const stickers = EDITOR_STICKERS;

const tools = [
  { id: 'crop', label: '裁切', icon: Crop },
  { id: 'rotate', label: '旋转', icon: RotateCw },
  { id: 'filter', label: '滤镜', icon: Sparkles },
  { id: 'sticker', label: '贴纸', icon: Sticker },
];

const view = ref('confirm');
const entries = ref([]);
const activeIndex = ref(0);
const editingId = ref(null);
const activeTool = ref('crop');
const isExporting = ref(false);
const isLoadingEditor = ref(false);
const editorError = ref('');
const cropperRef = ref(null);
const stageRef = ref(null);
const photoImgRef = ref(null);
const swipeRef = ref(null);
const liveStickers = ref([]);
const selectedStickerId = ref('');
const photoBox = reactive({ left: 0, top: 0, width: 0, height: 0 });
let photoObserver = null;

const isBusy = computed(() => isExporting.value);
const toolBusy = computed(() => isBusy.value || isLoadingEditor.value);
const editingEntry = computed(
  () => entries.value.find((entry) => entry.id === editingId.value) || null,
);
const activeEntry = computed(() => entries.value[activeIndex.value] || null);

const editor = reactive({
  source: null,
  previewUrl: '',
  previewWidth: 0,
  previewHeight: 0,
});

const { commands, canUndo, pushCommand, undo, reset } = useImageEditorDoc();

const currentFilterId = computed(() => resolveFilterId(commands.value));
/** 拖动强度滑块时的本地草稿（松手才入命令栈，一次拖动 = 一条撤销） */
const filterStrengthDraft = ref(null);
const currentFilterStrength = computed(() => {
  if (filterStrengthDraft.value !== null) return filterStrengthDraft.value / 100;
  return resolveFilterStrength(commands.value);
});
const filterStrength = computed(() => Math.round(currentFilterStrength.value * 100));

/**
 * 微调（颗粒/暗角/泛光/染色/褪色）。
 * 与强度同一个纪律：拖动时只改本地草稿（预览立刻变），松手才 push 一条命令，
 * 于是一次拖动 = 一条撤销，而不是几十条。
 */
const tuneDraft = ref(null);
const tuneSliders = TUNE_SLIDERS;
const showTune = ref(false);
const currentFilterTune = computed(() => {
  const source = tuneDraft.value ?? resolveFilterTune(commands.value);
  return normalizeFilterTune(source);
});
const tuneDirty = computed(() => !isDefaultFilterTune(currentFilterTune.value));
/**
 * 滑杆入参归一：GlassRangeSlider 的 emit 给的是**数值**，
 * 而原生回退 / 原生 input 事件给的是 event（值在 target.value）。
 * 两个入口共用这一个读取口，避免再写第二份。
 */
const readSliderPercent = (input) => {
  const raw = input && typeof input === 'object' ? input.target?.value : input;
  const percent = Number(raw);
  return Number.isFinite(percent) ? percent : null;
};

/**
 * 官方滑杆的 `change` 在拖动**每一步**都会触发（它把 onValueChange 同时映射成
 * update 与 change，没有单独的「松手」事件）。若照原生 change 直接提交，一次拖动
 * 会往撤销栈塞几十条命令 —— 与「一次拖动 = 一条撤销」的既有纪律冲突。
 * 这里把提交延后一个短窗口：拖动期间不断重置，停手后才落一条命令；
 * 点「完成」/切滤镜/撤销等动作前会先 flush，不会丢掉最后一次拖动。
 */
const SLIDER_COMMIT_DELAY_MS = 140;
let strengthCommitTimer = null;
let pendingStrengthPercent = null;
let tuneCommitTimer = null;
let pendingTuneCommit = null;
const cancelSliderCommits = () => {
  if (strengthCommitTimer) clearTimeout(strengthCommitTimer);
  if (tuneCommitTimer) clearTimeout(tuneCommitTimer);
  strengthCommitTimer = null;
  tuneCommitTimer = null;
  pendingStrengthPercent = null;
  pendingTuneCommit = null;
};
const flushSliderCommits = () => {
  if (strengthCommitTimer) {
    clearTimeout(strengthCommitTimer);
    strengthCommitTimer = null;
    const pending = pendingStrengthPercent;
    pendingStrengthPercent = null;
    if (pending !== null) commitFilterStrength(pending);
  }
  if (tuneCommitTimer) {
    clearTimeout(tuneCommitTimer);
    tuneCommitTimer = null;
    const pending = pendingTuneCommit;
    pendingTuneCommit = null;
    if (pending) commitTune(pending.key, pending.percent);
  }
};
const previewTune = (key, input) => {
  const percent = readSliderPercent(input);
  if (percent === null) return;
  tuneDraft.value = { ...currentFilterTune.value, [key]: percent / 100 };
};
const commitTune = (key, input) => {
  const percent = readSliderPercent(input);
  const next = percent !== null ? percent / 100 : 1;
  tuneDraft.value = null;
  if (currentFilterId.value === 'none') return;
  const tune = normalizeFilterTune({ ...currentFilterTune.value, [key]: next });
  pushCommand({
    type: 'filter',
    id: currentFilterId.value,
    strength: currentFilterStrength.value,
    tune,
  });
};
const scheduleTuneCommit = (key, input) => {
  const percent = readSliderPercent(input);
  if (percent === null) return;
  // 换成另一项微调前先把上一项落盘（tuneDraft 是单份对象，不能同时压两项）
  if (pendingTuneCommit && pendingTuneCommit.key !== key) flushSliderCommits();
  previewTune(key, percent);
  pendingTuneCommit = { key, percent };
  if (tuneCommitTimer) clearTimeout(tuneCommitTimer);
  tuneCommitTimer = setTimeout(() => {
    tuneCommitTimer = null;
    const pending = pendingTuneCommit;
    pendingTuneCommit = null;
    if (pending) commitTune(pending.key, pending.percent);
  }, SLIDER_COMMIT_DELAY_MS);
};
const resetTune = () => {
  flushSliderCommits();
  tuneDraft.value = null;
  if (currentFilterId.value === 'none' || !tuneDirty.value) return;
  pushCommand({
    type: 'filter',
    id: currentFilterId.value,
    strength: currentFilterStrength.value,
    tune: normalizeFilterTune({}),
  });
};

/** 胶片模拟的完整参数（调色 + 物理层）；预览与导出都吃这一份 */
const currentFilterLook = computed(() =>
  resolveFilterLook(currentFilterId.value, currentFilterStrength.value, currentFilterTune.value),
);
const currentFilterCss = computed(() => currentFilterLook.value.css);
const filterStringOf = (id) => getEditorFilterString(id);
/** 滤镜 chip 的缩略图：预览画布已不含贴纸，直接用即可 */
const chipThumbUrl = computed(() => editor.previewUrl);
const photoBoxStyle = computed(() => ({
  left: `${photoBox.left}px`,
  top: `${photoBox.top}px`,
  width: `${photoBox.width}px`,
  height: `${photoBox.height}px`,
}));

/* ⚠️ cropper 默认裁切框是「中心 80%×80%」而非整幅 —— 不覆写的话，用户没动框、
   点一下「旋转」就会被当成 pending crop 固化，每转一次悄悄裁掉 10% 边。
   覆写成「默认整幅」后，commitPendingCrop 的 isFullRect 判定才成立：
   框没动过 = 无 crop 命令 = 旋转/翻转是纯刚体变换。 */
const fullImageDefaultSize = ({ imageSize }) => ({
  width: Number(imageSize?.width) || 0,
  height: Number(imageSize?.height) || 0,
});
const fullImageDefaultPosition = () => ({ left: 0, top: 0 });

const revokePreviewUrl = (url) => {
  const target = String(url || '').trim();
  if (!target || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  try {
    URL.revokeObjectURL(target);
  } catch {
    /* ignore */
  }
};

/**
 * ⚠️ 预览 URL 不能「换新即 revoke 旧」：cropper 正在解码的 <img> 一旦被抽掉，
 * 它的 imageSize 会永久停在 0 ⇒ 裁切工具里整张图变成 0×0（2026-11-05 实测：
 * 切走再切回裁切，cropperImg 量到 [195,416,0,0]，画面全空）。
 * 延迟回收，让在途解码先跑完；内存代价最多多留一帧位图。
 */
const DEFERRED_REVOKE_MS = 2000;
const releaseUrlLater = (url) => {
  const target = String(url || '').trim();
  if (!target) return;
  if (typeof setTimeout !== 'function') {
    revokePreviewUrl(target);
    return;
  }
  setTimeout(() => revokePreviewUrl(target), DEFERRED_REVOKE_MS);
};

const makeEntry = (file, fileIndex) => {
  let previewUrl = '';
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      previewUrl = URL.createObjectURL(file);
    } catch {
      /* ignore */
    }
  }
  return {
    id: `entry-${Date.now()}-${fileIndex}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    previewUrl,
    edited: false,
  };
};

/* 确认页与编辑页共用的清理：所有 entry 预览 + 编辑器预览 + 贴纸底图都要撤。 */
const cleanupObjectUrls = () => {
  entries.value.forEach((entry) => revokePreviewUrl(entry.previewUrl));
  revokePreviewUrl(editor.previewUrl);
  editor.previewUrl = '';
  editor.source = null;
  editor.previewWidth = 0;
  editor.previewHeight = 0;
};

watch(
  () => props.visible,
  (visible) => {
    // 关/开面板时作废尚未落盘的滑杆提交，避免把上一轮的拖动推进新一局命令栈
    cancelSliderCommits();
    if (visible) {
      const files = Array.isArray(props.files) ? props.files.filter(Boolean) : [];
      entries.value = files.map(makeEntry);
      activeIndex.value = 0;
      view.value = props.mode === 'edit' ? 'editor' : 'confirm';
      activeTool.value = 'crop';
      reset();
      liveStickers.value = [];
      editorError.value = '';
      // 贴纸位图必须先解码好：canvas 合成是同步的，导出时再加载就来不及
      void preloadEditorStickers();
      // 裁剪器预热：此刻用户还在确认页横滑挑图，等切到 crop 工具通常已就绪。
      // 失败不阻断任何流程 —— 真进 crop 时 <Cropper> 会自己再走一次 loader。
      void loadCropper().catch(() => {});
      if (props.mode === 'edit') {
        void openEditorForEntry(entries.value[0]);
      }
    } else {
      cleanupObjectUrls();
      editingId.value = null;
      liveStickers.value = [];
      reset();
    }
  },
);

/* 页面滚动锁：走单源（引用计数）——编辑器可能叠在发布会话（已持锁）之上，
   直写 overflow 会在任一方离场时误清另一方的锁。 */
useBodyScrollLock(() => props.visible, 'ImageEditModal');

const startPhotoObserver = () => {
  stopPhotoObserver();
  if (typeof ResizeObserver !== 'function' || !stageRef.value) return;
  photoObserver = new ResizeObserver(() => syncPhotoBox());
  photoObserver.observe(stageRef.value);
};
const stopPhotoObserver = () => {
  photoObserver?.disconnect?.();
  photoObserver = null;
};

/**
 * 舞台元素是 v-if 切出来的（确认页没有它），所以**不能**只在 visible 变化时挂观察器：
 * 那一刻 stageRef 还是 null，观察器永远挂不上，之后面板一变高照片框就停在旧尺寸，
 * 底部被 overflow:hidden 裁掉（实测 1440×900 下照片框 385px 塞在 331px 的舞台里）。
 */
watch(
  () => stageRef.value,
  async (stage) => {
    stopPhotoObserver();
    if (!stage) return;
    await nextTick();
    syncPhotoBox();
    startPhotoObserver();
  },
  { flush: 'post' },
);

onMounted(() => {
  if (props.visible) startPhotoObserver();
});
onBeforeUnmount(() => {
  stopPhotoObserver();
  cancelSliderCommits();
  cleanupObjectUrls();
});

/**
 * 量出「照片在舞台里实际占的矩形」。
 * 贴纸浮层和 cropper 容器都按这个矩形定位 —— 坐标系才和 canvas 的归一化
 * 坐标一一对应；object-fit:contain 的留白必须扣掉，否则位置整体偏。
 *
 * ⚠️ cropper 自己也做 contain 布局，留白会铺一层遮罩色（默认还是纯黑）——
 * 把容器收窄到照片实际矩形，留白就彻底不存在，遮罩只落在照片上。
 */
const syncPhotoBox = () => {
  const stage = stageRef.value;
  if (!stage) return;
  const stageRect = stage.getBoundingClientRect();
  const naturalWidth = editor.previewWidth;
  const naturalHeight = editor.previewHeight;
  if (!stageRect.width || !stageRect.height || !naturalWidth || !naturalHeight) return;
  const scale = Math.min(stageRect.width / naturalWidth, stageRect.height / naturalHeight);
  photoBox.width = naturalWidth * scale;
  photoBox.height = naturalHeight * scale;
  photoBox.left = (stageRect.width - photoBox.width) / 2;
  photoBox.top = (stageRect.height - photoBox.height) / 2;
};

/* ── 渲染 ─────────────────────────────────────────────────────────── */

const renderPreview = async () => {
  if (!editor.source) return;
  // 预览画布**永远不含贴纸**：贴纸走 DOM 浮层（.imgedit-sticker-layer）。
  // 这样胶片滤镜的 CSS 只会作用在照片上，贴纸不会被一起调色 —— 导出时
  // renderDocToCanvas 也是「先胶片层、后贴纸」，两边口径一致。
  const canvas = renderDocToCanvas(editor.source, commands.value);
  const url = await canvasToObjectUrl(canvas);
  releaseUrlLater(editor.previewUrl);
  editor.previewUrl = url;
  editor.previewWidth = canvas.width;
  editor.previewHeight = canvas.height;
  await nextTick();
  syncPhotoBox();
};

const renderForTool = async () => {
  syncLiveStickers();
  await renderPreview();
};

const openEditorForEntry = async (entry) => {
  if (!entry?.file) return;
  editingId.value = entry.id;
  editorError.value = '';
  isLoadingEditor.value = true;
  reset();
  cancelSliderCommits();
  liveStickers.value = [];
  try {
    const source = await createWorkingSource(entry.file);
    editor.source = source.canvas;
    await renderForTool();
  } catch (error) {
    editorError.value = String(error?.message || '图片载入失败');
    editor.source = null;
  } finally {
    isLoadingEditor.value = false;
  }
};

const openEditor = (entry) => {
  if (isBusy.value) return;
  view.value = 'editor';
  activeTool.value = 'crop';
  void openEditorForEntry(entry);
};

/* ── 命令 ─────────────────────────────────────────────────────────── */

/**
 * 把裁切框当前状态固化为命令（若覆盖整幅则不记）。
 * ⚠️ 坐标系：cropper 的 coordinates 是「预览图自然像素」空间 —— 预览就是我们
 * 合成的 canvas（无 transform），除以预览尺寸即归一化。
 */
const commitPendingCrop = () => {
  const cropper = cropperRef.value;
  if (!cropper || !editor.previewWidth || !editor.previewHeight) return false;
  let coordinates = null;
  try {
    coordinates = cropper.getResult()?.coordinates;
  } catch {
    return false;
  }
  if (!coordinates) return false;
  const rect = clampNormalizedRect({
    x: Number(coordinates.left) / editor.previewWidth,
    y: Number(coordinates.top) / editor.previewHeight,
    width: Number(coordinates.width) / editor.previewWidth,
    height: Number(coordinates.height) / editor.previewHeight,
  });
  if (isFullRect(rect)) return false;
  pushCommand({ type: 'crop', rect });
  return true;
};

const handleRotate = async (direction = 'cw') => {
  if (toolBusy.value) return;
  commitPendingCrop();
  pushCommand({ type: 'rotate', dir: direction });
  await renderForTool();
};

const handleFlip = async () => {
  if (toolBusy.value) return;
  commitPendingCrop();
  pushCommand({ type: 'flip' });
  await renderForTool();
};

const applyFilter = (id) => {
  if (toolBusy.value || id === currentFilterId.value) return;
  // 刚落下的拖动还没过防抖窗口：先提交，再读「当前强度/微调」沿用
  flushSliderCommits();
  // 切档时沿用当前强度与微调：正在 60% 的比较状态不该被重置回 100%，
  // 用户调好的颗粒量也是「口味」而不是「这一档的参数」，换档时不该丢
  const strength = resolveFilterStrength(commands.value);
  const tune = currentFilterTune.value;
  filterStrengthDraft.value = null;
  tuneDraft.value = null;
  pushCommand({ type: 'filter', id, strength, tune });
};

/**
 * 强度滑块（0~100）。
 * 拖动过程中只改本地草稿（实时预览），停手后经 scheduleFilterStrengthCommit
 * 的防抖窗口提交一条命令 —— 否则一次拖动会往撤销栈里塞几十条 filter 命令。
 */
const previewFilterStrength = (input) => {
  const percent = readSliderPercent(input);
  if (percent === null) return;
  filterStrengthDraft.value = percent;
};
const commitFilterStrength = (input) => {
  const percent = readSliderPercent(input);
  filterStrengthDraft.value = null;
  if (percent === null || currentFilterId.value === 'none') return;
  const next = Math.min(1, Math.max(0, percent / 100));
  if (Math.abs(next - resolveFilterStrength(commands.value)) < 0.005) return;
  // ⚠️ 必须带上 tune：filter 命令是「后写覆盖」，少一个字段会把微调一起清掉
  pushCommand({
    type: 'filter',
    id: currentFilterId.value,
    strength: next,
    tune: currentFilterTune.value,
  });
};
const scheduleFilterStrengthCommit = (input) => {
  const percent = readSliderPercent(input);
  if (percent === null) return;
  previewFilterStrength(percent);
  pendingStrengthPercent = percent;
  if (strengthCommitTimer) clearTimeout(strengthCommitTimer);
  strengthCommitTimer = setTimeout(() => {
    strengthCommitTimer = null;
    const pending = pendingStrengthPercent;
    pendingStrengthPercent = null;
    if (pending !== null) commitFilterStrength(pending);
  }, SLIDER_COMMIT_DELAY_MS);
};

/** 模板里不能直接调 Math（Vue 模板只暴露白名单全局），所以读值走两个小函数。 */
const tuneValue = (key) => Math.round((Number(currentFilterTune.value[key]) || 0) * 100);
const tuneMax = (slider) => Math.round((Number(slider?.max) || 2) * 100);

const selectTool = async (id) => {
  if (toolBusy.value || id === activeTool.value) return;
  flushSliderCommits();
  // ⚠️ 必须先取坐标系再切工具：activeTool 一变，cropper 就开始卸载，
  // 之后再读 cropperRef 拿到的是 null（裁切框会被静默丢掉）
  if (activeTool.value === 'crop') commitPendingCrop();
  // ⚠️ 顺序也是坑：先把目标形态的预览渲染好，**再**切 activeTool。
  // 反过来的话 cropper 会先用「即将被替换」的 blob 挂载，随后 URL 被收回 ⇒
  // 图片 0×0、整块画面空白（2026-11-05 用户报障「裁切后图片不可见」的真因）。
  await renderForTool(id);
  activeTool.value = id;
  await nextTick();
  syncPhotoBox();
};

const handleUndo = async () => {
  flushSliderCommits();
  if (!canUndo.value || toolBusy.value) return;
  undo();
  await renderForTool();
};

/**
 * 命令栈一变（撤销 / 换图 / 重开编辑器），两个本地草稿必须就地作废。
 *
 * ⚠️ 漏了这条的后果是「撤销看起来没生效」：草稿优先级高于命令栈，
 * 用户拖完颗粒松手再点撤销，命令已经回滚了，画面却还在读草稿值。
 * 重开编辑器更糟 —— 上一张图的草稿会盖到新图上。
 */
watch(
  commands,
  () => {
    cancelSliderCommits();
    filterStrengthDraft.value = null;
    tuneDraft.value = null;
  },
  { deep: true },
);

/* ── 贴纸 ─────────────────────────────────────────────────────────── */

const syncLiveStickers = () => {
  liveStickers.value = foldStickers(commands.value).map((sticker) => ({ ...sticker }));
  if (
    selectedStickerId.value &&
    !liveStickers.value.some((item) => item.id === selectedStickerId.value)
  ) {
    selectedStickerId.value = '';
  }
};
watch(commands, syncLiveStickers, { deep: true });

const stickerStyle = (sticker) => ({
  left: `${sticker.x * 100}%`,
  top: `${sticker.y * 100}%`,
  width: `${sticker.size * 100}%`,
});

const addSticker = (preset) => {
  if (toolBusy.value) return;
  const id = `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  // 连贴几张时不要完全重叠（全叠在正中央的话，用户以为没贴上去）
  const cascade = (liveStickers.value.length % 3) * 0.07;
  pushCommand({
    type: 'sticker-add',
    id,
    asset: preset.src,
    x: 0.5 + cascade,
    y: 0.5 + cascade * 0.6,
    size: EDITOR_STICKER_DEFAULT_SIZE,
  });
  selectedStickerId.value = id;
  syncLiveStickers();
};

const removeSticker = (sticker) => {
  if (toolBusy.value || !sticker?.id) return;
  pushCommand({ type: 'sticker-remove', id: sticker.id });
  syncLiveStickers();
};

/**
 * 贴纸拖动 / 缩放都走同一套：pointerdown 记起点，move 只改本地 liveStickers
 * （零重渲染），pointerup 才 push 一条 sticker-update 进命令栈。
 * ⇒ 一次手势 = 一条撤销记录，拖动过程中不产生几十条垃圾命令。
 */
const startStickerGesture = (event, sticker, mode) => {
  if (toolBusy.value) return;
  selectedStickerId.value = sticker.id;
  const startX = Number(event.clientX) || 0;
  const startY = Number(event.clientY) || 0;
  const origin = { x: sticker.x, y: sticker.y, size: sticker.size };
  const target = event.currentTarget;
  target?.setPointerCapture?.(event.pointerId);

  const onMove = (moveEvent) => {
    if (!photoBox.width || !photoBox.height) return;
    const dx = (Number(moveEvent.clientX) - startX) / photoBox.width;
    const dy = (Number(moveEvent.clientY) - startY) / photoBox.height;
    const item = liveStickers.value.find((entry) => entry.id === sticker.id);
    if (!item) return;
    if (mode === 'resize') {
      item.size = Math.min(2, Math.max(0.08, origin.size + dx));
    } else {
      item.x = Math.min(1, Math.max(0, origin.x + dx));
      item.y = Math.min(1, Math.max(0, origin.y + dy));
    }
  };

  const onUp = () => {
    target?.removeEventListener?.('pointermove', onMove);
    target?.removeEventListener?.('pointerup', onUp);
    target?.removeEventListener?.('pointercancel', onUp);
    const item = liveStickers.value.find((entry) => entry.id === sticker.id);
    if (!item) return;
    if (item.x !== origin.x || item.y !== origin.y || item.size !== origin.size) {
      pushCommand({
        type: 'sticker-update',
        id: sticker.id,
        x: item.x,
        y: item.y,
        size: item.size,
      });
    }
    syncLiveStickers();
  };

  target?.addEventListener?.('pointermove', onMove);
  target?.addEventListener?.('pointerup', onUp);
  target?.addEventListener?.('pointercancel', onUp);
  event.preventDefault?.();
};

const beginStickerDrag = (event, sticker) => startStickerGesture(event, sticker, 'move');
const beginStickerResize = (event, sticker) => startStickerGesture(event, sticker, 'resize');

/* ── 导出 / 确认页 ────────────────────────────────────────────────── */

const backToConfirm = () => {
  cancelSliderCommits();
  view.value = 'confirm';
  editingId.value = null;
  activeTool.value = 'crop';
  liveStickers.value = [];
};

const handleEditorCancel = () => {
  if (props.mode === 'confirm') {
    backToConfirm();
    return;
  }
  emit('close');
};

const handleEditorDone = async () => {
  const entry = editingEntry.value;
  if (!entry || isBusy.value || isLoadingEditor.value || editorError.value) return;
  // 防抖窗口里可能还压着最后一次拖动：导出前必须落盘（否则成片缺这一档）
  flushSliderCommits();
  commitPendingCrop();
  // 没有任何命令 = 没编辑过（或全部撤销）：不重编码，原文件直接过
  if (!commands.value.length) {
    if (props.mode === 'confirm') backToConfirm();
    else emit('save', null);
    return;
  }
  isExporting.value = true;
  try {
    const finalCanvas = renderDocToCanvas(editor.source, commands.value, {
      // 胶片层：调色 + halation + 染色 + 提黑场 + 颗粒 + 暗角 + 漏光
      look: currentFilterLook.value,
      stickers: foldStickers(commands.value),
      stickerImages: getLoadedStickerImages(),
    });
    const file = await exportCanvasToJpegFile(finalCanvas, { name: entry.file?.name || '' });
    // 同理：确认页那张大图可能正在解码旧 URL，延迟回收免得它闪成空白
    releaseUrlLater(entry.previewUrl);
    let previewUrl = '';
    try {
      previewUrl = URL.createObjectURL(file);
    } catch {
      /* ignore */
    }
    entry.file = file;
    entry.previewUrl = previewUrl;
    entry.edited = true;
    if (props.mode === 'confirm') backToConfirm();
    else emit('save', file);
  } catch (error) {
    editorError.value = String(error?.message || '图片导出失败');
  } finally {
    isExporting.value = false;
  }
};

/* 确认页：横滑一张一屏，计数与底栏动作都跟着当前张走 */
const syncActiveIndex = () => {
  const track = swipeRef.value;
  if (!track) return;
  const width = track.clientWidth || 1;
  const next = Math.round(track.scrollLeft / width);
  activeIndex.value = Math.min(entries.value.length - 1, Math.max(0, next));
};

const goToSlide = (index) => {
  const track = swipeRef.value;
  if (!track) return;
  activeIndex.value = index;
  track.scrollTo?.({ left: index * (track.clientWidth || 0), behavior: 'smooth' });
};

const removeEntry = (entry) => {
  if (isBusy.value || !entry) return;
  revokePreviewUrl(entry.previewUrl);
  entries.value = entries.value.filter((item) => item.id !== entry.id);
  activeIndex.value = Math.min(activeIndex.value, Math.max(0, entries.value.length - 1));
  if (!entries.value.length) emit('close');
};

const handleConfirmAll = () => {
  if (isBusy.value) return;
  const files = entries.value.map((entry) => entry.file).filter(Boolean);
  emit('confirm', files);
};
</script>

<style scoped>
/* ── 层级：发布前图片预览（220200）之上、与 PostComposer 浮层同族 ── */
.imgedit-overlay {
  position: fixed;
  inset: 0;
  z-index: 220300;
  display: flex;
  align-items: stretch;
  justify-content: center;
  padding: 8px;
  padding-top: calc(8px + env(safe-area-inset-top));
  padding-bottom: calc(8px + env(safe-area-inset-bottom));
  /* 页面本身透出来一点，卡片才有「浮在发帖器上」的层次；不写成不透明层 */
  background: rgba(20, 20, 24, 0.12);
  overscroll-behavior: contain;
}

/* ── 卡片：直接复用 .editor-card 的液态玻璃配方（--liquid-* 同一批 token） ── */
.imgedit-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border-radius: var(--liquid-radius-lg, 28px);
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  box-shadow:
    var(--liquid-highlight, inset 0 1px 0 rgba(255, 255, 255, 0.86)),
    var(--liquid-shadow, 0 20px 60px rgba(15, 23, 42, 0.07));
  backdrop-filter: blur(var(--liquid-blur, 28px)) saturate(var(--liquid-saturate, 180%))
    brightness(1.02);
  -webkit-backdrop-filter: blur(var(--liquid-blur, 28px)) saturate(var(--liquid-saturate, 180%))
    brightness(1.02);
  isolation: isolate;
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .imgedit-card {
    background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.97));
  }
}
.boh-perf-lite .imgedit-card {
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.9));
  backdrop-filter: var(--glass-filter-sm, blur(18px));
  -webkit-backdrop-filter: var(--glass-filter-sm, blur(18px));
}

/* ── 顶栏：与发帖器同构（左玻璃胶囊 / 中标题 / 右深色主操作） ── */
.imgedit-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
}

.imgedit-title {
  flex: 1;
  min-width: 0;
  text-align: center;
  font-size: 15px;
  font-weight: 700;
  color: var(--liquid-text-primary, #1d1d1f);
  letter-spacing: -0.01em;
}

.imgedit-pill {
  flex-shrink: 0;
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  color: var(--liquid-text-primary, #1d1d1f);
  font-size: 13.5px;
  font-weight: 700;
  padding: 7px 14px;
  border-radius: 999px;
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    transform 0.14s ease;
}

.imgedit-pill:active:not(:disabled) {
  transform: scale(0.96);
}

/* 主操作沿用发帖器「发布」的深色胶囊 —— 上一版用了主操作蓝，与相邻界面打架 */
.imgedit-pill.is-primary {
  border-color: transparent;
  background: #111827;
  color: #fff;
}

.imgedit-pill:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* ── 确认页：一屏一张大图（上一版是 148px 卡片横排 + 535px 空白） ── */
.imgedit-swipe {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow-x: auto;
  overflow-y: hidden;
  scroll-snap-type: x mandatory;
  /* ⚠️ 横向滚动到底不把手势继续抛给上层：iOS/Android 的「从边缘右滑 = 返回上一页」
     就是靠这条被拦下来的（Chrome/Edge 认这个；iOS Safari 的边缘手势属于系统级，
     CSS 拦不住 —— 所以底栏另给了显式的「上一张 / 下一张」按钮，别只靠横滑）。 */
  overscroll-behavior-x: contain;
  overscroll-behavior-y: none;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x;
}
.imgedit-swipe::-webkit-scrollbar {
  display: none;
}

.imgedit-slide {
  position: relative;
  flex: 0 0 100%;
  width: 100%;
  height: 100%;
  margin: 0;
  scroll-snap-align: center;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  min-height: 0;
}

.imgedit-slide img {
  max-width: 100%;
  max-height: 100%;
  border-radius: 18px;
  object-fit: contain;
  box-shadow: var(--liquid-shadow-sm, 0 8px 24px rgba(15, 23, 42, 0.08));
}

.imgedit-slide-tag {
  position: absolute;
  top: 20px;
  right: 24px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(17, 24, 39, 0.72);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  backdrop-filter: var(--glass-filter-sm, blur(18px));
}

.imgedit-empty {
  margin: auto;
  font-size: 13px;
  color: var(--liquid-text-tertiary, #8b9098);
}

.imgedit-confirm-foot {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 14px 14px;
  border-top: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
}

/* 翻页行：点点居中，左右各一枚极简箭头（只有一张图时不渲染，避免两枚死按钮） */
.imgedit-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  min-height: 30px;
}

.imgedit-page-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
  border-radius: 999px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  color: var(--liquid-text-secondary, #6e6e73);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    color 0.18s ease,
    transform 0.14s ease,
    background-color 0.18s ease;
}

.imgedit-page-btn:active:not(:disabled) {
  transform: scale(0.92);
}

.imgedit-page-btn:not(:disabled):hover {
  color: var(--liquid-text-primary, #1d1d1f);
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
}

.imgedit-page-btn:disabled {
  opacity: 0.3;
  cursor: default;
}

.imgedit-dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 14px;
}

.imgedit-dot {
  width: 6px;
  height: 6px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.16);
  cursor: pointer;
  transition:
    width 0.22s var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1)),
    background-color 0.2s ease;
}

.imgedit-dot.is-on {
  width: 16px;
  background: #111827;
}

/* ── 动作条：发帖器 .composer-actions 的同款玻璃胶囊条 ── */
.imgedit-actionbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px;
  border-radius: 999px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  box-shadow:
    var(--liquid-highlight-subtle, inset 0 1px 0 rgba(255, 255, 255, 0.55)), var(--liquid-shadow-sm);
}

.imgedit-action {
  flex: 1;
  min-height: 38px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--liquid-text-primary, #1d1d1f);
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  transition:
    background-color 0.18s ease,
    transform 0.14s ease;
}

.imgedit-action:active:not(:disabled) {
  transform: scale(0.96);
}

.imgedit-action:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.05);
}

.imgedit-action.is-danger {
  color: #ef4444;
}

.imgedit-action:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

/* ── 编辑器舞台：照片满铺，不再套一块黑色圆角补丁 ── */
.imgedit-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  margin: 10px 12px 6px;
  border-radius: 18px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 位置由 photoBoxStyle 给（照片实际矩形），不用 inset —— inset:0 会把留白
   还给 cropper，遮罩又变成一整块灰板 */
.imgedit-crop-layer {
  position: absolute;
  overflow: hidden;
}

/* 调色只作用在 cropper 的图片元素上：套在图层上会连裁切遮罩一起染色 */
.imgedit-crop-layer :deep(.vue-advanced-cropper__image) {
  filter: var(--imgedit-grade, none);
}

/* 照片矩形：胶片层要在这里面裁剪，漏光/暗角才不会糊到照片外面 */
.imgedit-photo-frame {
  position: absolute;
  overflow: hidden;
  /* ⚠️ 不能加 isolation：那会让 film-fx 的混合模式只和透明底混合（见组件注释） */
}

.imgedit-cropper {
  width: 100%;
  height: 100%;
}

/* ⚠️ cropper 默认给「照片外的留白」铺一块纯黑（.vue-advanced-cropper__background）
   —— 4:3 照片放进竖屏舞台时上下就是两条黑边，等于把上一版的黑舞台又请回来了。
   这里让留白透出卡片材质，只保留框外的 50% 遮罩（__foreground）当裁切反馈。 */
.imgedit-crop-layer :deep(.vue-advanced-cropper__background) {
  background: transparent;
}

.imgedit-crop-layer :deep(.vue-advanced-cropper__foreground) {
  background: #111827;
}

.imgedit-photo {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  user-select: none;
  -webkit-user-drag: none;
}

.imgedit-sticker-layer {
  position: absolute;
  z-index: 3;
  touch-action: none;
  /* 贴纸常驻显示，但只有贴纸工具下才接手势 —— 否则在裁切/滤镜工具里
     贴纸会挡住照片上的操作（长按、缩放都不该被它吃掉） */
  pointer-events: none;
}

.imgedit-sticker-layer.is-editable {
  pointer-events: auto;
}

.imgedit-sticker {
  position: absolute;
  transform: translate(-50%, -50%);
  cursor: grab;
  touch-action: none;
}

.imgedit-sticker img {
  display: block;
  width: 100%;
  height: auto;
  pointer-events: none;
  -webkit-user-drag: none;
  filter: drop-shadow(0 4px 10px rgba(15, 23, 42, 0.18));
}

.imgedit-sticker.is-active {
  outline: 1.5px dashed rgba(255, 255, 255, 0.9);
  outline-offset: 4px;
  border-radius: 8px;
}

.imgedit-sticker-del,
.imgedit-sticker-handle {
  position: absolute;
  width: 24px;
  height: 24px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.85);
  background: rgba(17, 24, 39, 0.78);
  color: #fff;
  display: none;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  backdrop-filter: blur(8px);
}

.imgedit-sticker.is-active .imgedit-sticker-del,
.imgedit-sticker.is-active .imgedit-sticker-handle {
  display: inline-flex;
}

.imgedit-sticker-del {
  top: -12px;
  right: -12px;
}

.imgedit-sticker-handle {
  right: -12px;
  bottom: -12px;
  cursor: nwse-resize;
}

.imgedit-sticker-handle::after {
  content: '';
  width: 9px;
  height: 9px;
  border-right: 1.6px solid currentColor;
  border-bottom: 1.6px solid currentColor;
}

.imgedit-stage-note {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--liquid-text-secondary, #6e6e73);
  font-size: 14px;
  font-weight: 600;
  padding: 0 20px;
  text-align: center;
}

.imgedit-stage-note.is-error {
  color: #ef4444;
}

/* ── 工具面板：玻璃 sheet（与发帖器 .composer-tag-menu 同一材质） ── */
.imgedit-sheet {
  margin: 0 12px 6px;
  padding: 10px;
  border-radius: 22px;
  background: var(--liquid-bg-strong, rgba(255, 255, 255, 0.84));
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  box-shadow:
    var(--liquid-highlight-subtle, inset 0 1px 0 rgba(255, 255, 255, 0.55)), var(--liquid-shadow-sm);
  backdrop-filter: var(--glass-filter-sm, blur(18px)) saturate(var(--liquid-saturate, 180%));
  -webkit-backdrop-filter: var(--glass-filter-sm, blur(18px)) saturate(var(--liquid-saturate, 180%));
}

.imgedit-sheet-row {
  display: flex;
  gap: 8px;
}

/* 滤镜强度：一行三段（标签 / 滑杆 / 百分比）。滑杆的命中高度用 padding 撑到
   44px，但视觉上仍是 4px 轨道 —— 手指够得着，界面不至于变笨 */
.imgedit-strength {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding: 0 4px;
}

.imgedit-strength-label {
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 700;
  color: var(--liquid-text-secondary, #6e6e73);
}

.imgedit-strength-value {
  flex: 0 0 38px;
  text-align: right;
  font-size: 12px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: var(--liquid-text-primary, #1d1d1f);
}

/* 滑杆本体是官方玻璃组件（GlassRangeSlider）的根节点：只占满弹性槽位，
   尺寸/命中高度由官方 size 档位决定（md = 12px 轨道 / 33.5px 轨道盒）。 */
.imgedit-strength-range {
  flex: 1;
  min-width: 0;
}

/* ?glass=0 / 加载失败时的原生回退：保留旧版自绘轨道与滑块 */
.imgedit-strength-range :deep(.glass-range-slider__fallback) {
  width: 100%;
  height: 44px;
  margin: 0;
  background: transparent;
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;
}

.imgedit-strength-range :deep(.glass-range-slider__fallback::-webkit-slider-runnable-track) {
  height: 4px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.12);
}

.imgedit-strength-range :deep(.glass-range-slider__fallback::-webkit-slider-thumb) {
  -webkit-appearance: none;
  appearance: none;
  width: 20px;
  height: 20px;
  margin-top: -8px;
  border: none;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.28);
}

.imgedit-strength-range :deep(.glass-range-slider__fallback::-moz-range-track) {
  height: 4px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.12);
}

.imgedit-strength-range :deep(.glass-range-slider__fallback::-moz-range-thumb) {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.28);
}

/* ── 微调（颗粒 / 暗角 / 泛光 / 染色 / 褪色） ─────────────────────────
   与「强度」分开：强度是整卷的浓淡（一眼就要），微调是单层倍率（想再狠一点
   才展开）。收起态只留一行 32px，展开态每项一行 34px —— 竖屏下多占约 200px，
   舞台用 object-fit: contain 让出这部分高度，不会裁到照片。 */
.imgedit-tune {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  padding: 0 4px;
}

.imgedit-tune-toggle {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
  border-radius: 12px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  color: var(--liquid-text-primary, #1d1d1f);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.imgedit-tune-toggle.is-dirty {
  border-color: rgba(10, 132, 255, 0.4);
}

.imgedit-tune-title {
  flex: 0 0 auto;
}

.imgedit-tune-hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  color: var(--liquid-text-tertiary, #8e8e93);
}

.imgedit-tune-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--apple-blue, var(--boh-accent));
}

.imgedit-tune-chev {
  flex: 0 0 auto;
  color: var(--liquid-text-tertiary, #8e8e93);
  transition: transform 0.22s var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1));
}

.imgedit-tune-toggle.is-open .imgedit-tune-chev {
  transform: rotate(180deg);
}

.imgedit-tune-reset {
  flex: 0 0 auto;
  min-height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.07);
  color: var(--liquid-text-secondary, #6e6e73);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.imgedit-tune-grid {
  display: grid;
  gap: 2px;
  margin-top: 6px;
  padding: 0 4px;
  /* 矮屏（横屏 390 高）下不能让五项把面板撑爆：内部自己滚 */
  max-height: min(42vh, 200px);
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
}

.imgedit-tune-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}

.imgedit-tune-item-label {
  flex: 0 0 30px;
  font-size: 12px;
  font-weight: 700;
  color: var(--liquid-text-secondary, #6e6e73);
}

.imgedit-tune-item-value {
  flex: 0 0 38px;
  text-align: right;
  font-size: 12px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: var(--liquid-text-primary, #1d1d1f);
}

/* 微调滑杆同样是官方玻璃组件根节点（sm 档 = 8px 轨道 / 25px 轨道盒，
   高度留在 34px 的 .imgedit-tune-item 行里不撑面板） */
.imgedit-tune-range {
  flex: 1;
  min-width: 0;
}

/* ?glass=0 / 加载失败时的原生回退：保留旧版细轨道与滑块 */
.imgedit-tune-range :deep(.glass-range-slider__fallback) {
  width: 100%;
  height: 30px;
  margin: 0;
  background: transparent;
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;
}

.imgedit-tune-range :deep(.glass-range-slider__fallback::-webkit-slider-runnable-track) {
  height: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.12);
}

.imgedit-tune-range :deep(.glass-range-slider__fallback::-webkit-slider-thumb) {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  margin-top: -6.5px;
  border: none;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.28);
}

.imgedit-tune-range :deep(.glass-range-slider__fallback::-moz-range-track) {
  height: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.12);
}

.imgedit-tune-range :deep(.glass-range-slider__fallback::-moz-range-thumb) {
  width: 16px;
  height: 16px;
  border: none;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.28);
}

.imgedit-sheet-btn {
  flex: 1;
  min-height: 40px;
  border: 1px solid var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
  border-radius: 14px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  color: var(--liquid-text-primary, #1d1d1f);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition:
    transform 0.14s ease,
    background-color 0.18s ease;
}

.imgedit-sheet-btn:active:not(:disabled) {
  transform: scale(0.96);
}

.imgedit-sheet-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.imgedit-sheet-hint {
  margin: 8px 4px 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--liquid-text-tertiary, #8b9098);
}

.imgedit-chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  padding-bottom: 2px;
}
.imgedit-chips::-webkit-scrollbar {
  display: none;
}

.imgedit-chip {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border: 1.5px solid transparent;
  border-radius: 14px;
  background: transparent;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    transform 0.14s ease;
}

.imgedit-chip:active {
  transform: scale(0.95);
}

.imgedit-chip.is-on {
  border-color: var(--apple-blue, var(--boh-accent));
}

.imgedit-chip-thumb {
  display: block;
  width: 52px;
  height: 52px;
  border-radius: 11px;
  object-fit: cover;
  background: rgba(0, 0, 0, 0.05);
}

.imgedit-chip-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--liquid-text-secondary, #6e6e73);
  line-height: 1.2;
}

.imgedit-chip.is-on .imgedit-chip-label {
  color: var(--apple-blue, var(--boh-accent));
}

.imgedit-chip.is-sticker {
  width: 64px;
  height: 64px;
  justify-content: center;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.6));
  border-color: var(--liquid-border-hairline, rgba(15, 23, 42, 0.06));
}

.imgedit-chip.is-sticker img {
  width: 54px;
  height: 54px;
  object-fit: contain;
}

/* ── 工具条：发帖器 .composer-actions 的同款玻璃胶囊容器 ── */
.imgedit-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 0 12px 12px;
  padding: 5px;
  border-radius: 26px;
  background: var(--liquid-bg-subtle, rgba(255, 255, 255, 0.58));
  border: 1px solid var(--liquid-border, rgba(255, 255, 255, 0.65));
  box-shadow:
    var(--liquid-highlight-subtle, inset 0 1px 0 rgba(255, 255, 255, 0.55)), var(--liquid-shadow-sm);
  backdrop-filter: var(--glass-filter-sm, blur(18px)) saturate(var(--liquid-saturate, 180%));
  -webkit-backdrop-filter: var(--glass-filter-sm, blur(18px)) saturate(var(--liquid-saturate, 180%));
}

.imgedit-tool {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 7px 2px;
  border: 1px solid transparent;
  border-radius: 18px;
  background: transparent;
  color: var(--liquid-text-secondary, #6e6e73);
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  transition:
    background-color 0.18s ease,
    color 0.18s ease,
    transform 0.14s ease;
}

.imgedit-tool:active:not(:disabled) {
  transform: scale(0.95);
}

/* 选中态走实心蓝（= 发帖器 .composer-action-btn.active 的同一口径） */
.imgedit-tool.is-on {
  background: var(--apple-blue, var(--boh-accent));
  color: #fff;
}

.imgedit-tool:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.imgedit-fade-enter-active,
.imgedit-fade-leave-active {
  transition: opacity 0.22s ease;
}

.imgedit-fade-enter-from,
.imgedit-fade-leave-to {
  opacity: 0;
}

/* ── 横屏：面板挪到右侧竖排 ──────────────────────────────────────────────
 * 横屏唯一充裕的是横向空间，而底部 sheet 吃掉的正是照片最缺的高度：
 * 修前 1440×900 下舞台只剩 331px 高（照片还被裁掉 54px），844×390 的手机横屏
 * 更只剩 45px。这里把 sheet 变成右侧一列，照片拿走整条高度，两边互不遮挡。
 *
 * ⚠️ 只在编辑态生效（确认页是一屏一张大图的横滑，不需要侧栏）。 */
@media (min-width: 901px), (orientation: landscape) and (max-height: 620px) {
  .imgedit-card.is-editor {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas:
      'head'
      'stage'
      'toolbar';
  }

  .imgedit-card.is-editor.has-sheet {
    grid-template-columns: minmax(0, 1fr) 268px;
    grid-template-areas:
      'head head'
      'stage side'
      'toolbar toolbar';
  }

  .imgedit-card.is-editor > .imgedit-head {
    grid-area: head;
  }

  .imgedit-card.is-editor > .imgedit-stage {
    grid-area: stage;
    margin: 10px 8px 6px 12px;
  }

  .imgedit-card.is-editor > .imgedit-sheet {
    grid-area: side;
    display: flex;
    flex-direction: column;
    min-height: 0;
    margin: 10px 12px 6px 0;
    overflow: hidden;
  }

  .imgedit-card.is-editor > .imgedit-toolbar {
    grid-area: toolbar;
  }

  /* 侧栏里的滤镜/贴纸改成竖排栅格：一行 3 个，超出的纵向滚动 */
  .imgedit-card.is-editor .imgedit-chips {
    flex: 1;
    min-height: 0;
    flex-wrap: wrap;
    align-content: flex-start;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    padding-bottom: 0;
  }

  /* 旋转面板三个按钮在窄列里横排会挤成三条细缝，改竖排 */
  .imgedit-card.is-editor .imgedit-sheet-row {
    flex-direction: column;
    gap: 6px;
  }

  .imgedit-card.is-editor .imgedit-sheet-row .imgedit-sheet-btn {
    flex: 0 0 auto;
  }

  /* 强度条固定在侧栏底部，不跟着 chip 一起滚 */
  .imgedit-card.is-editor .imgedit-strength {
    flex: 0 0 auto;
    margin-top: 6px;
  }

  /* 微调展开时侧栏只有 244px 高：chip 条继续保持「自己滚」（否则四行 chip
     会把强度与微调全推到可视区之外，实测滑块整块跑到屏幕外），
     微调区则压到约两行半并自己滚 —— 两块各自有边界，比一个长列表好找。 */
  .imgedit-card.is-editor .imgedit-chips {
    /* 一整行 chip（缩略图 + 标签）刚好 58px：只露半行会让人以为标签丢了 */
    min-height: 68px;
  }

  .imgedit-card.is-editor .imgedit-tune-grid {
    flex: 0 0 auto;
    max-height: 68px;
    overflow-y: auto;
  }

  .imgedit-card.is-editor .imgedit-sheet-hint {
    flex: 0 0 auto;
  }
}

/* 手机横屏 / 矮窗口：头部与工具条压缩，再给照片腾 40px */
@media (orientation: landscape) and (max-height: 620px) {
  .imgedit-card.is-editor > .imgedit-head {
    padding: 7px 12px;
  }

  .imgedit-card.is-editor .imgedit-title {
    font-size: 14px;
  }

  .imgedit-card.is-editor > .imgedit-toolbar {
    margin: 0 12px 10px;
    padding: 4px;
  }

  .imgedit-card.is-editor .imgedit-tool {
    flex-direction: row;
    justify-content: center;
    gap: 6px;
    padding: 6px 4px;
    border-radius: 16px;
    font-size: 11.5px;
  }

  .imgedit-card.is-editor.has-sheet {
    grid-template-columns: minmax(0, 1fr) 212px;
  }

  .imgedit-card.is-editor .imgedit-chip-thumb {
    width: 44px;
    height: 44px;
  }

  .imgedit-card.is-editor .imgedit-chip {
    padding: 2px;
  }

  .imgedit-card.is-editor .imgedit-chip-label {
    font-size: 10px;
  }
}

/* ── 桌面：卡片居中限宽，与发帖器桌面态的 860px 内容宽对齐 ── */
@media (min-width: 901px) {
  .imgedit-overlay {
    align-items: center;
    padding: 24px;
  }

  .imgedit-card {
    flex: 0 1 auto;
    width: min(860px, 100%);
    height: min(660px, calc(100vh - 48px));
  }

  .imgedit-slide img {
    max-width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .imgedit-fade-enter-active,
  .imgedit-fade-leave-active {
    transition: none;
  }

  .imgedit-dot,
  .imgedit-pill,
  .imgedit-action,
  .imgedit-tool,
  .imgedit-chip {
    transition: none;
  }
}
</style>
