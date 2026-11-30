import { describe, expect, it } from 'vitest';
import { buildMainSiteUrl } from '../../lite/src/utils/navigation.js';
import { liteImage } from '../../lite/src/utils/image.js';

describe('Apus navigation', () => {
  it.each([
    ['/profile/test', 'https://www.blockofhome.cn/#/profile/test'],
    ['profile/test', 'https://www.blockofhome.cn/#/profile/test'],
    ['#/profile/test', 'https://www.blockofhome.cn/#/profile/test'],
    ['/user-space?tab=settings', 'https://www.blockofhome.cn/#/user-space?tab=settings'],
    ['/', 'https://www.blockofhome.cn/#/'],
  ])('builds a hash-route URL for %s', (path, expected) => {
    expect(buildMainSiteUrl(path)).toBe(expected);
  });
});

describe('Apus image resolution', () => {
  it('maps known Lite public aliases instead of dropping them', () => {
    expect(liteImage('@/assets/images/main1-768.webp')).toBe('/assets/images/main1-768.webp');
    expect(liteImage('assets/images/favicon.webp')).toBe('/assets/images/favicon.webp');
  });

  it('returns a visible fallback for unsupported local aliases', () => {
    expect(liteImage('@/assets/images/Skin/transparent/missing.webp')).toBe(
      '/assets/images/image-unavailable.svg',
    );
  });
});
