/**
 * 设置页「层级必须住 URL」的源码守卫（2026-11-26）
 *
 * 报障：在「通行密钥」屏刷新，回来却是「更换邮箱」页。
 * 真因：二级组页（activeEntryId）与账户安全面板（settingsSecurityPanel）**全在内存**，
 * 刷新等于清空内存，于是回落到 settingsSection 的初值 + panel 默认 'email'。
 *
 * 修复：层级搬进 URL —— `?group=`（二级组页）与 `?panel=`（账户安全开哪一屏）。
 *
 * 为什么用源码断言而不是行为测试：
 *   断言的本质是「层级真源不许退回内存态」。要真的跑行为，得把整个
 *   UserSpaceMain + 路由 + Pinia 都拉起来，噪声远大于收益；而这条回归的形态很固定
 *   —— 有人把 `emit('open-group')` 改回 `activeEntryId.value = ...`，
 *   或把 `settingsSecurityPanel` 改成纯 ref 写入、不落 query。
 *   ⚠️ 断言只挑「契约句」，不挑整段代码 —— 避免被 prettier 重排打成假红
 *      （见 docs/guides/gate-matrix.md 关于 format-immunity 的记录）。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel) => readFileSync(resolve(process.cwd(), rel), 'utf8');

const PANEL_SRC = read('src/views/user-center/UserSpace/components/ProfileSettingsPanel.vue');
const MAIN_SRC = read('src/views/user-center/UserSpace/UserSpaceMain.vue');
// 2026-12-10 S1b：设置层级的 apply/sync 已搬进 controller（宿主只注入 ref 与路由）
const CONTROLLER_SRC = read(
  'src/views/user-center/UserSpace/composables/useUserSpaceController.js',
);
// 2026-12-24 P3-1：route.query → 页面状态的 6 条 watch 已收口进 useUserSpaceRouteSync
const ROUTE_SYNC_SRC = read('src/views/user-center/UserSpace/composables/useUserSpaceRouteSync.js');

describe('设置页层级住 URL（刷新后可恢复）', () => {
  it('面板不再自己持有 activeEntryId ref（层级由 props.activeGroup 镜像）', () => {
    // 旧写法：const activeEntryId = ref('');
    expect(PANEL_SRC).not.toMatch(/const\s+activeEntryId\s*=\s*ref\(/);
    // 新写法：computed 读 props.activeGroup
    expect(PANEL_SRC).toContain('props.activeGroup');
  });

  it('面板用 emit 表达层级意图，不直接改状态', () => {
    expect(PANEL_SRC).toContain("emit('open-group'");
    expect(PANEL_SRC).toContain("emit('close-group'");
    // 反向断言：这两个函数体里不该再出现对 activeEntryId 的赋值语句
    const openEntryBody = PANEL_SRC.slice(PANEL_SRC.indexOf('const openEntry ='));
    expect(openEntryBody.slice(0, 600)).not.toContain('activeEntryId.value =');
  });

  it('group / panel 写进 query 并读回来（单一真源，S1b 后在 controller）', () => {
    expect(CONTROLLER_SRC).toContain('applySettingsLayersToQuery');
    expect(CONTROLLER_SRC).toContain('syncSettingsLayersFromRoute');
    expect(CONTROLLER_SRC).toContain('normalizeAccountSecurityPanel(route.query.panel)');
    // 宿主必须真的用上 controller（否则层级读写又会长回第二份）
    expect(MAIN_SRC).toContain('useUserSpaceController(');
    expect(MAIN_SRC).toContain('applySettingsLayersToQuery');
    // 宿主必须真的接上 route sync composable（否则搬进去的 watch 成死代码）
    expect(MAIN_SRC).toContain('useUserSpaceRouteSync(');
    // `?group=` 必须有专门的 watch —— 只靠 view watch 抓不到「同一 view 内换组」
    expect(ROUTE_SYNC_SRC).toMatch(/route\.query\.group/);
  });

  it('导航岛沉浸态不再依赖「二级页不改 URL」这个旧前提', () => {
    // 旧注释里写着「竖屏点组行进二级页不改 URL（openEntry 是纯内存态）」——
    // 那句话随本次修复失效，留着会误导后来者按旧前提改判据。
    expect(PANEL_SRC).not.toContain('openEntry 是纯内存态');
  });
});
