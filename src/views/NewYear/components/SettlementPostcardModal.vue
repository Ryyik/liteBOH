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
import { nextTick, onBeforeUnmount, ref, watch, computed } from 'vue';
import html2canvas from 'html2canvas';
import bgImage from '@/assets/images/boh-journey/2024-playground.webp';
import museumBg from '@/assets/images/boh-journey/2025-museum.webp';
import streetBg from '@/assets/images/2024-1-fangkuai.webp';
import { saveNewYearPostcardChoice } from '@/utils/api/new-year-postcard-api.js';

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
    metricFix.textContent =
      'body > div[style*="visibility: hidden"] > img { display: inline !important; }';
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

function onKeydown(event) {
  if (event.key === 'Escape') emit('close');
}

watch(
  () => props.open,
  (open) => {
    if (typeof window !== 'undefined') {
      if (open) window.addEventListener('keydown', onKeydown);
      else window.removeEventListener('keydown', onKeydown);
    }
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

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <Teleport to="body">
    <!-- 离屏渲染源：html2canvas 抓取 1200×675（16:9 横版），不进视口 -->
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

    <!-- 预览弹窗 -->
    <div
      v-if="open"
      class="ny-pc-modal"
      role="dialog"
      aria-modal="true"
      aria-label="保存结算明信片"
      @click="emit('close')"
    >
      <div class="ny-pc-dialog" @click.stop>
        <header class="ny-pc-dialog-head">
          <div>
            <p class="ny-pc-dialog-eyebrow">SAVE THE SETTLEMENT</p>
            <h3 class="ny-pc-dialog-title">你的 2026 结算明信片</h3>
          </div>
          <button type="button" class="ny-pc-close" aria-label="关闭" @click="emit('close')">
            <span aria-hidden="true">✕</span>
          </button>
        </header>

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
    </div>
  </Teleport>
</template>

<style scoped src="./SettlementPostcardModal.css"></style>
