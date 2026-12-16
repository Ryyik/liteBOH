<template>
  <Transition name="cloud-composer">
    <div v-if="open" class="composer-overlay" @click.self="emit('close')">
      <section
        class="composer-panel liquid-glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-composer-title"
      >
        <header class="composer-head">
          <div class="composer-head-text">
            <p class="composer-date">{{ todayLabel }}</p>
            <h3 id="cloud-composer-title">{{ heading }}</h3>
            <p v-if="subtitle" class="composer-sub">{{ subtitle }}</p>
          </div>
          <button type="button" class="composer-close" aria-label="关闭手记" @click="emit('close')">
            <X :size="18" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </header>

        <div class="composer-body">
          <input
            :value="title"
            type="text"
            class="composer-title-input"
            maxlength="120"
            placeholder="给这篇手记起个标题…"
            aria-label="手记标题"
            @input="onTitleInput"
          />

          <textarea
            ref="textareaRef"
            :value="text"
            class="composer-text-input"
            rows="5"
            placeholder="今天发生了什么？此刻在想些什么？"
            aria-label="手记正文"
            @input="onTextInput"
            @keydown.meta.enter.prevent="emit('publish')"
            @keydown.ctrl.enter.prevent="emit('publish')"
          ></textarea>

          <!-- 心情抽屉：默认收起，由父组件的 moodTrayOpen 控制。
               开合走高度 + 透明度过渡（.cp-tray-*，探针 S 直接读 animationName）。 -->
          <Transition name="cp-tray">
            <div v-if="moodTrayOpen" class="mood-tray" role="radiogroup" aria-label="记录心情">
              <button
                type="button"
                class="mood-chip"
                :class="{ active: !mood }"
                role="radio"
                :aria-checked="!mood"
                @click="chooseMood('')"
              >
                不标注
              </button>
              <button
                v-for="item in moods"
                :key="item.value"
                type="button"
                class="mood-chip"
                :class="{ active: mood === item.value }"
                role="radio"
                :aria-checked="mood === item.value"
                :title="item.hint || undefined"
                @click="chooseMood(item.value)"
              >
                <span class="mood-chip-icon" aria-hidden="true">{{ item.icon }}</span>
                <span>{{ item.value }}</span>
              </button>
            </div>
          </Transition>

          <!-- 已选图片：3 列 1:1 圆角网格；空态整块不渲染，不占多余高度。 -->
          <Transition name="cp-strip">
            <div v-if="images.length" class="upload-strip">
              <TransitionGroup name="cp-thumb">
                <div v-for="image in images" :key="image.url" class="upload-card">
                  <img
                    :src="image.src || image.url"
                    :alt="image.alt || '手记图片'"
                    class="upload-thumb"
                    loading="lazy"
                    draggable="false"
                  />
                  <button
                    type="button"
                    class="remove-image-btn"
                    aria-label="移除这张图片"
                    @click="emit('remove-image', image.url)"
                  >
                    <X :size="12" :stroke-width="2.6" aria-hidden="true" />
                  </button>
                </div>
              </TransitionGroup>
            </div>
          </Transition>

          <!-- 上传进度（瞬时状态，不算常驻按钮） -->
          <Transition name="cp-status">
            <div v-if="uploading" class="composer-status">
              <div
                class="composer-status-track"
                role="progressbar"
                aria-label="图片上传进度"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="progressPercent"
              >
                <div class="composer-status-fill" :style="{ width: `${progressPercent}%` }"></div>
              </div>
              <span class="composer-status-text">{{ statusText }}</span>
              <button type="button" class="composer-text-btn" @click="emit('cancel-upload')">
                取消
              </button>
            </div>
          </Transition>

          <!-- 上传失败：把真实原因写出来（文件名 + 原因），超过 4 条折叠成一行。 -->
          <Transition name="cp-status">
            <div v-if="!uploading && failedCount > 0" class="composer-status is-error" role="alert">
              <div class="composer-failed">
                <strong class="composer-failed-title">{{ failedTitle }}</strong>
                <ul v-if="failedItems.length || failedMoreCount > 0" class="composer-failed-list">
                  <li v-for="(item, index) in failedItems" :key="`${item.name}-${index}`">
                    <span class="composer-failed-name">{{ item.name }}</span>
                    <span class="composer-failed-reason">{{ item.error }}</span>
                  </li>
                  <li v-if="failedMoreCount > 0" class="composer-failed-more">
                    另有 {{ failedMoreCount }} 张同样原因失败
                  </li>
                </ul>
              </div>
              <button type="button" class="composer-text-btn" @click="emit('retry-uploads')">
                重试
              </button>
            </div>
          </Transition>
        </div>

        <footer class="composer-foot">
          <input
            ref="fileInputRef"
            type="file"
            class="hidden-file-input"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            data-testid="cloud-composer-file-input"
            @change="onFileChange"
          />
          <button
            type="button"
            class="composer-tool"
            :disabled="uploading"
            @click="openImagePicker"
          >
            <ImagePlus :size="18" :stroke-width="1.9" aria-hidden="true" />
            <span>图片</span>
            <span v-if="images.length" class="composer-tool-count">{{ images.length }}</span>
          </button>
          <button
            type="button"
            class="composer-tool"
            :class="{ 'is-on': Boolean(mood) }"
            :aria-expanded="moodTrayOpen ? 'true' : 'false'"
            @click="emit('toggle-mood-tray')"
          >
            <Smile :size="18" :stroke-width="1.9" aria-hidden="true" />
            <span>{{ moodLabel }}</span>
          </button>
          <button
            type="button"
            class="composer-submit"
            :disabled="publishing || !canSubmit"
            @click="emit('publish')"
          >
            {{ submitLabel }}
          </button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<script setup>
/**
 * Cloud+「手记」发布 / 上传面板（Apple Journal 风格，自包含）。
 *
 * 契约（与 probe-cloud-composer.mjs 对齐，类名 / aria / 文案都别随手改）：
 *   · 整块由父组件的 `open` 驱动，内部 `<Transition name="cloud-composer">` + v-if；
 *   · `.composer-overlay` 是 fixed 半透明遮罩，点自身 emit('close')、自身不滚动；
 *   · `.composer-panel.liquid-glass` 材质完全来自全局 `.liquid-glass`（背景 / 模糊 /
 *     暗色 token 都在那边），本组件不写 background / backdrop-filter 覆盖它；
 *   · `.composer-body` 是唯一滚动体，头尾常驻 —— 横屏 844×390 / 740×320 下
 *     保存按钮必须始终在视口内；
 *   · 常驻按钮只有 4 个：关闭 / 图片 / 心情 / 保存（心情胶囊在抽屉里，不算常驻）；
 *   · 正文多字扩展走全站唯一实现 useAutoGrowTextarea，上限只写在下方 CSS 的
 *     `.composer-text-input { max-height }`（JS 不写第二份像素）。
 *
 * 暗色：文字 / 描边一律走 --liquid-* 与 .cloud-page 重映射过的 --apple-*，
 * 本文件不写 [data-theme='dark'] 覆盖块，也不在暗色块里塞裸色值。
 */
import { computed, ref } from 'vue';
import { ImagePlus, Smile, X } from 'lucide-vue-next';
import { useAutoGrowTextarea } from '@/composables/useAutoGrowTextarea.js';

const props = defineProps({
  open: {
    type: Boolean,
    required: true,
  },
  title: {
    type: String,
    default: '',
  },
  text: {
    type: String,
    default: '',
  },
  mood: {
    type: String,
    default: '',
  },
  moods: {
    type: Array,
    default: () => [],
  },
  moodTrayOpen: {
    type: Boolean,
    default: false,
  },
  images: {
    type: Array,
    default: () => [],
  },
  uploading: {
    type: Boolean,
    default: false,
  },
  uploadPhase: {
    type: String,
    default: 'uploading',
  },
  uploadProgress: {
    type: Number,
    default: 0,
  },
  failedItems: {
    type: Array,
    default: () => [],
  },
  failedCount: {
    type: Number,
    default: 0,
  },
  publishing: {
    type: Boolean,
    default: false,
  },
  canSubmit: {
    type: Boolean,
    default: false,
  },
  subtitle: {
    type: String,
    default: '',
  },
});

const emit = defineEmits([
  'update:title',
  'update:text',
  'update:mood',
  'toggle-mood-tray',
  'close',
  'publish',
  'select-images',
  'remove-image',
  'cancel-upload',
  'retry-uploads',
]);

const fileInputRef = ref(null);

/* 正文「多字扩展」：全站唯一实现。传 getter 而不是 `() => unref(text)` ——
   后者让 watcher 依赖恒为同一个函数、永不触发（见 composable 文件头注释）。 */
const { textareaRef } = useAutoGrowTextarea({
  value: () => props.text,
});

const todayLabel = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
}).format(new Date());

const heading = computed(() => props.title || '新手记');

const selectedMood = computed(() => {
  const list = Array.isArray(props.moods) ? props.moods : [];
  return list.find((item) => item && item.value === props.mood) || null;
});

const moodLabel = computed(() => {
  if (!props.mood) return '心情';
  const icon = selectedMood.value?.icon;
  return icon ? `${icon} ${props.mood}` : props.mood;
});

const progressPercent = computed(() => {
  const value = Number(props.uploadProgress);
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
});

const statusText = computed(
  () => `${props.uploadPhase === 'compressing' ? '压缩中' : '上传中'} ${progressPercent.value}%`,
);

/* 失败标题直接算成整串：探针按 textContent.includes('N 张图片上传失败') 断言，
   模板里留换行/缩进会夹进空白。 */
const failedTitle = computed(() => `${props.failedCount} 张图片上传失败`);

const failedMoreCount = computed(() => {
  const listed = Array.isArray(props.failedItems) ? props.failedItems.length : 0;
  return Math.max(0, props.failedCount - listed);
});

const submitLabel = computed(() => (props.publishing ? '保存中…' : '保存'));

const onTitleInput = (event) => {
  emit('update:title', event.target.value);
};

const onTextInput = (event) => {
  emit('update:text', event.target.value);
};

const chooseMood = (value) => {
  emit('update:mood', value === props.mood ? '' : value);
};

const openImagePicker = () => {
  if (props.uploading) return;
  fileInputRef.value?.click();
};

const onFileChange = (event) => {
  const input = event.target;
  const files = Array.from(input.files || []);
  if (files.length) emit('select-images', files);
  // 清空 value：重选同一文件时 change 仍会触发
  input.value = '';
};
</script>

<style scoped>
/* ================================================================
   Cloud+ 手记发布面板（Apple Journal 风格）
   ================================================================
   材质（背景 / 边框 / 阴影 / backdrop-filter）来自全局 `.liquid-glass`，
   本组件**不写** background / backdrop-filter 覆盖它；
   颜色一律走 --liquid-*（tokens.css 已按 [data-theme] 翻转）与 .cloud-page
   重映射过的 --apple-*，因此不需要暗色覆盖块。
   ================================================================ */

.composer-overlay {
  position: fixed;
  inset: 0;
  z-index: 11200;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  /* 竖屏底部抽屉：上方留一条缝、贴底；--kb-inset 是键盘高度真源 */
  --cp-sheet-top-gap: 20px;
  padding: var(--cp-sheet-top-gap) 0 var(--kb-inset, 0px);
  overflow: hidden;
  overscroll-behavior: contain;
  /* 错误提示用的危险色：只定义一次，下面用 color-mix 派生浓度 */
  --cp-danger: var(--apple-red, var(--boh-danger));
  /* 遮罩在亮/暗两套主题下同用这一档深色（不写主题分支） */
  background: rgba(15, 23, 42, 0.24);
}

.composer-panel.liquid-glass {
  display: flex;
  flex-direction: column;
  width: 100%;
  /* dvh 而不是 vh：iOS 地址栏收放时 vh 不跟着变；再扣掉顶缝与键盘 */
  max-height: calc(100dvh - var(--cp-sheet-top-gap) - var(--kb-inset, 0px));
  margin: 0 auto;
  border: 0;
  border-radius: 28px 28px 0 0;
  overflow: hidden;
  will-change: transform;
}

/* ---- 头 ---- */
.composer-head {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 18px 20px 8px;
}

.composer-head-text {
  min-width: 0;
}

.composer-date {
  margin: 0 0 3px;
  font-size: 11.5px;
  line-height: 1.3;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--liquid-text-tertiary);
}

.composer-head h3 {
  margin: 0;
  font-size: 19px;
  line-height: 1.25;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--liquid-text-primary);
}

.composer-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--liquid-text-secondary);
}

.composer-close {
  appearance: none;
  -webkit-appearance: none;
  flex: none;
  margin-left: auto;
  width: 34px;
  height: 34px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--liquid-radius-pill, 999px);
  border: 1px solid var(--liquid-border-hairline);
  background: var(--liquid-bg-nested);
  color: var(--liquid-text-secondary);
  font: inherit;
  line-height: 1;
  cursor: pointer;
  transition:
    background var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease;
}

.composer-close:hover {
  background: var(--liquid-bg-strong);
  color: var(--liquid-text-primary);
}

/* ---- 正文区（唯一滚动容器）---- */
.composer-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 2px 20px 12px;
}

/* 子元素一律不参与 flex 收缩：内容超高时应当整块滚，而不是把 textarea 压扁 */
.composer-body > * {
  flex: none;
}

/* Apple Journal 式大标题输入：约占满一行 */
.composer-title-input {
  width: 100%;
  margin: 0;
  padding: 4px 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  font-size: 22px;
  line-height: 1.3;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--liquid-text-primary);
}

.composer-title-input::placeholder {
  color: var(--liquid-text-tertiary);
  font-weight: 600;
}

/* 高度由 composables/useAutoGrowTextarea.js 写内联 px，上限**只**声明在这里
   （JS 读 getComputedStyle 取用，不写第二份像素值）。
   40vh / 32vh：短横屏下让面板整体仍能装进视口，超出部分在框内滚动。 */
.composer-text-input {
  width: 100%;
  min-height: 88px;
  max-height: 40vh;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  resize: none;
  font-family: inherit;
  font-size: 15px;
  line-height: 1.65;
  color: var(--liquid-text-primary);
}

.composer-title-input:focus,
.composer-text-input:focus {
  outline: none;
}

.composer-text-input::placeholder {
  color: var(--liquid-text-tertiary);
}

/* ---- 心情抽屉 ---- */
.mood-tray {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px;
  border-radius: 18px;
  background: var(--liquid-bg-nested);
}

.mood-chip {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 7px 12px;
  border-radius: var(--liquid-radius-pill, 999px);
  border: 1px solid transparent;
  /* 比面板再深一档：胶囊若与面板同底会完全融进去（只剩文字） */
  background: color-mix(in srgb, var(--liquid-text-primary) 7%, transparent);
  color: var(--liquid-text-secondary);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.2;
  font-weight: 500;
  cursor: pointer;
  transition:
    background var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease;
}

.mood-chip:hover {
  color: var(--liquid-text-primary);
  background: color-mix(in srgb, var(--liquid-text-primary) 11%, transparent);
}

.mood-chip.active {
  background: var(--liquid-text-primary);
  color: var(--liquid-bg);
  font-weight: 600;
}

.mood-chip-icon {
  font-size: 13px;
  line-height: 1;
}

/* ---- 已选图片：3 列 1:1 圆角网格 ---- */
.upload-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.upload-card {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 16px;
  overflow: hidden;
  background: var(--liquid-bg-nested);
}

.upload-thumb {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.remove-image-btn {
  appearance: none;
  -webkit-appearance: none;
  position: absolute;
  top: 6px;
  right: 6px;
  width: 24px;
  height: 24px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--liquid-radius-pill, 999px);
  background: rgba(15, 23, 42, 0.62);
  color: #ffffff;
  font: inherit;
  line-height: 1;
  cursor: pointer;
  transition: background var(--duration-fast, 180ms) ease;
}

.remove-image-btn:hover {
  background: rgba(15, 23, 42, 0.82);
}

/* ---- 上传进度 / 失败（瞬时状态，不是常驻按钮）---- */
.composer-status {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--liquid-text-secondary);
}

.composer-status-track {
  flex: 1;
  height: 4px;
  border-radius: var(--liquid-radius-pill, 999px);
  background: color-mix(in srgb, var(--liquid-text-primary) 10%, transparent);
  overflow: hidden;
}

.composer-status-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--apple-blue, var(--boh-accent));
  transition: width 200ms linear;
}

.composer-status-text {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.composer-text-btn {
  appearance: none;
  -webkit-appearance: none;
  flex: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--apple-blue, var(--boh-accent));
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.4;
  font-weight: 600;
  cursor: pointer;
}

.composer-text-btn:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.composer-status.is-error {
  align-items: flex-start;
  width: 100%;
  padding: 10px 12px;
  border-radius: var(--liquid-radius-md, 16px);
  background: color-mix(in srgb, var(--cp-danger) 7%, transparent);
  /* 错误行是「内容」而不是徽标：失败时它可能占两行，需要能跟着 .composer-body 滚 */
}

.composer-failed {
  flex: 1 1 auto;
  min-width: 0;
}

.composer-failed-title {
  display: block;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--liquid-text-primary);
}

.composer-failed-list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.composer-failed-list li {
  font-size: 12px;
  line-height: 1.45;
}

.composer-failed-name {
  color: var(--liquid-text-primary);
  font-weight: 550;
  word-break: break-all;
}

.composer-failed-name::after {
  content: ' · ';
  color: var(--liquid-text-tertiary);
}

/* 原因用次级色但不缩到看不见（6~14 字的限流文案要和文件名拉开主次） */
.composer-failed-reason {
  color: var(--liquid-text-secondary);
  font-weight: 600;
  word-break: break-all;
}

.composer-failed-more {
  color: var(--liquid-text-tertiary);
}

/* ---- 底栏：常驻，不参与滚动 ---- */
.composer-foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--liquid-border-hairline);
}

/* 文件选择器的真实入口在底栏里，视觉上必须完全消失（否则会渲染浏览器原生文案） */
.hidden-file-input {
  display: none;
}

.composer-tool {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  margin: 0;
  padding: 0 12px;
  border-radius: var(--liquid-radius-pill, 999px);
  border: 1px solid var(--liquid-border-hairline);
  background: var(--liquid-bg-strong);
  color: var(--liquid-text-secondary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background var(--duration-fast, 180ms) ease,
    color var(--duration-fast, 180ms) ease,
    border-color var(--duration-fast, 180ms) ease;
}

.composer-tool:hover:not(:disabled) {
  color: var(--liquid-text-primary);
}

.composer-tool:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.composer-tool.is-on {
  color: var(--apple-blue, var(--boh-accent));
  border-color: color-mix(in srgb, var(--apple-blue, var(--boh-accent)) 34%, transparent);
  background: color-mix(in srgb, var(--apple-blue, var(--boh-accent)) 10%, transparent);
}

.composer-tool-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--liquid-radius-pill, 999px);
  background: var(--apple-blue, var(--boh-accent));
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.composer-submit {
  appearance: none;
  -webkit-appearance: none;
  margin: 0 0 0 auto;
  height: 38px;
  padding: 0 22px;
  border: 0;
  border-radius: var(--liquid-radius-pill, 999px);
  background: var(--apple-blue, var(--boh-accent));
  color: #ffffff;
  font-family: inherit;
  font-size: 14px;
  line-height: 1;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background var(--duration-fast, 180ms) ease,
    transform var(--duration-press, 160ms) ease;
}

.composer-submit:hover:not(:disabled) {
  background: var(
    --apple-blue-hover,
    var(--boh-accent-strong, var(--apple-blue, var(--boh-accent)))
  );
}

.composer-submit:active:not(:disabled) {
  transform: scale(0.97);
}

.composer-submit:disabled {
  /* 玻璃底上的 42% 白几乎看不见，禁用态必须换成「压暗一档」的填充才读得出来 */
  background: color-mix(in srgb, var(--liquid-text-primary) 9%, transparent);
  color: var(--liquid-text-tertiary);
  cursor: not-allowed;
}

/* ---- 进出场 ---- */
.cloud-composer-enter-active {
  animation: cloudComposerScrimIn 200ms ease both;
}

.cloud-composer-leave-active {
  animation: cloudComposerScrimOut 160ms ease both;
}

.cloud-composer-enter-active .composer-panel {
  animation: cloudComposerRise 320ms var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)) both;
}

.cloud-composer-leave-active .composer-panel {
  animation: cloudComposerFall 180ms var(--ease-in-out, cubic-bezier(0.77, 0, 0.175, 1)) both;
}

@keyframes cloudComposerScrimIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes cloudComposerScrimOut {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes cloudComposerRise {
  from {
    opacity: 0;
    transform: translateY(24px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes cloudComposerFall {
  from {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  to {
    opacity: 0;
    transform: translateY(16px) scale(0.99);
  }
}

/* ---- 心情抽屉：高度 + 淡入（探针 S 读 animationName，必须保留 cpTrayHeight 关键词） ---- */
.cp-tray-enter-active,
.cp-tray-leave-active {
  transition:
    opacity var(--duration-fast, 180ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)),
    transform var(--duration-fast, 180ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
  /* 高度不能写 transition：auto→auto 之间没有可插值的中间值。
     这里用 max-height 关键帧做「展开/收起」，上限 260px 大于抽屉真实高度上限。 */
  overflow: hidden;
}

.cp-tray-enter-from,
.cp-tray-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.cp-tray-enter-active {
  animation: cpTrayHeightIn var(--duration-base, 240ms)
    var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)) both;
}

.cp-tray-leave-active {
  animation: cpTrayHeightOut var(--duration-fast, 180ms)
    var(--ease-in-out, cubic-bezier(0.77, 0, 0.175, 1)) both;
}

@keyframes cpTrayHeightIn {
  from {
    max-height: 0;
  }
  to {
    max-height: 260px;
  }
}

@keyframes cpTrayHeightOut {
  from {
    max-height: 260px;
  }
  to {
    max-height: 0;
  }
}

/* ---- 图片网格：整条淡入 + 轻微上浮 ---- */
.cp-strip-enter-active,
.cp-strip-leave-active {
  transition:
    opacity var(--duration-base, 240ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)),
    transform var(--duration-base, 240ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
}

.cp-strip-enter-from,
.cp-strip-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

/* ---- 单张缩略图：淡入 + 轻微放大（不参与布局动画） ---- */
.cp-thumb-enter-active,
.cp-thumb-leave-active {
  transition:
    opacity var(--duration-base, 240ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)),
    transform var(--duration-base, 240ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
}

.cp-thumb-enter-from,
.cp-thumb-leave-to {
  opacity: 0;
  transform: scale(0.86);
}

/* ---- 状态行（上传进度 / 失败）：高度 + 淡入 ---- */
.cp-status-enter-active,
.cp-status-leave-active {
  transition:
    opacity var(--duration-fast, 180ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)),
    transform var(--duration-fast, 180ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
  overflow: hidden;
}

.cp-status-enter-from,
.cp-status-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.cp-status-enter-active {
  animation: cpStatusHeightIn var(--duration-base, 240ms)
    var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)) both;
}

.cp-status-leave-active {
  animation: cpStatusHeightOut var(--duration-fast, 180ms)
    var(--ease-in-out, cubic-bezier(0.77, 0, 0.175, 1)) both;
}

@keyframes cpStatusHeightIn {
  from {
    max-height: 0;
    opacity: 0;
  }
  to {
    max-height: 220px;
    opacity: 1;
  }
}

@keyframes cpStatusHeightOut {
  from {
    max-height: 220px;
    opacity: 1;
  }
  to {
    max-height: 0;
    opacity: 0;
  }
}

/* ---- 宽屏：居中对话框 ---- */
@media (min-width: 900px) {
  .composer-overlay {
    align-items: center;
    padding: 24px;
  }

  .composer-panel.liquid-glass {
    width: min(620px, 100%);
    max-height: min(
      760px,
      calc(100dvh - 48px - env(safe-area-inset-bottom, 0px) - var(--kb-inset, 0px))
    );
    border: 1px solid var(--liquid-border);
    border-radius: var(--liquid-radius-lg, 28px);
  }

  .composer-head {
    padding: 20px 24px 8px;
  }

  .composer-body {
    padding: 2px 24px 12px;
  }

  .composer-foot {
    padding: 12px 24px;
  }
}

/* ---- 横屏手机（844×390 / 740×320）：纵向预算极紧，收留白保单行头与底栏 ---- */
@media (max-height: 560px) {
  .composer-overlay {
    --cp-sheet-top-gap: 8px;
  }

  .composer-head {
    padding: 10px 16px 4px;
  }

  .composer-head h3 {
    font-size: 17px;
  }

  .composer-date,
  .composer-sub {
    display: none;
  }

  .composer-body {
    padding: 0 16px 6px;
    gap: 6px;
  }

  .composer-title-input {
    padding: 2px 0;
    font-size: 18px;
  }

  .composer-text-input {
    max-height: 32vh;
    min-height: 64px;
  }

  .composer-foot {
    padding: 8px 16px calc(8px + env(safe-area-inset-bottom, 0px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .cloud-composer-enter-active,
  .cloud-composer-leave-active,
  .cloud-composer-enter-active .composer-panel,
  .cloud-composer-leave-active .composer-panel,
  .cp-tray-enter-active,
  .cp-tray-leave-active,
  .cp-strip-enter-active,
  .cp-strip-leave-active,
  .cp-thumb-enter-active,
  .cp-thumb-leave-active,
  .cp-status-enter-active,
  .cp-status-leave-active {
    animation-duration: 0.001ms;
    animation-iteration-count: 1;
    transition-duration: 0.001ms;
  }
}
</style>
