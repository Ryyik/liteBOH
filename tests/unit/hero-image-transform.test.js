import { describe, expect, it } from 'vitest';
import { getHeroImageTransform } from '../../src/utils/cloudinary-client.js';

describe('hero image transform', () => {
  it('reduces overlay image width on portrait viewports', () => {
    expect(getHeroImageTransform('overlay', true)).toBe('f_auto,q_auto:good,c_fill,w_1200');
    expect(getHeroImageTransform('overlay', false)).toBe('f_auto,q_auto:good,c_fill,w_1800');
  });

  it('reduces responsive image width on portrait viewports', () => {
    expect(getHeroImageTransform('responsive', true)).toBe('f_auto,q_auto:good,w_900');
    expect(getHeroImageTransform('responsive', false)).toBe('f_auto,q_auto:good,w_1200');
  });

  it('keeps standard and split transforms unchanged', () => {
    expect(getHeroImageTransform('standard', true)).toBe('f_auto,q_auto:good,c_fill,w_900');
    expect(getHeroImageTransform('split', false)).toBe('f_auto,q_auto:good,c_fill,w_900');
  });
});
