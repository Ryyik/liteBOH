<script setup>
/**
 * 结算明信片弹窗：把 2026 年度结算（关键词 + 文学短引 + 小猫称号 + 抽奖结果 +
 * 2026 活动 + 个人年度数据）重排成一张 16:9 横版「专属定制明信片」，
 * 用 html2canvas 出 PNG 预览，可保存为图片。
 *
 * 版式：左右对开 —— 左＝活动照片（固定 400px ≈ 1/3 版面）；
 * 右＝纯白信息区（关键词 / 文学短引 / 祝福句 / 小猫称号 / 抽奖礼物 / 2026 活动 / 用户 ID / 数据），
 * 只用细线分隔，不铺玻璃卡片或底色块。
 *
 * 触发：SceneSettlement 抽完奖后自动打开；也可点结算页「保存结算」重开。
 * html2canvas 渲染纪律：明信片源（.ny-pc）内**不用** CSS grid / gap / object-fit /
 * backdrop-filter / 3D transform / 旋转，一律 flex + margin 定位；
 * 颜色用显式 rgb（全局 oklch 令牌会让 html2canvas 解析抛错，参考 Birthday 海报）。
 */
import { nextTick, ref, watch, computed } from 'vue';
import html2canvas from 'html2canvas';
import bgImage from '@/assets/images/boh-journey/2024-playground.webp';
import museumBg from '@/assets/images/boh-journey/2025-museum.webp';
import streetBg from '@/assets/images/2024-1-fangkuai.webp';
import { saveNewYearPostcardChoice } from '@/utils/api/new-year-postcard-api.js';
import BohModal from '@/components/ui/BohModal.vue';

/* 活动数据没有可用封面时的兜底背景（都是活动地标照片） */
const FALLBACK_BACKGROUNDS = [
  { key: 'builtin:playground', url: bgImage, title: '2024 新年游乐场' },
  { key: 'builtin:museum', url: museumBg, title: '方块博物馆' },
  { key: 'builtin:street', url: streetBg, title: '农夫乐事方块街' },
];

const props = defineProps({
  open: { type: Boolean, default: false },
  username: { type: String, default: '' },
  userId: { type: String, default: '' },
  word: { type: String, default: '' },
  quote: { type: String, default: '' },
  quoteSource: { type: String, default: '' },
  blessing: { type: String, default: '' },
  awardTitle: { type: String, default: '' },
  awardReason: { type: String, default: '' },
  catSrc: { type: String, default: '' },
  prizeName: { type: String, default: '' },
  prizeNote: { type: String, default: '' },
  drawDate: { type: String, default: '' },
  activities: { type: Array, default: () => [] },
  backgrounds: { type: Array, default: () => [] },
  stats: { type: Array, default: () => [] },
});
const emit = defineEmits(['close']);

const POSTER_W = 1200;
const POSTER_H = 675;

/* 背景候选：优先用活动照片（随机初选 + 可手动更换），没有则用兜底地标图 */
const candidates = computed(() => {
  const given = (props.backgrounds || []).filter((item) => item && item.url);
  return given.length ? given : FALLBACK_BACKGROUNDS;
});
const bgIndex = ref(0);
const currentBg = computed(() => candidates.value[bgIndex.value] || candidates.value[0]);

const posterRef = ref(null);
const posterUrl = ref('');
const generating = ref(false);
const pendingRegenerate = ref(false);
const errorText = ref('');

function waitForImages(root) {
  const imgs = [...(root?.querySelectorAll('img') || [])];
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise((resolve) => {
          const timer = setTimeout(resolve, 3000);
          const done = () => {
            clearTimeout(timer);
            resolve();
          };
          if (img.complete && img.naturalWidth > 0) {
            done();
            return;
          }
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        }),
    ),
  );
}

async function generate() {
  if (generating.value) {
    pendingRegenerate.value = true;
    return;
  }
  if (!props.open) return;
  generating.value = true;
  pendingRegenerate.value = false;
  errorText.value = '';
  try {
    await nextTick();
    const root = posterRef.value;
    if (!root) throw new Error('poster root missing');
    await waitForImages(root);
    if (document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 800)),
      ]);
    }
    /* html2canvas 1.4.1 量字体基线时会在 body 下临时插一个「隐藏 div + img」，
       全局 preflight 的 img { display: block } 会让那张图掉到第二行，
       导致所有文字在导出图里整体下移约 0.5em（大号字直接叠到下一行）。
       量基线期间把那张临时图恢复成 inline 即可，结束后立即移除。 */
    const metricFix = document.createElement('style');
    /* 全局 preflight 的 `img { display: block }` 在 @layer base 里，本条是不分层样式：
       级联里不分层规则天然压过分层规则，且选择器特异性更高，无需 !important。 */
    metricFix.textContent = 'body > div[style*="visibility: hidden"] > img { display: inline; }';
    document.head.appendChild(metricFix);
    let canvas;
    try {
      canvas = await html2canvas(root, {
        backgroundColor: '#ffffff',
        width: POSTER_W,
        height: POSTER_H,
        scale: 2,
        useCORS: true,
        logging: false,
        onclone: (clonedDoc) => {
          /* 全局样式里有 shadcn oklch 令牌（* { border-color: var(--border) }），
             html2canvas 解析不了 oklch 会直接抛错；只把克隆树里真实算成 oklch 的属性换掉，
             不覆盖我们明信片自己声明的 rgb 色。 */
          const view = clonedDoc.defaultView;
          if (!view) return;
          const fallbacks = {
            borderTopColor: 'rgba(13, 13, 13, 0.2)',
            borderRightColor: 'rgba(13, 13, 13, 0.2)',
            borderBottomColor: 'rgba(13, 13, 13, 0.2)',
            borderLeftColor: 'rgba(13, 13, 13, 0.2)',
            outlineColor: 'rgba(13, 13, 13, 0.2)',
            color: '#0d0d0d',
            backgroundColor: 'transparent',
          };
          clonedDoc.querySelectorAll('.ny-pc, .ny-pc *').forEach((node) => {
            const cs = view.getComputedStyle(node);
            Object.entries(fallbacks).forEach(([prop, safe]) => {
              if (String(cs[prop] || '').includes('oklch')) {
                node.style.setProperty(
                  prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`),
                  safe,
                  'important',
                );
              }
            });
          });
        },
      });
    } finally {
      metricFix.remove();
    }
    posterUrl.value = canvas.toDataURL('image/png');
  } catch {
    posterUrl.value = '';
    errorText.value = '明信片生成失败，请重试';
  } finally {
    generating.value = false;
    if (pendingRegenerate.value && props.open) {
      pendingRegenerate.value = false;
      void generate();
    }
  }
}

function selectBackground(index) {
  if (!props.open || index === bgIndex.value) return;
  if (index < 0 || index >= candidates.value.length) return;
  bgIndex.value = index;
  posterUrl.value = '';
  errorText.value = '';
  void generate();
}

function shuffleBackground() {
  const n = candidates.value.length;
  if (!props.open || n <= 1 || generating.value) return;
  let next = Math.floor(Math.random() * n);
  if (next === bgIndex.value) next = (next + 1) % n;
  selectBackground(next);
}

function savePoster() {
  if (!posterUrl.value) return;
  const link = document.createElement('a');
  link.href = posterUrl.value;
  link.download = `BOH-2026年度结算明信片-${props.word || '新年'}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  /* 用户确认保存：把「关键词 + 背景选择」落库（失败不阻断本机保存） */
  void saveNewYearPostcardChoice({
    userId: props.userId,
    word: props.word,
    bgKey: currentBg.value?.key || '',
    bgTitle: currentBg.value?.title || '',
  });
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      pendingRegenerate.value = false;
      return;
    }
    posterUrl.value = '';
    errorText.value = '';
    /* 每次打开都从活动背景里随机抽一张 */
    const n = candidates.value.length;
    bgIndex.value = n ? Math.floor(Math.random() * n) : 0;
    void generate();
  },
);
</script>

<template>
  <!-- 离屏渲染源：html2canvas 抓取 1200×675（16:9 横版），不进视口。
       浮层壳改走 BohModal（plans/045）：不再手写 Teleport，这一层固定在视口外即可。 -->
  <div v-if="open" class="ny-pc-stage" aria-hidden="true">
    <div ref="posterRef" class="ny-pc">
      <!-- 左：大幅活动照片（约 2/3 版面），关键词 / 引句 / 祝福句直接压在照片左下 -->
      <div class="ny-pc-photo">
        <img class="ny-pc-bg" :src="currentBg.url" alt="" />
        <div class="ny-pc-photo-scrim"></div>

        <div class="ny-pc-hero">
          <div v-if="word" class="ny-pc-keyword">
            <span class="ny-pc-eyebrow">我的 2027 关键词</span>
            <strong class="ny-pc-word">{{ word }}</strong>
          </div>
          <strong v-else class="ny-pc-word ny-pc-word--plain">新年快乐</strong>

          <div class="ny-pc-hero-copy">
            <p v-if="quote" class="ny-pc-quote">{{ quote }}</p>
            <p v-if="quoteSource" class="ny-pc-source">—— {{ quoteSource }}</p>
            <p v-if="blessing" class="ny-pc-bless">{{ blessing }}</p>
          </div>
        </div>
      </div>

      <!-- 右：纯白窄信息栏（称号 / 礼物 / 年度活动 / 用户 ID / 数据） -->
      <div class="ny-pc-info">
        <div class="ny-pc-top">
          <span class="ny-pc-kicker">方块之家 BOH · 2026 年度特刊</span>
          <span class="ny-pc-vol">VOL. 09</span>
        </div>

        <div class="ny-pc-grid">
          <div v-if="awardTitle" class="ny-pc-award">
            <div class="ny-pc-cat">
              <img v-if="catSrc" :src="catSrc" alt="" width="62" height="62" />
            </div>
            <div class="ny-pc-award-copy">
              <span class="ny-pc-eyebrow ny-pc-eyebrow--ink">棉球小猫颁给你的称号</span>
              <strong class="ny-pc-award-title">{{ awardTitle }}</strong>
              <span v-if="awardReason" class="ny-pc-award-reason">{{ awardReason }}</span>
            </div>
          </div>

          <div v-if="activities.length" class="ny-pc-acts">
            <span class="ny-pc-eyebrow ny-pc-eyebrow--ink">2026 一起参加过的活动</span>
            <ul class="ny-pc-act-list">
              <li v-for="act in activities" :key="act.title" class="ny-pc-act">
                <span class="ny-pc-act-date">{{ act.date }}</span>
                <span class="ny-pc-act-title">{{ act.title }}</span>
              </li>
            </ul>
          </div>
        </div>

        <div class="ny-pc-for">
          <div class="ny-pc-for-main">
            <span class="ny-pc-for-k">THIS POSTCARD IS MADE FOR</span>
            <strong class="ny-pc-for-name">@{{ username || '你' }}</strong>
          </div>
          <div class="ny-pc-for-side">
            <strong class="ny-pc-personal-v">For @{{ username || '你' }}</strong>
            <span v-if="drawDate" class="ny-pc-date">{{ drawDate }}</span>
          </div>
        </div>

        <div class="ny-pc-foot">
          <div v-if="stats.length" class="ny-pc-stats">
            <span v-for="item in stats" :key="item.label" class="ny-pc-stat">
              <strong>{{ item.value }}</strong>
              <em>{{ item.label }}</em>
            </span>
          </div>
        </div>

        <div class="ny-pc-foot-side">
          <span class="ny-pc-seal">2027 见</span>
          <span class="ny-pc-made">本明信片为 @{{ username || '你' }} 专属定制</span>
        </div>

        <div class="ny-pc-foot-line">
          <span class="ny-pc-sign">方块之家 BOH · 2018—2027</span>
          <span class="ny-pc-sign">BOH POST · 2026.12</span>
        </div>
      </div>
    </div>
  </div>

  <!-- 预览弹窗：外壳走 BohModal（遮罩 / 滚锁 / 焦点陷阱 / Esc / 层级全归壳），
       头部走 #head 槽、其余内容走默认槽；.ny-pc-modal 只作内容容器供探针定位。 -->
  <BohModal
    :model-value="open"
    title="保存结算明信片"
    max-width="920px"
    max-height="94vh"
    flush
    :show-close="false"
    @close="emit('close')"
  >
    <template #head>
      <header class="ny-pc-dialog-head">
        <div>
          <p class="ny-pc-dialog-eyebrow">SAVE THE SETTLEMENT</p>
          <h3 class="ny-pc-dialog-title">你的 2026 结算明信片</h3>
        </div>
        <button type="button" class="ny-pc-close" aria-label="关闭" @click="emit('close')">
          <span aria-hidden="true">✕</span>
        </button>
      </header>
    </template>

    <div class="ny-pc-modal ny-pc-body">
      <div class="ny-pc-preview">
        <div v-if="generating" class="ny-pc-loading">正在装帧你的明信片…</div>
        <img v-else-if="posterUrl" :src="posterUrl" alt="2026 年度结算明信片预览" />
        <div v-else class="ny-pc-loading is-error">{{ errorText || '明信片生成失败' }}</div>
      </div>

      <div v-if="candidates.length > 1" class="ny-pc-bgpick">
        <div class="ny-pc-bgpick-head">
          <span class="ny-pc-bgpick-label">
            背景来自活动<template v-if="currentBg.title"> · {{ currentBg.title }}</template>
          </span>
          <button
            type="button"
            class="ny-pc-bgpick-shuffle"
            :disabled="generating"
            @click="shuffleBackground"
          >
            随机换一张
          </button>
        </div>
        <div class="ny-pc-bgpick-list">
          <button
            v-for="(item, i) in candidates"
            :key="`${item.url}-${i}`"
            type="button"
            class="ny-pc-bgpick-item"
            :class="{ 'is-active': i === bgIndex }"
            :aria-pressed="i === bgIndex ? 'true' : 'false'"
            :aria-label="`使用背景：${item.title}`"
            :title="item.title"
            @click="selectBackground(i)"
          >
            <img :src="item.url" alt="" loading="lazy" decoding="async" />
            <span>{{ item.title }}</span>
          </button>
        </div>
      </div>

      <footer class="ny-pc-dialog-foot">
        <p class="ny-pc-hint">16:9 横版明信片 · 手机可长按图片保存</p>
        <div class="ny-pc-dialog-actions">
          <button
            type="button"
            class="ny-pc-btn ny-pc-btn--solid"
            :disabled="generating || !posterUrl"
            @click="savePoster"
          >
            {{ generating ? '正在生成…' : '保存图片' }}
          </button>
          <button type="button" class="ny-pc-btn ny-pc-btn--line" @click="emit('close')">
            关闭
          </button>
        </div>
      </footer>
    </div>
  </BohModal>
</template>

<style scoped src="./SettlementPostcardModal.css"></style>

<style scoped>
/* ── BohModal 壳接入（plans/045）────────────────────────────────────────────
   明信片弹窗保留自己的白纸版式：用 :global + :has 只重绘本弹窗的壳表面，
   不碰其它 BohModal 宿主（壳元素带壳自己的 data-v，宿主 scoped 的后代选择器
   匹配不到，同 ShopPaymentSuccessModal 的 :global 用法）。
   双写类名是为了在特异性上压过壳的 `.类[data-v]`（(0,3,0) > (0,2,0)），不写 !important。 */

:global(.boh-modal__overlay.boh-modal__overlay:has(.ny-pc-modal)) {
  align-items: center;
  justify-content: center;
  padding: clamp(14px, 3vw, 32px);
  background: rgba(13, 13, 13, 0.56);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

:global(.boh-modal__dialog.boh-modal__dialog:has(.ny-pc-modal)) {
  width: min(920px, 100%);
  max-height: 94vh;
  background: #fffdf8;
  border: 1px solid rgba(13, 13, 13, 0.12);
  border-radius: 18px;
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.38);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  overflow: hidden;
  color: #0d0d0d;
  font-family:
    'Inter',
    -apple-system,
    BlinkMacSystemFont,
    'PingFang SC',
    'HarmonyOS Sans SC',
    'MiSans',
    'Source Han Sans SC',
    'Noto Sans SC',
    'Microsoft YaHei',
    sans-serif;
  font-size: 16px;
  line-height: 1.5;
}

:global(.boh-modal__dialog.boh-modal__dialog:has(.ny-pc-modal) .boh-modal__grab) {
  display: none;
}

:global(.boh-modal__head.boh-modal__head:has(.ny-pc-dialog-head)) {
  display: block;
  padding: 20px clamp(14px, 2.4vw, 26px) 0;
}

/* 离屏渲染源从原本 Teleport 到 body 改回组件内，钉回原来从 body 继承到的
   line-height / text-rendering，保证 html2canvas 出图与迁前一致。 */
.ny-pc-stage {
  line-height: 1.5;
  text-rendering: auto;
}

/* .ny-pc-modal 在样式表里仍是旧「全屏遮罩」定义；现在它只是壳 body 里的内容容器，
   把定位 / 遮罩 / 内衬还原成普通块（内衬与原 .ny-pc-dialog 一致）。 */
.ny-pc-modal.ny-pc-body {
  position: static;
  inset: auto;
  z-index: auto;
  display: block;
  padding: 0 clamp(14px, 2.4vw, 26px) 18px;
  background: transparent;
  color: #0d0d0d;
  font-size: 16px;
  line-height: 1.5;
}

@media (max-width: 560px) {
  :global(.boh-modal__head.boh-modal__head:has(.ny-pc-dialog-head)) {
    padding: 16px 12px 0;
  }
  .ny-pc-modal.ny-pc-body {
    padding: 0 12px 14px;
  }
}
</style>
