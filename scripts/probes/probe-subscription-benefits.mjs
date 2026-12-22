import { chromium } from 'playwright';
import fs from 'node:fs';

// =====================================================================
// 探针：订阅页（/user-space/subscriptions）· 四卡扇形翻页回归
//
// 2026-12-02（二改，用户口径）：
//   · 「始终显示四张卡」—— 扇形舞台由付费三档改为四档（Standard/Pro/Max/Ultra），
//     Standard 因 alwaysActive 显示「正在生效」禁用按钮；
//   · 「页面只保留卡片与问答」—— hero / 权益总览 / 对比表 / 收尾 CTA 全部下线，
//     B 组随之从「对比表 11 条」改为「已删区块不存在 + 问答仍在」；
//   · 「竖屏与横屏同一套卡片效果」—— 取消 ≤900px 静态降级，只有 reduced-motion
//     或过矮视口（横屏手机 ≈390px 高）才走 is-static 单列；
//   · 「来回切换卡片页面不上下抖」—— 钉住改用原生 position: sticky（JS 不再每帧写
//     translate 模拟钉住）；H1 冻结钉住几何成像素、H2 来回滚动归位、H4 同一同步帧内连续
//     scrollTo 采样卡组顶端跨度 ≤1px（旧 JS 模拟钉住会落后一帧，跨度随滚动量放大 → 必红）。
//
// 反证（改实现后必须仍能红）：
//   · paintFan 的 f 恒置 0 → F1 / E4 必红；
//   · paintFan 去掉 Math.round（恢复连续映射）→ F1b 必红（停在 f=1.5 的斜面、无 is-active）；
//   · resolveFanStatic 恢复 `max-width:900px` 降级 → E1 必红；
//   · 去掉 syncFanMetrics 的 inline height → H1 必红；
//   · .fan-sticky 改回 position:relative 且 paintFan 恢复每帧写 translate3d → H4 必红；
//   · 恢复 hero/intro/comparison/closing 任一区块 → B1 必红。
//
// 历史口径（保留原因，防重蹈）：
//   · 2026-11-24（plans/046）五档 → 四档，AI 额度基准换成 Pro（5/100/250/500）；
//   · 2026-10-02 修了两处既存假红：A2 期望值漏「· 积分 N 折」后缀、C 组 digits()
//     把折数拼进额度；当时 HEAD 同样 40 pass / 8 fail —— 带已知红的探针等于没有守卫。
// =====================================================================
const BASE = 'http://[::1]:5173';
const OUT = 'debug-screenshots/subscription-benefits';
fs.mkdirSync(OUT, { recursive: true });

let pass = 0;
let fail = 0;
const check = (name, cond, detail) => {
  if (cond) {
    pass += 1;
    console.log('PASS ', name, detail === undefined ? '' : '— ' + detail);
  } else {
    fail += 1;
    console.log('FAIL ', name, detail === undefined ? '' : '— ' + detail);
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

async function openSubscription(page) {
  await page.goto(`${BASE}/#/user-space/subscriptions`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForSelector('.apple-pricing.v2 .plan-card', { timeout: 20000 });
}

/* 等首帧扇形变换落定：挂载前卡片叠在同一处，提前读会量到中间态 */
async function waitFanPainted(page) {
  await page
    .waitForFunction(
      () => {
        const c = document.querySelector('.apple-pricing.v2 .fan-card');
        return !!c && /rotate\(/.test(c.style.transform || '');
      },
      null,
      { timeout: 10000 },
    )
    .catch(() => {});
  await page.waitForTimeout(200);
}

async function readCards(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.apple-pricing.v2 .plan-card')].map((card) => ({
      name: card.querySelector('.plan-head h2')?.textContent?.trim(),
      features: [...card.querySelectorAll('.benefits li')].map((li) =>
        li.textContent.replace(/\s+/g, ' ').trim(),
      ),
    })),
  );
}

async function pinGeo(page) {
  return page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    return {
      y: pin.getBoundingClientRect().top + window.scrollY,
      span: pin.offsetHeight - window.innerHeight,
      height: pin.offsetHeight,
    };
  });
}

async function fanState(page) {
  return page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    const stage = document.querySelector('.apple-pricing.v2 .fan-stage');
    const cards = [...stage.querySelectorAll('.plan-card')];
    const sr = stage.getBoundingClientRect();
    const cx = sr.left + sr.width / 2;
    return {
      static: pin.classList.contains('is-static'),
      count: cards.length,
      active: cards.filter((c) => c.classList.contains('is-active')),
      activeName: cards
        .find((c) => c.classList.contains('is-active'))
        ?.querySelector('.plan-head h2')
        ?.textContent?.trim(),
      offsetOfActive: (() => {
        const one = cards.find((c) => c.classList.contains('is-active'));
        if (!one) return null;
        const r = one.getBoundingClientRect();
        return Math.round(r.left + r.width / 2 - cx);
      })(),
      pinScreens: Math.round((pin.offsetHeight / window.innerHeight) * 100) / 100,
    };
  });
}

/* ===== 桌面场景 1440×1000 ===== */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await openSubscription(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await waitFanPainted(page);

  const cards = await readCards(page);
  check(
    'A1 卡片为四档常显（Standard/Pro/Max/Ultra）',
    JSON.stringify(cards.map((c) => c.name)) ===
      JSON.stringify(['Standard', 'Pro', 'Max', 'Ultra']),
    cards.map((c) => c.name).join('/'),
  );

  const fan = await fanState(page);
  check(
    'A1b 扇形舞台：四卡存在、恰一张居中 is-active、钉住高度 ≥ 2.5 屏',
    fan.count === 4 &&
      fan.active.length === 1 &&
      Math.abs(fan.offsetOfActive) <= 8 &&
      fan.pinScreens >= 2.5,
    `卡数=${fan.count} active=${fan.active.length} 偏移=${fan.offsetOfActive} 高度=${fan.pinScreens}屏`,
  );

  // A2：四档卡片权益统一顺序（生日礼 → Bolek 调用额度 → 图片 → Cloud+ → 昵称 → 保底）。
  // 2026-12-16 起联网搜索次数不再单列（并入「更多 Bolek 调用额度 … · 超额积分 N 折」）；
  // Standard 无生日礼/昵称 ⇒ 4 项；付费档 6 项。摄影集权益已整体退场。
  const expectCards = {
    Standard: [
      '每日体验额度 · 超出按积分',
      '单帖 6 张 · 每日 6 张',
      'Cloud+ 500 MB',
      '可参与抽奖（不计保底）',
    ],
    Pro: [
      '生日礼 · 吉祥物',
      '更多 Bolek 调用额度 1× · 超额积分 9 折',
      '单帖 8 张 · 每日 16 张',
      'Cloud+ 1.5 GB',
      '淡蓝昵称',
      '连续 18 场未中奖可兑保底礼',
    ],
    Max: [
      '生日礼 · BOH 礼品券',
      '更多 Bolek 调用额度 3× · 超额积分 8.5 折',
      '单帖 12 张 · 每日 32 张',
      'Cloud+ 3 GB',
      '金色昵称',
      '连续 12 场未中奖可兑保底礼',
    ],
    Ultra: [
      '生日礼 · 星巴克咖啡券',
      '更多 Bolek 调用额度 6× · 超额积分 8 折',
      '单帖 18 张 · 每日 64 张',
      'Cloud+ 6 GB',
      '彩虹昵称',
      '连续 8 场未中奖可兑保底礼',
    ],
  };
  for (const [tier, expected] of Object.entries(expectCards)) {
    const card = cards.find((c) => c.name === tier);
    check(
      `A2 ${tier} 卡片权益顺序与数值（生日礼→AI→图片→云盘→昵称→保底）`,
      !!card && JSON.stringify(card.features) === JSON.stringify(expected),
      card ? card.features.join(' | ') : '未找到卡片',
    );
  }

  // B：删页守卫 —— 营销区块与对比表必须已下线，问答保留且可展开
  const pageBones = await page.evaluate(() => ({
    removed: !!document.querySelector(
      '.apple-pricing.v2 .hero, .apple-pricing.v2 .intro, .apple-pricing.v2 .comparison, .apple-pricing.v2 .closing, .apple-pricing.v2 .table-scroll',
    ),
    faqCount: document.querySelectorAll('.apple-pricing.v2 .faq-card').length,
    faqTitle: document.querySelector('.apple-pricing.v2 #faq-title')?.textContent?.trim() || '',
  }));
  check(
    'B1 页面只保留卡片与问答：hero/权益总览/对比表/收尾 CTA 均已下线',
    !pageBones.removed,
    pageBones.removed ? '仍能匹配到已删区块' : '干净',
  );
  check(
    'B2 问答区保留（常见问题 + 5 条）',
    pageBones.faqTitle === '常见问题' && pageBones.faqCount >= 5,
    `title=${pageBones.faqTitle} items=${pageBones.faqCount}`,
  );

  // W：档位水印（2026-12-20）—— 去圆点、卡面去色（含 Pro 蓝框），右上角水印按档位递进
  const wm = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.apple-pricing.v2 .fan-card')];
    const pseudo = (card) => {
      const s = getComputedStyle(card, '::after');
      return {
        content: s.content,
        fontSize: parseFloat(s.fontSize) || 0,
        top: s.top,
        right: s.right,
        bg: s.backgroundImage,
        bgClip: s.backgroundClip || s.webkitBackgroundClip || '',
        color: s.color,
        opacity: parseFloat(s.opacity) || 1,
      };
    };
    const pro = cards.find((c) => c.dataset.tier === 'pro');
    return {
      dots: document.querySelectorAll('.apple-pricing.v2 .fan-card .tier-dot').length,
      featuredClasses: document.querySelectorAll(
        '.apple-pricing.v2 .fan-card.is-featured, .apple-pricing.v2 .fan-card.featured',
      ).length,
      proBorder: pro ? getComputedStyle(pro).borderColor : '',
      tiers: cards.map((c) => ({ code: c.dataset.tier, ...pseudo(c) })),
    };
  });
  const wmOf = Object.fromEntries(wm.tiers.map((t) => [t.code, t]));
  check(
    'W1 档位水印：圆点已删；free 无水印，pro→max→ultra 右上角出血水印逐档变大',
    wm.dots === 0 &&
      wmOf.free?.content === 'none' &&
      wmOf.pro?.content === '"PRO"' &&
      wmOf.max?.content === '"MAX"' &&
      wmOf.ultra?.content === '"ULTRA"' &&
      wmOf.pro?.fontSize < wmOf.max?.fontSize &&
      wmOf.max?.fontSize < wmOf.ultra?.fontSize &&
      [wmOf.pro, wmOf.max, wmOf.ultra].every(
        (t) => t && parseFloat(t.top) < 0 && parseFloat(t.right) < 0,
      ),
    wm.tiers.map((t) => `${t.code}:${t.content}@${t.fontSize}px`).join(' '),
  );
  check(
    'W2 卡面去色：Pro 无蓝框/推荐档类；水印分色 —— Pro 墨色实心、Max 淡金渐变、Ultra 淡彩渐变',
    wm.featuredClasses === 0 &&
      !wm.proBorder.includes('113') &&
      wmOf.pro?.bg === 'none' &&
      wmOf.max?.bg.includes('linear-gradient') &&
      wmOf.max?.bg.includes('217') &&
      wmOf.max?.bgClip === 'text' &&
      wmOf.max?.color === 'rgba(0, 0, 0, 0)' &&
      wmOf.ultra?.bg.includes('linear-gradient') &&
      wmOf.ultra?.bgClip === 'text' &&
      wmOf.ultra?.color === 'rgba(0, 0, 0, 0)' &&
      wmOf.ultra.opacity <= 0.3,
    `featured=${wm.featuredClasses} proBorder=${wm.proBorder} ultraOpacity=${wmOf.ultra?.opacity} clip=${wmOf.max?.bgClip}/${wmOf.ultra?.bgClip} color=${wmOf.max?.color}/${wmOf.ultra?.color}`,
  );

  // F：滚动翻页（四卡三档位：中点 = Max，终点 = Ultra）
  const geo = await pinGeo(page);
  /* 采样点取 55%：50% 恰好是 Pro/Max 的张角等距分界（f=1.5），
     卡在边界上会读到 Pro —— 那是探针选点问题，不是翻页失效。 */
  await page.evaluate(({ y, span }) => window.scrollTo(0, y + span * 0.55), geo);
  await page.waitForTimeout(1000);
  const mid = await fanState(page);
  check(
    'F1 滚动过半（55%）：主卡切换为 Max',
    mid.active.length === 1 && mid.activeName === 'Max',
    `主卡=${mid.activeName}`,
  );
  /* F1b 滑动吸附（2026-12-20 用户报「卡片切换没有滑动吸附」）：停在翻页段半程附近
     （1.2×vh ⇒ f≈1.64，夹在 Pro/Max 之间，不是整数张）时，连续映射会让「主卡」仍斜在
     半路上（Max 中轴偏移 ≈ sin(3.27°)×--fan-r ≈ 43px）；吸附到整数张后必须落回
     Max 且居中（偏移 ≤8px）。不取恰好 1.1×vh（f=1.5 整）—— 浮点取整边界会抖。 */
  const snapScroll = await page.evaluate(
    ({ y }) => {
      const delta = window.innerHeight * 1.2;
      window.scrollTo(0, y + delta);
      return delta;
    },
    { y: geo.y },
  );
  await page.waitForTimeout(1000);
  const between = await fanState(page);
  check(
    'F1b 吸附：停在两张卡之间（1.2×vh）时主卡吸附回整张 Max 且居中（偏移 ≤8px）',
    between.active.length === 1 &&
      between.activeName === 'Max' &&
      Math.abs(between.offsetOfActive) <= 8,
    `scroll=+${Math.round(snapScroll)}px 主卡=${between.activeName} active=${between.active.length} 偏移=${between.offsetOfActive}`,
  );
  await page.evaluate(({ y, span }) => window.scrollTo(0, y + span), geo);
  await page.waitForTimeout(1000);
  const end = await fanState(page);
  check('F2 滚动到翻页区终点：主卡为 Ultra', end.activeName === 'Ultra', `主卡=${end.activeName}`);
  await page.screenshot({ path: `${OUT}/desktop-fan-end.png` });

  // H：来回滚动不上下抖 —— pin 几何冻结成内联像素、overflow-anchor 关闭、回到起点后卡归位
  const h = await page.evaluate(({ y }) => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    const span = pin.offsetHeight - window.innerHeight;
    window.scrollTo(0, y + span * 0.35);
    return {
      inlineHeight: pin.style.height,
      anchor: getComputedStyle(pin).overflowAnchor,
      heightBefore: pin.offsetHeight,
    };
  }, geo);
  await page.waitForTimeout(400);
  const heightAfterScroll = await page.evaluate(
    () => document.querySelector('.apple-pricing.v2 .fan-pin').offsetHeight,
  );
  check(
    'H1 钉住几何冻结：高度为内联像素且滚动前后不变、overflow-anchor 关闭',
    /px$/.test(h.inlineHeight) && h.anchor === 'none' && h.heightBefore === heightAfterScroll,
    `inline=${h.inlineHeight} anchor=${h.anchor} ${h.heightBefore}→${heightAfterScroll}`,
  );
  await page.evaluate(({ y }) => window.scrollTo(0, y), geo);
  await page.waitForTimeout(1000);
  const backHome = await fanState(page);
  check(
    'H2 来回滚动回到起点：主卡回到 Standard 且居中（无残留漂移）',
    backHome.active.length === 1 &&
      backHome.activeName === 'Standard' &&
      Math.abs(backHome.offsetOfActive) <= 8,
    `主卡=${backHome.activeName} 偏移=${backHome.offsetOfActive}`,
  );

  /* H3：模拟移动端地址栏收起（视口高度 −80px）——钉住几何已在像素层冻结，
     不得因 innerHeight 变化重排 pin / 改变主卡位置（用户口径「来回切换页面不上下抖」）。 */
  await page.evaluate(({ y }) => window.scrollTo(0, y + 600), geo);
  await page.waitForTimeout(700);
  const stableBefore = await page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    const one = document.querySelector('.apple-pricing.v2 .fan-card.is-active');
    return { h: pin.offsetHeight, top: Math.round(one.getBoundingClientRect().top) };
  });
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.waitForTimeout(500);
  const stableAfter = await page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    const one = document.querySelector('.apple-pricing.v2 .fan-card.is-active');
    return { h: pin.offsetHeight, top: Math.round(one.getBoundingClientRect().top) };
  });
  check(
    'H3 视口高度 −80px（模拟地址栏）：钉住高度与主卡位置不漂移',
    stableAfter.h === stableBefore.h && Math.abs(stableAfter.top - stableBefore.top) <= 2,
    `高度 ${stableBefore.h}→${stableAfter.h} 主卡top ${stableBefore.top}→${stableAfter.top}`,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForTimeout(400);

  /* H4：钉住零抖动 —— 原生 position: sticky 应在滚动发生的同一帧就把卡组钉在视口顶部。
     旧实现（paintFan 每帧写 translate3d 模拟 sticky）会落后原生滚动一帧：在同一同步任务里
     连续 scrollTo + getBoundingClientRect（scroll 事件尚未派发、transform 未更新）会读到
     0～−N*Δscroll 的负滞后，跨度随滚动量线性放大。原生 sticky 则恒为 0（±1px）。
     反证：把 .fan-sticky 改回 position:relative + paintFan 写 translate3d → 本断言必红。 */
  const jitter = await page.evaluate(({ y, span }) => {
    const sticky = document.querySelector('.apple-pricing.v2 .fan-sticky');
    let min = Infinity;
    let max = -Infinity;
    for (let k = 1; k <= 24; k += 1) {
      window.scrollTo(0, y + span * (0.08 + (0.84 * k) / 24));
      const top = sticky.getBoundingClientRect().top;
      if (top < min) min = top;
      if (top > max) max = top;
    }
    return {
      min: Math.round(min * 100) / 100,
      max: Math.round(max * 100) / 100,
      span: Math.round((max - min) * 100) / 100,
    };
  }, geo);
  check(
    'H4 钉住零抖动：翻页区滚动时卡组顶部恒定（原生 sticky，跨度 ≤1px）',
    jitter.span <= 1,
    `top ${jitter.min}~${jitter.max}（跨度 ${jitter.span}px）`,
  );

  // D：月付 / 年付切换（对比表已删，改读 Pro 卡面价格）
  const readProPrice = () =>
    page.evaluate(() => {
      const card = [...document.querySelectorAll('.apple-pricing.v2 .fan-card')].find(
        (c) => c.querySelector('.plan-head h2')?.textContent?.trim() === 'Pro',
      );
      return {
        num: card?.querySelector('.price-num')?.textContent?.trim() || '',
        per: card?.querySelector('.price-per')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      };
    });
  await page.click('.apple-pricing.v2 .billing-toggle');
  await page.waitForTimeout(1200);
  const yearly = await readProPrice();
  check(
    'D1 切年付：Pro 卡面 150 积分 / 年',
    yearly.num === '150' && yearly.per.includes('年'),
    `${yearly.num} ${yearly.per}`,
  );
  await page.screenshot({ path: `${OUT}/desktop-yearly.png` });
  await page.click('.apple-pricing.v2 .billing-toggle');
  await page.waitForTimeout(1200);
  const monthly = await readProPrice();
  check(
    'D2 切回月付：Pro 卡面 15 积分 / 月',
    monthly.num === '15' && monthly.per.includes('月'),
    `${monthly.num} ${monthly.per}`,
  );
  await page.screenshot({ path: `${OUT}/desktop-monthly.png` });

  // Q：问答区 3D 竖向翻牌（钉住滚动、一次一张、上下滑切换上一/下一问）
  const faqGeo = await page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .faq-pin');
    return {
      y: pin.getBoundingClientRect().top + window.scrollY,
      span: pin.offsetHeight - window.innerHeight,
    };
  });
  const faqStart = await page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .faq-pin');
    return {
      static: pin.classList.contains('is-static'),
      count: document.querySelectorAll('.apple-pricing.v2 .faq-card').length,
      active: document.querySelectorAll('.apple-pricing.v2 .faq-card.is-active').length,
      pinScreens: Math.round((pin.offsetHeight / window.innerHeight) * 100) / 100,
    };
  });
  check(
    'Q1 问答：3D 翻牌生效（非静态、5 卡、恰一张主卡、钉住 ≥2.5 屏）',
    !faqStart.static && faqStart.count === 5 && faqStart.active === 1 && faqStart.pinScreens >= 2.5,
    `static=${faqStart.static} 卡数=${faqStart.count} active=${faqStart.active} 高度=${faqStart.pinScreens}屏`,
  );
  await page.evaluate(({ y, span }) => window.scrollTo(0, y + span * 0.55), faqGeo);
  await page.waitForTimeout(1000);
  const faqMid = await page.evaluate(() => {
    const one = document.querySelector('.apple-pricing.v2 .faq-card.is-active');
    return { q: one?.querySelector('.faq-q')?.textContent?.trim() || '' };
  });
  check(
    'Q2 问答滚动过半（55%）：主卡切到第 3 问（会员权益有效期多久？）',
    faqMid.q.includes('会员权益有效期多久'),
    `主问=${faqMid.q}`,
  );
  const faqJitter = await page.evaluate(({ y, span }) => {
    const sticky = document.querySelector('.apple-pricing.v2 .faq-sticky');
    let min = Infinity;
    let max = -Infinity;
    for (let k = 1; k <= 24; k += 1) {
      window.scrollTo(0, y + span * (0.08 + (0.84 * k) / 24));
      const top = sticky.getBoundingClientRect().top;
      if (top < min) min = top;
      if (top > max) max = top;
    }
    return {
      min: Math.round(min * 100) / 100,
      max: Math.round(max * 100) / 100,
      span: Math.round((max - min) * 100) / 100,
    };
  }, faqGeo);
  check(
    'Q3 问答钉住零抖动：翻牌区滚动时卡组顶部恒定（跨度 ≤1px）',
    faqJitter.span <= 1,
    `top ${faqJitter.min}~${faqJitter.max}（跨度 ${faqJitter.span}px）`,
  );
  await page.screenshot({ path: `${OUT}/desktop-faq-mid.png` });
  await context.close();
}

/* ===== 竖屏 390×844：与横屏同一套扇形翻页（用户口径）===== */
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await openSubscription(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await waitFanPainted(page);
  const geo = await pinGeo(page);
  await page.evaluate(({ y }) => window.scrollTo(0, y), geo);
  await page.waitForTimeout(500);

  const fanState0 = await fanState(page);
  const overflowX = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
  );
  const fits = await page.evaluate(() => {
    const one = document.querySelector('.apple-pricing.v2 .fan-card.is-active');
    if (!one) return null;
    const r = one.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight };
  });
  check(
    'E1 竖屏：扇形翻页生效（非静态、四卡、恰一张主卡、钉住 ≥2.5 屏）',
    !fanState0.static &&
      fanState0.count === 4 &&
      fanState0.active.length === 1 &&
      fanState0.pinScreens >= 2.5,
    `static=${fanState0.static} 卡数=${fanState0.count} 高度=${fanState0.pinScreens}屏`,
  );
  check(
    'E2 竖屏：主卡完整落在视口内（不裁切）',
    !!fits && fits.top >= 0 && fits.bottom <= fits.vh,
    fits ? `top=${fits.top} bottom=${fits.bottom} vh=${fits.vh}` : '未找到主卡',
  );
  check('E3 竖屏：页面无横向溢出', !overflowX);
  await page.screenshot({ path: `${OUT}/mobile-fan-start.png` });

  await page.evaluate(({ y, span }) => window.scrollTo(0, y + span * 0.55), geo);
  await page.waitForTimeout(1000);
  const midPortrait = await fanState(page);
  check(
    'E4 竖屏滚动过半（55%）：主卡切换为 Max（与横屏同一套翻页）',
    midPortrait.active.length === 1 && midPortrait.activeName === 'Max',
    `主卡=${midPortrait.activeName}`,
  );
  await page.screenshot({ path: `${OUT}/mobile-fan-mid.png` });
  await context.close();
}

/* ===== 横屏兼容：平板横屏钉住翻页；手机横屏因过矮退化单列 ===== */
{
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await context.newPage();
  await openSubscription(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  const tablet = await page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    return {
      pinned: !!pin && !pin.classList.contains('is-static'),
      active: document.querySelectorAll('.apple-pricing.v2 .fan-card.is-active').length,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    };
  });
  check(
    'G1 平板横屏 1024×768：钉住翻页生效（非静态、恰一张主卡）',
    tablet.pinned && tablet.active === 1,
    JSON.stringify(tablet),
  );
  check('G2 平板横屏：无横向溢出', !tablet.overflowX);
  await context.close();
}
{
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await openSubscription(page);
  await page.waitForTimeout(500);
  const phone = await page.evaluate(() => {
    const pin = document.querySelector('.apple-pricing.v2 .fan-pin');
    const cards = [...document.querySelectorAll('.apple-pricing.v2 .plan-card')];
    return {
      stat: !!pin && pin.classList.contains('is-static'),
      singleColumn:
        cards.length > 1 &&
        Math.abs(cards[1].offsetTop - cards[0].offsetTop) > (cards[0]?.offsetHeight || 0) / 2,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    };
  });
  check(
    'G3 手机横屏 844×390：视口过矮（<560px）退化为单列静态（不裁切卡片）',
    phone.stat && phone.singleColumn,
    JSON.stringify(phone),
  );
  check('G4 手机横屏：无横向溢出', !phone.overflowX);
  await context.close();
}

/* ===== 内嵌宿主：资产页展开方案后走同一座 React 玻璃岛（2026-12-11） ===== */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/#/forum`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1600);
  await page.evaluate(() => {
    const app = document.querySelector('#app')?.__vue_app__;
    const auth = app?.config?.globalProperties?.$pinia?.state?.value?.auth;
    if (auth) {
      auth.isLoggedIn = true;
      auth.isInitialized = true;
      if (auth.userInfo) {
        auth.userInfo.id = '00000000-0000-4000-8000-000000000001';
        auth.userInfo.username = '探针用户';
      }
    }
    window.location.hash = '#/user-space?tab=assets';
  });
  await page.waitForTimeout(2400);
  await page
    .locator('button', { hasText: /选择方案|更改方案/ })
    .first()
    .click()
    .catch(() => {});
  await page.waitForSelector('.ah-plans .fan-card', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2600);
  const embedded = await page.evaluate(() => {
    const sec = document.querySelector('.ah-plans');
    const cards = sec ? [...sec.querySelectorAll('.fan-card')] : [];
    return {
      hasSection: !!sec,
      cards: cards.length,
      island: !!sec?.querySelector('.sub-fan-pin'),
      vueFallback: !!sec?.querySelector('.fan-pin:not(.sub-fan-pin)'),
      glassCtas: sec?.querySelectorAll('.sub-pay-glass[data-glass-host]').length || 0,
      overflowX: sec ? sec.scrollWidth > sec.clientWidth + 2 : true,
    };
  });
  check('H1 资产页展开方案后出现 .ah-plans 区块', embedded.hasSection);
  check('H2 内嵌宿主渲染四张卡', embedded.cards === 4, `cards=${embedded.cards}`);
  check(
    'H3 内嵌宿主走 React 岛（sub-fan-pin，而非 Vue 兜底）',
    embedded.island && !embedded.vueFallback,
    `island=${embedded.island} vueFallback=${embedded.vueFallback}`,
  );
  check(
    'H4 内嵌宿主有官方玻璃 CTA（data-glass-host）',
    embedded.glassCtas >= 1,
    `glass=${embedded.glassCtas}`,
  );
  check('H5 内嵌方案区无横向溢出', !embedded.overflowX);
  await page.screenshot({ path: `${OUT}/embedded-fan.png` });
  await context.close();
}

await browser.close();
console.log(`\n===== ${pass} pass / ${fail} fail =====`);
process.exit(fail > 0 ? 1 : 0);
