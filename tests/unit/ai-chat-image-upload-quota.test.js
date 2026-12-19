import { describe, it, expect, beforeEach } from 'vitest';
import {
  DAILY_IMAGE_UPLOAD_LIMITS,
  planImageUpload,
  buildImageUploadLimitCard,
} from '../../src/islands/ai-chat/app/services/image-upload-quota.ts';
import { useSettings } from '../../src/islands/ai-chat/app/services/settings.ts';

beforeEach(() => {
  useSettings.setState({ locale: 'zh-CN' });
});

describe('图片每日上传限额口径', () => {
  it('档位限额：guest 0 / Standard 4 / Pro 30 / Max 100 / Ultra 不限', () => {
    expect(DAILY_IMAGE_UPLOAD_LIMITS).toMatchObject({
      guest: 0,
      free: 4,
      pro: 30,
      max: 100,
      ultra: null,
    });
    expect(planImageUpload({ requested: 2, tier: 'free', used: 0 }).allowed).toBe(2);
    expect(planImageUpload({ requested: 3, tier: 'free', used: 4 }).blocked).toBe(3);
    expect(planImageUpload({ requested: 5, tier: 'pro', used: 1 }).allowed).toBe(5);
    expect(planImageUpload({ requested: 5, tier: 'max', used: 0 }).allowed).toBe(5);
    expect(planImageUpload({ requested: 99, tier: 'ultra', used: 0 }).allowed).toBe(99);
    expect(planImageUpload({ requested: 1, tier: 'guest', used: 0 }).blocked).toBe(1);
  });

  it('Standard 第 5 张被拦：allowed=0 blocked=1，并生成带 used 的限额卡', () => {
    const plan = planImageUpload({ requested: 1, tier: 'free', used: 4 });
    expect(plan).toMatchObject({ allowed: 0, blocked: 1, limit: 4 });
    const card = buildImageUploadLimitCard(plan, plan.used);
    expect(card.title).toContain('今日图片上传已达上限');
    expect(card.message).toContain('4');
    expect(card.action).toBeUndefined();
  });

  it('游客限额卡带 login 操作且提示登录', () => {
    const plan = planImageUpload({ requested: 1, tier: 'guest', used: 0 });
    const card = buildImageUploadLimitCard(plan, 0);
    expect(card.limit).toBe(0);
    expect(card.action).toBe('login');
    expect(card.title).toContain('暂不支持上传图片');
    expect(card.message).toContain('登录');
  });

  it('英文界面下限额卡文案也走 i18n', () => {
    useSettings.setState({ locale: 'en-US' });
    const plan = planImageUpload({ requested: 1, tier: 'free', used: 4 });
    const card = buildImageUploadLimitCard(plan, 4);
    expect(card.title).toMatch(/limit/i);
    expect(card.message).toMatch(/Standard/);
  });
});
