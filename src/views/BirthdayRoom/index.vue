<script setup>
/**
 * 生日会 · 手绘房间（`/birthday`，2026-12-05 CELLINIA 生日会正式页）
 *
 * 设计口径（2026-12-03 第八次重做，用户口径「手绘感更强、更可爱 / 不要楷体、要手写体 /
 * 整屏不滚动、细节改弹窗、保留返回首页」）：
 *   · 整页锁一屏：100dvh + overflow hidden，没有页头、没有页脚、不出纵向滚动条；
 *     横屏按 1000:640 等比整块铺满，竖屏/方屏按高度铺满并**左右滑动**看全景
 *     （进入时自动停在正中，滑过一次后底部提示自行收起）；
 *   · 房间全景常驻，点物件开**弹窗**（遮罩 + 卡片，ESC / 点遮罩 / × 关闭）；
 *   · 画风是彩铅绘本：墨线三档粗细 + 关键轮廓补一道偏移轻墨线，色块压纸纹颗粒，
 *     地面与墙脚压斜排线；
 *   · 可爱度靠「有生命的东西」：沙发上睡着的猫、生日蛋糕、气球、墙面小涂鸦；
 *   · 墙中央挂**真实的八周年合照**（classroom-group-v5.webp，走 HTML 层 + 相框，
 *     不进 SVG 铅笔滤镜，避免人像被位移滤镜糊掉）；
 *   · 字用自托管的手写体（站酷快乐体 OFL，按本页 474 字做子集，见 assets/fonts/）。
 *
 * 这是**概念页**：活动图片与留言都是静态示例，真实版本再换聚合数据。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { bohtoast } from '@/components/ui/boh-toast-controller.js';
import { prefersReducedMotion } from '@/utils/motion.js';
import { BIRTHDAY_CAMPAIGN } from '@/config/birthday-campaign.js';
import {
  fetchBirthdayWishes,
  submitBirthdayWish,
  deleteBirthdayWish,
} from '@/utils/api/birthday-api.js';
import groupPhoto from '@/assets/images/classroom-group-v5.webp';

/* ── 活动档案用的真实活动照片（2023/9/16 入群之后的活动） ──
 * 全部来自 `views/BOH8YearsJourney` 的同一批素材，不是新找的图。 */
import national2023 from '@/assets/images/birthday-room/2023-national.webp';
import hibernate2023 from '@/assets/images/birthday-room/2023-12m-dongmian.webp';
import christmas2023 from '@/assets/images/birthday-room/2023-christmas.webp';
import street2024 from '@/assets/images/birthday-room/2024-1-fangkuai.webp';
import truck2024 from '@/assets/images/birthday-room/2024-07-15_13.26.19.webp';
import newyear2024 from '@/assets/images/birthday-room/2024-newyears.webp';
import seven2025 from '@/assets/images/birthday-room/2025-seven.webp';
import national2025 from '@/assets/images/birthday-room/2025-10-shengri.webp';
import museum2025 from '@/assets/images/birthday-room/2025-museum.webp';
import hibernate2026 from '@/assets/images/birthday-room/26lfhome.webp';
import newyear2026 from '@/assets/images/birthday-room/2026-newyear.webp';

import './style.css';

defineOptions({ name: 'BirthdayRoom' });

const router = useRouter();

const activeSpot = ref(null);
const lampOn = ref(false);
const couponClaimed = ref(false);
const dialogRef = ref(null);
const stageRef = ref(null);
/** 竖屏下用户已经左右滑过 ⇒ 收起「左右滑动」提示 */
const stagePanned = ref(false);
/**
 * 弱设备降档：房间是一整张手绘画，气球/猫/热气/星星这些循环动画会让
 * **整个画布**每帧重绘（竖屏 390×844 @3x ≈ 3000×1900 设备像素），弱机直接掉到 20fps，
 * 连带每次点交互都像卡住。这里量一下真实帧率，跟不上就把动画静下来 ——
 * 画面、配色、线条一律不动，只是不"呼吸"了。
 */
const isLowPower = ref(false);

const authStore = useAuthStore();
const { userInfo } = storeToRefs(authStore);

const openSpot = (id) => {
  activeSpot.value = id;
  if (id === 'mail') loadMail();
  if (id === 'photo') prefetchPhotos();
  nextTick(() => {
    dialogRef.value?.focus({ preventScroll: true });
  });
};

/**
 * 照片墙 11 张图是弹窗挂载后才开始请求的（每张 30–73KB，合计约 480KB）。
 * 在鼠标移上去 / 手指按下那一刻就开抢，点开时基本已经进缓存。
 */
let photoPrefetchStarted = false;
const prefetchPhotos = () => {
  if (photoPrefetchStarted) return;
  photoPrefetchStarted = true;
  for (const act of ACTIVITIES) {
    const img = new Image();
    img.decoding = 'async';
    img.src = act.image;
  }
};

const closeSpot = () => {
  activeSpot.value = null;
};

/** 内容比弹窗高的几格（活动档案 / 合照祝福 / 信箱）改为顶部对齐，避免居中溢出顶不回去 */
const isTallSpot = computed(() =>
  ['photo', 'anniversary', 'mail'].includes(String(activeSpot.value)),
);

const toggleLamp = () => {
  lampOn.value = !lampOn.value;
};

const claimCoupon = () => {
  couponClaimed.value = true;
};

/** 本场生日会的寿星 / 入群日 / 生日日期：真源在 config/birthday-campaign.js
 *  （论坛「近期生日会」宣传卡也读同一份，改日期只改一处） */
const HONOREE = BIRTHDAY_CAMPAIGN.honoree;
const JOIN_DATE = BIRTHDAY_CAMPAIGN.joinDate;
/** 信箱投递目标：profiles 里寿星的 id + 本场生日日期（birthday_wishes 的检索键） */
const HONOREE_ID = BIRTHDAY_CAMPAIGN.honoreeId;
const CELEBRATION_DATE = BIRTHDAY_CAMPAIGN.celebrationDate;

/**
 * 活动档案：只收 2023-09-16（寿星入群）之后办过的活动，按时间正序。
 * 日期与照片都取自 `views/BOH8YearsJourney` 的既有记录，不要臆造。
 */
const ACTIVITIES = [
  { date: '2023/10', title: '国庆 · 繁茂洞穴长椅', image: national2023 },
  { date: '2023/12/01', title: '冬眠生存', image: hibernate2023 },
  { date: '2023/12', title: '圣诞生日会', image: christmas2023 },
  { date: '2024/02', title: '农夫乐事 · 方块街', image: street2024 },
  { date: '2024/07', title: 'MC 卡车 · 天际广场', image: truck2024 },
  { date: '2024/12/31', title: '游乐园跨年', image: newyear2024 },
  { date: '2025/07/21', title: '七周年 · 回到空岛', image: seven2025 },
  { date: '2025/10', title: '国庆 · 灯笼夜', image: national2025 },
  { date: '2025/12/12', title: '博物馆与围炉问答', image: museum2025 },
  { date: '2026/01', title: '新年 · 2026 的数字', image: newyear2026 },
  { date: '2026/02/03', title: '冬眠生存第四季', image: hibernate2026 },
];

/** 活动里的原话（都来自历程页记录，不改写、不编造） */
const ACTIVITY_QUOTES = [
  { text: '「好无聊啊。」', from: '华少 · 2024 游乐园跨年' },
  { text: '「叔叔我是 0，给我整一个。」', from: '翼儿 · 2025 博物馆' },
  { text: '「捡到别人袜子了。」', from: 'YUFUQU · 2026 冬眠第四季' },
  { text: '「每次冬天最期待的就是和大家一起玩生存，喝热奶茶。」', from: '冬眠生存 · 2023/12' },
];

/** 挂在八周年合照下的祝福（新祝福去 /birthday 送，这里只挑几句挂出来） */
const ANNIV_WISHES = [{ from: 'RYYIK', text: '丁老师生日快乐！OW 全能大手子，愿你生活顺利～' }];

const onKeydown = (event) => {
  if (event.key === 'Escape' && activeSpot.value) closeSpot();
};

/**
 * 竖屏时画布按高度铺满、横向溢出 → 从正中间开始（沙发 / 蛋糕 / 猫在中间），
 * 两侧各留一半可滑动距离。横屏没有溢出，这里什么都不做。
 *
 * 只在「有溢出 / 没溢出」这一档发生变化时归位：手机地址栏收起也会触发 resize，
 * 每次都归位会把用户滑到一半的画面拽回中间。
 */
let lastStageBucket = null;
/** 画布尺寸观察器（iOS 地址栏 / 分屏变化时夹紧横向滚动） */
let canvasObserver = null;

const centerStage = () => {
  const el = stageRef.value;
  if (!el) return;
  const overflow = el.scrollWidth - el.clientWidth;
  const bucket = overflow > 8 ? 'pannable' : 'fit';
  if (bucket === lastStageBucket) return;
  lastStageBucket = bucket;
  if (overflow > 8) el.scrollLeft = overflow / 2;
};

/**
 * 兜一道边界：画布尺寸/可视区变化（iOS 地址栏收起、旋转、分屏）后，
 * scrollLeft 可能落在 [0, max] 之外 —— 表现就是滑到头还能继续拖，右边一片空白纸色。
 * 只夹紧、不重新定位，所以用户滑到一半被"拽回中间"的情况不会发生。
 */
const clampStageScroll = () => {
  const el = stageRef.value;
  if (!el) return;
  const max = el.scrollWidth - el.clientWidth;
  if (max <= 0) return;
  if (el.scrollLeft > max) el.scrollLeft = max;
  else if (el.scrollLeft < 0) el.scrollLeft = 0;
};

/** 用户在画布上真的动过手（滚轮 / 触摸 / 按下拖动），才允许收起提示 */
let stageTouched = false;

const onStageGesture = () => {
  stageTouched = true;
};

/** 用户一动横向滚动就收起提示（只收不放，避免来回闪） */
const onStageScroll = () => {
  if (stageTouched && !stagePanned.value && stageRef.value?.scrollLeft > 4)
    stagePanned.value = true;
};

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', centerStage);
  window.addEventListener('resize', clampStageScroll);
  window.addEventListener('orientationchange', centerStage);
  window.addEventListener('orientationchange', clampStageScroll);
  window.addEventListener('orientationchange', applyLowPowerHeuristics);
  /* iOS 收起地址栏只改**可视区**高度，不一定触发 window resize ⇒ 直接盯画布尺寸 */
  const canvas = stageRef.value?.querySelector('.room-canvas');
  if (canvas && typeof ResizeObserver === 'function') {
    canvasObserver = new ResizeObserver(() => clampStageScroll());
    canvasObserver.observe(canvas);
  }
  nextTick(() => {
    centerStage();
    applyLowPowerHeuristics();
  });
  probeFrameBudget();
});

/**
 * 竖屏是「按高度铺满的整幅横向画」：1331×852 CSS × dpr 3 ≈ **1000 万设备像素**，
 * 铅笔滤镜每算一次就是千万像素 × 3 次 feTurbulence。手机上不可能扛住，也没必要扛
 * —— 这些循环动画只是"活着的感觉"，静下来画面一模一样。
 *
 * ⚠️ 不要只靠 `probeFrameBudget()` 的帧率判据：iOS Safari 的 rAF 仍能按 60Hz 派发，
 * 真正的光栅化在合成线程上卡住，主线程看不出来 ⇒ 探测说"很流畅"、实际每点一下要等。
 * 所以加一条**确定性**判据：滤镜画面设备像素超过 350 万就直接降档。
 */
const applyLowPowerHeuristics = () => {
  if (prefersReducedMotion()) {
    isLowPower.value = true;
    return;
  }
  const canvas = stageRef.value?.querySelector('.room-canvas');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  /* 只对触屏下判：桌面 Retina 同样有 400 万像素，但 GPU 扛得住，
     拿掉动画反而是白白牺牲观感。 */
  if (coarse && rect.width * rect.height * dpr * dpr > 3_500_000) isLowPower.value = true;
};

/**
 * 1 帧中位数 > 22ms（约 <45fps）就判为弱设备，把循环动画静下来。
 * 只采样 1.2s / 最多 40 帧，跳过前 5 帧（首帧要含一次整幅滤镜光栅化，不算数）。
 */
const probeFrameBudget = () => {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
  if (prefersReducedMotion()) {
    isLowPower.value = true;
    return;
  }
  const gaps = [];
  let last = performance.now();
  const startedAt = last;
  const tick = (now) => {
    gaps.push(now - last);
    last = now;
    if (gaps.length < 40 && now - startedAt < 1200) {
      requestAnimationFrame(tick);
      return;
    }
    const stable = gaps.slice(5).sort((a, b) => a - b);
    if (stable.length < 6) return;
    isLowPower.value = stable[Math.floor(stable.length / 2)] > 22;
  };
  requestAnimationFrame(tick);
};

onBeforeUnmount(() => {
  canvasObserver?.disconnect();
  canvasObserver = null;
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('resize', centerStage);
  window.removeEventListener('resize', clampStageScroll);
  window.removeEventListener('orientationchange', centerStage);
  window.removeEventListener('orientationchange', clampStageScroll);
  window.removeEventListener('orientationchange', applyLowPowerHeuristics);
});

const goHome = () => router.push('/');

/* ── 信箱：真实祝福的投递口（走 /birthday 时代的同一套 birthday_wishes 通道） ── */

const mailWishes = ref([]);
const mailLoading = ref(false);
/** 加载失败 ≠ 信箱真空着：失败要能重试，不然偶发断网会被当成「没人送祝福」 */
const mailLoadFailed = ref(false);
const mailText = ref('');
const mailSending = ref(false);
/** 两步确认删除自己的祝福：先点亮「再点一次确认」，再点才真的删 */
const mailDeleteArmedId = ref('');
const mailDeletingId = ref('');
const isLoggedIn = computed(() => Boolean(userInfo.value?.id));
/** 落款固定为账号昵称，不可编辑（DB 触发器还会再兜一道） */
const canSendMail = computed(() => mailText.value.trim().length > 0);

const loadMail = async () => {
  mailLoading.value = true;
  mailLoadFailed.value = false;
  try {
    mailWishes.value = await fetchBirthdayWishes({
      targetUserIds: [HONOREE_ID],
      celebrationDate: CELEBRATION_DATE,
    });
  } catch {
    mailWishes.value = [];
    mailLoadFailed.value = true;
  } finally {
    mailLoading.value = false;
  }
};

const sendMail = async () => {
  if (!canSendMail.value || mailSending.value) return;
  if (!isLoggedIn.value) {
    bohtoast.show('ok', '登录后才能投递祝福');
    router.push('/login');
    return;
  }
  mailSending.value = true;
  try {
    await submitBirthdayWish({
      targetUserId: HONOREE_ID,
      celebrationDate: CELEBRATION_DATE,
      authorId: userInfo.value.id,
      authorName: userInfo.value?.username || '',
      content: mailText.value,
    });
    mailText.value = '';
    bohtoast.show('ok', '祝福已投进信箱 ✨');
    await loadMail();
  } catch {
    bohtoast.show('ok', '投递失败，请稍后重试');
  } finally {
    mailSending.value = false;
  }
};

/** 撤回自己投的祝福（RLS 只放行 author_id = 自己的行，别人的点了也删不掉） */
const removeWish = async (wish) => {
  if (mailDeletingId.value) return;
  if (mailDeleteArmedId.value !== wish.id) {
    mailDeleteArmedId.value = wish.id;
    return;
  }
  mailDeletingId.value = wish.id;
  try {
    await deleteBirthdayWish(wish.id);
    bohtoast.show('ok', '已撤回这条祝福');
    mailDeleteArmedId.value = '';
    await loadMail();
  } catch {
    bohtoast.show('ok', '删除失败，请稍后重试');
  } finally {
    mailDeletingId.value = null;
  }
};
</script>

<template>
  <div class="room-page" :class="{ 'is-lamp-on': lampOn, 'is-low-power': isLowPower }">
    <!-- 彩铅滤镜：抖动墨线 + 纸纹颗粒（放在渲染树里，不能 display:none） -->
    <svg class="cp-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter
          id="cpPencil"
          x="-8%"
          y="-8%"
          width="116%"
          height="116%"
          color-interpolation-filters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.012 0.019"
            numOctaves="2"
            seed="9"
            result="warp"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="warp"
            scale="4.6"
            xChannelSelector="R"
            yChannelSelector="G"
            result="wobble"
          />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.55"
            numOctaves="2"
            seed="4"
            result="n1"
          />
          <feColorMatrix
            in="n1"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.5 0.5 0.5 0 0"
            result="g1"
          />
          <feComponentTransfer in="g1" result="grain1">
            <feFuncA type="table" tableValues="0 0.2" />
          </feComponentTransfer>
          <feBlend in="wobble" in2="grain1" mode="multiply" result="b1" />
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.92"
            numOctaves="2"
            seed="7"
            result="n2"
          />
          <feColorMatrix
            in="n2"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.42 0.42 0.42 0 0"
            result="g2"
          />
          <feComponentTransfer in="g2" result="grain2">
            <feFuncA type="table" tableValues="0 0.22" />
          </feComponentTransfer>
          <feBlend in="b1" in2="grain2" mode="multiply" result="blended" />
          <!-- 颗粒只留在画到的形状上，透明区保持纸底，避免整块发灰 -->
          <feComposite in="blended" in2="SourceAlpha" operator="in" />
        </filter>

        <!-- 共享材质：房间全景与五个特写共用（.cp-defs 常驻，特写切走时 pattern 仍可用） -->
        <pattern id="rmWall" width="56" height="56" patternUnits="userSpaceOnUse">
          <rect width="56" height="56" fill="#faf1de" />
          <rect width="28" height="56" fill="#f4e7cd" />
        </pattern>
        <pattern id="rmMotif" width="108" height="108" patternUnits="userSpaceOnUse">
          <path
            d="M30 22c-3-4-9-2-9 3 0 4 5 7 9 10 4-3 9-6 9-10 0-5-6-7-9-3Z"
            fill="#e4cba4"
            opacity="0.5"
          />
          <circle cx="84" cy="70" r="2.4" fill="#e4cba4" opacity="0.55" />
          <path
            d="M76 24l2.2 5.2 5.2 2.2-5.2 2.2L76 39l-2.2-5.4-5.2-2.2 5.2-2.2Z"
            fill="#e8d5b3"
            opacity="0.6"
          />
        </pattern>
        <pattern
          id="rmHatch"
          width="7"
          height="7"
          patternTransform="rotate(38)"
          patternUnits="userSpaceOnUse"
        >
          <line x1="0" y1="0" x2="0" y2="7" stroke="#3a2c1e" stroke-width="1.1" opacity=".5" />
        </pattern>
        <pattern
          id="rmHatchX"
          width="8"
          height="8"
          patternTransform="rotate(-42)"
          patternUnits="userSpaceOnUse"
        >
          <line x1="0" y1="0" x2="0" y2="8" stroke="#3a2c1e" stroke-width="1" opacity=".34" />
        </pattern>
        <linearGradient id="rmFloor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#c9a172" />
          <stop offset="26%" stop-color="#e2c096" />
          <stop offset="100%" stop-color="#eccca2" />
        </linearGradient>
        <linearGradient id="rmSky" x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stop-color="#e6f2f8" />
          <stop offset="100%" stop-color="#c3ddec" />
        </linearGradient>
        <radialGradient id="rmGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffd79a" stop-opacity="0.78" />
          <stop offset="100%" stop-color="#ffd79a" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="rmCone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffdca0" stop-opacity="0.42" />
          <stop offset="100%" stop-color="#ffdca0" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>

    <button class="room-home" type="button" @click="goHome">← 返回首页</button>

    <!-- ── 房间全景（横屏整屏铺满；竖屏按高度铺满 + 左右滑动） ── -->
    <section
      ref="stageRef"
      class="room-scene"
      :class="{ 'is-panned': stagePanned }"
      @wheel.passive="onStageGesture"
      @touchstart.passive="onStageGesture"
      @pointerdown="onStageGesture"
      @scroll.passive="onStageScroll"
    >
      <div class="room-canvas">
        <svg class="room-art" viewBox="0 0 1000 640" fill="none" aria-hidden="true">
          <!-- 静态画面：铅笔滤镜只挂在这一组上（CSS 见 style.css `.room-ink`）。
               会动的气球/猫/热气/星星在下面独立的 `.room-live-layer` 里，不参与滤镜 ——
               同一棵子树里的动画会让滤镜子树每帧 invalidate，整幅图要重跑 3 次
               feTurbulence（实测空闲 60 → 20fps）。 -->
          <g class="room-ink">
            <!-- 墙与地板 -->
            <rect x="26" y="22" width="948" height="362" fill="url(#rmWall)" />
            <rect x="26" y="22" width="948" height="362" fill="url(#rmMotif)" opacity="0.75" />
            <rect x="26" y="384" width="948" height="18" fill="#efe0c0" class="ln ln2" />
            <rect x="26" y="402" width="948" height="216" fill="url(#rmFloor)" />
            <!-- 地板木纹（手绘不等距） -->
            <g stroke="#c19a6b" stroke-width="1.5" opacity="0.6" stroke-linecap="round">
              <path d="M26 452 C 300 448 700 456 974 451" />
              <path d="M26 500 C 320 506 660 494 974 501" />
              <path d="M26 552 C 280 546 720 558 974 551" />
              <path d="M26 604 C 340 610 680 598 974 606" />
              <path d="M214 402 C 210 428 208 442 206 452" />
              <path d="M436 452 C 432 478 430 490 428 500" />
              <path d="M702 500 C 698 526 697 540 696 552" />
              <path d="M302 552 C 298 578 297 592 296 604" />
              <path d="M826 402 C 830 428 832 442 834 452" />
              <path d="M560 402 C 556 428 555 442 554 452" />
            </g>
            <!-- 墙脚压暗（排线） -->
            <rect x="26" y="22" width="948" height="66" fill="url(#rmHatch)" opacity="0.16" />
            <rect x="26" y="330" width="948" height="54" fill="url(#rmHatch)" opacity="0.2" />
            <rect x="880" y="22" width="94" height="362" fill="url(#rmHatch)" opacity="0.14" />

            <!-- 窗与窗帘 -->
            <g class="window">
              <rect x="688" y="52" width="204" height="190" rx="7" fill="#f0e0c2" class="ln" />
              <rect
                x="699"
                y="63"
                width="182"
                height="168"
                rx="3"
                fill="url(#rmSky)"
                class="ln ln2"
              />
              <circle cx="851" cy="97" r="16" fill="#f8ca5e" class="ln ln2" />
              <g stroke="#eeb13f" stroke-width="2.4" stroke-linecap="round">
                <path d="M851 74v-7" />
                <path d="M851 120v7" />
                <path d="M828 97h-7" />
                <path d="M874 97h7" />
                <path d="M835 81l-5-5" />
                <path d="M867 113l5 5" />
                <path d="M867 81l5-5" />
                <path d="M835 113l-5 5" />
              </g>
              <path
                d="M716 126c8-12 24-12 30 0 10-6 22 2 20 10h-52c-4-6 0-10 2-10Z"
                fill="#fffdf6"
                opacity="0.92"
              />
              <path
                d="M726 186c6-9 18-9 22 0 8-4 16 2 15 8h-40c-3-5 0-8 3-8Z"
                fill="#fffdf6"
                opacity="0.85"
              />
              <path d="M790 63v168" class="ln ln2" />
              <path d="M699 150h182" class="ln ln2" />
              <!-- 窗台 -->
              <rect x="676" y="240" width="228" height="13" rx="3" fill="#f4e5c8" class="ln ln2" />
              <path d="M690 253v7h200v-7" stroke="#c8a878" stroke-width="1.6" fill="none" />
              <!-- 小麻雀 -->
              <g>
                <ellipse cx="866" cy="232" rx="9" ry="7" fill="#c09a72" class="ln ln2" />
                <circle cx="876" cy="226" r="6" fill="#d2ae86" class="ln ln2" />
                <circle cx="878" cy="225" r="1.2" fill="#2a2118" />
                <path d="M881 228l5 1-5 2Z" fill="#e8a45a" />
                <path d="M858 230l-7-3 6 6Z" fill="#a8815c" />
                <path d="M864 239v3M870 239v3" stroke="#a8815c" stroke-width="1.6" />
              </g>
              <!-- 窗帘 -->
              <path d="M690 52c-18 56-14 140 2 196h14V52Z" fill="#e2705a" class="ln ln2" />
              <path d="M690 52c-8 56-6 140 4 196" stroke="#a8432f" stroke-width="2" fill="none" />
              <path d="M696 78c-6 46-5 112 1 158" stroke="#b8503a" stroke-width="1.6" fill="none" />
              <path
                d="M690 190c8-4 12 2 20 0"
                stroke="#f7c08a"
                stroke-width="3.4"
                fill="none"
                stroke-linecap="round"
              />
              <path d="M890 52c18 56 14 140-2 196h-14V52Z" fill="#e2705a" class="ln ln2" />
              <path d="M890 52c8 56 6 140-4 196" stroke="#a8432f" stroke-width="2" fill="none" />
              <path d="M884 84c6 46 5 108-1 152" stroke="#b8503a" stroke-width="1.6" fill="none" />
              <path
                d="M874 190c8 4 12-2 20 0"
                stroke="#f7c08a"
                stroke-width="3.4"
                fill="none"
                stroke-linecap="round"
              />
              <!-- 窗台上的绿植 -->
              <path d="M768 240h44l-6-30h-32Z" fill="#c1744b" class="ln ln2" />
              <rect x="764" y="206" width="52" height="10" rx="3" fill="#d68a5d" class="ln ln2" />
              <g stroke="#5c8a4d" stroke-width="3.4" fill="none" stroke-linecap="round">
                <path d="M790 206c-10-16 0-30-6-44" />
                <path d="M790 206c8-14 22-16 18-34" />
                <path d="M790 206c2-18 14-24 8-42" />
              </g>
              <path d="M784 162c-12-6-14-20-2-20 10 0 10 12 2 20Z" fill="#7fa86a" class="ln ln2" />
              <path d="M808 172c12-8 22 0 16 10-5 8-14 4-16-10Z" fill="#7fa86a" class="ln ln2" />
              <path d="M798 164c-8-12 2-20 10-12 6 6 0 10-10 12Z" fill="#94bd7d" class="ln ln2" />
            </g>

            <!-- 照片墙 -->
            <g class="photo-wall">
              <rect x="70" y="58" width="254" height="280" rx="8" fill="#cf9f6d" class="ln" />
              <rect x="82" y="70" width="230" height="256" rx="4" fill="#f8ecd4" class="ln ln2" />
              <g fill="#e2cca4" opacity="0.8">
                <circle cx="100" cy="90" r="2" />
                <circle cx="296" cy="308" r="2.4" />
                <circle cx="98" cy="316" r="2.2" />
                <circle cx="298" cy="92" r="2" />
              </g>
              <path
                d="M96 258c14-8 28 2 40-6"
                stroke="#dfc9a4"
                stroke-width="2"
                fill="none"
                stroke-linecap="round"
              />
              <g transform="rotate(-4 148 132)">
                <rect x="98" y="92" width="100" height="80" fill="#fffdf6" class="ln ln2" />
                <rect x="105" y="99" width="86" height="58" fill="#bfe0ee" />
                <circle cx="172" cy="114" r="7.5" fill="#f6c65a" />
                <path d="M105 157L132 126l18 18 16-24 25 37Z" fill="#7fa86a" class="ln ln2" />
                <path d="M105 157h86" stroke="#5c8a4d" stroke-width="2" />
                <path
                  d="M120 112c4-4 10-4 13 0"
                  stroke="#fffdf6"
                  stroke-width="2.4"
                  fill="none"
                  stroke-linecap="round"
                />
                <rect x="128" y="86" width="40" height="13" fill="#f6dfa4" opacity="0.9" />
              </g>
              <g transform="rotate(3 246 122)">
                <rect x="208" y="88" width="78" height="70" fill="#fffdf6" class="ln ln2" />
                <rect x="215" y="95" width="64" height="48" fill="#f9dcc6" />
                <circle cx="247" cy="113" r="12.5" fill="#f4b48d" class="ln1" stroke="#2a2118" />
                <path d="M229 139c4-13 32-13 36 0Z" fill="#5b8fb9" class="ln1" stroke="#2a2118" />
                <path
                  d="M236 105c5-6 19-6 24 0"
                  stroke="#2a2118"
                  stroke-width="2"
                  fill="none"
                  stroke-linecap="round"
                />
                <path
                  d="M240 113q2 2 4 0M254 113q2 2 4 0"
                  stroke="#2a2118"
                  stroke-width="1.6"
                  fill="none"
                />
                <rect x="232" y="82" width="34" height="13" fill="#f6dfa4" opacity="0.9" />
              </g>
              <g transform="rotate(2 152 244)">
                <rect x="102" y="204" width="98" height="80" fill="#fffdf6" class="ln ln2" />
                <rect x="109" y="211" width="84" height="58" fill="#f9cda4" />
                <circle cx="151" cy="233" r="12" fill="#f28f5a" class="ln1" stroke="#2a2118" />
                <path
                  d="M109 250c23-8 63-8 84 0"
                  stroke="#3f7d78"
                  stroke-width="2.6"
                  fill="none"
                  stroke-linecap="round"
                />
                <path
                  d="M109 261c23-6 63-6 84 0"
                  stroke="#3f7d78"
                  stroke-width="2"
                  fill="none"
                  stroke-linecap="round"
                />
                <path d="M138 202h36v12h-36Z" fill="#f6dfa4" opacity="0.9" />
              </g>
              <g transform="rotate(-3 257 240)">
                <rect x="214" y="202" width="84" height="76" fill="#fffdf6" class="ln ln2" />
                <rect x="221" y="209" width="70" height="52" fill="#cfe3d4" />
                <path d="M232 261v-30l24-16 24 16v30Z" fill="#e2785a" class="ln ln2" />
                <path d="M250 261v-18h12v18Z" fill="#f6c65a" class="ln1" stroke="#2a2118" />
                <path d="M246 274h34" stroke="#2a2118" stroke-width="2" stroke-linecap="round" />
              </g>
              <g transform="rotate(1 202 308)">
                <rect x="158" y="284" width="88" height="72" fill="#fffdf6" class="ln ln2" />
                <rect x="165" y="291" width="74" height="42" fill="#fbe6a2" />
                <path
                  d="M202 318c0-8 12-8 12 0 0 8-12 14-12 16 0-2-12-8-12-16 0-8 12-8 12 0Z"
                  fill="#e0574a"
                  class="ln1"
                  stroke="#2a2118"
                />
                <path d="M202 340h0" />
              </g>
            </g>

            <!-- 八周年合照（墙面挂相框，照片走 HTML 层，保持清晰不被铅笔滤镜糊掉） -->

            <!-- 墙面小涂鸦 -->
            <g class="doodles" stroke="#c9ab80" stroke-width="2" fill="none" stroke-linecap="round">
              <path d="M348 210c6-6 14 0 8 6-4 4-9 1-8-6" />
              <path d="M636 196c6-6 14 0 8 6-4 4-9 1-8-6" />
              <path d="M660 232v14M653 239h14" opacity="0.8" />
              <path d="M344 262v11M338 268h12" opacity="0.7" />
              <path d="M620 246c5-4 11 1 6 6" opacity="0.7" />
            </g>

            <!-- 地毯 -->
            <g class="rug">
              <ellipse cx="486" cy="574" rx="262" ry="48" fill="#3f7d78" class="ln" />
              <ellipse cx="486" cy="574" rx="262" ry="48" fill="url(#rmHatch)" opacity="0.14" />
              <ellipse
                cx="486"
                cy="574"
                rx="228"
                ry="38"
                fill="none"
                stroke="#2c5a56"
                stroke-width="2.6"
              />
              <ellipse
                cx="486"
                cy="574"
                rx="150"
                ry="24"
                fill="none"
                stroke="#e8b04b"
                stroke-width="2.6"
                opacity="0.9"
              />
              <path d="M486 538l28 36-28 36-28-36Z" fill="none" stroke="#2c5a56" stroke-width="2" />
              <path
                d="M300 560c80 12 292 12 372 0"
                fill="none"
                stroke="#e8b04b"
                stroke-width="2"
                opacity="0.45"
              />
              <!-- 流苏 -->
              <g stroke="#2c5a56" stroke-width="2" opacity="0.75" stroke-linecap="round">
                <path d="M226 570l-12 6" />
                <path d="M230 580l-12 6" />
                <path d="M234 590l-12 6" />
                <path d="M746 570l12 6" />
                <path d="M742 580l12 6" />
                <path d="M738 590l12 6" />
              </g>
            </g>

            <!-- 沙发 -->
            <g class="sofa">
              <ellipse cx="482" cy="552" rx="196" ry="18" fill="#3a2c1e" opacity="0.12" />
              <ellipse cx="482" cy="550" rx="178" ry="15" fill="url(#rmHatch)" opacity="0.26" />
              <path
                d="M330 432C322 380 354 352 398 352l164 0c46 0 78 28 70 80Z"
                fill="#ee7a5c"
                class="ln"
              />
              <path
                d="M346 426c8-32 30-44 56-44l160 0c26 0 48 12 56 44Z"
                fill="#d4573c"
                opacity="0.42"
              />
              <g fill="#b8452f">
                <circle cx="406" cy="398" r="3.2" />
                <circle cx="450" cy="390" r="3.2" />
                <circle cx="494" cy="386" r="3.2" />
                <circle cx="538" cy="390" r="3.2" />
                <circle cx="582" cy="398" r="3.2" />
              </g>
              <path
                d="M320 432c-10 40-4 72 24 82 60 14 216 14 276 0 28-10 34-42 24-82Z"
                fill="#f28e70"
                class="ln"
              />
              <path d="M480 434v82" stroke="#c4553c" stroke-width="2.4" />
              <path d="M392 440c0 30 0 54-2 72" stroke="#d9694f" stroke-width="2" opacity="0.5" />
              <path d="M568 440c0 30 0 54 2 72" stroke="#d9694f" stroke-width="2" opacity="0.5" />
              <path
                d="M320 476c82 10 242 10 324 0"
                stroke="#c5543b"
                stroke-width="2"
                fill="none"
                opacity="0.45"
              />
              <ellipse cx="486" cy="516" rx="146" ry="12" fill="url(#rmHatch)" opacity="0.18" />
              <path d="M320 432c-32-4-48 26-38 56 8 24 36 32 62 26" fill="#ee7a5c" class="ln ln2" />
              <path d="M640 432c32-4 48 26 38 56-8 24-36 32-62 26" fill="#ee7a5c" class="ln ln2" />
              <!-- 虎纹抱枕 -->
              <g transform="rotate(-9 404 436)">
                <rect
                  x="358"
                  y="406"
                  width="90"
                  height="60"
                  rx="16"
                  fill="#f6c65a"
                  class="ln ln2"
                />
                <path
                  d="M368 418c22-6 56-4 70 4"
                  stroke="#c99432"
                  stroke-width="4"
                  fill="none"
                  stroke-linecap="round"
                />
                <path
                  d="M366 434c24-4 58-3 74 4"
                  stroke="#c99432"
                  stroke-width="4"
                  fill="none"
                  stroke-linecap="round"
                />
                <path
                  d="M370 450c22-4 54-3 68 3"
                  stroke="#c99432"
                  stroke-width="3"
                  fill="none"
                  stroke-linecap="round"
                  opacity="0.75"
                />
              </g>
              <!-- 心形靠垫 -->
              <g transform="rotate(-5 404 466)">
                <rect
                  x="370"
                  y="438"
                  width="68"
                  height="56"
                  rx="12"
                  fill="#fff6e2"
                  class="ln ln2"
                />
                <path
                  d="M404 480c0-7 11-7 11 0 0 7-11 13-11 14 0-1-11-7-11-14 0-7 11-7 11 0Z"
                  fill="#e8705a"
                  class="ln1"
                  stroke="#2a2118"
                />
              </g>

              <!-- 毯子 -->
              <path
                d="M640 432c26 10 42 40 34 70-6 20-26 24-42 16Z"
                fill="#3f7d78"
                class="ln ln2"
              />
              <path d="M646 450l24 6" stroke="#2c5a56" stroke-width="2" />
              <path d="M648 468l26 6" stroke="#2c5a56" stroke-width="2" />
              <path d="M646 486l24 6" stroke="#2c5a56" stroke-width="2" />
              <g stroke="#2c5a56" stroke-width="1.6" stroke-linecap="round">
                <path d="M634 516l-2 8" />
                <path d="M644 518l0 8" />
                <path d="M654 518l2 8" />
              </g>
              <path d="M352 516l-6 34" stroke="#2a2118" stroke-width="4.6" stroke-linecap="round" />
              <path d="M612 516l6 34" stroke="#2a2118" stroke-width="4.6" stroke-linecap="round" />
            </g>

            <!-- 蛋糕小圆桌 -->
            <g class="cake">
              <ellipse cx="430" cy="614" rx="52" ry="8" fill="#3a2c1e" opacity="0.13" />
              <path d="M402 596l-5 18" stroke="#2a2118" stroke-width="4.2" stroke-linecap="round" />
              <path d="M458 596l5 18" stroke="#2a2118" stroke-width="4.2" stroke-linecap="round" />
              <ellipse cx="430" cy="598" rx="58" ry="13" fill="#e0bd8c" class="ln ln2" />
              <ellipse cx="430" cy="590" rx="58" ry="13" fill="#f6e6c2" class="ln" />
              <!-- 盘子 -->
              <ellipse cx="430" cy="582" rx="50" ry="9" fill="#fffdf6" class="ln ln2" />
              <!-- 下层 -->
              <rect x="384" y="550" width="92" height="32" rx="8" fill="#fbe8c8" class="ln ln2" />
              <path
                d="M384 560c7 8 14 0 21 7s14 0 21 7 14 0 21 7 14 0 29-5v-19H384Z"
                fill="#f6c9a4"
                opacity="0.8"
              />
              <g fill="#e8705a" opacity="0.85">
                <circle cx="402" cy="572" r="2.2" />
                <circle cx="422" cy="566" r="2.2" />
                <circle cx="444" cy="574" r="2.2" />
                <circle cx="462" cy="564" r="2.2" />
              </g>
              <g fill="#8fbf9f" opacity="0.9">
                <circle cx="412" cy="577" r="2" />
                <circle cx="452" cy="577" r="2" />
              </g>
              <!-- 上层 -->
              <rect x="394" y="522" width="72" height="30" rx="7" fill="#f8d8dd" class="ln ln2" />
              <path
                d="M394 530c7 7 14 0 21 6s14 0 21 6 14 0 21 6 9 0 9-2v-16h-72Z"
                fill="#fffdf6"
                opacity="0.92"
              />
              <g fill="#e8705a" opacity="0.8">
                <circle cx="410" cy="542" r="2" />
                <circle cx="434" cy="544" r="2" />
                <circle cx="454" cy="538" r="2" />
              </g>
              <!-- 蜡烛 -->
              <g>
                <rect
                  x="410"
                  y="496"
                  width="6"
                  height="28"
                  rx="2"
                  fill="#fffdf6"
                  class="ln1"
                  stroke="#2a2118"
                />
                <path d="M410 504h6M410 512h6" stroke="#e8705a" stroke-width="2" />
                <ellipse
                  cx="413"
                  cy="490"
                  rx="3.4"
                  ry="5.6"
                  fill="#f6a03c"
                  class="ln1"
                  stroke="#c86a1e"
                />
                <rect
                  x="427"
                  y="492"
                  width="6"
                  height="32"
                  rx="2"
                  fill="#fffdf6"
                  class="ln1"
                  stroke="#2a2118"
                />
                <path d="M427 501h6M427 510h6" stroke="#8fbf9f" stroke-width="2" />
                <ellipse
                  cx="430"
                  cy="486"
                  rx="3.4"
                  ry="5.6"
                  fill="#f6a03c"
                  class="ln1"
                  stroke="#c86a1e"
                />
                <rect
                  x="444"
                  y="496"
                  width="6"
                  height="28"
                  rx="2"
                  fill="#fffdf6"
                  class="ln1"
                  stroke="#2a2118"
                />
                <path d="M444 504h6M444 512h6" stroke="#9fc6e0" stroke-width="2" />
                <ellipse
                  cx="447"
                  cy="490"
                  rx="3.4"
                  ry="5.6"
                  fill="#f6a03c"
                  class="ln1"
                  stroke="#c86a1e"
                />
              </g>
              <!-- 小草莓 -->
              <path
                d="M380 548c-6-4-6-12 2-12 7 0 6 8-2 12Z"
                fill="#e0574a"
                class="ln1"
                stroke="#2a2118"
              />
            </g>

            <!-- 礼物盒 -->
            <g class="gift">
              <ellipse cx="278" cy="616" rx="66" ry="10" fill="#3a2c1e" opacity="0.13" />
              <path d="M226 550h104l-6 62H232Z" fill="#e8574a" class="ln" />
              <g fill="#f8dd9a" opacity="0.6">
                <circle cx="248" cy="580" r="3" />
                <circle cx="270" cy="594" r="3" />
                <circle cx="296" cy="576" r="3" />
                <circle cx="314" cy="598" r="3" />
                <circle cx="288" cy="608" r="2.6" />
                <circle cx="244" cy="604" r="2.6" />
              </g>
              <rect x="270" y="550" width="16" height="62" fill="#f6c65a" class="ln ln2" />
              <rect x="226" y="566" width="104" height="13" fill="#f6c65a" class="ln ln2" />
              <path d="M278 550c-26-28-62-20-46-2 14 14 32 6 46 2Z" fill="#f6c65a" class="ln ln2" />
              <path d="M278 550c26-28 62-20 46-2-14 14-32 6-46 2Z" fill="#f6c65a" class="ln ln2" />
              <circle cx="278" cy="550" r="6.4" fill="#e0a832" class="ln ln2" />
              <path d="M324 574c10 2 16 8 14 14" stroke="#2a2118" stroke-width="1.6" fill="none" />
              <g transform="rotate(6 344 572)">
                <rect x="332" y="562" width="34" height="22" rx="3" fill="#fffdf6" class="ln ln2" />
                <text x="349" y="578" text-anchor="middle" class="svg-hand" font-size="13">
                  给你
                </text>
              </g>
            </g>

            <!-- 落地灯 -->
            <g class="lamp">
              <g v-if="lampOn" class="lamp-glow">
                <circle cx="760" cy="318" r="196" fill="url(#rmGlow)" />
                <path d="M682 332L600 566h320L838 332Z" fill="url(#rmCone)" />
              </g>
              <ellipse cx="760" cy="562" rx="56" ry="14" fill="#3a2c1e" opacity="0.14" />
              <ellipse cx="760" cy="556" rx="52" ry="13" fill="#f2e3c4" class="ln" />
              <path d="M760 552V332" stroke="#2a2118" stroke-width="6.4" stroke-linecap="round" />
              <circle cx="760" cy="440" r="6" fill="#f2e3c4" class="ln ln2" />
              <!-- 灯罩：上窄下宽 -->
              <path d="M682 332H838L804 262H716Z" fill="#f0bc4e" class="ln" />
              <path d="M682 332H838l-4-16H686Z" fill="#c99432" opacity="0.5" />
              <path d="M716 262H804" stroke="#b9842c" stroke-width="2.6" />
              <g stroke="#b9842c" stroke-width="1.6" stroke-linecap="round" opacity="0.42">
                <path d="M726 268l-8 58" />
                <path d="M744 268l-4 60" />
                <path d="M760 268v60" />
                <path d="M776 268l4 60" />
                <path d="M794 268l8 58" />
              </g>
              <path d="M760 332v26" stroke="#2a2118" stroke-width="2.5" stroke-linecap="round" />
              <circle cx="760" cy="364" r="6" fill="#f6c65a" class="ln ln2" />
              <!-- 灯下一摞书和马克杯 -->
              <g>
                <rect
                  x="700"
                  y="546"
                  width="44"
                  height="9"
                  rx="2"
                  fill="#9fc6e0"
                  class="ln1"
                  stroke="#2a2118"
                />
                <rect
                  x="696"
                  y="537"
                  width="40"
                  height="9"
                  rx="2"
                  fill="#e8705a"
                  class="ln1"
                  stroke="#2a2118"
                />
                <rect
                  x="704"
                  y="528"
                  width="36"
                  height="9"
                  rx="2"
                  fill="#f6c65a"
                  class="ln1"
                  stroke="#2a2118"
                />
                <path d="M748 540h10v14h-10Z" fill="#fffdf6" class="ln1" stroke="#2a2118" />
                <path d="M758 543c5 0 5 8 0 8" stroke="#2a2118" stroke-width="1.8" fill="none" />
              </g>
            </g>

            <!-- 边柜 + 咖啡机 -->
            <g class="coffee">
              <ellipse cx="892" cy="548" rx="76" ry="10" fill="#3a2c1e" opacity="0.14" />
              <rect x="818" y="430" width="148" height="90" rx="6" fill="#c08457" class="ln" />
              <rect x="826" y="438" width="60" height="74" rx="3" fill="#dfa978" class="ln ln2" />
              <rect x="892" y="438" width="66" height="74" rx="3" fill="#dfa978" class="ln ln2" />
              <path
                d="M834 446c6 16 6 40 0 58"
                stroke="#c98f5e"
                stroke-width="2"
                fill="none"
                opacity="0.6"
              />
              <circle cx="880" cy="476" r="3" fill="#2a2118" />
              <circle cx="888" cy="476" r="3" fill="#2a2118" />
              <path d="M830 520l-4 28" stroke="#2a2118" stroke-width="4.4" stroke-linecap="round" />
              <path d="M954 520l4 28" stroke="#2a2118" stroke-width="4.4" stroke-linecap="round" />
              <rect x="836" y="372" width="112" height="58" rx="7" fill="#d0573f" class="ln" />
              <rect x="846" y="382" width="92" height="26" rx="4" fill="#f7ecd8" class="ln ln2" />
              <circle cx="892" cy="395" r="8" fill="#fffdf6" class="ln ln2" />
              <path d="M892 395l5-5" stroke="#2a2118" stroke-width="2" stroke-linecap="round" />
              <rect x="866" y="414" width="52" height="16" fill="#8f3326" class="ln ln2" />
              <path d="M878 430h28l-4 18h-20Z" fill="#fffdf6" class="ln ln2" />
              <path d="M906 434c12-2 14 12 2 14" stroke="#2a2118" stroke-width="2" fill="none" />

              <!-- 豆罐 -->
              <rect
                x="930"
                y="400"
                width="24"
                height="30"
                rx="3"
                fill="#cfe3d4"
                class="ln1"
                stroke="#2a2118"
              />
              <rect
                x="928"
                y="394"
                width="28"
                height="8"
                rx="2"
                fill="#8fbf9f"
                class="ln1"
                stroke="#2a2118"
              />
              <g fill="#6b4a33">
                <ellipse cx="937" cy="414" rx="2" ry="2.6" />
                <ellipse cx="947" cy="420" rx="2" ry="2.6" />
                <ellipse cx="940" cy="425" rx="2" ry="2.6" />
              </g>
            </g>

            <!-- 地板小涂鸦 -->
            <g stroke="#b8946a" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.55">
              <path d="M596 598c-4-6 4-10 8-4 3 5-4 8-8 4" />
              <path d="M608 610c-3-5 3-8 6-3" />
            </g>

            <!-- 漫画分格边框 -->
            <rect
              x="14"
              y="10"
              width="972"
              height="620"
              rx="10"
              fill="none"
              stroke="#2a2118"
              stroke-width="5"
            />
            <rect
              x="28"
              y="24"
              width="944"
              height="592"
              rx="5"
              fill="none"
              stroke="#2a2118"
              stroke-width="1.4"
              opacity="0.45"
            />
            <!-- 信箱：给寿星投祝福的入口（靠墙立在客厅牌子上方） -->
            <g class="mailbox">
              <ellipse cx="118" cy="566" rx="46" ry="7" fill="#3a2c1e" opacity="0.12" />
              <!-- 木柱 -->
              <rect x="110" y="466" width="16" height="100" rx="4" fill="#a4713d" class="ln ln2" />
              <path d="M106 470h24" stroke="#8a5c30" stroke-width="2" stroke-linecap="round" />
              <!-- 箱体（圆顶） -->
              <path
                d="M62 470v-32c0-20 14-32 34-32h40c20 0 34 12 34 32v32Z"
                fill="#e2705a"
                class="ln"
              />
              <!-- 投信口 + 露出来的信 -->
              <rect x="80" y="428" width="56" height="9" rx="4.5" fill="#3a2c1e" opacity="0.82" />
              <rect
                x="96"
                y="418"
                width="20"
                height="11"
                rx="2"
                fill="#fffdf6"
                class="ln1"
                stroke="#2a2118"
                transform="rotate(-7 106 424)"
              />
              <path d="M100 423h12" stroke="#e8705a" stroke-width="1.6" />
              <!-- 小旗 -->
              <path d="M148 400v-20l17 5-17 7" fill="#f6c65a" class="ln ln2" />
              <circle cx="148" cy="402" r="3.6" fill="#f6c65a" class="ln1" stroke="#2a2118" />
              <text x="118" y="461" text-anchor="middle" class="svg-hand" font-size="15">BOH</text>
              <!-- 脚边小草 -->
              <path
                d="M62 564c-3-8 2-13 5-14M72 567c-2-6 2-10 4-11M170 565c-3-7 1-11 4-12"
                stroke="#8fbf9f"
                stroke-width="2"
                fill="none"
                stroke-linecap="round"
              />
            </g>

            <!-- 分格角标 -->
            <g transform="rotate(-1.4 100 594)">
              <rect x="44" y="576" width="112" height="32" rx="4" fill="#fffdf6" class="ln ln2" />
              <text x="100" y="598" text-anchor="middle" class="svg-hand" font-size="17">
                ① 客厅
              </text>
            </g>
          </g>
        </svg>

        <!-- 会动的小东西：独立 SVG 图层（不参与铅笔滤镜）。
             ⚠️ 不能只挪成同一个 <svg> 里的兄弟 <g>：整个 <svg> 是同一张光栅面，
             子节点一动仍会拖上滤镜子树整块重绘（实测空闲还是 14fps）。
             独立图层 + 单独合成层，静态画面的滤镜结果才能被缓存。 -->
        <svg class="room-live-layer" viewBox="0 0 1000 640" fill="none" aria-hidden="true">
          <!-- 气球 -->
          <g class="balloons" transform="translate(0 20)">
            <path
              d="M520 306c6 26 2 44-6 62"
              stroke="#8a7458"
              stroke-width="1.8"
              fill="none"
              stroke-linecap="round"
            />
            <path
              d="M586 274c-4 24 2 42 10 58"
              stroke="#8a7458"
              stroke-width="1.8"
              fill="none"
              stroke-linecap="round"
            />
            <path
              d="M466 336c2 20-2 34-8 44"
              stroke="#8a7458"
              stroke-width="1.8"
              fill="none"
              stroke-linecap="round"
            />
            <g class="is-float">
              <ellipse cx="520" cy="272" rx="34" ry="39" fill="#ef7f66" class="ln" />
              <path
                d="M504 250c4-8 12-12 18-13"
                stroke="#fffdf6"
                stroke-width="5"
                opacity="0.65"
                stroke-linecap="round"
                fill="none"
              />
              <path d="M520 311l-6 9h12Z" fill="#d05f47" class="ln ln2" />
              <circle cx="510" cy="276" r="1.8" fill="#2a2118" />
              <circle cx="530" cy="276" r="1.8" fill="#2a2118" />
              <path
                d="M514 284q6 5 12 0"
                stroke="#2a2118"
                stroke-width="1.8"
                fill="none"
                stroke-linecap="round"
              />
              <ellipse cx="505" cy="286" rx="4" ry="2.6" fill="#e0604a" opacity="0.5" />
              <ellipse cx="535" cy="286" rx="4" ry="2.6" fill="#e0604a" opacity="0.5" />
            </g>
            <g class="is-float-2">
              <ellipse cx="586" cy="242" rx="28" ry="32" fill="#f6c65a" class="ln" />
              <path
                d="M574 224c4-6 9-9 14-10"
                stroke="#fffdf6"
                stroke-width="4.4"
                opacity="0.7"
                stroke-linecap="round"
                fill="none"
              />
              <path d="M586 274l-5 8h10Z" fill="#d8a33c" class="ln ln2" />
              <circle cx="579" cy="245" r="1.6" fill="#2a2118" />
              <circle cx="594" cy="245" r="1.6" fill="#2a2118" />
              <path
                d="M582 252q6 4 11 0"
                stroke="#2a2118"
                stroke-width="1.6"
                fill="none"
                stroke-linecap="round"
              />
            </g>
            <g class="is-float">
              <ellipse cx="466" cy="304" rx="22" ry="26" fill="#8fbf9f" class="ln" />
              <path d="M466 330l-4 7h8Z" fill="#6f9e80" class="ln ln2" />
              <path
                d="M458 296c4-5 9-6 13-5"
                stroke="#fffdf6"
                stroke-width="3.6"
                opacity="0.7"
                stroke-linecap="round"
                fill="none"
              />
            </g>
          </g>

          <!-- 睡在沙发上的猫 -->
          <g transform="translate(22 -14) scale(0.82)">
            <g class="cat">
              <ellipse cx="668" cy="606" rx="52" ry="8" fill="#3a2c1e" opacity="0.12" />
              <path
                d="M614 594c-4-20 14-36 38-36 24 0 42 14 42 32 0 14-16 22-42 22-22 0-36-8-38-18Z"
                fill="#f5bd8b"
                class="ln"
              />
              <path
                d="M620 590c2-12 12-22 26-25"
                stroke="#f8d0a8"
                stroke-width="6"
                fill="none"
                stroke-linecap="round"
              />
              <path
                d="M700 596c-10 6-24 8-38 6"
                stroke="#e0a06a"
                stroke-width="2"
                fill="none"
                opacity="0.6"
              />
              <circle cx="700" cy="574" r="26" fill="#f9cda0" class="ln" />
              <path d="M679 556l-4-18 16 9Z" fill="#f9cda0" class="ln ln2" />
              <path d="M721 556l4-18-16 9Z" fill="#f9cda0" class="ln ln2" />
              <path d="M682 550l-1 10 8-5Z" fill="#f0a887" />
              <path d="M718 550l1 10-8-5Z" fill="#f0a887" />
              <path
                d="M688 574q5 5 10 0"
                stroke="#2a2118"
                stroke-width="2"
                fill="none"
                stroke-linecap="round"
              />
              <path
                d="M704 574q5 5 10 0"
                stroke="#2a2118"
                stroke-width="2"
                fill="none"
                stroke-linecap="round"
              />
              <path
                d="M699 583l5 3-5 3"
                stroke="#2a2118"
                stroke-width="1.8"
                fill="none"
                stroke-linecap="round"
              />
              <path
                d="M694 590q6 3 11 0"
                stroke="#2a2118"
                stroke-width="1.6"
                fill="none"
                stroke-linecap="round"
              />
              <ellipse cx="681" cy="584" rx="5.4" ry="3.2" fill="#f2a48c" opacity="0.6" />
              <ellipse cx="720" cy="584" rx="5.4" ry="3.2" fill="#f2a48c" opacity="0.6" />
              <g stroke="#2a2118" stroke-width="1.4" opacity="0.45">
                <path d="M686 580l-13 2M686 584l-13 4" />
                <path d="M714 580l13 2M714 584l13 4" />
              </g>
              <path
                d="M620 598c-16 6-24-6-18-16"
                stroke="#e8a870"
                stroke-width="9"
                fill="none"
                stroke-linecap="round"
              />
              <g class="zzz" fill="none" stroke="#2a2118" stroke-width="2.4" stroke-linecap="round">
                <path d="M726 546h10l-10 8h10" />
                <path d="M744 524h8l-8 7h8" opacity="0.7" />
              </g>
            </g>
          </g>

          <g class="twinkle" stroke="#f2b23c" stroke-width="2" stroke-linecap="round">
            <path d="M368 520v9M364 524h9" />
            <path d="M492 534v8M488 538h8" />
          </g>

          <g class="steam" stroke="#2a2118" stroke-width="2" fill="none" stroke-linecap="round">
            <path d="M884 424c-6-10 6-16 0-26" />
            <path d="M900 424c-6-10 6-16 0-26" />
          </g>
        </svg>

        <!-- 八周年合照：挂在墙上的相框（真实照片，所以放在 SVG 外层保持清晰） -->
        <figure class="room-photo">
          <img :src="groupPhoto" alt="BOH 八周年大合照" loading="eager" decoding="async" />
          <figcaption>BOH · 八周年合影</figcaption>
        </figure>

        <!-- 热点 -->
        <button
          class="hotspot hs-photo"
          type="button"
          @click="openSpot('photo')"
          @pointerenter="prefetchPhotos"
          @touchstart.passive="prefetchPhotos"
          @focus="prefetchPhotos"
        >
          <span class="hs-label">照片墙</span>
        </button>
        <button class="hotspot hs-anniv" type="button" @click="openSpot('anniversary')">
          <span class="hs-label">八周年合影</span>
        </button>
        <button class="hotspot hs-sofa" type="button" @click="openSpot('sofa')">
          <span class="hs-label">沙发</span>
        </button>
        <button class="hotspot hs-lamp" type="button" @click="openSpot('lamp')">
          <span class="hs-label">落地灯</span>
        </button>
        <button class="hotspot hs-coffee" type="button" @click="openSpot('coffee')">
          <span class="hs-label">咖啡机</span>
        </button>
        <button class="hotspot hs-gift" type="button" @click="openSpot('gift')">
          <span class="hs-label">礼物盒</span>
        </button>
        <button class="hotspot hs-mail" type="button" @click="openSpot('mail')">
          <span class="hs-label">信箱</span>
        </button>
      </div>
    </section>

    <!-- 竖屏专属：提示可以左右滑动（滑过之后自动收起） -->
    <p class="room-swipe" aria-hidden="true">← 左右滑动看看 →</p>

    <!-- ── 物件特写：弹窗 ── -->
    <Transition name="pop">
      <div v-if="activeSpot" class="spot-layer" @click.self="closeSpot">
        <div
          ref="dialogRef"
          class="spot-dialog"
          :class="{ 'is-tall': isTallSpot }"
          role="dialog"
          aria-modal="true"
          tabindex="-1"
        >
          <button class="spot-close" type="button" aria-label="关闭" @click="closeSpot">×</button>

          <!-- 沙发 -->
          <div v-if="activeSpot === 'sofa'" class="spot-body">
            <div class="spot-art">
              <span class="panel-no">01</span>
              <svg viewBox="0 0 520 400" fill="none" aria-hidden="true">
                <rect x="0" y="0" width="520" height="290" fill="url(#rmWall)" />
                <rect x="0" y="0" width="520" height="290" fill="url(#rmMotif)" opacity="0.6" />
                <rect x="0" y="272" width="520" height="16" fill="#efe0c0" class="ln ln2" />
                <rect x="0" y="288" width="520" height="112" fill="url(#rmFloor)" />
                <g stroke="#c19a6b" stroke-width="1.4" opacity="0.55" stroke-linecap="round">
                  <path d="M0 322C160 318 360 326 520 320" />
                  <path d="M0 362C160 368 360 356 520 364" />
                  <path d="M150 288v34M330 322v30M440 288v34" />
                </g>
                <rect x="0" y="0" width="520" height="40" fill="url(#rmHatch)" opacity="0.14" />
                <ellipse cx="258" cy="336" rx="230" ry="34" fill="#3f7d78" class="ln ln2" />
                <ellipse
                  cx="258"
                  cy="336"
                  rx="196"
                  ry="25"
                  fill="none"
                  stroke="#2c5a56"
                  stroke-width="2"
                  opacity="0.7"
                />
                <ellipse cx="258" cy="332" rx="188" ry="26" fill="#3a2c1e" opacity="0.1" />

                <!-- 沙发 -->
                <path
                  d="M120 250C112 196 142 170 186 170l140 0c44 0 74 26 66 80Z"
                  fill="#ee7a5c"
                  class="ln"
                />
                <path
                  d="M134 246c8-32 30-44 56-44l136 0c26 0 48 12 56 44Z"
                  fill="#d4573c"
                  opacity="0.42"
                />
                <g fill="#b8452f">
                  <circle cx="190" cy="214" r="3.2" />
                  <circle cx="232" cy="206" r="3.2" />
                  <circle cx="274" cy="202" r="3.2" />
                  <circle cx="316" cy="206" r="3.2" />
                  <circle cx="358" cy="214" r="3.2" />
                </g>
                <path
                  d="M104 250c-10 40-4 72 24 82 60 14 200 14 260 0 28-10 34-42 24-82Z"
                  fill="#f28e70"
                  class="ln"
                />
                <path d="M258 252v78" stroke="#c4553c" stroke-width="2.4" />
                <path d="M180 258c0 28 0 50-2 68" stroke="#d9694f" stroke-width="2" opacity="0.5" />
                <path d="M340 258c0 28 0 50 2 68" stroke="#d9694f" stroke-width="2" opacity="0.5" />
                <path
                  d="M104 288c70 10 238 10 308 0"
                  stroke="#c5543b"
                  stroke-width="2"
                  fill="none"
                  opacity="0.45"
                />
                <path
                  d="M104 250c-34-4-50 28-40 60 8 26 38 34 64 28"
                  fill="#ee7a5c"
                  class="ln ln2"
                />
                <path
                  d="M412 250c34-4 50 28 40 60-8 26-38 34-64 28"
                  fill="#ee7a5c"
                  class="ln ln2"
                />

                <!-- 抱枕 + 睡在沙发上的猫 + 毯子 -->
                <path
                  d="M150 222c40-16 88-14 126 0-10 32-114 34-126 0Z"
                  fill="#f6c65a"
                  class="ln ln2"
                />
                <path d="M164 230c28-10 68-8 96 0" stroke="#c99432" stroke-width="2" fill="none" />
                <g transform="rotate(-6 214 268)">
                  <rect
                    x="180"
                    y="240"
                    width="70"
                    height="58"
                    rx="12"
                    fill="#fff6e2"
                    class="ln ln2"
                  />
                  <path
                    d="M215 284c0-7 11-7 11 0 0 7-11 13-11 14 0-1-11-7-11-14 0-7 11-7 11 0Z"
                    fill="#e8705a"
                    class="ln1"
                    stroke="#2a2118"
                  />
                </g>
                <g transform="translate(-188 -168) scale(0.8)">
                  <g class="cat">
                    <ellipse cx="668" cy="606" rx="52" ry="8" fill="#3a2c1e" opacity="0.12" />
                    <path
                      d="M614 594c-4-20 14-36 38-36 24 0 42 14 42 32 0 14-16 22-42 22-22 0-36-8-38-18Z"
                      fill="#f5bd8b"
                      class="ln"
                    />
                    <path
                      d="M620 590c2-12 12-22 26-25"
                      stroke="#f8d0a8"
                      stroke-width="6"
                      fill="none"
                      stroke-linecap="round"
                    />
                    <circle cx="700" cy="574" r="26" fill="#f9cda0" class="ln" />
                    <path d="M679 556l-4-18 16 9Z" fill="#f9cda0" class="ln ln2" />
                    <path d="M721 556l4-18-16 9Z" fill="#f9cda0" class="ln ln2" />
                    <path d="M682 550l-1 10 8-5Z" fill="#f0a887" />
                    <path d="M718 550l1 10-8-5Z" fill="#f0a887" />
                    <path
                      d="M688 574q5 5 10 0"
                      stroke="#2a2118"
                      stroke-width="2.4"
                      fill="none"
                      stroke-linecap="round"
                    />
                    <path
                      d="M704 574q5 5 10 0"
                      stroke="#2a2118"
                      stroke-width="2.4"
                      fill="none"
                      stroke-linecap="round"
                    />
                    <path
                      d="M699 583l5 3-5 3"
                      stroke="#2a2118"
                      stroke-width="2.2"
                      fill="none"
                      stroke-linecap="round"
                    />
                    <ellipse cx="681" cy="584" rx="5.4" ry="3.2" fill="#f2a48c" opacity="0.6" />
                    <ellipse cx="720" cy="584" rx="5.4" ry="3.2" fill="#f2a48c" opacity="0.6" />
                    <path
                      d="M620 598c-16 6-24-6-18-16"
                      stroke="#e8a870"
                      stroke-width="9"
                      fill="none"
                      stroke-linecap="round"
                    />
                    <g
                      class="zzz"
                      fill="none"
                      stroke="#2a2118"
                      stroke-width="3"
                      stroke-linecap="round"
                    >
                      <path d="M726 546h10l-10 8h10" />
                    </g>
                  </g>
                </g>
                <path
                  d="M412 250c26 10 42 40 34 70-6 20-26 24-42 16Z"
                  fill="#3f7d78"
                  class="ln ln2"
                />
                <path
                  d="M418 268l24 6M420 286l26 6M418 304l24 6"
                  stroke="#2c5a56"
                  stroke-width="2"
                />
                <g stroke="#2c5a56" stroke-width="1.6" stroke-linecap="round">
                  <path d="M406 334l-2 8M416 336v8M426 336l2 8" />
                </g>
                <path
                  d="M134 334l-6 30"
                  stroke="#2a2118"
                  stroke-width="4.6"
                  stroke-linecap="round"
                />
                <path
                  d="M390 334l6 30"
                  stroke="#2a2118"
                  stroke-width="4.6"
                  stroke-linecap="round"
                />
                <ellipse cx="262" cy="344" rx="140" ry="11" fill="url(#rmHatch)" opacity="0.16" />
                <g class="twinkle" stroke="#f2b23c" stroke-width="2.2" stroke-linecap="round">
                  <path d="M84 168v10M79 173h10" />
                  <path d="M446 148v8M442 152h8" />
                </g>
              </svg>
            </div>
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">沙发</p>
                <h2 class="spot-title">{{ HONOREE }}，欢迎回来</h2>
                <p class="spot-text">
                  从 {{ JOIN_DATE }} 进群算起，你在这儿三年了。位置一直给你留着～
                  猫先占了，你挤一挤。
                </p>
              </div>
            </div>
          </div>

          <!-- 落地灯 -->
          <div v-else-if="activeSpot === 'lamp'" class="spot-body">
            <div class="spot-art">
              <span class="panel-no">02</span>
              <svg viewBox="0 0 420 440" fill="none" aria-hidden="true">
                <rect x="0" y="0" width="420" height="330" fill="url(#rmWall)" />
                <rect x="0" y="0" width="420" height="330" fill="url(#rmMotif)" opacity="0.55" />
                <rect x="0" y="314" width="420" height="16" fill="#efe0c0" class="ln ln2" />
                <rect x="0" y="330" width="420" height="110" fill="url(#rmFloor)" />
                <g stroke="#c19a6b" stroke-width="1.4" opacity="0.55" stroke-linecap="round">
                  <path d="M0 366C120 362 300 372 420 364" />
                  <path d="M0 404C120 410 300 398 420 406" />
                  <path d="M228 330v34M120 366v36" />
                </g>
                <rect x="0" y="0" width="420" height="42" fill="url(#rmHatch)" opacity="0.13" />
                <!-- 墙上的小画 -->
                <g transform="rotate(-2 330 118)">
                  <rect
                    x="288"
                    y="76"
                    width="86"
                    height="72"
                    rx="3"
                    fill="#fffdf6"
                    class="ln ln2"
                  />
                  <rect x="296" y="84" width="70" height="50" fill="#cfe3d4" />
                  <path
                    d="M296 134l22-24 16 14 14-20 18 30Z"
                    fill="#7fa86a"
                    class="ln1"
                    stroke="#2a2118"
                  />
                  <circle cx="312" cy="96" r="5" fill="#f6c65a" />
                </g>
                <ellipse cx="205" cy="404" rx="96" ry="14" fill="#3a2c1e" opacity="0.12" />
                <ellipse cx="205" cy="396" rx="74" ry="15" fill="#f2e3c4" class="ln" />
                <path d="M205 392V196" stroke="#2a2118" stroke-width="6.4" stroke-linecap="round" />
                <circle cx="205" cy="300" r="6" fill="#f2e3c4" class="ln ln2" />
                <!-- 灯罩：上窄下宽 -->
                <path d="M128 196H272L250 136H150Z" fill="#f0bc4e" class="ln" />
                <path d="M128 196H272l-3-14H131Z" fill="#c99432" opacity="0.5" />
                <path d="M150 136H250" stroke="#b9842c" stroke-width="2.6" />
                <g stroke="#b9842c" stroke-width="1.6" stroke-linecap="round" opacity="0.42">
                  <path d="M160 142l-10 50" />
                  <path d="M178 142l-5 52" />
                  <path d="M196 142l-2 52" />
                  <path d="M214 142l2 52" />
                  <path d="M232 142l5 52" />
                </g>
                <path d="M205 196v26" stroke="#2a2118" stroke-width="2.5" stroke-linecap="round" />
                <circle cx="205" cy="228" r="6" fill="#f6c65a" class="ln ln2" />

                <g v-if="lampOn">
                  <circle cx="205" cy="240" r="170" fill="url(#rmGlow)" />
                  <path d="M128 196L54 404h300L272 196Z" fill="url(#rmCone)" />
                </g>

                <!-- 书 + 杯 -->
                <g>
                  <rect
                    x="58"
                    y="382"
                    width="62"
                    height="11"
                    rx="2"
                    fill="#9fc6e0"
                    class="ln1"
                    stroke="#2a2118"
                  />
                  <rect
                    x="52"
                    y="371"
                    width="58"
                    height="11"
                    rx="2"
                    fill="#e8705a"
                    class="ln1"
                    stroke="#2a2118"
                  />
                  <rect
                    x="62"
                    y="360"
                    width="52"
                    height="11"
                    rx="2"
                    fill="#f6c65a"
                    class="ln1"
                    stroke="#2a2118"
                  />
                  <path d="M120 374h16v20h-16Z" fill="#fffdf6" class="ln1" stroke="#2a2118" />
                  <path
                    d="M136 378c7 0 7 11 0 11"
                    stroke="#2a2118"
                    stroke-width="1.8"
                    fill="none"
                  />
                </g>
                <!-- 坐在灯边的猫 -->
                <g class="cat">
                  <ellipse cx="313" cy="400" rx="30" ry="6" fill="#3a2c1e" opacity="0.12" />
                  <ellipse cx="313" cy="376" rx="19" ry="23" fill="#f5bd8b" class="ln" />
                  <path
                    d="M303 396v-8M323 396v-8"
                    stroke="#e0a06a"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                  <path
                    d="M305 366c4-4 12-4 16 0"
                    stroke="#f8d0a8"
                    stroke-width="4"
                    fill="none"
                    stroke-linecap="round"
                  />
                  <circle cx="309" cy="344" r="16" fill="#f9cda0" class="ln" />
                  <path d="M296 334l-5-15 14 8Z" fill="#f9cda0" class="ln ln2" />
                  <path d="M322 334l5-15-14 8Z" fill="#f9cda0" class="ln ln2" />
                  <circle cx="303" cy="342" r="2.2" fill="#2a2118" />
                  <circle cx="315" cy="342" r="2.2" fill="#2a2118" />
                  <path
                    d="M307 349l3 2-3 2"
                    stroke="#2a2118"
                    stroke-width="1.4"
                    fill="none"
                    stroke-linecap="round"
                  />
                  <path
                    d="M304 353q4 2 8 0"
                    stroke="#2a2118"
                    stroke-width="1.3"
                    fill="none"
                    stroke-linecap="round"
                  />
                  <ellipse cx="297" cy="350" rx="4" ry="2.4" fill="#f2a48c" opacity="0.6" />
                  <ellipse cx="321" cy="350" rx="4" ry="2.4" fill="#f2a48c" opacity="0.6" />
                  <path
                    d="M332 388c12 0 17-10 12-19"
                    stroke="#e8a870"
                    stroke-width="7"
                    fill="none"
                    stroke-linecap="round"
                  />
                </g>
                <g
                  class="twinkle"
                  v-if="lampOn"
                  stroke="#f2b23c"
                  stroke-width="2.4"
                  stroke-linecap="round"
                >
                  <path d="M258 120v12M252 126h12" />
                  <path d="M304 160v9M300 164h9" />
                  <path d="M164 108v9M160 112h9" />
                </g>
              </svg>
            </div>
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">落地灯</p>
                <h2 class="spot-title">{{ lampOn ? '屋里暖起来了' : '屋子有点暗' }}</h2>
                <p class="spot-text">
                  {{
                    lampOn
                      ? '灯亮着，猫在打盹。冬眠生存那几晚，这盏灯也是亮到最后的。'
                      : '点一下开关，把屋子点亮。'
                  }}
                </p>
                <button class="room-btn room-btn-accent" type="button" @click="toggleLamp">
                  {{ lampOn ? '关灯' : '开灯' }}
                </button>
              </div>
            </div>
          </div>

          <!-- 咖啡机 -->
          <div v-else-if="activeSpot === 'coffee'" class="spot-body">
            <div class="spot-art">
              <span class="panel-no">03</span>
              <svg viewBox="0 0 420 380" fill="none" aria-hidden="true">
                <rect x="0" y="0" width="420" height="292" fill="url(#rmWall)" />
                <rect x="0" y="0" width="420" height="292" fill="url(#rmMotif)" opacity="0.55" />
                <rect x="0" y="276" width="420" height="16" fill="#efe0c0" class="ln ln2" />
                <rect x="0" y="292" width="420" height="88" fill="url(#rmFloor)" />
                <g stroke="#c19a6b" stroke-width="1.4" opacity="0.55" stroke-linecap="round">
                  <path d="M0 326C130 322 290 332 420 324" />
                  <path d="M0 358C130 364 290 352 420 360" />
                  <path d="M262 292v34M130 326v32" />
                </g>
                <rect x="0" y="0" width="420" height="40" fill="url(#rmHatch)" opacity="0.13" />
                <ellipse cx="210" cy="332" rx="150" ry="12" fill="#3a2c1e" opacity="0.13" />
                <rect x="40" y="242" width="340" height="76" rx="7" fill="#c08457" class="ln" />
                <rect x="52" y="252" width="140" height="56" rx="3" fill="#dfa978" class="ln ln2" />
                <rect
                  x="230"
                  y="252"
                  width="138"
                  height="56"
                  rx="3"
                  fill="#dfa978"
                  class="ln ln2"
                />
                <path
                  d="M62 262c8 16 8 36 0 46M240 262c8 16 8 36 0 46"
                  stroke="#c98f5e"
                  stroke-width="2"
                  fill="none"
                  opacity="0.6"
                />
                <circle cx="200" cy="278" r="3.2" fill="#2a2118" />
                <circle cx="210" cy="278" r="3.2" fill="#2a2118" />
                <path
                  d="M60 318l-5 22M360 318l5 22"
                  stroke="#2a2118"
                  stroke-width="4.6"
                  stroke-linecap="round"
                />

                <rect x="120" y="176" width="180" height="70" rx="8" fill="#d0573f" class="ln" />
                <rect
                  x="134"
                  y="190"
                  width="152"
                  height="32"
                  rx="4"
                  fill="#f7ecd8"
                  class="ln ln2"
                />
                <circle cx="210" cy="206" r="9" fill="#fffdf6" class="ln ln2" />
                <path d="M210 206l6-6" stroke="#2a2118" stroke-width="2" stroke-linecap="round" />
                <rect x="178" y="228" width="64" height="18" rx="2" fill="#8f3326" class="ln ln2" />
                <path d="M192 246h36l-5 20h-26Z" fill="#fffdf6" class="ln ln2" />
                <path d="M228 250c14-2 16 14 2 16" stroke="#2a2118" stroke-width="2" fill="none" />
                <g
                  class="steam"
                  stroke="#2a2118"
                  stroke-width="2"
                  fill="none"
                  stroke-linecap="round"
                >
                  <path d="M200 238c-6-10 6-16 0-26" />
                  <path d="M220 238c-6-10 6-16 0-26" />
                </g>
                <!-- 豆子 -->
                <g fill="#6b4a33">
                  <ellipse cx="88" cy="334" rx="4" ry="5.4" transform="rotate(-18 88 334)" />
                  <ellipse cx="106" cy="344" rx="4" ry="5.4" transform="rotate(22 106 344)" />
                  <ellipse cx="318" cy="340" rx="4" ry="5.4" transform="rotate(-12 318 340)" />
                  <ellipse cx="336" cy="328" rx="4" ry="5.4" transform="rotate(30 336 328)" />
                </g>
                <!-- 小菜单卡 -->
                <g transform="rotate(-5 330 210)">
                  <rect
                    x="300"
                    y="166"
                    width="60"
                    height="46"
                    rx="3"
                    fill="#fffdf6"
                    class="ln ln2"
                  />
                  <path
                    d="M310 180h40M310 190h40M310 200h26"
                    stroke="#b8a68c"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </g>
              </svg>
            </div>
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">咖啡机</p>
                <h2 class="spot-title">2026 年，Ryyik 在服务器里开了家咖啡店</h2>
                <p class="spot-text">招牌写着「咖啡 &amp; 照片，今日特价 1.9」。券给你，收下它。</p>
              </div>
              <div class="coupon" :class="{ 'is-claimed': couponClaimed }">
                <p class="coupon-kicker">GIFT COUPON</p>
                <h3 class="coupon-title">礼物券</h3>
                <p class="coupon-text">凭此券可在 Ryyik 咖啡店兑换一杯手冲，照片随便看。</p>
                <div class="coupon-dash" aria-hidden="true"></div>
                <div class="coupon-meta">
                  <span>NO. {{ HONOREE }}</span
                  ><span>BOH · 2026</span>
                </div>
                <button
                  class="room-btn"
                  type="button"
                  :disabled="couponClaimed"
                  @click="claimCoupon"
                >
                  {{ couponClaimed ? '已收下 ✓' : '收下这张券' }}
                </button>
              </div>
            </div>
          </div>

          <!-- 礼物盒 -->
          <div v-else-if="activeSpot === 'gift'" class="spot-body">
            <div class="spot-art gift-art">
              <span class="panel-no">04</span>
              <svg viewBox="0 0 420 420" fill="none" aria-hidden="true">
                <rect x="0" y="0" width="420" height="330" fill="url(#rmWall)" />
                <rect x="0" y="0" width="420" height="330" fill="url(#rmMotif)" opacity="0.55" />
                <rect x="0" y="314" width="420" height="16" fill="#efe0c0" class="ln ln2" />
                <rect x="0" y="330" width="420" height="90" fill="url(#rmFloor)" />
                <g stroke="#c19a6b" stroke-width="1.4" opacity="0.55" stroke-linecap="round">
                  <path d="M0 366C130 362 290 372 420 364" />
                  <path d="M0 400C130 406 290 396 420 402" />
                  <path d="M288 330v34M140 366v34" />
                </g>
                <rect x="0" y="0" width="420" height="44" fill="url(#rmHatch)" opacity="0.13" />
                <ellipse cx="210" cy="388" rx="130" ry="12" fill="#3a2c1e" opacity="0.12" />
                <path
                  d="M100 246c60-6 160-6 220 0l-8 126c-62 12-142 12-204 0Z"
                  fill="#e8574a"
                  class="ln"
                />
                <g fill="#f8dd9a" opacity="0.6">
                  <circle cx="132" cy="286" r="3.4" />
                  <circle cx="160" cy="316" r="3.4" />
                  <circle cx="192" cy="280" r="3.4" />
                  <circle cx="238" cy="340" r="3.4" />
                  <circle cx="270" cy="290" r="3.4" />
                  <circle cx="298" cy="332" r="3.4" />
                  <circle cx="206" cy="358" r="3" />
                </g>
                <rect x="202" y="246" width="18" height="126" fill="#f6c65a" class="ln ln2" />
                <rect x="100" y="286" width="220" height="15" fill="#f6c65a" class="ln ln2" />
                <path
                  d="M210 246c-26-28-62-20-46-2 14 14 32 6 46 2Z"
                  fill="#f6c65a"
                  class="ln ln2"
                />
                <path
                  d="M210 246c26-28 62-20 46-2-14 14-32 6-46 2Z"
                  fill="#f6c65a"
                  class="ln ln2"
                />
                <circle cx="210" cy="246" r="7" fill="#e0a832" class="ln ln2" />
                <!-- 碎纸屑 -->
                <g class="confetti">
                  <rect
                    x="76"
                    y="120"
                    width="10"
                    height="6"
                    rx="1"
                    fill="#8fbf9f"
                    transform="rotate(-24 81 123)"
                  />
                  <rect
                    x="332"
                    y="150"
                    width="10"
                    height="6"
                    rx="1"
                    fill="#9fc6e0"
                    transform="rotate(32 337 153)"
                  />
                  <rect
                    x="96"
                    y="204"
                    width="9"
                    height="5"
                    rx="1"
                    fill="#f6c65a"
                    transform="rotate(14 100 206)"
                  />
                  <rect
                    x="326"
                    y="242"
                    width="9"
                    height="5"
                    rx="1"
                    fill="#e8705a"
                    transform="rotate(-18 330 244)"
                  />
                  <circle cx="120" cy="96" r="3.4" fill="#e8705a" />
                  <circle cx="300" cy="106" r="3" fill="#f6c65a" />
                  <circle cx="356" cy="196" r="3" fill="#8fbf9f" />
                  <circle cx="62" cy="266" r="3" fill="#9fc6e0" />
                </g>
                <g class="twinkle" stroke="#f2b23c" stroke-width="2.4" stroke-linecap="round">
                  <path d="M150 148v12M144 154h12" />
                  <path d="M300 178v10M295 183h10" />
                </g>
              </svg>
              <div class="gift-card">
                <p class="gift-card-title">生日快乐，{{ HONOREE }}</p>
                <p class="gift-card-text">
                  你进群那天之后的活动，我们一场都没漏下。明年还有新的，记得来。
                </p>
                <p class="gift-card-sign">— 方块之家</p>
              </div>
            </div>
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">礼物盒</p>
                <h2 class="spot-title">盒子里只有一张贺卡</h2>
                <p class="spot-text">但这句话，是认真写给你的。</p>
              </div>
            </div>
          </div>

          <!-- 八周年合影：挂在墙上的相框，点开读祝福 -->
          <div v-else-if="activeSpot === 'anniversary'" class="spot-body is-stacked">
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">八周年合影</p>
                <h2 class="spot-title">墙上的这张合照</h2>
                <p class="spot-text">照片下面挂了一排祝福。想添一句的话，跟 Ryyik 说一声就行。</p>
              </div>
            </div>

            <figure class="anniv-photo">
              <img :src="groupPhoto" alt="BOH 八周年大合照" loading="lazy" decoding="async" />
              <figcaption>BOH · 八周年合影</figcaption>
            </figure>

            <div class="photo-notes-block">
              <p class="notes-label">挂在照片下的祝福</p>
              <div class="photo-notes">
                <span
                  v-for="(wish, index) in ANNIV_WISHES"
                  :key="wish.from"
                  class="photo-note"
                  :class="`tn-${index % 4}`"
                >
                  {{ wish.text }}
                  <em>— {{ wish.from }}</em>
                </span>
              </div>
              <p class="anniv-hint">想添一句？跟 Ryyik 说一声，挂上来。</p>
            </div>
          </div>

          <!-- 信箱：投祝福 -->
          <div v-else-if="activeSpot === 'mail'" class="spot-body is-stacked">
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">信箱</p>
                <h2 class="spot-title">把祝福投进信箱</h2>
                <p class="spot-text">写给 {{ HONOREE }} 的话都会送到。落款就是你的昵称。</p>
              </div>
            </div>

            <div class="mail-form">
              <p class="mail-paper-line" aria-hidden="true">To: {{ HONOREE }} · 12.05</p>
              <label class="mail-field">
                <span>落款（不可修改）</span>
                <p class="mail-name" :class="{ 'is-empty': !isLoggedIn }">
                  {{ isLoggedIn ? userInfo?.username || '—' : '登录后自动带上你的昵称' }}
                </p>
              </label>
              <label class="mail-field">
                <span>祝福</span>
                <textarea
                  v-model="mailText"
                  rows="4"
                  maxlength="300"
                  placeholder="写点什么吧…"
                  :disabled="mailSending"
                ></textarea>
              </label>
              <div class="mail-actions">
                <button v-if="!isLoggedIn" class="room-btn" type="button" @click="sendMail">
                  登录后投递
                </button>
                <button
                  v-else
                  class="room-btn room-btn-accent"
                  type="button"
                  :disabled="!canSendMail || mailSending"
                  @click="sendMail"
                >
                  {{ mailSending ? '投递中…' : '投进信箱' }}
                </button>
                <span class="mail-count">{{ mailText.length }}/300</span>
              </div>
            </div>

            <div class="photo-notes-block">
              <p class="notes-label">信箱里已有的信</p>
              <div v-if="mailLoading" class="mail-empty">翻找信件中…</div>
              <div v-else-if="mailLoadFailed" class="mail-empty">
                信件没取出来，<button class="mail-retry" type="button" @click="loadMail">
                  再翻一次
                </button>
              </div>
              <div v-else-if="mailWishes.length === 0" class="mail-empty">
                信箱还空着，第一封就是你的。
              </div>
              <div v-else class="photo-notes">
                <span
                  v-for="(wish, index) in mailWishes"
                  :key="wish.id"
                  class="photo-note"
                  :class="`tn-${index % 4}`"
                >
                  {{ wish.content }}
                  <em>— {{ wish.author_name }}</em>
                  <button
                    v-if="wish.author_id && wish.author_id === userInfo?.id"
                    class="mail-del"
                    :class="{ 'is-armed': mailDeleteArmedId === wish.id }"
                    type="button"
                    :disabled="mailDeletingId === wish.id"
                    @click="removeWish(wish)"
                  >
                    {{
                      mailDeletingId === wish.id
                        ? '删除中…'
                        : mailDeleteArmedId === wish.id
                          ? '再点一次确认'
                          : '删除'
                    }}
                  </button>
                </span>
              </div>
            </div>
          </div>

          <!-- 照片墙 -->
          <div v-else class="spot-body is-stacked">
            <div class="spot-copy">
              <div class="spot-bubble">
                <p class="spot-kicker">活动档案</p>
                <h2 class="spot-title">从你进群那天起，我们一起办过的活动</h2>
                <p class="spot-text">
                  2023 年 9 月 16 日之后的活动都在墙上，{{ ACTIVITIES.length }} 场，一场没落。
                </p>
              </div>
            </div>

            <p class="archive-lead">
              <span class="archive-mark">{{ JOIN_DATE }}</span>
              <span class="archive-text">{{ HONOREE }} 进群 · 故事从这里接上</span>
            </p>

            <div class="photo-grid">
              <figure v-for="act in ACTIVITIES" :key="act.date + act.title" class="photo-card">
                <img :src="act.image" :alt="act.title" loading="lazy" decoding="async" />
                <figcaption>
                  <b>{{ act.title }}</b>
                  <span>{{ act.date }}</span>
                </figcaption>
              </figure>
            </div>

            <div class="photo-notes-block">
              <p class="notes-label">活动里的原话</p>
              <div class="photo-notes">
                <span
                  v-for="(note, index) in ACTIVITY_QUOTES"
                  :key="note.from"
                  class="photo-note"
                  :class="`tn-${index % 4}`"
                >
                  {{ note.text }}
                  <em>— {{ note.from }}</em>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>
