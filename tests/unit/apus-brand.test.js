import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APUS_BRAND, renderApusHtml } from '../../lite/brand.config.js';

describe('BOH Apus brand', () => {
  it('uses the official lightweight product name', () => {
    expect(APUS_BRAND.productName).toBe('BOH Apus');
    expect(APUS_BRAND.displayName).toBe('方块之家 Apus');
    expect(APUS_BRAND.shortName).toBe('Apus');
    expect(APUS_BRAND.title).toBe('方块之家 Apus');
    expect(APUS_BRAND.description).toContain('轻量版');
  });

  it('renders complete social and install metadata into the Lite HTML', () => {
    const template = readFileSync(new URL('../../lite/index.html', import.meta.url), 'utf8');
    const html = renderApusHtml(template);

    expect(html).toContain('<title>方块之家 Apus</title>');
    expect(html).toContain('name="description"');
    expect(html).toContain(APUS_BRAND.description);
    expect(html).toContain(`rel="canonical" href="${APUS_BRAND.siteUrl}/"`);
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('name="twitter:card"');
    expect(html).toContain('rel="icon"');
    expect(html).toContain('rel="manifest"');
  });
});
