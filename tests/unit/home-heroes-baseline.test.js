import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOME_HERO_BASELINE } from '../../src/stores/homeHeroes.ts';
import { flattenSource } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');

describe('home hero baseline', () => {
  it('renders the published builtin heroes before the remote configuration returns', () => {
    expect(HOME_HERO_BASELINE.map((hero) => hero.builtin_key)).toEqual([
      // 活动英雄区按上线先后倒序（最新在前）：年度特刊（2026-12-21）→ 生日会（2026-12-03）→ 圣诞（2026-11-23）。
      'new-year-2026',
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
    expect(HOME_HERO_BASELINE[1].sort_order).toBe(-20);
    expect(HOME_HERO_BASELINE[2].sort_order).toBe(-15);
    expect(
      HOME_HERO_BASELINE.every(
        (hero) => hero.template === 'builtin' && hero.status === 'published' && !hero.is_archived,
      ),
    ).toBe(true);
  });

  it('年度特刊英雄区有真实渲染组件与站内入口，圣诞英雄区保留', () => {
    const renderer = read('src/views/Home/components/BuiltinHeroRenderer.vue');
    expect(renderer).toContain("builtinKey === 'christmas-xmas'");
    expect(renderer).toContain("import ChristmasHero from './ChristmasHero.vue'");
    expect(renderer).toContain("builtinKey === 'new-year-2026'");
    expect(renderer).toContain("import NewYearHero from './NewYearHero.vue'");

    const hero = read('src/views/Home/components/NewYearHero.vue');
    expect(hero).toContain('to="/new-year"');
    expect(hero).toContain("import coverImage from '@/assets/images/boh-journey/2025-museum.webp'");
    expect(hero).toContain('2026 年度特刊');
    // 编辑封面细节：2018→2026 刻度、整张封面可点、入场由 IntersectionObserver 触发
    expect(flattenSource(hero)).toContain(flattenSource(`const rulerYears = ['2018'`));
    expect(hero).toContain('class="nyh-frame"');
    expect(hero).toContain('IntersectionObserver');
    expect(hero).toContain('is-armed');
  });
});
