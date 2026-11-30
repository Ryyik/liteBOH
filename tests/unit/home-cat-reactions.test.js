import { describe, expect, it } from 'vitest';
import { HOME_CAT_REACTIONS, getHomeCatReaction } from '../../src/config/home-cat-reactions.js';

describe('home-cat-reactions: 映射表', () => {
  it('包含 like / success 两条反应', () => {
    expect(Object.keys(HOME_CAT_REACTIONS).sort()).toEqual(['like', 'success']);
  });

  it('每条都同时提供动画与静帧两个 URL', () => {
    for (const [kind, entry] of Object.entries(HOME_CAT_REACTIONS)) {
      expect(typeof entry.animated, `${kind}.animated`).toBe('string');
      expect(typeof entry.still, `${kind}.still`).toBe('string');
      expect(entry.animated, `${kind} 动画与静帧不能是同一张`).not.toBe(entry.still);
    }
  });
});

describe('home-cat-reactions: getHomeCatReaction', () => {
  it('默认返回动画版', () => {
    expect(getHomeCatReaction('like')).toBe(HOME_CAT_REACTIONS.like.animated);
  });

  it('animated: false 时返回静帧（reduce-motion 通道）', () => {
    expect(getHomeCatReaction('like', { animated: false })).toBe(HOME_CAT_REACTIONS.like.still);
    expect(getHomeCatReaction('success', { animated: false })).toBe(
      HOME_CAT_REACTIONS.success.still,
    );
  });

  it('未知 kind 回落到 like，而不是返回 undefined', () => {
    expect(getHomeCatReaction('nonexistent')).toBe(HOME_CAT_REACTIONS.like.animated);
    expect(getHomeCatReaction('')).toBe(HOME_CAT_REACTIONS.like.animated);
  });
});
