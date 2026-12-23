<script setup>
/**
 * 第 5 幕 · 回顾 / 我自己 —— 「年度回放机」棉球小猫对话。
 *
 * 交互口径（2026-12-23 第五版 · 轻糖小猫朋友口吻）：
 * · 棉球小猫（仓库贴纸包 public/sticker-packs/mianqiu/v1 的动图，按情绪切猫）：
 *   开场先打招呼「你终于来啦！你的 2026 小本本，我早就翻好啦。」→ 按「回访频率」（签到周数 + 活跃天数）
 *   给一句有情绪的反应（低 → 哭、高 → 开心、全无 → 趴平）→ 再翻第一页。
 * · 纸面上一台白底像素窗口：左栏棉球小猫、轮次像素爱心与三格像素档案；右栏「棉球小猫的发现」
 *   对话流（像素气泡）+ 底部像素按钮。
 * · 用户问、小猫答。每一轮三个问题都要问完才收束（任意顺序；问过的标「已问」）；
 *   三格档案全填满 → 收束句 → 下一轮。
 * · 点问题后先假装思考（拿笔猫 + 心声点，THINK_MS），回复中一直用拿笔猫循环 →
 *   打字/思考都走 data-ny-stage / data-ny-typing / data-ny-thinking 供探针断言；
 *   reduce-motion（或关闭界面动效）时跳过等待与逐字、小猫只用静帧。
 * · 第 4 轮不让用户选：翻完三页后直接颁发年度称号（规则在 data/interview.js 的 awardTitle），
 *   称号落到左栏卡片 + 印章理由 → 签发结语 → 复制这段访谈 / 再聊一次 / 翻下一章（emit next）。
 * · 数据由 index.vue 的 useYearReviewStats 拉取后经 props 传入（year-review-api.js），台词与规则在 data/interview.js；
 *   加载 / 失败 / 游客 / 全 0 都只给真实状态，不造假数据。
 */
import { computed, nextTick, onBeforeUnmount, ref, toRef, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { useGlobalAiPreferences } from '@/composables/useGlobalAiPreferences.js';
import { stickerAnimatedUrl, stickerStillUrl } from '@/config/sticker-pack.js';
import { RECAP_YEAR } from '../data/content.js';
import {
  THINK_MS,
  TYPE_SPEED,
  buildFinalLine,
  buildInterview,
  buildSummary,
  splitHighlight,
} from '../data/interview.js';

const props = defineProps({
  active: { type: Boolean, default: false },
  reduce: { type: Boolean, default: false },
  /** 个人年度统计由 index.vue 的 useYearReviewStats 统一拉取后传入（本幕与日历幕共用） */
  stats: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  joinDays: { type: Number, default: null },
});

const emit = defineEmits(['next', 'retry', 'award']);

const auth = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(auth);
const stats = toRef(props, 'stats');
const loading = toRef(props, 'loading');
const error = toRef(props, 'error');
const joinDays = toRef(props, 'joinDays');
const load = () => emit('retry');
const { preferences } = useGlobalAiPreferences();

/** 无动效档：系统 reduce-motion 或设置里关掉界面动效 → 跳过等待与逐字，小猫只用静帧 */
const animOff = computed(() => props.reduce || preferences.animationsEnabled === false);

const ready = computed(() => !loading.value && !error.value && !!stats.value);

const interview = computed(() => {
  if (!stats.value) return null;
  return buildInterview({
    stats: stats.value,
    joinDays: joinDays.value,
    joinDate: userInfo.value?.joinDate || '',
    username: userInfo.value?.username || '',
  });
});

const rounds = computed(() => interview.value?.rounds || []);
const meta = computed(() => interview.value?.meta || null);
const greeting = computed(() => interview.value?.greeting || null);

/* ── 播放状态机 ── */
const stage = ref('greeting'); // greeting | react | opening | idle | thinking | answering | closing | round-done | finale
const roundIndex = ref(0);
const askedIds = ref([]);
const entries = ref([]);
const typedLine = ref('');
const typedAnswer = ref('');
const typedGreet = ref('');
const typedReact = ref('');
const greetOn = ref(false);
const typingActive = ref(false);
const copied = ref(false);
const liveText = ref('');
const started = ref(false);
const everActive = ref(false);
const logEl = ref(null);

const currentRound = computed(() => rounds.value[roundIndex.value] || null);
const roundLabel = computed(() => currentRound.value?.label || '');
const isSealRound = computed(() => currentRound.value?.kind === 'seal');
const award = computed(() => currentRound.value?.award || null);
/** 年度称号随 interview 数据就绪即可确定（不等用户走完访谈），供结算页携带 */
const sealAward = computed(
  () => rounds.value.find((round) => round?.kind === 'seal')?.award || null,
);
watch(
  sealAward,
  (aw) => {
    emit(
      'award',
      aw ? { title: aw.title || '', reason: aw.reason || '', cat: aw.cat || '' } : null,
    );
  },
  { immediate: true },
);
const awardShown = computed(
  () =>
    isSealRound.value && !!award.value && ['answering', 'closing', 'finale'].includes(stage.value),
);
const currentQuestions = computed(() => currentRound.value?.questions || []);
const askedQuestions = computed(() =>
  currentQuestions.value.filter((q) => askedIds.value.includes(q.id)),
);
const remainingQuestions = computed(() =>
  currentQuestions.value.filter((q) => !askedIds.value.includes(q.id)),
);
const shownOpening = computed(() => {
  const r = currentRound.value;
  if (!r) return '';
  return stage.value === 'opening' ? typedLine.value : r.opening;
});
const shownGreeting = computed(() =>
  stage.value === 'greeting' ? typedGreet.value : greeting.value?.text || '',
);
const shownReact = computed(() =>
  stage.value === 'react' ? typedReact.value : greeting.value?.reaction?.text || '',
);

const footHint = computed(() => {
  const r = currentRound.value;
  if (!r) return '';
  if (stage.value === 'finale') return `${RECAP_YEAR + 1}，接着写。`;
  if (isSealRound.value) return '称号正在揭晓……';
  if (stage.value === 'round-done') return '这一轮翻完了，去下一页。';
  if (stage.value === 'greeting' || stage.value === 'react') return '先打个招呼，马上开始。';
  return `这一轮还差 ${remainingQuestions.value.length} 格档案。`;
});

const isAsked = (id) => askedIds.value.includes(id);

/* ── 表情导演：按阶段 / 数据挑棉球小猫动图（编号见 public/sticker-packs/mianqiu/v1）──
   拿笔猫 = 15（戴眼镜、抱着小本子和笔）：思考与回复中一直用它循环，切猫不抢戏。 */
const PEN_CAT = '15';
/** 思考时的心声轮换（确定性取模：轮次 + 已问完题数；末尾一句留给颁称号那轮） */
const THINK_LINES = [
  '拿笔猫正在翻小本本',
  '唔，让我找找那一页',
  '翻呀翻，马上就好',
  `正在翻你的 ${RECAP_YEAR}`,
];
const CAT_POOL = {
  peek: ['01'],
  idle: ['49', '48', '30'],
  cry: ['04'],
  flat: ['14'],
  calm: ['49'],
  happy: ['40'],
};

const catMood = computed(() => {
  if (!isLoggedIn.value) return 'sleep';
  if (error.value) return 'confused';
  if (loading.value || !stats.value) return 'read';
  if (stage.value === 'greeting') return 'peek';
  if (stage.value === 'react') return greeting.value?.reaction?.mood || 'calm';
  if (stage.value === 'thinking') return 'think';
  if (stage.value === 'answering' || stage.value === 'closing') {
    return isSealRound.value ? 'award' : 'answer';
  }
  if (stage.value === 'finale') return 'award';
  if (stage.value === 'round-done') return 'pat';
  return 'idle';
});

const pickCat = (pool, seed) => pool[Math.abs(seed) % pool.length];

const catId = computed(() => {
  const mood = catMood.value;
  if (mood === 'sleep') return '12';
  if (mood === 'confused') return '45';
  if (mood === 'read') return PEN_CAT;
  if (mood === 'award') return award.value?.cat || '36';
  if (mood === 'think' || mood === 'answer') return PEN_CAT;
  if (mood === 'idle') return pickCat(CAT_POOL.idle, roundIndex.value);
  if (mood === 'pat') return '29';
  return pickCat(CAT_POOL[mood] || CAT_POOL.idle, roundIndex.value);
});

const catStill = computed(() => stickerStillUrl(catId.value));
const catSrc = computed(() => (animOff.value ? catStill.value : stickerAnimatedUrl(catId.value)));
const thinkingLine = computed(
  () => THINK_LINES[(roundIndex.value + askedIds.value.length) % THINK_LINES.length],
);

/* ── 计时器 / 打字机 ── */
let typeTimer = 0;
let thinkTimer = 0;
let reactTimer = 0;
let copyTimer = 0;
let runToken = 0;

function cancelType() {
  clearTimeout(typeTimer);
  typeTimer = 0;
}

function clearRun() {
  clearTimeout(thinkTimer);
  thinkTimer = 0;
  clearTimeout(reactTimer);
  reactTimer = 0;
  cancelType();
  runToken += 1;
  typingActive.value = false;
}

function runType(text, setter, done) {
  cancelType();
  const token = (runToken += 1);
  const full = String(text || '');
  if (animOff.value || !full) {
    typingActive.value = false;
    setter(full);
    done?.();
    return;
  }
  typingActive.value = true;
  setter('');
  let i = 0;
  const step = () => {
    if (token !== runToken) return;
    i += 1;
    setter(full.slice(0, i));
    if (i >= full.length) {
      typingActive.value = false;
      done?.();
      return;
    }
    const ch = full[i - 1];
    let delay = TYPE_SPEED;
    if ('。！？!?'.includes(ch)) delay = TYPE_SPEED * 5;
    else if ('，、：；,;:'.includes(ch)) delay = TYPE_SPEED * 2.5;
    typeTimer = setTimeout(step, Math.round(delay));
  };
  typeTimer = setTimeout(step, TYPE_SPEED);
}

function beginGreeting() {
  clearRun();
  roundIndex.value = 0;
  askedIds.value = [];
  entries.value = [];
  typedLine.value = '';
  typedAnswer.value = '';
  typedGreet.value = '';
  typedReact.value = '';
  copied.value = false;
  greetOn.value = true;
  stage.value = 'greeting';
  const g = greeting.value;
  if (!g) {
    startRound(0);
    return;
  }
  liveText.value = g.text;
  runType(
    g.text,
    (v) => {
      typedGreet.value = v;
    },
    () => {
      if (animOff.value) {
        beginReact();
        return;
      }
      reactTimer = setTimeout(beginReact, 320);
    },
  );
}

function beginReact() {
  const reaction = greeting.value?.reaction;
  if (!reaction) {
    startRound(0);
    return;
  }
  stage.value = 'react';
  typedReact.value = '';
  liveText.value = reaction.text;
  runType(
    reaction.text,
    (v) => {
      typedReact.value = v;
    },
    () => {
      if (animOff.value) {
        startRound(0);
        return;
      }
      reactTimer = setTimeout(() => startRound(0), 320);
    },
  );
}

function startRound(index) {
  clearRun();
  roundIndex.value = index;
  askedIds.value = [];
  entries.value = [];
  typedLine.value = '';
  typedAnswer.value = '';
  copied.value = false;
  const r = rounds.value[index];
  if (!r) {
    stage.value = 'round-done';
    return;
  }
  stage.value = 'opening';
  runType(
    r.opening,
    (v) => {
      typedLine.value = v;
    },
    () => {
      liveText.value = r.opening;
      if (r.kind === 'seal') {
        beginAward();
        return;
      }
      stage.value = 'idle';
    },
  );
}

function markEntryDone(id) {
  const arr = entries.value.slice();
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    if (arr[i].id === id) {
      arr[i] = { ...arr[i], done: true, active: false };
      break;
    }
  }
  entries.value = arr;
}

function finishRound() {
  const r = currentRound.value;
  if (!r) return;
  stage.value = 'closing';
  typedLine.value = '';
  runType(
    r.closing,
    (v) => {
      typedLine.value = v;
    },
    () => {
      stage.value = 'round-done';
      liveText.value = r.closing;
    },
  );
}

function askQuestion(q) {
  if (stage.value !== 'idle' || isSealRound.value) return;
  if (askedIds.value.includes(q.id)) return;
  entries.value = entries.value
    .map((entry) => ({ ...entry, active: false }))
    .concat({
      id: q.id,
      qText: q.text,
      answerText: q.answer,
      mark: q.mark || '',
      done: false,
      active: true,
    });
  stage.value = 'thinking';
  typedAnswer.value = '';
  liveText.value = thinkingLine.value;
  clearTimeout(thinkTimer);
  const delay = animOff.value ? 0 : THINK_MS;
  thinkTimer = setTimeout(() => {
    if (stage.value !== 'thinking') return;
    stage.value = 'answering';
    runType(
      q.answer,
      (v) => {
        typedAnswer.value = v;
      },
      () => {
        markEntryDone(q.id);
        typedAnswer.value = '';
        liveText.value = q.answer;
        const nextAsked = askedIds.value.includes(q.id)
          ? askedIds.value
          : [...askedIds.value, q.id];
        askedIds.value = nextAsked;
        if (currentQuestions.value.every((item) => nextAsked.includes(item.id))) {
          finishRound();
        } else {
          stage.value = 'idle';
        }
      },
    );
  }, delay);
}

/** 第 4 轮：不让用户选，直接颁发称号 → 签发结语 */
function beginAward() {
  const r = currentRound.value;
  const aw = r?.award;
  if (!r || !aw) {
    stage.value = 'round-done';
    return;
  }
  stage.value = 'thinking';
  typedAnswer.value = '';
  liveText.value = thinkingLine.value;
  clearTimeout(thinkTimer);
  const delay = animOff.value ? 0 : THINK_MS;
  thinkTimer = setTimeout(() => {
    if (stage.value !== 'thinking') return;
    stage.value = 'answering';
    entries.value = [
      {
        id: 'award',
        qText: '',
        answerText: aw.line,
        mark: aw.mark || '',
        done: false,
        active: true,
      },
    ];
    runType(
      aw.line,
      (v) => {
        typedAnswer.value = v;
      },
      () => {
        markEntryDone('award');
        typedAnswer.value = '';
        liveText.value = aw.line;
        stage.value = 'closing';
        typedLine.value = '';
        const full = buildFinalLine(meta.value, aw.title);
        runType(
          full,
          (v) => {
            typedLine.value = v;
          },
          () => {
            stage.value = 'finale';
            liveText.value = full;
          },
        );
      },
    );
  }, delay);
}

function continueRound() {
  if (stage.value !== 'round-done') return;
  if (roundIndex.value < rounds.value.length - 1) {
    startRound(roundIndex.value + 1);
  }
}

function restart() {
  if (!rounds.value.length) return;
  clearTimeout(copyTimer);
  copied.value = false;
  started.value = true;
  beginGreeting();
}

function resetAll() {
  clearRun();
  clearTimeout(copyTimer);
  copyTimer = 0;
  started.value = false;
  roundIndex.value = 0;
  askedIds.value = [];
  entries.value = [];
  typedLine.value = '';
  typedAnswer.value = '';
  typedGreet.value = '';
  typedReact.value = '';
  greetOn.value = false;
  copied.value = false;
  liveText.value = '';
  stage.value = 'greeting';
}

function openLogin() {
  auth.showLoginModal = true;
}

async function copySummary() {
  const text = buildSummary(meta.value, award.value?.title || '');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('clipboard unavailable');
    }
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      /* 复制失败也不打断页面 */
    }
    ta.remove();
  }
  copied.value = true;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
  }, 1600);
}

/** 对话流只在窗口内滚动：新条目 / 打字推进时把视点留在最新一行 */
watch(
  [
    () => entries.value.length,
    () => entries.value.filter((entry) => entry.done).length,
    stage,
    typedAnswer,
    typedLine,
    typedGreet,
    typedReact,
  ],
  () => {
    nextTick(() => {
      const el = logEl.value;
      if (el) el.scrollTop = el.scrollHeight;
    });
  },
);

watch(
  () => [isLoggedIn.value, String(userInfo.value?.id || ''), stats.value],
  () => {
    resetAll();
    if (props.active && isLoggedIn.value && ready.value) {
      nextTick(() => {
        if (!props.active || !isLoggedIn.value || !ready.value || started.value) return;
        started.value = true;
        beginGreeting();
      });
    }
  },
  { immediate: true },
);

watch(
  () => props.active,
  (now) => {
    if (!now) return;
    everActive.value = true;
    if (isLoggedIn.value && ready.value && !started.value) {
      started.value = true;
      beginGreeting();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearRun();
  clearTimeout(copyTimer);
});
</script>

<template>
  <section
    class="ny-scene ny-scene--me ny-tone-green"
    :class="{ 'is-active': active, 'is-itv-guest': !isLoggedIn }"
    data-scene="me"
  >
    <span class="ny-index" aria-hidden="true">05</span>
    <div class="ny-inner ny-itv-wrap">
      <p class="ny-eyebrow ny-rise" style="--d: 0">05 · 回顾 / 我自己</p>

      <!-- 游客：这份访谈要本人拆封 -->
      <div v-if="!isLoggedIn" class="ny-itv ny-itv--locked" data-ny-interview="locked">
        <div class="ny-tv">
          <div class="ny-tv-bar">
            <span class="ny-tv-brand">BOH · 年度回放机</span>
            <span class="ny-tv-vent" aria-hidden="true"><i v-for="n in 6" :key="n"></i></span>
            <span class="ny-tv-led" aria-hidden="true"></span>
          </div>
          <div class="ny-tv-screen">
            <div class="ny-tv-lock">
              <div
                class="ny-tv-face ny-tv-face--lock"
                :class="{ 'is-anim': !animOff }"
                data-ny-cat
                :data-ny-mood="catMood"
                :data-ny-cat-id="catId"
                :style="{ '--ny-cat-still': `url(${catStill})` }"
              >
                <img
                  v-if="everActive"
                  :key="catId"
                  class="ny-tv-cat"
                  :src="catSrc"
                  alt=""
                  draggable="false"
                  decoding="async"
                />
              </div>
              <div class="ny-tv-lock-copy">
                <p class="ny-tv-kicker"><i aria-hidden="true"></i>棉球小猫的发现</p>
                <p class="ny-tv-lock-line">这份访谈要本人拆封。<br />登录后，我翻给你看。</p>
                <button type="button" class="ny-tv-solid" data-ny-login @click="openLogin">
                  去登录
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 登录后：加载 / 失败 -->
      <div
        v-else-if="loading || error || !stats"
        class="ny-itv"
        :data-ny-interview="error ? 'error' : 'loading'"
      >
        <div class="ny-tv">
          <div class="ny-tv-bar">
            <span class="ny-tv-brand">BOH · 年度回放机</span>
            <span class="ny-tv-vent" aria-hidden="true"><i v-for="n in 6" :key="n"></i></span>
            <span class="ny-tv-led" aria-hidden="true"></span>
          </div>
          <div class="ny-tv-screen">
            <div class="ny-tv-status" :class="{ 'is-error': !!error }">
              <div
                class="ny-tv-status-face"
                :class="{ 'is-anim': !animOff }"
                data-ny-cat
                :data-ny-mood="catMood"
                :data-ny-cat-id="catId"
                :style="{ '--ny-cat-still': `url(${catStill})` }"
              >
                <img
                  v-if="everActive"
                  :key="catId"
                  class="ny-tv-cat"
                  :src="catSrc"
                  alt=""
                  draggable="false"
                  decoding="async"
                />
              </div>
              <div class="ny-tv-status-copy">
                <template v-if="error">
                  <p class="ny-tv-status-title">信号断了</p>
                  <p class="ny-tv-status-sub">{{ error }}</p>
                  <button type="button" class="ny-tv-line-btn" data-ny-retry @click="load">
                    重试
                  </button>
                </template>
                <template v-else>
                  <p class="ny-tv-status-title">
                    正在翻你的 {{ RECAP_YEAR
                    }}<span class="ny-tv-ellipsis" aria-hidden="true"><i></i><i></i><i></i></span>
                  </p>
                  <p class="ny-tv-status-sub">棉球小猫正在找你的那一页。</p>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 访谈机主体 -->
      <div
        v-else
        class="ny-itv"
        data-ny-interview="ready"
        :data-ny-round="roundIndex"
        :data-ny-stage="stage"
        :data-ny-typing="typingActive ? 'true' : 'false'"
        :data-ny-thinking="stage === 'thinking' ? 'true' : 'false'"
      >
        <div class="ny-tv" role="group" aria-label="年度回放机">
          <div class="ny-tv-bar">
            <span class="ny-tv-brand">BOH · 年度回放机</span>
            <span class="ny-tv-vent" aria-hidden="true"><i v-for="n in 6" :key="n"></i></span>
            <span
              class="ny-tv-led"
              :class="{ 'is-on': stage !== 'opening' && stage !== 'greeting' && stage !== 'react' }"
              aria-hidden="true"
            ></span>
          </div>
          <div class="ny-tv-screen">
            <div class="ny-tv-grid">
              <aside class="ny-tv-rail">
                <div
                  class="ny-tv-face"
                  :class="{ 'is-anim': !animOff }"
                  data-ny-cat
                  :data-ny-mood="catMood"
                  :data-ny-cat-id="catId"
                  :style="{ '--ny-cat-still': `url(${catStill})` }"
                >
                  <img
                    v-if="everActive"
                    :key="catId"
                    class="ny-tv-cat"
                    :src="catSrc"
                    alt=""
                    draggable="false"
                    decoding="async"
                  />
                </div>
                <div class="ny-tv-id">
                  <span class="ny-tv-name">棉球小猫</span>
                  <span class="ny-tv-sub">MIANQIU · 年度回放员</span>
                  <span class="ny-tv-dots" aria-hidden="true">
                    <svg
                      v-for="(r, i) in rounds"
                      :key="r.id"
                      class="ny-tv-heart"
                      :class="{ 'is-on': i <= roundIndex, 'is-now': i === roundIndex }"
                      viewBox="0 0 7 6"
                    >
                      <path
                        d="M1 0h2v1H1zM4 0h2v1H4zM0 1h7v2H0zM1 3h5v1H1zM2 4h3v1H2zM3 5h1v1H3z"
                      />
                    </svg>
                  </span>
                </div>

                <div
                  v-if="!isSealRound"
                  class="ny-tv-slots"
                  :aria-label="`本轮档案格：${askedIds.length} / 3 已翻开`"
                >
                  <span
                    v-for="q in currentQuestions"
                    :key="q.id"
                    class="ny-tv-slot"
                    :class="{ 'is-filled': isAsked(q.id) }"
                    :data-slot="q.id"
                    :title="isAsked(q.id) ? `${q.slot.label}：${q.slot.value}` : `待问：${q.text}`"
                  >
                    <template v-if="isAsked(q.id)">{{ q.slot.short }}</template>
                    <template v-else>?</template>
                  </span>
                </div>
                <div
                  v-else
                  class="ny-tv-seal-mini"
                  :class="{ 'is-stamped': awardShown }"
                  data-ny-stamp
                  aria-live="polite"
                >
                  <template v-if="awardShown && award">
                    <span class="ny-tv-stamp-kicker">年度称号 · {{ RECAP_YEAR }}</span>
                    <strong class="ny-tv-stamp-title">{{ award.title }}</strong>
                    <span class="ny-tv-stamp-reason">{{ award.reason }}</span>
                  </template>
                  <template v-else>
                    <span class="ny-tv-stamp-kicker">年度称号</span>
                    <strong class="ny-tv-stamp-title ny-tv-stamp-title--empty">待揭晓</strong>
                  </template>
                </div>
              </aside>

              <div class="ny-tv-main">
                <div class="ny-tv-head">
                  <span class="ny-tv-kicker"><i aria-hidden="true"></i>棉球小猫的发现</span>
                  <span class="ny-tv-progress"
                    >{{ roundLabel }} · 第 {{ roundIndex + 1 }} 轮 / 共 {{ rounds.length }} 轮</span
                  >
                </div>

                <div ref="logEl" class="ny-tv-log">
                  <template v-if="roundIndex === 0 && greetOn && greeting">
                    <div class="ny-tv-row ny-tv-row--nian">
                      <p class="ny-tv-line" data-ny-line="greeting">
                        {{ shownGreeting
                        }}<span
                          v-if="stage === 'greeting' && typingActive"
                          class="ny-tv-caret"
                          aria-hidden="true"
                        ></span>
                      </p>
                    </div>
                    <div v-if="stage !== 'greeting'" class="ny-tv-row ny-tv-row--nian">
                      <p class="ny-tv-line" data-ny-line="react">
                        {{ shownReact
                        }}<span
                          v-if="stage === 'react' && typingActive"
                          class="ny-tv-caret"
                          aria-hidden="true"
                        ></span>
                      </p>
                    </div>
                  </template>

                  <div
                    v-if="stage !== 'greeting' && stage !== 'react'"
                    class="ny-tv-row ny-tv-row--nian"
                  >
                    <p class="ny-tv-line" data-ny-line="opening">
                      {{ shownOpening
                      }}<span
                        v-if="stage === 'opening' && typingActive"
                        class="ny-tv-caret"
                        aria-hidden="true"
                      ></span>
                    </p>
                  </div>

                  <template v-for="entry in entries" :key="entry.id">
                    <div v-if="entry.qText" class="ny-tv-row ny-tv-row--user">
                      <span class="ny-tv-you" aria-hidden="true">你</span>
                      <span class="ny-tv-user-text">{{ entry.qText }}</span>
                    </div>
                    <div class="ny-tv-row ny-tv-row--nian">
                      <p v-if="entry.done" class="ny-tv-line">
                        <template
                          v-for="(seg, si) in splitHighlight(entry.answerText, entry.mark)"
                          :key="si"
                          ><span :class="{ 'ny-tv-hl': seg.hi }">{{ seg.text }}</span></template
                        >
                      </p>
                      <p v-else-if="stage === 'thinking'" class="ny-tv-line ny-tv-thinking">
                        {{ thinkingLine
                        }}<span class="ny-tv-dots-anim" aria-hidden="true"
                          ><i></i><i></i><i></i
                        ></span>
                      </p>
                      <p v-else class="ny-tv-line">
                        {{ typedAnswer
                        }}<span v-if="typingActive" class="ny-tv-caret" aria-hidden="true"></span>
                      </p>
                    </div>
                  </template>

                  <div
                    v-if="stage === 'closing' || stage === 'round-done' || stage === 'finale'"
                    class="ny-tv-row ny-tv-row--nian"
                  >
                    <p class="ny-tv-line" data-ny-line="closing">
                      <template v-if="isSealRound">
                        {{
                          stage === 'closing'
                            ? typedLine
                            : buildFinalLine(meta, award?.title || '')
                        }}<span
                          v-if="stage === 'closing' && typingActive"
                          class="ny-tv-caret"
                          aria-hidden="true"
                        ></span>
                      </template>
                      <template v-else>
                        {{ stage === 'closing' ? typedLine : currentRound.closing
                        }}<span
                          v-if="stage === 'closing' && typingActive"
                          class="ny-tv-caret"
                          aria-hidden="true"
                        ></span>
                      </template>
                    </p>
                  </div>

                  <p
                    v-if="
                      stage === 'idle' &&
                      entries.length > 0 &&
                      !isSealRound &&
                      remainingQuestions.length > 0
                    "
                    class="ny-tv-whisper"
                  >
                    {{ currentRound.whisper }}
                  </p>
                </div>

                <div class="ny-tv-reply">
                  <template v-if="!isSealRound">
                    <div v-if="askedQuestions.length" class="ny-tv-asked">
                      <span v-for="q in askedQuestions" :key="q.id" class="ny-tv-asked-tag"
                        >已问：{{ q.text }}</span
                      >
                    </div>
                    <div
                      v-if="
                        stage !== 'round-done' && stage !== 'closing' && remainingQuestions.length
                      "
                      class="ny-tv-options"
                    >
                      <button
                        v-for="q in remainingQuestions"
                        :key="q.id"
                        type="button"
                        class="ny-tv-opt"
                        :disabled="stage !== 'idle'"
                        :data-ny-option="q.id"
                        @click="askQuestion(q)"
                      >
                        <span>{{ q.text }}</span>
                        <i class="ny-tv-arrow" aria-hidden="true"></i>
                      </button>
                    </div>
                    <div v-if="stage === 'round-done'" class="ny-tv-next-wrap">
                      <button
                        type="button"
                        class="ny-tv-solid"
                        data-ny-continue
                        @click="continueRound"
                      >
                        {{ currentRound.nextLabel }}
                        <i class="ny-tv-arrow" aria-hidden="true"></i>
                      </button>
                    </div>
                  </template>

                  <div v-else-if="stage === 'finale'" class="ny-tv-finale-actions">
                    <button type="button" class="ny-tv-solid" data-ny-copy @click="copySummary">
                      {{ copied ? '已复制' : '复制这段访谈' }}
                    </button>
                    <button type="button" class="ny-tv-line-btn" data-ny-restart @click="restart">
                      再聊一次
                    </button>
                    <button type="button" class="ny-tv-line-btn" data-ny-next @click="emit('next')">
                      翻下一章
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div class="ny-tv-foot">
              <span>{{ footHint }}</span>
              <span>REWIND · {{ RECAP_YEAR }}</span>
            </div>
          </div>
        </div>
        <p class="ny-sr-only" aria-live="polite">{{ liveText }}</p>
      </div>
    </div>
  </section>
</template>
