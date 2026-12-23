/**
 * 新年页第 05 幕「年度回放机」的台词与称号纯数据模块。
 *
 * 口径（2026-12-23 第五版：轻糖小猫朋友口吻）：
 * · 开场先打招呼（GREET_TEXT），再按「回访频率」（签到周数 + 活跃天数）给一句有情绪的反应；
 *   低活跃但发过帖/评论的人不哭（改说「一条都没漏」）；全无 → 趴平；
 * · 用户问、小猫答；三问必看完（问题按任意顺序问，全部答过才进入下一轮）；
 * · 每条回答 = 结论 + 一条新发现，只用真实统计数据，零值给实话（不冒出假数字）；日期/时间按 Asia/Shanghai；
 *   「最晚的一篇」按一天里的时钟时刻取最晚（凌晨 / 上午 / 下午 / 晚上都行），时刻说成口语
 *   （晚上 10 点半，不写 24 小时钟面）；落点若在凌晨 0–5 点或晚上 22 点后都算夜深，
 *   加一句「夜深啦，方块之家还亮着灯陪你。」；
 *   一条回答最多两个数字，不出现「累计/口径/对照」这类词（口径说明只放档案格 label/value）；
 *   提问行三轮轮换（想先听哪一件 / 还想问点什么 / 还有想知道的吗），每轮收束与 whisper 各有说法；
 *   量词统一用「赞」（轮次名「喜欢」保留）；
 * · 第 4 轮不让用户选，由 awardTitle() 按数据确定性地颁发一个称号并给依据；
 * · 本文件只做纯函数（无 Vue / 无 DOM / 无 supabase），单测在
 *   tests/unit/new-year-interview.test.js。
 */
import { RECAP_YEAR } from './content.js';

export { RECAP_YEAR };

/** 开场打招呼（棉球小猫固定第一句） */
export const GREET_TEXT = `你终于来啦！你的 ${RECAP_YEAR} 小本本，我早就翻好啦。`;

/** 小猫「假装翻开年度档案」的思考等待（ms，reduce-motion 下跳过；多琢磨一会儿） */
export const THINK_MS = 1200;

/** 打字机基础字速（ms/字；句读处更慢，reduce-motion 下直接给全文） */
export const TYPE_SPEED = 36;

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function toInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function toOptionalInt(value) {
  return value == null || !Number.isFinite(Number(value)) ? null : Math.round(Number(value));
}

function formatNumber(value) {
  return Math.max(0, Math.round(Number(value) || 0)).toLocaleString('en-US');
}

function parseShanghai(iso) {
  const ms = Date.parse(String(iso || ''));
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + SHANGHAI_OFFSET_MS);
  return {
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatJoinDate(raw) {
  const m = String(raw || '')
    .trim()
    .match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}.${pad2(m[2])}.${pad2(m[3])}`;
}

function formatDateCn(raw) {
  const m = String(raw || '').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return '';
  return `${Number(m[2])} 月 ${Number(m[3])} 日`;
}

/**
 * 把 24 小时制时刻说成口语：
 * 0:00 → 凌晨 0 点 / 11:00 → 上午 11 点 / 12:00 → 中午 12 点 /
 * 15:20 → 下午 3 点 20 分 / 22:30 → 晚上 10 点半。
 * @returns {{ period: string, clock: string, text: string }}
 */
export function formatSpokenTime(hour, minute) {
  const h = Math.max(0, Math.min(23, Math.round(Number(hour) || 0)));
  const m = Math.max(0, Math.min(59, Math.round(Number(minute) || 0)));
  let period = '晚上';
  if (h < 5) period = '凌晨';
  else if (h < 12) period = '上午';
  else if (h === 12) period = '中午';
  else if (h < 18) period = '下午';
  const h12 = h > 12 ? h - 12 : h;
  let clock = `${h12} 点`;
  if (m === 30) clock += '半';
  else if (m > 0) clock += ` ${m} 分`;
  return { period, clock, text: `${period} ${clock}` };
}

/**
 * 把一段文字按高亮片段拆开（只标第一次出现；找不到就整段不高亮）。
 * @returns {{ text: string, hi: boolean }[]}
 */
export function splitHighlight(text, mark) {
  const full = String(text || '');
  const needle = String(mark || '');
  if (!needle) return [{ text: full, hi: false }];
  const idx = full.indexOf(needle);
  if (idx < 0) return [{ text: full, hi: false }];
  const parts = [];
  if (idx > 0) parts.push({ text: full.slice(0, idx), hi: false });
  parts.push({ text: needle, hi: true });
  if (idx + needle.length < full.length) {
    parts.push({ text: full.slice(idx + needle.length), hi: false });
  }
  return parts;
}

/**
 * 按「回访频率」给开场反应（小猫朋友口吻）：签到周数为主，活跃天数（有发帖/评论的天数）作补充。
 * 高 → 开心（谢谢你常来）；中 → 平静（记在小本本上）；低且没留下内容 → 委屈（趴在门口等）；
 * 低但发过帖/评论 → 不哭，改说「一条都没漏」；全无 → 趴平。
 * @returns {{ text: string, mood: 'happy'|'calm'|'cry'|'flat' }}
 */
export function buildGreetingReaction(input = {}) {
  const checkinWeeks = toInt(input.checkinWeeks);
  const activeDays = toOptionalInt(input.activeDays);
  const hasVoice = toInt(input.postsCount) + toInt(input.commentsCount) > 0;
  const daysPart = activeDays != null && activeDays > 0 ? `、活跃了 ${activeDays} 天` : '';
  const high = checkinWeeks >= 24 || (activeDays != null && activeDays >= 60);
  const mid = !high && (checkinWeeks >= 10 || (activeDays != null && activeDays >= 20));
  const low = !high && !mid && (checkinWeeks >= 1 || (activeDays != null && activeDays >= 1));

  if (high) {
    return {
      mood: 'happy',
      text:
        checkinWeeks > 0
          ? `今年你来了 ${checkinWeeks} 周${daysPart}——谢谢你常来，我的小本本都被你写满啦。`
          : `今年你在这里活跃了 ${activeDays} 天——谢谢你常来，我的小本本都被你写满啦。`,
    };
  }
  if (mid) {
    return {
      mood: 'calm',
      text:
        checkinWeeks > 0
          ? `今年你来了 ${checkinWeeks} 周${daysPart}。你每次回来，我都悄悄记在小本本上。`
          : `今年你在这里活跃了 ${activeDays} 天。你每次回来，我都悄悄记在小本本上。`,
    };
  }
  if (low) {
    if (hasVoice) {
      return {
        mood: 'calm',
        text:
          checkinWeeks > 0
            ? `今年你来了 ${checkinWeeks} 周，虽然不常碰面，可你发的帖子和评论，我一条都没漏。`
            : `今年你活跃了 ${activeDays} 天，虽然不常碰面，可你发的帖子和评论，我一条都没漏。`,
      };
    }
    return {
      mood: 'cry',
      text:
        checkinWeeks > 0
          ? `今年你来了 ${checkinWeeks} 周……我趴在门口等了好久，有点想你啦。`
          : `今年你来了 ${activeDays} 天……我趴在门口等了好久，有点想你啦。`,
    };
  }
  if (hasVoice) {
    return { mood: 'calm', text: '今年没怎么见到你签到，可你发的帖子和评论，我一条都没漏。' };
  }
  return { mood: 'flat', text: '今年好像还没怎么见到你……没关系，你现在来啦，我就开心啦。' };
}

/** 开场：打招呼 + 频率反应。mood 供小猫表情挑选：happy / calm / cry / flat */
export function buildGreeting(input = {}) {
  const s = input.stats || input;
  return { text: GREET_TEXT, reaction: buildGreetingReaction(s) };
}

/**
 * 年度称号：按数据确定性地**颁发**一个（不让用户选、也不随机）。
 * 每条规则给出 score（越高越优先，同分按表序）与一句依据 + 章成后的小猫编号；
 * 谁都不匹配时兜底「认真生活的人」。零数据账号也会落在「默默围观」。
 * @returns {{ title: string, reason: string, cat: string }}
 */
export function awardTitle(data = {}) {
  const postsCount = toInt(data.postsCount);
  const commentsCount = toInt(data.commentsCount);
  const likesGiven = toInt(data.likesGiven);
  const checkinWeeks = toInt(data.checkinWeeks);
  const checkinStreak = toInt(data.checkinStreak);
  const lateNightCount = toInt(data.lateNightCount);
  const favoriteLikes = Math.max(0, Number(data.favoritePost?.likes) || 0);
  const favoriteTitle = String(data.favoritePost?.title || '').trim();
  const avgLikes = Number(data.avgLikes) || 0;
  const joinDays = toOptionalInt(data.joinDays);
  const lastHour =
    data.lastPostHour == null || !Number.isFinite(Number(data.lastPostHour))
      ? null
      : Number(data.lastPostHour);
  const lateNightRatio = postsCount ? lateNightCount / postsCount : 0;
  const share = postsCount + commentsCount;
  const interact = commentsCount + likesGiven;
  const candidates = [];

  if (
    postsCount > 0 &&
    (lateNightCount >= 2 || lateNightRatio >= 0.4 || (lastHour != null && lastHour < 5))
  ) {
    candidates.push({
      title: '社区夜猫子',
      score: 30 + lateNightCount * 2,
      reason: `凌晨 0–5 点写过 ${Math.max(1, lateNightCount)} 篇——夜越深，你越精神。`,
      cat: '48',
    });
  }
  if (commentsCount >= 20 || likesGiven >= 50 || interact >= 60) {
    candidates.push({
      title: '社区暖场王',
      score:
        (commentsCount >= 20 ? 26 + Math.min(commentsCount, 80) * 0.25 : 8) +
        (likesGiven >= 50 ? 10 : 0) +
        (interact >= 60 ? 6 : 0),
      reason: `留下 ${commentsCount} 条评论，送出 ${likesGiven} 次赞——场子都是你暖起来的。`,
      cat: '47',
    });
  }
  if (checkinWeeks >= 24 || checkinStreak >= 8) {
    candidates.push({
      title: '社区打卡王',
      score: 26 + Math.min(checkinWeeks, 52) * 0.2 + Math.min(checkinStreak, 20) * 0.3,
      reason: `一年签到 ${checkinWeeks} 周，最长连着 ${checkinStreak} 周——风雨无阻呀。`,
      cat: '31',
    });
  }
  if (postsCount >= 20) {
    candidates.push({
      title: '社区高产王',
      score: 26 + Math.min(postsCount, 120) * 0.2,
      reason: `一年发了 ${postsCount} 篇——笔尖都磨圆啦。`,
      cat: '44',
    });
  }
  if (favoriteLikes >= 10 || avgLikes >= 5) {
    candidates.push({
      title: '社区人气王',
      score: 24 + favoriteLikes + avgLikes,
      reason: favoriteTitle
        ? `《${favoriteTitle}》拿了 ${favoriteLikes} 个赞——大家都喜欢你写的。`
        : `平均每篇 ${avgLikes} 个赞——大家都喜欢你写的。`,
      cat: '17',
    });
  }
  if ((joinDays != null && joinDays >= 365) || checkinWeeks >= 16) {
    candidates.push({
      title: '社区老熟人',
      score:
        15 +
        (joinDays != null ? Math.min(joinDays, 2500) * 0.004 : 0) +
        Math.min(checkinWeeks, 52) * 0.15,
      reason:
        joinDays != null
          ? `已经陪了我 ${joinDays} 天——是老朋友啦。`
          : `签到 ${checkinWeeks} 周——是老朋友啦。`,
      cat: '22',
    });
  }
  if (joinDays != null && joinDays < 30) {
    candidates.push({
      title: '社区新鲜人',
      score: 17,
      reason: `刚来 ${joinDays} 天——欢迎欢迎，快进来坐。`,
      cat: '01',
    });
  }
  if (share <= 2 && (checkinWeeks >= 1 || (joinDays != null && joinDays >= 30) || share === 0)) {
    const reason =
      checkinWeeks >= 1
        ? `签到 ${checkinWeeks} 周，话不多，但一直都在。`
        : joinDays != null && joinDays >= 30
          ? `来过 ${joinDays} 天，话不多，但一直都在。`
          : '安安静静来过，明年多聊两句呀。';
    candidates.push({
      title: '默默围观',
      score: 22 - share * 3,
      reason,
      cat: share === 0 ? '14' : '49',
    });
  }
  if (postsCount >= 1 && postsCount <= 5) {
    candidates.push({
      title: '慢慢写的人',
      score: 14,
      reason: `写了 ${postsCount} 篇，慢慢来——好句子都值得等。`,
      cat: '37',
    });
  }

  if (!candidates.length) {
    return { title: '认真生活的人', reason: '认真过日子的每一天，都被我记着呢。', cat: '31' };
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return { title: best.title, reason: best.reason, cat: best.cat };
}

/**
 * 构造整场访谈的数据模型。
 * @param {{
 *   stats?: object,
 *   joinDays?: number|null,
 *   joinDate?: string,
 *   username?: string,
 * }} input
 */
export function buildInterview(input = {}) {
  const s = input.stats || {};
  const year = Number(s.year) || RECAP_YEAR;
  const username = String(input.username || '').trim() || '你';
  const joinDateRaw = String(input.joinDate || '').trim();
  const joinDateText = formatJoinDate(joinDateRaw);
  const joinDays = toOptionalInt(input.joinDays);
  const activeDays = toOptionalInt(s.activeDays);

  const postsCount = toInt(s.postsCount);
  const commentsCount = toInt(s.commentsCount);
  const likesReceived = toInt(s.likesReceived);
  const likesGiven = toInt(s.likesGiven);
  const checkinWeeks = toInt(s.checkinWeeks);
  const checkinStreak = toInt(s.checkinStreak);
  const totalChars = Math.max(0, Math.round(Number(s.totalChars) || 0));
  const monthlyPosts =
    Array.isArray(s.monthlyPosts) && s.monthlyPosts.length === 12
      ? s.monthlyPosts.map((n) => Math.max(0, Math.round(Number(n) || 0)))
      : Array(12).fill(0);

  let mostActiveMonth = -1;
  let mostActiveMonthPosts = 0;
  if (Number.isInteger(s.mostActiveMonth) && s.mostActiveMonth >= 0 && s.mostActiveMonth < 12) {
    mostActiveMonth = s.mostActiveMonth;
    mostActiveMonthPosts = Math.max(
      toInt(s.mostActiveMonthPosts),
      monthlyPosts[mostActiveMonth] || 0,
    );
  } else {
    for (let i = 0; i < 12; i += 1) {
      if (monthlyPosts[i] > mostActiveMonthPosts) {
        mostActiveMonthPosts = monthlyPosts[i];
        mostActiveMonth = i;
      }
    }
  }
  if (mostActiveMonthPosts <= 0) mostActiveMonth = -1;

  const longestPost =
    s.longestPost && typeof s.longestPost === 'object'
      ? { title: String(s.longestPost.title || '一条帖子'), chars: toInt(s.longestPost.chars) }
      : null;
  const longestChars = longestPost?.chars || 0;

  const favoritePost =
    s.favoritePost && typeof s.favoritePost === 'object'
      ? {
          title: String(s.favoritePost.title || '一条帖子'),
          likes: toInt(s.favoritePost.likes),
          date: String(s.favoritePost.date || ''),
        }
      : null;

  const avgLikesInput = Number(s.avgLikes);
  const avgLikes =
    Number.isFinite(avgLikesInput) && avgLikesInput >= 0
      ? Math.round(avgLikesInput * 10) / 10
      : postsCount
        ? Math.round((likesReceived / postsCount) * 10) / 10
        : 0;

  const firstPost = parseShanghai(s.firstPostAt);
  const lastPost = parseShanghai(s.lastPostAt);
  const lastPostHour =
    s.lastPostHour == null || !Number.isFinite(Number(s.lastPostHour))
      ? (lastPost?.hour ?? null)
      : Number(s.lastPostHour);
  const lateNightCount = toInt(s.lateNightCount);
  const hasPosts = postsCount > 0;
  const activeMonths = monthlyPosts.filter((n) => n > 0).length;
  const avgChars = postsCount > 0 ? Math.round(totalChars / postsCount) : 0;
  const likesGap = likesGiven - likesReceived;
  const firstPostTitle = String(s.firstPostTitle || '').trim();
  const lastPostTitle = String(s.lastPostTitle || '').trim();
  const imagePostsCount = toInt(s.imagePostsCount);
  const zeroLikePostsCount = toInt(s.zeroLikePostsCount);
  const busiestDay =
    s.busiestDay && typeof s.busiestDay === 'object' && toInt(s.busiestDay.count) >= 2
      ? {
          month: toInt(s.busiestDay.month),
          day: toInt(s.busiestDay.day),
          count: toInt(s.busiestDay.count),
        }
      : null;
  // 「最晚的一篇」按一天里的时钟时刻取最晚（凌晨 / 上午 / 下午 / 晚上都行）。
  // 老形状没有 latestClockPost 时退回到年度最后一条（lastPost）。
  const latestClockInput =
    s.latestClockPost && typeof s.latestClockPost === 'object' ? s.latestClockPost : null;
  const latestClockPost =
    latestClockInput && toInt(latestClockInput.month) > 0 && toInt(latestClockInput.day) > 0
      ? {
          title: String(latestClockInput.title || '').trim(),
          month: toInt(latestClockInput.month),
          day: toInt(latestClockInput.day),
          hour: toInt(latestClockInput.hour),
          minute: toInt(latestClockInput.minute),
        }
      : null;
  const clockPost =
    latestClockPost ||
    (lastPost
      ? {
          title: lastPostTitle,
          month: lastPost.month,
          day: lastPost.day,
          hour: lastPost.hour,
          minute: lastPost.minute,
        }
      : null);

  const meta = {
    username,
    year,
    postsCount,
    commentsCount,
    likesReceived,
    likesGiven,
    checkinWeeks,
    checkinStreak,
    joinDays,
    joinDateText,
    joinDateRaw,
    activeDays,
    totalChars,
    longestPostChars: longestChars,
    longestPostTitle: longestPost?.title || '',
    favoritePost,
    avgLikes,
    mostActiveMonth,
    mostActiveMonthPosts,
    monthlyPosts,
    activeMonths,
    avgChars,
    likesGap,
    firstPostTitle,
    lastPostTitle,
    imagePostsCount,
    zeroLikePostsCount,
    busiestDay,
    latestClockPost,
    lastPostAt: String(s.lastPostAt || ''),
    firstPostAt: String(s.firstPostAt || ''),
    lastPostHour,
    lateNightCount,
  };

  /* ── 第 1 轮 · 写作 ─────────────────────────────────────────────────── */
  const busiestLine = busiestDay
    ? `最勤的一天是 ${busiestDay.month} 月 ${busiestDay.day} 日，一口气写了 ${busiestDay.count} 篇！`
    : '';
  const monthBase = hasPosts
    ? activeMonths === 1
      ? `翻到 ${mostActiveMonth + 1} 月——这是你今年唯一动笔的月份，写下了 ${mostActiveMonthPosts} 篇。`
      : activeMonths === 12
        ? `12 个月，你一个都没落下，全都动过笔！最勤的是 ${mostActiveMonth + 1} 月，${mostActiveMonthPosts} 篇。`
        : `翻到 ${mostActiveMonth + 1} 月——这个月你写得最勤，发了 ${mostActiveMonthPosts} 篇。全年动笔的月份有 ${activeMonths} 个。`
    : '今年还没发过帖，还谈不上「写得最密」的月份——小本本先空着，等你来写第一行。';
  const monthQuestion = {
    id: 'month',
    text: '哪个月写得最密？',
    answer: hasPosts ? `${monthBase}${busiestLine}` : monthBase,
    mark: hasPosts ? `${mostActiveMonthPosts} 篇` : '',
    slot: hasPosts
      ? {
          label: '最密月份',
          short: `${mostActiveMonth + 1}月·${mostActiveMonthPosts}篇`,
          value: `${mostActiveMonth + 1} 月 · ${mostActiveMonthPosts} 篇`,
        }
      : { label: '最密月份', short: '—', value: '暂无' },
  };

  let lateAnswer = '今年还没发过帖，最晚的一篇还空着——笔我给你放好啦。';
  let lateMark = '';
  let lateSlot = { label: '最晚发帖', short: '—', value: '暂无' };
  if (hasPosts && clockPost) {
    const spoken = formatSpokenTime(clockPost.hour, clockPost.minute);
    const clock = `${pad2(clockPost.hour)}:${pad2(clockPost.minute)}`;
    const isLateNight = clockPost.hour >= 22 || clockPost.hour < 5;
    const nightLines = [];
    if (isLateNight) nightLines.push('夜深啦，方块之家还亮着灯陪你。');
    if (lateNightCount > 0) nightLines.push(`今年你在凌晨写过 ${lateNightCount} 篇。`);
    else if (!isLateNight) nightLines.push('今年还没在凌晨写过字，睡得香香的。');
    const titlePart = clockPost.title ? `最晚的一篇是《${clockPost.title}》，` : '最晚的一篇';
    lateAnswer = `${titlePart}停在 ${clockPost.month} 月 ${clockPost.day} 日${spoken.period} ${spoken.clock}。${nightLines.join('')}`;
    lateMark = `${spoken.period} ${spoken.clock}`;
    lateSlot = {
      label: '最晚发帖',
      short: `${pad2(clockPost.month)}.${pad2(clockPost.day)}`,
      value: `${pad2(clockPost.month)}.${pad2(clockPost.day)} ${clock}`,
    };
  }

  const lateQuestion = {
    id: 'late',
    text: '最晚一篇是什么时候？',
    answer: lateAnswer,
    mark: lateMark,
    slot: lateSlot,
  };

  const imagePart = imagePostsCount > 0 ? `，还有 ${imagePostsCount} 篇配了图` : '';
  const wordsQuestion = {
    id: 'words',
    text: '今年一共写了多少字？',
    answer: hasPosts
      ? `今年你写了 ${formatNumber(totalChars)} 个字，平均每篇 ${formatNumber(avgChars)} 个字${imagePart}。${
          longestPost
            ? `最长的一篇是《${longestPost.title}》，${formatNumber(longestChars)} 个字——我都数过啦。`
            : ''
        }`
      : '今年还没写过字呢——没关系，空白的小本本，等你来填满。',
    mark: hasPosts ? `${formatNumber(totalChars)} 个字` : '',
    slot: hasPosts
      ? {
          label: '全年字数',
          short: `${formatNumber(totalChars)}字`,
          value: `${formatNumber(totalChars)} 字`,
        }
      : { label: '全年字数', short: '—', value: '暂无' },
  };

  const roundWriting = {
    id: 'writing',
    label: '写作',
    kind: 'ask',
    opening: hasPosts
      ? commentsCount > 0
        ? `翻到你的写作页啦：今年发了 ${formatNumber(postsCount)} 篇帖子，留下 ${formatNumber(commentsCount)} 条评论。想先听哪一件？`
        : `翻到你的写作页啦：今年发了 ${formatNumber(postsCount)} 篇帖子。想先听哪一件？`
      : commentsCount > 0
        ? `今年你还没发帖，不过留下了 ${formatNumber(commentsCount)} 条评论。想先听哪一件？`
        : '今年你的写作页还是空白的。想先听哪一件？',
    questions: [monthQuestion, lateQuestion, wordsQuestion],
    closing: '写作这一页看完啦——下一页去翻「喜欢」。',
    whisper: '还想听哪一段？我都翻出来啦。',
    nextLabel: '下一页 · 喜欢',
  };

  /* ── 第 2 轮 · 喜欢 ─────────────────────────────────────────────────── */
  let topAnswer = '今年还没发过帖，还选不出「最受欢迎」——等你发第一帖，我来当第一个读者。';
  let topMark = '';
  let topSlot = { label: '最受欢迎', short: '—', value: '暂无' };
  if (favoritePost && favoritePost.likes > 0) {
    const dateText = formatDateCn(favoritePost.date);
    const zeroLikePart =
      zeroLikePostsCount > 0 ? `还有 ${zeroLikePostsCount} 篇在等赞，我替它们加油。` : '';
    topAnswer = `最受欢迎的是《${favoritePost.title}》——有 ${favoritePost.likes} 个赞呢${dateText ? `，${dateText}发的` : ''}。${zeroLikePart}`;
    topMark = `${favoritePost.likes} 个赞`;
    topSlot = {
      label: '最受欢迎',
      short: `${favoritePost.likes}赞`,
      value: `${favoritePost.likes} 个赞`,
    };
  } else if (favoritePost) {
    topAnswer = '今年的帖子还没收到赞呢，不过我都读过啦——「最受欢迎」先空着，等第一个赞落下。';
  }

  const avgText = Number.isInteger(avgLikes) ? String(avgLikes) : avgLikes.toFixed(1);
  const avgQuestion = {
    id: 'avg',
    text: '平均一篇几个赞？',
    answer: hasPosts
      ? likesReceived > 0
        ? `平均一篇 ${avgText} 个赞——${formatNumber(likesReceived)} 个赞，都藏在这 ${postsCount} 篇帖子里啦。`
        : '平均一篇 0 个赞，还没人点过赞呢。'
      : '今年还没发过帖，平均分还空着——等你来填。',
    mark: hasPosts ? (likesReceived > 0 ? `${avgText} 个赞` : '0 个赞') : '',
    slot: hasPosts
      ? { label: '平均每帖', short: `${avgText}赞`, value: `${avgText} 个赞` }
      : { label: '平均每帖', short: '—', value: '暂无' },
  };

  const gapLine =
    likesGiven > likesReceived
      ? `比今年收到的 ${formatNumber(likesReceived)} 个还多 ${formatNumber(likesGap)} 个——真舍得呀。`
      : likesGiven === likesReceived
        ? '和今年收到的正好打平——礼尚往来，刚刚好。'
        : `今年收到了 ${formatNumber(likesReceived)} 个呢。`;
  const givenQuestion = {
    id: 'given',
    text: '我送出去多少赞？',
    answer: `你送出去 ${formatNumber(likesGiven)} 个赞，${gapLine}`,
    mark: `${formatNumber(likesGiven)} 个赞`,
    slot: {
      label: '送出赞（累计）',
      short: `${likesGiven}赞`,
      value: `累计 ${likesGiven} 个赞`,
    },
  };

  const roundLikes = {
    id: 'likes',
    label: '喜欢',
    kind: 'ask',
    opening:
      likesReceived > 0
        ? `这一年，大家一共送了你 ${formatNumber(likesReceived)} 个赞哦。还想问点什么？`
        : hasPosts
          ? '帖子都在，赞还在路上呢——好帖子不怕等。还想问点什么？'
          : '今年还没发过帖，那些赞还在路上呢。还想问点什么？',
    questions: [
      {
        id: 'top',
        text: '哪篇最受欢迎？',
        answer: topAnswer,
        mark: topMark,
        slot: topSlot,
      },
      avgQuestion,
      givenQuestion,
    ],
    closing: '喜欢这一页也看完啦——下一页看看「时间」。',
    whisper: '还想问什么？我竖着耳朵听呢。',
    nextLabel: '下一页 · 时间',
  };

  /* ── 第 3 轮 · 时间 ─────────────────────────────────────────────────── */
  const activeLine =
    activeDays != null && activeDays > 0 ? `今年有 ${activeDays} 天，你写过帖子或评论。` : '';
  let timeOpening = `时间这条线，我也翻出来了。${activeLine}还有想知道的吗？`;
  if (joinDays != null) {
    timeOpening = joinDateText
      ? `你是从 ${joinDateText} 来的呀——到今天，我们已经认识 ${formatNumber(joinDays)} 天啦。${activeLine}还有想知道的吗？`
      : `到今天，我们已经认识 ${formatNumber(joinDays)} 天啦。${activeLine}还有想知道的吗？`;
  }

  const weeksQuestion = {
    id: 'weeks',
    text: '签到过多少周？',
    answer:
      checkinWeeks <= 0
        ? '今年还没有签到记录——签到本还是新的，等你来盖第一个爪印。'
        : checkinWeeks >= 40
          ? `今年你签到了 ${checkinWeeks} 周，几乎每周都来，签到本都被你翻旧啦。`
          : `今年你签到了 ${checkinWeeks} 周——在签到本上，你盖了 ${checkinWeeks} 个爪印。`,
    mark: checkinWeeks > 0 ? `${checkinWeeks} 周` : '',
    slot:
      checkinWeeks > 0
        ? { label: '签到周数', short: `${checkinWeeks}周`, value: `${checkinWeeks} 周` }
        : { label: '签到周数', short: '—', value: '暂无' },
  };

  const streakQuestion = {
    id: 'streak',
    text: '最长连着来了多久？',
    answer:
      checkinStreak <= 0
        ? '今年还没有连着来过呢——明年试试连着来？我等你呀。'
        : checkinStreak === checkinWeeks && checkinWeeks > 1
          ? `最长连着来了 ${checkinStreak} 周——今年签到的每一周，都是连着的呀。`
          : `最长连着来了 ${checkinStreak} 周——小本本上连着画了 ${checkinStreak} 颗小星星。`,
    mark: checkinStreak > 0 ? `${checkinStreak} 周` : '',
    slot:
      checkinStreak > 0
        ? { label: '最长连续', short: `${checkinStreak}周`, value: `${checkinStreak} 周` }
        : { label: '最长连续', short: '—', value: '暂无' },
  };

  const firstQuestion = {
    id: 'first',
    text: '第一次发帖是哪天？',
    answer: firstPost
      ? `第一篇帖子${firstPostTitle ? `是《${firstPostTitle}》，` : ''}发在 ${firstPost.month} 月 ${firstPost.day} 日——那天我给它夹上了小书签。从那天起，你一共发了 ${formatNumber(postsCount)} 篇。`
      : '今年还没发过帖，第一篇还等你来写——书签我先替你夹好。',
    mark: firstPost ? `${firstPost.month} 月 ${firstPost.day} 日` : '',
    slot: firstPost
      ? {
          label: '首次发帖',
          short: `${pad2(firstPost.month)}.${pad2(firstPost.day)}`,
          value: `${firstPost.month} 月 ${firstPost.day} 日`,
        }
      : { label: '首次发帖', short: '—', value: '暂无' },
  };

  const roundTime = {
    id: 'time',
    label: '时间',
    kind: 'ask',
    opening: timeOpening,
    questions: [weeksQuestion, streakQuestion, firstQuestion],
    closing: '时间这一页也看完啦——三页都齐了，去领你的称号吧！',
    whisper: '还有想知道吗？我翻得可快了。',
    nextLabel: '去领称号',
  };

  /* ── 第 4 轮 · 称号（不选，由数据直接颁发） ─────────────────────────── */
  const award = awardTitle(meta);
  const roundSeal = {
    id: 'seal',
    label: '称号',
    kind: 'seal',
    opening: '三页都翻完啦——今年的称号，我早就悄悄写好咯！',
    award: {
      ...award,
      line: `「${award.title}」，颁给你！${award.reason}`,
      mark: `「${award.title}」`,
    },
  };

  return {
    meta,
    greeting: buildGreeting({ ...s, activeDays, joinDays }),
    rounds: [roundWriting, roundLikes, roundTime, roundSeal],
  };
}

/** 签发时的收束句（带称号） */
export function buildFinalLine(meta, title) {
  const name = String(meta?.username || '').trim() || '你';
  const year = Number(meta?.year) || RECAP_YEAR;
  const postsCount = toInt(meta?.postsCount);
  const likesReceived = toInt(meta?.likesReceived);
  const days =
    meta?.joinDays == null || !Number.isFinite(Number(meta.joinDays))
      ? ''
      : `、${Math.round(Number(meta.joinDays))} 天陪伴`;
  const seal = String(title || '').trim();
  const sealLine = seal ? `称号「${seal}」颁给你。` : '称号已经颁给你啦。';
  return `${name}，你的 ${year} 就收在这里啦：${postsCount} 篇帖子、${likesReceived} 个赞${days}。${sealLine}${year + 1}，接着写——我还在小本本旁边等你。`;
}

/** 「复制这段访谈」的纯文本摘要 */
export function buildSummary(meta, title) {
  if (!meta) return '';
  const lines = [`我的 ${meta.year} 年度档案 · 方块之家 BOH`, String(meta.username || '你')];
  lines.push(
    `这一年：发帖 ${meta.postsCount} 篇 · 评论 ${meta.commentsCount} 条 · 收到 ${meta.likesReceived} 个赞`,
  );
  lines.push(
    `送出 ${meta.likesGiven} 个赞 · 签到 ${meta.checkinWeeks} 周（最长连续 ${meta.checkinStreak} 周）`,
  );
  if (meta.joinDays != null) {
    lines.push(`陪伴 ${meta.joinDays} 天${meta.joinDateText ? `（自 ${meta.joinDateText}）` : ''}`);
  }
  if (meta.mostActiveMonth >= 0) {
    lines.push(
      `写作：${meta.mostActiveMonth + 1} 月最密（${meta.mostActiveMonthPosts} 篇）· 全年 ${meta.totalChars} 字`,
    );
  }
  if (meta.favoritePost && meta.favoritePost.likes > 0) {
    lines.push(`最受欢迎：《${meta.favoritePost.title}》· ${meta.favoritePost.likes} 个赞`);
  }
  if (title) {
    const award = awardTitle(meta);
    const reason = award.title === title ? award.reason.replace(/。$/, '') : '';
    lines.push(`年度称号：${title}${reason ? `（${reason}）` : ''}`);
  }
  return lines.join('\n');
}
