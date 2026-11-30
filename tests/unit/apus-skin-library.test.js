import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SKIN_LIBRARY, resolveSkinAsset } from '../../lite/src/stubs/skin-library.js';

describe('Apus showcase skin library', () => {
  it('only carries the skins used by the current Apus hero configuration', () => {
    expect(SKIN_LIBRARY.map((item) => item.key).sort()).toEqual(
      [
        'baicheng_style',
        'chengzi_style',
        'hamburger_style',
        'ryyik_style',
        'thoik_style',
        'xiaoniu_style',
      ].sort(),
    );
  });

  it('resolves known skins and preserves an explicit database fallback', () => {
    expect(resolveSkinAsset('hamburger_style', '')).toContain('hamburger_style');
    expect(resolveSkinAsset('missing', 'https://cdn.example.com/skin.webp')).toBe(
      'https://cdn.example.com/skin.webp',
    );
  });

  it('is wired as a Lite-only Vite alias', () => {
    const config = readFileSync(new URL('../../vite.lite.config.js', import.meta.url), 'utf8');
    expect(config).toContain("resolve(__dirname, 'lite/src/stubs/skin-library.js')");
  });
});
