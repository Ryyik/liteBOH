<script setup>
/**
 * StickerPicker — 表情按钮 + 表情面板（发帖器 / 评论框 / 详情页回复共用）。
 *
 * 只管两件事：**什么时候下载**、**选中的 token 吐给谁**。
 * 光标位置、字数上限、发送态全归宿主 —— 三个宿主的输入框结构完全不同，
 * 组件里插手选区就会变成三份 if。
 *
 * 三态（面板内容）：
 *   · 未下载 —— 一张猫图都不加载，只有名字/体积/一个下载按钮。**不点不发请求。**
 *   · 下载中 —— 真实进度（n/50），可以继续写，不阻塞。
 *   · 已下载 —— 5 列静帧网格，点一下插一个 token，面板不关（连续选是刚需）。
 *
 * 壳用 BohDropdown 的 panel 变体：定位/翻转/窄屏上拉/外点/Esc/焦点归还全在壳里，
 * 也避免了自写 Teleport 撞 `check:overlay-ratchet`。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Download, RotateCw, Sticker, Trash2, X } from 'lucide-vue-next';
import BohDropdown from '@/components/ui/BohDropdown.vue';
import { STICKER_IDS, STICKER_PACK } from '@/config/sticker-pack.js';
import { useStickerPack } from '@/composables/useStickerPack.js';

const props = defineProps({
  disabled: { type: Boolean, default: false },
  placement: { type: String, default: 'top-end' },
  /**
   * 按钮形态（**样式必须留在这个组件里**）：
   * 宿主给自己的 CSS 都带 `[data-v-xxx]`，而 scope id 只传到子组件的**根元素**，
   * 传进来的 class 落在这颗按钮上匹配不到任何宿主规则 —— 实测结果是
   * 「composer-action-btn 加上了，但 padding 仍是 1px 6px、min-height 是 auto」。
   * 所以外观由 variant 决定，宿主只负责定位（margin / absolute）。
   *   · `bar`   —— 发帖器底栏：与「图片 / 智能整理」同一套胶囊几何；
   *   · `ghost` —— 评论框 / 详情页：圆形幽灵按钮，尺寸由宿主用 --sticker-ghost-size 给。
   */
  variant: {
    type: String,
    default: 'ghost',
    validator: (value) => ['bar', 'ghost'].includes(value),
  },
  iconSize: { type: Number, default: 19 },
  /** 已达单帖上限：网格变暗且点击无效 */
  atLimit: { type: Boolean, default: false },
});

const emit = defineEmits(['insert', 'open']);

const open = ref(false);
const confirmingRemove = ref(false);
let confirmTimer = null;

onBeforeUnmount(() => {
  if (confirmTimer) clearTimeout(confirmTimer);
});

const {
  status,
  progress,
  progressPercent,
  errorText,
  stillUrls,
  panelSizeLabel,
  downloadStickerPack,
  removeStickerPack,
  loadStickerStillUrls,
} = useStickerPack();

const ids = STICKER_IDS;
const count = STICKER_PACK.count;

const gridReady = computed(() => Object.keys(stillUrls.value).length > 0);
const isBusy = computed(() => status.value === 'downloading');

watch(open, (value) => {
  if (value) {
    emit('open');
    if (status.value === 'ready') loadStickerStillUrls();
  } else {
    confirmingRemove.value = false;
    if (confirmTimer) {
      clearTimeout(confirmTimer);
      confirmTimer = null;
    }
  }
});

const startDownload = () => {
  downloadStickerPack().then(() => {
    if (status.value === 'ready') loadStickerStillUrls();
  });
};

const askRemove = () => {
  if (confirmingRemove.value) {
    confirmingRemove.value = false;
    if (confirmTimer) clearTimeout(confirmTimer);
    confirmTimer = null;
    removeStickerPack();
    return;
  }
  confirmingRemove.value = true;
  confirmTimer = setTimeout(() => {
    confirmingRemove.value = false;
    confirmTimer = null;
  }, 2600);
};

/** 只吐 **id**（'07'），不吐 token —— 宿主把它塞进自己的输入框，
    token 只在「DOM → 存库字符串」那一步由序列化统一生成。 */
const insert = (id) => {
  if (props.atLimit) return;
  emit('insert', id);
};
</script>

<template>
  <BohDropdown
    v-model="open"
    variant="panel"
    :placement="placement"
    min-width="320px"
    label="表情包"
  >
    <template #trigger="{ open: isOpen, toggle }">
      <button
        type="button"
        class="sticker-trigger"
        :class="[`sticker-trigger--${variant}`, { 'is-open': isOpen }]"
        :disabled="disabled"
        title="表情"
        aria-label="表情"
        :aria-expanded="isOpen"
        aria-haspopup="menu"
        @click="toggle"
      >
        <Sticker :size="iconSize" :stroke-width="1.9" aria-hidden="true" />
        <span
          v-if="status === 'idle' || status === 'error'"
          class="sticker-trigger-dot"
          aria-hidden="true"
        ></span>
      </button>
    </template>

    <template #head="{ close }">
      <div class="sticker-head">
        <div class="sticker-head-title">
          <span class="sticker-name">{{ STICKER_PACK.label }}</span>
          <span class="sticker-meta">
            {{ status === 'ready' ? `${count} 张 · 已下载` : `面板 ${panelSizeLabel}` }}
          </span>
        </div>
        <div class="sticker-head-actions">
          <button
            v-if="status === 'ready'"
            type="button"
            class="sticker-head-btn"
            :class="{ 'is-confirming': confirmingRemove }"
            :aria-label="confirmingRemove ? '确认删除本机表情包' : '删除本机表情包'"
            @click="askRemove"
          >
            <template v-if="confirmingRemove">确认移除</template>
            <Trash2 v-else :size="15" :stroke-width="2" aria-hidden="true" />
          </button>
          <button type="button" class="sticker-head-btn" aria-label="关闭" @click="close()">
            <X :size="16" :stroke-width="2" aria-hidden="true" />
          </button>
        </div>
      </div>
    </template>

    <template #default>
      <!-- 未下载：零请求，只有一个按钮 -->
      <div
        v-if="status === 'idle' || status === 'unknown' || status === 'unsupported'"
        class="sticker-empty"
      >
        <div class="sticker-empty-art" aria-hidden="true">
          <Sticker :size="26" :stroke-width="1.6" />
        </div>
        <p class="sticker-empty-title">还没下载表情面板</p>
        <p class="sticker-empty-desc">
          {{ count }} 张表情，下载后可以插到帖子和评论里。只在你点这一刻下载，之后可随时移除。
        </p>
        <button
          type="button"
          class="sticker-download-btn"
          :disabled="status === 'unsupported'"
          @click="startDownload"
        >
          <Download :size="15" :stroke-width="2.2" aria-hidden="true" />
          <span>{{
            status === 'unsupported' ? '当前环境不支持本机缓存' : `下载表情面板 · ${panelSizeLabel}`
          }}</span>
        </button>
      </div>

      <!-- 下载中：真实进度 -->
      <div v-else-if="isBusy" class="sticker-progress">
        <div class="sticker-progress-head">
          <span>正在下载表情…</span>
          <span class="sticker-progress-count">{{ progress.done }} / {{ progress.total }}</span>
        </div>
        <div
          class="sticker-progress-track"
          role="progressbar"
          :aria-valuenow="progressPercent"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <span class="sticker-progress-fill" :style="{ width: `${progressPercent}%` }"></span>
        </div>
        <p class="sticker-hint">下载中可以继续写，不会打断。</p>
      </div>

      <!-- 失败：给重试，不丢已下好的部分 -->
      <div v-else-if="status === 'error'" class="sticker-empty">
        <p class="sticker-empty-title">下载没完成</p>
        <p class="sticker-empty-desc">{{ errorText }}。已经下好的部分会保留，重试从断点继续。</p>
        <button type="button" class="sticker-download-btn" @click="startDownload">
          <RotateCw :size="15" :stroke-width="2.2" aria-hidden="true" />
          <span>重试</span>
        </button>
      </div>

      <!-- 已下载：网格 -->
      <template v-else>
        <div class="sticker-grid" :class="{ 'is-limit': atLimit }">
          <button
            v-for="id in ids"
            :key="id"
            type="button"
            class="sticker-cell"
            :disabled="atLimit"
            :aria-label="`插入表情 ${id}`"
            @click="insert(id)"
          >
            <img
              v-if="stillUrls[id]"
              :src="stillUrls[id]"
              :alt="`表情 ${id}`"
              width="48"
              height="48"
              loading="lazy"
              decoding="async"
            />
            <span v-else class="sticker-cell-skeleton" aria-hidden="true"></span>
          </button>
        </div>
        <p v-if="gridReady" class="sticker-foot">
          {{ atLimit ? `单条最多 ${STICKER_PACK.maxPerPost} 个表情` : '点一下插入 · 可连续选' }}
        </p>
      </template>
    </template>
  </BohDropdown>
</template>

<style scoped>
.sticker-trigger {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition:
    background-color var(--duration-fast, 180ms) ease,
    border-color var(--duration-fast, 180ms) ease,
    transform 220ms var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1));
}

/* 底栏变体：几何对齐「图片 / 智能整理」(.composer-action-btn)，
   但**不复用那个类** —— 它属于宿主组件的 scoped 作用域，落不到这颗按钮上。 */
.sticker-trigger--bar {
  min-height: 36px;
  padding: 0 12px;
  border-radius: var(--liquid-radius-pill, 999px);
  color: var(--liquid-text-primary, #1d1d1f);
}

.sticker-trigger--bar:hover:not(:disabled),
.sticker-trigger--bar.is-open {
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
  border-color: var(--liquid-border, rgba(255, 255, 255, 0.65));
}

.sticker-trigger--bar:focus-visible {
  outline: 2px solid var(--apple-blue, var(--boh-accent, #0a84ff));
  outline-offset: 2px;
}

/* 幽灵变体：圆形，直径由宿主经 --sticker-ghost-size 给（评论框 30 / 详情页 28） */
.sticker-trigger--ghost {
  width: var(--sticker-ghost-size, 30px);
  height: var(--sticker-ghost-size, 30px);
  border-radius: 50%;
  color: var(--liquid-text-tertiary, #8b9098);
}

.sticker-trigger--ghost:hover:not(:disabled) {
  color: var(--liquid-text-primary, #1d1d1f);
  background: var(--liquid-bg-subtle, rgba(120, 120, 128, 0.12));
}

/* 键盘聚焦才给环：鼠标点完不该留一圈蓝色（Chrome 默认在按钮上会给）。
   注意面板关闭时 BohDropdown 会把焦点**程序式**还给触发器，Chrome 会把这次
   焦点判成 focus-visible ⇒ 环一定会出现。所以这里做的是「变淡」而不是「去掉」：
   完整对比度的蓝环套在 28px 图标上像被选中了。 */
.sticker-trigger--ghost:focus {
  outline: none;
}

.sticker-trigger--ghost:focus-visible {
  outline: 2px solid rgba(10, 132, 255, 0.38);
  outline-offset: 1px;
}

.sticker-trigger:active:not(:disabled) {
  transform: scale(0.93);
}

.sticker-trigger:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

/* 未下载的小圆点：纯提示，点按钮不会触发下载。
   位置按**图标**算而不是按按钮算：底栏变体里按钮可能被拉成 80px 宽的格子，
   靠 right:5px 会飘到离图标很远的地方（实测像一颗独立的蓝点）。 */
.sticker-trigger-dot {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(6px, -13px);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--boh-accent, #0a84ff);
  box-shadow: 0 0 0 2px var(--liquid-bg, #ffffff);
}

.sticker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.sticker-head-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.sticker-name {
  font-size: 14px;
  font-weight: 800;
}

.sticker-meta {
  font-size: 11px;
  color: var(--liquid-text-secondary, #6e6e73);
  font-variant-numeric: tabular-nums;
}

.sticker-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.sticker-head-btn {
  min-width: 28px;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 999px;
  background: rgba(120, 120, 128, 0.12);
  color: var(--liquid-text-secondary, #6e6e73);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease;
}

.sticker-head-btn:hover {
  background: rgba(120, 120, 128, 0.2);
}

.sticker-head-btn.is-confirming {
  background: rgba(255, 59, 48, 0.14);
  color: #ff3b30;
}

/* ── 未下载 / 失败 ── */
.sticker-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 18px 6px 10px;
  text-align: center;
}

.sticker-empty-art {
  width: 52px;
  height: 52px;
  border-radius: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(120, 120, 128, 0.12);
  color: var(--liquid-text-secondary, #6e6e73);
}

.sticker-empty-title {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
}

.sticker-empty-desc {
  margin: 0;
  max-width: 240px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--liquid-text-secondary, #6e6e73);
}

.sticker-download-btn {
  margin-top: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 16px;
  border: none;
  border-radius: 999px;
  background: var(--boh-accent, #0a84ff);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 220ms var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1));
}

.sticker-download-btn:active:not(:disabled) {
  transform: scale(0.96);
}

.sticker-download-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ── 进度 ── */
.sticker-progress {
  padding: 20px 6px 12px;
}

.sticker-progress-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 8px;
}

.sticker-progress-count {
  color: var(--liquid-text-secondary, #6e6e73);
  font-variant-numeric: tabular-nums;
}

.sticker-progress-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(120, 120, 128, 0.18);
  overflow: hidden;
}

.sticker-progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--boh-accent, #0a84ff);
  transition: width 220ms ease;
}

.sticker-hint,
.sticker-foot {
  margin: 8px 0 0;
  font-size: 11px;
  text-align: center;
  color: var(--liquid-text-secondary, #6e6e73);
}

/* ── 网格 ── */
.sticker-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
  max-height: min(46vh, 320px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 2px;
}

.sticker-grid.is-limit {
  opacity: 0.45;
}

.sticker-cell {
  aspect-ratio: 1;
  border: none;
  border-radius: 12px;
  background: rgba(120, 120, 128, 0.08);
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    transform 180ms var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1)),
    background-color var(--duration-fast, 180ms) ease;
}

.sticker-cell:hover:not(:disabled) {
  background: rgba(120, 120, 128, 0.16);
  transform: translateY(-2px);
}

.sticker-cell:active:not(:disabled) {
  transform: scale(0.94);
}

.sticker-cell:disabled {
  cursor: not-allowed;
}

.sticker-cell img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  pointer-events: none;
}

.sticker-cell-skeleton {
  width: 60%;
  height: 60%;
  border-radius: 10px;
  background: rgba(120, 120, 128, 0.16);
}

@media (max-width: 900px) {
  .sticker-grid {
    grid-template-columns: repeat(5, 1fr);
    gap: 8px;
    max-height: min(42vh, 300px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sticker-trigger,
  .sticker-cell,
  .sticker-download-btn {
    transition: none;
  }
}
</style>
