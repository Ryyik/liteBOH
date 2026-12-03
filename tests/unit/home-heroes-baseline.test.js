import { describe, expect, it } from 'vitest';
import { HOME_HERO_BASELINE } from '../../src/stores/homeHeroes.ts';

describe('home hero baseline', () => {
  it('renders the published builtin heroes before the remote configuration returns', () => {
    expect(HOME_HERO_BASELINE.map((hero) => hero.builtin_key)).toEqual([
      // CELLINIA 生日会（2026-12-05，时效置顶）；anniversary-8 已于 2026-12-03 归档移除。
      'birthday-cellinia',
      'christmas-xmas',
      'beta6-renewal',
      'mascot-new',
      'agent-preview',
      'birthday',
      'cloud-cafe',
      'fuzhou',
      'special-custom',
      'split-brand-letter',
    ]);
    expect(HOME_HERO_BASELINE[0].sort_order).toBe(-30);
    expect(
      HOME_HERO_BASELINE.every(
        (hero) => hero.template === 'builtin' && hero.status === 'published' && !hero.is_archived,
      ),
    ).toBe(true);
  });
});
