import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 「扫波转场」（官方 glass-sweep）守卫（2026-12-10）
 *
 * 这是官方组件库里唯一**不需要 React、不需要 Tailwind** 的一件：纯 TS，入口是
 * `sweepPage()` / `sweepFrom(control)`。所以它可以从 Vue 直接调，不建岛。
 *
 * 这条测试锁四件事：
 *   1. vendor 的四件逐字节没被改（它们必须与本地 engine / dom-snapshot 同代）；
 *   2. 三条「不许播」的闸门还在（?glass=0 / reduced-motion / 无 View Transitions）
 *      —— 少任何一条，要么 A/B 对照失效，要么给晕动症用户上强度；
 *   3. 兜底语义：不能播时必须**自己**把 change() 执行掉，调用方不用写两遍；
 *   4. 登录链路只在「整页 + 有提交按钮」时才走转场，且不叠加原来的成功仪式。
 */

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

/** git hash-object 同款：sha1("blob <len>\0" + content) */
const gitBlobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

describe('sweep · vendored 原版', () => {
  /* 取的是上游 main：它的 engine.ts 与本仓 vendor 的 engine 同一个 blob（e0911f65），
     dom-snapshot 只差「content-visibility / details」5 行（非 API）。
     要升级这四个文件就整袋升，并且同步跑一遍 sweep 探针。 */
  const SHAS = {
    'src/components/liquid-glass/glass-sweep.ts': '769c2fdb4e28a5406e9e3ac345b199f4104b8b00',
    'src/components/liquid-glass/glass-wave-renderer.ts':
      '5a1dbbc68f630413d73aea8fad21950a5ceda2bc',
    'src/components/liquid-glass/glass-wave-model.ts': 'c67260b61fd45da787ac2f9bda894f0f5496272a',
    'src/components/liquid-glass/glass-gather.ts': 'ac5262baa676141dae9207599987ce58ecc2354b',
  };
  for (const [file, sha] of Object.entries(SHAS)) {
    it(`${file.split('/').pop()} 逐字节 = vendor 时那份`, () => {
      expect(gitBlobSha(read(file))).toBe(sha);
    });
  }

  it('四个文件里没有 React / 没有 Tailwind 类名（所以 Vue 能直调）', () => {
    for (const file of Object.keys(SHAS)) {
      const src = read(file);
      expect(src).not.toMatch(/^import .*from 'react'/m);
      expect(src).not.toMatch(/className=/);
    }
  });
});

describe('sweep · 接入壳的闸门与兜底', () => {
  const helper = read('src/utils/liquid-sweep.js');

  it('三条「不许播」的闸门都在', () => {
    expect(helper).toContain("get('glass') === '0'");
    expect(helper).toContain("document.startViewTransition !== 'function'");
    expect(helper).toContain("'(prefers-reduced-motion: reduce)'");
  });

  it('不能播时自己执行 change()，不让调用方写两遍', () => {
    // canPlaySweep() 为假 → runChange；sweepPage 返回 false → 再 runChange
    expect(helper).toMatch(
      /if \(!canPlaySweep\(\)\) \{[\s\S]*?await runChange\(\);[\s\S]*?return false;/,
    );
    expect(helper).toMatch(/if \(!played\) await runChange\(\);/);
  });

  it('动效自身抛错也不能吞掉导航', () => {
    expect(helper).toMatch(/catch \(error\) \{[\s\S]*?await runChange\(\);[\s\S]*?return false;/);
  });

  it('默认档是 band + 品牌蓝色阶 + 从顶边横扫（不是官方波 / 霓虹紫 / 中心圆环）', () => {
    expect(helper).toContain("look: 'band'");
    /* `center` 在官方语义里是「以点为中心扩开的圆环」：浅色页上会变成一整颗发光气泡，
       实测桌面/竖屏都把内容盖住。线性带（top）才留得住「带子外仍然可读」。 */
    expect(helper).toContain("from: 'top'");
    expect(helper).not.toContain("from: 'center'");
    expect(helper).toContain("'#0071e3'");
    // 官方默认 palette 里的紫色不该出现在我们这档
    expect(helper).not.toContain('#5b3dff');
  });

  it('起波方向同时喂给 sweepFrom（只给 tune 会给错点：center 的按钮却从顶边起波）', () => {
    expect(helper).toMatch(/const tuning = \{ \.\.\.DEFAULT_TUNE/);
    expect(helper).toMatch(/mod\.sweepFrom\(control, tuning\.from\)/);
  });

  it('浅底亮度已经调过（官方 1.8 是为照片墙调的，白底会过曝）', () => {
    expect(helper).toMatch(/brightness: 1\.2/);
    expect(helper).toMatch(/alpha: 0\.95/);
  });

  it('模块只在真正播放时才加载（首页/论坛不为 167KB 付费）', () => {
    expect(helper).toContain("import('@/components/liquid-glass/glass-sweep')");
    // 顶层不许有静态 import
    expect(helper.split('\n').filter((l) => /^import /.test(l))).toHaveLength(0);
  });
});

describe('sweep · 登录链路接线', () => {
  const login = read('src/views/Login/index.vue');

  /* 2026-12-10 登录唯一化：整页登录的「扫波即确认」分支（SubmitEvent.submitter
     起波、turn 包导航）已随页面模式删除 —— 登录岛没有换页，唯一接线是
     「围着登录层消失播一次」。这里反过来守卫：整页线不许复活。 */
  it('整页扫波线已死：不再读 SubmitEvent.submitter，成功一律走本地仪式', () => {
    expect(login).not.toContain('event?.submitter');
    expect(login).not.toContain('sweepControl');
    expect(login).toMatch(/showMobileSuccess\(\);/);
    expect(login).toMatch(/@submit\.prevent="handleLogin\(\)"/);
  });

  it('带意图的回跳不包转场（deliverLoginIntent 的状态机不进 view transition）', () => {
    const intentBlock = login.slice(
      login.indexOf('if (intent) {'),
      login.indexOf('if (target) await router.replace(target);'),
    );
    expect(intentBlock).toContain('deliverLoginIntent');
    expect(intentBlock).not.toContain('sweepTurn');
  });

  it('目标地址导航发生在弹窗关闭之后、且不再包转场', () => {
    /* closeModal（含扫波）先跑完，然后才 router.replace(target) ——
       顺序反了会在弹窗还开着时换页，回跳落点会被盖住。 */
    expect(login).toMatch(
      /await sweepTurn\(\{ at, change: closeModal \}\);[\s\S]*?if \(target\) await router\.replace\(target\);/,
    );
  });

  /* 2026-12-10：全站登录入口走的都是 App 级弹窗（顶栏「登录」→ showLoginModal），
     而弹窗模式不换页 —— 只给整页登录接线，等于**线上永远看不到**这个动效。
     现在围着「登录层消失」播一次。 */
  it('弹窗模式也播：起波点取卡片中心 x / 顶边 y，change = 关弹窗 + 等退场', () => {
    expect(login).toContain('const modalSweepPoint = () => {');
    expect(login).toMatch(/querySelector\(\'\.boh-login-modal-container\'\)/);
    expect(login).toMatch(/await sweepTurn\(\{ at, change: closeModal \}\)/);
    // 必须等 220ms 淡出结束再抓新快照，否则彩带后面还是那张登录卡
    expect(login).toMatch(/setTimeout\(resolve, 260\)/);
  });

  it('带意图 / 量不到卡片 / 动效不可用时，弹窗仍走原来的直给关闭', () => {
    expect(login).toMatch(
      /if \(intent \|\| !at \|\| !canPlaySweep\(\)\) \{[\s\S]*?await closeModal\(\);/,
    );
  });
});

describe('sweep · 新年页开屏解锁接线（2026-12-17）', () => {
  const helper = read('src/utils/liquid-sweep.js');
  const page = read('src/views/NewYear/index.vue');
  const island = read('src/islands/new-year/NewYearUnlockIsland.tsx');

  it('sweepUnlock 用官方 sweepPage 默认档（wave / 套件配色），从滑块尽头 center 起波', () => {
    expect(helper).toContain('export async function sweepUnlock');
    expect(helper).toMatch(/mod\.sweepFrom\(control, 'center'\)/);
    // 不能把登录档的 band/蓝色阶套到解锁上（那是另一处「一处」的参数）
    const block = helper.slice(helper.indexOf('export async function sweepUnlock'));
    expect(block).not.toContain("look: 'band'");
    expect(block).not.toContain("'#0071e3'");
  });

  it('sweepUnlock 兜底：不能播 / 没控件 / sweepPage=false / 抛错都自己执行 change', () => {
    const block = helper.slice(helper.indexOf('export async function sweepUnlock'));
    expect(block).toMatch(/if \(!change\) return false;/);
    expect(block).toMatch(
      /if \(!canPlaySweep\(\) \|\| !control\) \{[\s\S]*?await runChange\(\);[\s\S]*?return false;/,
    );
    expect(block).toMatch(/if \(!played\) await runChange\(\);/);
    expect(block).toMatch(/catch \(error\) \{[\s\S]*?await runChange\(\);[\s\S]*?return false;/);
  });

  it('岛与 sweep 同向：pullPage(slider, center) + data-sweep-keep 盒子', () => {
    expect(island).toContain("pullPage(slider, 'center')");
    expect(island).toContain('data-sweep-keep');
  });

  it('页面接线：锁屏 → 懒加载 React 岛 → sweepUnlock；reduce 跳锁屏、glass=0/无 WebGL2 回落文字按钮', () => {
    expect(page).toContain('sweepUnlock');
    expect(page).toContain("import('@/islands/new-year/NewYearUnlockIsland')");
    expect(page).toContain('hasWebGL2');
    expect(page).toContain("get('glass') === '0'");
    expect(page).toContain('prefersReducedMotion');
    expect(page).toContain('ny-lock-fallback');
    expect(page).toContain('data-ny-lock');
  });
});
