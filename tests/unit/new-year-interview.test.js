import { describe, expect, it } from 'vitest';
import {
  GREET_TEXT,
  THINK_MS,
  TYPE_SPEED,
  awardTitle,
  buildFinalLine,
  buildGreeting,
  buildInterview,
  buildSummary,
  formatSpokenTime,
  splitHighlight,
} from '../../src/views/NewYear/data/interview.js';

const STATS = {
  year: 2026,
  postsCount: 3,
  commentsCount: 12,
  likesReceived: 12,
  likesGiven: 23,
  checkinWeeks: 4,
  checkinStreak: 3,
  monthlyPosts: [0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0],
  mostActiveMonth: 2,
  mostActiveMonthPosts: 2,
  firstPostAt: '2026-03-01T00:00:00+08:00',
  firstPostTitle: '第一条帖子',
  lastPostAt: '2026-04-01T00:00:00+08:00',
  lastPostTitle: '第二条帖子',
  lastPostHour: 0,
  lateNightCount: 2,
  totalChars: 15,
  longestPost: { id: 'p1', title: '第一条帖子', chars: 5 },
  favoritePost: { id: 'p3', title: '第三条帖子', likes: 5, date: '2026-03-15' },
  avgLikes: 4,
  activeDays: 5,
  imagePostsCount: 1,
  zeroLikePostsCount: 0,
  busiestDay: { month: 3, day: 1, count: 2 },
  latestClockPost: { title: '第二条帖子', month: 4, day: 1, hour: 0, minute: 0 },
  ok: true,
};

const build = (over = {}) =>
  buildInterview({
    stats: { ...STATS, ...(over.stats || {}) },
    joinDays: 'joinDays' in over ? over.joinDays : 714,
    joinDate: 'joinDate' in over ? over.joinDate : '2025-01-01',
    username: 'username' in over ? over.username : '探针',
  });

describe('new-year interview script（A · 小猫朋友口吻）', () => {
  it('四轮结构：前三轮各 3 个问题 + 第 4 轮由数据直接颁发称号（不让用户选）', () => {
    const { rounds } = build();

    expect(rounds.map((r) => r.id)).toEqual(['writing', 'likes', 'time', 'seal']);
    expect(rounds[0].questions.map((q) => q.id)).toEqual(['month', 'late', 'words']);
    expect(rounds[1].questions.map((q) => q.id)).toEqual(['top', 'avg', 'given']);
    expect(rounds[2].questions.map((q) => q.id)).toEqual(['weeks', 'streak', 'first']);
    expect(rounds[3].kind).toBe('seal');
    expect(rounds[3].questions).toBeUndefined();
    expect(rounds[3].titles).toBeUndefined();
    expect(rounds[3].award.title).toBe('社区夜猫子');
    expect(rounds[3].award.reason).toBe('凌晨 0–5 点写过 2 篇——夜越深，你越精神。');
    expect(rounds[3].award.cat).toBe('48');
    expect(rounds[3].award.line).toBe(
      '「社区夜猫子」，颁给你！凌晨 0–5 点写过 2 篇——夜越深，你越精神。',
    );
    expect(rounds[3].award.mark).toBe('「社区夜猫子」');
  });

  it('开场：先打招呼，再按回访频率给有情绪的反应（低活跃但有发言 → 不哭改说「一条都没漏」）', () => {
    const { greeting } = build();
    expect(GREET_TEXT).toBe('你终于来啦！你的 2026 小本本，我早就翻好啦。');
    expect(greeting.text).toBe(GREET_TEXT);
    expect(greeting.reaction).toEqual({
      text: '今年你来了 4 周，虽然不常碰面，可你发的帖子和评论，我一条都没漏。',
      mood: 'calm',
    });
  });

  it('回访频率：高→开心 / 中→平静 / 低且无发言→委屈 / 低但有发言→calm / 全无→趴平', () => {
    expect(buildGreeting({ checkinWeeks: 30, activeDays: 80 }).reaction).toEqual({
      text: '今年你来了 30 周、活跃了 80 天——谢谢你常来，我的小本本都被你写满啦。',
      mood: 'happy',
    });
    expect(buildGreeting({ checkinWeeks: 30, activeDays: 0 }).reaction).toEqual({
      text: '今年你来了 30 周——谢谢你常来，我的小本本都被你写满啦。',
      mood: 'happy',
    });
    expect(buildGreeting({ checkinWeeks: 0, activeDays: 70, postsCount: 5 }).reaction).toEqual({
      text: '今年你在这里活跃了 70 天——谢谢你常来，我的小本本都被你写满啦。',
      mood: 'happy',
    });
    expect(buildGreeting({ checkinWeeks: 12, activeDays: null }).reaction).toEqual({
      text: '今年你来了 12 周。你每次回来，我都悄悄记在小本本上。',
      mood: 'calm',
    });
    expect(buildGreeting({ checkinWeeks: 0, activeDays: 25 }).reaction).toEqual({
      text: '今年你在这里活跃了 25 天。你每次回来，我都悄悄记在小本本上。',
      mood: 'calm',
    });
    expect(buildGreeting({ checkinWeeks: 2, activeDays: 3 }).reaction).toEqual({
      text: '今年你来了 2 周……我趴在门口等了好久，有点想你啦。',
      mood: 'cry',
    });
    expect(buildGreeting({ checkinWeeks: 0, activeDays: 2 }).reaction).toEqual({
      text: '今年你来了 2 天……我趴在门口等了好久，有点想你啦。',
      mood: 'cry',
    });
    expect(buildGreeting({ checkinWeeks: 2, activeDays: null, postsCount: 5 }).reaction).toEqual({
      text: '今年你来了 2 周，虽然不常碰面，可你发的帖子和评论，我一条都没漏。',
      mood: 'calm',
    });
    expect(
      buildGreeting({ checkinWeeks: 0, activeDays: 3, postsCount: 1, commentsCount: 2 }).reaction,
    ).toEqual({
      text: '今年你活跃了 3 天，虽然不常碰面，可你发的帖子和评论，我一条都没漏。',
      mood: 'calm',
    });
    expect(
      buildGreeting({ checkinWeeks: 0, activeDays: null, postsCount: 3, commentsCount: 1 })
        .reaction,
    ).toEqual({
      text: '今年没怎么见到你签到，可你发的帖子和评论，我一条都没漏。',
      mood: 'calm',
    });
    expect(buildGreeting({}).reaction).toEqual({
      text: '今年好像还没怎么见到你……没关系，你现在来啦，我就开心啦。',
      mood: 'flat',
    });
  });

  it('台词只用真实数据：口语化结论 + 一条新发现，不说「累计/口径/对照」', () => {
    const { rounds, meta } = build();
    const [writing, likes, time] = rounds;

    expect(writing.opening).toBe(
      '翻到你的写作页啦：今年发了 3 篇帖子，留下 12 条评论。想先听哪一件？',
    );
    expect(writing.questions[0].answer).toBe(
      '翻到 3 月——这个月你写得最勤，发了 2 篇。全年动笔的月份有 2 个。最勤的一天是 3 月 1 日，一口气写了 2 篇！',
    );
    expect(writing.questions[0].mark).toBe('2 篇');
    expect(writing.questions[0].slot).toEqual({
      label: '最密月份',
      short: '3月·2篇',
      value: '3 月 · 2 篇',
    });
    expect(writing.questions[1].text).toBe('最晚一篇是什么时候？');
    expect(writing.questions[1].answer).toBe(
      '最晚的一篇是《第二条帖子》，停在 4 月 1 日凌晨 0 点。夜深啦，方块之家还亮着灯陪你。今年你在凌晨写过 2 篇。',
    );
    expect(writing.questions[1].slot.short).toBe('04.01');
    expect(writing.questions[1].slot.value).toBe('04.01 00:00');
    expect(writing.questions[2].answer).toBe(
      '今年你写了 15 个字，平均每篇 5 个字，还有 1 篇配了图。最长的一篇是《第一条帖子》，5 个字——我都数过啦。',
    );
    expect(writing.questions[2].slot.short).toBe('15字');
    expect(writing.closing).toBe('写作这一页看完啦——下一页去翻「喜欢」。');
    expect(writing.whisper).toBe('还想听哪一段？我都翻出来啦。');
    expect(writing.nextLabel).toBe('下一页 · 喜欢');

    expect(likes.opening).toBe('这一年，大家一共送了你 12 个赞哦。还想问点什么？');
    expect(likes.questions[0].answer).toBe(
      '最受欢迎的是《第三条帖子》——有 5 个赞呢，3 月 15 日发的。',
    );
    expect(likes.questions[1].answer).toBe('平均一篇 4 个赞——12 个赞，都藏在这 3 篇帖子里啦。');
    expect(likes.questions[2].text).toBe('我送出去多少赞？');
    expect(likes.questions[2].answer).toBe(
      '你送出去 23 个赞，比今年收到的 12 个还多 11 个——真舍得呀。',
    );
    expect(likes.questions[2].mark).toBe('23 个赞');
    expect(likes.questions[2].slot).toEqual({
      label: '送出赞（累计）',
      short: '23赞',
      value: '累计 23 个赞',
    });
    expect(likes.closing).toBe('喜欢这一页也看完啦——下一页看看「时间」。');
    expect(likes.whisper).toBe('还想问什么？我竖着耳朵听呢。');
    expect(likes.nextLabel).toBe('下一页 · 时间');

    expect(time.opening).toBe(
      '你是从 2025.01.01 来的呀——到今天，我们已经认识 714 天啦。今年有 5 天，你写过帖子或评论。还有想知道的吗？',
    );
    expect(time.questions[0].answer).toBe('今年你签到了 4 周——在签到本上，你盖了 4 个爪印。');
    expect(time.questions[1].answer).toBe('最长连着来了 3 周——小本本上连着画了 3 颗小星星。');
    expect(time.questions[2].answer).toBe(
      '第一篇帖子是《第一条帖子》，发在 3 月 1 日——那天我给它夹上了小书签。从那天起，你一共发了 3 篇。',
    );
    expect(time.questions[0].slot.short).toBe('4周');
    expect(time.questions[1].slot.short).toBe('3周');
    expect(time.questions[2].slot.short).toBe('03.01');
    expect(time.closing).toBe('时间这一页也看完啦——三页都齐了，去领你的称号吧！');
    expect(time.whisper).toBe('还有想知道吗？我翻得可快了。');
    expect(time.nextLabel).toBe('去领称号');

    expect(rounds[3].opening).toBe('三页都翻完啦——今年的称号，我早就悄悄写好咯！');
    expect(meta.username).toBe('探针');

    const allAnswers = rounds
      .flatMap((r) => (r.questions || []).map((q) => q.answer).concat(r.award?.line || []))
      .join('\n');
    expect(allAnswers).not.toMatch(/累计|口径|对照/);
  });

  it('周签到的几种口径：每周都来 / 少来也盖了爪印 / 连续与总周数相等 / 零记录', () => {
    const weeks = (over) => build({ stats: over }).rounds[2].questions;
    expect(weeks({ checkinWeeks: 45, checkinStreak: 10 })[0].answer).toBe(
      '今年你签到了 45 周，几乎每周都来，签到本都被你翻旧啦。',
    );
    expect(weeks({ checkinWeeks: 1, checkinStreak: 1 })[0].answer).toBe(
      '今年你签到了 1 周——在签到本上，你盖了 1 个爪印。',
    );
    expect(weeks({ checkinWeeks: 4, checkinStreak: 4 })[1].answer).toBe(
      '最长连着来了 4 周——今年签到的每一周，都是连着的呀。',
    );
    expect(weeks({ checkinWeeks: 0, checkinStreak: 0 })[0].answer).toBe(
      '今年还没有签到记录——签到本还是新的，等你来盖第一个爪印。',
    );
    expect(weeks({ checkinWeeks: 0, checkinStreak: 0 })[1].answer).toBe(
      '今年还没有连着来过呢——明年试试连着来？我等你呀。',
    );
  });

  it('送出赞对比的三种口径：多给出 / 正好打平 / 收到的更多', () => {
    const given = (likesGiven, likesReceived) =>
      build({ stats: { likesGiven, likesReceived } }).rounds[1].questions[2].answer;
    expect(given(23, 12)).toBe('你送出去 23 个赞，比今年收到的 12 个还多 11 个——真舍得呀。');
    expect(given(12, 12)).toBe('你送出去 12 个赞，和今年收到的正好打平——礼尚往来，刚刚好。');
    expect(given(0, 12)).toBe('你送出去 0 个赞，今年收到了 12 个呢。');
  });

  it('口语时刻：凌晨 0 点 / 上午 11 点 / 中午 12 点 / 下午 3 点 20 分 / 晚上 10 点半', () => {
    expect(formatSpokenTime(0, 0).text).toBe('凌晨 0 点');
    expect(formatSpokenTime(1, 40).text).toBe('凌晨 1 点 40 分');
    expect(formatSpokenTime(11, 0).text).toBe('上午 11 点');
    expect(formatSpokenTime(12, 0).text).toBe('中午 12 点');
    expect(formatSpokenTime(15, 20).text).toBe('下午 3 点 20 分');
    expect(formatSpokenTime(22, 30).text).toBe('晚上 10 点半');
    expect(formatSpokenTime(23, 15).text).toBe('晚上 11 点 15 分');
  });

  it('零数据账号：全部给实话，不出现 NaN / undefined / null', () => {
    const { greeting, rounds, meta } = build({
      stats: {
        postsCount: 0,
        commentsCount: 0,
        likesReceived: 0,
        likesGiven: 0,
        checkinWeeks: 0,
        checkinStreak: 0,
        monthlyPosts: Array(12).fill(0),
        mostActiveMonth: -1,
        mostActiveMonthPosts: 0,
        firstPostAt: '',
        firstPostTitle: '',
        lastPostAt: '',
        lastPostTitle: '',
        lastPostHour: null,
        lateNightCount: 0,
        totalChars: 0,
        longestPost: null,
        favoritePost: null,
        avgLikes: 0,
        activeDays: 0,
        imagePostsCount: 0,
        zeroLikePostsCount: 0,
        busiestDay: null,
        latestClockPost: null,
      },
      joinDays: null,
      joinDate: '',
      username: '',
    });

    const strings = [];
    strings.push(greeting.text, greeting.reaction.text);
    for (const round of rounds) {
      strings.push(round.opening, round.closing || '', round.award?.line || '');
      for (const q of round.questions || []) {
        strings.push(q.text, q.answer, q.mark);
        strings.push(q.slot.label, q.slot.short, q.slot.value);
      }
    }
    strings.push(
      buildFinalLine(meta, rounds[3].award.title),
      buildSummary(meta, rounds[3].award.title),
    );
    const joined = strings.join('|');
    expect(joined).not.toMatch(/NaN|undefined|null/);

    expect(greeting.reaction.mood).toBe('flat');
    expect(rounds[0].opening).toBe('今年你的写作页还是空白的。想先听哪一件？');
    expect(rounds[0].questions[0].answer).toBe(
      '今年还没发过帖，还谈不上「写得最密」的月份——小本本先空着，等你来写第一行。',
    );
    expect(rounds[0].questions[1].answer).toBe(
      '今年还没发过帖，最晚的一篇还空着——笔我给你放好啦。',
    );
    expect(rounds[0].questions[2].answer).toBe(
      '今年还没写过字呢——没关系，空白的小本本，等你来填满。',
    );
    expect(rounds[1].opening).toBe('今年还没发过帖，那些赞还在路上呢。还想问点什么？');
    expect(rounds[1].questions[0].answer).toBe(
      '今年还没发过帖，还选不出「最受欢迎」——等你发第一帖，我来当第一个读者。',
    );
    expect(rounds[1].questions[1].answer).toBe('今年还没发过帖，平均分还空着——等你来填。');
    expect(rounds[1].questions[2].answer).toBe(
      '你送出去 0 个赞，和今年收到的正好打平——礼尚往来，刚刚好。',
    );
    expect(rounds[2].opening).toBe('时间这条线，我也翻出来了。还有想知道的吗？');
    expect(rounds[2].questions[0].answer).toBe(
      '今年还没有签到记录——签到本还是新的，等你来盖第一个爪印。',
    );
    expect(rounds[2].questions[1].answer).toBe('今年还没有连着来过呢——明年试试连着来？我等你呀。');
    expect(rounds[2].questions[2].answer).toBe(
      '今年还没发过帖，第一篇还等你来写——书签我先替你夹好。',
    );
    expect(rounds[3].award.title).toBe('默默围观');
    expect(rounds[3].award.reason).toBe('安安静静来过，明年多聊两句呀。');
    expect(rounds[3].award.cat).toBe('14');
    expect(meta.username).toBe('你');
  });

  it('有帖但零赞：最受欢迎/平均赞给诚实的零口径；只有 1 个月动笔也说清楚', () => {
    const { rounds } = build({
      stats: {
        postsCount: 1,
        likesReceived: 0,
        likesGiven: 0,
        favoritePost: { id: 'p1', title: '第一条帖子', likes: 0, date: '2026-03-01' },
        avgLikes: 0,
        monthlyPosts: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        mostActiveMonth: 2,
        mostActiveMonthPosts: 1,
        longestPost: { id: 'p1', title: '第一条帖子', chars: 5 },
        totalChars: 5,
        firstPostAt: '2026-03-01T00:00:00+08:00',
        firstPostTitle: '第一条帖子',
        lastPostAt: '2026-03-01T00:00:00+08:00',
        lastPostTitle: '第一条帖子',
        lastPostHour: 0,
        lateNightCount: 1,
        activeDays: 0,
        imagePostsCount: 0,
        zeroLikePostsCount: 1,
        busiestDay: null,
        latestClockPost: null,
      },
    });

    expect(rounds[1].questions[0].answer).toBe(
      '今年的帖子还没收到赞呢，不过我都读过啦——「最受欢迎」先空着，等第一个赞落下。',
    );
    expect(rounds[1].questions[1].answer).toBe('平均一篇 0 个赞，还没人点过赞呢。');
    expect(rounds[1].questions[2].answer).toBe(
      '你送出去 0 个赞，和今年收到的正好打平——礼尚往来，刚刚好。',
    );
    expect(rounds[0].questions[0].answer).toBe(
      '翻到 3 月——这是你今年唯一动笔的月份，写下了 1 篇。',
    );
  });

  it('新数据：最晚一篇带标题 + 22 点后「夜深啦」；配图 / 零赞 / 最勤一天 / 活跃天数', () => {
    const late = (over) => build({ stats: over }).rounds[0].questions[1].answer;
    // 22:30 晚上 → 夜深啦（不再说「今年没有在凌晨写过字」）
    expect(
      late({
        latestClockPost: { title: '夜里那篇', month: 4, day: 1, hour: 22, minute: 30 },
        lateNightCount: 0,
      }),
    ).toBe('最晚的一篇是《夜里那篇》，停在 4 月 1 日晚上 10 点半。夜深啦，方块之家还亮着灯陪你。');
    // 21:30 还没过 10 点 → 不触发夜深啦
    expect(
      late({
        latestClockPost: { title: '夜前一篇', month: 4, day: 1, hour: 21, minute: 30 },
        lateNightCount: 0,
      }),
    ).toBe(
      '最晚的一篇是《夜前一篇》，停在 4 月 1 日晚上 9 点半。今年还没在凌晨写过字，睡得香香的。',
    );
    // 下午的最晚时刻 + 今年有凌晨写作
    expect(
      late({
        latestClockPost: { title: '下午那篇', month: 4, day: 1, hour: 15, minute: 20 },
        lateNightCount: 2,
      }),
    ).toBe('最晚的一篇是《下午那篇》，停在 4 月 1 日下午 3 点 20 分。今年你在凌晨写过 2 篇。');
    // 最晚时刻在凌晨也算夜深
    expect(
      late({
        latestClockPost: { title: '凌晨那篇', month: 3, day: 20, hour: 1, minute: 40 },
        lastPostAt: '2026-04-02T09:00:00+08:00',
        lastPostHour: 9,
        lastPostTitle: '早上的那条',
        lateNightCount: 1,
      }),
    ).toBe(
      '最晚的一篇是《凌晨那篇》，停在 3 月 20 日凌晨 1 点 40 分。夜深啦，方块之家还亮着灯陪你。今年你在凌晨写过 1 篇。',
    );
    // 没有标题时回落旧句式
    expect(late({ latestClockPost: { title: '', month: 4, day: 1, hour: 0, minute: 0 } })).toBe(
      '最晚的一篇停在 4 月 1 日凌晨 0 点。夜深啦，方块之家还亮着灯陪你。今年你在凌晨写过 2 篇。',
    );
    // 老形状没有 latestClockPost → 退回年度最后一条（lastPost）
    expect(
      late({
        latestClockPost: null,
        lastPostAt: '2026-05-02T11:00:00+08:00',
        lastPostHour: 11,
        lastPostTitle: '回退那篇',
        lateNightCount: 2,
      }),
    ).toBe('最晚的一篇是《回退那篇》，停在 5 月 2 日上午 11 点。今年你在凌晨写过 2 篇。');

    // 配图 0 篇不说「配了图」；零赞 2 篇会在最受欢迎里补一句
    const plain = build({
      stats: {
        imagePostsCount: 0,
        zeroLikePostsCount: 2,
        busiestDay: null,
        activeDays: null,
        firstPostTitle: '',
      },
    });
    expect(plain.rounds[0].questions[2].answer).toBe(
      '今年你写了 15 个字，平均每篇 5 个字。最长的一篇是《第一条帖子》，5 个字——我都数过啦。',
    );
    expect(plain.rounds[0].questions[0].answer).toBe(
      '翻到 3 月——这个月你写得最勤，发了 2 篇。全年动笔的月份有 2 个。',
    );
    expect(plain.rounds[1].questions[0].answer).toBe(
      '最受欢迎的是《第三条帖子》——有 5 个赞呢，3 月 15 日发的。还有 2 篇在等赞，我替它们加油。',
    );
    expect(plain.rounds[2].opening).toBe(
      '你是从 2025.01.01 来的呀——到今天，我们已经认识 714 天啦。还有想知道的吗？',
    );
    expect(plain.rounds[2].questions[2].answer).toBe(
      '第一篇帖子发在 3 月 1 日——那天我给它夹上了小书签。从那天起，你一共发了 3 篇。',
    );
  });

  it('称号规则：按数据确定性颁发单个称号（不重复、不靠随机）', () => {
    // 夜猫子（样本）
    expect(awardTitle({ ...STATS, joinDays: 714 })).toMatchObject({
      title: '社区夜猫子',
      reason: '凌晨 0–5 点写过 2 篇——夜越深，你越精神。',
      cat: '48',
    });
    // 夜猫子：占比路径（2/5 = 40%）
    expect(
      awardTitle({
        postsCount: 5,
        lateNightCount: 2,
        lastPostHour: 12,
        commentsCount: 2,
        joinDays: 100,
      }).title,
    ).toBe('社区夜猫子');
    // 暖场王
    expect(
      awardTitle({
        postsCount: 5,
        commentsCount: 45,
        likesGiven: 12,
        likesReceived: 10,
        avgLikes: 2,
        favoritePost: { likes: 3 },
        joinDays: 100,
        checkinWeeks: 5,
        lateNightCount: 0,
        lastPostHour: 12,
      }),
    ).toMatchObject({
      title: '社区暖场王',
      reason: '留下 45 条评论，送出 12 次赞——场子都是你暖起来的。',
      cat: '47',
    });
    // 打卡王
    expect(
      awardTitle({
        postsCount: 2,
        commentsCount: 1,
        checkinWeeks: 30,
        checkinStreak: 9,
        joinDays: 200,
        lastPostHour: 12,
      }),
    ).toMatchObject({
      title: '社区打卡王',
      reason: '一年签到 30 周，最长连着 9 周——风雨无阻呀。',
      cat: '31',
    });
    // 高产王
    expect(
      awardTitle({
        postsCount: 25,
        commentsCount: 5,
        joinDays: 400,
        lastPostHour: 12,
        lateNightCount: 0,
      }),
    ).toMatchObject({ title: '社区高产王', reason: '一年发了 25 篇——笔尖都磨圆啦。', cat: '44' });
    // 人气王
    expect(
      awardTitle({
        postsCount: 6,
        favoritePost: { title: '热帖', likes: 12 },
        avgLikes: 2,
        joinDays: 100,
        lastPostHour: 12,
        lateNightCount: 0,
      }),
    ).toMatchObject({
      title: '社区人气王',
      reason: '《热帖》拿了 12 个赞——大家都喜欢你写的。',
      cat: '17',
    });
    // 老熟人
    expect(
      awardTitle({
        postsCount: 7,
        commentsCount: 6,
        joinDays: 800,
        lastPostHour: 12,
        lateNightCount: 0,
      }),
    ).toMatchObject({ title: '社区老熟人', reason: '已经陪了我 800 天——是老朋友啦。', cat: '22' });
    // 新鲜人
    expect(
      awardTitle({
        postsCount: 1,
        commentsCount: 1,
        joinDays: 10,
        checkinWeeks: 0,
        lastPostHour: 12,
      }),
    ).toMatchObject({ title: '社区新鲜人', reason: '刚来 10 天——欢迎欢迎，快进来坐。', cat: '01' });
    // 默默围观（来过、没怎么开口）
    expect(
      awardTitle({ postsCount: 0, commentsCount: 1, checkinWeeks: 3, joinDays: 100 }),
    ).toMatchObject({
      title: '默默围观',
      reason: '签到 3 周，话不多，但一直都在。',
      cat: '49',
    });
    // 慢慢写的人
    expect(
      awardTitle({
        postsCount: 3,
        commentsCount: 10,
        lateNightCount: 0,
        lastPostHour: 12,
        joinDays: 100,
        checkinWeeks: 5,
      }),
    ).toMatchObject({
      title: '慢慢写的人',
      reason: '写了 3 篇，慢慢来——好句子都值得等。',
      cat: '37',
    });
    // 兜底：认真生活的人
    expect(
      awardTitle({
        postsCount: 8,
        commentsCount: 6,
        lateNightCount: 0,
        lastPostHour: 12,
        joinDays: 200,
        checkinWeeks: 5,
        favoritePost: { likes: 2 },
        avgLikes: 1,
      }),
    ).toMatchObject({
      title: '认真生活的人',
      reason: '认真过日子的每一天，都被我记着呢。',
      cat: '31',
    });
  });

  it('splitHighlight 只高亮第一次出现；无标记时原样返回', () => {
    expect(
      splitHighlight(
        '「社区夜猫子」，颁给你！凌晨 0–5 点写过 2 篇——夜越深，你越精神。',
        '「社区夜猫子」',
      ),
    ).toEqual([
      { text: '「社区夜猫子」', hi: true },
      { text: '，颁给你！凌晨 0–5 点写过 2 篇——夜越深，你越精神。', hi: false },
    ]);
    expect(splitHighlight('没有数字', '')).toEqual([{ text: '没有数字', hi: false }]);
    expect(splitHighlight('没有数字', '9 篇')).toEqual([{ text: '没有数字', hi: false }]);
  });

  it('签发句与复制摘要包含真实口径与称号理由', () => {
    const { meta, rounds } = build();
    const title = rounds[3].award.title;
    expect(buildFinalLine(meta, title)).toBe(
      '探针，你的 2026 就收在这里啦：3 篇帖子、12 个赞、714 天陪伴。称号「社区夜猫子」颁给你。2027，接着写——我还在小本本旁边等你。',
    );
    const summary = buildSummary(meta, title);
    expect(summary).toContain('我的 2026 年度档案 · 方块之家 BOH');
    expect(summary).toContain('这一年：发帖 3 篇 · 评论 12 条 · 收到 12 个赞');
    expect(summary).toContain('送出 23 个赞 · 签到 4 周（最长连续 3 周）');
    expect(summary).toContain('陪伴 714 天（自 2025.01.01）');
    expect(summary).toContain('写作：3 月最密（2 篇）· 全年 15 字');
    expect(summary).toContain('最受欢迎：《第三条帖子》· 5 个赞');
    expect(summary).toContain('年度称号：社区夜猫子（凌晨 0–5 点写过 2 篇——夜越深，你越精神）');
  });

  it('打字/思考节奏常量是正数（组件与探针共用口径）', () => {
    expect(THINK_MS).toBeGreaterThan(0);
    expect(TYPE_SPEED).toBeGreaterThan(0);
  });
});
