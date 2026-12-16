<script setup>
/**
 * 年度回顾 · 个人成绩单牌组（竖向整屏翻页）。
 *
 * 一屏一个新东西：封面 / 发帖 / 评论 / 点赞(累计) / 最热帖(条件) / 签到 /
 * 代码提交 / 2026活动 / 陪伴天数 / 收尾。每屏 100dvh + scroll-snap，
 * 数字进入视口才从 0 滚动。未登录走登录引导；0/错误各自兜底。
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { resolveDbCardImage } from '@/utils/db-image-url.js';
import { prefersReducedMotion } from '@/utils/motion.js';
import { useAuthStore } from '@/stores/auth';
import { useYearReviewStats } from '@/composables/useYearReviewStats';
import CountUp from './CountUp.vue';

const router = useRouter();
const auth = useAuthStore();
const { loading, error, screens, year, isLoggedIn, userInfo, load } = useYearReviewStats();

const reduce = ref(false);
const NUM_TYPES = new Set(['posts', 'comments', 'likes', 'checkins', 'commits', 'join']);
const isNumType = (t) => NUM_TYPES.has(t);

const KICKERS = {
  posts: '发帖',
  comments: '评论',
  likes: '点赞',
  checkins: '签到',
  commits: '社区代码更新',
  join: '陪伴',
};
const UNITS = {
  posts: '篇帖子',
  comments: '条评论',
  likes: '个赞',
  checkins: '周签到',
  commits: '次代码提交',
  join: '天',
};
const kickerOf = (t) => KICKERS[t] || '';
const unitOf = (t) => UNITS[t] || '';

const initial = computed(() => String(userInfo.value?.username || '你').slice(0, 1));

function lineOf(s) {
  switch (s.type) {
    case 'posts':
      return '2026 年，你在方块街论坛发布了这些帖子。';
    case 'comments':
      return '你一共写下了这些评论，参与每一场讨论。';
    case 'likes':
      return `${s.note || '累计'}，你把赞送给了喜欢的内容。`;
    case 'checkins':
      return '今年，你在论坛一次次按时签到。';
    case 'commits':
      return '自开源以来，方块社区已历经这些次代码提交更新。';
    case 'join':
      return '从加入那天起，你已经陪伴方块之家这么久。';
    default:
      return '';
  }
}

const actCovers = (list) =>
  (list || [])
    .map((a) => ({ id: a.id, src: resolveDbCardImage(a.image) }))
    .filter((a) => a.src)
    .slice(0, 8);

const openLogin = () => {
  auth.showLoginModal = true;
};

function scrollDeckTop() {
  const scroller = document.querySelector('.yr-scroller');
  scroller?.scrollTo({ top: 0, behavior: 'smooth' });
}

function restart() {
  scrollDeckTop();
  void load();
}

const goHome = () => router.push('/');

onMounted(() => {
  reduce.value = prefersReducedMotion();
  // 首次加载与登录/换号重拉由 useYearReviewStats 内部 watch(immediate) 负责，
  // 这里不再重复发起请求（否则首屏会并发两次相同查询）。
});
</script>

<template>
  <div class="yr-deck">
    <!-- 未登录：登录引导 -->
    <article v-if="!isLoggedIn" class="yr-slide yr-slide--gate">
      <div class="yr-gate-card">
        <p class="yr-slide-kicker">BOH · {{ year }} 年度回顾</p>
        <h2 class="yr-gate-title">登录后，<br />看看你的 {{ year }}</h2>
        <p class="yr-gate-desc">这一年在方块之家留下的每一笔，都值得再看一眼。</p>
        <button type="button" class="yr-cta is-primary" @click="openLogin">登录 / 注册</button>
      </div>
    </article>

    <!-- 加载中 -->
    <article v-else-if="loading" class="yr-slide yr-slide--loading">
      <span class="yr-dots">正在整理你的这一年…</span>
    </article>

    <!-- 加载失败 -->
    <article v-else-if="error" class="yr-slide yr-slide--error">
      <div class="yr-gate-card">
        <p class="yr-slide-kicker">BOH · {{ year }} 年度回顾</p>
        <h2 class="yr-gate-title">年度数据加载失败</h2>
        <p class="yr-gate-desc">{{ error }}</p>
        <button type="button" class="yr-cta" @click="load">重试</button>
      </div>
    </article>

    <!-- 已登录但缺少可渲染牌组（profile 还在加载）：不留白页 -->
    <article v-else-if="!screens.length" class="yr-slide yr-slide--loading">
      <span class="yr-dots">正在整理你的这一年…</span>
    </article>

    <!-- 牌组 -->
    <template v-else>
      <article
        v-for="s in screens"
        :key="s.type"
        class="yr-slide"
        :class="`yr-slide--${s.type}`"
        :style="{ '--accent': s.accent || '#ffd166' }"
      >
        <!-- 封面 -->
        <template v-if="s.type === 'cover'">
          <div class="yr-cover-avatar">
            <img v-if="userInfo.avatarUrl" :src="userInfo.avatarUrl" :alt="userInfo.username" />
            <span v-else class="yr-cover-avatar-fallback">{{ initial }}</span>
          </div>
          <p class="yr-slide-kicker">BOH · 年度回顾</p>
          <h2 class="yr-big">{{ year }}</h2>
          <p class="yr-cover-name">属于 {{ userInfo.username || '你' }} 的一年</p>
        </template>

        <!-- 数字类 -->
        <template v-else-if="isNumType(s.type)">
          <p class="yr-slide-kicker">{{ kickerOf(s.type) }}</p>
          <div class="yr-num">
            <CountUp :to="s.value" :reduce="reduce" /><span class="yr-unit">{{
              unitOf(s.type)
            }}</span>
          </div>
          <p class="yr-slide-line">{{ lineOf(s) }}</p>
        </template>

        <!-- 最热帖（条件屏） -->
        <template v-else-if="s.type === 'hot'">
          <p class="yr-slide-kicker">最火热的一贴</p>
          <h2 class="yr-hot-title">《{{ s.hotPost.title }}》</h2>
          <p class="yr-slide-line">
            拿下
            <strong class="yr-hot-likes">{{ s.hotPost.likes }}</strong> 个赞，是今年社区最火的一贴。
          </p>
        </template>

        <!-- 2026 活动 -->
        <template v-else-if="s.type === 'activities'">
          <p class="yr-slide-kicker">{{ year }} · 我们举办的活动</p>
          <div class="yr-num">
            <CountUp :to="s.value" :reduce="reduce" /><span class="yr-unit">场活动</span>
          </div>
          <div v-if="s.list.length" class="yr-acts">
            <div
              v-for="a in actCovers(s.list)"
              :key="a.id"
              class="yr-act"
              :style="{ backgroundImage: `url(${a.src})` }"
            ></div>
          </div>
          <p v-else class="yr-slide-line">这一年，我们还在筹备下一场相聚。</p>
        </template>

        <!-- 收尾 -->
        <template v-else-if="s.type === 'closing'">
          <p class="yr-slide-kicker">BOH · 年度回顾</p>
          <h2 class="yr-closing-title">这只是一部分，<br />你的 {{ year }} 还在继续。</h2>
          <div class="yr-closing-actions">
            <button type="button" class="yr-cta is-primary" @click="restart">再看一遍</button>
            <button type="button" class="yr-cta" @click="goHome">回到首页</button>
          </div>
        </template>
      </article>
    </template>
  </div>
</template>

<style scoped>
.yr-deck {
  display: block;
}

.yr-slide {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(12px, 2.2vh, 24px);
  height: 100dvh;
  padding: 0 24px;
  overflow: hidden;
  scroll-snap-align: start;
  text-align: center;
  background: #070709;
  color: #fff;
  font-family:
    'Inter',
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    'PingFang SC',
    'Microsoft YaHei',
    sans-serif;
}
/* 每屏一层随 accent 变的柔光 */
.yr-slide::before {
  content: '';
  position: absolute;
  inset: -20%;
  background: radial-gradient(circle at 50% 40%, var(--accent, #ffd166), transparent 62%);
  opacity: 0.16;
  filter: blur(40px);
  z-index: 0;
}
.yr-slide > * {
  position: relative;
  z-index: 1;
}

.yr-slide-kicker {
  margin: 0;
  font-size: clamp(12px, 1.5vw, 15px);
  font-weight: 700;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--accent, #ffd166);
  opacity: 0.92;
}

/* 大数字 */
.yr-num {
  display: flex;
  align-items: baseline;
  gap: 0.14em;
  font-size: clamp(4rem, 17vw, 11rem);
  font-weight: 900;
  line-height: 0.95;
  letter-spacing: -0.03em;
  color: var(--accent, #fff);
  filter: drop-shadow(0 10px 40px rgba(0, 0, 0, 0.45));
}
.yr-unit {
  font-size: clamp(1rem, 3.2vw, 1.8rem);
  font-weight: 700;
  color: rgba(255, 255, 255, 0.78);
  letter-spacing: 0;
}
.yr-slide-line {
  max-width: min(92vw, 560px);
  margin: 0;
  font-size: clamp(14px, 1.9vw, 19px);
  line-height: 1.7;
  color: rgba(255, 255, 255, 0.74);
}
.yr-slide-line strong,
.yr-hot-likes {
  color: var(--accent);
  font-size: 1.2em;
}

/* 封面 */
.yr-cover-avatar {
  width: clamp(96px, 22vw, 168px);
  height: clamp(96px, 22vw, 168px);
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid rgba(255, 255, 255, 0.2);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
  margin-bottom: 6px;
}
.yr-cover-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.yr-cover-avatar-fallback {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  font-size: clamp(40px, 9vw, 68px);
  font-weight: 800;
  color: #fff;
  background: linear-gradient(135deg, #345, #123);
}
.yr-big {
  margin: 0;
  font-size: clamp(5rem, 26vw, 16rem);
  font-weight: 900;
  line-height: 0.9;
  letter-spacing: -0.04em;
  background: linear-gradient(120deg, #ffe6a8, #ffb347);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.yr-cover-name {
  margin: 0;
  font-size: clamp(15px, 2.2vw, 20px);
  color: rgba(255, 255, 255, 0.85);
}

/* 最热帖 */
.yr-hot-title {
  margin: 0;
  max-width: min(92vw, 760px);
  font-size: clamp(1.8rem, 6vw, 3.4rem);
  font-weight: 800;
  line-height: 1.2;
  color: #fff;
  text-shadow: 0 8px 40px rgba(255, 138, 61, 0.45);
}

/* 活动横条 */
.yr-acts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  max-width: min(94vw, 720px);
  margin-top: 4px;
}
.yr-act {
  width: clamp(64px, 15vw, 110px);
  aspect-ratio: 4 / 3;
  border-radius: 10px;
  background-size: cover;
  background-position: center;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}

/* 收尾 */
.yr-closing-title {
  margin: 0;
  font-size: clamp(1.7rem, 5.4vw, 3rem);
  font-weight: 800;
  line-height: 1.28;
  background: linear-gradient(120deg, #ffe6a8, #ffb347);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.yr-closing-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 14px;
  margin-top: 8px;
}

/* 登录 / 错误卡 */
.yr-slide--gate,
.yr-slide--error,
.yr-slide--loading {
  background: radial-gradient(circle at 50% 40%, #14203a, #070709 70%);
}
.yr-gate-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  max-width: min(92vw, 460px);
  padding: 40px 30px;
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: var(--glass-filter-light);
  -webkit-backdrop-filter: var(--glass-filter-light);
}
.yr-gate-title {
  margin: 0;
  font-size: clamp(1.6rem, 5vw, 2.4rem);
  font-weight: 800;
  line-height: 1.2;
}
.yr-gate-desc {
  margin: 0;
  font-size: 15px;
  line-height: 1.7;
  color: rgba(255, 255, 255, 0.68);
  overflow-wrap: anywhere;
}
.yr-dots {
  font-size: 15px;
  letter-spacing: 0.08em;
  color: rgba(255, 255, 255, 0.6);
}

/* 按钮 */
.yr-cta {
  min-height: 48px;
  padding: 0 28px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 999px;
  color: #fff;
  background: rgba(255, 255, 255, 0.06);
  font: inherit;
  font-size: 15px;
  font-weight: 650;
  cursor: pointer;
  transition:
    transform 0.2s ease,
    background-color 0.2s ease;
}
.yr-cta:hover {
  transform: translateY(-2px);
  background: rgba(255, 255, 255, 0.12);
}
.yr-cta.is-primary {
  border-color: transparent;
  color: #1a1205;
  background: linear-gradient(120deg, #ffe6a8, #ffb347);
}
.yr-cta.is-primary:hover {
  filter: brightness(1.05);
}
</style>
