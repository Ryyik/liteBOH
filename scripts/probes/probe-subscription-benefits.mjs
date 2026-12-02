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
//   · 「来回切换卡片页面不上下抖」—— 钉住几何冻结成像素（H1）、paintFan 写
//     overflow-anchor:none（H2 来回滚动后卡片必须回到居中且 pin 高度不变）。
//
// 反证（改实现后必须仍能红）：
//   · paintFan 的 f 恒置 0 → F1 / E4 必红；
//   · resolveFanStatic 恢复 `max-width:900px` 降级 → E1 必红；
//   · 去掉 syncFanMetrics 的 inline height → H1 必红；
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

  // A2：四档卡片五项统一顺序（AI → 云盘 → 摄影集 → 昵称 → 保底）。
  // Standard 的 AI 行走「按积分计费」分支（倍率 1 不打印额度/折数），无昵称行 ⇒ 4 项。
  const expectCards = {
    Standard: [
      'AI 对话按积分计费 · 注册送体验积分',
      'Cloud+ 150 张',
      '摄影集 1 本 · 单集 12 张',
      '可参与抽奖（不计保底）',
    ],
    Pro: [
      'BOH AI 额度 100% · 积分 0.9 折',
      'Cloud+ 450 张',
      '摄影集 5 本 · 单集 40 张',
      '银色昵称',
      '连续 18 场未中奖可兑保底礼',
    ],
    Max: [
      'BOH AI 额度 250% · 积分 0.85 折',
      'Cloud+ 900 张',
      '摄影集 10 本 · 单集 60 张',
      '金色昵称',
      '连续 12 场未中奖可兑保底礼',
    ],
    Ultra: [
      'BOH AI 额度 500% · 积分 0.8 折',
      'Cloud+ 1200 张',
      '摄影集 不限 · 单集 不限',
      '彩虹昵称',
      '连续 8 场未中奖可兑保底礼',
    ],
  };
  for (const [tier, expected] of Object.entries(expectCards)) {
    const card = cards.find((c) => c.name === tier);
    check(
      `A2 ${tier} 卡片权益顺序与数值（AI→云盘→摄影集→昵称→保底）`,
      !!card && JSON.stringify(card.features) === JSON.stringify(expected),
      card ? card.features.join(' | ') : '未找到卡片',
    );
  }

  // B：删页守卫 —— 营销区块与对比表必须已下线，问答保留且可展开
  const pageBones = await page.evaluate(() => ({
    removed: !!document.querySelector(
      '.apple-pricing.v2 .hero, .apple-pricing.v2 .intro, .apple-pricing.v2 .comparison, .apple-pricing.v2 .closing, .apple-pricing.v2 .table-scroll',
    ),
    faqCount: document.querySelectorAll('.apple-pricing.v2 .faq-item').length,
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
  await page.click('.apple-pricing.v2 .seg-btn:has-text("单年")');
  await page.waitForTimeout(1200);
  const yearly = await readProPrice();
  check(
    'D1 切年付：Pro 卡面 150 积分 / 年',
    yearly.num === '150' && yearly.per.includes('年'),
    `${yearly.num} ${yearly.per}`,
  );
  await page.screenshot({ path: `${OUT}/desktop-yearly.png` });
  await page.click('.apple-pricing.v2 .seg-btn:has-text("单月")');
  await page.waitForTimeout(1200);
  const monthly = await readProPrice();
  check(
    'D2 切回月付：Pro 卡面 15 积分 / 月',
    monthly.num === '15' && monthly.per.includes('月'),
    `${monthly.num} ${monthly.per}`,
  );
  await page.screenshot({ path: `${OUT}/desktop-monthly.png` });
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

await browser.close();
console.log(`\n===== ${pass} pass / ${fail} fail =====`);
process.exit(fail > 0 ? 1 : 0);
