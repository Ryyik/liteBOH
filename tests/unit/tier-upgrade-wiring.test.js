import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenSource, stripComments } from '../helpers/source.js';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const flatOf = (rel) => flattenSource(stripComments(read(rel)));

describe('新年抽奖概率 B 档（75 / 15 / 10）迁移与文案同步', () => {
  const migrationPath = 'supabase/migrations/2026122301_lottery_max_weight_b.sql';

  it('新迁移存在且只改权重阈值，保留权限与 schema reload；已应用旧迁移不改', () => {
    expect(existsSync(resolve(root, migrationPath))).toBe(true);
    const sql = read(migrationPath);
    expect(sql).toMatch(
      /create or replace function public\.draw_new_year_lottery\(p_card_index integer default 0\)/i,
    );
    expect(sql).toMatch(/v_roll\s*<\s*0\.75/);
    expect(sql).toMatch(/elsif v_roll\s*<\s*0\.90/);
    expect(sql).not.toMatch(/if v_roll\s*<\s*0\.60/);
    expect(sql).toMatch(
      /revoke all on function public\.draw_new_year_lottery\(integer\) from public, anon/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.draw_new_year_lottery\(integer\) to authenticated/i,
    );
    expect(sql).toMatch(/notify pgrst, 'reload schema'/i);

    const oldSql = read('supabase/migrations/2026122202_new_year_lottery.sql');
    expect(oldSql).toMatch(/if v_roll < 0\.60 then/);
  });

  it('前端概率注释同步为 75% / 15% / 10%，SceneSettlement 头注同步', () => {
    const lotteryData = read('src/views/NewYear/data/lottery.js');
    expect(lotteryData).toContain('Max 75%');
    expect(lotteryData).toContain('瑞幸咖啡券 15%');
    expect(lotteryData).toContain('神秘礼物 10%');
    expect(lotteryData).not.toContain('Max 60%');

    const settlement = read('src/views/NewYear/scenes/SceneSettlement.vue');
    expect(settlement).toContain('Max 订阅（1 个月）75%');
    expect(settlement).not.toContain('60% / 瑞幸咖啡券 30%');
  });
});

describe('升级礼弹窗接线守卫', () => {
  it('App.vue 用 createPanelAsync + silent 懒加载宿主，不静态引入弹窗本体', () => {
    const app = flatOf('src/App.vue');
    expect(app).toContain(
      flattenSource(
        `createPanelAsync(() => import('@/components/TierUpgradeCelebrationHost.vue'), { label: 'TierUpgradeCelebrationHost', silent: true })`,
      ),
    );
    expect(app).toContain(flattenSource('<TierUpgradeCelebrationHost />'));
    expect(app).not.toContain('importTierUpgradeModalfrom');
  });

  it('结算页：只在本次新抽中 Max 时庆祝并写本地档位缓存，关闭后再自动开明信片', () => {
    const flat = flatOf('src/views/NewYear/scenes/SceneSettlement.vue');
    const has = (snippet) => expect(flat).toContain(flattenSource(snippet));
    has('shouldCelebrateLotteryPrize(');
    has('justDrawnNow: true');
    has("celebrateTierUpgrade({ tier: 'max', source: 'lottery', expiresAt:");
    has('onAfterClose:');
    has('postcardOpen.value = true');
    has('setTierCache(');
  });

  it('订阅计划页：subscribe/upgrade/renew/convert 触发弹窗时跳过重复 notify 与页面扫波', () => {
    const flat = flatOf('src/components/SubscriptionPlans.vue');
    const has = (snippet) => expect(flat).toContain(flattenSource(snippet));
    has('shouldCelebrateSubscriptionAction(');
    has('celebrateTierUpgrade({');
    has('setTierCache(');
    has('if (!celebrated) {');
    has('if (celebrated) return;');

    const tsx = flatOf('src/islands/subscription/SubscriptionFanIsland.tsx');
    expect(tsx).toContain(flattenSource("dataset.tierUpgradeOpen === 'true'"));
  });

  it('弹窗与资料卡走 BohModal + 通用档位水印，不手搓 Teleport、不写 backdrop-filter 字面量', () => {
    const modal = read('src/components/TierUpgradeModal.vue');
    expect(modal).toContain('BohModal');
    expect(modal).not.toContain('<Teleport');
    expect(modal).not.toContain('backdrop-filter');

    const card = read('src/components/TierUpgradeProfileCard.vue');
    expect(card).toContain('data-tier');
    expect(card).toContain('watermarkText');
    expect(card).toContain('aria-hidden="true"');
    expect(card).toContain('useAvatarFrame');
    expect(card).toContain('getProfileCardSnapshot');
    expect(card).toContain('resolveFrameByUrl');
    expect(card).toContain('loadAvatarFrameData');
    expect(card).toContain('getCloudinaryDisplayUrl');
    expect(card).toContain('avatarFrameUrl');
    expect(card).not.toContain('<Teleport');
    expect(card).not.toContain('backdrop-filter');
  });

  it('三处既有档位水印与升级弹窗共用同一组渐变 token，不再各抄一份', () => {
    const wmCss = read('src/styles/common/tier-watermark.css');
    expect(wmCss).toContain('--tier-wm-max-bg:');
    expect(wmCss).toContain('--tier-wm-ultra-bg:');

    expect(read('src/main.js')).toContain("import './styles/common/tier-watermark.css'");

    for (const rel of [
      'src/views/user-center/UserSpace/styles/profile-base.css',
      'src/islands/subscription/subscription-fan.css',
      'src/components/SubscriptionPlans.vue',
    ]) {
      const src = read(rel);
      expect(src, rel).toContain('var(--tier-wm-max-bg)');
      expect(src, rel).toContain('var(--tier-wm-ultra-bg)');
      expect(src, rel).not.toContain('rgba(217, 164, 63, 0.32)');
    }
  });
});
