<template>
  <div class="boh-answer">
    <!-- ① 加载态：白色点环 + 状态文字 + 步骤计数
         （2026-11-05 第五次口径，参考 iOS Siri「Searching events 2/5」）。
         只在「流式已开始、一个字还没出来」时占位；首 token 一到就切回复态。
         ⚠️ 这一态**不提供停止**（2026-11-05 用户口径）：没有按钮、没有脚部文字 ——
            要中止就等首字出来再用/直接 Esc 关岛。 -->
    <div v-if="showLoading" class="boh-load" role="status" aria-live="polite">
      <span class="boh-ring" aria-hidden="true">
        <i v-for="n in 8" :key="n" :style="{ '--a': `${(n - 1) * 45}deg`, '--i': n - 1 }"></i>
      </span>
      <!-- 动作文案：按 key 重挂 + 一次性 keyframes 做「淡出上浮 → 淡入」的**变换过程**
           （2026-11-12 用户口径：岛里的动作要轮换着显示，不要硬切来回跳）。
           ⚠️ 真源仍是 `activityStage`（boh-activity.js），这里只加过渡与驻留节流。 -->
      <span :key="`${shownTitle}:${titleKey}`" class="boh-load-title is-swap-in">{{
        shownTitle
      }}</span>
    </div>

    <!-- ② 回复态：问题（大字）+ 正文 + 来源
         2026-11-05 第六次口径（用户）：**默认显示完整回答**，岛随内容自动延长，
         由卡片 max-height 封顶；溢出后这一层自己滚（滚动条隐藏，见 .boh-answer-body）。
         旧的「首屏裁到 5–6 行、点一下才看全」整套退场。 -->
    <div
      v-else
      ref="bodyRef"
      class="boh-answer-body"
      :class="{ 'has-more': canScrollDown }"
      @scroll.passive="onBodyScroll"
    >
      <!-- 问题回显：从旧版的一行小字改成标题级（参考图 2 胶囊里那句白字） -->
      <p v-if="displayQuestion" class="boh-q-echo">{{ displayQuestion }}</p>

      <!-- 站内导航命中：不走搜索列表，用一句对话回复给出（与 AI 回答同一条通道） -->
      <div v-if="pageLinks.length" class="boh-pages">
        <p class="boh-pages-title">为你找到以下页面：</p>
        <button
          v-for="page in pageLinks"
          :key="page.path"
          type="button"
          class="boh-page-link"
          @click="goPage(page)"
        >
          {{ page.label }}
        </button>
      </div>

      <!-- 回答正文：markdown 安全渲染，全文直出（不再裁剪） -->
      <div
        v-show="answerText && !pageLinks.length"
        class="boh-answer-text"
        v-html="answerHtml"
      ></div>

      <BolekSiteCards v-if="siteCards.length" :cards="siteCards" />

      <!-- 来源：合并成一行 chip（§3.5），展开才看清单 -->
      <div v-if="webSources.length" class="boh-sources">
        <button
          type="button"
          class="boh-sources-chip"
          :aria-expanded="sourcesOpen"
          @click="sourcesOpen = !sourcesOpen"
        >
          网页 {{ webSources.length }}
          <ChevronDown :size="12" :class="{ flip: sourcesOpen }" aria-hidden="true" />
        </button>
        <ul v-if="sourcesOpen" class="boh-sources-list">
          <li v-for="(s, i) in webSources" :key="i">
            <a :href="s.url || undefined" target="_blank" rel="noopener">{{ s.title || s.url }}</a>
          </li>
        </ul>
      </div>

      <!-- 未登录 / 配置缺失等导致的空回答兜底：不让回答面开天窗 -->
      <p
        v-if="!streaming && !answerText && !siteCards.length && lastQuestion"
        class="boh-answer-empty"
      >
        这一次没有生成出回答 —— 回答的完整形态（含模型选择与工具）请到
        <button type="button" class="boh-link" @click="goFullPage">完整页面</button>查看。
      </p>
    </div>

    <!-- ③ 结果胶囊：只有「本轮真的有东西可看」时出现
         （参考图 2 的 Show Results —— 独立一枚、不占满宽）。
         ⚠️ 不能只判 `!showLoading`：空闲态也满足，会在输入框上方凭空多一枚按钮。
         ⚠️ 2026-11-12：回答面若是一条失败提示（如速率限制），不挂「查看完整回答」——
            那句提示本身不是可展开的回答，点去全页只会看到同一句话。 -->
    <div v-if="hasAnswer && !showLoading" class="boh-answer-foot">
      <button v-if="streaming" type="button" class="boh-foot-stop" @click="stop">停止生成</button>
      <button v-else-if="!isErrorReply" type="button" class="boh-result-pill" @click="goFullPage">
        <span class="boh-result-icon" aria-hidden="true">
          <ArrowUpRight :size="13" :stroke-width="2.2" />
        </span>
        查看完整回答
      </button>
    </div>

    <!-- ④ 输入条：空闲常驻 / 回答完成后返场（生成中整条不渲染） -->
    <Transition name="boh-bar">
      <div v-if="!streaming" class="boh-answer-bar">
        <Sparkles :size="15" class="boh-answer-spark" aria-hidden="true" />
        <input
          ref="inputRef"
          v-model="draft"
          type="text"
          class="boh-answer-input"
          placeholder="问博莱克…"
          aria-label="追问"
          autocomplete="off"
          spellcheck="false"
          @keydown="handleKeydown"
        />
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowUpRight, ChevronDown, Sparkles } from 'lucide-vue-next';
import { useBolekEphemeralEngine } from '@/composables/useBolekEphemeralEngine.js';
import { requestBolekSessionOpen } from '@/utils/boh-ai-session-handoff.js';
import { persistEphemeralSession } from '@/islands/ai-chat/boh/handoff.ts';
import { BOH_DEFAULT_MODE_ID } from '@/views/Bolek/composables/chat-engine-config.js';
import {
  BOH_ACTIVITY_LOAD_TITLES,
  formatCommunityActivityLine,
  resolveActivityLine,
  resolveBohActivityStage,
} from '@/views/Bolek/Bolek/components/boh-activity.js';
import { setPetStage } from '@/utils/boh-pet-bus.js';
import { renderMarkdown } from '@/views/Bolek/Bolek/components/boh-markdown.js';
import { isGenerationErrorText } from '@/views/Bolek/utils/chatErrorMessages.js';
import { logger } from '@/utils/logger.js';
import { toSafeExternalHref } from '@/utils/external-link.js';
import { useBohIsland } from '@/composables/useBohIsland.js';
import BolekSiteCards from '@/components/BolekSiteCards.vue';
import { SITE_SEARCH_PAGES } from '@/config/site-search-sources';

/**
 * BohIslandAnswer —— plans/038 §3.5 回答面：只做「流 + 来源 + 收起」。
 *
 * ⚠️ 引擎归属（plans/053 Task 14）：本组件持有自己的 `useBolekEphemeralEngine` 实例
 *   （V2 AgentEngine 的一次性问答封装：`askBolekEphemeral`，不读写 V1/V2 会话存储）。
 *   多轮追问只在组件内存里累积历史；点「查看完整回答」时把最新一轮经
 *   `persistEphemeralSession` 落成 V2 会话（IndexedDB `chat-demo`），再用
 *   `requestBolekSessionOpen(sessionId)` 交给 `/ai-chat` 打开。
 *   组件卸载 / 关岛时 composable 经 onScopeDispose 中止进行中的请求。
 * ⚠️ 不引 BolekMain：侧栏/设置/工具/模型选择一律去全页（§3.6 减法清单）。
 */
const props = defineProps({
  /** 关岛（去全页时调用） */
  onClose: { type: Function, default: null },
});

const router = useRouter();
const bohIsland = useBohIsland();
const engine = useBolekEphemeralEngine({ surface: 'island' });

const draft = ref('');
const sourcesOpen = ref(false);
const inputRef = ref(null);
const bodyRef = ref(null);

/* ---------------- 会话与消息 ---------------- */

const streaming = computed(() => engine.isLoading.value === true);

const messages = computed(() => engine.messages.value || []);

const lastQuestion = computed(() => {
  for (let i = messages.value.length - 1; i >= 0; i -= 1) {
    const m = messages.value[i];
    if (m?.role === 'user' && String(m.content || '').trim()) return String(m.content).trim();
  }
  return '';
});

const lastAssistant = computed(() => {
  for (let i = messages.value.length - 1; i >= 0; i -= 1) {
    const m = messages.value[i];
    if (m?.role === 'assistant') return m;
  }
  return null;
});

const answerText = computed(() => String(lastAssistant.value?.content || '').trim());

const answerHtml = computed(() => (answerText.value ? renderMarkdown(answerText.value) : ''));

const siteCards = computed(() => (Array.isArray(engine.cards?.value) ? engine.cards.value : []));

const webSources = computed(() => {
  const rows = engine.webSearchResults.value;
  if (!Array.isArray(rows)) return [];
  /* 数据源已在校验（useWebSearchLifecycle 只留 http/https），这里再收一次是
     因为本组件是**渲染汇点**：将来多一条喂结果的路径，漏改这里就等于漏了 XSS。
     没通过校验的条目降级成纯文本（没有 href 的 <a> 点不动，不会执行伪协议）。 */
  return rows
    .filter((r) => r?.url || r?.title)
    .map((r) => ({ title: r?.title || '', url: toSafeExternalHref(r?.url) }));
});

/* ---------------- 活动行（唯一真源 = boh-activity.js） ---------------- */

const activityStage = computed(() => {
  if (!streaming.value) return '';
  return (
    resolveBohActivityStage({
      isThinking: engine.isThinking.value === true,
      isLoading: true,
      webSearchActive: engine.webSearchActive.value === true,
      webSearchResultCount: webSources.value.length,
      communitySearchActive: engine.communitySearchActive.value === true,
    }) || ''
  );
});

/* 全局挂件「小方」状态同步：岛回答面的阶段喂给 boh-pet-bus（关岛/流毕自动回落 ''） */
watch(activityStage, (s) => setPetStage(s, 'island'), { immediate: true });

const activityLine = computed(() => {
  const stage = activityStage.value;
  if (!stage) return '';
  return resolveActivityLine(
    stage,
    stage === 'community'
      ? formatCommunityActivityLine(engine.communityActivity.value?.postTitle)
      : '',
  );
});

/* ---------------- 加载态（2026-11-05 第五次口径） ---------------- */

/**
 * 只在「流式已开始、一个字还没出来」时占位 —— 首 token 一到就切回复态，
 * 不会有「上面一个点环、下面同时往外冒字」的重影。
 */
const showLoading = computed(
  () =>
    streaming.value &&
    !answerText.value &&
    siteCards.value.length === 0 &&
    pageLinks.value.length === 0,
);

/** 本轮是否已经有可看的东西（正文 / 站内卡片 / 页面命中 / 正在流式）—— 结果胶囊与脚部的门 */
const hasAnswer = computed(
  () =>
    Boolean(answerText.value) ||
    siteCards.value.length > 0 ||
    pageLinks.value.length > 0 ||
    streaming.value,
);

/**
 * 这一轮的回答面其实是**一条失败提示**（速率限制 / 额度 / 超时…）。
 * 用于不挂「查看完整回答」——失败提示不是可展开的回答（2026-11-12）。
 */
const isErrorReply = computed(() => isGenerationErrorText(answerText.value));

/**
 * 阶段 → 进行时文案：真源在 boh-activity.js 的 `BOH_ACTIVITY_LOAD_TITLES`
 * （2026-11-22 提取 —— 论坛内联回答卡片用同一套，不许第二份字面量）。
 * 岛里这颗胶囊是 Siri 式整句状态，与全页活动行的短标签（BOH_ACTIVITY_LABELS）是两套时态。
 */
const loadingTitle = computed(
  () => BOH_ACTIVITY_LOAD_TITLES[activityStage.value] || activityLine.value || '正在思考…',
);

/* ---------------- 动作文案的「变换过程」：驻留窗口 + 交叉淡入（2026-11-12 用户口径） ----
   用户原话：「动作显示是轮换的（正在搜索社区 → 正在思考），不需要来回切，
   **需要有一个变换的过程**」。

   两件事，缺一不可：
   ① **变换过程** = `:key` 重挂 + 一次性 keyframes（`.is-swap-in`）：淡出上浮 → 淡入。
      不用 `<Transition>`：同一 tick 内连续换 key 会把离场节点留成孤儿（全页活动行
      实测过这条坑，别换回去）。
   ② **不来回切** = 每个动作至少驻留 `TITLE_DWELL_MS` 才允许被下一个替换。
      检索阶段 `communitySearchActive` 会抖（连接器逐个 settled），没有驻留窗口时
      文案会在「社区 ⇄ 思考」之间高频闪，看起来像坏了。
   ⚠️ 这是**交互节奏**（JS 计时器），不是 CSS 时长；`tokens.css` 那条「CSS 里不许写
      字面时长」的纪律管不到这里（同 `BohChatStream` 的 `WEB_TITLE_DWELL_MS` 先例）。 */
const TITLE_DWELL_MS = 640;

const shownTitle = ref(String(loadingTitle.value || ''));
const titleKey = ref(0);
let titleShownAt = Date.now();
let titleTimer = 0;

const commitTitle = (text) => {
  const next = String(text || '');
  if (!next || next === shownTitle.value) return;
  clearTimeout(titleTimer);
  shownTitle.value = next;
  titleKey.value += 1;
  titleShownAt = Date.now();
};

watch(loadingTitle, (next) => {
  // 加载态不在场时不算「动作切换」：此时 loadingTitle 会退回兜底文案，
  // 把它当一次切换会让下一轮的驻留时钟起点错位（新一轮由下面的 showLoading 重置）。
  if (!showLoading.value) return;
  const text = String(next || '');
  if (!text || text === shownTitle.value) return;
  clearTimeout(titleTimer);
  const wait = Math.max(0, TITLE_DWELL_MS - (Date.now() - titleShownAt));
  if (wait === 0) {
    commitTitle(text);
    return;
  }
  // 到期时再读一次**最新**值：这一拍里可能又变过，不要排队把中间态挨个补播
  titleTimer = setTimeout(() => commitTitle(loadingTitle.value), wait);
});

/* 新一轮（加载态重新出现）从当前动作直接起播，不继承上一轮剩下的驻留时钟 */
watch(showLoading, (loading) => {
  if (!loading) return;
  clearTimeout(titleTimer);
  shownTitle.value = String(loadingTitle.value || '');
  titleKey.value += 1;
  titleShownAt = Date.now();
});

/* ---------------- 站内页面命中：用一句对话回复代替搜索列表 ---------------- */

/**
 * 2026-11-04 用户口径：这颗岛是「和博莱克聊天」的入口，不是搜索面板。
 * 页面类问题（「论坛」「订阅在哪」）不弹列表，直接回一句
 * 「为你找到以下页面：…」并给出可点的页面胶囊 —— 与 AI 回答同一条 UI 通道。
 */
const PAGE_MATCH_LIMIT = 4;

const pageLinks = ref([]);
const localQuestion = ref('');

const displayQuestion = computed(() => localQuestion.value || lastQuestion.value);

const matchSitePages = (text) => {
  const q = String(text || '')
    .toLowerCase()
    .replace(/\s+/g, '');
  if (!q) return [];
  const scored = [];
  for (const page of SITE_SEARCH_PAGES) {
    const label = String(page.label || '')
      .toLowerCase()
      .replace(/\s+/g, '');
    if (!label) continue;
    // 只在「这句话就是在说这个页面」时命中：整词相等、或页面名后只多两三个字
    // （「论坛」「论坛在哪」）。⚠️ 不能用宽松的 includes —— 实测「八周年庆典什么时候」
    // 会被「八周年」这个页面名劫持，真问题就拿不到 AI 回答了。
    if (label === q) scored.push({ page, score: 3 });
    else if (q.length >= 2 && label.startsWith(q)) scored.push({ page, score: 2 });
    else if (q.length <= label.length + 2 && q.includes(label)) scored.push({ page, score: 1 });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, PAGE_MATCH_LIMIT)
    .map((row) => row.page);
};

const goPage = (page) => {
  if (!page?.path) return;
  props.onClose?.();
  router.push(page.path);
};

/* ---------------- 发送 ---------------- */

/** 岛内发送统一走这里：种子问题与追问同一条路 */
const send = async (text) => {
  const q = String(text || '').trim();
  if (!q || streaming.value) return;
  sourcesOpen.value = false;
  draft.value = '';
  // 新一轮问答从头看起：结算上一轮的「贴着底」意图，首字一到就重新贴底；
  // 底部的可滚淡出也一并摘掉（body 在加载态会卸载，留着会是上一轮的残影）
  stickBottom = true;
  canScrollDown.value = false;

  // ① 站内导航：命中页面就直接用对话回复，不走模型、不耗额度
  const pages = matchSitePages(q);
  if (pages.length) {
    pageLinks.value = pages;
    localQuestion.value = q;
    engine.inputMessage.value = '';
    return;
  }

  // ② 其余一律当问题交给博莱克（这颗岛的默认语义）
  pageLinks.value = [];
  localQuestion.value = '';
  engine.inputMessage.value = q;
  try {
    await engine.sendMessage();
  } catch (error) {
    logger.warn('boh-island', '岛内发送失败', error);
  }
};

const stop = () => {
  engine.stopGeneration();
};

const handleKeydown = (event) => {
  // ⚠️ Esc 不在这里处理：分层收敛在 BohIsland 根监听（回答面退层 / 搜索面关岛）。
  //    这里若再拦截一次，退层后焦点落 body，第二次 Esc 就没人接了。
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    send(draft.value);
  }
};

/**
 * 打开全页：先结算这一轮。
 *   ① 有 AI 回答（非站内页面命中、且不是失败提示 isErrorReply）时把原句 + 回答落成
 *      一条 V2 会话（`chat-demo`），再登记 sessionId 交接 → `/ai-chat` 激活时
 *      `consumeHandoff` → `openSession` 打开它；
 *   ② 只有站内页面命中（没有 AI 回答）或回答是失败提示时不落会话，直接跳页；
 *   ③ 落库 / 登记失败只 warn，不挡跳页（退化为裸跳）。
 */
const goFullPage = async () => {
  const question = lastQuestion.value;
  const answer = answerText.value;
  if (question && answer && !isErrorReply.value && !pageLinks.value.length) {
    try {
      const sessionId = await persistEphemeralSession({
        question,
        answer,
        title: question,
        sources: engine.webSearchResults.value || [],
        cards: siteCards.value,
      });
      if (!sessionId || !requestBolekSessionOpen(sessionId)) {
        logger.warn('boh-island', '会话交接登记失败，退化为裸跳', { sessionId });
      }
    } catch (error) {
      logger.warn('boh-island', '会话落库失败，退化为裸跳', error);
    }
  }
  props.onClose?.();
  router.push('/ai-chat');
};

/* ---------------- 流式跟随：贴着底就继续贴，用户往上翻了就不打扰 ----------------
   2026-11-05 第六次口径：全文直出 + 卡片 max-height 封顶 + 内部滚动（滚动条隐藏）。
   一旦内容超过封顶高度，**新冒出来的字在视野外** —— 不跟随就等于「答到一半卡住」。
   ⚠️ 只在用户本来就在底部（距底 < 24px）时才跟随：正在往回翻旧内容时被拽回底部
      是最恼人的体验，宁可让他自己滚。 */

const STICK_THRESHOLD = 48;

let stickBottom = true;

/**
 * 最近一次「程序贴底」的时间戳。
 * ⚠️ 这道闸是必须的：`scrollTop` 赋值的 scroll 事件是**异步派发**的，和「内容刚变长、
 *    浏览器把 scrollTop 夹回 0」产生的事件长得一模一样。只按位置判断的话，
 *    溢出量刚好超过阈值时（实测 28px > 24px）会把程序滚动误判成「用户往上翻了」，
 *    从此再不跟随 —— 表现就是「回答最后一行永远停在渐隐带上，滚不动」。
 */
let lastPinAt = 0;

/** 底部是否还有没滚到的内容 —— 有就上「渐隐收边」（替代被隐掉的滚动条做可滚暗示） */
const canScrollDown = ref(false);

const syncScrollEdges = () => {
  const el = bodyRef.value;
  if (!el) return;
  canScrollDown.value = el.scrollHeight - el.scrollTop - el.clientHeight > 4;
};

const onBodyScroll = () => {
  const el = bodyRef.value;
  if (!el) return;
  if (Date.now() - lastPinAt < 160) return; // 自己滚的，不算用户意图
  stickBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD;
  syncScrollEdges();
};

const pinToBottom = async () => {
  if (!stickBottom) return;
  await nextTick();
  const el = bodyRef.value;
  if (!el) return;
  lastPinAt = Date.now();
  el.scrollTop = el.scrollHeight;
  syncScrollEdges();
  // ⚠️ 还要补一帧：末段内容可能在**本帧末**才完成布局（卡片被 max-height 夹紧、
  //    markdown 里的块级元素落位），上面那一次赋值会被浏览器夹回旧的最大值。
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      const node = bodyRef.value;
      if (!node || !stickBottom) return;
      lastPinAt = Date.now();
      node.scrollTop = node.scrollHeight;
      syncScrollEdges();
    });
  }
};

// 流式期间每个 token 都会改 answerText；nextTick 后贴底。内容短（不溢出）时
// scrollTop 赋 scrollHeight 是无害的（浏览器自己夹紧到 0）。
watch([answerText, () => pageLinks.value.length], () => {
  void pinToBottom();
});

// 加载态 → 回复态：滚动容器在这一帧才**挂载**（v-if / v-else 的另一支）。
// 上面那条 watch 有可能在容器还不存在时就跑完了（首 token 一次到齐时尤其如此），
// 之后又不再有 answerText 变化 ⇒ 一次都不跟随（2026-11-05 实测桌面端即此）。
watch(showLoading, (loading) => {
  if (!loading) void pinToBottom();
});

/**
 * 容器尺寸一变化就重贴。
 *
 * ⚠️ 这是「贴不住」的根治项，不是保险丝：末段内容到达时 body 往往还是自然高度
 *    （实测 475/475，未溢出），**卡片被 max-height 夹紧是之后的布局步骤** ——
 *    夹紧后 clientHeight 从 475 掉到 447，凭空多出 28px 可滚量，但此时
 *    answerText 没变、loading 没变、也没有 scroll 事件 ⇒ 没有任何东西会去贴底。
 *    观察自身尺寸恰好能在「夹紧」那一刻补上这一下。
 */
let bodyObserver = null;

watch(bodyRef, (el) => {
  bodyObserver?.disconnect();
  bodyObserver = null;
  if (!el || typeof ResizeObserver !== 'function') return;
  bodyObserver = new ResizeObserver(() => {
    void pinToBottom();
  });
  bodyObserver.observe(el);
  void pinToBottom();
});

/* ---------------- 种子问题：持续消费（不是只消费一次） ---------------- */

/**
 * 消费搜索面 / 外部宿主转来的种子问题（原句直传，见 GlobalSearchIsland.askAi）。
 *
 * ⚠️ 必须是「持续消费」而不是 onMounted 取一次：本组件只在首次进回答面时挂载，
 *    之后 face 用 v-show 切换（BohIsland.vue）—— 岛不关就不会重挂载。一次性消费会把
 *    两条主路径静默吞掉：
 *      · 问一句 → Esc 回搜索面 → 换个问题再问（搜索面第 0 项 / ⌘↵）；
 *      · 岛已在回答面时，论坛「问博莱克」再送一条种子问题。
 *    旧岛用 `watch(pendingPrompt)` 处理同一场景（BolekIsland.vue 注释原话：
 *    「岛已展开时又收到新的 open({prompt})（isExpanded 不会变化），同样立即消费」），
 *    P3 迁移到新岛时丢了，2026-11-04 复核补回。
 */
let queuedSeed = '';

const consumeSeed = async () => {
  const seed = String(bohIsland.pendingAsk.value || '').trim();
  if (!seed) return;
  bohIsland.pendingAsk.value = '';
  // 流式中不丢问题：排队，等本轮收尾再发（send 自己会因 streaming 直接 return）
  if (streaming.value) {
    queuedSeed = seed;
    return;
  }
  await nextTick();
  send(seed);
};

watch(
  () => bohIsland.pendingAsk.value,
  (val) => {
    if (String(val || '').trim()) void consumeSeed();
  },
);

watch(streaming, (val) => {
  if (val || !queuedSeed) return;
  const next = queuedSeed;
  queuedSeed = '';
  void send(next);
});

/* ---------------- 生命周期 ---------------- */

/* 自动聚焦延迟：== 导航 surface「长出来」的 300ms 动画 + 一点余量。
   与 UnifiedNavbar 的 focusInput 兜底同一个数（那边也只是兜底，正常情况下本组件先落焦）。 */
const ISLAND_FOCUS_DELAY_MS = 340;
let focusTimer = null;

onMounted(async () => {
  // 一次性问答（V2 ephemeral）：岛内问答不接主会话 —— 每次开岛都从空白会话状态开始。
  engine.startNewChat('quick-ask');
  // 岛内恒定平衡档（§3.6，产品口径）：岛里没有模型选择 UI，一律走 balance
  // （`askBolekEphemeral` 固定 `modeId: 'balance'`；这里保留档位默认值同步，
  //  与 V1 引擎的 `chatModes` / `currentModeId` 形状对齐）。
  const modeIds = (engine.chatModes?.value || []).map((mode) => mode.id);
  if (!modeIds.length || modeIds.includes(BOH_DEFAULT_MODE_ID)) {
    engine.currentModeId.value = BOH_DEFAULT_MODE_ID;
  }
  if (String(bohIsland.pendingAsk.value || '').trim()) {
    await consumeSeed();
  } else {
    /* 落焦点**故意延后到导航「长出来」的 300ms 之后**（2026-11-14）。
       立刻 focus 会在同一帧里同时触发：iOS 键盘弹起 + 可视视口高度变化（岛 max-height
       读 100dvh ⇒ 整块重排）+ 导航 surface 的高度动画，6× CPU 降速实测叠出 50~80ms
       的长任务 —— 用户感知就是「下拉唤出 AI 卡一下」。
       推后到动画结束后，键盘与岛是先后关系而不是并发，长任务消失。
       preventScroll：避免聚焦把页面滚一段（iOS 上会额外触发一次视口位移）。 */
    focusTimer = window.setTimeout(() => {
      focusTimer = null;
      inputRef.value?.focus({ preventScroll: true });
    }, ISLAND_FOCUS_DELAY_MS);
  }
});

onBeforeUnmount(() => {
  queuedSeed = '';
  clearTimeout(titleTimer);
  if (focusTimer) {
    clearTimeout(focusTimer);
    focusTimer = null;
  }
  bodyObserver?.disconnect();
  bodyObserver = null;
  /* 「小方」状态总线复位（2026-11-22）：岛是 `v-if="rendered"` 关岛即卸载，而总线是
     模块单例。不清的话，流式中途关岛会把 'thinking' 永久留在单例里 —— 挂件的自主动作
     被 `busy` 守卫永久拦死、睡眠判定也永远不成立（表现为「小方卡在思考，不动了」）。
     卸载本来就会 abort 流（引擎 onScopeDispose），这里补上状态的收尾。 */
  setPetStage('', 'island');
});
</script>

<style scoped>
.boh-answer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 1px 4px 4px;
  color: var(--boh-ink);
  min-height: 0;
  flex: 1 1 auto;
}

/* 输入条：与 .gs-bar 同几何（岛顶恒定契约，probe-nav-ask 断言 top 差值 ≤1px）。
   2026-11-05 第三次口径：**生成中整条不渲染**（`<Transition name="boh-bar">`），
   输入框返场时从 0 高度淡入。不再有「彩虹条 + 方块暂停按钮」那一套 ——
   用户原话「不要暂停条和暂停按钮，那根彩虹条太难看了」。 */
.boh-answer-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 6px;
  flex: 0 0 auto;
  /* 输入条就是岛本身：不自带底色/描边（2026-11-04 用户口径「同一块材质与颜色」），
     让岛的玻璃直接透上来 —— 与搜索面 .gs-bar 的去框口径一致。 */
  border-color: transparent;
  background: transparent;
}

/* 进出场：高度 / padding / 透明度一起收 ⇒ 卡片高度逐帧变，surface 自然跟着长缩 */
.boh-bar-enter-active,
.boh-bar-leave-active {
  overflow: hidden;
  transition:
    max-height 260ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 260ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 180ms ease;
}

.boh-bar-enter-from,
.boh-bar-leave-to {
  max-height: 0;
  padding-top: 0;
  padding-bottom: 0;
  opacity: 0;
}

.boh-bar-enter-to,
.boh-bar-leave-from {
  max-height: 44px;
  opacity: 1;
}

.boh-answer-spark {
  color: var(--boh-accent);
  flex-shrink: 0;
}

.boh-answer-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  outline: none;
  font-size: 15px;
  font-weight: 500;
  color: var(--boh-ink);
}

.boh-answer-input::placeholder {
  color: var(--boh-ink-faint);
}

@media (prefers-reduced-motion: reduce) {
  .boh-bar-enter-active,
  .boh-bar-leave-active {
    transition: none;
  }
}

.reduce-motion .boh-bar-enter-active,
.reduce-motion .boh-bar-leave-active {
  transition: none;
}

/* ---------------- 加载态：白色点环 + 状态 + 步骤（2026-11-05 第五次口径） ----------------
   参考 iOS Siri 的「Searching events 2/5」：一颗由白点围成的环在转，旁边一行进行时状态，
   下面一行进度。环不用图片、不用 conic：8 个点各转一个角度，延迟依次错开 0.115s，
   亮度只在 24% 处冲到 1 ⇒ 任何一帧都有 2~3 个点在亮区，读起来是**一段顺时针拖尾的光弧**。

   ⚠️ 点的 `scale` 只许走 0.95→1.06：差值一放大（比如 0.78）整圈会看成「散落的点」，
      而不是一个环 —— 这是 2026-11-05 对比截图得到的结论。 */

.boh-load {
  display: flex;
  align-items: center;
  gap: 17px;
  padding: 18px 12px;
  min-height: 86px;
}

.boh-ring {
  position: relative;
  width: 54px;
  height: 54px;
  flex-shrink: 0;
}

/* 环底的柔光：把 8 个点连成「一圈在发光」，而不是 8 颗孤立的珠子 */
.boh-ring::after {
  content: '';
  position: absolute;
  inset: -9px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 255, 255, 0.16), transparent 64%);
  filter: blur(7px);
  pointer-events: none;
}

.boh-ring i {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 11px;
  height: 11px;
  margin: -5.5px 0 0 -5.5px;
  border-radius: 50%;
  background: #fff;
  box-shadow:
    0 0 8px rgba(255, 255, 255, 1),
    0 0 16px rgba(255, 255, 255, 0.55);
  transform: rotate(var(--a)) translateY(-17px) scale(0.95);
  opacity: 0.28;
  animation: bohRingPulse 1.5s linear infinite;
  animation-delay: calc(var(--i) * -0.115s);
}

@keyframes bohRingPulse {
  0% {
    opacity: 0.28;
    transform: rotate(var(--a)) translateY(-17px) scale(0.95);
  }

  24% {
    opacity: 1;
    transform: rotate(var(--a)) translateY(-17px) scale(1.06);
  }

  56% {
    opacity: 0.5;
    transform: rotate(var(--a)) translateY(-17px) scale(1);
  }

  100% {
    opacity: 0.28;
    transform: rotate(var(--a)) translateY(-17px) scale(0.95);
  }
}

.boh-load-title {
  font-size: 16.5px;
  font-weight: 500;
  letter-spacing: -0.012em;
  color: var(--boh-ink);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* 动作切换的「变换过程」（2026-11-12）：按 key 重挂 + 一次性 keyframes。
   起止都由本动画独占（`both` 在这里是刻意的），所以连续换动作只是重放，
   不会留下中间态 —— 与全页活动行 `boh-activity-swap-in` 同一套手法、同一观感。 */
.boh-load-title.is-swap-in {
  animation: bohIslandTitleSwap 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes bohIslandTitleSwap {
  from {
    opacity: 0;
    transform: translateY(6px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

/* 降级：系统「减少动态效果」与站内开关都不播这条动画（文字仍会换，只是瞬切） */
@media (prefers-reduced-motion: reduce) {
  .boh-load-title.is-swap-in {
    animation: none;
  }
}

.reduce-motion .boh-load-title.is-swap-in {
  animation: none;
}

.boh-load-step {
  font-size: 14px;
  font-weight: 400;
  color: var(--boh-ink-dim);
  font-variant-numeric: tabular-nums;
}

/* 降级：点不再起伏，但必须全部亮着（否则 8 个点全是 0.24 的暗灰，看起来像坏了） */
@media (prefers-reduced-motion: reduce) {
  .boh-ring i {
    animation: none;
    opacity: 0.85;
  }
}

.reduce-motion .boh-ring i {
  animation: none;
  opacity: 0.85;
}

.boh-answer-body {
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 2px;
  /* 2026-11-05 第六次口径：内部滚动**不显示滚动条**（用户原话）。
     内容高度由卡片 max-height 封顶（BohIsland.vue 的 .boh-card），
     这里只负责滚 + 隐藏轨道；滚动能力本身必须保留（触控板/滚轮/键盘都靠它）。 */
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.boh-answer-body::-webkit-scrollbar {
  width: 0;
  height: 0;
  display: none;
}

/* 滚动条被隐掉了 ⇒ 靠底部 22px 的淡出告诉用户「下面还有」。
   ⚠️ 只在**确实没到底**时挂（:class 由滚动位置驱动）：滚到底还留着渐隐，
      最后一行会永远像被切掉一截。 */
.boh-answer-body.has-more {
  mask-image: linear-gradient(180deg, #000 calc(100% - 22px), transparent 100%);
  -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - 22px), transparent 100%);
}

.boh-q-echo {
  margin: 2px 8px 0;
  font-size: 15.5px;
  font-weight: 500;
  line-height: 1.45;
  letter-spacing: -0.01em;
  color: var(--boh-ink);
  word-break: break-word;
}

/* 站内导航命中：一句对话回复 + 可点页面胶囊（与岛同一套深色材质） */
.boh-pages {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.boh-pages-title {
  margin: 0 0 2px;
  width: 100%;
  font-size: 13px;
  line-height: 1.6;
  color: var(--boh-ink);
}

.boh-page-link {
  max-width: 100%;
  padding: 5px 12px;
  border: 1px solid var(--boh-line);
  border-radius: 999px;
  background: var(--boh-chip-bg);
  color: var(--boh-ink);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition:
    background 0.18s ease,
    border-color 0.18s ease;
}

.boh-page-link:hover {
  background: var(--boh-chip-bg-hover);
  border-color: var(--boh-line-strong);
}

.boh-answer-text {
  padding: 0 8px;
  font-size: 14px;
  line-height: 1.68;
  color: var(--boh-ink-soft);
  word-break: break-word;
}

/* markdown 最小排版（深色岛内；完整排版在 BohChatStream / 全页） */
.boh-answer-text :deep(p) {
  margin: 0 0 8px;
}
.boh-answer-text :deep(p:last-child) {
  margin-bottom: 0;
}
.boh-answer-text :deep(ul),
.boh-answer-text :deep(ol) {
  margin: 4px 0 8px;
  padding-left: 18px;
}
.boh-answer-text :deep(code) {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--boh-line);
  font-size: 12px;
}
.boh-answer-text :deep(pre) {
  margin: 6px 0;
  padding: 9px 11px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.35);
  overflow-x: auto;
}
.boh-answer-text :deep(pre code) {
  padding: 0;
  background: transparent;
}
.boh-answer-text :deep(a) {
  color: var(--boh-accent);
}
.boh-answer-text :deep(h1),
.boh-answer-text :deep(h2),
.boh-answer-text :deep(h3) {
  margin: 8px 0 4px;
  font-size: 13.5px;
}

.boh-sources {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.boh-sources-chip {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  background: var(--boh-chip-bg);
  color: var(--boh-ink-soft);
  font-size: 11.5px;
  cursor: pointer;
}

.boh-sources-chip .flip {
  transform: rotate(180deg);
}

.boh-sources-list {
  margin: 0;
  padding: 2px 0 2px 16px;
  font-size: 12px;
  color: var(--boh-ink-soft);
}

.boh-sources-list a {
  color: var(--boh-accent);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: inline-block;
  max-width: 100%;
  vertical-align: bottom;
}

.boh-answer-empty {
  margin: 0;
  font-size: 12px;
  color: var(--boh-ink-dim);
}

.boh-link {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--boh-accent);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}

.boh-answer-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 2px 8px 0;
}

/* 结果胶囊：参考图 2 的 Show Results —— 独立一枚、玻璃质感、不占满宽 */
.boh-result-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 14px 0 8px;
  border: 1px solid var(--boh-line);
  border-radius: 999px;
  background: var(--boh-chip-bg);
  color: var(--boh-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.18s ease,
    border-color 0.18s ease;
}

.boh-result-pill:hover {
  background: var(--boh-chip-bg-hover);
  border-color: var(--boh-line-strong);
}

.boh-result-icon {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--boh-chip-bg-hover);
}

/* 生成中（回复态）的停止入口：纯文字，不占一条 */
.boh-foot-stop {
  border: none;
  background: transparent;
  padding: 2px 0;
  color: var(--boh-ink-dim);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.boh-foot-stop:hover {
  color: var(--boh-ink);
}

.boh-foot-hint {
  font-size: 10.5px;
  color: var(--boh-ink-faint);
}

.boh-foot-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: none;
  background: transparent;
  color: var(--boh-accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 0;
}
</style>
