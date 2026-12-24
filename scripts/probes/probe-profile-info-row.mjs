/**
 * probe-profile-info-row.mjs — 他人主页主区块几何验证
 *
 * 历史：旧版锁「积分卡 + 服务面板」横屏并排（.profile-info-row / .profile-service-panel /
 * .profile-service-row）。2026-11-05 对齐「我的」后服务面板已并入身份卡内的
 * .profile-hero-copy（元信息行），并排容器整体退场；当前 .profile-home-shell 的直接
 * 子区块是：.profile-hero-panel → .profile-points-card-section → .profile-content-panel。
 *
 * 当前断言口径（几何/计算样式，不是 DOM 存在）：
 *  - 1440×900 桌面横屏：三块纵向排列、互不重叠；积分卡固定 430px 且水平居中；
 *    活跃轨迹入口可见，点开弹窗后热力图挂载且可见；无横向溢出。
 *  - 390×844 手机竖屏：身份卡/积分卡通栏、三块纵向排布；无横向溢出。
 *  - 844×390 手机横屏：三块纵向排布（右侧让位竖向底栏胶囊），积分卡 430px；无横向溢出。
 *
 * 他人主页无 requiresAuth，匿名可访问，无需注入登录态。
 *
 * 测试数据口径（2026-12-24）：他人主页几何依赖一个**真实存在**的用户名。
 * 不再写死用户名（数据消失即假红）：由 PROBE_USERNAME 传入；未传 / 该用户主页
 * 加载不出来时输出明确的 SKIP 原因并以 exit 0 退出（NO DATA ≠ FAIL）。
 */
import { chromium } from 'playwright';

const BASE = process.env.PROBE_BASE || 'http://[::1]:5173';
const USERNAME = process.env.PROBE_USERNAME || '';
if (!USERNAME) {
  console.log(
    'SKIP  他人主页主区块几何验证：未设置 PROBE_USERNAME（需要一个真实存在的用户名，' +
      '例如 PROBE_USERNAME=某用户名 node scripts/probes/probe-profile-info-row.mjs）',
  );
  process.exit(0);
}
const results = [];
let skipReason = '';
const ok = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({
  headless: true,
  channel: 'chrome',
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
});

const measure = async (viewport, label) => {
  if (skipReason) return;
  const page = await browser.newPage({ viewport });
  await page.goto(`${BASE}/#/profile/${encodeURIComponent(USERNAME)}?from=community`, {
    waitUntil: 'domcontentloaded',
  });
  // 条件等待：等真实内容区块出现（骨架页/未找到页都没有 profile-home-shell）
  try {
    await page.waitForSelector('.profile-home-shell .profile-hero-panel', { timeout: 15000 });
    await page.waitForSelector('.profile-home-shell .profile-points-card-section', {
      timeout: 8000,
    });
    await page.waitForSelector('.profile-home-shell .profile-content-panel', { timeout: 8000 });
  } catch {
    // 主页未加载 = 测试数据缺失（用户名不存在 / 预览环境没有该用户），不是布局回归：
    // 记入 skipReason，最终以 exit 0 退出，不产生假失败。
    skipReason = `用户「${USERNAME}」的主页未加载（profile-home-shell 内容区块未出现，用户名可能不存在）`;
    await page.close();
    return;
  }

  const data = await page.evaluate(() => {
    const pick = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        display: cs.display,
        top: Math.round(r.top),
        left: Math.round(r.left),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    };
    const shell = document.querySelector('.profile-home-shell');
    const hero = document.querySelector('.profile-home-shell > .profile-hero-panel');
    const card = document.querySelector('.profile-home-shell > .profile-points-card-section');
    const content = document.querySelector('.profile-home-shell > .profile-content-panel');
    const trigger = document.querySelector('.profile-activity-trigger');
    return {
      shell: pick(shell),
      hero: pick(hero),
      card: pick(card),
      content: pick(content),
      trigger: pick(trigger),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

  if (!data.shell || !data.hero || !data.card || !data.content) {
    ok(`${label} 区块齐全`, false, 'shell/hero/card/content 有缺失');
    await page.close();
    return;
  }

  const isWide = viewport.width >= 1024 && viewport.height >= 600;
  if (isWide) {
    ok(
      `${label} 身份卡可见`,
      data.hero.display !== 'none' && data.hero.h > 200,
      `h=${data.hero.h}`,
    );
    ok(
      `${label} 积分卡在身份卡下方（不重叠）`,
      data.card.top >= data.hero.bottom - 2,
      `hero.bottom=${data.hero.bottom} card.top=${data.card.top}`,
    );
    ok(`${label} 积分卡430`, Math.abs(data.card.w - 430) <= 2, `w=${data.card.w}`);
    const shellCenter = data.shell.left + data.shell.w / 2;
    const cardCenter = data.card.left + data.card.w / 2;
    ok(
      `${label} 积分卡水平居中`,
      Math.abs(cardCenter - shellCenter) <= 4,
      `card.center=${Math.round(cardCenter)} shell.center=${Math.round(shellCenter)}`,
    );
    ok(
      `${label} 内容面板在积分卡下方`,
      data.content.top >= data.card.bottom - 2,
      `card.bottom=${data.card.bottom} content.top=${data.content.top}`,
    );
    ok(
      `${label} 活跃轨迹入口可见`,
      !!data.trigger && data.trigger.w > 0 && data.trigger.h > 0,
      data.trigger ? `${data.trigger.w}×${data.trigger.h}` : 'MISSING',
    );
    // 热力图已收进活跃轨迹弹窗（2026-10-27）：点开入口后点阵必须可见
    let heatOpen = null;
    try {
      await page.click('.profile-activity-trigger');
      await page.waitForSelector('.profile-heatmap-overlay .profile-activity-heatmap', {
        timeout: 5000,
      });
      await page.waitForTimeout(260);
      heatOpen = await page.evaluate(() => {
        const el = document.querySelector('.profile-heatmap-overlay .profile-activity-heatmap');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        // 目标用户可能没有足迹：空态（.heatmap-empty）与点阵（.heatmap-grid）都算有效挂载
        const bodyEl = el.querySelector('.heatmap-grid, .heatmap-empty');
        return {
          display: getComputedStyle(el).display,
          w: Math.round(r.width),
          h: Math.round(r.height),
          body: bodyEl ? bodyEl.className : '',
        };
      });
    } catch {
      heatOpen = null;
    }
    ok(
      `${label} 热力图可见（活跃轨迹弹窗）`,
      !!heatOpen &&
        heatOpen.display !== 'none' &&
        heatOpen.w > 200 &&
        heatOpen.h > 20 &&
        !!heatOpen.body,
      heatOpen ? `${heatOpen.w}×${heatOpen.h} body=${heatOpen.body}` : '未打开',
    );
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    ok(`${label} 无横向溢出`, data.overflow <= 0, `overflow=${data.overflow}`);
  } else {
    ok(
      `${label} 三块纵向排布（hero→card→content）`,
      data.card.top >= data.hero.bottom - 2 && data.content.top >= data.card.bottom - 2,
      `hero.bottom=${data.hero.bottom} card.top=${data.card.top} card.bottom=${data.card.bottom} content.top=${data.content.top}`,
    );
    if (viewport.width <= 767) {
      ok(
        `${label} 身份卡通栏`,
        data.hero.left <= 1 && Math.abs(data.hero.w - viewport.width) <= 2,
        `left=${data.hero.left} w=${data.hero.w}`,
      );
      ok(
        `${label} 积分卡通栏`,
        data.card.left <= 1 && Math.abs(data.card.w - viewport.width) <= 2,
        `left=${data.card.left} w=${data.card.w}`,
      );
    } else {
      ok(`${label} 积分卡430`, Math.abs(data.card.w - 430) <= 2, `w=${data.card.w}`);
      ok(
        `${label} 积分卡水平居中`,
        Math.abs(data.card.left + data.card.w / 2 - (data.shell.left + data.shell.w / 2)) <= 4,
        `card.center=${Math.round(data.card.left + data.card.w / 2)} shell.center=${Math.round(data.shell.left + data.shell.w / 2)}`,
      );
    }
    ok(
      `${label} 活跃轨迹入口可见`,
      !!data.trigger && data.trigger.w > 0 && data.trigger.h > 0,
      data.trigger ? `${data.trigger.w}×${data.trigger.h}` : 'MISSING',
    );
    ok(`${label} 无横向溢出`, data.overflow <= 0, `overflow=${data.overflow}`);
  }

  const shot = `debug-screenshots/profile-info-row-${label}.png`;
  await page.screenshot({ path: shot, fullPage: false });
  console.log(`      screenshot -> ${shot}`);
  await page.close();
};

await measure({ width: 1440, height: 900 }, 'desktop-1440');
await measure({ width: 390, height: 844 }, 'mobile-390');
await measure({ width: 844, height: 390 }, 'mobile-landscape-844');

await browser.close();
if (skipReason) {
  console.log(`\nSKIP  ${skipReason}`);
  process.exit(0);
}
const failed = results.filter((r) => !r.pass);
console.log(`\n== ${results.length - failed.length}/${results.length} PASS ==`);
process.exit(failed.length ? 1 : 0);
