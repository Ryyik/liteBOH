import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildUpgradeCardModel,
  celebrateTierUpgrade,
  closeTierUpgradeCelebration,
  describeTierCelebration,
  formatCelebrationExpiry,
  isTierUpgradeCelebrationOpen,
  shouldCelebrateLotteryPrize,
  shouldCelebrateSubscriptionAction,
  tierWatermarkText,
  useTierUpgradeCelebration,
} from '@/composables/useTierUpgradeCelebration.js';

describe('tier upgrade celebration · 触发判定与水印文案', () => {
  it('档位水印文字：pro/max/ultra 全大写，plus 归一到 PRO，free 与未知为空', () => {
    expect(tierWatermarkText('pro')).toBe('PRO');
    expect(tierWatermarkText('max')).toBe('MAX');
    expect(tierWatermarkText('ultra')).toBe('ULTRA');
    expect(tierWatermarkText('plus')).toBe('PRO');
    expect(tierWatermarkText('MAX')).toBe('MAX');
    expect(tierWatermarkText('free')).toBe('');
    expect(tierWatermarkText('')).toBe('');
    expect(tierWatermarkText('unknown')).toBe('');
  });

  it('订阅 action 判定：新订阅/升级/同档续费/试用转正都触发，free 档与无关动作不触发', () => {
    for (const action of [
      'new',
      'subscribe',
      'upgrade',
      'renew',
      'convert',
      'upgradable',
      'purchasable',
    ]) {
      for (const tier of ['pro', 'max', 'ultra']) {
        expect(shouldCelebrateSubscriptionAction(action, tier), `${action}/${tier}`).toBe(true);
      }
    }
    expect(shouldCelebrateSubscriptionAction('renew', 'free')).toBe(false);
    expect(shouldCelebrateSubscriptionAction('subscribe', 'free')).toBe(false);
    expect(shouldCelebrateSubscriptionAction('active', 'max')).toBe(false);
    expect(shouldCelebrateSubscriptionAction('blocked', 'max')).toBe(false);
    expect(shouldCelebrateSubscriptionAction('', 'max')).toBe(false);
    expect(shouldCelebrateSubscriptionAction('trial_start', 'pro')).toBe(false);
  });

  it('抽奖判定：只有本次新抽中 Max 才弹；历史还原、咖啡券、神秘礼物都不弹', () => {
    expect(shouldCelebrateLotteryPrize('max_subscription', { justDrawnNow: true })).toBe(true);
    expect(shouldCelebrateLotteryPrize('max_subscription', { justDrawnNow: false })).toBe(false);
    expect(shouldCelebrateLotteryPrize('max_subscription', {})).toBe(false);
    expect(shouldCelebrateLotteryPrize('luckin_coffee', { justDrawnNow: true })).toBe(false);
    expect(shouldCelebrateLotteryPrize('mystery_gift', { justDrawnNow: true })).toBe(false);
  });
});

describe('tier upgrade celebration · 文案与有效期格式化', () => {
  it('有效期按上海时区折算日期；缺失或非法日期返回空串', () => {
    expect(formatCelebrationExpiry('2027-01-23T16:30:00.000Z')).toBe('2027-01-24');
    expect(formatCelebrationExpiry('2027-01-23T15:30:00.000Z')).toBe('2027-01-23');
    expect(formatCelebrationExpiry('not-a-date')).toBe('');
    expect(formatCelebrationExpiry('')).toBe('');
    expect(formatCelebrationExpiry(null)).toBe('');
  });

  it('各来源文案互不串台：抽奖 / 续费 / 升级 / 转正 / 新订阅', () => {
    const expiresAt = '2027-01-23T16:30:00.000Z';
    const lottery = describeTierCelebration({ tier: 'max', source: 'lottery', expiresAt });
    expect(lottery).toMatchObject({
      watermarkText: 'MAX',
      badgeText: 'Max',
      title: 'Max 已到账',
      buttonText: '收下',
      expiryText: '有效期至 2027-01-24',
    });
    expect(lottery.subtitle).toContain('新年礼物');

    const renew = describeTierCelebration({ tier: 'max', source: 'renew', expiresAt });
    expect(renew.title).toBe('Max 续费成功');
    expect(renew.subtitle).not.toBe(lottery.subtitle);
    expect(renew.expiryText).toBe('有效期至 2027-01-24');

    const upgrade = describeTierCelebration({ tier: 'ultra', source: 'upgrade', expiresAt: '' });
    expect(upgrade.title).toBe('已升级至 Ultra');
    expect(upgrade.watermarkText).toBe('ULTRA');
    expect(upgrade.expiryText).toBe('');

    const convert = describeTierCelebration({ tier: 'pro', source: 'convert', expiresAt: '' });
    expect(convert.title).toBe('已开通 Pro');
    expect(convert.subtitle).toContain('正式会员');

    const fromRpcNew = describeTierCelebration({ tier: 'max', source: 'new', expiresAt });
    expect(fromRpcNew.title).toBe('已开通 Max');
    expect(fromRpcNew.watermarkText).toBe('MAX');

    const fresh = describeTierCelebration({ tier: 'pro', source: 'purchasable', expiresAt: '' });
    expect(fresh.title).toBe('已开通 Pro');
    expect(fresh.watermarkText).toBe('PRO');
  });

  it('资料卡模型来自 userInfo，昵称/头像/背景/简介兜底明确', () => {
    const model = buildUpgradeCardModel(
      {
        username: '阿橘',
        avatarUrl: 'https://example.com/a.png',
        profileBackgroundUrl: 'https://example.com/bg.png',
        bio: '喜欢猫和代码',
      },
      { tier: 'max' },
    );
    expect(model).toMatchObject({
      username: '阿橘',
      initial: '阿',
      avatarUrl: 'https://example.com/a.png',
      coverUrl: 'https://example.com/bg.png',
      bio: '喜欢猫和代码',
      tier: 'max',
      displayName: 'Max',
      watermarkText: 'MAX',
    });

    const fallback = buildUpgradeCardModel({}, { tier: 'plus' });
    expect(fallback.tier).toBe('pro');
    expect(fallback.watermarkText).toBe('PRO');
    expect(fallback.username).toBeTruthy();
    expect(fallback.bio).toBeTruthy();
  });

  it('服务端 profiles 快照优先于 userInfo 缓存（含清空个签/背景真值与统计），快照缺失时回退缓存', () => {
    const cached = {
      username: '旧昵称',
      avatarUrl: 'https://example.com/old.png',
      profileBackgroundUrl: 'https://example.com/old-bg.png',
      bio: '旧缓存个签',
    };
    const dbModel = buildUpgradeCardModel(cached, {
      tier: 'max',
      nicknameClass: 'nickname-gold',
      profile: {
        username: '真昵称',
        avatarUrl: 'https://example.com/real.png',
        profileBackgroundUrl: '',
        bio: '真个签',
        followers: 34,
        following: 56,
        posts: 12,
      },
    });
    expect(dbModel).toMatchObject({
      username: '真昵称',
      avatarUrl: 'https://example.com/real.png',
      coverUrl: '',
      bio: '真个签',
      nicknameClass: 'nickname-gold',
      stats: { followers: 34, following: 56, posts: 12 },
    });

    // 用户在服务端清空了简介/头像：不回退旧缓存里的头像与简介（简介回落统一占位文案）
    const cleared = buildUpgradeCardModel(cached, {
      tier: 'max',
      profile: {
        username: '',
        avatarUrl: '',
        profileBackgroundUrl: '',
        bio: '',
        followers: 0,
        following: 0,
        posts: 0,
      },
    });
    expect(cleared.avatarUrl).toBe('');
    expect(cleared.coverUrl).toBe('');
    expect(cleared.bio).toBe('这个人很认真地搭着自己的方块。');
    expect(cleared.username).toBe('方块居民');

    // 快照未加载（null）→ 用缓存预填且不渲染假 0 统计
    const prefill = buildUpgradeCardModel(cached, { tier: 'max', profile: null });
    expect(prefill.bio).toBe('旧缓存个签');
    expect(prefill.coverUrl).toBe('https://example.com/old-bg.png');
    expect(prefill.stats).toBeNull();
  });
});

describe('tier upgrade celebration · 单例状态机（不叠弹、onAfterClose 一次、DOM 标记同步）', () => {
  beforeEach(() => {
    closeTierUpgradeCelebration();
    closeTierUpgradeCelebration();
  });

  afterEach(() => {
    closeTierUpgradeCelebration();
    vi.unstubAllGlobals();
  });

  it('free / 未知档位拒绝打开；付费档打开并同步根节点标记', () => {
    expect(celebrateTierUpgrade({ tier: 'free' })).toBe(false);
    expect(celebrateTierUpgrade({ tier: 'nope' })).toBe(false);
    expect(isTierUpgradeCelebrationOpen()).toBe(false);

    const dataset = {};
    vi.stubGlobal('document', { documentElement: { dataset } });
    expect(
      celebrateTierUpgrade({ tier: 'max', source: 'lottery', expiresAt: '2027-01-24T00:00:00Z' }),
    ).toBe(true);
    const { state } = useTierUpgradeCelebration();
    expect(state.open).toBe(true);
    expect(state.tier).toBe('max');
    expect(state.source).toBe('lottery');
    expect(dataset.tierUpgradeOpen).toBe('true');

    closeTierUpgradeCelebration();
    expect(state.open).toBe(false);
    expect(dataset.tierUpgradeOpen).toBeUndefined();
  });

  it('已打开时不再叠弹；onAfterClose 只在真正关闭时执行且只执行一次', () => {
    const firstAfter = vi.fn();
    const secondAfter = vi.fn();
    expect(celebrateTierUpgrade({ tier: 'max', source: 'lottery', onAfterClose: firstAfter })).toBe(
      true,
    );
    const firstKey = useTierUpgradeCelebration().state.animationKey;
    expect(
      celebrateTierUpgrade({ tier: 'pro', source: 'subscribe', onAfterClose: secondAfter }),
    ).toBe(false);
    const { state } = useTierUpgradeCelebration();
    expect(state.tier).toBe('max');
    expect(state.animationKey).toBe(firstKey);

    closeTierUpgradeCelebration();
    closeTierUpgradeCelebration();
    expect(firstAfter).toHaveBeenCalledTimes(1);
    expect(secondAfter).not.toHaveBeenCalled();
    expect(state.open).toBe(false);

    expect(celebrateTierUpgrade({ tier: 'plus', source: 'renew' })).toBe(true);
    expect(state.tier).toBe('pro');
    expect(state.animationKey).toBe(firstKey + 1);
    closeTierUpgradeCelebration();
  });
});
