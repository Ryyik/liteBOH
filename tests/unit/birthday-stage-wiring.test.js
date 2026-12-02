import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

describe('生日 3D 接线守卫', () => {
  it('生日会 stage 与生日英雄卡共用同一份 useStageMotion', () => {
    const stage = read('src/views/Birthday/components/BirthdayStage.vue');
    const hero = read('src/views/Home/components/BirthdayHero.vue');
    expect(stage).toContain("from '@/composables/useStageMotion.js'");
    expect(hero).toContain("from '@/composables/useStageMotion.js'");
    expect(stage).toMatch(/useStageMotion\(/);
    expect(hero).toMatch(/useStageMotion\(/);
  });

  it('reduced-motion 只认 utils/motion.js，页面不再自建 matchMedia 判断', () => {
    const page = read('src/views/Birthday/index.vue');
    expect(page).toContain("from '@/utils/motion.js'");
    expect(page).not.toMatch(/matchMedia\(\s*['"]\(prefers-reduced-motion/);
  });

  it('海报抓取源保持扁平：.share-poster 不带 transform / backdrop-filter', () => {
    const css = read('src/views/Birthday/style.scoped.css');
    const block = css.match(/\.share-poster\s*\{[^}]*\}/)?.[0] || '';
    expect(block.length).toBeGreaterThan(0);
    expect(block).not.toContain('transform:');
    expect(block).not.toContain('backdrop-filter');
  });
});
