import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../scripts/check-loader-ratchet.mjs', import.meta.url));
const VUE_FIXTURE = 'src/views/LoaderRatchetFixture.vue';
const CSS_FIXTURE = 'src/styles/loader-ratchet-fixture.css';

const runRatchet = (fixture, source) => {
  const root = mkdtempSync(join(tmpdir(), 'boh-loader-ratchet-'));
  try {
    const script = join(root, 'scripts/check-loader-ratchet.mjs');
    const fixturePath = join(root, fixture);
    mkdirSync(dirname(script), { recursive: true });
    mkdirSync(dirname(fixturePath), { recursive: true });
    symlinkSync(
      fileURLToPath(new URL('../../node_modules', import.meta.url)),
      join(root, 'node_modules'),
      'dir',
    );
    copyFileSync(SCRIPT, script);
    writeFileSync(
      join(root, 'scripts/loader-ratchet-baseline.json'),
      JSON.stringify({ total: 0, files: {} }),
    );
    writeFileSync(fixturePath, source);

    const options = { cwd: root, encoding: 'utf8' };
    const report = spawnSync(process.execPath, [script, '--json'], options);
    const check = spawnSync(process.execPath, [script], options);
    expect(report.error).toBeUndefined();
    expect(check.error).toBeUndefined();
    return {
      current: JSON.parse(report.stdout).current,
      status: check.status,
      output: `${report.stdout}${report.stderr}${check.stdout}${check.stderr}`,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('loader ratchet comments', () => {
  it.each([
    [
      'Vue HTML comment',
      VUE_FIXTURE,
      '<template><!-- @keyframes commented-spin { to { transform: rotate(1turn); } } --></template>',
    ],
    [
      'Vue CSS comment',
      VUE_FIXTURE,
      '<style>/* @keyframes commented-shimmer { to { opacity: 0; } } */</style>',
    ],
    [
      'standalone CSS comment',
      CSS_FIXTURE,
      '/*\n@keyframes commented-skeleton {\n  to { opacity: 0; }\n}\n*/',
    ],
  ])('does not count keyframes in a %s', (_label, fixture, source) => {
    const result = runRatchet(fixture, source);

    expect(result.current).toBe(0);
    expect(result.status).toBe(0);
  });

  it.each([
    [
      'CSS CDO/CDC around a real Vue keyframes rule',
      VUE_FIXTURE,
      '<style><!-- @keyframes real-spin {} --></style>',
    ],
    [
      'Vue keyframes after script comment delimiters',
      VUE_FIXTURE,
      [
        '<script setup>',
        'const opening = "<!--";',
        '</script>',
        '<style>@keyframes real-shimmer {}</style>',
        '<script>',
        'const closing = "-->";',
        '</script>',
      ].join('\n'),
    ],
    [
      'Vue keyframes after comments and an image MIME attribute',
      VUE_FIXTURE,
      [
        '<template><input type="file" accept="image/*"></template>',
        '<!-- @keyframes commented-spin { to { transform: rotate(1turn); } } -->',
        '<style>',
        '/* @keyframes commented-shimmer { to { opacity: 0; } } */',
        '@keyframes real-spin { to { transform: rotate(360deg); } }',
        '</style>',
      ].join('\n'),
    ],
    [
      'CSS keyframes after a comment opener in a quoted string',
      CSS_FIXTURE,
      '.example::before { content: "/*"; }\n/* @keyframes commented-shimmer {} */\n@keyframes real-skeleton {}',
    ],
  ])('still counts %s', (_label, fixture, source) => {
    const result = runRatchet(fixture, source);

    expect(result.current).toBe(1);
    expect(result.status).toBe(1);
    expect(result.output).toContain(fixture);
  });
});
