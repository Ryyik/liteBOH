import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const panelSource = readFileSync(
  resolve(root, 'src/views/user-center/UserSpace/components/AssetsPanel.vue'),
  'utf8',
);
const mainSource = readFileSync(
  resolve(root, 'src/views/user-center/UserSpace/UserSpaceMain.vue'),
  'utf8',
);

describe('AssetsPanel 契约', () => {
  it('根是 fragment ⇒ inheritAttrs:false 且两条分支都接 $attrs', () => {
    // 两条分支（hub / sponsor）都是根；不接 attrs 时 class="assets-inline"
    // 会落到 fragment 上出 Vue warn 且丢样式（组件头注释记录的实测）。
    expect(panelSource).toMatch(/inheritAttrs:\s*false/);
    expect((panelSource.match(/v-bind="\$attrs"/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it('hub ⇄ sponsor 不许包 transition（out-in 会永久白屏）', () => {
    // 2026-10-26 实测：out-in 离场后 isLeaving 不复位，新分支只渲染注释节点。
    // 头注释（script 与 template 内）本身会提到 <transition>，判据只看 template 且剥注释。
    const template = panelSource
      .slice(panelSource.indexOf('<template>'))
      .replace(/<!--[\s\S]*?-->/g, '');
    expect(template).not.toMatch(/<transition\b/);
    expect(panelSource).toMatch(/v-if="section !== 'sponsor' \|\| !showSponsor"/);
    expect(panelSource).toMatch(/<SponsorPanel\s+v-else/);
  });

  it('sponsor 状态自持：section 落到 sponsor 时自重置', () => {
    expect(panelSource).toMatch(/watch\(\s*\(\) => props\.section/);
    expect(panelSource).toMatch(/sponsorMethod\.value = 'wechat'/);
    expect(panelSource).toMatch(/sponsorQrVisible\.value = false/);
  });

  it('积分卡读模块级单例，上传只交回宿主（不自己点 input）', () => {
    expect(panelSource).toMatch(/from '\.\.\/composables\/usePointsCard\.js'/);
    expect(panelSource).toMatch(/emit\('pick-points-card-file'\)/);
    expect(panelSource).not.toMatch(/\.value\?\.click\(\)/);
  });
});

describe('UserSpaceMain 接线', () => {
  it('两个宿主都用 AssetsPanel（资产 tab + 设置右栏）', () => {
    expect((mainSource.match(/<AssetsPanel\b/g) || []).length).toBe(2);
    expect(mainSource).toMatch(/:section="assetsSection"/);
    expect(mainSource).toMatch(/:user-stats="userStats"/);
    expect(mainSource).toMatch(/@pick-points-card-file="\s*pointsCardInputRef\?\.click\(\)\s*"/);
    expect(mainSource).toMatch(/@alert="showAlert"/);
  });

  it('设置右栏永停 hub（show-sponsor=false）+ 沿用 assets-inline 外壳', () => {
    expect(mainSource).toMatch(/:show-sponsor="false"/);
    expect(mainSource).toMatch(/class="assets-inline"/);
  });

  it('宿主不再自持 sponsor 状态/函数（已整体收进面板）', () => {
    for (const gone of [
      'sponsorQrTimer',
      'sponsorCatBurstKey',
      'sponsorStatusText',
      'SponsorPanel = createPanelAsync',
      "from '@/assets/images/qrcode.webp'",
      'handlePointsCardClick',
    ]) {
      expect(mainSource).not.toContain(gone);
    }
  });

  it('openSponsorPage 只定档 + 切页（重置归面板 watch）', () => {
    const fn = mainSource.match(/const openSponsorPage = \(\) => \{([\s\S]*?)\n\};/);
    expect(fn).toBeTruthy();
    const body = fn[1];
    expect(body).toMatch(/assetsSection\.value = 'sponsor'/);
    expect(body).toMatch(/switchTab\('assets'\)/);
    expect(body).not.toMatch(/sponsorMethod|sponsorQr/);
  });

  it('挂载闩锁仍在（资产 tab 不得退回裸 v-show）', () => {
    expect(mainSource).toMatch(/v-if="mountedTabs\.assets"/);
  });
});
