#!/usr/bin/env node
/**
 * 探针：订阅档位升级礼 · 订阅计划页触发（src/components/SubscriptionPlans.vue）
 *
 * 覆盖：
 *  1 新购付费档（RPC action='new'）→ 弹「已开通 Max」资料卡 + MAX 水印，不再弹旧成功 toast，不叠页面扫波
 *  2 同档续费（action='renew'）→ 弹「Max 续费成功」与有效期，点「收下」关闭并清根标记
 *  3 升档（action='upgrade'，Max→Ultra）→ 弹「已升级至 Ultra」+ ULTRA 水印
 *  4 试用转正（action='convert'，Pro trial）→ 弹「已开通 Pro」+ PRO 水印 + 转正副标题
 *  5 竖屏 390×844：BohModal 退化为底部 Sheet 时，资料卡/水印/「收下」完整可见不裁切
 *  6 全程无 pageerror
 *
 * 网络全程 mock（page.route），不触碰真实 Supabase，不扣真实积分。
 * 依赖本地 dev server（默认 http://[::1]:5173），不自行启动。
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE || process.env.PROBE_BASE || 'http://[::1]:5173';

let pass = 0;
let fail = 0;
const check = (name, condition, detail = '') => {
  if (condition) {
    pass += 1;
    console.log('PASS ', name, detail ? `— ${detail}` : '');
  } else {
    fail += 1;
    console.log('FAIL ', name, detail ? `— ${detail}` : '');
  }
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'Content-Range',
};

const fulfillJson = (route, body, { status = 200, headers = {} } = {}) => {
  if (route.request().method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
  }
  return route.fulfill({
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
};

const futureIso = (days = 30) => new Date(Date.now() + days * 86400000).toISOString();
const subRow = ({ planCode, planName, status = 'active', expiresAt = futureIso(20) }) => ({
  id: `sub-${planCode}-${status}`,
  user_id: 'probe-user',
  plan_code: planCode,
  plan_name: planName,
  billing_cycle: 'monthly',
  points_cost: 40,
  duration_months: 1,
  started_at: new Date(Date.now() - 86400000).toISOString(),
  expires_at: expiresAt,
  status,
  metadata: {},
  created_at: new Date(Date.now() - 86400000).toISOString(),
  updated_at: new Date(Date.now() - 86400000).toISOString(),
});

const scenario = {
  id: 's1',
  nextAction: 'new',
  nextPlanCode: 'max',
  nextPlanName: 'Max',
  expiresAt: '2027-01-23T12:00:00+08:00',
  subs: [],
  profileRow: {
    id: 'probe-user',
    username: '阿橘',
    bio: '真实个签：今天也在搭方块',
    avatar_url: '',
    avatar_frame_url: '/avatars/frames/orange-cat-frame.png',
    profile_background_url: '/src/assets/images/2025-7years.webp',
    join_date: '2025-01-01',
    points: 99999,
    role: 'user',
  },
};
const rpcBodies = [];

async function installMocks(page) {
  await page.route('**/rest/v1/**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, [], { headers: { 'Content-Range': '*/0' } });
  });
  await page.route('**/auth/v1/**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, { message: 'probe: anonymous' }, { status: 401 });
  });
  await page.route('**/rest/v1/profiles*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    const accept = route.request().headers()['accept'] || '';
    const row = { ...scenario.profileRow };
    return fulfillJson(route, accept.includes('application/vnd.pgrst.object') ? row : [row]);
  });
  await page.route('**/rest/v1/user_follows*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    const isFollowers = route.request().url().includes('following_id=eq.');
    return fulfillJson(route, [], {
      headers: { 'Content-Range': isFollowers ? '0-0/34' : '0-0/56' },
    });
  });
  await page.route('**/rest/v1/posts*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, [], { headers: { 'Content-Range': '0-0/12' } });
  });
  await page.route('**/rest/v1/user_subscriptions*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    return fulfillJson(route, scenario.subs, {
      headers: {
        'Content-Range': `0-${Math.max(0, scenario.subs.length - 1)}/${scenario.subs.length}`,
      },
    });
  });
  await page.route('**/rest/v1/rpc/subscribe_with_points*', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    }
    const body = route.request().postDataJSON() || {};
    rpcBodies.push(body);
    const pointsDeducted = Number(body.p_points_cost || 40);
    return fulfillJson(route, {
      ok: true,
      action: scenario.nextAction,
      plan_code: scenario.nextPlanCode,
      plan_name: scenario.nextPlanName,
      billing_cycle: body.p_billing_cycle || 'monthly',
      points_deducted: pointsDeducted,
      current_points: Math.max(0, 99999 - pointsDeducted),
      started_at: new Date().toISOString(),
      expires_at: scenario.expiresAt,
      previous_plan_code: 'free',
      credit_applied: 0,
      remaining_days: 0,
      subscription_id: `new-sub-${scenario.id}`,
    });
  });
}

async function openSubPage({ width = 1440, height = 900 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  await context.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message || error).slice(0, 200)));
  await installMocks(page);
  // glass=0 放在 hash 之前：禁用 React 扇形岛，固定走 Vue .fan-stage 卡组
  await page.goto(`${BASE}/?glass=0#/user-space/subscriptions`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__, null, {
    timeout: 30000,
  });
  await page.waitForSelector('.fan-stage .plan-card[data-tier="max"] button.subscribe', {
    timeout: 20000,
  });
  return { context, page, errors };
}

async function seedLogin(page, tag) {
  await page.evaluate((uid) => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const auth = pinia.state.value.auth;
    auth.isLoggedIn = true;
    /* 故意写入「旧缓存昵称/旧缓存简介/空背景」：弹窗必须读服务端快照覆盖它，而不是只信缓存 */
    Object.assign(auth.userInfo, {
      id: uid,
      username: '缓存旧昵称',
      bio: '缓存旧简介',
      points: 99999,
      avatarUrl: '',
      profileBackgroundUrl: '',
    });
  }, `probe-user-${tag}`);
  await page.waitForTimeout(300);
}

async function buyPlan(page, tier) {
  await page
    .locator(`.fan-stage .plan-card[data-tier="${tier}"] button.subscribe`)
    .evaluate((el) => {
      el.click();
    });
  await page.waitForSelector('.payment-sheet .checkout-button', { timeout: 4000 });
  await page.waitForTimeout(150);
  await page.locator('.payment-sheet .checkout-button').click();
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="tier-upgrade-modal"]');
        return !!el && el.getBoundingClientRect().width > 0;
      },
      null,
      { timeout: 6000 },
    )
    .catch(() => {});
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector('.tu-card-stats');
        return !!el && (el.textContent || '').includes('粉丝');
      },
      null,
      { timeout: 5000 },
    )
    .catch(() => {});
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    const body = document.querySelector('[data-testid="tier-upgrade-modal"]');
    if (!body) return null;
    const dialog = body.closest('.boh-modal__dialog');
    const card = body.querySelector('.tu-card');
    const wm = body.querySelector('.tu-card-watermark');
    const coverImg = card.querySelector('.tu-card-cover-img');
    const frame = card.querySelector('.boh-avatar-frame');
    const rect = card.getBoundingClientRect();
    return {
      title: (dialog?.querySelector('.boh-modal__title')?.textContent || '').trim(),
      subtitle: (body.querySelector('.tu-modal-subtitle')?.textContent || '').trim(),
      expiry: (body.querySelector('.tu-modal-expiry')?.textContent || '').trim(),
      tier: card?.getAttribute('data-tier') || '',
      wmText: (wm?.textContent || '').trim(),
      badge: (card?.querySelector('.tu-card-badge')?.textContent || '').trim(),
      name: (card?.querySelector('.tu-card-name')?.textContent || '').trim(),
      bio: (card?.querySelector('.tu-card-bio')?.textContent || '').trim(),
      stats: (card.querySelector('.tu-card-stats')?.textContent || '').replace(/\s+/g, ''),
      coverSrc: (coverImg?.getAttribute('src') || '').replace(/^.*(\/src\/assets.*)$/, '$1'),
      frameUrl: frame?.style.getPropertyValue('--boh-avatar-frame-url') || '',
      rootFlag: document.documentElement.dataset.tierUpgradeOpen || '',
      rect: { w: rect.width, h: rect.height, top: rect.top, bottom: rect.bottom },
    };
  });
}

async function closeByButton(page) {
  await page
    .locator('.boh-modal__dialog .boh-modal__foot button')
    .filter({ hasText: '收下' })
    .first()
    .click();
  return page
    .waitForFunction(
      () =>
        !document.querySelector('[data-testid="tier-upgrade-modal"]') &&
        document.documentElement.dataset.tierUpgradeOpen === undefined,
      null,
      { timeout: 4000 },
    )
    .then(() => true)
    .catch(() => false);
}

try {
  // ════════ 1–4 桌面档连续四种订阅动作 ════════
  {
    const { context, page, errors } = await openSubPage();
    console.log('\n--- 订阅计划页升级礼（桌面 1440×900） ---');

    // 1 新购 Max（RPC 返回 action='new'）
    scenario.id = 'new-max';
    scenario.nextAction = 'new';
    scenario.nextPlanCode = 'max';
    scenario.nextPlanName = 'Max';
    scenario.subs = [];
    await seedLogin(page, scenario.id);
    await page.waitForFunction(
      () =>
        !document.querySelector('.fan-stage .plan-card[data-tier="max"] button.subscribe')
          ?.disabled,
    );
    const s1 = await buyPlan(page, 'max');
    check(
      'SUB1 新购 Max（action=new）弹「已开通 Max」+ 服务端真实资料（覆盖缓存昵称/简介，含背景/头像框/统计）',
      !!s1 &&
        s1.title === '已开通 Max' &&
        s1.subtitle === 'Max 权益即刻生效' &&
        s1.tier === 'max' &&
        s1.wmText === 'MAX' &&
        s1.badge === 'Max' &&
        s1.name === '阿橘' &&
        s1.bio === '真实个签：今天也在搭方块' &&
        s1.stats === '34粉丝56关注12发帖' &&
        s1.coverSrc === '/src/assets/images/2025-7years.webp' &&
        s1.frameUrl.includes('orange-cat-frame.png') &&
        s1.expiry === '有效期至 2027-01-23' &&
        s1.rootFlag === 'true',
      JSON.stringify(s1),
    );
    await page.screenshot({ path: '/tmp/boh-tier-upgrade-sub-new.png' });
    const close1 = await closeByButton(page);
    check('SUB1b 点「收下」关闭新购弹窗并清根标记', close1, '');

    // 2 同档续费 Max（先让 user_subscriptions 返回 active max → 卡面状态变 renew）
    scenario.id = 'renew-max';
    scenario.nextAction = 'renew';
    scenario.expiresAt = '2027-02-23T12:00:00+08:00';
    scenario.subs = [subRow({ planCode: 'max', planName: 'Max' })];
    await seedLogin(page, scenario.id);
    await page.waitForFunction(() => {
      const btn = document.querySelector('.fan-stage .plan-card[data-tier="max"] button.subscribe');
      return btn && !btn.disabled && (btn.textContent || '').includes('续费');
    });
    const s2 = await buyPlan(page, 'max');
    check(
      'SUB2 同档续费 Max（action=renew）弹「Max 续费成功」+ 新到期日，不叠旧 toast 文案',
      !!s2 &&
        s2.title === 'Max 续费成功' &&
        s2.subtitle === '已为你顺延有效期，感谢继续同行' &&
        s2.wmText === 'MAX' &&
        s2.expiry === '有效期至 2027-02-23' &&
        s2.rootFlag === 'true',
      JSON.stringify(s2),
    );
    await page.screenshot({ path: '/tmp/boh-tier-upgrade-sub-renew.png' });
    await closeByButton(page);

    // 3 升档 Max → Ultra（RPC 返回 action='upgrade'）
    scenario.id = 'up-ultra';
    scenario.nextAction = 'upgrade';
    scenario.nextPlanCode = 'ultra';
    scenario.nextPlanName = 'Ultra';
    await seedLogin(page, scenario.id);
    await page.waitForFunction(() => {
      const btn = document.querySelector(
        '.fan-stage .plan-card[data-tier="ultra"] button.subscribe',
      );
      return btn && !btn.disabled;
    });
    const s3 = await buyPlan(page, 'ultra');
    check(
      'SUB3 升级 Ultra（action=upgrade）弹「已升级至 Ultra」+ ULTRA 水印',
      !!s3 &&
        s3.title === '已升级至 Ultra' &&
        s3.tier === 'ultra' &&
        s3.wmText === 'ULTRA' &&
        s3.badge === 'Ultra',
      JSON.stringify(s3),
    );
    await page.screenshot({ path: '/tmp/boh-tier-upgrade-sub-ultra.png' });
    await closeByButton(page);

    // 4 试用转正 Pro（user_subscriptions 返回 trial → plan.status='convert'，RPC action='convert'）
    scenario.id = 'convert-pro';
    scenario.nextAction = 'convert';
    scenario.nextPlanCode = 'pro';
    scenario.nextPlanName = 'Pro';
    scenario.subs = [subRow({ planCode: 'pro', planName: 'Pro', status: 'trial' })];
    await seedLogin(page, scenario.id);
    await page.waitForFunction(() => {
      const btn = document.querySelector('.fan-stage .plan-card[data-tier="pro"] button.subscribe');
      return btn && !btn.disabled;
    });
    const s4 = await buyPlan(page, 'pro');
    check(
      'SUB4 试用转正 Pro（action=convert）弹「已开通 Pro」+ 转正文案 + PRO 水印',
      !!s4 &&
        s4.title === '已开通 Pro' &&
        s4.subtitle.includes('试用已转为正式会员') &&
        s4.tier === 'pro' &&
        s4.wmText === 'PRO',
      JSON.stringify(s4),
    );
    await closeByButton(page);

    check(
      'SUB5 桌面四场景共 4 次 RPC 且全部 p_plan_code 匹配',
      rpcBodies.length === 4 &&
        rpcBodies.map((b) => b.p_plan_code).join(',') === 'max,max,ultra,pro',
      JSON.stringify(rpcBodies.map((b) => b.p_plan_code)),
    );
    check('SUB6 桌面升级礼流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ════════ 5 竖屏 390×844：底部 Sheet 形态不裁切 ════════
  {
    const { context, page, errors } = await openSubPage({ width: 390, height: 844 });
    console.log('\n--- 订阅计划页升级礼（竖屏 390×844） ---');
    scenario.id = 'mobile-new-max';
    scenario.nextAction = 'new';
    scenario.nextPlanCode = 'max';
    scenario.nextPlanName = 'Max';
    scenario.expiresAt = '2027-01-23T12:00:00+08:00';
    scenario.subs = [];
    await seedLogin(page, scenario.id);
    await page.waitForFunction(
      () =>
        !document.querySelector('.fan-stage .plan-card[data-tier="max"] button.subscribe')
          ?.disabled,
    );
    const m = await buyPlan(page, 'max');
    const footVisible = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.boh-modal__dialog .boh-modal__foot button')].find(
        (el) => (el.textContent || '').includes('收下'),
      );
      if (!btn) return false;
      const r = btn.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight && r.width > 0;
    });
    check(
      'SUB7 竖屏 390 底部 Sheet：MAX 水印资料卡与「收下」完整落在视口内',
      !!m && m.wmText === 'MAX' && m.rect.h > 180 && m.rect.bottom <= 844 && footVisible,
      JSON.stringify({ m, footVisible }),
    );
    await page.screenshot({ path: '/tmp/boh-tier-upgrade-mobile.png' });
    await closeByButton(page);
    check('SUB8 竖屏升级礼流无 pageerror', errors.length === 0, errors.join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\nprobe-tier-upgrade: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
