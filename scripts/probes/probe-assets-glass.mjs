/**
 * probe-assets-glass.mjs —— DEPRECATED / 显式 skip（2026-12-08 标记；不再启动浏览器）
 *
 * 原能力：资产页「液态玻璃化」最终验证（暗色顶卡 rgba(24,26,32,.62)、8 个子页签、
 *         礼物订单记录卡、抽奖 hero/卡片、浅色玻璃、移动端不溢出、无 JS 错误）。
 *
 * 为什么废弃 —— 三条判据都可重跑：
 *
 *   1. 被测 DOM 已被设计删除（2026-10-26 IA 改版：七段页签全删，订单/抽奖/赞助迁出）。
 *      $ grep -oE '\bah-(hub-card|overview-heading|tab|tab-icon|fulfillment-records|lottery-hero|lottery-card)\b' \
 *          src/views/user-center/UserSpace/components/AssetsHubPanel.vue | wc -l    # → 0
 *      当前首页结构 = 摘要条 .ah-summary + 四张 .ah-panel（钱包/会员/装扮/待办）+ 外链行 .ah-links，
 *      见 AssetsHubPanel.vue:23（.ah-summary）、:49 / :91 / :121 / :151 / :179。
 *      页签数从 8 变 0 是产品口径（同文件 :2-7 的注释），不是回归。
 *
 *   2. 「玻璃」这个被测物已不在这一页：
 *      卡片材质改成 --liquid-* token —— .ah-summary（AssetsHubPanel.css:1377-1380）与
 *      .ah-panel（1467-1470）都用 var(--liquid-bg-strong) / var(--liquid-border)；
 *      暗色是 .user-space-page[data-theme='dark'] 下的实底 rgba(24,26,32,.55)（2033-2041），
 *      不是当初那个 62% 半透明顶卡。
 *      唯一的真 WebGL 玻璃 GlassSurface 是 DEV-only（src/components/liquid-glass/GlassSurface.vue:17-21
 *      与 :55-62 的 import.meta.env.DEV 折枝），且只挂在 ForumMain.vue:4121 与
 *      UserSpaceBottomNav.vue:22 —— 资产页一份都没有；生产构建零 React，
 *      所以「线上玻璃」这件事本身就无从验证。
 *
 *   3. 审计结论：docs/reports/2026-12/userspace-scan/scan-assets.md §2.6 判为死探针
 *      （危险点：下次有人拿它当「资产页探针」会拿到假绿/假红）。
 *      注：docs/guides/PROBES.md:88 仍列着本文件，重写或删除时要同步那一行。
 *
 * 因此本文件不再断言任何东西，只做「前提自检」：旧 DOM 一旦被重新引入就立刻报红，
 * 提醒按新 DOM 重写，而不是继续沉默地腐烂。SKIP 不是 PASS —— 末尾固定打印 0 条断言，
 * 别把 exit 0 当成「资产页验收通过」。
 *
 * 若将来要重写（保留原 Playwright 口径，别丢）：
 *   · chromium.launch({ channel: 'chrome', args: ['--no-proxy-server', '--proxy-server=direct://',
 *     '--proxy-bypass-list=*'] })；一个 browser + 每场景新 context；
 *   · 伪造登录仍用「注入 pinia auth.state.auth（isLoggedIn + userInfo），不种 sb-*-auth-token」；
 *   · 等落定再量（waitForFunction 等 __vue_app__ → 等视图渲染完成，不用固定 tick 当判据）；
 *   · 主题断言必须读 .user-space-page 的 data-theme（UserSpaceMain.vue:12），
 *     只读 documentElement 会漏掉「html 已是 dark、页面根还没跟上」那一档；
 *   · 仍可用的锚点：.ah-page / .ah-summary / .ah-panel / .ah-links / .points-card（PointsCard.vue:3）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PANEL_VUE = 'src/views/user-center/UserSpace/components/AssetsHubPanel.vue';
const PANEL_CSS = 'src/views/user-center/UserSpace/components/AssetsHubPanel.css';

/** 2026-10-26 之前存在的 DOM。它们一回到模板里，本探针的「已废弃」前提就不成立了。 */
const RETIRED = [
  'ah-hub-card',
  'ah-overview-heading',
  'ah-tab',
  'ah-tab-icon',
  'ah-fulfillment-records',
  'ah-lottery-hero',
  'ah-lottery-card',
];

/** 随这些类一起迁走的能力：重写探针时必须改由别的落点覆盖。 */
const RETIRED_ASSERTIONS = {
  'ah-hub-card':
    '账户顶卡暗/浅玻璃（rgba 24,26,32,.62 / 255,255,255,.62）→ 现为 .ah-summary 的 --liquid-* 材质',
  'ah-overview-heading':
    '概览标题色 #f5f7fa → 现为 .ah-summary-name（暗色 #f5f5f7，CSS:2053-2064）',
  'ah-tab': '八个子页签在位 / 激活页签品牌蓝 → 页签体系已删除（改为首页 + 装扮/积分两个二级页）',
  'ah-tab-icon': '激活页签图标色 rgb(0,113,227) → 随页签一起删除',
  'ah-fulfillment-records': '礼物订单记录卡暗色 → 已迁至商城「订单」分区（/shop?tab=order）',
  'ah-lottery-hero':
    '抽奖 hero 暗色渐变 → 已迁至社区抽奖页（AssetsHubPanel 只剩 goToLotteries 外链）',
  'ah-lottery-card': '抽奖卡渲染 / 已结束降权 → 同上，不在资产页',
};

const readFile = (rel) => {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
  } catch {
    return null;
  }
};

/** 按「类名边界」计数（前后都不能是 [\w-]），否则 ah-tab 会吃掉 ah-tab-icon。 */
const countToken = (text, token) => {
  const re = new RegExp(`(?<![\\w-])${token}(?![\\w-])`, 'g');
  return (text.match(re) || []).length;
};

console.log('DEPRECATED  本探针已废弃（2026-12-08）：不启动浏览器、不断言任何东西。');
console.log(
  '  原因: 被测 DOM 已于 2026-10-26 IA 改版删除；页面上的「玻璃」已换成 --liquid-* token，',
);
console.log('        唯一真 WebGL 玻璃 GlassSurface 是 DEV-only 且根本不在资产页。');
console.log('  依据: docs/reports/2026-12/userspace-scan/scan-assets.md §2.6；判据见文件头注释。');
console.log('');

const vue = readFile(PANEL_VUE);
const css = readFile(PANEL_CSS);

if (vue === null) {
  console.error(
    `FAIL  读不到 ${PANEL_VUE} —— 无法自检「旧 DOM 未回归」这个前提，先来看一眼本探针。`,
  );
  process.exit(1);
}

console.log(`前提自检  ${PANEL_VUE}`);
const regressed = [];
for (const sel of RETIRED) {
  const inVue = countToken(vue, sel);
  const inCss = css === null ? -1 : countToken(css, sel);
  const cssNote = inCss < 0 ? 'CSS 不可读' : `CSS ${inCss} 处`;
  console.log(`  ${sel.padEnd(24)} 模板 ${String(inVue).padEnd(2)} 处 / ${cssNote}`);
  if (inVue > 0) regressed.push(sel);
}

console.log('');
if (regressed.length) {
  console.error(`FAIL  旧 DOM 回归：${regressed.join(', ')} 又出现在模板里。`);
  console.error('     本探针的「已废弃」前提不成立 —— 必须按新 DOM 重写，而不是继续 skip。');
  process.exit(1);
}
console.log('  结论: 旧 DOM 未回归，skip 成立（CSS 里残留的同名块是已知死样式，见审计 §1.2）。');
console.log('');

console.log('随 DOM 一起消失、本探针不再覆盖的能力（重写时另找落点）:');
for (const sel of RETIRED) console.log(`  ${sel}: ${RETIRED_ASSERTIONS[sel]}`);
console.log('');
console.log(
  '仍可用的锚点: .ah-page / .ah-summary / .ah-panel / .ah-links / .points-card（PointsCard.vue:3）',
);

console.log('');
console.log('==== SKIPPED — 0 assertions executed (deprecated 2026-12-08, NOT a pass) ====');
