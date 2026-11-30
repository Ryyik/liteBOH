import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Apus build configuration', () => {
  it('exposes apus scripts without removing the lite aliases', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

    expect(pkg.scripts['dev:apus']).toContain('vite.lite.config.js');
    expect(pkg.scripts['build:apus']).toContain('vite.lite.config.js');
    expect(pkg.scripts['preview:apus']).toContain('vite.lite.config.js');
    expect(pkg.scripts['dev:lite']).toBeTruthy();
    expect(pkg.scripts['build:lite']).toBeTruthy();
  });

  it('declares long-lived caching only for hashed assets', () => {
    const headers = readFileSync(new URL('../../lite/public/_headers', import.meta.url), 'utf8');

    expect(headers).toMatch(
      /\/assets\/\*[\s\S]*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/i,
    );
    expect(headers).toMatch(/\/\*\.html[\s\S]*Cache-Control:\s*no-cache/i);
    expect(headers).toMatch(/\/manifest\.webmanifest[\s\S]*Cache-Control:\s*no-cache/i);
  });
});
